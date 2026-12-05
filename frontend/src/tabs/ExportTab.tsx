import { useState } from 'react'
import { downloadExcel, exportRows, printView, rowsAsTsv } from '../actions'
import { Button, Card, Empty, ErrorText, PageHeader, Pill, RecBadge, StatusBadge, SuccessText, useAction } from '../components/ui'
import { roundScore } from '../interviewScore'
import { candidateName, useStore } from '../store'
import { ROUND_LABEL, ROUNDS, type Round } from '../types'

/** The sheets backend/app/excel.py writes. */
const SHEETS: [string, string][] = [
  ['Summary', 'job, date generated, candidate and verdict counts'],
  ['Candidates', 'one row per candidate in ranking order: verdict, match %, status, round scores and decisions, then summary, strengths, gaps, red flags and contact details'],
  ['Criterion Scores', 'each screening criterion with its score and the resume evidence'],
  ['Interview Notes', 'rated questions with scores and your notes'],
  ['Interview Scores', 'the criterion averages behind each round score'],
]

const SUBTITLE = 'Download the candidate report as Excel: details, screening scores, evidence and interview notes. Nothing is stored on the server, so download before closing the tab.'

export function ExportTab() {
  useStore() // subscribe: rows and round scores below read the latest grades, questions and criteria
  const rows = exportRows()
  const { run, error, busy, pending, done } = useAction()
  const [copied, setCopied] = useState(false)
  const [copyError, setCopyError] = useState<string | null>(null)
  const screened = rows.filter((r) => r.candidate.result && r.rank)
  const copy = async () => {
    setCopyError(null)
    try {
      await navigator.clipboard.writeText(rowsAsTsv())
      setCopied(true)
      setTimeout(() => setCopied(false), 2500)
    } catch {
      setCopyError("Couldn't copy to the clipboard. Allow clipboard access for this page, or use the Excel report instead.")
    }
  }
  if (!rows.length) return <div className="space-y-5"><PageHeader title="Export" subtitle={SUBTITLE} /><Empty title="Nothing to export yet" action={<Button onClick={() => useStore.getState().setTab('candidates')}>Go to Candidates</Button>}>Add and screen candidates. Their results, interview scores and notes are collected here for download.</Empty></div>
  return (
    <div className="space-y-5">
      <PageHeader title="Export" subtitle={SUBTITLE} />
      <div className="grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card title="Consolidated Excel report">
          <p className="text-sm text-slate-600">One .xlsx file for all {rows.length} candidates, ready to filter and share. It contains:</p>
          <ul className="mt-2 space-y-1 text-sm text-slate-700">
            {SHEETS.map(([name, what]) => <li key={name}><span className="font-medium">{name}</span><span className="text-slate-500">: {what}</span></li>)}
          </ul>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Button disabled={busy} loading={pending} onClick={() => run(downloadExcel, (name) => `Downloaded ${name}`)}>Download Excel report</Button>
          </div>
          <ErrorText error={error} />
          <SuccessText message={done} />
        </Card>

        <div className="space-y-5">
          <Card title="Individual candidate reports">
            {screened.length ? (
              <>
                <p className="mb-2 text-sm text-slate-600">A printable PDF per screened candidate: profile, criteria scores with evidence, strengths and gaps.</p>
                <ul className="divide-y divide-slate-100">
                  {screened.map(({ candidate: c, rank }) => (
                    <li key={c.id} className="flex items-center gap-3 py-1.5">
                      <span className="w-7 text-xs tabular-nums text-slate-400">#{rank}</span>
                      <span className="min-w-0 flex-1 text-sm font-medium text-slate-800 wrap-anywhere">{candidateName(c)}</span>
                      <Button variant="secondary" size="sm" onClick={() => printView({ kind: 'candidate', id: c.id })}>PDF</Button>
                    </li>
                  ))}
                </ul>
              </>
            ) : <p className="text-sm text-slate-500">Screen candidates first; each screened candidate gets a PDF report.</p>}
          </Card>
          <Card title="Copy summary table">
            <p className="text-sm text-slate-600">Copies the preview below as plain rows to paste into an email or spreadsheet.</p>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <Button variant="secondary" onClick={copy}>Copy as table</Button>
              {copied && <span role="status" className="text-sm text-emerald-700">✓ Copied {rows.length} row{rows.length > 1 ? 's' : ''}</span>}
            </div>
            <ErrorText error={copyError} />
          </Card>
        </div>
      </div>

      <section aria-labelledby="preview-title" className="rounded-xl border border-slate-200 bg-slate-50/60 p-5">
        <div className="mb-3">
          <h2 id="preview-title" className="text-base font-semibold text-slate-900">Report preview</h2>
          <p className="mt-0.5 text-sm text-slate-500">
            {rows.length} candidate{rows.length > 1 ? 's' : ''} in ranking order, unscreened last. The Excel file adds contact details, criteria scores with evidence, and interview notes.
          </p>
          <p className="mt-1 text-xs text-slate-400 lg:hidden">Scroll the table sideways to see interview rounds and status.</p>
        </div>
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full min-w-[56rem] text-sm">
            <thead className="bg-slate-50"><tr className="text-left text-xs font-medium text-slate-500">
              <th className="sticky left-0 z-[1] bg-slate-50 px-3 py-2 font-medium">Candidate</th>
              <th className="px-3 py-2 text-right font-medium">Rank</th>
              <th className="px-3 py-2 text-right font-medium">Match</th>
              <th className="px-3 py-2 font-medium">Verdict</th>
              {ROUNDS.map((r) => <th key={r} className="px-3 py-2 font-medium" title={ROUND_LABEL[r]}>{r} interview</th>)}
              <th className="px-3 py-2 font-medium">Status</th>
            </tr></thead>
            <tbody>
              {rows.map(({ candidate: c, rank, status }) => (
                <tr key={c.id} className="border-t border-slate-100 align-top">
                  <td className="sticky left-0 z-[1] max-w-44 bg-white px-3 py-2.5 shadow-[1px_0_0_var(--color-slate-100)] md:max-w-none">
                    <div className="font-medium text-slate-900 wrap-anywhere">{candidateName(c)}</div>
                    {c.result?.profile.current_title && <div className="text-xs text-slate-500 wrap-break-word">{c.result.profile.current_title}</div>}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-slate-600">{rank ? `#${rank}` : '—'}</td>
                  <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{c.result ? `${Math.round(c.result.match_pct)}%` : '—'}</td>
                  <td className="px-3 py-2.5">{c.result ? <RecBadge rec={c.result.recommendation} /> : <span className="text-slate-400">—</span>}</td>
                  {ROUNDS.map((r) => <td key={r} className="px-3 py-2.5"><RoundCell candidateId={c.id} round={r} /></td>)}
                  <td className="px-3 py-2.5"><StatusBadge status={status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}

/** Round score (same numbers as the Interviews tab), whether it is provisional, and the decision. */
function RoundCell({ candidateId, round }: { candidateId: string; round: Round }) {
  const { grades, questions, criteria } = useStore()
  const g = grades[candidateId]?.[round]
  if (!g) return <span className="text-slate-400">—</span>
  const { weighted, complete } = roundScore(questions[round] ?? [], g, criteria)
  return (
    <div className="space-y-1">
      {weighted == null
        ? <div className="text-xs text-slate-400">Not rated</div>
        : <div className="tabular-nums"><span className="font-semibold">{weighted.toFixed(2)}</span><span className="text-slate-500">/5</span>
          {!complete && <span className="ml-1 text-xs text-amber-700">provisional</span>}</div>}
      {g.decision && <Pill tone={g.decision === 'Proceed' ? 'emerald' : 'rose'}>{g.decision}</Pill>}
    </div>
  )
}
