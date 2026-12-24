from typing import Any

from fastapi.testclient import TestClient

from app.ai.providers.base import AIProvider, GenerationResult, VectorChunk, VectorStore
from app.ai.rag.chunker import build_syllabus_chunks, split_text_with_overlap
from app.ai.retrieval.firestore_vector_store import _cosine_similarity
from app.api.v1.router import get_ai, get_content_repo, get_syllabus_repo, get_vector_store
from app.auth.dependencies import AuthenticatedUser, get_current_user
from app.firestore.content_repo import ContentRepository
from app.main import app


class FakeAIProvider(AIProvider):
    def __init__(self) -> None:
        self.generate_calls = 0
        self.embed_calls = 0

    async def generate_text(
        self,
        prompt: str,
        *,
        system_instruction: str | None = None,
        temperature: float = 0.2,
    ) -> GenerationResult:
        self.generate_calls += 1
        if "Return ONLY valid JSON" in prompt:
            return GenerationResult(
                text=(
                    '[{"front": "HCF x LCM = ?", "back": "Product of two numbers", '
                    '"hint": "2 nums"}]'
                ),
                model="mock-gemini-3.8-flash",
                input_tokens=120,
                output_tokens=45,
            )
        return GenerationResult(
            text="## Number System Notes\n- Divisibility rules grounded in syllabus.",
            model="mock-gemini-3.8-flash",
            input_tokens=150,
            output_tokens=90,
        )

    async def embed_texts(self, texts: list[str]) -> list[list[float]]:
        self.embed_calls += 1
        # Deterministic 3D unit-ish vector based on keywords for repeatable similarity ranking
        vecs: list[list[float]] = []
        for t in texts:
            low = t.lower()
            vecs.append(
                [
                    1.0 if "number" in low or "hcf" in low else 0.1,
                    1.0 if "polity" in low or "constitution" in low else 0.1,
                    0.5,
                ]
            )
        return vecs


class MemoryVectorStore(VectorStore):
    def __init__(self) -> None:
        self.rows: dict[str, dict[str, Any]] = {}

    async def upsert(
        self,
        chunk_id: str,
        embedding: list[float],
        text: str,
        metadata: dict[str, Any],
    ) -> None:
        self.rows[chunk_id] = {
            "id": chunk_id,
            "embedding": embedding,
            "text": text,
            "metadata": metadata,
        }

    async def query(
        self,
        embedding: list[float],
        *,
        top_k: int = 5,
        filters: dict[str, Any] | None = None,
    ) -> list[VectorChunk]:
        f = filters or {}
        owner = f.get("ownerId")
        scored: list[VectorChunk] = []
        for row in self.rows.values():
            meta = row["metadata"]
            if owner and meta.get("ownerId") != owner:
                continue
            if f.get("syllabusId") and meta.get("syllabusId") != f["syllabusId"]:
                continue
            scored.append(
                VectorChunk(
                    chunk_id=row["id"],
                    text=row["text"],
                    metadata=meta,
                    score=round(_cosine_similarity(embedding, row["embedding"]), 4),
                )
            )
        scored.sort(key=lambda c: c.score, reverse=True)
        return scored[:top_k]


class MemoryContentRepo(ContentRepository):
    def __init__(self) -> None:
        self.items: dict[str, dict[str, Any]] = {}

    def find_cached(self, *, owner_id: str, cache_key: str) -> dict[str, Any] | None:
        matches = [
            x
            for x in self.items.values()
            if x["ownerId"] == owner_id and x["cacheKey"] == cache_key
        ]
        return max(matches, key=lambda x: x["version"]) if matches else None

    def save_generated(self, *, record: dict[str, Any]) -> dict[str, Any]:
        prev = self.find_cached(owner_id=record["ownerId"], cache_key=record["cacheKey"])
        cid = f"gen_{len(self.items) + 1}"
        item = {**record, "id": cid, "version": (prev["version"] + 1) if prev else 1}
        self.items[cid] = item
        return item

    def list_items(
        self,
        *,
        owner_id: str,
        syllabus_id: str | None = None,
        topic_id: str | None = None,
        kind: str | None = None,
    ) -> list[dict[str, Any]]:
        out = [x for x in self.items.values() if x["ownerId"] == owner_id]
        if syllabus_id:
            out = [x for x in out if x["syllabusId"] == syllabus_id]
        if kind:
            out = [x for x in out if x["kind"] == kind]
        return out

    def get_item(self, *, content_id: str, owner_id: str) -> dict[str, Any] | None:
        item = self.items.get(content_id)
        if item and item["ownerId"] != owner_id:
            raise PermissionError("forbidden")
        return item

    def delete_item(self, *, content_id: str, owner_id: str) -> bool:
        item = self.get_item(content_id=content_id, owner_id=owner_id)
        if not item:
            return False
        self.items.pop(content_id, None)
        return True


