import random
import re
import uuid
from typing import Any, Literal

from fastapi import APIRouter, Depends, File, Form, Query, UploadFile, status
from pydantic import BaseModel, Field

from app.ai.prompts.questions import (
    QUESTION_SYSTEM_INSTRUCTION,
    build_question_generation_prompt,
    validate_generated_questions,
)
from app.ai.prompts.study_materials import (
    SYSTEM_INSTRUCTION,
    build_study_material_prompt,
    parse_flashcards_json,
)
from app.ai.prompts.tutor import TUTOR_SYSTEM_INSTRUCTION, build_tutor_prompt
from app.ai.providers.base import AIProvider, VectorStore
from app.ai.providers.gemini import get_ai_provider
from app.ai.rag.chunker import build_syllabus_chunks
from app.ai.retrieval.firestore_vector_store import FirestoreVectorStore
from app.auth.dependencies import AuthenticatedUser, get_current_user
from app.core.config import Settings, get_settings
from app.core.errors import AppError, not_implemented
from app.firebase.client import delete_auth_user, get_firestore_client
from app.firestore.content_repo import (
    ContentRepository,
    FirestoreContentRepository,
    make_cache_key,
)
from app.firestore.exam_repo import ExamRepository, FirestoreExamRepository
from app.firestore.planner_repo import FirestorePlannerRepository, PlannerRepository
from app.firestore.quiz_repo import (
    FirestoreQuizRepository,
    QuizRepository,
    sanitize_question_for_attempt,
)
from app.firestore.syllabus_repo import FirestoreSyllabusRepository, SyllabusRepository
from app.firestore.tutor_repo import FirestoreTutorRepository, TutorRepository
from app.firestore.user_repo import FirestoreUserRepository, UserRepository
from app.firestore.voice_repo import FirestoreVoiceRepository, VoiceRepository
from app.planner.spaced_repetition import build_analytics_summary, build_study_plan_schedule
from app.quizzes.scoring import score_quiz_submission
from app.storage.service import StorageService, get_storage_service, sanitize_filename
from app.syllabus.extractor import detect_file_kind, extract_document
from app.syllabus.structurer import structure_syllabus_pages
from app.voice.token_provider import VoiceTokenProvider, get_voice_token_provider
from app.voice.tools import ALLOWED_VOICE_TOOLS, execute_voice_tool

router = APIRouter()

_SLUG_RE = re.compile(r"[^a-z0-9]+")


class UserProfileUpdateRequest(BaseModel):
    displayName: str | None = Field(default=None, min_length=1, max_length=100)
    preferredLanguage: Literal["en", "hi", "hinglish"] | None = None
    targetExamId: str | None = Field(default=None, max_length=80)
    targetExamDate: str | None = Field(default=None, max_length=32)
    dailyStudyMinutes: int | None = Field(default=None, ge=15, le=960)


class ExamCreateRequest(BaseModel):
    id: str | None = Field(default=None, max_length=80)
    name: str = Field(min_length=2, max_length=120)
    conductingAuthority: str = Field(min_length=2, max_length=140)
    category: str = Field(min_length=2, max_length=80)
    languages: list[Literal["en", "hi", "hinglish"]] = Field(default_factory=lambda: ["en"])
    pattern: str = Field(default="", max_length=500)
    subjects: list[str] = Field(default_factory=list, max_length=40)
    totalMarks: int = Field(default=100, ge=1, le=2000)
    negativeMarking: float = Field(default=0.0, ge=0.0, le=5.0)
    durationMinutes: int = Field(default=60, ge=10, le=360)
    difficulty: Literal["beginner", "intermediate", "advanced"] = "intermediate"
    stages: list[str] = Field(default_factory=list, max_length=10)
    status: Literal["draft", "published", "archived"] = "published"


class TopicUpdateRequest(BaseModel):
    subjectId: str = Field(min_length=1, max_length=80)
    chapterId: str = Field(min_length=1, max_length=80)
    title: str | None = Field(default=None, min_length=1, max_length=180)
    subtopics: list[str] | None = Field(default=None, max_length=30)
    completionPercent: int | None = Field(default=None, ge=0, le=100)


class ContentGenerateRequest(BaseModel):
    syllabusId: str = Field(min_length=1, max_length=80)
    topicId: str = Field(min_length=1, max_length=80)
    kind: Literal[
        "detailed_explanation",
        "short_notes",
        "revision_notes",
        "formula_sheet",
        "comparison_table",
        "summary",
        "flashcards",
    ] = "short_notes"
    language: Literal["en", "hi", "hinglish"] = "en"
    difficulty: Literal["beginner", "intermediate", "advanced"] = "intermediate"
    forceRegenerate: bool = False


class QuizCreateRequest(BaseModel):
    syllabusId: str = Field(min_length=1, max_length=80)
    title: str = Field(min_length=2, max_length=140)
    mode: Literal["topic_quiz", "chapter_quiz", "subject_test", "full_mock", "custom"] = (
        "topic_quiz"
    )
    topicIds: list[str] = Field(default_factory=list, max_length=30)
    questionTypes: list[
        Literal[
            "single_mcq",
            "multi_mcq",
            "true_false",
            "fill_blank",
            "match",
            "short_answer",
            "descriptive",
            "numerical",
        ]
    ] = Field(default_factory=lambda: ["single_mcq"])
    questionCount: int = Field(default=5, ge=1, le=50)
    difficulty: Literal["beginner", "intermediate", "advanced"] = "intermediate"
    language: Literal["en", "hi", "hinglish"] = "en"
    timed: bool = True
    durationMinutes: int = Field(default=15, ge=1, le=240)
    marksPerQuestion: float = Field(default=1.0, ge=0.25, le=10.0)
    negativeMarks: float = Field(default=0.25, ge=0.0, le=5.0)
    negativeMarkingEnabled: bool = True
    randomize: bool = False


class QuizSubmitRequest(BaseModel):
    answers: dict[str, Any] = Field(default_factory=dict)
    timeSpentSeconds: int = Field(default=0, ge=0, le=28800)
    autoSubmitted: bool = False


class TutorConversationCreateRequest(BaseModel):
    title: str | None = Field(default=None, max_length=120)
    examId: str | None = Field(default=None, max_length=80)
    syllabusId: str | None = Field(default=None, max_length=80)
    topicId: str | None = Field(default=None, max_length=80)
    language: Literal["en", "hi", "hinglish"] = "en"


class TutorMessageCreateRequest(BaseModel):
    content: str = Field(min_length=1, max_length=4000)
    mode: Literal["chat", "explain", "hint", "compare", "evaluate_answer"] = "chat"


class VoiceSessionCreateRequest(BaseModel):
    examId: str | None = None
    syllabusId: str | None = None
    topicId: str | None = None
    language: Literal["en", "hi", "hinglish"] = "en"
    saveMode: Literal["none", "transcript", "audio_transcript"] = "none"
    recordingConsentAccepted: bool = False
    consentPolicyVersion: str | None = None


class VoiceConsentRequest(BaseModel):
    accepted: bool
    policyVersion: str = Field(min_length=2, max_length=40)


class VoiceTranscriptAppendRequest(BaseModel):
    role: Literal["user", "assistant"]
    text: str = Field(min_length=1, max_length=4000)


class VoiceSessionCompleteRequest(BaseModel):
    durationSeconds: int = Field(default=0, ge=0, le=7200)


class VoiceToolCallRequest(BaseModel):
    toolName: str = Field(min_length=1, max_length=80)
    arguments: dict[str, Any] = Field(default_factory=dict)


class StudyPlanGenerateRequest(BaseModel):
    syllabusId: str = Field(min_length=1, max_length=80)
    title: str | None = Field(default=None, max_length=120)
    days: int = Field(default=7, ge=1, le=30)
    dailyStudyMinutes: int = Field(default=120, ge=30, le=720)


class RevisionReviewRequest(BaseModel):
    quality: int = Field(ge=1, le=5)


def get_user_repo() -> UserRepository:
    return FirestoreUserRepository(get_firestore_client())


def get_planner_repo() -> PlannerRepository:
    return FirestorePlannerRepository(get_firestore_client())


def get_exam_repo() -> ExamRepository:
    return FirestoreExamRepository(get_firestore_client())


def get_syllabus_repo() -> SyllabusRepository:
    return FirestoreSyllabusRepository(get_firestore_client())


