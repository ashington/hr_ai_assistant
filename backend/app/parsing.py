"""Text extraction from PDF and DOCX uploads."""
import io
from pathlib import Path

from docx import Document
from pypdf import PdfReader

ALLOWED = {".pdf", ".docx"}


class ParseError(ValueError):
    pass


def _pdf_text(data: bytes) -> str:
    reader = PdfReader(io.BytesIO(data))
    if reader.is_encrypted:
        try:
            reader.decrypt("")
        except Exception as e:  # noqa: BLE001
            raise ParseError("PDF is password-protected.") from e
    return "\n".join((page.extract_text() or "") for page in reader.pages)


def _docx_text(data: bytes) -> str:
    doc = Document(io.BytesIO(data))
    parts = [p.text for p in doc.paragraphs]
    for table in doc.tables:
        for row in table.rows:
            cells = []
            for cell in row.cells:
                if cell.text not in cells:  # merged cells repeat their text
                    cells.append(cell.text)
            parts.append(" | ".join(cells))
    return "\n".join(parts)


def _clean(text: str) -> str:
    lines = [" ".join(line.split()) for line in text.splitlines()]
    out, blank = [], 0
    for line in lines:
        blank = blank + 1 if not line else 0
        if blank <= 1:
            out.append(line)
    return "\n".join(out).strip()


def extract_text(filename: str, data: bytes, min_chars: int) -> str:
    ext = Path(filename).suffix.lower()
    if ext not in ALLOWED:
        raise ParseError("Only PDF and Word (.docx) files are supported.")
    try:
        text = _pdf_text(data) if ext == ".pdf" else _docx_text(data)
    except ParseError:
        raise
    except Exception as e:  # noqa: BLE001
        raise ParseError(f"Could not read this file ({type(e).__name__}). Is it corrupted?") from e
    text = _clean(text)
    if len(text) < min_chars:
        if ext == ".pdf":
            raise ParseError("No readable text found. This looks like a scanned/image PDF, which isn't supported.")
        raise ParseError("No readable text found in this document.")
    return text
