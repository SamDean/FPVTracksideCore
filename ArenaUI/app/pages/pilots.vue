<script setup lang="ts">
import { namesIn, pilotCard, pilotScreen, wordScreen } from '~/lib/arena-cards'
import type { FloorGroup } from '~/lib/arena-bars'
import { neighbours, placeOnWall, placePanel, type Slot, wallFor } from '~/lib/arena-layout'
import { type Card, POSES, type Show } from '~/lib/arena-show'
import { finishes, type PilotStory } from '~/lib/meeting'
import { columnHeight, formatLap } from '~/lib/race-state'

const ROW = 6
/** More columns than this get too thin to tell apart. The list beside the screen has every race. */
const FLOOR_LAPS = 40

const route = useRoute()
const router = useRouter()
const { connection, event, canControl } = useFeed()
const { story, problem, refresh } = useMeeting()
const arena = useArenaFits(() => 0)
const { photoOf } = usePilots()
const hasPhoto = (pilot: PilotStory): boolean => !!photoOf(pilot.id)
const search = ref('')
const attended = ref<string | null>(null)

const pilots = computed(() => story.value?.pilots ?? [])
const picked = computed(() => pilots.value.find(pilot => pilot.id === route.query.pilot) ?? null)
const found = computed(() => pilots.value.filter(pilot => `${pilot.name} ${pilot.channel?.label ?? ''}`.toLowerCase().includes(search.value.trim().toLowerCase())))

const back = useTemplateRef<{ $el: HTMLElement }>('back')

function open(pilot: string | null): void {
  void router[picked.value && pilot ? 'replace' : 'push']({ query: pilot ? { pilot } : {} })
}
// The wall and the big screen replace each other, so the keyboard's place has to be carried across.
watch(() => picked.value?.id, async (now, before) => {
  if (now && before) return
  attended.value = null
  const typing = document.activeElement instanceof HTMLInputElement
  await nextTick()
  if (now) back.value?.$el.focus({ preventScroll: true })
  else if (before && !typing) document.getElementById(`pilot-${before}`)?.focus({ preventScroll: true })
})
useSteps((by) => {
  const at = pilots.value.findIndex(pilot => pilot === picked.value)
  const next = pilots.value[at + by]
  if (at >= 0 && next) open(next.id)
})
function onEscape(event: KeyboardEvent): void {
  if (event.key === 'Escape' && picked.value) open(null)
}
onMounted(() => window.addEventListener('keydown', onEscape))
onBeforeUnmount(() => window.removeEventListener('keydown', onEscape))

const cards = computed<Card[]>(() => {
  const slot = (): Slot => ({ x: 0, y: 0, z: 0, turn: 0, scale: 1 })
  if (!story.value) return []
  if (!pilots.value.length) {
    const place = slot()
    placePanel(place, 0, 1)
    return [{ id: 'words', color: '#2a6475', picks: false, slot: place, detail: 2, ...wordScreen(event.value?.name ?? '', 'No pilots yet', canControl.value ? 'Add them with the button at the top' : 'They go up here once they are added') }]
  }
  const main = picked.value
  if (!main) {
    const wall = wallFor(found.value.length)
    return found.value.map((pilot, i) => {
      const place = slot()
      placeOnWall(place, i, found.value.length, wall)
      return { id: pilot.id, color: pilot.color, slot: place, detail: wall.scale > 0.9 ? 1 : 0.75, ...pilotCard(pilot, hasPhoto(pilot)) }
    })
  }
  const place = slot()
  placePanel(place, 0, 1)
  const around = neighbours(pilots.value.indexOf(main), pilots.value.length, ROW)
  return [
    { id: main.id, color: main.color, picks: false, slot: place, detail: 2, ...pilotScreen(main, story.value.runLaps, hasPhoto(main)) },
    ...around.map((index, i): Card => {
      const pilot = pilots.value[index]!
      const at = slot()
      placePanel(at, i + 1, around.length + 1)
      return { id: pilot.id, color: pilot.color, slot: at, detail: 1, ...pilotCard(pilot, hasPhoto(pilot)) }
    }),
  ]
})

/** Heights compare a pilot with their own best, the same way a race compares everyone with the fastest. */
function heightOf(pilot: PilotStory): (ms: number) => number {
  const all = pilot.flights.flatMap(({ state }) => state.laps.map(lap => lap.ms)).sort((a, b) => a - b)
  const typical = all[Math.floor(all.length / 2)]
  return ms => columnHeight(ms, all[0] ?? ms, typical)
}

