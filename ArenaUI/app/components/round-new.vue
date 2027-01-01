<script setup lang="ts">
import type { Pilot, Round, RoundMade } from '~/lib/api-types'
import { api } from '~/lib/api'
import type { RoundStory } from '~/lib/meeting'
import { KINDS, racers } from '~/lib/rounds'

// A round from nothing: what to fly, and everyone gets a race.
const props = defineProps<{ rounds: RoundStory[], pilots: Pilot[] }>()
const emit = defineEmits<{ made: [round: RoundMade] }>()
const { event } = useFeed()
const { busy, problem, edit } = useEdit()
/** Kept when filling it fails, so that trying again doesn't make another. */
let started: Round | null = null
const empty = ref(!racers(props.pilots).length)
const kinds = computed(() => [...KINDS].sort((a, b) => Number(b.value === event.value?.eventType) - Number(a.value === event.value?.eventType)))

async function make(eventType: string): Promise<void> {
  await edit(async () => {
    // FPVTrackside starts an event with an empty round. Using it saves having one too many.
    const last = props.rounds.at(-1)
    const round = started?.eventType === eventType ? started : last && !last.races.length && last.round.eventType === eventType ? last.round : await api.write<Round>('POST', 'rounds', { eventType })
    started = round
    emit('made', empty.value ? { ...round, leftOut: [] } : await api.write<RoundMade>('POST', `rounds/${round.id}/fill`))
  })
}
</script>

<template>
  <div class="space-y-4">
    <ul class="grid gap-1 sm:grid-cols-2">
      <li v-for="kind in kinds" :key="kind.value" class="contents">
        <button type="button" class="cursor-pointer bg-night-700 px-4 py-2 text-left hover:bg-night-600 disabled:cursor-default disabled:opacity-55" :disabled="busy" @click="make(kind.value)">
          <b class="block text-2xl leading-tight">{{ kind.label }}</b>
          <span class="text-night-200">{{ kind.text }}</span>
        </button>
      </li>
    </ul>
    <USwitch v-model="empty" size="xl" label="Leave it empty" :description="racers(pilots).length ? `Otherwise all ${racers(pilots).length} pilots get a race.` : 'There are no pilots in this event yet.'" :disabled="!racers(pilots).length" />
    <EditProblem :text="problem" />
  </div>
</template>
