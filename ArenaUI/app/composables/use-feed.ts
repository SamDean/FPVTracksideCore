import type { ComputedRef, Ref, ShallowRef } from 'vue'
import type { ApiInfo, Detection, EventInfo, Race, RaceControl } from '~/lib/api-types'
import { api, ApiError, setToken } from '~/lib/api'
import { buildRaceView, type RaceView } from '~/lib/race-state'
import { TRAINING_ID } from '~/lib/training'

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
  /** May change the machine's settings and open events. */
  isAdmin: ComputedRef<boolean>
  /** A race is being flown or counted down, when much of FPVTrackside can't be changed. */
  racing: ComputedRef<boolean>
  /** Training is open instead of an event. Underneath it is one endless race, which nobody should notice. */
  inTraining: ComputedRef<boolean>
  /** Why what is locked while racing can't be changed now. */
  locked: ComputedRef<string | null>
  /** Goes up each time FPVTrackside says something changed. */
  heard: Readonly<Ref<number>>
  /** What FPVTrackside is doing while it can't answer, when that was asked for here. */
  away: Readonly<Ref<string | null>>
  /** Sends something that makes FPVTrackside leave for a few seconds, and waits until it is `back`. */
  goAway: (doing: string, send: () => Promise<unknown>, back?: (info: ApiInfo) => boolean) => Promise<void>
  /** Runs something that keeps FPVTrackside from answering anyone else. */
  quietly: <T>(send: () => Promise<T>) => Promise<T>
  /** Reads the event again, after changing it. */
  reread: () => void
  /** `anyway` flies more pilots than the timer can time. */
  start: (anyway?: boolean) => Promise<void>
  /** Ends the race, or cancels a countdown. */
  stop: () => Promise<void>
  resume: () => Promise<void>
  /** Resumes a race that was interrupted, whichever is selected. */
  carryOn: (raceId: string) => Promise<void>
  /** Ends the interrupted race at its last crossing. */
  endInterrupted: () => Promise<void>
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
let signature = ''
let started = false
let wake: (() => void) | null = null
/** FPVTrackside's word that something changed, which beats asking. Asking carries on, less often, in case it is missed. */
let changes: EventSource | null = null
/** Something changed during a read, which may have been too early to see it. */
let again = false
const heard = ref(0)
let crossingsAt = 0
let currentText = ''
const away = ref<string | null>(null)
const quiet = ref(0)
let eventText = ''
let eventReadAt = 0

/** Called when FPVTrackside has loaded an event again, as a restart does. */
export const onReload: (() => void)[] = []

/** FPVTrackside isn't expected to answer now, so its silence means nothing. */
export const isSilent = (): boolean => quiet.value > 0 || away.value !== null

const EVENT_MS = 5000
/** How often to read a training race that nothing was heard about. It holds the whole day, so not every second. */
const QUIET_MS = 10000
const TRAINING_LAPS = 40
const AWAY_MS = 60000
/** Long enough for FPVTrackside to have left, when it comes back too fast to be caught out. */
const LEFT_MS = 6000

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

function syncClock(next: RaceControl): void {
  pausedMs = next.pausedSeconds * 1000
  if (next.state !== 'running' || !next.currentRace?.start) return
  clockAt = performance.now()
  clockMs = next.elapsedSeconds * 1000
}

async function readControl(): Promise<RaceControl> {
  const next = await api.get<RaceControl>('race-control')
  syncClock(next)
  return next
}

async function readEvent(): Promise<boolean> {
  const nextInfo = await api.get<ApiInfo>('')
  info.value = nextInfo
  if (!nextInfo.eventId) {
    connection.value = 'no-event'
    event.value = null
    return false
  }
  const next = await api.get<EventInfo>('event')
  const colors = await api.channelColors(nextInfo.eventId)
  eventReadAt = performance.now()
  const text = JSON.stringify([next, colors])
  if (text === eventText && event.value) return true
  eventText = text
  event.value = next
  channelColors.value = colors
  signature = ''
  return true
}

function clearRace(): void {
  race.value = null
  detections.value = []
  view.value = null
  signature = ''
}

/** Browsers allow few connections, so a page nobody sees doesn't hold one. */
function listen(): void {
  if (document.hidden) {
    changes?.close()
    changes = null
  }
  else if (!changes || changes.readyState === EventSource.CLOSED) {
    changes = new EventSource('/api/v1/changes')
    changes.onmessage = () => {
      again = true
      heard.value++
      wake?.()
    }
  }
}

const inTraining = computed(() => info.value?.eventId === TRAINING_ID)
const racing = computed(() => control.value?.state === 'running' || control.value?.state === 'starting')

