<script setup lang="ts">
import type { Pilot, RoundTotals, Seed } from '~/lib/api-types'
import type { RoundStory } from '~/lib/meeting'
import { cuts, fromPoints, fromSeeds, hasPlaces, qualifying, rank } from '~/lib/rounds'

// Everyone, the best of them, or whoever is ticked. Always in order of the ranking, which is what seeds a format.
const props = defineProps<{ round: RoundStory, rounds: RoundStory[], /** Who can be ticked. */ pilots: Pilot[], /** Who "everyone" is. */ usual: string[], usualName: string }>()
const chosen = defineModel<string[]>({ required: true })
const ready = defineModel<boolean>('ready', { default: false })

const from = computed(() => qualifying(props.rounds, props.round))
const by = ref<'laps' | 'points'>(hasPlaces(props.round.round.eventType) ? 'points' : 'laps')
const laps = useResource<Seed[]>(() => by.value === 'laps' ? `stages/seeding?pilots=all&round=${from.value.map(({ round }) => round.id).join()}` : null, 15000)
const points = useResource<RoundTotals>(() => by.value === 'points' ? `rounds/${props.round.round.id}/totals?by=Points` : null, 15000)
const order = computed(() => by.value === 'laps' ? laps.data.value && fromSeeds(laps.data.value) : points.data.value && fromPoints(points.data.value))
const problem = computed(() => by.value === 'laps' ? laps.error.value : points.error.value)
const ranked = computed(() => rank(props.pilots, order.value ?? []))
const usual = computed(() => new Set(props.usual))
const regulars = computed(() => ranked.value.filter(({ id }) => usual.value.has(id)))
const unranked = computed(() => !!order.value && !ranked.value.some(({ detail }) => detail))
/** Nobody has points before the first race, but they may have qualified. */
const asked = ref(false)
watch(unranked, (none) => {
  if (none && by.value === 'points' && !asked.value) by.value = 'laps'
})

/** A number of the best, everyone, or the ones ticked. */
const pick = ref<number | 'all' | 'ticks'>('all')
const ticked = ref(new Set(props.usual))
const going = computed(() => pick.value === 'ticks' ? ranked.value.filter(({ id }) => ticked.value.has(id)).map(({ id }) => id) : regulars.value.slice(0, pick.value === 'all' ? undefined : pick.value).map(({ id }) => id))
// The same pilots in a new list would have the dialog drawn again, which makes a new list.
watch(() => going.value.join(), () => chosen.value = going.value, { immediate: true })
watch(order, () => ready.value = !!order.value, { immediate: true })

function startTicking(): void {
  ticked.value = new Set(chosen.value)
  pick.value = 'ticks'
}
function tick(id: string): void {
  const next = new Set(ticked.value)
  if (!next.delete(id)) next.add(id)
  ticked.value = next
}
</script>

<template>
  <fieldset>
    <legend class="text-xl font-semibold">
      Who flies
    </legend>
    <div class="mt-1 flex flex-wrap gap-1">
      <button type="button" class="chip" :aria-pressed="pick === 'all'" @click="pick = 'all'">
        {{ usualName }} ({{ regulars.length }})
      </button>
      <button v-for="size in cuts(regulars.length)" :key="size" type="button" class="chip" :aria-pressed="pick === size" @click="pick = size">
        Top {{ size }}
      </button>
      <button type="button" class="chip" :aria-pressed="pick === 'ticks'" @click="startTicking">
        {{ pick === 'ticks' ? `Chosen (${chosen.length})` : 'Choose' }}
      </button>
    </div>
    <div class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-toned">
      <label class="flex items-center gap-2">
        Ranked by
        <select v-model="by" @change="asked = true" class="h-9 border border-night-600 bg-night-900 px-2 text-lg text-white">
          <option value="laps">best laps in a row</option>
          <option value="points">points</option>
        </select>
      </label>
      <span v-if="problem" role="alert" class="font-semibold text-coral-400">The ranking can't be read. {{ problem }}</span>
      <span v-else-if="unranked">Nobody has {{ by === 'laps' ? 'a time' : 'points' }} yet, so they are in the event's order.</span>
      <span v-else-if="order && by === 'laps'">From {{ from.map(({ name }) => name).join(', ') }}</span>
    </div>
    <ol v-if="pick === 'ticks'" class="people" tabindex="0" aria-label="Pilots, best first">
      <li v-for="(pilot, i) in ranked" :key="pilot.id">
        <label>
          <input type="checkbox" :checked="ticked.has(pilot.id)" @change="tick(pilot.id)">
          <span class="text-night-300">{{ i + 1 }}</span>
          <span class="truncate font-semibold">{{ pilot.name }}</span>
          <span class="ml-auto text-toned">{{ pilot.detail ?? '–' }}</span>
        </label>
      </li>
    </ol>
    <p v-else-if="pick !== 'all'" class="mt-1 line-clamp-3 text-toned">
      {{ regulars.slice(0, pick).map(pilot => pilot.name).join(', ') }}
    </p>
  </fieldset>
</template>

<style scoped>
.chip {
  min-height: 2.75rem;
  padding: 0 0.9rem;
  background: var(--color-night-800);
  font-weight: 600;
  font-size: 1.2rem;
  cursor: pointer;
}

.chip:hover {
  background: var(--color-night-700);
}

.chip[aria-pressed='true'] {
  background: #ffffff;
  color: var(--color-night-950);
}

.people {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr));
  gap: 2px 0.5rem;
  max-height: 17rem;
  margin-top: 0.5rem;
  overflow-y: auto;
}

.people label {
  display: flex;
  gap: 0.6rem;
  align-items: center;
  min-height: 2.5rem;
  padding: 0 0.7rem;
  background: var(--color-night-800);
  font-size: 1.15rem;
  cursor: pointer;
}

.people input {
  flex-shrink: 0;
  width: 1.25rem;
  height: 1.25rem;
  accent-color: var(--color-coral-500);
}
</style>