def get_content_repo() -> ContentRepository:
    return FirestoreContentRepository(get_firestore_client())


def get_quiz_repo() -> QuizRepository:
    return FirestoreQuizRepository(get_firestore_client())


def get_tutor_repo() -> TutorRepository:
    return FirestoreTutorRepository(get_firestore_client())


def get_voice_repo() -> VoiceRepository:
    return FirestoreVoiceRepository(get_firestore_client())


def get_voice_tokens() -> VoiceTokenProvider:
    return get_voice_token_provider()


def get_vector_store() -> VectorStore:
    return FirestoreVectorStore(get_firestore_client())


def get_storage() -> StorageService:
    return get_storage_service()


def get_ai() -> AIProvider:
    return get_ai_provider()


@router.get("/meta", tags=["system"])
async def get_meta(settings: Settings = Depends(get_settings)) -> dict:
    return {
        "appName": settings.app_name,
        "version": "1.0.0",
        "phase": 10,
        "supportedLanguages": [
            {"code": "en", "label": "English", "nativeLabel": "English"},
            {"code": "hi", "label": "Hindi", "nativeLabel": "हिन्दी"},
            {"code": "hinglish", "label": "Hinglish", "nativeLabel": "Hinglish"},
        ],
        "storageModes": [
            {
                "mode": "none",
                "label": "Do Not Save",
                "description": "No transcript or audio is stored. Ephemeral session only.",
                "requiresRecordingConsent": False,
            },
            {
                "mode": "transcript",
                "label": "Transcript Only",
                "description": "Saves conversation text so you can review and delete it later.",
                "requiresRecordingConsent": False,
            },
            {
                "mode": "audio_transcript",
                "label": "Audio + Transcript",
                "description": (
                    "Saves text and private audio only after explicit recording consent."
                ),
                "requiresRecordingConsent": True,
            },
        ],
        "authConfigured": settings.auth_configured,
        "aiConfigured": settings.ai_configured,
        "textModel": settings.gemini_text_model,
        "embeddingModel": settings.embedding_model,
        "usingEmulators": settings.using_emulators,
    }


@router.get("/voice/config", tags=["voice"])
async def get_voice_config(settings: Settings = Depends(get_settings)) -> dict:
    return {
        "enabled": settings.live_model_configured,
        "defaultSaveMode": settings.default_conversation_save_mode,
        "maxSessionMinutes": settings.voice_session_max_minutes,
        "tokenTtlSeconds": settings.voice_token_ttl_seconds,
        "maxConcurrentSessions": settings.voice_max_concurrent_sessions,
        "audioStorageAllowed": settings.voice_enable_audio_storage,
        "transcriptStorageAllowed": settings.voice_enable_transcript,
        "supportedLanguages": ["en", "hi", "hinglish"],
        "liveModelConfigured": settings.live_model_configured,
        "consentPolicyVersion": settings.voice_consent_policy_version,
    }


# --- Phase 2: Authenticated User Profile, Data Deletion & Dashboard ---


@router.get("/users/me", tags=["users"])
async def get_me(
    user: AuthenticatedUser = Depends(get_current_user),
    repo: UserRepository = Depends(get_user_repo),
) -> dict:
    profile = repo.get_or_create_profile(
        uid=user.uid,
        email=user.email or "",
        display_name=user.display_name or "",
    )
    profile["emailVerified"] = user.email_verified
    return profile


@router.patch("/users/me", tags=["users"])
async def update_me(
    payload: UserProfileUpdateRequest,
    user: AuthenticatedUser = Depends(get_current_user),
    repo: UserRepository = Depends(get_user_repo),
) -> dict:
    updates = payload.model_dump(exclude_unset=True)
    if not updates:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="EMPTY_UPDATE",
            message="Provide at least one profile field to update.",
        )

    repo.get_or_create_profile(
        uid=user.uid,
        email=user.email or "",
        display_name=user.display_name or "",
    )
    profile = repo.update_profile(uid=user.uid, updates=updates)
    profile["emailVerified"] = user.email_verified
    return profile


@router.delete("/users/me", tags=["users"])
async def delete_me(
    user: AuthenticatedUser = Depends(get_current_user),
    repo: UserRepository = Depends(get_user_repo),
    syl_repo: SyllabusRepository = Depends(get_syllabus_repo),
    storage_svc: StorageService = Depends(get_storage),
    vector_store: VectorStore = Depends(get_vector_store),
    content_repo: ContentRepository = Depends(get_content_repo),
    quiz_repo: QuizRepository = Depends(get_quiz_repo),
    tutor_repo: TutorRepository = Depends(get_tutor_repo),
    voice_repo: VoiceRepository = Depends(get_voice_repo),
) -> dict:
    for rec_path in voice_repo.delete_all_for_user(user_id=user.uid):
        storage_svc.delete_object(path=rec_path)
    tutor_repo.delete_all_for_user(owner_id=user.uid)
    quiz_repo.delete_user_quizzes(owner_id=user.uid)

    for item in content_repo.list_items(owner_id=user.uid):
        content_repo.delete_item(content_id=item["id"], owner_id=user.uid)

    for syl in syl_repo.list_user_syllabuses(owner_id=user.uid):
        if isinstance(vector_store, FirestoreVectorStore):
            vector_store.delete_for_syllabus(owner_id=user.uid, syllabus_id=syl["id"])
        storage_path = syl_repo.delete_syllabus(syllabus_id=syl["id"], owner_id=user.uid)
        if storage_path:
            storage_svc.delete_object(path=storage_path)

    deleted_docs = repo.delete_user_data(uid=user.uid)
    delete_auth_user(user.uid)
    return {
        "deleted": True,
        "uid": user.uid,
        "deletedDocuments": deleted_docs,
    }


@router.get("/dashboard", tags=["dashboard"])
async def get_dashboard(
    user: AuthenticatedUser = Depends(get_current_user),
    repo: UserRepository = Depends(get_user_repo),
    syl_repo: SyllabusRepository = Depends(get_syllabus_repo),
) -> dict:
    repo.get_or_create_profile(
        uid=user.uid,
        email=user.email or "",
        display_name=user.display_name or "",
    )
    summary = repo.get_dashboard_counts(uid=user.uid)
    syllabuses = syl_repo.list_user_syllabuses(owner_id=user.uid)
    if syllabuses:
        latest = syllabuses[0]
        summary["selectedSyllabusName"] = latest["title"]
        summary["hasPersistedData"] = True
        tree = syl_repo.get_syllabus_tree(syllabus_id=latest["id"], owner_id=user.uid)
        topics = [t for subj in tree for ch in subj["chapters"] for t in ch["topics"]]
        if topics:
            avg_completion = sum(t["completionPercent"] for t in topics) / len(topics)
            summary["overallCompletionPercent"] = round(avg_completion, 1)
    return summary


# --- Phase 3: Examination Catalog Management ---


@router.get("/exams", tags=["exams"])
async def list_exams(
    category: str | None = Query(default=None),
    repo: ExamRepository = Depends(get_exam_repo),
) -> list[dict]:
    return repo.list_exams(category=category, include_drafts=False)


@router.get("/exams/{exam_id}", tags=["exams"])
async def get_exam(
    exam_id: str,
    repo: ExamRepository = Depends(get_exam_repo),
) -> dict:
    exam = repo.get_exam(exam_id=exam_id)
    if exam is None or exam["status"] != "published":
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="EXAM_NOT_FOUND",
            message=f"Examination '{exam_id}' was not found.",
        )
    return exam


@router.post("/exams", status_code=status.HTTP_201_CREATED, tags=["exams"])
async def create_exam(
    payload: ExamCreateRequest,
    user: AuthenticatedUser = Depends(get_current_user),
    repo: ExamRepository = Depends(get_exam_repo),
) -> dict:
    if not repo.is_admin(uid=user.uid):
        raise AppError(
            status_code=status.HTTP_403_FORBIDDEN,
            code="ADMIN_REQUIRED",
            message="Only administrators can create or modify global examinations.",
        )
    slug = (payload.id or _SLUG_RE.sub("-", payload.name.lower()).strip("-"))[:80]
    if not slug:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_EXAM_ID",
            message="Could not derive a valid examination identifier.",
        )
    data = payload.model_dump()
    data["id"] = slug
    try:
        return repo.create_exam(payload=data, created_by=user.uid)
    except ValueError as exc:
        raise AppError(
            status_code=status.HTTP_409_CONFLICT,
            code="EXAM_EXISTS",
            message=str(exc),
        ) from exc


