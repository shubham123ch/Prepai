"""ExamCracker-inspired AI generation engine for PrepAI.

Supports:
- Resilient fallback chain (gemini-3.8-flash -> gemini-2.5-flash -> gemini-3.1-flash-lite)
- Optional request-scoped BYOK API key (never logged, never persisted)
- Deep 16-section Concept Notes
- 10-type Question Bank with distractor analysis
- PYQ (Previous-Year Paper) Analysis & Question Extraction
- One-page Subject Revision Packs (formulas, tables, abbreviations, confused concepts, mind map)
- Mock Interview Simulator with rubric scoring & ideal answers
- Interactive AI Teacher Classroom turns
- English / Hindi / Hinglish translation
"""

from __future__ import annotations

import json
import logging
import re
from typing import Any

from fastapi import status
from google import genai
from google.genai import types

from app.core.config import Settings
from app.core.errors import AppError

logger = logging.getLogger(__name__)

MODEL_FALLBACK_CHAIN: tuple[str, ...] = (
    "gemini-3.8-flash",
    "gemini-2.5-flash",
    "gemini-3.1-flash-lite",
)

NOTE_SECTION_KEYS: tuple[tuple[str, str], ...] = (
    ("introduction", "Introduction"),
    ("basicConcepts", "Basic Concepts"),
    ("detailedExplanation", "Detailed Explanation"),
    ("importantDefinitions", "Important Definitions"),
    ("technicalTerminology", "Technical Terminology"),
    ("workingPrinciples", "Working Principles"),
    ("classificationAndTypes", "Classification & Types"),
    ("featuresAndCharacteristics", "Features & Characteristics"),
    ("advantagesAndDisadvantages", "Advantages & Disadvantages"),
    ("applicationsAndExamples", "Applications & Examples"),
    ("differencesAndComparisons", "Differences & Comparisons"),
    ("diagramsTablesFlowcharts", "Diagrams, Tables & Flowcharts"),
    ("examFacts", "High-Yield Exam Facts"),
    ("commonlyConfusedConcepts", "Commonly Confused Concepts"),
    ("examKeyPoints", "Exam Key Points"),
    ("quickRevisionSummary", "Quick Revision Summary"),
)

QUESTION_TYPES: tuple[str, ...] = (
    "single_mcq",
    "multi_correct",
    "true_false",
    "match",
    "assertion_reason",
    "statement",
    "sequence",
    "numerical",
    "scenario",
    "application",
)

LANG_MAP: dict[str, str] = {
    "en": "English",
    "hi": "Hindi (Devanagari script; keep standard technical terms clear)",
    "hinglish": "Hinglish (natural mix of Hindi and English in Roman script)",
}


def resolve_api_key(settings: Settings, override_key: str | None = None) -> str:
    """Resolve effective Gemini API key. Never logs or persists the key."""
    if override_key and override_key.strip():
        cleaned = override_key.strip()
        if len(cleaned) >= 20:
            return cleaned
    return settings.effective_gemini_api_key


def _make_client(api_key: str) -> genai.Client:
    if not api_key:
        raise AppError(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            code="AI_NOT_CONFIGURED",
            message=(
                "Gemini API key is not configured on this server. "
                "Add a session-only Google AI Studio key in AI Key Settings (top bar) "
                "to enable live AI generation, or configure GEMINI_API_KEY on the backend."
            ),
        )
    return genai.Client(api_key=api_key, http_options={"api_version": "v1beta"})


