<script setup lang="ts">
const { event } = useFeed()
useVideo()
startPilots()
useLiveClock()
useMotion()
const stage = useStage()
useHead({ title: () => event.value ? `${event.value.name} – FPVTrackside Arena` : 'FPVTrackside Arena' })
</script>

<template>
  <UApp>
    <ArenaCanvas v-if="stage" :stage="stage" />
    <NuxtPage />
    <AwayNotice />
  </UApp>
</template>
