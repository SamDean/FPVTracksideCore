import type { ComputedRef, ShallowRef } from 'vue'
import type { Start } from '~/lib/arena-start'
import { type Moment, momentsAt, watchingSince } from '~/lib/moments'

const EVERY_MS = 100
/** How long GO stays up, on the race clock. */
const GO_MS = 2500

/** What is happening in the race right now that is worth a cheer. `eventBestMs` is the fastest lap of all the other races. */
export function useMoments(eventBestMs: () => number | null): { moments: ShallowRef<Moment[]>, start: ComputedRef<Start>, over: Readonly<Ref<boolean>> } {
  const { view, control } = useFeed()
  const { boards, lostAt } = useLiveClock()
  const moments: ShallowRef<Moment[]> = shallowRef([])
  const going = ref(false)
  /** The race has ended, and its last lap has had its moment. */
  const over = ref(false)
  let since = Infinity
  let before: number | null | undefined
  let raceId: string | undefined
  let shown = ''

  const look = (): void => {
    if (document.hidden || lostAt.value) return
    const race = view.value
    const now = boards()
    if (race?.raceId !== raceId) before = undefined
    raceId = race?.raceId
    since = watchingSince(since, before, now)
    before = now
    going.value = control.value?.state === 'running' && since === -Infinity && now !== null && now < GO_MS
    over.value = now === Infinity
    const next = race ? momentsAt(race, now, since, eventBestMs()) : []
    const key = JSON.stringify(next)
    if (key === shown) return
    shown = key
    moments.value = next
  }
  const timer = setInterval(look, EVERY_MS)
  watch(view, look)
  onScopeDispose(() => clearInterval(timer))
  return { moments, start: computed(() => control.value?.state === 'starting' ? 'lights' : going.value ? 'go' : null), over: readonly(over) }
}
