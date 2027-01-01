import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fitWithin } from '../app/lib/picture.ts'

test('a picture keeps its shape, gets no larger and is never empty', () => {
  assert.deepEqual(fitWithin(4032, 3024, 1024), { width: 1024, height: 768 })
  assert.deepEqual(fitWithin(3024, 4032, 1024), { width: 768, height: 1024 })
  assert.deepEqual(fitWithin(300, 200, 1024), { width: 300, height: 200 })
  assert.deepEqual(fitWithin(9000, 2, 1024), { width: 1024, height: 1 })
})
