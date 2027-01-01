import type { Channel, Pilot, RaceSummary, RankBy, Training } from './api-types.ts'
import { colorsByChannel, columnHeight, formatLap, inkOn, type PilotState, type RaceView } from './race-state.ts'

// A training day as the Training page shows it. Ranks, gaps and packs are FPVTrackside's own.

export const SCALE = { min: 0.5, max: 3, step: 0.05 }
export const PACK_TIME = { min: 10, max: 3600, step: 10 }

/** The event training is kept in. It isn't one of the events to choose from. */
export const TRAINING_ID = '7a7a1e1e-0000-4000-8000-747261696e21'

/** Each viewer's own choice, from the page's toggle. */
export const RANKINGS: { by: RankBy, label: string }[] = [
  { by: 'BestLap', label: 'Fastest lap' },
  { by: 'BestLaps', label: '3 laps' },
  { by: 'MostLaps', label: 'Laps' },
  { by: 'MostPacks', label: 'Packs' },
]
export const asRanking = (text: unknown): RankBy | null => RANKINGS.find(({ by }) => by === text)?.by ?? null

export interface Ranking { by: RankBy, laps: number }

export interface TrainingPilot {
  id: string
  name: string
  /** The one they are flying on, or else the one they usually use. */
  channel: Channel | null
  flying: boolean
  color: string
  ink: string
  /** Null with nothing to rank by. */
  position: number | null
  laps: number
  packs: number
  scale: number
  packTimeSeconds: number
  bestMs: number | null
  /** What the ranking goes by, as flown and adjusted: a lap, or laps in a row. Null when it counts something. */
  realMs: number | null
  adjustedMs: number | null
  /** Laps or packs, when the ranking counts those. */
  count: number | null
  /** To the pilot above and below, in milliseconds or in what is counted. */
  gapUp: number | null
  gapDown: number | null
}

export interface TrainingDay {
  date: string | null
  state: Training['state']
  problem: string | null
  selfRegister: boolean
  ranking: Ranking
  seats: Training['channels']
  pilots: TrainingPilot[]
}

const NO_CHANNEL = '#2a6475'
const toMs = (seconds: number | null): number | null => seconds === null ? null : Math.round(seconds * 1000)
export const counts = (by: RankBy): boolean => by === 'MostLaps' || by === 'MostPacks'

export function buildTraining({ pilots: standings, rankBy, rankLaps, channels: seats, date, state, problem, selfRegister }: Training, pilots: Pilot[], channels: Channel[], channelColors: string[] | null): TrainingDay {
  const colors = colorsByChannel(channels, channelColors)
  const usual = new Map(pilots.map(pilot => [pilot.id, pilot.channel]))
  const seated = new Map(seats.map(seat => [seat.pilotId, channels.find(channel => channel.id === seat.channelId) ?? null]))
  const counted = counts(rankBy)
  const run = rankBy === 'BestLaps'
  return {
    date,
    state,
    problem,
    selfRegister,
    ranking: { by: rankBy, laps: rankLaps },
    seats,
    pilots: standings.map((standing) => {
      const channel = seated.get(standing.pilotId) ?? usual.get(standing.pilotId) ?? null
      const color = (channel && colors.get(channel.id)) ?? NO_CHANNEL
      return {
        id: standing.pilotId,
        name: standing.name,
        channel,
        flying: seated.has(standing.pilotId),
        color,
        ink: inkOn(color),
        position: standing.position,
        laps: standing.laps,
        packs: standing.packs,
        scale: standing.scale,
        packTimeSeconds: standing.packTimeSeconds,
        bestMs: toMs(standing.bestSeconds),
        realMs: counted ? null : toMs(run ? standing.runSeconds : standing.bestSeconds),
        adjustedMs: counted ? null : toMs(run ? standing.adjustedRunSeconds : standing.adjustedSeconds),
        count: !counted ? null : rankBy === 'MostLaps' ? standing.laps : standing.packs,
        gapUp: counted ? standing.gapUpCount : toMs(standing.gapUpSeconds),
        gapDown: counted ? standing.gapDownCount : toMs(standing.gapDownSeconds),
      }
    }),
  }
}