const floor = computed<FloorGroup[]>(() => {
  const pilot = picked.value
  if (!pilot) return []
  const height = heightOf(pilot)
  const shown: FloorGroup[] = []
  let count = 0
  for (const { story: race, state, finish } of [...pilot.flights].reverse()) {
    if (!state.laps.length) continue
    count += state.laps.length
    if (shown.length && count > FLOOR_LAPS) break
    shown.unshift({
      label: race.name,
      detail: finish ?? undefined,
      bars: state.laps.map((lap) => {
        const best = lap.ms === pilot.bestMs
        return { id: race.race.id, height: height(lap.ms), color: best ? '#ffffff' : pilot.color, mark: best }
      }),
    })
  }
  return shown
})

const show = computed<Show>(() => ({
  pose: picked.value || !pilots.value.length ? POSES.run : POSES.wall,
  text: story.value ? namesIn(story.value) : '',
  cards: cards.value,
  podium: [],
  laps: null,
  floor: floor.value,
  highlight: attended.value,
  onPick(id) {
    if (id === 'words' || id === picked.value?.id) return
    if (pilots.value.some(pilot => pilot.id === id)) open(id)
    else void router.push(`/replay/${id}`)
  },
}))
useArena(() => arena.value ? { show: show.value } : null)

const facts = computed(() => {
  const pilot = picked.value
  if (!pilot) return null
  return {
    fullName: [pilot.pilot?.firstName, pilot.pilot?.lastName].filter(Boolean).join(' '),
    aircraft: pilot.pilot?.aircraft,
    catchPhrase: pilot.pilot?.catchPhrase,
    places: finishes(pilot.flights),
    flown: `${pilot.flights.length} ${pilot.flights.length === 1 ? 'race' : 'races'} flown`,
  }
})
const plainFlights = computed(() => {
  const pilot = picked.value
  if (!pilot) return []
  const height = heightOf(pilot)
  return [...pilot.flights].reverse().map(({ story: race, state, finish }) => ({
    race, finish, laps: state.laps.map(lap => ({ number: lap.number, height: height(lap.ms), fastest: lap.ms === pilot.bestMs, text: formatLap(lap.ms) })),
  }))
})
</script>

