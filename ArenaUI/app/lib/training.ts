import type { Channel, Pilot, Training, TrainingStanding } from './api-types.ts'
import { colorsByChannel, columnHeight, inkOn } from './race-state.ts'

// A training day as the Training page shows it. Ranks, gaps and packs are FPVTrackside's own.

export const SCALE = { min: 0.5, max: 3, step: 0.05 }
export const PACK_TIME = { min: 10, max: 3600, step: 10 }

export interface TrainingPilot {
  id: string
  name: string
  channel: Channel | null
  color: string
  ink: string
  position: number | null
  laps: number
  packs: number
  scale: number
  packTimeSeconds: number
  bestMs: number | null
  adjustedMs: number | null
  gapUpMs: number | null
  gapDownMs: number | null
}

const NO_CHANNEL = '#2a6475'
const toMs = (seconds: number | null): number | null => seconds === null ? null : Math.round(seconds * 1000)

export function buildTraining(standings: TrainingStanding[], pilots: Pilot[], channels: Channel[], channelColors: string[] | null): TrainingPilot[] {
  const colors = colorsByChannel(channels, channelColors)
  const channelOf = new Map(pilots.map(pilot => [pilot.id, pilot.channel]))
  return standings.map((standing) => {
    const channel = channelOf.get(standing.pilotId) ?? null
    const color = (channel && colors.get(channel.id)) ?? NO_CHANNEL
    return {
      id: standing.pilotId,
      name: standing.name,
      channel,
      color,
      ink: inkOn(color),
      position: standing.position,
      laps: standing.laps,
      packs: standing.packs,
      scale: standing.scale,
      packTimeSeconds: standing.packTimeSeconds,
      bestMs: toMs(standing.bestSeconds),
      adjustedMs: toMs(standing.adjustedSeconds),
      gapUpMs: toMs(standing.gapUpSeconds),
      gapDownMs: toMs(standing.gapDownSeconds),
    }
  })
}

/** How tall a time stands beside the others shown. Faster is taller, as everywhere in the arena. */
export function columnHeights(pilots: TrainingPilot[]): (ms: number | null) => number {
  const times = pilots.flatMap(({ bestMs, adjustedMs }) => [bestMs, adjustedMs]).filter(ms => ms !== null).sort((a, b) => a - b)
  const typical = times[Math.floor(times.length / 2)]
  return ms => ms === null ? 0 : columnHeight(ms, times[0]!, typical)
}

export interface Gap { title: string, ms: number | null }

/** The gap to the pilot next to this one, in words. Null for a pilot without a lap. */
export function gapBeside(pilots: TrainingPilot[], index: number, side: 'up' | 'down'): Gap | null {
  const pilot = pilots[index]
  if (!pilot || pilot.adjustedMs === null) return null
  const ms = side === 'up' ? pilot.gapUpMs : pilot.gapDownMs
  const other = pilots[index + (side === 'up' ? -1 : 1)]
  if (ms === null || !other) return { title: side === 'up' ? 'Leading' : 'Nobody behind', ms: null }
  if (ms === 0) return { title: `Level with ${other.name}`, ms }
  return { title: side === 'up' ? `Behind ${other.name}` : `Ahead of ${other.name}`, ms }
}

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

export function formatPacks(packs: number): string {
  return `${packs} ${packs === 1 ? 'pack' : 'packs'} flown`
}
