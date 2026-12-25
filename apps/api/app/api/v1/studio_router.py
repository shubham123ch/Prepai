from datetime import UTC, datetime
from typing import Any, Literal

from fastapi import APIRouter, Depends, File, Form, Header, UploadFile, status
from google.cloud import firestore
from pydantic import BaseModel, Field

from app.ai.exam_studio import (
    analyze_pyq_text,
    generate_concept_notes,
    generate_question_bank,
    generate_revision_pack,
    resolve_api_key,
    run_ai_teacher_turn,
    run_mock_interview_turn,
    translate_study_content,
)
from app.auth.dependencies import AuthenticatedUser, get_current_user
from app.core.config import Settings, get_settings
from app.core.errors import AppError
from app.firebase.client import get_firestore_client
from app.firestore.syllabus_repo import FirestoreSyllabusRepository
from app.storage.service import sanitize_filename
from app.syllabus.extractor import extract_document

router = APIRouter(prefix="/studio", tags=["studio"])


def _now_iso() -> str:
    return datetime.now(UTC).isoformat()


def _serialize_doc(snap: Any) -> dict[str, Any]:
    data = snap.to_dict() or {}
    data["id"] = data.get("id", snap.id)
    for k in ("createdAt", "updatedAt"):
        v = data.get(k)
        if hasattr(v, "isoformat"):
            data[k] = v.isoformat()
    return data


def _user_col(uid: str, name: str):
    return get_firestore_client().collection("users").document(uid).collection(name)


def _resolve_topic_context(
    *, uid: str, syllabus_id: str | None, topic_id: str | None
) -> tuple[str, str, str, list[str]]:
    if not syllabus_id:
        return "", "", "", []
    syl_repo = FirestoreSyllabusRepository(get_firestore_client())
    syl = syl_repo.get_syllabus(syllabus_id=syllabus_id, owner_id=uid)
    if not syl:
        return "", "", "", []
    exam_name = str(syl.get("examId") or syl.get("title") or "")
    if not topic_id:
        return exam_name, "", "", []
    for subj in syl_repo.get_syllabus_tree(syllabus_id=syllabus_id, owner_id=uid):
        for chap in subj.get("chapters", []):
            for t in chap.get("topics", []):
                if t.get("id") == topic_id:
                    return (
                        exam_name,
                        str(subj.get("name", "")),
                        str(t.get("title", "")),
                        list(t.get("subtopics", []) or []),
                    )
    return exam_name, "", "", []


# --- Request Models ---


class ConceptNoteGenerateRequest(BaseModel):
    syllabusId: str | None = None
    topicId: str | None = None
    examName: str = Field(default="Competitive Examination", max_length=140)
    subjectName: str = Field(default="General", max_length=120)
    topicTitle: str = Field(min_length=2, max_length=180)
    subtopics: list[str] = Field(default_factory=list, max_length=20)
    language: Literal["en", "hi", "hinglish"] = "en"
    mode: Literal["beginner", "exam", "advanced"] = "exam"


class QuestionBankGenerateRequest(BaseModel):
    syllabusId: str | None = None
    topicId: str | None = None
    examName: str = Field(default="Competitive Examination", max_length=140)
    subjectName: str = Field(default="General", max_length=120)
    topicTitle: str = Field(min_length=2, max_length=180)
    questionTypes: list[str] = Field(default_factory=lambda: ["single_mcq"], max_length=10)
    difficulty: Literal["Easy", "Moderate", "Difficult", "Advanced"] = "Moderate"
    count: int = Field(default=5, ge=1, le=20)
    language: Literal["en", "hi", "hinglish"] = "en"


class RevisionPackGenerateRequest(BaseModel):
    syllabusId: str | None = None
    examName: str = Field(default="Competitive Examination", max_length=140)
    subjectName: str = Field(min_length=2, max_length=120)
    topics: list[str] = Field(default_factory=list, max_length=25)
    language: Literal["en", "hi", "hinglish"] = "en"


class MockInterviewTurnRequest(BaseModel):
    sessionId: str | None = None
    examName: str = Field(default="Competitive Examination", max_length=140)
    interviewType: str = Field(default="UPSC / General Personality Test", max_length=100)
    focusTopic: str = Field(default="General Profile & Current Affairs", max_length=180)
    language: Literal["en", "hi", "hinglish"] = "en"
    candidateAnswer: str | None = Field(default=None, max_length=4000)


