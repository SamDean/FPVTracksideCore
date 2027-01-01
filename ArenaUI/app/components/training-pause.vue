<script setup lang="ts">
// Stops and starts timing. On other pages than training it also finds out which of the two it is.
const props = defineProps<{ elsewhere?: boolean }>()
const { canControl, inTraining } = useFeed()
const { state, pause, resume } = useTrainingControl()
const { busy, run } = useCommand()
useTrainingState(() => !!props.elsewhere && inTraining.value && canControl.value)
const paused = computed(() => state.value?.state === 'paused')
</script>

<template>
  <UButton v-if="inTraining && canControl && state" size="xl" :color="paused ? 'primary' : 'neutral'" :variant="paused ? 'solid' : 'subtle'" :disabled="busy" @click="run(paused ? resume : pause)">
    {{ paused ? 'Resume training' : 'Pause training' }}
  </UButton>
</template>
