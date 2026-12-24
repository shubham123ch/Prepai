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


def _normalize_exam(doc_data: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": doc_data["id"],
        "name": doc_data.get("name", ""),
        "conductingAuthority": doc_data.get("conductingAuthority", ""),
        "category": doc_data.get("category", "Other"),
        "languages": doc_data.get("languages", ["en"]),
        "pattern": doc_data.get("pattern", ""),
        "subjects": doc_data.get("subjects", []),
        "totalMarks": int(doc_data.get("totalMarks", 100)),
        "negativeMarking": float(doc_data.get("negativeMarking", 0.0)),
        "durationMinutes": int(doc_data.get("durationMinutes", 60)),
        "difficulty": doc_data.get("difficulty", "intermediate"),
        "stages": doc_data.get("stages", []),
        "createdBy": doc_data.get("createdBy", "system"),
        "status": doc_data.get("status", "published"),
        "version": int(doc_data.get("version", 1)),
        "createdAt": _iso(doc_data.get("createdAt")),
        "updatedAt": _iso(doc_data.get("updatedAt")),
    }


REFERENCE_EXAMS: list[dict[str, Any]] = [
    {
        "id": "ssc-cgl",
        "name": "SSC CGL",
        "conductingAuthority": "Staff Selection Commission",
        "category": "SSC",
        "languages": ["en", "hi"],
        "pattern": "Tier 1 CBT (Objective) + Tier 2 CBT (Objective & Skill Test)",
        "subjects": [
            "Quantitative Aptitude",
            "General Intelligence & Reasoning",
            "English Comprehension",
            "General Awareness",
        ],
        "totalMarks": 200,
        "negativeMarking": 0.5,
        "durationMinutes": 60,
        "difficulty": "intermediate",
        "stages": ["Tier 1", "Tier 2"],
        "status": "published",
    },
    {
        "id": "ibps-po",
        "name": "IBPS PO",
        "conductingAuthority": "Institute of Banking Personnel Selection",
        "category": "Banking",
        "languages": ["en", "hi"],
        "pattern": "Prelims + Mains (Objective & Descriptive) + Interview",
        "subjects": [
            "English Language",
            "Quantitative Aptitude",
            "Reasoning Ability",
            "General & Banking Awareness",
        ],
        "totalMarks": 100,
        "negativeMarking": 0.25,
        "durationMinutes": 60,
        "difficulty": "intermediate",
        "stages": ["Prelims", "Mains", "Interview"],
        "status": "published",
    },
    {
        "id": "rrb-ntpc",
        "name": "RRB NTPC",
        "conductingAuthority": "Railway Recruitment Board",
        "category": "Railways",
        "languages": ["en", "hi", "hinglish"],
        "pattern": "CBT Stage 1 + CBT Stage 2 + Typing/CBAT",
        "subjects": ["Mathematics", "General Intelligence & Reasoning", "General Awareness"],
        "totalMarks": 100,
        "negativeMarking": 0.33,
        "durationMinutes": 90,
        "difficulty": "intermediate",
        "stages": ["CBT-1", "CBT-2", "Skill Test"],
        "status": "published",
    },
    {
        "id": "upsc-cse",
        "name": "UPSC CSE",
        "conductingAuthority": "Union Public Service Commission",
        "category": "State & Civil Services",
        "languages": ["en", "hi"],
        "pattern": "Prelims (GS + CSAT) + Mains (Descriptive) + Personality Test",
        "subjects": [
            "Indian Polity & Governance",
            "History & Culture",
            "Geography & Environment",
            "Economy",
            "Science & Technology",
            "CSAT",
        ],
        "totalMarks": 200,
        "negativeMarking": 0.66,
        "durationMinutes": 120,
        "difficulty": "advanced",
        "stages": ["Prelims", "Mains", "Interview"],
        "status": "published",
    },
    {
        "id": "gate-cs",
        "name": "GATE CS & IT",
        "conductingAuthority": "IIT / IISc",
        "category": "Engineering",
        "languages": ["en"],
        "pattern": "Single Computer-Based Test (MCQ, MSQ, NAT)",
        "subjects": [
            "Engineering Mathematics",
            "Algorithms & Data Structures",
            "Operating Systems",
            "DBMS",
            "Computer Networks",
            "Theory of Computation",
        ],
        "totalMarks": 100,
        "negativeMarking": 0.33,
        "durationMinutes": 180,
        "difficulty": "advanced",
        "stages": ["CBT"],
        "status": "published",
    },
]