# --- Phase 3: Syllabus Upload, Extraction, Structuring & Versioning ---


@router.post("/syllabus/upload", status_code=status.HTTP_201_CREATED, tags=["syllabus"])
async def upload_syllabus(
    file: UploadFile = File(...),
    title: str = Form(...),
    examId: str | None = Form(default=None),
    user: AuthenticatedUser = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
    syl_repo: SyllabusRepository = Depends(get_syllabus_repo),
    storage_svc: StorageService = Depends(get_storage),
) -> dict:
    clean_title = title.strip()
    if not clean_title:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_TITLE",
            message="Syllabus title is required.",
        )

    safe_name = sanitize_filename(file.filename or "syllabus.txt")
    try:
        _, canonical_mime = detect_file_kind(safe_name, file.content_type)
    except ValueError as exc:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="UNSUPPORTED_FILE",
            message=str(exc),
        ) from exc

    max_bytes = settings.upload_max_file_size_mb * 1024 * 1024
    raw_bytes = await file.read(max_bytes + 1)
    if len(raw_bytes) == 0:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="EMPTY_FILE",
            message="Uploaded file is empty.",
        )
    if len(raw_bytes) > max_bytes:
        raise AppError(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            code="FILE_TOO_LARGE",
            message=f"File exceeds maximum allowed size of {settings.upload_max_file_size_mb} MB.",
        )

    doc_key = f"upload_{uuid.uuid4().hex[:10]}"
    storage_path = f"users/{user.uid}/syllabus-uploads/{doc_key}/{safe_name}"
    extra_warnings: list[str] = []
    try:
        storage_svc.upload_bytes(path=storage_path, data=raw_bytes, content_type=canonical_mime)
    except Exception as exc:
        import logging

        logging.getLogger(__name__).warning(
            "Storage upload unavailable; continuing with Firestore-only extraction: %s: %s",
            type(exc).__name__,
            exc,
        )
        storage_path = ""
        extra_warnings.append(
            "Raw file backup is unavailable on this environment (no Storage bucket configured); "
            "extracted syllabus structure was saved directly to Firestore."
        )

    try:
        extracted = extract_document(raw_bytes, safe_name, file.content_type)
    except Exception as exc:
        if storage_path:
            try:
                storage_svc.delete_object(path=storage_path)
            except Exception:
                pass
        raise AppError(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            code="EXTRACTION_FAILED",
            message=f"Could not extract text from '{safe_name}': {exc}",
        ) from exc

    structured = structure_syllabus_pages(extracted.pages)
    warnings = [*extra_warnings, *extracted.warnings, *structured.warnings]

    syllabus = syl_repo.save_uploaded_syllabus(
        owner_id=user.uid,
        title=clean_title[:140],
        exam_id=examId.strip() if examId and examId.strip() else None,
        file_name=safe_name,
        content_type=canonical_mime,
        file_size_bytes=len(raw_bytes),
        storage_path=storage_path,
        file_kind=extracted.file_kind,
        page_count=len(extracted.pages),
        ocr_used=extracted.ocr_used,
        needs_ocr=extracted.needs_ocr,
        warnings=warnings,
        structured=structured,
    )
    subjects = syl_repo.get_syllabus_tree(syllabus_id=syllabus["id"], owner_id=user.uid)
    return {**syllabus, "subjects": subjects}


@router.get("/syllabus", tags=["syllabus"])
async def list_syllabuses(
    user: AuthenticatedUser = Depends(get_current_user),
    syl_repo: SyllabusRepository = Depends(get_syllabus_repo),
) -> list[dict]:
    return syl_repo.list_user_syllabuses(owner_id=user.uid)


@router.get("/syllabus/{syllabus_id}", tags=["syllabus"])
async def get_syllabus(
    syllabus_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
    syl_repo: SyllabusRepository = Depends(get_syllabus_repo),
) -> dict:
    try:
        syl = syl_repo.get_syllabus(syllabus_id=syllabus_id, owner_id=user.uid)
    except PermissionError as exc:
        raise AppError(
            status_code=status.HTTP_403_FORBIDDEN, code="FORBIDDEN", message=str(exc)
        ) from exc
    if syl is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="SYLLABUS_NOT_FOUND",
            message="Syllabus not found.",
        )
    return syl


@router.get("/syllabus/{syllabus_id}/topics", tags=["syllabus"])
async def get_syllabus_topics(
    syllabus_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
    syl_repo: SyllabusRepository = Depends(get_syllabus_repo),
) -> dict:
    try:
        syl = syl_repo.get_syllabus(syllabus_id=syllabus_id, owner_id=user.uid)
        if syl is None:
            raise AppError(
                status_code=status.HTTP_404_NOT_FOUND,
                code="SYLLABUS_NOT_FOUND",
                message="Syllabus not found.",
            )
        subjects = syl_repo.get_syllabus_tree(syllabus_id=syllabus_id, owner_id=user.uid)
    except PermissionError as exc:
        raise AppError(
            status_code=status.HTTP_403_FORBIDDEN, code="FORBIDDEN", message=str(exc)
        ) from exc
    return {"syllabus": syl, "subjects": subjects}


@router.patch("/syllabus/{syllabus_id}/topics/{topic_id}", tags=["syllabus"])
async def update_syllabus_topic(
    syllabus_id: str,
    topic_id: str,
    payload: TopicUpdateRequest,
    user: AuthenticatedUser = Depends(get_current_user),
    syl_repo: SyllabusRepository = Depends(get_syllabus_repo),
) -> dict:
    updates = payload.model_dump(exclude={"subjectId", "chapterId"}, exclude_unset=True)
    if not updates:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="EMPTY_UPDATE",
            message="Provide at least one topic field to update.",
        )
    try:
        return syl_repo.update_topic(
            syllabus_id=syllabus_id,
            owner_id=user.uid,
            subject_id=payload.subjectId,
            chapter_id=payload.chapterId,
            topic_id=topic_id,
            updates=updates,
        )
    except PermissionError as exc:
        raise AppError(
            status_code=status.HTTP_403_FORBIDDEN, code="FORBIDDEN", message=str(exc)
        ) from exc
    except KeyError as exc:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND, code="NOT_FOUND", message=str(exc)
        ) from exc


@router.delete("/syllabus/{syllabus_id}", tags=["syllabus"])
async def delete_syllabus(
    syllabus_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
    syl_repo: SyllabusRepository = Depends(get_syllabus_repo),
    storage_svc: StorageService = Depends(get_storage),
    vector_store: VectorStore = Depends(get_vector_store),
) -> dict:
    try:
        storage_path = syl_repo.delete_syllabus(syllabus_id=syllabus_id, owner_id=user.uid)
    except PermissionError as exc:
        raise AppError(
            status_code=status.HTTP_403_FORBIDDEN, code="FORBIDDEN", message=str(exc)
        ) from exc
    if storage_path is None:
        existing = syl_repo.get_syllabus(syllabus_id=syllabus_id, owner_id=user.uid)
        if existing is None:
            raise AppError(
                status_code=status.HTTP_404_NOT_FOUND,
                code="SYLLABUS_NOT_FOUND",
                message="Syllabus not found.",
            )
    elif storage_path:
        try:
            storage_svc.delete_object(path=storage_path)
        except Exception:
            pass
    if isinstance(vector_store, FirestoreVectorStore):
        vector_store.delete_for_syllabus(owner_id=user.uid, syllabus_id=syllabus_id)
    return {"deleted": True, "id": syllabus_id}


# --- Phase 4: AI Indexing, RAG Semantic Search & Study Materials ---


