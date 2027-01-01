import type { Channel, Detection, Lap, Race, Result } from './api-types.ts'

// Turns what the API reports about a race into what the arena shows. Only crossings, laps
// and results go in: nothing here knows, or guesses, where a pilot is between gates.

/** race: order on the course. timetrial: best consecutive laps. practice: best lap. */
export type Mode = 'race' | 'timetrial' | 'practice'

export interface LapColumn {
  number: number
  ms: number
  /** Race time at the end of the lap. */
  endMs: number
  /** World units, from SPEC.md: faster is taller. */
  height: number
  fastest: boolean
}

export interface PilotState {
  id: string
  name: string
  channel: Channel
  color: string
  /** Text colour that reads on `color`. */
  ink: string
  /** Shared in a dead heat. Use the array order for placing things. */
  position: number
  /** Valid laps, without the holeshot. */
  laps: LapColumn[]
  lapText: string
  gapText: string
  lastMs: number | null
  bestMs: number | null
  /** Race time when the lap in progress began. */
  lapStartMs: number | null
  /** What the lap in progress is measured against, or null when there is nothing to go by. */
  expectedLapMs: number | null
  finished: boolean
  /** Did not finish. Only known once the race has results. */
  out: boolean
  /** Was still flying when the race was interrupted. */
  cut?: boolean
  /** Out of a race that is still being flown. They may come back. */
  crashed?: boolean
  /** In training: a longer gap than this between passes is a change of pack, not a lap. */
  packMs?: number
}

export interface RaceView {
  raceId: string
  mode: Mode
  targetLaps: number
  /** In display order. */
  pilots: PilotState[]
  fastest: { pilotId: string, name: string, ms: number } | null
  /** The lap that ends the race for whoever flies it. Null when it is flown for time, or for the best lap. */
  finishLap: number | null
  /** The latest time someone else went to the front, at the crossing that proved it. */
  lead: LeadChange | null
}

export interface LeadChange { pilotId: string, fromId: string, atMs: number }

export interface RaceInput {
  race: Race
  detections: Detection[]
  channels: Channel[]
  channelColors: string[] | null
  ended: boolean
  crashedOut?: string[]
}

export type Board =
  | { kind: 'waiting', title: string }
  | { kind: 'clock', title: string, ms: number }
  | { kind: 'lap' | 'fastest', title: string, ms: number }
  | { kind: 'finished', title: string, ms: number | null }
  | { kind: 'out', title: string }

export const FLASH_MS = 3000
const PALETTE = ['#ff3b47', '#2f6bff', '#ffc400', '#e23bd8', '#19b96b', '#16b8d8', '#ff8a1f', '#f2f6f7']
const DASH = '–'

export function modeOf(eventType: string): Mode {
  if (['Race', 'Endurance', 'AggregateLaps', 'Enduro'].includes(eventType)) return 'race'
  return eventType === 'TimeTrial' ? 'timetrial' : 'practice'
}

export function formatLap(ms: number | null, decimals = 2): string {
  if (ms === null) return DASH
  const unit = 10 ** (3 - decimals)
  const rounded = decimals === 1 ? Math.floor(ms / unit) * unit : Math.round(ms / unit) * unit
  const minutes = Math.floor(rounded / 60000)
  const seconds = ((rounded - minutes * 60000) / 1000).toFixed(decimals)
  return minutes ? `${minutes}:${seconds.padStart(decimals + 3, '0')}` : seconds
}

export function formatClock(ms: number): string {
  const hundredths = Math.floor(Math.max(0, ms) / 10)
  const seconds = ((hundredths % 6000) / 100).toFixed(2).padStart(5, '0')
  return `${Math.floor(hundredths / 6000)}:${seconds}`
}

export function inkOn(color: string): string {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const value = Number.parseInt(color.slice(at, at + 2), 16) / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  }) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.2 ? '#05161c' : '#ffffff'
}

/** Same rule as `EventManager.SetChannelColors`: by frequency, and channels that overlap share a colour. */
export function colorsByChannel(channels: Channel[], themeColors: string[] | null): Map<string, string> {
  const colors = themeColors?.length ? themeColors : PALETTE
  const byChannel = new Map<string, string>()
  let index = -1
  let last: Channel | null = null
  for (const channel of [...channels].sort((a, b) => a.frequency - b.frequency || (a.band < b.band ? -1 : 1))) {
    if (!last || Math.abs(channel.frequency - last.frequency) >= 15) index++
    byChannel.set(channel.id, colors[index % colors.length]!.toLowerCase())
    last = channel
  }
  return byChannel
}

