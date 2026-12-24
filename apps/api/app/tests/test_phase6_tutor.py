from typing import Any

from fastapi.testclient import TestClient

from app.ai.providers.base import AIProvider, GenerationResult, VectorChunk, VectorStore
from app.api.v1.router import get_ai, get_syllabus_repo, get_tutor_repo, get_vector_store
from app.auth.dependencies import AuthenticatedUser, get_current_user
from app.firestore.tutor_repo import TutorRepository
from app.main import app


class FakeTutorAI(AIProvider):
    def __init__(self) -> None:
        self.last_prompt = ""

    async def generate_text(
        self,
        prompt: str,
        *,
        system_instruction: str | None = None,
        temperature: float = 0.2,
    ) -> GenerationResult:
        self.last_prompt = prompt
        if "Do NOT reveal the full final answer" in prompt:
            text = "Hint: Remember the relation between HCF, LCM, and the product of two numbers."
        else:
            text = "[From Syllabus] HCF x LCM = a x b. [Supplementary] Works for two integers only."
        return GenerationResult(
            text=text, model="mock-gemini-3.8-flash", input_tokens=110, output_tokens=40
        )

    async def embed_texts(self, texts: list[str]) -> list[list[float]]:
        return [[1.0, 0.0] for _ in texts]


class StubVectorStore(VectorStore):
    async def upsert(
        self, chunk_id: str, embedding: list[float], text: str, metadata: dict[str, Any]
    ) -> None:
        return None

    async def query(
        self,
        embedding: list[float],
        *,
        top_k: int = 5,
        filters: dict[str, Any] | None = None,
    ) -> list[VectorChunk]:
        if (filters or {}).get("ownerId") != "alice":
            return []
        return [
            VectorChunk(
                chunk_id="chk_1",
                text="HCF x LCM = Product of two numbers",
                metadata={"ownerId": "alice", "topicTitle": "HCF & LCM", "sourcePages": [1]},
                score=0.98,
            )
        ]


class MemoryTutorRepo(TutorRepository):
    def __init__(self) -> None:
        self.convs: dict[str, dict[str, Any]] = {}
        self.msgs: dict[str, list[dict[str, Any]]] = {}

    def create_conversation(self, *, owner_id: str, meta: dict[str, Any]) -> dict[str, Any]:
        cid = f"conv_{len(self.convs) + 1}"
        rec = {
            **meta,
            "id": cid,
            "ownerId": owner_id,
            "messageCount": 0,
            "lastMessagePreview": "",
        }
        self.convs[cid] = rec
        self.msgs[cid] = []
        return rec

    def list_conversations(
        self, *, owner_id: str, search: str | None = None
    ) -> list[dict[str, Any]]:
        out = [c for c in self.convs.values() if c["ownerId"] == owner_id]
        if search:
            q = search.lower()
            out = [
                c for c in out if q in c["title"].lower() or q in c["lastMessagePreview"].lower()
            ]
        return out

    def get_conversation(self, *, conversation_id: str, owner_id: str) -> dict[str, Any] | None:
        c = self.convs.get(conversation_id)
        if c and c["ownerId"] != owner_id:
            raise PermissionError("forbidden")
        return c

    def list_messages(
        self, *, conversation_id: str, owner_id: str, limit: int = 50
    ) -> list[dict[str, Any]]:
        if self.get_conversation(conversation_id=conversation_id, owner_id=owner_id) is None:
            raise KeyError("not found")
        return list(self.msgs[conversation_id])[-limit:]

    def append_message(
        self,
        *,
        conversation_id: str,
        owner_id: str,
        role: str,
        mode: str,
        content: str,
        citations: list[dict[str, Any]] | None = None,
        model: str = "",
        input_tokens: int = 0,
        output_tokens: int = 0,
    ) -> dict[str, Any]:
        c = self.get_conversation(conversation_id=conversation_id, owner_id=owner_id)
        assert c is not None
        mid = f"msg_{len(self.msgs[conversation_id]) + 1}"
        m = {
            "id": mid,
            "conversationId": conversation_id,
            "ownerId": owner_id,
            "role": role,
            "mode": mode,
            "content": content,
            "citations": citations or [],
            "model": model,
            "inputTokens": input_tokens,
            "outputTokens": output_tokens,
        }
        self.msgs[conversation_id].append(m)
        c["messageCount"] += 1
        c["lastMessagePreview"] = content[:140]
        return m

    def delete_conversation(self, *, conversation_id: str, owner_id: str) -> bool:
        c = self.get_conversation(conversation_id=conversation_id, owner_id=owner_id)
        if not c:
            return False
        self.convs.pop(conversation_id, None)
        self.msgs.pop(conversation_id, None)
        return True

    def delete_all_for_user(self, *, owner_id: str) -> int:
        return 0


