<script setup lang="ts">
import type { Moment } from '~/lib/moments'
import { formatLap, type PilotState, type RaceView } from '~/lib/race-state'

const props = defineProps<{ view: RaceView, pinned: string | null, moments?: Moment[] }>()
const emit = defineEmits<{ pick: [pilotId: string] }>()

const { photoOf } = usePilots()
const cheered = computed(() => new Set(props.moments?.filter(({ kind }) => kind !== 'passed').map(({ pilotId }) => pilotId)))
/** The longest names need the room more than a photo does. */
const hasPhoto = (pilot: PilotState): boolean => pilot.name.length <= 13 && !!photoOf(pilot.id)
/** Long names get smaller before they are cut short. */
const nameSize = (pilot: PilotState): string => `${Math.max(0.72, Math.min(1, (hasPhoto(pilot) ? 10 : 17) / pilot.name.length))}em`
const measure = computed(() => ({ race: 'Gap', timetrial: props.view.targetLaps > 1 ? `Best ${props.view.targetLaps}` : 'Best', practice: 'Best' })[props.view.mode])
</script>

<template>
  <div class="order" :style="{ '--count': view.pilots.length }">
    <div class="columns heads" aria-hidden="true">
      <span /><span /><span>Last</span><span>{{ measure }}</span>
    </div>
    <TransitionGroup tag="ol" move-class="place-move">
      <li v-for="pilot in view.pilots" :key="pilot.id">
        <button
          type="button" class="columns row" :class="{ pinned: pinned === pilot.id, cheered: cheered.has(pilot.id), crashed: pilot.crashed }" :aria-pressed="pinned === pilot.id"
          :title="pinned === pilot.id ? 'Take off the big screen' : 'Keep on the big screen'" @click="emit('pick', pilot.id)"
        >
          <b class="place" :style="{ background: pilot.color, color: pilot.ink }">{{ pilot.position }}</b>
          <span class="name">
            <span class="truncate" :style="{ fontSize: nameSize(pilot) }">{{ pilot.name }}</span>
            <UIcon v-if="pinned === pilot.id" name="i-lucide-pin" class="pin" />
            <PilotPhoto v-if="hasPhoto(pilot)" :pilot="pilot.id" class="photo" />
          </span>
          <span class="last"><span class="sr-only">last lap </span>{{ formatLap(pilot.lastMs) }}</span>
          <b class="gap"><span class="sr-only">{{ measure }} </span>{{ pilot.crashed ? 'Out' : pilot.gapText }}</b>
        </button>
      </li>
    </TransitionGroup>
  </div>
</template>

<style scoped>
.order {
  --pitch: min(calc(52 * var(--u)), calc(44cqh / var(--count)));
  font-size: calc(var(--pitch) * 0.47);
  line-height: 1;
}

.columns {
  display: grid;
  grid-template-columns: 1.75em minmax(0, 1fr) 2.9em 3.5em;
  gap: 0.45em;
  align-items: center;
}

.heads {
  padding: 0 0.55em 0.35em 0;
  color: var(--color-night-300);
  text-align: right;
}

.heads span {
  font-size: 0.8em;
}

.row {
  width: 100%;
  height: calc(var(--pitch) - 4 * var(--u));
  margin-bottom: calc(4 * var(--u));
  padding-right: 0.55em;
  background: rgb(12 44 54 / 0.88);
  text-align: left;
  font-weight: 600;
  cursor: pointer;
  transition: background 0.3s;
}

.row:hover {
  background: var(--color-night-700);
}

.cheered {
  background: var(--color-night-600);
}

.crashed {
  background: rgb(5 22 28 / 0.88);
  color: var(--color-night-300);
}

.crashed .place {
  filter: saturate(0.25) brightness(0.8);
}

.pinned {
  box-shadow: 0 0 0 2px #ffffff;
}

.place {
  display: grid;
  place-items: center;
  height: 100%;
}

.name {
  display: flex;
  align-items: center;
  gap: 0.3em;
  line-height: 1.3;
}

.photo {
  width: calc(var(--pitch) - 4 * var(--u));
  height: calc(var(--pitch) - 4 * var(--u));
  margin-left: auto;
}

.pin {
  flex: none;
  width: 0.75em;
  height: 0.75em;
}

.last,
.gap {
  text-align: right;
}

.last {
  color: var(--color-night-300);
  font-size: 0.86em;
  font-weight: 500;
}
</style>
