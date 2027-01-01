<script setup lang="ts">
import type { Detection, Race } from '~/lib/api-types'
import { api } from '~/lib/api'
import { addAt, differs, effects, isEmpty, noDraft, parseRaceTime, type Row, rowsFor, SAME_MS, split, standing, type Suggestion, suggest, toggle, toSend, usualLap, withDraft } from '~/lib/lap-fixing'
import { formatLap } from '~/lib/race-state'

// The crossings of each pilot in a race, to put right. Nothing changes before Save, and the effect is shown first. Key this by race.
const props = defineProps<{ raceId: string }>()
const emit = defineEmits<{ saved: [] }>()
const { event, channelColors, heard, reread } = useFeed()
const { busy, problem, edit } = useEdit()
const path = `races/${encodeURIComponent(props.raceId)}`
const race = useResource<Race>(path, 5000)
const crossings = useResource<Detection[]>(`${path}/detections`, 5000)
watch(heard, () => {
  void race.refresh()
  void crossings.refresh()
})

const draft = ref(noDraft())
const all = computed(() => crossings.data.value ?? [])
const drafted = computed(() => withDraft(all.value, draft.value))
const stand = (list: Detection[]): ReturnType<typeof standing> | null => race.data.value && event.value ? standing(race.data.value, list, event.value.channels, channelColors.value) : null
const before = computed(() => stand(withDraft(all.value, noDraft())))
const after = computed(() => stand(drafted.value))

const hints = computed(() => new Map(before.value?.pilots.map(({ id }) => [id, suggest(rowsFor(id, drafted.value, draft.value), usualLap(id, drafted.value))])))
const chosen = ref<string | null>(null)
/** The first pilot with something that looks wrong, or else the first. */
const pilot = computed(() => before.value?.pilots.find(({ id }) => id === chosen.value) ?? null)
watch(before, (now) => {
  if (now && !pilot.value) chosen.value = (now.pilots.find(({ id }) => hints.value.get(id)?.length) ?? now.pilots[0])?.id ?? null
}, { immediate: true })
const rows = computed(() => pilot.value ? rowsFor(pilot.value.id, drafted.value, draft.value) : [])
const hintOf = (row: Row): Suggestion | undefined => pilot.value ? hints.value.get(pilot.value.id)?.find(({ id }) => id === row.id) : undefined
/** How many laps a long one may be. 0 when it isn't that. */
function partsOf(row: Row): number {
  const hint = hintOf(row)
  return hint?.kind === 'split' ? hint.parts : 0
}

const time = ref('')
const wrongTime = ref<string | null>(null)
function add(): void {
  const atMs = parseRaceTime(time.value)
  if (atMs === null) wrongTime.value = 'Write it as minutes and seconds, such as 1:05.20'
  else if (rows.value.some(row => row.valid && Math.abs(row.atMs - atMs) < SAME_MS)) wrongTime.value = 'There is a crossing at that time already'
  else if (pilot.value) {
    draft.value = addAt(draft.value, pilot.value.id, atMs)
    time.value = ''
    wrongTime.value = null
  }
}

const results = computed(() => race.data.value?.state === 'finished' ? race.data.value.results : [])
const effect = computed(() => before.value && after.value && !isEmpty(draft.value) ? effects(before.value, after.value, results.value) : [])
const byHand = computed(() => !!before.value && differs(before.value, results.value))

async function save(): Promise<void> {
  let done = 0
  const pilots = before.value?.pilots.map(({ id }) => id) ?? []
  const made = await edit(async () => {
    for (const id of pilots) {
      const { back, correction, early } = toSend(id, all.value, draft.value)
      for (const crossing of back) {
        await api.write('PATCH', `${path}/detections/${crossing}`, { valid: true })
        draft.value = { ...draft.value, back: draft.value.back.filter(other => other !== crossing) }
        done++
      }
      for (const raceTimeMs of early) {
        await api.write('POST', `${path}/laps`, { pilot: id, raceTimeMs })
        draft.value = { ...draft.value, added: draft.value.added.filter(item => item.pilotId !== id || item.atMs !== raceTimeMs) }
        done++
      }
      if (correction) {
        await api.write('POST', `${path}/lap-corrections`, correction)
        draft.value = { ...draft.value, out: draft.value.out.filter(other => !correction.invalidate.includes(other)), added: draft.value.added.filter(item => item.pilotId !== id) }
        done++
      }
    }
  })
  await Promise.all([race.refresh(), crossings.refresh()])
  if (!made && done) problem.value = `Some of it was saved. What is left is still marked. ${problem.value}`
  if (done) {
    reread()
    emit('saved')
  }
}
const loading = computed(() => race.error.value ?? crossings.error.value ?? 'Reading the crossings')
</script>

