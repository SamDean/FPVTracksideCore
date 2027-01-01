import { api, ApiError } from './api'
import type { LiveVideo } from './api-types'
import type { VideoFeed } from '~/composables/use-video'

// Plays FPVTrackside's cameras over WebRTC. Each camera is one connection, however many
// channels are cut from its picture.

type SetVideo = (channelId: string, stream: MediaStream | null, options?: Partial<Omit<VideoFeed, 'element'>>) => void

interface Camera { connection: RTCPeerConnection, stream: MediaStream | null, failed: boolean }

// The app stops cameras 15 s after the last request.
const ASK_MS = 4000
const ANSWER_TIMEOUT_MS = 5000

async function connect(url: string, camera: Camera): Promise<void> {
  const { connection } = camera
  connection.addEventListener('track', (event) => {
    // Show each frame as it arrives. Smoothing would add delay.
    event.receiver.jitterBufferTarget = 0
    camera.stream = event.streams[0] ?? new MediaStream([event.track])
  })
  connection.addEventListener('connectionstatechange', () => {
    if (['failed', 'disconnected', 'closed'].includes(connection.connectionState)) camera.failed = true
  })
  connection.addTransceiver('video', { direction: 'recvonly' })
  await connection.setLocalDescription(await connection.createOffer())
  if (connection.iceGatheringState !== 'complete') {
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, 1000)
      connection.addEventListener('icegatheringstatechange', () => {
        if (connection.iceGatheringState !== 'complete') return
        clearTimeout(timer)
        resolve()
      })
    })
  }
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/sdp' },
    body: connection.localDescription!.sdp,
    signal: AbortSignal.timeout(ANSWER_TIMEOUT_MS),
  })
  if (!response.ok) throw new Error(`The video server answered ${response.status}`)
  await connection.setRemoteDescription({ type: 'answer', sdp: await response.text() })
}

/** Keeps every channel's picture up to date while `wanted` says so. Runs for the life of the page. */
export function startLiveVideo(setVideo: SetVideo, wanted: () => boolean): void {
  const cameras = new Map<string, Camera>()
  const shown = new Map<string, string>()

  const drop = (url: string): void => {
    cameras.get(url)?.connection.close()
    cameras.delete(url)
  }

  const apply = (video: LiveVideo): void => {
    const urlOf = (path: string): string => `http://${location.hostname}:${video.port}/${path}/whep`
    const channels = video.port ? video.channels.filter(channel => channel.path) : []
    const urls = new Set(channels.map(channel => urlOf(channel.path!)))

    for (const [url, camera] of cameras) {
      if (camera.failed || !urls.has(url)) drop(url)
    }
    for (const url of urls) {
      if (cameras.has(url)) continue
      const camera: Camera = { connection: new RTCPeerConnection(), stream: null, failed: false }
      cameras.set(url, camera)
      connect(url, camera).catch((error: unknown) => {
        // Expected while a camera starts. The next round tries again.
        console.debug('Live video not ready', url, error)
        camera.failed = true
      })
    }

    const seen = new Set<string>()
    for (const channel of channels) {
      const stream = cameras.get(urlOf(channel.path!))?.stream
      if (!stream) continue
      seen.add(channel.channelId)
      const key = JSON.stringify([stream.id, channel])
      if (shown.get(channel.channelId) === key) continue
      shown.set(channel.channelId, key)
      const { x, y, width, height } = channel
      setVideo(channel.channelId, stream, { crop: { x, y, width, height }, flipX: channel.mirrored })
    }
    for (const channelId of [...shown.keys()].filter(id => !seen.has(id))) {
      shown.delete(channelId)
      setVideo(channelId, null)
    }
  }

  const run = async (): Promise<void> => {
    let wait = ASK_MS
    try {
      if (!wanted()) apply({ port: 0, channels: [] })
      else {
        apply(await api.get<LiveVideo>('video'))
        // Pick up a new camera's picture soon after it connects.
        if ([...cameras.values()].some(camera => !camera.stream) || !cameras.size) wait = 1000
      }
    }
    catch (error) {
      if (!(error instanceof ApiError)) console.error(error)
      // No cameras without the FPVTrackside window, such as in the API sandbox.
      if (error instanceof ApiError && error.code === 'not_available') wait = 60000
    }
    setTimeout(() => void run(), wait)
  }
  void run()
}
