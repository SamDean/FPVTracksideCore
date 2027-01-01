<script setup lang="ts">
import { eventDate, type EventListItem } from '~/composables/use-events'

defineProps<{ event: EventListItem | undefined, words: string, busy: boolean }>()
const emit = defineEmits<{ open: [event: EventListItem] }>()
const { connection, info, isAdmin, racing, inTraining } = useFeed()
/** Training stops by itself when an event is opened. A race doesn't. */
const stuck = computed(() => racing.value && !inTraining.value)
</script>

<template>
  <div>
    <h1 class="text-4xl leading-none font-bold wrap-anywhere">
      {{ event?.name ?? words }}
    </h1>
    <p v-if="event" class="mt-2 text-toned">
      {{ eventDate(event) }}
    </p>
    <div class="mt-4 flex flex-wrap gap-2">
      <UButton v-if="event && !event.open && isAdmin && !stuck" size="xl" :disabled="busy" @click="emit('open', event)">
        Open event
      </UButton>
      <UButton v-if="event?.open" size="xl" to="/">
        Go to Live
      </UButton>
      <UButton v-if="event?.open && isAdmin" size="xl" color="neutral" variant="subtle" to="/settings/event">
        Event settings
      </UButton>
      <slot />
    </div>
    <p v-if="stuck" class="mt-3 text-toned">
      Another event can be opened once this race is over.
    </p>
    <p v-else-if="info && !isAdmin && connection !== 'offline'" class="mt-3 text-toned">
      An admin can open another event. Sign in at the top of the page.
    </p>
  </div>
</template>
