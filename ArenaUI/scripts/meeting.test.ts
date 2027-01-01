import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Channel, Lap, Meeting, Race, Result } from '../app/lib/api-types.ts'
import { buildEventStory, type EventStory, finishes, latestFlown, matchesRace, ordinal, raceToWatch, rankBy } from '../app/lib/meeting.ts'

const channel = (n: number): Channel => ({ id: `c${n}`, label: `R${n}`, band: 'Raceband', number: n, frequency: 5621 + n * 37 })
const channels = Array.from({ length: 8 }, (_, i) => channel(i + 1))

interface Flown {
  type?: string
  state?: Race['state']
  targetLaps?: number
  end?: string
  current?: boolean
  /** Holeshot then lap times in seconds. Negative is a lap that doesn't count. */
  times?: Record<string, number[]>
  /** Finishing order: a number, or `dnf` with one. */
  results?: [string, number, boolean?][]
}

function event(races: Flown[], extra: { pbLaps?: number, pilots?: string[] } = {}): EventStory {
  const names = extra.pilots ?? ['ann', 'bob', 'cat', 'dan']
  const meeting: Meeting = {
    event: { id: 'e', name: 'Cup', eventType: 'Race', laps: 3, pbLaps: extra.pbLaps ?? 2, raceLengthSeconds: 120, start: '', channels, pilotCount: 4 },
    pilots: names.map((name, i) => ({ id: name, name, firstName: null, lastName: null, aircraft: null, catchPhrase: null, practicePilot: false, channel: i === 3 ? null : channels[i]! })),
    rounds: [{ id: 'r', number: 1, name: null, eventType: 'TimeTrial', order: 1, stage: null, raceCount: races.length }],
    races: races.map((flown, n): Race => {
      const flying = Object.keys(flown.times ?? { ann: [], bob: [] })
      const laps = flying.flatMap((pilotId) => {
        let at = 0
        return (flown.times?.[pilotId] ?? []).map((seconds, number): Lap => {
          at += Math.abs(seconds)
          return { id: `${n}${pilotId}${number}`, detectionId: `d${n}${pilotId}${number}`, pilotId, number, valid: seconds > 0, lengthSeconds: Math.abs(seconds), raceTimeSeconds: at }
        })
      })
      return {
        id: `race${n}`, roundId: 'r', roundNumber: 1, raceNumber: n + 1, name: `Race 1-${n + 1}`, eventType: flown.type ?? 'Race', state: flown.state ?? 'finished', isCurrent: flown.current ?? false,
        start: null, end: flown.end ?? null, targetLaps: flown.targetLaps ?? 2, bracket: 'None', laps,
        pilots: flying.map((pilotId, i) => ({ pilotId, name: pilotId, channel: channels[i]! })),
        results: (flown.results ?? []).map(([pilotId, position, dnf]): Result => ({ pilotId, name: pilotId, position, dnf: dnf ?? false, points: 0, lapsFinished: 2, timeSeconds: 1 })),
      }
    }),
  }
  return buildEventStory(meeting, null)
}
const podium = (story: EventStory, race = 0): string[] => story.races[race]!.podium.map(place => `${place.position} ${place.pilot.name} ${place.time}`)

test('a race podium shows the finish on the race clock, holeshot included, in finishing order', () => {
  const story = event([{ times: { ann: [5, 20, 20], bob: [2, 22, 20] }, results: [['bob', 1], ['ann', 2]] }])
  assert.deepEqual(podium(story), ['1 bob 44.00', '2 ann 45.00'])
  assert.equal(story.races[0]!.podium[1]!.detail, '+1.00   Best lap 20.00')
  assert.equal(story.races[0]!.outcome, 'bob')
})

test('whoever did not finish is never on the podium, whatever position they were given', () => {
  const one = event([{ times: { ann: [5, 20], bob: [2, 22, 20] }, results: [['ann', 1, true], ['bob', 2]] }])
  assert.deepEqual(podium(one), ['2 bob 44.00'])
  const none = event([{ times: { ann: [5, 20], bob: [] }, results: [['ann', 2, true], ['bob', 2, true]] }])
  assert.deepEqual(podium(none), [])
  assert.equal(none.races[0]!.outcome, 'No finishers')
})

test('a tie for third puts four on the podium', () => {
  const times = { ann: [1, 20, 20], bob: [2, 20, 20], cat: [3, 20, 20], dan: [3, 20, 20] }
  assert.equal(podium(event([{ times, results: [['ann', 1], ['bob', 2], ['cat', 3], ['dan', 3]] }])).length, 4)
})

