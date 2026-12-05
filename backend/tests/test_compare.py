import json
import re

import pytest

from app.compare import brief, build, display_names
from app.llm import LLMError
from app.schemas import CandidateProfile, CandidateReasoning, CompareOut, CriterionScore, Reason, ScreenResult
from app.scoring import rank_results

from .test_api import JD

IDS = ["cfa86bey", "yjjb6dhw", "o70rc6zh", "k2m9x1qa"]


def S(criterion, score, type_="must", weight=25, evidence=None):
    return CriterionScore(criterion=criterion, type=type_, weight=weight, score=score,
                          evidence=evidence or ("No evidence in resume" if score == 0 else f"Used {criterion} at work"))


def R(cid, name, pct, rec="Possible fit", scores=None, filename=None, strengths=("Solid SQL",)):
    scores = scores or [S("SQL", round(pct / 10)), S("Python", 8, "nice", 15)]
    return ScreenResult(
        candidate_id=cid, filename=filename or f"{cid}.pdf", profile=CandidateProfile(name=name),
        criterion_scores=scores, strengths=list(strengths), gaps=["Limited cloud"], red_flags=[], summary="s",
        match_pct=pct, recommendation=rec, must_have_gaps=[s.criterion for s in scores if s.type == "must" and s.score <= 3],
    )


def entry(lab, fit=(), unfit=()):
    return CandidateReasoning(candidate=lab, fit_reasons=[Reason(criterion=c, text=t) for c, t in fit],
                              unfit_reasons=[Reason(criterion=c, text=t) for c, t in unfit])


FULL = [S("SQL", 9), S("Statistics", 2), S("Python", 8, "nice", 15), S("Docker", 0, "nice", 10),
        S("Machine Learning", 6), S("Communication", 7, "nice", 5)]
ANN = R(IDS[0], "Ann Lee", 85, "Strong fit", FULL)
BOB = R(IDS[1], "Bob Rao", 72)
CY = R(IDS[2], "Cy Dee", 0, "Not a fit", [S("SQL", 0), S("Python", 0, "nice", 15)])
GROUP = [ANN, BOB, CY]


def row(rows, name):
    return next(r for r in rows if r.name == name)


# ---------- identity ----------
def test_model_sees_labels_only():
    ranked = rank_results([R(IDS[0], "Ann Lee", 85, "Strong fit", strengths=["Ann Lee led a team", "Ann shipped fast"])])
    sent = brief(ranked)
    assert '"candidate": "C1"' in sent
    for secret in (IDS[0], "Ann", f"{IDS[0]}.pdf"):
        assert secret not in sent
    assert "the candidate led a team" in sent and "the candidate shipped fast" in sent


def test_identical_names_are_disambiguated():
    by_file = [R(IDS[0], "Ann Lee", 80, filename="ann_cv.pdf"), R(IDS[1], "Ann Lee", 70, filename="ann_lee_2.pdf")]
    assert list(display_names(rank_results(by_file)).values()) == ["Ann Lee (ann_cv.pdf)", "Ann Lee (ann_lee_2.pdf)"]
    same_file = [R(IDS[0], "Ann Lee", 80, filename="cv.pdf"), R(IDS[1], "ann lee", 70, filename="cv.pdf")]
    rows, summary = build(rank_results(same_file), None)
    assert [r.name for r in rows] == ["Ann Lee (#1)", "ann lee (#2)"]
    assert "Interview first: Ann Lee (#1), ann lee (#2)." in summary


