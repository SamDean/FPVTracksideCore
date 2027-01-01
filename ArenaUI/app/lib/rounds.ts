import type { Channel, Pilot, RoundFormat, RoundTotals, Seat, Seed, TotalBy } from './api-types.ts'
import type { RoundStory } from './meeting.ts'
import { formatLap } from './race-state.ts'

// Making and changing rounds and races. FPVTrackside does the seating; this is what to ask it for.

export type How = 'Shuffle' | 'Copy' | 'Ordered' | 'Seeded' | 'Final'

/** The ways to make the next round, the usual one first. `picks` is for those that can leave pilots out. */
export const WAYS: { how: How, name: string, text: string, picks: boolean }[] = [
  { how: 'Shuffle', name: 'Mix the pilots up', text: 'Everyone meets pilots they haven\'t raced yet.', picks: true },
  { how: 'Copy', name: 'Same races again', text: 'The same pilots, on the same channels.', picks: false },
  { how: 'Ordered', name: 'Best pilots together', text: 'The fastest are in the first race, the next fastest in the second.', picks: true },
  { how: 'Seeded', name: 'Best pilots spread out', text: 'Each race gets a fast pilot, so that all races are even.', picks: true },
  { how: 'Final', name: 'Final', text: 'The best are in race A, the next in race B.', picks: false },
]

export const KINDS = [
  { value: 'TimeTrial', label: 'Time trial', text: 'Fastest laps count. Good for qualifying.' },
  { value: 'Race', label: 'Race', text: 'First over the line wins.' },
  { value: 'Practice', label: 'Practice', text: 'Laps are timed, and nobody wins.' },
  { value: 'Endurance', label: 'Endurance', text: 'Most laps in the time wins.' },
  { value: 'CasualPractice', label: 'Casual practice', text: 'Practice without a time limit.' },
  { value: 'Freestyle', label: 'Freestyle', text: 'No laps at all.' },
  { value: 'Game', label: 'Team game', text: 'Teams score at the gates.' },
]

/** What the next round is flown as when nobody says: qualifying leads to races once it decides who meets whom. */
export const nextKind = (how: How, eventType: string): string => eventType === 'TimeTrial' && (how === 'Ordered' || how === 'Seeded') ? 'Race' : eventType
export const kindName = (eventType: string): string => KINDS.find(({ value }) => value === eventType)?.label.toLowerCase() ?? eventType

/** A bracket or format whose last round this is, with every race flown: it makes no more. */
export function isOver({ round, races }: RoundStory, rounds: RoundStory[]): boolean {
  return !!round.makesRounds && races.length > 0 && races.every(({ race }) => race.state === 'finished')
    && !rounds.some(({ round: other }) => other.stage === round.stage && other.order > round.order)
}

/** Only these have places, and so results to set by hand. */
export const hasPlaces = (eventType: string): boolean => ['Race', 'Endurance', 'AggregateLaps', 'Enduro'].includes(eventType)

export interface Ranked { id: string, name: string, /** Their time or points. Null without one. */ detail: string | null }

/** Everyone who could fly, the best first. Those the ranking doesn't know come last, in the event's order. */
export function rank(pilots: Pilot[], order: { pilotId: string, detail: string | null }[]): Ranked[] {
  const known = new Map(pilots.map(pilot => [pilot.id, pilot]))
  const ranked = order.flatMap(({ pilotId, detail }) => {
    const pilot = known.get(pilotId)
    return pilot ? [{ id: pilotId, name: pilot.name, detail }] : []
  })
  const seen = new Set(ranked.map(({ id }) => id))
  return [...ranked, ...pilots.filter(pilot => !seen.has(pilot.id)).map(({ id, name }) => ({ id, name, detail: null }))]
}
export const fromSeeds = (seeds: Seed[]): { pilotId: string, detail: string | null }[] => seeds.map(({ pilotId, bestSeconds }) => ({ pilotId, detail: bestSeconds === null ? null : formatLap(bestSeconds * 1000) }))
export const fromPoints = ({ pilots }: RoundTotals): { pilotId: string, detail: string | null }[] => [...pilots].sort((a, b) => b.total - a.total || a.position - b.position).map(({ pilotId, total }) => ({ pilotId, detail: total ? `${total} ${total === 1 ? 'point' : 'points'}` : null }))

/** The usual cuts that would leave someone out. */
export const cuts = (count: number): number[] => [64, 32, 16, 8, 4].filter(size => size < count)

