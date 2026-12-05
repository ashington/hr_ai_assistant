/**
 * Interview round scoring: the single implementation. The UI shows these numbers and the
 * Excel export sends them unchanged (backend/app/excel.py only writes them), so they always match.
 *
 * Weighted score = Σ(criterion average × JD weight) / Σ(JD weights of criteria with ≥1 rated question)
 * where a criterion's average is the mean of its rated question scores (1–5).
 * Unrated questions and questions not mapped to a JD criterion are left out.
 */
import type { Criterion, Question, RoundGrade, Score } from './types'

export const SCORES: Score[] = [1, 2, 3, 4, 5]
export const SCORE_LABEL: Record<Score, string> = {
  1: 'Poor',
  2: 'Below expectations',
  3: 'Meets expectations',
  4: 'Good',
  5: 'Excellent',
}

export const isScore = (v: unknown): v is Score => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 5

const key = (name: string) => name.toLowerCase().split(/\s+/).filter(Boolean).join(' ')

/** The JD criterion a question counts towards, or undefined if it isn't (or no longer is) one of them. */
export function questionCriterion(q: Question, criteria: Criterion[]): Criterion | undefined {
  if (!q.criterion) return undefined
  const k = key(q.criterion)
  return criteria.find((c) => key(c.name) === k)
}

export interface CriterionAverage { criterion: string; weight: number; rated: number; average: number }

export interface RoundScore {
  /** null = no rated question maps to a weighted JD criterion ("Not yet rated") */
  weighted: number | null
  criteria: CriterionAverage[]
  rated: number
  total: number
  /** every question has a score; otherwise the weighted score is provisional */
  complete: boolean
  /** questions with no valid JD criterion: flagged in the UI, never counted */
  unmapped: number
  /** question text -> the JD criterion name it counts towards (absent = unmapped) */
  criterionOf: Map<string, string>
}

/** Rounds half up to 2 decimals (EPSILON stops 4.275 rounding down from float error). */
export const round2 = (x: number) => Math.round((x + Number.EPSILON) * 100) / 100

export function roundScore(questions: Question[], grade: RoundGrade, criteria: Criterion[]): RoundScore {
  const byCriterion = new Map<string, { c: Criterion; scores: number[] }>()
  let rated = 0
  let unmapped = 0
  const criterionOf = new Map<string, string>()
  for (const q of questions) {
    const s = grade.questions[q.question]?.score
    if (isScore(s)) rated++
    const c = questionCriterion(q, criteria)
    if (!c) { unmapped++; continue }
    criterionOf.set(q.question, c.name)
    if (!isScore(s)) continue
    const entry = byCriterion.get(c.name) ?? { c, scores: [] }
    entry.scores.push(s)
    byCriterion.set(c.name, entry)
  }
  // JD order, so the breakdown reads like the criteria list
  const means = criteria
    .filter((c) => byCriterion.has(c.name))
    .map((c) => {
      const scores = byCriterion.get(c.name)!.scores
      return { c, n: scores.length, mean: scores.reduce((a, b) => a + b, 0) / scores.length }
    })
  const totalWeight = means.reduce((a, m) => a + m.c.weight, 0)
  const weightedSum = means.reduce((a, m) => a + m.mean * m.c.weight, 0)  // exact means; rounding is for display only
  return {
    weighted: totalWeight > 0 ? round2(weightedSum / totalWeight) : null,
    criteria: means.map((m) => ({ criterion: m.c.name, weight: m.c.weight, rated: m.n, average: round2(m.mean) })),
    rated,
    total: questions.length,
    complete: questions.length > 0 && rated === questions.length,
    unmapped,
    criterionOf,
  }
}
