<script setup lang="ts">
defineProps<{ floating?: boolean }>()
const links = [
  { to: '/', label: 'Live' },
  { to: '/rounds', label: 'Rounds' },
  { to: '/results', label: 'Results' },
  { to: '/pilots', label: 'Pilots' },
  { to: '/training', label: 'Training' },
]
</script>

<template>
  <header class="pointer-events-auto" :class="floating ? 'absolute inset-x-0 top-0 z-10 bg-linear-to-b from-night-950 from-75% to-transparent pb-3' : 'relative'">
    <div class="flex min-h-16 flex-wrap items-center gap-x-6 gap-y-2 px-4 py-2 lg:px-8">
      <nav aria-label="Pages" class="-mx-1.5 flex sm:mx-0">
        <NuxtLink
          v-for="link in links" :key="link.to" :to="link.to"
          class="border-b-3 border-transparent px-1.5 py-2 text-lg text-toned hover:text-white sm:px-4 sm:text-xl"
          exact-active-class="border-coral-500! font-semibold text-white!"
        >
          {{ link.label }}
        </NuxtLink>
        <a href="/seeder" class="flex items-center gap-1 border-b-3 border-transparent px-1.5 py-2 text-lg text-toned hover:text-white sm:px-4 sm:text-xl">
          Seeder <UIcon name="i-lucide-arrow-up-right" class="size-4" />
        </a>
      </nav>
      <div class="flex flex-wrap items-center gap-2 lg:ml-auto">
        <slot />
      </div>
    </div>
  </header>
</template>
