<script setup lang="ts">
import type { Question } from '~/components/ask-first.vue'
import type { Form } from '~/composables/use-settings'
import type { Option } from '~/lib/settings'

// Settings on a page: the everyday ones, then the rare ones under Advanced.
const props = defineProps<{ options: Option[], formFor: (option: Option) => Form, offers?: Record<string, string[] | undefined> }>()
const emit = defineEmits<{ change: [form: Form, option: Option, value: unknown] }>()
const { marks, held, restarts, lockOn, suggestions, readSuggestions } = useSettings()
const route = useRoute()
const question = shallowRef<Question | null>(null)

interface Row { option: Option, form: Form, id: string }
const rows = computed<Row[]>(() => props.options.map((option) => {
  const form = props.formFor(option)
  return { option, form, id: `${form.id}.${option.field.name}` }
}).filter(({ form, option }) => option.field.name in form.values))
const everyday = computed(() => rows.value.filter(({ option }) => !option.entry.advanced))
const rare = computed(() => rows.value.filter(({ option }) => option.entry.advanced))
const open = ref(false)
watch(() => route.query.option, (wanted) => {
  if (String(wanted).startsWith('command/') || rare.value.some(({ option, id }) => option.id === wanted || id === wanted)) open.value = true
}, { immediate: true })

watch(() => props.options.map(option => option.field.name).join(), names => void readSuggestions(names.split(',')), { immediate: true })
const offersFor = ({ option: { field } }: Row): string[] | undefined => props.offers?.[field.name] ?? suggestions(field.name)

/** The password is asked for just below the address that changed last. */
const asksAfter = ({ form, option }: Row): boolean => Object.keys(held[form.id] ?? {}).at(-1) === option.field.name

function change({ form, option }: Row, value: unknown): void {
  const text = option.entry.confirm
  if (text && value === true) question.value = { title: `${option.name}?`, text, yes: option.name, act: () => emit('change', form, option, value) }
  else emit('change', form, option, value)
}
const valueOf = ({ form, option: { field } }: Row): unknown => held[form.id] && field.name in held[form.id]! ? held[form.id]![field.name] : form.values[field.name]
</script>

<template>
  <div>
    <template v-for="row in everyday" :key="row.id">
      <OptionRow :id="row.id" :option="row.option" :value="valueOf(row)" :offers="offersFor(row)" :mark="marks[row.id]" :locked="lockOn(row.form, row.option.field)" :waiting="row.id in restarts" @change="change(row, $event)" />
      <PasswordAgain v-if="asksAfter(row)" :form="row.form" />
    </template>
    <details v-if="rare.length || $slots.default" class="mt-2" :open="open" @toggle="open = ($event.target as HTMLDetailsElement).open">
      <summary class="cursor-pointer px-[0.9rem] py-2 text-lg text-toned hover:text-white">
        Advanced<span v-if="rare.length"> ({{ rare.length }})</span>
      </summary>
      <template v-for="row in rare" :key="row.id">
        <OptionRow :id="row.id" :option="row.option" :value="valueOf(row)" :offers="offersFor(row)" :mark="marks[row.id]" :locked="lockOn(row.form, row.option.field)" :waiting="row.id in restarts" @change="change(row, $event)" />
        <PasswordAgain v-if="asksAfter(row)" :form="row.form" />
      </template>
      <slot />
    </details>
    <AskFirst v-model="question" />
  </div>
</template>
