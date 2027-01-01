<script setup lang="ts">
import { ApiError } from '~/lib/api'

const { connection, info, control, race, canControl, start, stop, resume, next, previous, reset } = useFeed()
const { busy, run } = useCommand()
/** The race the question is about. Someone else can select another while it is open. */
const asking = shallowRef<{ id: string, name: string } | null>(null)
const state = computed(() => control.value?.state ?? 'none')
/** Its notice has the buttons for that. */
const interrupted = computed(() => !!race.value && control.value?.interrupted?.id === race.value.id)
const settled = computed(() => ['none', 'ready', 'finished'].includes(state.value))

/** Why the race can't start, under the button that was pressed. `anyway` when only the timer's limit is in the way. */
const refused = ref<{ why: string, anyway: boolean } | null>(null)

watch(() => race.value?.id, () => asking.value = null)
watch(() => `${race.value?.id}${state.value}`, () => refused.value = null)

async function startRace(anyway = false): Promise<void> {
  refused.value = null
  try {
    await start(anyway)
  }
  catch (error) {
    if (!(error instanceof ApiError) || error.status !== 409) throw error
    refused.value = { why: error.message, anyway: error.code === 'timer_limit' }
  }
}

async function resetRace(): Promise<void> {
  const target = asking.value
  asking.value = null
  if (target) await run(() => reset(target.id))
}
</script>

<template>
  <template v-if="canControl">
    <div v-if="state === 'ready'" class="relative">
      <UButton size="xl" :disabled="busy" @click="run(() => startRace())">
        Start race
      </UButton>
      <div v-if="refused" role="alert" class="absolute top-full right-0 z-20 mt-2 w-80 max-w-[calc(100vw-2rem)] border-l-4 border-coral-500 bg-night-800 px-4 py-3 max-lg:right-auto max-lg:left-0">
        <p class="text-lg font-semibold">
          {{ refused.why }}
        </p>
        <div class="mt-2 flex gap-2">
          <UButton v-if="refused.anyway" size="lg" :disabled="busy" @click="run(() => startRace(true))">
            Start anyway
          </UButton>
          <UButton size="lg" color="neutral" variant="subtle" @click="refused = null">
            Close
          </UButton>
        </div>
      </div>
    </div>
    <UButton v-if="state === 'starting' || state === 'running'" size="xl" :disabled="busy" @click="run(stop)">
      {{ state === 'starting' ? 'Cancel start' : 'Stop race' }}
    </UButton>
    <FixLapsButton :race="state === 'running' ? race : null" />
    <template v-if="settled">
      <UButton v-if="control?.nextRace" size="xl" :color="state === 'ready' || interrupted ? 'neutral' : 'primary'" :variant="state === 'ready' || interrupted ? 'subtle' : 'solid'" :disabled="busy" @click="run(next)">
        Next race
      </UButton>
      <UButton v-if="control?.currentRace" size="xl" color="neutral" variant="subtle" :disabled="busy" @click="run(previous)">
        Previous race
      </UButton>
    </template>
    <template v-if="state === 'finished' && race && !interrupted">
      <UButton size="xl" color="neutral" variant="subtle" :disabled="busy" @click="run(resume)">
        Resume
      </UButton>
      <UButton size="xl" color="neutral" variant="subtle" :disabled="busy" @click="asking = { id: race.id, name: race.name }">
        Reset race
      </UButton>
      <UModal :open="!!asking" :title="`Reset ${asking?.name ?? race.name}?`" description="This clears the race's laps and results so it can be flown again. It can't be undone." @update:open="asking = null">
        <template #footer>
          <UButton size="xl" @click="resetRace">
            Clear laps and results
          </UButton>
          <UButton size="xl" color="neutral" variant="subtle" @click="asking = null">
            Keep them
          </UButton>
        </template>
      </UModal>
    </template>
  </template>
  <NuxtLink v-if="connection === 'online' && !info?.raceControlEnabled" to="/settings/sharing?option=application.hTTPServerRaceControl" class="text-lg text-toned underline underline-offset-4 hover:text-white">
    Turn on race control
  </NuxtLink>
</template>
