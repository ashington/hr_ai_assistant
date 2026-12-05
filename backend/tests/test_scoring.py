from app.schemas import CandidateProfile, Criterion, CriterionScore, ScreenOut
import pytest

from app.config import Settings
from app.scoring import align_scores, build_result, fit_label, match_pct, normalize_weights, rank_results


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


def _out(scores, name="X"):
    return ScreenOut(
        profile=CandidateProfile(name=name),
        criterion_scores=[CriterionScore(criterion=k, score=v, evidence="q") for k, v in scores.items()],
        strengths=[], gaps=[], red_flags=[], summary="",
    )


def test_normalize_all_duplicates_and_blanks_is_empty():
    assert normalize_weights([C(" "), C("")]) == []


def test_match_pct_zero_total_weight_is_zero():
    assert match_pct([CriterionScore(criterion="a", weight=0, score=10, evidence="q")]) == 0.0


@pytest.mark.parametrize("pct,label", [
    (100, "Strong fit"), (80.0, "Strong fit"), (79.9, "Possible fit"),
    (60.0, "Possible fit"), (59.9, "Not a fit"), (0, "Not a fit"),
])
def test_fit_label_thresholds(pct, label):
    assert fit_label(pct) == label


def test_fit_label_custom_thresholds():
    assert fit_label(70, strong_min=70, possible_min=50) == "Strong fit"
    assert fit_label(49.9, strong_min=70, possible_min=50) == "Not a fit"


def test_settings_reject_inverted_thresholds():
    with pytest.raises(ValueError):
        Settings(strong_fit_min_pct=50, possible_fit_min_pct=70)


@pytest.mark.parametrize("scores,pct,label", [
    ({"A": 8, "B": 8}, 80.0, "Strong fit"),
    ({"A": 8, "B": 7}, 75.0, "Possible fit"),
    ({"A": 6, "B": 6}, 60.0, "Possible fit"),
    ({"A": 6, "B": 5}, 55.0, "Not a fit"),
])
def test_label_follows_match_pct(scores, pct, label):
    r = build_result(_out(scores), [C("A", "nice", 50), C("B", "nice", 50)], "id", "")
    assert (r.match_pct, r.recommendation, r.recommendation_capped) == (pct, label, False)


def test_missing_must_have_caps_strong_fit():
    crit = [C("Python", "must", 80), C("SQL", "must", 20)]
    r = build_result(_out({"Python": 10, "SQL": 3}), crit, "id1", "f.pdf")  # 86% but SQL is a gap
    assert r.match_pct == 86.0 and r.must_have_gaps == ["SQL"]
    assert r.recommendation == "Possible fit" and r.recommendation_capped
    assert "Strong fit" in r.recommendation_reason and "SQL" in r.recommendation_reason


def test_must_have_score_4_is_not_a_gap():
    crit = [C("Python", "must", 80), C("SQL", "must", 20)]
    r = build_result(_out({"Python": 10, "SQL": 4}), crit, "id", "")
    assert r.must_have_gaps == [] and r.recommendation == "Strong fit" and not r.recommendation_capped


def test_nice_to_have_low_score_never_caps():
    r = build_result(_out({"A": 10, "B": 0}), [C("A", "must", 90), C("B", "nice", 10)], "id", "")
    assert r.recommendation == "Strong fit" and r.must_have_gaps == []


def test_missing_criterion_scores_zero_and_counts_as_gap():
    r = build_result(_out({"A": 10}), [C("A", "must", 50), C("B", "must", 50)], "id", "")
    assert r.criterion_scores[1].score == 0 and r.must_have_gaps == ["B"] and r.match_pct == 50.0
    assert r.recommendation == "Not a fit" and not r.recommendation_capped


def test_possible_and_not_a_fit_are_never_changed_by_gaps():
    crit = [C("A", "must", 70), C("B", "must", 30)]
    possible = build_result(_out({"A": 10, "B": 0}), crit, "1", "")   # 70%
    not_fit = build_result(_out({"A": 5, "B": 0}), crit, "2", "")     # 35%
    assert (possible.recommendation, possible.recommendation_capped) == ("Possible fit", False)
    assert (not_fit.recommendation, not_fit.recommendation_capped) == ("Not a fit", False)


def test_duplicate_and_zero_weight_criteria_in_build_result():
    crit = [C("A", "nice", 0), C("a ", "nice", 0), C("B", "nice", 0)]
    r = build_result(_out({"A": 10, "B": 6}), crit, "id", "")
    assert [s.weight for s in r.criterion_scores] == [50, 50] and r.match_pct == 80.0
    assert r.recommendation == "Strong fit"


def test_rank_by_match_then_gaps_then_name():
    crit = [C("A", "must", 50), C("B", "nice", 50)]
    r1 = build_result(_out({"A": 2, "B": 10}, name="Low gaps"), crit, "1", "")   # 60%, 1 gap
    r2 = build_result(_out({"A": 10, "B": 2}, name="Top"), crit, "2", "")        # 60%, 0 gaps
    r3 = build_result(_out({"A": 10, "B": 10}, name="Best"), crit, "3", "")
    r4 = build_result(_out({"A": 10, "B": 2}, name="alpha"), crit, "4", "")      # 60%, 0 gaps, sorts before Top
    assert [r.profile.name for r in rank_results([r1, r2, r3, r4])] == ["Best", "alpha", "Top", "Low gaps"]
