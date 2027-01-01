<script setup lang="ts">
defineProps<{ busy: boolean, open: boolean, racing: boolean, admin: boolean }>()
const emit = defineEmits<{ go: [] }>()
</script>

<template>
  <div>
    <h1 class="text-4xl font-bold">
      Training
    </h1>
    <p class="mt-2">
      Pilots come and go as they like, and every lap is timed until you pause. The day's board ranks them, with handicaps if you want them.
    </p>
    <UButton v-if="open" size="xl" class="mt-4" :disabled="busy" @click="emit('go')">
      Go to training
    </UButton>
    <p class="mt-3 text-toned">
      <template v-if="racing">
        You can go to training once this race is over.
      </template>
      <template v-else-if="!admin">
        An admin can open training. Sign in at the top of the page.
      </template>
      <template v-else>
        Your event closes and its pilots come along. Open it again when you want to race.
      </template>
    </p>
  </div>
</template>
