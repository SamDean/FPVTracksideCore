import { CircleGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, PlaneGeometry } from 'three'
import { DrawnTexture, NIGHT, SOFT, write } from './arena-canvas.ts'
import { FLOOR } from './arena-hall.ts'
import { layGroups } from './arena-layout.ts'
import { REFLECTED, REFLECTION, type Shapes, TILE } from './arena-shapes.ts'

// Groups of columns along the floor: a pilot's laps race by race, or the event's races round by round.

export interface FloorBar {
  /** What a click on it picks. */
  id: string
  /** 0 leaves an empty tile. */
  height: number
  color: string
  /** Carries the diamond. */
  mark?: boolean
}

export interface FloorGroup { label: string, detail?: string, bars: FloorBar[] }

const WIDTH = 14.8
const Z = -0.05

interface Bar { group: Group, tile: Mesh, solid: Mesh, ghost: Mesh, mark: Mesh, x: number, width: number, height: number, to: FloorBar | null }
interface Ink { solid: MeshBasicMaterial, ghost: MeshBasicMaterial }

export class FloorBars {
  readonly group = new Group()
  private readonly bars: Bar[] = []
  private readonly labels: { texture: DrawnTexture, mesh: Mesh<PlaneGeometry, MeshBasicMaterial> }[] = []
  private readonly inks = new Map<string, Ink>()
  private readonly diamond = new CircleGeometry(0.12, 4)
  private readonly dark = new MeshBasicMaterial({ color: NIGHT, fog: false })
  private readonly plate = new PlaneGeometry(1, 1)

  constructor(private readonly shapes: Shapes) {
    this.group.position.z = Z
  }

  show(groups: FloorGroup[]): void {
    const { pitch, groups: places } = layGroups(groups.map(group => group.bars.length), WIDTH)
    let used = 0
    groups.forEach((group, g) => {
      const { start, width } = places[g]!
      group.bars.forEach((to, i) => {
        const bar = this.bars[used] ?? this.addBar()
        used++
        if (!bar.to) bar.height = 0
        bar.to = to
        bar.x = start + i * pitch
        bar.width = pitch / 0.52
        bar.group.userData.pick = to.id
        const ink = this.inkFor(to.color)
        bar.solid.material = ink.solid
        bar.ghost.material = ink.ghost
      })
      this.label(g, group, start + (group.bars.length - 1) * pitch / 2, width)
    })
    for (const bar of this.bars.slice(used)) bar.to = null
    this.labels.forEach((label, i) => label.mesh.visible = i < groups.length)
  }

  forgetText(): void {
    for (const label of this.labels) label.texture.forget()
  }

  glide(ease: number): void {
    for (const bar of this.bars) {
      const { group, solid, ghost, tile, mark, to } = bar
      bar.height += ((to?.height ?? 0) - bar.height) * ease
      const standing = bar.height > 0.01
      group.visible = !!to || standing
      if (!group.visible) continue
      group.position.x = bar.x
      tile.visible = !!to
      tile.scale.x = bar.width
      solid.visible = ghost.visible = standing
      solid.scale.set(bar.width, Math.max(bar.height, 0.001), 1)
      ghost.scale.set(bar.width, -Math.max(bar.height, 0.001), 1)
      mark.visible = !!to?.mark && bar.height > 0.35
      mark.position.y = FLOOR + bar.height - 0.17
      mark.scale.set(Math.min(1, bar.width * 1.2), Math.min(1.3, bar.width * 1.6), 1)
    }
  }

  dispose(): void {
    for (const { texture, mesh } of this.labels) {
      texture.dispose()
      mesh.material.dispose()
    }
    for (const ink of this.inks.values()) {
      ink.solid.dispose()
      ink.ghost.dispose()
    }
    this.diamond.dispose()
    this.dark.dispose()
    this.plate.dispose()
  }

  private addBar(): Bar {
    const group = new Group()
    const tile = new Mesh(this.shapes.tile, this.shapes.empty)
    tile.rotation.x = -Math.PI / 2
    tile.position.y = FLOOR + 0.03
    tile.renderOrder = 2
    const solid = new Mesh(this.shapes.column)
    solid.position.y = FLOOR + 0.03
    solid.renderOrder = 4
    const ghost = new Mesh(this.shapes.column)
    ghost.position.y = FLOOR + 0.03
    ghost.layers.set(REFLECTED)
    const mark = new Mesh(this.diamond, this.dark)
    mark.position.z = TILE / 2 + 0.01
    group.add(tile, solid, ghost, mark)
    this.group.add(group)
    const bar: Bar = { group, tile, solid, ghost, mark, x: 0, width: 1, height: 0, to: null }
    this.bars.push(bar)
    return bar
  }

  private inkFor(color: string): Ink {
    let ink = this.inks.get(color)
    if (!ink) {
      const solid = new MeshBasicMaterial({ color, map: this.shapes.fade, vertexColors: true, transparent: true, opacity: 0.92, fog: false })
      const ghost = solid.clone()
      Object.assign(ghost, { opacity: REFLECTION, depthWrite: false, side: DoubleSide, forceSinglePass: true })
      ink = { solid, ghost }
      this.inks.set(color, ink)
    }
    return ink
  }

  private label(index: number, group: FloorGroup, x: number, width: number): void {
    let label = this.labels[index]
    if (!label) {
      const texture = new DrawnTexture(512, 192)
      const mesh = new Mesh(this.plate, new MeshBasicMaterial({ map: texture.texture, transparent: true, depthWrite: false, fog: false }))
      mesh.rotation.x = -Math.PI / 2
      mesh.position.set(0, FLOOR + 0.04, 0.76)
      mesh.renderOrder = 3
      this.group.add(mesh)
      label = { texture, mesh }
      this.labels.push(label)
    }
    const shown = Math.min(2.6, Math.max(width, 0.7))
    label.mesh.position.x = x
    label.mesh.scale.set(shown, 1, 1)
    // The plate is as deep for a narrow group as for a wide one, so the text is drawn narrower to keep its shape.
    const squeeze = 2.4 / shown
    label.texture.draw(`${group.label}|${group.detail}|${shown.toFixed(2)}`, 1, (c, w) => {
      c.textAlign = 'center'
      c.textBaseline = 'middle'
      c.translate(w / 2, 0)
      c.scale(squeeze, 1)
      c.fillStyle = '#ffffff'
      write(c, group.label, 0, 54, 600, 84, w / squeeze - 4, 50)
      if (!group.detail) return
      c.fillStyle = SOFT
      write(c, group.detail, 0, 140, 600, 76, w / squeeze - 4, 30)
    })
  }
}
