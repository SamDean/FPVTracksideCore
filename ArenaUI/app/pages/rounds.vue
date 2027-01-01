<script setup lang="ts">
import { namesIn, raceCard, raceScreen, raceState, wordScreen } from '~/lib/arena-cards'
import type { FloorGroup } from '~/lib/arena-bars'
import { neighbours, placePanel, type Slot } from '~/lib/arena-layout'
import { type Card, POSES, type Show } from '~/lib/arena-show'
import { raceToWatch } from '~/lib/meeting'

const ROW = 6

const route = useRoute()
const router = useRouter()
const { connection, event, control, canControl, select } = useFeed()
const { busy, run } = useCommand()
const { story, problem, refresh } = useMeeting()
const arena = useArenaFits(() => 0)
const selectButton = useTemplateRef<{ $el: HTMLElement }>('selectButton')

const races = computed(() => story.value?.races ?? [])
const picked = computed(() => races.value.find(item => item.race.id === route.query.race) ?? raceToWatch(races.value))
const free = computed(() => ['none', 'ready', 'finished'].includes(control.value?.state ?? ''))

/** Looking at a race is not selecting it: that changes the race director's screen. */
function look(race: string): void {
  void router.replace({ query: { race } })
}

/** Enter in the search box: bring the race forward, and a second Enter selects it. */
async function lookAndOffer(race: string): Promise<void> {
  await router.replace({ query: { race } })
  await nextTick()
  selectButton.value?.$el.focus()
}

async function choose(): Promise<void> {
  const target = picked.value
  if (!target) return
  await run(() => select(target.race.id))
  await refresh()
}

useSteps((by) => {
  const next = races.value[races.value.findIndex(item => item === picked.value) + by]
  if (next) look(next.race.id)
})

const cards = computed<Card[]>(() => {
  const slot = (place: number, of: number): Slot => {
    const at = { x: 0, y: 0, z: 0, turn: 0, scale: 1 }
    placePanel(at, place, of)
    return at
  }
  const main = picked.value
  if (!story.value) return []
  if (!main) return [{ id: 'words', color: '#2a6475', picks: false, slot: slot(0, 1), detail: 2, ...wordScreen(event.value?.name ?? '', 'No races yet', 'Add rounds in FPVTrackside or the Seeder') }]
  const around = neighbours(races.value.indexOf(main), races.value.length, ROW)
  const winner = main.podium[0]?.pilot
  return [
    { id: main.race.id, color: winner?.color ?? '#a9c6d0', picks: false, slot: slot(0, 1), detail: 2, ...raceScreen(main) },
    ...around.map((index, i): Card => {
      const item = races.value[index]!
      return { id: item.race.id, color: item.race.isCurrent ? '#ff4d55' : item.podium[0]?.pilot.color ?? '#2a6475', slot: slot(i + 1, around.length + 1), detail: 1, ...raceCard(item) }
    }),
  ]
})

/** The whole event along the floor: a column for every race flown, in the winner's colour. */
const floor = computed<FloorGroup[]>(() => (story.value?.rounds ?? []).filter(round => round.races.length).map(({ name, races: flown }) => ({
  label: name,
  detail: `${flown.filter(item => item.race.state === 'finished').length} of ${flown.length} flown`,
  bars: flown.map(item => ({
    id: item.race.id,
    height: item === picked.value ? 1.15 : item.race.state === 'finished' ? 0.5 : 0,
    color: item.podium[0]?.pilot.color ?? (item === picked.value ? '#a9c6d0' : '#5c8b9a'),
  })),
})))

const show = computed<Show>(() => ({
  pose: POSES.run,
  text: story.value ? namesIn(story.value) : '',
  cards: cards.value,
  podium: [],
  laps: null,
  floor: floor.value,
  highlight: null,
  onPick: id => id !== 'words' && id !== picked.value?.race.id && look(id),
}))
useArena(() => arena.value ? { show: show.value } : null)
</script>

