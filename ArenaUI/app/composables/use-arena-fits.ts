import type { ComputedRef, Ref } from 'vue'
import { MAX_SCREENS } from '~/lib/arena-layout'

const query = matchMedia('(min-width: 1024px) and (min-aspect-ratio: 5/4)')
const wide = ref(query.matches)
query.addEventListener('change', event => wide.value = event.matches)

/** False once the browser turns out to have no WebGL. */
export const canDraw: Ref<boolean> = ref(true)

/** Whether the 3D arena can show this many pilots here. Phones and big fields get the plain layout. */
export function useArenaFits(pilots: () => number): ComputedRef<boolean> {
  return computed(() => wide.value && canDraw.value && pilots() <= MAX_SCREENS)
}
