import type { Channel, Detection, Meeting, Pilot, Race, Round } from './api-types.ts'
import { bestRun, buildRaceView, colorsByChannel, formatLap, inkOn, type PilotState, type RaceView } from './race-state.ts'

// The event as the Rounds, Results and Pilots pages tell it. Everything is worked out from
// GET /meeting: valid laps only, never the holeshot, and nothing the API doesn't say.

export interface Placing {
  pilot: PilotState
  position: number
  /** The time that put them there: the finish on the race clock, or the best consecutive laps. */
  time: string
  detail: string
}

export interface RaceStory {
  race: Race
  name: string
  roundName: string
  view: RaceView
  /** Someone finished a lap. */
  flown: boolean
  /** It has places although nobody flew a lap, because someone set them. */
  byHand: boolean
  /** First to third, and whoever ties with them. Empty in practice, and when nobody finished. */
  podium: Placing[]
  /** One line on how it ended, or null while there is nothing to say. */
  outcome: string | null
}

export interface RoundStory { round: Round, name: string, races: RaceStory[] }

/** One pilot's part in one race. */
export interface Flight {
  story: RaceStory
  state: PilotState
  /** Null in practice. */
  finish: string | null
}

export interface PilotStory {
  id: string
  name: string
  pilot: Pilot | null
  channel: Channel | null
  color: string
  ink: string
  flights: Flight[]
  holeshotMs: number | null
  bestMs: number | null
  /** The race their best lap was in. */
  bestRaceId: string | null
  runMs: number | null
}

export interface EventStory {
  rounds: RoundStory[]
  /** In running order. */
  races: RaceStory[]
  pilots: PilotStory[]
  /** How many laps in a row `runMs` counts. */
  runLaps: number
}

export type Best = 'bestMs' | 'runMs' | 'holeshotMs'

const NO_CHANNEL = '#2a6475'

export function ordinal(position: number): string {
  const tens = position % 100
  const suffix = tens > 10 && tens < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][position % 10] ?? 'th'
  return `${position}${suffix}`
}

function laps(count: number): string {
  return `${count} ${count === 1 ? 'lap' : 'laps'}`
}

/** The meeting leaves crossings out, but every lap says when its own ended. Split gates are not in it. */
export function crossingsOf(race: Race): Detection[] {
  return race.laps.map(lap => ({
    id: lap.detectionId, pilotId: lap.pilotId, raceTimeMs: Math.round(lap.raceTimeSeconds * 1000), isLapEnd: true, timingSystemIndex: 0, lapNumber: lap.number, valid: lap.valid,
  }))
}

function placing(race: Race, view: RaceView, pilot: PilotState): Placing {
  const position = pilot.position
  if (view.mode === 'timetrial') {
    return { pilot, position, time: pilot.gapText, detail: view.targetLaps > 1 ? `Best ${view.targetLaps} laps` : 'Best lap' }
  }
  const best = `Best lap ${formatLap(pilot.bestMs)}`
  const last = pilot.laps.at(-1)
  if (!last) return { pilot, position, time: '', detail: 'Set by hand' }
  const clock = formatLap(last.endMs)
  // Whoever flies longest wins an endurance race, so the laps are the result and the time only splits them.
  if (race.eventType !== 'Race') return { pilot, position, time: laps(pilot.laps.length), detail: `${clock}   ${best}` }
  return { pilot, position, time: clock, detail: position === 1 ? best : `${pilot.gapText}   ${best}` }
}

function raceStory(race: Race, roundName: string, channels: Channel[], channelColors: string[] | null): RaceStory {
  const ended = race.state === 'finished'
  const view = buildRaceView({ race, detections: crossingsOf(race), channels, channelColors, ended })
  const flown = view.pilots.some(pilot => pilot.laps.length)
  const byHand = ended && !flown && view.mode === 'race' && race.results.some(({ dnf }) => !dnf)
  const finishers = ended && view.mode !== 'practice' && race.results.length
    ? view.pilots.filter(pilot => !pilot.out && (pilot.laps.length || byHand) && (view.mode === 'race' || /\d/.test(pilot.gapText)))
    : []
  const podium = finishers.filter(pilot => pilot.position <= 3).map(pilot => placing(race, view, pilot))
  const winners = podium.filter(place => place.position === 1).map(place => place.pilot.name)
  let outcome: string | null = null
  if (ended) {
    if (winners.length) outcome = winners.join(' and ')
    else if (!flown) outcome = 'No laps'
    else outcome = view.mode === 'practice' ? `Fastest ${view.fastest!.name}` : 'No finishers'
  }
  return { race, name: race.name, roundName, view, flown, byHand, podium, outcome }
}

function lowest(values: number[]): number | null {
  const least = Math.min(...values)
  return Number.isFinite(least) ? least : null
}

