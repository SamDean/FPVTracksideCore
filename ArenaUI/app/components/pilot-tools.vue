<script setup lang="ts">
import type { Question } from '~/components/ask-first.vue'
import { api } from '~/lib/api'

const props = defineProps<{ count: number }>()
const emit = defineEmits<{ changed: [] }>()
const { canControl } = useFeed()
const { refreshPilots } = usePilots()
const { busy, run } = useCommand()
const adding = ref(false)
const working = ref(false)
const question = ref<Question | null>(null)

function share(): void {
  question.value = {
    title: 'Share out the channels?',
    text: 'Every pilot gets a channel again, in order of name, so that as few as possible share one. Everyone keeps their kind of video. Races already made don\'t change.',
    yes: 'Share out',
    act: () => run(async () => {
      await api.write('POST', 'pilots/spread-channels')
      await refreshPilots()
      emit('changed')
    }),
  }
}
</script>

<template>
  <template v-if="canControl">
    <UButton size="xl" :color="props.count ? 'neutral' : 'primary'" :variant="props.count ? 'subtle' : 'solid'" @click="adding = true">
      Add pilots
    </UButton>
    <UButton v-if="props.count > 1" size="xl" color="neutral" variant="subtle" :disabled="busy" @click="share">
      Share out channels
    </UButton>
  </template>
  <UModal v-model:open="adding" :dismissible="!working" :close="!working" title="Add pilots" description="Type or paste a list. Each gets the least used channel." :ui="{ title: 'text-2xl pr-8', description: 'text-lg text-toned' }">
    <template #body>
      <AddPilots v-model:working="working" @added="emit('changed')" @done="adding = false" />
    </template>
  </UModal>
  <AskFirst v-model="question" />
</template>
