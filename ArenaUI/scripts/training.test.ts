import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Channel, Pilot, TrainingStanding } from '../app/lib/api-types.ts'
import { formatLap } from '../app/lib/race-state.ts'
import { adjust, buildTraining, columnHeights, formatPackTime, formatScale, gapBeside, parsePackTime, parseScale } from '../app/lib/training.ts'

const channel: Channel = { id: 'c1', label: 'R1', band: 'Raceband', number: 1, frequency: 5658 }
const standing = (name: string, best: number | null, adjusted: number | null, up: number | null, down: number | null): TrainingStanding => ({
  pilotId: name, name, scale: best && adjusted ? best / adjusted : 1, packTimeSeconds: 120, laps: 1, packs: 1, position: adjusted ? 1 : null,
  bestSeconds: best, adjustedSeconds: adjusted, gapUpSeconds: up, gapDownSeconds: down,
})
const day = buildTraining([
  standing('ann', 26, 20, null, 0.5), standing('bob', 20.5, 20.5, 0.5, 0), standing('cat', 20.5, 20.5, 0, null), standing('dan', null, null, null, null),
], [{ id: 'ann', channel } as Pilot], [channel], ['#FF0000'])

test('a handicap makes the adjusted column taller than the real one, and a scale of 1 leaves them level', () => {
  const [ann, bob] = day
  const height = columnHeights(day)
  assert.ok(height(ann!.adjustedMs) > height(ann!.bestMs))
  assert.equal(height(bob!.adjustedMs), height(bob!.bestMs))
  assert.equal(height(day[3]!.adjustedMs), 0)
  assert.equal(ann!.color, '#ff0000')
})

test('gaps are told in words, both ways', () => {
  const both = (index: number): (string | undefined)[] => (['up', 'down'] as const).map(side => gapBeside(day, index, side)?.title)
  assert.deepEqual(both(0), ['Leading', 'Ahead of bob'])
  assert.deepEqual(both(1), ['Behind ann', 'Level with cat'])
  assert.deepEqual(both(2), ['Level with bob', 'Nobody behind'])
  assert.deepEqual(both(3), [undefined, undefined])
  assert.equal(gapBeside(day, 1, 'up')!.ms, 500)
})

test('a time with a half thousandth in binary rounds as it reads', () => {
  assert.equal(formatLap(buildTraining([standing('ann', 20.005, 20.005, null, null)], [], [], null)[0]!.bestMs), '20.01')
  assert.equal(formatLap(adjust(26000, 1.3)), '20.00')
})

test('scales and pack times can be typed', () => {
  assert.deepEqual(['1.3', '1,25', ' 3 ', '0.4', '3.1', '', 'x'].map(parseScale), [1.3, 1.25, 3, null, null, null, null])
  assert.deepEqual(['2:30', '2', '0:10', '60:00', '0:05', '2:75', '61', ''].map(parsePackTime), [150, 120, 10, 3600, null, null, null, null])
  assert.deepEqual([150, 65, 3600].map(formatPackTime), ['2:30', '1:05', '60:00'])
  assert.deepEqual([1, 1.3, 1.1500000000000001].map(formatScale), ['1', '1.3', '1.15'])
})