const sector = (d: Detection): number => d.lapNumber * 100 + d.timingSystemIndex

/** `typical` is the median lap. It widens the scale when one false short lap would flatten all the others. */
export function columnHeight(ms: number, fastest: number, typical = fastest): number {
  const spread = Math.max(fastest * 0.2, (typical - fastest) * 1.5)
  const slow = Math.min(1, Math.max(0, (ms - fastest) / spread))
  return 1.15 - slow
}

/** Who led after each crossing of a race, in the order they were flown. The first to cross takes the lead from nobody. */
function lastLeadChange(counted: Detection[]): LeadChange | null {
  const latest = new Map<string, Detection>()
  let leader: Detection | null = null
  let change: LeadChange | null = null
  for (const crossing of [...counted].sort((a, b) => a.raceTimeMs - b.raceTimeMs)) {
    const before = latest.get(crossing.pilotId)
    if (before && sector(before) >= sector(crossing)) continue
    latest.set(crossing.pilotId, crossing)
    if (leader && leader.pilotId !== crossing.pilotId) {
      if (sector(crossing) <= sector(leader)) continue
      change = { pilotId: crossing.pilotId, fromId: leader.pilotId, atMs: crossing.raceTimeMs }
    }
    leader = crossing
  }
  return change
}

export function bestRun(laps: Pick<Lap, 'lengthSeconds'>[], count: number): number {
  let best = Infinity
  for (let i = 0; i + count <= laps.length; i++) {
    best = Math.min(best, laps.slice(i, i + count).reduce((sum, lap) => sum + lap.lengthSeconds * 1000, 0))
  }
  return best
}

