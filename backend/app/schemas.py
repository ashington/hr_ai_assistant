"""Pydantic models.

`*Out` models are what the LLM must return (their JSON schema is sent to Ollama).
The others are API request/response models.
"""
import re
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

CriterionType = Literal["must", "nice"]
Recommendation = Literal["Strong fit", "Possible fit", "Not a fit"]
Round = Literal["R1", "R2", "R3"]


# ---------- Criteria ----------
class Criterion(BaseModel):
    name: str
    type: CriterionType
    weight: float = Field(ge=0)


# What the model must return when it writes criteria (README: "The JD becomes 5-10 criteria").
# Out-of-range answers fail validation, which triggers LLM.generate's one retry.
# Criteria the user edits by hand are not bound by this (see ScreenRequest).
LLMCriteria = Annotated[list[Criterion], Field(min_length=5, max_length=10)]


class CriteriaOut(BaseModel):
    criteria: LLMCriteria


# ---------- Parsing ----------
class ParsedFile(BaseModel):
    filename: str
    text: str = ""
    char_count: int = 0
    error: str | None = None


# ---------- JD ----------
class JDGenerateRequest(BaseModel):
    title: str = Field(min_length=2, max_length=120)
    level: str = ""
    location: str = ""
    employment_type: str = ""
    key_skills: list[str] = []
    notes: str = Field(default="", max_length=4000)


# Leading list/heading markers the model sometimes adds despite the prompt ("- ", "1. ", "## ").
_MARKUP = re.compile(r"^\s*(?:#{1,6}\s*|[-*\u2022+]\s+|\d+[.)]\s+)")
JDItem = Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=400)]


def _plain(text: str) -> str:
    return " ".join(_MARKUP.sub("", text).split())


class JDContent(BaseModel):
    """What the model must return for a job description. Strict: every field required,
    no extra keys, no type coercion, no empty strings. Python (jd.render_markdown) does all
    formatting, so items are plain text; stray markers are stripped, and an item left empty
    fails validation, which triggers LLM.generate's one retry."""

    model_config = ConfigDict(extra="forbid", strict=True)

    job_title: JDItem
    about_the_role: Annotated[str, StringConstraints(strip_whitespace=True, min_length=20, max_length=3000)]
    responsibilities: list[JDItem] = Field(min_length=3, max_length=12)
    must_have: list[JDItem] = Field(min_length=1, max_length=12)
    # May be empty: the model must not invent nice-to-haves or benefits it wasn't given.
    nice_to_have: list[JDItem] = Field(max_length=10)
    what_we_offer: list[JDItem] = Field(max_length=10)

    @field_validator("job_title")
    @classmethod
    def _title(cls, v: str) -> str:
        return _nonempty(_plain(v))

    @field_validator("about_the_role")
    @classmethod
    def _about(cls, v: str) -> str:
        paragraphs = [_plain(p) for p in re.split(r"\n\s*\n", v)]
        return _nonempty("\n\n".join(p for p in paragraphs if p))

    @field_validator("responsibilities", "must_have", "nice_to_have", "what_we_offer")
    @classmethod
    def _items(cls, v: list[str]) -> list[str]:
        return [_nonempty(_plain(i)) for i in v]


def _nonempty(v: str) -> str:
    if not v:
        raise ValueError("must contain text, not only formatting")
    return v


class JDGenerateResponse(BaseModel):
    success: bool = True
    job_description: JDContent
    jd_markdown: str  # canonical text: preview, copy, PDF and DOCX all use this
    prompt_version: str
    model: str  # model name and digest, so a changed model is visible


class JDDocxRequest(BaseModel):
    markdown: str = Field(min_length=1, max_length=60000)
    title: str = Field(default="", max_length=120)


class JDAnalyzeRequest(BaseModel):
    jd_text: str = Field(min_length=50, max_length=40000)


# ---------- Screening ----------
class CandidateProfile(BaseModel):
    name: str
    email: str | None = None
    phone: str | None = None
    location: str | None = None
    total_experience_years: float | None = None
    current_title: str | None = None
    skills: list[str] = []
    education: list[str] = []
    certifications: list[str] = []


class CriterionScore(BaseModel):
    criterion: str
    type: CriterionType = "nice"
    weight: float = 0
    score: int = Field(ge=0, le=10)
    evidence: str = Field(min_length=1)  # every score needs a quote (or "No evidence in resume")


class ScreenOut(BaseModel):
    profile: CandidateProfile
    criterion_scores: list[CriterionScore]
    strengths: list[str]
    gaps: list[str]
    red_flags: list[str]
    summary: str


