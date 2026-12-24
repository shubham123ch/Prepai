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


def _normalize_conversation(data: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": data["id"],
        "ownerId": data["ownerId"],
        "title": data.get("title", "AI Tutor Session"),
        "examId": data.get("examId"),
        "syllabusId": data.get("syllabusId", ""),
        "syllabusTitle": data.get("syllabusTitle", ""),
        "subjectName": data.get("subjectName", ""),
        "topicId": data.get("topicId", ""),
        "topicTitle": data.get("topicTitle", ""),
        "language": data.get("language", "en"),
        "messageCount": int(data.get("messageCount", 0)),
        "lastMessagePreview": data.get("lastMessagePreview", ""),
        "createdBy": data.get("createdBy", data["ownerId"]),
        "status": data.get("status", "active"),
        "version": int(data.get("version", 1)),
        "createdAt": _iso(data.get("createdAt")),
        "updatedAt": _iso(data.get("updatedAt")),
    }


def _normalize_message(data: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": data["id"],
        "conversationId": data.get("conversationId", ""),
        "ownerId": data.get("ownerId", ""),
        "role": data.get("role", "user"),
        "mode": data.get("mode", "chat"),
        "content": data.get("content", ""),
        "citations": list(data.get("citations", [])),
        "model": data.get("model", ""),
        "inputTokens": int(data.get("inputTokens", 0)),
        "outputTokens": int(data.get("outputTokens", 0)),
        "createdAt": _iso(data.get("createdAt")),
    }


class TutorRepository(ABC):
    @abstractmethod
    def create_conversation(self, *, owner_id: str, meta: dict[str, Any]) -> dict[str, Any]:
        raise NotImplementedError

    @abstractmethod
    def list_conversations(
        self, *, owner_id: str, search: str | None = None
    ) -> list[dict[str, Any]]:
        raise NotImplementedError

    @abstractmethod
    def get_conversation(self, *, conversation_id: str, owner_id: str) -> dict[str, Any] | None:
        raise NotImplementedError

    @abstractmethod
    def list_messages(
        self, *, conversation_id: str, owner_id: str, limit: int = 50
    ) -> list[dict[str, Any]]:
        raise NotImplementedError

    @abstractmethod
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
        raise NotImplementedError

    @abstractmethod
    def delete_conversation(self, *, conversation_id: str, owner_id: str) -> bool:
        raise NotImplementedError

    @abstractmethod
    def delete_all_for_user(self, *, owner_id: str) -> int:
        raise NotImplementedError


class FirestoreTutorRepository(TutorRepository):
    def __init__(self, db: FirestoreClient) -> None:
        self._db = db
        self._col = db.collection("aiConversations")

    def create_conversation(self, *, owner_id: str, meta: dict[str, Any]) -> dict[str, Any]:
        conv_id = f"conv_{uuid.uuid4().hex[:12]}"
        now = firestore.SERVER_TIMESTAMP
        payload = {
            **meta,
            "id": conv_id,
            "ownerId": owner_id,
            "messageCount": 0,
            "lastMessagePreview": "",
            "createdBy": owner_id,
            "status": "active",
            "version": 1,
            "createdAt": now,
            "updatedAt": now,
        }
        ref = self._col.document(conv_id)
        ref.set(payload)
        return _normalize_conversation(ref.get().to_dict() or payload)

    def list_conversations(
        self, *, owner_id: str, search: str | None = None
    ) -> list[dict[str, Any]]:
        query = self._col.where("ownerId", "==", owner_id).limit(100)
        items = [_normalize_conversation(s.to_dict() or {}) for s in query.stream()]
        if search and search.strip():
            q = search.strip().lower()
            items = [
                c
                for c in items
                if q in c["title"].lower()
                or q in c["topicTitle"].lower()
                or q in c["lastMessagePreview"].lower()
            ]
        items.sort(key=lambda c: c["updatedAt"], reverse=True)
        return items

    def get_conversation(self, *, conversation_id: str, owner_id: str) -> dict[str, Any] | None:
        snap = self._col.document(conversation_id).get()
        if not snap.exists:
            return None
        data = snap.to_dict() or {}
        if data.get("ownerId") != owner_id:
            raise PermissionError("You do not have access to this conversation.")
        return _normalize_conversation(data)

    def list_messages(
        self, *, conversation_id: str, owner_id: str, limit: int = 50
    ) -> list[dict[str, Any]]:
        if self.get_conversation(conversation_id=conversation_id, owner_id=owner_id) is None:
            raise KeyError("Conversation not found.")
        col = self._col.document(conversation_id).collection("messages")
        docs = [_normalize_message(s.to_dict() or {}) for s in col.limit(limit).stream()]
        docs.sort(key=lambda m: m["createdAt"])
        return docs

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
        conv = self.get_conversation(conversation_id=conversation_id, owner_id=owner_id)
        if conv is None:
            raise KeyError("Conversation not found.")

        msg_id = f"msg_{uuid.uuid4().hex[:12]}"
        now = firestore.SERVER_TIMESTAMP
        conv_ref = self._col.document(conversation_id)
        msg_ref = conv_ref.collection("messages").document(msg_id)
        payload = {
            "id": msg_id,
            "conversationId": conversation_id,
            "ownerId": owner_id,
            "role": role,
            "mode": mode,
            "content": content,
            "citations": citations or [],
            "model": model,
            "inputTokens": input_tokens,
            "outputTokens": output_tokens,
            "createdAt": now,
        }
        msg_ref.set(payload)
        conv_ref.update(
            {
                "messageCount": conv["messageCount"] + 1,
                "lastMessagePreview": content[:140],
                "updatedAt": now,
                "version": conv["version"] + 1,
            }
        )
        return _normalize_message(msg_ref.get().to_dict() or payload)

    def delete_conversation(self, *, conversation_id: str, owner_id: str) -> bool:
        conv = self.get_conversation(conversation_id=conversation_id, owner_id=owner_id)
        if conv is None:
            return False
        conv_ref = self._col.document(conversation_id)
        for m_snap in conv_ref.collection("messages").stream():
            m_snap.reference.delete()
        conv_ref.delete()
        return True

    def delete_all_for_user(self, *, owner_id: str) -> int:
        deleted = 0
        for snap in self._col.where("ownerId", "==", owner_id).limit(200).stream():
            for m_snap in snap.reference.collection("messages").stream():
                m_snap.reference.delete()
                deleted += 1
            snap.reference.delete()
            deleted += 1
        return deleted
