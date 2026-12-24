import uuid
from abc import ABC, abstractmethod
from datetime import UTC, datetime, timedelta
from typing import Any

from google.cloud import firestore
from google.cloud.firestore_v1 import Client as FirestoreClient


def _iso(value: Any) -> str:
    if isinstance(value, datetime):
        return value.astimezone(UTC).isoformat()
    if isinstance(value, str):
        return value
    return datetime.now(UTC).isoformat()


def _normalize_session(data: dict[str, Any]) -> dict[str, Any]:
    return {
        "sessionId": data["id"],
        "ownerId": data["userId"],
        "examId": data.get("examId"),
        "syllabusId": data.get("syllabusId", ""),
        "topicId": data.get("topicId", ""),
        "topicTitle": data.get("topicTitle", ""),
        "language": data.get("language", "en"),
        "saveMode": data.get("saveMode", "none"),
        "recordingConsentGranted": bool(data.get("recordingConsentGranted", False)),
        "consentPolicyVersion": data.get("consentPolicyVersion", ""),
        "status": data.get("status", "active"),
        "startedAt": _iso(data.get("startedAt") or data.get("createdAt")),
        "endedAt": _iso(data["endedAt"]) if data.get("endedAt") else None,
        "durationSeconds": int(data.get("durationSeconds", 0)),
        "transcriptCount": int(data.get("transcriptCount", 0)),
        "hasTranscript": int(data.get("transcriptCount", 0)) > 0,
        "hasAudio": bool(data.get("hasAudio", False)),
        "recordingStoragePaths": list(data.get("recordingStoragePaths", [])),
    }


