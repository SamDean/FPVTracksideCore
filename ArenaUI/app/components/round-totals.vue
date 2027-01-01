<script setup lang="ts">
import type { RoundTotals, TotalBy } from '~/lib/api-types'
import { api } from '~/lib/api'
import type { RoundStory } from '~/lib/meeting'
import { formatTotal, isTimed, TOTALS, totalRule } from '~/lib/rounds'

const props = defineProps<{ round: RoundStory, rounds: RoundStory[] }>()
const { canControl } = useFeed()
const { busy, problem, edit } = useEdit()
/** Null is whatever was chosen for the stage. */
const by = ref<TotalBy | null>(null)
const { data, error } = useResource<RoundTotals>(() => `rounds/${props.round.round.id}/totals${by.value ? `?by=${by.value}` : ''}`, 10000)
/** The last table stays until the next has been read. */
const shown = shallowRef<RoundTotals | null>(null)
watch(data, next => shown.value = next ?? shown.value)
const now = computed(() => by.value ?? shown.value?.by)
const names = computed(() => new Map(props.rounds.map(({ round, name }) => [round.id, name])))
const perRound = computed(() => !!shown.value && !isTimed(shown.value.by))
const brackets = computed(() => shown.value?.pilots.some(({ bracket }) => bracket) ?? false)
const saved = ref<TotalBy | null>(null)

async function save(): Promise<void> {
  const chosen = now.value
  if (chosen && await edit(async () => void await api.write('PUT', `rounds/${props.round.round.id}/totals`, { by: chosen }))) saved.value = chosen
}
</script>

<template>
  <div class="space-y-3">
    <div class="flex flex-wrap gap-0.5" role="group" aria-label="What to add up">
      <button v-for="item in TOTALS" :key="item.by" type="button" class="by" :aria-pressed="item.by === now" @click="by = item.by">
        {{ item.label }}
      </button>
    </div>
    <p v-if="!shown" role="status" class="py-4 text-xl text-toned">
      {{ error ?? 'Adding it up' }}
    </p>
    <template v-else>
      <p class="text-toned">
        {{ totalRule(shown) }}
      </p>
      <p v-if="!shown.pilots.length" class="py-4 text-xl">
        Nothing to add up yet
      </p>
      <div v-else class="max-h-[58vh] overflow-auto" tabindex="0" role="region" aria-label="Totals">
        <table class="data-table text-lg">
          <thead>
            <tr>
              <th scope="col" class="start">
                <span class="sr-only">Place</span>
              </th>
              <th scope="col" class="start">
                Pilot
              </th>
              <th v-if="brackets" scope="col" class="start">
                Bracket
              </th>
              <th scope="col">
                {{ isTimed(shown.by) ? 'Time' : 'Total' }}
              </th>
              <template v-if="perRound">
                <th v-for="item in shown.rounds" :key="item.id" scope="col">
                  {{ names.get(item.id) ?? item.name ?? item.number }}
                </th>
              </template>
            </tr>
          </thead>
          <tbody>
            <tr v-for="pilot in shown.pilots" :key="pilot.pilotId">
              <td class="start">
                <b>{{ pilot.position }}</b>
              </td>
              <th scope="row" class="name start">
                {{ pilot.name }}
              </th>
              <td v-if="brackets" class="start">
                {{ pilot.bracket }}
              </td>
              <td><b class="text-xl">{{ formatTotal(shown.by, pilot) }}</b></td>
              <template v-if="perRound">
                <td v-for="(count, i) in pilot.perRound" :key="i" class="text-night-200">
                  {{ count ?? '–' }}
                </td>
              </template>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-if="canControl && shown.pilots.length && round.round.stage" class="flex flex-wrap items-center gap-3">
        <UButton size="lg" color="neutral" variant="subtle" :disabled="busy || saved === now" @click="save">
          {{ saved === now ? 'Showing in FPVTrackside' : 'Show these in FPVTrackside too' }}
        </UButton>
        <span class="text-toned">On its own rounds screen, after these rounds.</span>
      </div>
      <EditProblem :text="problem" />
    </template>
  </div>
</template>

<style scoped>
.by {
  min-height: 2.75rem;
  padding: 0 0.9rem;
  background: var(--color-night-800);
  font-weight: 600;
  font-size: 1.15rem;
  cursor: pointer;
}

.by:hover {
  background: var(--color-night-700);
}

.by[aria-pressed='true'] {
  background: #ffffff;
  color: var(--color-night-950);
}

thead th {
  position: sticky;
  top: 0;
  background: var(--color-night-950);
}

.name {
  max-width: 14rem;
  overflow: hidden;
  background: var(--color-night-900);
  color: #ffffff;
  font-weight: 600;
  text-overflow: ellipsis;
}
</style>
