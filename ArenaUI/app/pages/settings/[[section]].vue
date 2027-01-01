<script setup lang="ts">
import type { Network } from '~/components/sharing-panel.vue'
import { GROUPS, SOUND_GROUPS } from '~/data/settings-map'
import { fieldsOf, find, groupOf, type Hit, inWords, isChanged, listsIn, type Option, optionHit, optionsIn, sectionOf, SECTIONS, soundFor, unitFor } from '~/lib/settings'

const EVERY_MS = 10000

const route = useRoute()
const router = useRouter()
const { connection, info, event, isAdmin, racing, inTraining, canControl } = useFeed()
const { state: training } = useTrainingControl()
const settings = useSettings()
const { groups, lists, commands, app, values, data, problems, marks, undo, restarts, waiting, ready } = settings
const { items: cameras, channels, places } = useCameraSetup()
const { run } = useCommand()
const asking = ref(false)
const { data: network, error: networkError } = useResource<Network>('network', () => asking.value ? 1000 : EVERY_MS)
watch(network, next => asking.value = !!next?.asking)
const search = ref('')
const at = ref(0)
const box = useTemplateRef('box')
const content = useTemplateRef('content')

const section = computed(() => sectionOf(String(route.params.section ?? '')))
const group = computed(() => GROUPS.find(item => item.sections.some(other => other === section.value)))
const shownGroups = computed(() => !inTraining.value ? GROUPS : GROUPS.map(item => ({ ...item, sections: item.sections.filter(other => !other.raceOnly) })).filter(item => item.sections.length))
const has = (id: string): boolean => !inTraining.value || !sectionOf(id)?.raceOnly
const next = computed(() => section.value && SECTIONS.slice(SECTIONS.indexOf(section.value) + 1).find(item => has(item.id)))
const options = computed(() => section.value ? optionsIn(section.value.id, groups.value).filter(option => option.id !== 'event.channelsString') : [])
const shownLists = computed(() => section.value ? listsIn(section.value.id, lists.value) : [])
/** Some of this section can't be changed while it times. */
const stopsTraining = computed(() => section.value?.panel === 'channels' || shownLists.value.some(list => list.lockedWhileRacing) || options.value.some(option => groups.value.some(item => item.name === option.source && item.lockedWhileRacing)))
const ownCommands = computed(() => commands.value.filter(command => section.value?.commands?.includes(command.name)))
const sharedCommands = computed(() => commands.value.filter(command => !SECTIONS.some(item => item.commands?.includes(command.name))))

/** Why some of this section is missing, in FPVTrackside's words. */
const sources = computed(() => [...new Set([...options.value.map(option => option.source), ...shownLists.value.map(list => list.name)])])
const problem = computed(() => {
  if (!section.value || !ready.value) return null
  if (section.value.id === 'sharing' || section.value.id === 'people') return null
  if (connection.value === 'no-event') return 'Open an event first. These settings are only there once one is open.'
  const wanted = [...new Set(section.value.options.map(option => option.key.split('.')[0]!))]
  const reason = problems.settings ?? problems['settings-lists'] ?? wanted.map(source => problems[source]).find(Boolean) ?? (section.value.panel === 'desktop' ? problems.commands : undefined)
  return reason ? `Some of this can't be shown. ${reason}.` : null
})

watch([isAdmin, () => info.value?.eventId, connection] as const, ([admin, , state]) => {
  if (admin && (state === 'online' || state === 'no-event')) void settings.load()
}, { immediate: true })
const timer = setInterval(() => {
  if (isAdmin.value && connection.value === 'online' && !document.hidden) void settings.refresh([...new Set(['view', ...sources.value])])
}, EVERY_MS)
onScopeDispose(() => clearInterval(timer))

// ───────────────────────── what needs a look ─────────────────────────

