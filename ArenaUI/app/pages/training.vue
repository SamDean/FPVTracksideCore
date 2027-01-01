<script setup lang="ts">
const { connection, inTraining } = useFeed()
</script>

<template>
  <TrainingRoom v-if="inTraining" />
  <TrainingIntro v-else-if="connection !== 'connecting'" />
  <ArenaPage v-else :arena="false">
    <template #plain>
      <p role="status" class="py-6 text-xl">
        Connecting to FPVTrackside
      </p>
    </template>
  </ArenaPage>
</template>
