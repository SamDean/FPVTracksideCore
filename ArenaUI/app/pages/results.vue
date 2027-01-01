<script setup lang="ts">
import { BEST_LABELS, bestCard, type Drawing, namesIn, wordScreen } from '~/lib/arena-cards'
import type { Card, Show } from '~/lib/arena-show'
import { POSES } from '~/lib/arena-show'
import type { FloorGroup } from '~/lib/arena-bars'
import { MAX_TILES, placeOnWall, placePanel, type Slot, wallFor } from '~/lib/arena-layout'
import { type Best, latestFlown, rankBy } from '~/lib/meeting'
import { formatLap } from '~/lib/race-state'

const VIEWS = { podium: 'Podium', laps: 'Lap times', best: 'Best laps' }
type View = keyof typeof VIEWS

const route = useRoute()
const router = useRouter()
const { connection, event } = useFeed()
const { story, problem, refresh } = useMeeting()
const { photoOf } = usePilots()
const arena = useArenaFits(() => 0)

const view = computed<View>(() => route.query.view === 'laps' || route.query.view === 'best' ? route.query.view : 'podium')
const by = ref<Best>('bestMs')
const attended = ref<string | null>(null)

const flown = computed(() => (story.value?.rounds ?? []).map(round => ({ ...round, races: round.races.filter(item => item.race.state === 'finished') })).filter(round => round.races.length))
const inOrder = computed(() => flown.value.flatMap(round => round.races))
const picked = computed(() => inOrder.value.find(item => item.race.id === route.query.race) ?? latestFlown(inOrder.value) ?? inOrder.value.at(-1) ?? null)
const ranked = computed(() => story.value ? rankBy(story.value.pilots, by.value) : [])
const anyBest = computed(() => ranked.value.some(({ pilot }) => pilot.bestMs !== null || pilot.holeshotMs !== null))
const labels = computed(() => BEST_LABELS(story.value?.runLaps ?? 1))
const sorts = computed(() => (Object.keys(labels.value) as Best[]).filter(best => best !== 'runMs' || (story.value?.runLaps ?? 1) > 1))

function pick(race: string): void {
  void router.replace({ query: { ...route.query, race } })
}
useSteps((by) => {
  if (view.value === 'best') return
  const next = inOrder.value[inOrder.value.findIndex(item => item === picked.value) + by]
  if (next) pick(next.race.id)
})

/** What the big screen says when there is no podium to show. */
const words = computed<Drawing | null>(() => {
  if (!story.value) return null
  if (view.value === 'best') return anyBest.value ? null : wordScreen(event.value?.name ?? '', 'No times yet', 'Every pilot\'s best laps go up here')
  const race = picked.value
  if (!race) return wordScreen(event.value?.name ?? '', 'No results yet', 'The first finished race goes up here')
  if (race.podium.length || view.value === 'laps') return null
  const { fastest } = race.view
  if (race.view.mode === 'practice' && fastest) return wordScreen('Fastest lap', formatLap(fastest.ms), fastest.name, true)
  return wordScreen(race.name, race.flown ? 'No finishers' : 'No laps', race.flown ? 'Nobody finished this race' : 'Nobody finished a lap in this race')
})

const cards = computed<Card[]>(() => {
  const slot = (): Slot => ({ x: 0, y: 0, z: 0, turn: 0, scale: 1 })
  if (words.value) {
    const place = slot()
    placePanel(place, 0, 1)
    return [{ id: 'words', color: '#2a6475', picks: false, slot: place, detail: 2, ...words.value }]
  }
  if (view.value !== 'best' || !story.value) return []
  const { runLaps } = story.value
  const wall = wallFor(ranked.value.length)
  return ranked.value.map((entry, i) => {
    const place = slot()
    placeOnWall(place, i, ranked.value.length, wall)
    return { id: entry.pilot.id, color: entry.pilot.color, slot: place, detail: wall.scale > 0.9 ? 1 : 0.75, ...bestCard(entry, by.value, runLaps, wall.scale < 0.75) }
  })
})

/** The groups a live race uses show the latest six laps. A longer race needs every lap here, so its columns are packed closer. */
const longRace = computed<FloorGroup[] | null>(() => {
  const pilots = picked.value?.view.pilots ?? []
  if (!pilots.some(pilot => pilot.laps.length > MAX_TILES)) return null
  return pilots.map(pilot => ({
    label: `${pilot.position}  ${pilot.name}`,
    bars: pilot.laps.map(lap => ({ id: pilot.id, height: lap.height, color: lap.fastest ? '#ffffff' : pilot.color, mark: lap.fastest })),
  }))
})

