"""Compare & rank: deterministic identity handling and fit / not-fit reasons.

Ranking, scores and verdicts come from screening (scoring.rank_results). The model only supplies
short reasons, and only for neutral labels (C1, C2, ... in rank order); it never sees names or
internal ids. Every reason must name a JD criterion and agree with that criterion's score, so a
strength can't be claimed for a 2/10 criterion. Reasons are ordered must-haves first, de-duplicated,
and topped up from screening evidence, so every missing must-have is always listed.
"""
import json
import re
from collections import Counter

from .schemas import CandidateReasoning, CompareOut, CriterionScore, RankedCandidate, Reason, ScreenResult

_LABEL_IN_TEXT = re.compile(r"\bC[0-9]{1,2}\b", re.IGNORECASE)
# Ranking talk, verdicts and comparisons belong in their own columns, never in a reason.
_COMMENTARY = re.compile(
    r"\b(rank(s|ed|ing)?|top candidate|other candidates?|the others|compared (to|with)|"
    r"strong fit|possible fit|not a fit|match (score|percentage))\b|#\d", re.IGNORECASE)
_NO_EVIDENCE = re.compile(r"\bno evidence\b|not assessed", re.IGNORECASE)
FIT_MIN_SCORE = 5    # a fit reason needs at least partial evidence (5/10)
UNFIT_MAX_SCORE = 6  # a not-fit reason can't be about a solid (7+) criterion
DATA_FIT_SCORE = 7   # screening-based fit reasons: solid evidence only
DATA_UNFIT_SCORE = 4  # screening-based not-fit reasons: weak or no evidence


def label(rank: int) -> str:
    return f"C{rank}"


def display_names(ranked: list[ScreenResult]) -> dict[str, str]:
    """candidate_id -> the name to show. Duplicate names get the file name added (or the rank if
    the file names match too), so "Ann Lee" twice is never ambiguous in the summary."""
    counts = Counter(r.profile.name.strip().lower() for r in ranked)
    out = {}
    for rank, r in enumerate(ranked, 1):
        name = r.profile.name.strip() or "Unnamed candidate"
        if counts[name.lower()] > 1:
            same = [x for x in ranked if x.profile.name.strip().lower() == name.lower()]
            files = [x.filename for x in same]
            name = f"{name} ({r.filename})" if r.filename and files.count(r.filename) == 1 else f"{name} (#{rank})"
        out[r.candidate_id] = name
    return out


def _redact(text: str, name: str) -> str:
    """Remove the candidate's own name from screening text sent to the model."""
    full = name.strip()
    first = full.split(" ")[0] if " " in full else ""
    for n in (full, first):  # full name before first name, so "Ann Lee" doesn't leave "Lee" behind
        if len(n) >= 3:
            text = re.sub(rf"\b{re.escape(n)}\b", "the candidate", text)
    return text


def brief(ranked: list[ScreenResult]) -> str:
    """What the model sees: labels and evidence, no names, ids or file names."""
    def clean(t: str, r: ScreenResult) -> str:
        return _redact(t, r.profile.name)

    return json.dumps([
        {
            "candidate": label(rank),
            "rank": rank,
            "match_pct": r.match_pct,
            "verdict": r.recommendation,
            "experience_years": r.profile.total_experience_years,
            "missing_must_haves": r.must_have_gaps,
            "strengths": [clean(s, r) for s in r.strengths],
            "gaps": [clean(g, r) for g in r.gaps],
            "criteria": [
                {"criterion": s.criterion, "type": s.type, "score": s.score, "evidence": clean(s.evidence, r)[:240]}
                for s in r.criterion_scores
            ],
        }
        for rank, r in enumerate(ranked, 1)
    ], indent=1)


def _mentions_someone(text: str, ranked: list[ScreenResult]) -> bool:
    """True if the text names, labels or ids any candidate: such text is never shown."""
    if _LABEL_IN_TEXT.search(text):
        return True
    low = text.lower()
    for r in ranked:
        if r.candidate_id and re.search(rf"\b{re.escape(r.candidate_id.lower())}\b", low):
            return True
        name = r.profile.name.strip().lower()
        if len(name) >= 3 and re.search(rf"\b{re.escape(name)}\b", low):
            return True
    return False


def _key(name: str) -> str:
    return " ".join(name.lower().split())


def _order(r: ScreenResult):
    """Priority of a criterion: must-haves first, then higher weight, then JD order."""
    pos = {_key(s.criterion): i for i, s in enumerate(r.criterion_scores)}
    by = {_key(s.criterion): s for s in r.criterion_scores}
    return lambda crit: (by[crit].type != "must", -by[crit].weight, pos[crit])


def _short(text: str, limit: int = 110) -> str:
    text = " ".join(text.split()).strip(" \"'.")
    return text if len(text) <= limit else text[: limit - 1].rstrip() + "…"


