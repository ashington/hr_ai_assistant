"""A fake LLM that returns canned, schema-valid answers (no Ollama needed)."""
from app.schemas import (
    CandidateProfile, CompareOut, CriteriaOut, Criterion, CriterionScore, InterviewOut,
    JDGenerateOut, Question, RankRationale, ScreenOut,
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

    async def health(self):
        return {"ollama_up": True, "model_available": True}

    async def generate(self, system, prompt, schema, *, task="llm"):
        self.calls.append((task, prompt))
        if schema is CriteriaOut:
            return CriteriaOut(criteria=JD_CRITERIA)
        if schema is JDGenerateOut:
            return JDGenerateOut(jd_markdown="## About the role\nGreat job.", criteria=JD_CRITERIA)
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
            ids = [l.split('"')[3] for l in prompt.splitlines() if '"candidate_id"' in l]
            return CompareOut(rationales=[RankRationale(candidate_id=i, rationale=f"why {i}") for i in ids], summary="Summary.")
        if schema is InterviewOut:
            # cycles through: exact name, different case, unknown name, none
            crit = ["PostgreSQL", "python BACKEND development", "Rust", None]
            return InterviewOut(questions=[
                Question(question=f"Q{i}?", category="Tech", criterion=crit[i % 4], expected_answer="A", what_good_looks_like="G", red_flags=["R"])
                for i in range(25)
            ])
        raise AssertionError(schema)
