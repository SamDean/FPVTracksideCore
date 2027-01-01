import { api, ApiError } from './api'
import type { CameraState, LiveVideo } from './api-types'
import type { VideoFeed } from '~/composables/use-video'

// Plays FPVTrackside's cameras over WebRTC. Each camera is one connection, however many
// channels are cut from its picture.

type SetVideo = (channelId: string, stream: MediaStream | null, options?: Partial<Omit<VideoFeed, 'element'>>) => void

/** What the open page shows: pilots' pictures, every camera, or nothing. */
export type Wanted = 'channels' | 'cameras' | null

export interface Camera { connection: RTCPeerConnection, stream: MediaStream | null, failed: boolean }

// The app stops cameras 15 s after the last request.
const ASK_MS = 4000
const ANSWER_TIMEOUT_MS = 5000

export type Connect = (url: string, camera: Camera) => Promise<void>

async function connectTo(url: string, camera: Camera): Promise<void> {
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

/** The name a whole camera's picture goes by, beside the channel IDs. */
export const cameraId = (key: number): string => `camera/${key}`

/** Keeps the pictures `wanted` asks for up to date, for the life of the page. Returns a way to look again at once. */
export function startLiveVideo(setVideo: SetVideo, setCameras: (cameras: CameraState[]) => void, wanted: () => Wanted, connect: Connect = connectTo): () => void {
  const cameras = new Map<string, Camera>()
  const shown = new Map<string, string>()

  const drop = (url: string): void => {
    cameras.get(url)?.connection.close()
    cameras.delete(url)
  }

  const apply = (video: LiveVideo): void => {
    const urlOf = (path: string): string => `http://${location.hostname}:${video.port}/${path}/whep`
    setCameras(video.cameras ?? [])
    const pictures = !video.port
      ? []
      : [
          ...video.channels.map(({ channelId: id, path, x, y, width, height, mirrored }) => ({ id, path, crop: { x, y, width, height }, flipX: mirrored })),
          ...(video.cameras ?? []).map(({ key, path, mirrored }) => ({ id: cameraId(key), path, crop: { x: 0, y: 0, width: 1, height: 1 }, flipX: mirrored })),
        ].filter(picture => picture.path)
    const urls = new Set(pictures.map(picture => urlOf(picture.path!)))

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

    // A stream nobody sends yet has a test card, which would pass for a picture.
    const waiting = new Set((video.cameras ?? []).filter(camera => !camera.connected).map(camera => camera.path))
    const seen = new Set<string>()
    for (const { id, path, crop, flipX } of pictures) {
      if (waiting.has(path)) continue
      const stream = cameras.get(urlOf(path!))?.stream
      if (!stream) continue
      seen.add(id)
      const key = JSON.stringify([stream.id, crop, flipX])
      if (shown.get(id) === key) continue
      shown.set(id, key)
      setVideo(id, stream, { crop, flipX })
    }
    for (const id of [...shown.keys()].filter(other => !seen.has(other))) {
      shown.delete(id)
      setVideo(id, null)
    }
  }

  let timer: ReturnType<typeof setTimeout> | undefined
  let turn = 0
  const run = async (): Promise<void> => {
    clearTimeout(timer)
    const mine = ++turn
    let wait = ASK_MS
    try {
      const what = wanted()
      if (!what) apply({ port: 0, channels: [] })
      else {
        const video = await api.get<LiveVideo>(what === 'cameras' ? 'video?cameras=all' : 'video')
        if (mine !== turn) return
        apply(video)
        // Pick up a new camera's picture soon after it connects.
        if ([...cameras.values()].some(camera => !camera.stream) || !cameras.size || video.cameras?.some(camera => !camera.connected)) wait = 1000
      }
    }
    catch (error) {
      if (!(error instanceof ApiError)) console.error(error)
      // No cameras without the FPVTrackside window, such as in the API sandbox.
      if (error instanceof ApiError && error.code === 'not_available') wait = 60000
    }
    if (mine === turn) timer = setTimeout(() => void run(), wait)
  }
  void run()
  return () => void run()
}
