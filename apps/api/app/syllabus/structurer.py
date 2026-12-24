import re
import uuid
from dataclasses import dataclass, field

from app.syllabus.extractor import ExtractedPage

SUBJECT_PREFIX_RE = re.compile(r"^(?:subject|paper|section|part)\s*[:\-–]?\s*(.+)$", re.IGNORECASE)
CHAPTER_PREFIX_RE = re.compile(
    r"^(?:unit|chapter|module|topic group)\s*[\dIVXLC]*\s*[:\-–]?\s*(.+)$", re.IGNORECASE
)
BULLET_RE = re.compile(r"^(?:[-*•◦]|\d+[.)]|\([a-zA-Z0-9]+\))\s+(.+)$")


@dataclass
class StructuredTopic:
    id: str
    title: str
    subtopics: list[str] = field(default_factory=list)
    source_pages: list[int] = field(default_factory=list)
    source_snippet: str = ""


@dataclass
class StructuredChapter:
    id: str
    title: str
    source_pages: list[int] = field(default_factory=list)
    topics: list[StructuredTopic] = field(default_factory=list)


@dataclass
class StructuredSubject:
    id: str
    name: str
    source_pages: list[int] = field(default_factory=list)
    chapters: list[StructuredChapter] = field(default_factory=list)


@dataclass
class StructuredSyllabus:
    subjects: list[StructuredSubject]
    warnings: list[str]

    @property
    def topic_count(self) -> int:
        return sum(len(ch.topics) for subj in self.subjects for ch in subj.chapters)


def _new_id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:10]}"


def _add_page(pages: list[int], page_number: int) -> None:
    if page_number not in pages:
        pages.append(page_number)


def structure_syllabus_pages(pages: list[ExtractedPage]) -> StructuredSyllabus:
    """Deterministically parse subjects -> chapters/units -> topics from extracted text.

    Never invents missing syllabus topics: only text actually present in the uploaded
    document is recorded, preserving source page numbers for review.
    """
    subjects: list[StructuredSubject] = []
    warnings: list[str] = []

    current_subject: StructuredSubject | None = None
    current_chapter: StructuredChapter | None = None

    def ensure_subject(name: str, page_number: int) -> StructuredSubject:
        nonlocal current_subject, current_chapter
        subj = StructuredSubject(id=_new_id("subj"), name=name.strip()[:140], source_pages=[])
        _add_page(subj.source_pages, page_number)
        subjects.append(subj)
        current_subject = subj
        current_chapter = None
        return subj

    def ensure_chapter(title: str, page_number: int) -> StructuredChapter:
        nonlocal current_subject, current_chapter
        if current_subject is None:
            ensure_subject("General Syllabus", page_number)
        assert current_subject is not None
        chap = StructuredChapter(id=_new_id("chap"), title=title.strip()[:140], source_pages=[])
        _add_page(chap.source_pages, page_number)
        current_subject.chapters.append(chap)
        current_chapter = chap
        return chap

    for page in pages:
        raw_lines = [line.strip() for line in page.text.splitlines() if line.strip()]
        for line in raw_lines:
            # Markdown heading level 1 -> Subject
            if line.startswith("# ") and not line.startswith("## "):
                ensure_subject(line[2:], page.page_number)
                continue

            # Markdown heading level 2 -> Chapter/Unit
            if line.startswith("## "):
                ensure_chapter(line[3:], page.page_number)
                continue

            subj_match = SUBJECT_PREFIX_RE.match(line)
            if subj_match and len(line) <= 120:
                label = subj_match.group(1).strip(" :-–")
                if label:
                    ensure_subject(line if ":" not in line else label, page.page_number)
                    continue

            chap_match = CHAPTER_PREFIX_RE.match(line)
            if chap_match and len(line) <= 120:
                label = chap_match.group(1).strip(" :-–")
                if label:
                    ensure_chapter(line, page.page_number)
                    continue

            # Short ALL-CAPS line treated as subject heading (e.g., "QUANTITATIVE APTITUDE")
            if (
                4 <= len(line) <= 60
                and line.upper() == line
                and any(ch.isalpha() for ch in line)
                and not BULLET_RE.match(line)
            ):
                ensure_subject(line.title(), page.page_number)
                continue

            if current_subject is None:
                ensure_subject("General Syllabus", page.page_number)
            if current_chapter is None:
                ensure_chapter("Extracted Topics", page.page_number)

            assert current_subject is not None
            assert current_chapter is not None
            _add_page(current_subject.source_pages, page.page_number)
            _add_page(current_chapter.source_pages, page.page_number)

            bullet_match = BULLET_RE.match(line)
            topic_text = bullet_match.group(1).strip() if bullet_match else line

            # Split colon-delimited subtopics when concise (e.g., "Algebra: Linear, Quadratic")
            subtopics: list[str] = []
            title = topic_text
            if ":" in topic_text and len(topic_text) <= 240:
                head, tail = topic_text.split(":", 1)
                if 2 <= len(head.strip()) <= 80 and tail.strip():
                    title = head.strip()
                    subtopics = [s.strip() for s in re.split(r"[,;]", tail) if s.strip()][:20]

            current_chapter.topics.append(
                StructuredTopic(
                    id=_new_id("topic"),
                    title=title[:180],
                    subtopics=subtopics,
                    source_pages=[page.page_number],
                    source_snippet=line[:280],
                )
            )

    if not subjects:
        warnings.append(
            "No text content was extracted from the uploaded file. "
            "No topics were invented; please upload a text-readable file or add topics manually."
        )
    elif len(subjects) == 1 and subjects[0].name == "General Syllabus":
        warnings.append(
            "No explicit subject headers were detected; extracted items were grouped under "
            "'General Syllabus' for your review."
        )

    return StructuredSyllabus(subjects=subjects, warnings=warnings)