interface State { text: string, alert?: boolean }
function stateOf(id: string): State | null {
  const mine = optionsIn(id, groups.value)
  const names = [...mine.map(option => option.id), ...listsIn(id, lists.value).map(list => list.name)]
  if (Object.keys(restarts.value).some(key => names.some(name => key === name || key.startsWith(`${name}/`)))) return { text: 'Needs a restart', alert: true }
  switch (id) {
    case 'timers': {
      const count = data.timing?.items.length
      const on = app.value?.timingSystems.filter(system => system.connected).length ?? 0
      if (count === undefined) return null
      return count ? { text: on === count ? `${on} connected` : `${on} of ${count} connected`, alert: on < count } : { text: 'None' }
    }
    case 'cameras': {
      if (!data.cameras) return null
      if (!cameras.value.length) return { text: 'None' }
      const shown = channels.value.filter(({ value }) => places.value.has(value)).length
      return { text: `${shown} of ${channels.value.length} channels`, alert: shown < channels.value.length }
    }
    case 'channels': return event.value ? { text: String(event.value.channels.length) } : null
    case 'sharing': return network.value && { text: network.value.asking ? 'Waiting for Windows' : network.value.shared ? 'Shared' : 'This PC only', alert: network.value.asking || !!network.value.problem }
    case 'obs': return values.obs?.enabled ? { text: app.value?.obs.connected ? 'Connected' : 'Not connected', alert: !app.value?.obs.connected } : null
    case 'auto-runner': if (values.view?.autoRunnerPaused) return { text: 'Paused' }; break
    case 'race': if (values.event?.rulesLocked) return { text: 'Locked' }; break
    case 'speech': if (values.view?.muteTts || values.view?.muteWav) return { text: 'Muted', alert: true }; break
  }
  const changed = mine.filter(option => isChanged(option, values[option.source]?.[option.field.name])).length
  return changed ? { text: `${changed} changed` } : null
}
const states = computed(() => new Map(SECTIONS.map(item => [item.id, stateOf(item.id)])))

// ───────────────────────── finding an option ─────────────────────────

const hit = (id: string, to: string, name: string, text: string, where: string, words: string): Hit => ({ id, to, name, text, section: where, words: [name, `${words} ${sectionOf(where)!.name}`, `${text} ${sectionOf(where)!.words ?? ''}`] })
const hits = computed<Hit[]>(() => [
  ...SECTIONS.flatMap(item => optionsIn(item.id, groups.value).map(option => optionHit(option, item.id))),
  ...lists.value.flatMap((list) => {
    const where = SECTIONS.find(item => listsIn(item.id, [list]).length)!.id
    const fields = new Map<string, Option>(list.types.flatMap(type => fieldsOf(list.name, type).map(option => [option.name, option] as const)))
    return [
      ...(list.addsFromAvailable ? [hit('add/camera', `/settings/${where}`, 'Add a camera', 'Finds what is plugged in.', where, 'new plug')] : []),
      ...(list.canAdd && !list.addsFromAvailable ? list.types.map(type => hit(`add/${type.name}`, `/settings/${where}?add=${type.name}`, list.name === 'timing' ? `${type.label} timer` : type.label, `Add one to ${sectionOf(where)!.name.toLowerCase()}.`, where, `new ${type.name}`)) : []),
      ...(list.canAdd ? [...fields.values()].map(option => optionHit(option, where)) : []),
    ]
  }),
  ...SOUND_GROUPS.flatMap(item => item.sounds).filter(sound => data.sounds?.items.some(item => item.title === sound.title)).map(sound => hit(`sounds/${sound.title}`, `/settings/sounds?option=${encodeURIComponent(`sounds/${sound.title}`)}`, sound.name, sound.text, 'sounds', `${sound.title} ${sound.words ?? ''} sound announcement`)),
  ...(data['export-columns']?.items ?? []).map(item => hit(`export-columns/${item.title}`, `/settings/exports?option=${encodeURIComponent(`export-columns/${item.title}`)}`, item.title, 'A column in exported results.', 'exports', 'export column')),
  hit('restart', '/settings/general?option=restart', 'Restart FPVTrackside', 'Loads everything again, for settings that wait for a restart.', 'general', 'reload'),
  ...commands.value.map(command => hit(`command/${command.name}`, `/settings/${SECTIONS.find(item => item.commands?.includes(command.name))?.id ?? 'desktop'}?option=${encodeURIComponent(`command/${command.name}`)}`, command.summary.replace(/ \([^)]*\)$/, ''), 'A button for FPVTrackside\'s own window.', SECTIONS.find(item => item.commands?.includes(command.name))?.id ?? 'desktop', command.name)),
  ...SECTIONS.map(item => hit(`section/${item.id}`, `/settings/${item.id}`, item.name, item.text, item.id, `${item.words ?? ''} ${groupOf(item.id)}`)),
])
const found = computed(() => find(search.value, hits.value.filter(item => has(item.section))))
watch(search, () => at.value = 0)

