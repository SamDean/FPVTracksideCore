import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Channel, Pilot, Race, Round, RoundFormat, RoundTotals, Seat, Seed } from '../app/lib/api-types.ts'
import type { RoundStory } from '../app/lib/meeting.ts'
import { cuts, formatsFor, formatTotal, fromPoints, fromSeeds, isOver, nextKind, pilotsIn, qualifying, racers, rank, seatPilot, seatsOf, tapFinish } from '../app/lib/rounds.ts'

const pilot = (id: string, practicePilot = false): Pilot => ({ id, name: id.toUpperCase(), practicePilot } as Pilot)
const channel = (n: number): Channel => ({ id: `c${n}`, label: `R${n}`, band: 'Raceband', number: n, frequency: 5600 + n })
const seat = (pilotId: string, n: number): Seat => ({ pilotId, name: pilotId, channel: channel(n) })
const round = (id: string, eventType: string, ...pilots: string[]): RoundStory => ({ round: { id, eventType } as Round, name: id, races: pilots.length ? [{ race: { pilots: pilots.map((p, i) => seat(p, i + 1)) } as Race } as RoundStory['races'][number]] : [] })

test('the ranking keeps its order, drops who has left and ends with who has no time', () => {
  const seeds: Seed[] = [{ seed: 1, pilotId: 'bob', name: '', bestSeconds: 61.5, races: 1 }, { seed: 2, pilotId: 'gone', name: '', bestSeconds: 62, races: 1 }, { seed: 3, pilotId: 'ann', name: '', bestSeconds: null, races: 1 }]
  assert.deepEqual(rank([pilot('ann'), pilot('bob'), pilot('cat')], fromSeeds(seeds)), [
    { id: 'bob', name: 'BOB', detail: '1:01.50' }, { id: 'ann', name: 'ANN', detail: null }, { id: 'cat', name: 'CAT', detail: null },
  ])
})

test('points rank across brackets', () => {
  const row = (pilotId: string, position: number, total: number): RoundTotals['pilots'][number] => ({ pilotId, position, total, name: '', bracket: null, timeSeconds: null, perRound: [] })
  assert.deepEqual(fromPoints({ pilots: [row('a', 1, 5), row('b', 1, 9), row('c', 2, 1)] } as RoundTotals).map(({ pilotId, detail }) => `${pilotId} ${detail}`), ['b 9 points', 'a 5 points', 'c 1 point'])
})

test('cuts only offer what leaves someone out', () => {
  assert.deepEqual(cuts(16), [8, 4])
  assert.deepEqual(cuts(17), [16, 8, 4])
  assert.deepEqual(cuts(4), [])
})

test('qualifying is every time trial so far, or the round itself when there was none', () => {
  const rounds = [round('t1', 'TimeTrial'), round('p', 'Practice'), round('t2', 'TimeTrial'), round('t3', 'TimeTrial'), round('r', 'Race')]
  const ids = (at: number, all = rounds): string[] => qualifying(all, all[at]!).map(({ round }) => round.id)
  assert.deepEqual(ids(2), ['t1', 't2'])
  assert.deepEqual(ids(4), ['t1', 't2', 't3'])
  assert.deepEqual(ids(0, [rounds[4]!]), ['r'])
})

test('who is in a round, and who could be', () => {
  assert.deepEqual([...pilotsIn(round('x', 'Race', 'ann', 'bob'))], ['ann', 'bob'])
  assert.deepEqual(racers([pilot('ann'), pilot('bob', true)]).map(({ id }) => id), ['ann'])
})

test('formats too small are left out and counted, and the closest fit comes first', () => {
  const formats: RoundFormat[] = [['16 man', 16], ['Any', null], ['8 man', 8], ['10 man', 10], ['6 man', 6]].map(([name, pilots]) => ({ key: String(name), name: String(name), description: null, pilots: pilots as number | null }))
  const all = formatsFor(formats, 8, '')
  assert.deepEqual(all.shown.map(({ name }) => name), ['8 man', 'Any', '10 man', '16 man'])
  assert.equal(all.tooSmall, 1)
  assert.deepEqual(formatsFor(formats, 8, 'man 1').shown.map(({ name }) => name), ['10 man', '16 man'])
})

test('seating swaps within the race, and nobody sits twice', () => {
  const seats = seatsOf([channel(1), channel(2), channel(3)], [seat('ann', 1), seat('bob', 2), seat('cat', 9)])
  const who = (list: typeof seats): (string | null)[] => list.map(({ pilotId }) => pilotId)
  assert.deepEqual(who(seats), ['ann', 'bob', null, 'cat'])
  assert.deepEqual(who(seatPilot(seats, 'c1', 'bob')), ['bob', 'ann', null, 'cat'])
  assert.deepEqual(who(seatPilot(seats, 'c3', 'ann')), [null, 'bob', 'ann', 'cat'])
  assert.deepEqual(who(seatPilot(seats, 'c1', 'dan')), ['dan', 'bob', null, 'cat'])
  assert.deepEqual(who(seatPilot(seats, 'c1', null)), [null, 'bob', null, 'cat'])
})

test('tapping makes the finishing order, and tapping again takes someone out of it', () => {
  assert.deepEqual(['b', 'a', 'c', 'b'].reduce(tapFinish, [] as string[]), ['a', 'c'])
})

test('totals read as times or as counts', () => {
  assert.equal(formatTotal('BestLaps', { total: 0, timeSeconds: 65.25 }), '1:05.25')
  assert.equal(formatTotal('BestLaps', { total: 0, timeSeconds: null }), '–')
  assert.equal(formatTotal('Points', { total: 12, timeSeconds: null }), '12')
})

test('after a time trial the best pilots race, and anything else stays what it was', () => {
  assert.equal(nextKind('Ordered', 'TimeTrial'), 'Race')
  assert.equal(nextKind('Seeded', 'TimeTrial'), 'Race')
  assert.equal(nextKind('Shuffle', 'TimeTrial'), 'TimeTrial')
  assert.equal(nextKind('Ordered', 'Endurance'), 'Endurance')
})

test('a bracket is finished when its last round is flown', () => {
  const part = (order: number, state: string, makesRounds = true, stage = 'Double Elimination'): RoundStory => ({ round: { id: `b${order}`, order, stage, makesRounds } as Round, name: '', races: [{ race: { state } as Race } as RoundStory['races'][number]] })
  const first = part(1, 'finished'), last = part(2, 'finished')
  assert.equal(isOver(last, [first, last]), true)
  assert.equal(isOver(first, [first, last]), false)
  assert.equal(isOver(part(2, 'pending'), [first]), false)
  assert.equal(isOver(part(2, 'finished', false), []), false)
  assert.equal(isOver(first, [first, part(3, 'pending', false, 'Other')]), true)
})
