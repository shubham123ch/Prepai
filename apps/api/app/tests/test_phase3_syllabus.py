import io

from docx import Document as DocxDocument
from fastapi.testclient import TestClient

from app.api.v1.router import get_exam_repo, get_storage, get_syllabus_repo, get_vector_store
from app.auth.dependencies import AuthenticatedUser, get_current_user
from app.firestore.exam_repo import ExamRepository
from app.firestore.syllabus_repo import SyllabusRepository
from app.main import app
from app.storage.service import StorageService
from app.syllabus.structurer import StructuredSyllabus


class MemoryStorage(StorageService):
    def __init__(self) -> None:
        self.objects: dict[str, bytes] = {}

    def upload_bytes(self, *, path: str, data: bytes, content_type: str) -> str:
        self.objects[path] = data
        return path

    def download_bytes(self, *, path: str) -> bytes:
        return self.objects[path]

    def delete_object(self, *, path: str) -> None:
        self.objects.pop(path, None)


class MemoryExamRepo(ExamRepository):
    def __init__(self) -> None:
        self.admins: set[str] = {"admin-1"}
        self.exams: dict[str, dict] = {
            "ssc-cgl": {
                "id": "ssc-cgl",
                "name": "SSC CGL",
                "conductingAuthority": "SSC",
                "category": "SSC",
                "languages": ["en", "hi"],
                "pattern": "Tier 1 + Tier 2",
                "subjects": ["Quant", "Reasoning"],
                "totalMarks": 200,
                "negativeMarking": 0.5,
                "durationMinutes": 60,
                "difficulty": "intermediate",
                "stages": ["Tier 1", "Tier 2"],
                "status": "published",
                "version": 1,
                "createdBy": "system",
                "createdAt": "2026-12-24T00:00:00+00:00",
                "updatedAt": "2026-12-24T00:00:00+00:00",
            }
        }

    def is_admin(self, *, uid: str) -> bool:
        return uid in self.admins

    def list_exams(
        self, *, category: str | None = None, include_drafts: bool = False
    ) -> list[dict]:
        items = [e for e in self.exams.values() if include_drafts or e["status"] == "published"]
        if category:
            items = [e for e in items if e["category"].lower() == category.lower()]
        return items

    def get_exam(self, *, exam_id: str) -> dict | None:
        return self.exams.get(exam_id)

    def create_exam(self, *, payload: dict, created_by: str) -> dict:
        if payload["id"] in self.exams:
            raise ValueError("exists")
        rec = {
            **payload,
            "createdBy": created_by,
            "version": 1,
            "createdAt": "2026-12-24T00:00:00+00:00",
            "updatedAt": "2026-12-24T00:00:00+00:00",
        }
        self.exams[payload["id"]] = rec
        return rec

    def update_exam(self, *, exam_id: str, updates: dict) -> dict:
        self.exams[exam_id].update(updates)
        return self.exams[exam_id]

    def seed_reference_exams(self) -> int:
        return 0


