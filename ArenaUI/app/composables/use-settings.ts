import type { ComputedRef, Ref, ShallowRef } from 'vue'
import { isSilent, onReload } from '~/composables/use-feed'
import { api, ApiError } from '~/lib/api'
import { type Command, type Field, type FieldGroup, inWords, kindOf, type ListData, type ListInfo, type ListItem, MASK, type Option, OTHER_GROUPS, same, secretsTiedTo, soundFor, type Values } from '~/lib/settings'

export interface AppState {
  muteTts: boolean
  muteWav: boolean
  autoRunnerPaused: boolean
  timingSystems: { type: string, name: string, connected: boolean, status: string | null }[]
  obs: { enabled: boolean, connected: boolean, active: boolean, triggers: string[] }
}
export interface ObsRule { trigger: string, action: string, scene?: string | null, source?: string | null, filter?: string | null, enable?: boolean | null, hotkey?: string | null, modifiers?: string | null }

/** A set of fields that is read and saved together: a settings group, or one item of a list. */
export interface Form {
  /** Goes before a field's name to tell where its mark belongs. */
  id: string
  /** The item this is about, for undo. */
  title?: string
  values: Values
  fields: Field[]
  /** Why nothing here can be changed now. */
  locked: string | null
  needsRestart: boolean
  save: (changes: Values) => Promise<void>
}
export interface Mark { state: 'saving' | 'saved' | 'failed', text: string }
export interface Undo { text: string, run: (() => Promise<void>) | null }

const RESTART_KEY = 'arena-restart'
const CONNECT_MS = 1500
const RACING = 'This can\'t be changed while a race is being flown.'

const groups: ShallowRef<FieldGroup[]> = shallowRef(OTHER_GROUPS)
const lists: ShallowRef<ListInfo[]> = shallowRef([])
const commands: ShallowRef<Command[]> = shallowRef([])
const app: ShallowRef<AppState | null> = shallowRef(null)
const values = reactive<Record<string, Values>>({})
const data = reactive<Record<string, ListData>>({})
/** Why a group or list couldn't be read. */
const problems = reactive<Record<string, string>>({})
const marks = reactive<Record<string, Mark>>({})
/** Changed addresses waiting for the password that is sent to them. */
const held = reactive<Record<string, Values>>({})
type ChoiceSource = 'voice' | 'comPort' | 'theme'
const CHOICE_OF: Record<string, ChoiceSource> = { theme: 'theme', voice: 'voice', comPort: 'comPort', notificationSerialPort: 'comPort' }
const choices = reactive<Record<string, string[]>>({})
const undo: ShallowRef<Undo | null> = shallowRef(null)
const restarts = ref<Record<string, { name: string, before: unknown }>>(remembered())
const ready = ref(false)
/** What was done to one event means nothing in the next. */
function forget(): void {
  undo.value = null
  for (const kept of [held, marks]) for (const id of Object.keys(kept)) delete kept[id]
}
onReload.push(() => {
  // Waiting settings took effect, whatever it was loaded again for.
  restarts.value = {}
  undo.value = null
})

let saves: Promise<unknown> = Promise.resolve()
let saving = 0
let loadedFor: string | null = null

function remembered(): Record<string, { name: string, before: unknown }> {
  try {
    return JSON.parse(sessionStorage.getItem(RESTART_KEY) ?? '{}') as Record<string, { name: string, before: unknown }>
  }
  catch (error) {
    console.warn('Settings waiting for a restart can\'t be read', error)
    return {}
  }
}

const why = (error: unknown): string => error instanceof ApiError ? error.message : String(error)

/** Changes that would overtake each other wait their turn. */
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const mine = saves.then(work, work)
  saves = mine.catch(() => undefined)
  return mine
}

async function read(source: string, from: () => Promise<void>): Promise<void> {
  try {
    await from()
    delete problems[source]
  }
  catch (error) {
    if (!isSilent()) problems[source] = why(error)
  }
}

const withoutStatus = ({ status, ...rest }: Values): Values => rest

async function readSource(source: string): Promise<void> {
  if (isSilent()) return
  await read(source, async () => {
    if (source === 'view') {
      const next = await api.get<AppState>('app')
      app.value = next
      values.view = { muteTts: next.muteTts, muteWav: next.muteWav, autoRunnerPaused: next.autoRunnerPaused }
    }
    else if (source === 'access') values.access = withoutStatus(await api.get<Values>('access'))
    else if (source === 'obs') values.obs = withoutStatus(await api.get<Values>('obs/config'))
    else if (lists.value.some(list => list.name === source)) data[source] = await api.get<ListData>(`settings-lists/${source}`)
    else values[source] = withoutStatus(await api.get<Values>(`settings/${source}`))
  })
}

