<script setup lang="ts">
import { CHOICES } from '~/data/settings-map'
import { type Field, fromText, inWords, keyFor, kindOf, MASK, same, type Shortcut, shortcutText, toText, unitFor } from '~/lib/settings'

// The control for one setting, whatever its type. Saves a choice at once and typing when it is finished.
const props = defineProps<{ id: string, field: Field, value: unknown, label: string, unit?: string, disabled?: boolean, offers?: string[] }>()
const emit = defineEmits<{ change: [value: unknown] }>()

const kind = computed(() => kindOf(props.field, props.value))
/** What is being typed, so that a refresh in the middle of it changes nothing. Kept when it can't be saved. */
const typing = ref<string | null>(null)
const problem = ref<string | null>(null)
const listening = ref(false)
const shown = computed(() => typing.value ?? toText(kind.value, props.value))
const choices = computed(() => (props.field.values ?? []).map(value => ({ value, label: CHOICES[value] ?? value })))

/** Offered choices can't cover everything, such as a port that isn't plugged in yet. */
const OTHER = ' other'
const typesIt = ref(false)
const offered = computed(() => {
  const now = toText(kind.value, props.value)
  return [...[...new Set([...props.offers ?? [], now].filter(Boolean))].map(value => ({ value, label: value })), { value: OTHER, label: 'Type it in' }]
})
async function choose(picked: string): Promise<void> {
  if (picked === OTHER) {
    typesIt.value = true
    await nextTick()
    document.getElementById(props.id)?.focus()
    return
  }
  const next = fromText(kind.value, picked, props.value, props.field.type)
  if ('value' in next) emit('change', next.value)
}

// Once it is saved, the box shows what FPVTrackside made of it.
watch(() => props.value, (value) => {
  const next = typing.value === null ? null : fromText(kind.value, typing.value, value, props.field.type)
  if (next && 'value' in next && same(next.value, value)) typing.value = null
})

function typed(event: Event): void {
  typing.value = (event.target as HTMLInputElement).value
  problem.value = null
}
function finish(): void {
  if (typing.value === null) return
  if (kind.value === 'secret' && !typing.value) return void (typing.value = null)
  const next = fromText(kind.value, typing.value, props.value, props.field.type)
  if ('problem' in next) return void (problem.value = next.problem)
  problem.value = null
  emit('change', next.value)
  if (kind.value === 'secret' || same(next.value, props.value)) typing.value = null
}
function discard(): void {
  typing.value = null
  problem.value = null
}

function press(event: KeyboardEvent): void {
  if (!listening.value) return
  const key = keyFor(event.code)
  event.preventDefault()
  event.stopPropagation()
  if (!key) return
  listening.value = false
  emit('change', { controlKey: event.ctrlKey, altKey: event.altKey, shiftKey: event.shiftKey, key } satisfies Shortcut)
}
</script>

<template>
  <div class="control">
    <USwitch v-if="kind === 'switch'" :id="id" :model-value="!!value" :aria-label="label" :aria-describedby="`${id}-text`" :disabled="disabled" size="xl" @update:model-value="emit('change', $event)" />
    <USelect v-else-if="kind === 'choice'" :id="id" :model-value="String(value ?? '')" :items="choices" :aria-label="label" :aria-describedby="`${id}-text`" :disabled="disabled" size="xl" class="w-full" @update:model-value="emit('change', $event)" />
    <div v-else-if="kind === 'shortcut'" class="flex gap-1">
      <button :id="id" type="button" class="box grow text-left" :class="{ listening }" :disabled="disabled" :aria-label="`${label}, ${shortcutText(value as Shortcut | null)}. Press to change`" @click="listening = true" @keydown="press" @blur="listening = false">
        {{ listening ? 'Press the keys' : shortcutText(value as Shortcut | null) }}
      </button>
      <button v-if="shortcutText(value as Shortcut | null) !== 'Not set'" type="button" class="box" :disabled="disabled" :aria-label="`Clear ${label}`" @click="emit('change', { controlKey: false, altKey: false, shiftKey: false, key: 'None' })">
        Clear
      </button>
    </div>
    <p v-else-if="kind === 'fixed'" :id="id" tabindex="-1" class="py-1.5 wrap-anywhere text-toned">
      {{ inWords(field, value) }}
    </p>
    <div v-else-if="offers?.length && !typesIt" class="flex items-center gap-2">
      <USelect :id="id" :model-value="shown" :items="offered" placeholder="Not set" :aria-label="label" :aria-describedby="`${id}-text`" :disabled="disabled" size="xl" class="min-w-0 grow" @update:model-value="choose(String($event))" />
      <span v-if="unit" class="text-toned">{{ unitFor(unit, shown) }}</span>
    </div>
    <div v-else class="flex items-center gap-2">
      <input
        :id="id" class="box min-w-0" :class="kind === 'whole' || kind === 'number' || kind === 'time' ? 'w-24' : 'grow'"
        :type="kind === 'date' ? 'date' : kind === 'secret' ? 'password' : 'text'" :inputmode="kind === 'whole' ? 'numeric' : kind === 'number' ? 'decimal' : undefined"
        autocomplete="off" spellcheck="false" :value="shown" :placeholder="kind === 'secret' && value === MASK ? 'Saved. Type a new one' : 'Not set'" :aria-label="label" :aria-describedby="`${id}-text`" :aria-invalid="!!problem" :disabled="disabled"
        @input="typed" @blur="finish" @keydown.enter="finish" @keydown.esc="discard"
      >
      <span v-if="unit" class="text-toned">{{ unitFor(unit, shown) }}</span>
      <button v-if="kind === 'secret' && value === MASK" type="button" class="box" :disabled="disabled" :aria-label="`Forget the saved ${label}`" @click="emit('change', '')">
        Forget
      </button>
    </div>
    <p v-if="problem" role="alert" class="mt-1 text-coral-400">
      {{ problem }}
    </p>
  </div>
</template>

<style scoped>
.box {
  min-height: 2.5rem;
  padding: 0.25rem 0.7rem;
  border: 1px solid var(--color-night-600);
  background: var(--color-night-950);
  color: #ffffff;
}

button.box {
  cursor: pointer;
}

button.box:hover:not(:disabled) {
  background: var(--color-night-800);
}

.box:disabled {
  color: var(--color-night-400);
  cursor: default;
}

.box[aria-invalid='true'] {
  border-color: var(--color-coral-500);
}

.box::placeholder {
  color: var(--color-night-300);
}

.listening {
  border-color: #ffffff;
  background: var(--color-night-700);
}
</style>
