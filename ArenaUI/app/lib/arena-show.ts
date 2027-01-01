import type { Paint } from './arena-canvas.ts'
import type { FloorGroup } from './arena-bars.ts'
import type { Frame } from './arena-photo.ts'
import type { PodiumStep } from './arena-podium.ts'
import type { Slot } from './arena-layout.ts'
import type { Start } from './arena-start.ts'
import type { Moment } from './moments.ts'
import type { RaceView } from './race-state.ts'

/** Where the camera stands and looks, in the arena's units. */
export interface Pose { from: [number, number, number], to: [number, number, number] }

export const POSES = {
  live: { from: [0, 4.6, 13], to: [0, 4.1, -8] },
  podium: { from: [0, 6.3, 12], to: [0, 2.5, -8] },
  laps: { from: [0, 5.6, 12.6], to: [0, 2.5, -8] },
  wall: { from: [0, 5, 13.7], to: [0, 4.6, -8] },
  run: { from: [0, 5, 13.2], to: [0, 4.1, -8] },
} satisfies Record<string, Pose>

/** One curved screen on a page other than Live: who or what it is, where it stands, and how to draw it. */
export interface Card {
  id: string
  color: string
  /** False for a screen that only tells something. */
  picks?: boolean
  slot: Slot
  /** Everything the drawing depends on. The screen is drawn again only when this changes. */
  key: string
  /** Pixels per unit of a 768 by 432 drawing. */
  detail: number
  paint: Paint
  /** Room the drawing leaves for a photo of the pilot this screen is named after. */
  photo?: Frame | null
}

/** What a page puts in the arena. Screens and columns that stay from one to the next glide to their new places. */
export interface Show {
  pose: Pose
  /** Every name that will be written, so that the right font files load first. */
  text: string
  cards: Card[]
  podium: PodiumStep[]
  laps: RaceView | null
  floor: FloorGroup[]
  highlight: string | null
  onPick: (id: string) => void
}

/** A race as it happens, or as it is replayed. Drawn from its clock every frame. */
export interface LiveShow {
  view: RaceView | null
  clock: () => number | null
  waiting: string
  pinned: string | null
  onPick: (pilotId: string) => void
  /** Columns to stand on the floor in place of each pilot's laps. */
  floor?: FloorGroup[]
  /** Names on the floor besides those on the screens. */
  text?: string
  /** What has just happened, the most important first. */
  moments?: Moment[]
  start?: Start
  /** On the big screen in place of a pilot, while nobody is racing. */
  card?: Card | null
}
