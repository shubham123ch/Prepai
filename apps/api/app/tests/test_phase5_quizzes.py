from typing import Any

from fastapi.testclient import TestClient

from app.ai.prompts.questions import ValidatedQuestion, validate_generated_questions
from app.ai.providers.base import AIProvider, GenerationResult
from app.api.v1.router import get_ai, get_quiz_repo, get_syllabus_repo, get_vector_store
from app.auth.dependencies import AuthenticatedUser, get_current_user
from app.firestore.quiz_repo import QuizRepository
from app.main import app
from app.quizzes.scoring import score_quiz_submission


class FakeQuizAI(AIProvider):
    async def generate_text(
        self,
        prompt: str,
        *,
        system_instruction: str | None = None,
        temperature: float = 0.2,
    ) -> GenerationResult:
        raw = """[
          {
            "type": "single_mcq",
            "questionText": "What is the product of HCF and LCM of two positive integers a and b?",
            "options": ["a + b", "a - b", "a * b", "a / b"],
            "correctAnswer": "a * b",
            "explanation": "Fundamental identity: HCF(a, b) * LCM(a, b) = a * b.",
            "topicId": "t1"
          },
          {
            "type": "multi_mcq",
            "questionText": "Which of the following numbers are prime numbers?",
            "options": ["2", "9", "11", "15"],
            "correctAnswer": ["2", "11"],
            "explanation": "2 and 11 have exactly two positive divisors.",
            "topicId": "t1"
          },
          {
            "type": "true_false",
            "questionText": "Every rational number can be expressed as p/q with q not equal to 0.",
            "options": ["True", "False"],
            "correctAnswer": "True",
            "explanation": "This is the definition of rational numbers.",
            "topicId": "t2"
          },
          {
            "type": "numerical",
            "questionText": "Calculate the LCM of 12 and 18.",
            "options": [],
            "correctAnswer": "36",
            "explanation": "12=2^2*3, 18=2*3^2, so LCM=2^2*3^2=36.",
            "topicId": "t2"
          },
          {
            "type": "single_mcq",
            "questionText": "What is the product of HCF and LCM of two positive integers a and b?",
            "options": ["a + b", "a - b", "a * b", "a / b"],
            "correctAnswer": "a * b",
            "explanation": "Duplicate question should be rejected.",
            "topicId": "t1"
          }
        ]"""
        return GenerationResult(
            text=raw,
            model="mock-gemini-3.8-flash",
            input_tokens=200,
            output_tokens=180,
        )

    async def embed_texts(self, texts: list[str]) -> list[list[float]]:
        return [[0.5, 0.5] for _ in texts]


class MemoryQuizRepo(QuizRepository):
    def __init__(self) -> None:
        self.quizzes: dict[str, dict[str, Any]] = {}
        self.questions: dict[str, list[dict[str, Any]]] = {}
        self.attempts: dict[str, dict[str, Any]] = {}

    def create_quiz(
        self,
        *,
        owner_id: str,
        quiz_meta: dict[str, Any],
        questions: list[ValidatedQuestion],
    ) -> tuple[dict[str, Any], list[dict[str, Any]]]:
        qid = f"quiz_{len(self.quizzes) + 1}"
        quiz = {**quiz_meta, "id": qid, "ownerId": owner_id, "questionCount": len(questions)}
        q_list = [
            {
                "id": f"q_{i + 1}",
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
                "version": 1,
            }
            for i, q in enumerate(questions)
        ]
        self.quizzes[qid] = quiz
        self.questions[qid] = q_list
        return quiz, q_list

    def list_quizzes(self, *, owner_id: str) -> list[dict[str, Any]]:
        return [q for q in self.quizzes.values() if q["ownerId"] == owner_id]

    def get_quiz_with_questions(
        self, *, quiz_id: str, owner_id: str
    ) -> tuple[dict[str, Any], list[dict[str, Any]]] | None:
        quiz = self.quizzes.get(quiz_id)
        if not quiz:
            return None
        if quiz["ownerId"] != owner_id:
            raise PermissionError("forbidden")
        return quiz, self.questions[quiz_id]

    def save_attempt(
        self,
        *,
        owner_id: str,
        quiz: dict[str, Any],
        result: dict[str, Any],
        auto_submitted: bool,
    ) -> dict[str, Any]:
        att_id = f"att_{len(self.attempts) + 1}"
        record = {
            "id": att_id,
            "quizId": quiz["id"],
            "quizTitle": quiz["title"],
            "mode": quiz["mode"],
            "ownerId": owner_id,
            "autoSubmitted": auto_submitted,
            **result,
        }
        self.attempts[att_id] = record
        return record

    def list_attempts(self, *, owner_id: str) -> list[dict[str, Any]]:
        return [a for a in self.attempts.values() if a["ownerId"] == owner_id]

    def get_attempt_detail(self, *, attempt_id: str, owner_id: str) -> dict[str, Any] | None:
        att = self.attempts.get(attempt_id)
        if att and att["ownerId"] != owner_id:
            raise PermissionError("forbidden")
        return att

    def delete_user_quizzes(self, *, owner_id: str) -> int:
        return 0


