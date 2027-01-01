import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import type { Channel, Detection, Lap, Race, Result } from '../app/lib/api-types.ts'
import { boardFor, buildRaceView, colorsByChannel, featuredPilot, formatClock, formatLap, inkOn, lapFill, raceAt, type RaceView } from '../app/lib/race-state.ts'

const channel = (n: number): Channel => ({ id: `c${n}`, label: `R${n}`, band: 'Raceband', number: n, frequency: 5621 + n * 37 })
const channels = Array.from({ length: 8 }, (_, i) => channel(i + 1))

/** Crossings as [pilot, lap, gate, race time in ms]. Laps are worked out from the lap lines, as the engine does. */
function scene(eventType: string, pilots: string[], crossings: [string, number, number, number][], extra: { ended?: boolean, results?: Result[], invalid?: number[], targetLaps?: number, start?: string } = {}): RaceView {
  const detections = crossings.map(([pilotId, lapNumber, timingSystemIndex, raceTimeMs], i): Detection => ({
    id: `d${i}`, pilotId, lapNumber, timingSystemIndex, raceTimeMs, isLapEnd: timingSystemIndex === 0, valid: !extra.invalid?.includes(i),
  }))
  const laps = pilots.flatMap((pilotId) => {
    let from = 0
    return detections.filter(d => d.pilotId === pilotId && d.isLapEnd && d.valid).map((d): Lap => {
      const length = d.raceTimeMs - from
      from = d.raceTimeMs
      return { id: `l${d.id}`, detectionId: d.id, pilotId, number: d.lapNumber, valid: true, lengthSeconds: length / 1000, raceTimeSeconds: d.raceTimeMs / 1000 }
    })
  })
  const race: Race = {
    id: 'race', roundId: 'round', roundNumber: 1, raceNumber: 1, name: 'Race 1-1', eventType, state: extra.ended ? 'finished' : 'running', isCurrent: true,
    start: extra.start ?? null, end: null, targetLaps: extra.targetLaps ?? 3, bracket: 'None', laps, results: extra.results ?? [],
    pilots: pilots.map((pilotId, i) => ({ pilotId, name: pilotId, channel: channels[i]! })),
  }
  return buildRaceView({ race, detections, channels, channelColors: null, ended: extra.ended ?? false })
}
const order = (view: RaceView): string => view.pilots.map(p => p.id).join('')
const gaps = (view: RaceView): string[] => view.pilots.map(p => p.gapText)

test('no crossings: seat order, no gaps, no laps', () => {
  const view = scene('Race', ['a', 'b', 'c'], [])
  assert.equal(order(view), 'abc')
  assert.deepEqual(gaps(view), ['–', '–', '–'])
  assert.ok(view.pilots.every(p => p.laps.length === 0 && p.lapText === 'Lap 1/3'))
  assert.equal(view.fastest, null)
})

test('gaps are to the leader at the last gate both passed, and change only on a crossing', () => {
  const view = scene('Race', ['a', 'b', 'c'], [['a', 0, 0, 1000], ['b', 0, 0, 1400], ['c', 0, 0, 1900], ['a', 1, 0, 21000]])
  assert.equal(order(view), 'abc')
  assert.deepEqual(gaps(view), ['Leader', '+0.40', '+0.90'])
})

test('split gates change order and gaps mid-lap', () => {
  const view = scene('Race', ['a', 'b'], [['a', 0, 0, 1000], ['b', 0, 0, 1400], ['b', 0, 1, 9000], ['a', 0, 1, 9250]])
  assert.equal(order(view), 'ba')
  assert.deepEqual(gaps(view), ['Leader', '+0.25'])
})

test('an overtaken leader shows a dash until the next crossing, never a negative gap', () => {
  const view = scene('Race', ['a', 'b'], [['a', 0, 0, 1000], ['b', 0, 0, 1400], ['b', 1, 0, 21000]])
  assert.equal(order(view), 'ba')
  assert.deepEqual(gaps(view), ['Leader', '–'])
})

