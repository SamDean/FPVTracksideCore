import type { ShallowRef } from 'vue'
import type { CameraState } from '~/lib/api-types'
import { type Camera, startLiveVideo, type Wanted } from '~/lib/live-video'

// Live pilot video, one picture per channel. Anything can supply it by calling `setVideo`.

/** The part of the picture that is this channel's, as fractions from the top left. Several channels can share one capture device. */
export interface Crop { x: number, y: number, width: number, height: number }

export interface VideoFeed {
  element: HTMLVideoElement
  crop: Crop
  flipX: boolean
  flipY: boolean
}

interface Source { element: HTMLVideoElement, lastFrameAt: number, users: number }

const WHOLE: Crop = { x: 0, y: 0, width: 1, height: 1 }
const STALE_MS = 2000

const feeds = shallowReactive(new Map<string, VideoFeed>())
const live = shallowReactive(new Set<string>())
const sources = new Map<MediaStream, Source>()

function open(stream: MediaStream): Source {
  const element = document.createElement('video')
  element.muted = true
  element.playsInline = true
  element.srcObject = stream
  const source: Source = { element, lastFrameAt: -Infinity, users: 0 }
  const onFrame = (): void => {
    source.lastFrameAt = performance.now()
    element.requestVideoFrameCallback(onFrame)
  }
  element.requestVideoFrameCallback(onFrame)
  element.play().catch((error: unknown) => console.warn('Video could not start', error))
  sources.set(stream, source)
  return source
}

function release(channelId: string): void {
  const stream = feeds.get(channelId)?.element.srcObject
  feeds.delete(channelId)
  live.delete(channelId)
  if (!(stream instanceof MediaStream)) return
  const source = sources.get(stream)
  if (!source || --source.users > 0) return
  source.element.srcObject = null
  sources.delete(stream)
}

export function setVideo(channelId: string, stream: MediaStream | null, options: Partial<Omit<VideoFeed, 'element'>> = {}): void {
  const source = stream && (sources.get(stream) ?? open(stream))
  if (source) source.users++
  release(channelId)
  if (source) feeds.set(channelId, { element: source.element, crop: WHOLE, flipX: false, flipY: false, ...options })
}

const cameras: ShallowRef<CameraState[]> = shallowRef([])
const settingUp = ref(false)
let lookAgain = (): void => {}

/** Every camera and its state, for as long as the page that sets them up is open. Only an admin may ask. */
export function useCameras(): { cameras: ShallowRef<CameraState[]>, lookAgain: () => void } {
  settingUp.value = true
  onScopeDispose(() => settingUp.value = false)
  return { cameras, lookAgain: () => lookAgain() }
}

let watching = false

/** Ask per screen: a channel without a picture, or whose picture stopped for 2 s, shows its timing board. */
export function useVideo(): { videoFor: (channelId: string) => VideoFeed | null } {
  if (!watching) {
    watching = true
    setInterval(() => {
      if (document.hidden) return
      for (const [channelId, feed] of feeds) {
        const source = sources.get(feed.element.srcObject as MediaStream)
        if (source && performance.now() - source.lastFrameAt < STALE_MS) live.add(channelId)
        else live.delete(channelId)
      }
    }, 250)
    const test = import.meta.dev ? new URLSearchParams(location.search).get('testvideo') : null
    if (test && test !== 'cameras') startTestVideo()
    else {
      const route = useRouter().currentRoute
      const { connection, inTraining } = useFeed()
      const wanted = (): Wanted => {
        // Pictures outlast a moment without an answer, so only a known lack of an event stops them.
        if (document.hidden || connection.value === 'no-event' || connection.value === 'connecting') return null
        return settingUp.value ? 'cameras' : route.value.path === '/' || (inTraining.value && route.value.path === '/training') ? 'channels' : null
      }
      lookAgain = startLiveVideo(setVideo, next => cameras.value = next, wanted, test ? testCamera : undefined)
      watch(wanted, () => lookAgain())
    }
  }
  return { videoFor: (channelId: string): VideoFeed | null => live.has(channelId) ? feeds.get(channelId) ?? null : null }
}

/** Dev only. With `?testvideo=cameras`, a camera whose path has `4x2` in it shows eight moving test cards, and `-5` after it counts from 5. */
async function testCamera(url: string, camera: Camera): Promise<void> {
  const [, columns = 1, rows = 1, first = 1] = /(\d)x(\d)-(\d+)/.exec(url)?.map(Number) ?? []
  const canvas = document.createElement('canvas')
  canvas.width = 1280
  canvas.height = 720
  const context = canvas.getContext('2d')!
  const width = 1280 / columns
  const height = 720 / rows
  const timer = setInterval(() => {
    if (camera.failed || camera.connection.signalingState === 'closed') return clearInterval(timer)
    for (let i = 0; i < columns * rows; i++) {
      const x = (i % columns) * width
      const y = Math.floor(i / columns) * height
      context.fillStyle = `hsl(${(i + first) * 47} 35% 30%)`
      context.fillRect(x, y, width, height)
      context.fillStyle = '#ffffff'
      context.fillRect(x + (performance.now() / 1000 * 90) % (width * 0.9), y + height * 0.75, width * 0.1, height * 0.08)
      context.font = `700 ${Math.min(height * 0.3, width * 0.22)}px sans-serif`
      context.fillText(`CAM ${i + first}`, x + width * 0.12, y + height * 0.55)
    }
  }, 33)
  camera.stream = canvas.captureStream(30)
}

/**
 * Dev only. `?testvideo=R1,R3` gives those channels a moving test card, all cut from one shared picture.
 * `&stall=R3` also gives R3 its own picture, which freezes for 5 s in every 12.
 */
function startTestVideo(): void {
  const query = new URLSearchParams(location.search)
  const labels = query.get('testvideo')?.split(',').filter(Boolean) ?? []
  const stalled = query.get('stall')
  if (!labels.length) return

  const card = (names: string[], stalls: boolean): MediaStream => {
    const canvas = document.createElement('canvas')
    canvas.width = 640 * names.length
    canvas.height = 360
    const context = canvas.getContext('2d')!
    setInterval(() => {
      const seconds = performance.now() / 1000
      if (stalls && seconds % 12 > 7) return
      names.forEach((name, i) => {
        context.fillStyle = `hsl(${i * 70 + 200} 45% 32%)`
        context.fillRect(i * 640, 0, 640, 360)
        context.fillStyle = '#ffffff'
        context.fillRect(i * 640 + (seconds * 160) % 600, 40, 40, 40)
        context.font = '700 90px sans-serif'
        context.fillText(`TEST ${name}`, i * 640 + 90, 200)
      })
    }, 33)
    return canvas.captureStream(30)
  }

  const { event } = useFeed()
  const shared = labels.filter(label => label !== stalled)
  const sharedStream = shared.length ? card(shared, false) : null
  const stalledStream = stalled ? card([stalled], true) : null
  watch(() => event.value?.channels, (channels) => {
    for (const channel of channels ?? []) {
      const at = shared.indexOf(channel.label)
      if (channel.label === stalled) setVideo(channel.id, stalledStream)
      else if (at >= 0) setVideo(channel.id, sharedStream, { crop: { x: at / shared.length, y: 0, width: 1 / shared.length, height: 1 } })
    }
  }, { immediate: true })
}
