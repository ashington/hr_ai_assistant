import { useState } from 'react'
import { compareCandidates, printView } from '../actions'
import { Button, Card, Empty, ErrorText, PageHeader, RecBadge, SuccessText, useAction } from '../components/ui'
import { candidateName, useStore } from '../store'
import { rankingSummary, reasonColumns } from '../compareSummary'
import type { Candidate, RankedCandidate } from '../types'

export function CompareTab() {
  const { candidates, comparison } = useStore()
  const screened = candidates.filter((c) => c.result)
  const [picked, setPicked] = useState<string[]>(() => screened.map((c) => c.id))
  const { run, error, busy, pending, done } = useAction()
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))
  const valid = picked.filter((id) => screened.some((c) => c.id === id))
  // Same rule as backend compare.display_names: add the file name when two candidates share a name.
  const nameKey = (c: Candidate) => candidateName(c).trim().toLowerCase()
  const label = (c: Candidate) => (screened.filter((x) => nameKey(x) === nameKey(c)).length > 1 ? `${candidateName(c)} (${c.filename})` : candidateName(c))

  if (screened.length < 2) return (
    <div><PageHeader title="Compare & rank" subtitle="Side-by-side ranking of screened candidates." />
      <Empty title="Not enough candidates to compare" action={<Button onClick={() => useStore.getState().setTab('candidates')}>Go to Candidates</Button>}>
        Screen at least 2 candidates. They then show up here, ranked by match with reasons for and against.
      </Empty></div>
  )
  return (
    <div className="space-y-5">
      <PageHeader title="Compare & rank" subtitle="Pick two or more screened candidates. Ranking uses the match score; each candidate gets reasons why they fit and why not." />
      <Card title="Who to compare" actions={
        <>
          <Button variant="ghost" onClick={() => setPicked(valid.length === screened.length ? [] : screened.map((c) => c.id))}>
            {valid.length === screened.length ? 'Select none' : 'Select all'}
          </Button>
          <Button disabled={busy || valid.length < 2} loading={pending} onClick={() => run(() => compareCandidates(valid), 'Ranking updated.')}>Compare {valid.length}</Button>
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
        <SuccessText message={done} />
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

/** One reasons section: the first three, then "View more" for the rest (each section opens on its
 * own). Hidden when empty. Reasons are shown in full and wrap; nothing is cut off. When it's the
 * only section (`solo`), its reasons fill the row in two columns on wide screens, read left to right. */
function Reasons({ title, items, tone, expandAll, solo }: { title: string; items: string[]; tone: 'fit' | 'unfit'; expandAll?: boolean; solo?: boolean }) {
  const [open, setOpen] = useState(false)
  if (!items.length) return null
  const shown = open || expandAll ? items : items.slice(0, SHOWN)
  const extra = items.length - SHOWN
  return (
    <section className="min-w-0">
      <h4 className={`mb-1.5 text-xs font-semibold uppercase tracking-wide ${tone === 'fit' ? 'text-emerald-700' : 'text-rose-700'}`}>{title}</h4>
      <ul className={`grid gap-y-1.5 text-sm leading-snug text-slate-700 ${solo ? 'gap-x-8 @2xl:grid-cols-2 print:grid-cols-2' : ''}`}>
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
  const both = reasonColumns(r) === 2
  const fit = <Reasons key="fit" title="Why fit" items={r.fit_reasons ?? []} tone="fit" expandAll={expandAll} solo={!both} />
  const unfit = <Reasons key="unfit" title="Why not fit" items={r.unfit_reasons ?? []} tone="unfit" expandAll={expandAll} solo={!both} />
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
      {/* Same rules for every candidate. Both sections: two equal columns, stacked (same order) when
          narrow. One section: the full width. Not a fit leads with Why not fit. */}
      <div className={`mt-2 @md:pl-9 ${both ? 'grid gap-x-8 gap-y-4 @2xl:grid-cols-2 @2xl:divide-x @2xl:divide-slate-100 print:grid-cols-2 [&>section+section]:@2xl:pl-8' : ''}`}>
        {r.recommendation === 'Not a fit' ? [unfit, fit] : [fit, unfit]}
      </div>
    </li>
  )
}

const VERDICT_TILE: Record<RankedCandidate['recommendation'], { box: string; text: string; bar: string }> = {
  'Strong fit': { box: 'border-emerald-200 bg-emerald-50', text: 'text-emerald-800', bar: 'bg-emerald-500' },
  'Possible fit': { box: 'border-amber-200 bg-amber-50', text: 'text-amber-800', bar: 'bg-amber-400' },
  'Not a fit': { box: 'border-rose-200 bg-rose-50', text: 'text-rose-800', bar: 'bg-rose-400' },
}

/** The ranking at a glance, in three separate parts: who's on top, how the verdicts split, and who
 * to interview. Built from the same rows as the list below, so order and verdicts always match. */
function RankingSummary({ ranking, text }: { ranking: RankedCandidate[]; text: string }) {
  const s = rankingSummary(ranking)
  if (!s.top) return <p className="rounded-lg bg-indigo-50 p-4 text-sm text-indigo-950">{text}</p>
  const label = 'text-xs font-semibold uppercase tracking-wide text-slate-500'
  return (
    <div className="grid gap-4 @2xl:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_minmax(0,1fr)] print:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_minmax(0,1fr)]">
      <section className="min-w-0 rounded-lg border border-indigo-200 bg-indigo-50 p-4" aria-label="Top candidate">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-indigo-700">Top candidate</h3>
        <p className="mt-1 text-lg font-semibold text-slate-900 wrap-break-word">{s.top.name}</p>
        <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-slate-700">
          <span className="text-2xl font-bold tabular-nums text-indigo-700">{Math.round(s.top.match_pct)}%</span>
          <span>match</span>
          <RecBadge rec={s.top.recommendation} />
        </p>
        {s.tiedWith && <p className="mt-2 text-xs text-indigo-900">Tied on match % with {s.tiedWith.name}, ranked second.</p>}
      </section>

      <section className="min-w-0 rounded-lg border border-slate-200 p-4" aria-label="Fit distribution">
        <h3 className={label}>Fit distribution <span className="font-normal normal-case tracking-normal">· {s.total} compared</span></h3>
        <div className="mt-2 grid grid-cols-3 gap-2">
          {s.counts.map(({ verdict, count }) => (
            <div key={verdict} className={`rounded-lg border px-3 py-2 ${VERDICT_TILE[verdict].box}`}>
              <div className={`text-2xl font-bold tabular-nums ${VERDICT_TILE[verdict].text}`}>{count}</div>
              <div className={`text-xs font-medium ${VERDICT_TILE[verdict].text}`}>{verdict}</div>
            </div>
          ))}
        </div>
        <div className="mt-3 flex h-2 overflow-hidden rounded-full bg-slate-100" aria-hidden>
          {s.counts.map(({ verdict, count }) => count > 0 && (
            <div key={verdict} className={VERDICT_TILE[verdict].bar} style={{ width: `${(count / s.total) * 100}%` }} />
          ))}
        </div>
      </section>

      <section className="min-w-0 rounded-lg border border-slate-200 p-4" aria-label="Recommended for interview">
        <h3 className={label}>Recommended for interview</h3>
        {s.interview.length ? (
          <>
            <ol className="mt-2 space-y-1 text-sm">
              {s.interview.map((r) => (
                <li key={r.candidate_id} className="flex gap-2">
                  <span className="w-7 shrink-0 tabular-nums text-slate-400">#{r.rank}</span>
                  <span className="min-w-0 font-medium text-slate-900 wrap-break-word">{r.name}</span>
                </li>
              ))}
            </ol>
            <p className="mt-2 text-xs text-slate-500">Highest-ranked Strong or Possible fits (up to 3).</p>
          </>
        ) : <p className="mt-2 text-sm text-slate-600">None yet: no candidate is a Strong or Possible fit.</p>}
      </section>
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
      <RankingSummary ranking={rows.map((x) => x.r)} text={comparison.summary} />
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
