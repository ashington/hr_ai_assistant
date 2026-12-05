"""Compare & rank: deterministic identity handling and explanation text.

Ranking, scores and verdicts come from screening (scoring.rank_results). The model only supplies
reasons, and only for neutral labels (C1, C2, ... in rank order); it never sees names or internal
ids. Every user-facing sentence is built here from templates, and names come from the candidate
records, so a name can never be wrong or swapped and an id can never be shown.
"""
import json
import re
from collections import Counter

from .schemas import CandidateReasoning, CompareOut, RankedCandidate, ScreenResult

_LABEL_IN_TEXT = re.compile(r"\bC[0-9]{1,2}\b", re.IGNORECASE)
FALLBACK_NOTE = "AI explanation unavailable; based on screening results."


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
        if r.candidate_id and r.candidate_id.lower() in low:
            return True
        name = r.profile.name.strip().lower()
        if len(name) >= 3 and re.search(rf"\b{re.escape(name)}\b", low):
            return True
    return False


def valid_reasons(out: CompareOut | None, ranked: list[ScreenResult]) -> dict[str, CandidateReasoning]:
    """label -> reasoning, keeping only entries that are safe to show for exactly that candidate.
    Unknown labels are dropped; a label given twice is dropped entirely (never guess which one);
    entries whose text mentions any candidate are dropped."""
    if out is None:
        return {}
    labels = {label(i) for i in range(1, len(ranked) + 1)}
    seen = Counter(c.candidate for c in out.candidates)
    keep = {}
    for c in out.candidates:
        if c.candidate not in labels or seen[c.candidate] > 1:
            continue
        texts = [*c.strengths, *c.gaps, c.trade_off]
        if any(_mentions_someone(t, ranked) for t in texts):
            continue
        keep[c.candidate] = c
    return keep


def _sentence(text: str) -> str:
    text = text.strip().rstrip(".;")
    return f"{text[:1].upper()}{text[1:]}." if text else ""


def _list(items: list[str]) -> str:
    return "; ".join(i.strip().rstrip(".;") for i in items if i.strip())


def _tie_note(rank: int, ranked: list[ScreenResult], names: dict[str, str]) -> str:
    if rank == 1:
        return ""
    r, above = ranked[rank - 1], ranked[rank - 2]
    if r.match_pct != above.match_pct:
        return ""
    why = "more missing must-haves" if len(r.must_have_gaps) > len(above.must_have_gaps) else "alphabetical order"
    return f" Tied on match with {names[above.candidate_id]}; placed below on {why}."


def build(ranked: list[ScreenResult], out: CompareOut | None, notice: str | None = None):
    """The ranking rows and summary, all text from templates. Returns (rows, summary)."""
    names = display_names(ranked)
    reasons = valid_reasons(out, ranked)
    n = len(ranked)
    rows = []
    for rank, r in enumerate(ranked, 1):
        name = names[r.candidate_id]
        head = f"{name} ranks #{rank} of {n} with a {r.match_pct:g}% match ({r.recommendation})."
        head += _tie_note(rank, ranked, names)
        missing = f" Missing must-haves: {_list(r.must_have_gaps)}." if r.must_have_gaps else ""
        reason = reasons.get(label(rank))
        if reason:
            strengths = f" Strengths: {_list(reason.strengths)}."
            gaps = f" Gaps: {_list(reason.gaps)}." if reason.gaps else ""
            text, source = f"{head}{strengths}{gaps}{missing} {_sentence(reason.trade_off)}", "ai"
        else:
            strengths = f" Strengths: {_list(r.strengths[:2])}." if r.strengths else ""
            gaps = f" Gaps: {_list(r.gaps[:2])}." if r.gaps else ""
            text, source = f"{head}{strengths}{gaps}{missing} ({FALLBACK_NOTE})", "fallback"
        rows.append(RankedCandidate(
            candidate_id=r.candidate_id, name=name, rank=rank, match_pct=r.match_pct,
            recommendation=r.recommendation, rationale=" ".join(text.split()), rationale_source=source,
        ))
    return rows, summary(ranked, names, out, reasons)


def summary(ranked: list[ScreenResult], names: dict[str, str], out: CompareOut | None, reasons: dict) -> str:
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
    if out and not _mentions_someone(out.key_trade_off, ranked):
        parts.append(f"Key trade-off: {_sentence(out.key_trade_off)}")
    return " ".join(parts)
