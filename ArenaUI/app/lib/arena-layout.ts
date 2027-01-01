import type { Crop } from '../composables/use-video.ts'
import type { PilotState, RaceView } from './race-state.ts'

// Where things stand in the arena. Numbers are from SPEC.md, in world units.

export interface Slot { x: number, y: number, z: number, turn: number, scale: number }

const ROW_RADIUS = 10.5
const ROW_STEP = 0.418
const ROW_ARC = 2.09
const GROUP_GAP = 2.36
const TILE_GAP = 0.52
const TILES_WIDTH = 1.95

/** Above this many pilots the screens are too small to read, and the plain list takes over. */
export const MAX_SCREENS = 10
export const MAX_TILES = 6

/** Place 0 is the big screen, the rest stand in a curved row from the left. */
export function placePanel(slot: Slot, place: number, pilots: number): void {
  if (place === 0) {
    Object.assign(slot, { x: 0, y: 6.15, z: -9.2, turn: 0, scale: 2.95 })
    return
  }
  const row = pilots - 1
  const step = row > 5 ? ROW_ARC / row : ROW_STEP
  const angle = (place - 1 - (row - 1) / 2) * step
  slot.x = Math.sin(angle) * ROW_RADIUS
  slot.y = 1.25
  slot.z = 4 - Math.cos(angle) * ROW_RADIUS
  slot.turn = -angle
  slot.scale = step / ROW_STEP
}

export function groupScale(pilots: number): number {
  return Math.min(1, 6 / pilots)
}

export function groupX(index: number, pilots: number): number {
  return (index - (pilots - 1) / 2) * GROUP_GAP * groupScale(pilots)
}

export function tilesPerPilot(view: RaceView): number {
  if (view.mode !== 'race' || view.targetLaps <= 0) return MAX_TILES
  const flown = view.pilots.reduce((most, pilot) => Math.max(most, pilot.laps.at(-1)?.number ?? 0), 0)
  return Math.min(MAX_TILES, Math.max(view.targetLaps, flown))
}

/** More than four tiles at full size would run into the next pilot's. */
export function tilePitch(tiles: number): number {
  return Math.min(TILE_GAP, TILES_WIDTH / tiles)
}

/** The lap on a pilot's first tile, so the latest laps and the one in progress are always in view. */
export function firstTileLap(pilot: PilotState, tiles: number): number {
  const last = (pilot.laps.at(-1)?.number ?? 0) + (pilot.finished ? 0 : 1)
  return Math.max(1, last - tiles + 1)
}

/** Texture coordinates of a screen's left, right, bottom and top edge. */
export interface VideoEdges { left: number, right: number, bottom: number, top: number }

/** Fills a 16:9 screen with this channel's part of the picture, cutting off what doesn't fit. */
export function videoEdges(crop: Crop, videoWidth: number, videoHeight: number, flipX: boolean, flipY: boolean): VideoEdges {
  const shape = (crop.width * videoWidth) / (crop.height * videoHeight) / (16 / 9)
  const width = crop.width * Math.min(1, 1 / shape)
  const height = crop.height * Math.min(1, shape)
  const left = crop.x + (crop.width - width) / 2
  const bottom = 1 - crop.y - (crop.height + height) / 2
  return {
    left: flipX ? left + width : left,
    right: flipX ? left : left + width,
    bottom: flipY ? bottom + height : bottom,
    top: flipY ? bottom : bottom + height,
  }
}

/** Leaves a little off the whole height, which brings a face nearer on a small screen. */
const PHOTO_HEIGHT = 0.84
/** Faces are a bit above the middle of most pictures of people. */
const FACE_AT = 0.38

/** The part of a photo to show in a place of another shape: around the face, never stretched. Both shapes are width over height. */
export function photoCrop(photo: number, place: number): Crop {
  const height = Math.min(PHOTO_HEIGHT, photo / place)
  const width = height * place / photo
  return { x: (1 - width) / 2, y: Math.min(1 - height, Math.max(0, FACE_AT - height / 2)), width, height }
}

const WALL = { radius: 14, centre: 6, arc: 24.6, bottom: 0.55, top: 9.5 }
/** The fewest columns a group is given space for. */
const LABEL_ROOM = 3
const CARD = { width: 4.36, height: 2.52 }

export interface Wall { columns: number, scale: number }

/** The grid that shows this many screens as large as they can be. */
export function wallFor(count: number): Wall {
  let best: Wall = { columns: 1, scale: 0 }
  for (let columns = 1; columns <= Math.max(1, count); columns++) {
    const rows = Math.ceil(count / columns)
    const scale = Math.min(1.7, WALL.arc / (columns * CARD.width), (WALL.top - WALL.bottom) / (rows * CARD.height))
    if (scale > best.scale + 1e-6) best = { columns, scale }
  }
  return best
}

/** A screen's place on a wall curved round the viewer, filled from the top left. A short last row is centred. */
export function placeOnWall(slot: Slot, index: number, count: number, { columns, scale }: Wall): void {
  const rows = Math.ceil(count / columns)
  const row = Math.floor(index / columns)
  const inRow = row === rows - 1 ? count - row * columns : columns
  const angle = (index % columns - (inRow - 1) / 2) * CARD.width * scale / WALL.radius
  slot.x = Math.sin(angle) * WALL.radius
  slot.y = (WALL.top + WALL.bottom) / 2 + ((rows - 1) / 2 - row) * CARD.height * scale
  slot.z = WALL.centre - Math.cos(angle) * WALL.radius
  slot.turn = -angle
  slot.scale = scale
}

/** The items to stand in the row around the one on the big screen, always the same number while there are enough. */
export function neighbours(index: number, count: number, room: number): number[] {
  const shown = Math.min(room + 1, count)
  const first = Math.min(Math.max(0, index - Math.floor(room / 2)), count - shown)
  return Array.from({ length: shown }, (_, i) => first + i).filter(i => i !== index)
}

/** Where groups of columns stand side by side on the floor, each with room for its label, and how far apart the columns are. */
export function layGroups(sizes: number[], width: number): { pitch: number, groups: { start: number, width: number }[] } {
  const gap = 1.2
  const rooms = sizes.map(size => Math.max(size, LABEL_ROOM))
  const steps = rooms.reduce((sum, room) => sum + room, 0) + gap * Math.max(0, sizes.length - 1)
  const pitch = Math.min(TILE_GAP, width / Math.max(1, steps))
  let at = -steps * pitch / 2
  const groups = sizes.map((size, i) => {
    const room = rooms[i]!
    const start = at + ((room - size) / 2 + 0.5) * pitch
    at += (room + gap) * pitch
    return { start, width: (room + gap * 0.8) * pitch }
  })
  return { pitch, groups }
}
