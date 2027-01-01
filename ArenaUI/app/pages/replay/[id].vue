<script setup lang="ts">
import type { Detection, Race } from '~/lib/api-types'
import { buildRaceView, FLASH_MS, formatClock, raceAt } from '~/lib/race-state'

const route = useRoute()
const { event, channelColors } = useFeed()
const path = computed(() => `races/${encodeURIComponent(String(route.params.id))}`)
const race = useResource<Race>(path, 30000)
const detections = useResource<Detection[]>(() => `${path.value}/detections`, 30000)

const SPEEDS = [1, 2, 5, 10]
const speed = ref(1)
const playing = ref(false)
/** Where the replay is, for the slider. The clocks read `at`, which moves every frame. */
const shownAt = ref(0)
let at = 0
let last = 0
let frame = 0

const crossings = computed(() => [...(detections.data.value ?? [])].sort((a, b) => a.raceTimeMs - b.raceTimeMs))
const endMs = computed(() => {
  const { start, end } = race.data.value ?? {}
  return Math.max(start && end ? Date.parse(end) - Date.parse(start) : 0, crossings.value.at(-1)?.raceTimeMs ?? 0)
})
/** A little past the end, so the last lap is seen. */
const lengthMs = computed(() => endMs.value + FLASH_MS)
const seen = computed(() => crossings.value.filter(crossing => crossing.raceTimeMs <= shownAt.value).length)
const ended = computed(() => shownAt.value >= endMs.value)

const view = computed(() => {
  if (!race.data.value || !detections.data.value || !event.value) return null
  const moment = raceAt(race.data.value, crossings.value, crossings.value[seen.value - 1]?.raceTimeMs ?? -1)
  return buildRaceView({ ...moment, channels: event.value.channels, channelColors: channelColors.value, ended: ended.value })
})

const arenaFits = useArenaFits(() => view.value?.pilots.length ?? 0)

/** The arena ends where the controls begin. */
const bar = useTemplateRef('bar')
const barHeight = ref(0)
const observer = new ResizeObserver(() => barHeight.value = bar.value?.offsetHeight ?? 0)
watch(bar, (now, before) => {
  if (before) observer.unobserve(before)
  if (now) observer.observe(now)
  else barHeight.value = 0
})
onBeforeUnmount(() => observer.disconnect())

function seek(to: number): void {
  at = Math.min(lengthMs.value, Math.max(0, to))
  shownAt.value = at
}

function toggle(): void {
  if (!playing.value && at >= lengthMs.value) seek(0)
  playing.value = !playing.value
}

function tick(time: number): void {
  if (playing.value) {
    seek(at + Math.min(200, time - last) * speed.value)
    if (at >= lengthMs.value) playing.value = false
  }
  last = time
  frame = requestAnimationFrame(tick)
}

watch([race.data, detections.data, event], ([flown, times, open], before) => {
  if (flown && times && open && before.some(item => !item)) playing.value = flown.state === 'finished' && lengthMs.value > FLASH_MS
})
onMounted(() => frame = requestAnimationFrame(tick))
onBeforeUnmount(() => cancelAnimationFrame(frame))

const problem = computed(() => race.error.value ?? detections.error.value)
const notice = computed(() => {
  if (!race.data.value) return problem.value ?? 'Loading the race'
  if (race.data.value.state !== 'finished') return 'This race hasn\'t finished, so there is nothing to replay yet.'
  return crossings.value.length ? null : 'No crossings were recorded in this race.'
})
</script>

<template>
  <div class="flex flex-col" :class="arenaFits ? 'pointer-events-none h-dvh overflow-hidden' : 'hall'">
    <div :class="{ 'relative min-h-0 flex-1': arenaFits }">
      <AppHeader :floating="arenaFits">
        <UButton size="xl" color="neutral" variant="subtle" :to="`/results?race=${route.params.id}`">
          Race results
        </UButton>
        <MotionToggle class="ml-2" />
      </AppHeader>
      <RaceStage
        :arena="arenaFits" :inset="barHeight"
        :view="view" :title="race.data.value?.name ?? ''" :state="ended ? 'Replay, finished' : playing ? 'Replay' : 'Replay, paused'" waiting="Ready"
        :shown="() => Math.min(at, endMs)" :boards="() => at >= lengthMs ? Infinity : at"
      >
        <template v-if="notice" #default>
          <p role="status" class="bg-night-950/85 px-[1em] py-[0.35em] text-[1.35em] font-semibold">
            {{ notice }}
          </p>
        </template>
      </RaceStage>
    </div>
    <div v-if="!notice" ref="bar" class="pointer-events-auto sticky bottom-0 z-10 flex flex-wrap items-center gap-x-5 gap-y-2 bg-night-900 px-4 py-3 lg:px-8">
      <UButton size="xl" :icon="playing ? 'i-lucide-pause' : 'i-lucide-play'" :aria-label="playing ? 'Pause' : 'Play'" @click="toggle" />
      <USlider
        class="min-w-40 flex-1" aria-label="Time in the race" :min="0" :max="Math.ceil(lengthMs)" :step="1000" :model-value="Math.round(shownAt)"
        :get-aria-value-text="(value: number) => formatClock(value)" @update:model-value="value => seek(value ?? 0)"
      />
      <span class="w-32 text-right text-lg">{{ formatClock(Math.min(shownAt, endMs)).slice(0, -3) }} of {{ formatClock(endMs).slice(0, -3) }}</span>
      <div role="group" aria-label="Speed" class="flex gap-1">
        <UButton v-for="rate in SPEEDS" :key="rate" size="lg" color="neutral" :variant="speed === rate ? 'solid' : 'subtle'" :aria-pressed="speed === rate" @click="speed = rate">
          {{ rate }}×
        </UButton>
      </div>
      <p class="text-muted">
        Recorded gate times, not video
      </p>
    </div>
  </div>
</template>
