<script setup lang="ts">
import type { RaceSummary } from '~/lib/api-types'
import { trainingCard, trainingScreen, wordScreen } from '~/lib/arena-cards'
import type { FloorGroup } from '~/lib/arena-bars'
import { neighbours, placePanel, type Slot } from '~/lib/arena-layout'
import { type Card, POSES, type Show } from '~/lib/arena-show'
import { formatLap } from '~/lib/race-state'
import { columnHeights, dayOf, daysFlown, formatLaps, formatPacks, formatScale, formatValue, gapBeside, helpFor, noPlace, rankWords, trainingView, type TrainingPilot } from '~/lib/training'

const ROW = 6
/** More columns than this get too thin to read across the pits. */
const FLOOR_PILOTS = 9
const REAL = '#a9c6d0'

const route = useRoute()
const router = useRouter()
const { event, view, canControl } = useFeed()
const { boards } = useLiveClock()
const arena = useArenaFits(() => 0)
const { mine, setMine } = useMyPilot()
const { photoOf } = usePilots()
const { by, choose } = useRanking()
const hasPhoto = (pilot: TrainingPilot): boolean => !!photoOf(pilot.id)

const today = ref(dayOf(new Date()))
/** An earlier day. Null is today. */
const asked = computed(() => typeof route.query.date === 'string' && route.query.date !== today.value ? route.query.date : null)
const { day, problem, refresh } = useTraining(() => asked.value, () => by.value)
const races = useResource<RaceSummary[]>('races', 60000)
const days = computed(() => [...new Set([...daysFlown(races.data.value ?? [], today.value), ...asked.value ? [asked.value] : []])].sort().reverse())

// Training can go on past midnight.
watch(day, () => today.value = dayOf(new Date()))

const pilots = computed(() => day.value?.pilots ?? [])
const words = computed(() => day.value && rankWords(day.value.ranking))
const anyPlaces = computed(() => pilots.value.some(pilot => pilot.position !== null))
const me = computed(() => pilots.value.find(pilot => pilot.id === mine.value) ?? null)
/** A phone belongs to one pilot and opens on them. The arena is for everyone. */
const index = computed(() => pilots.value.findIndex(pilot => pilot.id === (route.query.pilot ?? (arena.value ? null : mine.value))))
const picked = computed(() => pilots.value[index.value] ?? null)
/** The screens belong to whoever is flying. With nobody up, or on an earlier day, they show how the day went. */
const live = computed(() => !asked.value && !!day.value?.seats.length)
const flight = computed(() => live.value && day.value ? trainingView(view.value, day.value, event.value?.channels ?? []) : null)
/** People add themselves and their details while the organiser allows it, and organisers can always. */
const mayRegister = computed(() => !asked.value && (canControl.value || !!day.value?.selfRegister))
/** Someone is adding themselves, has just done so, or is changing their details. */
const form = ref<'join' | 'new' | 'details' | null>(null)
const formFor = computed(() => form.value === 'join' ? null : picked.value?.id ?? null)
async function joined(pilot: string): Promise<void> {
  await refresh()
  welcome(pilot)
  form.value = 'new'
}
/** Whoever holds this is that pilot. */
function welcome(pilot: string): void {
  if (!arena.value || fliesMyself.value) setMine(pilot)
  open(arena.value ? pilot : null)
  form.value = null
  window.scrollTo({ top: 0 })
}
function closeForm(): void {
  form.value = null
  window.scrollTo({ top: 0 })
}
/** There is room beside the screens for a pilot's channel or their settings, not both. */
const setting = ref(false)
/** Pilots put themselves on a channel here, unless this is someone who can move anyone. */
const fliesMyself = computed(() => !asked.value && !canControl.value && !!day.value?.selfRegister)

