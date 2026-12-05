"""Deterministic scoring: everything numeric is done here, never by the LLM."""
from .schemas import Criterion, CriterionScore, Question, Recommendation, ScreenOut, ScreenResult

MUST_HAVE_GAP_SCORE = 3  # a must-have scored at or below this is a gap
STRONG_FIT_MIN_PCT = 80.0  # defaults; the API passes the configured values
POSSIBLE_FIT_MIN_PCT = 60.0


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


def fit_label(pct: float, strong_min: float = STRONG_FIT_MIN_PCT, possible_min: float = POSSIBLE_FIT_MIN_PCT) -> Recommendation:
    """Initial label from match % alone (thresholds are inclusive lower bounds)."""
    if pct >= strong_min:
        return "Strong fit"
    if pct >= possible_min:
        return "Possible fit"
    return "Not a fit"


def build_result(
    out: ScreenOut,
    criteria: list[Criterion],
    candidate_id: str,
    filename: str,
    strong_min: float = STRONG_FIT_MIN_PCT,
    possible_min: float = POSSIBLE_FIT_MIN_PCT,
) -> ScreenResult:
    criteria = normalize_weights(criteria)
    scores = align_scores(criteria, out.criterion_scores)
    pct = match_pct(scores)
    gaps = [s.criterion for s in scores if s.type == "must" and s.score <= MUST_HAVE_GAP_SCORE]
    rec = fit_label(pct, strong_min, possible_min)
    reason = f"Match {pct:g}%: {_band(rec, strong_min, possible_min)} → {rec}."
    capped = bool(gaps) and rec == "Strong fit"
    if capped:
        rec = "Possible fit"
        reason += (f" Lowered to Possible fit: must-have gap{'s' if len(gaps) > 1 else ''} "
                   f"(score ≤ {MUST_HAVE_GAP_SCORE}) in {', '.join(gaps)}.")
    return ScreenResult(
        **out.model_dump(exclude={"criterion_scores"}),
        criterion_scores=scores,
        recommendation=rec,
        candidate_id=candidate_id,
        filename=filename,
        match_pct=pct,
        must_have_gaps=gaps,
        recommendation_capped=capped,
        recommendation_reason=reason,
    )


def _band(rec: Recommendation, strong_min: float, possible_min: float) -> str:
    if rec == "Strong fit":
        return f"≥ {strong_min:g}%"
    if rec == "Possible fit":
        return f"{possible_min:g}–{strong_min:g}%"
    return f"< {possible_min:g}%"


def rank_results(results: list[ScreenResult]) -> list[ScreenResult]:
    """Highest match first; ties broken by fewer must-have gaps, then name."""
    return sorted(results, key=lambda r: (-r.match_pct, len(r.must_have_gaps), r.profile.name.lower()))


def map_questions(questions: list[Question], criteria: list[Criterion]) -> list[Question]:
    """Snap each question's criterion to the exact JD criterion name (case/space-insensitive).
    A name that matches no criterion becomes None, so the UI flags it instead of guessing a weight."""
    names = {_key(c.name): c.name for c in criteria}
    return [q.model_copy(update={"criterion": names.get(_key(q.criterion or ""))}) for q in questions]
