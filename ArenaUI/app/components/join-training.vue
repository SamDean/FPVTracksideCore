<script setup lang="ts">
import type { Pilot } from '~/lib/api-types'
import { api, ApiError } from '~/lib/api'

// Someone new adds themselves. Only a name is needed.
const emit = defineEmits<{ joined: [pilotId: string], known: [pilotId: string], cancel: [] }>()
const { pilots, refreshPilots } = usePilots()
const { canControl } = useFeed()
const name = ref('')
const sending = ref(false)
const problem = ref<string | null>(null)
/** Someone of that name who is already here. */
const same = ref<Pilot | null>(null)
watch(name, () => {
  problem.value = null
  same.value = null
})

async function join(): Promise<void> {
  const wanted = name.value.trim()
  if (!wanted || sending.value) return
  sending.value = true
  problem.value = null
  try {
    const { id } = await api.write<Pilot>('POST', 'pilots', { name: wanted })
    await refreshPilots()
    emit('joined', id)
  }
  catch (error) {
    if (error instanceof ApiError && error.status === 409) {
      await refreshPilots()
      same.value = pilots.value.find(pilot => pilot.name.toLowerCase() === wanted.toLowerCase()) ?? null
    }
    if (!same.value) problem.value = error instanceof Error ? error.message : String(error)
  }
  sending.value = false
}
</script>

<template>
  <form class="space-y-4" @submit.prevent="join">
    <label class="block">
      <span class="block text-2xl font-semibold">{{ canControl ? 'Pilot name' : 'What\'s your pilot name?' }}</span>
      <input v-model="name" type="text" maxlength="80" autocomplete="nickname" autocapitalize="words" enterkeyhint="next" autofocus class="mt-2 w-full border border-night-400 bg-night-950 px-3 py-2 text-2xl font-semibold">
    </label>
    <p class="text-toned">
      Everyone at the venue can see names and details.
    </p>
    <div v-if="same" role="alert" class="border-l-4 border-coral-500 bg-night-800 px-4 py-3">
      <p class="text-xl font-semibold wrap-anywhere">
        {{ same.name }} is already here
      </p>
      <p class="text-toned">
        {{ canControl ? 'Use another name for someone else.' : 'If it isn\'t you, use another name.' }}
      </p>
      <UButton size="xl" class="mt-2" @click="emit('known', same.id)">
        {{ canControl ? 'Show them' : 'That\'s me' }}
      </UButton>
    </div>
    <p v-if="problem" role="alert" class="text-xl font-semibold text-coral-400">
      {{ problem }}
    </p>
    <div class="flex flex-wrap gap-2">
      <UButton v-if="!same" type="submit" size="xl" :disabled="!name.trim() || sending">
        {{ sending ? 'Adding' : canControl ? 'Add pilot' : 'Add me' }}
      </UButton>
      <UButton size="xl" color="neutral" variant="subtle" @click="emit('cancel')">
        Cancel
      </UButton>
    </div>
  </form>
</template>
