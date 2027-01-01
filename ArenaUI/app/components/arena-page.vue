<script setup lang="ts">
// A page with its own place in the arena, or a plain layout where the arena doesn't fit.
defineProps<{ arena: boolean }>()
const { connection } = useFeed()
const route = useRoute()
</script>

<template>
  <div :class="arena ? 'pointer-events-none relative h-dvh overflow-hidden' : 'hall'">
    <AppHeader :floating="arena">
      <p v-if="connection === 'offline'" role="status" class="text-lg text-coral-400">
        FPVTrackside isn't answering
      </p>
      <UButton v-if="connection === 'no-event' && !['/', '/event', '/training'].includes(route.path)" size="xl" to="/event">
        Open an event
      </UButton>
      <slot name="actions" />
      <MotionToggle v-if="arena" class="ml-2" />
    </AppHeader>
    <main v-if="arena" class="over-arena">
      <slot />
    </main>
    <main v-else class="mx-auto max-w-3xl px-4 pt-3 pb-16">
      <slot name="plain" />
    </main>
  </div>
</template>
