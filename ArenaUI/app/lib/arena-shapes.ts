import { BoxGeometry, BufferAttribute, Float32BufferAttribute, type Material, Mesh, MeshBasicMaterial, type Object3D, PlaneGeometry, type Texture } from 'three'
import { fadeTexture, glowTexture } from './arena-hall.ts'

// The few shapes everything in the arena is made of. Made once and shared.

export const WIDTH = 4.2
export const HEIGHT = WIDTH * 9 / 16
export const TILE = 0.44
export const REFLECTION = 0.16
/** The camera layer everything mirrored in the floor is on, so a slow computer can do without. */
export const REFLECTED = 1
export const BEND = 10.5
const STRIP = 0.44

/** A flat rectangle bent round the viewer, like the arena's screens. */
function bent(width: number, height: number, y = 0): PlaneGeometry {
  const geometry = new PlaneGeometry(width, height, 24, 1)
  const at = geometry.attributes.position!
  for (let i = 0; i < at.count; i++) {
    const angle = at.getX(i) / BEND
    at.setXYZ(i, Math.sin(angle) * BEND, at.getY(i) + y, BEND - Math.cos(angle) * BEND)
  }
  return geometry
}

/** A lap column one unit high, with its sides in shade so the edges show on any colour. */
function columnGeometry(): BoxGeometry {
  const geometry = new BoxGeometry(TILE, 1, TILE)
  geometry.translate(0, 0.5, 0)
  const shade = [0.5, 0.5, 1, 1, 0.82, 0.82]
  const colors = shade.flatMap(light => Array.from({ length: 12 }, () => light))
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
  const uv = geometry.attributes.uv!
  for (let i = 8; i < 12; i++) uv.setY(i, 1)
  return geometry
}

export const PHOTO_ACROSS = 8
export const PHOTO_DOWN = 6

function photoGeometry(): PlaneGeometry {
  const geometry = new PlaneGeometry(1, 1, PHOTO_ACROSS, PHOTO_DOWN)
  const colors = new Float32Array((PHOTO_ACROSS + 1) * (PHOTO_DOWN + 1) * 4).fill(1)
  for (let i = 0; i < colors.length / 4; i++) {
    const across = (i % (PHOTO_ACROSS + 1)) / PHOTO_ACROSS
    const up = 1 - Math.floor(i / (PHOTO_ACROSS + 1)) / PHOTO_DOWN
    colors[i * 4 + 3] = Math.min(1, across * 4) * Math.min(1, up * 3)
  }
  geometry.setAttribute('color', new BufferAttribute(colors, 4))
  return geometry
}

export interface Shapes {
  face: PlaneGeometry
  strip: PlaneGeometry
  border: PlaneGeometry
  column: BoxGeometry
  tile: PlaneGeometry
  name: PlaneGeometry
  /** For a photo: fades out on the left and below. Cloned, as each lies somewhere else. */
  photo: PlaneGeometry
  fade: Texture
  /** Light behind a screen. */
  halo: PlaneGeometry
  glow: Texture
  empty: MeshBasicMaterial
}

export function createShapes(): Shapes {
  const name = new PlaneGeometry(2.2, 0.8)
  name.userData.label = true
  return {
    face: bent(WIDTH, HEIGHT),
    strip: bent(WIDTH, STRIP, (STRIP - HEIGHT) / 2),
    border: bent(WIDTH + 0.1, HEIGHT + 0.1),
    column: columnGeometry(),
    tile: new PlaneGeometry(TILE, TILE),
    name,
    photo: photoGeometry(),
    fade: fadeTexture(1, 0.35),
    halo: new PlaneGeometry(WIDTH * 1.75, HEIGHT * 1.9),
    glow: glowTexture(256, [[0, '#ffffff'], [0.45, 'rgba(255, 255, 255, 0.75)'], [1, 'rgba(255, 255, 255, 0)']]),
    empty: new MeshBasicMaterial({ color: '#2a6475', transparent: true, depthWrite: false, fog: false }),
  }
}

export function disposeMaterials(root: Object3D, labelsOnly = false): void {
  root.traverse((part) => {
    if (part instanceof Mesh && (!labelsOnly || part.geometry.userData.label)) (part.material as Material).dispose()
  })
}

