import type { ComputedRef, Ref, ShallowRef } from 'vue'
import type { ApiInfo, Detection, EventInfo, Race, RaceControl } from '~/lib/api-types'
import { api, ApiError, setToken } from '~/lib/api'
import { buildRaceView, type RaceView } from '~/lib/race-state'

export type Connection = 'connecting' | 'online' | 'no-event' | 'offline'

export interface Feed {
  connection: Readonly<Ref<Connection>>
  info: ShallowRef<ApiInfo | null>
  event: ShallowRef<EventInfo | null>
  channelColors: ShallowRef<string[] | null>
  control: ShallowRef<RaceControl | null>
  race: ShallowRef<Race | null>
  view: ShallowRef<RaceView | null>
  canControl: ComputedRef<boolean>
  start: () => Promise<void>
  /** Ends the race, or cancels a countdown. */
  stop: () => Promise<void>
  resume: () => Promise<void>
  next: () => Promise<void>
  previous: () => Promise<void>
  select: (raceId: string) => Promise<void>
  /** Clears the race's laps and results. Ask first. */
  reset: (raceId: string) => Promise<void>
  signIn: (name: string, password: string) => Promise<void>
  signOut: () => Promise<void>
}

const connection = ref<Connection>('connecting')
const info = shallowRef<ApiInfo | null>(null)
const event = shallowRef<EventInfo | null>(null)
const channelColors = shallowRef<string[] | null>(null)
const control = shallowRef<RaceControl | null>(null)
const race = shallowRef<Race | null>(null)
const detections = shallowRef<Detection[]>([])
const view = shallowRef<RaceView | null>(null)

let clockAt = 0
let clockMs = 0
let pausedMs = 0
let clockRaceId: string | null = null
let signature = ''
let started = false
let wake: (() => void) | null = null

/** Time on the race clock, as the app shows it. Null before the start. */
export function raceClock(): number | null {
  const state = control.value?.state
  if (state === 'running') return clockMs + performance.now() - clockAt
  if (state === 'finished' && race.value?.start && race.value.end) return Date.parse(race.value.end) - Date.parse(race.value.start) - pausedMs
  return null
}

/** The same moment on the clock crossings are stamped with, which keeps counting while a race is stopped. */
export function crossingClock(): number | null {
  const now = raceClock()
  return now === null ? null : now + pausedMs
}

function syncClock(next: RaceControl, serverNow: number): void {
  const id = next.currentRace?.id ?? null
  if (id !== clockRaceId || next.state === 'ready' || next.state === 'starting') pausedMs = 0
  clockRaceId = id
  if (next.state !== 'running' || !next.currentRace?.start) return
  clockAt = performance.now()
  clockMs = next.elapsedSeconds * 1000
  // The API doesn't say how long a race was stopped. The Date header, cut to whole seconds,
  // never overshoots, so the largest difference seen settles on it.
  const gap = serverNow - Date.parse(next.currentRace.start) - clockMs
  if (gap > 300) pausedMs = Math.max(pausedMs, gap)
}

async function readControl(): Promise<RaceControl> {
  let serverNow = 0
  const next = await api.get<RaceControl>('race-control', (headers) => {
    serverNow = Date.parse(headers.get('date') ?? '') || 0
  })
  syncClock(next, serverNow)
  return next
}

async function readEvent(): Promise<boolean> {
  const nextInfo = await api.get<ApiInfo>('')
  info.value = nextInfo
  if (!nextInfo.eventId) {
    connection.value = 'no-event'
    return false
  }
  event.value = await api.get<EventInfo>('event')
  channelColors.value = await api.channelColors(nextInfo.eventId)
  signature = ''
  return true
}

function clearRace(): void {
  race.value = null
  detections.value = []
  view.value = null
  signature = ''
}

async function poll(): Promise<void> {
  if (connection.value !== 'online' && !await readEvent()) return clearRace()
  const next = await readControl()
  const current = next.currentRace
  if (!current) {
    control.value = next
    clearRace()
  }
  else {
    const crossings = await api.get<Detection[]>(`races/${current.id}/detections`)
    const key = JSON.stringify([current, crossings.map(d => [d.id, d.valid, d.lapNumber, d.raceTimeMs])])
    // Results can settle a moment after the race ends, and laps can be marshalled later.
    if (key !== signature || next.state === 'finished') {
      race.value = await api.get<Race>(`races/${current.id}`)
      detections.value = crossings
      signature = key
    }
    control.value = next
    view.value = buildRaceView({
      race: race.value!,
      detections: crossings,
      channels: event.value!.channels,
      channelColors: channelColors.value,
      ended: next.state === 'finished',
    })
  }
  connection.value = 'online'
}

function delay(): number {
  if (document.hidden) return 5000
  if (connection.value !== 'online') return 2000
  const state = control.value?.state
  return state === 'running' || state === 'starting' ? 400 : 1000
}

async function run(): Promise<void> {
  while (started) {
    try {
      await poll()
    }
    catch (error) {
      if (!(error instanceof ApiError)) console.error(error)
      if (error instanceof ApiError && error.code === 'unauthorized') setToken(null)
      else if (error instanceof ApiError && error.code === 'no_event') connection.value = 'no-event'
      else if (!(error instanceof ApiError && ['busy', 'not_found'].includes(error.code))) connection.value = 'offline'
    }
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, delay())
      wake = () => {
        clearTimeout(timer)
        resolve()
      }
    })
  }
}

export function useFeed(): Feed {
  if (!started) {
    started = true
    void run()
    document.addEventListener('visibilitychange', () => wake?.())
  }

  const canControl = computed(() => connection.value === 'online' && !!info.value?.raceControlEnabled && ['operator', 'admin'].includes(info.value.role))

  /** Runs a change, then refreshes at once. Throws ApiError with a message fit to show. */
  async function command(path: string, body: unknown = {}, method: 'POST' | 'PUT' = 'POST'): Promise<void> {
    try {
      await api.write(method, path, body)
    }
    finally {
      wake?.()
    }
  }

  return {
    connection: readonly(connection),
    info,
    event,
    channelColors,
    control,
    race,
    view,
    canControl,
    start: () => command('race-control/start'),
    stop: () => command('race-control/stop'),
    resume: () => command('race-control/resume'),
    next: () => command('race-control/next'),
    previous: () => command('race-control/previous'),
    select: (raceId: string) => command('race-control/current', { raceId }, 'PUT'),
    reset: (raceId: string) => command(`races/${encodeURIComponent(raceId)}/reset`),
    async signIn(name: string, password: string): Promise<void> {
      const session = await api.write<{ token: string }>('POST', 'auth/login', { name, password })
      setToken(session.token)
      info.value = await api.get<ApiInfo>('')
    },
    async signOut(): Promise<void> {
      try {
        await api.write('POST', 'auth/logout')
      }
      finally {
        setToken(null)
        info.value = await api.get<ApiInfo>('')
      }
    },
  }
}
