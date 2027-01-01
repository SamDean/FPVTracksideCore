<script setup lang="ts">
const { event, inTraining } = useFeed()
const route = useRoute()
const RACE_PAGES = ['/', '/rounds', '/results', '/pilots']
useVideo()
startPilots()
useLiveClock()
useMotion()
const stage = useStage()
// Training has no races to look at, and races have no training, also when someone else changes over.
watch([inTraining, () => route.path] as const, ([now, path], [before]) => {
  if (now && (RACE_PAGES.includes(path) || path.startsWith('/replay/'))) void navigateTo('/training', { replace: true })
  else if (before && !now && path === '/training') void navigateTo('/', { replace: true })
}, { immediate: true })
useHead({ title: () => event.value ? `${event.value.name} – FPVTrackside Arena` : 'FPVTrackside Arena' })
</script>

<template>
  <UApp>
    <ArenaCanvas v-if="stage" :stage="stage" />
    <NuxtPage />
    <AwayNotice />
  </UApp>
</template>