/** What an option found is set to now. */
function nowSet(id: string): string | null {
  const option = byId.value.get(id)
  const value = option && values[option.source]?.[option.field.name]
  return option && value !== undefined ? `${inWords(option.field, value)} ${unitFor(option.entry.unit, value)}` : null
}
const byId = computed(() => new Map(SECTIONS.flatMap(item => optionsIn(item.id, groups.value)).map(option => [option.id, option])))

async function go(to: string): Promise<void> {
  search.value = ''
  await navigateTo(to)
}
function onSearchKey(pressed: KeyboardEvent): void {
  if (!found.value.length) return
  if (pressed.key === 'ArrowDown' || pressed.key === 'ArrowUp') {
    pressed.preventDefault()
    at.value = (at.value + (pressed.key === 'ArrowDown' ? 1 : -1) + found.value.length) % found.value.length
    void nextTick(() => document.getElementById(`hit-${at.value}`)?.scrollIntoView({ block: 'nearest' }))
  }
  if (pressed.key === 'Enter') void go(found.value[at.value]!.to)
}

/** Opens a linked option: scrolled to, lit up and ready to change. Waits for it to be read. */
watch([() => route.fullPath, ready, search] as const, async () => {
  const wanted = route.query.option
  if (typeof wanted !== 'string' || search.value || !ready.value) return
  await nextTick()
  await nextTick()
  const row = [...content.value?.querySelectorAll<HTMLElement>('[data-option]') ?? []].find(item => item.dataset.option === wanted) ?? document.getElementById(wanted)?.closest<HTMLElement>('[data-option]')
  if (!row) return
  row.scrollIntoView({ block: 'center' })
  const control = row.querySelector<HTMLElement>('input, [role=switch], [role=combobox], button')
  control?.focus({ preventScroll: true })
}, { immediate: true, flush: 'post' })
watch(() => route.params.section, () => {
  for (const id of Object.keys(marks)) if (marks[id]!.state !== 'saving') delete marks[id]
  if (!route.query.option && !route.query.add) window.scrollTo({ top: 0 })
})
onMounted(() => {
  // On a phone this would open the keyboard over the list.
  if (!route.params.section && matchMedia('(pointer: fine)').matches) box.value?.focus()
})
if (route.params.section && !section.value) void router.replace('/settings')
useHead({ title: () => section.value ? `${section.value.name} – Settings` : 'Settings' })

const change = (form: Parameters<typeof settings.change>[0], option: Option, value: unknown): void => void settings.change(form, option, value)
</script>

