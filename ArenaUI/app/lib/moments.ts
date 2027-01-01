import { ordinal } from './meeting.ts'
import { formatLap, type PilotState, type RaceView } from './race-state.ts'

// What is worth a cheer in a race, for a few seconds after it happened. Everything comes from the race and its
// clock, never from comparing one read with the next. So a lap taken away or given back later sets nothing off.

/** The most important first. A pilot's screen has room for one. */
const KINDS = ['win', 'finish', 'lead', 'passed', 'event', 'fastest', 'own', 'last'] as const
export type MomentKind = typeof KINDS[number]

export interface Moment {
  kind: MomentKind
  pilotId: string
  atMs: number
  /** For the pilot's own screen, which has their name on it already. */
  text: string
  /** With names, for reading. Null when another moment says it. */
  says: string | null
  /** The lap's column on the floor. */
  lap: number | null
}

const SHOWN_MS = 4000
/** A winner gets a little longer. */
const WIN_MS = 6000

/**
 * From when on things count. A page that opens in the middle of a race, or looks at one that has ended, hasn't
 * missed anything it should make a fuss about now. Null is before the start, and Infinity after the end.
 */
export function watchingSince(since: number, before: number | null | undefined, now: number | null): number {
  if (now === null) return -Infinity
  if (before === undefined || before === Infinity || now === Infinity) return now
  return since
}

/** The leader has just begun the lap that ends the race. */
const startsLast = (view: RaceView, pilot: PilotState): boolean => view.finishLap !== null && pilot === view.pilots[0] && pilot.laps.at(-1)?.number === view.finishLap - 1

function lapMoment(view: RaceView, pilot: PilotState, eventBestMs: number | null): Omit<Moment, 'pilotId' | 'atMs'> | null {
  const lap = pilot.laps.at(-1)!
  const time = formatLap(lap.ms)
  const last = startsLast(view, pilot)
  const then = last ? '. Last lap' : ''
  if (view.finishLap !== null && lap.number === view.finishLap) {
    return pilot.position === 1
      ? { kind: 'win', text: 'Winner', says: `${pilot.name} wins`, lap: lap.number }
      : { kind: 'finish', text: `Finished ${ordinal(pilot.position)}`, says: `${pilot.name} finishes ${ordinal(pilot.position)}`, lap: lap.number }
  }
  if (lap.fastest && view.pilots.some(other => other.laps.length > (other === pilot ? 1 : 0))) {
    return eventBestMs !== null && lap.ms < eventBestMs
      ? { kind: 'event', text: `Event record ${time}`, says: `${pilot.name} flies the fastest lap of the event, ${time}${then}`, lap: lap.number }
      : { kind: 'fastest', text: `Fastest lap ${time}`, says: `${pilot.name} flies the fastest lap of the race, ${time}${then}`, lap: lap.number }
  }
  if (pilot.laps.length > 1 && lap.ms === pilot.bestMs && pilot.laps.every(other => other === lap || other.ms > lap.ms)) {
    return { kind: 'own', text: `Best lap ${time}`, says: `${pilot.name} flies their best lap of the race, ${time}${then}`, lap: lap.number }
  }
  if (last) return { kind: 'last', text: 'Last lap', says: `Last lap for ${pilot.name}`, lap: null }
  return null
}

/** `eventBestMs` is the fastest lap of every other race, or null when that isn't known. */
export function momentsAt(view: RaceView, nowMs: number | null, sinceMs: number, eventBestMs: number | null): Moment[] {
  if (nowMs === null || !Number.isFinite(nowMs)) return []
  const on = (atMs: number, kind?: MomentKind): boolean => atMs >= sinceMs && nowMs >= atMs && nowMs - atMs < (kind === 'win' ? WIN_MS : SHOWN_MS)
  const moments = view.pilots.flatMap((pilot): Moment[] => {
    const lap = pilot.laps.at(-1)
    const moment = lap && lapMoment(view, pilot, eventBestMs)
    return moment && on(lap.endMs, moment.kind) ? [{ ...moment, pilotId: pilot.id, atMs: lap.endMs }] : []
  })
  const { lead } = view
  // Taken back again, or the crossing was: then nobody's screen should still claim it.
  if (lead && on(lead.atMs) && view.pilots[0]?.id === lead.pilotId) {
    const [to, from] = [lead.pilotId, lead.fromId].map(id => view.pilots.find(pilot => pilot.id === id))
    if (to && from) {
      const lap = moments.find(moment => moment.pilotId === to.id && moment.atMs === lead.atMs)
      const how = lap?.kind === 'event' ? '. Event record' : lap?.kind === 'fastest' ? '. Fastest lap' : ''
      moments.push({ kind: 'lead', pilotId: to.id, atMs: lead.atMs, text: 'Takes the lead', says: `${to.name} takes the lead from ${from.name}${how}${to.laps.at(-1)?.endMs === lead.atMs && startsLast(view, to) ? '. Last lap' : ''}`, lap: lap?.lap ?? null })
      moments.push({ kind: 'passed', pilotId: from.id, atMs: lead.atMs, text: 'Loses the lead', says: null, lap: null })
    }
  }
  moments.sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || b.atMs - a.atMs)
  return moments.filter((moment, i) => moments.findIndex(({ pilotId }) => pilotId === moment.pilotId) === i)
}