<template>
  <ArenaPage :arena="arena">
    <template #actions>
      <PilotTools v-if="story && !picked" :count="pilots.length" @changed="refresh" />
      <UButton v-if="picked" ref="back" size="xl" color="neutral" variant="subtle" @click="open(null)">
        All pilots
      </UButton>
      <label v-else-if="pilots.length" class="flex items-center gap-2 border border-night-600 bg-night-950 px-3 focus-within:outline-2 focus-within:outline-white">
        <UIcon name="i-lucide-search" class="size-5 shrink-0 text-muted" />
        <span class="sr-only">Find a pilot</span>
        <input v-model="search" type="search" placeholder="Find a pilot" class="w-44 bg-transparent py-1.5 text-xl outline-none placeholder:text-muted" @keydown.enter="found[0] && open(found[0].id)">
      </label>
    </template>

    <template v-if="picked && facts">
      <div class="beside-left">
        <h1 :style="{ fontSize: picked.name.length > 12 ? '2em' : undefined }">{{ picked.name }}</h1>
        <p v-if="facts.fullName">
          {{ facts.fullName }}
        </p>
        <p v-if="picked.channel" class="text-toned">
          {{ picked.channel.band }} {{ picked.channel.number }}, {{ picked.channel.frequency }} MHz
        </p>
        <p v-if="facts.aircraft">
          Flies {{ facts.aircraft }}
        </p>
        <p v-if="facts.catchPhrase" class="text-toned">
          “{{ facts.catchPhrase }}”
        </p>
        <p v-if="facts.places && hasPhoto(picked)">
          Finished <b>{{ facts.places }}</b>
        </p>
        <PicturePicker v-if="canControl" :pilot="picked.id" class="mt-[0.7em]" />
        <dl class="sr-only">
          <dt>Best lap</dt><dd>{{ formatLap(picked.bestMs) }}</dd>
          <dt>Best {{ story!.runLaps }} laps in a row</dt><dd>{{ formatLap(picked.runMs) }}</dd>
          <dt>Races flown</dt><dd>{{ picked.flights.length }}</dd>
          <dt>Finished</dt><dd>{{ facts.places }}</dd>
        </dl>
      </div>
      <div class="beside-right">
        <div class="max-h-full overflow-y-auto" role="region" aria-label="Races flown" tabindex="0">
          <FlightList :pilot="picked" />
          <p v-if="!picked.flights.length" class="bg-night-900/90 px-3 py-2">
            No races flown yet
          </p>
        </div>
      </div>
    </template>
    <div v-else class="sr-only">
      <h1>{{ story && !pilots.length ? 'No pilots yet' : 'Pilots' }}</h1>
      <ul>
        <li v-for="pilot in found" :key="pilot.id">
          <NuxtLink :id="`pilot-${pilot.id}`" :to="{ query: { pilot: pilot.id } }" @focus="attended = pilot.id" @blur="attended = null">
            {{ pilot.name }}, {{ pilot.channel?.label ?? 'no channel' }}, best lap {{ formatLap(pilot.bestMs) }}
          </NuxtLink>
        </li>
      </ul>
    </div>
    <p v-if="!story || (pilots.length && !picked && !found.length)" role="status" class="arena-note">
      {{ story ? 'No pilot matches' : connection === 'no-event' ? 'No event is open in FPVTrackside' : problem ?? 'Reading the event' }}
    </p>

    <template #plain>
      <p v-if="!story" role="status" class="py-6 text-xl">
        {{ connection === 'no-event' ? 'No event is open in FPVTrackside' : problem ?? 'Reading the event' }}
      </p>
      <div v-else-if="picked && facts" class="space-y-5">
        <div class="p-4" :style="{ background: picked.color, color: picked.ink }">
          <div class="flex items-start gap-3">
            <h1 class="min-w-0 flex-1 text-4xl leading-tight font-bold wrap-anywhere">
              {{ picked.name }}
            </h1>
            <b class="text-3xl">{{ picked.channel?.label }}</b>
            <PilotPhoto :pilot="picked.id" class="-mt-4 -mr-4 h-32 w-28" />
          </div>
          <p class="mt-3 text-xl font-semibold">
            Best lap
          </p>
          <p class="text-8xl leading-none font-bold">
            {{ formatLap(picked.bestMs) }}
          </p>
          <p v-if="story.runLaps > 1" class="mt-2 text-xl font-semibold">
            Best {{ story.runLaps }} laps <b class="text-3xl">{{ formatLap(picked.runMs) }}</b>
          </p>
          <p class="text-xl font-semibold">
            {{ facts.places ? `${facts.flown}: ${facts.places}` : facts.flown }}
          </p>
        </div>
        <div v-if="facts.fullName || facts.aircraft || facts.catchPhrase" class="space-y-1 text-xl">
          <p v-if="facts.fullName">
            {{ facts.fullName }}
          </p>
          <p v-if="facts.aircraft">
            Flies {{ facts.aircraft }}
          </p>
          <p v-if="facts.catchPhrase" class="text-toned">
            “{{ facts.catchPhrase }}”
          </p>
        </div>
        <PicturePicker v-if="canControl" :pilot="picked.id" />
        <ul class="space-y-5">
          <li v-for="{ race, finish, laps } in plainFlights" :key="race.race.id">
            <NuxtLink :to="`/replay/${race.race.id}`" class="mb-1 flex items-baseline gap-3 py-1 text-xl font-semibold">
              {{ race.name }} <span class="font-normal text-toned">{{ finish }}</span> <span class="ml-auto text-coral-400">Replay</span>
            </NuxtLink>
            <LapBars v-if="laps.length" :laps="laps" :color="picked.color" :ink="picked.ink" />
            <p v-else class="text-toned">
              No laps
            </p>
          </li>
        </ul>
      </div>
      <template v-else>
        <h1 class="mb-3 text-4xl font-semibold">
          Pilots
        </h1>
        <p v-if="!found.length" class="text-xl text-toned">
          {{ pilots.length ? 'No pilot matches' : canControl ? 'No pilots yet. Add them with the button at the top.' : 'No pilots yet' }}
        </p>
        <ul class="grid grid-cols-2 gap-2">
          <li v-for="pilot in found" :key="pilot.id">
            <NuxtLink :id="`pilot-${pilot.id}`" :to="{ query: { pilot: pilot.id } }" class="relative block h-full p-3" :style="{ background: pilot.color, color: pilot.ink }">
              <span class="flex items-baseline gap-2 text-xl font-bold"><span class="truncate">{{ pilot.name }}</span><span class="ml-auto font-semibold">{{ pilot.channel?.label }}</span></span>
              <span class="block text-base font-semibold">{{ pilot.bestMs === null ? 'No laps yet' : 'Best lap' }}</span>
              <span v-if="pilot.bestMs !== null" class="block text-5xl leading-none font-bold">{{ formatLap(pilot.bestMs) }}</span>
              <PilotPhoto v-if="formatLap(pilot.bestMs).length < 6" :pilot="pilot.id" class="absolute right-0 bottom-0 h-13 w-10" />
            </NuxtLink>
          </li>
        </ul>
      </template>
    </template>
  </ArenaPage>
</template>
