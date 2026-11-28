from pathlib import Path

import pytest

from app.parsing import ParseError, extract_text

DATA = Path(__file__).resolve().parents[2] / "sample-data" / "backend-engineer"


def test_pdf_and_docx_parse():
    pdf = extract_text("a.pdf", (DATA / "resume_aarav_mehta.pdf").read_bytes(), 50)
    docx = extract_text("b.docx", (DATA / "resume_priya_nair.docx").read_bytes(), 50)
    assert "Aarav Mehta" in pdf and "FastAPI" in pdf
    assert "Priya Nair" in docx and "Django" in docx


def test_scanned_pdf_rejected():
    with pytest.raises(ParseError, match="scanned"):
        extract_text("s.pdf", (DATA / "resume_scanned_image_only.pdf").read_bytes(), 50)


def test_wrong_type_and_garbage():
    with pytest.raises(ParseError, match="Only PDF"):
        extract_text("x.txt", b"hello", 50)
    with pytest.raises(ParseError, match="corrupted"):
        extract_text("x.pdf", b"not a pdf", 50)
