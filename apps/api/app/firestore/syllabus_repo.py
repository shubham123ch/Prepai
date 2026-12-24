import uuid
from abc import ABC, abstractmethod
from datetime import UTC, datetime
from typing import Any

from google.cloud import firestore
from google.cloud.firestore_v1 import Client as FirestoreClient

from app.syllabus.structurer import StructuredSyllabus


def _iso(value: Any) -> str:
    if isinstance(value, datetime):
        return value.astimezone(UTC).isoformat()
    if isinstance(value, str):
        return value
    return datetime.now(UTC).isoformat()


def _normalize_syllabus(data: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": data["id"],
        "ownerId": data["ownerId"],
        "title": data.get("title", "Untitled Syllabus"),
        "examId": data.get("examId"),
        "sourceDocumentId": data.get("sourceDocumentId"),
        "sourceFileName": data.get("sourceFileName", ""),
        "storagePath": data.get("storagePath", ""),
        "fileKind": data.get("fileKind", ""),
        "pageCount": int(data.get("pageCount", 0)),
        "subjectCount": int(data.get("subjectCount", 0)),
        "topicCount": int(data.get("topicCount", 0)),
        "ocrUsed": bool(data.get("ocrUsed", False)),
        "needsOcr": bool(data.get("needsOcr", False)),
        "warnings": list(data.get("warnings", [])),
        "previousVersionId": data.get("previousVersionId"),
        "isPublic": bool(data.get("isPublic", False)),
        "createdBy": data.get("createdBy", data["ownerId"]),
        "status": data.get("status", "ready"),
        "version": int(data.get("version", 1)),
        "createdAt": _iso(data.get("createdAt")),
        "updatedAt": _iso(data.get("updatedAt")),
    }


class SyllabusRepository(ABC):
    @abstractmethod
    def save_uploaded_syllabus(
        self,
        *,
        owner_id: str,
        title: str,
        exam_id: str | None,
        file_name: str,
        content_type: str,
        file_size_bytes: int,
        storage_path: str,
        file_kind: str,
        page_count: int,
        ocr_used: bool,
        needs_ocr: bool,
        warnings: list[str],
        structured: StructuredSyllabus,
    ) -> dict[str, Any]:
        raise NotImplementedError

    @abstractmethod
    def list_user_syllabuses(self, *, owner_id: str) -> list[dict[str, Any]]:
        raise NotImplementedError

    @abstractmethod
    def get_syllabus(self, *, syllabus_id: str, owner_id: str) -> dict[str, Any] | None:
        raise NotImplementedError

    @abstractmethod
    def get_syllabus_tree(self, *, syllabus_id: str, owner_id: str) -> list[dict[str, Any]]:
        raise NotImplementedError

    @abstractmethod
    def update_topic(
        self,
        *,
        syllabus_id: str,
        owner_id: str,
        subject_id: str,
        chapter_id: str,
        topic_id: str,
        updates: dict[str, Any],
    ) -> dict[str, Any]:
        raise NotImplementedError

    @abstractmethod
    def delete_syllabus(self, *, syllabus_id: str, owner_id: str) -> str | None:
        raise NotImplementedError


