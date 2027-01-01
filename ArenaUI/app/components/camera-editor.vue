<script setup lang="ts">
import type { Question } from '~/components/ask-first.vue'
import type { Form } from '~/composables/use-settings'
import { api, ApiError } from '~/lib/api'
import type { CameraState } from '~/lib/api-types'
import { assign, type Bounds, type CameraChoices, type CameraValues, clean, divide, fitted, flipOf, isFlipped, isMirrored, isPilot, JOBS, type Layout, LAYOUTS, type Mode, modeText, newPart, NOBODY, type Part, pickMode, sameMode, splitsOf, swaps } from '~/lib/cameras'
import { cameraId } from '~/lib/live-video'
import { fieldsOf, type ListInfo, type ListItem, same } from '~/lib/settings'

// One camera: how its picture is divided, and what each part shows. Saved together, because saving
// starts every camera again.
const props = defineProps<{ list: ListInfo, item: ListItem, state: CameraState | undefined, status: string, sendTo: string | null, startAt: number }>()
const emit = defineEmits<{ done: [], saved: [], again: [] }>()

const CHOICES_MS = 30000
const STEP = 0.01
const OWN_CONTROLS = ['videoBounds', 'splits', 'flipMirrored', 'videoMode']

const { marks, undo, changeList } = useSettings()
// The last change may be adding this very camera. Removing it is a button of its own.
undo.value = null
delete marks.cameras
const { racing, quietly } = useFeed()
const { items, names, channels, places, channelChoices, valuesOf, labelOf } = useCameraSetup()
const route = useRoute()

const original = props.item
const copy = (values: CameraValues): CameraValues => JSON.parse(JSON.stringify(values)) as CameraValues
const saved = copy(clean(valuesOf(original)))
const draft = ref(copy(saved))
/** Cameras are known by their place in the list, so this also tells when that place is now another camera's. */
const asText = ({ title, values }: ListItem): string => JSON.stringify([title, values])
const opened = asText(original)
const overtaken = computed(() => asText(props.item) !== opened && marks.cameras?.state !== 'saving')
const name = computed(() => names.value[original.key!] ?? original.title)
const parts = computed(() => draft.value.videoBounds)
const at = ref(Math.min(props.startAt, saved.videoBounds.length - 1))
const part = computed(() => parts.value[at.value])
const layout = computed(() => splitsOf(parts.value))
/** Chosen, or already so. Parts only move when someone means to move them. */
const loose = ref(layout.value === 'Custom')
const dirty = computed(() => JSON.stringify(clean(draft.value)) !== JSON.stringify(saved))
const ratio = computed(() => props.state?.width && props.state.height ? props.state.width / props.state.height : saved.videoMode.width / saved.videoMode.height)
const question = shallowRef<Question | null>(null)

const choices = shallowRef<CameraChoices | null>(null)
const choicesProblem = ref<string | null>(null)
async function readChoices(): Promise<void> {
  choicesProblem.value = null
  try {
    choices.value = await quietly(() => api.write<CameraChoices>('POST', 'settings-lists/cameras/choices', { key: original.key, values: {} }, CHOICES_MS))
    if (choices.value.channel?.length) channelChoices.value = choices.value.channel
    sharpen()
  }
  catch (error) {
    choicesProblem.value = error instanceof ApiError ? error.message : String(error)
  }
}
// Asking can disturb the camera, so not while it is filming a race.
watch(racing, now => !now && !choices.value && void readChoices(), { immediate: true })
const modes = computed(() => {
  const all = choices.value?.videoMode ?? []
  const now = draft.value.videoMode
  return (all.some(mode => sameMode(mode, now)) ? all : [now, ...all]).map((mode, value) => ({ value, label: modeText(mode), mode }))
})

let modeChosen = false
let divided = false
function chooseMode(mode: Mode): void {
  modeChosen = true
  draft.value.videoMode = mode
}
/** Several pilots share this picture's size, so it has to be larger than one alone needs. */
function sharpen(): void {
  const mode = pickMode(choices.value?.videoMode ?? [], false)
  if (mode && divided && !modeChosen && !props.sendTo && parts.value.length > 1) draft.value.videoMode = mode
}

