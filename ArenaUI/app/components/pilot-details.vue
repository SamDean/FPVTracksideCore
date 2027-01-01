<script setup lang="ts">
import type { Pilot } from '~/lib/api-types'
import { api } from '~/lib/api'

// What a pilot says about themselves. Each box is saved on leaving it. Key this by pilot.
type Detail = 'name' | 'phonetic' | 'firstName' | 'lastName' | 'aircraft' | 'catchPhrase' | 'discordId' | 'velocidroneUid'
interface Box { field: Detail, label: string, hint?: string, autocomplete?: string }

const props = defineProps<{ pilot: string, isNew: boolean, done: string }>()
const emit = defineEmits<{ done: [] }>()
const NAME: Box = { field: 'name', label: 'Pilot name', autocomplete: 'nickname' }
const SPOKEN: Box = { field: 'phonetic', label: 'How your name is spoken', hint: 'Spell it the way it sounds, for the announcements.' }
const MORE: Box[] = [
  { field: 'firstName', label: 'First name', autocomplete: 'given-name' },
  { field: 'lastName', label: 'Last name', autocomplete: 'family-name' },
  { field: 'aircraft', label: 'What you fly' },
  { field: 'catchPhrase', label: 'Catch phrase' },
  { field: 'discordId', label: 'Discord ID' },
  { field: 'velocidroneUid', label: 'Velocidrone ID' },
]

const { pilots, refreshPilots } = usePilots()
const { reread } = useFeed()
const mine = computed<Pilot | null>(() => pilots.value.find(({ id }) => id === props.pilot) ?? null)
const first = computed(() => props.isNew ? [SPOKEN] : [NAME, SPOKEN])
/** Typed and not yet saved. */
const draft = ref<Partial<Record<Detail, string>>>({})
const problems = ref<Partial<Record<Detail, string>>>({})
const saved = ref<Detail | null>(null)
let saving: Promise<void> = Promise.resolve()
const shown = (key: Detail): string => draft.value[key] ?? mine.value?.[key] ?? ''

function save(key: Detail): void {
  const value = draft.value[key]?.trim()
  if (value === undefined) return
  const { [key]: _, ...others } = problems.value
  problems.value = others
  saving = saving.then(async () => {
    try {
      if (value !== (mine.value?.[key] ?? '')) {
        await api.write('PATCH', `pilots/${encodeURIComponent(props.pilot)}`, { [key]: value })
        await refreshPilots()
        reread()
        saved.value = key
      }
      if (draft.value[key]?.trim() === value) {
        const { [key]: _, ...rest } = draft.value
        draft.value = rest
      }
    }
    catch (error) {
      problems.value = { ...problems.value, [key]: error instanceof Error ? error.message : String(error) }
    }
  })
}
function type(key: Detail, event: Event): void {
  draft.value = { ...draft.value, [key]: (event.target as HTMLInputElement).value }
  saved.value = null
}
/** Nothing typed is lost: a box that couldn't be saved keeps this open. */
async function finish(): Promise<void> {
  for (const { field } of [...first.value, ...MORE]) save(field)
  await saving
  if (!Object.keys(problems.value).length) emit('done')
}
</script>

<template>
  <form class="space-y-5" @submit.prevent="finish">
    <div class="flex flex-wrap items-end gap-4">
      <PilotPhoto :pilot="pilot" class="h-36 w-28" />
      <PicturePicker :pilot="pilot" />
    </div>
    <DetailBox v-for="box in first" :key="box.field" :label="box.label" :hint="box.hint" :autocomplete="box.autocomplete" :value="shown(box.field)" :problem="problems[box.field]" :saved="saved === box.field" @type="type(box.field, $event)" @leave="save(box.field)" />
    <details class="border border-night-700">
      <summary class="cursor-pointer px-3 py-2 text-xl font-semibold">
        More about you
      </summary>
      <div class="space-y-4 px-3 pt-1 pb-4">
        <DetailBox v-for="box in MORE" :key="box.field" :label="box.label" :hint="box.hint" :autocomplete="box.autocomplete" :value="shown(box.field)" :problem="problems[box.field]" :saved="saved === box.field" @type="type(box.field, $event)" @leave="save(box.field)" />
      </div>
    </details>
    <p class="text-toned">
      All of this is up to you, and everyone at the venue can see it.
    </p>
    <UButton type="submit" size="xl">
      {{ done }}
    </UButton>
  </form>
</template>