export const pilotsIn = ({ races }: RoundStory): Set<string> => new Set(races.flatMap(({ race }) => race.pilots.map(({ pilotId }) => pilotId)))
/** Practice pilots aren't put in races by FPVTrackside either. */
export const racers = (pilots: Pilot[]): Pilot[] => pilots.filter(({ practicePilot }) => !practicePilot)

/** The rounds a pilot's best laps are looked for in: all qualifying up to this one, or this one when there was none. */
export function qualifying(rounds: RoundStory[], round: RoundStory): RoundStory[] {
  const before = rounds.slice(0, rounds.indexOf(round) + 1).filter(other => other.round.eventType === 'TimeTrial')
  return before.length ? before : [round]
}

/** Formats that can take this many pilots, the closest fit first, and how many were left out for being too small. */
export function formatsFor(formats: RoundFormat[], count: number, search: string): { shown: RoundFormat[], tooSmall: number } {
  const words = search.trim().toLowerCase().split(/\s+/)
  const found = formats.filter(({ name, description }) => words.every(word => `${name} ${description ?? ''}`.toLowerCase().includes(word)))
  const fits = found.filter(({ pilots }) => pilots === null || pilots >= count)
  const spare = ({ pilots }: RoundFormat): number => pilots === null ? 0.5 : pilots - count
  return { shown: fits.sort((a, b) => spare(a) - spare(b) || a.name.localeCompare(b.name)), tooSmall: found.length - fits.length }
}

// ───────────────────────── one race ─────────────────────────

export interface ChannelSeat { channel: Channel, pilotId: string | null }

/** Every channel of the event, and any other a pilot in this race is on. */
export function seatsOf(channels: Channel[], seats: Seat[]): ChannelSeat[] {
  const all = [...channels, ...seats.map(({ channel }) => channel).filter(channel => !channels.some(({ id }) => id === channel.id))]
  return all.map(channel => ({ channel, pilotId: seats.find(seat => seat.channel.id === channel.id)?.pilotId ?? null }))
}

/** Puts a pilot on a channel. One who is in the race already changes places with whoever was there. */
export function seatPilot(seats: ChannelSeat[], channelId: string, pilotId: string | null): ChannelSeat[] {
  const there = seats.find(({ channel }) => channel.id === channelId)?.pilotId ?? null
  return seats.map((seat) => {
    if (seat.channel.id === channelId) return { ...seat, pilotId }
    return pilotId !== null && seat.pilotId === pilotId ? { ...seat, pilotId: there } : seat
  })
}

/** Tapping pilots in the order they finished. Tapping one again takes them out, and those behind move up. */
export const tapFinish = (order: string[], pilotId: string): string[] => order.includes(pilotId) ? order.filter(id => id !== pilotId) : [...order, pilotId]

// ───────────────────────── totals ─────────────────────────

export const TOTALS: { by: TotalBy, label: string }[] = [
  { by: 'Points', label: 'Points' },
  { by: 'BestLaps', label: 'Best laps' },
  { by: 'EventLaps', label: 'Race laps' },
  { by: 'RaceTime', label: 'Race time' },
  { by: 'LapCount', label: 'Laps flown' },
]

export function totalRule({ by, laps }: Pick<RoundTotals, 'by' | 'laps'>): string {
  switch (by) {
    case 'Points': return 'Points from these rounds, added up.'
    case 'BestLaps':
    case 'EventLaps': return laps === 1 ? 'The fastest single lap.' : `The fastest ${laps} laps in a row.`
    case 'RaceTime': return 'The fastest whole race.'
    case 'LapCount': return 'All laps flown, added up.'
    case 'PackCount': return 'Every race flown is a pack.'
  }
}
export const isTimed = (by: TotalBy): boolean => ['BestLaps', 'EventLaps', 'RaceTime'].includes(by)
export const formatTotal = (by: TotalBy, { total, timeSeconds }: Pick<RoundTotals['pilots'][number], 'total' | 'timeSeconds'>): string => isTimed(by) ? formatLap(timeSeconds === null ? null : timeSeconds * 1000) : String(total)

/** What someone wants to do to the round or race they are looking at. */
export type RoundTool = 'new' | 'next' | 'format' | 'fill' | 'totals' | 'rename' | 'delete-round' | 'add-race' | 'seats' | 'result' | 'reset' | 'delete-race' | 'pilot'
