import { NIGHT, type Paint, PANEL, SOFT, write } from './arena-canvas.ts'
import type { Best, EventStory, PilotStory, RaceStory } from './meeting.ts'
import { finishes } from './meeting.ts'
import { formatLap } from './race-state.ts'

// What the screens say on the Rounds, Results and Pilots pages. All drawings are 768 by 432.

/** A drawing and everything it depends on. */
export interface Drawing { key: string, paint: Paint }

const WIDTH = 768
const HEIGHT = 432

function sheet(c: CanvasRenderingContext2D, color: string): void {
  c.fillStyle = color
  c.fillRect(0, 0, WIDTH, HEIGHT)
  c.textBaseline = 'alphabetic'
  c.textAlign = 'left'
}

function right(c: CanvasRenderingContext2D, text: string, y: number, weight: number, size: number, room: number): number {
  c.textAlign = 'right'
  const used = write(c, text, WIDTH - 32, y, weight, size, room)
  c.textAlign = 'left'
  return used
}

/** A name along the bottom beside a block of colour, as on the live screens. */
function strip(c: CanvasRenderingContext2D, block: string, name: string, fact: string, color: string, ink: string, tall = 86): void {
  const big = tall / 86
  const wide = 104 * big
  const line = HEIGHT - 19 * big
  c.fillStyle = 'rgba(5, 22, 28, 0.86)'
  c.fillRect(0, HEIGHT - tall, WIDTH, tall)
  c.fillStyle = color
  c.fillRect(0, HEIGHT - tall, wide, tall)
  c.fillStyle = ink
  c.textAlign = 'center'
  write(c, block, wide / 2, line, 700, 72 * big, wide - 12)
  c.fillStyle = '#cfe6ee'
  const used = fact ? right(c, fact, line - 2, 500, 56, 300) + 28 : 0
  c.textAlign = 'left'
  c.fillStyle = '#ffffff'
  write(c, name, wide + 24, line, 600, 68 * big, WIDTH - wide - 56 - used)
}

function diamond(c: CanvasRenderingContext2D, x: number, y: number): void {
  c.beginPath()
  c.moveTo(x, y - 36)
  c.lineTo(x + 26, y)
  c.lineTo(x, y + 36)
  c.lineTo(x - 26, y)
  c.fill()
}

function pair(c: CanvasRenderingContext2D, label: string, value: string, x: number, y: number, size: number, soft: string, ink: string, room: number): void {
  c.fillStyle = soft
  const used = write(c, label, x, y, 500, size * 0.78, room * 0.62) + 14
  c.fillStyle = ink
  write(c, value, x + used, y, 700, size, room - used)
}

export const BEST_LABELS = (runLaps: number): Record<Best, string> => ({
  bestMs: 'Best lap', runMs: runLaps > 1 ? `Best ${runLaps} laps` : 'Best run', holeshotMs: 'Holeshot',
})

/**
 * One place on the wall of event bests. The fastest is white with the diamond, like the fastest lap on the floor.
 * `dense` is for a crowded wall, with only the time it is ranked by, large enough to read.
 */
export function bestCard({ pilot, rank }: { pilot: PilotStory, rank: number | null }, by: Best, runLaps: number, dense: boolean): Drawing {
  const labels = BEST_LABELS(runLaps)
  const others = (Object.keys(labels) as Best[]).filter(best => best !== by && !(best === 'runMs' && runLaps === 1))
  const times = [by, ...others].map(best => formatLap(pilot[best]))
  return {
    key: `best|${dense}|${rank}|${pilot.name}|${times.join()}|${by}|${pilot.color}`,
    paint(c) {
      const first = rank === 1
      const ink = first ? NIGHT : '#ffffff'
      const soft = first ? NIGHT : SOFT
      sheet(c, first ? '#ffffff' : PANEL)
      if (!first) {
        c.fillStyle = pilot.color
        c.fillRect(0, 0, WIDTH, 12)
      }
      if (dense) {
        c.fillStyle = ink
        write(c, times[0]!, 26, 250, 700, 270, WIDTH - 130)
        if (first) diamond(c, 716, 60)
        strip(c, rank ? String(rank) : '–', pilot.name, '', pilot.color, pilot.ink, 132)
        return
      }
      c.fillStyle = soft
      write(c, labels[by], 34, 80, 600, 58, 480)
      if (first) diamond(c, 690, 64)
      c.fillStyle = ink
      write(c, times[0]!, 28, 240, 700, 204, WIDTH - 56)
      others.forEach((best, i) => pair(c, labels[best], times[i + 1]!, i ? 440 : 34, 318, 66, soft, ink, i ? 296 : 384))
      strip(c, rank ? String(rank) : '–', pilot.name, pilot.channel?.label ?? '', pilot.color, pilot.ink)
    },
  }
}

