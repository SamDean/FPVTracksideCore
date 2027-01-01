import { CHOICES, type Entry, GROUPS, HOMES, type Section, SOUND_GROUPS, type SoundEntry, USUAL } from '../data/settings-map.ts'

// What FPVTrackside's settings are, and how they are found, shown and typed. The API describes its own
// fields, so an option added to the app appears here without a change.

export interface Field {
  name: string
  label: string
  category: string | null
  type: string
  values: string[] | null
  needsRestart: boolean
  readOnly: boolean
}
export interface FieldGroup { name: string, summary: string, lockedWhileRacing: boolean, fields: Field[] }
export type Values = Record<string, unknown>
export interface ListType { name: string, label: string, canTest: boolean, defaults: Values, fields: Field[] }
export interface ListInfo { name: string, summary: string, canAdd: boolean, addsFromAvailable?: boolean, needsRestart: boolean, lockedWhileRacing: boolean, types: ListType[] }
/** `key` is which saved item this is. A new one has none until it is saved, and `from` when it was found on the PC. */
export interface ListItem { key?: number, from?: string | null, type: string, title: string, values: Values }
export interface ListData { revision: string, items: ListItem[] }
export interface Command { name: string, group: string, summary: string, raceControl: boolean }

/** One option on screen: what the API says about it and what we call it. */
export interface Option { id: string, source: string, field: Field, entry: Entry, name: string }

/** How the API returns a saved secret. Sent back, it leaves the secret alone. */
export const MASK = '********'
const ADDRESSES = ['hostname', 'host', 'address', 'url', 'port']

const field = (name: string, label: string, type = 'boolean'): Field => ({ name, label, type, category: null, values: null, needsRestart: false, readOnly: false })
/** Options the API keeps outside its settings groups, in the same form. */
export const OTHER_GROUPS: FieldGroup[] = [
  { name: 'view', summary: '', lockedWhileRacing: false, fields: [field('muteTts', 'Mute speech'), field('muteWav', 'Mute sound files'), field('autoRunnerPaused', 'Pause auto runner')] },
  { name: 'access', summary: '', lockedWhileRacing: false, fields: [field('trustThisMachine', 'Trust this machine')] },
  { name: 'obs', summary: '', lockedWhileRacing: false, fields: [field('enabled', 'Enabled'), field('host', 'Host', 'string'), field('port', 'Port', 'int32'), field('password', 'Password', 'string')] },
]

const entries = new Map(GROUPS.flatMap(group => group.sections.flatMap(section => section.options.map(entry => [entry.key.toLowerCase(), { entry, section }] as const))))

export const SECTIONS: Section[] = GROUPS.flatMap(group => group.sections)
export const sectionOf = (id: string): Section | undefined => SECTIONS.find(section => section.id === id)
export const groupOf = (section: string): string => GROUPS.find(group => group.sections.some(item => item.id === section))!.name

export function lookUp(source: string, name: string): { entry: Entry, section: Section } | undefined {
  const key = `${source}.${name}`.toLowerCase()
  return entries.get(key) ?? entries.get(key.replace(/\d+$/, '#'))
}

export function toOption(source: string, described: Field): Option {
  const known = lookUp(source, described.name)?.entry
  const entry = known ?? { key: `${source}.${described.name}`, name: described.label || described.name, text: 'New in this version of FPVTrackside.', advanced: true }
  const number = entry.key.endsWith('#') ? ` ${/\d+$/.exec(described.name)?.[0]}` : ''
  return { id: `${source}.${described.name}`, source, field: described, entry, name: entry.name + number }
}

/** In the order of the map, with options it doesn't know last. */
function inOrder(options: Option[]): Option[] {
  const place = new Map(SECTIONS.flatMap(section => section.options).map((entry, i) => [entry, i]))
  return options.map((option, i) => ({ option, at: place.get(option.entry) ?? 1e6, i })).sort((a, b) => a.at - b.at || a.i - b.i).map(({ option }) => option)
}

