<script setup lang="ts">
import type { RaceSummary } from '~/lib/api-types'
import { trainingCard, trainingScreen, wordScreen } from '~/lib/arena-cards'
import type { FloorGroup } from '~/lib/arena-bars'
import { neighbours, placePanel, type Slot } from '~/lib/arena-layout'
import { type Card, POSES, type Show } from '~/lib/arena-show'
import { formatLap } from '~/lib/race-state'
import { columnHeights, formatPacks, formatScale, gapBeside, type TrainingPilot } from '~/lib/training'

const ROW = 6
/** More pairs of columns than this get too thin to read across the pits. */
const FLOOR_PILOTS = 9
const FLOOR_PACKS = 24
const REAL = '#a9c6d0'

const route = useRoute()
const router = useRouter()
const { connection, event } = useFeed()
const arena = useArenaFits(() => 0)
const { mine, setMine } = useMyPilot()
const { photoOf } = usePilots()
const hasPhoto = (pilot: TrainingPilot): boolean => !!photoOf(pilot.id)

const asked = computed(() => typeof route.query.date === 'string' ? route.query.date : null)
const { day, selected, problem, refresh } = useTraining(() => asked.value)
const races = useResource<RaceSummary[]>('races', 30000)

const pilots = computed(() => day.value?.pilots ?? [])
const anyLaps = computed(() => pilots.value.some(pilot => pilot.position !== null))
const me = computed(() => pilots.value.find(pilot => pilot.id === mine.value) ?? null)
/** A phone belongs to one pilot and opens on them. The arena is for everyone and opens on the leader. */
const index = computed(() => pilots.value.findIndex(pilot => pilot.id === (route.query.pilot ?? (arena.value ? null : mine.value))))
const picked = computed(() => pilots.value[index.value] ?? null)

const days = computed(() => {
  const flown = (races.data.value ?? []).filter(race => race.eventType === 'Training').flatMap(race => [race.start, race.end]).flatMap(time => time ? [time.slice(0, 10)] : [])
  return [...new Set([...flown, ...[asked.value, day.value?.date].filter(date => date !== null && date !== undefined)])].sort().reverse()
})
function dayName(date: string): string {
  const at = new Date(`${date}T12:00:00`)
  return Number.isNaN(at.getTime()) ? date : at.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
}
function chooseDay(change: Event): void {
  const date = (change.target as HTMLSelectElement).value
  void router.replace({ query: { ...route.query, date } })
}

function open(pilot: string | null): void {
  void router.replace({ query: { ...route.query, pilot: pilot ?? undefined } })
}
function pick(pilot: string): void {
  if (arena.value) return open(pilot === picked.value?.id ? null : pilot)
  if (me.value) open(pilot)
  else {
    setMine(pilot)
    open(null)
  }
  window.scrollTo({ top: 0 })
}
function changePilot(): void {
  setMine(null)
  open(null)
}
useSteps((by) => {
  const next = pilots.value[index.value + by]
  if (index.value >= 0 && next) open(next.id)
})
function onEscape(event: KeyboardEvent): void {
  if (event.key === 'Escape' && arena.value && picked.value && !(event.target instanceof HTMLInputElement)) open(null)
}
onMounted(() => window.addEventListener('keydown', onEscape))
onBeforeUnmount(() => window.removeEventListener('keydown', onEscape))

const cards = computed<Card[]>(() => {
  const slot = (place: number, of: number): Slot => {
    const at = { x: 0, y: 0, z: 0, turn: 0, scale: 1 }
    placePanel(at, place, of)
    return at
  }
  if (!day.value) return []
  const words = (main: string, detail: string): Card => ({ id: 'words', color: '#2a6475', picks: false, slot: slot(0, 1), detail: 2, ...wordScreen(event.value?.name ?? '', main, detail) })
  if (!pilots.value.length) return [words('No pilots yet', 'Add them in FPVTrackside')]
  if (!anyLaps.value && !picked.value) return [words(asked.value ? 'No laps on this day' : 'No training laps yet', 'Laps from training rounds go up here')]
  const main = Math.max(0, index.value)
  const around = neighbours(main, pilots.value.length, ROW)
  return [
    { id: pilots.value[main]!.id, color: pilots.value[main]!.color, picks: false, slot: slot(0, 1), detail: 2, ...trainingScreen(pilots.value, main, hasPhoto(pilots.value[main]!)) },
    ...around.map((at, i): Card => {
      const pilot = pilots.value[at]!
      return { id: pilot.id, color: pilot.color, slot: slot(i + 1, around.length + 1), detail: 1, ...trainingCard(pilot, hasPhoto(pilot)) }
    }),
  ]
})

