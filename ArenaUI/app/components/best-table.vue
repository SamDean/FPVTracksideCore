<script setup lang="ts">
import { BEST_LABELS } from '~/lib/arena-cards'
import type { Best, PilotStory } from '~/lib/meeting'
import { formatLap } from '~/lib/race-state'

const props = defineProps<{ ranked: { pilot: PilotStory, rank: number | null }[], by: Best, runLaps: number }>()
const emit = defineEmits<{ attend: [pilotId: string | null] }>()
const columns = computed(() => (Object.entries(BEST_LABELS(props.runLaps)) as [Best, string][]).filter(([best]) => best !== 'runMs' || props.runLaps > 1))
</script>

<template>
  <table class="data-table">
    <caption class="sr-only">
      Best times of the event
    </caption>
    <thead>
      <tr>
        <th class="start" scope="col">
          <span class="sr-only">Rank</span>
        </th>
        <th class="start" scope="col">
          Pilot
        </th>
        <th v-for="[best, label] in columns" :key="best" scope="col" :aria-sort="best === by ? 'ascending' : undefined">
          {{ label }}
        </th>
      </tr>
    </thead>
    <tbody>
      <tr v-for="{ pilot, rank } in ranked" :key="pilot.id">
        <td class="w-12 text-center! text-xl font-bold" :style="{ background: pilot.color, color: pilot.ink }">
          {{ rank ?? '–' }}
        </td>
        <td class="start max-w-40 truncate text-xl font-semibold">
          <NuxtLink :to="`/pilots?pilot=${pilot.id}`" @focus="emit('attend', pilot.id)" @blur="emit('attend', null)">
            {{ pilot.name }}
          </NuxtLink>
        </td>
        <td v-for="[best] in columns" :key="best" :class="best === by ? 'text-xl font-bold' : 'text-toned'">
          {{ formatLap(pilot[best]) }}
        </td>
      </tr>
    </tbody>
  </table>
</template>