class StubSyllabusRepo:
    def get_syllabus(self, *, syllabus_id: str, owner_id: str) -> dict | None:
        if owner_id != "alice":
            raise PermissionError("forbidden")
        return {"id": syllabus_id, "ownerId": "alice", "title": "SSC Quant", "examId": "ssc-cgl"}

    def get_syllabus_tree(self, *, syllabus_id: str, owner_id: str) -> list[dict]:
        return [
            {
                "id": "s1",
                "name": "Quant",
                "chapters": [
                    {
                        "id": "c1",
                        "title": "Numbers",
                        "topics": [
                            {
                                "id": "t1",
                                "title": "HCF & LCM",
                                "subtopics": ["Product rule"],
                                "sourcePages": [1],
                            },
                            {
                                "id": "t2",
                                "title": "Number Properties",
                                "subtopics": ["Rationals"],
                                "sourcePages": [2],
                            },
                        ],
                    }
                ],
            }
        ]


client = TestClient(app)


def test_question_validator_rejects_bad_and_duplicate_questions() -> None:
    import json

    raw = json.dumps(
        [
            {
                "type": "single_mcq",
                "questionText": "Too short?",
                "options": ["A", "B"],
                "correctAnswer": "A",
                "explanation": "Valid explanation.",
            },
            {
                "type": "single_mcq",
                "questionText": "Valid question stem with enough length?",
                "options": ["A", "A"],
                "correctAnswer": "A",
                "explanation": "Duplicate opts.",
            },
            {
                "type": "single_mcq",
                "questionText": "Which planet is closest to the Sun in our solar system?",
                "options": ["Venus", "Mercury"],
                "correctAnswer": "Mars",
                "explanation": "Mismatch.",
            },
            {
                "type": "numerical",
                "questionText": "What is the square root of one hundred forty four?",
                "options": [],
                "correctAnswer": "abc",
                "explanation": "Not numeric.",
            },
            {
                "type": "true_false",
                "questionText": "Is zero an even integer in standard arithmetic?",
                "options": ["True", "False"],
                "correctAnswer": "True",
                "explanation": "0 is divisible by 2.",
            },
        ]
    )
    valid, rejected = validate_generated_questions(
        raw,
        topics_by_id={},
        fallback_topic={"id": "t1", "title": "Math", "subjectName": "Math"},
        allowed_types=["single_mcq", "numerical", "true_false"],
        difficulty="beginner",
        marks_per_question=1.0,
        negative_marks=0.25,
        language="en",
    )
    assert len(valid) == 1
    assert valid[0].question_type == "true_false"
    assert len(rejected) == 4


