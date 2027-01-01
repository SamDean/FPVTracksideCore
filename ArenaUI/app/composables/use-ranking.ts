import type { ComputedRef } from 'vue'
import type { RankBy } from '~/lib/api-types'
import { asRanking } from '~/lib/training'

const KEY = 'arena-training-ranking'

/** What this viewer ranks training by. It is in the address, so a link sets up a big screen, and remembered on the device. */
export function useRanking(): { by: ComputedRef<RankBy>, choose: (by: RankBy) => void } {
  const route = useRoute()
  const router = useRouter()
  const remembered = ref<RankBy | null>(null)
  try {
    remembered.value = asRanking(localStorage.getItem(KEY))
  }
  catch (error) {
    console.warn('The chosen ranking can\'t be read', error)
  }
  const remember = (by: RankBy): void => {
    remembered.value = by
    try {
      localStorage.setItem(KEY, by)
    }
    catch (error) {
      console.warn('The chosen ranking can\'t be saved', error)
    }
  }
  const show = (by: RankBy): void => void router.replace({ query: { ...route.query, by } })
  const by = computed(() => asRanking(route.query.by) ?? remembered.value ?? 'BestLap')
  onMounted(() => {
    // A screen set up with a link comes back to its ranking after a race or a restart.
    if (asRanking(route.query.by)) remember(by.value)
    else show(by.value)
  })
  return {
    by,
    choose(next: RankBy): void {
      remember(next)
      show(next)
    },
  }
}
