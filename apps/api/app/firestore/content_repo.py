import hashlib
import uuid
from abc import ABC, abstractmethod
from datetime import UTC, datetime
from typing import Any

from google.cloud import firestore
from google.cloud.firestore_v1 import Client as FirestoreClient


def _iso(value: Any) -> str:
    if isinstance(value, datetime):
        return value.astimezone(UTC).isoformat()
    if isinstance(value, str):
        return value
    return datetime.now(UTC).isoformat()


def make_cache_key(
    *,
    owner_id: str,
    syllabus_id: str,
    topic_id: str,
    kind: str,
    language: str,
    difficulty: str,
    syllabus_version: int,
) -> str:
    raw = f"{owner_id}:{syllabus_id}:{topic_id}:{kind}:{language}:{difficulty}:v{syllabus_version}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:24]


def _normalize_item(data: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": data["id"],
        "ownerId": data["ownerId"],
        "cacheKey": data.get("cacheKey", ""),
        "syllabusId": data.get("syllabusId", ""),
        "examId": data.get("examId"),
        "subjectId": data.get("subjectId", ""),
        "subjectName": data.get("subjectName", ""),
        "chapterId": data.get("chapterId", ""),
        "chapterTitle": data.get("chapterTitle", ""),
        "topicId": data.get("topicId", ""),
        "topicTitle": data.get("topicTitle", ""),
        "kind": data.get("kind", "short_notes"),
        "language": data.get("language", "en"),
        "difficulty": data.get("difficulty", "intermediate"),
        "content": data.get("content", ""),
        "flashcards": data.get("flashcards", []),
        "sourceRefs": data.get("sourceRefs", []),
        "model": data.get("model", ""),
        "inputTokens": int(data.get("inputTokens", 0)),
        "outputTokens": int(data.get("outputTokens", 0)),
        "createdBy": data.get("createdBy", data["ownerId"]),
        "status": data.get("status", "ready"),
        "version": int(data.get("version", 1)),
        "createdAt": _iso(data.get("createdAt")),
        "updatedAt": _iso(data.get("updatedAt")),
    }


class ContentRepository(ABC):
    @abstractmethod
    def find_cached(self, *, owner_id: str, cache_key: str) -> dict[str, Any] | None:
        raise NotImplementedError

    @abstractmethod
    def save_generated(self, *, record: dict[str, Any]) -> dict[str, Any]:
        raise NotImplementedError

    @abstractmethod
    def list_items(
        self,
        *,
        owner_id: str,
        syllabus_id: str | None = None,
        topic_id: str | None = None,
        kind: str | None = None,
    ) -> list[dict[str, Any]]:
        raise NotImplementedError

    @abstractmethod
    def get_item(self, *, content_id: str, owner_id: str) -> dict[str, Any] | None:
        raise NotImplementedError

    @abstractmethod
    def delete_item(self, *, content_id: str, owner_id: str) -> bool:
        raise NotImplementedError


class FirestoreContentRepository(ContentRepository):
    def __init__(self, db: FirestoreClient) -> None:
        self._db = db
        self._notes = db.collection("generatedNotes")
        self._flashcards = db.collection("generatedFlashcards")
        self._versions = db.collection("contentVersions")

    def _collection_for(self, kind: str):
        return self._flashcards if kind == "flashcards" else self._notes

    def find_cached(self, *, owner_id: str, cache_key: str) -> dict[str, Any] | None:
        for col in (self._notes, self._flashcards):
            query = col.where("ownerId", "==", owner_id).where("cacheKey", "==", cache_key).limit(5)
            docs = [_normalize_item(s.to_dict() or {}) for s in query.stream()]
            if docs:
                docs.sort(key=lambda d: d["version"], reverse=True)
                return docs[0]
        return None

    def save_generated(self, *, record: dict[str, Any]) -> dict[str, Any]:
        kind = record["kind"]
        col = self._collection_for(kind)
        content_id = record.get("id") or (
            f"{'fc' if kind == 'flashcards' else 'note'}_{uuid.uuid4().hex[:12]}"
        )
        prev = self.find_cached(owner_id=record["ownerId"], cache_key=record["cacheKey"])
        version = (prev["version"] + 1) if prev else 1
        now = firestore.SERVER_TIMESTAMP

        payload = {
            **record,
            "id": content_id,
            "createdBy": record["ownerId"],
            "status": "ready",
            "version": version,
            "createdAt": now,
            "updatedAt": now,
        }
        col.document(content_id).set(payload)

        version_id = f"cv_{uuid.uuid4().hex[:12]}"
        self._versions.document(version_id).set(
            {
                "id": version_id,
                "contentId": content_id,
                "ownerId": record["ownerId"],
                "kind": kind,
                "version": version,
                "model": record.get("model", ""),
                "inputTokens": int(record.get("inputTokens", 0)),
                "outputTokens": int(record.get("outputTokens", 0)),
                "createdBy": record["ownerId"],
                "status": "active",
                "createdAt": now,
                "updatedAt": now,
            }
        )
        stored = col.document(content_id).get().to_dict() or payload
        return _normalize_item(stored)

    def list_items(
        self,
        *,
        owner_id: str,
        syllabus_id: str | None = None,
        topic_id: str | None = None,
        kind: str | None = None,
    ) -> list[dict[str, Any]]:
        collections = (
            [self._flashcards]
            if kind == "flashcards"
            else [self._notes]
            if kind is not None
            else [self._notes, self._flashcards]
        )
        items: list[dict[str, Any]] = []
        for col in collections:
            query = col.where("ownerId", "==", owner_id)
            if syllabus_id:
                query = query.where("syllabusId", "==", syllabus_id)
            if topic_id:
                query = query.where("topicId", "==", topic_id)
            if kind and kind != "flashcards":
                query = query.where("kind", "==", kind)
            items.extend(_normalize_item(s.to_dict() or {}) for s in query.limit(100).stream())

        items.sort(key=lambda item: item["createdAt"], reverse=True)
        return items

    def get_item(self, *, content_id: str, owner_id: str) -> dict[str, Any] | None:
        for col in (self._notes, self._flashcards):
            snap = col.document(content_id).get()
            if snap.exists:
                data = snap.to_dict() or {}
                if data.get("ownerId") != owner_id:
                    raise PermissionError("You do not have access to this generated content.")
                return _normalize_item(data)
        return None

    def delete_item(self, *, content_id: str, owner_id: str) -> bool:
        for col in (self._notes, self._flashcards):
            ref = col.document(content_id)
            snap = ref.get()
            if snap.exists:
                data = snap.to_dict() or {}
                if data.get("ownerId") != owner_id:
                    raise PermissionError("Only the owner can delete this content.")
                ref.delete()
                return True
        return False