@router.post("/syllabus/{syllabus_id}/index", tags=["ai"])
async def index_syllabus(
    syllabus_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
    syl_repo: SyllabusRepository = Depends(get_syllabus_repo),
    ai: AIProvider = Depends(get_ai),
    vector_store: VectorStore = Depends(get_vector_store),
) -> dict:
    try:
        syl = syl_repo.get_syllabus(syllabus_id=syllabus_id, owner_id=user.uid)
    except PermissionError as exc:
        raise AppError(
            status_code=status.HTTP_403_FORBIDDEN, code="FORBIDDEN", message=str(exc)
        ) from exc
    if syl is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="SYLLABUS_NOT_FOUND",
            message="Syllabus not found.",
        )

    subjects = syl_repo.get_syllabus_tree(syllabus_id=syllabus_id, owner_id=user.uid)
    chunks = build_syllabus_chunks(
        owner_id=user.uid,
        syllabus=syl,
        subjects=subjects,
        chunk_size=settings.rag_chunk_size,
        overlap=settings.rag_chunk_overlap,
    )
    if not chunks:
        return {
            "syllabusId": syllabus_id,
            "indexedChunks": 0,
            "skippedChunks": 0,
            "totalChunks": 0,
            "embeddingModel": settings.embedding_model,
        }

    # Skip chunks already indexed (idempotency by content hash)
    to_index = [
        c
        for c in chunks
        if not (
            isinstance(vector_store, FirestoreVectorStore)
            and vector_store.has_chunk(chunk_id=c.chunk_id)
        )
    ]
    skipped = len(chunks) - len(to_index)

    # Batch embeddings (max 32 chunks per API call)
    indexed = 0
    for i in range(0, len(to_index), 32):
        batch = to_index[i : i + 32]
        vectors = await ai.embed_texts([c.text for c in batch])
        for chunk, vec in zip(batch, vectors, strict=True):
            await vector_store.upsert(chunk.chunk_id, vec, chunk.text, chunk.metadata)
            indexed += 1

    return {
        "syllabusId": syllabus_id,
        "indexedChunks": indexed,
        "skippedChunks": skipped,
        "totalChunks": len(chunks),
        "embeddingModel": settings.embedding_model,
    }


@router.get("/content/search", tags=["content"])
async def search_content(
    q: str = Query(min_length=2, max_length=300),
    syllabusId: str | None = Query(default=None),
    topK: int = Query(default=5, ge=1, le=20),
    user: AuthenticatedUser = Depends(get_current_user),
    ai: AIProvider = Depends(get_ai),
    vector_store: VectorStore = Depends(get_vector_store),
) -> dict:
    query_vec = (await ai.embed_texts([q.strip()]))[0]
    filters: dict[str, str] = {"ownerId": user.uid}
    if syllabusId:
        filters["syllabusId"] = syllabusId
    hits = await vector_store.query(query_vec, top_k=topK, filters=filters)
    return {
        "query": q,
        "results": [
            {
                "chunkId": h.chunk_id,
                "text": h.text,
                "score": h.score,
                "metadata": h.metadata,
            }
            for h in hits
        ],
    }


@router.post("/content/generate", tags=["content"])
async def generate_content(
    payload: ContentGenerateRequest,
    user: AuthenticatedUser = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
    syl_repo: SyllabusRepository = Depends(get_syllabus_repo),
    content_repo: ContentRepository = Depends(get_content_repo),
    ai: AIProvider = Depends(get_ai),
    vector_store: VectorStore = Depends(get_vector_store),
) -> dict:
    try:
        syl = syl_repo.get_syllabus(syllabus_id=payload.syllabusId, owner_id=user.uid)
    except PermissionError as exc:
        raise AppError(
            status_code=status.HTTP_403_FORBIDDEN, code="FORBIDDEN", message=str(exc)
        ) from exc
    if syl is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="SYLLABUS_NOT_FOUND",
            message="Syllabus not found.",
        )

    tree = syl_repo.get_syllabus_tree(syllabus_id=payload.syllabusId, owner_id=user.uid)
    matched: tuple[dict, dict, dict] | None = None
    for subj in tree:
        for chap in subj["chapters"]:
            for topic in chap["topics"]:
                if topic["id"] == payload.topicId:
                    matched = (subj, chap, topic)
                    break

    if matched is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="TOPIC_NOT_FOUND",
            message="Selected topic was not found in this syllabus.",
        )

    subj, chap, topic = matched
    cache_key = make_cache_key(
        owner_id=user.uid,
        syllabus_id=syl["id"],
        topic_id=topic["id"],
        kind=payload.kind,
        language=payload.language,
        difficulty=payload.difficulty,
        syllabus_version=int(syl["version"]),
    )

    if not payload.forceRegenerate:
        cached = content_repo.find_cached(owner_id=user.uid, cache_key=cache_key)
        if cached is not None:
            return {**cached, "cached": True}

    # Retrieve RAG context from indexed chunks (non-fatal if syllabus not indexed yet)
    retrieved_chunks: list[dict] = []
    source_refs: list[dict] = [
        {
            "syllabusId": syl["id"],
            "syllabusTitle": syl["title"],
            "subjectName": subj["name"],
            "chapterTitle": chap["title"],
            "topicTitle": topic["title"],
            "sourcePages": topic.get("sourcePages", []),
        }
    ]
    try:
        q_vec = (await ai.embed_texts([f"{subj['name']} {chap['title']} {topic['title']}"]))[0]
        hits = await vector_store.query(
            q_vec,
            top_k=settings.rag_top_k,
            filters={"ownerId": user.uid, "syllabusId": syl["id"]},
        )
        for h in hits:
            retrieved_chunks.append({"text": h.text, "metadata": h.metadata})
            if h.metadata.get("topicId") != topic["id"]:
                source_refs.append(
                    {
                        "chunkId": h.chunk_id,
                        "subjectName": h.metadata.get("subjectName", ""),
                        "topicTitle": h.metadata.get("topicTitle", ""),
                        "sourcePages": h.metadata.get("sourcePages", []),
                    }
                )
    except AppError:
        raise
    except Exception:
        # Continue grounded on direct syllabus topic snippet if vector lookup returns empty
        if topic.get("sourceSnippet"):
            retrieved_chunks.append(
                {
                    "text": topic["sourceSnippet"],
                    "metadata": {"sourcePages": topic.get("sourcePages", [])},
                }
            )

    prompt = build_study_material_prompt(
        exam_name=syl.get("examId") or "",
        syllabus_title=syl["title"],
        subject_name=subj["name"],
        chapter_title=chap["title"],
        topic_title=topic["title"],
        subtopics=topic.get("subtopics", []),
        kind=payload.kind,
        language=payload.language,
        difficulty=payload.difficulty,
        retrieved_chunks=retrieved_chunks,
    )
    gen = await ai.generate_text(prompt, system_instruction=SYSTEM_INSTRUCTION, temperature=0.25)

    flashcards: list[dict[str, str]] = []
    content_text = gen.text
    if payload.kind == "flashcards":
        try:
            flashcards = parse_flashcards_json(gen.text)
            content_text = ""
        except Exception as exc:
            raise AppError(
                status_code=status.HTTP_502_BAD_GATEWAY,
                code="INVALID_FLASHCARD_OUTPUT",
                message=f"Model returned invalid flashcard JSON: {exc}",
            ) from exc

    saved = content_repo.save_generated(
        record={
            "ownerId": user.uid,
            "cacheKey": cache_key,
            "syllabusId": syl["id"],
            "examId": syl.get("examId"),
            "subjectId": subj["id"],
            "subjectName": subj["name"],
            "chapterId": chap["id"],
            "chapterTitle": chap["title"],
            "topicId": topic["id"],
            "topicTitle": topic["title"],
            "kind": payload.kind,
            "language": payload.language,
            "difficulty": payload.difficulty,
            "content": content_text,
            "flashcards": flashcards,
            "sourceRefs": source_refs,
            "model": gen.model,
            "inputTokens": gen.input_tokens,
            "outputTokens": gen.output_tokens,
        }
    )
    return {**saved, "cached": False}


@router.get("/content", tags=["content"])
async def list_content(
    syllabusId: str | None = Query(default=None),
    topicId: str | None = Query(default=None),
    kind: str | None = Query(default=None),
    user: AuthenticatedUser = Depends(get_current_user),
    content_repo: ContentRepository = Depends(get_content_repo),
) -> list[dict]:
    return content_repo.list_items(
        owner_id=user.uid,
        syllabus_id=syllabusId,
        topic_id=topicId,
        kind=kind,
    )


@router.get("/content/{content_id}", tags=["content"])
async def get_content_item(
    content_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
    content_repo: ContentRepository = Depends(get_content_repo),
) -> dict:
    try:
        item = content_repo.get_item(content_id=content_id, owner_id=user.uid)
    except PermissionError as exc:
        raise AppError(
            status_code=status.HTTP_403_FORBIDDEN, code="FORBIDDEN", message=str(exc)
        ) from exc
    if item is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="CONTENT_NOT_FOUND",
            message="Generated content not found.",
        )
    return item


