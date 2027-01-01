import type { Channel } from './api-types.ts'
import type { ListItem } from './settings.ts'

// Cameras as FPVTrackside keeps them: each has a picture, cut into parts that are pilots' channels or
// other views. Parts are measured on the picture as shown, from 0 to 1, after it is flipped and mirrored.

export interface Bounds { x: number, y: number, width: number, height: number }
export interface Part {
  /** FPVTrackside's own name for the channel, or None. */
  channel: string
  relativeSourceBounds: Bounds
  sourceType: string
  showInGrid: boolean
  crop: boolean
  overlayText: string | null
  overlayAlignment: string
}
export interface Mode { width: number, height: number, frameRate: number, format: string, index: number, frameWork: string }
export interface CameraValues {
  videoMode: Mode
  videoBounds: Part[]
  splits: string
  flipMirrored: string
  uRL: string | null
  [field: string]: unknown
}
export interface ChannelChoice { value: string, id: string }
export interface CameraChoices { videoMode?: Mode[], audioDevice?: string[], channel?: ChannelChoice[] }

export const NOBODY = 'None'
const PILOT = 'FPVFeed'
/** What a part can show besides a pilot. */
export const JOBS = [
  { value: 'Commentators', label: 'Commentators' },
  { value: 'Launch', label: 'Launch area' },
  { value: 'FinishLine', label: 'Finish line' },
  { value: 'PhotoBooth', label: 'Photo booth' },
]
export const jobName = (type: string): string => JOBS.find(job => job.value === type)?.label ?? type

export const LAYOUTS = [
  { splits: 'SingleChannel', columns: 1, rows: 1 },
  { splits: 'TwoByTwo', columns: 2, rows: 2 },
  { splits: 'ThreeByTwo', columns: 3, rows: 2 },
  { splits: 'FourByTwo', columns: 4, rows: 2 },
  { splits: 'ThreeByThree', columns: 3, rows: 3 },
  { splits: 'FourByThree', columns: 4, rows: 3 },
  { splits: 'ThreeByFour', columns: 3, rows: 4 },
  { splits: 'FourByFour', columns: 4, rows: 4 },
]
export type Layout = typeof LAYOUTS[number]

export const isPilot = (part: Part): boolean => part.sourceType === PILOT
const isUsed = (part: Part): boolean => isPilot(part) && !!part.channel && part.channel !== NOBODY

/** These bands name their channels with a letter as well, which the label ends with: ZR1 is HDZero R1. */
const LETTERED = ['HDZero', 'DJIO3', 'DJIO4', 'WalkSnail']
/** FPVTrackside's name for an event's channel: from the choices once they are read, and the same by rule until then. */
export function valueOf(channel: Channel, choices: ChannelChoice[] = []): string {
  return choices.find(choice => choice.id === channel.id)?.value ?? `${channel.band} ${LETTERED.includes(channel.band) ? /[A-Z]\d+$/.exec(channel.label)?.[0] ?? channel.label : channel.number}`
}

export const newPart = (relativeSourceBounds: Bounds, channel = NOBODY): Part => ({ channel, relativeSourceBounds, sourceType: PILOT, showInGrid: true, crop: false, overlayText: '', overlayAlignment: 'TopLeft' })

const cells = ({ columns, rows }: Layout): Bounds[] => Array.from({ length: columns * rows }, (_, i) => ({ x: (i % columns) / columns, y: Math.floor(i / columns) / rows, width: 1 / columns, height: 1 / rows }))

/** Cuts the picture evenly. This camera's own channels and the free ones fill it in the event's order. */
export function divide(layout: Layout, before: Part[], channels: string[], taken: Set<string>): Part[] {
  const own = new Set(before.filter(isUsed).map(part => part.channel))
  const next = channels.filter(channel => own.has(channel) || !taken.has(channel))
  return cells(layout).map((bounds, i) => {
    const old = before[i]
    return old && !isPilot(old) ? { ...old, relativeSourceBounds: bounds } : newPart(bounds, next.shift())
  })
}

/** The name the desktop window knows this layout by. */
export function splitsOf(parts: Part[]): string {
  const near = (a: number, b: number): boolean => Math.abs(a - b) < 0.004
  return LAYOUTS.find((layout) => {
    const grid = cells(layout)
    return grid.length === parts.length && grid.every((cell, i) => {
      const at = parts[i]!.relativeSourceBounds
      return near(at.x, cell.x) && near(at.y, cell.y) && near(at.width, cell.width) && near(at.height, cell.height)
    })
  })?.splits ?? 'Custom'
}

