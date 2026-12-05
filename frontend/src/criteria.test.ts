import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checkCriteria } from './criteria.ts'
import type { Criterion } from './types'

const C = (name: string, weight: number, type: Criterion['type'] = 'must'): Criterion => ({ name, type, weight })

test('a clean set totals 100% with no problems', () => {
  const r = checkCriteria([C('Python', 60), C('SQL', 40, 'nice')])
  assert.equal(r.totalOk, true)
  assert.equal(r.totalNote, '')
  assert.equal(r.errorCount, 0)
  assert.deepEqual(r.counts, { must: 1, nice: 1 })
  assert.deepEqual(r.rows, [{}, {}])
})

test('rows that screening would drop are errors and leave the total', () => {
  const r = checkCriteria([C('Python', 50), C('  ', 20), C('python ', 30), C('SQL', -5)])
  assert.match(r.rows[1].error!, /Add a name/)
  assert.match(r.rows[2].error!, /Same name as criterion 1/)
  assert.match(r.rows[3].error!, /0 or more/)
  assert.equal(r.errorCount, 3)
  assert.equal(r.total, 50)
  assert.equal(r.totalOk, false)
})

test('totals other than 100 explain the scaling', () => {
  const r = checkCriteria([C('Python', 30), C('SQL', 30)])
  assert.equal(r.totalOk, false)
  assert.match(r.totalNote, /add up to 60%.*30% weight counts as 50%/)
})

test('zero weights and no must-haves are flagged but still used', () => {
  const r = checkCriteria([C('Python', 0, 'nice'), C('SQL', 0, 'nice')])
  assert.match(r.rows[0].warning!, /won't affect/)
  assert.match(r.totalNote, /count equally/)
  assert.equal(r.noMustHave, true)
  assert.equal(r.errorCount, 0)
})
