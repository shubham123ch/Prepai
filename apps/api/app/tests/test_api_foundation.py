from typing import Any

from fastapi.testclient import TestClient

from app.api.v1.router import (
    get_content_repo,
    get_quiz_repo,
    get_storage,
    get_syllabus_repo,
    get_tutor_repo,
    get_user_repo,
    get_vector_store,
    get_voice_repo,
)
from app.auth.dependencies import AuthenticatedUser, get_current_user
from app.core.config import Settings
from app.firestore.user_repo import UserRepository
from app.main import app


class FakeUserRepo(UserRepository):
    def __init__(self) -> None:
        self.profiles: dict[str, dict[str, Any]] = {}
        self.deleted_uids: list[str] = []

    def get_or_create_profile(self, *, uid: str, email: str, display_name: str) -> dict[str, Any]:
        if uid not in self.profiles:
            self.profiles[uid] = {
                "id": uid,
                "createdBy": uid,
                "email": email,
                "displayName": display_name or "Student",
                "preferredLanguage": "en",
                "targetExamId": None,
                "targetExamDate": None,
                "dailyStudyMinutes": 120,
                "status": "active",
                "version": 1,
                "createdAt": "2026-12-24T00:00:00+00:00",
                "updatedAt": "2026-12-24T00:00:00+00:00",
            }
        return dict(self.profiles[uid])

    def update_profile(self, *, uid: str, updates: dict[str, Any]) -> dict[str, Any]:
        profile = self.profiles[uid]
        profile.update(updates)
        profile["version"] = int(profile["version"]) + 1
        return dict(profile)

    def get_dashboard_counts(self, *, uid: str) -> dict[str, Any]:
        profile = self.profiles.get(uid)
        return {
            "hasPersistedData": bool(profile and profile.get("targetExamId")),
            "selectedExamName": profile.get("targetExamId") if profile else None,
            "selectedSyllabusName": None,
            "overallCompletionPercent": None,
            "studyMinutesToday": None,
            "learningStreakDays": None,
            "weakTopicsCount": None,
            "upcomingRevisionsCount": None,
            "profile": dict(profile) if profile else None,
            "phaseNote": "Connected to Firestore.",
            "generatedAt": "2026-12-24T00:00:00+00:00",
        }

    def delete_user_data(self, *, uid: str) -> int:
        self.deleted_uids.append(uid)
        return 1 if self.profiles.pop(uid, None) else 0


client = TestClient(app)


def test_health_endpoint() -> None:
    response = client.get("/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["service"] == "prepai-api"
    assert "X-Request-ID" in response.headers


def test_meta_endpoint_exposes_no_secrets() -> None:
    response = client.get("/api/v1/meta")
    assert response.status_code == 200
    body = response.json()
    assert body["appName"] == "PrepAI"
    assert body["phase"] == 10
    assert {lang["code"] for lang in body["supportedLanguages"]} == {"en", "hi", "hinglish"}
    assert "gemini_api_key" not in str(body).lower()


def test_voice_config_defaults_to_none_storage() -> None:
    response = client.get("/api/v1/voice/config")
    assert response.status_code == 200
    body = response.json()
    assert body["defaultSaveMode"] == "none"
    assert body["audioStorageAllowed"] is False


def test_protected_endpoints_fail_closed_without_auth() -> None:
    for method, path in [
        ("GET", "/api/v1/users/me"),
        ("PATCH", "/api/v1/users/me"),
        ("DELETE", "/api/v1/users/me"),
        ("POST", "/api/v1/exams"),
        ("GET", "/api/v1/syllabus"),
        ("GET", "/api/v1/dashboard"),
        ("GET", "/api/v1/analytics"),
        ("GET", "/api/v1/study-plans"),
        ("GET", "/api/v1/revision-tasks"),
        ("GET", "/api/v1/voice/history"),
        ("POST", "/api/v1/voice/sessions"),
    ]:
        res = client.request(method, path, json={} if method in ("POST", "PATCH") else None)
        assert res.status_code == 401, f"{method} {path} returned {res.status_code}"
        assert res.json()["error"]["code"] == "AUTH_REQUIRED"


def test_authenticated_profile_lifecycle_and_ownership(monkeypatch) -> None:
    fake_repo = FakeUserRepo()
    deleted_auth_uids: list[str] = []

    async def fake_user() -> AuthenticatedUser:
        return AuthenticatedUser(
            uid="user-alice",
            email="alice@prepai.local",
            display_name="Alice",
            email_verified=False,
        )

    class EmptySyllabusRepo:
        def list_user_syllabuses(self, *, owner_id: str) -> list[dict]:
            return []

    class NoopStorage:
        def delete_object(self, *, path: str) -> None:
            return None

    class EmptyContentRepo:
        def list_items(self, *, owner_id: str) -> list[dict]:
            return []

    class NoopVectorStore:
        pass

    class EmptyQuizRepo:
        def delete_user_quizzes(self, *, owner_id: str) -> int:
            return 0

    class EmptyTutorRepo:
        def delete_all_for_user(self, *, owner_id: str) -> int:
            return 0

    class EmptyVoiceRepo:
        def delete_all_for_user(self, *, user_id: str) -> list[str]:
            return []

    monkeypatch.setattr("app.api.v1.router.delete_auth_user", deleted_auth_uids.append)
    app.dependency_overrides[get_current_user] = fake_user
    app.dependency_overrides[get_user_repo] = lambda: fake_repo
    app.dependency_overrides[get_syllabus_repo] = EmptySyllabusRepo
    app.dependency_overrides[get_storage] = NoopStorage
    app.dependency_overrides[get_content_repo] = EmptyContentRepo
    app.dependency_overrides[get_vector_store] = NoopVectorStore
    app.dependency_overrides[get_quiz_repo] = EmptyQuizRepo
    app.dependency_overrides[get_tutor_repo] = EmptyTutorRepo
    app.dependency_overrides[get_voice_repo] = EmptyVoiceRepo

    try:
        me = client.get("/api/v1/users/me")
        assert me.status_code == 200
        assert me.json()["id"] == "user-alice"
        assert me.json()["version"] == 1

        patched = client.patch(
            "/api/v1/users/me",
            json={
                "displayName": "Alice Patel",
                "preferredLanguage": "hinglish",
                "targetExamId": "SSC CGL",
                "dailyStudyMinutes": 180,
            },
        )
        assert patched.status_code == 200
        body = patched.json()
        assert body["displayName"] == "Alice Patel"
        assert body["preferredLanguage"] == "hinglish"
        assert body["version"] == 2

        dash = client.get("/api/v1/dashboard")
        assert dash.status_code == 200
        assert dash.json()["selectedExamName"] == "SSC CGL"
        assert dash.json()["hasPersistedData"] is True

        # Reject invalid language
        bad = client.patch("/api/v1/users/me", json={"preferredLanguage": "xx"})
        assert bad.status_code == 422

        # Delete account & data
        deleted = client.delete("/api/v1/users/me")
        assert deleted.status_code == 200
        assert deleted.json()["deleted"] is True
        assert fake_repo.deleted_uids == ["user-alice"]
        assert deleted_auth_uids == ["user-alice"]
    finally:
        app.dependency_overrides.clear()


def test_config_rejects_audio_storage_as_default() -> None:
    try:
        Settings(default_conversation_save_mode="audio_transcript")  # type: ignore[arg-type]
        raise AssertionError("Expected ValidationError for audio_transcript default")
    except ValueError as exc:
        assert "audio_transcript" in str(exc)