/** A pilot on the wall: their colour, edge to edge. */
export function pilotCard(pilot: PilotStory): Drawing {
  const best = formatLap(pilot.bestMs)
  return {
    key: `pilot|${pilot.name}|${best}|${pilot.color}|${pilot.channel?.label}`,
    paint(c) {
      sheet(c, pilot.color)
      c.fillStyle = pilot.ink
      const used = right(c, pilot.channel?.label ?? '', 112, 600, 92, 200)
      write(c, pilot.name, 34, 116, 700, 116, WIDTH - 96 - used, 62)
      if (pilot.bestMs === null) {
        write(c, 'No laps yet', 34, 388, 600, 84, WIDTH - 68)
        return
      }
      write(c, 'Best lap', 36, 232, 600, 66, WIDTH - 68)
      write(c, best, 28, 394, 700, 190, WIDTH - 56)
    },
  }
}

/** The pilot on the big screen. */
export function pilotScreen(pilot: PilotStory, runLaps: number): Drawing {
  const best = formatLap(pilot.bestMs)
  const run = formatLap(pilot.runMs)
  const flown = pilot.flights.length
  const places = finishes(pilot.flights)
  return {
    key: `screen|${pilot.name}|${best}|${run}|${flown}|${places}|${pilot.color}`,
    paint(c) {
      sheet(c, pilot.color)
      c.fillStyle = pilot.ink
      write(c, pilot.bestMs === null ? 'No laps yet' : 'Best lap', 34, 66, 600, 46, 400)
      right(c, `${flown} ${flown === 1 ? 'race' : 'races'} flown`, 66, 600, 46, 320)
      write(c, best, 28, 228, 700, 190, 430)
      if (runLaps > 1) {
        write(c, `Best ${runLaps} laps`, 470, 138, 500, 42, 270)
        write(c, run, 468, 228, 700, 96, 272)
      }
      if (places) pair(c, 'Finished', places, 34, 312, 52, pilot.ink, pilot.ink, WIDTH - 68)
      strip(c, pilot.channel?.label ?? '–', pilot.name, '', pilot.color, pilot.ink)
    },
  }
}

export function raceState(story: RaceStory): string {
  if (story.race.state === 'running') return 'Flying now'
  if (story.race.state === 'pending') return story.race.isCurrent ? 'Selected' : 'To fly'
  return story.race.isCurrent ? 'Finished, selected' : 'Finished'
}

/** Names in their colours, in as many columns as they need. */
function lineUp(c: CanvasRenderingContext2D, story: RaceStory, top: number, bottom: number, facts: boolean): void {
  const { pilots } = story.view
  const columns = pilots.length > 4 ? 2 : 1
  const rows = Math.ceil(pilots.length / columns)
  const gap = 6
  const height = Math.min(150, (bottom - top + gap) / rows - gap)
  const width = (WIDTH - 2 * 26 - (columns - 1) * gap) / columns
  pilots.forEach((pilot, i) => {
    const x = 26 + Math.floor(i / rows) * (width + gap)
    const y = top + (i % rows) * (height + gap)
    c.fillStyle = pilot.color
    c.fillRect(x, y, width, height)
    c.fillStyle = pilot.ink
    const size = Math.min(height * 0.72, columns === 1 ? 104 : 64)
    const line = y + height / 2 + size * 0.34
    write(c, facts && story.view.mode !== 'practice' ? String(pilot.position) : pilot.channel.label, x + 14, line, 700, size, size * 1.2)
    c.textAlign = 'right'
    const used = facts ? write(c, pilot.gapText === 'Leader' ? story.podium[0]?.time ?? '' : pilot.gapText, x + width - 14, line, 600, size * 0.84, width * 0.34) + 14 : 0
    c.textAlign = 'left'
    write(c, pilot.name, x + 24 + size * 1.2, line, 600, size, width - 40 - size * 1.2 - used, size * 0.5)
  })
}

