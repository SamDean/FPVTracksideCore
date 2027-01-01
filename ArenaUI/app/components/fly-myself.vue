<script setup lang="ts">
import { seatList, type TrainingDay, type TrainingPilot } from '~/lib/training'

// A pilot takes a free channel, moves to another, or leaves. Needs no signing in while the organiser allows it.
const props = defineProps<{ day: TrainingDay, pilot: TrainingPilot }>()
const { event, channelColors } = useFeed()
const { seat, leave } = useTrainingControl()
const channels = computed(() => seatList(props.day, event.value?.channels ?? [], channelColors.value))
const on = computed(() => channels.value.find(({ pilot }) => pilot?.id === props.pilot.id))
/** The channel asked for, or '' to leave. */
const asking = ref<string | null>(null)
const refused = ref<string | null>(null)

async function fly(channelId: string | null): Promise<void> {
  const from = on.value?.id
  if (asking.value !== null || channelId === from || (channelId === null && !from)) return
  asking.value = channelId ?? ''
  refused.value = null
  try {
    await (channelId ? seat(channelId, props.pilot.id) : leave(props.pilot.id))
  }
  catch (error) {
    refused.value = error instanceof Error ? error.message : String(error)
  }
  finally {
    asking.value = null
  }
}
</script>

<template>
  <section aria-labelledby="fly">
    <h2 id="fly" class="font-semibold">
      I'm flying on
    </h2>
    <ul class="channels">
      <li v-for="{ id, label, color, ink, pilot: there } in channels" :key="id">
        <button v-if="!there || there.id === pilot.id" type="button" :aria-pressed="!!there" :aria-busy="asking === id" @click="fly(id)">
          <b :style="{ background: color, color: ink }">{{ label }}</b>
          <span>{{ there ? 'You' : asking === id ? 'Asking' : 'Free' }}</span>
        </button>
        <div v-else>
          <b :style="{ background: color, color: ink }">{{ label }}</b>
          <span>{{ there.name }}</span>
        </div>
      </li>
    </ul>
    <p v-if="refused" role="alert" class="refused">
      {{ refused }}
    </p>
    <UButton v-if="on" size="xl" class="done" :disabled="asking !== null" @click="fly(null)">
      I'm done
    </UButton>
  </section>
</template>

<style scoped>
.channels {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 0.25em;
  margin-top: 0.3em;
}

.channels :is(button, div) {
  display: grid;
  width: 100%;
  text-align: center;
}

.channels button {
  background: var(--color-night-700);
  font-weight: 600;
  cursor: pointer;
}

.channels button:hover {
  background: var(--color-night-600);
}

.channels button[aria-pressed='true'] {
  background: #ffffff;
  color: var(--color-night-950);
}

.channels b {
  padding: 0.3em 0;
  font-size: 1.3em;
  line-height: 1.1;
}

.channels div b {
  font-weight: 500;
  font-size: 1em;
  line-height: 1.43;
}

.channels span {
  overflow: hidden;
  padding: 0.2em 0.3em;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.channels div {
  color: var(--color-night-300);
}

.refused {
  margin-top: 0.5em;
  color: var(--color-coral-400);
  font-weight: 600;
}

.done {
  margin-top: 0.5em;
}
</style>
