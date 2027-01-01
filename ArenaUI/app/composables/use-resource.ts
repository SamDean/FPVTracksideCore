import type { Ref, ShallowRef } from 'vue'
import { isSilent } from '~/composables/use-feed'
import { api, ApiError } from '~/lib/api'

export interface Resource<T> {
  data: ShallowRef<T | null>
  error: Ref<string | null>
  loading: Ref<boolean>
  refresh: () => Promise<void>
}

/** Reads an API path now, whenever it changes, and every `everyMs` while the page is showing. A null path reads nothing. */
export function useResource<T>(path: MaybeRefOrGetter<string | null>, everyMs: MaybeRefOrGetter<number> = 5000): Resource<T> {
  const data: ShallowRef<T | null> = shallowRef(null)
  const error = ref<string | null>(null)
  const loading = ref(true)
  let timer: ReturnType<typeof setTimeout> | undefined
  let latest = 0

  async function refresh(): Promise<void> {
    clearTimeout(timer)
    const call = ++latest
    const from = toValue(path)
    if (from === null) {
      data.value = null
      loading.value = false
      return
    }
    try {
      const next = (document.hidden || isSilent()) && data.value ? data.value : await api.get<T>(from)
      if (call !== latest) return
      data.value = next
      error.value = null
    }
    catch (cause) {
      if (call !== latest) return
      error.value = cause instanceof ApiError ? cause.message : String(cause)
    }
    loading.value = false
    timer = setTimeout(refresh, toValue(everyMs))
  }

  watch(() => toValue(path), () => {
    data.value = null
    loading.value = true
    void refresh()
  }, { immediate: true })
  onScopeDispose(() => {
    latest++
    clearTimeout(timer)
  })
  return { data, error, loading, refresh }
}
