// Draws less on a computer that can't keep up, such as a laptop with built-in graphics.

export const PACE_LEVELS = [
  { sharpness: 1, reflections: true },
  { sharpness: 0.75, reflections: false },
  { sharpness: 0.55, reflections: false },
]

export interface Pace { level: number, frames: number, spentMs: number, slow: number, good: number, returns: number, beforeFps: number | null, settled: boolean }
/** Starting up is always slow, so the first look doesn't count. */
export const newPace = (): Pace => ({ level: 0, frames: 0, spentMs: 0, slow: -1, good: 0, returns: 0, beforeFps: null, settled: false })

const LOOK_MS = 3000
const SLOW_FPS = 45
/** A minute without trouble, and then it may look its best again. Not for ever, or it would go up and down all day. */
const GOOD_FPS = 56
const GOOD_LOOKS = 20
const MOST_RETURNS = 3
/** Longer than this between frames is the window being hidden or moved, not slow drawing. */
const STALL_MS = 600

/** Counts a frame. True when it is time to draw at another level. */
export function keepPace(pace: Pace, frameMs: number): boolean {
  if (pace.settled || frameMs > STALL_MS) return false
  pace.frames++
  pace.spentMs += frameMs
  if (pace.spentMs < LOOK_MS) return false
  const fps = pace.frames / pace.spentMs * 1000
  pace.frames = pace.spentMs = 0
  pace.good = fps >= GOOD_FPS ? pace.good + 1 : 0
  if (fps >= SLOW_FPS) {
    pace.slow = 0
    if (!pace.level || pace.good < GOOD_LOOKS || pace.returns === MOST_RETURNS) return false
    Object.assign(pace, { level: pace.level - 1, returns: pace.returns + 1, good: 0, beforeFps: null })
    return true
  }
  if (++pace.slow < 2) return false
  pace.slow = 0
  // Drawing less didn't help, as on a screen that only shows 30 frames a second. Then it may as well look good.
  if (pace.beforeFps !== null && fps < pace.beforeFps * 1.1) {
    pace.level--
    pace.settled = true
    return true
  }
  if (pace.level === PACE_LEVELS.length - 1) return false
  pace.beforeFps = fps
  pace.level++
  return true
}
