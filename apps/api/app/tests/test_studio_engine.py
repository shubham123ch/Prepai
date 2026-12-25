from fastapi.testclient import TestClient

from app.ai.exam_studio import (
    NOTE_SECTION_KEYS,
    QUESTION_TYPES,
    resolve_api_key,
    safe_json_parse,
)
from app.core.config import Settings
from app.main import app

client = TestClient(app)


def test_studio_definitions_match_examcracker_depth() -> None:
    assert len(NOTE_SECTION_KEYS) == 16
    assert len(QUESTION_TYPES) == 10
    assert "assertion_reason" in QUESTION_TYPES
    assert "match" in QUESTION_TYPES
    assert "scenario" in QUESTION_TYPES


def test_safe_json_parse_handles_fences_and_prose() -> None:
    raw = 'Here is your output:\n```json\n{"ok": true, "count": 3}\n```\nDone.'
    assert safe_json_parse(raw, {}) == {"ok": True, "count": 3}
    assert safe_json_parse("not json at all", {"fallback": 1}) == {"fallback": 1}


def test_resolve_api_key_prefers_byok_override() -> None:
    settings = Settings(prepai_raw_gemini_api_key="server_key_placeholder_12345")
    assert resolve_api_key(settings, "AIzaSyOverrideKeyForSession123456789") == (
        "AIzaSyOverrideKeyForSession123456789"
    )
    assert resolve_api_key(settings, "") == "server_key_placeholder_12345"


def test_studio_status_and_auth_guards() -> None:
    st = client.get("/api/v1/studio/status")
    assert st.status_code == 200
    assert st.json()["supportsByokHeader"] is True

    for method, path in [
        ("GET", "/api/v1/studio/notes"),
        ("GET", "/api/v1/studio/questions"),
        ("GET", "/api/v1/studio/pyq"),
        ("GET", "/api/v1/studio/revision-packs"),
        ("GET", "/api/v1/studio/mock-interview/sessions"),
        ("GET", "/api/v1/studio/coverage"),
        ("POST", "/api/v1/studio/mock-interview/turn"),
    ]:
        res = client.request(method, path, json={} if method == "POST" else None)
        assert res.status_code == 401, f"{method} {path} returned {res.status_code}"
