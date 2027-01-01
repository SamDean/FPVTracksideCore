<script setup lang="ts">
import type { Pilot } from '~/lib/api-types'
import { api } from '~/lib/api'
import type { RaceStory } from '~/lib/meeting'
import { colorsByChannel, inkOn } from '~/lib/race-state'
import { type ChannelSeat, seatPilot, seatsOf } from '~/lib/rounds'

// Who flies on which channel in one race. Key this by race. Without a race it makes one.
const props = defineProps<{ race: RaceStory | null, roundId: string, pilots: Pilot[] }>()
const emit = defineEmits<{ saved: [raceId: string] }>()
const { event, channelColors } = useFeed()
const { busy, problem, edit } = useEdit()
const before = props.race?.race.pilots ?? []
const seats = ref<ChannelSeat[]>(seatsOf(event.value?.channels ?? [], before))
const colors = computed(() => colorsByChannel(seats.value.map(({ channel }) => channel), channelColors.value))
const names = [...props.pilots].sort((a, b) => a.name.localeCompare(b.name))
const on = computed(() => new Map(seats.value.flatMap(({ channel, pilotId }) => pilotId ? [[pilotId, channel.label] as const] : [])))
const gone = computed(() => props.race?.flown ? before.filter(({ pilotId }) => !on.value.has(pilotId)).map(({ name }) => name) : [])

function seat(channelId: string, chosen: Event): void {
  seats.value = seatPilot(seats.value, channelId, (chosen.target as HTMLSelectElement).value || null)
}
async function save(): Promise<void> {
  const pilots = seats.value.flatMap(({ channel, pilotId }) => pilotId ? [{ pilot: pilotId, channel: channel.id }] : [])
  await edit(async () => {
    const { id } = props.race
      ? await api.write<{ id: string }>('PUT', `races/${props.race.race.id}/pilots`, pilots)
      : await api.write<{ id: string }>('POST', 'races', { roundId: props.roundId, pilots })
    emit('saved', id)
  })
}
</script>

<template>
  <form class="space-y-4" @submit.prevent="save">
    <ul class="space-y-1">
      <li v-for="{ channel, pilotId } in seats" :key="channel.id">
        <label class="grid grid-cols-[3.5rem_minmax(0,1fr)] bg-night-800">
          <b class="grid place-items-center text-xl" :style="{ background: colors.get(channel.id), color: inkOn(colors.get(channel.id)!) }">{{ channel.label }}</b>
          <select :value="pilotId ?? ''" class="h-12 w-full bg-night-800 px-3 text-xl font-semibold" :class="{ 'font-normal text-night-300': !pilotId }" @change="seat(channel.id, $event)">
            <option value="">Nobody</option>
            <option v-for="pilot in names" :key="pilot.id" :value="pilot.id">{{ pilot.name }}{{ on.has(pilot.id) && on.get(pilot.id) !== channel.label ? ` (on ${on.get(pilot.id)})` : '' }}</option>
          </select>
        </label>
      </li>
    </ul>
    <p class="text-toned">
      Choosing someone who is in the race already makes the two change places.
    </p>
    <p v-if="gone.length" role="status" class="text-xl font-semibold text-coral-400">
      {{ gone.join(' and ') }} {{ gone.length === 1 ? 'loses' : 'lose' }} the laps flown in this race.
    </p>
    <EditProblem :text="problem" />
    <UButton type="submit" size="xl" :disabled="busy">
      {{ race ? gone.length ? 'Save and drop those laps' : 'Save line-up' : 'Add race' }}
    </UButton>
  </form>
</template>