test('a time trial goes by the best laps in a row', () => {
  const story = event([{ type: 'TimeTrial', times: { ann: [1, 30, 20, 21], bob: [1, 22, 22, 22] }, results: [['ann', 1], ['bob', 2]] }])
  assert.deepEqual(podium(story), ['1 ann 41.00', '2 bob 44.00'])
  assert.equal(story.races[0]!.podium[0]!.detail, 'Best 2 laps')
})

test('endurance is won on laps', () => {
  const story = event([{ type: 'Endurance', times: { ann: [1, 20, 20, 20], bob: [1, 25, 25] }, results: [['ann', 1], ['bob', 2]] }])
  assert.deepEqual(podium(story), ['1 ann 3 laps', '2 bob 2 laps'])
})

test('practice has no winner and no finishing positions', () => {
  const story = event([{ type: 'Practice', times: { ann: [1, 20], bob: [1, 19] }, results: [['ann', 1], ['bob', 2]] }])
  assert.deepEqual(podium(story), [])
  assert.equal(story.races[0]!.outcome, 'Fastest bob')
  assert.equal(story.pilots[0]!.flights[0]!.finish, null)
})

test('event bests leave out invalid laps and the holeshot, and a run never crosses races', () => {
  const story = event([
    { times: { ann: [3, 25, -4, 24] }, targetLaps: 5, results: [['ann', 1]] },
    { times: { ann: [2, 20] }, results: [['ann', 1, true]] },
  ])
  const ann = story.pilots.find(pilot => pilot.id === 'ann')!
  assert.deepEqual([ann.holeshotMs, ann.bestMs, ann.runMs, ann.bestRaceId], [2000, 20000, 49000, 'race1'])
  assert.equal(finishes(ann.flights), '1st, DNF')
})

test('ranks are shared on equal times, and pilots without a time come last without one', () => {
  const story = event([{ times: { bob: [1, 20], ann: [1, 21], cat: [1, 20] }, results: [['bob', 1], ['cat', 2], ['ann', 3]] }])
  assert.deepEqual(rankBy(story.pilots, 'bestMs').map(({ pilot, rank }) => `${rank} ${pilot.name}`), ['1 bob', '1 cat', '3 ann', 'null dan'])
})

test('pilots without a channel take one from a race, and pilots off the list are kept', () => {
  const story = event([{ times: { dan: [1, 20], eve: [1, 21] }, results: [['dan', 1], ['eve', 2]] }])
  assert.equal(story.pilots.find(pilot => pilot.id === 'dan')!.channel!.label, 'R1')
  assert.equal(story.pilots.find(pilot => pilot.id === 'eve')!.pilot, null)
})

test('the race to watch is the one that is on, else the next to fly, else the last', () => {
  const id = (story: EventStory): string | undefined => raceToWatch(story.races)?.race.id
  assert.equal(id(event([{ current: true }, { state: 'pending' }])), 'race1')
  assert.equal(id(event([{ state: 'pending' }, { state: 'running', current: true }, { state: 'pending' }])), 'race1')
  assert.equal(id(event([{ state: 'pending' }, { current: true }])), 'race0')
  assert.equal(id(event([{}, { current: true }])), 'race1')
  assert.equal(id(event([])), undefined)
})

test('the latest result skips races nobody flew', () => {
  const times = { ann: [1, 20] }
  assert.equal(latestFlown(event([{ times, end: '2027-01-01T10' }, { times, end: '2027-01-01T12' }, { end: '2027-01-01T13' }]).races)!.race.id, 'race1')
  assert.equal(latestFlown(event([]).races), null)
})

test('races are found by name, round or pilot', () => {
  const race = event([{ times: { ann: [], bob: [] } }]).races[0]!
  assert.ok(matchesRace(race, 'bob') && matchesRace(race, '1-1 ann') && matchesRace(race, 'time trial') && matchesRace(race, ''))
  assert.ok(!matchesRace(race, 'bob cat'))
})

test('ordinals', () => {
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 101].map(ordinal), ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '101st'])
})

test('a result set by hand counts, although nobody flew a lap', () => {
  const story = event([{ times: { ann: [], bob: [], cat: [] }, results: [['bob', 1], ['ann', 2], ['cat', 8, true]] }])
  const race = story.races[0]!
  assert.deepEqual([race.flown, race.byHand, race.outcome], [false, true, 'bob'])
  assert.deepEqual(race.podium.map(({ pilot, position, detail }) => [pilot.name, position, detail]), [['bob', 1, 'Set by hand'], ['ann', 2, 'Set by hand']])
  assert.equal(latestFlown(story.races), race)
  assert.equal(event([{ times: { ann: [], bob: [] }, results: [['ann', 8, true], ['bob', 8, true]] }]).races[0]!.outcome, 'No laps')
})