<template>
  <div class="hall">
    <AppHeader>
      <p v-if="connection === 'offline'" role="status" class="text-lg text-coral-400">
        FPVTrackside isn't answering
      </p>
    </AppHeader>
    <div class="frame" :class="{ wide: section?.wide && !search.trim() }">
      <aside>
        <label class="find">
          <UIcon name="i-lucide-search" class="size-5 shrink-0" />
          <span class="sr-only">Find a setting</span>
          <input ref="box" v-model="search" type="search" placeholder="Find a setting" role="combobox" aria-autocomplete="list" aria-controls="hits" :aria-expanded="!!search.trim()" :aria-activedescendant="found.length && search ? `hit-${at}` : undefined" @keydown="onSearchKey">
        </label>
        <nav aria-label="Settings" class="groups">
          <ul>
            <li v-for="item in shownGroups" :key="item.id">
              <NuxtLink :to="`/settings/${item.sections[0]!.id}`" class="group" :class="{ open: item === group }" @click="search = ''">
                {{ item.name }}
                <span v-if="item !== group && item.sections.some(other => states.get(other.id)?.alert)" class="alert" aria-hidden="true">!</span>
                <span v-if="item !== group && item.sections.some(other => states.get(other.id)?.alert)" class="sr-only">, needs a look</span>
              </NuxtLink>
              <ul v-if="item === group">
                <li v-for="other in item.sections" :key="other.id">
                  <NuxtLink :to="`/settings/${other.id}`" class="section" @click="search = ''">
                    <span>{{ other.name }}</span>
                    <small v-if="states.get(other.id)" :class="{ 'text-coral-400!': states.get(other.id)!.alert }">{{ states.get(other.id)!.text }}</small>
                  </NuxtLink>
                </li>
              </ul>
            </li>
          </ul>
        </nav>
      </aside>

      <main ref="content">
        <div v-if="search.trim()">
          <h1 class="sr-only">
            Settings found
          </h1>
          <p role="status" class="pb-2 text-toned">
            {{ found.length ? `${found.length === 30 ? 'The best 30' : found.length} found. Enter opens the one marked` : 'Nothing matches. Try another word, such as what it does.' }}
          </p>
          <ul id="hits" role="listbox" aria-label="Settings found">
            <li v-for="(item, i) in found" :id="`hit-${i}`" :key="item.id" role="option" :aria-selected="i === at">
              <NuxtLink :to="item.to" class="hit" :class="{ at: i === at }" tabindex="-1" @click="search = ''" @mousemove="at = i">
                <b>{{ item.name }}</b>
                <span class="where">{{ groupOf(item.section) }}, {{ sectionOf(item.section)!.name.toLowerCase() }}</span>
                <span class="says">{{ item.text }}</span>
                <span v-if="nowSet(item.id)" class="now">{{ nowSet(item.id) }}</span>
              </NuxtLink>
            </li>
          </ul>
        </div>

        <!-- Searching only hides the page, so nothing half done on it is lost. -->
        <div v-if="!section" v-show="!search.trim()">
          <h1 class="text-4xl font-bold">
            Settings
          </h1>
          <p class="pb-4 text-toned">
            {{ inTraining ? 'For training.' : 'In the order you set up an event.' }} Changes are saved as you make them.
          </p>
          <section v-for="item in shownGroups" :key="item.id" class="overview" :aria-label="item.name">
            <h2>{{ item.name }}</h2>
            <ul>
              <li v-for="other in item.sections" :key="other.id">
                <NuxtLink :to="`/settings/${other.id}`">
                  <b>{{ other.name }}</b>
                  <small v-if="states.get(other.id)" :class="{ 'text-coral-400!': states.get(other.id)!.alert }">{{ states.get(other.id)!.text }}</small>
                  <span>{{ other.text }}</span>
                </NuxtLink>
              </li>
            </ul>
          </section>
        </div>

        <div v-else v-show="!search.trim()">
          <p class="text-toned">
            {{ group!.name }}
          </p>
          <h1 class="text-4xl leading-tight font-bold">
            {{ section.name }}
          </h1>
          <p class="pb-4 text-toned">
            {{ section.text }}
          </p>

          <p v-if="info && !isAdmin && section.id !== 'sharing'" role="status" class="note">
            Only an admin can see and change settings. {{ info.signedInVia === 'anonymous' ? 'Sign in at the top of the page.' : `You're signed in as ${info.signedInAs}. Sign out to use another name.` }}
          </p>
          <p v-else-if="connection === 'offline' && !ready" role="status" class="note">
            FPVTrackside isn't answering. Check that it is open. Trying again.
          </p>
          <p v-else-if="!ready && section.id !== 'sharing'" role="status" class="note">
            Reading the settings
          </p>
          <p v-if="isAdmin && problem" role="status" class="note">
            {{ problem }}
            <NuxtLink v-if="connection === 'no-event'" to="/event" class="underline underline-offset-4">
              Choose an event
            </NuxtLink>
          </p>

          <div v-if="isAdmin && ready && inTraining && canControl && training && stopsTraining" class="note flex flex-wrap items-center gap-x-4 gap-y-2">
            <p role="status">
              {{ training.state === 'paused' ? 'Training is paused. Resume it when you are done here.' : 'Some of this is locked while training is timing.' }}
            </p>
            <TrainingPause />
          </div>

          <div class="space-y-6">
            <SharingPanel v-if="section.panel === 'sharing'" v-model="network" :error="networkError" />
            <template v-if="isAdmin && ready">
              <PeoplePanel v-if="section.panel === 'people'" />
              <ChannelPicker v-if="section.panel === 'channels'" />
              <FormOptions v-if="options.length" :key="section.id" :options="options" :form-for="option => settings.formFor(option.source)" @change="change">
                <template v-if="ownCommands.length" #default>
                  <CommandList :commands="ownCommands" plain />
                </template>
              </FormOptions>
              <ObsPanel v-if="section.panel === 'obs' && values.obs" />
              <template v-for="list in shownLists" :key="list.name">
                <template v-if="data[list.name]">
                  <SoundList v-if="list.name === 'sounds'" :list="list" />
                  <ColumnList v-else-if="list.name === 'export-columns'" :list="list" />
                  <CameraSetup v-else-if="list.name === 'cameras'" :list="list" :network="network" />
                  <SettingsList v-else :list="list" />
                  <TimerSignal v-if="list.name === 'timing' && data.timing?.items.length" />
                </template>
              </template>
              <CommandList v-if="section.panel === 'desktop'" :commands="sharedCommands" />
              <div v-if="section.id === 'general' && !problem" data-option="restart" class="flex flex-wrap items-center gap-3 px-[0.9rem] py-2" :class="{ 'bg-night-800': route.query.option === 'restart' }">
                <UButton size="xl" color="neutral" variant="subtle" :disabled="racing && !inTraining" @click="run(settings.restart)">
                  Restart FPVTrackside
                </UButton>
                <p class="text-toned">
                  {{ racing && !inTraining ? 'Not while a race is being flown.' : 'Loads the event and its settings again. It takes a few seconds.' }}
                </p>
              </div>
            </template>
          </div>

          <footer class="mt-8 flex flex-wrap items-baseline justify-between gap-x-8 gap-y-2 border-t border-night-700 pt-3">
            <p v-if="section.related?.some(has)" class="text-toned">
              See also
              <template v-for="(id, i) in section.related.filter(has)" :key="id">
                {{ i ? ', ' : '' }}<NuxtLink :to="`/settings/${id}`" class="text-white underline underline-offset-4">
                  {{ sectionOf(id)!.name }}
                </NuxtLink>
              </template>
            </p>
            <NuxtLink v-if="next" :to="`/settings/${next.id}`" class="ml-auto text-xl font-semibold underline-offset-4 hover:underline">
              Next: {{ next.name }}
            </NuxtLink>
          </footer>
        </div>
      </main>
    </div>

    <div v-if="isAdmin && (undo || waiting.length)" class="bar">
      <p v-if="undo" role="status" class="min-w-0 truncate">
        {{ undo.text }}
      </p>
      <UButton v-if="undo?.run" size="lg" color="neutral" variant="subtle" @click="settings.undoLast">
        Undo
      </UButton>
      <div v-if="waiting.length" class="flex min-w-0 items-center gap-3 sm:ml-auto">
        <p class="min-w-0 truncate" :title="waiting.join(', ')">
          {{ waiting.length === 1 ? `${waiting[0]} needs a restart` : `${waiting.length} changes need a restart` }}
        </p>
        <UButton size="lg" :disabled="racing && !inTraining" @click="run(settings.restart)">
          Restart now
        </UButton>
      </div>
    </div>
    <p class="sr-only" role="status">
      {{ Object.values(marks).some(mark => mark.state === 'failed') ? 'A change was not saved' : '' }}
    </p>
  </div>
