import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { BANDS } from '../app/lib/channel-table.ts'
import { CONFIRM, GROUPS, SOUND_GROUPS, USUAL } from '../app/data/settings-map.ts'
import { type Command, type Field, type FieldGroup, fieldsOf, find, fromText, inWords, keyFor, kindOf, type ListInfo, lookUp, MASK, optionHit, optionsIn, OTHER_GROUPS, same, secondsIn, secretsTiedTo, SECTIONS, shortcutText, spanOf, toText, type Values } from '../app/lib/settings.ts'

const captured = JSON.parse(readFileSync(new URL('./fixtures/desktop-settings.json', import.meta.url), 'utf8')) as { groups: FieldGroup[], lists: ListInfo[], sounds: string[], commands: Command[], values: Record<string, Values> }
const all = [...captured.groups, ...OTHER_GROUPS]
const reported = [
  ...all.flatMap(group => group.fields.map(item => ({ source: group.name, name: item.name }))),
  ...captured.lists.flatMap(list => list.types.flatMap(type => type.fields.map(item => ({ source: list.name, name: item.name })))),
]
const text = (name: string): Field => ({ name, label: name, category: null, type: 'string', values: null, needsRestart: false, readOnly: false })

test('every option the desktop app reports has a place, a name and a sentence', () => {
  const missing = reported.filter(({ source, name }) => !lookUp(source, name)).map(({ source, name }) => `${source}.${name}`)
  assert.deepEqual([...new Set(missing)], [])
  for (const option of SECTIONS.flatMap(section => section.options)) assert.ok(option.name && /[.?]$/.test(option.text), option.key)
})

test('the map names nothing the app no longer has, and nothing twice', () => {
  const used = new Set(reported.map(({ source, name }) => lookUp(source, name)?.entry))
  const entries = SECTIONS.flatMap(section => section.options)
  assert.deepEqual(entries.filter(entry => !used.has(entry)).map(entry => entry.key), [])
  assert.equal(new Set(entries.map(entry => entry.key.toLowerCase())).size, entries.length)
  assert.equal(new Set(SECTIONS.map(section => section.id)).size, SECTIONS.length)
  const ids = new Set(reported.map(({ source, name }) => `${source}.${name}`))
  assert.deepEqual(Object.keys(USUAL).filter(key => !ids.has(key)), [])
  for (const section of SECTIONS) for (const other of section.related ?? []) assert.ok(SECTIONS.some(item => item.id === other), other)
  for (const entry of entries) if (entry.see) assert.ok(entries.some(item => item.key === entry.see), entry.see)
})

test('sounds and commands are covered', () => {
  const known = SOUND_GROUPS.flatMap(group => group.sounds.map(sound => sound.title))
  assert.deepEqual([...known].sort(), [...captured.sounds].sort())
  const commands = new Set(captured.commands.map(command => command.name))
  for (const name of [...Object.keys(CONFIRM), ...SECTIONS.flatMap(section => section.commands ?? [])]) assert.ok(commands.has(name), name)
})

test('every option of every group is on exactly one page', () => {
  const placed = SECTIONS.flatMap(section => optionsIn(section.id, all).map(option => option.id))
  assert.deepEqual([...placed].sort(), all.flatMap(group => group.fields.map(item => `${group.name}.${item.name}`)).sort())
})

test('an option added to the app later still appears, under Advanced', () => {
  const added = [{ ...captured.groups[0]!, fields: [text('somethingNew')] }, { name: 'brand-new', summary: '', lockedWhileRacing: false, fields: [text('other')] }]
  const shown = optionsIn('general', added)
  assert.deepEqual(shown.map(option => [option.id, option.entry.advanced]), [['application.somethingNew', true], ['brand-new.other', true]])
  assert.equal(fieldsOf('timing', { name: 'NewTimer', label: 'New', canTest: false, defaults: {}, fields: [text('secretSauce')] })[0]!.entry.advanced, true)
})

