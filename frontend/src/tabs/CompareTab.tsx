import { useState } from 'react'
import { compareCandidates, printView } from '../actions'
import { Button, Card, Empty, ErrorText, PageHeader, RecBadge, useAction } from '../components/ui'
import { candidateName, useStore } from '../store'
import type { Candidate } from '../types'

export function CompareTab() {
  const { candidates, comparison } = useStore()
  const screened = candidates.filter((c) => c.result)
  const [picked, setPicked] = useState<string[]>(() => screened.map((c) => c.id))
  const { run, error, busy } = useAction()
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))
  const valid = picked.filter((id) => screened.some((c) => c.id === id))
  // Same rule as backend compare.display_names: add the file name when two candidates share a name.
  const nameKey = (c: Candidate) => candidateName(c).trim().toLowerCase()
  const label = (c: Candidate) => (screened.filter((x) => nameKey(x) === nameKey(c)).length > 1 ? `${candidateName(c)} (${c.filename})` : candidateName(c))

  if (screened.length < 2) return (
    <div><PageHeader title="Compare & rank" subtitle="Side-by-side ranking of screened candidates." />
      <Empty>Screen at least 2 candidates first (Candidates tab).</Empty></div>
  )
  return (
    <div className="space-y-5">
      <PageHeader title="Compare & rank" subtitle="Pick two or more screened candidates. Ranking uses the match score; each candidate gets reasons why they fit and why not." />
      <Card title="Who to compare" actions={
        <>
          <Button variant="ghost" onClick={() => setPicked(valid.length === screened.length ? [] : screened.map((c) => c.id))}>
            {valid.length === screened.length ? 'Select none' : 'Select all'}
          </Button>
          <Button disabled={busy || valid.length < 2} onClick={() => run(() => compareCandidates(valid))}>Compare {valid.length}</Button>
        </>
      }>
        <div className="flex flex-wrap gap-2">
          {screened.map((c) => (
            <label key={c.id} className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-sm ${valid.includes(c.id) ? 'border-indigo-400 bg-indigo-50' : 'border-slate-200'}`}>
              <input type="checkbox" checked={valid.includes(c.id)} onChange={() => toggle(c.id)} />
              {label(c)} <span className="text-slate-500">{Math.round(c.result!.match_pct)}%</span>
            </label>
          ))}
        </div>
        <ErrorText error={error} />
      </Card>
      {comparison && (
        <Card title="Ranking" actions={<Button variant="secondary" onClick={() => printView({ kind: 'compare' })}>PDF</Button>}>
          <ComparisonView />
        </Card>
      )}
    </div>
  )
}

const SHOWN = 3

/** One reasons section: the first three, then "View more" for the rest. Hidden when empty. */
function Reasons({ title, items, tone, expandAll }: { title: string; items: string[]; tone: 'fit' | 'unfit'; expandAll?: boolean }) {
  const [open, setOpen] = useState(false)
  if (!items.length) return null
  const shown = open || expandAll ? items : items.slice(0, SHOWN)
  const extra = items.length - SHOWN
  return (
    <div className="min-w-0">
      <h4 className={`mb-1 text-xs font-semibold uppercase tracking-wide ${tone === 'fit' ? 'text-emerald-700' : 'text-rose-700'}`}>{title}</h4>
      <ul className="space-y-1 text-sm text-slate-700">
        {shown.map((t) => (
          <li key={t} className="flex gap-2 wrap-anywhere">
            <span aria-hidden className={`mt-0.5 shrink-0 ${tone === 'fit' ? 'text-emerald-600' : 'text-rose-600'}`}>{tone === 'fit' ? '✓' : '✗'}</span>{t}
          </li>
        ))}
      </ul>
      {extra > 0 && !expandAll && (
        <button type="button" className="mt-1 text-xs font-medium text-indigo-600 hover:underline print:hidden" aria-expanded={open}
          onClick={() => setOpen((o) => !o)}>
          {open ? 'View less' : `View more (${extra})`}
        </button>
      )}
    </div>
  )
}

export function ComparisonView({ expandAll }: { expandAll?: boolean }) {
  const { candidates, comparison } = useStore()
  if (!comparison) return null
  const rows = comparison.ranking.map((r) => ({ r, c: candidates.find((c) => c.id === r.candidate_id) })).filter((x) => x.c?.result)
  const criteria = rows[0]?.c?.result?.criterion_scores.map((s) => s.criterion) ?? []
  const legacy = comparison.ranking.some((r) => !r.fit_reasons)
  return (
    <div className="space-y-6">
      {comparison.notice && <p className="rounded-lg bg-amber-50 px-4 py-2 text-sm text-amber-900">{comparison.notice}</p>}
      {legacy && <p className="rounded-lg bg-amber-50 px-4 py-2 text-sm text-amber-900">This comparison was made before fit reasons were added. Press Compare again to see them.</p>}
      <p className="rounded-lg bg-indigo-50 p-4 text-sm text-indigo-950">{comparison.summary}</p>
      <ol className="divide-y divide-slate-100">
        {rows.map(({ r }) => {
          const fit = <Reasons key="fit" title="Why fit" items={r.fit_reasons ?? []} tone="fit" expandAll={expandAll} />
          const unfit = <Reasons key="unfit" title="Why not fit" items={r.unfit_reasons ?? []} tone="unfit" expandAll={expandAll} />
          return (
            <li key={r.candidate_id} className="break-inside-avoid py-3">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="w-6 font-semibold tabular-nums">{r.rank}</span>
                <span className="min-w-0 flex-1 font-medium wrap-anywhere">{r.name}</span>
                <span className="tabular-nums text-slate-700">{Math.round(r.match_pct)}%</span>
                <RecBadge rec={r.recommendation} />
              </div>
              <div className="mt-2 grid gap-3 pl-9 sm:grid-cols-2">
                {r.recommendation === 'Not a fit' ? [unfit, fit] : [fit, unfit]}
              </div>
            </li>
          )
        })}
      </ol>
      <div className="avoid-break overflow-x-auto">
        <h3 className="mb-2 text-sm font-semibold">Criteria heatmap (score out of 10)</h3>
        <table className="text-xs">
          <thead>
            <tr><th className="p-1.5 text-left">Criterion</th>{rows.map(({ r }) => <th key={r.candidate_id} className="max-w-32 p-1.5 font-medium wrap-break-word">{r.name}</th>)}</tr>
          </thead>
          <tbody>
            {criteria.map((name) => (
              <tr key={name}>
                <td className="p-1.5 pr-4">{name}</td>
                {rows.map(({ r, c }) => {
                  const score = c!.result!.criterion_scores.find((s) => s.criterion === name)?.score ?? 0
                  const bg = score >= 7 ? 'bg-emerald-200' : score >= 4 ? 'bg-amber-200' : 'bg-rose-200'
                  return <td key={r.candidate_id} className={`p-1.5 text-center tabular-nums ${bg}`}>{score}</td>
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
