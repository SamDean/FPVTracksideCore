<script setup lang="ts">
import { namesIn, raceCard, raceScreen, raceState, wordScreen } from '~/lib/arena-cards'
import type { FloorGroup } from '~/lib/arena-bars'
import { neighbours, placePanel, type Slot } from '~/lib/arena-layout'
import { type Card, POSES, type Show } from '~/lib/arena-show'
import type { RoundMade } from '~/lib/api-types'
import { raceToWatch } from '~/lib/meeting'
import { isOver, pilotsIn, racers, type RoundTool } from '~/lib/rounds'

const ROW = 6

const route = useRoute()
const router = useRouter()
const { connection, event, control, canControl, select } = useFeed()
const { busy, run } = useCommand()
const { story, problem, refresh } = useMeeting()
const arena = useArenaFits(() => 0)
const selectButton = useTemplateRef<{ $el: HTMLElement }>('selectButton')

const races = computed(() => story.value?.races ?? [])
const rounds = computed(() => story.value?.rounds ?? [])
/** A round that was asked for, such as one without races. */
const askedRound = computed(() => rounds.value.find(({ round }) => round.id === route.query.round) ?? null)
const picked = computed(() => askedRound.value ? askedRound.value.races[0] ?? null : races.value.find(item => item.race.id === route.query.race) ?? raceToWatch(races.value))
const pickedRound = computed(() => askedRound.value ?? rounds.value.find(round => round.races.some(race => race === picked.value)) ?? null)

const tool = ref<RoundTool | null>(null)
const entrants = computed(() => racers(story.value?.pilots.flatMap(({ pilot }) => pilot ?? []) ?? []))
const missing = computed(() => {
  const inIt = pickedRound.value && pilotsIn(pickedRound.value)
  return inIt ? entrants.value.filter(({ id }) => !inIt.has(id)).length : 0
})
/** Names without a seat in the round that was just made. */
const leftOut = ref<string[]>([])
async function made(round: RoundMade): Promise<void> {
  leftOut.value = round.leftOut
  await refresh()
  await router.replace({ query: { round: round.id } })
}
async function saved(race: string | null): Promise<void> {
  await refresh()
  await router.replace({ query: race ? { race } : {} })
}
const free = computed(() => ['none', 'ready', 'finished'].includes(control.value?.state ?? ''))

/** Looking at a race is not selecting it: that changes the race director's screen. */
function look(race: string): void {
  void router.replace({ query: { race } })
}