def test_scoring_engine_negative_marking_and_weak_areas() -> None:
    qs = [
        {
            "id": "q1",
            "questionType": "single_mcq",
            "questionText": "Q1",
            "correctAnswer": "B",
            "explanation": "Exp1",
            "subjectName": "Math",
            "topicId": "t1",
            "topicTitle": "Algebra",
            "marks": 2.0,
            "negativeMarks": 0.5,
        },
        {
            "id": "q2",
            "questionType": "numerical",
            "questionText": "Q2",
            "correctAnswer": "36",
            "explanation": "Exp2",
            "subjectName": "Reasoning",
            "topicId": "t2",
            "topicTitle": "Series",
            "marks": 2.0,
            "negativeMarks": 0.5,
        },
        {
            "id": "q3",
            "questionType": "true_false",
            "questionText": "Q3",
            "correctAnswer": "True",
            "explanation": "Exp3",
            "subjectName": "Reasoning",
            "topicId": "t2",
            "topicTitle": "Series",
            "marks": 2.0,
            "negativeMarks": 0.5,
        },
    ]
    res = score_quiz_submission(
        questions=qs,
        answers={"q1": "B", "q2": "99", "q3": ""},
        time_spent_seconds=120,
        negative_marking_enabled=True,
    )
    assert res["totalScore"] == 1.5  # +2.0 - 0.5 + 0
    assert res["maxScore"] == 6.0
    assert res["correctCount"] == 1
    assert res["incorrectCount"] == 1
    assert res["unattemptedCount"] == 1
    assert res["accuracyPercent"] == 50.0
    assert len(res["weakAreas"]) == 1
    assert res["weakAreas"][0]["topicTitle"] == "Series"


def test_quiz_lifecycle_sanitization_scoring_and_isolation() -> None:
    quiz_repo = MemoryQuizRepo()

    async def alice() -> AuthenticatedUser:
        return AuthenticatedUser(uid="alice", email="alice@prepai.local")

    app.dependency_overrides[get_current_user] = alice
    app.dependency_overrides[get_ai] = lambda: FakeQuizAI()
    app.dependency_overrides[get_quiz_repo] = lambda: quiz_repo
    app.dependency_overrides[get_syllabus_repo] = lambda: StubSyllabusRepo()
    app.dependency_overrides[get_vector_store] = lambda: object()

    try:
        created = client.post(
            "/api/v1/quizzes",
            json={
                "syllabusId": "syl_1",
                "title": "Numbers Drill",
                "mode": "topic_quiz",
                "questionTypes": ["single_mcq", "multi_mcq", "true_false", "numerical"],
                "questionCount": 4,
                "marksPerQuestion": 2.0,
                "negativeMarks": 0.5,
                "negativeMarkingEnabled": True,
                "timed": True,
                "durationMinutes": 10,
            },
        )
        assert created.status_code == 201
        body = created.json()
        # Duplicate 5th question was rejected by validator!
        assert body["questionCount"] == 4
        assert body["rejectedCount"] == 1
        # Answers & explanations MUST be hidden before submission
        for q in body["questions"]:
            assert "correctAnswer" not in q
            assert "explanation" not in q

        # Submit mixed answers
        submit = client.post(
            f"/api/v1/quizzes/{body['id']}/submit",
            json={
                "answers": {
                    "q_1": "a * b",
                    "q_2": ["2", "11"],
                    "q_3": "False",
                    "q_4": "36",
                },
                "timeSpentSeconds": 95,
            },
        )
        assert submit.status_code == 200
        res = submit.json()
        assert res["correctCount"] == 3
        assert res["incorrectCount"] == 1
        assert res["totalScore"] == 5.5  # 6.0 - 0.5
        assert res["responses"][0]["explanation"]

        # Bob cannot read or submit Alice's quiz
        async def bob() -> AuthenticatedUser:
            return AuthenticatedUser(uid="bob", email="bob@prepai.local")

        app.dependency_overrides[get_current_user] = bob
        assert client.get(f"/api/v1/quizzes/{body['id']}").status_code == 403
        assert (
            client.post(f"/api/v1/quizzes/{body['id']}/submit", json={"answers": {}}).status_code
            == 403
        )
    finally:
        app.dependency_overrides.clear()