@router.delete("/content/{content_id}", tags=["content"])
async def delete_content_item(
    content_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
    content_repo: ContentRepository = Depends(get_content_repo),
) -> dict:
    try:
        removed = content_repo.delete_item(content_id=content_id, owner_id=user.uid)
    except PermissionError as exc:
        raise AppError(
            status_code=status.HTTP_403_FORBIDDEN, code="FORBIDDEN", message=str(exc)
        ) from exc
    if not removed:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="CONTENT_NOT_FOUND",
            message="Generated content not found.",
        )
    return {"deleted": True, "id": content_id}


# --- Phase 5: Question Generation, Validation, Quiz & Mock Test Engine ---


@router.post("/quizzes", status_code=status.HTTP_201_CREATED, tags=["quizzes"])
async def create_quiz(
    payload: QuizCreateRequest,
    user: AuthenticatedUser = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
    syl_repo: SyllabusRepository = Depends(get_syllabus_repo),
    quiz_repo: QuizRepository = Depends(get_quiz_repo),
    ai: AIProvider = Depends(get_ai),
    vector_store: VectorStore = Depends(get_vector_store),
) -> dict:
    try:
        syl = syl_repo.get_syllabus(syllabus_id=payload.syllabusId, owner_id=user.uid)
    except PermissionError as exc:
        raise AppError(
            status_code=status.HTTP_403_FORBIDDEN, code="FORBIDDEN", message=str(exc)
        ) from exc
    if syl is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="SYLLABUS_NOT_FOUND",
            message="Syllabus not found.",
        )

    tree = syl_repo.get_syllabus_tree(syllabus_id=payload.syllabusId, owner_id=user.uid)
    all_topics: list[dict[str, Any]] = []
    for subj in tree:
        for chap in subj["chapters"]:
            for t in chap["topics"]:
                all_topics.append(
                    {
                        **t,
                        "syllabusId": syl["id"],
                        "subjectName": subj["name"],
                        "chapterTitle": chap["title"],
                    }
                )
    if not all_topics:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="NO_TOPICS",
            message="This syllabus has no extracted topics to generate questions from.",
        )

    selected = (
        [t for t in all_topics if t["id"] in set(payload.topicIds)]
        if payload.topicIds
        else all_topics[:10]
    )
    if not selected:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="TOPIC_NOT_FOUND",
            message="None of the selected topics were found in this syllabus.",
        )

    # Best-effort RAG retrieval from indexed chunks
    retrieved_chunks: list[dict[str, Any]] = []
    try:
        query_text = " ".join(t["title"] for t in selected[:5])
        q_vec = (await ai.embed_texts([query_text]))[0]
        hits = await vector_store.query(
            q_vec,
            top_k=settings.rag_top_k,
            filters={"ownerId": user.uid, "syllabusId": syl["id"]},
        )
        retrieved_chunks = [{"text": h.text, "metadata": h.metadata} for h in hits]
    except AppError:
        raise
    except Exception:
        retrieved_chunks = [
            {
                "text": t.get("sourceSnippet", t["title"]),
                "metadata": {"sourcePages": t.get("sourcePages", [])},
            }
            for t in selected[:5]
        ]

    prompt = build_question_generation_prompt(
        exam_name=syl.get("examId") or "",
        syllabus_title=syl["title"],
        topics=selected,
        question_types=list(payload.questionTypes),
        count=payload.questionCount,
        difficulty=payload.difficulty,
        language=payload.language,
        marks_per_question=payload.marksPerQuestion,
        negative_marks=payload.negativeMarks if payload.negativeMarkingEnabled else 0.0,
        retrieved_chunks=retrieved_chunks,
    )
    gen = await ai.generate_text(
        prompt, system_instruction=QUESTION_SYSTEM_INSTRUCTION, temperature=0.3
    )

    topics_by_id = {t["id"]: t for t in selected}
    try:
        valid_qs, rejected = validate_generated_questions(
            gen.text,
            topics_by_id=topics_by_id,
            fallback_topic=selected[0],
            allowed_types=list(payload.questionTypes),
            difficulty=payload.difficulty,
            marks_per_question=payload.marksPerQuestion,
            negative_marks=payload.negativeMarks if payload.negativeMarkingEnabled else 0.0,
            language=payload.language,
        )
    except Exception as exc:
        raise AppError(
            status_code=status.HTTP_502_BAD_GATEWAY,
            code="INVALID_QUESTION_OUTPUT",
            message=f"Model returned invalid question JSON: {exc}",
        ) from exc

    if not valid_qs:
        raise AppError(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            code="NO_VALID_QUESTIONS",
            message="All generated questions failed quality validation. Please retry.",
        )

    if payload.randomize:
        random.shuffle(valid_qs)

    quiz_meta = {
        "title": payload.title.strip(),
        "mode": payload.mode,
        "examId": syl.get("examId"),
        "syllabusId": syl["id"],
        "language": payload.language,
        "difficulty": payload.difficulty,
        "timed": payload.timed,
        "durationMinutes": payload.durationMinutes,
        "negativeMarkingEnabled": payload.negativeMarkingEnabled,
        "negativeMarks": payload.negativeMarks,
        "marksPerQuestion": payload.marksPerQuestion,
        "rejectedCount": len(rejected),
        "validationWarnings": rejected[:10],
        "model": gen.model,
        "inputTokens": gen.input_tokens,
        "outputTokens": gen.output_tokens,
    }
    quiz, stored_questions = quiz_repo.create_quiz(
        owner_id=user.uid,
        quiz_meta=quiz_meta,
        questions=valid_qs,
    )
    return {
        **quiz,
        "questions": [sanitize_question_for_attempt(q) for q in stored_questions],
    }


@router.get("/quizzes", tags=["quizzes"])
async def list_quizzes(
    user: AuthenticatedUser = Depends(get_current_user),
    quiz_repo: QuizRepository = Depends(get_quiz_repo),
) -> list[dict]:
    return quiz_repo.list_quizzes(owner_id=user.uid)


@router.get("/quizzes/{quiz_id}", tags=["quizzes"])
async def get_quiz(
    quiz_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
    quiz_repo: QuizRepository = Depends(get_quiz_repo),
) -> dict:
    try:
        found = quiz_repo.get_quiz_with_questions(quiz_id=quiz_id, owner_id=user.uid)
    except PermissionError as exc:
        raise AppError(
            status_code=status.HTTP_403_FORBIDDEN, code="FORBIDDEN", message=str(exc)
        ) from exc
    if found is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND, code="QUIZ_NOT_FOUND", message="Quiz not found."
        )
    quiz, questions = found
    return {**quiz, "questions": [sanitize_question_for_attempt(q) for q in questions]}


@router.post("/quizzes/{quiz_id}/submit", tags=["quizzes"])
async def submit_quiz(
    quiz_id: str,
    payload: QuizSubmitRequest,
    user: AuthenticatedUser = Depends(get_current_user),
    quiz_repo: QuizRepository = Depends(get_quiz_repo),
) -> dict:
    try:
        found = quiz_repo.get_quiz_with_questions(quiz_id=quiz_id, owner_id=user.uid)
    except PermissionError as exc:
        raise AppError(
            status_code=status.HTTP_403_FORBIDDEN, code="FORBIDDEN", message=str(exc)
        ) from exc
    if found is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND, code="QUIZ_NOT_FOUND", message="Quiz not found."
        )
    quiz, questions = found
    graded = score_quiz_submission(
        questions=questions,
        answers=payload.answers,
        time_spent_seconds=payload.timeSpentSeconds,
        negative_marking_enabled=bool(quiz.get("negativeMarkingEnabled", True)),
    )
    return quiz_repo.save_attempt(
        owner_id=user.uid,
        quiz=quiz,
        result=graded,
        auto_submitted=payload.autoSubmitted,
    )


@router.get("/quiz-attempts", tags=["quizzes"])
async def list_quiz_attempts(
    user: AuthenticatedUser = Depends(get_current_user),
    quiz_repo: QuizRepository = Depends(get_quiz_repo),
) -> list[dict]:
    return quiz_repo.list_attempts(owner_id=user.uid)