/** Every option of these groups that belongs in a section. */
export function optionsIn(section: string, groups: FieldGroup[]): Option[] {
  return inOrder(groups.flatMap(group => group.fields
    .filter(item => (lookUp(group.name, item.name)?.section.id ?? HOMES[group.name] ?? 'general') === section)
    .map(item => toOption(group.name, item))))
}

export const fieldsOf = (list: string, type: ListType): Option[] => inOrder(type.fields.map(item => toOption(list, item)))

/** Lists this page knows nothing about still get a place. */
export const listsIn = (section: string, lists: ListInfo[]): ListInfo[] => lists.filter(list => (HOMES[list.name] ?? 'general') === section)

const sounds = new Map(SOUND_GROUPS.flatMap(group => group.sounds.map(sound => [sound.title, sound])))
export const soundFor = (title: string): SoundEntry => sounds.get(title) ?? { title, name: title, text: 'New in this version of FPVTrackside.' }

// ───────────────────────── values ─────────────────────────

export type Kind = 'switch' | 'choice' | 'whole' | 'number' | 'text' | 'secret' | 'numbers' | 'time' | 'date' | 'shortcut' | 'fixed'

export function kindOf({ type, name, readOnly }: Field, value: unknown): Kind {
  if (readOnly) return 'fixed'
  switch (type) {
    case 'boolean': return 'switch'
    case 'enum': return 'choice'
    case 'byte': case 'int16': case 'int32': case 'int64': case 'uint32': return 'whole'
    case 'single': case 'double': case 'decimal': return 'number'
    case 'string': return value === MASK || /password|secret|token/i.test(name) ? 'secret' : 'text'
    case 'timespan': return 'time'
    case 'datetime': return 'date'
    case 'shortcutkey': return 'shortcut'
    case 'array': return Array.isArray(value) && value.every(item => typeof item === 'number') ? 'numbers' : 'fixed'
    default: return 'fixed'
  }
}

/** Single-precision numbers arrive with noise on the end. */
const tidy = (value: number): number => Number(value.toPrecision(6))

export function secondsIn(span: string): number {
  const match = /^(-?)(?:(\d+)\.)?(\d+):(\d+):(\d+(?:\.\d+)?)$/.exec(span)
  if (!match) return Number.NaN
  const [, sign, days = '0', hours, minutes, seconds] = match
  return (sign ? -1 : 1) * tidy(Number(days) * 86400 + Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds))
}

export function spanOf(seconds: number): string {
  const ticks = Math.round(seconds * 1000)
  const two = (value: number): string => String(value).padStart(2, '0')
  const rest = ticks % 1000
  const days = Math.floor(ticks / 86400000)
  return `${days ? `${days}.` : ''}${two(Math.floor(ticks / 3600000) % 24)}:${two(Math.floor(ticks / 60000) % 60)}:${two(Math.floor(ticks / 1000) % 60)}${rest ? `.${String(rest).padStart(3, '0')}0000` : ''}`
}

export interface Shortcut { controlKey: boolean, altKey: boolean, shiftKey: boolean, key: string }
const KEY_NAMES: Record<string, string> = { OemOpenBrackets: '[', OemCloseBrackets: ']', OemSemicolon: ';', OemQuotes: '\'', OemComma: ',', OemPeriod: '.', OemQuestion: '/', OemPipe: '\\', OemMinus: '-', OemPlus: '=', OemTilde: '`', Back: 'Backspace', PageUp: 'Page Up', PageDown: 'Page Down' }
const CODES: Record<string, string> = { BracketLeft: 'OemOpenBrackets', BracketRight: 'OemCloseBrackets', Semicolon: 'OemSemicolon', Quote: 'OemQuotes', Comma: 'OemComma', Period: 'OemPeriod', Slash: 'OemQuestion', Backslash: 'OemPipe', Minus: 'OemMinus', Equal: 'OemPlus', Backquote: 'OemTilde', Backspace: 'Back', NumpadAdd: 'Add', NumpadSubtract: 'Subtract', NumpadMultiply: 'Multiply', NumpadDivide: 'Divide', NumpadDecimal: 'Decimal', NumpadEnter: 'Enter' }

