import { startLiveVideo } from '~/lib/live-video'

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
    if (import.meta.dev && new URLSearchParams(location.search).has('testvideo')) startTestVideo()
    else {
      const route = useRouter().currentRoute
      startLiveVideo(setVideo, () => !document.hidden && route.value.path === '/')
    }
  }
  return { videoFor: (channelId: string): VideoFeed | null => live.has(channelId) ? feeds.get(channelId) ?? null : null }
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