function dayName(date: string): string {
  if (date === today.value) return 'Today'
  const at = new Date(`${date}T12:00:00`)
  return Number.isNaN(at.getTime()) ? date : at.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
}
function chooseDay(change: Event): void {
  const date = (change.target as HTMLSelectElement).value
  void router.replace({ query: { ...route.query, date: date === today.value ? undefined : date } })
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
useSteps((step) => {
  const next = pilots.value[index.value + step]
  if (index.value >= 0 && next) open(next.id)
})
function onEscape(event: KeyboardEvent): void {
  if (event.key === 'Escape' && !event.defaultPrevented && arena.value && picked.value && !(event.target instanceof HTMLInputElement) && !document.querySelector('[role=dialog]')) open(null)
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
  const say = (main: string, detail: string): Card => ({ id: 'words', color: '#2a6475', picks: false, slot: slot(0, 1), detail: 2, ...wordScreen('Training', main, detail) })
  if (!pilots.value.length) return [say('No pilots yet', 'Add one, or open an event that has them')]
  if (!anyPlaces.value && !picked.value) {
    if (asked.value) return [say('No laps on this day', dayName(asked.value))]
    return [day.value.state === 'paused' ? say('Paused', 'Nobody is flying') : say(day.value.problem ? helpFor(day.value.problem).title : 'Ready', 'Timing starts by itself')]
  }
  const main = Math.max(0, index.value)
  const around = neighbours(main, pilots.value.length, ROW)
  return [
    { id: pilots.value[main]!.id, color: pilots.value[main]!.color, picks: false, slot: slot(0, 1), detail: 2, ...trainingScreen(day.value, main, hasPhoto(pilots.value[main]!)) },
    ...around.map((at, i): Card => {
      const pilot = pilots.value[at]!
      return { id: pilot.id, color: pilot.color, slot: slot(i + 1, around.length + 1), detail: 1, ...trainingCard(pilot, day.value!.ranking, hasPhoto(pilot)) }
    }),
  ]
})

/** A time as flown beside what it counts as, so the step between them is what the handicap gives. One column for a count, or when both read the same. */
const floor = computed<FloorGroup[]>(() => {
  const ranked = pilots.value.filter(pilot => pilot.position !== null)
  const from = index.value < FLOOR_PILOTS ? 0 : Math.min(index.value - FLOOR_PILOTS + 2, ranked.length - FLOOR_PILOTS)
  const shown = ranked.slice(Math.max(0, from), Math.max(0, from) + FLOOR_PILOTS)
  const height = columnHeights(shown)
  return shown.map((pilot) => {
    const real = formatLap(pilot.realMs)
    const adjusted = formatLap(pilot.adjustedMs)
    const own = { id: pilot.id, height: height(pilot.count ?? pilot.adjustedMs), color: pilot.color }
    return {
      label: `${pilot.position}  ${pilot.name}`,
      detail: pilot.count !== null ? day.value!.ranking.by === 'MostLaps' ? formatLaps(pilot.count) : formatPacks(pilot.count) : real === adjusted ? adjusted : `${real}   ${adjusted}`,
      bars: real === adjusted ? [own] : [{ id: pilot.id, height: height(pilot.realMs), color: REAL }, own],
    }
  })
})
const paired = computed(() => floor.value.some(({ bars }) => bars.length > 1))
const taller = computed(() => day.value?.ranking.by === 'MostLaps' ? 'more laps' : day.value?.ranking.by === 'MostPacks' ? 'more packs' : 'faster')
/** The camera sways, so the key keeps a strip of its own below the arena. */
const key = useTemplateRef('key')
const keyHeight = ref(0)
const observer = new ResizeObserver(() => keyHeight.value = key.value?.offsetHeight ?? 0)
watch(key, (now, before) => {
  if (before) observer.unobserve(before)
  if (now) observer.observe(now)
  else keyHeight.value = 0
})
onBeforeUnmount(() => observer.disconnect())
const names = computed(() => pilots.value.map(pilot => pilot.name).join(''))
const show = computed<Show>(() => ({
  pose: POSES.run,
  text: names.value,
  cards: cards.value,
  podium: [],
  laps: null,
  floor: floor.value,
  highlight: null,
  onPick: id => id !== 'words' && id !== picked.value?.id && open(id),
}))
useArena(() => {
  if (!arena.value) return null
  if (!flight.value) return { inset: keyHeight.value, show: show.value }
  return { inset: keyHeight.value, live: { view: flight.value, clock: boards, waiting: day.value?.state === 'paused' ? 'Paused' : 'Ready', pinned: picked.value?.flying ? picked.value.id : null, onPick: pick, floor: floor.value, text: names.value } }
})

