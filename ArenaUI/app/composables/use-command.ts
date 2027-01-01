import type { Ref } from 'vue'
import { ApiError } from '~/lib/api'

/** Runs one change at a time and shows FPVTrackside's reason when it says no. */
export function useCommand(): { busy: Readonly<Ref<boolean>>, run: (command: () => Promise<void>) => Promise<void> } {
  const busy = ref(false)
  const toast = useToast()
  return {
    busy: readonly(busy),
    async run(command: () => Promise<void>): Promise<void> {
      if (busy.value) return
      busy.value = true
      try {
        await command()
      }
      catch (error) {
        const reason = error instanceof ApiError ? error.message : String(error)
        toast.add({ title: 'That didn\'t work', description: reason, color: 'error', icon: 'i-lucide-circle-alert' })
      }
      finally {
        busy.value = false
      }
    },
  }
}