function lookAtRound(round: string): void {
  void router.replace({ query: { round } })
}
/** What is picked can follow the race being flown, so it goes in the address before anything is done to it. */
async function use(wanted: RoundTool): Promise<void> {
  const round = pickedRound.value ?? rounds.value[0]
  const query = picked.value ? { race: picked.value.race.id } : round && { round: round.round.id }
  if (query && wanted !== 'new' && wanted !== 'pilot') await router.replace({ query })
  tool.value = wanted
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
  if (!main) return [{ id: 'words', color: '#2a6475', picks: false, slot: slot(0, 1), detail: 2, ...wordScreen(pickedRound.value?.name ?? event.value?.name ?? '', 'No races yet', !canControl.value ? '' : entrants.value.length ? 'Start with a new round' : 'Add the pilots first') }]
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
      <UButton v-if="canControl && story && entrants.length" size="xl" :color="races.length ? 'neutral' : 'primary'" :variant="races.length ? 'subtle' : 'solid'" @click="tool = 'new'">
        New round
      </UButton>
      <RoundDialogs v-if="story" v-model="tool" :story="story" :round="pickedRound" :race="picked" @made="made" @saved="saved" />
    </template>

    <template v-if="picked">
      <div class="beside-left">
        <h1>{{ picked.name }}</h1>
        <p class="text-toned">
          {{ picked.roundName }}<b v-if="pickedRound && isOver(pickedRound, rounds)" class="text-white"> · {{ pickedRound.round.stage }} finished</b>
        </p>
        <p role="status" :class="picked.race.state === 'running' ? 'text-coral-400' : 'text-toned'">
          {{ raceState(picked) }}
        </p>
        <ul class="sr-only" aria-label="Line-up">
          <li v-for="pilot in picked.view.pilots" :key="pilot.id">
            {{ pilot.name }}, {{ pilot.channel.label }}<template v-if="picked.race.state === 'finished' && (picked.flown || picked.byHand)">, {{ pilot.position }}, {{ pilot.gapText }}</template>
          </li>
        </ul>
        <div class="mt-[1.2em] flex flex-wrap gap-2">
          <UButton v-if="canControl && free && !picked.race.isCurrent" ref="selectButton" size="xl" :disabled="busy" @click="choose">
            Select race
          </UButton>
          <UButton v-if="picked.race.isCurrent" size="xl" to="/">
            Go to Live
          </UButton>
          <UButton v-if="picked.race.state === 'finished' && (picked.flown || picked.byHand)" size="xl" color="neutral" variant="subtle" :to="`/results?race=${picked.race.id}`">
            Results
          </UButton>
        </div>
        <RoundActions v-if="pickedRound" :round="pickedRound" :race="picked" :missing="missing" class="mt-2" @use="use" />
      </div>
      <div class="beside-right">
        <LeftOut v-model="leftOut" class="mb-2 shrink-0" />
        <RacePicker :rounds="story!.rounds" :picked="picked.race.id" @pick="look" @accept="lookAndOffer" @round="lookAtRound" />
      </div>
    </template>
    <template v-else-if="story">
      <div class="beside-left">
        <h1>{{ pickedRound?.name ?? 'Rounds' }}</h1>
        <p class="text-toned">
          No races yet
        </p>
        <FirstRound :round="pickedRound ?? rounds[0] ?? null" :asked="!!pickedRound" :missing="missing" :pilots="entrants.length" class="mt-[1.2em]" @use="use" />
      </div>
      <div v-if="rounds.length > 1" class="beside-right">
        <RacePicker :rounds="rounds" :picked="null" :picked-round="pickedRound?.round.id" class="max-h-full" @pick="look" @accept="lookAndOffer" @round="lookAtRound" />
      </div>
    </template>
    <h1 v-else class="sr-only">
      Rounds
    </h1>
    <p v-if="!story" role="status" class="arena-note">
      {{ connection === 'no-event' ? 'No event is open in FPVTrackside' : problem ?? 'Reading the event' }}
    </p>

    <template #plain>
      <p v-if="!story" role="status" class="py-6 text-xl">
        {{ connection === 'no-event' ? 'No event is open in FPVTrackside' : problem ?? 'Reading the event' }}
      </p>
      <div v-else-if="!picked" class="space-y-4">
        <h1 class="text-4xl font-semibold">
          {{ pickedRound?.name ?? 'Rounds' }}
        </h1>
        <p class="text-xl text-toned">
          No races yet
        </p>
        <FirstRound :round="pickedRound ?? rounds[0] ?? null" :asked="!!pickedRound" :missing="missing" :pilots="entrants.length" @use="use" />
        <RacePicker v-if="rounds.length > 1" :rounds="rounds" :picked="null" :picked-round="pickedRound?.round.id" class="h-[28rem]" @pick="look" @accept="look" @round="lookAtRound" />
      </div>
      <div v-else class="space-y-4">
        <div class="flex items-end justify-between gap-3">
          <div>
            <h1 class="text-4xl leading-tight font-semibold">
              {{ picked.name }}
            </h1>
            <p class="text-toned">
              {{ picked.roundName }}<b v-if="pickedRound && isOver(pickedRound, rounds)" class="text-white"> · {{ pickedRound.round.stage }} finished</b>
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
            <b>{{ picked.race.state === 'finished' && (picked.flown || picked.byHand) && picked.view.mode !== 'practice' ? pilot.position : pilot.channel.label }}</b>
            <span class="truncate">{{ pilot.name }}</span>
            <span v-if="picked.race.state === 'finished' && (picked.flown || picked.byHand)">{{ pilot.gapText === 'Leader' ? picked.podium[0]?.time : pilot.gapText }}</span>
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
          <UButton v-if="picked.race.state === 'finished' && (picked.flown || picked.byHand)" size="xl" color="neutral" variant="subtle" :to="`/results?race=${picked.race.id}`">
            Results
          </UButton>
        </div>
        <RoundActions v-if="pickedRound" :round="pickedRound" :race="picked" :missing="missing" @use="use" />
        <LeftOut v-model="leftOut" />
        <RacePicker :rounds="story.rounds" :picked="picked.race.id" class="h-[28rem]" @pick="look" @accept="look" @round="lookAtRound" />
      </div>
    </template>
  </ArenaPage>
</template>