// ───────────────────────── dividing and giving out the parts ─────────────────────────

const setParts = (next: Part[]): void => void (draft.value.videoBounds = next)
const setPart = (change: Partial<Part>): void => setParts(parts.value.map((other, i) => i === at.value ? { ...other, ...change } : other))
const elsewhere = computed(() => new Map([...places.value].flatMap(([channel, where]) => {
  const other = where.find(({ camera }) => camera !== original.key)
  return other ? [[channel, names.value[other.camera]!] as const] : []
})))

function pickLayout(next: Layout): void {
  loose.value = false
  setParts(divide(next, parts.value, channels.value.map(({ value }) => value), new Set(elsewhere.value.keys())))
  at.value = 0
  divided = true
  sharpen()
}
function give(channel: string): void {
  setParts(assign(parts.value, at.value, channel))
}
function giveJob(sourceType: string): void {
  setPart({ sourceType, channel: NOBODY })
}
function addPart(): void {
  const free = channels.value.find(({ value }) => !elsewhere.value.has(value) && !parts.value.some(other => other.channel === value))
  setParts([...parts.value, newPart({ x: 0.3, y: 0.3, width: 0.4, height: 0.4 }, free?.value)])
  at.value = parts.value.length - 1
}
function removePart(): void {
  setParts(parts.value.filter((_, i) => i !== at.value))
  at.value = Math.max(0, at.value - 1)
}
const place = (bounds: Bounds): void => setPart({ relativeSourceBounds: fitted(bounds) })
function typePlace(key: keyof Bounds, text: string): void {
  const typed = Number(text)
  if (text.trim() && Number.isFinite(typed)) place({ ...part.value!.relativeSourceBounds, [key]: typed / 100 })
}

const swapped = computed(() => swaps(saved.videoBounds, parts.value, channel => elsewhere.value.has(channel)))
const labelFor = (channel: string): string => labelOf(newPart({ x: 0, y: 0, width: 1, height: 1 }, channel)).text
/** What saving does to other cameras. */
const taken = computed(() => [...swapped.value].map(([channel, back]) => back === NOBODY ? `takes ${labelFor(channel)} off ${elsewhere.value.get(channel)}` : `gives ${labelFor(back)} to ${elsewhere.value.get(channel)} in place of ${labelFor(channel)}`))

// ───────────────────────── moving parts by hand ─────────────────────────

const picture = useTemplateRef<HTMLElement>('picture')
let drag: { x: number, y: number, from: Bounds, sizes: boolean } | null = null
function grab(event: PointerEvent, index: number, sizes: boolean): void {
  at.value = index
  if (!loose.value || racing.value) return
  drag = { x: event.clientX, y: event.clientY, from: part.value!.relativeSourceBounds, sizes }
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
}
function move(event: PointerEvent): void {
  if (!drag) return
  const box = picture.value!.getBoundingClientRect()
  const x = (event.clientX - drag.x) / box.width
  const y = (event.clientY - drag.y) / box.height
  const { from } = drag
  place(drag.sizes ? { ...from, width: Math.min(1 - from.x, from.width + x), height: Math.min(1 - from.y, from.height + y) } : { ...from, x: from.x + x, y: from.y + y })
}
const letGo = (): void => void (drag = null)
function nudge(event: KeyboardEvent): void {
  const by = { ArrowLeft: [-STEP, 0], ArrowRight: [STEP, 0], ArrowUp: [0, -STEP], ArrowDown: [0, STEP] }[event.key]
  if (!by || !loose.value) return
  event.preventDefault()
  const from = part.value!.relativeSourceBounds
  const [x, y] = by as [number, number]
  place(event.shiftKey ? { ...from, width: Math.min(1 - from.x, from.width + x), height: Math.min(1 - from.y, from.height + y) } : { ...from, x: from.x + x, y: from.y + y })
}

// ───────────────────────── the rest of the camera ─────────────────────────