export function buildRaceView({ race, detections, channels, channelColors, ended, crashedOut = [] }: RaceInput): RaceView {
  const mode = modeOf(race.eventType)
  const colors = colorsByChannel(channels, channelColors)
  const lapLimited = race.eventType === 'Race' && race.targetLaps > 0
  const counted = detections.filter(d => d.valid && (!lapLimited || sector(d) <= race.targetLaps * 100))

  const entries = race.pilots.map((seat, seatIndex) => {
    const crossings = counted.filter(d => d.pilotId === seat.pilotId).sort((a, b) => sector(a) - sector(b) || a.raceTimeMs - b.raceTimeMs)
    const laps = race.laps.filter(lap => lap.valid && lap.number > 0 && lap.pilotId === seat.pilotId
      && (!lapLimited || lap.number <= race.targetLaps)).sort((a, b) => a.number - b.number)
    const result: Result | undefined = ended ? race.results.find(r => r.pilotId === seat.pilotId) : undefined
    return { seat, seatIndex, crossings, latest: crossings.at(-1) ?? null, laps, result, bestMs: bestRun(laps, 1), runMs: bestRun(laps, Math.max(1, race.targetLaps)) }
  })
  type Entry = typeof entries[number]

  const bySeat = (a: Entry, b: Entry): number => a.seatIndex - b.seatIndex
  const byTime = (a: number, b: number): number => a === b ? 0 : a - b
  const onCourse = (a: Entry, b: Entry): number => {
    if (!a.latest || !b.latest) return Number(!a.latest) - Number(!b.latest)
    return sector(b.latest) - sector(a.latest) || a.latest.raceTimeMs - b.latest.raceTimeMs
  }
  const compare = (a: Entry, b: Entry): number => {
    if (mode === 'race') return onCourse(a, b)
    return (mode === 'timetrial' ? byTime(a.runMs, b.runMs) : 0) || byTime(a.bestMs, b.bestMs)
  }
  const hasResults = mode !== 'practice' && entries.length > 0 && entries.every(entry => entry.result)
  entries.sort((a, b) => (hasResults ? a.result!.position - b.result!.position : compare(a, b)) || bySeat(a, b))

  let fastest: RaceView['fastest'] = null
  let fastestLapId: string | null = null
  let fastestEndedAt = Infinity
  for (const { seat, laps } of entries) {
    for (const lap of laps) {
      const ms = lap.lengthSeconds * 1000
      const endedAt = lap.raceTimeSeconds
      if (fastest && (ms > fastest.ms || (ms === fastest.ms && endedAt >= fastestEndedAt))) continue
      fastest = { pilotId: seat.pilotId, name: seat.name, ms }
      fastestLapId = lap.id
      fastestEndedAt = endedAt
    }
  }

  const allLaps = entries.flatMap(entry => entry.laps.map(lap => lap.lengthSeconds * 1000)).sort((a, b) => a - b)
  const typical = allLaps[Math.floor(allLaps.length / 2)]

  const leader = entries[0]
  const gapText = (entry: Entry, index: number): string => {
    if (mode === 'practice') return formatLap(Number.isFinite(entry.bestMs) ? entry.bestMs : null)
    if (mode === 'timetrial') return formatLap(Number.isFinite(entry.runMs) ? entry.runMs : null)
    if (entry.result?.dnf) return 'DNF'
    if (!entry.latest) return DASH
    if (index === 0) return 'Leader'
    const at = sector(entry.latest)
    const ahead = leader?.crossings.find(d => sector(d) === at)
    const gap = ahead ? entry.latest.raceTimeMs - ahead.raceTimeMs : -1
    return gap < 0 ? DASH : `+${formatLap(gap)}`
  }

  const positions: number[] = []
  const pilots = entries.map((entry, index): PilotState => {
    const previous = entries[index - 1]
    const shared = previous && !hasResults && (mode !== 'race' || (entry.latest && previous.latest)) && Number.isFinite(mode === 'race' ? 0 : entry.bestMs) && compare(previous, entry) === 0
    const position = hasResults ? entry.result!.position : shared ? positions[index - 1]! : index + 1
    positions.push(position)

    const lastLap = entry.laps.at(-1)
    const lapLine = entry.crossings.filter(d => d.isLapEnd).at(-1)
    const flownOut = lapLimited && (lastLap?.number ?? 0) >= race.targetLaps
    const finished = ended || flownOut
    const current = (lapLine?.lapNumber ?? 0) + 1
    const color = colors.get(entry.seat.channel.id) ?? PALETTE[entry.seatIndex % PALETTE.length]!
    const limited = mode === 'race' && lapLimited
    return {
      id: entry.seat.pilotId,
      name: entry.seat.name,
      channel: entry.seat.channel,
      color,
      ink: inkOn(color),
      position,
      laps: entry.laps.map(lap => ({
        number: lap.number,
        ms: lap.lengthSeconds * 1000,
        endMs: lap.raceTimeSeconds * 1000,
        height: columnHeight(lap.lengthSeconds * 1000, fastest!.ms, typical),
        fastest: lap.id === fastestLapId,
      })),
      lapText: ended ? `${entry.laps.length} ${entry.laps.length === 1 ? 'lap' : 'laps'}` : limited ? finished ? 'Finished' : current === race.targetLaps && current > 1 ? 'Last lap' : `Lap ${Math.min(current, race.targetLaps)}/${race.targetLaps}` : `Lap ${current}`,
      gapText: gapText(entry, index),
      lastMs: lastLap ? lastLap.lengthSeconds * 1000 : null,
      bestMs: Number.isFinite(entry.bestMs) ? entry.bestMs : null,
      lapStartMs: finished ? null : lapLine?.raceTimeMs ?? 0,
      expectedLapMs: lastLap ? lastLap.lengthSeconds * 1000 : fastest?.ms ?? null,
      finished,
      out: entry.result?.dnf ?? false,
      cut: ended && !flownOut && !!race.start && !race.end,
      crashed: !finished && crashedOut.includes(entry.seat.pilotId),
    }
  })

  return { raceId: race.id, mode, targetLaps: race.targetLaps, pilots, fastest, finishLap: lapLimited ? race.targetLaps : null, lead: mode === 'race' ? lastLeadChange(counted) : null }
}

/**
 * `nowMs` is race time on the same clock as the crossings. Null before the start tone.
 */
