import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Channel, Pilot, RankBy, Training, TrainingStanding } from '../app/lib/api-types.ts'
import { arrangeScreens, boardFor, formatLap, holdFeatured, type PilotState, type RaceView } from '../app/lib/race-state.ts'
import { adjust, adjusted, asRanking, buildTraining, candidates, columnHeights, daysFlown, formatPackTime, formatScale, formatValue, gapBeside, helpFor, noPlace, parsePackTime, parseScale, seatChanges, seatList, trainingView } from '../app/lib/training.ts'

const channels = [1, 2, 3].map((n): Channel => ({ id: `c${n}`, label: `R${n}`, band: 'Raceband', number: n, frequency: 5621 + n * 37 }))
const standing = (name: string, more: Partial<TrainingStanding> = {}): TrainingStanding => ({
  pilotId: name, name, scale: 1, packTimeSeconds: 120, laps: 0, packs: 0, position: null, bestSeconds: null, adjustedSeconds: null,
  runSeconds: null, adjustedRunSeconds: null, gapUpSeconds: null, gapDownSeconds: null, gapUpCount: null, gapDownCount: null, ...more,
})
const reply = (rankBy: RankBy, pilots: TrainingStanding[], seats: [string, string][] = []): Training => ({
  active: true, state: 'timing', problem: null, selfRegister: false, rankBy, rankLaps: 3, date: '2027-01-01', pilots, channels: seats.map(([channelId, pilotId]) => ({ channelId, pilotId })),
})
const build = (training: Training): ReturnType<typeof buildTraining> => buildTraining(training, [{ id: 'ann', channel: channels[0] } as Pilot, { id: 'bob', channel: channels[1] } as Pilot], channels, ['#FF0000', '#00FF00', '#0000FF'])

const times = build(reply('BestLap', [
  standing('ann', { position: 1, laps: 4, packs: 1, scale: 1.3, bestSeconds: 26, adjustedSeconds: 20, gapDownSeconds: 0.5 }),
  standing('bob', { position: 2, laps: 4, packs: 1, bestSeconds: 20.5, adjustedSeconds: 20.5, gapUpSeconds: 0.5, gapDownSeconds: 0 }),
  standing('cat', { position: 2, laps: 4, packs: 1, bestSeconds: 20.5, adjustedSeconds: 20.5, gapUpSeconds: 0 }),
  standing('dan', { packs: 1 }),
]))

test('a handicap makes the adjusted column taller than the real one, and a scale of 1 leaves them level', () => {
  const [ann, bob, , dan] = times.pilots
  const height = columnHeights(times.pilots)
  assert.ok(height(ann!.adjustedMs) > height(ann!.realMs))
  assert.equal(height(bob!.adjustedMs), height(bob!.realMs))
  assert.equal(height(dan!.adjustedMs), 0)
  assert.equal(ann!.color, '#ff0000')
})

test('only a pilot whose handicap changes the time shown has two times', () => {
  assert.deepEqual(times.pilots.map(adjusted), [true, false, false, false])
})

test('gaps are told in words, both ways, and someone with a pack but no lap has none', () => {
  const both = (index: number): (string | undefined)[] => (['up', 'down'] as const).map(side => gapBeside(times, index, side)?.title)
  assert.deepEqual(both(0), ['Leading', 'Ahead of bob'])
  assert.deepEqual(both(1), ['Behind ann', 'Level with cat'])
  assert.deepEqual(both(2), ['Level with bob', 'Nobody behind'])
  assert.deepEqual(both(3), [undefined, undefined])
  assert.equal(gapBeside(times, 1, 'up')!.text, '0.50')
  assert.equal(noPlace(times.pilots[3]!, times.ranking), 'No full lap yet')
})

test('ranked by laps in a row, the times are of the run, and too few laps give no place', () => {
  const day = build(reply('BestLaps', [
    standing('ann', { position: 1, laps: 5, packs: 1, scale: 1.3, bestSeconds: 26, adjustedSeconds: 20, runSeconds: 78, adjustedRunSeconds: 60 }),
    standing('bob', { laps: 2, packs: 1, bestSeconds: 19, adjustedSeconds: 19 }),
  ]))
  assert.deepEqual(day.pilots.map(pilot => [pilot.realMs, formatValue(pilot)]), [[78000, '1:00.00'], [null, '–']])
  assert.equal(noPlace(day.pilots[1]!, day.ranking), 'Not 3 laps in a row yet')
  assert.equal(gapBeside(day, 1, 'up'), null)
})