class ScreenRequest(BaseModel):
    jd_text: str = Field(min_length=50, max_length=40000)
    criteria: list[Criterion] = Field(min_length=1, max_length=25)
    resume_text: str = Field(min_length=50, max_length=60000)
    candidate_id: str
    filename: str = ""


class ScreenResult(ScreenOut):
    candidate_id: str
    filename: str = ""
    match_pct: float
    recommendation: Recommendation  # derived in Python from match_pct, never by the model
    must_have_gaps: list[str] = []
    recommendation_capped: bool = False
    recommendation_reason: str = ""  # how the label was reached, for audit


# ---------- Compare ----------
# The model sees candidates only as neutral labels (C1, C2, ... in rank order): never names or
# internal ids. It returns short reasons, each tied to a JD criterion; compare.py checks every
# reason against that criterion's score, orders and de-duplicates them, and names come from records.
ReasonText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=160)]


class Reason(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    criterion: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
    text: ReasonText


class CandidateReasoning(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    candidate: Annotated[str, StringConstraints(pattern=r"^C[0-9]{1,2}$")]
    fit_reasons: list[Reason] = Field(max_length=8)
    unfit_reasons: list[Reason] = Field(max_length=8)


class CompareOut(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    candidates: list[CandidateReasoning] = Field(min_length=1, max_length=25)


class CompareRequest(BaseModel):
    jd_text: str = Field(min_length=50, max_length=40000)
    results: list[ScreenResult] = Field(min_length=2, max_length=25)

    @field_validator("results")
    @classmethod
    def _unique_ids(cls, v: list[ScreenResult]) -> list[ScreenResult]:
        if len({r.candidate_id for r in v}) != len(v):
            raise ValueError("each candidate can be compared only once")
        return v


class RankedCandidate(BaseModel):
    candidate_id: str  # for the app to find the record; never shown to users
    name: str  # display name, made unique when two candidates share a name
    rank: int
    match_pct: float
    recommendation: Recommendation
    # Short, evidence-based reasons in priority order (must-haves first). No ranks, scores,
    # verdicts or comparisons: those have their own columns.
    fit_reasons: list[str]
    unfit_reasons: list[str]
    reasons_source: Literal["ai", "screening"]  # screening = built from criterion scores (AI reasons missing or invalid)


class CompareResponse(BaseModel):
    ranking: list[RankedCandidate]
    summary: str
    notice: str | None = None  # set when AI explanations were unavailable


# ---------- Interview ----------
class Question(BaseModel):
    question: str
    category: str
    # Exact name of the JD criterion this question assesses; None if it maps to none.
    # The API drops names that don't match the request's criteria, so None means "unmapped".
    criterion: str | None = None
    expected_answer: str
    what_good_looks_like: str
    red_flags: list[str]


class InterviewOut(BaseModel):
    questions: list[Question]


class InterviewRequest(BaseModel):
    jd_text: str = Field(min_length=50, max_length=40000)
    round: Round
    count: int = Field(default=10, ge=1, le=20)
    criteria: list[Criterion] = Field(default=[], max_length=25)  # questions are mapped to these


class InterviewResponse(BaseModel):
    round: Round
    questions: list[Question]


# ---------- Excel export ----------
# Interview scores are calculated in the browser (frontend/src/interviewScore.ts) and sent
# here as shown on screen, so the report always matches the app.
Score = Annotated[int, Field(ge=1, le=5)]
Decision = Literal["Proceed", "Reject"]


class QuestionGrade(BaseModel):
    question: str
    criterion: str | None = None  # None = not mapped to a JD criterion (not counted)
    score: Score | None = None
    comment: str = ""


class CriterionAverage(BaseModel):
    criterion: str
    weight: float
    rated: int = Field(ge=1)  # number of rated questions behind the average
    average: float = Field(ge=1, le=5)


class RoundGrade(BaseModel):
    weighted_score: float | None = Field(default=None, ge=1, le=5)  # None = not yet rated
    complete: bool = False  # every question rated; otherwise the score is provisional
    decision: Decision | None = None
    comments: str = ""
    questions: list[QuestionGrade] = []
    criteria: list[CriterionAverage] = []


class ExportCandidate(BaseModel):
    candidate_id: str
    filename: str = ""
    rank: int | None = None
    status: str = ""
    result: ScreenResult | None = None
    rounds: dict[Round, RoundGrade] = {}


class ExportRequest(BaseModel):
    job_title: str = ""
    candidates: list[ExportCandidate] = Field(min_length=1, max_length=50)
