<script setup lang="ts">
import type { Question } from '~/components/ask-first.vue'
import type { Network } from '~/components/sharing-panel.vue'
import { api, ApiError } from '~/lib/api'
import type { CameraState } from '~/lib/api-types'
import { type CameraChoices, type CameraValues, cameraNames, modeText, newPart, NOBODY, pickMode } from '~/lib/cameras'
import { cameraId } from '~/lib/live-video'
import type { ListInfo, ListItem } from '~/lib/settings'

// Plug it in, see its picture, say who is in it. The result is checked at the top.
const props = defineProps<{ list: ListInfo, network: Network | null }>()

const ASK_MS = 60000
const CHOICES_MS = 30000
const START_MS = 12000

const { cameras, lookAgain } = useCameras()
const { videoFor } = useVideo()
const { marks, changeList } = useSettings()
const { racing, quietly } = useFeed()
const { items, names, channels, places, channelChoices, valuesOf, labelOf } = useCameraSetup()
const route = useRoute()
const question = shallowRef<Question | null>(null)

const big = ref(false)
const query = matchMedia('(min-width: 1024px)')
const measure = (): void => void (big.value = query.matches)
measure()
query.addEventListener('change', measure)
onScopeDispose(() => query.removeEventListener('change', measure))

const editing = ref<{ key: number, part: number } | null>(null)
watch([() => route.query.option, () => items.value.length] as const, ([wanted]) => {
  if (String(wanted).startsWith('cameras.') && items.value.length && big.value && !editing.value) editing.value = { key: 0, part: 0 }
}, { immediate: true })
/** Counts up to open the same camera afresh. */
const opens = ref(0)
const edited = computed(() => editing.value && items.value.find(item => item.key === editing.value!.key))

// ───────────────────────── how it is going ─────────────────────────

/** Saving starts every camera again, so for a moment none of them answering is right. */
const starting = ref(false)
let started: ReturnType<typeof setTimeout> | undefined
function restarted(): void {
  starting.value = true
  clearTimeout(started)
  started = setTimeout(() => starting.value = false, START_MS)
  lookAgain()
}
onScopeDispose(() => clearTimeout(started))

const stateOf = (item: ListItem): CameraState | undefined => cameras.value.find(camera => camera.key === item.key)
function statusOf(item: ListItem): string {
  const state = stateOf(item)
  if (state?.connected) return `✓ Connected${state.width ? `, ${state.width} × ${state.height}` : ''}${state.frameRate >= 1 ? `, ${Math.round(state.frameRate)} a second` : ''}${state.recording ? ', recording' : ''}`
  if (isStream(item)) return 'Waiting for the stream'
  if (starting.value) return 'Starting'
  return !state ? 'Checking' : '✕ Not connected. Check that it is plugged in and no other program is using it.'
}
/** Where a stream has to be sent: this PC, as other devices know it. */
function sendTo(item: ListItem): string | null {
  const url = valuesOf(item).uRL
  if (!url) return null
  const host = props.network?.addresses[0]?.match(/\/\/([^:/]+)/)?.[1]
  return url.replace('0.0.0.0', host ?? 'localhost')
}

const check = computed(() => channels.value.map(({ channel, value, label, color, ink }) => {
  const where = places.value.get(value) ?? []
  const camera = items.value.find(item => item.key === where[0]?.camera)
  const seen = !!videoFor(channel.id)
  const text = where.length > 1
    ? `In ${where.length} places: ${where.map(at => `${names.value[at.camera]} part ${at.part + 1}`).join(', ')}`
    : !camera ? 'Not in any picture' : seen ? '✓ Picture' : starting.value ? 'Starting' : stateOf(camera)?.connected ? 'No picture yet' : 'Camera not connected'
  return { id: channel.id, label, color, ink, where: where[0], text, good: seen && where.length === 1 }
}))
const good = computed(() => check.value.filter(({ good: ok }) => ok).length)

// ───────────────────────── finding and adding ─────────────────────────

const found = shallowRef<ListItem[] | null>(null)
const looking = ref(false)
const lookProblem = ref<string | null>(null)
const isStream = (item: ListItem): boolean => !!valuesOf(item).uRL
const devices = computed(() => (found.value ?? []).filter(item => !isStream(item)))
const streams = computed(() => (found.value ?? []).filter(isStream))
const deviceNames = computed(() => cameraNames(devices.value.map(({ title }) => title)))

