<script setup lang="ts">
import { api } from '~/lib/api'
import type { RoundStory } from '~/lib/meeting'

const props = defineProps<{ round: RoundStory }>()
const emit = defineEmits<{ saved: [] }>()
const { busy, problem, edit } = useEdit()
const name = ref(props.round.round.name ?? '')

async function save(): Promise<void> {
  if (await edit(async () => void await api.write('PATCH', `rounds/${props.round.round.id}`, { name: name.value.trim() }))) emit('saved')
}
</script>

<template>
  <form class="space-y-4" @submit.prevent="save">
    <UInput v-model="name" autofocus maxlength="80" size="xl" class="w-full" aria-label="Round name" :placeholder="round.name" />
    <p class="text-toned">
      Leave it empty for the usual name.
    </p>
    <EditProblem :text="problem" />
    <UButton type="submit" size="xl" :disabled="busy">
      Save name
    </UButton>
  </form>
</template>
