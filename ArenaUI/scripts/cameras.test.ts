import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import type { Channel } from '../app/lib/api-types.ts'
import { assign, type CameraChoices, cameraNames, type CameraValues, clean, divide, fitted, flipOf, isFlipped, isMirrored, LAYOUTS, type Mode, newPart, NOBODY, pickMode, placesOf, splitsOf, swaps, valueOf } from '../app/lib/cameras.ts'
import type { ListItem } from '../app/lib/settings.ts'

const { items, choices } = JSON.parse(readFileSync(new URL('./fixtures/desktop-cameras.json', import.meta.url), 'utf8')) as { items: ListItem[], choices: CameraChoices }
const layout = (splits: string): typeof LAYOUTS[number] => LAYOUTS.find(item => item.splits === splits)!
const whole = { x: 0, y: 0, width: 1, height: 1 }
const eight = [1, 2, 3, 4, 5, 6, 7, 8].map(n => `Raceband ${n}`)
const mode = (width: number, height: number, frameRate: number): Mode => ({ width, height, frameRate, format: 'MJPG', index: width, frameWork: 'MediaFoundation' })

test('one picture of eight pilots is filled in the event\'s order', () => {
  const parts = divide(layout('FourByTwo'), [newPart(whole, 'Raceband 1')], eight, new Set())
  assert.deepEqual(parts.map(part => part.channel), eight)
  assert.deepEqual(parts[5]!.relativeSourceBounds, { x: 0.25, y: 0.5, width: 0.25, height: 0.5 })
  assert.equal(splitsOf(parts), 'FourByTwo')
})

test('channels on other cameras are left alone, and parts without one show nobody', () => {
  const parts = divide(layout('TwoByTwo'), [newPart(whole, 'Raceband 4')], eight.slice(0, 5), new Set(['Raceband 1', 'Raceband 2']))
  assert.deepEqual(parts.map(part => part.channel), ['Raceband 3', 'Raceband 4', 'Raceband 5', NOBODY])
})

test('dividing again keeps a part that shows something else', () => {
  const parts = divide(layout('TwoByTwo'), [{ ...newPart(whole), sourceType: 'Launch' }], eight, new Set())
  assert.deepEqual(parts.map(part => part.sourceType), ['Launch', 'FPVFeed', 'FPVFeed', 'FPVFeed'])
  assert.equal(parts[1]!.channel, 'Raceband 1')
})

test('every layout keeps the name the desktop window uses, and a moved part makes it custom', () => {
  for (const item of LAYOUTS) assert.equal(splitsOf(divide(item, [], eight, new Set())), item.splits)
  const parts = divide(layout('TwoByTwo'), [], eight, new Set())
  parts[0] = { ...parts[0]!, relativeSourceBounds: { x: 0.1, y: 0, width: 0.4, height: 0.5 } }
  assert.equal(splitsOf(parts), 'Custom')
  assert.equal(splitsOf((items[0]!.values as CameraValues).videoBounds), 'TwoByTwo')
})

test('two parts of one picture never share a channel', () => {
  const parts = divide(layout('TwoByTwo'), [], eight, new Set())
  assert.deepEqual(assign(parts, 0, 'Raceband 3').map(part => part.channel), ['Raceband 3', 'Raceband 2', 'Raceband 1', 'Raceband 4'])
  assert.deepEqual(assign(parts, 1, NOBODY).map(part => part.channel), ['Raceband 1', NOBODY, 'Raceband 3', 'Raceband 4'])
})

test('a part stays inside the picture', () => {
  assert.deepEqual(fitted({ x: 0.9, y: -0.2, width: 0.5, height: 0 }), { x: 0.5, y: 0, width: 0.5, height: 0.04 })
})

test('channel names follow the app\'s own, before and after it is asked', () => {
  const channel = (id: string, band: string, number: number, label: string): Channel => ({ id, band, number, label, frequency: 5800 })
  for (const one of choices.channel!) {
    const [band, number] = one.value.split(' ')
    assert.equal(valueOf(channel(one.id, band!, Number(number), 'x')), one.value)
  }
  assert.equal(valueOf(channel('a', 'HDZero', 2, 'ZF2')), 'HDZero F2')
  assert.equal(valueOf(channel('a', 'HDZero', 3, 'L3')), 'HDZero L3')
  assert.equal(valueOf(channel('a', 'WalkSnail', 8, 'WR8')), 'WalkSnail R8')
  assert.equal(valueOf(channel('a', 'Odd', 1, 'X1'), [{ id: 'a', value: 'Odd X1' }]), 'Odd X1')
})

test('what is sent back leaves out what the app works out', () => {
  const { relativeSourceBounds, channel } = clean(items[0]!.values as CameraValues).videoBounds[1]!
  assert.deepEqual(relativeSourceBounds, { x: 0.5, y: 0, width: 0.5, height: 0.5 })
  assert.equal(channel, 'Raceband 2')
})

test('one camera gets the sharpest picture, several get the lightest clear one', () => {
  const modes = [mode(3840, 2160, 30), mode(1920, 1080, 30), mode(1920, 1080, 60), mode(720, 480, 30), mode(640, 480, 60), mode(320, 240, 60), mode(1920, 1080, 5)]
  assert.equal(pickMode(modes, false), modes[2])
  assert.equal(pickMode(modes, true), modes[4])
  assert.equal(pickMode([], true), null)
})

test('flip and mirror go there and back', () => {
  for (const value of ['None', 'Flipped', 'Mirrored', 'FlippedAndMirrored']) assert.equal(flipOf(isFlipped(value), isMirrored(value)), value)
})

test('cameras with the same name are told apart', () => {
  assert.deepEqual(cameraNames(['USB Video (FPVFeed)', 'USB Video', 'RTMP Server (19301) (FPVFeed)']), ['USB Video (1)', 'USB Video (2)', 'Network stream 19301'])
  assert.deepEqual(placesOf(items).get('Fatshark 4'), [{ camera: 0, part: 3 }])
})

test('taking another camera\'s channel gives it the one that was given up', () => {
  const on = (...channels: string[]): ReturnType<typeof newPart>[] => channels.map(channel => newPart(whole, channel))
  const others = (...channels: string[]) => (channel: string): boolean => channels.includes(channel)
  assert.deepEqual([...swaps(on('R1'), on('R2'), others('R2', 'R3'))], [['R2', 'R1']])
  assert.deepEqual([...swaps(on('R1', 'R2'), on('R4', 'R3'), others('R3', 'R4'))], [['R4', 'R1'], ['R3', 'R2']])
  assert.deepEqual([...swaps(on('R1'), on('R1', 'R2'), others('R2'))], [['R2', NOBODY]])
  assert.deepEqual([...swaps(on('R1', 'R2'), on('R2', 'R1'), others('R3'))], [])
})