# ---------- reasons ----------
def test_reasons_are_ordered_must_first_and_contain_no_ranking_talk():
    ai = CompareOut(candidates=[entry(
        "C1",
        fit=[("Communication", "Clear communicator"), ("python", "Builds Python pipelines"), ("SQL", "Writes complex SQL"),
             ("Machine Learning", "Some ML project work")],
        unfit=[("Docker", "No evidence of Docker"), ("Statistics", "Little statistics evidence")],
    )])
    rows, _ = build(rank_results([ANN]), ai)
    r = rows[0]
    # must-haves first (by weight), then nice-to-haves by weight
    assert r.fit_reasons == ["Writes complex SQL", "Some ML project work", "Builds Python pipelines", "Clear communicator"]
    assert r.unfit_reasons == ["Little statistics evidence", "No evidence of Docker"]
    assert r.reasons_source == "ai"
    for text in r.fit_reasons + r.unfit_reasons:
        assert not re.search(r"rank|#\d|%|fit\b|C\d", text, re.I)


@pytest.mark.parametrize("bad, why", [
    (("Statistics", "Strong statistics"), "fit claim on a 2/10 criterion"),
    (("Kubernetes", "Great Kubernetes"), "criterion not in the JD"),
    (("SQL", "Ranks first on SQL"), "ranking talk"),
    (("SQL", "Better SQL than the others"), "comparison"),
    (("SQL", "Strong fit for SQL work"), "verdict"),
    (("SQL", "Ann Lee knows SQL"), "a name"),
    (("SQL", "Like C2, solid SQL"), "a label"),
    (("SQL", f"See {IDS[0]}"), "an id"),
])
def test_unsupported_reasons_are_dropped(bad, why):
    ai = CompareOut(candidates=[entry("C1", fit=[bad, ("Python", "Builds Python pipelines")])])
    r = build(rank_results([ANN]), ai)[0][0]
    assert r.fit_reasons == ["Builds Python pipelines"], why


def test_gap_claim_on_a_strong_criterion_is_dropped_and_duplicates_removed():
    ai = CompareOut(candidates=[entry("C1", unfit=[("SQL", "Weak SQL"), ("Statistics", "Little statistics"),
                                                   ("statistics", "Statistics again"), ("Docker", "little statistics")])])
    r = build(rank_results([ANN]), ai)[0][0]
    assert r.unfit_reasons == ["Little statistics"]


def test_missing_must_haves_are_always_listed():
    ai = CompareOut(candidates=[entry("C1", unfit=[("Docker", "No evidence of Docker")])])
    r = build(rank_results([ANN]), ai)[0][0]
    assert r.unfit_reasons == ["Weak evidence of Statistics: Used Statistics at work", "No evidence of Docker"]


def test_screening_fallback_distinguishes_missing_evidence_from_weak_evidence():
    rows, _ = build(rank_results(GROUP), None)
    ann, cy = row(rows, "Ann Lee"), row(rows, "Cy Dee")
    assert ann.reasons_source == cy.reasons_source == "screening"
    assert ann.fit_reasons == ["SQL: Used SQL at work", "Python: Used Python at work", "Communication: Used Communication at work"]
    assert ann.unfit_reasons == ["Weak evidence of Statistics: Used Statistics at work", "No evidence of Docker in resume"]
    assert cy.fit_reasons == [] and cy.unfit_reasons == ["No evidence of SQL in resume", "No evidence of Python in resume"]


def test_screening_fallback_shows_the_whole_quote():
    long = "Designed and ran SQL pipelines for billing, " * 6 + "and tuned slow queries."
    r = build(rank_results([R(IDS[0], "Dee", 90, "Strong fit", [S("SQL", 9, evidence=f'  "{long}"  ')])]), None)[0][0]
    assert r.fit_reasons == [f"SQL: {' '.join(long.split()).rstrip('.')}"] and "…" not in r.fit_reasons[0]


def test_empty_sections_stay_empty_rather_than_generic():
    solid = R(IDS[0], "Dee", 90, "Strong fit", [S("SQL", 9), S("Python", 8, "nice")])
    r = build(rank_results([solid]), CompareOut(candidates=[entry("C1", fit=[("SQL", "Deep SQL")])]))[0][0]
    assert r.fit_reasons == ["Deep SQL"] and r.unfit_reasons == []


