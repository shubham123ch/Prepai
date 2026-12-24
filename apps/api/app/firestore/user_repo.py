from abc import ABC, abstractmethod
from datetime import UTC, datetime
from typing import Any

from google.cloud import firestore
from google.cloud.firestore_v1 import Client as FirestoreClient

USER_SUBCOLLECTIONS = (
    "preferences",
    "enrollments",
    "studySessions",
    "progress",
    "bookmarks",
    "studyPlans",
    "revisionTasks",
    "quizAttempts",
)


def _serialize_timestamp(value: Any) -> str:
    if isinstance(value, datetime):
        return value.astimezone(UTC).isoformat()
    if isinstance(value, str):
        return value
    return datetime.now(UTC).isoformat()


def _normalize_profile(doc_data: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": doc_data["id"],
        "email": doc_data.get("email", ""),
        "displayName": doc_data.get("displayName", "Student"),
        "preferredLanguage": doc_data.get("preferredLanguage", "en"),
        "targetExamId": doc_data.get("targetExamId"),
        "targetExamDate": doc_data.get("targetExamDate"),
        "dailyStudyMinutes": int(doc_data.get("dailyStudyMinutes", 120)),
        "createdBy": doc_data.get("createdBy", doc_data["id"]),
        "status": doc_data.get("status", "active"),
        "version": int(doc_data.get("version", 1)),
        "createdAt": _serialize_timestamp(doc_data.get("createdAt")),
        "updatedAt": _serialize_timestamp(doc_data.get("updatedAt")),
    }


class UserRepository(ABC):
    @abstractmethod
    def get_or_create_profile(
        self,
        *,
        uid: str,
        email: str,
        display_name: str,
    ) -> dict[str, Any]:
        raise NotImplementedError

    @abstractmethod
    def update_profile(self, *, uid: str, updates: dict[str, Any]) -> dict[str, Any]:
        raise NotImplementedError

    @abstractmethod
    def get_dashboard_counts(self, *, uid: str) -> dict[str, Any]:
        raise NotImplementedError

    @abstractmethod
    def delete_user_data(self, *, uid: str) -> int:
        raise NotImplementedError


class FirestoreUserRepository(UserRepository):
    def __init__(self, db: FirestoreClient) -> None:
        self._db = db

    def _user_ref(self, uid: str):
        return self._db.collection("users").document(uid)

    def get_or_create_profile(
        self,
        *,
        uid: str,
        email: str,
        display_name: str,
    ) -> dict[str, Any]:
        ref = self._user_ref(uid)
        snap = ref.get()
        if snap.exists:
            data = snap.to_dict() or {}
            # Defensive ownership check (Admin SDK bypasses Firestore Security Rules)
            if data.get("id") != uid or data.get("createdBy") != uid:
                raise PermissionError("Profile ownership mismatch.")
            return _normalize_profile(data)

        now = firestore.SERVER_TIMESTAMP
        safe_name = (display_name or email.split("@")[0] or "Student").strip()[:100]
        payload: dict[str, Any] = {
            "id": uid,
            "createdBy": uid,
            "createdAt": now,
            "updatedAt": now,
            "email": email,
            "displayName": safe_name,
            "preferredLanguage": "en",
            "targetExamId": None,
            "targetExamDate": None,
            "dailyStudyMinutes": 120,
            "status": "active",
            "version": 1,
        }
        ref.set(payload)
        created = ref.get().to_dict() or payload
        return _normalize_profile(created)

    def update_profile(self, *, uid: str, updates: dict[str, Any]) -> dict[str, Any]:
        ref = self._user_ref(uid)
        snap = ref.get()
        if not snap.exists:
            raise KeyError("User profile does not exist.")

        existing = snap.to_dict() or {}
        if existing.get("id") != uid or existing.get("createdBy") != uid:
            raise PermissionError("Profile ownership mismatch.")

        allowed_fields = {
            "displayName",
            "preferredLanguage",
            "targetExamId",
            "targetExamDate",
            "dailyStudyMinutes",
        }
        safe_updates = {k: v for k, v in updates.items() if k in allowed_fields}
        safe_updates["updatedAt"] = firestore.SERVER_TIMESTAMP
        safe_updates["version"] = int(existing.get("version", 1)) + 1

        ref.update(safe_updates)
        refreshed = ref.get().to_dict() or {}
        return _normalize_profile(refreshed)

    def get_dashboard_counts(self, *, uid: str) -> dict[str, Any]:
        ref = self._user_ref(uid)
        profile_snap = ref.get()
        profile = _normalize_profile(profile_snap.to_dict()) if profile_snap.exists else None

        progress_docs = list(ref.collection("progress").limit(100).stream())
        revision_docs = list(ref.collection("revisionTasks").limit(50).stream())
        session_docs = list(ref.collection("studySessions").limit(50).stream())

        overall_completion: float | None = None
        weak_topics_count: int | None = None
        if progress_docs:
            percents = [
                float((d.to_dict() or {}).get("completionPercent", 0)) for d in progress_docs
            ]
            overall_completion = round(sum(percents) / len(percents), 1)
            weak_topics_count = sum(
                1
                for d in progress_docs
                if float((d.to_dict() or {}).get("accuracyPercent", 100)) < 60
            )

        study_minutes_today: int | None = None
        if session_docs:
            today = datetime.now(UTC).date()
            study_minutes_today = sum(
                int((d.to_dict() or {}).get("durationMinutes", 0))
                for d in session_docs
                if _serialize_timestamp((d.to_dict() or {}).get("createdAt")).startswith(
                    today.isoformat()
                )
            )

        has_data = bool(
            progress_docs
            or revision_docs
            or session_docs
            or (profile and profile.get("targetExamId"))
        )
        return {
            "hasPersistedData": has_data,
            "selectedExamName": profile.get("targetExamId") if profile else None,
            "selectedSyllabusName": None,
            "overallCompletionPercent": overall_completion,
            "studyMinutesToday": study_minutes_today,
            "learningStreakDays": None,
            "weakTopicsCount": weak_topics_count,
            "upcomingRevisionsCount": len(revision_docs) if revision_docs else None,
            "profile": profile,
            "phaseNote": (
                "Connected to Firestore. Upload a syllabus in Phase 3 and take quizzes in Phase 5 "
                "to populate completion, accuracy, and streak analytics."
            ),
            "generatedAt": datetime.now(UTC).isoformat(),
        }

    def delete_user_data(self, *, uid: str) -> int:
        ref = self._user_ref(uid)
        deleted_count = 0

        for sub in USER_SUBCOLLECTIONS:
            col = ref.collection(sub)
            for doc_snap in col.stream():
                # Delete nested responses inside quizAttempts if present
                if sub == "quizAttempts":
                    for resp_snap in doc_snap.reference.collection("responses").stream():
                        resp_snap.reference.delete()
                        deleted_count += 1
                doc_snap.reference.delete()
                deleted_count += 1

        if ref.get().exists:
            ref.delete()
            deleted_count += 1

        return deleted_count
