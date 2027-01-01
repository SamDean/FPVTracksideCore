<script setup lang="ts">
// A number set with a thumb: tap or hold the buttons, or type it.
const props = defineProps<{
  label: string
  hint: string
  value: number
  min: number
  max: number
  step: number
  format: (value: number) => string
  parse: (text: string) => number | null
}>()
const emit = defineEmits<{ change: [value: number] }>()
const id = useId()
const HOLD_MS = 450
const REPEAT_MS = 90
let timer: ReturnType<typeof setTimeout> | undefined
let repeated = false

/** What is being typed, so that a refresh in the middle of it changes nothing. */
const typing = ref<string | null>(null)

/** Returns false at the end of the range. */
function move(by: number): boolean {
  const next = Math.min(props.max, Math.max(props.min, Math.round((props.value + by * props.step) * 1000) / 1000))
  if (next === props.value) return false
  emit('change', next)
  return true
}
function hold(by: number): void {
  release()
  repeated = false
  const again = (): void => {
    repeated = true
    if (move(by)) timer = setTimeout(again, REPEAT_MS)
  }
  timer = setTimeout(again, HOLD_MS)
}
function release(): void {
  clearTimeout(timer)
}
function tap(by: number): void {
  if (!repeated) move(by)
  repeated = false
}
function typed(): void {
  const next = typing.value === null ? null : props.parse(typing.value)
  typing.value = null
  if (next !== null && next !== props.value) emit('change', next)
}
onBeforeUnmount(release)
</script>

<template>
  <div class="field">
    <label :for="id">{{ label }}</label>
    <div class="set">
      <button
        v-for="by in [-1, 1]" :key="by" type="button" :class="{ more: by > 0 }" :aria-label="`${by < 0 ? 'Lower' : 'Raise'} ${label.toLowerCase()}`"
        :disabled="by < 0 ? value <= min : value >= max" @pointerdown="hold(by)" @pointerup="release" @pointerleave="release" @pointercancel="release" @contextmenu.prevent @click="tap(by)"
      >
        {{ by < 0 ? '−' : '+' }}
      </button>
      <input :id="id" :value="typing ?? format(value)" type="text" inputmode="decimal" autocomplete="off" :aria-describedby="`${id}-hint`" @input="typing = ($event.target as HTMLInputElement).value" @blur="typed" @keydown.enter="typed" @focus="($event.target as HTMLInputElement).select()">
    </div>
    <p v-if="$slots.default" class="result" role="status">
      <slot />
    </p>
    <p :id="`${id}-hint`" class="hint">
      {{ hint }}
    </p>
  </div>
</template>

<style scoped>
.field {
  line-height: 1.2;
}

label {
  font-weight: 600;
}

.set {
  display: grid;
  grid-template-columns: 1fr 1.3fr 1fr;
  gap: 0.2em;
  height: 2.6em;
  margin: 0.25em 0 0.3em;
}

button,
input {
  min-width: 0;
  background: var(--color-night-800);
  color: #ffffff;
  text-align: center;
  font-weight: 700;
}

button {
  font-size: 1.6em;
  line-height: 1;
  cursor: pointer;
  touch-action: manipulation;
  user-select: none;
}

button:hover:not(:disabled) {
  background: var(--color-night-700);
}

button:disabled {
  color: var(--color-night-500);
  cursor: default;
}

.more {
  order: 3;
}

input {
  order: 2;
  background: #ffffff;
  color: var(--color-night-950);
  font-size: 1.5em;
}

.result {
  font-weight: 600;
}

.hint {
  color: var(--color-night-300);
  font-size: 0.9em;
}
</style>
