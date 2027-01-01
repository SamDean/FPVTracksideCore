import { CanvasTexture, SRGBColorSpace } from 'three'
import type { Frame } from './arena-photo.ts'
import { type Board, formatLap, type PilotState } from './race-state.ts'

// Everything the arena writes on a screen or the floor. Each surface is redrawn only when what it says changes.

const FAMILY = '"Barlow Condensed"'
export const NIGHT = '#05161c'
export const PANEL = '#0c2c36'
export const SOFT = '#a9c6d0'

/** How big a screen stands in the arena, and so how large its text has to be. */
export type ScreenSize = 'big' | 'row' | 'small'

/** Resolves once every weight is ready to draw these names, which can need the extended Latin file. */
export async function loadArenaFont(text: string): Promise<void> {
  await Promise.all([500, 600, 700].map(weight => document.fonts.load(`${weight} 40px ${FAMILY}`, `${text}0`)))
}

export type Paint = (context: CanvasRenderingContext2D, width: number, height: number) => void

export class DrawnTexture {
  readonly texture: CanvasTexture
  private readonly canvas = document.createElement('canvas')
  private readonly context: CanvasRenderingContext2D
  private readonly width: number
  private readonly height: number
  private key = ''
  private scale = 1

  constructor(width: number, height: number) {
    this.width = this.canvas.width = width
    this.height = this.canvas.height = height
    this.context = this.canvas.getContext('2d')!
    this.texture = new CanvasTexture(this.canvas)
    this.texture.colorSpace = SRGBColorSpace
    this.texture.anisotropy = 8
  }

  /** Draws in the same units at any scale: the big screen needs more pixels than the row. Returns whether it had to. */
  draw(key: string, scale: number, paint: Paint): boolean {
    if (key === this.key && scale === this.scale) return false
    this.key = key
    if (scale !== this.scale) {
      this.scale = scale
      this.canvas.width = this.width * scale
      this.canvas.height = this.height * scale
      // The size of a texture is fixed once it is on the graphics card.
      this.texture.dispose()
    }
    this.context.setTransform(scale, 0, 0, scale, 0, 0)
    this.context.clearRect(0, 0, this.width, this.height)
    paint(this.context, this.width, this.height)
    this.texture.needsUpdate = true
    return true
  }

  forget(): void {
    this.key = ''
  }

  dispose(): void {
    this.texture.dispose()
  }
}

/** Writes text in at most `room`, shrinking it first and then cutting it short. Returns the width used. */
export function write(c: CanvasRenderingContext2D, text: string, x: number, y: number, weight: number, size: number, room: number, smallest = size * 0.6): number {
  const font = (px: number): string => `${weight} ${px}px ${FAMILY}, sans-serif`
  c.font = font(size)
  let width = c.measureText(text).width
  if (width > room) {
    c.font = font(Math.max(smallest, size * room / width))
    width = c.measureText(text).width
  }
  let shown = text
  while (width > room + 1 && shown.length > 1) {
    shown = shown.slice(0, -1).trimEnd()
    width = c.measureText(`${shown}…`).width
  }
  c.fillText(shown === text ? text : `${shown}…`, x, y)
  return Math.min(width, room)
}

const BOARD_TEXT = {
  big: { title: 46, main: 190, mainY: 234, detail: 46, value: 64 },
  row: { title: 58, main: 190, mainY: 238, detail: 56, value: 78 },
  small: { title: 66, main: 220, mainY: 262, detail: 64, value: 88 },
}

function mainText(board: Board, pilot: PilotState): string {
  if (board.kind === 'waiting') return pilot.channel.label
  if (board.kind === 'out') return pilot.out ? 'DNF' : 'Out'
  return formatLap(board.ms, board.kind === 'clock' ? 1 : 2)
}

/** Where a pilot's photo goes on their board: right of the large time, which keeps its size. */
export function boardPhoto(pilot: PilotState, board: Board): Frame {
  return board.kind === 'waiting' && pilot.bestMs === null ? { x: 420, y: 10, width: 348, height: 342 } : { x: 546, y: 10, width: 222, height: 250 }
}