@router.get("/quiz-attempts/{attempt_id}", tags=["quizzes"])
async def get_quiz_attempt(
    attempt_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
    quiz_repo: QuizRepository = Depends(get_quiz_repo),
) -> dict:
    try:
        att = quiz_repo.get_attempt_detail(attempt_id=attempt_id, owner_id=user.uid)
    except PermissionError as exc:
        raise AppError(
            status_code=status.HTTP_403_FORBIDDEN, code="FORBIDDEN", message=str(exc)
        ) from exc
    if att is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="ATTEMPT_NOT_FOUND",
            message="Quiz attempt not found.",
        )
    return att


# --- Phase 6: Text-based RAG-Grounded AI Tutor ---


@router.post("/tutor/conversations", status_code=status.HTTP_201_CREATED, tags=["tutor"])
async def create_tutor_conversation(
    payload: TutorConversationCreateRequest,
    user: AuthenticatedUser = Depends(get_current_user),
    syl_repo: SyllabusRepository = Depends(get_syllabus_repo),
    tutor_repo: TutorRepository = Depends(get_tutor_repo),
) -> dict:
    syllabus_title = ""
    subject_name = ""
    topic_title = ""
    exam_id = payload.examId

    if payload.syllabusId:
        try:
            syl = syl_repo.get_syllabus(syllabus_id=payload.syllabusId, owner_id=user.uid)
        except PermissionError as exc:
            raise AppError(
                status_code=status.HTTP_403_FORBIDDEN, code="FORBIDDEN", message=str(exc)
            ) from exc
        if syl is None:
            raise AppError(
                status_code=status.HTTP_404_NOT_FOUND,
                code="SYLLABUS_NOT_FOUND",
                message="Syllabus not found.",
            )
        syllabus_title = syl.get("title", "")
        exam_id = exam_id or syl.get("examId")
        if payload.topicId:
            tree = syl_repo.get_syllabus_tree(syllabus_id=payload.syllabusId, owner_id=user.uid)
            for subj in tree:
                for chap in subj["chapters"]:
                    for t in chap["topics"]:
                        if t["id"] == payload.topicId:
                            subject_name = subj["name"]
                            topic_title = t["title"]

    title = (payload.title or "").strip() or (
        f"Study: {topic_title}" if topic_title else "AI Tutor Session"
    )
    return tutor_repo.create_conversation(
        owner_id=user.uid,
        meta={
            "title": title[:120],
            "examId": exam_id,
            "syllabusId": payload.syllabusId or "",
            "syllabusTitle": syllabus_title,
            "subjectName": subject_name,
            "topicId": payload.topicId or "",
            "topicTitle": topic_title,
            "language": payload.language,
        },
    )


@router.get("/tutor/conversations", tags=["tutor"])
async def list_tutor_conversations(
    q: str | None = Query(default=None, max_length=120),
    user: AuthenticatedUser = Depends(get_current_user),
    tutor_repo: TutorRepository = Depends(get_tutor_repo),
) -> list[dict]:
    return tutor_repo.list_conversations(owner_id=user.uid, search=q)


@router.get("/tutor/conversations/{conversation_id}", tags=["tutor"])
async def get_tutor_conversation(
    conversation_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
    tutor_repo: TutorRepository = Depends(get_tutor_repo),
) -> dict:
    try:
        conv = tutor_repo.get_conversation(conversation_id=conversation_id, owner_id=user.uid)
        if conv is None:
            raise AppError(
                status_code=status.HTTP_404_NOT_FOUND,
                code="CONVERSATION_NOT_FOUND",
                message="Conversation not found.",
            )
        messages = tutor_repo.list_messages(conversation_id=conversation_id, owner_id=user.uid)
    except PermissionError as exc:
        raise AppError(
            status_code=status.HTTP_403_FORBIDDEN, code="FORBIDDEN", message=str(exc)
        ) from exc
    return {"conversation": conv, "messages": messages}


@router.post("/tutor/conversations/{conversation_id}/messages", tags=["tutor"])
async def send_tutor_message(
    conversation_id: str,
    payload: TutorMessageCreateRequest,
    user: AuthenticatedUser = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
    tutor_repo: TutorRepository = Depends(get_tutor_repo),
    ai: AIProvider = Depends(get_ai),
    vector_store: VectorStore = Depends(get_vector_store),
) -> dict:
    try:
        conv = tutor_repo.get_conversation(conversation_id=conversation_id, owner_id=user.uid)
    except PermissionError as exc:
        raise AppError(
            status_code=status.HTTP_403_FORBIDDEN, code="FORBIDDEN", message=str(exc)
        ) from exc
    if conv is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="CONVERSATION_NOT_FOUND",
            message="Conversation not found.",
        )

    recent = tutor_repo.list_messages(conversation_id=conversation_id, owner_id=user.uid, limit=12)

    # Retrieve grounded syllabus chunks when linked to a syllabus
    retrieved_chunks: list[dict[str, Any]] = []
    citations: list[dict[str, Any]] = []
    if conv.get("syllabusId"):
        try:
            q_text = f"{conv.get('topicTitle', '')} {payload.content}".strip()
            q_vec = (await ai.embed_texts([q_text]))[0]
            hits = await vector_store.query(
                q_vec,
                top_k=settings.rag_top_k,
                filters={"ownerId": user.uid, "syllabusId": conv["syllabusId"]},
            )
            for h in hits:
                retrieved_chunks.append({"text": h.text, "metadata": h.metadata})
                citations.append(
                    {
                        "chunkId": h.chunk_id,
                        "topicTitle": h.metadata.get("topicTitle", ""),
                        "sourcePages": h.metadata.get("sourcePages", []),
                        "score": h.score,
                    }
                )
        except AppError:
            raise
        except Exception:
            pass

    # Save user turn first, then generate & save assistant response
    user_msg = tutor_repo.append_message(
        conversation_id=conversation_id,
        owner_id=user.uid,
        role="user",
        mode=payload.mode,
        content=payload.content.strip(),
    )

    prompt = build_tutor_prompt(
        exam_name=conv.get("examId") or "",
        syllabus_title=conv.get("syllabusTitle", ""),
        subject_name=conv.get("subjectName", ""),
        topic_title=conv.get("topicTitle", ""),
        language=conv.get("language", "en"),
        mode=payload.mode,
        user_message=payload.content,
        retrieved_chunks=retrieved_chunks,
        recent_messages=recent,
    )
    gen = await ai.generate_text(
        prompt, system_instruction=TUTOR_SYSTEM_INSTRUCTION, temperature=0.3
    )

    assistant_msg = tutor_repo.append_message(
        conversation_id=conversation_id,
        owner_id=user.uid,
        role="assistant",
        mode=payload.mode,
        content=gen.text,
        citations=citations,
        model=gen.model,
        input_tokens=gen.input_tokens,
        output_tokens=gen.output_tokens,
    )
    return {"userMessage": user_msg, "assistantMessage": assistant_msg}


@router.delete("/tutor/conversations/{conversation_id}", tags=["tutor"])
async def delete_tutor_conversation(
    conversation_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
    tutor_repo: TutorRepository = Depends(get_tutor_repo),
) -> dict:
    try:
        removed = tutor_repo.delete_conversation(conversation_id=conversation_id, owner_id=user.uid)
    except PermissionError as exc:
        raise AppError(
            status_code=status.HTTP_403_FORBIDDEN, code="FORBIDDEN", message=str(exc)
        ) from exc
    if not removed:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="CONVERSATION_NOT_FOUND",
            message="Conversation not found.",
        )
    return {"deleted": True, "id": conversation_id}


# --- Phase 9: Progress Analytics, Weak-Topic Detection & AI Study Planner ---


@router.get("/analytics", tags=["analytics"])
async def get_analytics(
    user: AuthenticatedUser = Depends(get_current_user),
    quiz_repo: QuizRepository = Depends(get_quiz_repo),
    syl_repo: SyllabusRepository = Depends(get_syllabus_repo),
    planner_repo: PlannerRepository = Depends(get_planner_repo),
    voice_repo: VoiceRepository = Depends(get_voice_repo),
) -> dict:
    attempts = quiz_repo.list_attempts(owner_id=user.uid)
    syllabuses = syl_repo.list_syllabuses(owner_id=user.uid)
    revision_tasks = planner_repo.list_revision_tasks(user_id=user.uid)
    voice_sessions = voice_repo.list_history(user_id=user.uid)
    return build_analytics_summary(
        attempts=attempts,
        syllabuses=syllabuses,
        revision_tasks=revision_tasks,
        voice_sessions=voice_sessions,
    )


