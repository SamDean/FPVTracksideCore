<script setup lang="ts">
import { eventDate, type EventListItem } from '~/composables/use-events'

const props = defineProps<{ events: EventListItem[], picked: string | undefined }>()
const search = defineModel<string>({ required: true })
const emit = defineEmits<{ pick: [id: string] }>()
const list = useTemplateRef('list')
watch(() => props.picked, async () => {
  await nextTick()
  list.value?.querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest' })
}, { flush: 'post' })
</script>

<template>
  <div class="picker">
    <label class="find">
      <UIcon name="i-lucide-search" class="size-[1.1em] shrink-0" />
      <span class="sr-only">Find an event</span>
      <input v-model="search" type="search" placeholder="Find an event">
    </label>
    <ul ref="list" aria-label="Events">
      <li v-for="event in events" :key="event.id">
        <button type="button" :aria-current="event.id === picked" @click="emit('pick', event.id)">
          <span>{{ event.name }}</span>
          <small>{{ event.open ? 'Open now' : eventDate(event) }}</small>
        </button>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.picker {
  display: flex;
  flex-direction: column;
  gap: 0.3em;
  min-height: 0;
}

.find {
  display: flex;
  align-items: center;
  gap: 0.5em;
  padding: 0 0.7em;
  border: 1px solid var(--color-night-600);
  background: var(--color-night-950);
  color: var(--color-night-300);
}

.find:focus-within {
  outline: 2px solid #ffffff;
}

input {
  width: 100%;
  padding: 0.45em 0;
  background: none;
  color: #ffffff;
  outline: none;
}

input::placeholder {
  color: var(--color-night-300);
}

ul {
  min-height: 0;
  overflow-y: auto;
  pointer-events: auto;
}

button {
  display: flex;
  justify-content: space-between;
  gap: 1em;
  align-items: center;
  width: 100%;
  min-height: 2.2em;
  margin-bottom: 0.18em;
  padding: 0 0.7em;
  background: rgb(12 44 54 / 0.9);
  text-align: left;
  cursor: pointer;
}

button:hover {
  background: var(--color-night-700);
}

button:focus-visible {
  outline-offset: -2px;
}

button[aria-current='true'] {
  background: #ffffff;
  color: var(--color-night-950);
}

span {
  overflow: hidden;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

small {
  flex-shrink: 0;
  color: var(--color-night-300);
  font-size: 0.9em;
}

button[aria-current='true'] small {
  color: var(--color-night-800);
}
</style>