/** The race on the big screen: who flies, or how they finished. */
export function raceScreen(story: RaceStory): Drawing {
  const finished = story.race.state === 'finished' && story.flown
  return {
    key: `race|${story.name}|${raceState(story)}|${story.view.pilots.map(pilot => `${pilot.position}${pilot.name}${pilot.gapText}${pilot.color}${pilot.channel.label}`).join()}|${story.podium[0]?.time}`,
    paint(c) {
      sheet(c, PANEL)
      c.fillStyle = '#ffffff'
      const used = write(c, story.name, 26, 70, 700, 68, 470)
      c.fillStyle = story.race.state === 'running' ? '#ff8a8f' : SOFT
      right(c, raceState(story), 68, 600, 46, WIDTH - used - 90)
      if (story.view.pilots.length) lineUp(c, story, 94, 412, finished)
      else write(c, 'No pilots yet', 26, 190, 600, 76, WIDTH - 52)
    },
  }
}

/** A race in the run beside it. A flown race fills with its winner's colour. */
export function raceCard(story: RaceStory): Drawing {
  const winner = story.podium[0]?.pilot
  const names = story.view.pilots.map(pilot => pilot.name)
  return {
    key: `card|${story.name}|${raceState(story)}|${story.outcome}|${names.join()}|${winner?.color}|${story.view.pilots.map(pilot => pilot.color).join()}`,
    paint(c) {
      sheet(c, winner?.color ?? PANEL)
      const ink = winner?.ink ?? '#ffffff'
      c.fillStyle = ink
      write(c, story.name, 32, 92, 700, 84, WIDTH - 64)
      if (winner) {
        write(c, story.podium[1]?.position === 1 ? 'Winners' : 'Winner', 34, 178, 500, 60, 400)
        write(c, story.outcome!, 30, 300, 700, 128, WIDTH - 60, 64)
        write(c, story.podium[0]!.time, 34, 392, 600, 78, WIDTH - 68)
        return
      }
      c.fillStyle = SOFT
      if (story.race.state === 'finished') {
        write(c, story.view.mode === 'practice' && story.flown ? 'Fastest lap' : 'Finished', 34, 178, 500, 60, 400)
        c.fillStyle = '#ffffff'
        const fastest = story.view.mode === 'practice' ? story.view.fastest : null
        write(c, fastest?.name ?? story.outcome!, 30, 300, 700, 116, WIDTH - 60, 64)
        if (fastest) write(c, formatLap(fastest.ms), 34, 392, 600, 78, WIDTH - 68)
        return
      }
      if (names.length) lineUp(c, story, 124, 408, false)
      else write(c, 'No pilots yet', 34, 220, 600, 76, WIDTH - 68)
    },
  }
}

/** Stands behind a race without a podium, and on an event with nothing to show. */
export function wordScreen(title: string, main: string, detail: string, mark = false): Drawing {
  return {
    key: `words|${title}|${main}|${detail}|${mark}`,
    paint(c) {
      sheet(c, mark ? '#ffffff' : PANEL)
      const ink = mark ? NIGHT : '#ffffff'
      c.fillStyle = mark ? NIGHT : SOFT
      write(c, title, 36, 84, 600, 54, WIDTH - 72)
      c.fillStyle = ink
      write(c, main, 30, 250, 700, mark ? 190 : 116, WIDTH - 60)
      write(c, detail, 36, 346, 600, 64, WIDTH - 72)
    },
  }
}

/** Every name the page will write, so the letters they need are loaded first. */
export function namesIn(story: EventStory): string {
  return [...story.pilots.map(pilot => pilot.name), ...story.rounds.map(round => round.name)].join('')
}