/** FPVTrackside answers nobody else while it searches or asks a camera, so that isn't taken for trouble. */
async function look(): Promise<void> {
  if (looking.value) return
  looking.value = true
  lookProblem.value = null
  try {
    found.value = await quietly(() => api.get<ListItem[]>('settings-lists/cameras/available', undefined, ASK_MS))
  }
  catch (error) {
    lookProblem.value = error instanceof ApiError ? error.message : String(error)
  }
  looking.value = false
}
// Asking can disturb cameras that are filming a race.
watch([racing, big] as const, ([now, large]) => !now && large && !found.value && void look(), { immediate: true })

const adding = ref<string | null>(null)
const addProblem = ref<string | null>(null)
/** Saved at once, because there is no picture before that. Each gets the next channel nobody has. */
async function add(chosen: ListItem[]): Promise<void> {
  addProblem.value = null
  const free = channels.value.filter(({ value }) => !places.value.has(value)).map(({ channel }) => channel.id)
  const made: ListItem[] = []
  try {
    for (const [i, item] of chosen.entries()) {
      adding.value = `Asking ${chosen.length > 1 ? `camera ${i + 1} of ${chosen.length}` : 'it'} what it can do`
      const { videoMode = [], channel = [] } = await quietly(() => api.write<CameraChoices>('POST', 'settings-lists/cameras/choices', { from: item.from, values: {} }, CHOICES_MS))
      if (channel.length) channelChoices.value = channel
      const mode = pickMode(videoMode, !isStream(item) && chosen.length + items.value.filter(other => !isStream(other)).length > 1)
      const id = free.shift()
      const values: Partial<CameraValues> = {
        ...(mode ? { videoMode: mode } : {}),
        splits: 'SingleChannel',
        videoBounds: [newPart({ x: 0, y: 0, width: 1, height: 1 }, channels.value.find(one => one.channel.id === id)?.value ?? NOBODY)],
      }
      made.push({ from: item.from, type: item.type, title: item.title, values })
    }
    adding.value = 'Adding'
    const went = await changeList(props.list, chosen.length > 1 ? `${chosen.length} cameras added` : `${cameraNames([chosen[0]!.title])[0]} added`, all => [...all, ...made], all => all.slice(0, all.length - made.length))
    if (went) {
      found.value = (found.value ?? []).filter(item => !chosen.includes(item))
      restarted()
      if (chosen.length === 1) editing.value = { key: items.value.at(-1)!.key!, part: 0 }
      window.scrollTo({ top: 0 })
    }
  }
  catch (error) {
    addProblem.value = error instanceof ApiError ? error.message : String(error)
  }
  adding.value = null
  // What was found is only good until the next look, here or on another screen.
  void look()
}

function remove(item: ListItem): void {
  const name = names.value[item.key!]!
  question.value = {
    title: `Remove ${name}?`,
    text: 'Its channels have no picture after this. While it is plugged in you can add it again, but you would set it up from the start.',
    yes: 'Remove',
    async act() {
      if (!await changeList(props.list, `${name} removed`, all => all.filter(other => other.key !== item.key), null, item)) return
      restarted()
      void look()
    },
  }
}
function done(saved: boolean): void {
  editing.value = null
  if (saved) restarted()
  window.scrollTo({ top: 0 })
}
</script>