/** Gives a part a channel. If another part of this picture had it, the two change places. */
export function assign(parts: Part[], at: number, channel: string): Part[] {
  const mine = parts[at]!
  return parts.map((part, i) => {
    if (i === at) return { ...part, channel, sourceType: PILOT }
    if (channel !== NOBODY && isUsed(part) && part.channel === channel) return { ...part, channel: isUsed(mine) ? mine.channel : NOBODY }
    return part
  })
}

/**
 * What another camera's part shows once this picture has taken its channel: the one this picture gave up for
 * it, so that putting two cameras right is one change. Nobody when none was given up.
 */
export function swaps(before: Part[], after: Part[], elsewhere: (channel: string) => boolean): Map<string, string> {
  const used = new Set(after.filter(isUsed).map(part => part.channel))
  const given = new Set(before.filter(isUsed).map(part => part.channel).filter(channel => !used.has(channel) && !elsewhere(channel)))
  const swapped = new Map<string, string>()
  for (const [i, part] of after.entries()) {
    if (!isUsed(part) || !elsewhere(part.channel)) continue
    const own = before[i]?.channel
    const back = own && given.has(own) ? own : [...given][0]
    if (back) given.delete(back)
    swapped.set(part.channel, back ?? NOBODY)
  }
  return swapped
}

const SMALLEST = 0.04
const round = (value: number): number => Math.round(value * 10000) / 10000
/** Keeps a part inside the picture and big enough to see. */
export function fitted({ x, y, width, height }: Bounds): Bounds {
  const wide = Math.min(1, Math.max(SMALLEST, width))
  const tall = Math.min(1, Math.max(SMALLEST, height))
  return { x: round(Math.min(1 - wide, Math.max(0, x))), y: round(Math.min(1 - tall, Math.max(0, y))), width: round(wide), height: round(tall) }
}

/** Only what the API keeps. It also sends edges and centres, worked out from these. */
export function clean(values: CameraValues): CameraValues {
  return {
    ...values,
    videoBounds: values.videoBounds.map(({ relativeSourceBounds: { x, y, width, height }, ...part }) => ({ ...part, channel: part.channel || NOBODY, relativeSourceBounds: { x, y, width, height } })),
  }
}

export const isFlipped = (flip: string): boolean => flip.startsWith('Flipped')
export const isMirrored = (flip: string): boolean => flip.endsWith('Mirrored')
export const flipOf = (flipped: boolean, mirrored: boolean): string => flipped ? mirrored ? 'FlippedAndMirrored' : 'Flipped' : mirrored ? 'Mirrored' : 'None'

/**
 * A camera on its own may hold every pilot, so it gets the sharpest picture up to full HD. Several at once
 * share the PC's USB, so each gets the smallest that is still clear. Null leaves it to the camera.
 */
export function pickMode(modes: Mode[], several: boolean): Mode | null {
  const smooth = modes.filter(mode => mode.frameRate >= 24 && mode.width <= 1920 && mode.height <= 1080 && mode.height >= 480)
  const size = (mode: Mode): number => mode.width * mode.height
  const speed = (mode: Mode): number => Math.min(60, Math.round(mode.frameRate))
  return [...smooth].sort((a, b) => (several ? size(a) - size(b) : size(b) - size(a)) || speed(b) - speed(a))[0] ?? modes[0] ?? null
}

export const modeText = (mode: Mode): string => mode.index < 0 ? 'Whatever the camera prefers' : `${mode.width} × ${mode.height}, ${Math.round(mode.frameRate)} a second${mode.format && mode.format !== 'rtmp' ? `, ${mode.format}` : ''}`
export const sameMode = (a: Mode, b: Mode): boolean => a.index === b.index && a.width === b.width && a.height === b.height && a.frameRate === b.frameRate && a.format === b.format && a.frameWork === b.frameWork

/** What to call each camera. Those with the same name are numbered. */
export function cameraNames(titles: string[]): string[] {
  const plain = titles.map(title => title.replace(/ \((?:FPVFeed|Commentators|Launch|FinishLine|PhotoBooth)\)/, '').replace(/^RTMP Server \((\d+)\)$/, 'Network stream $1'))
  return plain.map((name, i) => plain.filter(other => other === name).length > 1 ? `${name} (${plain.slice(0, i + 1).filter(other => other === name).length})` : name)
}

export interface Place { camera: number, part: number }
/** Where each channel's picture comes from, by FPVTrackside's name for it. */
export function placesOf(items: ListItem[]): Map<string, Place[]> {
  const places = new Map<string, Place[]>()
  for (const [camera, item] of items.entries()) {
    for (const [part, bounds] of (item.values as CameraValues).videoBounds.entries()) {
      if (isUsed(bounds)) places.set(bounds.channel, [...places.get(bounds.channel) ?? [], { camera, part }])
    }
  }
  return places
}
