<script setup lang="ts">
import { chaptersOf, inVideo, parseVideoTime, recordingStart } from '~/lib/chapters'
import type { RaceStory } from '~/lib/meeting'

// The list of times that gives a YouTube video of the event its chapters.
const props = defineProps<{ races: RaceStory[] }>()
const { event } = useFeed()
const open = ref(false)
const started = computed(() => props.races.map(({ race }) => race).filter(inVideo).sort((a, b) => Date.parse(a.start!) - Date.parse(b.start!)))
const dayOf = (start: string | null): string => new Date(start!).toDateString()
const from = ref('')
const to = ref('')
watch(open, () => {
  const last = started.value.at(-1)
  from.value = started.value.find(({ start }) => dayOf(start) === dayOf(last!.start))?.id ?? ''
  to.value = last?.id ?? ''
})
const days = computed(() => new Set(started.value.map(({ start }) => dayOf(start))).size)
const label = ({ name, start }: { name: string, start: string | null }): string => `${name}, ${new Date(start!).toLocaleString('en-GB', { ...days.value > 1 ? { day: 'numeric', month: 'short' } : {}, hour: '2-digit', minute: '2-digit' })}`
const shown = computed(() => started.value.slice(started.value.findIndex(({ id }) => id === from.value), started.value.findIndex(({ id }) => id === to.value) + 1))

const by = ref<'video' | 'clock'>('video')
const position = ref('')
const clock = ref('')
const videoStart = computed(() => {
  const first = shown.value[0]?.start
  if (!first) return null
  if (by.value === 'clock') return recordingStart(clock.value, first)
  const at = parseVideoTime(position.value)
  return at === null ? null : Date.parse(first) - at
})
const made = computed(() => videoStart.value === null ? null : chaptersOf(shown.value, videoStart.value, event.value?.name || 'Start'))

const box = useTemplateRef('box')
const copied = ref(false)
watch(() => made.value?.text, () => copied.value = false)
async function copy(): Promise<void> {
  try {
    await navigator.clipboard.writeText(made.value!.text)
    copied.value = true
  }
  catch {
    // Browsers only offer the clipboard on https and on this computer, not at an address on the network.
    box.value?.select()
    copied.value = document.execCommand('copy')
  }
}
</script>

<template>
  <UButton v-if="started.length" size="xl" color="neutral" variant="subtle" @click="open = true">
    YouTube chapters
  </UButton>
  <UModal v-model:open="open" title="YouTube chapters" description="Paste the list into the video's description, and every race gets a chapter." :ui="{ content: 'max-w-2xl', title: 'text-2xl pr-8', description: 'text-lg text-toned pr-10' }">
    <template #body>
      <div class="space-y-4 text-lg">
        <div class="grid gap-3 sm:grid-cols-2">
          <label>First race in the video
            <select v-model="from" class="field">
              <option v-for="race in started" :key="race.id" :value="race.id">{{ label(race) }}</option>
            </select>
          </label>
          <label>Last race in the video
            <select v-model="to" class="field">
              <option v-for="race in started" :key="race.id" :value="race.id">{{ label(race) }}</option>
            </select>
          </label>
        </div>
        <fieldset class="space-y-2">
          <legend class="font-semibold">
            What do you know?
          </legend>
          <label class="flex flex-wrap items-center gap-2">
            <input v-model="by" type="radio" value="video" class="size-5 accent-coral-500"> Where the first race starts in the video
          </label>
          <label class="flex flex-wrap items-center gap-2">
            <input v-model="by" type="radio" value="clock" class="size-5 accent-coral-500"> What time the recording was started
          </label>
        </fieldset>
        <label v-if="by === 'video'" class="block">The first race starts at
          <input v-model="position" placeholder="1:05" class="field max-w-40" autocomplete="off">
          <span class="block text-toned">As the video player shows it, such as 1:05 or 1:02:03</span>
        </label>
        <label v-else class="block">The recording started at
          <input v-model="clock" type="time" step="1" class="field max-w-48">
        </label>
        <p v-if="!shown.length" role="alert" class="font-semibold text-coral-400">
          The last race was flown before the first. Choose them the other way round.
        </p>
        <p v-else-if="!made && by === 'video' && position.trim()" role="status" class="text-toned">
          Write minutes and seconds with a colon, such as 1:05
        </p>
        <template v-if="made">
          <p v-if="made.problem" role="alert" class="font-semibold text-coral-400">
            {{ made.problem }}
          </p>
          <p v-if="made.short" role="status" class="text-toned">
            With the pilots' names it would be too long for YouTube, so they are left out.
          </p>
          <p v-if="made.left.length" role="status" class="text-toned">
            Left out, because they began before the video or within ten seconds of another: {{ made.left.join(', ') }}
          </p>
          <template v-if="made.text">
            <textarea ref="box" :value="made.text" readonly rows="9" aria-label="Chapters" class="w-full border border-night-400 bg-night-950 px-3 py-2 whitespace-pre" />
            <UButton size="xl" @click="copy">
              {{ copied ? 'Copied' : 'Copy' }}
            </UButton>
            <span role="status" class="sr-only">{{ copied ? 'Copied' : '' }}</span>
          </template>
        </template>
      </div>
    </template>
  </UModal>
</template>

<style scoped>
.field {
  display: block;
  width: 100%;
  height: 2.75rem;
  margin-top: 0.25rem;
  padding: 0 0.6rem;
  border: 1px solid var(--color-night-400);
  background: var(--color-night-950);
}
</style>