@router.get("/study-plans", tags=["planner"])
async def list_study_plans(
    user: AuthenticatedUser = Depends(get_current_user),
    planner_repo: PlannerRepository = Depends(get_planner_repo),
) -> list[dict]:
    return planner_repo.list_plans(user_id=user.uid)


@router.post("/study-plans/generate", status_code=status.HTTP_201_CREATED, tags=["planner"])
async def generate_study_plan(
    payload: StudyPlanGenerateRequest,
    user: AuthenticatedUser = Depends(get_current_user),
    syl_repo: SyllabusRepository = Depends(get_syllabus_repo),
    quiz_repo: QuizRepository = Depends(get_quiz_repo),
    planner_repo: PlannerRepository = Depends(get_planner_repo),
) -> dict:
    try:
        syl = syl_repo.get_syllabus(syllabus_id=payload.syllabusId, owner_id=user.uid)
        if syl is None:
            raise AppError(
                status_code=status.HTTP_404_NOT_FOUND,
                code="SYLLABUS_NOT_FOUND",
                message="Syllabus not found.",
            )
        tree = syl_repo.get_syllabus_tree(syllabus_id=payload.syllabusId, owner_id=user.uid)
    except PermissionError as exc:
        raise AppError(
            status_code=status.HTTP_403_FORBIDDEN, code="FORBIDDEN", message=str(exc)
        ) from exc

    flat_topics: list[dict[str, Any]] = []
    for subj in tree:
        for chap in subj.get("chapters", []):
            for t in chap.get("topics", []):
                flat_topics.append({**t, "subjectName": subj.get("name", "")})

    if not flat_topics:
        raise AppError(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            code="NO_SYLLABUS_TOPICS",
            message="This syllabus has no extracted topics yet to build a study plan.",
        )

    attempts = quiz_repo.list_attempts(owner_id=user.uid)
    analytics = build_analytics_summary(
        attempts=attempts,
        syllabuses=[syl],
        revision_tasks=[],
        voice_sessions=[],
    )
    weak_ids = {
        str(w.get("topicId", "")) for w in analytics.get("weakTopics", []) if w.get("topicId")
    }

    schedule, rev_tasks = build_study_plan_schedule(
        topics=flat_topics,
        weak_topic_ids=weak_ids,
        days=payload.days,
        daily_study_minutes=payload.dailyStudyMinutes,
    )
    plan_title = (
        payload.title or ""
    ).strip() or f"{syl.get('title', 'Study')} · {payload.days}-Day Plan"
    plan = planner_repo.create_plan(
        user_id=user.uid,
        plan_meta={
            "title": plan_title[:120],
            "syllabusId": syl["id"],
            "syllabusTitle": syl.get("title", ""),
            "days": payload.days,
            "dailyStudyMinutes": payload.dailyStudyMinutes,
            "weakTopicsPrioritized": len(weak_ids),
        },
        schedule=schedule,
    )
    created_tasks = planner_repo.create_revision_tasks(
        user_id=user.uid,
        syllabus_id=syl["id"],
        tasks=rev_tasks,
    )
    return {"plan": plan, "revisionTasksCreated": len(created_tasks)}


@router.delete("/study-plans/{plan_id}", tags=["planner"])
async def delete_study_plan(
    plan_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
    planner_repo: PlannerRepository = Depends(get_planner_repo),
) -> dict:
    try:
        removed = planner_repo.delete_plan(plan_id=plan_id, user_id=user.uid)
    except PermissionError as exc:
        raise AppError(
            status_code=status.HTTP_403_FORBIDDEN, code="FORBIDDEN", message=str(exc)
        ) from exc
    if not removed:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="PLAN_NOT_FOUND",
            message="Study plan not found.",
        )
    return {"deleted": True, "id": plan_id}


@router.get("/revision-tasks", tags=["planner"])
async def list_revision_tasks(
    user: AuthenticatedUser = Depends(get_current_user),
    planner_repo: PlannerRepository = Depends(get_planner_repo),
) -> list[dict]:
    return planner_repo.list_revision_tasks(user_id=user.uid)


@router.post("/revision-tasks/{task_id}/review", tags=["planner"])
async def review_revision_task(
    task_id: str,
    payload: RevisionReviewRequest,
    user: AuthenticatedUser = Depends(get_current_user),
    planner_repo: PlannerRepository = Depends(get_planner_repo),
) -> dict:
    try:
        updated = planner_repo.review_revision_task(
            task_id=task_id, user_id=user.uid, quality=payload.quality
        )
    except PermissionError as exc:
        raise AppError(
            status_code=status.HTTP_403_FORBIDDEN, code="FORBIDDEN", message=str(exc)
        ) from exc
    if updated is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="TASK_NOT_FOUND",
            message="Revision task not found.",
        )
    return updated


# --- Phase 7: Gemini Live Voice Tutor & Conversation History ---


@router.post("/voice/sessions", status_code=status.HTTP_201_CREATED, tags=["voice"])
async def create_voice_session(
    payload: VoiceSessionCreateRequest,
    user: AuthenticatedUser = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
    syl_repo: SyllabusRepository = Depends(get_syllabus_repo),
    voice_repo: VoiceRepository = Depends(get_voice_repo),
) -> dict:
    # Enforce audio storage policy & separate explicit recording consent
    consent_record: dict[str, Any] | None = None
    if payload.saveMode == "audio_transcript":
        if not settings.voice_enable_audio_storage:
            raise AppError(
                status_code=status.HTTP_403_FORBIDDEN,
                code="AUDIO_STORAGE_DISABLED",
                message="Audio recording storage is disabled by server configuration.",
            )
        if not payload.recordingConsentAccepted:
            raise AppError(
                status_code=status.HTTP_400_BAD_REQUEST,
                code="RECORDING_CONSENT_REQUIRED",
                message=(
                    "Explicit recording consent is required for Audio + Transcript mode. "
                    "Microphone permission alone does not authorize audio storage."
                ),
            )
        consent_record = {
            "accepted": True,
            "policyVersion": payload.consentPolicyVersion or settings.voice_consent_policy_version,
            "saveMode": payload.saveMode,
        }
    elif payload.saveMode == "transcript" and not settings.voice_enable_transcript:
        raise AppError(
            status_code=status.HTTP_403_FORBIDDEN,
            code="TRANSCRIPT_STORAGE_DISABLED",
            message="Transcript storage is disabled by server configuration.",
        )

    # Enforce concurrent session limit & rate limit
    if voice_repo.count_active_sessions(user_id=user.uid) >= settings.voice_max_concurrent_sessions:
        raise AppError(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            code="CONCURRENT_SESSION_LIMIT",
            message=(
                f"Maximum {settings.voice_max_concurrent_sessions} concurrent voice "
                "sessions allowed."
            ),
        )
    if (
        voice_repo.count_recent_sessions(
            user_id=user.uid, window_seconds=settings.rate_limit_window_seconds
        )
        >= settings.rate_limit_voice_sessions
    ):
        raise AppError(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            code="VOICE_RATE_LIMIT",
            message="Voice session rate limit reached. Please try again later.",
        )

    topic_title = ""
    if payload.syllabusId and payload.topicId:
        try:
            tree = syl_repo.get_syllabus_tree(syllabus_id=payload.syllabusId, owner_id=user.uid)
            for subj in tree:
                for chap in subj["chapters"]:
                    for t in chap["topics"]:
                        if t["id"] == payload.topicId:
                            topic_title = t["title"]
        except PermissionError as exc:
            raise AppError(
                status_code=status.HTTP_403_FORBIDDEN, code="FORBIDDEN", message=str(exc)
            ) from exc
        except KeyError:
            topic_title = ""

    return voice_repo.create_session(
        user_id=user.uid,
        meta={
            "examId": payload.examId,
            "syllabusId": payload.syllabusId or "",
            "topicId": payload.topicId or "",
            "topicTitle": topic_title,
            "language": payload.language,
            "saveMode": payload.saveMode,
            "recordingConsentGranted": bool(consent_record),
            "consentPolicyVersion": (
                consent_record["policyVersion"]
                if consent_record
                else settings.voice_consent_policy_version
            ),
        },
        consent_record=consent_record,
    )


