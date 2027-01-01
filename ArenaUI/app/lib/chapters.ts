import type { Race } from './api-types.ts'

// YouTube makes chapters from a list of times in a video's description. It wants the first at 0:00,
// three or more, and ten seconds or longer each.
const LEAST_MS = 10000
const LEAST = 3
/** The longest description YouTube takes. */
const MOST_LETTERS = 5000
const DAY_MS = 86400000

type Flown = Pick<Race, 'name' | 'start' | 'pilots'>

/** Setting a result by hand gives a race that wasn't flown a start and an end at that moment. */
export const inVideo = ({ start, end }: Pick<Race, 'start' | 'end'>): boolean => !!start && !!end && Date.parse(end) - Date.parse(start) >= 1000

/** "1:05" or "1:02:03" as milliseconds. Null when it isn't a time. */
export function parseVideoTime(text: string): number | null {
  const [, hours, minutes, seconds] = /^(?:(\d{1,2}):)?(\d{1,3}):([0-5]\d)$/.exec(text.trim()) ?? []
  if (seconds === undefined || (hours !== undefined && Number(minutes) > 59)) return null
  return (Number(hours ?? 0) * 3600 + Number(minutes) * 60 + Number(seconds)) * 1000
}

function stamp(ms: number): string {
  const all = Math.floor(ms / 1000)
  const [hours, minutes, seconds] = [Math.floor(all / 3600), Math.floor(all / 60) % 60, String(all % 60).padStart(2, '0')]
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}` : `${minutes}:${seconds}`
}

/** When a recording began that started at `clock` ("13:45" or "13:45:10") before this race, perhaps the evening before. */
export function recordingStart(clock: string, firstRace: string): number | null {
  const [hours, minutes, seconds = 0] = clock.split(':').map(Number)
  if (hours === undefined || minutes === undefined || [hours, minutes, seconds].some(Number.isNaN)) return null
  const day = new Date(firstRace)
  const at = new Date(day).setHours(hours, minutes, seconds, 0)
  return at - day.getTime() > DAY_MS / 2 ? new Date(at).setDate(new Date(at).getDate() - 1) : at
}

export interface Chapters {
  text: string
  /** The pilots' names didn't fit. */
  short: boolean
  /** Why YouTube wouldn't take it. */
  problem: string | null
  /** Races that began before the video did, or too close to another. */
  left: string[]
}

/** The list for a video that began at `videoStart`, in milliseconds since 1970. `races` are in the order they were flown. */
export function chaptersOf(races: Flown[], videoStart: number, opening: string): Chapters {
  const lines: { at: number, name: string, pilots?: string }[] = []
  const left: string[] = []
  for (const race of races) {
    const at = Date.parse(race.start ?? '') - videoStart
    const before = lines.at(-1)
    if (!(at >= 0) || (before && at - before.at < LEAST_MS)) {
      left.push(race.name)
      continue
    }
    lines.push({ at, name: race.name, pilots: race.pilots.map(({ name }) => name).join(', ') })
  }
  if (lines[0] && lines[0].at < LEAST_MS) lines[0].at = 0
  else if (lines.length) lines.unshift({ at: 0, name: opening })
  // YouTube refuses these two in a description.
  const write = (names: boolean): string => lines.map(({ at, name, pilots }) => `${stamp(at)} ${name}${names && pilots ? `: ${pilots}` : ''}`).join('\n').replace(/[<>]/g, '')
  const full = write(true)
  const short = full.length > MOST_LETTERS
  const text = short ? write(false) : full
  const problem = lines.length < LEAST ? `YouTube needs at least ${LEAST} chapters, and this makes ${lines.length}.`
    : text.length > MOST_LETTERS ? `YouTube takes ${MOST_LETTERS} letters at most, and this is ${text.length}. Choose fewer races.` : null
  return { text, short, problem, left }
}