<template>
  <p v-if="!before || !crossings.data.value" role="status" class="py-4 text-xl text-toned">
    {{ loading }}
  </p>
  <p v-else-if="!before.pilots.length" class="py-4 text-xl">
    Nobody is in this race
  </p>
  <div v-else class="space-y-4">
    <div class="flex flex-wrap gap-1" role="group" aria-label="Pilot">
      <button v-for="item in before.pilots" :key="item.id" type="button" class="pilot" :aria-pressed="item.id === pilot?.id" @click="chosen = item.id">
        <i :style="{ background: item.color }" />
        <span class="truncate">{{ item.name }}</span>
        <b v-if="hints.get(item.id)?.length" class="mark" :title="`${hints.get(item.id)!.length} to look at`">{{ hints.get(item.id)!.length }}<span class="sr-only"> to look at</span></b>
      </button>
    </div>

    <ol v-if="rows.length" class="space-y-0.5 sm:max-h-[42vh] sm:overflow-y-auto" tabindex="0" :aria-label="`Crossings of ${pilot?.name}`">
      <li v-for="row in rows" :key="row.id" class="row" :class="{ off: !row.valid, changed: row.change }">
        <span class="number">{{ row.lap === null ? '–' : row.lap === 0 ? 'Start' : `Lap ${row.lap}` }}</span>
        <b class="time">{{ row.ms === null ? 'Doesn\'t count' : formatLap(row.ms) }}</b>
        <span class="at">at {{ formatLap(row.atMs) }}<template v-if="row.change"> · {{ { out: 'taken out', back: 'put back', added: 'added' }[row.change] }}</template></span>
        <UButton size="lg" color="neutral" variant="subtle" :disabled="busy" @click="draft = toggle(draft, row)">
          {{ row.change ? 'Undo' : row.valid ? 'Take out' : 'Put back' }}
        </UButton>
        <p v-if="hintOf(row)" class="hint">
          <template v-if="!partsOf(row)">
            This may be a false crossing: it makes a lap of only {{ formatLap(hintOf(row)!.ms) }}.
          </template>
          <template v-else>
            This is about {{ partsOf(row) }} usual laps. The timer may have missed {{ partsOf(row) === 2 ? 'a crossing' : `${partsOf(row) - 1} crossings` }}.
            <button type="button" class="underline underline-offset-4" :disabled="busy" @click="draft = split(draft, pilot!.id, row, partsOf(row))">
              Split it in {{ partsOf(row) }}
            </button>
          </template>
        </p>
      </li>
    </ol>
    <p v-else class="text-xl text-toned">
      No crossings of {{ pilot?.name }} yet
    </p>

    <form class="flex flex-wrap items-center gap-2" @submit.prevent="add">
      <label class="flex items-center gap-2 text-lg">
        Missed one at
        <input v-model="time" inputmode="decimal" placeholder="1:05.20" class="h-10 w-28 border border-night-400 bg-night-950 px-2 text-lg" @input="wrongTime = null">
      </label>
      <UButton type="submit" size="lg" color="neutral" variant="subtle" :disabled="busy || !time.trim()">
        Add
      </UButton>
      <span v-if="wrongTime" role="alert" class="font-semibold text-coral-400">{{ wrongTime }}</span>
      <span v-else class="text-toned">On the same clock as the times above</span>
    </form>

    <div v-if="!isEmpty(draft)" class="border-l-4 border-white bg-night-800 px-4 py-3">
      <p class="text-lg font-semibold">
        What changes
      </p>
      <ul v-if="effect.length" role="status">
        <li v-for="item in effect" :key="item.id" class="flex flex-wrap items-baseline gap-x-3 text-lg">
          <b><i class="mr-2 inline-block h-4 w-2" :style="{ background: item.color }" />{{ item.name }}</b>
          <span v-for="fact in item.facts" :key="fact.to"><span class="text-toned">{{ fact.from }} →</span> {{ fact.to }}</span>
        </li>
      </ul>
      <p v-else role="status" class="text-toned">
        Nobody's place, laps or best lap.
      </p>
      <p v-if="byHand" class="mt-1 font-semibold text-coral-300">
        The saved result isn't what the laps say, so it may have been set by hand. Saving works it out again from the laps.
      </p>
    </div>
    <EditProblem :text="problem" />
    <div class="sticky -bottom-4 -mb-4 flex flex-wrap gap-2 bg-night-950 pt-2 pb-4 sm:-bottom-6 sm:-mb-6 sm:pb-6">
      <UButton size="xl" :disabled="busy || isEmpty(draft)" @click="save">
        {{ busy ? 'Saving' : 'Save' }}
      </UButton>
      <UButton v-if="!isEmpty(draft)" size="xl" color="neutral" variant="subtle" :disabled="busy" @click="draft = noDraft()">
        Undo all
      </UButton>
    </div>
  </div>
</template>

<style scoped>
.pilot {
  display: flex;
  gap: 0.5rem;
  align-items: center;
  max-width: 14rem;
  min-height: 2.75rem;
  padding: 0 0.7rem 0 0;
  background: var(--color-night-800);
  font-weight: 600;
  font-size: 1.15rem;
  cursor: pointer;
}

.pilot i {
  align-self: stretch;
  flex-shrink: 0;
  width: 0.6rem;
}

.pilot:hover {
  background: var(--color-night-700);
}

.pilot[aria-pressed='true'] {
  background: #ffffff;
  color: var(--color-night-950);
}

.mark {
  min-width: 1.5rem;
  background: var(--color-coral-500);
  color: var(--color-night-950);
  text-align: center;
}

.row {
  display: grid;
  grid-template-columns: 3.8rem 6.2rem minmax(0, 1fr) auto;
  gap: 0 0.7rem;
  align-items: center;
  min-height: 2.75rem;
  padding: 0.25rem 0.5rem 0.25rem 0.8rem;
  background: var(--color-night-800);
  font-size: 1.15rem;
}

.row.off .time {
  color: var(--color-night-300);
  font-weight: 400;
  font-size: 1rem;
}

.row.changed {
  background: var(--color-night-600);
}

.time {
  font-size: 1.35rem;
}

.number,
.at {
  color: var(--color-night-200);
}

.hint {
  grid-column: 1 / -1;
  padding-bottom: 0.2rem;
  color: var(--color-coral-300);
}

.hint button {
  color: #ffffff;
  font-weight: 600;
  cursor: pointer;
}

@media (max-width: 480px) {
  .row {
    grid-template-columns: 3.4rem minmax(0, 1fr) auto;
  }

  .at {
    grid-row: 2;
    grid-column: 2;
    font-size: 1rem;
  }
}
</style>
