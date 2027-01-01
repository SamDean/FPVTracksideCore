<script setup lang="ts">
import { wordScreen } from '~/lib/arena-cards'
import { type Slot, placePanel } from '~/lib/arena-layout'
import { POSES } from '~/lib/arena-show'

// Training from the outside: what it is, and the way in.
const { connection, isAdmin, racing } = useFeed()
const { open } = useTrainingControl()
const { busy, run } = useCommand()
const arena = useArenaFits(() => 0)
const slot: Slot = { x: 0, y: 0, z: 0, turn: 0, scale: 1 }
placePanel(slot, 0, 1)
const show = { pose: POSES.run, text: '', cards: [{ id: 'words', color: '#a9c6d0', picks: false, slot, detail: 2, ...wordScreen('Any time, any number of packs', 'Training', 'No races to set up') }], podium: [], laps: null, floor: [], highlight: null, onPick: () => {} }
useArena(() => arena.value ? { show } : null)
</script>

<template>
  <ArenaPage :arena="arena">
    <div class="beside-left">
      <TrainingInvite :busy="busy" :open="isAdmin && !racing && connection !== 'offline'" :racing="racing" :admin="isAdmin" @go="run(open)" />
    </div>
    <template #plain>
      <TrainingInvite :busy="busy" :open="isAdmin && !racing && connection !== 'offline'" :racing="racing" :admin="isAdmin" @go="run(open)" />
    </template>
  </ArenaPage>
</template>