export function boardFor(pilot: PilotState, nowMs: number | null): Board {
  const last = pilot.laps.at(-1)
  if (pilot.out) return { kind: 'out', title: 'Did not finish' }
  if (nowMs === null) return { kind: 'waiting', title: 'Ready' }
  if (pilot.crashed) return { kind: 'out', title: 'Crashed out' }
  if (pilot.packMs !== undefined) return trainingBoard(pilot, nowMs, pilot.packMs)
  if (last && nowMs - last.endMs < FLASH_MS && nowMs >= last.endMs) {
    return { kind: last.fastest ? 'fastest' : 'lap', title: last.fastest ? 'Fastest lap' : `Lap ${last.number}`, ms: last.ms }
  }
  if (pilot.finished || pilot.lapStartMs === null) return { kind: 'finished', title: !last ? 'No laps' : pilot.cut ? 'Last lap' : 'Finished, last lap', ms: pilot.lastMs }
  return { kind: 'clock', title: pilot.lapText.split('/')[0]!, ms: Math.max(0, nowMs - pilot.lapStartMs) }
}

/** Training has no lap to finish on, so the clock runs only while the pilot seems to be up. */
function trainingBoard(pilot: PilotState, nowMs: number, packMs: number): Board {
  const last = pilot.laps.at(-1)
  if (last && nowMs >= last.endMs && nowMs - last.endMs < FLASH_MS) return { kind: last.fastest ? 'fastest' : 'lap', title: last.fastest ? 'Fastest today' : 'Last lap', ms: last.ms }
  if (pilot.lapStartMs === null || nowMs - pilot.lapStartMs > packMs) return { kind: 'waiting', title: 'Ready' }
  return { kind: 'clock', title: 'This lap', ms: Math.max(0, nowMs - pilot.lapStartMs) }
}

/** How full the tile for the lap in progress is. A clock, not a position on the course. */
export function lapFill(pilot: PilotState, nowMs: number | null): number {
  if (nowMs === null || pilot.lapStartMs === null || !pilot.expectedLapMs || pilot.out || pilot.crashed) return 0
  return Math.min(1, Math.max(0, (nowMs - pilot.lapStartMs) / pilot.expectedLapMs))
}

export interface Featured { id: string | null, since: number }
/** Long enough to follow someone. With eight pilots training, a lap lands every few seconds. */
const FEATURED_MS = 20000

/** Keeps a pilot who is still flying on the big screen for a while, before whoever is next. */
export function holdFeatured(next: string | null, held: Featured, view: RaceView, atMs: number): Featured {
  if (next === held.id) return held
  return atMs - held.since < FEATURED_MS && view.pilots.some(({ id }) => id === held.id) ? held : { id: next, since: atMs }
}

/** Who is where, the big screen first. Only the two who change places move, so that everyone else can still be found. */
export function arrangeScreens(places: string[], flying: string[], featured: string | null): string[] {
  const next = [...places.filter(id => flying.includes(id)), ...flying.filter(id => !places.includes(id))]
  const at = next.indexOf(featured ?? '')
  if (at <= 0) return next
  if (next[0] === places[0]) [next[0], next[at]] = [next[at]!, next[0]!]
  else next.unshift(...next.splice(at, 1))
  return next
}

/** The pilot on the big screen: the pinned one, the leader, or in practice whoever last finished a lap. */
export function featuredPilot(view: RaceView, nowMs: number | null, pinned: string | null): string | null {
  if (pinned && view.pilots.some(p => p.id === pinned)) return pinned
  const first = view.pilots[0]?.id ?? null
  if (view.mode !== 'practice' || nowMs === null) return first

  const laps = view.pilots.flatMap(p => p.laps.map(lap => ({ id: p.id, endMs: lap.endMs }))).sort((a, b) => a.endMs - b.endMs)
  let shown = first
  let shownAt = -Infinity
  laps.forEach((lap, i) => {
    const showAt = Math.max(lap.endMs, shownAt + FLASH_MS)
    const overtaken = laps[i + 1] && laps[i + 1]!.endMs <= showAt
    if (overtaken || showAt > nowMs || lap.endMs > nowMs) return
    shown = lap.id
    shownAt = showAt
  })
  return shown
}

/** The race as it stood at `atMs`, for replaying a finished one from its crossings. */
export function raceAt(race: Race, detections: Detection[], atMs: number): { race: Race, detections: Detection[] } {
  const seen = detections.filter(d => d.raceTimeMs <= atMs)
  const ids = new Set(seen.map(d => d.id))
  return { race: { ...race, laps: race.laps.filter(lap => ids.has(lap.detectionId)) }, detections: seen }
}
