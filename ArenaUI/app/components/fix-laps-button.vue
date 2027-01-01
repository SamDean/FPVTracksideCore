<script setup lang="ts">
/** Without a race there is no button, but a dialog that is open stays: a race can end under it. */
const props = defineProps<{ race: { id: string, name: string } | null }>()
const emit = defineEmits<{ saved: [] }>()
const { canControl } = useFeed()
/** Stays on the race it was opened for, when another is selected meanwhile. */
const fixing = shallowRef<{ id: string, name: string } | null>(null)
</script>

<template>
  <UButton v-if="canControl && props.race" size="xl" color="neutral" variant="subtle" @click="fixing = { id: props.race.id, name: props.race.name }">
    Fix laps
  </UButton>
  <UModal :open="!!fixing" :title="`Laps: ${fixing?.name ?? ''}`" description="Take out false crossings, add missed ones. Nothing changes until you save." :ui="{ content: 'max-w-3xl', title: 'text-2xl pr-8', description: 'text-lg text-toned pr-10' }" @update:open="fixing = null">
    <template #body>
      <FixLaps v-if="fixing" :key="fixing.id" :race-id="fixing.id" @saved="emit('saved')" />
    </template>
  </UModal>
</template>