/** How tall a time or a count stands beside the others shown. Faster, or more, is taller. */
export function columnHeights(pilots: TrainingPilot[]): (value: number | null) => number {
  const most = Math.max(0, ...pilots.map(({ count }) => count ?? 0))
  if (most) return count => 1.15 * (count ?? 0) / most
  const times = pilots.flatMap(({ realMs, adjustedMs }) => [realMs, adjustedMs]).filter(ms => ms !== null).sort((a, b) => a - b)
  const typical = times[Math.floor(times.length / 2)]
  return ms => ms === null ? 0 : columnHeight(ms, times[0]!, typical)
}

// ───────────────────────── words ─────────────────────────

const plural = (count: number, one: string): string => `${count} ${one}${count === 1 ? '' : 's'}`
export const formatLaps = (laps: number): string => plural(laps, 'lap')
export const formatPacks = (packs: number): string => plural(packs, 'pack')

/** What the number a pilot is ranked by is called, also when no handicap changes it, and the one it comes from. */
export function rankWords({ by, laps }: Ranking): { value: string, plain: string, real: string | null, rule: string } {
  switch (by) {
    case 'BestLap': return { value: 'Adjusted', plain: 'Best lap', real: 'Real best', rule: 'a pilot\'s best lap divided by their handicap scale' }
    case 'BestLaps': return { value: `Adjusted ${laps} laps`, plain: `Best ${laps} laps`, real: `Real ${laps} laps`, rule: `a pilot's fastest ${laps} laps in a row, in one pack, divided by their handicap scale` }
    case 'MostLaps': return { value: 'Laps', plain: 'Laps', real: null, rule: 'laps flown. Handicaps don\'t count' }
    case 'MostPacks': return { value: 'Packs', plain: 'Packs', real: null, rule: 'packs flown. Handicaps don\'t count' }
  }
}

/** Whether the time as flown and the adjusted one read differently. */
export const adjusted = ({ realMs, adjustedMs }: TrainingPilot): boolean => formatLap(realMs) !== formatLap(adjustedMs)
export const formatValue = ({ count, adjustedMs }: TrainingPilot): string => count === null ? formatLap(adjustedMs) : String(count)
export const formatGap = (gap: number, { by }: Ranking): string => by === 'MostLaps' ? formatLaps(gap) : by === 'MostPacks' ? formatPacks(gap) : formatLap(gap)
/** Why a pilot who has flown may still have no place. */
export const noPlace = ({ laps, packs }: TrainingPilot, { by, laps: run }: Ranking): string => by === 'BestLaps' && laps ? `Not ${run} laps in a row yet` : packs ? 'No full lap yet' : 'No laps'

export interface Gap { title: string, text: string | null }

/** The gap to the pilot next to this one, in words. Null for a pilot without a place. */
export function gapBeside({ pilots, ranking }: Pick<TrainingDay, 'pilots' | 'ranking'>, index: number, side: 'up' | 'down'): Gap | null {
  const pilot = pilots[index]
  if (!pilot || pilot.position === null) return null
  const gap = side === 'up' ? pilot.gapUp : pilot.gapDown
  const other = pilots[index + (side === 'up' ? -1 : 1)]
  if (gap === null || !other) return { title: side === 'up' ? 'Leading' : 'Nobody behind', text: null }
  if (gap === 0) return { title: `Level with ${other.name}`, text: null }
  return { title: side === 'up' ? `Behind ${other.name}` : `Ahead of ${other.name}`, text: formatGap(gap, ranking) }
}

