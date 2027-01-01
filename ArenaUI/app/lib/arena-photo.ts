import { DoubleSide, type Group, type Material, Mesh, MeshBasicMaterial, type PlaneGeometry } from 'three'
import type { PilotPhoto } from './api-types.ts'
import { photoCrop } from './arena-layout.ts'
import { PHOTO_ACROSS, PHOTO_DOWN, REFLECTION, type Shapes } from './arena-shapes.ts'
import { dropPhoto, type PhotoUse, takePhoto, turned } from './photo-store.ts'

/** A rectangle in the units of the drawing it lies on. */
export interface Frame { x: number, y: number, width: number, height: number }

/** A photo lying on a screen or a podium block, fading into it on the left and below. */
export class PhotoFace {
  private readonly geometry: PlaneGeometry
  private readonly faces: Mesh<PlaneGeometry, MeshBasicMaterial>[]
  private use: PhotoUse | null = null
  private frame: Frame | null = null
  private ready = false

  /** `place` puts a point of the drawing in its parent's space. The second parent is the reflection. */
  constructor(parents: [Group, Group], shapes: Shapes, private readonly place: (x: number, y: number) => [number, number, number], look: Partial<Material> = {}) {
    this.geometry = shapes.photo.clone()
    this.faces = parents.map((parent, ghost) => {
      const face = new Mesh(this.geometry, new MeshBasicMaterial({
        map: shapes.fade, vertexColors: true, transparent: true, depthWrite: false, side: DoubleSide, forceSinglePass: true, fog: false, opacity: ghost ? REFLECTION : 1, ...look,
      }))
      face.visible = false
      parent.add(face)
      return face
    })
  }

  show(photo: PilotPhoto | null, frame: Frame | null): void {
    const wanted = frame ? photo : null
    if (wanted?.url !== this.use?.photo.url) {
      if (this.use) dropPhoto(this.use, true)
      this.use = wanted && takePhoto(wanted, true)
      this.ready = false
      for (const face of this.faces) face.visible = false
    }
    if (!frame || (this.frame && frame.x === this.frame.x && frame.y === this.frame.y && frame.width === this.frame.width && frame.height === this.frame.height)) return
    this.frame = { ...frame }
    this.lay(frame)
    this.ready = false
  }

  /** Call every frame: the picture appears when it has loaded. */
  update(): void {
    const loaded = this.use?.loaded
    if (this.ready || !loaded || !this.frame) return
    this.ready = true
    const { flipped, mirrored } = turned(this.use!.photo)
    const crop = photoCrop(loaded.width / loaded.height, this.frame.width / this.frame.height)
    const uv = this.geometry.attributes.uv!
    for (let i = 0; i < uv.count; i++) {
      const across = (i % (PHOTO_ACROSS + 1)) / PHOTO_ACROSS
      const down = Math.floor(i / (PHOTO_ACROSS + 1)) / PHOTO_DOWN
      uv.setXY(i, crop.x + crop.width * (mirrored ? 1 - across : across), crop.y + crop.height * (flipped ? 1 - down : down))
    }
    uv.needsUpdate = true
    for (const face of this.faces) {
      face.material.map = loaded.texture
      face.visible = true
    }
  }

  /** Puts it where its drawing now lies. */
  lay(frame: Frame): void {
    const at = this.geometry.attributes.position!
    for (let i = 0; i < at.count; i++) {
      const across = (i % (PHOTO_ACROSS + 1)) / PHOTO_ACROSS
      const down = Math.floor(i / (PHOTO_ACROSS + 1)) / PHOTO_DOWN
      at.setXYZ(i, ...this.place(frame.x + frame.width * across, frame.y + frame.height * down))
    }
    at.needsUpdate = true
    this.geometry.computeBoundingSphere()
  }

  dispose(): void {
    if (this.use) dropPhoto(this.use, true)
    this.use = null
    this.geometry.dispose()
    for (const face of this.faces) face.material.dispose()
  }
}
