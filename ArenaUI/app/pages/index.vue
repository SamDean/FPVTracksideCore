<script setup lang="ts">
import { formatClock } from '~/lib/race-state'

const { connection, event, control, race, view, isAdmin, racing } = useFeed()
const { shown, boards, lostAt } = useLiveClock()
const arenaFits = useArenaFits(() => view.value?.pilots.length ?? 0)

const { card, eventBestMs } = useBigCard(() => over.value)
const { moments, start, over } = useMoments(() => eventBestMs.value)

const waiting = computed(() => control.value?.state === 'starting' ? 'Starting' : 'Ready')
const state = computed(() => {
  switch (control.value?.state) {
    case 'starting': return 'Starting'
    case 'running': {
      const leader = view.value?.pilots[0]
      if (start.value) return 'Go'
      if (leader?.finished) return 'Finishing'
      if (view.value?.finishLap && leader?.laps.at(-1)?.number === view.value.finishLap - 1) return 'Last lap'
      return view.value?.mode === 'race' ? 'Racing' : 'Running'
    }
    case 'finished': return 'Finished'
    default: return 'Ready'
  }
})

const next = computed(() => control.value?.state === 'ready' ? control.value.nextRace?.pilots.map(pilot => pilot.name).join(', ') : undefined)

/** FPVTrackside shows the time left on every race with a length, except casual practice. */
const limitMs = computed(() => race.value?.eventType === 'CasualPractice' || control.value?.state === 'finished' ? 0 : (event.value?.raceLengthSeconds ?? 0) * 1000)
const timeLeft = (): string => `${formatClock(Math.ceil(Math.max(0, limitMs.value - (shown() ?? 0)) / 1000) * 1000).slice(0, -3)} remaining`

const notice = computed((): { title: string, text?: string, link?: boolean, alert?: boolean } | null => {
  if (connection.value === 'connecting') return { title: 'Connecting to FPVTrackside' }
  if (connection.value === 'offline') {
    return view.value && lostAt.value
      ? { title: 'FPVTrackside isn\'t answering', text: `This is how the race stood at ${lostAt.value.toLocaleTimeString()}. Trying again.` }
      : { title: 'FPVTrackside isn\'t answering', text: 'Check that it is open and its web server is on. Trying again.' }
  }
  if (!race.value) return { title: 'No race selected', text: 'Choose one on the Rounds page or in FPVTrackside.' }
  if (!race.value.pilots.length) return { title: 'No pilots in this race', text: 'Add them in FPVTrackside.' }
  if (racing.value && control.value?.timerConnected === false) return { title: 'The timer isn\'t connected', text: 'Laps are being missed until it is.', link: isAdmin.value, alert: true }
  const failed = control.value?.state === 'ready' ? control.value.startProblem : null
  return failed ? { title: failed, text: 'The race didn\'t start.', link: isAdmin.value } : null
})
</script>

<template>
  <EventsView v-if="connection === 'no-event'" />
  <div v-else :class="arenaFits ? 'pointer-events-none relative h-dvh overflow-hidden' : 'hall'">
    <AppHeader :floating="arenaFits">
      <RaceButtons />
      <MotionToggle class="ml-2" />
    </AppHeader>
    <RaceStage :arena="arenaFits" :view="view" :title="race?.name ?? ''" :state="state" :waiting="waiting" :shown="shown" :boards="boards" :time-left="limitMs ? timeLeft : undefined" :moments="moments" :start="start" :card="card" :next="next">
      <template v-if="notice" #default>
        <div :role="notice.alert ? 'alert' : 'status'" class="px-[1em] py-[0.35em]" :class="notice.alert ? 'bg-coral-500 text-night-950' : 'bg-night-950/85'">
          <p class="text-[1.35em] font-semibold">
            {{ notice.title }}
          </p>
          <p v-if="notice.text" :class="{ 'text-toned': !notice.alert }">
            {{ notice.text }}
            <NuxtLink v-if="notice.link" to="/settings/timers" :class="notice.alert ? 'font-semibold' : 'text-white'" class="underline underline-offset-4">
              Check the timer
            </NuxtLink>
          </p>
        </div>
      </template>
    </RaceStage>
  </div>
</template>
