"""A fake LLM that returns canned, schema-valid answers (no Ollama needed)."""
import re

from app.schemas import (
    CandidateProfile, CompareOut, CriteriaOut, Criterion, CriterionScore, InterviewOut,
    CandidateReasoning, JDContent, Question, Reason, ScreenOut,
)

CRITERIA = [
    Criterion(name="Python backend development", type="must", weight=40),
    Criterion(name="PostgreSQL", type="must", weight=30),
    Criterion(name="Kubernetes", type="nice", weight=30),
]
# What the model returns for a JD: 5-10 criteria, as the LLM schema requires.
JD_CRITERIA = CRITERIA + [
    Criterion(name="AWS", type="nice", weight=10),
    Criterion(name="Mentoring", type="nice", weight=10),
]


class FakeLLM:
    def __init__(self, scores: dict[str, int] | None = None):
        self.scores = scores or {"Python backend development": 9, "PostgreSQL": 8, "Kubernetes": 5}
        self.calls: list[tuple[str, str]] = []
        self.options: list[dict] = []  # temperature/seed passed with each call
        self.jd: JDContent | None = None  # what a JD call returns (None = the default below)
        self.compare: CompareOut | Exception | None = None  # what a compare call returns (None = one valid entry per label)

    async def health(self):
        return {"ollama_up": True, "model_available": True}

    async def model_id(self):
        return "fake:1@abc123"

    async def generate(self, system, prompt, schema, *, task="llm", temperature=None, seed=None):
        self.calls.append((task, prompt))
        self.options.append({"temperature": temperature, "seed": seed})
        if schema is CriteriaOut:
            return CriteriaOut(criteria=JD_CRITERIA)
        if schema is JDContent:
            return self.jd or JDContent(
                job_title="Backend Engineer (model's version)", about_the_role="Build and run our core APIs for millions of users.",
                responsibilities=["Design APIs", "Own services in production", "Review code"],
                must_have=["Strong Python"], nice_to_have=[], what_we_offer=[],
            )
        if schema is ScreenOut:
            name = "Test Candidate"
            for line in prompt.splitlines():
                if line.startswith("NAME:"):
                    name = line[5:].strip()
            return ScreenOut(
                profile=CandidateProfile(name=name, skills=["Python"], total_experience_years=6),
                criterion_scores=[CriterionScore(criterion=k, score=v, evidence="quote") for k, v in self.scores.items()],
                strengths=["Strong Python"], gaps=["No K8s"], red_flags=[], summary="Good.",
            )
        if schema is CompareOut:
            if isinstance(self.compare, Exception):
                raise self.compare
            labels = re.findall(r'"candidate": "(C\d+)"', prompt)
            return self.compare or CompareOut(candidates=[
                CandidateReasoning(candidate=l, fit_reasons=[Reason(criterion="Python backend development", text=f"Python evidence for label {l[1:]}")],
                                   unfit_reasons=[])
                for l in labels
            ])
        if schema is InterviewOut:
            # cycles through: exact name, different case, unknown name, none
            crit = ["PostgreSQL", "python BACKEND development", "Rust", None]
            return InterviewOut(questions=[
                Question(question=f"Q{i}?", category="Tech", criterion=crit[i % 4], expected_answer="A", what_good_looks_like="G", red_flags=["R"])
                for i in range(25)
            ])
        raise AssertionError(schema)
