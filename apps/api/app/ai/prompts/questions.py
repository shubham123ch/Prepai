import json
import re
from dataclasses import dataclass, field
from typing import Any

from app.ai.prompts.study_materials import DIFFICULTY_INSTRUCTIONS, LANGUAGE_INSTRUCTIONS

SUPPORTED_QUESTION_TYPES = (
    "single_mcq",
    "multi_mcq",
    "true_false",
    "fill_blank",
    "match",
    "short_answer",
    "descriptive",
    "numerical",
)

QUESTION_SYSTEM_INSTRUCTION = (
    "You are PrepAI's competitive examination question author. "
    "Generate accurate, unambiguous, exam-oriented questions strictly grounded in the provided "
    "syllabus context. Never create dummy or placeholder questions. Return ONLY valid JSON."
)


@dataclass
class ValidatedQuestion:
    question_type: str
    question_text: str
    options: list[str]
    correct_answer: Any
    explanation: str
    subject_name: str
    topic_id: str
    topic_title: str
    difficulty: str
    marks: float
    negative_marks: float
    language: str
    source_ref: dict[str, Any] = field(default_factory=dict)
    fingerprint: str = ""


def _normalize_text(text: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9\u0900-\u097f ]+", "", text.lower())).strip()


def build_question_generation_prompt(
    *,
    exam_name: str,
    syllabus_title: str,
    topics: list[dict[str, Any]],
    question_types: list[str],
    count: int,
    difficulty: str,
    language: str,
    marks_per_question: float,
    negative_marks: float,
    retrieved_chunks: list[dict[str, Any]],
) -> str:
    lang_rule = LANGUAGE_INSTRUCTIONS.get(language, LANGUAGE_INSTRUCTIONS["en"])
    diff_rule = DIFFICULTY_INSTRUCTIONS.get(difficulty, DIFFICULTY_INSTRUCTIONS["intermediate"])
    allowed_types = [t for t in question_types if t in SUPPORTED_QUESTION_TYPES] or ["single_mcq"]

    topic_lines = [
        f"- topicId={t['id']} | subject={t['subjectName']} | title={t['title']}"
        + (f" | subtopics={', '.join(t.get('subtopics', []))}" if t.get("subtopics") else "")
        for t in topics
    ]
    context_lines = [
        f"[p.{','.join(str(p) for p in c.get('metadata', {}).get('sourcePages', []))}] "
        f"{c.get('text', '')}"
        for c in retrieved_chunks
    ]
    context_block = "\n\n".join(context_lines) if context_lines else "Use listed topics above."

    return (
        f"Examination: {exam_name or 'Competitive Examination'}\n"
        f"Syllabus: {syllabus_title}\n"
        f"Target Question Count: {count}\n"
        f"Allowed Question Types: {', '.join(allowed_types)}\n"
        f"Marks per Question: {marks_per_question} | Negative Marks: {negative_marks}\n"
        f"Language: {lang_rule}\n"
        f"Difficulty: {diff_rule}\n\n"
        "Topics covered:\n"
        + "\n".join(topic_lines)
        + "\n\n--- SYLLABUS CONTEXT ---\n"
        + context_block
        + "\n--- END CONTEXT ---\n\n"
        "Return ONLY a JSON array of objects matching this exact schema (no markdown fences):\n"
        "[\n"
        "  {\n"
        '    "type": "single_mcq | multi_mcq | true_false | fill_blank | numerical | '
        'short_answer | descriptive | match",\n'
        '    "questionText": "Clear, unambiguous question stem",\n'
        '    "options": ["Option A", "Option B", "Option C", "Option D"],\n'
        '    "correctAnswer": "Exact matching option string (or list of strings for multi_mcq, '
        'true/false string, or numeric/short answer string)",\n'
        '    "explanation": "Concise, accurate step-by-step explanation",\n'
        '    "topicId": "One of the topicId values listed above"\n'
        "  }\n"
        "]\n"
        "Rules: Avoid 'All of the above'/'None of the above' ambiguity when possible. "
        "Every single_mcq must have 4 unique non-empty options and correctAnswer must exactly "
        "match one option. Every multi_mcq must have 4 unique options and correctAnswer must be "
        "a non-empty list of matching options. Avoid duplicates."
    )