class VoiceRepository(ABC):
    @abstractmethod
    def count_active_sessions(self, *, user_id: str) -> int:
        raise NotImplementedError

    @abstractmethod
    def count_recent_sessions(self, *, user_id: str, window_seconds: int) -> int:
        raise NotImplementedError

    @abstractmethod
    def create_session(
        self,
        *,
        user_id: str,
        meta: dict[str, Any],
        consent_record: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        raise NotImplementedError

    @abstractmethod
    def get_session(self, *, session_id: str, user_id: str) -> dict[str, Any] | None:
        raise NotImplementedError

    @abstractmethod
    def record_consent(
        self, *, session_id: str, user_id: str, consent: dict[str, Any]
    ) -> dict[str, Any]:
        raise NotImplementedError

    @abstractmethod
    def append_transcript_turn(
        self, *, session_id: str, user_id: str, role: str, text: str
    ) -> dict[str, Any]:
        raise NotImplementedError

    @abstractmethod
    def complete_session(
        self, *, session_id: str, user_id: str, duration_seconds: int
    ) -> dict[str, Any]:
        raise NotImplementedError

    @abstractmethod
    def list_history(self, *, user_id: str, search: str | None = None) -> list[dict[str, Any]]:
        raise NotImplementedError

    @abstractmethod
    def get_history_detail(self, *, session_id: str, user_id: str) -> dict[str, Any] | None:
        raise NotImplementedError

    @abstractmethod
    def delete_session(self, *, session_id: str, user_id: str) -> list[str]:
        """Delete session + subcollections and return any private storage paths to remove."""
        raise NotImplementedError

    @abstractmethod
    def delete_all_for_user(self, *, user_id: str) -> list[str]:
        raise NotImplementedError


class FirestoreVoiceRepository(VoiceRepository):
    def __init__(self, db: FirestoreClient) -> None:
        self._db = db
        self._sessions = db.collection("voiceSessions")
        self._usage = db.collection("voiceUsage")

    def count_active_sessions(self, *, user_id: str) -> int:
        query = self._sessions.where("userId", "==", user_id).where("status", "==", "active")
        return len(list(query.limit(20).stream()))

    def count_recent_sessions(self, *, user_id: str, window_seconds: int) -> int:
        cutoff = datetime.now(UTC) - timedelta(seconds=window_seconds)
        docs = self._sessions.where("userId", "==", user_id).limit(100).stream()
        count = 0
        for snap in docs:
            data = snap.to_dict() or {}
            started = data.get("startedAt") or data.get("createdAt")
            if isinstance(started, datetime) and started.astimezone(UTC) >= cutoff:
                count += 1
        return count

    def create_session(
        self,
        *,
        user_id: str,
        meta: dict[str, Any],
        consent_record: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        session_id = f"vs_{uuid.uuid4().hex[:12]}"
        now = firestore.SERVER_TIMESTAMP
        ref = self._sessions.document(session_id)
        payload = {
            **meta,
            "id": session_id,
            "userId": user_id,
            "createdBy": user_id,
            "status": "active",
            "version": 1,
            "transcriptCount": 0,
            "hasAudio": False,
            "recordingStoragePaths": [],
            "durationSeconds": 0,
            "startedAt": now,
            "createdAt": now,
            "updatedAt": now,
        }
        ref.set(payload)

        if consent_record is not None:
            consent_id = f"con_{uuid.uuid4().hex[:10]}"
            ref.collection("consents").document(consent_id).set(
                {**consent_record, "id": consent_id, "userId": user_id, "createdAt": now}
            )

        return _normalize_session(ref.get().to_dict() or payload)

    def get_session(self, *, session_id: str, user_id: str) -> dict[str, Any] | None:
        snap = self._sessions.document(session_id).get()
        if not snap.exists:
            return None
        data = snap.to_dict() or {}
        if data.get("userId") != user_id:
            raise PermissionError("You do not have access to this voice session.")
        return _normalize_session(data)

    def record_consent(
        self, *, session_id: str, user_id: str, consent: dict[str, Any]
    ) -> dict[str, Any]:
        session = self.get_session(session_id=session_id, user_id=user_id)
        if session is None:
            raise KeyError("Voice session not found.")
        ref = self._sessions.document(session_id)
        now = firestore.SERVER_TIMESTAMP
        consent_id = f"con_{uuid.uuid4().hex[:10]}"
        ref.collection("consents").document(consent_id).set(
            {**consent, "id": consent_id, "userId": user_id, "createdAt": now}
        )
        updates: dict[str, Any] = {
            "recordingConsentGranted": bool(consent.get("accepted", False)),
            "consentPolicyVersion": consent.get("policyVersion", ""),
            "updatedAt": now,
        }
        ref.update(updates)
        return _normalize_session(ref.get().to_dict() or {})

    def append_transcript_turn(
        self, *, session_id: str, user_id: str, role: str, text: str
    ) -> dict[str, Any]:
        session = self.get_session(session_id=session_id, user_id=user_id)
        if session is None:
            raise KeyError("Voice session not found.")

        # STRICT privacy invariant: never persist transcript text in 'none' mode.
        if session["saveMode"] == "none":
            return {"persisted": False, "reason": "STORAGE_MODE_NONE"}

        ref = self._sessions.document(session_id)
        turn_id = f"tr_{uuid.uuid4().hex[:12]}"
        now = firestore.SERVER_TIMESTAMP
        ref.collection("transcripts").document(turn_id).set(
            {
                "id": turn_id,
                "userId": user_id,
                "role": role,
                "text": text,
                "createdAt": now,
            }
        )
        ref.update(
            {
                "transcriptCount": session["transcriptCount"] + 1,
                "updatedAt": now,
            }
        )
        return {"persisted": True, "id": turn_id, "role": role, "text": text}

    def complete_session(
        self, *, session_id: str, user_id: str, duration_seconds: int
    ) -> dict[str, Any]:
        session = self.get_session(session_id=session_id, user_id=user_id)
        if session is None:
            raise KeyError("Voice session not found.")

        ref = self._sessions.document(session_id)
        now = firestore.SERVER_TIMESTAMP
        safe_duration = max(0, int(duration_seconds))
        ref.update(
            {
                "status": "completed",
                "endedAt": now,
                "durationSeconds": safe_duration,
                "updatedAt": now,
            }
        )
        # Store minimal operational usage record (no transcript or audio content)
        usage_id = f"use_{uuid.uuid4().hex[:12]}"
        self._usage.document(usage_id).set(
            {
                "id": usage_id,
                "userId": user_id,
                "sessionId": session_id,
                "saveMode": session["saveMode"],
                "language": session["language"],
                "durationSeconds": safe_duration,
                "createdAt": now,
            }
        )
        return _normalize_session(ref.get().to_dict() or {})

    def list_history(self, *, user_id: str, search: str | None = None) -> list[dict[str, Any]]:
        docs = self._sessions.where("userId", "==", user_id).limit(100).stream()
        items = [
            _normalize_session(s.to_dict() or {})
            for s in docs
            if (s.to_dict() or {}).get("saveMode", "none") != "none"
        ]
        if search and search.strip():
            q = search.strip().lower()
            items = [
                item
                for item in items
                if q in item["topicTitle"].lower() or q in item["language"].lower()
            ]
        items.sort(key=lambda x: x["startedAt"], reverse=True)
        return items

    def get_history_detail(self, *, session_id: str, user_id: str) -> dict[str, Any] | None:
        session = self.get_session(session_id=session_id, user_id=user_id)
        if session is None:
            return None
        ref = self._sessions.document(session_id)
        turns = [
            {
                "id": (d := s.to_dict() or {})["id"],
                "role": d.get("role", "user"),
                "text": d.get("text", ""),
                "createdAt": _iso(d.get("createdAt")),
            }
            for s in ref.collection("transcripts").limit(200).stream()
        ]
        turns.sort(key=lambda t: t["createdAt"])
        return {"session": session, "transcripts": turns}

    def delete_session(self, *, session_id: str, user_id: str) -> list[str]:
        session = self.get_session(session_id=session_id, user_id=user_id)
        if session is None:
            raise KeyError("Voice session not found.")
        ref = self._sessions.document(session_id)
        storage_paths = list(session.get("recordingStoragePaths", []))
        for sub in ("consents", "transcripts", "recordings"):
            for snap in ref.collection(sub).stream():
                data = snap.to_dict() or {}
                if sub == "recordings" and data.get("storagePath"):
                    storage_paths.append(data["storagePath"])
                snap.reference.delete()
        ref.delete()
        return storage_paths

    def delete_all_for_user(self, *, user_id: str) -> list[str]:
        paths: list[str] = []
        for snap in self._sessions.where("userId", "==", user_id).limit(200).stream():
            paths.extend(self.delete_session(session_id=snap.id, user_id=user_id))
        return paths
