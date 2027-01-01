<script setup lang="ts">
import { formatPacks } from '~/lib/training'

// Packs flown as batteries to count, or one and a number when there are too many.
const props = withDefaults(defineProps<{ packs: number, most?: number }>(), { most: 12 })
const shown = computed(() => props.packs <= props.most ? props.packs : 1)
</script>

<template>
  <span class="packs" role="img" :aria-label="formatPacks(packs)">
    <i v-for="i in shown" :key="i" /><b v-if="packs > most">× {{ packs }}</b>
  </span>
</template>

<style scoped>
.packs {
  display: inline-flex;
  align-items: center;
  gap: 0.15em;
}

i {
  width: 0.5em;
  height: 0.9em;
  background: currentcolor;
  clip-path: polygon(0 14%, 28% 14%, 28% 0, 72% 0, 72% 14%, 100% 14%, 100% 100%, 0 100%);
}
</style>
