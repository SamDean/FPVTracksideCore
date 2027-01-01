import type { Ref } from 'vue'

const KEY = 'arena-motion'
const motion = ref(true)
let ready = false

function remembered(): string | null {
  try {
    return localStorage.getItem(KEY)
  }
  catch (error) {
    console.warn('The motion setting can\'t be read', error)
    return null
  }
}

/** Whether things glide and sway. Follows the system's reduced-motion setting until someone chooses. */
export function useMotion(): { motion: Readonly<Ref<boolean>>, setMotion: (on: boolean) => void } {
  const apply = (on: boolean): void => {
    motion.value = on
    document.documentElement.dataset.motion = on ? 'on' : 'off'
  }
  if (!ready) {
    ready = true
    const saved = remembered()
    apply(saved ? saved === 'on' : !matchMedia('(prefers-reduced-motion: reduce)').matches)
  }
  return {
    motion: readonly(motion),
    setMotion(on: boolean): void {
      apply(on)
      try {
        localStorage.setItem(KEY, on ? 'on' : 'off')
      }
      catch (error) {
        console.warn('The motion setting can\'t be saved', error)
      }
    },
  }
}