/** Real time beside adjusted time, so what the handicap gives is the step between them. */
function columns(shown: TrainingPilot[]): FloorGroup[] {
  const height = columnHeights(shown)
  return shown.map(pilot => ({
    label: `${pilot.position}  ${pilot.name}`,
    detail: `${formatLap(pilot.bestMs)}   ${formatLap(pilot.adjustedMs)}`,
    bars: [
      { id: pilot.id, height: height(pilot.bestMs), color: REAL },
      { id: pilot.id, height: height(pilot.adjustedMs), color: pilot.color },
    ],
  }))
}
const floor = computed<FloorGroup[]>(() => {
  const ranked = pilots.value.filter(pilot => pilot.position !== null)
  const pilot = picked.value
  if (!pilot) return columns(ranked.slice(0, FLOOR_PILOTS))
  if (pilot.position === null) return []
  const packs = { label: formatPacks(pilot.packs), bars: Array.from({ length: pilot.packs }, () => ({ id: pilot.id, height: 0.34, color: pilot.color })) }
  return [...columns(ranked.slice(Math.max(0, index.value - 1), index.value + 2)), ...(pilot.packs <= FLOOR_PACKS ? [packs] : [])]
})

const show = computed<Show>(() => ({
  pose: POSES.run,
  text: pilots.value.map(pilot => pilot.name).join(''),
  cards: cards.value,
  podium: [],
  laps: null,
  floor: floor.value,
  highlight: null,
  onPick: id => id !== 'words' && id !== picked.value?.id && open(id),
}))
useArena(() => arena.value ? { show: show.value } : null)

const gaps = computed(() => (['up', 'down'] as const).flatMap(side => gapBeside(pilots.value, index.value, side) ?? []))
const waiting = computed(() => connection.value === 'no-event' ? 'No event is open in FPVTrackside' : problem.value ?? 'Reading the day')
</script>

