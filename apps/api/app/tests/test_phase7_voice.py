from typing import Any

from fastapi.testclient import TestClient

from app.api.v1.router import get_storage, get_syllabus_repo, get_voice_repo, get_voice_tokens
from app.auth.dependencies import AuthenticatedUser, get_current_user
from app.core.config import Settings, get_settings
from app.firestore.voice_repo import VoiceRepository
from app.main import app
from app.voice.token_provider import EphemeralVoiceToken, VoiceTokenProvider


class FakeTokenProvider(VoiceTokenProvider):
    async def mint_ephemeral_token(
        self, *, session_id: str, language: str, system_instruction: str
    ) -> EphemeralVoiceToken:
        return EphemeralVoiceToken(
            token=f"eph_{session_id}_short_lived",
            model="gemini-live-1",
            api_version="v1beta",
            expires_at="2026-12-24T10:00:00+00:00",
        )


class MemoryStorage:
    def __init__(self) -> None:
        self.deleted: list[str] = []

    def delete_object(self, *, path: str) -> None:
        self.deleted.append(path)


class MemoryVoiceRepo(VoiceRepository):
    def __init__(self) -> None:
        self.sessions: dict[str, dict[str, Any]] = {}
        self.turns: dict[str, list[dict[str, Any]]] = {}

    def count_active_sessions(self, *, user_id: str) -> int:
        return sum(
            1 for s in self.sessions.values() if s["ownerId"] == user_id and s["status"] == "active"
        )

    def count_recent_sessions(self, *, user_id: str, window_seconds: int) -> int:
        return sum(1 for s in self.sessions.values() if s["ownerId"] == user_id)

    def create_session(
        self,
        *,
        user_id: str,
        meta: dict[str, Any],
        consent_record: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        sid = f"vs_{len(self.sessions) + 1}"
        rec = {
            **meta,
            "sessionId": sid,
            "ownerId": user_id,
            "status": "active",
            "durationSeconds": 0,
            "transcriptCount": 0,
            "hasTranscript": False,
            "hasAudio": False,
            "recordingStoragePaths": [],
            "startedAt": "2026-12-24T09:00:00+00:00",
        }
        self.sessions[sid] = rec
        self.turns[sid] = []
        return rec

    def get_session(self, *, session_id: str, user_id: str) -> dict[str, Any] | None:
        s = self.sessions.get(session_id)
        if s and s["ownerId"] != user_id:
            raise PermissionError("forbidden")
        return s

    def record_consent(
        self, *, session_id: str, user_id: str, consent: dict[str, Any]
    ) -> dict[str, Any]:
        s = self.get_session(session_id=session_id, user_id=user_id)
        if not s:
            raise KeyError("not found")
        s["recordingConsentGranted"] = bool(consent["accepted"])
        s["consentPolicyVersion"] = consent["policyVersion"]
        return s

    def append_transcript_turn(
        self, *, session_id: str, user_id: str, role: str, text: str
    ) -> dict[str, Any]:
        s = self.get_session(session_id=session_id, user_id=user_id)
        if not s:
            raise KeyError("not found")
        if s["saveMode"] == "none":
            return {"persisted": False, "reason": "STORAGE_MODE_NONE"}
        turn = {"id": f"tr_{len(self.turns[session_id]) + 1}", "role": role, "text": text}
        self.turns[session_id].append(turn)
        s["transcriptCount"] += 1
        s["hasTranscript"] = True
        return {"persisted": True, **turn}

    def complete_session(
        self, *, session_id: str, user_id: str, duration_seconds: int
    ) -> dict[str, Any]:
        s = self.get_session(session_id=session_id, user_id=user_id)
        if not s:
            raise KeyError("not found")
        s["status"] = "completed"
        s["durationSeconds"] = duration_seconds
        return s

    def list_history(self, *, user_id: str, search: str | None = None) -> list[dict[str, Any]]:
        return [
            s for s in self.sessions.values() if s["ownerId"] == user_id and s["saveMode"] != "none"
        ]

    def get_history_detail(self, *, session_id: str, user_id: str) -> dict[str, Any] | None:
        s = self.get_session(session_id=session_id, user_id=user_id)
        if not s:
            return None
        return {"session": s, "transcripts": self.turns[session_id]}

    def delete_session(self, *, session_id: str, user_id: str) -> list[str]:
        s = self.get_session(session_id=session_id, user_id=user_id)
        if not s:
            raise KeyError("not found")
        paths = list(s["recordingStoragePaths"])
        self.sessions.pop(session_id, None)
        self.turns.pop(session_id, None)
        return paths

    def delete_all_for_user(self, *, user_id: str) -> list[str]:
        return []


client = TestClient(app)


def test_voice_privacy_consent_tokens_limits_and_deletion() -> None:
    repo = MemoryVoiceRepo()
    storage = MemoryStorage()

    async def alice() -> AuthenticatedUser:
        return AuthenticatedUser(uid="alice", email="alice@prepai.local")

    app.dependency_overrides[get_current_user] = alice
    app.dependency_overrides[get_syllabus_repo] = lambda: object()
    app.dependency_overrides[get_voice_repo] = lambda: repo
    app.dependency_overrides[get_voice_tokens] = FakeTokenProvider
    app.dependency_overrides[get_storage] = lambda: storage
    app.dependency_overrides[get_settings] = lambda: Settings(
        voice_enable_audio_storage=True, voice_max_concurrent_sessions=2
    )

    try:
        # 1. audio_transcript WITHOUT explicit recording consent MUST fail (400)
        denied = client.post(
            "/api/v1/voice/sessions",
            json={"language": "hinglish", "saveMode": "audio_transcript"},
        )
        assert denied.status_code == 400
        assert denied.json()["error"]["code"] == "RECORDING_CONSENT_REQUIRED"

        # 2. Do Not Save mode creates session and NEVER persists transcripts
        none_s = client.post(
            "/api/v1/voice/sessions",
            json={"language": "en", "saveMode": "none"},
        )
        assert none_s.status_code == 201
        none_id = none_s.json()["sessionId"]
        turn_none = client.post(
            f"/api/v1/voice/sessions/{none_id}/transcripts",
            json={"role": "user", "text": "Should not be stored"},
        )
        assert turn_none.status_code == 200
        assert turn_none.json()["persisted"] is False
        assert repo.turns[none_id] == []

        # 3. Transcript Only mode mints ephemeral token and persists turns
        tr_s = client.post(
            "/api/v1/voice/sessions",
            json={"language": "hinglish", "saveMode": "transcript"},
        )
        assert tr_s.status_code == 201
        tr_id = tr_s.json()["sessionId"]

        tok = client.post(f"/api/v1/voice/sessions/{tr_id}/token")
        assert tok.status_code == 200
        assert tok.json()["token"].startswith("eph_")
        assert "api_key" not in tok.text.lower()

        saved_turn = client.post(
            f"/api/v1/voice/sessions/{tr_id}/transcripts",
            json={"role": "user", "text": "Explain HCF simply"},
        )
        assert saved_turn.status_code == 200 and saved_turn.json()["persisted"] is True

        # 4. Concurrent session cap (2 active) blocks 3rd session
        third = client.post("/api/v1/voice/sessions", json={"language": "en", "saveMode": "none"})
        assert third.status_code == 429
        assert third.json()["error"]["code"] == "CONCURRENT_SESSION_LIMIT"

        # 5. Complete session, verify only transcript-saved session shows in history
        done = client.post(
            f"/api/v1/voice/sessions/{tr_id}/complete",
            json={"durationSeconds": 180},
        )
        assert done.status_code == 200 and done.json()["status"] == "completed"
        hist = client.get("/api/v1/voice/history").json()
        assert len(hist) == 1 and hist[0]["sessionId"] == tr_id

        # 6. Non-allowlisted tool call rejected
        bad_tool = client.post(
            f"/api/v1/voice/sessions/{tr_id}/tools",
            json={"toolName": "execute_arbitrary_sql", "arguments": {}},
        )
        assert bad_tool.status_code == 400

        # 7. Cross-user isolation: Bob gets 403
        async def bob() -> AuthenticatedUser:
            return AuthenticatedUser(uid="bob", email="bob@prepai.local")

        app.dependency_overrides[get_current_user] = bob
        assert client.get(f"/api/v1/voice/history/{tr_id}").status_code == 403
        assert client.delete(f"/api/v1/voice/history/{tr_id}").status_code == 403

        # 8. Alice deletes session + recorded storage object
        app.dependency_overrides[get_current_user] = alice
        repo.sessions[tr_id]["recordingStoragePaths"] = ["users/alice/voice-recordings/vs_2/a.pcm"]
        del_res = client.delete(f"/api/v1/voice/history/{tr_id}")
        assert del_res.status_code == 200 and del_res.json()["deletedRecordings"] == 1
        assert storage.deleted == ["users/alice/voice-recordings/vs_2/a.pcm"]
    finally:
        app.dependency_overrides.clear()
