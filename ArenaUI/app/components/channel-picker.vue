<script setup lang="ts">
import type { Channel } from '~/lib/api-types'
import { api } from '~/lib/api'
import { BANDS, channelFor } from '~/lib/channel-table'

// Saving channels makes FPVTrackside reload the event, so they are chosen first and saved together.
const { event, racing, goAway } = useFeed()
const { marks, mark } = useSettings()
const draft = shallowRef<Channel[] | null>(null)
const saved = computed(() => (event.value?.channels ?? []).map(channelFor))
const chosen = computed(() => draft.value ?? saved.value)
const ids = (channels: Channel[]): string => channels.map(channel => channel.id).join()
const changed = computed(() => draft.value !== null && ids(draft.value) !== ids(saved.value))
const shared = computed(() => new Set(chosen.value.filter(({ id, frequency }) => chosen.value.some(other => other.id !== id && Math.abs(other.frequency - frequency) < 20)).map(({ id }) => id)))

function toggle(channel: Channel): void {
  draft.value = chosen.value.some(({ id }) => id === channel.id) ? chosen.value.filter(({ id }) => id !== channel.id) : [...chosen.value, channel]
}
async function save(): Promise<void> {
  const wanted = chosen.value.map(({ id }) => id)
  if (await mark('channels', () => goAway('Changing channels', () => api.write('PUT', 'event/channels', { channels: wanted })))) draft.value = null
}
</script>

<template>
  <div v-if="event" data-option="event.channelsString">
    <h3 class="text-xl font-semibold">
      This event's channels
    </h3>
    <ol v-if="chosen.length" class="mt-2 flex flex-wrap gap-2">
      <li v-for="channel in chosen" :key="channel.id">
        <button type="button" class="channel on" :disabled="racing" :aria-label="`Remove ${channel.band} ${channel.label}`" @click="toggle(channel)">
          <b>{{ channel.label }}</b><small>{{ channel.band }}</small><span aria-hidden="true">✕</span>
        </button>
      </li>
    </ol>
    <p v-else class="mt-2 text-coral-400">
      Choose at least one.
    </p>
    <p v-if="shared.size" class="mt-2 text-coral-400">
      {{ chosen.filter(({ id }) => shared.has(id)).map(({ label, band }) => `${band} ${label}`).join(' and ') }} are too close together to fly at the same time.
    </p>
    <div class="mt-3 flex flex-wrap items-center gap-2">
      <UButton size="xl" :disabled="!changed || !chosen.length || racing" @click="save">
        Use these channels
      </UButton>
      <UButton v-if="changed" size="xl" color="neutral" variant="subtle" @click="draft = null">
        Cancel
      </UButton>
      <p class="text-toned">
        {{ racing ? 'Channels can\'t be changed while a race is being flown.' : 'FPVTrackside reloads the event, which takes a few seconds.' }}
      </p>
    </div>
    <SaveMark :mark="marks.channels" />

    <section v-for="{ name, channels } in BANDS" :key="name" class="mt-5" :aria-label="name">
      <h4 class="text-lg text-toned">
        {{ name }}
      </h4>
      <div class="mt-1 grid grid-cols-4 gap-1 sm:grid-cols-8">
        <button v-for="channel in channels" :key="channel.id" type="button" class="channel" :class="{ on: chosen.some(({ id }) => id === channel.id) }" :aria-pressed="chosen.some(({ id }) => id === channel.id)" :aria-label="`${name} ${channel.label}, ${channel.frequency} megahertz`" :disabled="racing" @click="toggle(channel)">
          <b>{{ channel.label }}</b><small>{{ channel.frequency }}</small>
        </button>
      </div>
    </section>
  </div>
</template>

<style scoped>
.channel {
  display: flex;
  gap: 0.5rem;
  align-items: baseline;
  justify-content: center;
  width: 100%;
  min-height: 2.75rem;
  padding: 0.4rem 0.6rem;
  background: var(--color-night-900);
  cursor: pointer;
}

.channel:hover:not(:disabled) {
  background: var(--color-night-700);
}

.channel b {
  font-size: 1.3rem;
}

.channel small {
  color: var(--color-night-300);
  font-size: 0.95rem;
}

.on,
.on:hover:not(:disabled) {
  background: #ffffff;
  color: var(--color-night-950);
}

.on small {
  color: var(--color-night-800);
}

.channel:disabled {
  cursor: default;
}
</style>