<template>
  <ArenaPage :arena="arena">
    <template #actions>
      <UButton v-if="arena && picked" size="xl" color="neutral" variant="subtle" @click="open(null)">
        Show the leader
      </UButton>
      <UButton v-if="selected" size="xl" to="/">
        Go to Live
      </UButton>
      <label v-if="days.length" class="flex items-center">
        <span class="sr-only">Training day</span>
        <select :value="day?.date ?? asked ?? undefined" class="h-11 border border-night-600 bg-night-900 px-3 text-xl" @change="chooseDay">
          <option v-for="date in days" :key="date" :value="date">{{ dayName(date) }}</option>
        </select>
      </label>
    </template>

    <template v-if="day && pilots.length">
      <div v-if="picked" class="beside-left featured">
        <h1 :style="{ fontSize: picked.name.length > 12 ? '1.7em' : undefined }">
          {{ picked.name }}
        </h1>
        <dl class="sr-only">
          <dt>Position</dt><dd>{{ picked.position ?? 'No laps' }}</dd>
          <dt>Adjusted</dt><dd>{{ formatLap(picked.adjustedMs) }}</dd>
          <dt>Real best</dt><dd>{{ formatLap(picked.bestMs) }}</dd>
          <template v-for="gap in gaps" :key="gap.title">
            <dt>{{ gap.title }}</dt><dd>{{ formatLap(gap.ms) }}</dd>
          </template>
        </dl>
        <p class="text-toned">
          {{ picked.laps }} {{ picked.laps === 1 ? 'lap' : 'laps' }}, {{ formatPacks(picked.packs) }}
        </p>
        <TrainingSettings :key="picked.id" :pilot="picked" :refresh="refresh" class="mt-[0.7em]" />
      </div>
      <div v-else class="beside-left">
        <h1>Training</h1>
        <p v-if="day.date" class="text-toned">
          {{ dayName(day.date) }}
        </p>
        <template v-if="anyLaps">
          <p>
            Ranked by adjusted time: a pilot's best lap divided by their handicap scale.
          </p>
          <ul class="key">
            <li><i :style="{ background: REAL }" />Real best</li>
            <li><i class="colours" />Adjusted, in the pilot's colour</li>
          </ul>
          <p class="text-toned">
            Taller is faster.
          </p>
        </template>
        <p class="text-toned">
          Pick a pilot to set their scale and pack time.
        </p>
      </div>
      <div class="beside-right">
        <TrainingBoard :pilots="pilots" :picked="picked?.id ?? null" class="max-h-full" @pick="pick" />
      </div>
    </template>
    <h1 v-else-if="day" class="sr-only">
      No pilots yet
    </h1>
    <p v-else role="status" class="arena-note">
      {{ waiting }}
    </p>

    <template #plain>
      <p v-if="!day" role="status" class="py-6 text-xl">
        {{ waiting }}
      </p>
      <p v-else-if="!pilots.length" class="py-6 text-xl text-toned">
        No pilots yet. Add them in FPVTrackside.
      </p>
      <div v-else class="space-y-6">
        <template v-if="picked">
          <section class="p-4" :style="{ background: picked.color, color: picked.ink }" aria-label="Your day">
            <div class="flex items-center gap-3">
              <b v-if="picked.position !== null" class="text-7xl leading-none">{{ picked.position }}</b>
              <h1 class="min-w-0 flex-1 text-3xl leading-tight font-bold wrap-anywhere">
                {{ picked.name }}
              </h1>
              <PilotPhoto :pilot="picked.id" class="-my-4 -mr-4 h-28 w-24" />
            </div>
            <template v-if="picked.position !== null">
              <div class="mt-3 grid grid-cols-[1.35fr_1fr] items-end gap-3">
                <p class="text-xl font-semibold">
                  Adjusted<b class="block text-7xl leading-none">{{ formatLap(picked.adjustedMs) }}</b>
                </p>
                <p class="text-xl font-semibold">
                  Real best, ÷ {{ formatScale(picked.scale) }}<b class="block text-5xl leading-none">{{ formatLap(picked.bestMs) }}</b>
                </p>
              </div>
              <ul class="mt-4 grid grid-cols-2 gap-1 text-white">
                <li v-for="gap in gaps" :key="gap.title" class="bg-night-950/86 px-3 py-2">
                  <span class="block truncate text-lg" :class="{ 'text-night-200': gap.ms !== null }">{{ gap.title }}</span>
                  <b v-if="gap.ms !== null" class="text-4xl leading-none">{{ formatLap(gap.ms) }}</b>
                </li>
              </ul>
              <p class="mt-3 flex flex-wrap items-center gap-x-3 text-xl font-semibold">
                <PackCount :packs="picked.packs" class="text-3xl" aria-hidden="true" />{{ formatPacks(picked.packs) }}, {{ picked.laps }} {{ picked.laps === 1 ? 'lap' : 'laps' }}
              </p>
            </template>
            <p v-else class="mt-2 text-2xl font-semibold">
              No laps on this day
            </p>
          </section>
          <TrainingSettings :key="picked.id" :pilot="picked" :refresh="refresh" class="text-[1.4rem]" />
          <UButton v-if="me && me.id !== picked.id" size="xl" color="neutral" variant="subtle" @click="open(null)">
            Back to {{ me.name }}
          </UButton>
          <UButton v-else size="xl" color="neutral" variant="subtle" @click="changePilot">
            I'm not {{ picked.name }}
          </UButton>
        </template>
        <div v-else>
          <h1 class="text-4xl font-semibold">
            Pick your name
          </h1>
          <p class="text-toned">
            See your place, and set your handicap scale and pack time.
          </p>
        </div>
        <section>
          <h2 class="mb-2 text-2xl font-semibold">
            {{ day.date ? dayName(day.date) : 'No training laps yet' }}
          </h2>
          <TrainingBoard :pilots="pilots" :picked="picked?.id ?? null" class="text-xl" @pick="pick" />
        </section>
      </div>
    </template>
  </ArenaPage>
</template>

<style scoped>
.beside-left.featured {
  top: 11cqh;
}

.key {
  display: grid;
  gap: 0.3em;
  margin-top: 1em;
}

.key li {
  display: flex;
  align-items: center;
  gap: 0.5em;
}

.key i {
  width: 0.9em;
  height: 1.1em;
}

.colours {
  background: linear-gradient(90deg, #ff3b47 33%, #ffc400 33% 66%, #2f6bff 66%);
}
</style>
