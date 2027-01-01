import type { ComputedRef } from 'vue'
import { lineUpScreen, raceScreen } from '~/lib/arena-cards'
import type { Slot } from '~/lib/arena-layout'
import type { Card } from '~/lib/arena-show'
import { dropPhoto, type PhotoUse, takePhoto } from '~/lib/photo-store'

const ID = 'big-card'
/** The big screen is always in the same place, which the arena knows. */
const slot: Slot = { x: 0, y: 0, z: 0, turn: 0, scale: 1 }

/** What the big screen shows while nobody races: who is up now and next, or how the race ended once it is `over`. */
export function useBigCard(over: () => boolean): { card: ComputedRef<Card | null>, eventBestMs: ComputedRef<number | null> } {
  const { view, control, race } = useFeed()
  const { photoOf } = usePilots()
  const { story } = useMeeting(true)
  const photos = shallowRef(new Map<string, PhotoUse>())
  const upNow = computed(() => ['ready', 'starting'].includes(control.value?.state ?? '') && !!view.value?.pilots.length)

  const wanted = computed(() => upNow.value ? view.value!.pilots.flatMap(({ id }) => photoOf(id) ? [id] : []) : [])
  watch(() => wanted.value.map(id => `${id}${photoOf(id)?.url}`).join(), () => {
    const before = photos.value
    const mine = photos.value = new Map(wanted.value.map(id => [id, takePhoto(photoOf(id)!, false)]))
    for (const use of before.values()) dropPhoto(use, false)
    for (const use of mine.values()) void use.ready.then(() => photos.value === mine && triggerRef(photos))
  }, { immediate: true })
  onScopeDispose(() => {
    for (const use of photos.value.values()) dropPhoto(use, false)
  })

  const card = computed((): Card | null => {
    const frame = { id: ID, color: '#a9c6d0', picks: false, slot, detail: 2 }
    if (upNow.value) return { ...frame, ...lineUpScreen(race.value?.name ?? '', control.value?.state === 'starting' ? 'Starting' : 'Up now', view.value!, control.value?.nextRace ?? null, photos.value) }
    const told = over() && control.value?.state === 'finished' ? story.value?.races.find(other => other.race.id === view.value?.raceId) : null
    return told?.race.state === 'finished' && race.value?.end && told.podium.length ? { ...frame, ...raceScreen(told, 'Result') } : null
  })
  // Without a lap in another race there is no event record to beat.
  const eventBestMs = computed(() => {
    const laps = story.value?.races.filter(other => other.race.id !== view.value?.raceId).flatMap(other => other.view.fastest?.ms ?? []) ?? []
    return laps.length ? Math.min(...laps) : null
  })
  return { card, eventBestMs }
}
