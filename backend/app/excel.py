"""Builds the downloadable candidate report."""
import io
from datetime import date
from typing import get_args

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

from .schemas import ExportRequest, Round, RoundGrade

ROUNDS: tuple[str, ...] = get_args(Round)

FONT = "Arial"
HEADER_FILL = PatternFill("solid", fgColor="1F3864")
UNMAPPED = "Not mapped (not counted)"
REC_FILL = {"Strong fit": "C6EFCE", "Possible fit": "FFEB9C", "Not a fit": "FFC7CE"}

CANDIDATE_COLUMNS = [
    ("Rank", 7), ("Name", 22), ("Email", 26), ("Phone", 16), ("Location", 16),
    ("Experience (yrs)", 11), ("Current title", 24), ("Key skills", 40), ("Match %", 9),
    ("Recommendation", 14), ("Must-have gaps", 28), ("Strengths", 45), ("Gaps", 45),
    ("Summary", 55),
    *[(f"{rnd} {field}", width) for rnd in ROUNDS for field, width in (("score (1-5)", 10), ("decision", 10), ("comments", 35))],
    ("Status", 18), ("File", 24),
]
_COL = {name: i for i, (name, _) in enumerate(CANDIDATE_COLUMNS, 1)}


def _bullets(items: list[str]) -> str:
    return "\n".join(f"• {i}" for i in items)


def _sheet(wb: Workbook, title: str, columns: list[tuple[str, int]], first: bool = False):
    ws = wb.active if first else wb.create_sheet()
    ws.title = title
    for i, (name, width) in enumerate(columns, 1):
        c = ws.cell(row=1, column=i, value=name)
        c.font = Font(name=FONT, bold=True, color="FFFFFF")
        c.fill = HEADER_FILL
        c.alignment = Alignment(wrap_text=True, vertical="center")
        ws.column_dimensions[get_column_letter(i)].width = width
    ws.freeze_panes = "C2" if first else "A2"
    return ws


def _style_rows(ws):
    for row in ws.iter_rows(min_row=2):
        for c in row:
            c.font = Font(name=FONT, size=10)
            c.alignment = Alignment(wrap_text=True, vertical="top")
    if ws.max_row > 1:
        ws.auto_filter.ref = ws.dimensions


def _round_scores(ws, name: str, rnd: str, g: RoundGrade):
    """Criterion averages behind a round's weighted score, then the score itself."""
    for a in g.criteria:
        ws.append([name, rnd, a.criterion, a.weight / 100, a.rated, a.average])
        ws.cell(row=ws.max_row, column=4).number_format = "0%"
        ws.cell(row=ws.max_row, column=6).number_format = "0.00"
    if g.weighted_score is not None:
        label = "Weighted score" + ("" if g.complete else " (provisional: not all questions rated)")
        ws.append([name, rnd, label, None, sum(a.rated for a in g.criteria), g.weighted_score])
        ws.cell(row=ws.max_row, column=6).number_format = "0.00"


def build_report(req: ExportRequest) -> bytes:
    wb = Workbook()
    ws = _sheet(wb, "Candidates", CANDIDATE_COLUMNS, first=True)
    crit = _sheet(wb, "Criterion Scores", [("Candidate", 22), ("Criterion", 32), ("Type", 8), ("Weight %", 9), ("Score (0-10)", 11), ("Evidence", 80)])
    notes = _sheet(wb, "Interview Notes", [("Candidate", 22), ("Round", 7), ("#", 5), ("Question", 70), ("JD criterion", 28), ("Score (1-5)", 10), ("Comment", 60)])
    iscores = _sheet(wb, "Interview Scores", [("Candidate", 22), ("Round", 7), ("JD criterion", 32), ("Weight %", 9), ("Questions rated", 10), ("Average (1-5)", 11)])

    cands = sorted(req.candidates, key=lambda c: (c.rank is None, c.rank or 0, -(c.result.match_pct if c.result else 0)))
    for c in cands:
        r = c.result
        p = r.profile if r else None
        name = p.name if p else c.filename
        row = [
            c.rank, name, p.email if p else None, p.phone if p else None, p.location if p else None,
            p.total_experience_years if p else None, p.current_title if p else None,
            ", ".join(p.skills[:15]) if p else None, (r.match_pct / 100) if r else None,
            r.recommendation if r else "Not screened", ", ".join(r.must_have_gaps) if r else None,
            _bullets(r.strengths) if r else None, _bullets(r.gaps) if r else None, r.summary if r else None,
        ]
        for rnd in ROUNDS:
            g = c.rounds.get(rnd)
            row += [g.weighted_score if g else None, g.decision if g else None, g.comments if g else None]
        row += [c.status, c.filename]
        ws.append(row)
        ws.cell(row=ws.max_row, column=_COL["Match %"]).number_format = "0.0%"
        for rnd in ROUNDS:
            ws.cell(row=ws.max_row, column=_COL[f"{rnd} score (1-5)"]).number_format = "0.00"
        if r:
            ws.cell(row=ws.max_row, column=_COL["Recommendation"]).fill = PatternFill("solid", fgColor=REC_FILL[r.recommendation])
            for s in r.criterion_scores:
                crit.append([name, s.criterion, s.type, s.weight / 100, s.score, s.evidence])
                crit.cell(row=crit.max_row, column=4).number_format = "0%"
        for rnd in ROUNDS:
            g = c.rounds.get(rnd)
            if g:
                for i, q in enumerate(g.questions, 1):
                    if q.score or q.comment:
                        notes.append([name, rnd, i, q.question, q.criterion or UNMAPPED, q.score, q.comment])
                _round_scores(iscores, name, rnd, g)

    for sheet in (ws, crit, notes, iscores):
        _style_rows(sheet)

    info = wb.create_sheet("About")
    info["A1"] = f"Candidate report{': ' + req.job_title if req.job_title else ''}"
    info["A1"].font = Font(name=FONT, bold=True, size=14)
    info["A2"] = f"Generated {date.today().isoformat()} by HR AI Assistant (local model). AI scores are a screening aid; review before deciding."
    info["A2"].font = Font(name=FONT, size=10, italic=True)
    info.column_dimensions["A"].width = 110

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()
