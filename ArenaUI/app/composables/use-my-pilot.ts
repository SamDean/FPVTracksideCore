import type { Ref } from 'vue'

const KEY = 'arena-training-pilot'
const mine = ref<string | null>(null)
let ready = false

/** The pilot whoever holds this device says they are. */
export function useMyPilot(): { mine: Readonly<Ref<string | null>>, setMine: (pilotId: string | null) => void } {
  if (!ready) {
    ready = true
    try {
      mine.value = localStorage.getItem(KEY)
    }
    catch (error) {
      console.warn('The chosen pilot can\'t be read', error)
    }
  }
  return {
    mine: readonly(mine),
    setMine(pilotId: string | null): void {
      mine.value = pilotId
      try {
        if (pilotId) localStorage.setItem(KEY, pilotId)
        else localStorage.removeItem(KEY)
      }
      catch (error) {
        console.warn('The chosen pilot can\'t be saved', error)
      }
    },
  }
}
