import { NIGHT, type Paint, PANEL, SOFT, write } from './arena-canvas.ts'
import type { Frame } from './arena-photo.ts'
import type { RaceSummary } from './api-types.ts'
import type { Best, EventStory, PilotStory, RaceStory } from './meeting.ts'
import { finishes } from './meeting.ts'
import { paintPhoto, type PhotoUse } from './photo-store.ts'
import { formatLap, type RaceView } from './race-state.ts'
import { formatScale, formatValue, type Gap, gapBeside, noPlace, type Ranking, rankWords, type TrainingDay, type TrainingPilot } from './training.ts'

// What the screens say on the Rounds, Results, Pilots and Training pages. All drawings are 768 by 432.

/** A drawing and everything it depends on. */
export interface Drawing { key: string, paint: Paint, photo?: Frame | null }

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
function strip(c: CanvasRenderingContext2D, block: string, name: string, fact: string, color: string, ink: string, tall = 86, keep = 0): void {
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
  const used = fact ? right(c, fact, line - 2, 500, 56, 300) + 28 : keep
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
export function pilotCard(pilot: PilotStory, hasPhoto: boolean): Drawing {
  const best = formatLap(pilot.bestMs)
  return {
    photo: hasPhoto ? { x: 520, y: 132, width: 248, height: 300 } : null,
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
      write(c, best, 28, 394, 700, 190, hasPhoto ? 530 : WIDTH - 56)
    },
  }
}