test('a discounted lap restores the order and loses its column', () => {
  const crossings: [string, number, number, number][] = [['a', 0, 0, 1000], ['b', 0, 0, 1400], ['b', 1, 0, 21000]]
  assert.equal(order(scene('Race', ['a', 'b'], crossings)), 'ba')
  const view = scene('Race', ['a', 'b'], crossings, { invalid: [2] })
  assert.equal(order(view), 'ab')
  assert.equal(view.pilots[1]!.laps.length, 0)
})

test('fastest lap moves, the holeshot is not a lap, and the fastest column is tallest', () => {
  const first: [string, number, number, number][] = [['a', 0, 0, 1000], ['b', 0, 0, 1400], ['a', 1, 0, 22000]]
  assert.equal(scene('Race', ['a', 'b'], first).fastest?.pilotId, 'a')
  const view = scene('Race', ['a', 'b'], [...first, ['b', 1, 0, 21900]])
  assert.equal(view.fastest?.pilotId, 'b')
  assert.deepEqual(view.pilots.map(p => p.laps.map(l => l.fastest)), [[true], [false]])
  assert.equal(view.pilots[0]!.laps[0]!.height, 1.15)
  assert.ok(view.pilots[1]!.laps[0]!.height < 1.15 && view.pilots[1]!.laps[0]!.height >= 0.15)
})

test('one false short lap does not flatten every other column', () => {
  const view = scene('Race', ['a', 'b'], [['a', 0, 0, 0], ['b', 0, 0, 0], ['a', 1, 0, 14000], ['b', 1, 0, 21000], ['a', 2, 0, 35000], ['b', 2, 0, 44000]])
  const [quick, normal, alsoNormal, slow] = view.pilots.flatMap(p => p.laps).sort((x, y) => x.ms - y.ms).map(lap => lap.height) as [number, number, number, number]
  assert.equal(quick, 1.15)
  assert.equal(normal, alsoNormal)
  assert.ok(normal > slow && slow > 0.25, `${normal} ${slow}`)
})

test('crossings after the finish line change nothing', () => {
  const view = scene('Race', ['a', 'b'], [['a', 0, 0, 0], ['b', 0, 0, 500], ['a', 1, 0, 20000], ['b', 1, 0, 20600], ['a', 1, 1, 30000]], { targetLaps: 1 })
  assert.equal(order(view), 'ab')
  assert.deepEqual(gaps(view), ['Leader', '+0.60'])
  assert.ok(view.pilots.every(p => p.finished && p.lapStartMs === null))
})

test('results decide the final order and who did not finish', () => {
  const results = [{ pilotId: 'b', position: 1, dnf: false }, { pilotId: 'a', position: 2, dnf: true }].map(r => ({ ...r, name: r.pilotId, points: 0, lapsFinished: 1, timeSeconds: 20 }))
  const view = scene('Race', ['a', 'b'], [['a', 0, 0, 1000], ['b', 0, 0, 1400]], { ended: true, results })
  assert.equal(order(view), 'ba')
  assert.deepEqual(gaps(view), ['Leader', 'DNF'])
  assert.equal(boardFor(view.pilots[1]!, 60000).kind, 'out')
})

test('dead heat shares a position and keeps seat order', () => {
  const view = scene('Race', ['a', 'b', 'c'], [['b', 0, 0, 1000], ['a', 0, 0, 1000], ['c', 0, 0, 1200]])
  assert.equal(order(view), 'abc')
  assert.deepEqual(view.pilots.map(p => p.position), [1, 1, 3])
})

test('practice: best lap first, no lap last, big screen follows the last finisher for at least 3 s', () => {
  const view = scene('Practice', ['a', 'b', 'c'], [['a', 0, 0, 1000], ['b', 0, 0, 1000], ['b', 1, 0, 21000], ['a', 1, 0, 21800]])
  assert.equal(order(view), 'bac')
  assert.deepEqual(view.pilots.map(p => p.lapText), ['Lap 2', 'Lap 2', 'Lap 1'])
  assert.ok(!gaps(view).includes('Leader'))
  assert.equal(featuredPilot(view, 21900, null), 'b')
  assert.equal(featuredPilot(view, 24100, null), 'a')
  assert.equal(featuredPilot(view, 24100, 'c'), 'c')
})