const show = computed<Show>(() => {
  const race = view.value === 'best' ? null : picked.value
  const podium = view.value === 'podium' ? race?.podium ?? [] : []
  return {
    pose: view.value === 'best' && !words.value ? POSES.wall : view.value === 'laps' ? POSES.laps : podium.length ? POSES.podium : POSES.run,
    text: story.value ? namesIn(story.value) : '',
    cards: cards.value,
    podium: podium.map(({ pilot, position, time, detail }) => ({ id: `${race!.race.id}${pilot.id}`, photo: photoOf(pilot.id), position, name: pilot.name, color: pilot.color, ink: pilot.ink, time, detail })),
    laps: race?.flown && !longRace.value ? race.view : null,
    floor: (race && longRace.value) ?? [],
    highlight: attended.value,
    onPick: id => void (id !== 'words' && router.push({ path: '/pilots', query: { pilot: id } })),
  }
})
useArena(() => arena.value ? { show: show.value } : null)

const plainRows = computed(() => (picked.value?.view.pilots ?? []).map(pilot => ({
  pilot, laps: pilot.laps.map(lap => ({ number: lap.number, height: lap.height, fastest: lap.fastest, text: formatLap(lap.ms) })),
})))
</script>

<template>
  <ArenaPage :arena="arena">
    <template #actions>
      <nav aria-label="Results" class="flex gap-1">
        <UButton
          v-for="(label, key) in VIEWS" :key="key" size="xl" color="neutral" :variant="view === key ? 'solid' : 'subtle'" :aria-current="view === key ? 'page' : undefined"
          :to="{ query: { ...route.query, view: key === 'podium' ? undefined : key } }" replace
        >
          {{ label }}
        </UButton>
      </nav>
      <VideoChapters :races="inOrder" />
      <DownloadResults v-if="story" :finished="!!inOrder.length" />
    </template>

    <div v-if="view !== 'best' && picked" class="beside-left" :class="{ 'above-table': view === 'laps' }">
      <h1>{{ picked.name }}</h1>
      <p class="text-toned">
        {{ picked.roundName }}
      </p>
      <p v-if="picked.view.fastest" class="text-toned">
        Fastest lap <b class="text-white"><span aria-hidden="true">◆ </span>{{ formatLap(picked.view.fastest.ms) }}</b> {{ picked.view.fastest.name }}
      </p>
      <div class="replay mt-[1.2em] flex w-fit gap-2">
        <UButton v-if="picked.flown" size="xl" color="primary" :to="`/replay/${picked.race.id}`">
          Watch the replay
        </UButton>
        <FixLapsButton :race="picked.race" @saved="refresh" />
      </div>
      <ol class="sr-only" aria-label="Podium">
        <li v-for="place in picked.podium" :key="place.pilot.id">
          {{ place.position }}: {{ place.pilot.name }}, {{ place.time }}, {{ place.detail }}
        </li>
      </ol>
      <p v-if="!picked.podium.length" class="sr-only">
        {{ picked.outcome }}
      </p>
    </div>
    <div v-if="view === 'laps' && picked" class="table">
      <LapTable :story="picked" class="max-h-full" />
    </div>
    <div v-if="view !== 'best' && picked" class="beside-right" :class="{ 'above-third': view === 'podium' && picked.podium.length > 2, 'above-tie': view === 'podium' && (picked.podium[2]?.position ?? 3) < 3 }">
      <RacePicker :rounds="flown" :picked="picked.race.id" class="max-h-full" @pick="pick" @accept="pick" />
    </div>
    <div v-if="view === 'best' && anyBest" class="sorts">
      <h1 class="sr-only">
        Best laps of the event
      </h1>
      <UButton v-for="best in sorts" :key="best" size="xl" color="neutral" :variant="by === best ? 'solid' : 'subtle'" :aria-pressed="by === best" @click="by = best">
        {{ labels[best] }}
      </UButton>
      <div class="sr-only">
        <BestTable :ranked="ranked" :by="by" :run-laps="story!.runLaps" @attend="id => attended = id" />
      </div>
    </div>
    <p v-if="!story" role="status" class="arena-note">
      {{ connection === 'no-event' ? 'No event is open in FPVTrackside' : problem ?? 'Reading the event' }}
    </p>

    <template #plain>
      <p v-if="!story" role="status" class="py-6 text-xl">
        {{ connection === 'no-event' ? 'No event is open in FPVTrackside' : problem ?? 'Reading the event' }}
      </p>
      <template v-else-if="view === 'best'">
        <h1 class="mb-3 text-4xl font-semibold">
          Best laps
        </h1>
        <template v-if="anyBest">
          <div role="group" aria-label="Rank by" class="mb-3 flex flex-wrap gap-1">
            <UButton v-for="best in sorts" :key="best" size="lg" color="neutral" :variant="by === best ? 'solid' : 'subtle'" :aria-pressed="by === best" @click="by = best">
              {{ labels[best] }}
            </UButton>
          </div>
          <div class="mb-4 bg-white p-4 text-night-950">
            <p class="text-xl font-semibold">
              {{ labels[by] }} <span aria-hidden="true">◆</span>
            </p>
            <p class="text-7xl leading-none font-bold">
              {{ formatLap(ranked[0]!.pilot[by]) }}
            </p>
            <p class="mt-1 text-2xl font-semibold">
              {{ ranked[0]!.pilot.name }}
            </p>
          </div>
          <div class="overflow-x-auto">
            <BestTable :ranked="ranked" :by="by" :run-laps="story.runLaps" />
          </div>
        </template>
        <p v-else class="text-xl text-toned">
          No times yet. Every pilot's best laps go up here.
        </p>
      </template>
      <p v-else-if="!picked" class="py-6 text-xl text-toned">
        No results yet. The first finished race goes up here.
      </p>
      <div v-else class="space-y-5">
        <div>
          <h1 class="text-4xl leading-tight font-semibold">
            {{ picked.name }}
          </h1>
          <p class="text-toned">
            {{ picked.roundName }}
          </p>
        </div>
        <ol v-if="view === 'podium' && picked.podium.length" class="podium" :style="{ '--steps': picked.podium.length }">
          <li
            v-for="(place, i) in picked.podium" :key="place.pilot.id" class="step" :class="`at-${Math.min(3, place.position)}`"
            :style="{ background: `linear-gradient(${place.pilot.color} 86%, color-mix(in srgb, ${place.pilot.color} 45%, #05161c))`, color: place.pilot.ink, order: [2, 1, 3, 4][i] }"
          >
            <b>{{ place.position }}</b>
            <PilotPhoto :pilot="place.pilot.id" class="absolute top-0 right-0 h-16 w-12" />
            <span class="name">{{ place.pilot.name }}</span>
            <span class="time">{{ place.time }}</span>
          </li>
        </ol>
        <p v-else-if="view === 'podium'" class="bg-night-900 p-4 text-2xl font-semibold">
          {{ picked.view.mode === 'practice' && picked.view.fastest ? `Fastest lap ${formatLap(picked.view.fastest.ms)}, ${picked.view.fastest.name}` : picked.outcome }}
        </p>
        <LapTable v-if="view === 'laps'" :story="picked" />
        <ul v-else-if="picked.flown" class="space-y-4">
          <li v-for="{ pilot, laps } in plainRows" :key="pilot.id">
            <p class="mb-1 flex items-baseline gap-2 text-xl font-semibold">
              <b class="w-7 text-center" :style="{ background: pilot.color, color: pilot.ink }">{{ pilot.position }}</b>
              <span class="truncate">{{ pilot.name }}</span>
              <span class="ml-auto text-toned">{{ pilot.gapText }}</span>
            </p>
            <LapBars :laps="laps" :color="pilot.color" :ink="pilot.ink" />
          </li>
        </ul>
        <div class="flex flex-wrap gap-2">
          <UButton v-if="picked.flown" size="xl" :to="`/replay/${picked.race.id}`">
            Watch the replay
          </UButton>
          <FixLapsButton :race="picked.race" @saved="refresh" />
        </div>
        <RacePicker :rounds="flown" :picked="picked.race.id" class="h-96" @pick="pick" @accept="pick" />
      </div>
    </template>
  </ArenaPage>