</template>

<style scoped>
/* Pages of different lengths stay in the same place. */
:global(html:has(.frame)) {
  overflow-y: scroll;
}

.frame {
  display: grid;
  grid-template-columns: 17rem minmax(0, 52rem);
  gap: 2.5rem;
  max-width: 76rem;
  padding: 1rem 2rem 7rem;
  margin: 0 auto;
}

.frame.wide {
  grid-template-columns: 17rem minmax(0, 1fr);
  max-width: 108rem;
}

aside {
  position: sticky;
  top: 1rem;
  align-self: start;
  max-height: calc(100dvh - 2rem);
  padding: 3px;
  overflow-y: auto;
}

.find {
  display: flex;
  gap: 0.5rem;
  align-items: center;
  padding: 0 0.7rem;
  border: 1px solid var(--color-night-400);
  background: var(--color-night-950);
  color: var(--color-night-300);
}

.find:focus-within {
  outline: 2px solid #ffffff;
}

.find input {
  width: 100%;
  padding: 0.45rem 0;
  color: #ffffff;
  font-size: 1.25rem;
  outline: none;
}

.find input::placeholder {
  color: var(--color-night-300);
}

.groups {
  margin-top: 0.75rem;
}

.group {
  display: block;
  padding: 0.35rem 0.7rem;
  color: var(--color-night-200);
  font-weight: 600;
  font-size: 1.25rem;
}

