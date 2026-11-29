"""Runs the real app with a keyword-based fake model, for UI work without Ollama.

    cd backend && python -m tests.fake_server     # then open http://localhost:8000

Scores are crude keyword matches, NOT real AI output.
"""
import asyncio
import re

import uvicorn

import app.main as main_module
from app.schemas import (
    CandidateProfile, CompareOut, CriteriaOut, Criterion, CriterionScore, InterviewOut,
    JDGenerateOut, Question, RankRationale, ScreenOut,
)


def _words(s: str) -> set[str]:
    return {w for w in re.findall(r"[a-z0-9+#]+", s.lower()) if len(w) > 2}


class KeywordLLM:
    async def health(self):
        return {"ollama_up": True, "model_available": True}

    async def generate(self, system, prompt, schema, *, task="llm"):
        await asyncio.sleep(0.4)
        if schema in (CriteriaOut, JDGenerateOut):
            lines = [l.strip("-• ").strip() for l in prompt.splitlines() if l.strip().startswith(("-", "•"))]
            crit = [Criterion(name=l[:40], type="must" if i < 3 else "nice", weight=30 if i < 3 else 10) for i, l in enumerate(lines[:7])]
            filler = ["Relevant experience", "Communication", "Teamwork", "Problem solving", "Ownership"]
            names = {c.name for c in crit}
            crit += [Criterion(name=n, type="nice", weight=10) for n in filler if n not in names][: max(0, 5 - len(crit))]
            if schema is CriteriaOut:
                return CriteriaOut(criteria=crit)
            return JDGenerateOut(jd_markdown="## About the role\nDemo JD (fake model).\n\n## Key responsibilities\n- Do great work", criteria=crit)
        if schema is ScreenOut:
            resume = prompt.split("<resume>")[-1]
            first = next((l.strip() for l in resume.splitlines() if l.strip()), "Unknown")
            crit_lines = re.findall(r"^- (.+?) \((must|nice), weight", prompt, re.M)
            rw = _words(resume)
            scores = []
            for name, _ in crit_lines:
                cw = _words(name)
                hit = len(cw & rw) / max(1, len(cw))
                scores.append(CriterionScore(criterion=name, score=round(hit * 10), evidence=f"Keywords found: {', '.join(sorted(cw & rw)) or 'none'}"))
            avg = sum(s.score for s in scores) / max(1, len(scores))
            rec = "Strong fit" if avg >= 7 else "Possible fit" if avg >= 4 else "Not a fit"
            return ScreenOut(
                profile=CandidateProfile(name=first[:60], email=(re.findall(r"[\w.]+@[\w.]+", resume) or [None])[0], skills=sorted(rw)[:8]),
                criterion_scores=scores, strengths=["(demo) keyword overlap"], gaps=["(demo) not real analysis"], red_flags=[],
                summary="Demo result from the keyword-based fake model.", recommendation=rec,
            )
        if schema is CompareOut:
            ids = re.findall(r'"candidate_id": "([^"]+)"', prompt)
            return CompareOut(rationales=[RankRationale(candidate_id=i, rationale="(demo) ranked by keyword score") for i in ids], summary="Demo comparison.")
        if schema is InterviewOut:
            n = int(re.search(r"exactly (\d+)", system).group(1))
            return InterviewOut(questions=[Question(question=f"Demo question {i + 1}?", category="Demo", expected_answer="Key points…",
                                                    what_good_looks_like="Specific examples", red_flags=["Vague answer"]) for i in range(n)])
        raise AssertionError(schema)


main_module.LLM = lambda _settings: KeywordLLM()  # swap the real model for the fake one
app = main_module.create_app()


if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=8000)
