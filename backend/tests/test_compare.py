import json
import re

import pytest

from app.compare import FALLBACK_NOTE, brief, build, display_names
from app.llm import LLMError
from app.schemas import CandidateProfile, CandidateReasoning, CompareOut, CriterionScore, ScreenResult
from app.scoring import rank_results

from .test_api import JD

IDS = ["cfa86bey", "yjjb6dhw", "o70rc6zh", "k2m9x1qa"]


def R(cid, name, pct, rec="Possible fit", gaps=(), filename=None, strengths=("Solid SQL",)):
    return ScreenResult(
        candidate_id=cid, filename=filename or f"{cid}.pdf", profile=CandidateProfile(name=name),
        criterion_scores=[CriterionScore(criterion="SQL", type="must", weight=100, score=round(pct / 10),
                                         evidence="No evidence in resume" if pct == 0 else "Built SQL reports")],
        strengths=list(strengths), gaps=["Limited cloud"], red_flags=[], summary="s",
        match_pct=pct, recommendation=rec, must_have_gaps=list(gaps),
    )


def reasons(*labels, **over):
    return CompareOut(
        candidates=[CandidateReasoning(candidate=l, strengths=[f"point for rank {l[1:]}"], gaps=["a gap"], trade_off="Fair trade-off")
                    for l in labels],
        key_trade_off=over.get("key", "Depth versus breadth"),
    )


def all_text(rows, summary):
    return " ".join([summary, *(r.rationale for r in rows), *(r.name for r in rows)])


GROUP = [R(IDS[0], "Ann Lee", 85, "Strong fit"), R(IDS[1], "Bob Rao", 72), R(IDS[2], "Cy Dee", 0, "Not a fit", gaps=["SQL"])]


def test_model_sees_labels_only():
    ranked = rank_results([R(IDS[0], "Ann Lee", 85, "Strong fit", strengths=["Ann Lee led a team", "Ann shipped fast"])])
    sent = brief(ranked)
    assert '"candidate": "C1"' in sent
    for secret in (IDS[0], "Ann", f"{IDS[0]}.pdf"):
        assert secret not in sent
    assert "the candidate led a team" in sent and "the candidate shipped fast" in sent


def test_names_come_from_records_and_no_ids_leak():
    ranked = rank_results(GROUP)
    rows, summary = build(ranked, reasons("C1", "C2", "C3"))
    assert [(r.rank, r.name, r.candidate_id) for r in rows] == [(1, "Ann Lee", IDS[0]), (2, "Bob Rao", IDS[1]), (3, "Cy Dee", IDS[2])]
    assert rows[1].rationale.startswith("Bob Rao ranks #2 of 3 with a 72% match (Possible fit). Strengths: point for rank 2.")
    assert summary.startswith("Ann Lee ranks first with a 85% match (Strong fit).")
    assert "Interview first: Ann Lee, Bob Rao." in summary and "Key trade-off: Depth versus breadth." in summary
    text = all_text(rows, summary)
    assert not any(i in text for i in IDS) and not re.search(r"\bC\d\b", text)


def test_zero_match_and_missing_evidence():
    rows, summary = build(rank_results(GROUP), reasons("C1", "C2", "C3"))
    assert rows[2].match_pct == 0 and rows[2].recommendation == "Not a fit"
    assert "0% match (Not a fit)" in rows[2].rationale and "Missing must-haves: SQL." in rows[2].rationale
    none_fit = [R(IDS[0], "A A", 0, "Not a fit"), R(IDS[1], "B B", 10, "Not a fit")]
    assert "No compared candidate is a Strong or Possible fit." in build(rank_results(none_fit), None)[1]


def test_identical_names_are_disambiguated():
    by_file = [R(IDS[0], "Ann Lee", 80, filename="ann_cv.pdf"), R(IDS[1], "Ann Lee", 70, filename="ann_lee_2.pdf")]
    assert list(display_names(rank_results(by_file)).values()) == ["Ann Lee (ann_cv.pdf)", "Ann Lee (ann_lee_2.pdf)"]
    same_file = [R(IDS[0], "Ann Lee", 80, filename="cv.pdf"), R(IDS[1], "ann lee", 70, filename="cv.pdf")]
    rows, summary = build(rank_results(same_file), reasons("C1", "C2"))
    assert [r.name for r in rows] == ["Ann Lee (#1)", "ann lee (#2)"]
    assert "Interview first: Ann Lee (#1), ann lee (#2)." in summary


