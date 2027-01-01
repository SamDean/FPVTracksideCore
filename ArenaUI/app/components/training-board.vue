<script setup lang="ts">
import { formatLap } from '~/lib/race-state'
import type { TrainingPilot } from '~/lib/training'

// Every pilot of a training day by adjusted time.
const props = defineProps<{ pilots: TrainingPilot[], picked: string | null }>()
const emit = defineEmits<{ pick: [pilotId: string] }>()
/** Fewer than this are quicker to look through than to search. */
const SEARCH_FROM = 12
const search = ref('')
const list = useTemplateRef('list')
const shown = computed(() => props.pilots.filter(pilot => pilot.name.toLowerCase().includes(search.value.trim().toLowerCase())))

watch(() => props.picked, async () => {
  await nextTick()
  const row = list.value?.querySelector<HTMLElement>('[aria-pressed=true]')
  if (row && list.value) list.value.scrollTop = row.offsetTop - list.value.clientHeight / 2 + row.offsetHeight / 2
}, { immediate: true, flush: 'post' })
</script>

<template>
  <div class="board">
    <label v-if="pilots.length >= SEARCH_FROM" class="find">
      <UIcon name="i-lucide-search" class="size-[1.1em] shrink-0" />
      <span class="sr-only">Find a pilot</span>
      <input v-model="search" type="search" placeholder="Find a pilot" @keydown.enter="shown[0] && emit('pick', shown[0].id)">
    </label>
    <div class="heads" aria-hidden="true">
      <span>Real best, packs flown</span><span>Adjusted, gap up</span>
    </div>
    <div ref="list" class="rows" role="region" aria-label="Leaderboard" tabindex="-1">
      <TransitionGroup tag="ol" move-class="place-move">
        <li v-for="pilot in shown" :key="pilot.id">
          <button type="button" :aria-pressed="pilot.id === picked" @click="emit('pick', pilot.id)">
            <b class="place" :style="{ background: pilot.color, color: pilot.ink }">{{ pilot.position ?? '–' }}</b>
            <span class="name">{{ pilot.name }}</span>
            <PilotPhoto :pilot="pilot.id" class="photo" />
            <b class="time"><span class="sr-only">adjusted </span>{{ formatLap(pilot.adjustedMs) }}</b>
            <span class="soft">
              <template v-if="pilot.bestMs !== null"><span class="sr-only">real best </span>{{ formatLap(pilot.bestMs) }}<PackCount :packs="pilot.packs" :most="5" class="ml-[0.8em]" /></template>
              <template v-else>No laps</template>
            </span>
            <span class="soft gap"><template v-if="pilot.gapUpMs !== null"><span class="sr-only">behind by </span>+{{ formatLap(pilot.gapUpMs) }}</template><template v-else-if="pilot.position !== null">Leading</template></span>
          </button>
        </li>
      </TransitionGroup>
      <p v-if="!shown.length" class="px-3 py-2 text-toned">
        No pilot matches
      </p>
    </div>
  </div>
</template>

<style scoped>
.board {
  display: flex;
  flex-direction: column;
  gap: 0.25em;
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

.heads {
  display: flex;
  justify-content: space-between;
  padding: 0 0.7em 0 3.4em;
  color: var(--color-night-300);
  font-size: 0.9em;
}

.rows {
  position: relative;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  pointer-events: auto;
}

button {
  display: grid;
  grid-template-columns: 2.3em minmax(0, 1fr) auto minmax(3.3em, auto);
  gap: 0 0.7em;
  align-items: center;
  width: 100%;
  margin-bottom: 0.2em;
  padding-right: 0.7em;
  background: rgb(12 44 54 / 0.92);
  line-height: 1.2;
  text-align: left;
  cursor: pointer;
}

button:hover {
  background: var(--color-night-700);
}

button:focus-visible {
  outline-offset: -2px;
}

button[aria-pressed='true'] {
  background: #ffffff;
  color: var(--color-night-950);
}

.place {
  display: grid;
  grid-row: span 2;
  place-items: center;
  align-self: stretch;
  font-size: 1.2em;
  line-height: 1;
}

.name {
  overflow: hidden;
  padding-top: 0.2em;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.photo {
  grid-row: span 2;
  grid-column: 3;
  width: 2.9em;
  height: 2.9em;
}

.time {
  grid-column: 4;
  padding-top: 0.2em;
  font-size: 1.1em;
  text-align: right;
}

.soft {
  display: flex;
  align-items: center;
  min-height: 1.5em;
  padding-bottom: 0.15em;
  color: var(--color-night-300);
  font-size: 0.9em;
  white-space: nowrap;
}

.gap {
  grid-column: 4;
  justify-content: flex-end;
}

button[aria-pressed='true'] .soft {
  color: var(--color-night-800);
}
</style>
