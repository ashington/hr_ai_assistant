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
    CandidateReasoning, JDContent, Question, Reason, ScreenOut,
)


def _words(s: str) -> set[str]:
    return {w for w in re.findall(r"[a-z0-9+#]+", s.lower()) if len(w) > 2}


class KeywordLLM:
    async def health(self):
        return {"ollama_up": True, "model_available": True}

    async def model_id(self):
        return "keyword-fake"

    async def generate(self, system, prompt, schema, *, task="llm", temperature=None, seed=None):
        await asyncio.sleep(0.4)
        if schema is JDContent:  # deterministic: same inputs, same JD
            field = lambda name: (re.search(rf"^{name}: (.*)$", prompt, re.M) or [None, ""])[1].strip()
            title = field("Job title")
            skills = [s.strip() for s in field("Key skills").split(",") if s.strip() and s.strip() != "not specified"]
            return JDContent(
                job_title=title,
                about_the_role=f"(Demo, fake model) As our {title} you will help the team deliver results. Location: {field('Location')}.",
                responsibilities=[f"Deliver work as a {title}", "Collaborate with the team", "Share progress with stakeholders"],
                must_have=[f"Experience with {s}" for s in skills] or ["Relevant experience for the role"],
                nice_to_have=["Mentoring others"], what_we_offer=[],
            )
        if schema is CriteriaOut:
            lines = [l.strip("-• ").strip() for l in prompt.splitlines() if l.strip().startswith(("-", "•"))]
            crit = [Criterion(name=l[:40], type="must" if i < 3 else "nice", weight=30 if i < 3 else 10) for i, l in enumerate(lines[:7])]
            filler = ["Relevant experience", "Communication", "Teamwork", "Problem solving", "Ownership"]
            names = {c.name for c in crit}
            crit += [Criterion(name=n, type="nice", weight=10) for n in filler if n not in names][: max(0, 5 - len(crit))]
            return CriteriaOut(criteria=crit)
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
            return ScreenOut(
                profile=CandidateProfile(name=first[:60], email=(re.findall(r"[\w.]+@[\w.]+", resume) or [None])[0], skills=sorted(rw)[:8]),
                criterion_scores=scores, strengths=["(demo) keyword overlap"], gaps=["(demo) not real analysis"], red_flags=[],
                summary="Demo result from the keyword-based fake model.",
            )
        if schema is CompareOut:
            # Demo: one reason per criterion from the scores the prompt carries (fit if >= 7, not fit if <= 4).
            out = []
            for block in re.split(r'(?="candidate": "C\d+")', prompt)[1:]:
                lab = re.match(r'"candidate": "(C\d+)"', block).group(1)
                crit = re.findall(r'"criterion": "([^"]+)",\s*"type": "\w+",\s*"score": (\d+)', block)
                out.append(CandidateReasoning(
                    candidate=lab,
                    fit_reasons=[Reason(criterion=c, text=f"(demo) solid {c} in resume") for c, sc in crit if int(sc) >= 7],
                    unfit_reasons=[Reason(criterion=c, text=f"(demo) little evidence of {c}") for c, sc in crit if int(sc) <= 4],
                ))
            return CompareOut(candidates=out)
        if schema is InterviewOut:
            n = int(re.search(r"exactly (\d+)", system).group(1))
            names = re.findall(r"^- (.+?) \((?:must|nice), weight", prompt, re.M) or [None]
            return InterviewOut(questions=[Question(question=f"Demo question {i + 1}?", category="Demo", criterion=names[i % len(names)],
                                                    expected_answer="Key points…", what_good_looks_like="Specific examples",
                                                    red_flags=["Vague answer"]) for i in range(n)])
        raise AssertionError(schema)


main_module.LLM = lambda _settings: KeywordLLM()  # swap the real model for the fake one
app = main_module.create_app()


if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=8000)
