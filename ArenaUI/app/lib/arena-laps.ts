import { DoubleSide, Group, type Material, Mesh, MeshBasicMaterial, type Object3D, type PlaneGeometry } from 'three'
import { DrawnTexture, drawFloorName } from './arena-canvas.ts'
import { FLOOR } from './arena-hall.ts'
import { firstTileLap, groupScale, groupX, MAX_TILES, tilePitch } from './arena-layout.ts'
import { disposeMaterials, REFLECTED, REFLECTION, type Shapes, TILE } from './arena-shapes.ts'
import { type LapColumn, lapFill, type PilotState } from './race-state.ts'

const TILES_Z = -0.6

interface Column { lap: number, x: number, height: number, bar: Mesh, ghost: Mesh, tile: Mesh, fill: Mesh }

/** One pilot's laps on the floor. */
export class LapGroup {
  readonly group = new Group()
  fresh = true
  /** Columns rise from the floor the first time, instead of standing there already. */
  rises = false
  /** A lap to make a fuss of, and how much is left of it, from 1 to 0. */
  cheered: number | null = null
  cheer = 0
  private readonly columns: Column[] = []
  private readonly label = new DrawnTexture(1024, 256)
  private readonly bar: MeshBasicMaterial
  private readonly barFastest: MeshBasicMaterial
  private readonly ghost: MeshBasicMaterial
  private readonly ghostFastest: MeshBasicMaterial
  private readonly fill = new MeshBasicMaterial({ transparent: true, depthWrite: false, fog: false })

  constructor(shapes: Shapes) {
    this.group.visible = false
    const solid = { map: shapes.fade, vertexColors: true, transparent: true, fog: false }
    this.bar = new MeshBasicMaterial(solid)
    this.barFastest = new MeshBasicMaterial(solid)
    this.ghost = new MeshBasicMaterial({ ...solid, opacity: REFLECTION, depthWrite: false, side: DoubleSide, forceSinglePass: true })
    this.ghostFastest = this.ghost.clone()
    const flat = (geometry: PlaneGeometry, material: Material, order: number): Mesh => {
      const mesh = new Mesh(geometry, material)
      mesh.rotation.x = -Math.PI / 2
      mesh.position.set(0, FLOOR + 0.03, TILES_Z)
      mesh.renderOrder = order
      this.group.add(mesh)
      return mesh
    }
    for (let i = 0; i < MAX_TILES; i++) {
      const tile = flat(shapes.tile, shapes.empty, 2)
      const fill = flat(shapes.tile, this.fill, 3)
      const bar = new Mesh(shapes.column, this.bar)
      bar.renderOrder = 4
      const ghost = new Mesh(shapes.column, this.ghost)
      bar.position.set(0, FLOOR + 0.03, TILES_Z)
      ghost.position.copy(bar.position)
      ghost.layers.set(REFLECTED)
      this.group.add(bar, ghost)
      this.columns.push({ lap: 0, x: 0, height: 0, bar, ghost, tile, fill })
    }
    const name = flat(shapes.name, new MeshBasicMaterial({ map: this.label.texture, transparent: true, depthWrite: false, fog: false }), 3)
    name.position.z = 0.1
  }

  recolor(color: string): void {
    this.bar.color.set(color)
    this.ghost.color.set(color)
    this.fill.color.set(color)
  }

  forgetText(): void {
    this.label.forget()
  }

  show(pilot: PilotState): void {
    drawFloorName(this.label, pilot)
    this.bar.opacity = this.barFastest.opacity = pilot.out || pilot.crashed ? 0.4 : 0.92
  }

  /** Puts the diamond on the fastest lap's column, and returns whether it is this pilot's. White alone could be a pilot's colour. */
  glide(pilot: PilotState, index: number, pilots: number, tiles: number, now: number | null, ease: number, mark: Object3D): boolean {
    const k = this.fresh ? 1 : ease
    this.fresh = false
    this.group.visible = true
    const scale = groupScale(pilots)
    this.group.position.x += (groupX(index, pilots) - this.group.position.x) * k
    this.group.position.z = 0.75
    this.group.scale.setScalar(scale)
    // The floor stays put while the group shrinks.
    this.group.position.y = FLOOR * (1 - scale)

    const pitch = tilePitch(tiles)
    const width = pitch / 0.52
    const first = firstTileLap(pilot, tiles)
    const fill = lapFill(pilot, now)
    let marked = false
    for (let i = 0; i < MAX_TILES; i++) {
      const lap = first + i
      const column = this.columns[lap % MAX_TILES]!
      const shown = i < tiles
      const x = (i - (tiles - 1) / 2) * pitch
      if (column.lap !== lap) {
        column.lap = lap
        column.height = k === 1 && !this.rises ? (lapNumbered(pilot, lap)?.height ?? 0) : 0
        column.x = x
      }
      column.x += (x - column.x) * k
      const done = lapNumbered(pilot, lap)
      column.height += ((done?.height ?? 0) - column.height) * (this.rises ? ease : k)

      column.tile.visible = shown
      column.tile.position.x = column.x
      column.tile.scale.x = width
      const live = shown && !done && fill > 0 && i === liveTile(pilot, first)
      column.fill.visible = live
      if (live) {
        column.fill.scale.x = width * fill
        column.fill.position.x = column.x - TILE * width * (1 - fill) / 2
      }
      const standing = shown && column.height > 0.01
      column.bar.visible = column.ghost.visible = standing
      if (!standing) continue
      column.bar.position.x = column.ghost.position.x = column.x
      const pop = lap === this.cheered ? Math.max(0, this.cheer) : 0
      column.bar.scale.set(width * (1 + 0.3 * pop), column.height * (1 + 0.25 * pop), 1 + 0.3 * pop)
      column.ghost.scale.set(width, -column.height, 1)
      column.bar.material = done?.fastest ? this.barFastest : this.bar
      column.ghost.material = done?.fastest ? this.ghostFastest : this.ghost
      if (done?.fastest) {
        mark.position.set(this.group.position.x + column.x * scale, FLOOR + (column.height - 0.2) * scale, this.group.position.z + (TILES_Z + TILE / 2) * scale + 0.01)
        mark.scale.set(width * scale, scale * 1.35, 1)
        marked = column.height > 0.5
      }
    }
    return marked
  }

  /** Shrinks into the floor. Returns true once it has gone. */
  sink(ease: number): boolean {
    const scale = this.group.scale.x * (1 - ease)
    this.group.scale.setScalar(Math.max(scale, 0.001))
    this.group.position.y = FLOOR * (1 - scale)
    return scale < 0.03
  }

  dispose(): void {
    this.label.dispose()
    for (const material of [this.bar, this.barFastest, this.ghost, this.ghostFastest, this.fill]) material.dispose()
    disposeMaterials(this.group, true)
  }
}

function lapNumbered(pilot: PilotState, number: number): LapColumn | null {
  for (let i = pilot.laps.length - 1; i >= 0; i--) {
    if (pilot.laps[i]!.number === number) return pilot.laps[i]!
  }
  return null
}

function liveTile(pilot: PilotState, first: number): number {
  return (pilot.laps.at(-1)?.number ?? 0) + 1 - first
}