/** The timing board shown where a pilot has no video. 768 by 432, with the bottom 80 under the name strip. */
export function drawBoard(target: DrawnTexture, pilot: PilotState, board: Board, size: ScreenSize, photo: Frame | null): void {
  const main = mainText(board, pilot)
  const last = formatLap(pilot.lastMs)
  const best = formatLap(pilot.bestMs)
  const key = `${board.kind}|${board.title}|${main}|${last}|${best}|${pilot.color}|${pilot.channel.label}|${size}|${photo?.x}`
  target.draw(key, size === 'big' ? 2 : 1, (c, width, height) => {
    const text = BOARD_TEXT[size]
    const flash = board.kind === 'lap' || board.kind === 'fastest'
    const ground = board.kind === 'fastest' ? '#ffffff' : board.kind === 'lap' ? pilot.color : board.kind === 'out' ? '#08222b' : PANEL
    const ink = board.kind === 'fastest' ? NIGHT : board.kind === 'lap' ? pilot.ink : board.kind === 'out' ? SOFT : '#ffffff'
    const soft = flash ? ink : SOFT
    c.fillStyle = ground
    c.fillRect(0, 0, width, height)
    if (!flash) {
      c.fillStyle = pilot.color
      c.fillRect(0, 0, width, 10)
    }
    c.textBaseline = 'alphabetic'
    c.textAlign = 'right'
    c.fillStyle = soft
    const edge = photo ? photo.x + 24 : width
    const corner = board.kind === 'waiting' ? `${pilot.channel.frequency} MHz` : pilot.channel.label
    const cornerWidth = write(c, corner, edge - 34, 28 + text.title * 0.86, 500, text.title, 300)
    c.textAlign = 'left'
    write(c, board.title, 34, 28 + text.title * 0.86, 600, text.title, edge - 92 - cornerWidth)
    c.fillStyle = ink
    write(c, main, 28, text.mainY, 700, text.main, edge - 46)

    if (board.kind === 'waiting' && pilot.bestMs === null) return
    const y = size === 'small' ? 336 : 318
    const detail = (label: string, value: string, x: number, room: number): void => {
      c.fillStyle = soft
      const used = write(c, label, x, y, 500, text.detail, room) + 14
      c.fillStyle = ink
      write(c, value, x + used, y, 700, text.value, room - used)
    }
    if (size === 'small') detail('Best', best, 34, width - 68)
    else {
      detail('Last', last, 34, 340)
      detail('Best', best, 396, 340)
    }
  })
}

/** Something worth saying on a pilot's strip: on white, in their colour, or as the strip always is. */
export interface News { text: string | null, tone: 'white' | 'own' | 'plain' }

/** The strip along the bottom of every screen. 1024 by 107. */
export function drawStrip(target: DrawnTexture, pilot: PilotState, size: ScreenSize, showLap: boolean, news: News | null = null): void {
  const landed = !!news && news.tone !== 'plain'
  const facts = news?.text ?? (showLap ? `${pilot.lapText}   ${pilot.gapText}` : pilot.gapText)
  target.draw(`${pilot.position}|${pilot.name}|${facts}|${pilot.color}|${size}|${news?.tone}`, 1, (c, width, height) => {
    const middle = height / 2 + 5
    c.fillStyle = news?.tone === 'white' ? '#ffffff' : landed ? pilot.color : 'rgba(5, 22, 28, 0.86)'
    c.fillRect(0, 0, width, height)
    c.fillStyle = pilot.color
    c.fillRect(0, 0, 112, height)
    c.textBaseline = 'middle'
    c.fillStyle = pilot.ink
    c.textAlign = 'center'
    write(c, String(pilot.position || '–'), 56, middle, 700, 92, 96)
    c.textAlign = 'right'
    const ink = news?.tone === 'white' ? NIGHT : landed ? pilot.ink : '#ffffff'
    c.fillStyle = landed ? ink : '#cfe6ee'
    const used = write(c, facts, width - 26, middle, news ? 700 : 500, size === 'big' ? 64 : 80, news ? 500 : 440)
    c.fillStyle = ink
    c.textAlign = 'left'
    write(c, pilot.name, 140, middle, 600, size === 'big' ? 78 : 88, width - 140 - used - 60, 50)
  })
}

/** The name in front of a pilot's laps. Drawn tall, because it lies flat on the floor. 1024 by 256. */
export function drawFloorName(target: DrawnTexture, pilot: PilotState): void {
  target.draw(`${pilot.position}|${pilot.name}|${pilot.out}`, 1, (c, width, height) => {
    c.textBaseline = 'middle'
    c.textAlign = 'center'
    c.fillStyle = pilot.out ? SOFT : '#ffffff'
    write(c, `${pilot.position}  ${pilot.name}`, width / 2, height / 2 + 8, 600, 200, width - 24, 92)
  })
}
