from datetime import date
from typing import Any

from fastapi.testclient import TestClient

from app.api.v1.router import (
    get_planner_repo,
    get_quiz_repo,
    get_syllabus_repo,
    get_voice_repo,
)
from app.auth.dependencies import AuthenticatedUser, get_current_user
from app.firestore.planner_repo import PlannerRepository
from app.main import app
from app.planner.spaced_repetition import build_analytics_summary, compute_next_review


class MemoryPlannerRepo(PlannerRepository):
    def __init__(self) -> None:
        self.plans: dict[str, dict[str, Any]] = {}
        self.tasks: dict[str, dict[str, Any]] = {}

    def create_plan(
        self,
        *,
        user_id: str,
        plan_meta: dict[str, Any],
        schedule: list[dict[str, Any]],
    ) -> dict[str, Any]:
        pid = f"plan_{len(self.plans) + 1}"
        rec = {
            **plan_meta,
            "id": pid,
            "ownerId": user_id,
            "schedule": schedule,
            "createdAt": "2026-12-24T09:00:00+00:00",
        }
        self.plans[pid] = rec
        return rec

    def list_plans(self, *, user_id: str) -> list[dict[str, Any]]:
        return [p for p in self.plans.values() if p["ownerId"] == user_id]

    def delete_plan(self, *, plan_id: str, user_id: str) -> bool:
        p = self.plans.get(plan_id)
        if not p:
            return False
        if p["ownerId"] != user_id:
            raise PermissionError("forbidden")
        del self.plans[plan_id]
        return True

    def create_revision_tasks(
        self, *, user_id: str, syllabus_id: str, tasks: list[dict[str, Any]]
    ) -> list[dict[str, Any]]:
        out = []
        for t in tasks:
            tid = f"task_{len(self.tasks) + 1}"
            rec = {**t, "id": tid, "ownerId": user_id, "syllabusId": syllabus_id}
            self.tasks[tid] = rec
            out.append(rec)
        return out

    def list_revision_tasks(self, *, user_id: str) -> list[dict[str, Any]]:
        return [t for t in self.tasks.values() if t["ownerId"] == user_id]

    def review_revision_task(
        self, *, task_id: str, user_id: str, quality: int
    ) -> dict[str, Any] | None:
        t = self.tasks.get(task_id)
        if not t:
            return None
        if t["ownerId"] != user_id:
            raise PermissionError("forbidden")
        sr = compute_next_review(
            quality=quality,
            previous_interval_days=t["intervalDays"],
            previous_ease_factor=t["easeFactor"],
            repetitions=t["repetitions"],
            today=date(2026, 12, 24),
        )
        t.update(sr)
        t["status"] = "completed" if quality >= 4 else "pending"
        return dict(t)


class StubSylRepo:
    def list_syllabuses(self, *, owner_id: str) -> list[dict[str, Any]]:
        return [{"id": "syl_1", "ownerId": owner_id, "title": "SSC CGL Quant"}]

    def get_syllabus(self, *, syllabus_id: str, owner_id: str) -> dict[str, Any] | None:
        if syllabus_id != "syl_1":
            return None
        return {"id": "syl_1", "ownerId": owner_id, "title": "SSC CGL Quant"}

    def get_syllabus_tree(self, *, syllabus_id: str, owner_id: str) -> list[dict[str, Any]]:
        return [
            {
                "id": "subj_1",
                "name": "Quantitative Aptitude",
                "chapters": [
                    {
                        "id": "ch_1",
                        "title": "Number System",
                        "topics": [
                            {"id": "t_hcf", "title": "HCF & LCM", "completionPercent": 20},
                            {"id": "t_pct", "title": "Percentages", "completionPercent": 80},
                        ],
                    }
                ],
            }
        ]


class StubQuizRepo:
    def list_attempts(self, *, owner_id: str) -> list[dict[str, Any]]:
        return [
            {
                "id": "att_1",
                "quizTitle": "Number System Drill",
                "accuracyPercent": 40.0,
                "totalScore": 2.0,
                "maxScore": 5.0,
                "timeSpentSeconds": 180,
                "createdAt": "2026-12-24T08:00:00+00:00",
                "subjectBreakdown": [
                    {"subjectName": "Quantitative Aptitude", "correct": 2, "total": 5}
                ],
                "topicBreakdown": [
                    {
                        "topicId": "t_hcf",
                        "topicTitle": "HCF & LCM",
                        "subjectName": "Quantitative Aptitude",
                        "correct": 1,
                        "total": 4,
                    },
                    {
                        "topicId": "t_pct",
                        "topicTitle": "Percentages",
                        "subjectName": "Quantitative Aptitude",
                        "correct": 4,
                        "total": 5,
                    },
                ],
            }
        ]


