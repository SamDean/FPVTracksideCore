import type { ShallowRef } from 'vue'
import type { Pilot, PilotPhoto } from '~/lib/api-types'
import { movePhotos, watchPhotos } from '~/lib/photo-store'

const EVERY_MS = 30000
const pilots: ShallowRef<Pilot[]> = shallowRef([])
let readPilots = (): Promise<void> => Promise.resolve()
const failed = shallowReactive(new Set<string>())
const photos = computed(() => new Map(pilots.value.map(pilot => [pilot.id, pilot.photo ?? null])))

/** Keeps the event's pilots and their photos read, for every page. Once, from `app.vue`. */
export function startPilots(): void {
  const { connection } = useFeed()
  const { motion } = useMotion()
  // The last ones stay while FPVTrackside is away.
  const { data, refresh } = useResource<Pilot[]>(() => connection.value === 'online' ? 'pilots' : null, EVERY_MS)
  readPilots = refresh
  watch(data, next => pilots.value = next ?? pilots.value, { flush: 'sync' })
  watchPhotos(url => failed.add(url))
  // A photo that timed out while FPVTrackside was away gets another chance.
  watch(connection, now => now === 'online' && failed.clear())
  watch(motion, movePhotos, { immediate: true })
}

export function usePilots(): { pilots: ShallowRef<Pilot[]>, photoOf: (pilotId: string) => PilotPhoto | null, refreshPilots: () => Promise<void> } {
  return {
    pilots,
    refreshPilots: () => readPilots(),
    photoOf(pilotId: string): PilotPhoto | null {
      const photo = photos.value.get(pilotId)
      return photo && !failed.has(photo.url) ? photo : null
    },
  }
}