test('counts have no adjusted time, and their gaps are counts', () => {
  const laps = build(reply('MostLaps', [standing('ann', { position: 1, laps: 12, packs: 2, adjustedSeconds: 20, gapDownCount: 1 }), standing('bob', { position: 2, laps: 11, packs: 3, gapUpCount: 1, gapDownCount: 0 }), standing('cat', { position: 2, laps: 11, packs: 1, gapUpCount: 0 })]))
  assert.deepEqual(laps.pilots.map(formatValue), ['12', '11', '11'])
  assert.equal(laps.pilots[0]!.adjustedMs, null)
  assert.deepEqual(gapBeside(laps, 1, 'up'), { title: 'Behind ann', text: '1 lap' })
  assert.deepEqual(gapBeside(laps, 1, 'down'), { title: 'Level with cat', text: null })
  const packs = build(reply('MostPacks', [standing('bob', { position: 1, laps: 11, packs: 3, gapDownCount: 2 }), standing('cat', { position: 2, packs: 1, gapUpCount: 2 })]))
  assert.equal(gapBeside(packs, 1, 'up')!.text, '2 packs')
  const height = columnHeights(packs.pilots)
  assert.ok(Math.abs(height(1) - height(3) / 3) < 1e-9)
})

const flown = (id: string, laps: [number, number][], lapStartMs: number): PilotState => ({
  id, name: id, channel: channels[0]!, color: '', ink: '', position: 1, lapText: '', gapText: '', lastMs: null, bestMs: null, lapStartMs, expectedLapMs: null, finished: false, out: false,
  laps: laps.map(([endMs, ms], i) => ({ number: i + 1, ms, endMs, height: 1, fastest: false })),
})
const raceOf = (...pilots: PilotState[]): RaceView => ({ raceId: 'r', mode: 'practice', targetLaps: 0, pilots, fastest: null })

test('the screens show who is on a channel now, in the order of the channels and the colour of theirs', () => {
  const day = build(reply('BestLap', [standing('ann', { position: 1, bestSeconds: 20 }), standing('bob'), standing('cat')], [['c3', 'ann'], ['c1', 'cat']]))
  const view = trainingView(null, day, channels)
  assert.deepEqual(view.pilots.map(pilot => [pilot.name, pilot.channel.label, pilot.color, pilot.position]), [['cat', 'R1', '#ff0000', 0], ['ann', 'R3', '#0000ff', 1]])
  assert.deepEqual(day.pilots.map(pilot => pilot.flying), [true, false, true])
})

test('someone who takes a channel hours in has no clock until their first pass', () => {
  const day = build(reply('BestLap', [standing('ann')], [['c1', 'ann']]))
  const late = trainingView(raceOf(flown('ann', [], 0)), day, channels).pilots[0]!
  assert.equal(boardFor(late, 7200000).kind, 'waiting')
})

test('a lap shows as it lands, then the clock runs, and it stops when the pack must be empty', () => {
  const day = build(reply('BestLap', [standing('ann', { position: 1, bestSeconds: 20, laps: 9 })], [['c1', 'ann']]))
  const ann = trainingView(raceOf(flown('ann', [[30000, 21000]], 30000)), day, channels).pilots[0]!
  assert.deepEqual(boardFor(ann, 31000), { kind: 'lap', title: 'Last lap', ms: 21000 })
  assert.deepEqual(boardFor(ann, 40000), { kind: 'clock', title: 'This lap', ms: 10000 })
  assert.equal(boardFor(ann, 151000).kind, 'waiting')
  assert.equal(ann.lapText, 'Last 21.00')
  const best = trainingView(raceOf(flown('ann', [[30000, 19000]], 30000)), day, channels).pilots[0]!
  assert.equal(boardFor(best, 31000).kind, 'fastest')
})

test('the big screen stays with a pilot for a while, unless they leave', () => {
  const view = { pilots: [{ id: 'ann' }, { id: 'bob' }] } as RaceView
  const first = holdFeatured('ann', { id: null, since: -Infinity }, view, 1000)
  assert.deepEqual(first, { id: 'ann', since: 1000 })
  assert.equal(holdFeatured('bob', first, view, 5000), first)
  assert.deepEqual(holdFeatured('bob', first, view, 21000), { id: 'bob', since: 21000 })
  assert.deepEqual(holdFeatured('bob', first, { pilots: [{ id: 'bob' }] } as RaceView, 2000), { id: 'bob', since: 2000 })
})

test('only two screens change places', () => {
  const all = ['a', 'b', 'c', 'd']
  assert.deepEqual(arrangeScreens([], all, 'c'), ['c', 'a', 'b', 'd'])
  assert.deepEqual(arrangeScreens(['a', 'b', 'c', 'd'], all, 'c'), ['c', 'b', 'a', 'd'])
  assert.deepEqual(arrangeScreens(['c', 'b', 'a', 'd'], all, 'c'), ['c', 'b', 'a', 'd'])
  assert.deepEqual(arrangeScreens(['c', 'b', 'a'], ['a', 'b'], 'a'), ['a', 'b'])
  assert.deepEqual(arrangeScreens(['a', 'b'], all, 'a'), ['a', 'b', 'c', 'd'])
})

test('the stop for a new pack never shows as a lap', () => {
  const day = build(reply('BestLap', [standing('ann', { position: 1, bestSeconds: 20 })], [['c1', 'ann']]))
  const ann = trainingView(raceOf(flown('ann', [[30000, 21000], [330000, 300000]], 330000)), day, channels).pilots[0]!
  assert.equal(ann.lastMs, 21000)
  assert.equal(boardFor(ann, 331000).kind, 'clock')
})

