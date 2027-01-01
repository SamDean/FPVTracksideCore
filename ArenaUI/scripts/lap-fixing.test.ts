import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Channel, Detection, Race } from '../app/lib/api-types.ts'
import { addAt, differs, type Draft, effects, isEmpty, noDraft, parseRaceTime, type Row, rowsFor, split, standing, suggest, toggle, toSend, usualLap, withDraft } from '../app/lib/lap-fixing.ts'

const channels = [1, 2].map((n): Channel => ({ id: `c${n}`, label: `R${n}`, band: 'Raceband', number: n, frequency: 5621 + n * 37 }))
/** Lap-line crossings in seconds. Negative is one that doesn't count. */
function crossings(times: Record<string, number[]>, first = 0): Detection[] {
  return Object.entries(times).flatMap(([pilotId, all]) => {
    let number = first
    return all.map((at): Detection => ({ id: `${pilotId}${Math.abs(at)}`, pilotId, raceTimeMs: Math.abs(at) * 1000, isLapEnd: true, timingSystemIndex: 0, lapNumber: at > 0 ? number++ : number, valid: at > 0 }))
  })
}
const race = { id: 'r', eventType: 'Race', targetLaps: 3, pilots: [{ pilotId: 'ann', name: 'Ann', channel: channels[0] }, { pilotId: 'bob', name: 'Bob', channel: channels[1] }], laps: [], results: [] } as unknown as Race
const rows = (all: Detection[], draft: Draft = noDraft(), who = 'ann'): Row[] => rowsFor(who, withDraft(all, draft), draft)
const laps = (list: Row[]): (string | null)[] => list.map(({ lap, ms }) => lap === null ? null : `${lap}:${ms! / 1000}`)
const row = (list: Row[], id: string): Row => list.find(item => item.id === id)!

test('taking a crossing out joins the laps beside it, and putting it back splits them again', () => {
  const all = crossings({ ann: [1, 21, 25, 45] })
  assert.deepEqual(laps(rows(all)), ['0:1', '1:20', '2:4', '3:20'])
  const draft = toggle(noDraft(), row(rows(all), 'ann25'))
  assert.deepEqual(laps(rows(all, draft)), ['0:1', '1:20', null, '2:24'])
  assert.equal(isEmpty(toggle(draft, row(rows(all, draft), 'ann25'))), true)
  const old = crossings({ ann: [1, 21, -41, 61] })
  assert.deepEqual(laps(rows(old, toggle(noDraft(), row(rows(old), 'ann41')))), ['0:1', '1:20', '2:20', '3:20'])
})

test('a race counted from the first lap keeps its numbers', () => {
  assert.deepEqual(laps(rows(crossings({ ann: [20, 40] }, 1))), ['1:20', '2:20'])
})

test('a short lap suggests the crossing that leaves usual laps when it goes', () => {
  const late = crossings({ ann: [1, 21, 41, 45, 61, 81] })
  assert.deepEqual(suggest(rows(late), usualLap('ann', late)), [{ kind: 'take-out', id: 'ann45', ms: 4000 }])
  const early = crossings({ ann: [1, 21, 37, 41, 61, 81] })
  assert.deepEqual(suggest(rows(early), usualLap('ann', early)), [{ kind: 'take-out', id: 'ann37', ms: 4000 }])
})

test('a lap twice or three times the usual suggests splitting it, and an odd one nothing', () => {
  const twice = crossings({ ann: [1, 21, 41, 82, 102] })
  assert.deepEqual(suggest(rows(twice), usualLap('ann', twice)), [{ kind: 'split', id: 'ann82', parts: 2, ms: 41000 }])
  const odd = crossings({ ann: [1, 21, 41, 71, 91] })
  assert.deepEqual(suggest(rows(odd), usualLap('ann', odd)), [])
})

test('the usual lap is the pilot\'s own once there are enough, and nothing is said about too few', () => {
  const all = crossings({ ann: [1, 31], bob: [1, 21, 41, 61] })
  assert.equal(usualLap('bob', all), 20000)
  assert.equal(usualLap('ann', all), 20000)
  assert.equal(usualLap('ann', crossings({ ann: [1, 21] })), null)
  assert.deepEqual(suggest(rows(all), null), [])
})

test('splitting a lap makes equal parts, and the order of the race follows', () => {
  const all = crossings({ ann: [1, 21, 61], bob: [2, 24, 46] })
  const draft = split(noDraft(), 'ann', row(rows(all), 'ann61'), 2)
  assert.deepEqual(laps(rows(all, draft)), ['0:1', '1:20', '2:20', '3:20'])
  assert.deepEqual(standing(race, all, channels, null).pilots.map(({ id }) => id), ['bob', 'ann'])
  assert.deepEqual(standing(race, withDraft(all, draft), channels, null).pilots.map(({ id }) => id), ['ann', 'bob'])
})

test('what is sent is one correction, measured from the crossing before', () => {
  const all = crossings({ ann: [1, 21, 25, -45, 65], bob: [2] })
  let draft = toggle(toggle(noDraft(), row(rows(all), 'ann25')), row(rows(all), 'ann45'))
  draft = addAt(addAt(draft, 'ann', 55500), 'ann', 400)
  assert.deepEqual(toSend('ann', all, draft), { back: ['ann45'], correction: { pilotId: 'ann', invalidate: ['ann25'], add: [{ anchorDetectionId: 'ann45', offsetMs: 10500 }] }, early: [400] })
  assert.deepEqual(toSend('bob', all, draft), { back: [], correction: null, early: [] })
})

test('times are typed as on the race clock', () => {
  assert.equal(parseRaceTime('1:05.20'), 65200)
  assert.equal(parseRaceTime('65,2'), 65200)
  for (const wrong of ['', '1:75', 'soon', '1:2:3']) assert.equal(parseRaceTime(wrong), null)
})

test('the effect starts from the saved result, and one the laps don\'t back is pointed out', () => {
  const all = crossings({ ann: [1, 21, 61], bob: [2, 24, 46, 70] })
  const view = (draft: Draft = noDraft()): ReturnType<typeof standing> => standing(race, withDraft(all, draft), channels, null)
  const result = (pilotId: string, position: number, dnf = false) => ({ pilotId, name: pilotId, position, points: 0, lapsFinished: 0, timeSeconds: 0, dnf })
  const flown = [result('bob', 1), result('ann', 2, true)], byHand = [result('ann', 1), result('bob', 2)]
  assert.equal(differs(view(), flown), false)
  assert.equal(differs(view(), byHand), true)
  const after = view(split(noDraft(), 'ann', row(rows(all), 'ann61'), 2))
  const text = (results: typeof flown): string[] => effects(view(), after, results).map(({ id, facts }) => `${id} ${facts.map(({ from, to }) => `${from}>${to}`).join(' ')}`)
  assert.deepEqual(text(flown), ['ann DNF>1st 2 laps>3 laps', 'bob 1st>2nd'])
  assert.deepEqual(text(byHand), ['ann 2 laps>3 laps'])
  assert.deepEqual(effects(view(), view(), flown), [])
})
