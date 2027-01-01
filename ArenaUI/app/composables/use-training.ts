import type { ComputedRef, Ref, ShallowRef } from 'vue'
import type { RankBy, Training } from '~/lib/api-types'
import { api } from '~/lib/api'
import { buildTraining, dayOf, seatChanges, TRAINING_ID, type TrainingDay } from '~/lib/training'

const NOW_MS = 2500
const PAST_MS = 30000

/** Whether it is timing, from whoever read it last. */
const state: ShallowRef<Pick<Training, 'state' | 'problem'> | null> = shallowRef(null)
/** Changes that were made here, so that every reader looks again at once. */
const changed = ref(0)
let sends: Promise<unknown> = Promise.resolve()

/** One after another, because a swap is two changes and the next one starts from how they left it. */
function inTurn(send: () => Promise<void>): Promise<void> {
  const mine = sends.then(send, send)
  sends = mine.catch(() => undefined)
  return mine
}

/** Going in, out and pausing, for any page. */
export function useTrainingControl(): {
  state: typeof state
  open: () => Promise<void>
  pause: () => Promise<void>
  resume: () => Promise<void>
  seat: (channelId: string, pilotId: string | null) => Promise<void>
  /** Takes a pilot off whichever channel they are on by then. */
  leave: (pilotId: string) => Promise<void>
  /** Whether people may add themselves, enter their details and take a free channel. */
  letPilots: (selfRegister: boolean) => Promise<void>
} {
  const { goAway, reread } = useFeed()
  const turn = async (to: 'pause' | 'resume'): Promise<void> => {
    const next = await api.write<Training>('POST', `training/${to}`)
    state.value = next
    changed.value++
    reread()
  }
  /** Works out what to send from who is flying when its turn comes, not from what was on the page. */
  const change = (changes: (seats: Training['channels']) => ReturnType<typeof seatChanges>): Promise<void> => inTurn(async () => {
    try {
      const { channels } = await api.get<Training>('training')
      for (const { channelId, pilot } of changes(channels)) await api.write('PUT', `training/channels/${encodeURIComponent(channelId)}`, { pilot })
    }
    finally {
      changed.value++
      reread()
    }
  })
  return {
    state,
    open: () => goAway('Opening training', () => api.write('POST', 'training/open'), info => info.eventId === TRAINING_ID),
    pause: () => turn('pause'),
    resume: () => turn('resume'),
    seat: (channelId, pilotId) => change(seats => seatChanges(seats, channelId, pilotId)),
    leave: pilotId => change(seats => seats.filter(seat => seat.pilotId === pilotId).map(({ channelId }) => ({ channelId, pilot: null }))),
    letPilots: async (selfRegister) => {
      await api.write('PATCH', 'training', { selfRegister })
      changed.value++
    },
  }
}

/** Keeps `state` read on pages that don't show training itself. */
export function useTrainingState(reading: () => boolean): void {
  const { heard } = useFeed()
  const { data, refresh } = useResource<Training>(() => reading() ? 'training' : null, 5000)
  watch(data, next => state.value = next ?? state.value)
  watch([heard, changed], () => void refresh())
}

/** One training day, ranked as asked. Null is today. Read again the moment something changes. */
export function useTraining(date: () => string | null, rankBy: () => RankBy): { day: ComputedRef<TrainingDay | null>, problem: Ref<string | null>, refresh: () => Promise<void> } {
  const { connection, event, channelColors, inTraining, heard } = useFeed()
  const { pilots } = usePilots()
  const path = (): string | null => inTraining.value ? `training?${new URLSearchParams({ date: date() ?? dayOf(new Date()), rankBy: rankBy() })}` : null
  const { data, error, refresh } = useResource<Training>(path, () => date() === null ? NOW_MS : PAST_MS)

  // Another day or ranking takes a moment to read. Until then the last one stays up.
  const last = shallowRef<Training | null>(null)
  watch(data, (next) => {
    last.value = next ?? last.value
    state.value = next ?? state.value
  })
  watch(inTraining, now => !now && (last.value = null))

  // Laps can land faster than the board is read, and a read that is overtaken is thrown away.
  let reading = false
  let more = false
  async function readAgain(): Promise<void> {
    more = true
    if (reading) return
    reading = true
    while (more) {
      more = false
      await refresh()
    }
    reading = false
  }
  watch([heard, changed], () => void readAgain())

  const day = computed(() => last.value && event.value && inTraining.value && connection.value !== 'no-event' ? buildTraining(date() === null ? last.value : { ...last.value, channels: [] }, pilots.value, event.value.channels, channelColors.value) : null)
  return { day, problem: error, refresh: readAgain }
}
