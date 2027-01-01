import assert from 'node:assert/strict'
import { test } from 'node:test'
import { keepPace, newPace, type Pace } from '../app/lib/arena-pace.ts'

/** Runs for so many seconds at the rate each level can manage. */
function run(pace: Pace, seconds: number, rates: number[]): number {
  for (let ms = 0; ms < seconds * 1000;) {
    const frame = 1000 / rates[pace.level]!
    keepPace(pace, frame)
    ms += frame
  }
  return pace.level
}

test('a fast computer is left alone, also after a slow start and a stall', () => {
  const pace = newPace()
  run(pace, 4, [20])
  keepPace(pace, 5000)
  assert.equal(run(pace, 60, [60]), 0)
})

test('a slow one draws less until it keeps up', () => {
  assert.equal(run(newPace(), 60, [30, 50, 60]), 1)
  assert.equal(run(newPace(), 60, [15, 25, 40]), 2)
})

test('it goes back when drawing less doesn\'t help', () => {
  const pace = newPace()
  assert.equal(run(pace, 60, [30, 30, 30]), 0)
  assert.equal(pace.settled, true)
})

test('a slow spell passes, but it doesn\'t go up and down for ever', () => {
  const pace = newPace()
  assert.equal(run(pace, 20, [20, 30, 40]), 2)
  assert.equal(run(pace, 200, [60, 60, 60]), 0)
  run(pace, 3000, [30, 60, 60])
  assert.equal(pace.level, 1)
  assert.equal(pace.returns, 3)
})
