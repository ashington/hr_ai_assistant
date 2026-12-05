"""Job description formatting: the fixed Markdown template, and Markdown -> Word.

The Markdown string from render_markdown is the one canonical JD. The browser renders it for
the preview and the PDF (print), copies it as-is, and sends it back here for DOCX, so every
output comes from the same text, including any edits the user made.
"""
import io
import re

from docx import Document
from docx.enum.text import WD_BREAK
from docx.shared import Pt

from .schemas import JDContent

EMPTY_SECTION = "_To be confirmed by the hiring team._"

# Fixed order and wording of the sections after the title.
SECTIONS = (
    ("Key Responsibilities", "responsibilities"),
    ("Must-have Requirements", "must_have"),
    ("Nice-to-have Requirements", "nice_to_have"),
    ("What We Offer", "what_we_offer"),
)


def render_markdown(jd: JDContent) -> str:
    parts = [f"# {jd.job_title}", "## About the Role", jd.about_the_role]
    for heading, field in SECTIONS:
        items: list[str] = getattr(jd, field)
        parts += [f"## {heading}", "\n".join(f"- {i}" for i in items) if items else EMPTY_SECTION]
    return "\n\n".join(parts) + "\n"


# ---------- Markdown -> DOCX ----------
# Supports what the preview supports: # / ## / ### headings, - * + bullets, 1. numbered lists,
# **bold**, *italic* / _italic_, paragraphs (blank line) and line breaks (single newline).
_HEADING = re.compile(r"^(#{1,3})\s+(.*)$")
_BULLET = re.compile(r"^\s*[-*+]\s+(.*)$")
_NUMBERED = re.compile(r"^\s*\d+[.)]\s+(.*)$")
_INLINE = re.compile(r"(\*\*.+?\*\*|__.+?__|\*[^*\s][^*]*?\*|(?<!\w)_[^_\s][^_]*?_(?!\w))")


def _add_runs(paragraph, text: str) -> None:
    for part in _INLINE.split(text):
        if not part:
            continue
        if part[:2] in ("**", "__") and part[-2:] == part[:2] and len(part) > 4:
            paragraph.add_run(part[2:-2]).bold = True
        elif part[0] in "*_" and part[-1] == part[0] and len(part) > 2:
            paragraph.add_run(part[1:-1]).italic = True
        else:
            paragraph.add_run(part)


def markdown_to_docx(markdown: str, title: str = "") -> bytes:
    doc = Document()
    normal = doc.styles["Normal"]
    normal.font.name = "Calibri"
    normal.font.size = Pt(11)
    normal.paragraph_format.space_after = Pt(6)

    lines = markdown.replace("\r\n", "\n").split("\n")
    if title and not any(_HEADING.match(l) and l.startswith("# ") for l in lines):
        lines = [f"# {title}", ""] + lines  # the document always starts with the job title

    para = None  # the open plain-text paragraph, for single-newline line breaks
    for line in lines:
        if not line.strip():
            para = None
            continue
        if m := _HEADING.match(line):
            h = doc.add_heading(level=len(m.group(1)) - 1)  # # -> Title, ## -> Heading 1, ### -> Heading 2
            _add_runs(h, m.group(2).strip())
            h.paragraph_format.keep_with_next = True  # never strand a heading at the bottom of a page
            para = None
        elif m := _BULLET.match(line):
            _add_runs(doc.add_paragraph(style="List Bullet"), m.group(1).strip())
            para = None
        elif m := _NUMBERED.match(line):
            _add_runs(doc.add_paragraph(style="List Number"), m.group(1).strip())
            para = None
        elif para is None:
            para = doc.add_paragraph()
            _add_runs(para, line.strip())
        else:
            para.add_run().add_break(WD_BREAK.LINE)
            _add_runs(para, line.strip())

    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()
