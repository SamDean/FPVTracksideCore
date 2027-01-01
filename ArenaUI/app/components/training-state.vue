<script setup lang="ts">
import { helpFor, type TrainingDay } from '~/lib/training'

// What training is doing now, and what to do about it when it can't time.
const props = defineProps<{ day: TrainingDay, title?: string }>()
const { isAdmin, canControl, control } = useFeed()
const { videoFor } = useVideo()
/** Long enough for a camera to have connected. */
const VIDEO_MS = 6000
/** The race underneath runs on, but nobody's laps count. */
const problem = computed(() => props.day.problem ?? (props.day.state === 'timing' && control.value?.timerConnected === false ? 'The timer isn\'t connected' : null))
const lost = computed(() => props.day.state === 'timing' && !!problem.value)
const help = computed(() => props.day.state === 'waiting' || lost.value ? helpFor(problem.value, lost.value) : null)
const noVideo = computed(() => props.day.seats.length > 0 && !props.day.seats.some(({ channelId }) => videoFor(channelId)))
const waited = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined
watch(noVideo, (none) => {
  clearTimeout(timer)
  waited.value = false
  if (none) timer = setTimeout(() => waited.value = true, VIDEO_MS)
}, { immediate: true })
onScopeDispose(() => clearTimeout(timer))
</script>

<template>
  <div class="status">
    <div class="flex flex-wrap items-baseline gap-x-[0.7em]">
      <h1 v-if="title">
        {{ title }}
      </h1>
      <p class="word" :role="lost ? 'alert' : 'status'" :class="{ going: day.state === 'timing' && !lost, lost }">
        {{ help?.title ?? (day.state === 'paused' ? 'Paused' : 'Timing') }}
      </p>
    </div>
    <p v-if="help && (canControl || day.problem !== 'Choose who is flying')" class="text-toned">
      {{ help.text }}
      <NuxtLink v-if="isAdmin && help.to" :to="help.to" class="text-white underline underline-offset-4">
        {{ help.link }}
      </NuxtLink>
    </p>
    <p v-else-if="day.state === 'paused'" class="text-toned">
      Laps don't count until training goes on.
    </p>
    <p v-if="isAdmin && noVideo && waited" class="text-toned">
      No live video.
      <NuxtLink to="/settings/cameras" class="text-white underline underline-offset-4">
        Set up cameras
      </NuxtLink>
    </p>
  </div>
</template>

<style scoped>
.status p {
  margin-top: 0;
}

.word {
  color: var(--color-coral-400);
  font-weight: 600;
  font-size: 1.15em;
}

.lost {
  padding: 0 0.4em;
  background: var(--color-coral-500);
  color: var(--color-night-950);
}

.going {
  color: #ffffff;
}
</style>
