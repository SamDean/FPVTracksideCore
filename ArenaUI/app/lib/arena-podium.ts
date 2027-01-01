import { BoxGeometry, DoubleSide, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, PlaneGeometry } from 'three'
import type { PilotPhoto } from './api-types.ts'
import { DrawnTexture, write } from './arena-canvas.ts'
import { FLOOR } from './arena-hall.ts'
import { PhotoFace } from './arena-photo.ts'
import { REFLECTED, REFLECTION, type Shapes } from './arena-shapes.ts'

export interface PodiumStep {
  id: string
  photo: PilotPhoto | null
  position: number
  name: string
  color: string
  ink: string
  time: string
  detail: string
}

const WIDTH = 3.8
const DEPTH = 2.4
const Z = -4.6
/** By finishing position. Two pilots who tie stand level. */
const HEIGHTS = [5.5, 4.35, 3.55]
const FACE = HEIGHTS[0]!
/** The shading starts below the text, so the text keeps its contrast. */
const TEXT_END = 645
/** Beside the position, above the name. */
const PHOTO = { x: 270, y: 0, width: 490, height: 350 }
/** The winner in the middle, then left, right, and further left. */
const PLACES = [0, -1, 1, -2]

interface Block { group: Group, ghost: Group, face: PlaneGeometry, text: DrawnTexture, photo: PhotoFace, tall: number, body: MeshBasicMaterial[], shown: PodiumStep | null, next: PodiumStep | null, height: number }

/** Solid blocks in the pilots' colours. Each sinks into the floor and rises again when its pilot changes. */
export class Podium {
  readonly group = new Group()
  private readonly blocks: Block[] = []
  private readonly box = new BoxGeometry(WIDTH, 1, DEPTH)
  private count = 0

  constructor(private readonly shapes: Shapes) {
    this.box.translate(0, 0.5, 0)
    const shade = [0.5, 0.5, 1, 1, 0.8, 0.8]
    this.box.setAttribute('color', new Float32BufferAttribute(shade.flatMap(light => Array.from({ length: 12 }, () => light)), 3))
    this.group.position.z = Z
    for (let i = 0; i < PLACES.length; i++) this.addBlock()
  }

  show(steps: PodiumStep[]): void {
    this.count = Math.min(steps.length, PLACES.length)
    for (const [i, block] of this.blocks.entries()) {
      const next = i < this.count ? steps[i]! : null
      block.next = next
      if (!next || block.shown?.id !== next.id) continue
      block.shown = next
      this.paint(block)
    }
    this.group.scale.setScalar(this.count > 3 ? 0.78 : 1)
    this.group.position.x = this.count > 3 ? WIDTH * 0.39 : 0
  }

  forgetText(): void {
    for (const block of this.blocks) block.text.forget()
  }

  /** `instant` is for people who turned motion off. */
  glide(ease: number, instant: boolean): void {
    for (const block of this.blocks) {
      const changing = block.shown !== block.next
      const to = changing || !block.shown ? 0 : HEIGHTS[Math.min(HEIGHTS.length, block.shown.position) - 1]!
      block.height += (to - block.height) * (changing ? Math.min(1, ease * 2.2) : ease)
      if (changing && (instant || block.height < 0.12)) {
        block.shown = block.next
        block.height = instant && block.shown ? HEIGHTS[Math.min(HEIGHTS.length, block.shown.position) - 1]! : 0
        if (block.shown) this.paint(block)
      }
      if (!block.shown) block.photo.show(null, null)
      block.photo.update()
      const standing = !!block.shown && block.height > 0.01
      block.group.visible = block.ghost.visible = standing
      block.group.scale.y = Math.max(0.001, block.height)
      block.ghost.scale.y = -block.group.scale.y
    }
  }

  dispose(): void {
    this.box.dispose()
    for (const block of this.blocks) {
      block.face.dispose()
      block.text.dispose()
      block.photo.dispose()
      for (const group of [block.group, block.ghost]) {
        group.traverse((part) => {
          if (part instanceof Mesh) (part.material as MeshBasicMaterial).dispose()
        })
      }
    }
  }

  private addBlock(): void {
    const text = new DrawnTexture(760, 1100)
    const face = new PlaneGeometry(WIDTH, 1)
    face.translate(0, 0.5, DEPTH / 2 + 0.01)
    const body: MeshBasicMaterial[] = []
    const copies = [false, true].map((ghost) => {
      const group = new Group()
      const look = { fog: false, transparent: ghost, opacity: ghost ? REFLECTION : 1, depthWrite: !ghost, side: DoubleSide, forceSinglePass: true }
      const block = new Mesh(this.box, new MeshBasicMaterial({ ...look, vertexColors: true }))
      body.push(block.material)
      group.add(block, new Mesh(face, new MeshBasicMaterial({ ...look, map: text.texture })))
      group.position.set(PLACES[this.blocks.length]! * (WIDTH + 0.1), FLOOR, 0)
      group.visible = false
      this.group.add(group)
      return group
    }) as [Group, Group]
    // The blocks are one unit high and stretched, so the photo is laid for the height it will have.
    const photo = new PhotoFace(copies, this.shapes, (x, y) => [(x / 760 - 0.5) * WIDTH, 1 - y / 200 / block.tall, DEPTH / 2 + 0.02])
    copies[1].traverse(part => part.layers.set(REFLECTED))
    const block: Block = { group: copies[0], ghost: copies[1], face, text, photo, tall: FACE, body, shown: null, next: null, height: 0 }
    this.blocks.push(block)
  }

  private paint(block: Block): void {
    const step = block.shown!
    for (const material of block.body) material.color.set(step.color)
    // A lower step shows the top of the same drawing.
    const height = HEIGHTS[Math.min(HEIGHTS.length, step.position) - 1]!
    const uv = block.face.attributes.uv!
    uv.setY(2, 1 - height / FACE)
    uv.setY(3, 1 - height / FACE)
    uv.needsUpdate = true
    block.photo.show(step.photo, PHOTO)
    if (block.tall !== height) {
      block.tall = height
      block.photo.lay(PHOTO)
    }
    block.text.draw(JSON.stringify(step), 1, (c, w, h) => {
      c.fillStyle = step.color
      c.fillRect(0, 0, w, h)
      const shade = c.createLinearGradient(0, TEXT_END, 0, h * height / FACE)
      shade.addColorStop(0, 'rgba(5, 22, 28, 0)')
      shade.addColorStop(1, 'rgba(5, 22, 28, 0.6)')
      c.fillStyle = shade
      c.fillRect(0, TEXT_END, w, h - TEXT_END)
      c.fillStyle = step.ink
      c.textBaseline = 'alphabetic'
      c.textAlign = 'left'
      write(c, String(step.position), 36, 300, 700, 360, w - 80)
      write(c, step.name, 44, 424, 700, 124, w - 84, 56)
      write(c, step.time, 44, 548, 700, 124, w - 84)
      write(c, step.detail, 44, 622, 600, 62, w - 84)
    })
  }
}