/** What to do about training that is waiting, and the page for it. */
export function helpFor(problem: string | null, timing = false): { title: string, text: string, to?: string, link?: string } {
  if (problem && timing) return { title: problem, text: 'Laps are being missed until this is fixed.', to: '/settings/timers', link: 'Check the timer' }
  switch (problem) {
    case null: return { title: 'Starting', text: 'Timing starts by itself.' }
    case 'No timer is set up': return { title: problem, text: 'Timing starts by itself once one is connected.', to: '/settings/timers', link: 'Set up a timer' }
    case 'The timer isn\'t connected': return { title: problem, text: 'Timing starts by itself once it is.', to: '/settings/timers', link: 'Check the timer' }
    case 'Choose who is flying': return { title: problem, text: 'Pick a channel, then a pilot. Timing starts by itself.' }
    default: return { title: problem, text: 'FPVTrackside keeps trying.', to: '/settings/timers', link: 'Check the timer' }
  }
}

// ───────────────────────── who is flying ─────────────────────────

/**
 * What to send to put a pilot on a channel, or nobody. Two pilots who are both flying change places.
 * FPVTrackside itself takes a pilot off the channel they were on.
 */
export function seatChanges(seats: Training['channels'], channelId: string, pilotId: string | null): { channelId: string, pilot: string | null }[] {
  const there = seats.find(seat => seat.channelId === channelId)?.pilotId ?? null
  if (there === pilotId) return []
  const from = pilotId === null ? undefined : seats.find(seat => seat.pilotId === pilotId)
  return [{ channelId, pilot: pilotId }, ...(from && there ? [{ channelId: from.channelId, pilot: there }] : [])]
}

export interface Seat { id: string, label: string, color: string, ink: string, pilot: TrainingPilot | null }

/** Every channel and who is on it. `sending` is what was just chosen and isn't known to have arrived. */
export function seatList({ pilots, seats }: Pick<TrainingDay, 'pilots' | 'seats'>, channels: Channel[], channelColors: string[] | null, sending: Record<string, string | null> = {}): Seat[] {
  const colors = colorsByChannel(channels, channelColors)
  const coming = new Set(Object.values(sending))
  return channels.map((channel) => {
    const color = colors.get(channel.id)!
    const twins = channels.filter(({ label }) => label === channel.label).length > 1
    const now = seats.find(({ channelId }) => channelId === channel.id)?.pilotId
    const pilotId = channel.id in sending ? sending[channel.id] : now !== undefined && coming.has(now) ? null : now
    return { id: channel.id, label: twins ? `${channel.band} ${channel.label}` : channel.label, color, ink: inkOn(color), pilot: pilots.find(({ id }) => id === pilotId) ?? null }
  })
}

/** Everyone who could take a channel: those who usually use it, those on the ground, then those flying. */
export function candidates({ pilots, seats }: Pick<TrainingDay, 'pilots' | 'seats'>, channelId: string, usual: Map<string, string | null>, search: string): { title: string, pilots: TrainingPilot[] }[] {
  const wanted = search.trim().toLowerCase()
  const there = seats.find(seat => seat.channelId === channelId)?.pilotId
  const all = pilots.filter(pilot => pilot.id !== there && pilot.name.toLowerCase().includes(wanted)).sort((a, b) => a.name.localeCompare(b.name))
  const own = (pilot: TrainingPilot): boolean => usual.get(pilot.id) === channelId
  return [
    { title: 'Usually on this channel', pilots: all.filter(pilot => !pilot.flying && own(pilot)) },
    { title: 'Everyone else', pilots: all.filter(pilot => !pilot.flying && !own(pilot)) },
    { title: 'Flying now, to swap or move', pilots: all.filter(pilot => pilot.flying) },
  ].filter(group => group.pilots.length)
}

/** Enough to draw and to say which lap came last. Training is one race that grows all day. */
const KEPT_LAPS = 12

/**
 * Who is flying, for the screens. The race says when laps land and the day says how everyone stands, because
 * the race starts again after each pause.
 */
