<script setup lang="ts">
import type { RoundStory } from '~/lib/meeting'
import type { RoundTool } from '~/lib/rounds'

// Where there are no races yet: the way to the first ones. `asked` when this very round was picked.
defineProps<{ round: RoundStory | null, asked: boolean, missing: number, pilots: number }>()
const emit = defineEmits<{ use: [tool: RoundTool] }>()
const { canControl } = useFeed()
</script>

<template>
  <div v-if="canControl" class="flex flex-wrap gap-2">
    <UButton v-if="!pilots" size="xl" @click="emit('use', 'pilot')">
      Add a pilot
    </UButton>
    <RoundActions v-else-if="asked && round" :round="round" :race="null" :missing="missing" @use="emit('use', $event)" />
    <template v-else>
      <UButton size="xl" @click="emit('use', 'new')">
        Make the first round
      </UButton>
      <UButton v-if="round" size="xl" color="neutral" variant="subtle" @click="emit('use', 'format')">
        Start a bracket
      </UButton>
    </template>
  </div>
</template>
