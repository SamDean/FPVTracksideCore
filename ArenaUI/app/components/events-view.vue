<script setup lang="ts">
import { eventDate, type EventListItem, type NewEvent } from '~/composables/use-events'
import { wordScreen } from '~/lib/arena-cards'
import { neighbours, placePanel, type Slot } from '~/lib/arena-layout'
import { type Card, POSES, type Show } from '~/lib/arena-show'

// Every event as a screen, newest first. What people see first when FPVTrackside opens.
const ROW = 6

const { isAdmin, racing, inTraining } = useFeed()
const stuck = computed(() => racing.value && !inTraining.value)
const { busy, run } = useCommand()
const { data, error, refresh, open, create } = useEvents()
const arena = useArenaFits(() => 0)
const search = ref('')
const chosen = ref<string | null>(null)

const events = computed(() => data.value ?? [])
const shown = computed(() => events.value.filter(event => `${event.name} ${eventDate(event)}`.toLowerCase().includes(search.value.trim().toLowerCase())))
const picked = computed(() => shown.value.find(event => event.id === chosen.value) ?? shown.value.find(event => event.open) ?? shown.value[0])
const words = computed(() => data.value ? events.value.length ? 'Nothing matches' : 'No events yet' : error.value ?? 'Reading the events')

const start = (event: EventListItem, next = '/'): Promise<void> => run(async () => {
  await open(event)
  await navigateTo(next)
})

/** The form closes once the event exists, so a failure to open it can't lead to making it twice. */
async function make(event: NewEvent): Promise<void> {
  const made = await create(event)
  search.value = ''
  chosen.value = made.id
  await refresh()
  void start(made, '/settings/channels')
}

useSteps((by) => {
  const next = shown.value[shown.value.findIndex(event => event === picked.value) + by]
  if (next) chosen.value = next.id
})

const cards = computed<Card[]>(() => {
  const slot = (place: number, of: number): Slot => {
    const at = { x: 0, y: 0, z: 0, turn: 0, scale: 1 }
    placePanel(at, place, of)
    return at
  }
  const main = picked.value
  if (!main) return [{ id: 'words', color: '#2a6475', picks: false, slot: slot(0, 1), detail: 2, ...wordScreen('FPVTrackside', words.value, '') }]
  const around = neighbours(shown.value.indexOf(main), shown.value.length, ROW)
  const card = (event: EventListItem, place: number): Card => ({
    id: event.id,
    color: event.open ? '#ff4d55' : place ? '#2a6475' : '#a9c6d0',
    picks: place > 0,
    slot: slot(place, around.length + 1),
    detail: place ? 1 : 2,
    ...wordScreen(eventDate(event), event.name, event.open ? 'Open now' : ''),
  })
  return [card(main, 0), ...around.map((index, i) => card(shown.value[index]!, i + 1))]
})
const show = computed<Show>(() => ({
  pose: POSES.run,
  text: shown.value.map(event => event.name).join(''),
  cards: cards.value,
  podium: [],
  laps: null,
  floor: [],
  highlight: null,
  onPick: (id) => {
    if (id !== 'words') chosen.value = id
  },
}))
useArena(() => arena.value ? { show: show.value } : null)
</script>

<template>
  <ArenaPage :arena="arena">
    <div class="beside-left">
      <EventChoice :event="picked" :words="words" :busy="busy" @open="start">
        <NewEvent v-if="isAdmin && !stuck" :create="make" />
      </EventChoice>
    </div>
    <div class="beside-right">
      <EventList v-model="search" :events="shown" :picked="picked?.id" @pick="chosen = $event" />
    </div>

    <template #plain>
      <div class="space-y-5">
        <EventChoice :event="picked" :words="words" :busy="busy" @open="start">
          <NewEvent v-if="isAdmin && !stuck" :create="make" />
        </EventChoice>
        <EventList v-model="search" :events="shown" :picked="picked?.id" @pick="chosen = $event" />
      </div>
    </template>
  </ArenaPage>
</template>
