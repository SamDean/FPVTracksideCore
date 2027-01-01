import { BufferGeometry, Color, Float32BufferAttribute, Points, PointsMaterial } from 'three'
import { FLOOR, scatter } from './arena-hall.ts'

const PIECES = 420
const FALL_S = 6
const TOP = 15

/** Falls behind the screens for a winner, so that it covers nobody who is still flying. */
export class Confetti {
  readonly points: Points<BufferGeometry, PointsMaterial>
  private readonly starts: Float32Array
  private seconds = Infinity

  constructor() {
    const next = scatter(9)
    this.starts = new Float32Array(PIECES * 4)
    for (let i = 0; i < PIECES; i++) this.starts.set([(next() - 0.5) * 34, next() * 9, -11.5 - next() * 7, 0.7 + next() * 0.6], i * 4)
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(PIECES * 3, 3))
    geometry.setAttribute('color', new Float32BufferAttribute(PIECES * 3, 3))
    this.points = new Points(geometry, new PointsMaterial({ size: 0.24, vertexColors: true, transparent: true, fog: false }))
    this.points.frustumCulled = false
    this.points.visible = false
  }

  burst(color: string): void {
    const own = new Color(color)
    const white = new Color('#ffffff')
    const colors = this.points.geometry.attributes.color!
    for (let i = 0; i < PIECES; i++) {
      const { r, g, b } = i % 3 ? own : white
      colors.setXYZ(i, r, g, b)
    }
    colors.needsUpdate = true
    this.seconds = 0
  }

  fall(delta: number, on: boolean): void {
    this.seconds += delta
    this.points.visible = on && this.seconds < FALL_S
    if (!this.points.visible) return
    const places = this.points.geometry.attributes.position!
    for (let i = 0; i < PIECES; i++) {
      const at = i * 4
      const down = this.seconds * 3.1 * this.starts[at + 3]!
      places.setXYZ(i, this.starts[at]! + Math.sin(this.seconds * 2.2 + i) * 0.5, Math.max(FLOOR, TOP + this.starts[at + 1]! - down), this.starts[at + 2]!)
    }
    places.needsUpdate = true
    this.points.material.opacity = Math.min(1, FALL_S - this.seconds)
  }
}
