<script setup lang="ts">
import type { Form } from '~/composables/use-settings'
import { api, ApiError } from '~/lib/api'
import { fieldsOf, type ListInfo, type ListItem, type ListType, type Option, type Values } from '~/lib/settings'

// A list of things with their own settings, such as timers. A new one is filled in before it is saved.
const props = defineProps<{ list: ListInfo }>()
const { data, app, marks, held, formOf, change, addItem, removeItem, moveItem } = useSettings()
const { quietly, racing } = useFeed()
const route = useRoute()
const router = useRouter()

const isTimers = computed(() => props.list.name === 'timing')
const thing = computed(() => isTimers.value ? 'timer' : props.list.name === 'game-types' ? 'game' : 'item')
const items = computed(() => data[props.list.name]?.items ?? [])
const typeOf = (item: ListItem): ListType | undefined => props.list.types.find(type => type.name === item.type)
const locked = computed(() => racing.value && props.list.lockedWhileRacing)
const TEST_MS = 30000

/** FPVTrackside lists those that count laps first, then splits, then race control, each in the saved order. */
const systems = computed(() => {
  const order = (item: ListItem): number => item.type === 'ELRSSettings' ? 2 : items.value.length > 1 && item.values.role === 'Split' ? 1 : 0
  const sorted = [...items.value].sort((a, b) => order(a) - order(b))
  const live = app.value?.timingSystems ?? []
  return new Map(live.length === sorted.length ? sorted.map((item, i) => [item.key, live[i]!]) : [])
})

const draft = ref<{ type: string, values: Values } | null>(null)
const draftType = computed(() => props.list.types.find(type => type.name === draft.value?.type))
const draftForm = computed<Form>(() => ({ id: 'new', values: draft.value?.values ?? {}, fields: draftType.value?.fields ?? [], locked: null, needsRestart: false, save: async () => {} }))
const draftBox = useTemplateRef<HTMLElement>('draftBox')

async function begin(type: ListType): Promise<void> {
  draft.value = { type: type.name, values: { ...type.defaults } }
  await nextTick()
  draftBox.value?.scrollIntoView({ block: 'center' })
  draftBox.value?.querySelector<HTMLElement>('input, button[role=combobox]')?.focus({ preventScroll: true })
}
watch([() => route.query.add, () => props.list] as const, ([wanted]) => {
  const type = props.list.types.find(item => item.name === wanted)
  if (!type) return
  void begin(type)
  void router.replace({ query: {} })
}, { immediate: true })

const answers = reactive<Record<string, { state: 'testing' | 'ok' | 'problem', text: string }>>({})
async function test(id: string, key: number | undefined, type: string, values: Values): Promise<void> {
  answers[id] = { state: 'testing', text: 'Trying to connect. This can take 15 seconds, and nothing else answers meanwhile.' }
  try {
    const { ok, problem } = await quietly(() => api.write<{ ok: boolean, problem: string | null }>('POST', `settings-lists/${props.list.name}/test`, { key, type, values }, TEST_MS))
    answers[id] = ok ? { state: 'ok', text: 'It works.' } : { state: 'problem', text: problem ?? 'It didn\'t answer.' }
  }
  catch (error) {
    answers[id] = { state: 'problem', text: error instanceof ApiError ? error.message : String(error) }
  }
}
/** They go by place in the list. */
watch(() => items.value.map(item => item.type).join(), () => {
  for (const id of Object.keys(answers)) if (id !== 'new') delete answers[id]
})
const testing = computed(() => Object.values(answers).some(answer => answer.state === 'testing'))

async function add(): Promise<void> {
  const { type, values } = draft.value!
  await addItem(props.list, type, String(values.name ?? draftType.value!.label), values)
  if (marks[props.list.name]?.state === 'saved') draft.value = null
}
const edit = (form: Form, option: Option, value: unknown): void => void change(form, option, value)
</script>

