<script setup lang="ts">
import type { Question } from '~/components/ask-first.vue'

// A race that FPVTrackside was closed in, or lost power in, and what to do about it.
const props = defineProps<{ race: { id: string, name: string }, /** There is room to say what the buttons do. */ roomy: boolean }>()
const { canControl, carryOn, endInterrupted, reset } = useFeed()
const { busy, run } = useCommand()
const question = ref<Question | null>(null)

function flyAgain(): void {
  const { id, name } = props.race
  question.value = {
    title: `Fly ${name} again?`,
    text: 'This clears the race\'s laps and results so it can be flown again. It can\'t be undone.',
    yes: 'Clear laps and results',
    act: () => run(() => reset(id)),
  }
}
</script>

<template>
  <div role="alert" class="flex flex-wrap items-center gap-x-[1.2em] gap-y-2 border-l-4 border-coral-500 bg-night-950/85 px-[1em] py-[0.35em] text-left">
    <div class="max-w-[19em] min-w-0 wrap-anywhere">
      <p class="text-[1.2em] leading-tight font-semibold">
        {{ props.race.name }} was interrupted
      </p>
      <p class="leading-tight text-toned">
        FPVTrackside closed while it was being flown.
      </p>
    </div>
    <div v-if="canControl" class="flex flex-wrap gap-2">
      <UButton size="lg" :disabled="busy" title="The time it was away is taken off the clock" @click="run(() => carryOn(props.race.id))">
        Carry on
      </UButton>
      <UButton size="lg" color="neutral" variant="subtle" :disabled="busy" title="Ends it at the last crossing, and keeps its laps and result" @click="run(endInterrupted)">
        End it here
      </UButton>
      <UButton size="lg" color="neutral" variant="subtle" :disabled="busy" title="Clears its laps" @click="flyAgain">
        Fly it again
      </UButton>
    </div>
    <p v-if="canControl && props.roomy" class="basis-full leading-tight text-toned">
      Carrying on takes the time away off the clock. Ending it keeps its laps.
    </p>
    <AskFirst v-model="question" />
  </div>
</template>