test('values survive being shown and typed back', () => {
  for (const [group, values] of Object.entries(captured.values)) {
    for (const described of captured.groups.find(item => item.name === group)!.fields) {
      const value = values[described.name]
      const kind = kindOf(described, value)
      if (['switch', 'choice', 'fixed', 'shortcut'].includes(kind) || value === null) continue
      const back = fromText(kind, toText(kind, value), value)
      assert.ok('value' in back, `${described.name} ${JSON.stringify(back)}`)
      if (kind === 'time') assert.equal(secondsIn(String(back.value)), secondsIn(String(value)), described.name)
      else assert.ok(same(back.value, value), `${described.name} ${String(back.value)}`)
    }
  }
})

test('times are typed as seconds or minutes and seconds', () => {
  assert.equal(toText('time', '00:01:30'), '1:30')
  assert.equal(toText('time', '00:00:00.5000000'), '0.5')
  assert.equal(toText('time', '01:02:03'), '1:02:03')
  assert.deepEqual(fromText('time', '2:30', ''), { value: '00:02:30' })
  assert.deepEqual(fromText('time', '7', ''), { value: '00:00:07' })
  assert.equal(spanOf(0.25), '00:00:00.2500000')
  assert.ok('problem' in fromText('time', 'soon', ''))
  assert.ok('problem' in fromText('whole', '1.5', ''))
  assert.ok('problem' in fromText('whole', '', ''))
  assert.ok('problem' in fromText('whole', '300', '', 'byte'))
})

test('keys have the names FPVTrackside uses', () => {
  assert.deepEqual(['KeyA', 'Digit1', 'Numpad1', 'ArrowUp', 'F5', 'BracketLeft', 'Backspace', 'ShiftLeft'].map(keyFor), ['A', 'D1', 'NumPad1', 'Up', 'F5', 'OemOpenBrackets', 'Back', null])
  assert.equal(shortcutText({ controlKey: true, altKey: false, shiftKey: true, key: 'D1' }), 'Ctrl + Shift + 1')
})

test('a saved password is asked for again when its address changes', () => {
  const fields = [text('hostName'), text('port'), text('adminPassword')]
  assert.deepEqual(secretsTiedTo('hostName', fields, { adminPassword: MASK }).map(item => item.name), ['adminPassword'])
  assert.deepEqual(secretsTiedTo('hostName', fields, { adminPassword: '' }), [])
  assert.deepEqual(secretsTiedTo('leanMode', fields, { adminPassword: MASK }), [])
  assert.equal(inWords(text('adminPassword'), MASK), 'Saved')
})

test('people find options in their own words', () => {
  const hits = SECTIONS.flatMap(section => optionsIn(section.id, all).map(option => optionHit(option, section.id)))
  const best = (words: string): string | undefined => find(words, hits)[0]?.id
  assert.equal(best('change the minimum lap time'), 'event.minLapTime')
  assert.equal(best('change laps per race'), 'event.laps')
  assert.match(best('set the start delay')!, /event\.(min|max)StartDelay/)
  assert.equal(best('mute text to speech'), 'view.muteTts')
  assert.equal(best('auto-runner delay'), 'auto-runner.secondsToNextRace')
  assert.equal(best('pb laps'), 'event.pBLaps')
  // By its old name, whatever it is called now.
  for (const group of GROUPS) {
    for (const section of group.sections) {
      for (const option of optionsIn(section.id, all)) assert.ok(find(option.field.label, hits, 20).some(hit => hit.id === option.id), option.field.label)
    }
  }
})

test('channels match the app\'s own numbers and frequencies', () => {
  const all = BANDS.flatMap(({ channels }) => channels)
  assert.equal(new Set(all.map(channel => channel.id)).size, all.length)
  const at = (number: number): string => all.filter(({ id }) => Number.parseInt(id, 16) === number).map(({ label, frequency }) => `${label} ${frequency}`).join()
  assert.deepEqual([9, 16, 2, 58, 89, 81, 107, 59].map(at), ['R1 5658', 'R8 5917', 'F2 5760', 'F4 5800', 'L8 5621', 'O7 5912', 'R8 5917', 'L1 5333'])
})
