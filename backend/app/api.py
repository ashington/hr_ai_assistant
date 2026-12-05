import json
import time

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile
from fastapi.responses import Response

from . import prompts
from .config import Settings, get_settings
from .excel import build_report
from .llm import LLM
from .parsing import ParseError, extract_text
from .schemas import (
    CompareOut, CompareRequest, CompareResponse, CriteriaOut, ExportRequest,
    InterviewOut, InterviewRequest, InterviewResponse, JDAnalyzeRequest, JDGenerateOut,
    JDGenerateRequest, ParsedFile, RankedCandidate, ScreenOut, ScreenRequest, ScreenResult,
)
from .scoring import build_result, map_questions, normalize_weights, rank_results

router = APIRouter(prefix="/api")


def get_llm(request: Request) -> LLM:
    return request.app.state.llm


@router.get("/health")
async def health(llm: LLM = Depends(get_llm), s: Settings = Depends(get_settings)):
    return {
        "ok": True,
        "model": s.model,
        "access_code_required": bool(s.access_code),
        "max_files": s.max_files,
        "max_upload_mb": s.max_upload_mb,
        **(await llm.health()),
    }


@router.post("/auth/check")
async def auth_check():
    # The access-code middleware has already validated the header by the time we get here.
    return {"ok": True}


@router.post("/parse", response_model=list[ParsedFile])
async def parse(files: list[UploadFile] = File(...), s: Settings = Depends(get_settings)):
    if len(files) > s.max_files:
        raise HTTPException(400, f"Upload at most {s.max_files} files at a time.")
    limit = s.max_upload_mb * 1024 * 1024
    out = []
    for f in files:
        name = f.filename or "file"
        data = await f.read(limit + 1)
        if len(data) > limit:
            out.append(ParsedFile(filename=name, error=f"File is larger than {s.max_upload_mb} MB."))
            continue
        try:
            text = extract_text(name, data, s.min_text_chars)
            out.append(ParsedFile(filename=name, text=text, char_count=len(text)))
        except ParseError as e:
            out.append(ParsedFile(filename=name, error=str(e)))
    return out


@router.post("/jd/generate", response_model=JDGenerateOut)
async def jd_generate(req: JDGenerateRequest, llm: LLM = Depends(get_llm)):
    prompt = prompts.jd_generate_input(
        req.title, req.level, req.location, req.employment_type, req.key_skills, req.notes
    )
    out = await llm.generate(prompts.JD_GENERATE, prompt, JDGenerateOut, task="jd_generate")
    return JDGenerateOut(jd_markdown=out.jd_markdown, criteria=normalize_weights(out.criteria))


@router.post("/jd/analyze", response_model=CriteriaOut)
async def jd_analyze(req: JDAnalyzeRequest, llm: LLM = Depends(get_llm)):
    out = await llm.generate(prompts.JD_ANALYZE, prompts.jd_input(req.jd_text), CriteriaOut, task="jd_analyze")
    criteria = normalize_weights(out.criteria)
    if not criteria:
        raise HTTPException(502, "The model found no criteria in this job description. Add them manually.")
    return CriteriaOut(criteria=criteria)


@router.post("/screen", response_model=ScreenResult)
async def screen(req: ScreenRequest, llm: LLM = Depends(get_llm), s: Settings = Depends(get_settings)):
    criteria = normalize_weights(req.criteria)
    prompt = prompts.screen_input(req.jd_text, criteria, req.resume_text)
    out = await llm.generate(prompts.SCREEN, prompt, ScreenOut, task="screen")
    return build_result(out, criteria, req.candidate_id, req.filename, s.strong_fit_min_pct, s.possible_fit_min_pct)


@router.post("/compare", response_model=CompareResponse)
async def compare(req: CompareRequest, llm: LLM = Depends(get_llm)):
    ranked = rank_results(req.results)
    brief = [
        {
            "candidate_id": r.candidate_id,
            "rank": i,
            "name": r.profile.name,
            "match_pct": r.match_pct,
            "recommendation": r.recommendation,
            "experience_years": r.profile.total_experience_years,
            "must_have_gaps": r.must_have_gaps,
            "strengths": r.strengths,
            "gaps": r.gaps,
            "scores": {s.criterion: s.score for s in r.criterion_scores},
        }
        for i, r in enumerate(ranked, 1)
    ]
    prompt = prompts.compare_input(req.jd_text, json.dumps(brief, indent=1))
    out = await llm.generate(prompts.COMPARE, prompt, CompareOut, task="compare")
    why = {x.candidate_id: x.rationale for x in out.rationales}
    return CompareResponse(
        ranking=[
            RankedCandidate(
                candidate_id=r.candidate_id, name=r.profile.name, rank=i, match_pct=r.match_pct,
                recommendation=r.recommendation, rationale=why.get(r.candidate_id, ""),
            )
            for i, r in enumerate(ranked, 1)
        ],
        summary=out.summary,
    )


@router.post("/interview", response_model=InterviewResponse)
async def interview(req: InterviewRequest, llm: LLM = Depends(get_llm)):
    system = prompts.INTERVIEW[req.round].format(count=req.count)
    criteria = normalize_weights(req.criteria)
    out = await llm.generate(system, prompts.interview_input(req.jd_text, criteria), InterviewOut, task=f"interview_{req.round}")
    if not out.questions:
        raise HTTPException(502, "The model returned no questions. Try again.")
    return InterviewResponse(round=req.round, questions=map_questions(out.questions[: req.count], criteria))


@router.post("/export/excel")
async def export_excel(req: ExportRequest):
    data = build_report(req)
    fname = f"candidate_report_{time.strftime('%Y%m%d_%H%M')}.xlsx"
    return Response(
        content=data,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{fname}"'},
    )
