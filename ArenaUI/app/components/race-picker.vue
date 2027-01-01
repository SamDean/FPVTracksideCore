<script setup lang="ts">
import { matchesRace, type RaceStory, type RoundStory } from '~/lib/meeting'

// Every race by round, found by typing any part of its name or a pilot in it.
const props = defineProps<{ rounds: RoundStory[], picked: string | null, /** A round without races, when that is what is picked. */ pickedRound?: string | null }>()
const emit = defineEmits<{ pick: [raceId: string], accept: [raceId: string], round: [roundId: string] }>()
const search = ref('')
const list = useTemplateRef('list')
const shown = computed(() => props.rounds.map(({ round, name, races }) => ({ id: round.id, name, races: races.filter(story => matchesRace(story, search.value.trim())) })).filter(round => round.races.length || !search.value.trim()))
const first = computed(() => shown.value[0]?.races[0]?.race.id ?? null)

function colorOf(story: RaceStory): { background: string, color: string } | undefined {
  const winner = story.podium[0]?.pilot
  return winner && { background: winner.color, color: winner.ink }
}

function note(story: RaceStory): string {
  if (story.race.state === 'running') return 'Flying now'
  return story.outcome ?? (story.race.pilots.map(seat => seat.name).join(', ') || 'No pilots yet')
}

function accept(): void {
  const keep = shown.value.some(round => round.races.some(story => story.race.id === props.picked))
  const id = keep && !search.value.trim() ? props.picked : first.value
  if (id) emit('accept', id)
}

watch(() => [props.picked, shown.value.length] as const, async () => {
  await nextTick()
  const row = list.value?.querySelector<HTMLElement>('[aria-current=true]')
  if (row && list.value) list.value.scrollTop = row.offsetTop - list.value.clientHeight / 2 + row.offsetHeight / 2
}, { immediate: true, flush: 'post' })
</script>

<template>
  <div class="picker">
    <label class="find">
      <UIcon name="i-lucide-search" class="size-[1.1em] shrink-0" />
      <span class="sr-only">Find a race or pilot</span>
      <input v-model="search" type="search" placeholder="Find a race or pilot" @keydown.enter="accept">
    </label>
    <div ref="list" class="races" role="region" aria-label="Races" tabindex="-1">
      <p v-if="!shown.length" class="px-3 py-2 text-toned">
        Nothing matches
      </p>
      <section v-for="round in shown" :key="round.id">
        <h3>{{ round.name }}</h3>
        <ul>
          <li v-if="!round.races.length">
            <button type="button" :aria-current="round.id === pickedRound" @click="emit('round', round.id)">
              <b>–</b>
              <span class="name">No races yet</span>
            </button>
          </li>
          <li v-for="story in round.races" :key="story.race.id">
            <button type="button" :aria-current="story.race.id === picked" @click="emit('pick', story.race.id)">
              <b :style="colorOf(story)">{{ story.race.raceNumber }}</b>
              <span class="name">{{ story.name }}</span>
              <span class="note" :class="{ 'text-coral-400!': story.race.state === 'running' }">{{ note(story) }}</span>
              <span v-if="story.race.isCurrent" class="sr-only">, selected in FPVTrackside</span>
              <i v-if="story.race.isCurrent" aria-hidden="true" />
            </button>
          </li>
        </ul>
      </section>
    </div>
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

.races {
  position: relative;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  pointer-events: auto;
}

h3 {
  position: sticky;
  top: 0;
  z-index: 1;
  padding: 0.25em 0.2em;
  background: var(--color-night-950);
  color: var(--color-night-300);
  font-size: 0.85em;
}

button {
  position: relative;
  display: grid;
  grid-template-columns: 2em auto minmax(0, 1fr);
  gap: 0.6em;
  align-items: center;
  width: 100%;
  height: 2.2em;
  margin-bottom: 0.18em;
  padding-right: 0.7em;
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

b {
  display: grid;
  place-items: center;
  height: 100%;
  background: var(--color-night-700);
  color: #ffffff;
}

.name {
  font-weight: 600;
}

.note {
  overflow: hidden;
  color: var(--color-night-300);
  text-align: right;
  text-overflow: ellipsis;
  white-space: nowrap;
}

button[aria-current='true'] .note {
  color: var(--color-night-800) !important;
}

/* The race FPVTrackside has selected. */
i {
  position: absolute;
  inset: 0 auto 0 0;
  width: 0.3em;
  background: var(--color-coral-500);
}
</style>
