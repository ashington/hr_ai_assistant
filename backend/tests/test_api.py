import io
from pathlib import Path

import pytest
from openpyxl import load_workbook

from app.config import get_settings
from app.main import create_app
from fastapi.testclient import TestClient

from .fakes import CRITERIA, FakeLLM

DATA = Path(__file__).resolve().parents[2] / "sample-data" / "backend-engineer"
JD = (DATA / "jd_senior_backend_engineer.txt").read_text()
CRIT = [c.model_dump() for c in CRITERIA]


def screen(client, cid, resume="NAME: Ann\n" + "x" * 60):
    r = client.post("/api/screen", json={"jd_text": JD, "criteria": CRIT, "resume_text": resume, "candidate_id": cid})
    assert r.status_code == 200, r.text
    return r.json()


def test_health(client):
    j = client.get("/api/health").json()
    assert j["ok"] and j["ollama_up"] and j["access_code_required"] is False
    assert j["max_files"] == 10 and j["max_upload_mb"] == 5


def test_parse_rejects_oversized_request_before_reading(client):
    big = b"x" * (52 * 1024 * 1024)  # over 10 files x 5 MB + 1 MB
    r = client.post("/api/parse", files=[("files", ("a.pdf", big, "application/pdf"))])
    assert r.status_code == 413


def test_parse_mixed_files(client):
    files = [
        ("files", ("a.pdf", (DATA / "resume_aarav_mehta.pdf").read_bytes(), "application/pdf")),
        ("files", ("s.pdf", (DATA / "resume_scanned_image_only.pdf").read_bytes(), "application/pdf")),
        ("files", ("n.txt", b"hello", "text/plain")),
    ]
    out = client.post("/api/parse", files=files).json()
    assert out[0]["char_count"] > 100 and out[0]["error"] is None
    assert "scanned" in out[1]["error"] and "Only PDF" in out[2]["error"]


def test_analyze_normalises(client):
    crit = client.post("/api/jd/analyze", json={"jd_text": JD}).json()["criteria"]
    assert round(sum(c["weight"] for c in crit)) == 100


def test_screen_computes_match(client):
    r = screen(client, "c1")
    # 9*0.4 + 8*0.3 + 5*0.3 = 7.5 -> 75% -> Possible fit (60-80)
    assert r["match_pct"] == 75.0 and r["recommendation"] == "Possible fit" and r["candidate_id"] == "c1"
    assert not r["recommendation_capped"] and "75%" in r["recommendation_reason"]


def test_screen_strong_fit_from_match(client, fake_llm):
    fake_llm.scores = {"Python backend development": 10, "PostgreSQL": 8, "Kubernetes": 7}  # 85%
    r = screen(client, "c1")
    assert r["match_pct"] == 85.0 and r["recommendation"] == "Strong fit"


def test_screen_caps_when_must_have_missing(client, fake_llm):
    # Python must-have scores 3 (a gap) but carries little weight: 0.3*10 + 85 + 5 = 93%
    fake_llm.scores = {"Python backend development": 3, "PostgreSQL": 10, "Kubernetes": 10}
    crit = [dict(c, weight=w) for c, w in zip(CRIT, [10, 85, 5])]
    r = client.post("/api/screen", json={"jd_text": JD, "criteria": crit, "resume_text": "NAME: Ann\n" + "x" * 60, "candidate_id": "c2"}).json()
    assert r["match_pct"] == 93.0 and r["must_have_gaps"] == ["Python backend development"]
    assert r["recommendation"] == "Possible fit" and r["recommendation_capped"]


def test_screen_uses_configured_thresholds(client, monkeypatch):
    monkeypatch.setenv("HR_STRONG_FIT_MIN_PCT", "75")
    get_settings.cache_clear()
    assert screen(client, "c1")["recommendation"] == "Strong fit"  # 75% now meets the bar


def test_compare_ranks_in_code(client, fake_llm):
    a = screen(client, "a", "NAME: Ann\n" + "x" * 60)
    fake_llm.scores = {"Python backend development": 10, "PostgreSQL": 10, "Kubernetes": 10}
    b = screen(client, "b", "NAME: Bob\n" + "x" * 60)
    out = client.post("/api/compare", json={"jd_text": JD, "results": [a, b]}).json()
    assert [x["candidate_id"] for x in out["ranking"]] == ["b", "a"]
    assert out["ranking"][0]["rank"] == 1 and out["ranking"][0]["fit_reasons"] == ["Python evidence for label 1"]