class StaticSyllabusRepo:
    def __init__(self) -> None:
        self.syl = {
            "id": "syl_1",
            "ownerId": "alice",
            "title": "SSC Quant",
            "examId": "ssc-cgl",
            "version": 1,
        }
        self.tree = [
            {
                "id": "subj_1",
                "name": "Quantitative Aptitude",
                "sourcePages": [1],
                "chapters": [
                    {
                        "id": "chap_1",
                        "title": "Arithmetic",
                        "sourcePages": [1],
                        "topics": [
                            {
                                "id": "topic_1",
                                "title": "Number System",
                                "subtopics": ["HCF", "LCM", "Divisibility"],
                                "sourcePages": [1],
                                "sourceSnippet": "Number System: HCF, LCM, Divisibility",
                            },
                            {
                                "id": "topic_2",
                                "title": "Indian Polity Basics",
                                "subtopics": ["Constitution"],
                                "sourcePages": [2],
                                "sourceSnippet": "Indian Polity Basics: Constitution",
                            },
                        ],
                    }
                ],
            }
        ]

    def get_syllabus(self, *, syllabus_id: str, owner_id: str) -> dict | None:
        if syllabus_id != "syl_1":
            return None
        if owner_id != "alice":
            raise PermissionError("forbidden")
        return self.syl

    def get_syllabus_tree(self, *, syllabus_id: str, owner_id: str) -> list[dict]:
        return self.tree


client = TestClient(app)


def test_chunker_overlap_and_deduplication() -> None:
    pieces = split_text_with_overlap("word " * 250, chunk_size=200, overlap=40)
    assert len(pieces) >= 6
    chunks = build_syllabus_chunks(
        owner_id="alice",
        syllabus={"id": "syl_1", "title": "Test", "examId": "ssc-cgl"},
        subjects=StaticSyllabusRepo().tree,
    )
    assert len(chunks) == 2
    assert chunks[0].metadata["sourcePages"] == [1]


def test_rag_index_search_generate_cache_flashcards_and_isolation() -> None:
    ai = FakeAIProvider()
    vs = MemoryVectorStore()
    content_repo = MemoryContentRepo()
    syl_repo = StaticSyllabusRepo()

    async def alice() -> AuthenticatedUser:
        return AuthenticatedUser(uid="alice", email="alice@prepai.local")

    app.dependency_overrides[get_current_user] = alice
    app.dependency_overrides[get_ai] = lambda: ai
    app.dependency_overrides[get_vector_store] = lambda: vs
    app.dependency_overrides[get_content_repo] = lambda: content_repo
    app.dependency_overrides[get_syllabus_repo] = lambda: syl_repo

    try:
        # 1. Index syllabus chunks into VectorStore
        idx = client.post("/api/v1/syllabus/syl_1/index")
        assert idx.status_code == 200
        assert idx.json()["indexedChunks"] == 2

        # 2. Semantic search ranks Number System first
        search = client.get("/api/v1/content/search?q=HCF+and+number+system&syllabusId=syl_1")
        assert search.status_code == 200
        hits = search.json()["results"]
        assert len(hits) == 2
        assert hits[0]["metadata"]["topicId"] == "topic_1"

        # 3. Generate short notes (first call hits provider; second call uses cache)
        gen1 = client.post(
            "/api/v1/content/generate",
            json={
                "syllabusId": "syl_1",
                "topicId": "topic_1",
                "kind": "short_notes",
                "language": "hinglish",
                "difficulty": "intermediate",
            },
        )
        assert gen1.status_code == 200
        assert gen1.json()["cached"] is False
        assert gen1.json()["inputTokens"] == 150
        assert ai.generate_calls == 1

        gen2 = client.post(
            "/api/v1/content/generate",
            json={
                "syllabusId": "syl_1",
                "topicId": "topic_1",
                "kind": "short_notes",
                "language": "hinglish",
                "difficulty": "intermediate",
            },
        )
        assert gen2.status_code == 200
        assert gen2.json()["cached"] is True
        assert ai.generate_calls == 1  # Served from cache without burning tokens!

        # 4. Generate flashcards deck (JSON parsed cleanly)
        fc = client.post(
            "/api/v1/content/generate",
            json={
                "syllabusId": "syl_1",
                "topicId": "topic_1",
                "kind": "flashcards",
                "language": "en",
                "difficulty": "beginner",
            },
        )
        assert fc.status_code == 200
        assert len(fc.json()["flashcards"]) == 1
        assert fc.json()["flashcards"][0]["front"] == "HCF x LCM = ?"

        # 5. Cross-user isolation: Bob gets 0 search hits and 403 on Alice's note
        async def bob() -> AuthenticatedUser:
            return AuthenticatedUser(uid="bob", email="bob@prepai.local")

        app.dependency_overrides[get_current_user] = bob
        assert client.get("/api/v1/content/search?q=number").json()["results"] == []
        assert client.get(f"/api/v1/content/{gen1.json()['id']}").status_code == 403
    finally:
        app.dependency_overrides.clear()
