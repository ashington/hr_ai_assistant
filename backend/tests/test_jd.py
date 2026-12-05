import asyncio
import io
import json

import pytest
from docx import Document
from docx.oxml.ns import qn
from pydantic import ValidationError

from app.config import Settings
from app.jd import EMPTY_SECTION, markdown_to_docx, render_markdown
from app.llm import LLM, LLMError
from app.schemas import JDContent

GOOD = {
    "job_title": "Data Scientist",
    "about_the_role": "Role overview for the analytics team.",
    "responsibilities": ["Develop predictive models", "Perform exploratory data analysis", "Communicate insights to stakeholders"],
    "must_have": ["Strong Python proficiency", "Experience with SQL", "Knowledge of statistics"],
    "nice_to_have": ["Experience with cloud platforms", "Knowledge of Generative AI"],
    "what_we_offer": ["Learning opportunities", "Collaborative work environment"],
}

SPEC_MARKDOWN = """# Data Scientist

## About the Role

Role overview for the analytics team.

## Key Responsibilities

- Develop predictive models
- Perform exploratory data analysis
- Communicate insights to stakeholders

## Must-have Requirements

- Strong Python proficiency
- Experience with SQL
- Knowledge of statistics

## Nice-to-have Requirements

- Experience with cloud platforms
- Knowledge of Generative AI

## What We Offer

- Learning opportunities
- Collaborative work environment
"""


# ---------- strict schema ----------
@pytest.mark.parametrize("bad", [
    {k: v for k, v in GOOD.items() if k != "what_we_offer"},          # missing field
    {**GOOD, "salary": "100k"},                                         # unexpected field
    {**GOOD, "must_have": []},                                          # required section empty
    {**GOOD, "responsibilities": ["Only one", "Two"]},                  # too few
    {**GOOD, "must_have": ["   "]},                                     # blank item
    {**GOOD, "must_have": ["- "]},                                      # formatting only
    {**GOOD, "must_have": [5]},                                         # wrong type, no coercion
    {**GOOD, "job_title": None},
    {**GOOD, "about_the_role": "Too short"},
])
def test_schema_rejects_invalid(bad):
    with pytest.raises(ValidationError):
        JDContent.model_validate_json(json.dumps(bad))


def test_schema_strips_stray_markdown():
    jd = JDContent.model_validate({
        **GOOD, "job_title": "## Data Scientist",
        "about_the_role": "# Overview line one.\n\n  Second   paragraph here.  ",
        "must_have": ["- Python", "2. SQL", "• Statistics", "**Bold** stays"],
    })
    assert jd.job_title == "Data Scientist"
    assert jd.about_the_role == "Overview line one.\n\nSecond paragraph here."
    assert jd.must_have == ["Python", "SQL", "Statistics", "**Bold** stays"]


def test_schema_sent_to_model_is_closed_and_complete():
    s = JDContent.model_json_schema()
    assert s["additionalProperties"] is False
    assert s["required"] == list(GOOD)


# ---------- fixed Markdown template ----------
def test_render_matches_spec_template():
    assert render_markdown(JDContent.model_validate(GOOD)) == SPEC_MARKDOWN


def test_render_keeps_all_sections_when_optional_ones_are_empty():
    md = render_markdown(JDContent.model_validate({**GOOD, "nice_to_have": [], "what_we_offer": []}))
    headings = [l for l in md.splitlines() if l.startswith("#")]
    assert headings == ["# Data Scientist", "## About the Role", "## Key Responsibilities",
                        "## Must-have Requirements", "## Nice-to-have Requirements", "## What We Offer"]
    assert md.count(EMPTY_SECTION) == 2


# ---------- endpoint ----------
def test_generate_returns_structured_and_markdown(client, fake_llm):
    body = {"title": "  Backend Engineer ", "level": "Senior", "key_skills": ["Python"], "notes": "Team of 6"}
    out = client.post("/api/jd/generate", json=body).json()
    assert out["success"] is True and set(out) == {"success", "job_description", "jd_markdown", "prompt_version", "model"}
    assert out["job_description"]["job_title"] == "Backend Engineer"  # user's title, not the model's
    assert out["jd_markdown"].startswith("# Backend Engineer\n\n## About the Role")
    assert out["jd_markdown"] == render_markdown(JDContent.model_validate(out["job_description"]))
    assert out["prompt_version"] and out["model"] == "fake:1@abc123"
    assert fake_llm.options[-1] == {"temperature": 0, "seed": 0}
    assert "Team of 6" in fake_llm.calls[-1][1] and "criteria" not in out


def test_generate_requires_title(client):
    assert client.post("/api/jd/generate", json={"title": ""}).status_code == 422


