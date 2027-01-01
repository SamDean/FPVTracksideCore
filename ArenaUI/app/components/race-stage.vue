<script setup lang="ts">
import type { Card } from '~/lib/arena-show'
import type { Start } from '~/lib/arena-start'
import type { Moment } from '~/lib/moments'
import { formatClock, formatLap, type RaceView } from '~/lib/race-state'

// A race as the arena shows it, live or replayed: the scene with its clock and order list,
// or the same facts as a plain list where the arena won't fit.
const props = defineProps<{
  /** In 3D, or as a plain list. */
  arena: boolean
  view: RaceView | null
  title: string
  state: string
  waiting: string
  shown: () => number | null
  boards: () => number | null
  timeLeft?: () => string
  /** Height in pixels of whatever the page keeps below the arena. */
  inset?: number
  /** Live only: what just happened, the start lights, and what the big screen shows between races. */
  moments?: Moment[]
  start?: Start
  card?: Card | null
  /** Who flies after this race, for the plain list. The arena has it on the big screen. */
  next?: string
}>()
const said = computed(() => props.moments?.find(moment => moment.says)?.says)
const pinned = ref<string | null>(null)

watch(() => props.view?.raceId, () => pinned.value = null)

function pick(pilotId: string): void {
  if (pilotId === props.card?.id) return
  pinned.value = pinned.value === pilotId ? null : pilotId
}

useArena(() => props.arena
  ? { inset: props.inset, live: { view: props.view, clock: props.boards, pinned: pinned.value, waiting: props.waiting, onPick: pick, moments: props.moments, start: props.start, card: pinned.value ? null : props.card } }
  : null)
</script>

<template>
  <section :class="arena ? 'stage' : 'mx-auto max-w-5xl px-4 pb-8'" aria-label="Race">
    <div :class="arena ? 'overlay' : 'plain'">
      <div v-if="title" class="clock">
        <h1>{{ title }}</h1>
        <LiveText class="time" :read="() => formatClock(shown() ?? 0)" />
        <p class="state" role="status">
          {{ state }}
        </p>
        <LiveText v-if="timeLeft" class="left" :read="timeLeft" />
        <p v-if="view?.fastest" class="fastest">
          Fastest lap <b><span aria-hidden="true">◆ </span>{{ formatLap(view.fastest.ms) }}</b> {{ view.fastest.name }}
        </p>
        <p v-if="moments" role="status" class="said" :class="{ long: (said?.length ?? 0) > 44 }">
          {{ said }}
        </p>
      </div>
      <p v-if="next && !arena" class="text-xl">
        <span class="text-toned">Up next</span> {{ next }}
      </p>
      <div v-if="$slots.default" class="notice" :class="{ centre: !view?.pilots.length }">
        <slot />
      </div>
      <template v-if="view?.pilots.length">
        <OrderList v-if="arena" class="list" :view="view" :pinned="pinned" :moments="moments" @pick="pick" />
        <RaceList v-else :view="view" :clock="boards" :waiting="waiting" :moments="moments" />
      </template>
    </div>
  </section>
</template>

<style scoped>
.stage {
  position: absolute;
  inset: 0;
  overflow: hidden;
  container-type: size;
  pointer-events: none;
}

/* One unit is a pixel at 1440 by 900, so the overlays keep their place beside the screens at any size. */
.overlay {
  --u: min(calc(100cqw / 1440), calc(100cqh / 900));
  position: absolute;
  inset: 0;
  pointer-events: none;
}

.overlay .clock {
  position: absolute;
  left: calc(32 * var(--u));
  top: 20cqh;
  width: calc(50cqw - 360 * var(--u));
  font-size: calc(22 * var(--u));
  text-shadow: 0 0 calc(10 * var(--u)) var(--color-night-950);
}

h1 {
  overflow-wrap: anywhere;
  font-size: 1.4em;
  font-weight: 600;
  line-height: 1.1;
}

.time {
  display: block;
  font-size: 5.1em;
  font-weight: 700;
  line-height: 1;
  letter-spacing: -0.02em;
  white-space: nowrap;
}

.state {
  color: var(--color-coral-400);
  font-size: 1.15em;
  font-weight: 600;
}

.left {
  display: block;
  color: var(--color-night-200);
}

.fastest {
  margin-top: 0.7em;
  color: var(--color-night-200);
  overflow-wrap: anywhere;
}

.fastest b {
  color: #ffffff;
}

.said {
  margin-top: 0.5em;
  overflow-wrap: anywhere;
  font-size: 1.35em;
  font-weight: 700;
  line-height: 1.1;
}

.said.long {
  font-size: 1.08em;
}

.list {
  position: absolute;
  right: calc(32 * var(--u));
  top: 14cqh;
  width: min(calc(50cqw - 353 * var(--u)), calc(400 * var(--u)));
  pointer-events: auto;
}

.overlay .notice {
  position: absolute;
  left: 50%;
  top: 9.5cqh;
  max-width: calc(620 * var(--u));
  translate: -50% 0;
  pointer-events: auto;
  text-align: center;
  font-size: calc(19 * var(--u));
}

/* With buttons beside the words, it stays above the big screen. */
.overlay .notice:not(.centre):has(button) {
  width: max-content;
  max-width: none;
}

.overlay .notice.centre {
  font-size: calc(25 * var(--u));
  top: 20cqh;
  display: grid;
  place-content: center;
  width: calc(620 * var(--u));
  height: 37cqh;
}

.plain {
  display: grid;
  gap: 1rem;
}

.plain .clock {
  font-size: 1.25rem;
}

.plain .time {
  font-size: min(5rem, 22vw);
}
</style>
