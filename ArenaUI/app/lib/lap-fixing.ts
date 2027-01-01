import type { Channel, Detection, Lap, Race, Result } from './api-types.ts'
import { ordinal } from './meeting.ts'
import { buildRaceView, formatLap, type PilotState, type RaceView } from './race-state.ts'

// Putting a pilot's laps right: crossings that weren't, and ones the timer missed. Everything is a draft to look
// at until it is saved, and what looks wrong is only ever a suggestion.

export interface Added { id: string, pilotId: string, atMs: number }
export interface Draft { out: string[], back: string[], added: Added[] }
export const noDraft = (): Draft => ({ out: [], back: [], added: [] })
export const isEmpty = ({ out, back, added }: Draft): boolean => !out.length && !back.length && !added.length

/** The crossings as they would be, numbered again the way FPVTrackside does: in order, from the first that counts. */
export function withDraft(crossings: Detection[], { out, back, added }: Draft): Detection[] {
  const all = [
    ...crossings.map(crossing => ({ ...crossing, valid: back.includes(crossing.id) || (crossing.valid && !out.includes(crossing.id)) })),
    ...added.map(({ id, pilotId, atMs }): Detection => ({ id, pilotId, raceTimeMs: atMs, isLapEnd: true, timingSystemIndex: 0, lapNumber: 0, valid: true })),
  ].sort((a, b) => a.raceTimeMs - b.raceTimeMs)
  const next = new Map<string, number>()
  for (const crossing of crossings) {
    if (crossing.valid && crossing.isLapEnd) next.set(crossing.pilotId, Math.min(next.get(crossing.pilotId) ?? Infinity, crossing.lapNumber))
  }
  return all.map((crossing) => {
    const number = next.get(crossing.pilotId) ?? 0
    if (!crossing.isLapEnd) return { ...crossing, lapNumber: Math.max(0, number - 1) }
    if (crossing.valid) next.set(crossing.pilotId, number + 1)
    return { ...crossing, lapNumber: number }
  })
}

/** The laps between crossings that count. The first one starts at the start of the race. */
export function lapsFrom(crossings: Detection[]): Lap[] {
  const before = new Map<string, number>()
  return crossings.filter(({ valid, isLapEnd }) => valid && isLapEnd).map(({ id, pilotId, raceTimeMs, lapNumber }) => {
    const from = before.get(pilotId) ?? 0
    before.set(pilotId, raceTimeMs)
    return { id, detectionId: id, pilotId, number: lapNumber, valid: true, lengthSeconds: (raceTimeMs - from) / 1000, raceTimeSeconds: raceTimeMs / 1000 }
  })
}

/** How the race stands by these crossings alone. Results already given are left out, so that before and after compare. */
export function standing(race: Race, crossings: Detection[], channels: Channel[], channelColors: string[] | null): RaceView {
  return buildRaceView({ race: { ...race, laps: lapsFrom(crossings), results: [] }, detections: crossings, channels, channelColors, ended: false })
}

/** Whether a saved result says something else than the crossings, such as one set by hand. Saving laps works it out again. */
export const differs = ({ mode, pilots }: RaceView, results: Result[]): boolean => mode !== 'practice' && results.some(({ pilotId, position }) => pilots.some(({ id, position: flown }) => id === pilotId && flown !== position))

export interface Effect { id: string, name: string, color: string, facts: { from: string, to: string }[] }

/** What reads differently for whom. `results` is what was saved for the race, if anything. */
export function effects(before: RaceView, after: RaceView, results: Result[]): Effect[] {
  const place = (pilot: PilotState): string => ordinal(pilot.position)
  return after.pilots.flatMap((next) => {
    const old = before.pilots.find(({ id }) => id === next.id)
    if (!old) return []
    const result = results.find(({ pilotId }) => pilotId === next.id)
    const time = ({ laps }: PilotState): string => `time ${formatLap(laps.at(-1)?.endMs ?? null)}`
    const reached = before.finishLap !== null && next.laps.length >= before.finishLap
    const facts = [
      before.mode === 'practice' ? null : [result?.dnf ? 'DNF' : result ? ordinal(result.position) : place(old), result?.dnf && !reached ? 'DNF' : place(next)],
      [`${old.laps.length} laps`, `${next.laps.length} laps`],
      before.mode === 'race' && old.laps.length === next.laps.length ? [time(old), time(next)] : null,
      [`best ${formatLap(old.bestMs)}`, `best ${formatLap(next.bestMs)}`],
    ].flatMap(fact => fact && fact[0] !== fact[1] ? [{ from: fact[0]!, to: fact[1]! }] : [])
    return facts.length ? [{ id: next.id, name: next.name, color: next.color, facts }] : []
  })
}

export interface Row {
  id: string
  atMs: number
  valid: boolean
  /** The lap this crossing ends. 0 is the first pass, which starts lap 1. Null when it doesn't count. */
  lap: number | null
  ms: number | null
  /** Changed in the draft. */
  change: 'out' | 'back' | 'added' | null
}

/** One pilot's crossings of the lap line, in order, with the draft in place. */
export function rowsFor(pilotId: string, crossings: Detection[], draft: Draft): Row[] {
  const laps = new Map(lapsFrom(crossings).map(lap => [lap.id, lap]))
  const added = new Set(draft.added.map(({ id }) => id))
  return crossings.filter(crossing => crossing.pilotId === pilotId && crossing.isLapEnd).map(({ id, raceTimeMs, valid }) => {
    const lap = laps.get(id)
    return {
      id, atMs: raceTimeMs, valid, lap: lap?.number ?? null, ms: lap ? lap.lengthSeconds * 1000 : null,
      change: added.has(id) ? 'added' : draft.out.includes(id) ? 'out' : draft.back.includes(id) ? 'back' : null,
    }
  })
}