</template>

<style scoped>
main > .above-table {
  top: 10.5cqh;
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0 1.4em;
  width: calc(100cqw - 490 * var(--u));
}

.above-table h1 {
  font-size: 2.2em;
}

.above-table .replay {
  margin: 0 0 0 auto !important;
}

.table {
  position: absolute;
  left: calc(32 * var(--u));
  top: 18cqh;
  width: calc(100cqw - 490 * var(--u));
  height: 52cqh;
}

/* The right-hand block stands below the list, and higher when it shares a place. */
.beside-right.above-third {
  height: 34cqh;
}

.beside-right.above-tie {
  height: 18cqh;
}

.above-table ~ .beside-right {
  width: calc(400 * var(--u));
}

.sorts {
  position: absolute;
  left: calc(32 * var(--u));
  top: 9cqh;
  display: flex;
  gap: 0.25rem;
}

.podium {
  display: grid;
  grid-template-columns: repeat(var(--steps), minmax(0, 1fr));
  gap: 4px;
  align-items: end;
}

.step {
  position: relative;
  display: grid;
  align-content: start;
  padding: 0.6rem;
}

.at-1 {
  height: 17rem;
}

.at-2 {
  height: 13.5rem;
}

.at-3 {
  height: 11rem;
}

.step b {
  font-size: 5rem;
  line-height: 0.95;
}

.step .name {
  overflow: hidden;
  font-size: 1.35rem;
  font-weight: 700;
  text-overflow: ellipsis;
}

.step .time {
  font-size: 1.35rem;
  font-weight: 600;
}
</style>
