"""Pydantic models.

`*Out` models are what the LLM must return (their JSON schema is sent to Ollama).
The others are API request/response models.
"""
from typing import Annotated, Literal

from pydantic import BaseModel, Field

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


class JDGenerateOut(BaseModel):
    jd_markdown: str
    criteria: LLMCriteria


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
class RankRationale(BaseModel):
    candidate_id: str
    rationale: str


class CompareOut(BaseModel):
    rationales: list[RankRationale]
    summary: str


class CompareRequest(BaseModel):
    jd_text: str = Field(min_length=50, max_length=40000)
    results: list[ScreenResult] = Field(min_length=2, max_length=25)


class RankedCandidate(BaseModel):
    candidate_id: str
    name: str
    rank: int
    match_pct: float
    recommendation: Recommendation
    rationale: str


class CompareResponse(BaseModel):
    ranking: list[RankedCandidate]
    summary: str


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
