<script setup lang="ts">
/** Pilots who got no seat in the round that was just made. */
const names = defineModel<string[]>({ required: true })
</script>

<template>
  <div v-if="names.length" role="status" class="border-l-4 border-coral-500 bg-night-800 px-4 py-2">
    <p class="mt-0! font-semibold">
      No free channel for {{ names.join(', ') }}
    </p>
    <UButton size="md" color="neutral" variant="subtle" class="mt-2" @click="names = []">
      Close
    </UButton>
  </div>
</template>