async function poll(): Promise<void> {
  const told = again
  again = false
  if ((connection.value !== 'online' || performance.now() - eventReadAt > EVENT_MS) && !await readEvent()) return clearRace()
  const next = await readControl()
  const current = next.currentRace
  if (!current) {
    control.value = next
    clearRace()
  }
  else if (inTraining.value && !told && signature && changes?.readyState === EventSource.OPEN && JSON.stringify(current) === currentText && performance.now() - crossingsAt < QUIET_MS) control.value = next
  else {
    // Training is one race all day, and its leaderboard is read separately.
    const last = inTraining.value ? `?last=${TRAINING_LAPS}` : ''
    const crossings = await api.get<Detection[]>(`races/${current.id}/detections${last}`)
    const key = JSON.stringify([current, crossings.map(d => [d.id, d.valid, d.lapNumber, d.raceTimeMs])])
    // Results can settle a moment after the race ends, and laps can be marshalled later.
    crossingsAt = performance.now()
    currentText = JSON.stringify(current)
    if (key !== signature || (next.state === 'finished' && !inTraining.value)) {
      race.value = await api.get<Race>(`races/${current.id}${last}`)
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
      crashedOut: next.state === 'running' ? next.crashedOut : [],
    })
  }
  connection.value = 'online'
  listen()
}

function delay(): number {
  if (document.hidden) return 5000
  if (again && connection.value === 'online') return 0
  if (changes?.readyState === EventSource.OPEN) return 1000
  if (connection.value !== 'online') return 2000
  const state = control.value?.state
  return state === 'running' || state === 'starting' ? 400 : 1000
}

async function run(): Promise<void> {
  while (started) {
    try {
      if (!isSilent()) await poll()
    }
    catch (error) {
      if (!(error instanceof ApiError)) console.error(error)
      const code = error instanceof ApiError ? error.code : null
      if (code === 'unauthorized') setToken(null)
      else if (code === 'no_event' && !isSilent()) connection.value = 'no-event'
      else if (code !== 'busy' && code !== 'not_found' && !isSilent()) connection.value = 'offline'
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

async function goAway(doing: string, send: () => Promise<unknown>, back: (info: ApiInfo) => boolean = () => true): Promise<void> {
  const from = performance.now()
  let left = false
  away.value = doing
  try {
    try {
      await send()
    }
    catch (error) {
      // The web server can stop before its answer gets here.
      if (!(error instanceof ApiError && error.code === 'offline')) throw error
      left = true
    }
    while (performance.now() - from < AWAY_MS) {
      await new Promise(resolve => setTimeout(resolve, 600))
      try {
        const next = await api.get<ApiInfo>('')
        if (!next.eventId) left = true
        else if (back(next) && (left || performance.now() - from > LEFT_MS)) {
          info.value = next
          connection.value = 'connecting'
          for (const tell of onReload) tell()
          return
        }
      }
      catch (error) {
        if (!(error instanceof ApiError)) throw error
        left = true
      }
    }
    throw new ApiError(0, 'offline', 'FPVTrackside hasn\'t come back after a minute. Look at its own window for a message.')
  }
  finally {
    away.value = null
    eventReadAt = -EVENT_MS
    wake?.()
  }
}

async function quietly<T>(send: () => Promise<T>): Promise<T> {
  quiet.value++
  try {
    return await send()
  }
  finally {
    quiet.value--
  }
}

export function useFeed(): Feed {
  if (!started) {
    started = true
    void run()
    document.addEventListener('visibilitychange', () => {
      listen()
      wake?.()
    })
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
    isAdmin: computed(() => info.value?.role === 'admin'),
    racing,
    inTraining,
    locked: computed(() => !racing.value ? null : inTraining.value ? 'Pause training to change this.' : 'This can\'t be changed while a race is being flown.'),
    heard: readonly(heard),
    away: readonly(away),
    goAway,
    quietly,
    reread(): void {
      eventReadAt = -EVENT_MS
      wake?.()
    },
    start: (anyway = false) => command('race-control/start', anyway ? { ignoreTimerLimit: true } : {}),
    stop: () => command('race-control/stop'),
    resume: () => command('race-control/resume'),
    async carryOn(raceId: string): Promise<void> {
      const current = control.value?.currentRace
      if (current && current.id !== raceId) await command('race-control/current', { raceId }, 'PUT')
      await command('race-control/resume')
    },
    endInterrupted: () => command('race-control/end-interrupted'),
    next: () => {
      // By name, so two people pressing it at once don't skip a race.
      const next = control.value?.nextRace
      return next ? command('race-control/current', { raceId: next.id }, 'PUT') : command('race-control/next')
    },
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
