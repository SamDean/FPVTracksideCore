<script setup lang="ts">
import { SOUND_GROUPS } from '~/data/settings-map'
import { api } from '~/lib/api'
import { fieldsOf, type ListInfo, type ListItem, soundFor } from '~/lib/settings'

const props = defineProps<{ list: ListInfo }>()
const { data, marks, formOf, change } = useSettings()
const { data: playable } = useResource<{ sounds: string[] }>('sound', 600000)
const { run } = useCommand()
const route = useRoute()
const open = ref<number | null>(null)

const items = computed(() => data[props.list.name]?.items ?? [])
const named = new Set(SOUND_GROUPS.flatMap(group => group.sounds.map(sound => sound.title)))
const groups = computed(() => [
  ...SOUND_GROUPS.map(group => ({ name: group.name, items: group.sounds.flatMap(sound => items.value.filter(item => item.title === sound.title)) })),
  { name: 'New', items: items.value.filter(item => !named.has(item.title)) },
].filter(group => group.items.length))
const options = computed(() => fieldsOf(props.list.name, props.list.types[0]!))
const on = computed(() => options.value.find(option => option.field.name === 'enabled')!)
const idOf = (item: ListItem): string => `sounds/${item.title}`
const nameIn = (item: ListItem): string | undefined => playable.value?.sounds.find(name => name.toLowerCase() === item.title.replaceAll(' ', '').toLowerCase())
const play = (sound: string): Promise<void> => run(async () => void await api.write('POST', 'sound/play', { sound }))

watch([() => route.query.option, items] as const, ([wanted]) => {
  const item = items.value.find(other => idOf(other) === wanted || String(wanted).startsWith(`sounds/${other.key}.`))
  if (item && open.value === null) open.value = item.key!
}, { immediate: true })
</script>

<template>
  <div class="space-y-6">
    <section v-for="group in groups" :key="group.name">
      <h3 class="pb-1 text-xl font-semibold">
        {{ group.name }}
      </h3>
      <div v-for="item in group.items" :key="item.key" class="sound" :class="{ lit: route.query.option === idOf(item) }" :data-option="idOf(item)">
        <div class="flex items-center gap-3 px-[0.9rem] py-2">
          <div class="min-w-0 grow">
            <h4 class="text-xl font-semibold">
              {{ soundFor(item.title).name }}
            </h4>
            <p class="text-base leading-snug text-toned">
              {{ soundFor(item.title).text }} <span class="text-night-300">{{ item.values.filename ? `Plays ${item.values.filename}` : item.values.textToSpeech ? `“${String(item.values.textToSpeech).trim()}”` : 'Says nothing' }}</span>
            </p>
            <SaveMark :mark="marks[`sounds/${item.key}.enabled`]" />
          </div>
          <UButton size="lg" color="neutral" variant="subtle" :aria-expanded="open === item.key" :aria-label="`Edit ${soundFor(item.title).name}`" @click="open = open === item.key ? null : item.key!">
            {{ open === item.key ? 'Close' : 'Edit' }}
          </UButton>
          <UButton v-if="nameIn(item)" size="lg" color="neutral" variant="subtle" :aria-label="`Play ${soundFor(item.title).name}`" @click="play(nameIn(item)!)">
            Play
          </UButton>
          <USwitch :model-value="!!item.values.enabled" :aria-label="`${soundFor(item.title).name} on`" size="xl" @update:model-value="change(formOf(list, item), on, $event)" />
        </div>
        <FormOptions v-if="open === item.key" class="pb-2 pl-4" :options="options.filter(option => option !== on)" :form-for="() => formOf(list, item)" @change="(form, option, value) => change(form, option, value)" />
      </div>
    </section>
  </div>
</template>

<style scoped>
.sound {
  margin-top: 2px;
  border-left: 4px solid transparent;
  background: rgb(8 34 43 / 0.75);
  scroll-margin-block: 7rem;
}

.lit {
  border-color: var(--color-coral-500);
  background: var(--color-night-800);
}
</style>
