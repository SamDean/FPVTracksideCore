<script setup lang="ts">
// Lap columns for the plain layout: the same heights as on the arena floor.
defineProps<{ laps: { number: number, height: number, fastest: boolean, text: string }[], color: string, ink: string }>()
</script>

<template>
  <ol class="flex flex-wrap items-end gap-1">
    <li
      v-for="lap in laps" :key="lap.number" class="grid min-w-11 flex-1 content-end justify-center pb-1 text-sm font-semibold"
      :style="{ height: `${1.75 + lap.height * 3.6}rem`, maxWidth: '5rem', background: lap.fastest ? '#ffffff' : color, color: lap.fastest ? '#05161c' : ink }"
    >
      <span><span class="sr-only">{{ lap.fastest ? 'Fastest, lap' : 'Lap' }} {{ lap.number }}: </span><span v-if="lap.fastest" class="block text-center" aria-hidden="true">◆</span>{{ lap.text }}</span>
    </li>
  </ol>
</template>
