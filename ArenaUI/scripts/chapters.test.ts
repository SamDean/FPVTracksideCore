import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Race } from '../app/lib/api-types.ts'
import { chaptersOf, inVideo, parseVideoTime, recordingStart } from '../app/lib/chapters.ts'
import { namesFrom } from '../app/lib/names.ts'

const day = Date.parse('2027-01-02T10:00:00Z')
const race = (name: string, seconds: number, ...pilots: string[]): Race => ({ name, start: new Date(day + seconds * 1000).toISOString(), pilots: pilots.map(pilot => ({ name: pilot })) } as unknown as Race)

test('the first chapter is at 0:00, and the races follow with their pilots', () => {
  const { text, problem, left } = chaptersOf([race('Race 1-1', 65, 'Ann', 'Bob'), race('Race 1-2', 300, 'Cy'), race('Race 1-3', 3725)], day, 'Club cup')
  assert.equal(text, '0:00 Club cup\n1:05 Race 1-1: Ann, Bob\n5:00 Race 1-2: Cy\n1:02:05 Race 1-3')
  assert.deepEqual([problem, left], [null, []])
})

test('a race in the first ten seconds opens the video', () => {
  assert.equal(chaptersOf([race('A', 4), race('B', 100), race('C', 200)], day, 'Cup').text, '0:00 A\n1:40 B\n3:20 C')
})

test('races before the video, or less than ten seconds after another, are left out and named', () => {
  const { text, left } = chaptersOf([race('A', -30), race('B', 60), race('C', 69), race('D', 70)], day, 'Cup')
  assert.equal(text, '0:00 Cup\n1:00 B\n1:10 D')
  assert.deepEqual(left, ['A', 'C'])
})

test('what YouTube would refuse is said', () => {
  assert.match(chaptersOf([race('A', 60)], day, 'Cup').problem!, /at least 3/)
  assert.match(chaptersOf([], day, 'Cup').problem!, /makes 0/)
  const many = (length: number): Race[] => Array.from({ length }, (_, i) => race(`Race ${i}`, i * 60, 'x'.repeat(60)))
  const long = chaptersOf(many(90), day, 'Cup')
  assert.deepEqual([long.short, long.problem, long.text.split('\n')[1]], [true, null, '1:00 Race 1'])
  assert.match(chaptersOf(many(400), day, 'Cup').problem!, /5000/)
  assert.equal(chaptersOf([race('A', 0, '<b>')], day, 'Cup').text, '0:00 A: b')
})

test('times in the video', () => {
  assert.equal(parseVideoTime('1:05'), 65000)
  assert.equal(parseVideoTime('75:00'), 4500000)
  assert.equal(parseVideoTime(' 1:02:03 '), 3723000)
  for (const wrong of ['', '65', '1:5', '1:75', '1:75:00', 'x']) assert.equal(parseVideoTime(wrong), null)
})

test('a recording from before midnight began the day before', () => {
  const local = (text: string): number => new Date(text).getTime()
  assert.equal(recordingStart('13:45', '2027-01-02T14:00:00'), local('2027-01-02T13:45:00'))
  assert.equal(recordingStart('23:50:10', '2027-01-02T00:05:00'), local('2027-01-01T23:50:10'))
  assert.equal(recordingStart('', '2027-01-02T00:05:00'), null)
})

test('names come out of pasted lists, whatever they were pasted from', () => {
  assert.deepEqual(namesFrom('1. Ann\n2) Bob\r\n\n- Cy  Young \nANN', ['bob']), { fresh: ['Ann', 'Cy Young'], here: ['Bob'] })
  assert.deepEqual(namesFrom('Ann, Bob; Cy', []).fresh, ['Ann', 'Bob', 'Cy'])
  assert.deepEqual(namesFrom('Ann\tR1\nBob, Jr\tR2', []).fresh, ['Ann', 'Bob, Jr'])
  assert.deepEqual(namesFrom('3DPilot\n-', []).fresh, ['3DPilot', '-'])
  assert.deepEqual(namesFrom(' \n ', []), { fresh: [], here: [] })
})

test('a race that only got a result by hand is not in the video', () => {
  const at = '2027-01-02T10:00:00Z'
  assert.equal(inVideo({ start: at, end: at }), false)
  assert.equal(inVideo({ start: null, end: null }), false)
  assert.equal(inVideo({ start: at, end: '2027-01-02T10:02:00Z' }), true)
})