class AiTeacherTurnRequest(BaseModel):
    examName: str = Field(default="Competitive Examination", max_length=140)
    subjectName: str = Field(default="General", max_length=120)
    topicTitle: str = Field(min_length=2, max_length=180)
    language: Literal["en", "hi", "hinglish"] = "en"
    history: list[dict[str, str]] = Field(default_factory=list, max_length=20)
    studentMessage: str = Field(default="Start teaching this topic from basics.", max_length=3000)


class TranslateContentRequest(BaseModel):
    content: str = Field(min_length=1, max_length=12000)
    targetLanguage: Literal["en", "hi", "hinglish"] = "hi"


# --- Status ---


@router.get("/status")
async def studio_status(settings: Settings = Depends(get_settings)) -> dict:
    return {
        "serverAiConfigured": settings.ai_configured,
        "supportsByokHeader": True,
        "primaryModel": settings.gemini_text_model,
    }


# --- 16-Section Concept Notes ---


@router.post("/notes/generate", status_code=status.HTTP_201_CREATED)
async def create_concept_note(
    payload: ConceptNoteGenerateRequest,
    user: AuthenticatedUser = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
    x_gemini_api_key: str | None = Header(default=None, alias="X-Gemini-Api-Key"),
) -> dict:
    api_key = resolve_api_key(settings, x_gemini_api_key)
    exam_name, subj_name, topic_title, subtopics = _resolve_topic_context(
        uid=user.uid, syllabus_id=payload.syllabusId, topic_id=payload.topicId
    )
    gen = generate_concept_notes(
        api_key=api_key,
        primary_model=settings.gemini_text_model,
        exam_name=exam_name or payload.examName,
        subject_name=subj_name or payload.subjectName,
        topic_title=topic_title or payload.topicTitle,
        subtopics=subtopics or payload.subtopics,
        language=payload.language,
        mode=payload.mode,
    )
    ref = _user_col(user.uid, "conceptNotes").document()
    now_iso = _now_iso()
    record = {
        "id": ref.id,
        "ownerId": user.uid,
        "syllabusId": payload.syllabusId or "",
        "topicId": payload.topicId or "",
        "examName": exam_name or payload.examName,
        "subjectName": subj_name or payload.subjectName,
        "topicTitle": topic_title or payload.topicTitle,
        "mode": payload.mode,
        "language": payload.language,
        "bookmarked": False,
        **gen,
        "createdAt": firestore.SERVER_TIMESTAMP,
        "updatedAt": firestore.SERVER_TIMESTAMP,
    }
    ref.set(record)
    return {**record, "createdAt": now_iso, "updatedAt": now_iso}


@router.get("/notes")
async def list_concept_notes(
    user: AuthenticatedUser = Depends(get_current_user),
) -> list[dict]:
    snaps = _user_col(user.uid, "conceptNotes").limit(50).stream()
    items = [_serialize_doc(s) for s in snaps]
    items.sort(key=lambda x: str(x.get("createdAt", "")), reverse=True)
    return items