# ---------- retry: only for invalid output, at most once ----------
class _ScriptedLLM(LLM):
    def __init__(self, replies):
        super().__init__(Settings())
        self.replies, self.calls = list(replies), []

    async def _chat(self, messages, schema, options):
        self.calls.append(options)
        r = self.replies.pop(0)
        if isinstance(r, Exception):
            raise r
        return r


def _run(llm):
    return asyncio.run(llm.generate("sys", "prompt", JDContent, task="t", temperature=0, seed=0))


def test_retries_once_after_invalid_output():
    llm = _ScriptedLLM([json.dumps({**GOOD, "extra": 1}), json.dumps(GOOD)])
    assert _run(llm).job_title == "Data Scientist"
    assert llm.calls == [{"temperature": 0, "seed": 0}] * 2


def test_gives_up_after_second_invalid_output():
    llm = _ScriptedLLM(["not json", json.dumps({**GOOD, "must_have": []}), json.dumps(GOOD)])
    with pytest.raises(LLMError, match="invalid output twice"):
        _run(llm)
    assert len(llm.calls) == 2


def test_no_retry_on_connection_error():
    llm = _ScriptedLLM([ConnectionError("down"), json.dumps(GOOD)])
    with pytest.raises(LLMError, match="Could not reach"):
        _run(llm)
    assert len(llm.calls) == 1


# ---------- DOCX ----------
def _paras(data: bytes):
    return [(p.style.name, p.text, p) for p in Document(io.BytesIO(data)).paragraphs]


def test_docx_follows_the_markdown():
    md = SPEC_MARKDOWN.replace("Role overview for the analytics team.", "Role **overview**\nsecond line.") + "\n### Notes\n\n1. First\n2. Second\n\n" + EMPTY_SECTION + "\n"
    paras = _paras(markdown_to_docx(md))
    assert paras[0][:2] == ("Title", "Data Scientist")
    assert [t for s, t, _ in paras if s == "Heading 1"] == [
        "About the Role", "Key Responsibilities", "Must-have Requirements", "Nice-to-have Requirements", "What We Offer"]
    assert ("Heading 2", "Notes") in [(s, t) for s, t, _ in paras]
    assert [t for s, t, _ in paras if s == "List Bullet"][:3] == GOOD["responsibilities"]
    assert [t for s, t, _ in paras if s == "List Number"] == ["First", "Second"]
    about = next(p for s, t, p in paras if t.startswith("Role"))
    assert about.text == "Role overview\nsecond line." and any(r.bold and r.text == "overview" for r in about.runs)
    placeholder = next(p for s, t, p in paras if "hiring team" in t)
    assert placeholder.runs[0].italic and placeholder.text == "To be confirmed by the hiring team."
    assert all(p.paragraph_format.keep_with_next for s, _, p in paras if s.startswith("Heading"))


def test_docx_adds_title_when_markdown_has_none():
    paras = _paras(markdown_to_docx("Just a paragraph with snake_case_words.", title="Analyst"))
    assert paras[0][:2] == ("Title", "Analyst") and paras[1][1] == "Just a paragraph with snake_case_words."


def test_docx_endpoint(client):
    r = client.post("/api/jd/docx", json={"markdown": SPEC_MARKDOWN, "title": "Data Scientist / ML"})
    assert r.status_code == 200 and 'filename="Data_Scientist_ML.docx"' in r.headers["content-disposition"]
    assert _paras(r.content)[0][1] == "Data Scientist"
    assert client.post("/api/jd/docx", json={"markdown": ""}).status_code == 422


def test_docx_matches_the_preview_look():
    doc = Document(io.BytesIO(markdown_to_docx(SPEC_MARKDOWN + "\n## Notes\n\n" + EMPTY_SECTION + "\n")))
    st = doc.styles
    assert st["Title"].font.bold and st["Title"].font.size.pt == 22
    assert st["Heading 1"].font.bold and st["Heading 1"].font.color.rgb == st["Title"].font.color.rgb
    for name in ("Normal", "Title", "Heading 1", "Heading 2"):
        assert st[name].font.name == "Calibri"
        assert st[name].element.rPr.find(qn("w:rFonts")).get(qn("w:asciiTheme")) is None  # no theme font override
    assert st["Heading 1"].element.pPr.find(qn("w:pBdr")) is not None  # rule under section headings
    assert st["Title"].element.pPr.find(qn("w:pBdr")) is None
    placeholder = next(p for p in doc.paragraphs if "hiring team" in p.text).runs[0]
    assert placeholder.italic and str(placeholder.font.color.rgb) == "64748B"
