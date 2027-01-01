<script setup lang="ts">
const { away } = useFeed()
</script>

<template>
  <div v-if="away" role="alertdialog" aria-modal="true" aria-labelledby="away" class="fixed inset-0 z-50 grid place-items-center bg-night-950/90 px-6 text-center">
    <div>
      <UIcon name="i-lucide-loader-circle" class="size-12 text-coral-500 motion-safe:animate-spin" />
      <h2 id="away" class="mt-3 text-4xl font-semibold" role="status">
        {{ away }}
      </h2>
      <p class="mt-1 text-xl text-toned">
        FPVTrackside stops answering for a few seconds. This page carries on by itself.
      </p>
    </div>
  </div>
</template>
