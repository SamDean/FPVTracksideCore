import type { ComputedRef, Ref } from 'vue'
import type { Training } from '~/lib/api-types'
import { buildTraining, type TrainingPilot } from '~/lib/training'

interface TrainingDay { date: string | null, pilots: TrainingPilot[] }

/** One training day, read often while a training race flies. Null is the latest day with laps. */
export function useTraining(date: () => string | null): {
  day: ComputedRef<TrainingDay | null>
  /** A training race is selected in FPVTrackside. */
  selected: ComputedRef<boolean>
  problem: Ref<string | null>
  refresh: () => Promise<void>
} {
  const { connection, event, channelColors, control } = useFeed()
  const selected = computed(() => control.value?.currentRace?.eventType === 'Training')
  const flying = computed(() => selected.value && control.value?.state === 'running')
  const { data, error, refresh } = useResource<Training>(() => `training${date() ? `?date=${encodeURIComponent(date()!)}` : ''}`, () => flying.value ? 2500 : 10000)
  const { pilots } = usePilots()

  // Another day takes a moment to read. Until then the last one stays up.
  const last = shallowRef<Training | null>(null)
  watch(data, next => last.value = next ?? last.value)
  watch(flying, () => void refresh())
  watch(() => event.value?.id, (_, before) => {
    if (before) last.value = null
  })

  const day = computed(() => last.value && event.value && connection.value !== 'no-event'
    ? { date: last.value.date, pilots: buildTraining(last.value.pilots, pilots.value, event.value.channels, channelColors.value) }
    : null)
  return { day, selected, problem: error, refresh }
}
