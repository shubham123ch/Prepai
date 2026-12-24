import math
from typing import Any

from google.cloud import firestore
from google.cloud.firestore_v1 import Client as FirestoreClient

from app.ai.providers.base import VectorChunk, VectorStore


def _cosine_similarity(a: list[float], b: list[float]) -> float:
    if not a or not b or len(a) != len(b):
        return 0.0
    dot = sum(x * y for x, y in zip(a, b, strict=False))
    norm_a = math.sqrt(sum(x * x for x in a))
    norm_b = math.sqrt(sum(y * y for y in b))
    if norm_a == 0.0 or norm_b == 0.0:
        return 0.0
    return dot / (norm_a * norm_b)


class FirestoreVectorStore(VectorStore):
    """Firestore-backed VectorStore using exact cosine ranking on filtered candidate chunks.

    Enforces ownerId pre-filtering on every query so one student's syllabus chunks can
    never be retrieved for another user. Works identically in the local Firestore Emulator
    and can swap its query path to native Firestore Vector Search (`find_nearest`) or
    Vertex AI Vector Search in production without changing callers.
    """

    def __init__(self, db: FirestoreClient, collection_name: str = "syllabusChunks") -> None:
        self._db = db
        self._col = db.collection(collection_name)

    def has_chunk(self, *, chunk_id: str) -> bool:
        return self._col.document(chunk_id).get().exists

    async def upsert(
        self,
        chunk_id: str,
        embedding: list[float],
        text: str,
        metadata: dict[str, Any],
    ) -> None:
        now = firestore.SERVER_TIMESTAMP
        self._col.document(chunk_id).set(
            {
                "id": chunk_id,
                "text": text,
                "embedding": embedding,
                "metadata": metadata,
                "ownerId": metadata.get("ownerId", ""),
                "syllabusId": metadata.get("syllabusId", ""),
                "examId": metadata.get("examId", ""),
                "topicId": metadata.get("topicId", ""),
                "contentHash": metadata.get("contentHash", ""),
                "createdBy": metadata.get("ownerId", "system"),
                "status": "active",
                "version": 1,
                "createdAt": now,
                "updatedAt": now,
            }
        )

    async def query(
        self,
        embedding: list[float],
        *,
        top_k: int = 5,
        filters: dict[str, Any] | None = None,
    ) -> list[VectorChunk]:
        active_filters = filters or {}
        owner_id = active_filters.get("ownerId")
        if not owner_id:
            raise ValueError("VectorStore query requires an ownerId filter.")

        query = self._col.where("ownerId", "==", owner_id)
        for field_name in ("syllabusId", "examId", "topicId"):
            val = active_filters.get(field_name)
            if val:
                query = query.where(field_name, "==", val)

        scored: list[VectorChunk] = []
        for snap in query.limit(500).stream():
            data = snap.to_dict() or {}
            vec = data.get("embedding") or []
            score = _cosine_similarity(embedding, vec)
            scored.append(
                VectorChunk(
                    chunk_id=data.get("id", snap.id),
                    text=data.get("text", ""),
                    metadata=data.get("metadata") or {},
                    score=round(score, 4),
                )
            )

        scored.sort(key=lambda c: c.score, reverse=True)
        return scored[:top_k]

    def delete_for_syllabus(self, *, owner_id: str, syllabus_id: str) -> int:
        query = (
            self._col.where("ownerId", "==", owner_id)
            .where("syllabusId", "==", syllabus_id)
            .limit(500)
        )
        deleted = 0
        for snap in query.stream():
            snap.reference.delete()
            deleted += 1
        return deleted
