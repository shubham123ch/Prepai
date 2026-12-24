import uuid
from abc import ABC, abstractmethod
from datetime import UTC, datetime
from typing import Any

from google.cloud import firestore
from google.cloud.firestore_v1 import Client as FirestoreClient

from app.ai.prompts.questions import ValidatedQuestion


def _iso(value: Any) -> str:
    if isinstance(value, datetime):
        return value.astimezone(UTC).isoformat()
    if isinstance(value, str):
        return value
    return datetime.now(UTC).isoformat()


def sanitize_question_for_attempt(q: dict[str, Any]) -> dict[str, Any]:
    """Strip correctAnswer and explanation before quiz submission."""
    return {
        "id": q["id"],
        "questionType": q["questionType"],
        "questionText": q["questionText"],
        "options": q.get("options", []),
        "subjectName": q.get("subjectName", "General"),
        "topicId": q.get("topicId", ""),
        "topicTitle": q.get("topicTitle", ""),
        "difficulty": q.get("difficulty", "intermediate"),
        "marks": float(q.get("marks", 1.0)),
        "negativeMarks": float(q.get("negativeMarks", 0.0)),
        "language": q.get("language", "en"),
        "sourceRef": q.get("sourceRef", {}),
        "version": int(q.get("version", 1)),
    }


def _normalize_quiz(data: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": data["id"],
        "ownerId": data["ownerId"],
        "title": data.get("title", "Practice Quiz"),
        "mode": data.get("mode", "topic_quiz"),
        "examId": data.get("examId"),
        "syllabusId": data.get("syllabusId", ""),
        "language": data.get("language", "en"),
        "difficulty": data.get("difficulty", "intermediate"),
        "timed": bool(data.get("timed", True)),
        "durationMinutes": int(data.get("durationMinutes", 15)),
        "negativeMarkingEnabled": bool(data.get("negativeMarkingEnabled", True)),
        "negativeMarks": float(data.get("negativeMarks", 0.25)),
        "marksPerQuestion": float(data.get("marksPerQuestion", 1.0)),
        "questionCount": int(data.get("questionCount", 0)),
        "rejectedCount": int(data.get("rejectedCount", 0)),
        "validationWarnings": list(data.get("validationWarnings", [])),
        "model": data.get("model", ""),
        "inputTokens": int(data.get("inputTokens", 0)),
        "outputTokens": int(data.get("outputTokens", 0)),
        "createdBy": data.get("createdBy", data["ownerId"]),
        "status": data.get("status", "ready"),
        "version": int(data.get("version", 1)),
        "createdAt": _iso(data.get("createdAt")),
        "updatedAt": _iso(data.get("updatedAt")),
    }


def _normalize_attempt(data: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": data["id"],
        "quizId": data.get("quizId", ""),
        "quizTitle": data.get("quizTitle", "Quiz"),
        "mode": data.get("mode", "topic_quiz"),
        "ownerId": data.get("ownerId", ""),
        "totalScore": float(data.get("totalScore", 0.0)),
        "maxScore": float(data.get("maxScore", 0.0)),
        "correctCount": int(data.get("correctCount", 0)),
        "incorrectCount": int(data.get("incorrectCount", 0)),
        "unattemptedCount": int(data.get("unattemptedCount", 0)),
        "accuracyPercent": float(data.get("accuracyPercent", 0.0)),
        "timeSpentSeconds": int(data.get("timeSpentSeconds", 0)),
        "subjectBreakdown": list(data.get("subjectBreakdown", [])),
        "topicBreakdown": list(data.get("topicBreakdown", [])),
        "weakAreas": list(data.get("weakAreas", [])),
        "suggestedNextSteps": list(data.get("suggestedNextSteps", [])),
        "autoSubmitted": bool(data.get("autoSubmitted", False)),
        "createdAt": _iso(data.get("createdAt")),
    }


