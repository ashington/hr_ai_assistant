import { useState } from 'react'
import { downloadExcel, exportRows, rowsAsTsv } from '../actions'
import { Button, Card, Empty, ErrorText, PageHeader, Pill, RecBadge, useAction } from '../components/ui'
import { roundScore } from '../interviewScore'
import { candidateName, useStore } from '../store'
import { ROUND_LABEL, ROUNDS, type Round } from '../types'

const SUBTITLE = 'Download the candidate report as Excel: details, screening scores, evidence and interview notes. Nothing is stored on the server, so download before closing the tab.'

export function ExportTab() {
  useStore() // subscribe: rows and round scores below read the latest grades, questions and criteria
  const rows = exportRows()
  const { run, error, busy } = useAction()
  const [copied, setCopied] = useState(false)
  if (!rows.length) return <div className="space-y-5"><PageHeader title="Export" subtitle={SUBTITLE} /><Empty>No candidates yet.</Empty></div>
  return (
    <div className="space-y-5">
      <PageHeader title="Export" subtitle={SUBTITLE} />
      <Card>
        <div className="flex flex-wrap items-center gap-3">
          <Button disabled={busy} onClick={() => run(downloadExcel)}>Download Excel</Button>
          <Button variant="secondary" onClick={async () => { await navigator.clipboard.writeText(rowsAsTsv()); setCopied(true); setTimeout(() => setCopied(false), 1500) }}>
            {copied ? 'Copied ✓' : 'Copy as table'}
          </Button>
        </div>
        <ErrorText error={error} />
      </Card>

      <section aria-labelledby="preview-title" className="rounded-xl border border-slate-200 bg-slate-50/60 p-5">
        <div className="mb-3">
          <h2 id="preview-title" className="text-base font-semibold text-slate-900">Report preview</h2>
          <p className="mt-0.5 text-sm text-slate-500">
            {rows.length} candidate{rows.length > 1 ? 's' : ''} in ranking order, unscreened last. The Excel file adds contact details, criteria scores with evidence, and interview notes.
          </p>
        </div>
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full min-w-[56rem] text-sm">
            <thead className="bg-slate-50"><tr className="text-left text-xs font-medium text-slate-500">
              <th className="px-3 py-2 font-medium">Candidate</th>
              <th className="px-3 py-2 text-right font-medium">Rank</th>
              <th className="px-3 py-2 text-right font-medium">Match</th>
              <th className="px-3 py-2 font-medium">Verdict</th>
              {ROUNDS.map((r) => <th key={r} className="px-3 py-2 font-medium" title={ROUND_LABEL[r]}>{r} interview</th>)}
              <th className="px-3 py-2 font-medium">Status</th>
            </tr></thead>
            <tbody>
              {rows.map(({ candidate: c, rank, status }) => (
                <tr key={c.id} className="border-t border-slate-100 align-top">
                  <td className="px-3 py-2.5">
                    <div className="font-medium text-slate-900 wrap-anywhere">{candidateName(c)}</div>
                    {c.result?.profile.current_title && <div className="text-xs text-slate-500 wrap-break-word">{c.result.profile.current_title}</div>}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-slate-600">{rank ? `#${rank}` : '—'}</td>
                  <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{c.result ? `${Math.round(c.result.match_pct)}%` : '—'}</td>
                  <td className="px-3 py-2.5">{c.result ? <RecBadge rec={c.result.recommendation} /> : <span className="text-slate-400">—</span>}</td>
                  {ROUNDS.map((r) => <td key={r} className="px-3 py-2.5"><RoundCell candidateId={c.id} round={r} /></td>)}
                  <td className="px-3 py-2.5 text-xs text-slate-600">{status}</td>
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