def validate_generated_questions(
    raw_text: str,
    *,
    topics_by_id: dict[str, dict[str, Any]],
    fallback_topic: dict[str, Any],
    allowed_types: list[str],
    difficulty: str,
    marks_per_question: float,
    negative_marks: float,
    language: str,
    existing_fingerprints: set[str] | None = None,
) -> tuple[list[ValidatedQuestion], list[str]]:
    """Parse and strictly validate AI-generated questions.

    Returns (valid_questions, rejected_reasons). Never silently accepts malformed,
    duplicate, option-mismatched, or explanation-less questions.
    """
    cleaned = raw_text.strip()
    fence = re.search(r"```(?:json)?\s*([\s\S]*?)```", cleaned)
    if fence:
        cleaned = fence.group(1).strip()

    parsed = json.loads(cleaned)
    if not isinstance(parsed, list):
        raise ValueError("Question generator output must be a JSON array.")

    seen = set(existing_fingerprints or set())
    valid: list[ValidatedQuestion] = []
    rejected: list[str] = []

    for idx, item in enumerate(parsed, start=1):
        if not isinstance(item, dict):
            rejected.append(f"Q{idx}: item is not an object.")
            continue

        q_type = str(item.get("type", "single_mcq")).strip()
        if q_type not in SUPPORTED_QUESTION_TYPES:
            rejected.append(f"Q{idx}: unsupported type '{q_type}'.")
            continue
        if allowed_types and q_type not in allowed_types:
            rejected.append(f"Q{idx}: type '{q_type}' not requested.")
            continue

        stem = str(item.get("questionText", "")).strip()
        if len(stem) < 12:
            rejected.append(f"Q{idx}: question stem too short or empty.")
            continue

        explanation = str(item.get("explanation", "")).strip()
        if len(explanation) < 8:
            rejected.append(f"Q{idx}: missing or insufficient explanation.")
            continue

        fp = _normalize_text(stem)
        if not fp or fp in seen:
            rejected.append(f"Q{idx}: duplicate question wording.")
            continue

        raw_options = item.get("options")
        options: list[str] = []
        if isinstance(raw_options, list):
            options = [str(o).strip() for o in raw_options if str(o).strip()]

        answer = item.get("correctAnswer")
        if q_type == "single_mcq":
            if len(options) < 2 or len({o.lower() for o in options}) != len(options):
                rejected.append(f"Q{idx}: MCQ options must be at least 2 unique non-empty values.")
                continue
            if not isinstance(answer, str) or answer.strip() not in options:
                rejected.append(f"Q{idx}: single_mcq correctAnswer does not match any option.")
                continue
            answer = answer.strip()
        elif q_type == "multi_mcq":
            if len(options) < 2 or len({o.lower() for o in options}) != len(options):
                rejected.append(f"Q{idx}: multi_mcq options invalid.")
                continue
            if not isinstance(answer, list) or not answer:
                rejected.append(f"Q{idx}: multi_mcq correctAnswer must be a non-empty list.")
                continue
            ans_clean = [str(a).strip() for a in answer if str(a).strip()]
            if not ans_clean or any(a not in options for a in ans_clean):
                rejected.append(f"Q{idx}: multi_mcq correctAnswer contains invalid options.")
                continue
            answer = sorted(set(ans_clean))
        elif q_type == "true_false":
            options = ["True", "False"]
            ans_str = str(answer).strip().lower() if answer is not None else ""
            if ans_str not in ("true", "false"):
                rejected.append(f"Q{idx}: true_false answer must be 'True' or 'False'.")
                continue
            answer = "True" if ans_str == "true" else "False"
        elif q_type == "numerical":
            ans_str = str(answer).strip() if answer is not None else ""
            try:
                float(ans_str.replace(",", ""))
            except ValueError:
                rejected.append(f"Q{idx}: numerical answer '{ans_str}' is not numeric.")
                continue
            answer = ans_str.replace(",", "")
            options = []
        else:
            ans_str = str(answer).strip() if answer is not None else ""
            if not ans_str:
                rejected.append(f"Q{idx}: correctAnswer is empty.")
                continue
            answer = ans_str

        t_id = str(item.get("topicId", "")).strip()
        topic_meta = topics_by_id.get(t_id, fallback_topic)
        seen.add(fp)
        valid.append(
            ValidatedQuestion(
                question_type=q_type,
                question_text=stem,
                options=options,
                correct_answer=answer,
                explanation=explanation,
                subject_name=topic_meta.get("subjectName", "General"),
                topic_id=topic_meta["id"],
                topic_title=topic_meta["title"],
                difficulty=difficulty,
                marks=marks_per_question,
                negative_marks=negative_marks,
                language=language,
                source_ref={
                    "syllabusId": topic_meta.get("syllabusId", ""),
                    "subjectName": topic_meta.get("subjectName", ""),
                    "topicTitle": topic_meta.get("title", ""),
                    "sourcePages": topic_meta.get("sourcePages", []),
                },
                fingerprint=fp,
            )
        )

    return valid, rejected