const gaps = computed(() => (['up', 'down'] as const).flatMap(side => day.value ? gapBeside(day.value, index.value, side) ?? [] : []))
const waiting = computed(() => problem.value ?? 'Reading the day')
</script>

<template>
  <ArenaPage :arena="arena">
    <template #actions>
      <UButton v-if="arena && !picked && canControl && !asked && pilots.length" size="xl" color="neutral" variant="subtle" @click="form = 'join'">
        Add a pilot
      </UButton>
      <UButton v-if="arena && picked" size="xl" color="neutral" variant="subtle" @click="open(null)">
        {{ live ? 'Back to who is flying' : 'Show the leader' }}
      </UButton>
      <UButton v-if="arena && picked && mayRegister" size="xl" color="neutral" variant="subtle" @click="form = 'details'">
        Details
      </UButton>
      <label v-if="days.length > 1" class="flex items-center">
        <span class="sr-only">Training day</span>
        <select :value="asked ?? today" class="h-11 border border-night-600 bg-night-900 px-3 text-xl" @change="chooseDay">
          <option v-for="date in days" :key="date" :value="date">{{ dayName(date) }}</option>
        </select>
      </label>
    </template>

    <template v-if="day && pilots.length">
      <div v-if="picked" :key="picked.id" class="beside-left featured">
        <h1 :style="{ fontSize: picked.name.length > 12 ? '1.7em' : undefined }">
          {{ picked.name }}
        </h1>
        <p v-if="picked.position !== null">
          <b>{{ picked.position }}</b> by {{ words!.value.toLowerCase() }}, {{ formatValue(picked) }}. {{ formatLaps(picked.laps) }}, {{ formatPacks(picked.packs) }}
        </p>
        <p v-else>
          {{ noPlace(picked, day.ranking) }}
        </p>
        <ul v-if="live" class="text-toned">
          <li v-for="gap in gaps" :key="gap.title">
            {{ gap.title }} <b v-if="gap.text" class="text-white">{{ gap.text }}</b>
          </li>
        </ul>
        <dl v-else class="sr-only">
          <template v-for="gap in gaps" :key="gap.title">
            <dt>{{ gap.title }}</dt><dd>{{ gap.text }}</dd>
          </template>
        </dl>
        <template v-if="fliesMyself">
          <FlyMyself v-if="!setting" :day="day" :pilot="picked" class="mt-[0.5em]" />
          <UButton size="lg" color="neutral" variant="subtle" class="mt-[0.5em]" @click="setting = !setting">
            {{ setting ? 'Choose a channel' : 'Set scale and pack time' }}
          </UButton>
        </template>
        <TrainingSettings v-if="!fliesMyself || setting" :pilot="picked" :refresh="refresh" class="mt-[0.7em]" />
      </div>
      <div v-else-if="asked" class="beside-left">
        <h1>Training</h1>
        <p class="text-toned">
          {{ dayName(asked) }}
        </p>
        <p v-if="anyPlaces">
          Ranked by {{ words!.rule }}.
        </p>
      </div>
      <div v-else class="beside-left now">
        <TrainingState :day="day" title="Training" />
        <WhoIsFlying :day="day" class="mt-[0.6em]" />
        <SelfRegister v-if="canControl" :on="day.selfRegister" class="mt-[0.7em]" />
        <template v-else-if="day.selfRegister">
          <p>
            To fly, pick your name on the right.
          </p>
          <UButton size="xl" class="mt-[0.5em]" @click="form = 'join'">
            I'm new here
          </UButton>
        </template>
      </div>
      <div class="beside-right">
        <RankToggle :by="by" class="mb-[0.3em]" @choose="choose" />
        <TrainingBoard :day="day" :picked="picked?.id ?? null" @pick="pick" />
      </div>
      <ul v-if="floor.length" ref="key" class="bars-key" aria-label="What the bars show">
        <template v-if="paired">
          <li><i :style="{ background: REAL }" />Grey: real time</li>
          <li>Pilot's colour: with handicap</li>
        </template>
        <li>Taller means {{ taller }}</li>
      </ul>
    </template>
    <div v-else-if="day" class="beside-left">
      <h1>Training</h1>
      <p>No pilots yet.</p>
      <UButton v-if="mayRegister" size="xl" class="mt-[0.7em]" @click="form = 'join'">
        {{ canControl ? 'Add a pilot' : 'I\'m new here' }}
      </UButton>
      <SelfRegister v-if="canControl" :on="day.selfRegister" class="mt-[0.7em]" />
    </div>
    <p v-else role="status" class="arena-note">
      {{ waiting }}
    </p>
    <UModal :open="arena && !!form" :title="form === 'join' ? 'Join training' : picked?.name ?? ''" description="Your name, picture and details" :ui="{ content: 'max-w-xl', description: 'sr-only' }" @update:open="form = null">
      <template #body>
        <JoinTraining v-if="form === 'join'" @joined="joined" @known="welcome" @cancel="form = null" />
        <PilotDetails v-else-if="formFor" :key="formFor" :pilot="formFor" :is-new="form === 'new'" :done="form === 'new' && fliesMyself ? 'Choose a channel' : 'Done'" @done="form = null" />
      </template>
    </UModal>

    <template #plain>
      <p v-if="!day" role="status" class="py-6 text-xl">
        {{ waiting }}
      </p>
      <div v-else-if="form === 'join'" class="pt-2">
        <h1 class="mb-4 text-4xl font-semibold">
          Join training
        </h1>
        <JoinTraining @joined="joined" @known="welcome" @cancel="closeForm" />
      </div>
      <div v-else-if="form && formFor" class="pt-2">
        <h1 class="mb-4 text-4xl font-semibold wrap-anywhere">
          {{ picked!.name }}
        </h1>
        <PilotDetails :key="formFor" :pilot="formFor" :is-new="form === 'new'" :done="form === 'new' && fliesMyself ? 'Choose a channel' : 'Done'" @done="closeForm" />
      </div>
      <div v-else-if="!pilots.length" class="space-y-4 py-6">
        <p class="text-xl text-toned">
          No pilots yet.
        </p>
        <UButton v-if="mayRegister" size="xl" @click="form = 'join'">
          {{ canControl ? 'Add a pilot' : 'I\'m new here' }}
        </UButton>
        <SelfRegister v-if="canControl" :on="day.selfRegister" class="text-[1.35rem]" />
      </div>
      <div v-else class="space-y-6">
        <TrainingState v-if="!asked" :day="day" class="text-xl" />
        <section v-if="picked" class="p-4" :style="{ background: picked.color, color: picked.ink }" :aria-label="picked.name">
          <div class="flex items-center gap-3">
            <b v-if="picked.position !== null" class="text-7xl leading-none">{{ picked.position }}</b>
            <h1 class="min-w-0 flex-1 text-3xl leading-tight font-bold wrap-anywhere">
              {{ picked.name }}
            </h1>
            <PilotPhoto :pilot="picked.id" class="-my-4 -mr-4 h-28 w-24" />
          </div>
          <template v-if="picked.position !== null">
            <div class="mt-3 grid grid-cols-[1.35fr_1fr] items-end gap-3 text-xl font-semibold">
              <p>{{ words!.value }}<b class="block text-7xl leading-none">{{ formatValue(picked) }}</b></p>
              <p v-if="picked.realMs !== null">
                {{ words!.real }}, ÷ {{ formatScale(picked.scale) }}<b class="block text-5xl leading-none">{{ formatLap(picked.realMs) }}</b>
              </p>
            </div>
            <ul class="mt-4 grid grid-cols-2 gap-1 text-white">
              <li v-for="gap in gaps" :key="gap.title" class="bg-night-950/86 px-3 py-2">
                <span class="block truncate text-lg" :class="{ 'text-night-200': gap.text !== null }">{{ gap.title }}</span>
                <b v-if="gap.text !== null" class="text-4xl leading-none">{{ gap.text }}</b>
              </li>
            </ul>
          </template>
          <p v-else class="mt-2 text-2xl font-semibold">
            {{ noPlace(picked, day.ranking) }}
          </p>
          <p v-if="picked.laps || picked.packs" class="mt-3 flex flex-wrap items-center gap-x-3 text-xl font-semibold">
            <PackCount :packs="picked.packs" class="text-3xl" aria-hidden="true" />{{ formatPacks(picked.packs) }}, {{ formatLaps(picked.laps) }}
          </p>
        </section>
        <div v-else>
          <h1 class="text-4xl font-semibold">
            Pick your name
          </h1>
          <p class="text-toned">
            {{ fliesMyself ? 'Then choose a free channel to fly on.' : 'See your place, and set your handicap scale and pack time.' }}
          </p>
          <UButton v-if="mayRegister" size="xl" class="mt-3" @click="form = 'join'">
            I'm new here
          </UButton>
        </div>

        <FlyMyself v-if="fliesMyself && picked && picked.id === me?.id" :day="day" :pilot="picked" class="text-[1.35rem]" />
        <WhoIsFlying v-else-if="!asked && picked" :day="day" class="text-[1.35rem]" />
        <SelfRegister v-if="!asked && canControl" :on="day.selfRegister" class="text-[1.35rem]" />

        <template v-if="picked">
          <TrainingSettings :key="picked.id" :pilot="picked" :refresh="refresh" class="text-[1.4rem]" />
          <UButton v-if="me && me.id !== picked.id" size="xl" color="neutral" variant="subtle" @click="open(null)">
            Back to {{ me.name }}
          </UButton>
          <div v-else class="flex flex-wrap gap-2">
            <UButton v-if="mayRegister" size="xl" color="neutral" variant="subtle" @click="form = 'details'">
              My picture and details
            </UButton>
            <UButton size="xl" color="neutral" variant="subtle" @click="changePilot">
              I'm not {{ picked.name }}
            </UButton>
          </div>
        </template>
        <section>
          <h2 class="mb-2 text-2xl font-semibold">
            {{ dayName(asked ?? today) }}
          </h2>
          <RankToggle :by="by" class="mb-2 text-xl" @choose="choose" />
          <TrainingBoard :day="day" :picked="picked?.id ?? null" class="text-xl" @pick="pick" />
        </section>
        <WhoIsFlying v-if="!asked && !picked" :day="day" class="text-[1.35rem]" />
      </div>
    </template>
  </ArenaPage>
</template>

<style scoped>
.beside-left.featured {
  top: 11cqh;
}

.beside-left.now {
  top: 11cqh;
}

.now h1 {
  font-size: 1.7em;
}

.bars-key {
  position: absolute;
  inset: auto 0 0;
  display: flex;
  justify-content: center;
  gap: 1.5em;
  padding-bottom: 0.3em;
  color: var(--color-night-200);
}

.bars-key i {
  display: inline-block;
  width: 0.7em;
  height: 0.7em;
  margin-right: 0.4em;
}
</style>
