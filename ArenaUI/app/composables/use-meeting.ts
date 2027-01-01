import type { ComputedRef, Ref } from 'vue'
import type { Meeting } from '~/lib/api-types'
import { buildEventStory, type EventStory } from '~/lib/meeting'

const EVERY_MS = 20000
/** Results can settle a moment after a race ends. */
const SETTLE_MS = 2500

/** The last read, kept between pages so moving from one to the next never empties the arena. */
const meeting = shallowRef<Meeting | null>(null)

/**
 * The whole event for the pages that look back or ahead. Read on arrival, when the race changes, and now and then.
 * Live keeps `quiet`: it is a lot to read, and FPVTrackside has better things to do from the countdown to the finish.
 */
export function useMeeting(quiet = false): { story: ComputedRef<EventStory | null>, problem: Ref<string | null>, refresh: () => Promise<void> } {
  const { connection, info, control, channelColors } = useFeed()
  const { data, error, refresh } = useResource<Meeting>('meeting', quiet ? 3600000 : EVERY_MS)
  let settle: ReturnType<typeof setTimeout> | undefined

  watch(data, next => meeting.value = next ?? meeting.value)
  watch(() => `${control.value?.currentRace?.id} ${control.value?.state} ${control.value?.currentRace?.end}`, () => {
    clearTimeout(settle)
    if (quiet && ['starting', 'running'].includes(control.value?.state ?? '')) return
    void refresh()
    settle = setTimeout(refresh, SETTLE_MS)
  })
  onScopeDispose(() => clearTimeout(settle))

  const story = computed(() => {
    const read = meeting.value
    const open = connection.value !== 'no-event' && (!info.value?.eventId || info.value.eventId === read?.event.id)
    return read && open ? buildEventStory(read, channelColors.value) : null
  })
  return { story, problem: error, refresh }
}