class StubVoiceRepo:
    def list_history(self, *, user_id: str, search: str | None = None) -> list[dict[str, Any]]:
        return []


client = TestClient(app)


def test_sm2_spaced_repetition_intervals() -> None:
    first = compute_next_review(quality=5, today=date(2026, 12, 24))
    assert first["intervalDays"] == 1 and first["repetitions"] == 1
    second = compute_next_review(
        quality=5,
        previous_interval_days=first["intervalDays"],
        previous_ease_factor=first["easeFactor"],
        repetitions=first["repetitions"],
        today=date(2026, 12, 25),
    )
    assert second["intervalDays"] == 6 and second["repetitions"] == 2
    lapsed = compute_next_review(
        quality=2,
        previous_interval_days=6,
        previous_ease_factor=2.5,
        repetitions=2,
        today=date(2026, 12, 31),
    )
    assert lapsed["intervalDays"] == 1 and lapsed["repetitions"] == 0


def test_analytics_honest_empty_state() -> None:
    empty = build_analytics_summary(
        attempts=[], syllabuses=[], revision_tasks=[], voice_sessions=[]
    )
    assert empty["hasData"] is False
    assert empty["averageAccuracyPercent"] is None
    assert empty["weakTopics"] == []


def test_planner_analytics_weak_topics_and_isolation() -> None:
    planner_repo = MemoryPlannerRepo()

    async def alice() -> AuthenticatedUser:
        return AuthenticatedUser(uid="alice", email="alice@prepai.local")

    app.dependency_overrides[get_current_user] = alice
    app.dependency_overrides[get_planner_repo] = lambda: planner_repo
    app.dependency_overrides[get_syllabus_repo] = StubSylRepo
    app.dependency_overrides[get_quiz_repo] = StubQuizRepo
    app.dependency_overrides[get_voice_repo] = StubVoiceRepo

    try:
        # 1. Analytics detects HCF & LCM (25%) as weak topic, not Percentages (80%)
        ana = client.get("/api/v1/analytics")
        assert ana.status_code == 200
        body = ana.json()
        assert body["hasData"] is True
        assert body["averageAccuracyPercent"] == 40.0
        assert len(body["weakTopics"]) == 1
        assert body["weakTopics"][0]["topicId"] == "t_hcf"

        # 2. Generate 3-day study plan prioritizing weak topic first
        gen = client.post(
            "/api/v1/study-plans/generate",
            json={"syllabusId": "syl_1", "days": 3, "dailyStudyMinutes": 120},
        )
        assert gen.status_code == 201
        gen_body = gen.json()
        assert gen_body["plan"]["weakTopicsPrioritized"] == 1
        assert len(gen_body["plan"]["schedule"]) == 3
        assert gen_body["plan"]["schedule"][0]["items"][0]["topicId"] == "t_hcf"
        assert gen_body["revisionTasksCreated"] == 2

        # 3. Review revision task updates SM-2 interval & status
        tasks = client.get("/api/v1/revision-tasks").json()
        assert len(tasks) == 2
        reviewed = client.post(
            f"/api/v1/revision-tasks/{tasks[0]['id']}/review", json={"quality": 5}
        )
        assert reviewed.status_code == 200
        assert reviewed.json()["status"] == "completed"

        # 4. Cross-user isolation on revision task & plan
        async def bob() -> AuthenticatedUser:
            return AuthenticatedUser(uid="bob", email="bob@prepai.local")

        app.dependency_overrides[get_current_user] = bob
        assert (
            client.post(
                f"/api/v1/revision-tasks/{tasks[0]['id']}/review", json={"quality": 4}
            ).status_code
            == 403
        )
        assert client.delete(f"/api/v1/study-plans/{gen_body['plan']['id']}").status_code == 403
    finally:
        app.dependency_overrides.clear()
