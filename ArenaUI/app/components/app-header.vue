<script setup lang="ts">
defineProps<{ floating?: boolean }>()
const { connection, event, inTraining, isAdmin } = useFeed()
const route = useRoute()
const links = computed(() => inTraining.value ? TRAINING_LINKS : RACE_LINKS)
const RACE_LINKS = [
  { to: '/', label: 'Live' },
  { to: '/rounds', label: 'Rounds' },
  { to: '/results', label: 'Results' },
  { to: '/pilots', label: 'Pilots' },
  { to: '/training', label: 'Training' },
  { to: '/settings', label: 'Settings' },
]
const TRAINING_LINKS = RACE_LINKS.slice(-2)
const here = (to: string): boolean => to === '/' ? route.path === '/' : route.path.startsWith(to)
</script>

<template>
  <header class="pointer-events-auto" :class="floating ? 'absolute inset-x-0 top-0 z-10 bg-linear-to-b from-night-950 from-75% to-transparent pb-3' : 'relative'">
    <div class="flex h-7 items-center bg-night-900/80 px-2 lg:px-6">
      <NuxtLink v-if="inTraining && isAdmin" to="/event" class="top-link font-semibold text-white!">
        <span aria-hidden="true">← </span>Back to racing
      </NuxtLink>
      <NuxtLink v-else-if="!inTraining && (event || connection === 'no-event')" to="/event" class="top-link min-w-0 truncate font-semibold text-white!" :title="event ? 'Change event' : undefined">
        {{ event?.name ?? 'Open an event' }}
      </NuxtLink>
      <div class="ml-auto flex shrink-0 items-center">
        <NuxtLink to="/settings/sharing" class="top-link">
          Share
        </NuxtLink>
        <a v-if="!inTraining" href="/seeder" class="top-link">Seeder <UIcon name="i-lucide-arrow-up-right" class="size-3.5 align-[-0.1em]" /></a>
        <SignIn />
      </div>
    </div>
    <div class="flex min-h-12 flex-wrap items-center gap-x-6 gap-y-2 px-4 pb-1 lg:px-8">
      <nav aria-label="Pages" class="-mx-1.5 flex sm:mx-0">
        <NuxtLink
          v-for="link in links" :key="link.to" :to="link.to" :aria-current="here(link.to) ? 'page' : undefined"
          class="border-b-3 px-1.5 py-1.5 text-lg hover:text-white sm:px-4 sm:text-xl" :class="here(link.to) ? 'border-coral-500 font-semibold text-white' : 'border-transparent text-toned'"
        >
          {{ link.label }}
        </NuxtLink>
      </nav>
      <div class="flex flex-wrap items-center gap-2 lg:ml-auto">
        <TrainingPause v-if="inTraining" :elsewhere="route.path !== '/training'" />
        <slot />
      </div>
    </div>
  </header>
</template>