<template>
  <ArenaPage :arena="arena">
    <template #actions>
      <SignIn />
    </template>

    <template v-if="picked">
      <div class="beside-left">
        <h1>{{ picked.name }}</h1>
        <p class="text-toned">
          {{ picked.roundName }}
        </p>
        <p role="status" :class="picked.race.state === 'running' ? 'text-coral-400' : 'text-toned'">
          {{ raceState(picked) }}
        </p>
        <ul class="sr-only" aria-label="Line-up">
          <li v-for="pilot in picked.view.pilots" :key="pilot.id">
            {{ pilot.name }}, {{ pilot.channel.label }}<template v-if="picked.race.state === 'finished' && picked.flown">, {{ pilot.position }}, {{ pilot.gapText }}</template>
          </li>
        </ul>
        <div class="mt-[1.2em] flex flex-wrap gap-2">
          <UButton v-if="canControl && free && !picked.race.isCurrent" ref="selectButton" size="xl" :disabled="busy" @click="choose">
            Select race
          </UButton>
          <UButton v-if="picked.race.isCurrent" size="xl" to="/">
            Go to Live
          </UButton>
          <UButton v-if="picked.race.state === 'finished' && picked.flown" size="xl" color="neutral" variant="subtle" :to="`/results?race=${picked.race.id}`">
            Results
          </UButton>
        </div>
      </div>
      <div class="beside-right">
        <RacePicker :rounds="story!.rounds" :picked="picked.race.id" class="max-h-full" @pick="look" @accept="lookAndOffer" />
      </div>
    </template>
    <h1 v-else class="sr-only">
      {{ story ? 'No races yet' : 'Rounds' }}
    </h1>
    <p v-if="!story" role="status" class="arena-note">
      {{ connection === 'no-event' ? 'No event is open in FPVTrackside' : problem ?? 'Reading the event' }}
    </p>

    <template #plain>
      <p v-if="!story" role="status" class="py-6 text-xl">
        {{ connection === 'no-event' ? 'No event is open in FPVTrackside' : problem ?? 'Reading the event' }}
      </p>
      <p v-else-if="!picked" class="py-6 text-xl text-toned">
        No races yet. Add rounds in FPVTrackside or the Seeder.
      </p>
      <div v-else class="space-y-4">
        <div class="flex items-end justify-between gap-3">
          <div>
            <h1 class="text-4xl leading-tight font-semibold">
              {{ picked.name }}
            </h1>
            <p class="text-toned">
              {{ picked.roundName }}
            </p>
          </div>
          <p role="status" class="text-right text-xl" :class="picked.race.state === 'running' ? 'text-coral-400' : 'text-toned'">
            {{ raceState(picked) }}
          </p>
        </div>
        <ul class="space-y-1" aria-label="Line-up">
          <li
            v-for="pilot in picked.view.pilots" :key="pilot.id" class="grid grid-cols-[2.4rem_minmax(0,1fr)_auto] items-center gap-3 px-3 py-1.5 text-2xl font-semibold"
            :style="{ background: pilot.color, color: pilot.ink }"
          >
            <b>{{ picked.race.state === 'finished' && picked.flown && picked.view.mode !== 'practice' ? pilot.position : pilot.channel.label }}</b>
            <span class="truncate">{{ pilot.name }}</span>
            <span v-if="picked.race.state === 'finished' && picked.flown">{{ pilot.gapText === 'Leader' ? picked.podium[0]?.time : pilot.gapText }}</span>
          </li>
          <li v-if="!picked.view.pilots.length" class="text-xl text-toned">
            No pilots yet
          </li>
        </ul>
        <div class="flex flex-wrap gap-2">
          <UButton v-if="canControl && free && !picked.race.isCurrent" size="xl" :disabled="busy" @click="choose">
            Select race
          </UButton>
          <UButton v-if="picked.race.isCurrent" size="xl" to="/">
            Go to Live
          </UButton>
          <UButton v-if="picked.race.state === 'finished' && picked.flown" size="xl" color="neutral" variant="subtle" :to="`/results?race=${picked.race.id}`">
            Results
          </UButton>
        </div>
        <RacePicker :rounds="story.rounds" :picked="picked.race.id" class="h-[28rem]" @pick="look" @accept="look" />
      </div>
    </template>
  </ArenaPage>
</template>
