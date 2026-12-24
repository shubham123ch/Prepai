from abc import ABC, abstractmethod
from datetime import UTC, datetime
from typing import Any

from google.cloud import firestore
from google.cloud.firestore_v1 import Client as FirestoreClient

from app.planner.spaced_repetition import compute_next_review


def _iso(val: Any) -> str:
    if hasattr(val, "isoformat"):
        return val.isoformat()
    return str(val or datetime.now(UTC).isoformat())


class PlannerRepository(ABC):
    @abstractmethod
    def create_plan(
        self,
        *,
        user_id: str,
        plan_meta: dict[str, Any],
        schedule: list[dict[str, Any]],
    ) -> dict[str, Any]:
        raise NotImplementedError

    @abstractmethod
    def list_plans(self, *, user_id: str) -> list[dict[str, Any]]:
        raise NotImplementedError

    @abstractmethod
    def delete_plan(self, *, plan_id: str, user_id: str) -> bool:
        raise NotImplementedError

    @abstractmethod
    def create_revision_tasks(
        self, *, user_id: str, syllabus_id: str, tasks: list[dict[str, Any]]
    ) -> list[dict[str, Any]]:
        raise NotImplementedError

    @abstractmethod
    def list_revision_tasks(self, *, user_id: str) -> list[dict[str, Any]]:
        raise NotImplementedError

    @abstractmethod
    def review_revision_task(
        self, *, task_id: str, user_id: str, quality: int
    ) -> dict[str, Any] | None:
        raise NotImplementedError


class FirestorePlannerRepository(PlannerRepository):
    def __init__(self, db: FirestoreClient) -> None:
        self._db = db

    def _plans_col(self, user_id: str):
        return self._db.collection("users").document(user_id).collection("studyPlans")

    def _tasks_col(self, user_id: str):
        return self._db.collection("users").document(user_id).collection("revisionTasks")

    def create_plan(
        self,
        *,
        user_id: str,
        plan_meta: dict[str, Any],
        schedule: list[dict[str, Any]],
    ) -> dict[str, Any]:
        ref = self._plans_col(user_id).document()
        now_iso = datetime.now(UTC).isoformat()
        doc = {
            **plan_meta,
            "id": ref.id,
            "ownerId": user_id,
            "schedule": schedule,
            "createdAt": firestore.SERVER_TIMESTAMP,
            "updatedAt": firestore.SERVER_TIMESTAMP,
        }
        ref.set(doc)
        return {
            **plan_meta,
            "id": ref.id,
            "ownerId": user_id,
            "schedule": schedule,
            "createdAt": now_iso,
        }

    def list_plans(self, *, user_id: str) -> list[dict[str, Any]]:
        snaps = self._plans_col(user_id).limit(20).stream()
        items = []
        for s in snaps:
            d = s.to_dict() or {}
            d["id"] = d.get("id", s.id)
            d["createdAt"] = _iso(d.get("createdAt"))
            items.append(d)
        items.sort(key=lambda x: str(x.get("createdAt", "")), reverse=True)
        return items

    def delete_plan(self, *, plan_id: str, user_id: str) -> bool:
        ref = self._plans_col(user_id).document(plan_id)
        snap = ref.get()
        if not snap.exists:
            return False
        data = snap.to_dict() or {}
        if data.get("ownerId") != user_id:
            raise PermissionError("You do not have access to this study plan.")
        ref.delete()
        return True

    def create_revision_tasks(
        self, *, user_id: str, syllabus_id: str, tasks: list[dict[str, Any]]
    ) -> list[dict[str, Any]]:
        created: list[dict[str, Any]] = []
        for task in tasks:
            ref = self._tasks_col(user_id).document()
            doc = {
                **task,
                "id": ref.id,
                "ownerId": user_id,
                "syllabusId": syllabus_id,
                "createdAt": firestore.SERVER_TIMESTAMP,
                "updatedAt": firestore.SERVER_TIMESTAMP,
            }
            ref.set(doc)
            created.append({**task, "id": ref.id, "ownerId": user_id, "syllabusId": syllabus_id})
        return created

    def list_revision_tasks(self, *, user_id: str) -> list[dict[str, Any]]:
        snaps = self._tasks_col(user_id).limit(50).stream()
        items = []
        for s in snaps:
            d = s.to_dict() or {}
            d["id"] = d.get("id", s.id)
            d["createdAt"] = _iso(d.get("createdAt"))
            items.append(d)
        items.sort(key=lambda x: str(x.get("dueDate", "")))
        return items

    def review_revision_task(
        self, *, task_id: str, user_id: str, quality: int
    ) -> dict[str, Any] | None:
        ref = self._tasks_col(user_id).document(task_id)
        snap = ref.get()
        if not snap.exists:
            return None
        d = snap.to_dict() or {}
        if d.get("ownerId") != user_id:
            raise PermissionError("You do not have access to this revision task.")

        next_sr = compute_next_review(
            quality=quality,
            previous_interval_days=int(d.get("intervalDays", 1) or 1),
            previous_ease_factor=float(d.get("easeFactor", 2.5) or 2.5),
            repetitions=int(d.get("repetitions", 0) or 0),
        )
        updates = {
            **next_sr,
            "status": "completed" if quality >= 4 else "pending",
            "updatedAt": firestore.SERVER_TIMESTAMP,
        }
        ref.update(updates)
        return {**d, **updates, "id": task_id, "updatedAt": datetime.now(UTC).isoformat()}