async function load(): Promise<void> {
  await Promise.all([
    read('settings', async () => void (groups.value = [...await api.get<FieldGroup[]>('settings'), ...OTHER_GROUPS])),
    read('settings-lists', async () => void (lists.value = await api.get<ListInfo[]>('settings-lists'))),
    read('commands', async () => void (commands.value = await api.get<Command[]>('app/commands'))),
  ])
  await Promise.all([...groups.value, ...lists.value].map(source => readSource(source.name)))
  ready.value = true
}

/** Voices, themes and serial ports on the FPVTrackside PC. Typing one in still works without them. */
async function readChoices(source: ChoiceSource): Promise<void> {
  const list = lists.value.find(item => item.name === 'timing')
  await read(`choices/${source}`, async () => {
    if (source === 'theme') {
      choices.theme = (await api.get<{ theme: string[] }>('settings/theme/choices')).theme
      return
    }
    const found = source === 'voice'
      ? await api.get<Partial<Record<string, string[]>>>('settings/application/choices')
      : await api.write<Partial<Record<string, string[]>>>('POST', 'settings-lists/timing/choices', { type: list?.types[0]?.name, values: {} })
    choices[source] = found[source] ?? []
  })
}

async function saveGroup(source: string, changes: Values): Promise<void> {
  if (source === 'view') await api.write('PATCH', 'app/view', changes)
  else if (source === 'access') await api.write('PATCH', 'access', changes)
  else if (source === 'obs') await api.write('PUT', 'obs/config', { ...values.obs, ...changes })
  else {
    const { settings } = await api.write<{ settings: Values }>('PATCH', `settings/${source}`, changes)
    values[source] = withoutStatus(settings)
    return
  }
  await readSource(source)
}

/** Only what differs from the saved item. FPVTrackside keeps the rest as it is. */
function changesTo({ key, values: next }: ListItem, saved: ListItem[]): Values {
  const before = key === undefined ? undefined : saved.find(item => item.key === key)?.values
  return before ? Object.fromEntries(Object.entries(next).filter(([name, value]) => JSON.stringify(value) !== JSON.stringify(before[name]))) : next
}

/** Saves a whole list. If someone else saved it first, tries again on theirs as long as `target` is untouched. */
async function saveList(name: string, change: (items: ListItem[]) => ListItem[], target?: ListItem): Promise<void> {
  const put = async (from: ListData): Promise<void> => {
    data[name] = await api.write<ListData>('PUT', `settings-lists/${name}`, { revision: from.revision, items: change(from.items).map(item => ({ key: item.key, from: item.from ?? undefined, type: item.type, values: changesTo(item, from.items) })) })
  }
  const before = data[name]!
  try {
    await put(before)
  }
  catch (error) {
    if (!(error instanceof ApiError && error.status === 409)) throw error
    const fresh = await api.get<ListData>(`settings-lists/${name}`)
    data[name] = fresh
    if (fresh.revision === before.revision) throw error
    const now = fresh.items.find(item => item.key === target?.key)
    if (target && JSON.stringify([now?.type, now?.values]) !== JSON.stringify([target.type, target.values])) throw new ApiError(409, 'conflict', 'Someone else changed this at the same time. This is how it is now.')
    await put(fresh)
  }
}

function needsRestart(id: string, name: string, before: unknown, after: unknown): void {
  const first = restarts.value[id]?.before ?? before
  const { [id]: _, ...others } = restarts.value
  restarts.value = same(first, after) ? others : { ...others, [id]: { name, before: first } }
}

export interface Settings {
  groups: typeof groups
  lists: typeof lists
  commands: typeof commands
  app: typeof app
  values: typeof values
  data: typeof data
  problems: typeof problems
  marks: typeof marks
  held: typeof held
  undo: typeof undo
  restarts: typeof restarts
  ready: Readonly<Ref<boolean>>
  load: () => Promise<void>
  refresh: (sources: string[]) => Promise<void>
  formFor: (source: string) => Form
  formOf: (list: ListInfo, item: ListItem) => Form
  lockOn: (form: Form, field: Field) => string | null
  change: (form: Form, option: Option, value: unknown) => Promise<void>
  saveHeld: (form: Form, secrets: Values) => Promise<void>
  addItem: (list: ListInfo, type: string, title: string, values: Values) => Promise<void>
  removeItem: (list: ListInfo, item: ListItem) => Promise<void>
  moveItem: (list: ListInfo, item: ListItem, by: -1 | 1) => Promise<void>
  /** Any other change to a list. `back` undoes it, or is null when nothing can. `target` is the item it is about. */
  changeList: (list: ListInfo, text: string, change: (items: ListItem[]) => ListItem[], back: ((items: ListItem[]) => ListItem[]) | null, target?: ListItem) => Promise<boolean>
  /** What a text field could be set to, as far as the PC knows. */
  suggestions: (field: string) => string[] | undefined
  readSuggestions: (fields: string[]) => Promise<void>
  saveRules: (rules: ObsRule[], text: string) => Promise<void>
  undoLast: () => Promise<void>
  restart: () => Promise<void>
  mark: (id: string, work: () => Promise<void>, done?: string) => Promise<boolean>
  waiting: ComputedRef<string[]>
}