.group:hover,
.section:hover {
  background: var(--color-night-900);
  color: #ffffff;
}

.group.open {
  color: #ffffff;
}

.alert {
  display: inline-grid;
  place-items: center;
  width: 1.2rem;
  height: 1.2rem;
  background: var(--color-coral-700);
  color: #ffffff;
  font-size: 1rem;
  line-height: 1;
}

.section {
  display: flex;
  justify-content: space-between;
  gap: 0.5rem;
  align-items: baseline;
  padding: 0.3rem 0.7rem 0.3rem 1rem;
  border-left: 4px solid transparent;
  color: var(--color-night-200);
}

.section small {
  flex-shrink: 0;
  color: var(--color-night-300);
  font-size: 0.95rem;
}

.section.router-link-exact-active {
  border-color: var(--color-coral-500);
  background: var(--color-night-800);
  color: #ffffff;
}

.hit {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 0 1rem;
  padding: 0.5rem 0.9rem;
  border-left: 4px solid transparent;
  background: rgb(8 34 43 / 0.75);
}

li + li > .hit {
  margin-top: 2px;
}

.hit.at {
  border-color: var(--color-coral-500);
  background: var(--color-night-800);
}

.hit b {
  font-weight: 600;
  font-size: 1.25rem;
}

.where {
  color: var(--color-night-200);
  text-align: right;
}

.says {
  color: var(--color-night-200);
  font-size: 1rem;
}

.now {
  max-width: 14rem;
  overflow: hidden;
  font-weight: 600;
  text-align: right;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.overview {
  display: grid;
  grid-template-columns: 11rem minmax(0, 1fr);
  gap: 0 1rem;
  padding: 0.6rem 0;
  border-top: 1px solid var(--color-night-700);
}

.overview h2 {
  padding-top: 0.35rem;
  font-weight: 600;
  font-size: 1.35rem;
  line-height: 1.2;
}

.overview ul {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(17rem, 1fr));
  gap: 2px;
}

.overview a {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 0 0.5rem;
  height: 100%;
  align-content: start;
  padding: 0.4rem 0.7rem;
}

.overview a:hover {
  background: var(--color-night-800);
}

.overview b {
  font-weight: 600;
  font-size: 1.2rem;
}

.overview small {
  color: var(--color-night-300);
  font-size: 1rem;
}

.overview a span {
  grid-column: 1 / -1;
  color: var(--color-night-200);
  font-size: 1rem;
  line-height: 1.25;
}

.note {
  margin-bottom: 1rem;
  padding: 0.6rem 0.9rem;
  border-left: 4px solid var(--color-night-400);
  background: var(--color-night-900);
  font-size: 1.25rem;
}

.bar {
  position: fixed;
  inset: auto 0 0;
  z-index: 20;
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem 1rem;
  align-items: center;
  padding: 0.6rem 2rem;
  border-top: 1px solid var(--color-night-600);
  background: var(--color-night-900);
  font-size: 1.2rem;
}

@media (max-width: 1023px) {
  .frame {
    display: block;
    padding: 0.5rem 1rem 8rem;
  }

  aside {
    position: static;
    max-height: none;
  }

  .groups > ul {
    display: flex;
    flex-wrap: wrap;
    gap: 0 0.2rem;
    margin-bottom: 1rem;
  }

  .groups > ul > li:has(.open) {
    display: contents;
  }

  .groups li ul {
    order: 1;
    width: 100%;
    padding-top: 0.3rem;
  }

  .group {
    padding: 0.35rem 0.5rem;
  }

  .group.open {
    text-decoration: underline;
    text-decoration-color: var(--color-coral-500);
    text-decoration-thickness: 3px;
    text-underline-offset: 0.3em;
  }

  .overview {
    grid-template-columns: minmax(0, 1fr);
  }

  .bar {
    padding: 0.6rem 1rem;
  }
}

@media (max-width: 639px) {
  .hit {
    grid-template-columns: minmax(0, 1fr);
  }

  .where,
  .now {
    text-align: left;
  }
}
</style>
