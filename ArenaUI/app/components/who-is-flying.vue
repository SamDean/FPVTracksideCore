<script setup lang="ts">
import { candidates, seatChanges, seatList, type TrainingDay } from '~/lib/training'

// A button for each channel, and then one for each pilot who could take it.
const props = defineProps<{ day: TrainingDay }>()
/** Fewer than this are quicker to look through than to search. */
const SEARCH_FROM = 12

const { event, channelColors, canControl } = useFeed()
const { pilots } = usePilots()
const { seat } = useTrainingControl()
const toast = useToast()
const search = ref('')
const asking = ref<string | null>(null)
/** Chosen, and on its way. Shown at once, because the answer can take a second at the field. */
const sending = ref<Record<string, string | null>>({})

const channels = computed(() => seatList(props.day, event.value?.channels ?? [], channelColors.value, sending.value))
const asked = computed(() => channels.value.find(({ id }) => id === asking.value))
const usual = computed(() => new Map(pilots.value.map(pilot => [pilot.id, pilot.channel?.id ?? null])))
const groups = computed(() => asking.value ? candidates(props.day, asking.value, usual.value, search.value) : [])
const where = computed(() => new Map(channels.value.flatMap(({ label, pilot }) => pilot ? [[pilot.id, label] as const] : [])))
const finePointer = matchMedia('(pointer: fine)').matches

function ask(channelId: string): void {
  search.value = ''
  asking.value = channelId
}
async function choose(pilotId: string | null): Promise<void> {
  const channelId = asking.value
  if (!channelId) return
  asking.value = null
  const shown = channels.value.flatMap(({ id, pilot }) => pilot ? [{ channelId: id, pilotId: pilot.id }] : [])
  sending.value = { ...sending.value, ...Object.fromEntries(seatChanges(shown, channelId, pilotId).map(change => [change.channelId, change.pilot])) }
  try {
    await seat(channelId, pilotId)
  }
  catch (error) {
    sending.value = {}
    toast.add({ title: 'That didn\'t work', description: error instanceof Error ? error.message : String(error), color: 'error', icon: 'i-lucide-circle-alert' })
  }
}
// Whatever was on its way has arrived, or someone else has changed it since.
watch(() => props.day.seats, () => sending.value = {})
</script>

<template>
  <section aria-labelledby="flying">
    <h2 id="flying" class="font-semibold">
      Flying now
    </h2>
    <ul class="seats">
      <li v-for="{ id, label, color, ink, pilot } in channels" :key="id">
        <component :is="canControl ? 'button' : 'div'" class="seat" :type="canControl ? 'button' : undefined" :aria-label="canControl ? `${label}, ${pilot?.name ?? 'nobody'}. Change who flies` : undefined" @click="canControl && ask(id)">
          <b :style="{ background: color, color: ink }">{{ label }}</b>
          <span :class="{ empty: !pilot, long: (pilot?.name.length ?? 0) > 11 }">{{ pilot?.name ?? (canControl ? 'Choose' : 'Nobody') }}</span>
        </component>
      </li>
    </ul>

    <UModal :open="!!asked" :title="`Who is on ${asked?.label ?? ''}?`" description="You can change this while others fly. Everyone keeps the laps they have flown." :ui="{ content: 'max-w-4xl' }" @update:open="asking = null">
      <template #body>
        <div class="space-y-4">
          <div class="flex flex-wrap gap-2">
            <UInput v-if="day.pilots.length >= SEARCH_FROM" v-model="search" type="search" :autofocus="finePointer" placeholder="Find a pilot" aria-label="Find a pilot" icon="i-lucide-search" size="xl" class="min-w-40 grow" @keydown.enter="groups[0] && choose(groups[0].pilots[0]!.id)" />
            <UButton v-if="asked?.pilot" size="xl" color="neutral" variant="subtle" @click="choose(null)">
              Nobody
            </UButton>
          </div>
          <section v-for="group in groups" :key="group.title" :aria-label="group.title">
            <h3 class="text-lg text-toned">
              {{ group.title }}
            </h3>
            <div class="pilots">
              <button v-for="pilot in group.pilots" :key="pilot.id" type="button" @click="choose(pilot.id)">
                <span>{{ pilot.name }}</span>
                <small v-if="where.has(pilot.id)">{{ where.get(pilot.id) }}</small>
              </button>
            </div>
          </section>
          <p v-if="!groups.length" class="text-xl text-toned">
            {{ day.pilots.length ? 'No pilot matches' : 'No pilots yet. Open an event that has them, then come back to training.' }}
          </p>
        </div>
      </template>
    </UModal>
  </section>
</template>

<style scoped>
.seats {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.2em;
  margin-top: 0.2em;
}

.seat {
  display: flex;
  gap: 0.5em;
  align-items: center;
  width: 100%;
  height: 2.1em;
  padding-right: 0.5em;
  background: rgb(12 44 54 / 0.92);
  text-align: left;
}

button.seat {
  cursor: pointer;
}

button.seat:hover {
  background: var(--color-night-700);
}

.seat b {
  display: grid;
  flex-shrink: 0;
  place-items: center;
  align-self: stretch;
  min-width: 2.3em;
  padding: 0 0.3em;
}

.seat span {
  overflow: hidden;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.seat .long {
  display: -webkit-box;
  font-size: 0.84em;
  line-height: 1.05;
  overflow-wrap: anywhere;
  white-space: normal;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.seat .empty {
  color: var(--color-night-300);
  font-weight: 400;
}

.pilots {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(10.5rem, 1fr));
  gap: 0.25rem;
  margin-top: 0.25rem;
}

.pilots button {
  display: flex;
  gap: 0.5rem;
  align-items: center;
  justify-content: space-between;
  min-height: 3rem;
  padding: 0.25rem 0.75rem;
  background: var(--color-night-800);
  font-weight: 600;
  font-size: 1.25rem;
  line-height: 1.1;
  text-align: left;
  overflow-wrap: anywhere;
  cursor: pointer;
}

.pilots button:hover {
  background: var(--color-night-600);
}

.pilots small {
  flex-shrink: 0;
  color: var(--color-night-200);
  font-size: 1rem;
}

@media (max-width: 639px) {
  .pilots {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