@router.delete("/notes/{note_id}")
async def delete_concept_note(
    note_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict:
    ref = _user_col(user.uid, "conceptNotes").document(note_id)
    if not ref.get().exists:
        raise AppError(status_code=404, code="NOTE_NOT_FOUND", message="Concept note not found.")
    ref.delete()
    return {"deleted": True, "id": note_id}


# --- 10-Type Question Bank ---


@router.post("/questions/generate", status_code=status.HTTP_201_CREATED)
async def create_question_bank_items(
    payload: QuestionBankGenerateRequest,
    user: AuthenticatedUser = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
    x_gemini_api_key: str | None = Header(default=None, alias="X-Gemini-Api-Key"),
) -> dict:
    api_key = resolve_api_key(settings, x_gemini_api_key)
    exam_name, subj_name, topic_title, _ = _resolve_topic_context(
        uid=user.uid, syllabus_id=payload.syllabusId, topic_id=payload.topicId
    )
    gen = generate_question_bank(
        api_key=api_key,
        primary_model=settings.gemini_text_model,
        exam_name=exam_name or payload.examName,
        subject_name=subj_name or payload.subjectName,
        topic_title=topic_title or payload.topicTitle,
        question_types=payload.questionTypes,
        difficulty=payload.difficulty,
        count=payload.count,
        language=payload.language,
    )
    col = _user_col(user.uid, "questionBank")
    saved = []
    now_iso = _now_iso()
    for q in gen["questions"]:
        ref = col.document()
        rec = {
            "id": ref.id,
            "ownerId": user.uid,
            "syllabusId": payload.syllabusId or "",
            "topicId": payload.topicId or "",
            "examName": exam_name or payload.examName,
            "subjectName": subj_name or payload.subjectName,
            "topicTitle": topic_title or payload.topicTitle,
            "language": payload.language,
            **q,
            "model": gen["model"],
            "createdAt": firestore.SERVER_TIMESTAMP,
        }
        ref.set(rec)
        saved.append({**rec, "createdAt": now_iso})
    return {
        "questions": saved,
        "count": len(saved),
        "model": gen["model"],
        "inputTokens": gen["inputTokens"],
        "outputTokens": gen["outputTokens"],
    }


@router.get("/questions")
async def list_question_bank(
    user: AuthenticatedUser = Depends(get_current_user),
) -> list[dict]:
    snaps = _user_col(user.uid, "questionBank").limit(100).stream()
    items = [_serialize_doc(s) for s in snaps]
    items.sort(key=lambda x: str(x.get("createdAt", "")), reverse=True)
    return items


@router.delete("/questions/{question_id}")
async def delete_question_bank_item(
    question_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict:
    ref = _user_col(user.uid, "questionBank").document(question_id)
    if not ref.get().exists:
        raise AppError(status_code=404, code="NOT_FOUND", message="Question not found.")
    ref.delete()
    return {"deleted": True, "id": question_id}


# --- PYQ Analyzer & Question Extractor ---


@router.post("/pyq/analyze", status_code=status.HTTP_201_CREATED)
async def analyze_pyq(
    examName: str = Form(default="Competitive Examination"),
    year: str = Form(default=""),
    language: Literal["en", "hi", "hinglish"] = Form(default="en"),
    rawText: str = Form(default=""),
    file: UploadFile | None = File(default=None),
    user: AuthenticatedUser = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
    x_gemini_api_key: str | None = Header(default=None, alias="X-Gemini-Api-Key"),
) -> dict:
    api_key = resolve_api_key(settings, x_gemini_api_key)
    source_name = "pasted-text.txt"
    text = rawText.strip()
    if file is not None:
        source_name = sanitize_filename(file.filename or "pyq.txt")
        data = await file.read(15 * 1024 * 1024)
        extracted = extract_document(data, source_name, file.content_type)
        joined = "\n\n".join(p.text for p in extracted.pages if p.text.strip())
        if joined:
            text = joined

    if not text:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="EMPTY_PYQ",
            message="Upload a readable PDF/DOCX/TXT PYQ paper or paste the question paper text.",
        )

    analysis = analyze_pyq_text(
        api_key=api_key,
        primary_model=settings.gemini_text_model,
        exam_name=examName,
        year=year,
        raw_text=text,
        language=language,
    )

    ref = _user_col(user.uid, "pyqPapers").document()
    now_iso = _now_iso()
    rec = {
        "id": ref.id,
        "ownerId": user.uid,
        "examName": examName,
        "year": year,
        "sourceFileName": source_name,
        "extractedCount": len(analysis["extractedQuestions"]),
        "patternSummary": analysis["patternSummary"],
        "syllabusAlignment": analysis["syllabusAlignment"],
        "recurringConcepts": analysis["recurringConcepts"],
        "model": analysis["model"],
        "createdAt": firestore.SERVER_TIMESTAMP,
    }
    ref.set(rec)

    # Also save extracted questions straight into the Question Bank
    q_col = _user_col(user.uid, "questionBank")
    saved_questions = []
    for q in analysis["extractedQuestions"]:
        if not isinstance(q, dict) or not str(q.get("stem", "")).strip():
            continue
        q_ref = q_col.document()
        q_doc = {
            "id": q_ref.id,
            "ownerId": user.uid,
            "examName": examName,
            "subjectName": str(q.get("conceptRef", "PYQ")),
            "topicTitle": str(q.get("conceptRef", "PYQ")),
            "language": language,
            "questionType": str(q.get("questionType", "single_mcq")),
            "difficulty": str(q.get("difficulty", "Moderate")),
            "stem": str(q.get("stem", "")).strip(),
            "options": [str(o) for o in (q.get("options") or [])],
            "correctAnswer": str(q.get("correctAnswer", "")).strip(),
            "explanation": str(q.get("explanation", "")).strip(),
            "distractorAnalysis": str(q.get("distractorAnalysis", "")).strip(),
            "conceptRef": str(q.get("conceptRef", "PYQ")).strip(),
            "sourceType": "pyq_extracted",
            "pyqYear": year,
            "createdAt": firestore.SERVER_TIMESTAMP,
        }
        q_ref.set(q_doc)
        saved_questions.append({**q_doc, "createdAt": now_iso})

    return {**rec, "createdAt": now_iso, "extractedQuestions": saved_questions}


@router.get("/pyq")
async def list_pyq_papers(user: AuthenticatedUser = Depends(get_current_user)) -> list[dict]:
    snaps = _user_col(user.uid, "pyqPapers").limit(30).stream()
    items = [_serialize_doc(s) for s in snaps]
    items.sort(key=lambda x: str(x.get("createdAt", "")), reverse=True)
    return items


# --- Revision Center (One-Page Subject Packs) ---


@router.post("/revision-packs/generate", status_code=status.HTTP_201_CREATED)
async def create_revision_pack(
    payload: RevisionPackGenerateRequest,
    user: AuthenticatedUser = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
    x_gemini_api_key: str | None = Header(default=None, alias="X-Gemini-Api-Key"),
) -> dict:
    api_key = resolve_api_key(settings, x_gemini_api_key)
    pack = generate_revision_pack(
        api_key=api_key,
        primary_model=settings.gemini_text_model,
        exam_name=payload.examName,
        subject_name=payload.subjectName,
        topics=payload.topics,
        language=payload.language,
    )
    ref = _user_col(user.uid, "revisionPacks").document()
    now_iso = _now_iso()
    rec = {
        "id": ref.id,
        "ownerId": user.uid,
        "examName": payload.examName,
        "language": payload.language,
        **pack,
        "createdAt": firestore.SERVER_TIMESTAMP,
    }
    ref.set(rec)
    return {**rec, "createdAt": now_iso}


@router.get("/revision-packs")
async def list_revision_packs(user: AuthenticatedUser = Depends(get_current_user)) -> list[dict]:
    snaps = _user_col(user.uid, "revisionPacks").limit(30).stream()
    items = [_serialize_doc(s) for s in snaps]
    items.sort(key=lambda x: str(x.get("createdAt", "")), reverse=True)
    return items


# --- Mock Interview Simulator ---


@router.post("/mock-interview/turn")
async def mock_interview_turn(
    payload: MockInterviewTurnRequest,
    user: AuthenticatedUser = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
    x_gemini_api_key: str | None = Header(default=None, alias="X-Gemini-Api-Key"),
) -> dict:
    api_key = resolve_api_key(settings, x_gemini_api_key)
    col = _user_col(user.uid, "mockInterviews")
    now_iso = _now_iso()

    if payload.sessionId:
        ref = col.document(payload.sessionId)
        snap = ref.get()
        if not snap.exists:
            raise AppError(status_code=404, code="SESSION_NOT_FOUND", message="Session not found.")
        session = snap.to_dict() or {}
        if session.get("ownerId") != user.uid:
            raise AppError(status_code=403, code="FORBIDDEN", message="Access denied.")
        history = list(session.get("messages", []) or [])
    else:
        ref = col.document()
        session = {
            "id": ref.id,
            "ownerId": user.uid,
            "examName": payload.examName,
            "interviewType": payload.interviewType,
            "focusTopic": payload.focusTopic,
            "language": payload.language,
            "messages": [],
            "createdAt": firestore.SERVER_TIMESTAMP,
            "updatedAt": firestore.SERVER_TIMESTAMP,
        }
        history = []

    turn = run_mock_interview_turn(
        api_key=api_key,
        primary_model=settings.gemini_text_model,
        exam_name=session.get("examName", payload.examName),
        interview_type=session.get("interviewType", payload.interviewType),
        target_role_or_topic=session.get("focusTopic", payload.focusTopic),
        language=session.get("language", payload.language),
        history=history,
        candidate_answer=payload.candidateAnswer,
    )

    if payload.candidateAnswer and payload.candidateAnswer.strip():
        history.append(
            {
                "role": "candidate",
                "text": payload.candidateAnswer.strip(),
                "timestamp": now_iso,
            }
        )
    history.append(
        {
            "role": "interviewer",
            "text": turn["nextQuestion"],
            "comment": turn["interviewerComment"],
            "tip": turn["tip"],
            "evaluation": turn["evaluation"],
            "timestamp": now_iso,
        }
    )

    session["messages"] = history
    session["updatedAt"] = firestore.SERVER_TIMESTAMP
    ref.set(session)

    return {
        "sessionId": ref.id,
        "evaluation": turn["evaluation"],
        "nextQuestion": turn["nextQuestion"],
        "interviewerComment": turn["interviewerComment"],
        "tip": turn["tip"],
        "model": turn["model"],
        "messages": history,
    }


@router.get("/mock-interview/sessions")
async def list_mock_interviews(user: AuthenticatedUser = Depends(get_current_user)) -> list[dict]:
    snaps = _user_col(user.uid, "mockInterviews").limit(20).stream()
    items = [_serialize_doc(s) for s in snaps]
    items.sort(key=lambda x: str(x.get("updatedAt", "")), reverse=True)
    return items


# --- Interactive AI Teacher Classroom ---


@router.post("/ai-teacher/turn")
async def ai_teacher_turn(
    payload: AiTeacherTurnRequest,
    user: AuthenticatedUser = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
    x_gemini_api_key: str | None = Header(default=None, alias="X-Gemini-Api-Key"),
) -> dict:
    api_key = resolve_api_key(settings, x_gemini_api_key)
    return run_ai_teacher_turn(
        api_key=api_key,
        primary_model=settings.gemini_text_model,
        exam_name=payload.examName,
        subject_name=payload.subjectName,
        topic_title=payload.topicTitle,
        language=payload.language,
        history=payload.history,
        student_message=payload.studentMessage,
    )


# --- Content Translator ---


@router.post("/translate")
async def translate_content(
    payload: TranslateContentRequest,
    user: AuthenticatedUser = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
    x_gemini_api_key: str | None = Header(default=None, alias="X-Gemini-Api-Key"),
) -> dict:
    api_key = resolve_api_key(settings, x_gemini_api_key)
    return translate_study_content(
        api_key=api_key,
        primary_model=settings.gemini_text_model,
        content=payload.content,
        target_language=payload.targetLanguage,
    )


# --- Content Coverage Matrix ---


@router.get("/coverage")
async def get_content_coverage(user: AuthenticatedUser = Depends(get_current_user)) -> dict:
    syl_repo = FirestoreSyllabusRepository(get_firestore_client())
    syllabuses = syl_repo.list_user_syllabuses(owner_id=user.uid)
    notes = [_serialize_doc(s) for s in _user_col(user.uid, "conceptNotes").limit(200).stream()]
    questions = [_serialize_doc(s) for s in _user_col(user.uid, "questionBank").limit(500).stream()]

    notes_by_topic: dict[str, int] = {}
    for n in notes:
        key = (n.get("topicId") or n.get("topicTitle") or "").strip().lower()
        if key:
            notes_by_topic[key] = notes_by_topic.get(key, 0) + 1

    qs_by_topic: dict[str, int] = {}
    for q in questions:
        key = (q.get("topicId") or q.get("topicTitle") or "").strip().lower()
        if key:
            qs_by_topic[key] = qs_by_topic.get(key, 0) + 1

    rows = []
    for syl in syllabuses[:5]:
        tree = syl_repo.get_syllabus_tree(syllabus_id=syl["id"], owner_id=user.uid)
        for subj in tree:
            for chap in subj.get("chapters", []):
                for t in chap.get("topics", []):
                    tid = str(t.get("id", ""))
                    title = str(t.get("title", ""))
                    nc = notes_by_topic.get(tid.lower(), 0) or notes_by_topic.get(title.lower(), 0)
                    qc = qs_by_topic.get(tid.lower(), 0) or qs_by_topic.get(title.lower(), 0)
                    rows.append(
                        {
                            "syllabusId": syl["id"],
                            "syllabusTitle": syl.get("title", ""),
                            "subjectName": subj.get("name", ""),
                            "topicId": tid,
                            "topicTitle": title,
                            "subtopics": list(t.get("subtopics", []) or []),
                            "notesCount": nc,
                            "questionCount": qc,
                        }
                    )

    return {
        "totalTopics": len(rows),
        "coveredWithNotes": sum(1 for r in rows if r["notesCount"] > 0),
        "coveredWithQuestions": sum(1 for r in rows if r["questionCount"] > 0),
        "totalNotesSaved": len(notes),
        "totalQuestionsSaved": len(questions),
        "rows": rows,
    }