test('time trial: ranked by best consecutive laps, single best lap until then', () => {
  const view = scene('TimeTrial', ['a', 'b'], [['a', 0, 0, 0], ['b', 0, 0, 0], ['a', 1, 0, 20000], ['b', 1, 0, 22000], ['b', 2, 0, 44000]], { targetLaps: 2 })
  assert.equal(order(view), 'ba')
  assert.deepEqual(gaps(view), ['44.00', '–'])
})

test('boards: waiting, clock, lap for 3 s, then clock again', () => {
  const view = scene('Race', ['a', 'b'], [['a', 0, 0, 1000], ['a', 1, 0, 21000], ['b', 0, 0, 1500], ['b', 1, 0, 22500]])
  const [a, b] = view.pilots as [RaceView['pilots'][0], RaceView['pilots'][0]]
  assert.equal(boardFor(a, null).kind, 'waiting')
  assert.deepEqual(boardFor(a, 23000), { kind: 'fastest', title: 'Fastest lap', ms: 20000 })
  assert.deepEqual(boardFor(b, 23000), { kind: 'lap', title: 'Lap 1', ms: 21000 })
  assert.deepEqual(boardFor(a, 25000), { kind: 'clock', title: 'Lap 2', ms: 4000 })
  assert.equal(lapFill(a, 31000), 0.5)
  assert.equal(lapFill(a, 99000), 1)
})

test('one pilot and eight pilots', () => {
  assert.equal(scene('Race', ['a'], [['a', 0, 0, 1000]]).pilots[0]!.gapText, 'Leader')
  const view = scene('Race', [...'abcdefgh'], [['h', 0, 0, 900]])
  assert.equal(order(view), 'habcdefg')
  assert.equal(new Set(view.pilots.map(p => p.color)).size, 8)
  assert.equal(scene('Race', [], []).pilots.length, 0)
})

test('colours follow the app: by frequency, shared by channels that overlap, readable text', () => {
  const near = { ...channel(1), id: 'near', frequency: channel(1).frequency + 10 }
  const colors = colorsByChannel([channel(2), near, channel(1)], ['#FF0000', '#0000FF'])
  assert.deepEqual([colors.get('c1'), colors.get('near'), colors.get('c2')], ['#ff0000', '#ff0000', '#0000ff'])
  assert.equal(inkOn('#ffff00'), '#05161c')
  assert.equal(inkOn('#0000ff'), '#ffffff')
})

test('time formats', () => {
  assert.equal(formatLap(21450), '21.45')
  assert.equal(formatLap(59999), '1:00.00')
  assert.equal(formatLap(4190, 1), '4.1')
  assert.equal(formatClock(46280), '0:46.28')
  assert.equal(formatClock(59999), '0:59.99')
})

test('a real race from the engine: final order matches its results, and replay shows only the past', () => {
  const read = <T>(name: string): T => JSON.parse(readFileSync(new URL(`fixtures/${name}`, import.meta.url), 'utf8')) as T
  const race = read<Race>('tt-race.json')
  const detections = read<Detection[]>('tt-detections.json')
  const view = (at: ReturnType<typeof raceAt>, ended: boolean): RaceView => buildRaceView({ ...at, channels, channelColors: null, ended })
  const live = view(raceAt(race, detections, Infinity), false)
  assert.deepEqual(live.pilots.map(p => p.name), race.results.map(r => r.name))
  assert.deepEqual(live.pilots.map(p => p.gapText), race.results.map(r => formatLap(r.timeSeconds * 1000)))
  const early = view(raceAt(race, detections, 31000), false)
  assert.ok(early.pilots.every(p => p.laps.every(lap => lap.endMs <= 31000)))
  assert.ok(early.pilots.some(p => p.laps.length === 1))
})

test('an interrupted race has an end for nobody but those who had flown it out', () => {
  const view = scene('Race', ['a', 'b', 'c'], [['a', 0, 0, 1000], ['a', 1, 0, 21000], ['a', 2, 0, 41000], ['b', 0, 0, 1500], ['b', 1, 0, 22500]], { ended: true, start: '2027-01-02T10:00:00Z', targetLaps: 2 })
  assert.deepEqual(view.pilots.map(pilot => boardFor(pilot, Infinity).title), ['Finished, last lap', 'Last lap', 'No laps'])
})