class ExamRepository(ABC):
    @abstractmethod
    def is_admin(self, *, uid: str) -> bool:
        raise NotImplementedError

    @abstractmethod
    def list_exams(
        self, *, category: str | None = None, include_drafts: bool = False
    ) -> list[dict[str, Any]]:
        raise NotImplementedError

    @abstractmethod
    def get_exam(self, *, exam_id: str) -> dict[str, Any] | None:
        raise NotImplementedError

    @abstractmethod
    def create_exam(self, *, payload: dict[str, Any], created_by: str) -> dict[str, Any]:
        raise NotImplementedError

    @abstractmethod
    def update_exam(self, *, exam_id: str, updates: dict[str, Any]) -> dict[str, Any]:
        raise NotImplementedError

    @abstractmethod
    def seed_reference_exams(self) -> int:
        raise NotImplementedError


class FirestoreExamRepository(ExamRepository):
    def __init__(self, db: FirestoreClient) -> None:
        self._db = db

    def is_admin(self, *, uid: str) -> bool:
        return self._db.collection("adminUsers").document(uid).get().exists

    def list_exams(
        self, *, category: str | None = None, include_drafts: bool = False
    ) -> list[dict[str, Any]]:
        col = self._db.collection("exams")
        query = col if include_drafts else col.where("status", "==", "published")
        items = [_normalize_exam(doc.to_dict() or {}) for doc in query.limit(100).stream()]
        if category:
            items = [e for e in items if e["category"].lower() == category.lower()]
        items.sort(key=lambda e: e["name"].lower())
        return items

    def get_exam(self, *, exam_id: str) -> dict[str, Any] | None:
        snap = self._db.collection("exams").document(exam_id).get()
        if not snap.exists:
            return None
        return _normalize_exam(snap.to_dict() or {})

    def create_exam(self, *, payload: dict[str, Any], created_by: str) -> dict[str, Any]:
        exam_id = payload["id"]
        ref = self._db.collection("exams").document(exam_id)
        if ref.get().exists:
            raise ValueError(f"Examination '{exam_id}' already exists.")
        now = firestore.SERVER_TIMESTAMP
        record = {
            **payload,
            "id": exam_id,
            "createdBy": created_by,
            "createdAt": now,
            "updatedAt": now,
            "version": 1,
        }
        ref.set(record)
        return _normalize_exam(ref.get().to_dict() or record)

    def update_exam(self, *, exam_id: str, updates: dict[str, Any]) -> dict[str, Any]:
        ref = self._db.collection("exams").document(exam_id)
        snap = ref.get()
        if not snap.exists:
            raise KeyError(f"Examination '{exam_id}' not found.")
        prev = snap.to_dict() or {}
        safe = {k: v for k, v in updates.items() if k not in {"id", "createdAt", "createdBy"}}
        safe["updatedAt"] = firestore.SERVER_TIMESTAMP
        safe["version"] = int(prev.get("version", 1)) + 1
        ref.update(safe)
        return _normalize_exam(ref.get().to_dict() or {})

    def seed_reference_exams(self) -> int:
        count = 0
        for exam in REFERENCE_EXAMS:
            ref = self._db.collection("exams").document(exam["id"])
            if not ref.get().exists:
                now = firestore.SERVER_TIMESTAMP
                ref.set(
                    {
                        **exam,
                        "createdBy": "system",
                        "createdAt": now,
                        "updatedAt": now,
                        "version": 1,
                    }
                )
                count += 1
        return count