/** FPVTrackside's name for a key on the keyboard, or null for one it can't use. */
export function keyFor(code: string): string | null {
  const plain = /^(?:Key([A-Z])|Digit(\d)|Numpad(\d)|Arrow(\w+)|(F\d{1,2}|Space|Enter|Escape|Tab|Delete|Insert|Home|End|PageUp|PageDown))$/.exec(code)
  if (!plain) return CODES[code] ?? null
  const [, letter, digit, pad, arrow, same] = plain
  return letter ?? (digit && `D${digit}`) ?? (pad && `NumPad${pad}`) ?? arrow ?? same ?? null
}

export function shortcutText(value: Shortcut | null): string {
  if (!value?.key || value.key === 'None') return 'Not set'
  const key = KEY_NAMES[value.key] ?? value.key.replace(/^D(\d)$/, '$1').replace(/^NumPad(\d)$/, 'Number pad $1')
  return [value.controlKey && 'Ctrl', value.altKey && 'Alt', value.shiftKey && 'Shift', key].filter(Boolean).join(' + ')
}

/** What goes in the box to be edited. */
export function toText(kind: Kind, value: unknown): string {
  if (value === null || value === undefined) return ''
  if (kind === 'number' || kind === 'whole') return String(tidy(Number(value)))
  if (kind === 'numbers') return (value as number[]).join(', ')
  if (kind === 'date') return String(value).slice(0, 10)
  if (kind === 'secret') return value === MASK ? '' : String(value)
  if (kind === 'time') {
    const seconds = secondsIn(String(value))
    if (Number.isNaN(seconds)) return String(value)
    if (seconds < 60) return String(seconds)
    const whole = Math.floor(seconds)
    const rest = tidy(seconds - whole)
    const two = (part: number): string => String(part).padStart(2, '0')
    return `${whole >= 3600 ? `${Math.floor(whole / 3600)}:${two(Math.floor(whole / 60) % 60)}` : Math.floor(whole / 60)}:${two(whole % 60)}${rest ? String(rest).slice(1) : ''}`
  }
  return typeof value === 'object' ? JSON.stringify(value) : String(value)
}

/** What was typed, as the API wants it, or why it can't be used. */
export function fromText(kind: Kind, text: string, before: unknown, type = ''): { value: unknown } | { problem: string } {
  const typed = text.trim()
  const isNumber = (part: string): boolean => /^-?\d+(\.\d+)?$/.test(part)
  switch (kind) {
    case 'whole':
      if (!/^-?\d+$/.test(typed)) return { problem: 'Enter a whole number' }
      if (type === 'byte' && (Number(typed) < 0 || Number(typed) > 255)) return { problem: 'Enter a number from 0 to 255' }
      return { value: Number(typed) }
    case 'number': return isNumber(typed) ? { value: Number(typed) } : { problem: 'Enter a number' }
    case 'numbers': {
      const parts = typed.split(/[\s,;]+/).filter(Boolean)
      return parts.every(part => /^-?\d+$/.test(part)) ? { value: parts.map(Number) } : { problem: 'Enter whole numbers separated by commas' }
    }
    case 'time': {
      const parts = typed.split(':')
      if (parts.length > 3 || !parts.every(part => /^\d+(\.\d+)?$/.test(part))) return { problem: 'Enter seconds, or minutes:seconds' }
      return { value: spanOf(parts.reduce((total, part) => total * 60 + Number(part), 0)) }
    }
    case 'date': return /^\d{4}-\d{2}-\d{2}$/.test(typed) ? { value: typed + (String(before ?? '').slice(10) || 'T00:00:00') } : { problem: 'Enter a date' }
    default: return { value: text }
  }
}

