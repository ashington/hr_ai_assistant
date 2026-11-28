"""Deterministic scoring: everything numeric is done here, never by the LLM."""
from .schemas import Criterion, CriterionScore, ScreenOut, ScreenResult

MUST_HAVE_GAP_SCORE = 3  # a must-have scored at or below this is a gap


def _key(name: str) -> str:
    return " ".join(name.lower().split())


def normalize_weights(criteria: list[Criterion]) -> list[Criterion]:
    """Scale weights so they sum to 100 (equal weights if all are zero).

    Duplicate names are merged (first one wins) and empty names dropped.
    """
    seen: set[str] = set()
    unique: list[Criterion] = []
    for c in criteria:
        k = _key(c.name)
        if k and k not in seen:
            seen.add(k)
            unique.append(c)
    if not unique:
        return []
    total = sum(c.weight for c in unique)
    if total <= 0:
        share = 100 / len(unique)
        return [c.model_copy(update={"weight": round(share, 2)}) for c in unique]
    return [c.model_copy(update={"weight": round(c.weight * 100 / total, 2)}) for c in unique]


def align_scores(criteria: list[Criterion], scores: list[CriterionScore]) -> list[CriterionScore]:
    """One score per criterion, in criteria order. Type and weight come from the
    criteria (not the LLM); criteria the LLM skipped get 0."""
    by_name = {_key(s.criterion): s for s in scores}
    aligned = []
    for c in criteria:
        s = by_name.get(_key(c.name))
        aligned.append(
            CriterionScore(
                criterion=c.name,
                type=c.type,
                weight=c.weight,
                score=s.score if s else 0,
                evidence=s.evidence if s else "Not assessed by the model.",
            )
        )
    return aligned


def match_pct(scores: list[CriterionScore]) -> float:
    total_weight = sum(s.weight for s in scores)
    if total_weight <= 0:
        return 0.0
    return round(sum(s.score / 10 * s.weight for s in scores) * 100 / total_weight, 1)


def build_result(
    out: ScreenOut, criteria: list[Criterion], candidate_id: str, filename: str
) -> ScreenResult:
    criteria = normalize_weights(criteria)
    scores = align_scores(criteria, out.criterion_scores)
    gaps = [s.criterion for s in scores if s.type == "must" and s.score <= MUST_HAVE_GAP_SCORE]
    rec = out.recommendation
    capped = bool(gaps) and rec == "Strong fit"
    if capped:
        rec = "Possible fit"
    return ScreenResult(
        **out.model_dump(exclude={"criterion_scores", "recommendation"}),
        criterion_scores=scores,
        recommendation=rec,
        candidate_id=candidate_id,
        filename=filename,
        match_pct=match_pct(scores),
        must_have_gaps=gaps,
        recommendation_capped=capped,
    )


def rank_results(results: list[ScreenResult]) -> list[ScreenResult]:
    """Highest match first; ties broken by fewer must-have gaps, then name."""
    return sorted(results, key=lambda r: (-r.match_pct, len(r.must_have_gaps), r.profile.name.lower()))