@router.get("/voice/sessions/{session_id}", tags=["voice"])
async def get_voice_session(
    session_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
    voice_repo: VoiceRepository = Depends(get_voice_repo),
) -> dict:
    try:
        session = voice_repo.get_session(session_id=session_id, user_id=user.uid)
    except PermissionError as exc:
        raise AppError(
            status_code=status.HTTP_403_FORBIDDEN, code="FORBIDDEN", message=str(exc)
        ) from exc
    if session is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="SESSION_NOT_FOUND",
            message="Voice session not found.",
        )
    return session


@router.post("/voice/sessions/{session_id}/token", tags=["voice"])
async def mint_voice_session_token(
    session_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
    voice_repo: VoiceRepository = Depends(get_voice_repo),
    token_provider: VoiceTokenProvider = Depends(get_voice_tokens),
) -> dict:
    try:
        session = voice_repo.get_session(session_id=session_id, user_id=user.uid)
    except PermissionError as exc:
        raise AppError(
            status_code=status.HTTP_403_FORBIDDEN, code="FORBIDDEN", message=str(exc)
        ) from exc
    if session is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="SESSION_NOT_FOUND",
            message="Voice session not found.",
        )
    if session["status"] != "active":
        raise AppError(
            status_code=status.HTTP_409_CONFLICT,
            code="SESSION_CLOSED",
            message="Cannot mint a token for a closed voice session.",
        )

    lang_label = {"en": "English", "hi": "Hindi", "hinglish": "Hinglish"}.get(
        session["language"], "English"
    )
    sys_instruction = (
        f"You are PrepAI, a friendly competitive exam voice tutor speaking in {lang_label}. "
        f"Current topic: {session.get('topicTitle') or 'General exam preparation'}. "
        "Keep spoken answers concise, clear, and conversational. "
        "Offer follow-up checks and quiz the student when helpful."
    )
    minted = await token_provider.mint_ephemeral_token(
        session_id=session_id,
        language=session["language"],
        system_instruction=sys_instruction,
    )
    return {
        "sessionId": session_id,
        "token": minted.token,
        "model": minted.model,
        "apiVersion": minted.api_version,
        "expiresAt": minted.expires_at,
    }


@router.post("/voice/sessions/{session_id}/consent", tags=["voice"])
async def record_voice_consent(
    session_id: str,
    payload: VoiceConsentRequest,
    user: AuthenticatedUser = Depends(get_current_user),
    voice_repo: VoiceRepository = Depends(get_voice_repo),
) -> dict:
    try:
        return voice_repo.record_consent(
            session_id=session_id,
            user_id=user.uid,
            consent={"accepted": payload.accepted, "policyVersion": payload.policyVersion},
        )
    except PermissionError as exc:
        raise AppError(
            status_code=status.HTTP_403_FORBIDDEN, code="FORBIDDEN", message=str(exc)
        ) from exc
    except KeyError as exc:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND, code="SESSION_NOT_FOUND", message=str(exc)
        ) from exc


@router.post("/voice/sessions/{session_id}/transcripts", tags=["voice"])
async def append_voice_transcript(
    session_id: str,
    payload: VoiceTranscriptAppendRequest,
    user: AuthenticatedUser = Depends(get_current_user),
    voice_repo: VoiceRepository = Depends(get_voice_repo),
) -> dict:
    try:
        return voice_repo.append_transcript_turn(
            session_id=session_id,
            user_id=user.uid,
            role=payload.role,
            text=payload.text.strip(),
        )
    except PermissionError as exc:
        raise AppError(
            status_code=status.HTTP_403_FORBIDDEN, code="FORBIDDEN", message=str(exc)
        ) from exc
    except KeyError as exc:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND, code="SESSION_NOT_FOUND", message=str(exc)
        ) from exc


@router.post("/voice/sessions/{session_id}/complete", tags=["voice"])
async def complete_voice_session(
    session_id: str,
    payload: VoiceSessionCompleteRequest,
    user: AuthenticatedUser = Depends(get_current_user),
    voice_repo: VoiceRepository = Depends(get_voice_repo),
) -> dict:
    try:
        return voice_repo.complete_session(
            session_id=session_id,
            user_id=user.uid,
            duration_seconds=payload.durationSeconds,
        )
    except PermissionError as exc:
        raise AppError(
            status_code=status.HTTP_403_FORBIDDEN, code="FORBIDDEN", message=str(exc)
        ) from exc
    except KeyError as exc:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND, code="SESSION_NOT_FOUND", message=str(exc)
        ) from exc


@router.post("/voice/sessions/{session_id}/tools", tags=["voice"])
async def invoke_voice_tool(
    session_id: str,
    payload: VoiceToolCallRequest,
    user: AuthenticatedUser = Depends(get_current_user),
    voice_repo: VoiceRepository = Depends(get_voice_repo),
) -> dict:
    try:
        session = voice_repo.get_session(session_id=session_id, user_id=user.uid)
    except PermissionError as exc:
        raise AppError(
            status_code=status.HTTP_403_FORBIDDEN, code="FORBIDDEN", message=str(exc)
        ) from exc
    if session is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="SESSION_NOT_FOUND",
            message="Voice session not found.",
        )
    if payload.toolName not in ALLOWED_VOICE_TOOLS:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_TOOL_CALL",
            message=f"Tool '{payload.toolName}' is not allowed.",
        )
    try:
        result = execute_voice_tool(
            tool_name=payload.toolName,
            arguments=payload.arguments,
            owner_id=user.uid,
            session=session,
            db=get_firestore_client(),
        )
    except ValueError as exc:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_TOOL_CALL",
            message=str(exc),
        ) from exc
    return {"toolName": payload.toolName, "result": result}


@router.get("/voice/history", tags=["voice"])
async def list_voice_history(
    q: str | None = Query(default=None, max_length=120),
    user: AuthenticatedUser = Depends(get_current_user),
    voice_repo: VoiceRepository = Depends(get_voice_repo),
) -> list[dict]:
    return voice_repo.list_history(user_id=user.uid, search=q)


@router.get("/voice/history/{session_id}", tags=["voice"])
async def get_voice_history_detail(
    session_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
    voice_repo: VoiceRepository = Depends(get_voice_repo),
) -> dict:
    try:
        detail = voice_repo.get_history_detail(session_id=session_id, user_id=user.uid)
    except PermissionError as exc:
        raise AppError(
            status_code=status.HTTP_403_FORBIDDEN, code="FORBIDDEN", message=str(exc)
        ) from exc
    if detail is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="SESSION_NOT_FOUND",
            message="Voice session not found.",
        )
    return detail


@router.delete("/voice/history/{session_id}", tags=["voice"])
async def delete_voice_history(
    session_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
    voice_repo: VoiceRepository = Depends(get_voice_repo),
    storage_svc: StorageService = Depends(get_storage),
) -> dict:
    try:
        storage_paths = voice_repo.delete_session(session_id=session_id, user_id=user.uid)
    except PermissionError as exc:
        raise AppError(
            status_code=status.HTTP_403_FORBIDDEN, code="FORBIDDEN", message=str(exc)
        ) from exc
    except KeyError as exc:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND, code="SESSION_NOT_FOUND", message=str(exc)
        ) from exc

    for path in storage_paths:
        storage_svc.delete_object(path=path)
    return {"deleted": True, "sessionId": session_id, "deletedRecordings": len(storage_paths)}


@router.post("/voice/history/{session_id}/audio-url", tags=["voice"])
async def get_voice_audio_url(
    session_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
    voice_repo: VoiceRepository = Depends(get_voice_repo),
) -> dict:
    try:
        session = voice_repo.get_session(session_id=session_id, user_id=user.uid)
    except PermissionError as exc:
        raise AppError(
            status_code=status.HTTP_403_FORBIDDEN, code="FORBIDDEN", message=str(exc)
        ) from exc
    if session is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="SESSION_NOT_FOUND",
            message="Voice session not found.",
        )
    if not session.get("hasAudio") or not session.get("recordingStoragePaths"):
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="NO_AUDIO_RECORDING",
            message="No stored audio recording exists for this session.",
        )
    raise not_implemented(8, "Short-lived signed audio playback URLs (live GCS)")


# --- Phase 9 Protected Placeholder ---
