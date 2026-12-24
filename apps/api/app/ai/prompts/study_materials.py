import json
import re
from typing import Any

LANGUAGE_INSTRUCTIONS: dict[str, str] = {
    "en": "Write clearly in standard English.",
    "hi": (
        "Write completely in clear Hindi (Devanagari script). "
        "Keep essential technical/exam terms or formulas accurate "
        "(English terms in brackets if helpful)."
    ),
    "hinglish": (
        "Write in natural, exam-friendly Hinglish (conversational Hindi in Latin script mixed with "
        "accurate English technical/examination terminology)."
    ),
}

DIFFICULTY_INSTRUCTIONS: dict[str, str] = {
    "beginner": "Explain from first principles with simple analogies and step-by-step basics.",
    "intermediate": (
        "Target standard competitive examination depth with crisp examples and shortcuts."
    ),
    "advanced": (
        "Focus on nuanced concepts, edge cases, multi-step exam traps, and high-yield links."
    ),
}

KIND_INSTRUCTIONS: dict[str, str] = {
    "detailed_explanation": (
        "Produce a structured study guide with: Overview, Core Concepts, Key Definitions, "
        "Worked Examples, Common Exam Traps, and Quick Check."
    ),
    "short_notes": (
        "Produce crisp, scannable bullet-point short notes ideal for fast first-pass study."
    ),
    "revision_notes": (
        "Produce high-yield last-minute revision notes highlighting must-remember facts and rules."
    ),
    "formula_sheet": (
        "Produce a clean formula/rule sheet with variable meanings, units, and when to apply each."
    ),
    "comparison_table": (
        "Produce clear Markdown comparison tables contrasting closely related concepts "
        "and key differences."
    ),
    "summary": "Produce a tight executive summary of the topic in 5–8 focused bullet points.",
    "flashcards": (
        "Return ONLY valid JSON matching this schema (no markdown fences, no prose outside JSON):\n"
        '[{"front": "Concise question", "back": "Accurate answer", "hint": "Short memory cue"}]'
        "\nGenerate 6 to 8 high-yield flashcards."
    ),
}

SYSTEM_INSTRUCTION = (
    "You are PrepAI, an expert competitive examination educator. "
    "Ground your explanations strictly in the provided syllabus context whenever present. "
    "Clearly mark any supplementary exam insight that goes beyond the uploaded syllabus snippet "
    "with '[Supplementary]'. Never invent fake syllabus citations or page numbers."
)


def build_study_material_prompt(
    *,
    exam_name: str,
    syllabus_title: str,
    subject_name: str,
    chapter_title: str,
    topic_title: str,
    subtopics: list[str],
    kind: str,
    language: str,
    difficulty: str,
    retrieved_chunks: list[dict[str, Any]],
) -> str:
    lang_rule = LANGUAGE_INSTRUCTIONS.get(language, LANGUAGE_INSTRUCTIONS["en"])
    diff_rule = DIFFICULTY_INSTRUCTIONS.get(difficulty, DIFFICULTY_INSTRUCTIONS["intermediate"])
    kind_rule = KIND_INSTRUCTIONS.get(kind, KIND_INSTRUCTIONS["short_notes"])

    context_lines = []
    for i, chunk in enumerate(retrieved_chunks, start=1):
        pages = chunk.get("metadata", {}).get("sourcePages") or []
        page_label = f"p. {', '.join(str(p) for p in pages)}" if pages else "page unspecified"
        context_lines.append(f"[Source {i} | {page_label}]\n{chunk.get('text', '')}")

    context_block = (
        "\n\n".join(context_lines)
        if context_lines
        else "No indexed chunks matched; rely strictly on the topic title/subtopics below."
    )
    subtopic_line = ", ".join(subtopics) if subtopics else "None specified"

    return (
        f"Examination: {exam_name or 'General Competitive Exam'}\n"
        f"Syllabus: {syllabus_title}\n"
        f"Subject: {subject_name}\n"
        f"Chapter: {chapter_title}\n"
        f"Topic: {topic_title}\n"
        f"Subtopics: {subtopic_line}\n\n"
        f"Language instruction: {lang_rule}\n"
        f"Difficulty instruction: {diff_rule}\n"
        f"Output format: {kind_rule}\n\n"
        f"--- SYLLABUS CONTEXT ---\n{context_block}\n--- END CONTEXT ---"
    )


def parse_flashcards_json(raw_text: str) -> list[dict[str, str]]:
    cleaned = raw_text.strip()
    fence = re.search(r"```(?:json)?\s*([\s\S]*?)```", cleaned)
    if fence:
        cleaned = fence.group(1).strip()

    parsed = json.loads(cleaned)
    if not isinstance(parsed, list):
        raise ValueError("Flashcard response must be a JSON array.")

    cards: list[dict[str, str]] = []
    for item in parsed[:20]:
        if not isinstance(item, dict):
            continue
        front = str(item.get("front", "")).strip()
        back = str(item.get("back", "")).strip()
        hint = str(item.get("hint", "")).strip()
        if front and back:
            cards.append({"front": front[:400], "back": back[:800], "hint": hint[:240]})
    if not cards:
        raise ValueError("No valid flashcards were returned by the model.")
    return cards