class StubSyllabusRepo:
    def get_syllabus(self, *, syllabus_id: str, owner_id: str) -> dict | None:
        return {"id": syllabus_id, "ownerId": owner_id, "title": "SSC Quant", "examId": "ssc-cgl"}

    def get_syllabus_tree(self, *, syllabus_id: str, owner_id: str) -> list[dict]:
        return [
            {
                "id": "s1",
                "name": "Quant",
                "chapters": [
                    {
                        "id": "c1",
                        "title": "Numbers",
                        "topics": [{"id": "t1", "title": "HCF & LCM"}],
                    }
                ],
            }
        ]


client = TestClient(app)


def test_tutor_multiturn_rag_citations_hint_search_and_isolation() -> None:
    ai = FakeTutorAI()
    repo = MemoryTutorRepo()

    async def alice() -> AuthenticatedUser:
        return AuthenticatedUser(uid="alice", email="alice@prepai.local")

    app.dependency_overrides[get_current_user] = alice
    app.dependency_overrides[get_ai] = lambda: ai
    app.dependency_overrides[get_tutor_repo] = lambda: repo
    app.dependency_overrides[get_syllabus_repo] = lambda: StubSyllabusRepo()
    app.dependency_overrides[get_vector_store] = lambda: StubVectorStore()

    try:
        conv = client.post(
            "/api/v1/tutor/conversations",
            json={"syllabusId": "syl_1", "topicId": "t1", "language": "hinglish"},
        )
        assert conv.status_code == 201
        cid = conv.json()["id"]
        assert conv.json()["topicTitle"] == "HCF & LCM"

        # Turn 1: explain mode with RAG citation
        turn1 = client.post(
            f"/api/v1/tutor/conversations/{cid}/messages",
            json={"content": "Explain HCF and LCM product rule", "mode": "explain"},
        )
        assert turn1.status_code == 200
        a1 = turn1.json()["assistantMessage"]
        assert "[From Syllabus]" in a1["content"]
        assert a1["citations"][0]["sourcePages"] == [1]

        # Turn 2: hint mode carries prior turn in context prompt
        turn2 = client.post(
            f"/api/v1/tutor/conversations/{cid}/messages",
            json={"content": "Give me a hint for HCF=4, LCM=48, one num=12", "mode": "hint"},
        )
        assert turn2.status_code == 200
        assert "Explain HCF and LCM product rule" in ai.last_prompt
        assert turn2.json()["assistantMessage"]["content"].startswith("Hint:")

        # Search finds conversation
        found = client.get("/api/v1/tutor/conversations?q=HCF")
        assert found.status_code == 200 and len(found.json()) == 1

        # Cross-user isolation: Bob gets 403
        async def bob() -> AuthenticatedUser:
            return AuthenticatedUser(uid="bob", email="bob@prepai.local")

        app.dependency_overrides[get_current_user] = bob
        assert client.get(f"/api/v1/tutor/conversations/{cid}").status_code == 403
        assert (
            client.post(
                f"/api/v1/tutor/conversations/{cid}/messages",
                json={"content": "sneak in"},
            ).status_code
            == 403
        )

        # Alice deletes conversation
        app.dependency_overrides[get_current_user] = alice
        assert client.delete(f"/api/v1/tutor/conversations/{cid}").status_code == 200
        assert client.get("/api/v1/tutor/conversations").json() == []
    finally:
        app.dependency_overrides.clear()