const flipped = computed(() => isFlipped(draft.value.flipMirrored))
const mirrored = computed(() => isMirrored(draft.value.flipMirrored))
const flip = (up: boolean, across: boolean): void => void (draft.value.flipMirrored = flipOf(up, across))
const options = computed(() => fieldsOf('cameras', props.list.types[0]!).filter(({ field }) => !OWN_CONTROLS.includes(field.name) && (field.name !== 'uRL' || saved.uRL)))
const form = computed<Form>(() => ({ id: `cameras/${original.key}`, values: draft.value, fields: props.list.types[0]!.fields, locked: null, needsRestart: false, save: async () => {} }))
const offers = computed(() => ({ audioDevice: choices.value?.audioDevice, recordResolution: ['240', '360', '480', '720', '1080', '2160'], recordFrameRate: ['15', '25', '30', '50', '60'] }))

async function save(): Promise<void> {
  // The click that left a box may have been this one, so what was typed in it counts.
  await nextTick()
  if (!dirty.value) return void emit('done')
  const before = items.value
  const next = { ...clean(draft.value), splits: layout.value }
  const moved = swapped.value
  const without = (other: ListItem): ListItem => {
    const values = clean(valuesOf(other))
    return values.videoBounds.some(({ channel }) => moved.has(channel))
      ? { ...other, values: { ...values, videoBounds: values.videoBounds.map(bounds => moved.has(bounds.channel) ? { ...bounds, channel: moved.get(bounds.channel)! } : bounds) } }
      : other
  }
  const went = await changeList(
    props.list,
    `${name.value} changed`,
    all => all.map(other => other.key === original.key ? { ...other, values: next } : without(other)),
    all => all.map((other) => {
      const was = before.find(({ key }) => key === other.key)
      return was && !same(was.values, other.values) ? { ...other, values: clean(valuesOf(was)) } : other
    }),
    original,
  )
  if (!went) return
  leaving = true
  emit('saved')
}

let leaving = false
/** Nothing set up here is lost by clicking somewhere else. */
function guard(act: () => unknown): boolean {
  if (leaving || !dirty.value) return true
  question.value = {
    title: `Leave ${name.value} as it was?`,
    text: 'What you changed here isn\'t saved yet.',
    yes: 'Leave without saving',
    act: () => {
      leaving = true
      return act()
    },
  }
  return false
}
onBeforeRouteLeave(to => guard(() => navigateTo(to.fullPath)))
onBeforeRouteUpdate(to => to.params.section === route.params.section || guard(() => navigateTo(to.fullPath)))
const close = (): void => void (guard(() => emit('done')) && emit('done'))
const lit = (field: string): boolean => route.query.option === `cameras.${field}`
</script>