export function buildEventStory(meeting: Meeting, channelColors: string[] | null): EventStory {
  const { channels } = meeting.event
  const colors = colorsByChannel(channels, channelColors)
  const runLaps = Math.max(1, meeting.event.pbLaps)
  const rounds = [...meeting.rounds].sort((a, b) => a.order - b.order).map((round): RoundStory => {
    const name = round.name || `${round.eventType.replace(/([a-z])([A-Z])/g, '$1 $2')} round ${round.number}`
    return { round, name, races: meeting.races.filter(race => race.roundId === round.id).map(race => raceStory(race, name, channels, channelColors)) }
  })
  const races = rounds.flatMap(round => round.races)

  // Pilots taken off the event's list keep the races they flew.
  const known = new Map<string, { name: string, pilot: Pilot | null, channel: Channel | null }>()
  for (const pilot of meeting.pilots) known.set(pilot.id, { name: pilot.name, pilot, channel: pilot.channel })
  for (const seat of races.flatMap(story => story.race.pilots)) {
    const entry = known.get(seat.pilotId)
    if (!entry) known.set(seat.pilotId, { name: seat.name, pilot: null, channel: seat.channel })
    else entry.channel ??= seat.channel
  }

  const pilots = [...known].map(([id, { name, pilot, channel }]): PilotStory => {
    const flights = races.filter(story => story.race.state === 'finished' && story.flown).flatMap((story): Flight[] => {
      const state = story.view.pilots.find(seat => seat.id === id)
      if (!state) return []
      const finish = story.view.mode === 'practice' || !story.race.results.length ? null : state.out ? 'DNF' : ordinal(state.position)
      return [{ story, state, finish }]
    })
    // FPVTrackside's own lap records count laps flown after the finish, so these do too.
    const timed = races.map(({ race }) => {
      const own = race.laps.filter(lap => lap.pilotId === id && lap.valid).sort((a, b) => a.number - b.number)
      const counted = own.filter(lap => lap.number > 0)
      return { raceId: race.id, holeshot: own.find(lap => lap.number === 0), best: bestRun(counted, 1), run: bestRun(counted, runLaps) }
    })
    const bestMs = lowest(timed.map(({ best }) => best))
    const color = (channel && colors.get(channel.id)) ?? NO_CHANNEL
    return {
      id, name, pilot, channel, color,
      ink: inkOn(color),
      flights,
      holeshotMs: lowest(timed.map(({ holeshot }) => holeshot ? holeshot.lengthSeconds * 1000 : Infinity)),
      bestMs,
      bestRaceId: bestMs === null ? null : timed.find(({ best }) => best === bestMs)!.raceId,
      runMs: lowest(timed.map(({ run }) => run)),
    }
  }).sort((a, b) => a.name.localeCompare(b.name))

  return { rounds, races, pilots, runLaps }
}

/** Fastest first, and those without a time by name at the end. Equal times share a rank. */
export function rankBy(pilots: PilotStory[], best: Best): { pilot: PilotStory, rank: number | null }[] {
  const ranked = [...pilots].sort((a, b) => (a[best] ?? Infinity) === (b[best] ?? Infinity) ? 0 : (a[best] ?? Infinity) - (b[best] ?? Infinity))
  let rank = 0
  return ranked.map((pilot, i) => {
    if (pilot[best] === null) return { pilot, rank: null }
    if (i === 0 || formatLap(pilot[best]) !== formatLap(ranked[i - 1]![best])) rank = i + 1
    return { pilot, rank }
  })
}

/** The latest race with something to show, by when it ended. */
export function latestFlown(races: RaceStory[]): RaceStory | null {
  return races.filter(story => story.race.state === 'finished' && (story.flown || story.byHand))
    .reduce<RaceStory | null>((latest, story) => !latest || (story.race.end ?? '') >= (latest.race.end ?? '') ? story : latest, null)
}

/** What a race director wants in front of them: the race that is on, or the next one to fly. */
export function raceToWatch(races: RaceStory[]): RaceStory | null {
  const current = races.findIndex(story => story.race.isCurrent)
  if (current >= 0 && races[current]!.race.state !== 'finished') return races[current]!
  const pending = (story: RaceStory): boolean => story.race.state === 'pending'
  return races.slice(current + 1).find(pending) ?? races.find(pending) ?? races[current] ?? races.at(-1) ?? null
}

/** Finds a race by its name, its round, or anyone in it. Every word has to match something. */
export function matchesRace(story: RaceStory, search: string): boolean {
  const text = [story.name, story.roundName, story.race.pilots.map(seat => seat.name).join(' ')].join(' ').toLowerCase()
  return search.toLowerCase().split(/\s+/).every(word => text.includes(word))
}

/** How often a pilot finished where, best first: `2 × 1st, 3rd, DNF`. */
export function finishes(flights: Flight[]): string {
  const counts = new Map<string, number>()
  for (const { finish } of flights) if (finish) counts.set(finish, (counts.get(finish) ?? 0) + 1)
  const rank = (finish: string): number => Number.parseInt(finish) || Infinity
  return [...counts].sort(([a], [b]) => rank(a) === rank(b) ? 0 : rank(a) - rank(b)).map(([finish, count]) => count > 1 ? `${count} × ${finish}` : finish).join(', ')
}
