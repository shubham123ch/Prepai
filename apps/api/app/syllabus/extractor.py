import io
import os
import shutil
import subprocess
import tempfile
from dataclasses import dataclass, field

from docx import Document as DocxDocument
from pptx import Presentation
from pypdf import PdfReader

ALLOWED_EXTENSIONS: dict[str, str] = {
    ".pdf": "application/pdf",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ".txt": "text/plain",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
}

ALLOWED_MIME_TYPES = set(ALLOWED_EXTENSIONS.values()) | {"application/octet-stream"}


@dataclass(frozen=True)
class ExtractedPage:
    page_number: int
    text: str


@dataclass
class ExtractionResult:
    pages: list[ExtractedPage]
    file_kind: str
    ocr_used: bool = False
    needs_ocr: bool = False
    warnings: list[str] = field(default_factory=list)

    @property
    def full_text(self) -> str:
        return "\n".join(p.text for p in self.pages if p.text.strip())


def detect_file_kind(filename: str, content_type: str | None) -> tuple[str, str]:
    ext = os.path.splitext((filename or "").lower())[1]
    if ext not in ALLOWED_EXTENSIONS:
        supported = ", ".join(sorted(ALLOWED_EXTENSIONS))
        raise ValueError(f"Unsupported file extension '{ext or 'none'}'. Supported: {supported}")
    canonical_mime = ALLOWED_EXTENSIONS[ext]
    if content_type and content_type not in ALLOWED_MIME_TYPES:
        # Allow browser variants like image/jpg when extension matches
        if not (ext in (".jpg", ".jpeg") and content_type == "image/jpg"):
            raise ValueError(f"Unsupported MIME type '{content_type}'.")
    return ext, canonical_mime


def _run_tesseract_if_available(data: bytes, ext: str) -> tuple[str | None, str | None]:
    tesseract = shutil.which("tesseract")
    if not tesseract:
        return None, (
            "OCR engine (tesseract) is not installed on this server; "
            "image text could not be extracted automatically."
        )

    with tempfile.NamedTemporaryFile(suffix=ext, delete=True) as tmp:
        tmp.write(data)
        tmp.flush()
        proc = subprocess.run(
            [tesseract, tmp.name, "stdout", "--psm", "6"],
            capture_output=True,
            text=True,
            timeout=30,
            check=False,
        )
        if proc.returncode != 0:
            return None, f"OCR failed with exit code {proc.returncode}."
        return proc.stdout.strip(), None


def extract_document(
    data: bytes, filename: str, content_type: str | None = None
) -> ExtractionResult:
    ext, _ = detect_file_kind(filename, content_type)

    if ext == ".txt":
        try:
            text = data.decode("utf-8")
        except UnicodeDecodeError:
            text = data.decode("latin-1", errors="replace")
        return ExtractionResult(
            pages=[ExtractedPage(page_number=1, text=text.strip())],
            file_kind="txt",
        )

    if ext == ".pdf":
        reader = PdfReader(io.BytesIO(data))
        pages: list[ExtractedPage] = []
        for idx, page in enumerate(reader.pages, start=1):
            extracted = (page.extract_text() or "").strip()
            pages.append(ExtractedPage(page_number=idx, text=extracted))
        total_chars = sum(len(p.text) for p in pages)
        if total_chars < 20:
            return ExtractionResult(
                pages=pages,
                file_kind="pdf",
                needs_ocr=True,
                warnings=[
                    "This PDF contains little or no selectable text (likely scanned). "
                    "Enable OCR or review/add syllabus topics manually."
                ],
            )
        return ExtractionResult(pages=pages, file_kind="pdf")

    if ext == ".docx":
        doc = DocxDocument(io.BytesIO(data))
        lines: list[str] = []
        for para in doc.paragraphs:
            if para.text.strip():
                lines.append(para.text.strip())
        for table in doc.tables:
            for row in table.rows:
                cells = [c.text.strip() for c in row.cells if c.text.strip()]
                if cells:
                    lines.append(" | ".join(cells))
        return ExtractionResult(
            pages=[ExtractedPage(page_number=1, text="\n".join(lines))],
            file_kind="docx",
        )

    if ext == ".pptx":
        prs = Presentation(io.BytesIO(data))
        pages = []
        for idx, slide in enumerate(prs.slides, start=1):
            texts: list[str] = []
            for shape in slide.shapes:
                if getattr(shape, "has_text_frame", False):
                    txt = shape.text_frame.text.strip()
                    if txt:
                        texts.append(txt)
            pages.append(ExtractedPage(page_number=idx, text="\n".join(texts)))
        return ExtractionResult(pages=pages, file_kind="pptx")

    # Image syllabus uploads (.png, .jpg, .jpeg, .webp)
    ocr_text, warning = _run_tesseract_if_available(data, ext)
    if ocr_text:
        return ExtractionResult(
            pages=[ExtractedPage(page_number=1, text=ocr_text)],
            file_kind="image",
            ocr_used=True,
        )
    return ExtractionResult(
        pages=[],
        file_kind="image",
        needs_ocr=True,
        warnings=[warning or "Image requires OCR review before topics can be extracted."],
    )