def test_interview_truncates_to_count(client):
    out = client.post("/api/interview", json={"jd_text": JD, "round": "R2", "count": 20}).json()
    assert out["round"] == "R2" and len(out["questions"]) == 20
    assert client.post("/api/interview", json={"jd_text": JD, "round": "R1", "count": 21}).status_code == 422


def test_interview_maps_questions_to_criteria(client, fake_llm):
    out = client.post("/api/interview", json={"jd_text": JD, "round": "R1", "count": 4, "criteria": CRIT}).json()
    # exact name kept, case fixed to the JD's spelling, unknown name and null both become unmapped
    assert [q["criterion"] for q in out["questions"]] == ["PostgreSQL", "Python backend development", None, None]
    assert "PostgreSQL (must, weight 30%)" in fake_llm.calls[-1][1]


def test_interview_without_criteria_maps_nothing(client):
    out = client.post("/api/interview", json={"jd_text": JD, "round": "R3", "count": 4}).json()
    assert all(q["criterion"] is None for q in out["questions"])


def test_excel_export(client):
    r = screen(client, "c1")
    r1 = {
        "weighted_score": 4.28, "complete": False, "decision": "Proceed", "comments": "Great",
        "questions": [
            {"question": "Q1", "criterion": "PostgreSQL", "score": 4, "comment": "ok"},
            {"question": "Q2", "criterion": None, "score": 2, "comment": ""},
            {"question": "Q3", "criterion": "PostgreSQL", "score": None, "comment": ""},
        ],
        "criteria": [{"criterion": "PostgreSQL", "weight": 30, "rated": 1, "average": 4}],
    }
    body = {
        "job_title": "Backend",
        "candidates": [
            {"candidate_id": "c1", "filename": "a.pdf", "rank": 1, "status": "Proceed to R2", "result": r, "rounds": {"R1": r1}},
            {"candidate_id": "c2", "filename": "b.pdf", "status": "Not screened"},
        ],
    }
    resp = client.post("/api/export/excel", json=body)
    assert resp.status_code == 200 and "attachment" in resp.headers["content-disposition"]
    wb = load_workbook(io.BytesIO(resp.content))
    assert wb.sheetnames == ["Summary", "Candidates", "Criterion Scores", "Interview Notes", "Interview Scores"]
    assert wb["Summary"]["A1"].value == "Candidate report: Backend"
    ws = wb["Candidates"]
    headers = [c.value for c in ws[1]]
    row = dict(zip(headers, [c.value for c in ws[2]]))
    assert row["Name"] == "Ann" and row["Verdict"] == r["recommendation"] and row["Match %"] == 0.75 and row["R1 score (1-5)"] == 4.28 and row["R1 decision"] == "Proceed"
    assert wb["Criterion Scores"].max_row == 4
    notes = [[c.value for c in row] for row in wb["Interview Notes"].iter_rows(min_row=2)]
    assert notes == [[1, "Ann", "R1", 1, "Q1", "PostgreSQL", 4, "ok"], [1, "Ann", "R1", 2, "Q2", "Not mapped (not counted)", 2, None]]
    scores = [[c.value for c in row] for row in wb["Interview Scores"].iter_rows(min_row=2)]
    assert scores[0] == [1, "Ann", "R1", "PostgreSQL", 0.3, 1, 4]
    assert scores[1][3].startswith("Weighted score (provisional") and scores[1][6] == 4.28
    unscreened = dict(zip(headers, [c.value for c in ws[3]]))
    assert unscreened["Verdict"] is None and unscreened["Status"] == "Not screened"


@pytest.mark.parametrize("bad", [
    {"questions": [{"question": "Q", "score": 6}]},
    {"questions": [{"question": "Q", "score": 0}]},
    {"questions": [{"question": "Q", "score": 3.5}]},
    {"weighted_score": 5.5},
])
def test_excel_export_rejects_out_of_range_scores(client, bad):
    body = {"candidates": [{"candidate_id": "c1", "rounds": {"R1": bad}}]}
    assert client.post("/api/export/excel", json=body).status_code == 422


def test_access_code_enforced(monkeypatch):
    monkeypatch.setenv("HR_ACCESS_CODE", "secret")
    get_settings.cache_clear()
    app = create_app()
    with TestClient(app) as c:
        app.state.llm = FakeLLM()
        assert c.get("/api/health").status_code == 200
        assert c.post("/api/auth/check").status_code == 401
        assert c.post("/api/auth/check", headers={"X-Access-Code": "wrong"}).status_code == 401
        assert c.post("/api/auth/check", headers={"X-Access-Code": "secret"}).status_code == 200
    get_settings.cache_clear()
