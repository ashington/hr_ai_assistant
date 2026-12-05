"""Job description formatting: the fixed Markdown template, and Markdown -> Word.

The Markdown string from render_markdown is the one canonical JD. The browser renders it for
the preview and the PDF (print), copies it as-is, and sends it back here for DOCX, so every
output comes from the same text, including any edits the user made.
"""
import io
import re

from docx import Document
from docx.enum.text import WD_BREAK
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Pt, RGBColor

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


# Same look as the preview (frontend JdDocument): dark text, a large bold title, section headings
# with a thin grey rule under them, spaced paragraphs and lists, grey italics for placeholders.
_TEXT, _HEAD, _MUTED, _RULE = RGBColor(0x1E, 0x29, 0x3B), RGBColor(0x0F, 0x17, 0x2A), RGBColor(0x64, 0x74, 0x8B), "E2E8F0"
_FONT = "Calibri"


def _set_font(style, size: float, bold: bool = False, color: RGBColor = _HEAD) -> None:
    style.font.name, style.font.size, style.font.bold, style.font.italic = _FONT, Pt(size), bold, False
    style.font.color.rgb = color
    rfonts = style.element.rPr.find(qn("w:rFonts"))
    for attr in ("w:asciiTheme", "w:hAnsiTheme", "w:eastAsiaTheme", "w:cstheme"):  # theme fonts would override ours
        rfonts.attrib.pop(qn(attr), None)


def _border_bottom(style, color: str | None) -> None:
    """Replace the style's paragraph borders with a thin bottom rule (or none)."""
    ppr = style.element.get_or_add_pPr()
    for old in ppr.findall(qn("w:pBdr")):
        ppr.remove(old)
    if color:
        bdr, bottom = OxmlElement("w:pBdr"), OxmlElement("w:bottom")
        for k, v in (("w:val", "single"), ("w:sz", "6"), ("w:space", "3"), ("w:color", color)):
            bottom.set(qn(k), v)
        bdr.append(bottom)
        ppr.append(bdr)


def _style_document(doc) -> None:
    styles = doc.styles
    normal = styles["Normal"]
    _set_font(normal, 11, color=_TEXT)
    normal.paragraph_format.space_after = Pt(8)
    normal.paragraph_format.line_spacing = 1.15
    title = styles["Title"]
    _set_font(title, 22, bold=True)
    _border_bottom(title, None)
    title.paragraph_format.space_after = Pt(14)
    h1 = styles["Heading 1"]
    _set_font(h1, 13, bold=True)
    _border_bottom(h1, _RULE)
    h1.paragraph_format.space_before, h1.paragraph_format.space_after = Pt(18), Pt(8)
    h2 = styles["Heading 2"]
    _set_font(h2, 11.5, bold=True)
    h2.paragraph_format.space_before, h2.paragraph_format.space_after = Pt(12), Pt(4)
    for name in ("List Bullet", "List Number"):
        styles[name].paragraph_format.space_after = Pt(4)


def _add_runs(paragraph, text: str) -> None:
    for part in _INLINE.split(text):
        if not part:
            continue
        if part[:2] in ("**", "__") and part[-2:] == part[:2] and len(part) > 4:
            paragraph.add_run(part[2:-2]).bold = True
        elif part[0] in "*_" and part[-1] == part[0] and len(part) > 2:
            run = paragraph.add_run(part[1:-1])
            run.italic, run.font.color.rgb = True, _MUTED
        else:
            paragraph.add_run(part)


def markdown_to_docx(markdown: str, title: str = "") -> bytes:
    doc = Document()
    _style_document(doc)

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
