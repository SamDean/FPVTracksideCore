<script setup lang="ts">
import type { Mark } from '~/composables/use-settings'

defineProps<{ mark?: Mark }>()
</script>

<template>
  <p role="status" class="text-base leading-snug empty:hidden" :class="mark?.state === 'failed' ? 'mt-1 text-coral-400' : mark ? 'mt-1 text-toned' : ''">
    <template v-if="mark">
      <span aria-hidden="true">{{ mark.state === 'saved' ? '✓ ' : mark.state === 'failed' ? '✕ ' : '' }}</span>{{ mark.state === 'failed' ? `Not saved. ${mark.text}` : mark.text }}
    </template>
  </p>
</template>