<template>
  <div>
    <div class="flex flex-wrap items-baseline gap-x-4 gap-y-1">
      <button type="button" class="cursor-pointer text-lg text-toned underline underline-offset-4 hover:text-white" @click="close">
        All cameras
      </button>
      <h2 class="text-3xl font-bold">
        {{ name }}
      </h2>
      <p role="status" :class="state?.connected ? 'text-toned' : 'text-coral-400'">
        {{ status }}
      </p>
    </div>

    <section class="mt-4" data-option="cameras.splits" :class="{ lit: lit('splits') }">
      <h3 id="divided">
        How many pilots are in this picture?
      </h3>
      <div role="group" aria-labelledby="divided" class="mt-2 flex flex-wrap gap-1.5">
        <button v-for="choice in LAYOUTS" :key="choice.splits" type="button" class="layout" :aria-pressed="!loose && layout === choice.splits" :disabled="racing" :aria-label="choice.columns * choice.rows === 1 ? 'One' : `${choice.columns * choice.rows}, ${choice.columns} across and ${choice.rows} down`" @click="pickLayout(choice)">
          <span class="grid-icon" aria-hidden="true" :style="{ gridTemplateColumns: `repeat(${choice.columns}, 1fr)` }"><i v-for="n in choice.columns * choice.rows" :key="n" /></span>
          <b>{{ choice.columns * choice.rows === 1 ? 'One' : choice.columns * choice.rows }}</b>
        </button>
        <button type="button" class="layout px-3!" :aria-pressed="loose" :disabled="racing" @click="loose = true">
          <b>Another shape</b>
        </button>
      </div>
      <p v-if="loose" class="mt-2 text-toned">
        Drag a part to move it, and its corner to size it. With the keyboard, use the arrow keys, and hold Shift to size.
      </p>
    </section>

    <div class="sides mt-4" data-option="cameras.videoBounds" :class="{ lit: lit('videoBounds') }">
      <div class="stage-box" :style="{ '--ratio': ratio }">
        <div ref="picture" class="relative">
          <CameraPicture :id="cameraId(original.key!)" :ratio="ratio" :flip-x="mirrored !== isMirrored(saved.flipMirrored)" :flip-y="flipped !== isFlipped(saved.flipMirrored)">
            <template #none>
              <div class="self-start bg-night-950/85 px-4 py-3 text-lg">
                <template v-if="sendTo">
                  Send the stream to<b class="block text-2xl text-white select-all">{{ sendTo }}</b>
                  <template v-if="sendTo.includes('localhost')">
                    That works on this PC. For another device, <NuxtLink to="/settings/sharing" class="relative z-10 underline underline-offset-4">
                      share on the network
                    </NuxtLink> first.
                  </template>
                </template>
                <template v-else>
                  {{ state?.connected ? 'The picture is on its way' : status }}
                </template>
              </div>
            </template>
            <button
              v-for="(other, i) in parts" :key="i" type="button" class="part" :class="{ on: i === at, loose }"
              :style="{ left: `${other.relativeSourceBounds.x * 100}%`, top: `${other.relativeSourceBounds.y * 100}%`, width: `${other.relativeSourceBounds.width * 100}%`, height: `${other.relativeSourceBounds.height * 100}%`, '--color': labelOf(other).color, '--ink': labelOf(other).ink }"
              :aria-pressed="i === at" :aria-label="`Part ${i + 1} of ${parts.length}, ${labelOf(other).text}`"
              @click="at = i" @pointerdown="grab($event, i, false)" @pointermove="move" @pointerup="letGo" @pointercancel="letGo" @keydown="nudge" @focus="at = i"
            >
              <span>{{ labelOf(other).text }}</span>
              <i v-if="loose && i === at" class="corner" @pointerdown.stop="grab($event, i, true)" @pointermove.stop="move" @pointerup.stop="letGo" @pointercancel.stop="letGo" />
            </button>
          </CameraPicture>
        </div>
      </div>

      <section v-if="part" class="min-w-0" aria-labelledby="whose">
        <h3 id="whose">
          {{ parts.length > 1 ? `Who is in part ${at + 1}?` : 'Who is in it?' }}
        </h3>
        <p v-if="parts.length > 1" class="text-base text-toned">
          Click a part of the picture, then its channel. They start in the event's order.
        </p>
        <div class="mt-2 grid grid-cols-2 gap-1" role="group" aria-labelledby="whose">
          <button v-for="{ value, label, color, ink } in channels" :key="value" type="button" class="channel" :aria-pressed="isPilot(part) && part.channel === value" :disabled="racing" @click="give(value)">
            <b :style="{ background: color, color: ink }">{{ label }}</b>
            <small v-if="parts.some(other => isPilot(other) && other.channel === value)">Part {{ parts.findIndex(other => isPilot(other) && other.channel === value) + 1 }}</small>
            <small v-else-if="elsewhere.has(value)" class="truncate">{{ elsewhere.get(value) }}</small>
          </button>
          <button type="button" class="channel px-3!" :aria-pressed="isPilot(part) && (!part.channel || part.channel === NOBODY)" :disabled="racing" @click="give(NOBODY)">
            Nobody
          </button>
        </div>
        <p class="mt-3 text-toned">
          Or it shows
        </p>
        <div class="mt-1 grid grid-cols-2 gap-1" role="group" aria-label="Or it shows">
          <button v-for="job in JOBS" :key="job.value" type="button" class="channel px-3!" :aria-pressed="part.sourceType === job.value" :disabled="racing" @click="giveJob(job.value)">
            {{ job.label }}
          </button>
        </div>
        <div v-if="!isPilot(part)" class="mt-3 space-y-2">
          <USwitch :model-value="part.showInGrid" label="Show it during races" size="xl" @update:model-value="setPart({ showInGrid: $event })" />
          <USwitch :model-value="part.crop" label="Fill its space, cutting off the edges" size="xl" @update:model-value="setPart({ crop: $event })" />
          <div class="flex gap-2">
            <UInput :model-value="part.overlayText ?? ''" placeholder="Words on it" aria-label="Words on it" maxlength="40" size="xl" class="min-w-0 grow" @update:model-value="setPart({ overlayText: String($event) })" />
            <USelect :model-value="part.overlayAlignment" :items="[{ value: 'TopLeft', label: 'Top left' }, { value: 'TopRight', label: 'Top right' }, { value: 'BottomLeft', label: 'Bottom left' }, { value: 'BottomRight', label: 'Bottom right' }]" aria-label="Where the words go" size="xl" class="w-36" @update:model-value="setPart({ overlayAlignment: String($event) })" />
          </div>
        </div>
        <div v-if="loose" class="mt-4">
          <div class="grid grid-cols-4 gap-1">
            <label v-for="[key, label] in ([['x', 'Left'], ['y', 'Top'], ['width', 'Width'], ['height', 'Height']] as const)" :key="key" class="text-base text-toned">
              {{ label }} %
              <input class="number" inputmode="decimal" :value="Math.round(part.relativeSourceBounds[key] * 1000) / 10" @change="typePlace(key, ($event.target as HTMLInputElement).value)">
            </label>
          </div>
          <div class="mt-2 flex flex-wrap gap-2">
            <UButton size="lg" color="neutral" variant="subtle" @click="addPart">
              Add a part
            </UButton>
            <UButton v-if="parts.length > 1" size="lg" color="neutral" variant="subtle" @click="removePart">
              Remove this part
            </UButton>
          </div>
        </div>
      </section>
    </div>

    <section class="mt-6">
      <h3>The camera itself</h3>
      <div class="mt-2 grid gap-x-8 gap-y-3 sm:grid-cols-2">
        <div data-option="cameras.videoMode" class="p-1" :class="{ lit: lit('videoMode') }">
          <label for="mode" class="text-lg">Resolution</label>
          <USelect id="mode" :model-value="modes.findIndex(({ mode }) => sameMode(mode, draft.videoMode))" :items="modes" :disabled="racing" size="xl" class="w-full" @update:model-value="chooseMode(modes[Number($event)]!.mode)" />
          <p class="mt-1 text-base text-toned" role="status">
            {{ choicesProblem ?? (!choices ? racing ? 'The choices come after this race.' : 'Asking the camera what it can do' : sendTo ? 'Match what the sender sends.' : 'Larger is clearer. Smaller is easier on the PC.') }}
          </p>
        </div>
        <div data-option="cameras.flipMirrored" class="space-y-2 p-1" :class="{ lit: lit('flipMirrored') }">
          <USwitch :model-value="flipped" label="Turn it upside down" size="xl" :disabled="racing" @update:model-value="flip($event, mirrored)" />
          <USwitch :model-value="mirrored" label="Mirror it, left to right" size="xl" :disabled="racing" @update:model-value="flip(flipped, $event)" />
        </div>
      </div>
      <FormOptions class="mt-3" :options="options" :form-for="() => form" :offers="offers" @change="(_, option, value) => draft[option.field.name] = value" />
    </section>

    <div class="save">
      <UButton size="xl" :disabled="racing || overtaken" :loading="marks.cameras?.state === 'saving'" @click="save">
        Save camera
      </UButton>
      <UButton size="xl" color="neutral" variant="subtle" @click="close">
        {{ dirty ? 'Cancel' : 'Back' }}
      </UButton>
      <p class="min-w-0 flex-1 basis-60 text-toned" role="status">
        <template v-if="racing">
          Cameras can't be changed while a race is being flown.
        </template>
        <template v-else-if="overtaken">
          The cameras were changed somewhere else, so this can't be saved over them. <button type="button" class="cursor-pointer text-white underline underline-offset-4" @click="emit('again')">
            Start again from how it is now
          </button>
        </template>
        <template v-else-if="taken.length">
          Saving {{ taken.join(', and ') }}.
        </template>
        <template v-else-if="dirty">
          Every picture stops for a few seconds when you save.
        </template>
      </p>
      <SaveMark v-if="marks.cameras?.state === 'failed'" :mark="marks.cameras" />
    </div>
    <AskFirst v-model="question" />
  </div>
