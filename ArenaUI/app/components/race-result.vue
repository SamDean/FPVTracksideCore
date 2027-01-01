<script setup lang="ts">
import { api } from '~/lib/api'
import type { RaceStory } from '~/lib/meeting'
import { tapFinish } from '~/lib/rounds'

// A result set by hand, by tapping pilots in the order they finished. Key this by race.
const props = defineProps<{ race: RaceStory }>()
const emit = defineEmits<{ saved: [raceId: string] }>()
const { busy, problem, edit } = useEdit()
const { pilots } = props.race.view
const known = props.race.race.results.filter(({ dnf }) => !dnf).sort((a, b) => a.position - b.position).map(({ pilotId }) => pilotId)
const order = ref<string[]>(known)
const place = (id: string): number => order.value.indexOf(id) + 1

async function save(): Promise<void> {
  const { id } = props.race.race
  let saved = 0
  await edit(async () => {
    for (const pilot of pilots) {
      await api.write('PUT', `races/${id}/pilots/${pilot.id}/result`, place(pilot.id) ? { position: place(pilot.id) } : { dnf: true })
      saved++
    }
    emit('saved', id)
  })
  if (problem.value && saved) problem.value = `Only ${saved} of ${pilots.length} places were saved. Save again. ${problem.value}`
}
</script>

<template>
  <form class="space-y-4" @submit.prevent="save">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <p class="text-lg text-toned">
        Tap the winner, then second, and so on.
      </p>
      <UButton v-if="order.length" color="neutral" variant="subtle" size="lg" @click="order = []">
        Start over
      </UButton>
    </div>
    <ul class="space-y-1">
      <li v-for="pilot in pilots" :key="pilot.id">
        <button type="button" class="grid min-h-12 w-full cursor-pointer grid-cols-[3.5rem_minmax(0,1fr)_auto] items-stretch bg-night-800 text-left hover:bg-night-700" :aria-pressed="!!place(pilot.id)" @click="order = tapFinish(order, pilot.id)">
          <b class="grid place-items-center text-2xl" :style="{ background: pilot.color, color: pilot.ink }">{{ place(pilot.id) || '–' }}</b>
          <span class="self-center truncate px-3 text-xl font-semibold">{{ pilot.name }}</span>
          <span class="self-center pr-3 text-toned">{{ place(pilot.id) ? '' : 'Did not finish' }}</span>
        </button>
      </li>
    </ul>
    <p class="text-toned">
      Changing one of this race's laps later works the result out again.<template v-if="race.race.state !== 'finished'">
        The race counts as flown once this is saved.
      </template>
    </p>
    <EditProblem :text="problem" />
    <UButton type="submit" size="xl" :disabled="busy || !order.length">
      {{ busy ? 'Saving' : 'Save result' }}
    </UButton>
  </form>
</template>
