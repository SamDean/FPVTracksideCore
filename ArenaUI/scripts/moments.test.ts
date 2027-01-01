import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Channel, Detection, Lap, Race } from '../app/lib/api-types.ts'
import { type Moment, momentsAt, watchingSince } from '../app/lib/moments.ts'
import { boardFor, buildRaceView, type RaceView } from '../app/lib/race-state.ts'

const channels = [1, 2, 3].map((n): Channel => ({ id: `c${n}`, label: `R${n}`, band: 'Raceband', number: n, frequency: 5621 + n * 37 }))
type Times = Record<string, number[]>

/** Crossings of the lap line in seconds, the first of them the holeshot. */
function race(times: Times, { eventType = 'Race', target = 3, invalid = [] as string[], crashedOut = [] as string[], ended = false } = {}): RaceView {
  const detections: Detection[] = []
  const laps: Lap[] = []
  for (const [pilotId, all] of Object.entries(times)) {
    let number = 0
    let before = 0
    for (const at of all) {
      const id = `${pilotId}${at}`
      const valid = !invalid.includes(id)
      detections.push({ id, pilotId, raceTimeMs: at * 1000, isLapEnd: true, timingSystemIndex: 0, lapNumber: number, valid })
      laps.push({ id: `l${id}`, detectionId: id, pilotId, number, valid, lengthSeconds: at - before, raceTimeSeconds: at })
      if (!valid) continue
      number++
      before = at
    }
  }
  const data: Race = {
    id: 'r', roundId: 'r', roundNumber: 1, raceNumber: 1, name: 'Race 1-1', eventType, state: 'running', isCurrent: true, start: null, end: null, targetLaps: target, bracket: 'None',
    pilots: Object.keys(times).map((pilotId, i) => ({ pilotId, name: pilotId[0]!.toUpperCase() + pilotId.slice(1), channel: channels[i]! })), laps, results: [],
  }
  return buildRaceView({ race: data, detections, channels, channelColors: null, ended, crashedOut })
}
const seen = (view: RaceView, seconds: number, { since = -Infinity, eventBest = null as number | null } = {}): string[] => momentsAt(view, seconds * 1000, since, eventBest).map(({ kind, pilotId }: Moment) => `${pilotId} ${kind}`)

test('a lead change names both, and only until it is taken back', () => {
  const view = race({ ann: [1, 21], bob: [2, 20.5] })
  assert.deepEqual(momentsAt(view, 21500, -Infinity, null).map(({ says }) => says), ['Bob takes the lead from Ann. Fastest lap', null])
  assert.deepEqual(seen(view, 25), [])
  const back = race({ ann: [1, 21, 40], bob: [2, 20.5, 40.5] })
  assert.ok(seen(back, 40.6).includes('ann lead'))
  assert.ok(seen(back, 40.6).includes('bob passed'))
})

test('the first across the line takes the lead from nobody', () => {
  assert.deepEqual(seen(race({ ann: [1], bob: [2] }), 2.1), [])
})

test('a best lap needs something to beat', () => {
  assert.deepEqual(seen(race({ ann: [1, 21] }), 21.5), [])
  assert.deepEqual(seen(race({ ann: [1, 21, 40] }, { target: 9 }), 40.5), ['ann fastest'])
  assert.deepEqual(seen(race({ ann: [1, 19, 37], bob: [2, 24, 44] }, { target: 9 }), 44.5), ['bob own'])
  assert.deepEqual(seen(race({ ann: [1, 19, 37], bob: [2, 24, 47] }, { target: 9 }), 47.5), [])
})

test('the event\'s fastest lap is only claimed when the other races prove it', () => {
  const view = race({ ann: [1, 21, 40] }, { target: 9 })
  assert.deepEqual(seen(view, 40.5, { eventBest: 19500 }), ['ann event'])
  assert.deepEqual(seen(view, 40.5, { eventBest: 18000 }), ['ann fastest'])
  assert.deepEqual(seen(view, 40.5, { eventBest: null }), ['ann fastest'])
})

test('last lap for the leader, then the winner, then the others in order', () => {
  const times = { ann: [1, 21, 42, 63], bob: [2, 23, 45, 67] }
  assert.deepEqual(seen(race({ ann: [1, 21, 42.5], bob: [2, 23] }), 43), ['ann last'])
  assert.deepEqual(seen(race({ ann: times.ann, bob: times.bob.slice(0, 3) }), 64), ['ann win'])
  assert.deepEqual(momentsAt(race(times), 67500, -Infinity, null).map(({ text }) => text), ['Winner', 'Finished 2nd'])
  assert.deepEqual(seen(race(times), 70), ['bob finish'])
})

test('the last lap is said even when the lap before it was worth a moment of its own', () => {
  const says = (view: RaceView, seconds: number): (string | null)[] => momentsAt(view, seconds * 1000, -Infinity, null).map(moment => moment.says)
  assert.deepEqual(says(race({ ann: [1, 21, 40], bob: [2, 23] }), 40.5), ['Ann flies the fastest lap of the race, 19.00. Last lap'])
  assert.deepEqual(says(race({ ann: [1, 21], bob: [2, 22, 43] }), 43.5), ['Bob takes the lead from Ann. Last lap', null])
})

test('a race flown for time has no last lap to announce', () => {
  assert.deepEqual(seen(race({ ann: [1, 21, 42.5] }, { eventType: 'Endurance' }), 43), [])
})

test('laps taken away or given back later set nothing off', () => {
  const times = { ann: [1, 21, 40], bob: [2, 22, 43] }
  assert.deepEqual(seen(race(times, { target: 9, invalid: ['ann40'] }), 60), [])
  assert.deepEqual(seen(race(times, { target: 9 }), 61), [])
  // Taken away while it is still up.
  assert.deepEqual(seen(race({ ann: [1, 21], bob: [2, 20.5] }, { invalid: ['bob20.5'] }), 21.2), [])
})

test('opening the page, or looking at a finished race, doesn\'t play what has been', () => {
  const view = race({ ann: [1, 21], bob: [2, 20.5] })
  const opened = watchingSince(-Infinity, undefined, 21300)
  assert.deepEqual(seen(view, 21.5, { since: opened }), [])
  assert.deepEqual(seen(view, Infinity), [])
  assert.equal(watchingSince(5, 20000, null), -Infinity)
  assert.equal(watchingSince(-Infinity, null, 50), -Infinity)
  assert.equal(watchingSince(-Infinity, Infinity, 30000), 30000)
  assert.equal(watchingSince(-Infinity, 29000, 30000), -Infinity)
})

test('a pilot who crashed out is told so, comes back, and can still have finished', () => {
  const times = { ann: [1, 21, 42, 63], bob: [2, 23] }
  const [ann, bob] = race(times, { crashedOut: ['ann', 'bob'] }).pilots
  assert.equal(ann!.crashed, false)
  assert.deepEqual(boardFor(bob!, 50000), { kind: 'out', title: 'Crashed out' })
  assert.equal(boardFor(race(times).pilots[1]!, 50000).kind, 'clock')
})
