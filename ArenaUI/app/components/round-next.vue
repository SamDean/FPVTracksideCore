<script setup lang="ts">
import type { Pilot, RoundMade } from '~/lib/api-types'
import { api } from '~/lib/api'
import type { RoundStory } from '~/lib/meeting'
import { type How, isOver, kindName, KINDS, nextKind, pilotsIn, racers, WAYS } from '~/lib/rounds'

// The round after this one. One press for the usual ways; who goes through and the finer points are there for who wants them.
const props = defineProps<{ round: RoundStory, rounds: RoundStory[], pilots: Pilot[] }>()
const emit = defineEmits<{ made: [round: RoundMade] }>()
const { event } = useFeed()
const { busy, problem, edit } = useEdit()
const entrants = computed(() => racers(props.pilots))
const inRound = pilotsIn(props.round)
const usual = entrants.value.filter(({ id }) => inRound.has(id)).map(({ id }) => id)
const chosen = ref<string[]>(usual)
const ready = ref(false)
const all = computed(() => chosen.value.length === usual.length && chosen.value.every(id => usual.includes(id)))
const ways = computed(() => WAYS.filter(way => way.picks || all.value))
const newChannels = ref(false)
const races = ref('')
const off = ref(new Set<string>())
const stage = computed(() => props.round.round.makesRounds ? props.round.round.stage : null)
const over = computed(() => isOver(props.round, props.rounds))
/** Empty is whatever suits the way it is made. */
const kind = ref('')
const same = props.round.round.eventType
const kindFor = (how: How): string => kind.value || nextKind(how, same)

async function make(how: How | 'Continue'): Promise<void> {
  const way = WAYS.find(item => item.how === how)
  const count = Number.parseInt(races.value)
  const body = {
    how,
    ...way && how !== 'Final' && kindFor(way.how) !== same ? { eventType: kindFor(way.how) } : {},
    ...way?.picks ? { pilots: chosen.value, newChannels: newChannels.value, ...count > 0 ? { races: count } : {}, ...off.value.size ? { channels: event.value?.channels.filter(({ id }) => !off.value.has(id)).map(({ id }) => id) } : {} } : {},
  }
  await edit(async () => emit('made', await api.write<RoundMade>('POST', `rounds/${props.round.round.id}/next`, body)))
}
function toggle(id: string): void {
  const next = new Set(off.value)
  if (!next.delete(id)) next.add(id)
  off.value = next
}
</script>

<template>
  <div class="space-y-4">
    <div v-if="stage" class="space-y-2 bg-night-800 px-4 py-3">
      <p class="text-xl font-semibold">
        {{ over ? `${stage} is finished` : `This is part of ${stage}` }}
      </p>
      <p class="text-toned">
        {{ over ? 'Every race is flown. Only if a round is missing, ask for it here.' : 'A bracket makes its next round by itself once the results are in. Only if it doesn\'t, ask for it here.' }}
      </p>
      <UButton size="lg" color="neutral" variant="subtle" :disabled="busy" @click="make('Continue')">
        Make its next round now
      </UButton>
    </div>
    <EditProblem :text="problem" />
    <WhoGoes v-model="chosen" v-model:ready="ready" :round="round" :rounds="rounds" :pilots="entrants" :usual="usual" usual-name="Everyone in this round" />
    <ul class="grid gap-1 sm:grid-cols-2">
      <li v-for="way in ways" :key="way.how" class="contents">
        <button type="button" class="way" :disabled="busy || (way.picks && !chosen.length) || (!ready && (way.how === 'Ordered' || way.how === 'Seeded' || (way.picks && !all)))" @click="make(way.how)">
          <b>{{ way.name }}</b>
          <span>{{ way.text }}</span>
        </button>
      </li>
    </ul>
    <label class="flex flex-wrap items-center gap-2 text-lg">
      Flown as
      <select v-model="kind" class="h-10 border border-night-600 bg-night-900 px-2 text-lg">
        <option value="">{{ nextKind('Ordered', same) === same ? `${kindName(same)}, as now` : 'whatever suits' }}</option>
        <option v-for="item in KINDS" :key="item.value" :value="item.value">{{ item.label.toLowerCase() }}</option>
      </select>
      <span v-if="!kind && nextKind('Ordered', same) !== same" class="text-toned">Together and spread out make races. The others make another {{ kindName(same) }}.</span>
    </label>
    <details class="border border-night-700">
      <summary class="cursor-pointer px-3 py-2 text-lg font-semibold">
        Races and channels
      </summary>
      <div class="space-y-3 px-3 pb-3">
        <p class="text-toned">
          These are for mixing, together and spread out.
        </p>
        <label class="flex items-center gap-3 text-lg">
          Number of races
          <input v-model="races" type="number" min="1" max="100" placeholder="As few as fit" class="h-10 w-36 border border-night-400 bg-night-950 px-2">
        </label>
        <USwitch v-model="newChannels" size="xl" label="Move pilots to other channels" description="Otherwise they keep theirs where they can." />
        <div>
          <p class="text-lg">
            Channels to use
          </p>
          <div class="mt-1 flex flex-wrap gap-1">
            <button v-for="channel in event?.channels" :key="channel.id" type="button" class="min-h-10 min-w-12 cursor-pointer px-2 text-lg font-semibold" :class="off.has(channel.id) ? 'bg-night-900 text-night-400 line-through' : 'bg-night-600'" :aria-pressed="!off.has(channel.id)" @click="toggle(channel.id)">
              {{ channel.label }}
            </button>
          </div>
        </div>
      </div>
    </details>
  </div>
</template>

<style scoped>
.way {
  padding: 0.6rem 0.9rem;
  background: var(--color-night-700);
  text-align: left;
  cursor: pointer;
}

.way:hover {
  background: var(--color-night-600);
}

.way:disabled {
  opacity: 0.55;
  cursor: default;
}

.way b {
  display: block;
  font-size: 1.4rem;
  line-height: 1.2;
}

.way span {
  color: var(--color-night-200);
}
</style>
