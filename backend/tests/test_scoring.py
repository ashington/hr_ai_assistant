from app.schemas import CandidateProfile, Criterion, CriterionScore, ScreenOut
from app.scoring import align_scores, build_result, match_pct, normalize_weights, rank_results


def C(name, type_="must", w=10):
    return Criterion(name=name, type=type_, weight=w)


def test_normalize_sums_to_100():
    out = normalize_weights([C("a", w=2), C("b", w=1), C("c", w=1)])
    assert [c.weight for c in out] == [50, 25, 25]


def test_normalize_zero_weights_become_equal():
    out = normalize_weights([C("a", w=0), C("b", w=0)])
    assert [c.weight for c in out] == [50, 50]


def test_normalize_keeps_weights_that_already_sum_to_100():
    # Inside Sales JD states 35/30/15/10/10; the app must keep them exactly.
    out = normalize_weights([C("a", w=35), C("b", w=30), C("c", w=15), C("d", w=10), C("e", w=10)])
    assert [c.weight for c in out] == [35, 30, 15, 10, 10]


def test_normalize_drops_duplicates_and_blanks():
    out = normalize_weights([C("Python", w=1), C("python ", w=5), C("  ", w=3)])
    assert [c.name for c in out] == ["Python"] and out[0].weight == 100


def test_align_uses_criteria_type_and_fills_missing():
    crit = normalize_weights([C("Python", "must", 1), C("K8s", "nice", 1)])
    llm = [CriterionScore(criterion="python", type="nice", score=8, evidence="x"), CriterionScore(criterion="Extra", score=9, evidence="y")]
    aligned = align_scores(crit, llm)
    assert [(s.criterion, s.type, s.score) for s in aligned] == [("Python", "must", 8), ("K8s", "nice", 0)]


def test_match_pct_weighted():
    scores = [CriterionScore(criterion="a", weight=75, score=10, evidence="q"), CriterionScore(criterion="b", weight=25, score=0, evidence="q")]
    assert match_pct(scores) == 75.0


def _out(scores, rec="Strong fit", name="X"):
    return ScreenOut(
        profile=CandidateProfile(name=name),
        criterion_scores=[CriterionScore(criterion=k, score=v, evidence="q") for k, v in scores.items()],
        strengths=[], gaps=[], red_flags=[], summary="", recommendation=rec,
    )


def test_missing_must_have_caps_strong_fit():
    crit = [C("Python", "must", 50), C("SQL", "must", 50)]
    r = build_result(_out({"Python": 10, "SQL": 3}), crit, "id1", "f.pdf")
    assert r.recommendation == "Possible fit" and r.recommendation_capped and r.must_have_gaps == ["SQL"]
    assert r.match_pct == 65.0


def test_not_a_fit_is_never_raised():
    r = build_result(_out({"Python": 1}, rec="Not a fit"), [C("Python")], "id", "")
    assert r.recommendation == "Not a fit" and not r.recommendation_capped


def test_rank_by_match_then_gaps():
    crit = [C("A", "must", 50), C("B", "nice", 50)]
    r1 = build_result(_out({"A": 2, "B": 10}, name="Low gaps"), crit, "1", "")   # 60%, 1 gap
    r2 = build_result(_out({"A": 10, "B": 2}, name="Top"), crit, "2", "")        # 60%, 0 gaps
    r3 = build_result(_out({"A": 10, "B": 10}, name="Best"), crit, "3", "")
    assert [r.profile.name for r in rank_results([r1, r2, r3])] == ["Best", "Top", "Low gaps"]
