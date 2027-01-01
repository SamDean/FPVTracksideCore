<script setup lang="ts">
import type { NewEvent } from '~/composables/use-events'
import { ApiError } from '~/lib/api'
import { fromText, secondsIn } from '~/lib/settings'

const props = defineProps<{ create: (event: NewEvent) => Promise<void> }>()
const open = ref(false)
const name = ref('')
const eventType = ref('Race')
const laps = ref('')
const length = ref('')
const problem = ref<string | null>(null)
const busy = ref(false)
const KINDS = [
  { value: 'Race', label: 'Race' }, { value: 'TimeTrial', label: 'Time trial' }, { value: 'Practice', label: 'Practice' }, { value: 'CasualPractice', label: 'Casual practice' },
  { value: 'Training', label: 'Training' }, { value: 'Endurance', label: 'Endurance' }, { value: 'Freestyle', label: 'Freestyle' }, { value: 'Game', label: 'Team game' },
]

async function submit(): Promise<void> {
  const count = laps.value.trim() ? fromText('whole', laps.value, null) : { value: undefined }
  const time = length.value.trim() ? fromText('time', length.value, null) : { value: undefined }
  problem.value = 'problem' in count ? `Laps: ${count.problem.toLowerCase()}` : 'problem' in time ? `Race length: ${time.problem.toLowerCase()}` : null
  if ('problem' in count || 'problem' in time) return
  busy.value = true
  try {
    await props.create({
      name: name.value.trim(),
      eventType: eventType.value,
      ...(count.value === undefined ? {} : { laps: Number(count.value) }),
      ...(time.value === undefined ? {} : { raceLengthSeconds: secondsIn(String(time.value)) }),
    })
    open.value = false
    name.value = ''
  }
  catch (error) {
    problem.value = error instanceof ApiError ? error.message : String(error)
  }
  finally {
    busy.value = false
  }
}
</script>

<template>
  <UModal v-model:open="open" title="New event" description="It starts with the channels FPVTrackside used last. You can check them next.">
    <UButton size="xl" color="neutral" variant="subtle">
      New event
    </UButton>
    <template #body>
      <form class="space-y-4" @submit.prevent="submit">
        <UFormField label="Name" required>
          <UInput v-model="name" required autofocus maxlength="100" size="xl" class="w-full" />
        </UFormField>
        <UFormField label="What you'll mostly fly">
          <USelect v-model="eventType" :items="KINDS" size="xl" class="w-full" />
        </UFormField>
        <div class="grid grid-cols-2 gap-4">
          <UFormField label="Laps" help="Leave empty for the usual">
            <UInput v-model="laps" inputmode="numeric" size="xl" class="w-full" />
          </UFormField>
          <UFormField label="Race length" help="Such as 2:00">
            <UInput v-model="length" size="xl" class="w-full" />
          </UFormField>
        </div>
        <p v-if="problem" role="alert" class="text-lg text-coral-400">
          {{ problem }}
        </p>
        <UButton type="submit" size="xl" :loading="busy">
          Make and open it
        </UButton>
      </form>
    </template>
  </UModal>
</template>
