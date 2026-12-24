import hashlib
from dataclasses import dataclass
from typing import Any


@dataclass(frozen=True)
class TextChunk:
    chunk_id: str
    content_hash: str
    text: str
    metadata: dict[str, Any]


def _sha256(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def split_text_with_overlap(text: str, *, chunk_size: int = 800, overlap: int = 120) -> list[str]:
    clean = " ".join((text or "").split())
    if not clean:
        return []
    if len(clean) <= chunk_size:
        return [clean]

    safe_overlap = min(overlap, chunk_size // 3)
    chunks: list[str] = []
    start = 0
    while start < len(clean):
        end = min(len(clean), start + chunk_size)
        if end < len(clean):
            # Prefer breaking on a word boundary
            space_idx = clean.rfind(" ", start + chunk_size // 2, end)
            if space_idx > start:
                end = space_idx
        piece = clean[start:end].strip()
        if piece:
            chunks.append(piece)
        if end >= len(clean):
            break
        start = max(start + 1, end - safe_overlap)
    return chunks


def build_syllabus_chunks(
    *,
    owner_id: str,
    syllabus: dict[str, Any],
    subjects: list[dict[str, Any]],
    chunk_size: int = 800,
    overlap: int = 120,
) -> list[TextChunk]:
    """Convert structured syllabus tree into overlapping, source-attributed chunks."""
    chunks: list[TextChunk] = []
    seen_hashes: set[str] = set()

    for subj in subjects:
        subj_name = subj.get("name", "")
        subj_id = subj.get("id", "")
        for chap in subj.get("chapters", []):
            chap_title = chap.get("title", "")
            chap_id = chap.get("id", "")
            for topic in chap.get("topics", []):
                topic_id = topic.get("id", "")
                topic_title = topic.get("title", "")
                subtopics = topic.get("subtopics", [])
                source_pages = topic.get("sourcePages", [])
                snippet = topic.get("sourceSnippet", "")

                parts = [f"Subject: {subj_name}", f"Chapter: {chap_title}", f"Topic: {topic_title}"]
                if subtopics:
                    parts.append(f"Subtopics: {', '.join(subtopics)}")
                if snippet and snippet != topic_title:
                    parts.append(f"Source excerpt: {snippet}")
                combined = "\n".join(parts)

                for idx, text_piece in enumerate(
                    split_text_with_overlap(combined, chunk_size=chunk_size, overlap=overlap)
                ):
                    content_hash = _sha256(f"{owner_id}:{syllabus['id']}:{topic_id}:{text_piece}")
                    if content_hash in seen_hashes:
                        continue
                    seen_hashes.add(content_hash)
                    chunk_id = f"chk_{content_hash[:16]}"
                    chunks.append(
                        TextChunk(
                            chunk_id=chunk_id,
                            content_hash=content_hash,
                            text=text_piece,
                            metadata={
                                "ownerId": owner_id,
                                "syllabusId": syllabus["id"],
                                "examId": syllabus.get("examId") or "",
                                "syllabusTitle": syllabus.get("title", ""),
                                "subjectId": subj_id,
                                "subjectName": subj_name,
                                "chapterId": chap_id,
                                "chapterTitle": chap_title,
                                "topicId": topic_id,
                                "topicTitle": topic_title,
                                "sourcePages": source_pages,
                                "chunkIndex": idx,
                                "contentHash": content_hash,
                            },
                        )
                    )
    return chunks