class MemorySyllabusRepo(SyllabusRepository):
    def __init__(self) -> None:
        self.items: dict[str, dict] = {}
        self.trees: dict[str, list[dict]] = {}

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
    ) -> dict:
        prev = [
            s
            for s in self.items.values()
            if s["ownerId"] == owner_id and s["title"].lower() == title.lower()
        ]
        version = max((s["version"] for s in prev), default=0) + 1
        syl_id = f"syl_{len(self.items) + 1}"
        record = {
            "id": syl_id,
            "ownerId": owner_id,
            "title": title,
            "examId": exam_id,
            "sourceFileName": file_name,
            "storagePath": storage_path,
            "fileKind": file_kind,
            "pageCount": page_count,
            "subjectCount": len(structured.subjects),
            "topicCount": structured.topic_count,
            "ocrUsed": ocr_used,
            "needsOcr": needs_ocr,
            "warnings": warnings,
            "previousVersionId": prev[-1]["id"] if prev else None,
            "status": "needs_ocr_review" if needs_ocr else "ready",
            "version": version,
        }
        self.items[syl_id] = record
        self.trees[syl_id] = [
            {
                "id": subj.id,
                "name": subj.name,
                "sourcePages": subj.source_pages,
                "chapters": [
                    {
                        "id": ch.id,
                        "title": ch.title,
                        "sourcePages": ch.source_pages,
                        "topics": [
                            {
                                "id": t.id,
                                "title": t.title,
                                "subtopics": t.subtopics,
                                "sourcePages": t.source_pages,
                                "sourceSnippet": t.source_snippet,
                                "completionPercent": 0,
                                "version": 1,
                            }
                            for t in ch.topics
                        ],
                    }
                    for ch in subj.chapters
                ],
            }
            for subj in structured.subjects
        ]
        return record

    def list_user_syllabuses(self, *, owner_id: str) -> list[dict]:
        return [s for s in self.items.values() if s["ownerId"] == owner_id]

    def get_syllabus(self, *, syllabus_id: str, owner_id: str) -> dict | None:
        item = self.items.get(syllabus_id)
        if item and item["ownerId"] != owner_id:
            raise PermissionError("forbidden")
        return item

    def get_syllabus_tree(self, *, syllabus_id: str, owner_id: str) -> list[dict]:
        if self.get_syllabus(syllabus_id=syllabus_id, owner_id=owner_id) is None:
            raise KeyError("not found")
        return self.trees[syllabus_id]

    def update_topic(
        self,
        *,
        syllabus_id: str,
        owner_id: str,
        subject_id: str,
        chapter_id: str,
        topic_id: str,
        updates: dict,
    ) -> dict:
        tree = self.get_syllabus_tree(syllabus_id=syllabus_id, owner_id=owner_id)
        for s in tree:
            if s["id"] == subject_id:
                for c in s["chapters"]:
                    if c["id"] == chapter_id:
                        for t in c["topics"]:
                            if t["id"] == topic_id:
                                t.update(updates)
                                t["version"] += 1
                                return t
        raise KeyError("topic not found")

    def delete_syllabus(self, *, syllabus_id: str, owner_id: str) -> str | None:
        item = self.get_syllabus(syllabus_id=syllabus_id, owner_id=owner_id)
        if not item:
            return None
        self.items.pop(syllabus_id, None)
        self.trees.pop(syllabus_id, None)
        return item["storagePath"]


client = TestClient(app)


def test_exam_catalog_and_admin_guard() -> None:
    exam_repo = MemoryExamRepo()
    app.dependency_overrides[get_exam_repo] = lambda: exam_repo

    async def student_user() -> AuthenticatedUser:
        return AuthenticatedUser(uid="student-1", email="s@prepai.local")

    app.dependency_overrides[get_current_user] = student_user
    try:
        res = client.get("/api/v1/exams")
        assert res.status_code == 200
        assert res.json()[0]["id"] == "ssc-cgl"

        # Student cannot create global exams
        forbidden = client.post(
            "/api/v1/exams",
            json={"name": "Fake Exam", "conductingAuthority": "Board X", "category": "Custom"},
        )
        assert forbidden.status_code == 403

        # Admin can create custom exam
        async def admin_user() -> AuthenticatedUser:
            return AuthenticatedUser(uid="admin-1", email="admin@prepai.local")

        app.dependency_overrides[get_current_user] = admin_user
        created = client.post(
            "/api/v1/exams",
            json={
                "name": "ISRO Scientist SC",
                "conductingAuthority": "ISRO",
                "category": "Technical",
                "languages": ["en"],
                "totalMarks": 80,
                "negativeMarking": 0.33,
                "durationMinutes": 90,
            },
        )
        assert created.status_code == 201
        assert created.json()["id"] == "isro-scientist-sc"
    finally:
        app.dependency_overrides.clear()


