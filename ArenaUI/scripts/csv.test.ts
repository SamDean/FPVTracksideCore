import assert from 'node:assert/strict'
import { test } from 'node:test'
import { csvOf, fileName, isBlank } from '../app/lib/csv.ts'

const line = (...cells: (string | null)[]): string => csvOf({ columns: cells, rows: [] }).slice(1, -2)

test('the file starts with a byte order mark, and every line ends the Windows way', () => {
  assert.equal(csvOf({ columns: ['Pilot', '1 Lap'], rows: [['Żbik', '22.15'], [], ['Ann', null, '']] }), '\uFEFFPilot,1 Lap\r\nŻbik,22.15\r\nAnn,,\r\n')
  assert.deepEqual([...new TextEncoder().encode(csvOf({ columns: [], rows: [] })).slice(0, 3)], [0xEF, 0xBB, 0xBF])
})

test('commas and quotes stay inside their cell, and other separators become spaces', () => {
  assert.equal(line('Smith, Jo', 'The "Ace"', 'a\nb', 'a\rb', 'plain; text'), '"Smith, Jo","The ""Ace""",a b,a b,plain  text')
})

test('a name that looks like a formula is only text', () => {
  assert.equal(line('=1+1', '+SUM(A1)', '-Ace-', '@me', '\tx', '-'), '\'=1+1,\'+SUM(A1),\'-Ace-,\'@me, x,\'-')
  assert.equal(line('\r=1'), '\' =1')
  assert.equal(line('＝1+1', '＠me', '=\u03381+1'), '\'＝1+1,\'＠me,\'=\u03381+1')
  assert.equal(line('=HYPERLINK("http://x","y")'), '"\'=HYPERLINK(""http://x"",""y"")"')
  assert.equal(line('-1+cmd', '-1.2.3', '-1\n'), '\'-1+cmd,\'-1.2.3,\'-1 ')
})

test('a name can\'t start another cell where Excel splits at semicolons', () => {
  assert.equal(line('x;=1+1', 'x;"=1+1"', 'x\n=1+1'), 'x =1+1,"x ""=1+1""",x =1+1')
})

test('real numbers stay numbers', () => {
  assert.equal(line('-1.25', '-3', '+0.5', '22.15'), '-1.25,-3,+0.5,22.15')
  assert.equal(line('-1,25'), '"-1,25"')
})

test('only names is nothing to save', () => {
  assert.equal(isBlank({ columns: ['Pilot', '1 Lap'], rows: [] }), true)
  assert.equal(isBlank({ columns: ['Pilot', '1 Lap'], rows: [['Ann', '', null], []] }), true)
  assert.equal(isBlank({ columns: ['Pilot', '1 Lap'], rows: [['Ann', '22.15']] }), false)
})

test('file names work on Windows', () => {
  assert.equal(fileName('Club night', 'every lap'), 'Club night - every lap.csv')
  assert.equal(fileName(' Cup 1/2: "Żbik"?\n ', 'best laps'), 'Cup 12 Żbik - best laps.csv')
  assert.equal(fileName('***', 'best laps'), 'Event - best laps.csv')
  assert.equal(fileName('x'.repeat(300), 'a').length, 108)
})
