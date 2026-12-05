import { useState } from 'react'
import { compareCandidates, printView } from '../actions'
import { Button, Card, Empty, ErrorText, PageHeader, RecBadge, useAction } from '../components/ui'
import { candidateName, useStore } from '../store'
import { rankingSummary, reasonColumns } from '../compareSummary'
import type { Candidate, RankedCandidate } from '../types'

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

/** One reasons section: the first three, then "View more" for the rest. Hidden when empty.
 * Reasons are shown in full and wrap; nothing is cut off. */
function Reasons({ title, items, tone, expandAll }: { title: string; items: string[]; tone: 'fit' | 'unfit'; expandAll?: boolean }) {
  const [open, setOpen] = useState(false)
  if (!items.length) return null
  const shown = open || expandAll ? items : items.slice(0, SHOWN)
  const extra = items.length - SHOWN
  return (
    <section className="min-w-0">
      <h4 className={`mb-1.5 text-xs font-semibold uppercase tracking-wide ${tone === 'fit' ? 'text-emerald-700' : 'text-rose-700'}`}>{title}</h4>
      <ul className="space-y-1.5 text-sm leading-snug text-slate-700">
        {shown.map((t) => (
          <li key={t} className="flex gap-2">
            <span aria-hidden className={`shrink-0 ${tone === 'fit' ? 'text-emerald-600' : 'text-rose-600'}`}>{tone === 'fit' ? '✓' : '✗'}</span>
            <span className="min-w-0 wrap-break-word">{t}</span>
          </li>
        ))}
      </ul>
      {extra > 0 && !expandAll && (
        <button type="button" className="mt-1.5 text-xs font-medium text-indigo-600 hover:underline print:hidden" aria-expanded={open}
          onClick={() => setOpen((o) => !o)}>
          {open ? 'View less' : `View more (${extra})`}
        </button>
      )}
    </section>
  )
}

function RankingRow({ r, expandAll }: { r: RankedCandidate; expandAll?: boolean }) {
  const fit = <Reasons key="fit" title="Why fit" items={r.fit_reasons ?? []} tone="fit" expandAll={expandAll} />
  const unfit = <Reasons key="unfit" title="Why not fit" items={r.unfit_reasons ?? []} tone="unfit" expandAll={expandAll} />
  const both = reasonColumns(r) === 2
  return (
    <li className="break-inside-avoid py-4 first:pt-0 last:pb-0">
      <div className="flex items-center gap-3">
        <span className="w-6 shrink-0 font-semibold tabular-nums text-slate-900">{r.rank}</span>
        <span className="min-w-0 flex-1 font-medium text-slate-900 wrap-break-word">{r.name}</span>
        <span className="ml-auto flex shrink-0 items-center gap-3">
          <span className="text-sm font-semibold tabular-nums text-slate-700">{Math.round(r.match_pct)}%</span>
          <RecBadge rec={r.recommendation} />
        </span>
      </div>
      {/* Both sections: two equal columns when there's room. One section: full width. */}
      <div className={`mt-2 @md:pl-9 ${both ? 'grid gap-x-8 gap-y-3 @2xl:grid-cols-2 print:grid-cols-2' : ''}`}>
        {r.recommendation === 'Not a fit' ? [unfit, fit] : [fit, unfit]}
      </div>
    </li>
  )
}

function SummaryBanner({ ranking, text }: { ranking: RankedCandidate[]; text: string }) {
  const s = rankingSummary(ranking)
  if (!s.top) return <p className="rounded-lg bg-indigo-50 p-4 text-sm text-indigo-950">{text}</p>
  const head = 'text-xs font-semibold uppercase tracking-wide text-indigo-700'
  return (
    <div className="grid gap-4 rounded-lg bg-indigo-50 p-4 text-sm text-indigo-950 @2xl:grid-cols-3 @2xl:gap-6 print:grid-cols-3">
      <div className="min-w-0">
        <div className={head}>Top candidate</div>
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-semibold wrap-break-word">{s.top.name}</span>
          <span className="tabular-nums">{Math.round(s.top.match_pct)}%</span>
          <RecBadge rec={s.top.recommendation} />
        </div>
        {s.tiedWith && <p className="mt-1 text-xs text-indigo-800">Same match % as {s.tiedWith.name} (ranked second).</p>}
      </div>
      <div className="min-w-0">
        <div className={head}>Fit distribution</div>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          {s.counts.map(({ verdict, count }) => (
            <span key={verdict} className="flex items-center gap-1"><span className="font-semibold tabular-nums">{count}</span><RecBadge rec={verdict} /></span>
          ))}
        </div>
        <p className="mt-1 text-xs text-indigo-800">of {s.total} compared</p>
      </div>
      <div className="min-w-0">
        <div className={head}>Interview first</div>
        {s.interview.length
          ? <ol className="mt-1 space-y-0.5">{s.interview.map((r) => <li key={r.candidate_id} className="wrap-break-word"><span className="tabular-nums text-indigo-700">#{r.rank}</span> {r.name}</li>)}</ol>
          : <p className="mt-1">No compared candidate is a Strong or Possible fit.</p>}
      </div>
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
    <div className="@container space-y-6">
      {comparison.notice && <p className="rounded-lg bg-amber-50 px-4 py-2 text-sm text-amber-900">{comparison.notice}</p>}
      {legacy && <p className="rounded-lg bg-amber-50 px-4 py-2 text-sm text-amber-900">This comparison was made before fit reasons were added. Press Compare again to see them.</p>}
      <SummaryBanner ranking={comparison.ranking} text={comparison.summary} />
      <ol className="divide-y divide-slate-200">
        {rows.map(({ r }) => <RankingRow key={r.candidate_id} r={r} expandAll={expandAll} />)}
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