def test_ties_are_explained_from_data():
    tied = [R(IDS[0], "Zed", 70, gaps=["SQL"]), R(IDS[1], "Amy", 70)]
    rows, _ = build(rank_results(tied), None)
    assert [r.name for r in rows] == ["Amy", "Zed"]
    assert "Tied on match with Amy; placed below on more missing must-haves." in rows[1].rationale


@pytest.mark.parametrize("bad", [
    pytest.param(reasons("C1", "C9"), id="unknown label"),
    pytest.param(CompareOut(candidates=[*reasons("C1", "C2").candidates, *reasons("C2").candidates], key_trade_off="x x x"), id="duplicate label"),
    pytest.param(reasons("C1"), id="missing entry"),
])
def test_bad_or_missing_entries_fall_back_without_cross_mapping(bad):
    rows, _ = build(rank_results(GROUP), bad)
    assert rows[0].rationale_source == "ai" and "point for rank 1" in rows[0].rationale
    for r in rows[1:]:
        assert r.rationale_source == "fallback" and FALLBACK_NOTE in r.rationale
        assert "point for rank" not in r.rationale  # never someone else's reasons
        assert r.rationale.startswith(f"{r.name} ranks #{r.rank}")


@pytest.mark.parametrize("leak", ["Stronger than C1", "unlike c3 they lack depth", "Better than Ann Lee", f"see {IDS[2]}"])
def test_text_that_names_anyone_is_never_shown(leak):
    out = reasons("C1", "C2", "C3", key=leak)
    out.candidates[1] = out.candidates[1].model_copy(update={"trade_off": leak})
    rows, summary = build(rank_results(GROUP), out)
    assert rows[1].rationale_source == "fallback" and leak not in rows[1].rationale
    assert "Key trade-off" not in summary and leak not in summary
    assert rows[0].rationale_source == rows[2].rationale_source == "ai"


def test_schema_rejects_free_form_identifiers():
    with pytest.raises(Exception):
        CompareOut.model_validate_json(json.dumps({"candidates": [{"candidate": IDS[0], "strengths": ["x x"], "gaps": [], "trade_off": "y y y"}],
                                                   "key_trade_off": "z z z"}))
    with pytest.raises(Exception):  # extra field
        CompareOut.model_validate_json(json.dumps({"candidates": [{"candidate": "C1", "name": "Ann", "strengths": ["x x"], "gaps": [],
                                                                   "trade_off": "y y y"}], "key_trade_off": "z z z"}))


# ---------- through the API ----------
def _payload(results):
    return {"jd_text": JD, "results": [r.model_dump() for r in results]}


def test_api_is_repeatable_and_order_independent(client, fake_llm):
    first = client.post("/api/compare", json=_payload(GROUP)).json()
    again = client.post("/api/compare", json=_payload(list(reversed(GROUP)))).json()
    assert first == again
    assert [r["name"] for r in first["ranking"]] == ["Ann Lee", "Bob Rao", "Cy Dee"]
    assert fake_llm.options[-1] == {"temperature": 0, "seed": 0}


def test_api_reselection_remaps_by_current_ranking(client):
    two = client.post("/api/compare", json=_payload([GROUP[0], GROUP[2]])).json()["ranking"]
    assert [(r["name"], r["rank"]) for r in two] == [("Ann Lee", 1), ("Cy Dee", 2)]
    assert "evidence for rank 2" in two[1]["rationale"] and two[1]["rationale"].startswith("Cy Dee ranks #2 of 2")


def test_api_falls_back_when_model_fails(client, fake_llm):
    fake_llm.compare = LLMError("The AI model returned invalid output twice.")
    out = client.post("/api/compare", json=_payload(GROUP)).json()
    assert out["notice"] and [r["rank"] for r in out["ranking"]] == [1, 2, 3]
    assert all(r["rationale_source"] == "fallback" for r in out["ranking"])
    shown = " ".join([out["summary"], out["notice"], *(r["rationale"] + r["name"] for r in out["ranking"])])
    assert not any(i in shown for i in IDS)


def test_api_rejects_duplicate_candidates(client):
    assert client.post("/api/compare", json=_payload([GROUP[0], GROUP[0]])).status_code == 422
