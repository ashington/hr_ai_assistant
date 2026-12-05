import type { RankedCandidate, Recommendation } from './types'

export const VERDICTS: Recommendation[] = ['Strong fit', 'Possible fit', 'Not a fit']

/** The ranking summary split into parts for display. Uses the backend's ranking as is (order,
 * names, match %, verdicts); nothing is re-scored here. */
export function rankingSummary(ranking: RankedCandidate[]) {
  const [top, second] = ranking
  // All three verdicts, zeros included, so the distribution always reads the same way.
  const counts = VERDICTS.map((v) => ({ verdict: v, count: ranking.filter((r) => r.recommendation === v).length }))
  return {
    top: top ?? null,
    /** the runner-up when it has the same match % as the top candidate */
    tiedWith: top && second && second.match_pct === top.match_pct ? second : null,
    total: ranking.length,
    counts,
    /** up to three candidates who aren't "Not a fit", in rank order */
    interview: ranking.filter((r) => r.recommendation !== 'Not a fit').slice(0, 3),
  }
}

/** Whether the two reason sections sit side by side (only when both have content). */
export function reasonColumns(r: Pick<RankedCandidate, 'fit_reasons' | 'unfit_reasons'>): 1 | 2 {
  return (r.fit_reasons?.length ?? 0) > 0 && (r.unfit_reasons?.length ?? 0) > 0 ? 2 : 1
}