test('a pilot takes a channel, leaves it, moves to a free one, or changes places', () => {
  const seats = [{ channelId: 'c1', pilotId: 'ann' }, { channelId: 'c2', pilotId: 'bob' }]
  assert.deepEqual(seatChanges(seats, 'c3', 'cat'), [{ channelId: 'c3', pilot: 'cat' }])
  assert.deepEqual(seatChanges(seats, 'c1', null), [{ channelId: 'c1', pilot: null }])
  assert.deepEqual(seatChanges(seats, 'c3', 'ann'), [{ channelId: 'c3', pilot: 'ann' }])
  assert.deepEqual(seatChanges(seats, 'c1', 'bob'), [{ channelId: 'c1', pilot: 'bob' }, { channelId: 'c2', pilot: 'ann' }])
  assert.deepEqual(seatChanges(seats, 'c1', 'ann'), [])
  assert.deepEqual(seatChanges(seats, 'c3', null), [])
})

test('every channel says who is on it, and a change shows before it has arrived', () => {
  const day = build(reply('BestLap', ['ann', 'bob', 'cat'].map(name => standing(name)), [['c1', 'ann'], ['c2', 'bob']]))
  const on = (sending?: Record<string, string | null>): (string | null)[] => seatList(day, channels, null, sending).map(({ pilot }) => pilot?.id ?? null)
  assert.deepEqual(on(), ['ann', 'bob', null])
  assert.deepEqual(on({ c3: 'ann' }), [null, 'bob', 'ann'])
  assert.deepEqual(on({ c1: 'bob', c2: 'ann' }), ['bob', 'ann', null])
  assert.deepEqual(on({ c1: null }), [null, 'bob', null])
})

test('two channels with one name also say their band', () => {
  const day = build(reply('BestLap', []))
  const labels = seatList(day, [channels[0]!, { ...channels[1]!, label: 'R1', band: 'Lowband' }, channels[2]!], null).map(({ label }) => label)
  assert.deepEqual(labels, ['Raceband R1', 'Lowband R1', 'R3'])
})

test('the likeliest pilots for a channel come first', () => {
  const day = build(reply('BestLap', ['zed', 'bob', 'ann', 'cat', 'eve'].map(name => standing(name)), [['c1', 'eve'], ['c2', 'cat']]))
  const usual = new Map([['zed', 'c1'], ['eve', 'c1']])
  const names = (search: string): string[][] => candidates(day, 'c1', usual, search).map(group => group.pilots.map(pilot => pilot.name))
  assert.deepEqual(names(''), [['zed'], ['ann', 'bob'], ['cat']])
  assert.deepEqual(names(' AN'), [['ann']])
})

test('each reason to wait says what to do', () => {
  assert.equal(helpFor('No timer is set up').to, '/settings/timers')
  assert.equal(helpFor('The timer isn\'t connected').to, '/settings/timers')
  assert.equal(helpFor('Choose who is flying').to, undefined)
  assert.equal(helpFor('The timer didn\'t start').title, 'The timer didn\'t start')
})

test('a timer lost while training runs says that laps are missed', () => {
  assert.match(helpFor('The timer isn\'t connected', true).text, /missed/)
  assert.match(helpFor('The timer isn\'t connected').text, /starts by itself/)
})

test('days come from the training races, also one left running overnight', () => {
  const race = (eventType: string, start: string | null, end: string | null): { eventType: string, start: string | null, end: string | null } => ({ eventType, start, end })
  assert.deepEqual(daysFlown([race('Training', '2026-12-29T22:00:00+08:00', '2026-12-31T01:00:00+08:00'), race('Race', '2026-11-01T10:00:00', '2026-11-01T10:02:00'), race('Training', null, null)], '2027-01-02'), ['2027-01-02', '2026-12-31', '2026-12-30', '2026-12-29'])
  assert.deepEqual(daysFlown([race('Training', '2027-01-01T20:00:00', null)], '2027-01-02'), ['2027-01-02', '2027-01-01'])
})

test('a ranking in an address is only one of the four', () => {
  assert.deepEqual(['MostPacks', 'mostpacks', '', undefined, ['BestLap']].map(asRanking), ['MostPacks', null, null, null, null])
})

test('a time with a half thousandth in binary rounds as it reads', () => {
  assert.equal(formatLap(build(reply('BestLap', [standing('ann', { bestSeconds: 20.005 })])).pilots[0]!.bestMs), '20.01')
  assert.equal(formatLap(adjust(26000, 1.3)), '20.00')
})

test('scales and pack times can be typed', () => {
  assert.deepEqual(['1.3', '1,25', ' 3 ', '0.4', '3.1', '', 'x'].map(parseScale), [1.3, 1.25, 3, null, null, null, null])
  assert.deepEqual(['2:30', '2', '0:10', '60:00', '0:05', '2:75', '61', ''].map(parsePackTime), [150, 120, 10, 3600, null, null, null, null])
  assert.deepEqual([150, 65, 3600].map(formatPackTime), ['2:30', '1:05', '60:00'])
  assert.deepEqual([1, 1.3, 1.1500000000000001].map(formatScale), ['1', '1.3', '1.15'])
})