/** A value in words, for search results and undo. */
export function inWords(described: Field, value: unknown): string {
  const kind = kindOf(described, value)
  if (kind === 'switch') return value ? 'On' : 'Off'
  if (kind === 'choice') return CHOICES[String(value)] ?? String(value)
  if (kind === 'shortcut') return shortcutText(value as Shortcut | null)
  if (kind === 'secret') return value ? 'Saved' : 'Not set'
  return toText(kind, value) || 'Not set'
}

const plain = (value: unknown): unknown => {
  if (value === null || value === undefined) return ''
  if (typeof value === 'number') return tidy(value)
  if (Array.isArray(value)) return value.map(plain)
  if (typeof value === 'object') {
    const { controlKey, altKey, shiftKey, key } = value as Partial<Shortcut>
    return key === undefined ? value : [controlKey, altKey, shiftKey, key]
  }
  return value
}
export const same = (a: unknown, b: unknown): boolean => JSON.stringify(plain(a)) === JSON.stringify(plain(b))

/** What FPVTrackside starts with. Undefined when nobody knows, as for an event's own rules. */
export function usualFor({ id, field: { type }, source }: Option): unknown {
  return USUAL[id] ?? (type === 'boolean' && ['application', 'auto-runner', 'points'].includes(source) && lookUp(source, id.slice(source.length + 1)) ? false : undefined)
}
export function isChanged(option: Option, value: unknown): boolean {
  const usual = usualFor(option)
  return usual !== undefined && value !== undefined && !same(usual, value)
}

/** The saved secrets that have to be typed again when this field changes, because of where they are sent. */
export function secretsTiedTo(name: string, fields: Field[], values: Values): Field[] {
  return ADDRESSES.includes(name.toLowerCase()) ? fields.filter(item => values[item.name] === MASK) : []
}

/** One of something isn't "seconds". */
export function unitFor(unit: string | undefined, amount: unknown): string {
  if (!unit || Number(amount) !== 1 || !/^[a-z]+s$/i.test(unit)) return unit ?? ''
  return unit === 'passes' ? 'pass' : unit.slice(0, -1)
}

// ───────────────────────── search ─────────────────────────

export interface Hit {
  id: string
  to: string
  name: string
  text: string
  section: string
  /** Searched, from what matters most. */
  words: [string, string, string]
}

const IGNORED = new Set('a an the to of for in on off my our i is it and or per how do can change set turn switch make pick choose add let edit enable disable'.split(' '))
const split = (text: string): string[] => text.toLowerCase().replace(/['’]/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean)

export function optionHit(option: Option, section: string): Hit {
  const at = sectionOf(section)!
  return {
    id: option.id,
    to: `/settings/${section}?option=${encodeURIComponent(option.id)}`,
    name: option.name,
    text: option.entry.text,
    section,
    words: [option.name, `${option.entry.words ?? ''} ${option.field.label} ${at.name}`, `${option.entry.text} ${option.field.category ?? ''} ${option.field.name} ${at.words ?? ''}`],
  }
}

/** Best first. Every word has to be somewhere, unless nothing has them all. */
export function find(text: string, hits: Hit[], most = 30): Hit[] {
  const typed = split(text)
  const wanted = typed.filter(word => !IGNORED.has(word))
  const words = wanted.length ? wanted : typed
  if (!words.length) return []
  const WORTH = [8, 4, 1]
  const scored = hits.map((hit, i) => {
    const tiers = hit.words.map(split)
    let score = 0
    let found = 0
    for (const word of words) {
      const best = Math.max(...tiers.map((tier, t) => tier.includes(word) ? WORTH[t]! : tier.some(part => part.startsWith(word) || (part.length > 3 && word.startsWith(part))) ? WORTH[t]! * 0.7 : 0))
      score += best
      if (best) found++
    }
    return { hit, found, score: score - tiers[0]!.filter(word => !IGNORED.has(word)).length * 0.1, i }
  }).filter(({ found }) => found)
  const reached = Math.max(0, ...scored.map(({ found }) => found))
  return scored.filter(({ found }) => found === reached).sort((a, b) => b.score - a.score || a.i - b.i).slice(0, most).map(({ hit }) => hit)
}
