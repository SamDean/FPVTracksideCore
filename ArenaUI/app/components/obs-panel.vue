<script setup lang="ts">
import type { ObsRule } from '~/composables/use-settings'
import { api } from '~/lib/api'

// What FPVTrackside does in OBS as the race goes on.
const ACTIONS = [
  { value: 'scene', label: 'Switch to a scene' },
  { value: 'filter', label: 'Switch a filter' },
  { value: 'hotkeyName', label: 'Press an OBS hotkey' },
  { value: 'hotkeySequence', label: 'Press keys' },
]
const { app, values, marks, saveRules, mark, refresh } = useSettings()
const rules = computed(() => (values.obs?.rules ?? []) as ObsRule[])
const live = computed(() => app.value?.obs)
const inWords = (name: string): string => name.replace(/([a-z])([A-Z0-9])/g, '$1 $2').replace(/^(.)(.*)$/, (_, first: string, rest: string) => first + rest.toLowerCase())
const triggers = computed(() => (live.value?.triggers ?? []).map(value => ({ value, label: inWords(value) })))
const { data: scenes } = useResource<string[]>(() => live.value?.connected ? 'obs/scenes' : null, 30000)
const { data: sources } = useResource<string[]>(() => live.value?.connected ? 'obs/sources' : null, 30000)
const { data: hotkeys } = useResource<string[]>(() => live.value?.connected ? 'obs/hotkeys' : null, 60000)

const draft = ref<ObsRule>({ trigger: '', action: 'scene' })
const TEXTS: Record<string, { key: 'scene' | 'source' | 'filter' | 'hotkey' | 'modifiers', label: string, list?: string, optional?: boolean }[]> = {
  scene: [{ key: 'scene', label: 'Scene', list: 'obs-scenes' }],
  filter: [{ key: 'source', label: 'Source', list: 'obs-sources' }, { key: 'filter', label: 'Filter' }],
  hotkeyName: [{ key: 'hotkey', label: 'Hotkey name', list: 'obs-hotkeys' }],
  hotkeySequence: [{ key: 'hotkey', label: 'Key, such as OBS_KEY_F1' }, { key: 'modifiers', label: 'With, such as Control, Shift', optional: true }],
}
const complete = (rule: ObsRule): boolean => !!rule.trigger && (TEXTS[rule.action] ?? []).every(({ key, optional }) => optional || !!rule[key])
const told = (rule: ObsRule): string => `${inWords(rule.trigger)}: ${[ACTIONS.find(({ value }) => value === rule.action)?.label ?? rule.action, rule.scene, rule.source, rule.filter, rule.action === 'filter' ? rule.enable ? 'on' : 'off' : null, rule.hotkey, rule.modifiers].filter(Boolean).join(' · ')}`

async function add(): Promise<void> {
  const rule = { ...draft.value, ...(draft.value.action === 'filter' ? { enable: draft.value.enable ?? true } : {}) }
  await saveRules([...rules.value, rule], 'OBS rule added')
  if (marks['obs.rules']?.state === 'saved') draft.value = { trigger: '', action: 'scene' }
}
const set = (change: { active?: boolean, reconnect?: boolean }): Promise<boolean> => mark('obs.live', async () => {
  await api.write('PATCH', 'obs', change)
  await refresh(['view'])
}, 'Done')
</script>

<template>
  <div class="space-y-5">
    <div v-if="values.obs?.enabled" class="flex flex-wrap items-center gap-3">
      <p class="text-xl" :class="live?.connected ? '' : 'text-coral-400'">
        {{ live?.connected ? live.active ? '✓ Connected to OBS' : 'Connected to OBS, and paused' : '✕ Not connected to OBS' }}
      </p>
      <UButton v-if="live?.connected" size="lg" color="neutral" variant="subtle" @click="set({ active: !live.active })">
        {{ live.active ? 'Pause' : 'Carry on' }}
      </UButton>
      <UButton size="lg" color="neutral" variant="subtle" @click="set({ reconnect: true })">
        Connect again
      </UButton>
      <SaveMark :mark="marks['obs.live']" />
    </div>

    <section data-option="obs.rules">
      <h3 class="text-xl font-semibold">
        Rules
      </h3>
      <p v-if="!rules.length" class="text-toned">
        None yet. Add one to change something in OBS when something happens here.
      </p>
      <ul>
        <li v-for="(rule, i) in rules" :key="i" class="mt-0.5 flex items-center gap-3 bg-night-900/60 px-[0.9rem] py-1.5">
          <span class="min-w-0 grow wrap-anywhere">{{ told(rule) }}</span>
          <UButton size="lg" color="neutral" variant="subtle" :aria-label="`Remove ${told(rule)}`" @click="saveRules(rules.filter(other => other !== rule), 'OBS rule removed')">
            Remove
          </UButton>
        </li>
      </ul>
      <form class="mt-3 grid gap-2 sm:grid-cols-2" @submit.prevent="add">
        <USelect v-model="draft.trigger" :items="triggers" placeholder="When" aria-label="When" size="xl" />
        <USelect v-model="draft.action" :items="ACTIONS" aria-label="Do" size="xl" />
        <UInput v-for="field in TEXTS[draft.action]" :key="field.key" :model-value="draft[field.key] ?? ''" :list="field.list" :placeholder="field.label" :aria-label="field.label" size="xl" @update:model-value="draft[field.key] = String($event)" />
        <USwitch v-if="draft.action === 'filter'" :model-value="draft.enable ?? true" label="Turn the filter on" size="xl" @update:model-value="draft.enable = $event" />
        <div class="sm:col-span-2">
          <UButton type="submit" size="xl" :disabled="!complete(draft)">
            Add rule
          </UButton>
        </div>
      </form>
      <datalist id="obs-scenes">
        <option v-for="name in scenes ?? []" :key="name" :value="name" />
      </datalist>
      <datalist id="obs-sources">
        <option v-for="name in sources ?? []" :key="name" :value="name" />
      </datalist>
      <datalist id="obs-hotkeys">
        <option v-for="name in hotkeys ?? []" :key="name" :value="name" />
      </datalist>
      <SaveMark :mark="marks['obs.rules']" />
    </section>
  </div>
</template>