<template>
  <CameraEditor v-if="edited && big" :key="`${edited.key} ${opens}`" :list="list" :item="edited" :state="stateOf(edited)" :status="statusOf(edited)" :send-to="sendTo(edited)" :start-at="editing!.part" @done="done(false)" @saved="done(true)" @again="opens++" />
  <div v-else class="space-y-8">
    <section v-if="items.length && channels.length" aria-labelledby="check">
      <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h2 id="check" role="status" class="text-2xl font-semibold">
          {{ good === check.length ? `All ${check.length} channels have a picture` : `${good} of ${check.length} channels have a picture` }}
        </h2>
        <UButton v-if="good" size="lg" :color="good === check.length ? 'primary' : 'neutral'" :variant="good === check.length ? 'solid' : 'subtle'" to="/">
          See it on Live
        </UButton>
        <p v-if="starting && good < check.length" class="text-toned">
          The cameras are starting.
        </p>
      </div>
      <ul class="check mt-3">
        <li v-for="tile in check" :key="tile.id">
          <component :is="tile.where && big ? 'button' : 'div'" class="tile" :type="tile.where && big ? 'button' : undefined" :style="{ borderColor: tile.color }" :aria-label="tile.where && big ? `${tile.label}, ${tile.text}. Change` : undefined" @click="tile.where && big && (editing = { key: tile.where.camera, part: tile.where.part })">
            <span class="flex aspect-video items-center justify-center overflow-hidden bg-black"><CameraPicture v-if="tile.where" :id="tile.id" :within="16 / 9" /></span>
            <span class="flex"><b :style="{ background: tile.color, color: tile.ink }">{{ tile.label }}</b><span class="grow px-2 py-0.5 text-base leading-tight" :class="tile.good ? 'text-toned' : 'text-coral-400'">{{ tile.text }}</span></span>
          </component>
        </li>
      </ul>
    </section>

    <section v-if="items.length" aria-labelledby="cameras">
      <h2 id="cameras" class="text-2xl font-semibold">
        {{ items.length === 1 ? 'Your camera' : `Your ${items.length} cameras` }}
      </h2>
      <ul class="cameras mt-3">
        <li v-for="item in items" :key="item.key" class="bg-night-900/70">
          <div class="flex aspect-video items-center justify-center overflow-hidden bg-black">
            <CameraPicture :id="cameraId(item.key!)" :within="16 / 9" :ratio="stateOf(item)?.width ? stateOf(item)!.width / stateOf(item)!.height : undefined">
              <template #none>
                <span v-if="sendTo(item) && !stateOf(item)?.connected">Send the stream to<b class="block text-xl text-white select-all">{{ sendTo(item) }}</b></span>
                <span v-else>{{ stateOf(item)?.connected ? 'The picture is on its way' : 'No picture' }}</span>
              </template>
              <i v-for="(part, i) in valuesOf(item).videoBounds" :key="i" class="piece" :style="{ left: `${part.relativeSourceBounds.x * 100}%`, top: `${part.relativeSourceBounds.y * 100}%`, width: `${part.relativeSourceBounds.width * 100}%`, height: `${part.relativeSourceBounds.height * 100}%`, borderColor: labelOf(part).color }"><b :style="{ background: labelOf(part).color, color: labelOf(part).ink }">{{ labelOf(part).text }}</b></i>
            </CameraPicture>
          </div>
          <div class="px-3 py-2">
            <h3 class="text-xl font-semibold wrap-anywhere">
              {{ names[item.key!] }}
            </h3>
            <p role="status" class="text-base leading-snug" :class="stateOf(item)?.connected || starting || !stateOf(item) ? 'text-toned' : 'text-coral-400'">
              {{ statusOf(item) }}
            </p>
            <div v-if="big" class="mt-2 flex gap-2">
              <UButton size="lg" color="neutral" variant="subtle" :aria-label="`Set up ${names[item.key!]}`" @click="editing = { key: item.key!, part: 0 }">
                Set up
              </UButton>
              <UButton size="lg" color="neutral" variant="subtle" :disabled="racing" :aria-label="`Remove ${names[item.key!]}`" @click="remove(item)">
                Remove
              </UButton>
            </div>
          </div>
        </li>
      </ul>
      <p v-if="items.some(isStream) && !network?.addresses.length" class="mt-2 text-toned">
        A stream from another device needs this PC's network address. <NuxtLink to="/settings/sharing" class="underline underline-offset-4">
          Share on the network
        </NuxtLink> to see it.
      </p>
    </section>
    <SaveMark :mark="marks.cameras" />

    <p v-if="!big" class="border-l-4 border-night-400 bg-night-900 px-3 py-2 text-xl">
      {{ items.length ? 'Adding and changing cameras needs a bigger screen. Use a laptop, or the FPVTrackside PC.' : 'No cameras yet. Adding one needs a bigger screen. Use a laptop, or the FPVTrackside PC.' }}
    </p>
    <section v-else aria-labelledby="add">
      <h2 id="add" class="text-2xl font-semibold">
        {{ items.length ? 'Add another' : 'No cameras yet. Add what is plugged in' }}
      </h2>
      <p class="max-w-[46rem] text-toned">
        Not sure if your video comes as one picture or several? Add what is here and look. If one picture holds several pilots, you say so next.
      </p>
      <p v-if="racing" class="mt-3 text-toned">
        Cameras can't be changed while a race is being flown.
      </p>
      <p v-if="adding" role="status" class="mt-3 flex items-center gap-2 text-xl">
        <UIcon name="i-lucide-loader-circle" class="size-5 motion-safe:animate-spin" /> {{ adding }}. This can take a few seconds.
      </p>
      <p v-else-if="addProblem" role="alert" class="mt-3 text-xl text-coral-400">
        Not added. {{ addProblem }}
      </p>
      <p v-if="looking && !found" role="status" class="mt-3 flex items-center gap-2 text-xl">
        <UIcon name="i-lucide-loader-circle" class="size-5 motion-safe:animate-spin" /> Looking for cameras
      </p>
      <template v-else>
        <p v-if="lookProblem" role="alert" class="mt-3 text-xl text-coral-400">
          The PC can't be searched. {{ lookProblem }}
        </p>
        <p v-else-if="found && !devices.length" class="mt-3 text-xl">
          Nothing {{ items.length ? 'else' : '' }} is plugged in. Plug in a camera or capture card, then look again. If another program such as OBS is using it, close that first.
        </p>
        <ul v-if="devices.length" class="mt-3 space-y-0.5">
          <li v-for="(item, i) in devices" :key="item.from!" class="flex flex-wrap items-center gap-3 bg-night-900/70 px-3 py-2">
            <span class="min-w-0 grow"><b class="text-xl font-semibold wrap-anywhere">{{ deviceNames[i] }}</b></span>
            <UButton size="lg" :color="devices.length > 1 ? 'neutral' : 'primary'" :variant="devices.length > 1 ? 'subtle' : 'solid'" :disabled="!!adding || looking || racing" :aria-label="`Add ${deviceNames[i]}`" @click="add([item])">
              Add
            </UButton>
          </li>
        </ul>
        <div class="mt-3 flex flex-wrap gap-2">
          <UButton v-if="devices.length > 1" size="xl" :disabled="!!adding || looking || racing" @click="add(devices)">
            Add all {{ devices.length }}
          </UButton>
          <UButton size="xl" color="neutral" variant="subtle" :loading="looking" :disabled="!!adding || racing" @click="look">
            Look again
          </UButton>
        </div>
        <div v-for="item in streams" :key="item.from!" class="mt-6 flex flex-wrap items-center gap-3">
          <p class="min-w-0 flex-1 basis-80">
            <b class="text-xl font-semibold">A stream over the network</b><br>
            <span class="text-toned">For video sent from OBS, a phone or another PC with RTMP. You get the address to send it to.</span>
          </p>
          <UButton size="lg" color="neutral" variant="subtle" :disabled="!!adding || looking || racing" @click="add([item])">
            Add a stream
          </UButton>
        </div>
      </template>
    </section>
    <AskFirst v-model="question" />
  </div>
</template>

<style scoped>
.check {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, max(8.5rem, 23%)), 1fr));
  gap: 0.5rem;
}

.tile {
  display: block;
  width: 100%;
  height: 100%;
  border-top: 4px solid;
  background: var(--color-night-900);
  text-align: left;
}

button.tile {
  cursor: pointer;
}

button.tile:hover {
  background: var(--color-night-700);
}

.tile b {
  display: grid;
  place-items: center;
  min-width: 2.6rem;
  padding: 0 0.5rem;
  font-size: 1.2rem;
}

.cameras {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 17rem), 1fr));
  gap: 0.75rem;
}

.piece {
  position: absolute;
  border: 2px solid;
  font-style: normal;
}

.piece b {
  position: absolute;
  top: 0;
  left: 0;
  max-width: 100%;
  overflow: hidden;
  padding: 0 0.3rem;
  font-size: 1rem;
  line-height: 1.25;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
