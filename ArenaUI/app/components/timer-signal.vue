<script setup lang="ts">
import type { TimerSignals } from '~/lib/api-types'
import { colorsByChannel } from '~/lib/race-state'

// How well the timers hear each channel, for setting how close counts as a pass.
const EVERY_MS = 250
const { event, channelColors } = useFeed()
const { data, error } = useResource<TimerSignals>('timer?signal=true', EVERY_MS)
const colors = computed(() => {
  const channels = event.value?.channels ?? []
  const byId = colorsByChannel(channels, channelColors.value)
  return new Map(channels.map(({ id, frequency }) => [frequency, byId.get(id)]))
})
</script>

<template>
  <section class="space-y-3" aria-labelledby="signal">
    <h2 id="signal" class="text-2xl font-semibold">
      Signal now
    </h2>
    <ul v-if="data?.signal?.length && !error" class="space-y-1">
      <li v-for="item in data.signal" :key="item.frequency" class="flex items-center gap-3 text-xl">
        <b class="w-16">{{ item.channel ?? item.frequency }}</b>
        <span
          class="h-7 min-w-0 flex-1 bg-night-800" role="meter" :aria-label="`Signal on ${item.channel ?? `${item.frequency} MHz`}`" aria-valuemin="0" aria-valuemax="100"
          :aria-valuenow="Math.round(item.strength * 100)"
        >
          <span class="block h-full origin-left transition-transform duration-200 ease-linear" :style="{ transform: `scaleX(${item.strength})`, background: colors.get(item.frequency) ?? '#ffffff' }" />
        </span>
        <span class="w-14 text-right font-semibold">{{ Math.round(item.strength * 100) }}%</span>
        <span class="w-16 text-toned">{{ item.passing ? 'Passing' : '' }}</span>
      </li>
    </ul>
    <p v-else role="status" class="text-toned">
      {{ error ?? (!data ? 'Asking the timers' : !data.connected ? 'The timer isn\'t connected.' : 'No signal to show. Not every timer measures it, and those that do listen on the channels of the last race that was started.') }}
    </p>
    <template v-if="data?.signal?.length">
      <h3 class="text-xl font-semibold">
        How to set the sensitivity
      </h3>
      <ol class="list-decimal space-y-1 pl-6 text-lg">
        <li>Hold a quad with its video on at the gate, and note how far its bar goes.</li>
        <li>Take it to the nearest other part of the track, and note it again. It should be clearly lower.</li>
        <li>Change the strength that counts as a pass, in the timer's settings above or on the timer itself, until the first is counted and the second isn't.</li>
      </ol>
      <p class="text-toned">
        Laps missed? Set it lower. Laps counted away from the gate? Set it higher. Every timer has its own scale there, so these percentages aren't the numbers to type. The timers listen on the channels of the last race that was started.
      </p>
    </template>
  </section>
</template>