</template>

<style scoped>
h3 {
  font-weight: 600;
  font-size: 1.4rem;
}

.lit {
  outline: 2px solid var(--color-coral-500);
  outline-offset: 4px;
}

.layout {
  display: flex;
  gap: 0.6rem;
  align-items: center;
  min-height: 3rem;
  padding: 0.3rem 0.7rem;
  background: var(--color-night-900);
  cursor: pointer;
}

.layout b {
  font-size: 1.3rem;
}

.grid-icon {
  display: grid;
  gap: 2px;
  width: 2.6rem;
  height: 1.6rem;
}

.grid-icon i {
  background: currentcolor;
  opacity: 0.55;
}

.channel {
  display: flex;
  gap: 0.6rem;
  align-items: center;
  min-width: 0;
  min-height: 2.6rem;
  padding-right: 0.5rem;
  background: var(--color-night-900);
  text-align: left;
  cursor: pointer;
}

.channel b {
  display: grid;
  flex-shrink: 0;
  place-items: center;
  align-self: stretch;
  min-width: 2.8rem;
  padding: 0 0.5rem;
}

.channel small {
  color: var(--color-night-200);
  font-size: 1rem;
}

:is(.layout, .channel):hover:not(:disabled, [aria-pressed='true']) {
  background: var(--color-night-700);
}

