<script setup lang="ts">
import { api } from '~/lib/api'
import { pictureToSend } from '~/lib/picture'

// A new picture of a pilot, from the camera or from what is on the device.
const props = defineProps<{ pilot: string }>()
const { photoOf, refreshPilots } = usePilots()
const camera = useTemplateRef('camera')
const library = useTemplateRef('library')
const sending = ref(false)
const problem = ref<string | null>(null)
/** A laptop's camera isn't offered by its file chooser. */
const handheld = matchMedia('(pointer: coarse)').matches

async function send(chosen: Event): Promise<void> {
  const input = chosen.target as HTMLInputElement
  const file = input.files?.[0]
  // So that the same file can be chosen again after a failure.
  input.value = ''
  if (!file || sending.value) return
  sending.value = true
  problem.value = null
  try {
    await api.write('PUT', `pilots/${encodeURIComponent(props.pilot)}/photo`, { image: await pictureToSend(file) }, 60000)
    await refreshPilots()
  }
  catch (error) {
    problem.value = error instanceof Error ? error.message : String(error)
  }
  sending.value = false
}
</script>

<template>
  <div>
    <div class="flex flex-wrap items-center gap-2">
      <UButton v-if="handheld" size="xl" color="neutral" variant="subtle" icon="i-lucide-camera" :disabled="sending" @click="camera?.click()">
        Take a picture
      </UButton>
      <UButton size="xl" color="neutral" variant="subtle" icon="i-lucide-image" :disabled="sending" @click="library?.click()">
        {{ photoOf(pilot) ? 'Change picture' : 'Choose a picture' }}
      </UButton>
      <input ref="camera" type="file" accept="image/*" capture="user" hidden @change="send">
      <input ref="library" type="file" accept="image/jpeg,image/png,image/webp" hidden @change="send">
      <span role="status" class="text-toned">{{ sending ? 'Sending the picture' : '' }}</span>
    </div>
    <p v-if="problem" role="alert" class="mt-2 font-semibold text-coral-400">
      {{ problem }}
    </p>
  </div>
</template>
