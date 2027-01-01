<script setup lang="ts">
import type { Form } from '~/composables/use-settings'
import { secretsTiedTo } from '~/lib/settings'

// FPVTrackside won't send a saved password to a new address, so the two are saved together.
const props = defineProps<{ form: Form }>()
const { held, marks, saveHeld } = useSettings()
const typed = reactive<Record<string, string>>({})
const fields = computed(() => [...new Set(Object.keys(held[props.form.id] ?? {}).flatMap(name => secretsTiedTo(name, props.form.fields, props.form.values)))])
const save = (): Promise<void> => saveHeld(props.form, Object.fromEntries(fields.value.map(({ name }) => [name, typed[name] ?? ''])))
</script>

<template>
  <form class="my-0.5 space-y-2 border-l-4 border-white bg-night-800 px-[0.9rem] py-3" @submit.prevent="save">
    <p class="text-xl font-semibold">
      The address has changed, so type the password again
    </p>
    <p class="text-base text-toned">
      FPVTrackside won't send a saved password to a new address by itself. The new address isn't saved until you do.
    </p>
    <div class="flex flex-wrap items-center gap-2">
      <UInput v-for="field in fields" :key="field.name" v-model="typed[field.name]" type="password" autocomplete="off" :aria-label="field.label" :placeholder="field.label" size="xl" />
      <UButton type="submit" size="xl">
        Save both
      </UButton>
      <UButton size="xl" color="neutral" variant="subtle" @click="delete held[form.id]">
        Keep the old address
      </UButton>
    </div>
    <SaveMark :mark="marks[`${form.id}.held`]" />
  </form>
</template>
