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
VERDICTS = ("Strong fit", "Possible fit", "Not a fit")
REC_FILL = {"Strong fit": "C6EFCE", "Possible fit": "FFEB9C", "Not a fit": "FFC7CE"}
LOW_FILL = PatternFill("solid", fgColor="FDE2E2")  # must-have scored 3/10 or less
TYPE_LABEL = {"must": "Must-have", "nice": "Nice-to-have"}  # same wording as the app
MAX_CELL = 32_000  # Excel's limit is 32,767 characters per cell

# Identity and ranking first, then the decision columns, then the detail, so the sheet scans left to right.
CANDIDATE_COLUMNS = [
    ("Rank", 7), ("Name", 24), ("Verdict", 13), ("Match %", 9), ("Status", 20),
    *[(f"{rnd} {field}", width) for rnd in ROUNDS for field, width in (("score (1-5)", 10), ("decision", 10), ("comments", 35))],
    ("Must-have gaps", 30), ("Summary", 60), ("Verdict note", 40), ("Strengths", 45), ("Gaps", 45), ("Red flags", 40),
    ("Current title", 26), ("Experience (yrs)", 11), ("Location", 18), ("Email", 28), ("Phone", 16),
    ("Key skills", 45), ("Education", 40), ("Certifications", 30), ("File", 26),
]
_COL = {name: i for i, (name, _) in enumerate(CANDIDATE_COLUMNS, 1)}


def _text(v):
    """Cell text, kept whole unless it is over Excel's per-cell limit (then marked, never silently cut)."""
    if isinstance(v, str) and len(v) > MAX_CELL:
        return v[:MAX_CELL] + " … (cut at Excel's cell limit)"
    return v


def _bullets(items: list[str]) -> str:
    return "\n".join(f"• {i}" for i in items)


def _sheet(wb: Workbook, title: str, columns: list[tuple[str, int]], freeze: str = "A2"):
    ws = wb.create_sheet(title)
    for i, (name, width) in enumerate(columns, 1):
        c = ws.cell(row=1, column=i, value=name)
        c.font = Font(name=FONT, bold=True, color="FFFFFF")
        c.fill = HEADER_FILL
        c.alignment = Alignment(wrap_text=True, vertical="center")
        ws.column_dimensions[get_column_letter(i)].width = width
    ws.row_dimensions[1].height = 30
    ws.freeze_panes = freeze
    return ws


def _append(ws, row: list):
    ws.append([_text(v) for v in row])


def _style_rows(ws):
    for row in ws.iter_rows(min_row=2):
        for c in row:
            c.font = Font(name=FONT, size=10)
            c.alignment = Alignment(wrap_text=True, vertical="top")
    if ws.max_row > 1:
        ws.auto_filter.ref = ws.dimensions


def _round_scores(ws, rank, name: str, rnd: str, g: RoundGrade):
    """Criterion averages behind a round's weighted score, then the score itself."""
    for a in g.criteria:
        _append(ws, [rank, name, rnd, a.criterion, a.weight / 100, a.rated, a.average])
        ws.cell(row=ws.max_row, column=5).number_format = "0%"
        ws.cell(row=ws.max_row, column=7).number_format = "0.00"
    if g.weighted_score is not None:
        label = "Weighted score" + ("" if g.complete else " (provisional: not all questions rated)")
        _append(ws, [rank, name, rnd, label, None, sum(a.rated for a in g.criteria), g.weighted_score])
        ws.cell(row=ws.max_row, column=4).font = Font(name=FONT, size=10, bold=True)
        ws.cell(row=ws.max_row, column=7).number_format = "0.00"