:is(.layout, .channel)[aria-pressed='true'] {
  background: #ffffff;
  color: var(--color-night-950);
}

.channel[aria-pressed='true'] small {
  color: var(--color-night-800);
}

.sides {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 20rem;
  gap: 1.5rem;
  align-items: start;
}

/* As large as fits beside the choices without scrolling away from them. */
.stage-box {
  width: min(100%, calc(64dvh * var(--ratio)));
}

.part {
  position: absolute;
  border: 3px solid var(--color);
  text-align: left;
  cursor: pointer;
}

.part.loose {
  cursor: move;
  touch-action: none;
}

.part > span {
  position: absolute;
  top: 0;
  left: 0;
  max-width: 100%;
  overflow: hidden;
  padding: 0 0.5rem;
  background: var(--color);
  color: var(--ink);
  font-weight: 700;
  font-size: 1.3rem;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.part.on {
  z-index: 1;
  outline: 4px solid #ffffff;
  outline-offset: -1px;
}

.part:focus-visible {
  box-shadow: inset 0 0 0 4px var(--color-night-950);
}

.corner {
  position: absolute;
  right: -3px;
  bottom: -3px;
  width: 1.6rem;
  height: 1.6rem;
  background: #ffffff;
  clip-path: polygon(100% 0, 100% 100%, 0 100%);
  cursor: nwse-resize;
  touch-action: none;
}

.number {
  width: 100%;
  min-height: 2.5rem;
  padding: 0 0.5rem;
  border: 1px solid var(--color-night-600);
  background: var(--color-night-950);
  color: #ffffff;
  font-size: 1.2rem;
}

.save {
  position: sticky;
  bottom: 0;
  z-index: 10;
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem 0.75rem;
  align-items: center;
  margin-top: 1rem;
  padding: 0.75rem 0;
  border-top: 1px solid var(--color-night-600);
  background: var(--color-night-950);
}

/* Above the bar that offers a restart. */
:global(.hall:has(> .bar) .save) {
  bottom: 3.7rem;
}
</style>