/** The pilot on the big screen. Beside a photo the finishing positions make way, and the page lists them instead. */
export function pilotScreen(pilot: PilotStory, runLaps: number, hasPhoto: boolean): Drawing {
  const best = formatLap(pilot.bestMs)
  const run = formatLap(pilot.runMs)
  const flown = `${pilot.flights.length} ${pilot.flights.length === 1 ? 'race' : 'races'} flown`
  const places = finishes(pilot.flights)
  return {
    photo: hasPhoto ? { x: 510, y: 0, width: 258, height: 346 } : null,
    key: `screen|${hasPhoto}|${pilot.name}|${best}|${run}|${flown}|${places}|${pilot.color}`,
    paint(c) {
      sheet(c, pilot.color)
      c.fillStyle = pilot.ink
      const used = write(c, pilot.bestMs === null ? 'No laps yet' : 'Best lap', 34, 66, 600, 46, 400)
      if (hasPhoto) {
        write(c, flown, 64 + used, 66, 500, 46, 440 - used)
        write(c, best, 28, 222, 700, 190, 500)
        if (runLaps > 1) write(c, run, 50 + write(c, `Best ${runLaps} laps`, 34, 322, 500, 42, 200), 322, 700, 96, 290)
      }
      else {
        right(c, flown, 66, 600, 46, 320)
        write(c, best, 28, 228, 700, 190, 430)
        if (runLaps > 1) {
          write(c, `Best ${runLaps} laps`, 470, 138, 500, 42, 270)
          write(c, run, 468, 228, 700, 96, 272)
        }
        if (places) pair(c, 'Finished', places, 34, 312, 52, pilot.ink, pilot.ink, WIDTH - 68)
      }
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
function lineUp(c: CanvasRenderingContext2D, { pilots, mode }: RaceView, top: number, bottom: number, facts: { winning: string } | null, photos?: Map<string, PhotoUse>): void {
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
    write(c, facts && mode !== 'practice' ? String(pilot.position) : pilot.channel.label, x + 14, line, 700, size, size * 1.2)
    c.textAlign = 'right'
    const use = photos?.get(pilot.id)
    const face = use?.loaded ? Math.min(height, width * 0.3) : 0
    if (use?.loaded) paintPhoto(c, use.loaded, use.photo, { x: x + width - face, y, width: face, height })
    const used = face || !facts ? face : write(c, pilot.gapText === 'Leader' ? facts.winning : pilot.gapText, x + width - 14, line, 600, size * 0.84, width * 0.34) + 14
    c.textAlign = 'left'
    write(c, pilot.name, x + 24 + size * 1.2, line, 600, size, width - 40 - size * 1.2 - used, size * 0.5)
  })
}

/** The race on the big screen: who flies, or how they finished. */
export function raceScreen(story: RaceStory, state = raceState(story)): Drawing {
  const finished = story.race.state === 'finished' && (story.flown || story.byHand)
  return {
    key: `race|${story.name}|${state}|${story.view.pilots.map(pilot => `${pilot.position}${pilot.name}${pilot.gapText}${pilot.color}${pilot.channel.label}`).join()}|${story.podium[0]?.time}`,
    paint(c) {
      sheet(c, PANEL)
      c.fillStyle = '#ffffff'
      const used = write(c, story.name, 26, 70, 700, 68, 470)
      c.fillStyle = story.race.state === 'running' ? '#ff8a8f' : SOFT
      right(c, state, 68, 600, 46, WIDTH - used - 90)
      if (story.view.pilots.length) lineUp(c, story.view, 94, 412, finished ? { winning: story.podium[0]?.time ?? '' } : null)
      else write(c, 'No pilots yet', 26, 190, 600, 76, WIDTH - 52)
    },
  }
}

/** Who is up, with their photos once those have loaded, and who should get ready. */
export function lineUpScreen(name: string, state: string, view: RaceView, next: RaceSummary | null, photos: Map<string, PhotoUse>): Drawing {
  const after = next?.pilots.map(pilot => pilot.name).join(', ')
  return {
    key: `up|${name}|${state}|${view.pilots.map(pilot => `${pilot.name}${pilot.color}${pilot.channel.label}${photos.get(pilot.id)?.loaded ? photos.get(pilot.id)!.photo.url : ''}`).join()}|${next?.name}|${after}`,
    paint(c) {
      sheet(c, PANEL)
      c.fillStyle = '#ffffff'
      const used = write(c, name, 26, 66, 700, 64, 470)
      c.fillStyle = '#ff8a8f'
      right(c, state, 64, 600, 50, WIDTH - used - 90)
      lineUp(c, view, 86, after ? 348 : 412, null, photos)
      if (!after) return
      c.fillStyle = 'rgba(5, 22, 28, 0.86)'
      c.fillRect(0, 358, WIDTH, HEIGHT - 358)
      c.fillStyle = SOFT
      const label = write(c, 'Up next', 26, 408, 600, 44, 200) + 44
      c.fillStyle = '#ffffff'
      const names = next!.pilots.map(pilot => pilot.name)
      const lines = names.length > 4 ? [names.slice(0, Math.ceil(names.length / 2)), names.slice(Math.ceil(names.length / 2))] : [names]
      lines.forEach((line, i) => write(c, line.join(', '), label, lines.length === 1 ? 408 : 390 + i * 33, 600, lines.length === 1 ? 46 : 33, WIDTH - label - 26, 22))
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
      if (names.length) lineUp(c, story.view, 124, 408, null)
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

/** One battery for each pack, to be counted. Too many to fit become one battery and a number. Ends at `right`. */
function batteries(c: CanvasRenderingContext2D, packs: number, right: number, top: number, tall: number, room: number): number {
  const wide = tall * 0.56
  const step = wide * 1.28
  const count = packs * step <= room ? packs : 1
  let x = right
  if (packs && count < packs) {
    c.textAlign = 'right'
    x -= write(c, `× ${packs}`, x, top + tall * 0.86, 700, tall, room - step) + wide * 0.3
    c.textAlign = 'left'
  }
  for (let i = 0; i < count; i++) {
    x -= step
    c.fillRect(x + wide * 0.28, top, wide * 0.44, tall * 0.13)
    c.fillRect(x, top + tall * 0.13, wide, tall * 0.87)
  }
  return right - x
}

function gapBox(c: CanvasRenderingContext2D, gap: Gap, x: number, width: number): void {
  c.fillStyle = 'rgba(5, 22, 28, 0.86)'
  c.fillRect(x, 208, width, 126)
  c.fillStyle = '#cfe6ee'
  if (gap.text === null) {
    c.fillStyle = '#ffffff'
    write(c, gap.title, x + 18, 292, 700, 64, width - 36)
    return
  }
  write(c, gap.title, x + 18, 248, 600, 40, width - 30, 20)
  c.fillStyle = '#ffffff'
  write(c, gap.text, x + 16, 324, 700, 88, width - 32)
}

/** The number beside the one a pilot is ranked by: the time as flown, or the other count. */
function beside(pilot: TrainingPilot, ranking: Ranking, divisor: boolean): { label: string, value: string } {
  if (ranking.by === 'MostLaps') return { label: 'Packs', value: String(pilot.packs) }
  if (ranking.by === 'MostPacks') return { label: 'Laps', value: String(pilot.laps) }
  return { label: `${rankWords(ranking).real}${divisor ? `, ÷ ${formatScale(pilot.scale)}` : ''}`, value: formatLap(pilot.realMs) }
}

/** The pilot on the big screen of a training day: what they are ranked by, both gaps and the packs. */
export function trainingScreen(day: Pick<TrainingDay, 'pilots' | 'ranking'>, index: number, hasPhoto: boolean): Drawing {
  const pilot = day.pilots[index]!
  const up = gapBeside(day, index, 'up')
  const down = gapBeside(day, index, 'down')
  const value = formatValue(pilot)
  const other = beside(pilot, day.ranking, true)
  return {
    photo: hasPhoto ? up ? { x: 500, y: 0, width: 268, height: 202 } : { x: 510, y: 0, width: 258, height: 346 } : null,
    key: `training|${JSON.stringify([hasPhoto, pilot.name, pilot.position, value, other, pilot.packs, pilot.color, up, down, day.ranking])}`,
    paint(c) {
      sheet(c, pilot.color)
      c.fillStyle = pilot.ink
      if (!up || !down) write(c, noPlace(pilot, day.ranking), 30, 210, 700, 110, hasPhoto ? 470 : WIDTH - 60)
      else {
        write(c, rankWords(day.ranking).value, 30, 52, 600, 44, 380)
        write(c, value, 24, 188, 700, 168, 440)
        const real = hasPhoto ? { x: 28, label: 240, value: 330, room: 250 } : { x: 476, label: 52, value: 156, room: 266 }
        write(c, other.label, real.x + 2, real.label, 600, 44, real.room)
        write(c, other.value, real.x, real.value, 700, 104, real.room)
        gapBox(c, up, hasPhoto ? 290 : 20, hasPhoto ? 226 : 360)
        gapBox(c, down, hasPhoto ? 522 : 388, hasPhoto ? 226 : 360)
      }
      strip(c, pilot.position === null ? '–' : String(pilot.position), pilot.name, '', pilot.color, pilot.ink, 86, 290)
      c.fillStyle = '#ffffff'
      batteries(c, pilot.packs, WIDTH - 24, 362, 54, 270)
    },
  }
}

function arrow(c: CanvasRenderingContext2D, x: number, middle: number, size: number, up: boolean): void {
  const tip = up ? -size / 2 : size / 2
  c.beginPath()
  c.moveTo(x, middle - tip)
  c.lineTo(x + size, middle - tip)
  c.lineTo(x + size / 2, middle + tip)
  c.fill()
}

/** A pilot in the row of a training day. The arrows are the gaps to the pilots above and below. */
export function trainingCard(pilot: TrainingPilot, ranking: Ranking, hasPhoto: boolean): Drawing {
  const value = formatValue(pilot)
  const other = beside(pilot, ranking, false)
  const gaps = ([[pilot.gapUp, true], [pilot.gapDown, false]] as const).flatMap(([gap, up]) => gap === null ? [] : [{ text: pilot.count === null ? formatLap(gap) : String(gap), up }])
  return {
    photo: hasPhoto ? { x: 610, y: 0, width: 158, height: 130 } : null,
    key: `train|${JSON.stringify([hasPhoto, pilot.name, pilot.position, value, other, gaps, pilot.packs, pilot.color, ranking])}`,
    paint(c) {
      sheet(c, pilot.color)
      c.fillStyle = pilot.ink
      const used = pilot.position === null ? 0 : write(c, String(pilot.position), 28, 96, 700, 96, 110) + 26
      write(c, pilot.name, 28 + used, 94, 700, 84, (hasPhoto ? 612 : WIDTH - 28) - 28 - used, 50)
      if (pilot.position === null) {
        write(c, noPlace(pilot, ranking), 28, 300, 600, 110, WIDTH - 56)
        return
      }
      write(c, value, 24, 294, 700, 206, 430)
      write(c, other.label, 480, 182, 600, 62, 262)
      write(c, other.value, 478, 286, 700, 108, 266)
      c.fillStyle = 'rgba(5, 22, 28, 0.86)'
      c.fillRect(0, 326, WIDTH, 106)
      c.fillStyle = '#ffffff'
      let x = 26
      for (const gap of gaps) {
        arrow(c, x, 380, 40, gap.up)
        x += 54 + write(c, gap.text, x + 52, 407, 700, 82, 180) + 34
      }
      batteries(c, pilot.packs, WIDTH - 20, 346, 66, WIDTH - 40 - x)
    },
  }
}

/** Every name the page will write, so the letters they need are loaded first. */
export function namesIn(story: EventStory): string {
  return [...story.pilots.map(pilot => pilot.name), ...story.rounds.map(round => round.name)].join('')
}