export function trainingView(race: RaceView | null, { pilots, seats, ranking }: TrainingDay, channels: Channel[]): RaceView {
  const fastest = Math.min(...pilots.map(pilot => pilot.bestMs ?? Infinity))
  const flown = new Map(race?.pilots.map(pilot => [pilot.id, pilot]))
  const order = new Map(channels.map((channel, i) => [channel.id, i]))
  return {
    raceId: 'training',
    mode: 'practice',
    targetLaps: 0,
    fastest: null,
    finishLap: null,
    lead: null,
    pilots: [...seats].sort((a, b) => order.get(a.channelId)! - order.get(b.channelId)!).flatMap(({ channelId, pilotId }): PilotState[] => {
      const channel = channels.find(({ id }) => id === channelId)
      const pilot = pilots.find(({ id }) => id === pilotId)
      if (!channel || !pilot) return []
      const now = flown.get(pilotId)
      const packMs = pilot.packTimeSeconds * 1000
      // The stop for a new pack isn't a lap.
      const laps = (now?.laps ?? []).filter(lap => lap.ms <= packMs).slice(-KEPT_LAPS).map(lap => ({ ...lap, fastest: lap.ms <= fastest }))
      const last = laps.at(-1)
      return [{
        id: pilotId,
        name: pilot.name,
        channel,
        color: pilot.color,
        ink: pilot.ink,
        position: pilot.position ?? 0,
        laps,
        lapText: last ? `Last ${formatLap(last.ms)}` : '',
        gapText: pilot.position === null ? '' : ranking.by === 'MostLaps' ? formatLaps(pilot.laps) : ranking.by === 'MostPacks' ? formatPacks(pilot.packs) : '',
        lastMs: last?.ms ?? null,
        bestMs: pilot.bestMs,
        // 0 is the start of the race, not a pass.
        lapStartMs: now?.lapStartMs || null,
        expectedLapMs: null,
        finished: false,
        out: false,
        packMs,
      }]
    }),
  }
}

// ───────────────────────── days ─────────────────────────

const DAY_MS = 86400000
const MOST_DAYS = 400
export const dayOf = (date: Date): string => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`

/** Every day with a training race on it, latest first. One left running overnight covers each day it ran. */
export function daysFlown(races: Pick<RaceSummary, 'eventType' | 'start' | 'end'>[], today: string): string[] {
  const days = new Set([today])
  for (const { eventType, start, end } of races) {
    if (eventType !== 'Training' || !start) continue
    const last = (end ?? today).slice(0, 10)
    for (let at = Date.parse(start.slice(0, 10)), i = 0; i < MOST_DAYS && at <= Date.parse(last); at += DAY_MS, i++) days.add(new Date(at).toISOString().slice(0, 10))
  }
  return [...days].sort().reverse()
}

// ───────────────────────── handicap and pack time ─────────────────────────

/** What a lap counts as at a scale, to the thousandth, as FPVTrackside works it out. */
export function adjust(ms: number, scale: number): number {
  return Math.round(ms / scale)
}

export function formatScale(scale: number): string {
  return String(Math.round(scale * 1000) / 1000)
}

export function parseScale(text: string): number | null {
  const scale = Number(text.trim().replace(',', '.'))
  return text.trim() && scale >= SCALE.min && scale <= SCALE.max ? scale : null
}

export function formatPackTime(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

/** `2:30`, or whole minutes as `2`. */
export function parsePackTime(text: string): number | null {
  const parts = /^(\d{1,2})(?:[:.](\d{2}))?$/.exec(text.trim())
  if (!parts || Number(parts[2] ?? 0) > 59) return null
  const seconds = Number(parts[1]) * 60 + Number(parts[2] ?? 0)
  return seconds >= PACK_TIME.min && seconds <= PACK_TIME.max ? seconds : null
}
