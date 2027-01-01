import { type Texture, SRGBColorSpace, Texture as ImageTexture, VideoTexture } from 'three'
import type { Crop } from '../composables/use-video.ts'
import type { PilotPhoto } from './api-types.ts'
import { photoCrop } from './arena-layout.ts'

// Pilot photos and clips: each is read once, kept small, shared by every screen that shows it, and
// let go when none does.

/** Enough for the big screen. A photo straight off a phone is ten times this. */
const HEIGHT = 448
const TIMEOUT_MS = 20000
const AT_ONCE = 2
/** Long enough to go to another page and find it still there. */
const KEEP_MS = 10000
/** More clips than this at once are for a laptop to decode; the rest show a still. */
const CLIPS = 8

export interface LoadedPhoto { source: ImageBitmap | HTMLVideoElement, width: number, height: number, texture: Texture }

export interface PhotoUse {
  readonly photo: PilotPhoto
  /** Null until it has loaded, and for good if it can't be. */
  readonly loaded: LoadedPhoto | null
  readonly ready: Promise<LoadedPhoto | null>
}

interface Entry extends PhotoUse { loaded: LoadedPhoto | null, users: number, screens: number, leaving: ReturnType<typeof setTimeout> | undefined, settle: (loaded: LoadedPhoto | null) => void }

const entries = new Map<string, Entry>()
const waiting: Entry[] = []
let loading = 0
let motion = true
let onFail: (url: string) => void = () => {}

async function readPicture(url: string): Promise<LoadedPhoto> {
  const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), priority: 'low' })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  const source = await createImageBitmap(await response.blob(), { resizeHeight: HEIGHT, resizeQuality: 'high' })
  const texture = new ImageTexture(source)
  texture.needsUpdate = true
  return { source, width: source.width, height: source.height, texture }
}

function readClip(url: string): Promise<LoadedPhoto> {
  return new Promise((resolve, reject) => {
    const source = document.createElement('video')
    Object.assign(source, { muted: true, loop: true, playsInline: true, preload: 'auto', src: url })
    const fail = (): void => {
      source.removeAttribute('src')
      reject(new Error(source.error?.message || 'the clip didn\'t load'))
    }
    const timer = setTimeout(fail, TIMEOUT_MS)
    source.onerror = () => {
      clearTimeout(timer)
      fail()
    }
    source.onloadeddata = () => {
      clearTimeout(timer)
      source.onloadeddata = source.onerror = null
      const texture = new VideoTexture(source)
      // A clip that never plays still shows its first frame.
      texture.needsUpdate = true
      resolve({ source, width: source.videoWidth, height: source.videoHeight, texture })
    }
  })
}

async function load(entry: Entry): Promise<void> {
  const { url, video } = entry.photo
  try {
    const loaded = await (video ? readClip(url) : readPicture(url))
    loaded.texture.colorSpace = SRGBColorSpace
    // Fractions count from the top left for both kinds.
    loaded.texture.flipY = false
    loaded.texture.anisotropy = 4
    if (entries.get(url) === entry) entry.loaded = loaded
    else discard(loaded)
  }
  catch (error) {
    console.warn(`A pilot photo could not be shown (${url})`, error)
    onFail(url)
  }
  entry.settle(entry.loaded)
  playClips()
}

/** A couple at a time, with a frame between, so a wall of forty arrives without a stutter. */
function next(): void {
  while (loading < AT_ONCE && waiting.length) {
    const entry = waiting.shift()!
    if (entries.get(entry.photo.url) !== entry) continue
    loading++
    void load(entry).finally(() => setTimeout(() => {
      loading--
      next()
    }, 20))
  }
}

function discard({ source, texture }: LoadedPhoto): void {
  texture.dispose()
  if (source instanceof ImageBitmap) source.close()
  else {
    source.pause()
    source.removeAttribute('src')
    source.load()
  }
}

function playClips(): void {
  let playing = 0
  for (const { loaded, screens } of entries.values()) {
    if (!(loaded?.source instanceof HTMLVideoElement)) continue
    const clip = loaded.source
    if (!screens || !motion || document.hidden || playing >= CLIPS) clip.pause()
    else {
      playing++
      if (clip.paused) clip.play().catch((error: unknown) => console.warn('A pilot clip could not play', error))
    }
  }
}

/** Every take needs a `dropPhoto`. A screen plays clips; anything else shows a still. */
export function takePhoto(photo: PilotPhoto, onScreen: boolean): PhotoUse {
  let entry = entries.get(photo.url)
  if (!entry) {
    let settle: Entry['settle'] = () => {}
    const ready = new Promise<LoadedPhoto | null>(resolve => settle = resolve)
    entry = { photo, loaded: null, ready, settle, users: 0, screens: 0, leaving: undefined }
    entries.set(photo.url, entry)
    waiting.push(entry)
    setTimeout(next)
  }
  clearTimeout(entry.leaving)
  entry.users++
  if (onScreen) entry.screens++
  playClips()
  return entry
}

export function dropPhoto({ photo }: PhotoUse, onScreen: boolean): void {
  const entry = entries.get(photo.url)
  if (!entry) return
  entry.users--
  if (onScreen) entry.screens--
  playClips()
  if (entry.users > 0) return
  entry.leaving = setTimeout(() => {
    entries.delete(photo.url)
    if (entry.loaded) discard(entry.loaded)
  }, KEEP_MS)
}

export function watchPhotos(failed: (url: string) => void): void {
  onFail = failed
  document.addEventListener('visibilitychange', playClips)
}

export function movePhotos(on: boolean): void {
  motion = on
  playClips()
}

/** Only clips are stored the way the camera saw them. */
export function turned({ video, flipped, mirrored }: PilotPhoto): { flipped: boolean, mirrored: boolean } {
  return { flipped: video && flipped, mirrored: video && mirrored }
}

/** A still of a pilot, somewhere on a drawing. */
export function paintPhoto(c: CanvasRenderingContext2D, { source, width, height }: LoadedPhoto, photo: PilotPhoto, at: { x: number, y: number, width: number, height: number }): void {
  const { flipped, mirrored } = turned(photo)
  const crop = photoCrop(width / height, at.width / at.height)
  c.save()
  c.translate(at.x + (mirrored ? at.width : 0), at.y + (flipped ? at.height : 0))
  c.scale(mirrored ? -1 : 1, flipped ? -1 : 1)
  c.drawImage(source, crop.x * width, crop.y * height, crop.width * width, crop.height * height, 0, 0, at.width, at.height)
  c.restore()
}

export function drawPhoto(canvas: HTMLCanvasElement, { source }: LoadedPhoto, crop: Crop, photo: PilotPhoto): void {
  const { flipped, mirrored } = turned(photo)
  const c = canvas.getContext('2d')!
  const { width, height } = canvas
  const from = source instanceof ImageBitmap ? { width: source.width, height: source.height } : { width: source.videoWidth, height: source.videoHeight }
  c.setTransform(mirrored ? -1 : 1, 0, 0, flipped ? -1 : 1, mirrored ? width : 0, flipped ? height : 0)
  c.drawImage(source, crop.x * from.width, crop.y * from.height, crop.width * from.width, crop.height * from.height, 0, 0, width, height)
}
