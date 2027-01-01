<script setup lang="ts">
import type { Pilot, RoundFormat, RoundMade } from '~/lib/api-types'
import { api } from '~/lib/api'
import type { RoundStory } from '~/lib/meeting'
import { formatsFor, racers } from '~/lib/rounds'

// A bracket or another format, which then makes its own rounds as results come in.
const props = defineProps<{ round: RoundStory, rounds: RoundStory[], pilots: Pilot[] }>()
const emit = defineEmits<{ made: [round: RoundMade] }>()
const { busy, problem, edit } = useEdit()
const { data: formats, error } = useResource<RoundFormat[]>('rounds/formats', 60000)
const everyone = racers(props.pilots)
const everyoneIds = everyone.map(({ id }) => id)
const chosen = ref<string[]>(everyoneIds)
const ready = ref(false)
const search = ref('')
const picked = ref<string | null>(null)
const found = computed(() => formatsFor(formats.value ?? [], chosen.value.length, search.value))
const format = computed(() => found.value.shown.find(({ key }) => key === picked.value) ?? null)
const size = ({ pilots }: RoundFormat): string => pilots === null ? 'Any number' : pilots === chosen.value.length ? `${pilots} pilots, as you have` : `Up to ${pilots} pilots`

async function start(): Promise<void> {
  const key = format.value?.key
  if (key) await edit(async () => emit('made', await api.write<RoundMade>('POST', `rounds/${props.round.round.id}/format`, { format: key, pilots: chosen.value })))
}
</script>

<template>
  <div class="space-y-4">
    <WhoGoes v-model="chosen" v-model:ready="ready" :round="round" :rounds="rounds" :pilots="everyone" :usual="everyoneIds" usual-name="Everyone" />
    <div>
      <UInput v-model="search" type="search" icon="i-lucide-search" size="xl" class="w-full" placeholder="Find a format, such as double elimination" aria-label="Find a format" />
      <p v-if="!formats" role="status" class="py-3 text-toned">
        {{ error ?? 'Reading the formats' }}
      </p>
      <ul v-else class="mt-2 max-h-[38vh] space-y-0.5 overflow-y-auto" role="radiogroup" aria-label="Formats">
        <li v-for="item in found.shown" :key="item.key">
          <button type="button" role="radio" :aria-checked="item.key === picked" class="format" @click="picked = item.key">
            <b>{{ item.name }}</b><small>{{ size(item) }}</small>
            <span v-if="item.description">{{ item.description }}</span>
          </button>
        </li>
      </ul>
      <p v-if="formats && !found.shown.length" class="py-2 text-lg">
        No format matches.
      </p>
      <p v-if="found.tooSmall" class="pt-2 text-toned">
        {{ found.tooSmall === 1 ? '1 format isn\'t' : `${found.tooSmall} formats aren't` }} shown, because {{ found.tooSmall === 1 ? 'it is' : 'they are' }} for fewer than {{ chosen.length }} pilots. Choose fewer pilots to see {{ found.tooSmall === 1 ? 'it' : 'them' }}.
      </p>
    </div>
    <EditProblem :text="problem" />
    <UButton size="xl" :disabled="busy || !format || !ready || chosen.length < 2" @click="start">
      {{ busy ? 'Making the races' : format ? `Start ${format.name} with ${chosen.length} pilots` : 'Choose a format' }}
    </UButton>
  </div>
</template>

<style scoped>
.format {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 0 1rem;
  align-items: baseline;
  width: 100%;
  min-height: 2.75rem;
  padding: 0.4rem 0.8rem;
  background: var(--color-night-800);
  text-align: left;
  cursor: pointer;
}

.format:hover {
  background: var(--color-night-700);
}

.format[aria-checked='true'] {
  background: #ffffff;
  color: var(--color-night-950);
}

.format b {
  font-size: 1.25rem;
  overflow-wrap: anywhere;
}

.format small {
  font-size: 1rem;
}

.format span {
  grid-column: 1 / -1;
  opacity: 0.85;
}
</style>
