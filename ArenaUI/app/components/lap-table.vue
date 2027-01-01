<script setup lang="ts">
import type { RaceStory } from '~/lib/meeting'
import { formatLap } from '~/lib/race-state'

const props = defineProps<{ story: RaceStory }>()
const rows = computed(() => props.story.view.pilots.map(pilot => ({
  pilot,
  laps: new Map(pilot.laps.map(lap => [lap.number, lap])),
  points: props.story.race.results.find(result => result.pilotId === pilot.id)?.points ?? 0,
})))
const lapNumbers = computed(() => Array.from({ length: Math.max(0, ...rows.value.map(row => row.pilot.laps.at(-1)?.number ?? 0)) }, (_, i) => i + 1))
const scored = computed(() => rows.value.some(row => row.points))
const measure = computed(() => {
  const { mode, targetLaps } = props.story.view
  if (mode === 'race') return 'Gap'
  return mode === 'timetrial' && targetLaps > 1 ? `Best ${targetLaps} laps` : 'Best lap'
})
</script>

<template>
  <div class="relative overflow-auto" tabindex="0" role="region" :aria-label="`Lap times of ${story.name}`">
    <table class="data-table">
      <thead>
        <tr>
          <th class="start" scope="col">
            <span class="sr-only">Position</span>
          </th>
          <th class="start" scope="col">
            Pilot
          </th>
          <th scope="col">
            {{ measure }}
          </th>
          <th v-if="story.view.mode === 'race'" scope="col">
            Finish
          </th>
          <th v-if="scored" scope="col">
            Points
          </th>
          <th v-for="number in lapNumbers" :key="number" scope="col">
            Lap {{ number }}
          </th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="{ pilot, laps, points } in rows" :key="pilot.id">
          <td class="place" :style="{ background: pilot.color, color: pilot.ink }">
            {{ pilot.position }}
          </td>
          <th class="start who" scope="row">
            {{ pilot.name }} <span class="font-normal text-muted">{{ pilot.channel.label }}</span>
          </th>
          <td class="font-semibold">
            {{ pilot.gapText }}
          </td>
          <td v-if="story.view.mode === 'race'">
            {{ pilot.out ? '–' : formatLap(pilot.laps.at(-1)?.endMs ?? null) }}
          </td>
          <td v-if="scored">
            {{ points }}
          </td>
          <td v-for="number in lapNumbers" :key="number" :class="{ fastest: laps.get(number)?.fastest }">
            <span v-if="laps.get(number)?.fastest"><span class="sr-only">Fastest lap </span><span aria-hidden="true">◆ </span></span>{{ formatLap(laps.get(number)?.ms ?? null) }}
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
thead th {
  position: sticky;
  top: 0;
  z-index: 1;
  background: var(--color-night-950);
}

.place {
  width: 2.6em;
  font-weight: 700;
  text-align: center;
}

.who {
  background: var(--color-night-900);
  color: #ffffff;
  font-size: 1.1em;
  font-weight: 600;
}

.fastest {
  background: #ffffff;
  color: var(--color-night-950);
  font-weight: 700;
}
</style>