@pytest.mark.parametrize("out", [
    pytest.param(CompareOut(candidates=[entry("C1", fit=[("SQL", "Writes SQL")]), entry("C9", fit=[("SQL", "stray")])]), id="unknown label"),
    pytest.param(CompareOut(candidates=[entry("C1", fit=[("SQL", "Writes SQL")]), entry("C2", fit=[("SQL", "x x x")]),
                                        entry("C2", fit=[("SQL", "y y y")])]), id="duplicate label"),
])
def test_bad_entries_never_land_on_another_candidate(out):
    rows, _ = build(rank_results(GROUP), out)
    assert rows[0].fit_reasons[0] == "Writes SQL"
    for r in rows[1:]:
        assert r.reasons_source == "screening"
        assert not {"stray", "X x x", "Y y y"} & set(r.fit_reasons)


def test_schema_rejects_free_form_identifiers_and_extras():
    with pytest.raises(Exception):
        CompareOut.model_validate_json(json.dumps({"candidates": [{"candidate": IDS[0], "fit_reasons": [], "unfit_reasons": []}]}))
    with pytest.raises(Exception):
        CompareOut.model_validate_json(json.dumps({"candidates": [{"candidate": "C1", "name": "Ann", "fit_reasons": [], "unfit_reasons": []}]}))


def test_summary_is_computed():
    _, summary = build(rank_results(GROUP), None)
    assert summary == ("Ann Lee ranks first with a 85% match (Strong fit). Of 3 compared: 1 Strong fit, 1 Possible fit, "
                       "1 Not a fit. Interview first: Ann Lee, Bob Rao.")
    none_fit = [R(IDS[0], "A A", 0, "Not a fit"), R(IDS[1], "B B", 10, "Not a fit")]
    assert build(rank_results(none_fit), None)[1].endswith("No compared candidate is a Strong or Possible fit.")


# ---------- through the API ----------
def _payload(results):
    return {"jd_text": JD, "results": [r.model_dump() for r in results]}


def _shown(out):
    return " ".join([out["summary"], out["notice"] or "", *(r["name"] + " ".join(r["fit_reasons"] + r["unfit_reasons"]) for r in out["ranking"])])


def test_api_is_repeatable_and_order_independent(client, fake_llm):
    first = client.post("/api/compare", json=_payload(GROUP)).json()
    again = client.post("/api/compare", json=_payload(list(reversed(GROUP)))).json()
    assert first == again
    assert [(r["rank"], r["name"], r["match_pct"], r["recommendation"]) for r in first["ranking"]] == [
        (1, "Ann Lee", 85, "Strong fit"), (2, "Bob Rao", 72, "Possible fit"), (3, "Cy Dee", 0, "Not a fit")]
    assert fake_llm.options[-1] == {"temperature": 0, "seed": 0}
    assert not any(i in _shown(first) for i in IDS)


def test_api_reselection_remaps_by_current_ranking(client, fake_llm):
    fake_llm.compare = CompareOut(candidates=[entry("C1", fit=[("SQL", "Label one SQL")]), entry("C2", fit=[("Python", "Label two Python")])])
    two = client.post("/api/compare", json=_payload([BOB, ANN])).json()["ranking"]
    assert [(r["name"], r["fit_reasons"][0]) for r in two] == [("Ann Lee", "Label one SQL"), ("Bob Rao", "Label two Python")]


def test_api_falls_back_when_model_fails(client, fake_llm):
    fake_llm.compare = LLMError("The AI model returned invalid output twice.")
    out = client.post("/api/compare", json=_payload(GROUP)).json()
    assert out["notice"] and [r["rank"] for r in out["ranking"]] == [1, 2, 3]
    assert all(r["reasons_source"] == "screening" for r in out["ranking"])
    assert not any(i in _shown(out) for i in IDS)


def test_api_rejects_duplicate_candidates(client):
    assert client.post("/api/compare", json=_payload([GROUP[0], GROUP[0]])).status_code == 422
