<script setup lang="ts">
defineProps<{ text: string | null }>()
</script>

<template>
  <p v-if="text" role="alert" class="border-l-4 border-coral-500 bg-night-800 px-4 py-2 text-xl font-semibold first-letter:uppercase">
    {{ text }}
  </p>
</template>
