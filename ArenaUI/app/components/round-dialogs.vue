<script setup lang="ts">
import type { Question } from '~/components/ask-first.vue'
import type { RoundMade } from '~/lib/api-types'
import { api } from '~/lib/api'
import type { EventStory, RaceStory, RoundStory } from '~/lib/meeting'
import type { RoundTool } from '~/lib/rounds'

// Everything that changes rounds and races, one dialog at a time.
const tool = defineModel<RoundTool | null>({ required: true })
const props = defineProps<{ story: EventStory, round: RoundStory | null, race: RaceStory | null }>()
const emit = defineEmits<{ made: [round: RoundMade], saved: [raceId: string | null] }>()
const { run } = useCommand()
const question = ref<Question | null>(null)
const pilots = computed(() => props.story.pilots.flatMap(({ pilot }) => pilot ?? []))

const titles: Partial<Record<RoundTool, [title: string, text: string]>> = {
  'new': ['New round', 'Everyone gets a race. You can change the line-ups afterwards.'],
  'next': ['Next round', 'How should the pilots meet?'],
  'format': ['Start a bracket', 'It makes its own rounds as the results come in.'],
  'totals': ['Totals', ''],
  'rename': ['Rename round', ''],
  'add-race': ['Add a race', ''],
  'seats': ['Line-up', ''],
  'result': ['Result', ''],
  'pilot': ['Add a pilot', 'To this event.'],
}
const title = computed(() => {
  const [name, text] = (tool.value && titles[tool.value]) ?? ['', '']
  const about = ['seats', 'result'].includes(tool.value ?? '') ? props.race?.name : ['next', 'format', 'totals', 'add-race'].includes(tool.value ?? '') ? props.round?.name : null
  return { name: about ? `${name}: ${about}` : name, text }
})

async function remove(path: string): Promise<void> {
  await run(async () => {
    await api.write('DELETE', path)
    emit('saved', null)
  })
}
/** The ones without a dialog of their own. Only asks when something would be lost. */
watch(tool, (now) => {
  const { race, round } = props
  if (now === 'fill' && round) void run(async () => emit('made', await api.write<RoundMade>('POST', `rounds/${round.round.id}/fill`)))
  else if (now === 'reset' && race) question.value = { title: `Reset ${race.name}?`, text: 'This clears the race\'s laps and results so it can be flown again. It can\'t be undone.', yes: 'Clear laps and results', act: () => run(async () => {
    await api.write('POST', `races/${race.race.id}/reset`)
    emit('saved', race.race.id)
  }) }
  else if (now === 'delete-race' && race) {
    if (race.race.state === 'pending') void remove(`races/${race.race.id}`)
    else question.value = { title: `Delete ${race.name}?`, text: 'Its laps and result go with it. It can\'t be undone.', yes: 'Delete race', act: () => remove(`races/${race.race.id}`) }
  }
  else if (now === 'delete-round' && round) {
    if (!round.races.length) void remove(`rounds/${round.round.id}`)
    else question.value = { title: `Delete ${round.name}?`, text: 'Races that haven\'t been flown go with it. FPVTrackside keeps the laps of those that have.', yes: 'Delete round', act: () => remove(`rounds/${round.round.id}`) }
  }
  else return
  tool.value = null
})

function made(round: RoundMade): void {
  tool.value = null
  emit('made', round)
}
function saved(raceId: string | null): void {
  tool.value = null
  emit('saved', raceId)
}
</script>

<template>
  <UModal :open="!!tool && !!titles[tool]" :title="title.name" :description="title.text" :ui="{ content: tool === 'totals' ? 'max-w-5xl' : tool === 'next' || tool === 'format' || tool === 'new' ? 'max-w-3xl' : 'max-w-xl', title: 'text-2xl pr-8', description: 'text-lg text-toned empty:hidden' }" @update:open="tool = null">
    <template #body>
      <RoundNew v-if="tool === 'new'" :rounds="story.rounds" :pilots="pilots" @made="made" />
      <JoinTraining v-else-if="tool === 'pilot'" @joined="saved(null)" @known="saved(null)" @cancel="tool = null" />
      <template v-else-if="round">
        <RoundNext v-if="tool === 'next'" :round="round" :rounds="story.rounds" :pilots="pilots" @made="made" />
        <RoundFormat v-else-if="tool === 'format'" :round="round" :rounds="story.rounds" :pilots="pilots" @made="made" />
        <RoundTotals v-else-if="tool === 'totals'" :round="round" :rounds="story.rounds" />
        <RoundName v-else-if="tool === 'rename'" :round="round" @saved="saved(race?.race.id ?? null)" />
        <RaceSeats v-else-if="tool === 'add-race'" :race="null" :round-id="round.round.id" :pilots="pilots" @saved="saved" />
        <RaceSeats v-else-if="tool === 'seats' && race" :key="race.race.id" :race="race" :round-id="round.round.id" :pilots="pilots" @saved="saved" />
        <RaceResult v-else-if="tool === 'result' && race" :key="race.race.id" :race="race" @saved="saved" />
      </template>
    </template>
  </UModal>
  <AskFirst v-model="question" />
</template>