export function useSettings(): Settings {
  const { info, racing, goAway, reread } = useFeed()

  /** Does a change and leaves a sign of how it went. */
  async function mark(id: string, work: () => Promise<void>, done = 'Saved'): Promise<boolean> {
    marks[id] = { state: 'saving', text: 'Saving' }
    saving++
    try {
      await inTurn(work)
      marks[id] = { state: 'saved', text: done }
      reread()
      // Timers and OBS connect again a moment after they are changed.
      setTimeout(readSource, CONNECT_MS, 'view')
      return true
    }
    catch (error) {
      if (!(error instanceof ApiError)) console.error(error)
      marks[id] = { state: 'failed', text: why(error) }
      return false
    }
    finally {
      saving--
    }
  }

  async function save(form: Form, changes: Values, name: string, id: string, final = false): Promise<void> {
    const names = Object.keys(changes)
    const before = Object.fromEntries(names.map(key => [key, form.values[key]]))
    if (!await mark(id, () => form.save(changes))) return
    for (const key of names) {
      if (form.needsRestart || form.fields.find(item => item.name === key)?.needsRestart) needsRestart(`${form.id}.${key}`, name, before[key], changes[key])
    }
    const described = form.fields.find(item => item.name === names[0])!
    const secret = Object.values(before).includes(MASK)
    const list = form.id.split('/')[0]!
    const revision = data[list]?.revision
    undo.value = {
      text: secret ? `${name} saved. The old password can't be brought back.` : final ? `${name} is on for good` : `${name} was ${inWords(described, before[described.name])}`,
      run: secret || final
        ? null
        : async () => {
          undo.value = null
          const back = async (): Promise<void> => {
            if (data[list]?.revision !== revision) throw new ApiError(409, 'conflict', 'This list has changed since, so it can\'t be put back.')
            await form.save(before)
          }
          if (await mark(id, back, 'Put back') && restarts.value[`${form.id}.${names[0]}`]) needsRestart(`${form.id}.${names[0]}`, name, null, before[names[0]!])
        },
    }
  }

  async function editList(list: ListInfo, text: string, work: () => Promise<void>, back: (() => Promise<void>) | null): Promise<boolean> {
    const before = JSON.stringify(data[list.name]!.items.map(item => item.values))
    if (!await mark(list.name, work)) return false
    // Items are known by their place in the list, which has just changed.
    for (const kept of [held, marks]) for (const id of Object.keys(kept)) if (id.startsWith(`${list.name}/`)) delete kept[id]
    const note = (): void => {
      if (list.needsRestart) needsRestart(list.name, text, before, JSON.stringify(data[list.name]!.items.map(item => item.values)))
    }
    note()
    const { revision } = data[list.name]!
    undo.value = {
      text,
      run: back && (async () => {
        undo.value = null
        const checked = async (): Promise<void> => {
          if (data[list.name]!.revision !== revision) throw new ApiError(409, 'conflict', 'This list has changed since, so it can\'t be put back.')
          await back()
        }
        if (await mark(list.name, checked, 'Put back')) note()
      }),
    }
    return true
  }

  const swapped = (items: ListItem[], at: number, by: number): ListItem[] => {
    const next = [...items]
    next.splice(at + by, 0, ...next.splice(at, 1))
    return next
  }

  watch(restarts, (next) => {
    try {
      sessionStorage.setItem(RESTART_KEY, JSON.stringify(next))
    }
    catch (error) {
      console.warn('Settings waiting for a restart can\'t be remembered', error)
    }
  })

  return {
    groups, lists, commands, app, values, data, problems, marks, held, undo, restarts,
    ready: readonly(ready),
    async load(): Promise<void> {
      const id = info.value?.eventId ?? null
      if (id !== loadedFor) forget()
      loadedFor = id
      await load()
    },
    mark,
    async refresh(sources: string[]): Promise<void> {
      if (!saving) await Promise.all(sources.map(readSource))
    },
    formFor(source: string): Form {
      const group = groups.value.find(item => item.name === source)!
      return { id: source, values: values[source] ?? {}, fields: group.fields, locked: racing.value && group.lockedWhileRacing ? RACING : null, needsRestart: false, save: changes => saveGroup(source, changes) }
    },
    formOf(list: ListInfo, item: ListItem): Form {
      return {
        id: `${list.name}/${item.key}`,
        title: list.name === 'sounds' ? soundFor(item.title).name : item.title,
        values: item.values,
        fields: list.types.find(type => type.name === item.type)?.fields ?? [],
        locked: racing.value && list.lockedWhileRacing ? RACING : null,
        needsRestart: list.needsRestart,
        save: changes => saveList(list.name, items => items.map(other => other.key === item.key ? { ...other, values: { ...other.values, ...changes } } : other), data[list.name]!.items.find(other => other.key === item.key)),
      }
    },
    lockOn(form: Form, described: Field): string | null {
      const rule = described.category === 'Race Rules' || /MultiGP|isGQ|visibleOnline|syncWithFPVTrackside/i.test(described.name)
      return form.locked ?? (form.id === 'event' && rule && form.values.rulesLocked ? 'This event\'s rules are locked.' : null)
    },
    async change(form: Form, option: Option, value: unknown): Promise<void> {
      const key = option.field.name
      const unchanged = same(form.values[key], value)
      if (secretsTiedTo(key, form.fields, form.values).length) {
        const { [key]: _, ...others } = held[form.id] ?? {}
        const next = unchanged ? others : { ...others, [key]: value }
        if (Object.keys(next).length) held[form.id] = next
        else delete held[form.id]
        return
      }
      // A secret is hidden, so typing it again always counts.
      if (unchanged && kindOf(option.field, form.values[key]) !== 'secret') return
      const name = !form.title ? option.name : key === 'enabled' ? form.title : `${form.title}, ${option.name.toLowerCase()}`
      await save(form, { [key]: value }, name, `${form.id}.${key}`, !!option.entry.confirm && value === true)
    },
    async saveHeld(form: Form, secrets: Values): Promise<void> {
      const changes = { ...held[form.id], ...secrets }
      await save(form, changes, 'Address', `${form.id}.held`)
      if (marks[`${form.id}.held`]?.state === 'saved') delete held[form.id]
    },
    changeList: (list, text, change, back, target) => editList(list, text, () => saveList(list.name, change, target), back && (() => saveList(list.name, back))),
    suggestions: name => choices[CHOICE_OF[name] ?? ''],
    async readSuggestions(names) {
      await Promise.all([...new Set(names.flatMap(name => CHOICE_OF[name] ?? []))].map(readChoices))
    },
    addItem: async (list, type, title, sent) => void await editList(list, `${title} added`, () => saveList(list.name, items => [...items, { type, title, values: sent }]), () => saveList(list.name, items => items.slice(0, -1), data[list.name]!.items.at(-1))),
    async removeItem(list, item) {
      const at = data[list.name]!.items.findIndex(other => other.key === item.key)
      const hidden = Object.values(item.values).includes(MASK)
      const again = { type: item.type, title: item.title, values: Object.fromEntries(Object.entries(item.values).map(([key, value]) => [key, value === MASK ? '' : value])) }
      await editList(list, `${item.title} removed${hidden ? '. Undo brings it back without its password' : ''}`, () => saveList(list.name, items => items.filter(other => other.key !== item.key), item), () => saveList(list.name, items => [...items.slice(0, at), again, ...items.slice(at)]))
    },
    async moveItem(list, item, by) {
      const at = data[list.name]!.items.findIndex(other => other.key === item.key)
      await editList(list, `${item.title} moved`, () => saveList(list.name, items => swapped(items, at, by), item), () => saveList(list.name, items => swapped(items, at + by, -by), data[list.name]!.items[at + by]))
    },
    async saveRules(rules: ObsRule[], text: string): Promise<void> {
      const before = values.obs!.rules
      if (!await mark('obs.rules', () => saveGroup('obs', { rules }))) return
      undo.value = {
        text,
        async run() {
          undo.value = null
          await mark('obs.rules', () => saveGroup('obs', { rules: before }), 'Put back')
        },
      }
    },
    undoLast: async () => undo.value?.run?.(),
    async restart(): Promise<void> {
      await goAway('Restarting FPVTrackside', () => api.write('POST', 'app/restart'))
      await load()
    },
    waiting: computed(() => [...new Set(Object.values(restarts.value).map(({ name }) => name))]),
  }
}
