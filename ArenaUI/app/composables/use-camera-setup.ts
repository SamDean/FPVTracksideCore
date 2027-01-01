import type { ComputedRef } from 'vue'
import type { Channel } from '~/lib/api-types'
import { type CameraValues, type ChannelChoice, cameraNames, isPilot, jobName, NOBODY, type Part, type Place, placesOf, valueOf } from '~/lib/cameras'
import type { ListItem } from '~/lib/settings'
import { colorsByChannel, inkOn } from '~/lib/race-state'

export interface EventChannel { channel: Channel, value: string, label: string, color: string, ink: string }

/** Filled once a camera has been asked what it can do. The same for every camera. */
const channelChoices = shallowRef<ChannelChoice[]>([])

/** The saved cameras, and which of the event's channels they show. */
export function useCameraSetup(): {
  items: ComputedRef<ListItem[]>
  names: ComputedRef<string[]>
  channels: ComputedRef<EventChannel[]>
  places: ComputedRef<Map<string, Place[]>>
  channelChoices: typeof channelChoices
  valuesOf: (item: ListItem) => CameraValues
  labelOf: (part: Part) => { text: string, color: string, ink: string }
} {
  const { event, channelColors } = useFeed()
  const { data } = useSettings()
  const items = computed(() => data.cameras?.items ?? [])
  const channels = computed(() => {
    const list = event.value?.channels ?? []
    const colors = colorsByChannel(list, channelColors.value)
    return list.map((channel) => {
      const color = colors.get(channel.id)!
      const twins = list.filter(other => other.label === channel.label).length > 1
      return { channel, value: valueOf(channel, channelChoices.value), label: twins ? `${channel.band} ${channel.label}` : channel.label, color, ink: inkOn(color) }
    })
  })
  return {
    items,
    channels,
    channelChoices,
    names: computed(() => cameraNames(items.value.map(item => item.title))),
    places: computed(() => placesOf(items.value)),
    valuesOf: item => item.values as CameraValues,
    labelOf(part: Part) {
      if (!isPilot(part)) return { text: part.overlayText || jobName(part.sourceType), color: '#ffffff', ink: '#05161c' }
      const known = channels.value.find(({ value }) => value === part.channel)
      if (known) return { text: known.label, color: known.color, ink: known.ink }
      // Left over from another event's channels.
      return { text: part.channel && part.channel !== NOBODY ? `${part.channel}, not in this event` : 'Nobody', color: '#2a6475', ink: '#ffffff' }
    },
  }
}
