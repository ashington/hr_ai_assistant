// Run with `npm test` (Node runs TypeScript directly; no test framework needed).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isScore, roundScore } from './interviewScore.ts'
import type { Criterion, Question, RoundGrade } from './types'

const C = (name: string, weight: number): Criterion => ({ name, type: 'must', weight })
const Q = (question: string, criterion: string | null): Question =>
  ({ question, category: 'x', criterion, expected_answer: '', what_good_looks_like: '', red_flags: [] })
const grade = (scores: Record<string, unknown>) => ({
  decision: null, comments: '',
  questions: Object.fromEntries(Object.entries(scores).map(([k, v]) => [k, { score: v, comment: '' }])),
}) as RoundGrade

const crit = [C('Python', 30), C('SQL', 25), C('Statistics', 20), C('Machine Learning', 25)]
const qs = [Q('p1', 'Python'), Q('p2', 'python '), Q('s1', 'SQL'), Q('s2', 'SQL'), Q('st', 'Statistics'), Q('ml', 'Machine Learning')]

test('averages per criterion, then weights by JD weight (spec example: 4.275 -> 4.28)', () => {
  const r = roundScore(qs, grade({ p1: 4, p2: 5, s1: 3, s2: 4, st: 4, ml: 5 }), crit)
  assert.equal(r.weighted, 4.28)
  assert.equal(r.complete, true)
  assert.deepEqual(r.criteria.map((a) => [a.criterion, a.rated, a.average]),
    [['Python', 2, 4.5], ['SQL', 2, 3.5], ['Statistics', 1, 4], ['Machine Learning', 1, 5]])
})

test('nothing rated is "Not yet rated" (null), not a division by zero', () => {
  const r = roundScore(qs, grade({}), crit)
  assert.equal(r.weighted, null)
  assert.equal(r.complete, false)
})

test('partial rating is provisional and only counts weights of evaluated criteria', () => {
  const r = roundScore(qs, grade({ p1: 4, ml: 2 }), crit)
  assert.equal(r.weighted, 3.09) // (4*30 + 2*25) / 55
  assert.deepEqual([r.complete, r.rated, r.total], [false, 2, 6])
})

test('unmapped and unknown criteria are flagged and not counted', () => {
  const r = roundScore([Q('a', 'Python'), Q('b', null), Q('c', 'Rust')], grade({ a: 3, b: 5, c: 5 }), crit)
  assert.deepEqual([r.weighted, r.unmapped, r.rated, r.complete], [3, 2, 3, true])
  assert.equal(roundScore([Q('b', null)], grade({ b: 5 }), crit).weighted, null)
})

test('zero total weight gives null, not NaN', () => {
  assert.equal(roundScore([Q('z', 'Z')], grade({ z: 4 }), [C('Z', 0)]).weighted, null)
})

test('only integers 1-5 count as scores (old Strong/Hire ratings ignored)', () => {
  for (const bad of ['Strong', 0, 6, 3.5, null, undefined]) assert.equal(isScore(bad), false)
  for (const ok of [1, 2, 3, 4, 5]) assert.equal(isScore(ok), true)
  const r = roundScore([Q('a', 'Python')], grade({ a: 'Strong' }), crit)
  assert.deepEqual([r.weighted, r.rated], [null, 0])
})