def _summary(ws, req: ExportRequest, cands):
    """First sheet: what the report is, for which job, when, and what is in it."""
    ws.column_dimensions["A"].width = 26
    ws.column_dimensions["B"].width = 90
    ws["A1"] = f"Candidate report{': ' + req.job_title if req.job_title else ''}"
    ws["A1"].font = Font(name=FONT, bold=True, size=16)
    ws["A2"] = f"Generated {date.today().strftime('%d %B %Y')} by HR AI Assistant (local model). AI scores are a screening aid; review before deciding."
    ws["A2"].font = Font(name=FONT, size=10, italic=True, color="555555")
    screened = [c for c in cands if c.result]
    rows = [
        ("Job", req.job_title or "Not set"),
        ("Candidates", f"{len(cands)} ({len(screened)} screened)"),
        *[(v, sum(1 for c in screened if c.result.recommendation == v)) for v in VERDICTS],
        None,
        ("Sheets", ""),
        ("Candidates", "One row per candidate in ranking order (unscreened last): verdict, match %, status, interview rounds, then details."),
        ("Criterion Scores", "Each screening criterion per candidate with its score (0-10) and the resume evidence. Low must-have scores are shaded."),
        ("Interview Notes", "Rated or commented interview questions with the score (1-5) and notes."),
        ("Interview Scores", "The JD criterion averages behind each round's weighted score."),
        None,
        ("Tip", "Every sheet has filters on its header row. Candidates are in the same order on every sheet."),
    ]
    r = 4
    for item in rows:
        if item:
            ws.cell(row=r, column=1, value=item[0]).font = Font(name=FONT, size=10, bold=True)
            c = ws.cell(row=r, column=2, value=item[1])
            c.font = Font(name=FONT, size=10)
            c.alignment = Alignment(wrap_text=True, vertical="top", horizontal="left")
            if item[0] in REC_FILL:
                ws.cell(row=r, column=1).fill = PatternFill("solid", fgColor=REC_FILL[item[0]])
        r += 1


def build_report(req: ExportRequest) -> bytes:
    wb = Workbook()
    summary = wb.active
    summary.title = "Summary"
    ws = _sheet(wb, "Candidates", CANDIDATE_COLUMNS, freeze="C2")
    crit = _sheet(wb, "Criterion Scores", [("Rank", 7), ("Candidate", 24), ("Criterion", 34), ("Type", 13), ("Weight %", 9), ("Score (0-10)", 11), ("Evidence", 80)], freeze="C2")
    notes = _sheet(wb, "Interview Notes", [("Rank", 7), ("Candidate", 24), ("Round", 7), ("#", 5), ("Question", 70), ("JD criterion", 28), ("Score (1-5)", 10), ("Comment", 60)], freeze="C2")
    iscores = _sheet(wb, "Interview Scores", [("Rank", 7), ("Candidate", 24), ("Round", 7), ("JD criterion", 34), ("Weight %", 9), ("Questions rated", 10), ("Average (1-5)", 11)], freeze="C2")

    # Same order as the app's ranking: ranked candidates by rank, then the rest.
    cands = sorted(req.candidates, key=lambda c: (c.rank is None, c.rank or 0, -(c.result.match_pct if c.result else 0)))
    for c in cands:
        r = c.result
        p = r.profile if r else None
        name = p.name if p else c.filename
        row = [c.rank, name, r.recommendation if r else None, (r.match_pct / 100) if r else None, c.status]
        for rnd in ROUNDS:
            g = c.rounds.get(rnd)
            row += [g.weighted_score if g else None, g.decision if g else None, g.comments if g else None]
        row += [
            ", ".join(r.must_have_gaps) if r else None, r.summary if r else None, r.recommendation_reason if r else None,
            _bullets(r.strengths) if r else None, _bullets(r.gaps) if r else None, _bullets(r.red_flags) if r else None,
            p.current_title if p else None, p.total_experience_years if p else None, p.location if p else None,
            p.email if p else None, p.phone if p else None,
            ", ".join(p.skills) if p else None, "; ".join(p.education) if p else None, "; ".join(p.certifications) if p else None,
            c.filename,
        ]
        _append(ws, row)
        ws.cell(row=ws.max_row, column=_COL["Match %"]).number_format = "0.0%"
        for rnd in ROUNDS:
            ws.cell(row=ws.max_row, column=_COL[f"{rnd} score (1-5)"]).number_format = "0.00"
        if r:
            ws.cell(row=ws.max_row, column=_COL["Verdict"]).fill = PatternFill("solid", fgColor=REC_FILL[r.recommendation])
            for s in r.criterion_scores:
                _append(crit, [c.rank, name, s.criterion, TYPE_LABEL.get(s.type, s.type), s.weight / 100, s.score, s.evidence])
                crit.cell(row=crit.max_row, column=5).number_format = "0%"
                if s.type == "must" and s.score <= 3:
                    crit.cell(row=crit.max_row, column=6).fill = LOW_FILL
        for rnd in ROUNDS:
            g = c.rounds.get(rnd)
            if g:
                for i, q in enumerate(g.questions, 1):
                    if q.score or q.comment:
                        _append(notes, [c.rank, name, rnd, i, q.question, q.criterion or UNMAPPED, q.score, q.comment])
                _round_scores(iscores, c.rank, name, rnd, g)

    for sheet in (ws, crit, notes, iscores):
        _style_rows(sheet)
    _summary(summary, req, cands)

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()
