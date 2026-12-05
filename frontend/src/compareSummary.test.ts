import assert from 'node:assert/strict'
import { test } from 'node:test'
import { rankingSummary, reasonColumns } from './compareSummary.ts'
import type { RankedCandidate, Recommendation } from './types'

const R = (name: string, match_pct: number, recommendation: Recommendation, rank: number): RankedCandidate =>
  ({ candidate_id: name, name, rank, match_pct, recommendation, fit_reasons: [], unfit_reasons: [] })

test('summary parts follow the given ranking', () => {
  const s = rankingSummary([R('Ann', 85, 'Strong fit', 1), R('Bob', 72, 'Possible fit', 2), R('Cy', 60, 'Possible fit', 3),
    R('Di', 61, 'Possible fit', 4), R('Ed', 10, 'Not a fit', 5)])
  assert.equal(s.top?.name, 'Ann')
  assert.equal(s.tiedWith, null)
  assert.equal(s.total, 5)
  assert.deepEqual(s.counts, [{ verdict: 'Strong fit', count: 1 }, { verdict: 'Possible fit', count: 3 }, { verdict: 'Not a fit', count: 1 }])
  assert.deepEqual(s.interview.map((r) => r.name), ['Ann', 'Bob', 'Cy'])
})

test('tie and nobody to interview', () => {
  const s = rankingSummary([R('Ann', 40, 'Not a fit', 1), R('Bob', 40, 'Not a fit', 2)])
  assert.equal(s.tiedWith?.name, 'Bob')
  assert.deepEqual(s.counts, [{ verdict: 'Strong fit', count: 0 }, { verdict: 'Possible fit', count: 0 }, { verdict: 'Not a fit', count: 2 }])
  assert.deepEqual(s.interview, [])
})

test('two columns only when both sections have reasons', () => {
  assert.equal(reasonColumns({ fit_reasons: ['a'], unfit_reasons: ['b'] }), 2)
  assert.equal(reasonColumns({ fit_reasons: ['a'], unfit_reasons: [] }), 1)
  assert.equal(reasonColumns({ fit_reasons: [], unfit_reasons: ['b'] }), 1)
  assert.equal(reasonColumns({}), 1)
})
