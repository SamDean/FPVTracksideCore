<script setup lang="ts">
import { api, ApiError } from '~/lib/api'
import { namesFrom } from '~/lib/names'

// Many pilots at once, from a list of names.
const emit = defineEmits<{ added: [], done: [] }>()
const { pilots, refreshPilots } = usePilots()
const { busy, problem, edit } = useEdit()
/** Closing would hide how far it came. */
const working = defineModel<boolean>('working', { required: true })
watch(busy, now => working.value = now)
const text = ref('')
const list = computed(() => namesFrom(text.value, pilots.value.map(({ name }) => name)))
const progress = ref('')

async function add(): Promise<void> {
  const names = list.value.fresh
  let made = 0
  const all = await edit(async () => {
    for (const name of names) {
      progress.value = `Adding ${made + 1} of ${names.length}`
      try {
        await api.write('POST', 'pilots', { name })
      }
      catch (error) {
        // Someone else added them meanwhile.
        if (!(error instanceof ApiError && error.status === 409)) throw error
      }
      made++
    }
  })
  if (!all) {
    problem.value = `${made} of ${names.length} were added. ${problem.value}`
    text.value = names.slice(made).join('\n')
  }
  if (made) {
    await refreshPilots()
    emit('added')
  }
  if (all) emit('done')
}
</script>

<template>
  <form class="space-y-4" @submit.prevent="add">
    <label class="block">
      <span class="block text-xl font-semibold">Names, one on each line</span>
      <textarea v-model="text" rows="8" autofocus :readonly="busy" class="mt-2 w-full border border-night-400 bg-night-950 px-3 py-2 text-xl" />
    </label>
    <p v-if="list.here.length" role="status" class="text-toned wrap-anywhere">
      Already here: {{ list.here.join(', ') }}
    </p>
    <EditProblem :text="problem" />
    <UButton type="submit" size="xl" :disabled="busy || !list.fresh.length">
      {{ busy ? progress : list.fresh.length > 1 ? `Add ${list.fresh.length} pilots` : 'Add pilot' }}
    </UButton>
  </form>
</template>