class FirestoreSyllabusRepository(SyllabusRepository):
    def __init__(self, db: FirestoreClient) -> None:
        self._db = db

    def save_uploaded_syllabus(
        self,
        *,
        owner_id: str,
        title: str,
        exam_id: str | None,
        file_name: str,
        content_type: str,
        file_size_bytes: int,
        storage_path: str,
        file_kind: str,
        page_count: int,
        ocr_used: bool,
        needs_ocr: bool,
        warnings: list[str],
        structured: StructuredSyllabus,
    ) -> dict[str, Any]:
        # Check for prior version with same ownerId + title + examId
        existing = [
            s
            for s in self.list_user_syllabuses(owner_id=owner_id)
            if s["title"].lower() == title.lower()
            and (s.get("examId") or None) == (exam_id or None)
        ]
        version = 1
        previous_version_id: str | None = None
        if existing:
            latest = max(existing, key=lambda item: item["version"])
            version = latest["version"] + 1
            previous_version_id = latest["id"]

        now = firestore.SERVER_TIMESTAMP
        doc_id = f"doc_{uuid.uuid4().hex[:12]}"
        syllabus_id = f"syl_{uuid.uuid4().hex[:12]}"
        status = "needs_ocr_review" if needs_ocr else "ready"

        self._db.collection("uploadedDocuments").document(doc_id).set(
            {
                "id": doc_id,
                "ownerId": owner_id,
                "syllabusId": syllabus_id,
                "fileName": file_name,
                "contentType": content_type,
                "fileSizeBytes": file_size_bytes,
                "storagePath": storage_path,
                "fileKind": file_kind,
                "pageCount": page_count,
                "ocrUsed": ocr_used,
                "needsOcr": needs_ocr,
                "createdBy": owner_id,
                "status": status,
                "version": version,
                "createdAt": now,
                "updatedAt": now,
            }
        )

        syl_ref = self._db.collection("syllabuses").document(syllabus_id)
        syl_payload = {
            "id": syllabus_id,
            "ownerId": owner_id,
            "title": title,
            "examId": exam_id,
            "sourceDocumentId": doc_id,
            "sourceFileName": file_name,
            "storagePath": storage_path,
            "fileKind": file_kind,
            "pageCount": page_count,
            "subjectCount": len(structured.subjects),
            "topicCount": structured.topic_count,
            "ocrUsed": ocr_used,
            "needsOcr": needs_ocr,
            "warnings": warnings,
            "previousVersionId": previous_version_id,
            "isPublic": False,
            "createdBy": owner_id,
            "status": status,
            "version": version,
            "createdAt": now,
            "updatedAt": now,
        }
        syl_ref.set(syl_payload)

        # Persist normalized subcollections (avoids oversized single Firestore docs)
        batch = self._db.batch()
        ops = 0
        for s_idx, subj in enumerate(structured.subjects):
            subj_ref = syl_ref.collection("subjects").document(subj.id)
            batch.set(
                subj_ref,
                {
                    "id": subj.id,
                    "syllabusId": syllabus_id,
                    "ownerId": owner_id,
                    "name": subj.name,
                    "order": s_idx,
                    "sourcePages": subj.source_pages,
                    "createdBy": owner_id,
                    "status": "active",
                    "version": 1,
                    "createdAt": now,
                    "updatedAt": now,
                },
            )
            ops += 1
            for c_idx, chap in enumerate(subj.chapters):
                chap_ref = (
                    self._db.collection("subjects")
                    .document(subj.id)
                    .collection("chapters")
                    .document(chap.id)
                )
                batch.set(
                    chap_ref,
                    {
                        "id": chap.id,
                        "syllabusId": syllabus_id,
                        "subjectId": subj.id,
                        "ownerId": owner_id,
                        "title": chap.title,
                        "order": c_idx,
                        "sourcePages": chap.source_pages,
                        "createdBy": owner_id,
                        "status": "active",
                        "version": 1,
                        "createdAt": now,
                        "updatedAt": now,
                    },
                )
                ops += 1
                for t_idx, topic in enumerate(chap.topics):
                    topic_ref = (
                        self._db.collection("chapters")
                        .document(chap.id)
                        .collection("topics")
                        .document(topic.id)
                    )
                    batch.set(
                        topic_ref,
                        {
                            "id": topic.id,
                            "syllabusId": syllabus_id,
                            "subjectId": subj.id,
                            "chapterId": chap.id,
                            "ownerId": owner_id,
                            "title": topic.title,
                            "subtopics": topic.subtopics,
                            "order": t_idx,
                            "sourcePages": topic.source_pages,
                            "sourceSnippet": topic.source_snippet,
                            "completionPercent": 0,
                            "createdBy": owner_id,
                            "status": "active",
                            "version": 1,
                            "createdAt": now,
                            "updatedAt": now,
                        },
                    )
                    ops += 1
                    if ops >= 400:
                        batch.commit()
                        batch = self._db.batch()
                        ops = 0

        if ops > 0:
            batch.commit()

        stored = syl_ref.get().to_dict() or syl_payload
        return _normalize_syllabus(stored)

    def list_user_syllabuses(self, *, owner_id: str) -> list[dict[str, Any]]:
        query = self._db.collection("syllabuses").where("ownerId", "==", owner_id).limit(100)
        items = [_normalize_syllabus(doc.to_dict() or {}) for doc in query.stream()]
        items.sort(key=lambda s: s["createdAt"], reverse=True)
        return items

    def get_syllabus(self, *, syllabus_id: str, owner_id: str) -> dict[str, Any] | None:
        snap = self._db.collection("syllabuses").document(syllabus_id).get()
        if not snap.exists:
            return None
        data = snap.to_dict() or {}
        if data.get("ownerId") != owner_id and not data.get("isPublic", False):
            raise PermissionError("You do not have access to this syllabus.")
        return _normalize_syllabus(data)

    def get_syllabus_tree(self, *, syllabus_id: str, owner_id: str) -> list[dict[str, Any]]:
        # Validates ownership first
        if self.get_syllabus(syllabus_id=syllabus_id, owner_id=owner_id) is None:
            raise KeyError("Syllabus not found.")

        syl_ref = self._db.collection("syllabuses").document(syllabus_id)
        subj_docs = list(syl_ref.collection("subjects").stream())
        subj_docs.sort(key=lambda d: int((d.to_dict() or {}).get("order", 0)))

        tree: list[dict[str, Any]] = []
        for s_doc in subj_docs:
            s_data = s_doc.to_dict() or {}
            chap_docs = list(
                self._db.collection("subjects")
                .document(s_data["id"])
                .collection("chapters")
                .stream()
            )
            chap_docs.sort(key=lambda d: int((d.to_dict() or {}).get("order", 0)))

            chapters: list[dict[str, Any]] = []
            for c_doc in chap_docs:
                c_data = c_doc.to_dict() or {}
                topic_docs = list(
                    self._db.collection("chapters")
                    .document(c_data["id"])
                    .collection("topics")
                    .stream()
                )
                topic_docs.sort(key=lambda d: int((d.to_dict() or {}).get("order", 0)))
                chapters.append(
                    {
                        "id": c_data["id"],
                        "title": c_data.get("title", ""),
                        "sourcePages": c_data.get("sourcePages", []),
                        "topics": [
                            {
                                "id": (t := td.to_dict() or {})["id"],
                                "title": t.get("title", ""),
                                "subtopics": t.get("subtopics", []),
                                "sourcePages": t.get("sourcePages", []),
                                "sourceSnippet": t.get("sourceSnippet", ""),
                                "completionPercent": int(t.get("completionPercent", 0)),
                                "version": int(t.get("version", 1)),
                            }
                            for td in topic_docs
                        ],
                    }
                )
            tree.append(
                {
                    "id": s_data["id"],
                    "name": s_data.get("name", ""),
                    "sourcePages": s_data.get("sourcePages", []),
                    "chapters": chapters,
                }
            )
        return tree

    def update_topic(
        self,
        *,
        syllabus_id: str,
        owner_id: str,
        subject_id: str,
        chapter_id: str,
        topic_id: str,
        updates: dict[str, Any],
    ) -> dict[str, Any]:
        syl = self.get_syllabus(syllabus_id=syllabus_id, owner_id=owner_id)
        if syl is None:
            raise KeyError("Syllabus not found.")
        if syl["ownerId"] != owner_id:
            raise PermissionError("Only the syllabus owner can edit extracted topics.")

        topic_ref = (
            self._db.collection("chapters")
            .document(chapter_id)
            .collection("topics")
            .document(topic_id)
        )
        snap = topic_ref.get()
        if not snap.exists:
            raise KeyError("Topic not found.")
        existing = snap.to_dict() or {}
        if existing.get("syllabusId") != syllabus_id or existing.get("subjectId") != subject_id:
            raise PermissionError("Topic does not belong to this syllabus.")

        allowed = {"title", "subtopics", "completionPercent"}
        safe = {k: v for k, v in updates.items() if k in allowed}
        safe["updatedAt"] = firestore.SERVER_TIMESTAMP
        safe["version"] = int(existing.get("version", 1)) + 1
        topic_ref.update(safe)
        refreshed = topic_ref.get().to_dict() or {}
        return {
            "id": refreshed["id"],
            "title": refreshed.get("title", ""),
            "subtopics": refreshed.get("subtopics", []),
            "sourcePages": refreshed.get("sourcePages", []),
            "sourceSnippet": refreshed.get("sourceSnippet", ""),
            "completionPercent": int(refreshed.get("completionPercent", 0)),
            "version": int(refreshed.get("version", 1)),
        }

    def delete_syllabus(self, *, syllabus_id: str, owner_id: str) -> str | None:
        snap = self._db.collection("syllabuses").document(syllabus_id).get()
        if not snap.exists:
            return None
        data = snap.to_dict() or {}
        if data.get("ownerId") != owner_id:
            raise PermissionError("Only the syllabus owner can delete this syllabus.")

        storage_path = data.get("storagePath") or None
        source_doc_id = data.get("sourceDocumentId")
        syl_ref = self._db.collection("syllabuses").document(syllabus_id)

        for s_doc in syl_ref.collection("subjects").stream():
            subj_id = s_doc.id
            chap_col = self._db.collection("subjects").document(subj_id).collection("chapters")
            for c_doc in chap_col.stream():
                chap_id = c_doc.id
                topic_col = self._db.collection("chapters").document(chap_id).collection("topics")
                for t_doc in topic_col.stream():
                    t_doc.reference.delete()
                c_doc.reference.delete()
            s_doc.reference.delete()

        if source_doc_id:
            self._db.collection("uploadedDocuments").document(source_doc_id).delete()
        syl_ref.delete()
        return storage_path