<template>
  <div class="space-y-6">
    <section v-for="(item, i) in items" :key="`${item.key} ${item.type}`" :aria-label="item.title">
      <div class="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-night-600 pb-2">
        <h3 class="text-2xl font-semibold">
          {{ item.title }}
        </h3>
        <p v-if="systems.get(item.key)" :class="systems.get(item.key)!.connected ? 'text-toned' : 'text-coral-400'">
          {{ systems.get(item.key)!.connected ? '✓ Connected' : '✕ Not connected' }}<template v-if="systems.get(item.key)!.status">
            · {{ systems.get(item.key)!.status }}
          </template>
        </p>
        <div class="ml-auto flex flex-wrap gap-2">
          <UButton v-if="typeOf(item)?.canTest" size="lg" color="neutral" variant="subtle" :disabled="locked || testing || !!held[`${list.name}/${item.key}`]" @click="test(String(item.key), item.key, item.type, item.values)">
            Test connection
          </UButton>
          <UButton v-if="i > 0" size="lg" color="neutral" variant="subtle" :disabled="locked" :aria-label="`Move ${item.title} up`" @click="moveItem(list, item, -1)">
            ↑
          </UButton>
          <UButton v-if="i < items.length - 1" size="lg" color="neutral" variant="subtle" :disabled="locked" :aria-label="`Move ${item.title} down`" @click="moveItem(list, item, 1)">
            ↓
          </UButton>
          <UButton size="lg" color="neutral" variant="subtle" :disabled="locked" :aria-label="`Remove ${item.title}`" @click="removeItem(list, item)">
            Remove
          </UButton>
        </div>
      </div>
      <p v-if="answers[String(item.key)]" role="status" class="py-2" :class="answers[String(item.key)]!.state === 'problem' ? 'text-coral-400' : 'text-white'">
        {{ answers[String(item.key)]!.text }}
      </p>
      <FormOptions v-if="typeOf(item)" class="mt-2" :options="fieldsOf(list.name, typeOf(item)!)" :form-for="() => formOf(list, item)" @change="edit" />
    </section>

    <p v-if="!items.length && !draft" class="text-xl text-toned">
      {{ isTimers ? 'No timers yet, so laps are only counted by hand.' : 'None yet.' }}
    </p>

    <section v-if="draft && draftType" ref="draftBox" class="border border-night-400 p-3" aria-labelledby="draft">
      <h3 id="draft" class="text-2xl font-semibold">
        New {{ thing }}: {{ draftType.label }}
      </h3>
      <FormOptions :key="draft.type" class="mt-2" :options="fieldsOf(list.name, draftType)" :form-for="() => draftForm" @change="(_, option, value) => draft!.values[option.field.name] = value" />
      <p v-if="answers.new" role="status" class="py-2" :class="answers.new.state === 'problem' ? 'text-coral-400' : 'text-white'">
        {{ answers.new.text }}
      </p>
      <div class="mt-3 flex flex-wrap gap-2">
        <UButton size="xl" :disabled="locked || testing" @click="add">
          Add {{ thing }}
        </UButton>
        <UButton v-if="draftType.canTest" size="xl" color="neutral" variant="subtle" :disabled="locked || testing" @click="test('new', undefined, draft.type, draft.values)">
          Test connection
        </UButton>
        <UButton size="xl" color="neutral" variant="subtle" @click="draft = null">
          Cancel
        </UButton>
      </div>
    </section>
    <SaveMark :mark="marks[list.name]" />

    <section v-if="list.canAdd && !draft" :aria-label="`Add a ${thing}`">
      <h3 class="text-xl font-semibold">
        Add a {{ thing }}
      </h3>
      <div class="mt-2 flex flex-wrap gap-2">
        <UButton v-for="type in list.types" :key="type.name" size="lg" color="neutral" variant="subtle" :disabled="locked" @click="begin(type)">
          {{ type.label }}
        </UButton>
      </div>
      <p v-if="locked" class="mt-2 text-toned">
        This can't be changed while a race is being flown.
      </p>
    </section>
  </div>
</template>
