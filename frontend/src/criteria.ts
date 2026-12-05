import type { Criterion, CriterionType } from './types'

/** The one wording for criterion types, used on every page. */
export const TYPE_LABEL: Record<CriterionType, string> = { must: 'Must-have', nice: 'Nice-to-have' }

export interface RowCheck {
  /** the criterion is ignored when screening (no name, or same name as an earlier one) or can't be saved */
  error?: string
  /** counts, but probably not what was meant */
  warning?: string
}

const key = (n: string) => n.toLowerCase().split(/\s+/).filter(Boolean).join(' ')

/**
 * Explains the criteria as screening will use them (backend scoring.normalize_weights): unnamed
 * criteria are dropped, a repeated name keeps only the first, and weights are scaled to total 100%.
 * Nothing here changes the criteria; it only says what will happen and what to fix.
 */
export function checkCriteria(criteria: Criterion[]) {
  const first = new Map<string, number>()
  const rows: RowCheck[] = criteria.map((c, i) => {
    const k = key(c.name)
    const w = Number(c.weight)
    if (!k) return { error: 'Add a name. Criteria without a name are ignored when screening.' }
    if (first.has(k)) return { error: `Same name as criterion ${first.get(k)! + 1}. Only the first one is used.` }
    first.set(k, i)
    if (!Number.isFinite(w) || w < 0) return { error: 'Enter a weight of 0 or more.' }
    if (w === 0) return { warning: "Weight is 0, so this criterion won't affect the match %." }
    return {}
  })
  const used = criteria.filter((_, i) => !rows[i].error)
  const total = used.reduce((s, c) => s + Number(c.weight), 0)
  const totalOk = Math.abs(total - 100) < 0.5
  const counts = { must: used.filter((c) => c.type === 'must').length, nice: used.filter((c) => c.type === 'nice').length }
  let totalNote = ''
  if (!used.length) totalNote = 'No usable criteria yet.'
  else if (total <= 0) totalNote = 'All weights are 0, so every criterion will count equally.'
  else if (!totalOk) totalNote = `Weights add up to ${fmt(total)}%. When screening they're scaled to 100% (a ${fmt(Number(used[0].weight))}% weight counts as ${fmt(Number(used[0].weight) * 100 / total)}%). Use "Make total 100%" to see the actual weights.`
  return {
    rows,
    /** sum of the weights of criteria that will be used */
    total,
    totalOk: used.length > 0 && totalOk,
    totalNote,
    /** criteria with problems that make them ignored or invalid */
    errorCount: rows.filter((r) => r.error).length,
    counts,
    noMustHave: used.length > 0 && counts.must === 0,
  }
}

export const fmt = (n: number) => String(Math.round(n * 10) / 10)
