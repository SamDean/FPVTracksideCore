<script setup lang="ts">
import { fieldsOf, type ListInfo } from '~/lib/settings'

const props = defineProps<{ list: ListInfo }>()
const { data, marks, formOf, change, moveItem } = useSettings()
const route = useRoute()
const items = computed(() => data[props.list.name]?.items ?? [])
const on = computed(() => fieldsOf(props.list.name, props.list.types[0]!).find(option => option.field.name === 'enabled')!)
</script>

<template>
  <section>
    <h3 class="text-xl font-semibold">
      Columns in exported results
    </h3>
    <p class="pb-1 text-base text-toned">
      In this order, from left to right.
    </p>
    <ol>
      <li v-for="(item, i) in items" :key="item.key" class="mt-0.5 flex items-center gap-2 bg-night-900/60 px-[0.9rem] py-1.5" :class="{ 'bg-night-800!': route.query.option === `export-columns/${item.title}` }" :data-option="`export-columns/${item.title}`">
        <span class="grow text-xl font-semibold">{{ item.title }}</span>
        <SaveMark :mark="marks[`${list.name}/${item.key}.enabled`]" />
        <UButton size="lg" color="neutral" variant="subtle" :disabled="i === 0" :aria-label="`Move ${item.title} up`" @click="moveItem(list, item, -1)">
          ↑
        </UButton>
        <UButton size="lg" color="neutral" variant="subtle" :disabled="i === items.length - 1" :aria-label="`Move ${item.title} down`" @click="moveItem(list, item, 1)">
          ↓
        </UButton>
        <USwitch :model-value="!!item.values.enabled" :aria-label="`Include ${item.title}`" size="xl" @update:model-value="change(formOf(list, item), on, $event)" />
      </li>
    </ol>
    <SaveMark :mark="marks[list.name]" />
  </section>
</template>
