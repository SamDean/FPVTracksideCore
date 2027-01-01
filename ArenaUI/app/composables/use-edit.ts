import type { Ref } from 'vue'

/** One change at a time, with FPVTrackside's own words kept beside it when it says no. Returns whether it was made. */
export function useEdit(): { busy: Readonly<Ref<boolean>>, problem: Ref<string | null>, edit: (send: () => Promise<void>) => Promise<boolean> } {
  const busy = ref(false)
  const problem = ref<string | null>(null)
  return {
    busy: readonly(busy),
    problem,
    async edit(send: () => Promise<void>): Promise<boolean> {
      if (busy.value) return false
      busy.value = true
      problem.value = null
      try {
        await send()
        return true
      }
      catch (error) {
        problem.value = error instanceof Error ? error.message : String(error)
        return false
      }
      finally {
        busy.value = false
      }
    },
  }
}
