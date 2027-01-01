<script setup lang="ts">
import type { RaceStory, RoundStory } from '~/lib/meeting'
import { hasPlaces, type RoundTool } from '~/lib/rounds'

// What can be done to a round and the race picked in it. The likely next step is a button; the rest is in two menus.
const props = defineProps<{ round: RoundStory, race: RaceStory | null, /** Pilots who aren't in the round. */ missing: number }>()
const emit = defineEmits<{ use: [tool: RoundTool] }>()
const { canControl } = useFeed()
const flown = computed(() => props.round.races.length > 0 && props.round.races.every(({ race }) => race.state === 'finished'))
const item = (label: string, icon: string, tool: RoundTool, disabled = false): { label: string, icon: string, disabled: boolean, onSelect: () => void } => ({ label, icon, disabled, onSelect: () => emit('use', tool) })

const raceMenu = computed(() => {
  const { race } = props
  if (!race) return []
  const running = race.race.state === 'running'
  return [
    [
      item('Change line-up', 'i-lucide-users', 'seats', running),
      // A bracket would go on after the first pilot's place was saved, so there it can only be corrected.
      ...hasPlaces(race.race.eventType) && race.race.pilots.length && (!props.round.round.stage || race.race.state === 'finished') ? [item('Set result by hand', 'i-lucide-trophy', 'result', running)] : [],
    ],
    [
      ...race.race.state === 'finished' ? [item('Reset race', 'i-lucide-rotate-ccw', 'reset')] : [],
      item('Delete race', 'i-lucide-trash-2', 'delete-race', running),
    ],
  ]
})
const roundMenu = computed(() => [
  [
    ...props.round.races.length && props.missing ? [item(`Add the ${props.missing} who ${props.missing === 1 ? 'isn\'t' : 'aren\'t'} in it`, 'i-lucide-user-plus', 'fill')] : [],
    ...props.round.round.stage ? [] : [item('Start a bracket or format', 'i-lucide-network', 'format')],
    item('Totals', 'i-lucide-sigma', 'totals'),
  ],
  [item('Add a race', 'i-lucide-plus', 'add-race'), item('Rename round', 'i-lucide-pencil', 'rename'), item('Delete round', 'i-lucide-trash-2', 'delete-round')],
])
const look = { content: 'min-w-60', item: 'text-lg py-2', itemLeadingIcon: 'size-5' }
</script>

<template>
  <div class="flex flex-wrap gap-2">
    <template v-if="canControl">
      <template v-if="round.races.length">
        <UButton size="xl" :color="flown ? 'primary' : 'neutral'" :variant="flown ? 'solid' : 'subtle'" @click="emit('use', 'next')">
          Next round
        </UButton>
        <UDropdownMenu v-if="race" :items="raceMenu" :ui="look">
          <UButton size="xl" color="neutral" variant="subtle" trailing-icon="i-lucide-chevron-down">
            Race
          </UButton>
        </UDropdownMenu>
      </template>
      <UButton v-else-if="missing" size="xl" @click="emit('use', 'fill')">
        Give everyone a race
      </UButton>
      <UDropdownMenu :items="roundMenu" :ui="look">
        <UButton size="xl" color="neutral" variant="subtle" trailing-icon="i-lucide-chevron-down">
          Round
        </UButton>
      </UDropdownMenu>
    </template>
    <UButton v-else-if="round.races.length" size="xl" color="neutral" variant="subtle" @click="emit('use', 'totals')">
      Totals
    </UButton>
  </div>
</template>
