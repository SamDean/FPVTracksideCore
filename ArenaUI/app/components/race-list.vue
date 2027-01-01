<script setup lang="ts">
import type { Moment } from '~/lib/moments'
import { boardFor, formatLap, type PilotState, type RaceView } from '~/lib/race-state'

const props = defineProps<{ view: RaceView, clock: () => number | null, waiting: string, moments?: Moment[] }>()
const momentOf = (pilotId: string): string | undefined => props.moments?.find(moment => moment.pilotId === pilotId)?.text

function nowText(pilot: PilotState): string {
  const board = boardFor(pilot, props.clock())
  if (board.kind === 'waiting') return props.waiting
  if (board.kind === 'out') return board.title
  return board.kind === 'clock' ? `${board.title}  ${formatLap(board.ms, 1)}` : `${board.title}  ${formatLap(board.ms)}`
}
</script>

<template>
  <TransitionGroup tag="ol" move-class="place-move" class="space-y-1.5">
    <li v-for="pilot in view.pilots" :key="pilot.id" class="grid grid-cols-[3rem_minmax(0,1fr)_auto]" :class="pilot.crashed ? 'bg-night-950 text-night-300' : momentOf(pilot.id) ? 'bg-night-700' : 'bg-night-900'">
      <b class="row-span-2 grid place-items-center text-2xl" :style="{ background: pilot.color, color: pilot.ink }">{{ pilot.position }}</b>
      <div class="flex items-baseline gap-3 px-3 pt-2">
        <span class="truncate leading-7 font-semibold" :class="pilot.name.length > 14 ? 'text-xl' : 'text-2xl'">{{ pilot.name }}</span>
        <span class="text-base text-muted">{{ pilot.channel.label }}</span>
        <b class="ml-auto text-2xl leading-7 whitespace-nowrap">{{ pilot.gapText }}</b>
      </div>
      <PilotPhoto :pilot="pilot.id" class="row-span-2 size-16 self-start" />
      <div class="col-start-2 flex flex-wrap items-baseline gap-x-4 px-3 pb-2 text-lg text-toned">
        <b v-if="momentOf(pilot.id)" class="text-white">{{ momentOf(pilot.id) }}</b>
        <LiveText v-else :read="() => nowText(pilot)" class="min-w-28 whitespace-pre text-white" />
        <span v-for="lap in pilot.laps" :key="lap.number" :class="{ 'font-bold text-white': lap.fastest }">
          <span class="text-base text-muted">{{ lap.number }}</span>&nbsp;{{ formatLap(lap.ms) }}<span v-if="lap.fastest" aria-label="fastest lap">&nbsp;◆</span>
        </span>
      </div>
    </li>
  </TransitionGroup>
</template>