// ───────────────────────── what looks wrong ─────────────────────────

const ENOUGH_LAPS = 3
const SHORT = 0.55
/** How near the parts of a long lap have to be to a usual lap. */
const NEAR = 0.2
const MOST_PARTS = 5

const median = (values: number[]): number | null => values.length ? [...values].sort((a, b) => a - b)[Math.floor((values.length - 1) / 2)]! : null

/** A usual lap of this pilot, or of the whole race while they have flown too few to say. */
export function usualLap(pilotId: string, crossings: Detection[]): number | null {
  const laps = lapsFrom(crossings).filter(({ number }) => number > 0)
  const own = laps.filter(lap => lap.pilotId === pilotId)
  const from = own.length >= ENOUGH_LAPS ? own : laps
  return from.length >= ENOUGH_LAPS ? median(from.map(({ lengthSeconds }) => lengthSeconds * 1000)) : null
}

export type Suggestion = { kind: 'take-out', /** The crossing that looks false. */ id: string, ms: number } | { kind: 'split', /** The crossing that ends the long lap. */ id: string, parts: number, ms: number }

/** What may be wrong with a pilot's laps, each with the row it is about. */
export function suggest(rows: Row[], usual: number | null): Suggestion[] {
  if (usual === null) return []
  const counted = rows.filter(row => row.valid)
  const found: Suggestion[] = []
  counted.forEach((row, i) => {
    if (!row.lap || row.ms === null) return
    const parts = Math.round(row.ms / usual)
    if (row.ms < usual * SHORT) {
      const before = counted[i - 1]
      const merged = (ms: number | null | undefined): number => ms === null || ms === undefined ? Infinity : Math.abs(ms + row.ms! - usual)
      // Either crossing could be the false one: whichever leaves the more usual lap when it goes. The first pass is no lap to join.
      const previous = before?.lap && merged(before.ms) < merged(counted[i + 1]?.ms) ? before : row
      if (!found.some(({ id }) => id === previous.id)) found.push({ kind: 'take-out', id: previous.id, ms: row.ms })
    }
    else if (parts >= 2 && parts <= MOST_PARTS && Math.abs(row.ms / parts - usual) < usual * NEAR) found.push({ kind: 'split', id: row.id, parts, ms: row.ms })
  })
  return found
}

// ───────────────────────── changing the draft ─────────────────────────

export function toggle(draft: Draft, row: Row): Draft {
  const without = (ids: string[]): string[] => ids.filter(id => id !== row.id)
  if (row.change === 'added') return { ...draft, added: draft.added.filter(({ id }) => id !== row.id) }
  if (row.change) return { ...draft, out: without(draft.out), back: without(draft.back) }
  return row.valid ? { ...draft, out: [...draft.out, row.id] } : { ...draft, back: [...draft.back, row.id] }
}

let made = 0
export const addAt = (draft: Draft, pilotId: string, atMs: number): Draft => ({ ...draft, added: [...draft.added, { id: `new-${++made}`, pilotId, atMs: Math.round(atMs) }] })

/** Splits the lap that ends at this row into equal parts. */
export function split(draft: Draft, pilotId: string, row: Row, parts: number): Draft {
  let next = draft
  for (let i = 1; i < parts && row.ms !== null; i++) next = addAt(next, pilotId, row.atMs - row.ms * i / parts)
  return next
}

/** FPVTrackside takes two crossings closer than this for one. */
export const SAME_MS = 250

/**
 * What to send for one pilot. Crossings to add are measured from the last one before them, so that the clocks of different
 * machines don't matter. Those before any other can only be given by race time.
 */
export function toSend(pilotId: string, crossings: Detection[], draft: Draft): { back: string[], correction: { pilotId: string, invalidate: string[], add: { anchorDetectionId: string, offsetMs: number }[] } | null, early: number[] } {
  const own = crossings.filter(crossing => crossing.pilotId === pilotId)
  const mine = new Set(own.map(({ id }) => id))
  const invalidate = draft.out.filter(id => mine.has(id))
  const anchors = [...own].sort((a, b) => b.raceTimeMs - a.raceTimeMs)
  const add: { anchorDetectionId: string, offsetMs: number }[] = []
  const early: number[] = []
  for (const { atMs } of draft.added.filter(item => item.pilotId === pilotId)) {
    const anchor = anchors.find(({ raceTimeMs }) => atMs - raceTimeMs >= 1 && atMs - raceTimeMs <= 600000)
    if (anchor) add.push({ anchorDetectionId: anchor.id, offsetMs: atMs - anchor.raceTimeMs })
    else early.push(atMs)
  }
  return { back: draft.back.filter(id => mine.has(id)), correction: invalidate.length || add.length ? { pilotId, invalidate, add } : null, early }
}

/** `1:05.20` or `65.2`, as milliseconds. */
export function parseRaceTime(text: string): number | null {
  const parts = /^(?:(\d{1,3}):)?(\d{1,5}(?:[.,]\d{1,3})?)$/.exec(text.trim())
  const seconds = parts && Number(parts[2]!.replace(',', '.'))
  if (seconds === null || (parts![1] && seconds >= 60)) return null
  return Math.round((Number(parts![1] ?? 0) * 60 + seconds) * 1000)
}
