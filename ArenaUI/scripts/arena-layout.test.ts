import assert from 'node:assert/strict'
import { test } from 'node:test'
import { firstTileLap, groupScale, groupX, layGroups, neighbours, photoCrop, placeOnWall, placePanel, type Slot, tilePitch, tilesPerPilot, videoEdges, wallFor } from '../app/lib/arena-layout.ts'
import type { PilotState, RaceView } from '../app/lib/race-state.ts'

const near = (actual: number, expected: number): void => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} is not ${expected}`)
const pilot = (laps: number, finished = false): PilotState => ({ laps: Array.from({ length: laps }, (_, i) => ({ number: i + 1 })), finished }) as PilotState
const view = (mode: RaceView['mode'], targetLaps: number, laps: number): RaceView => ({ mode, targetLaps, pilots: [pilot(laps)] }) as RaceView

test('the row never spreads past five screens wide', () => {
  const slot: Slot = { x: 0, y: 0, z: 0, turn: 0, scale: 1 }
  placePanel(slot, 1, 6)
  const edge = slot.x
  near(slot.scale, 1)
  placePanel(slot, 1, 8)
  assert.ok(slot.scale < 0.72 && slot.x > edge * 1.07)
  placePanel(slot, 1, 2)
  near(slot.x, 0)
})

test('lap tiles stay inside their own pilot group', () => {
  for (const pilots of [1, 6, 8, 10]) {
    for (const tiles of [1, 4, 6]) {
      assert.ok(tilePitch(tiles) * tiles * groupScale(pilots) < groupX(1, pilots) - groupX(0, pilots))
    }
  }
})

test('the latest six laps show, with room for the one in progress', () => {
  assert.equal(tilesPerPilot(view('race', 3, 1)), 3)
  assert.equal(tilesPerPilot(view('race', 12, 1)), 6)
  assert.equal(tilesPerPilot(view('practice', 3, 1)), 6)
  assert.equal(firstTileLap(pilot(0), 6), 1)
  assert.equal(firstTileLap(pilot(5), 6), 1)
  assert.equal(firstTileLap(pilot(9), 6), 5)
  assert.equal(firstTileLap(pilot(9, true), 6), 4)
})

test('video fills the screen without stretching', () => {
  const whole = { x: 0, y: 0, width: 1, height: 1 }
  const wide = videoEdges(whole, 1920, 1080, false, false)
  near(wide.left, 0)
  near(wide.top, 1)
  const old = videoEdges(whole, 640, 480, false, false)
  near(old.right - old.left, 1)
  near(old.top - old.bottom, 0.75)
  near(old.bottom, 0.125)
  const quarter = videoEdges({ x: 0.5, y: 0, width: 0.5, height: 0.5 }, 1920, 1080, false, false)
  near(quarter.left, 0.5)
  near(quarter.bottom, 0.5)
  near(quarter.top, 1)
  const broad = videoEdges(whole, 3200, 900, false, false)
  near(broad.left, 0.25)
  near(broad.right, 0.75)
})

test('flips swap the edges', () => {
  const whole = { x: 0, y: 0, width: 1, height: 1 }
  const flipped = videoEdges(whole, 640, 480, true, true)
  near(flipped.left, 1)
  near(flipped.right, 0)
  near(flipped.bottom, 0.875)
  near(flipped.top, 0.125)
})

test('a wall keeps every screen apart, in reach, and above the floor', () => {
  for (const count of [1, 2, 7, 8, 13, 42, 64]) {
    const wall = wallFor(count)
    const slots = Array.from({ length: count }, (_, i) => {
      const slot: Slot = { x: 0, y: 0, z: 0, turn: 0, scale: 1 }
      placeOnWall(slot, i, count, wall)
      return slot
    })
    for (const [i, slot] of slots.entries()) {
      assert.ok(slot.y - 1.2 * slot.scale > 0, `${count}: ${i} is in the floor`)
      assert.ok(Math.abs(slot.turn) < 1, `${count}: ${i} is out of sight`)
      for (const other of slots.slice(i + 1)) {
        assert.ok(Math.abs(slot.y - other.y) > 2.4 * wall.scale || Math.abs(slot.turn - other.turn) * 14 > 4.2 * wall.scale, `${count}: overlap`)
      }
    }
  }
  assert.ok(wallFor(42).scale > 0.55)
})

test('the row beside the big screen stays full at either end', () => {
  assert.deepEqual(neighbours(0, 60, 6), [1, 2, 3, 4, 5, 6])
  assert.deepEqual(neighbours(30, 60, 6), [27, 28, 29, 31, 32, 33])
  assert.deepEqual(neighbours(59, 60, 6), [53, 54, 55, 56, 57, 58])
  assert.deepEqual(neighbours(1, 3, 6), [0, 2])
  assert.deepEqual(neighbours(0, 1, 6), [])
})

test('groups of columns fit the floor without touching', () => {
  for (const sizes of [[3], [1, 1, 11, 1], Array.from({ length: 9 }, () => 7)]) {
    const { pitch, groups } = layGroups(sizes, 14.8)
    assert.ok(groups[0]!.start > -7.5 && groups.at(-1)!.start + (sizes.at(-1)! - 1) * pitch < 7.5)
    groups.slice(1).forEach((group, i) => assert.ok(group.start - (groups[i]!.start + (sizes[i]! - 1) * pitch) > pitch * 1.5))
  }
})

test('a photo keeps its proportions in any place, and the face stays in it', () => {
  for (const photo of [4 / 3, 3 / 4, 16 / 9, 9 / 16, 1, 4]) {
    for (const place of [222 / 250, 490 / 350, 1, 2 / 3, 268 / 202]) {
      const crop = photoCrop(photo, place)
      near(crop.width * photo / crop.height, place)
      assert.ok(crop.x >= 0 && crop.y >= 0 && crop.x + crop.width < 1 + 1e-9 && crop.y + crop.height < 1 + 1e-9)
      assert.ok(crop.y < 0.3 && crop.y + crop.height > 0.45, `${photo} in ${place} shows ${crop.y} to ${crop.y + crop.height}`)
    }
  }
})
