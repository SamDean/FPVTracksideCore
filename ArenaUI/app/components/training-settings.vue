<script setup lang="ts">
import { api } from '~/lib/api'
import { formatLap } from '~/lib/race-state'
import { adjust, formatPackTime, formatScale, PACK_TIME, parsePackTime, parseScale, SCALE, type TrainingPilot } from '~/lib/training'

// A pilot's own handicap scale and pack time. Saved a moment after the last change. Key this by pilot.
interface Change { scale?: number, packTimeSeconds?: number }

const props = defineProps<{ pilot: TrainingPilot, refresh: () => Promise<void> }>()
const SAVE_AFTER_MS = 600
const EXAMPLE_MS = 30000
const pilotId = props.pilot.id
const toast = useToast()
const draft = ref<Change>({})
const state = ref('')
let unsaved: Change = {}
let timer: ReturnType<typeof setTimeout> | undefined
/** One save at a time, so the last change is also the last to arrive. */
let saving: Promise<void> = Promise.resolve()

const scale = computed(() => draft.value.scale ?? props.pilot.scale)
const packTime = computed(() => draft.value.packTimeSeconds ?? props.pilot.packTimeSeconds)
const counts = computed(() => {
  const lap = props.pilot.bestMs
  const text = `${formatLap(lap ?? EXAMPLE_MS)} counts as ${formatLap(adjust(lap ?? EXAMPLE_MS, scale.value))}`
  return lap === null ? `For example, ${text}` : text
})

function change(next: Change): void {
  draft.value = { ...draft.value, ...next }
  unsaved = { ...unsaved, ...next }
  state.value = ''
  clearTimeout(timer)
  timer = setTimeout(save, SAVE_AFTER_MS)
}

function save(): void {
  clearTimeout(timer)
  if (!Object.keys(unsaved).length) return
  const body = unsaved
  unsaved = {}
  state.value = 'Saving'
  saving = saving.then(async () => {
    try {
      await api.write('PATCH', `training/pilots/${encodeURIComponent(pilotId)}`, body)
      await props.refresh()
      if (!Object.keys(unsaved).length) state.value = 'Saved'
    }
    catch (error) {
      state.value = 'Not saved'
      toast.add({ title: `${props.pilot.name}'s settings weren't saved`, description: error instanceof Error ? error.message : String(error), color: 'error', icon: 'i-lucide-circle-alert' })
    }
    if (!Object.keys(unsaved).length) draft.value = {}
  })
}

const onHide = (): void => {
  if (document.hidden) save()
}
onMounted(() => document.addEventListener('visibilitychange', onHide))
onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', onHide)
  save()
})
</script>

<template>
  <div class="settings">
    <StepField
      label="Handicap scale" hint="Lap times are divided by this to compare pilots." :value="scale" v-bind="SCALE" :format="formatScale" :parse="parseScale"
      @change="value => change({ scale: value })"
    >
      {{ counts }}
    </StepField>
    <StepField
      label="Pack time" hint="A longer gap than this between laps, in minutes and seconds, counts as a new pack." :value="packTime" v-bind="PACK_TIME" :format="formatPackTime" :parse="parsePackTime"
      @change="value => change({ packTimeSeconds: value })"
    />
    <p class="state" role="status">
      {{ state }}
    </p>
  </div>
</template>

<style scoped>
.settings {
  position: relative;
  display: grid;
  gap: 0.9em;
}

.state {
  position: absolute;
  top: 0;
  right: 0;
  color: var(--color-night-200);
}
</style>