class QuizRepository(ABC):
    @abstractmethod
    def create_quiz(
        self,
        *,
        owner_id: str,
        quiz_meta: dict[str, Any],
        questions: list[ValidatedQuestion],
    ) -> tuple[dict[str, Any], list[dict[str, Any]]]:
        raise NotImplementedError

    @abstractmethod
    def list_quizzes(self, *, owner_id: str) -> list[dict[str, Any]]:
        raise NotImplementedError

    @abstractmethod
    def get_quiz_with_questions(
        self, *, quiz_id: str, owner_id: str
    ) -> tuple[dict[str, Any], list[dict[str, Any]]] | None:
        raise NotImplementedError

    @abstractmethod
    def save_attempt(
        self,
        *,
        owner_id: str,
        quiz: dict[str, Any],
        result: dict[str, Any],
        auto_submitted: bool,
    ) -> dict[str, Any]:
        raise NotImplementedError

    @abstractmethod
    def list_attempts(self, *, owner_id: str) -> list[dict[str, Any]]:
        raise NotImplementedError

    @abstractmethod
    def get_attempt_detail(self, *, attempt_id: str, owner_id: str) -> dict[str, Any] | None:
        raise NotImplementedError

    @abstractmethod
    def delete_user_quizzes(self, *, owner_id: str) -> int:
        raise NotImplementedError