def test_syllabus_upload_docx_versioning_review_and_delete() -> None:
    storage = MemoryStorage()
    syl_repo = MemorySyllabusRepo()

    async def alice() -> AuthenticatedUser:
        return AuthenticatedUser(uid="alice", email="alice@prepai.local")

    app.dependency_overrides[get_current_user] = alice
    app.dependency_overrides[get_storage] = lambda: storage
    app.dependency_overrides[get_syllabus_repo] = lambda: syl_repo
    app.dependency_overrides[get_vector_store] = lambda: object()

    try:
        # Build real in-memory DOCX
        doc = DocxDocument()
        doc.add_paragraph("Subject: Quantitative Aptitude")
        doc.add_paragraph("Unit 1: Arithmetic")
        doc.add_paragraph("- Number System: Divisibility, HCF, LCM")
        doc.add_paragraph("- Percentages and Profit & Loss")
        buf = io.BytesIO()
        doc.save(buf)
        buf.seek(0)

        upload = client.post(
            "/api/v1/syllabus/upload",
            data={"title": "SSC CGL Quant", "examId": "ssc-cgl"},
            files={
                "file": (
                    "quant.docx",
                    buf.getvalue(),
                    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                )
            },
        )
        assert upload.status_code == 201
        data = upload.json()
        assert data["version"] == 1
        assert data["subjectCount"] == 1
        assert data["topicCount"] == 2
        assert len(storage.objects) == 1
        subj = data["subjects"][0]
        chap = subj["chapters"][0]
        topic = chap["topics"][0]
        assert topic["subtopics"] == ["Divisibility", "HCF", "LCM"]

        # Edit topic completion & title
        patched = client.patch(
            f"/api/v1/syllabus/{data['id']}/topics/{topic['id']}",
            json={"subjectId": subj["id"], "chapterId": chap["id"], "completionPercent": 50},
        )
        assert patched.status_code == 200
        assert patched.json()["completionPercent"] == 50
        assert patched.json()["version"] == 2

        # Re-upload same title -> increments version to 2
        txt_bytes = b"# Quantitative Aptitude\n## Unit 1: Algebra\n- Linear Equations\n"
        upload2 = client.post(
            "/api/v1/syllabus/upload",
            data={"title": "SSC CGL Quant", "examId": "ssc-cgl"},
            files={"file": ("quant_v2.txt", txt_bytes, "text/plain")},
        )
        assert upload2.status_code == 201
        assert upload2.json()["version"] == 2
        assert upload2.json()["previousVersionId"] == data["id"]

        # Reject unsupported extension
        bad = client.post(
            "/api/v1/syllabus/upload",
            data={"title": "Malware"},
            files={"file": ("bad.exe", b"mz", "application/octet-stream")},
        )
        assert bad.status_code == 400

        # Image upload without OCR binary flags needs_ocr_review honestly (0 invented topics)
        img = client.post(
            "/api/v1/syllabus/upload",
            data={"title": "Scanned Page"},
            files={"file": ("scan.png", b"\x89PNG\r\n\x1a\nfake", "image/png")},
        )
        assert img.status_code == 201
        assert img.json()["status"] == "needs_ocr_review"
        assert img.json()["topicCount"] == 0

        # Bob cannot read Alice's syllabus
        async def bob() -> AuthenticatedUser:
            return AuthenticatedUser(uid="bob", email="bob@prepai.local")

        app.dependency_overrides[get_current_user] = bob
        assert client.get(f"/api/v1/syllabus/{data['id']}").status_code == 403

        # Alice deletes her v1 syllabus & storage object
        app.dependency_overrides[get_current_user] = alice
        deleted = client.delete(f"/api/v1/syllabus/{data['id']}")
        assert deleted.status_code == 200
        assert data["storagePath"] not in storage.objects
    finally:
        app.dependency_overrides.clear()
