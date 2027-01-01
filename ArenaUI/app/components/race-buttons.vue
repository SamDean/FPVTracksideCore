<script setup lang="ts">
const { connection, info, control, race, canControl, start, stop, resume, next, previous, reset } = useFeed()
const { busy, run } = useCommand()
/** The race the question is about. Someone else can select another while it is open. */
const asking = shallowRef<{ id: string, name: string } | null>(null)
const state = computed(() => control.value?.state ?? 'none')
const settled = computed(() => ['none', 'ready', 'finished'].includes(state.value))

watch(() => race.value?.id, () => asking.value = null)

async function resetRace(): Promise<void> {
  const target = asking.value
  asking.value = null
  if (target) await run(() => reset(target.id))
}
</script>

<template>
  <template v-if="canControl">
    <UButton v-if="state === 'ready'" size="xl" :disabled="busy || !control?.canStart || !control.currentRace?.pilots.length" @click="run(start)">
      Start race
    </UButton>
    <UButton v-if="state === 'starting' || state === 'running'" size="xl" :disabled="busy" @click="run(stop)">
      {{ state === 'starting' ? 'Cancel start' : 'Stop race' }}
    </UButton>
    <template v-if="settled">
      <UButton v-if="control?.nextRace" size="xl" :color="state === 'ready' ? 'neutral' : 'primary'" :variant="state === 'ready' ? 'subtle' : 'solid'" :disabled="busy" @click="run(next)">
        Next race
      </UButton>
      <UButton v-if="control?.currentRace" size="xl" color="neutral" variant="subtle" :disabled="busy" @click="run(previous)">
        Previous race
      </UButton>
    </template>
    <template v-if="state === 'finished' && race">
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