class FirestoreQuizRepository(QuizRepository):
    def __init__(self, db: FirestoreClient) -> None:
        self._db = db
        self._quizzes = db.collection("quizzes")
        self._question_bank = db.collection("generatedQuestions")

    def create_quiz(
        self,
        *,
        owner_id: str,
        quiz_meta: dict[str, Any],
        questions: list[ValidatedQuestion],
    ) -> tuple[dict[str, Any], list[dict[str, Any]]]:
        quiz_id = f"quiz_{uuid.uuid4().hex[:12]}"
        now = firestore.SERVER_TIMESTAMP

        quiz_payload = {
            **quiz_meta,
            "id": quiz_id,
            "ownerId": owner_id,
            "questionCount": len(questions),
            "createdBy": owner_id,
            "status": "ready",
            "version": 1,
            "createdAt": now,
            "updatedAt": now,
        }
        quiz_ref = self._quizzes.document(quiz_id)
        quiz_ref.set(quiz_payload)

        batch = self._db.batch()
        stored_questions: list[dict[str, Any]] = []
        for idx, q in enumerate(questions):
            qid = f"q_{uuid.uuid4().hex[:12]}"
            q_doc = {
                "id": qid,
                "quizId": quiz_id,
                "ownerId": owner_id,
                "order": idx,
                "questionType": q.question_type,
                "questionText": q.question_text,
                "options": q.options,
                "correctAnswer": q.correct_answer,
                "explanation": q.explanation,
                "subjectName": q.subject_name,
                "topicId": q.topic_id,
                "topicTitle": q.topic_title,
                "difficulty": q.difficulty,
                "marks": q.marks,
                "negativeMarks": q.negative_marks,
                "language": q.language,
                "sourceRef": q.source_ref,
                "fingerprint": q.fingerprint,
                "createdBy": owner_id,
                "status": "validated",
                "version": 1,
                "createdAt": now,
                "updatedAt": now,
            }
            batch.set(quiz_ref.collection("questions").document(qid), q_doc)
            batch.set(self._question_bank.document(qid), q_doc)
            stored_questions.append(q_doc)

        batch.commit()
        return _normalize_quiz(quiz_ref.get().to_dict() or quiz_payload), stored_questions

    def list_quizzes(self, *, owner_id: str) -> list[dict[str, Any]]:
        query = self._quizzes.where("ownerId", "==", owner_id).limit(100)
        items = [_normalize_quiz(s.to_dict() or {}) for s in query.stream()]
        items.sort(key=lambda x: x["createdAt"], reverse=True)
        return items

    def get_quiz_with_questions(
        self, *, quiz_id: str, owner_id: str
    ) -> tuple[dict[str, Any], list[dict[str, Any]]] | None:
        quiz_ref = self._quizzes.document(quiz_id)
        snap = quiz_ref.get()
        if not snap.exists:
            return None
        data = snap.to_dict() or {}
        if data.get("ownerId") != owner_id:
            raise PermissionError("You do not have access to this quiz.")

        q_docs = list(quiz_ref.collection("questions").stream())
        q_docs.sort(key=lambda d: int((d.to_dict() or {}).get("order", 0)))
        questions = [d.to_dict() or {} for d in q_docs]
        return _normalize_quiz(data), questions

    def save_attempt(
        self,
        *,
        owner_id: str,
        quiz: dict[str, Any],
        result: dict[str, Any],
        auto_submitted: bool,
    ) -> dict[str, Any]:
        attempt_id = f"att_{uuid.uuid4().hex[:12]}"
        now = firestore.SERVER_TIMESTAMP
        user_ref = self._db.collection("users").document(owner_id)
        attempt_ref = user_ref.collection("quizAttempts").document(attempt_id)

        payload = {
            "id": attempt_id,
            "quizId": quiz["id"],
            "quizTitle": quiz["title"],
            "mode": quiz["mode"],
            "ownerId": owner_id,
            "totalScore": result["totalScore"],
            "maxScore": result["maxScore"],
            "correctCount": result["correctCount"],
            "incorrectCount": result["incorrectCount"],
            "unattemptedCount": result["unattemptedCount"],
            "accuracyPercent": result["accuracyPercent"],
            "timeSpentSeconds": result["timeSpentSeconds"],
            "subjectBreakdown": result["subjectBreakdown"],
            "topicBreakdown": result["topicBreakdown"],
            "weakAreas": result["weakAreas"],
            "suggestedNextSteps": result["suggestedNextSteps"],
            "autoSubmitted": auto_submitted,
            "createdBy": owner_id,
            "status": "completed",
            "version": 1,
            "createdAt": now,
            "updatedAt": now,
        }
        attempt_ref.set(payload)

        batch = self._db.batch()
        for resp in result["responses"]:
            r_id = f"resp_{uuid.uuid4().hex[:10]}"
            batch.set(
                attempt_ref.collection("responses").document(r_id),
                {**resp, "id": r_id, "ownerId": owner_id, "createdAt": now},
            )

        # Persist real topic progress & study session so Dashboard reflects live results
        for tb in result["topicBreakdown"]:
            tid = tb.get("topicId")
            if tid:
                batch.set(
                    user_ref.collection("progress").document(tid),
                    {
                        "id": tid,
                        "topicTitle": tb.get("topicTitle", ""),
                        "subjectName": tb.get("subjectName", ""),
                        "accuracyPercent": tb.get("accuracyPercent", 0.0),
                        "lastScore": tb.get("score", 0.0),
                        "lastMaxScore": tb.get("maxScore", 0.0),
                        "completionPercent": 100 if tb.get("accuracyPercent", 0) >= 60 else 50,
                        "ownerId": owner_id,
                        "updatedAt": now,
                    },
                    merge=True,
                )

        if result["timeSpentSeconds"] > 0:
            sess_id = f"sess_{uuid.uuid4().hex[:10]}"
            batch.set(
                user_ref.collection("studySessions").document(sess_id),
                {
                    "id": sess_id,
                    "ownerId": owner_id,
                    "kind": quiz["mode"],
                    "quizId": quiz["id"],
                    "durationMinutes": max(1, round(result["timeSpentSeconds"] / 60)),
                    "createdAt": now,
                },
            )

        batch.commit()
        return {
            **_normalize_attempt(attempt_ref.get().to_dict() or payload),
            "responses": result["responses"],
        }

    def list_attempts(self, *, owner_id: str) -> list[dict[str, Any]]:
        col = self._db.collection("users").document(owner_id).collection("quizAttempts")
        items = [_normalize_attempt(s.to_dict() or {}) for s in col.limit(100).stream()]
        items.sort(key=lambda x: x["createdAt"], reverse=True)
        return items

    def get_attempt_detail(self, *, attempt_id: str, owner_id: str) -> dict[str, Any] | None:
        attempt_ref = (
            self._db.collection("users")
            .document(owner_id)
            .collection("quizAttempts")
            .document(attempt_id)
        )
        snap = attempt_ref.get()
        if not snap.exists:
            return None
        data = snap.to_dict() or {}
        if data.get("ownerId") != owner_id:
            raise PermissionError("You do not have access to this attempt.")
        responses = [r.to_dict() or {} for r in attempt_ref.collection("responses").stream()]
        return {**_normalize_attempt(data), "responses": responses}

    def delete_user_quizzes(self, *, owner_id: str) -> int:
        deleted = 0
        for snap in self._quizzes.where("ownerId", "==", owner_id).limit(200).stream():
            for q_snap in snap.reference.collection("questions").stream():
                q_snap.reference.delete()
                deleted += 1
            snap.reference.delete()
            deleted += 1
        for qb in self._question_bank.where("ownerId", "==", owner_id).limit(500).stream():
            qb.reference.delete()
            deleted += 1
        return deleted