def safe_json_parse(raw: str | None, fallback: Any) -> Any:
    """Robustly parse JSON returned by an LLM (strips markdown fences / surrounding prose)."""
    if not raw:
        return fallback
    cleaned = raw.strip()
    cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\s*```$", "", cleaned).strip()
    try:
        return json.loads(cleaned)
    except Exception:
        pass

    obj_idx = cleaned.find("{")
    arr_idx = cleaned.find("[")
    if obj_idx == -1 and arr_idx == -1:
        return fallback
    if obj_idx != -1 and (arr_idx == -1 or obj_idx < arr_idx):
        start, end = obj_idx, cleaned.rfind("}")
    else:
        start, end = arr_idx, cleaned.rfind("]")
    if end > start:
        try:
            return json.loads(cleaned[start : end + 1])
        except Exception:
            return fallback
    return fallback


def generate_with_fallback(
    *,
    api_key: str,
    prompt: str,
    primary_model: str,
    system_instruction: str | None = None,
    temperature: float = 0.25,
    json_mode: bool = False,
) -> tuple[str, str, int, int]:
    """Call Gemini with automatic fallback across healthy models.

    Returns (text, model_used, input_tokens, output_tokens).
    """
    client = _make_client(api_key)
    candidates = list(dict.fromkeys([primary_model, *MODEL_FALLBACK_CHAIN]))
    last_err: Exception | None = None

    for model in candidates:
        try:
            cfg = types.GenerateContentConfig(
                system_instruction=system_instruction,
                temperature=temperature,
                response_mime_type="application/json" if json_mode else None,
            )
            resp = client.models.generate_content(
                model=model,
                contents=prompt,
                config=cfg,
            )
            text = (resp.text or "").strip()
            if not text:
                raise RuntimeError(f"Model {model} returned empty text.")
            usage = getattr(resp, "usage_metadata", None)
            in_tok = int(getattr(usage, "prompt_token_count", 0) or 0)
            out_tok = int(getattr(usage, "candidates_token_count", 0) or 0)
            return text, model, in_tok, out_tok
        except Exception as exc:
            last_err = exc
            msg = str(exc).lower()
            if "api_key_invalid" in msg or "permission_denied" in msg or "invalid api key" in msg:
                raise AppError(
                    status_code=status.HTTP_403_FORBIDDEN,
                    code="AI_AUTH_FAILED",
                    message="Gemini API key was rejected. Check that it is a valid AIza... key.",
                ) from exc
            logger.warning(
                "Gemini model %s failed (%s); trying fallback.", model, type(exc).__name__
            )
            continue

    raise AppError(
        status_code=status.HTTP_502_BAD_GATEWAY,
        code="AI_GENERATION_FAILED",
        message=f"All Gemini models failed temporarily: {last_err}",
    )


def generate_concept_notes(
    *,
    api_key: str,
    primary_model: str,
    exam_name: str,
    subject_name: str,
    topic_title: str,
    subtopics: list[str],
    language: str,
    mode: str,
) -> dict[str, Any]:
    lang_label = LANG_MAP.get(language, "English")
    keys_desc = "\n".join(f'- "{k}": {label}' for k, label in NOTE_SECTION_KEYS)
    sub_str = ", ".join(subtopics) if subtopics else "(Cover all core syllabus aspects)"
    prompt = f"""You are an expert competitive examination professor.
Create comprehensive, exam-ready structured Concept Notes in JSON.

Exam: {exam_name or "Competitive Examination"}
Subject: {subject_name or "General"}
Topic: {topic_title}
Subtopics to cover: {sub_str}
Learning Mode: {mode} (beginner=analogies, exam=high-yield, advanced=edge cases)
Language: {lang_label}

Return ONLY valid JSON with this exact schema:
{{
  "sections": {{
{chr(10).join(f'    "{k}": "Rich markdown for {label}",' for k, label in NOTE_SECTION_KEYS[:-1])}
    "{NOTE_SECTION_KEYS[-1][0]}": "Rich markdown for {NOTE_SECTION_KEYS[-1][1]}"
  }},
  "coverageChecklist": [
    {{"item": "Subtopic", "covered": true, "evidence": "Where covered"}}
  ],
  "completenessScore": 92
}}

Section guide:
{keys_desc}
Use clear Markdown tables, bullet lists, bold terms, and ASCII/text flowcharts where helpful.
Never leave any section empty."""

    raw, model_used, in_tok, out_tok = generate_with_fallback(
        api_key=api_key,
        primary_model=primary_model,
        prompt=prompt,
        temperature=0.25,
        json_mode=True,
    )
    parsed = safe_json_parse(raw, {})
    sections_raw = parsed.get("sections", {}) if isinstance(parsed, dict) else {}
    sections: dict[str, str] = {}
    filled = 0
    for k, _ in NOTE_SECTION_KEYS:
        val = str(sections_raw.get(k, "") or "").strip()
        sections[k] = val
        if val:
            filled += 1
    completeness = int(
        parsed.get("completenessScore")
        if isinstance(parsed, dict) and isinstance(parsed.get("completenessScore"), (int, float))
        else round((filled / len(NOTE_SECTION_KEYS)) * 100)
    )
    checklist = parsed.get("coverageChecklist", []) if isinstance(parsed, dict) else []
    return {
        "sections": sections,
        "coverageChecklist": checklist if isinstance(checklist, list) else [],
        "completenessScore": max(0, min(100, completeness)),
        "model": model_used,
        "inputTokens": in_tok,
        "outputTokens": out_tok,
    }


def generate_question_bank(
    *,
    api_key: str,
    primary_model: str,
    exam_name: str,
    subject_name: str,
    topic_title: str,
    question_types: list[str],
    difficulty: str,
    count: int,
    language: str,
) -> dict[str, Any]:
    lang_label = LANG_MAP.get(language, "English")
    safe_types = [t for t in question_types if t in QUESTION_TYPES] or ["single_mcq"]
    safe_count = max(1, min(20, int(count)))
    prompt = f"""You are a competitive exam paper setter.
Generate EXACTLY {safe_count} original, accurate, exam-standard questions in JSON.

Exam: {exam_name or "Competitive Examination"}
Subject: {subject_name or "General"}
Topic: {topic_title}
Allowed Question Types: {", ".join(safe_types)}
Difficulty: {difficulty}
Language: {lang_label}

Return ONLY valid JSON:
{{
  "questions": [
    {{
      "questionType": "single_mcq",
      "difficulty": "{difficulty}",
      "stem": "Clear, unambiguous question stem",
      "options": ["Option A", "Option B", "Option C", "Option D"],
      "correctAnswer": "Exact matching option text (or short answer for numerical)",
      "explanation": "Step-by-step solution explaining why the correct answer is right",
      "distractorAnalysis": "Concise explanation of why the wrong options are traps",
      "conceptRef": "Core concept or formula tested"
    }}
  ]
}}
Rules:
- Every MCQ/assertion_reason/statement/match question must have exactly 4 distinct options.
- true_false must have options ["True", "False"].
- correctAnswer MUST exactly match one of the options (except numerical).
- No duplicate questions."""

    raw, model_used, in_tok, out_tok = generate_with_fallback(
        api_key=api_key,
        primary_model=primary_model,
        prompt=prompt,
        temperature=0.35,
        json_mode=True,
    )
    parsed = safe_json_parse(raw, {})
    items = parsed.get("questions", []) if isinstance(parsed, dict) else []
    cleaned = []
    seen = set()
    for q in items:
        if not isinstance(q, dict):
            continue
        stem = str(q.get("stem", "")).strip()
        if not stem or stem.lower() in seen:
            continue
        seen.add(stem.lower())
        q_type = str(q.get("questionType", "single_mcq"))
        if q_type not in QUESTION_TYPES:
            q_type = "single_mcq"
        options = [str(o).strip() for o in (q.get("options") or []) if str(o).strip()]
        cleaned.append(
            {
                "questionType": q_type,
                "difficulty": str(q.get("difficulty", difficulty)),
                "stem": stem,
                "options": options,
                "correctAnswer": str(q.get("correctAnswer", "")).strip(),
                "explanation": str(q.get("explanation", "")).strip(),
                "distractorAnalysis": str(q.get("distractorAnalysis", "")).strip(),
                "conceptRef": str(q.get("conceptRef", topic_title)).strip(),
                "sourceType": "ai_practice",
            }
        )
    return {
        "questions": cleaned,
        "model": model_used,
        "inputTokens": in_tok,
        "outputTokens": out_tok,
    }


def analyze_pyq_text(
    *,
    api_key: str,
    primary_model: str,
    exam_name: str,
    year: str,
    raw_text: str,
    language: str,
) -> dict[str, Any]:
    lang_label = LANG_MAP.get(language, "English")
    clipped = raw_text[:18000]
    prompt = f"""Analyze this Previous-Year Question Paper (PYQ) text for a competitive exam.
Extract real questions present in the text (do NOT fabricate questions not implied by the paper),
identify recurring concepts, syllabus alignment, and exam pattern summary.

Exam: {exam_name or "Competitive Examination"}
Year: {year or "Unspecified"}
Language: {lang_label}

PYQ TEXT:
\"\"\"
{clipped}
\"\"\"

Return ONLY valid JSON:
{{
  "patternSummary": "2-4 sentence summary of difficulty, question style, and weightage trends",
  "syllabusAlignment": "Brief note on how the paper aligns with standard exam syllabus",
  "recurringConcepts": [
    {{"concept": "Concept", "subject": "Subject", "frequency": 2, "insight": "How tested"}}
  ],
  "extractedQuestions": [
    {{
      "questionType": "single_mcq",
      "difficulty": "Moderate",
      "stem": "Extracted question stem",
      "options": ["A", "B", "C", "D"],
      "correctAnswer": "Best verified answer",
      "explanation": "Concise reasoning",
      "distractorAnalysis": "Trap explanation",
      "conceptRef": "Topic/Concept",
      "sourceType": "pyq_extracted",
      "pyqYear": "{year}"
    }}
  ]
}}"""

    raw, model_used, in_tok, out_tok = generate_with_fallback(
        api_key=api_key,
        primary_model=primary_model,
        prompt=prompt,
        temperature=0.2,
        json_mode=True,
    )
    parsed = safe_json_parse(raw, {})
    if not isinstance(parsed, dict):
        parsed = {}
    return {
        "patternSummary": str(parsed.get("patternSummary", "")).strip(),
        "syllabusAlignment": str(parsed.get("syllabusAlignment", "")).strip(),
        "recurringConcepts": parsed.get("recurringConcepts", []) or [],
        "extractedQuestions": parsed.get("extractedQuestions", []) or [],
        "model": model_used,
        "inputTokens": in_tok,
        "outputTokens": out_tok,
    }


def generate_revision_pack(
    *,
    api_key: str,
    primary_model: str,
    exam_name: str,
    subject_name: str,
    topics: list[str],
    language: str,
) -> dict[str, Any]:
    lang_label = LANG_MAP.get(language, "English")
    topics_str = ", ".join(topics[:25]) if topics else subject_name
    prompt = f"""Create a high-yield ONE-PAGE Subject Revision Pack for a competitive exam.

Exam: {exam_name or "Competitive Examination"}
Subject: {subject_name}
Topics: {topics_str}
Language: {lang_label}

Return ONLY valid JSON:
{{
  "onePageSummary": "Crisp Markdown summary covering the entire subject for last-minute revision",
  "formulasAndRules": [
    {{"name": "Rule name", "formula": "Exact formula", "usage": "When to apply"}}
  ],
  "comparisonTables": [
    {{"title": "X vs Y", "headers": ["Aspect", "X", "Y"], "rows": [["Definition", "...", "..."]]}}
  ],
  "abbreviations": [
    {{"abbr": "TCP", "fullForm": "Transmission Control Protocol", "context": "Networking"}}
  ],
  "shortcutsAndTerms": [
    {{"term": "Term or Shortcut", "meaning": "Meaning", "examTip": "Quick exam trick"}}
  ],
  "confusedConcepts": [
    {{"pair": "A vs B", "difference": "Exact difference", "memoryHook": "Easy mnemonic"}}
  ],
  "mindMap": {{
    "root": "{subject_name}",
    "branches": [
      {{"label": "Branch 1", "children": ["Sub-idea A", "Sub-idea B"]}}
    ]
  }}
}}"""

    raw, model_used, in_tok, out_tok = generate_with_fallback(
        api_key=api_key,
        primary_model=primary_model,
        prompt=prompt,
        temperature=0.25,
        json_mode=True,
    )
    parsed = safe_json_parse(raw, {})
    if not isinstance(parsed, dict):
        parsed = {}
    return {
        "subjectName": subject_name,
        "onePageSummary": str(parsed.get("onePageSummary", "")).strip(),
        "formulasAndRules": parsed.get("formulasAndRules", []) or [],
        "comparisonTables": parsed.get("comparisonTables", []) or [],
        "abbreviations": parsed.get("abbreviations", []) or [],
        "shortcutsAndTerms": parsed.get("shortcutsAndTerms", []) or [],
        "confusedConcepts": parsed.get("confusedConcepts", []) or [],
        "mindMap": parsed.get("mindMap", {"root": subject_name, "branches": []}),
        "model": model_used,
        "inputTokens": in_tok,
        "outputTokens": out_tok,
    }


def run_mock_interview_turn(
    *,
    api_key: str,
    primary_model: str,
    exam_name: str,
    interview_type: str,
    target_role_or_topic: str,
    language: str,
    history: list[dict[str, str]],
    candidate_answer: str | None,
) -> dict[str, Any]:
    lang_label = LANG_MAP.get(language, "English")
    transcript = "\n".join(
        f"{'Interviewer' if m.get('role') == 'interviewer' else 'Candidate'}: {m.get('text', '')}"
        for m in history[-10:]
    )
    is_start = not candidate_answer or not candidate_answer.strip()
    prompt = f"""You are a realistic, fair competitive-exam Mock Interview Panelist.
Exam: {exam_name or "Competitive Examination"}
Interview Type: {
        interview_type
    } (e.g., UPSC Personality Test, Technical Panel, Banking/IBPS Interview, HR)
Focus Area / Topic: {target_role_or_topic or "General Exam Profile & Current Affairs"}
Language: {lang_label}

Conversation so far:
{transcript or "(Session starting)"}

Candidate's latest answer:
{
        candidate_answer.strip()
        if candidate_answer
        else "(No answer yet — open the interview with Question 1)"
    }

Return ONLY valid JSON:
{{
  "evaluation": {
        "null"
        if is_start
        else '''{{
    "overallScore": 7,
    "clarity": 8,
    "technicalAccuracy": 7,
    "structureAndConfidence": 7,
    "strengths": ["Clear opening"],
    "improvements": ["Give a concrete example"],
    "idealAnswer": "Concise model answer demonstrating top-band structure"
  }}'''
    },
  "nextQuestion": "Next realistic, probing interview question",
  "interviewerComment": "Short encouraging transition remark (1 sentence)",
  "tip": "Brief practical tip for answering the next question"
}}"""

    raw, model_used, in_tok, out_tok = generate_with_fallback(
        api_key=api_key,
        primary_model=primary_model,
        prompt=prompt,
        temperature=0.4,
        json_mode=True,
    )
    parsed = safe_json_parse(raw, {})
    if not isinstance(parsed, dict):
        parsed = {}
    return {
        "evaluation": None if is_start else parsed.get("evaluation"),
        "nextQuestion": str(parsed.get("nextQuestion", "")).strip(),
        "interviewerComment": str(parsed.get("interviewerComment", "")).strip(),
        "tip": str(parsed.get("tip", "")).strip(),
        "model": model_used,
        "inputTokens": in_tok,
        "outputTokens": out_tok,
    }


def run_ai_teacher_turn(
    *,
    api_key: str,
    primary_model: str,
    exam_name: str,
    subject_name: str,
    topic_title: str,
    language: str,
    history: list[dict[str, str]],
    student_message: str,
) -> dict[str, Any]:
    lang_label = LANG_MAP.get(language, "English")
    transcript = "\n".join(
        f"{'Teacher' if m.get('role') == 'teacher' else 'Student'}: {m.get('text', '')}"
        for m in history[-10:]
    )
    prompt = f"""You are an interactive AI Classroom Teacher for a competitive exam.
Exam: {exam_name or "Competitive Examination"}
Subject: {subject_name or "General"}
Topic: {topic_title}
Language: {lang_label}

Class transcript so far:
{transcript or "(Starting a fresh lesson)"}

Student says: {student_message or "Start teaching this topic from basics."}

Return ONLY valid JSON:
{{
  "lessonText": "Engaging classroom explanation in Markdown with an analogy and example",
  "boardNotes": ["Bullet 1 to copy into notebook", "Bullet 2"],
  "checkpointQuestion": "One quick check-for-understanding question for the student",
  "examTip": "One high-yield exam trap or memory trick"
}}"""

    raw, model_used, in_tok, out_tok = generate_with_fallback(
        api_key=api_key,
        primary_model=primary_model,
        prompt=prompt,
        temperature=0.35,
        json_mode=True,
    )
    parsed = safe_json_parse(raw, {})
    if not isinstance(parsed, dict):
        parsed = {}
    return {
        "lessonText": str(parsed.get("lessonText", raw)).strip(),
        "boardNotes": parsed.get("boardNotes", []) or [],
        "checkpointQuestion": str(parsed.get("checkpointQuestion", "")).strip(),
        "examTip": str(parsed.get("examTip", "")).strip(),
        "model": model_used,
        "inputTokens": in_tok,
        "outputTokens": out_tok,
    }


def translate_study_content(
    *,
    api_key: str,
    primary_model: str,
    content: str,
    target_language: str,
) -> dict[str, Any]:
    lang_label = LANG_MAP.get(target_language, "English")
    prompt = (
        f"Translate the following competitive-exam study content into {lang_label}. "
        "Preserve all Markdown headings, tables, formulas, numbers, and bullet formatting. "
        "Keep standard technical acronyms/terms clear.\n\n"
        f"{content[:12000]}"
    )
    translated, model_used, in_tok, out_tok = generate_with_fallback(
        api_key=api_key,
        primary_model=primary_model,
        prompt=prompt,
        temperature=0.2,
        json_mode=False,
    )
    return {
        "translatedText": translated,
        "targetLanguage": target_language,
        "model": model_used,
        "inputTokens": in_tok,
        "outputTokens": out_tok,
    }
