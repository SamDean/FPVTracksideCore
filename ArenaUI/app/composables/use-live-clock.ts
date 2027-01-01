import type { Ref } from 'vue'
import { FLASH_MS } from '~/lib/race-state'

export interface LiveClock {
  /** What the race clock reads, or null before the start. */
  shown: () => number | null
  /** Time for the boards, on the clock crossings are stamped with. */
  boards: () => number | null
  /** When FPVTrackside stopped answering. Null while it answers. */
  lostAt: Readonly<Ref<Date | null>>
}

const lostAt = ref<Date | null>(null)
let lostShown: number | null = null
let lostBoards: number | null = null
let endedAt = -Infinity
let watching = false

/** A race that has just ended runs on, just long enough for the last lap to have its moment. */
function boardsNow(finished: boolean): number | null {
  const now = crossingClock()
  if (!finished) return now
  const since = performance.now() - endedAt
  return now === null || since > FLASH_MS ? Infinity : now + since
}

/**
 * The feed's clocks, made fit to draw from: they stand still while FPVTrackside is away.
 * `app.vue` starts this, so the last moment is kept whichever page is open when it goes.
 */
export function useLiveClock(): LiveClock {
  const { connection, control } = useFeed()
  const finished = (): boolean => control.value?.state === 'finished'

  if (!watching) {
    watching = true
    watch(() => [control.value?.state, control.value?.currentRace?.id] as const, ([state, id], [before, idBefore]) => {
      // Every read makes a new pair, also when nothing in it changed.
      if (state === before && id === idBefore) return
      endedAt = state === 'finished' && before === 'running' && id === idBefore ? performance.now() : -Infinity
    }, { flush: 'sync' })
    watch(connection, (now, before) => {
      if (now === 'online') lostAt.value = null
      if (before !== 'online') return
      lostAt.value = new Date()
      lostShown = raceClock()
      lostBoards = boardsNow(finished())
    }, { flush: 'sync' })
  }

  return {
    shown: () => lostAt.value ? lostShown : raceClock(),
    boards: () => lostAt.value ? lostBoards : boardsNow(finished()),
    lostAt: readonly(lostAt) as Readonly<Ref<Date | null>>,
  }
}
