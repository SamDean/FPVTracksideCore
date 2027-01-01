import type { ShallowRef } from 'vue'
import type { LiveShow, Show } from '~/lib/arena-show'

/** What the page that is open puts in the arena. `inset` is the height in pixels it keeps free below. */
export type Stage = { live: LiveShow, inset?: number } | { show: Show, inset?: number }

const stage: ShallowRef<Stage | null> = shallowRef(null)
let owner: symbol | null = null

/** For `app.vue`, which draws the one arena behind every page. */
export function useStage(): ShallowRef<Stage | null> {
  return stage
}

/**
 * Puts a page's own things in the arena for as long as the page is open. Null when it shows its plain layout.
 * The next page can arrive before this one has left, so only the latest to ask has a say.
 */
export function useArena(what: () => Stage | null): void {
  const me = Symbol('page')
  owner = me
  watchEffect(() => {
    const next = what()
    if (owner === me) stage.value = next
  })
  onScopeDispose(() => {
    if (owner === me) stage.value = null
  })
}
