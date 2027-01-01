<script setup lang="ts">
import type { RankBy } from '~/lib/api-types'
import { RANKINGS } from '~/lib/training'

defineProps<{ by: RankBy }>()
const emit = defineEmits<{ choose: [by: RankBy] }>()
</script>

<template>
  <div class="toggle" role="group" aria-label="Rank by">
    <button v-for="ranking in RANKINGS" :key="ranking.by" type="button" :aria-pressed="ranking.by === by" @click="emit('choose', ranking.by)">
      {{ ranking.label }}
    </button>
  </div>
</template>

<style scoped>
.toggle {
  display: grid;
  flex-shrink: 0;
  grid-template-columns: 1.35fr 1fr 1fr 1fr;
  gap: 2px;
}

button {
  min-height: 2.3em;
  background: var(--color-night-800);
  font-weight: 600;
  cursor: pointer;
}

button:hover {
  background: var(--color-night-700);
}

button[aria-pressed='true'] {
  background: #ffffff;
  color: var(--color-night-950);
}
</style>
