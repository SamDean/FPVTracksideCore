<script setup lang="ts">
import type { PilotStory } from '~/lib/meeting'
import { formatLap } from '~/lib/race-state'

// A pilot's races, latest first. Each opens its replay.
defineProps<{ pilot: PilotStory }>()
</script>

<template>
  <ul>
    <li v-for="{ story, state, finish } in [...pilot.flights].reverse()" :key="story.race.id">
      <NuxtLink :to="`/replay/${story.race.id}`" class="flight" :aria-label="`Replay ${story.name}${finish ? `, ${finish}` : ''}`">
        <b>{{ finish ?? '' }}</b>
        <span class="font-semibold">{{ story.name }}</span>
        <span class="text-right text-coral-400">Replay</span>
        <span class="laps">
          <template v-for="lap in state.laps" :key="lap.number"><span :class="{ 'font-bold text-white': lap.ms === pilot.bestMs }"><template v-if="lap.ms === pilot.bestMs">◆&nbsp;</template>{{ formatLap(lap.ms) }}</span>{{ ' ' }}</template>
          <template v-if="!state.laps.length">No laps</template>
        </span>
      </NuxtLink>
    </li>
  </ul>
</template>

<style scoped>
.flight {
  display: grid;
  grid-template-columns: 2.6em minmax(0, 1fr) auto;
  gap: 0 0.6em;
  align-items: center;
  margin-bottom: 0.2em;
  padding: 0.3em 0.7em 0.35em 0;
  background: rgb(12 44 54 / 0.9);
}

.flight:hover {
  background: var(--color-night-700);
}

.flight:focus-visible {
  outline-offset: -2px;
}

b {
  grid-row: span 2;
  text-align: center;
  font-size: 1.15em;
}

.laps {
  grid-column: 2 / -1;
  display: flex;
  flex-wrap: wrap;
  gap: 0 0.8em;
  color: var(--color-night-300);
  font-size: 0.9em;
}
</style>