def _data_fit(s: CriterionScore) -> str:
    return f"{s.criterion}: {_short(s.evidence)}"


def _data_unfit(s: CriterionScore) -> str:
    if _NO_EVIDENCE.search(s.evidence):
        return f"No evidence of {s.criterion} in resume"  # missing evidence, not a confirmed lack
    return f"Weak evidence of {s.criterion}: {_short(s.evidence)}"


def _clean(reasons: list[Reason], r: ScreenResult, ranked: list[ScreenResult], fit: bool) -> list[tuple[str, str]]:
    """(criterion key, text) for the model's reasons that are safe and consistent with the scores."""
    by = {_key(s.criterion): s for s in r.criterion_scores}
    out, seen_crit, seen_text = [], set(), set()
    for x in reasons:
        k, text = _key(x.criterion), " ".join(x.text.split()).rstrip(".")
        s = by.get(k)
        if s is None or k in seen_crit or text.lower() in seen_text:
            continue  # unknown criterion, or overlaps a reason already kept
        if (fit and s.score < FIT_MIN_SCORE) or (not fit and s.score > UNFIT_MAX_SCORE):
            continue  # contradicts the evidence-based score
        if _mentions_someone(text, ranked) or _COMMENTARY.search(text):
            continue
        out.append((k, text[:1].upper() + text[1:]))
        seen_crit.add(k)
        seen_text.add(text.lower())
    return out


def reasons_for(r: ScreenResult, ai: CandidateReasoning | None, ranked: list[ScreenResult]):
    """(fit_reasons, unfit_reasons, source) for one candidate, each list in priority order."""
    order = _order(r)
    data_fit = [(_key(s.criterion), _data_fit(s)) for s in r.criterion_scores if s.score >= DATA_FIT_SCORE]
    data_unfit = [(_key(s.criterion), _data_unfit(s)) for s in r.criterion_scores if s.score <= DATA_UNFIT_SCORE]
    ai_fit = _clean(ai.fit_reasons, r, ranked, fit=True) if ai else []
    ai_unfit = _clean(ai.unfit_reasons, r, ranked, fit=False) if ai else []
    fit = ai_fit or data_fit
    unfit = ai_unfit or data_unfit
    # Every missing must-have is always listed, even if the model left it out.
    covered = {k for k, _ in unfit}
    unfit += [(k, t) for k, t in data_unfit if k not in covered and k in {_key(g) for g in r.must_have_gaps}]
    fit.sort(key=lambda kt: order(kt[0]))
    unfit.sort(key=lambda kt: order(kt[0]))
    source = "ai" if ai_fit or ai_unfit else "screening"
    return [t for _, t in fit], [t for _, t in unfit], source


def ai_reasons(out: CompareOut | None, ranked: list[ScreenResult]) -> dict[str, CandidateReasoning]:
    """label -> the model's entry. Unknown labels are dropped, and a label given twice is dropped
    entirely: reasons are never guessed onto a candidate."""
    if out is None:
        return {}
    labels = {label(i) for i in range(1, len(ranked) + 1)}
    seen = Counter(c.candidate for c in out.candidates)
    return {c.candidate: c for c in out.candidates if c.candidate in labels and seen[c.candidate] == 1}


def build(ranked: list[ScreenResult], out: CompareOut | None):
    """The ranking rows and summary. Returns (rows, summary)."""
    names = display_names(ranked)
    ai = ai_reasons(out, ranked)
    rows = []
    for rank, r in enumerate(ranked, 1):
        fit, unfit, source = reasons_for(r, ai.get(label(rank)), ranked)
        rows.append(RankedCandidate(
            candidate_id=r.candidate_id, name=names[r.candidate_id], rank=rank, match_pct=r.match_pct,
            recommendation=r.recommendation, fit_reasons=fit, unfit_reasons=unfit, reasons_source=source,
        ))
    return rows, summary(ranked, names)


def summary(ranked: list[ScreenResult], names: dict[str, str]) -> str:
    top = ranked[0]
    parts = [f"{names[top.candidate_id]} ranks first with a {top.match_pct:g}% match ({top.recommendation})."]
    if len(ranked) > 1 and ranked[1].match_pct == top.match_pct:
        parts.append(f"{names[ranked[1].candidate_id]} has the same match % and is ranked second.")
    counts = Counter(r.recommendation for r in ranked)
    parts.append(f"Of {len(ranked)} compared: " + ", ".join(
        f"{counts[v]} {v}" for v in ("Strong fit", "Possible fit", "Not a fit") if counts[v]) + ".")
    shortlist = [names[r.candidate_id] for r in ranked if r.recommendation != "Not a fit"][:3]
    parts.append(f"Interview first: {', '.join(shortlist)}." if shortlist
                 else "No compared candidate is a Strong or Possible fit.")
    return " ".join(parts)
