import {
  AdditiveBlending, BufferGeometry, CanvasTexture, CircleGeometry, Color, CylinderGeometry, DoubleSide, Float32BufferAttribute, Fog,
  Group, Mesh, MeshBasicMaterial, Points, PointsMaterial, RingGeometry, type Scene, SphereGeometry, SRGBColorSpace, TorusGeometry,
} from 'three'

export const FLOOR = -0.35
const CROWD = 5200

/** A texture that fades from the top to the bottom, from `from` to `to` opacity. */
export function fadeTexture(from: number, to: number): CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 4
  canvas.height = 128
  const c = canvas.getContext('2d')!
  const fade = c.createLinearGradient(0, 0, 0, 128)
  fade.addColorStop(0, `rgba(255, 255, 255, ${from})`)
  fade.addColorStop(1, `rgba(255, 255, 255, ${to})`)
  c.fillStyle = fade
  c.fillRect(0, 0, 4, 128)
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  return texture
}

export function glowTexture(size: number, stops: [number, string][]): CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const c = canvas.getContext('2d')!
  const half = size / 2
  const glow = c.createRadialGradient(half, half, 0, half, half, half)
  for (const [at, color] of stops) glow.addColorStop(at, color)
  c.fillStyle = glow
  c.fillRect(0, 0, size, size)
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  return texture
}

/** The same scatter every time, so the crowd doesn't reshuffle when the page is opened again. */
export function scatter(seed: number): () => number {
  let state = seed
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 2 ** 32
  }
}

function addCrowd(scene: Scene): PointsMaterial {
  const next = scatter(4)
  const places: number[] = []
  const colors: number[] = []
  const color = new Color()
  for (let i = 0; i < CROWD; i++) {
    const row = Math.floor(next() * 26)
    const angle = -Math.PI * (0.02 + 0.96 * next())
    const radius = 24 + row * 0.95
    places.push(Math.cos(angle) * radius, 1.2 + row * 0.62 + next() * 0.2, Math.sin(angle) * radius)
    const kind = next()
    color.set(kind > 0.96 ? '#ffffff' : kind > 0.9 ? '#ff6b70' : '#2f6273').multiplyScalar(0.8 + next() * 1.2)
    colors.push(color.r, color.g, color.b)
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(places, 3))
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
  const material = new PointsMaterial({
    size: 0.34, map: glowTexture(32, [[0, '#ffffff'], [1, 'rgba(255, 255, 255, 0)']]), vertexColors: true, transparent: true, depthWrite: false, blending: AdditiveBlending, fog: false,
  })
  scene.add(new Points(geometry, material))
  return material
}

function addFloor(scene: Scene): void {
  // Brightest under the screens, as if they lit it, and dark at the viewer's feet.
  const light = glowTexture(1024, [[0, '#ffffff'], [0.1, '#ffffff'], [0.26, '#565656'], [1, '#565656']])
  const floor = new Mesh(new CircleGeometry(60, 64), new MeshBasicMaterial({ map: light, color: '#08222b', transparent: true, opacity: 0.72 }))
  floor.rotation.x = -Math.PI / 2
  floor.position.set(0, FLOOR, -7)
  floor.renderOrder = 1
  scene.add(floor)
  for (const [radius, width, color] of [[9.4, 0.07, '#ff4d55'], [9.7, 0.03, '#ff4d55'], [15, 0.07, '#2c5a68']] as const) {
    const ring = new Mesh(new RingGeometry(radius, radius + width, 160), new MeshBasicMaterial({ color, fog: false }))
    ring.rotation.x = -Math.PI / 2
    ring.position.set(0, FLOOR + 0.01, 2)
    ring.renderOrder = 2
    scene.add(ring)
  }
}

function addTruss(scene: Scene): { beams: Group[], lights: MeshBasicMaterial[] } {
  const steel = new MeshBasicMaterial({ color: '#174452' })
  for (const y of [13.9, 14.4]) {
    const rail = new Mesh(new TorusGeometry(15, 0.06, 6, 90, Math.PI), steel)
    rail.rotation.x = -Math.PI / 2
    rail.position.set(0, y, -1)
    scene.add(rail)
  }
  const cone = new CylinderGeometry(0.1, 1.9, 16, 24, 1, true)
  cone.translate(0, -8, 0)
  const bulb = new SphereGeometry(0.17, 12, 8)
  const white = new MeshBasicMaterial({ color: '#ffffff', fog: false })
  const map = fadeTexture(0.75, 0)
  const light = (color: string): MeshBasicMaterial => new MeshBasicMaterial({
    map, color, transparent: true, opacity: 0.17, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, forceSinglePass: true, fog: false,
  })
  const cool = light('#cfeefa')
  const warm = light('#ff6a70')
  const beams = Array.from({ length: 9 }, (_, i) => {
    const angle = -Math.PI * (i + 0.5) / 9
    const beam = new Group()
    beam.add(new Mesh(cone, i % 4 === 0 ? warm : cool), new Mesh(bulb, white))
    beam.position.set(Math.cos(angle) * 15, 13.8, Math.sin(angle) * 15 - 1)
    scene.add(beam)
    return beam
  })
  return { beams, lights: [cool, warm] }
}

/** A colour the whole hall takes on for a moment, from 0 to 1. */
export interface Mood { color: Color, level: number }

const BEAM_LIGHT = 0.17

/** Crowd, floor and lights. Returns what sways and colours them, given the seconds they have been moving. */
export function buildHall(scene: Scene): (seconds: number, mood: Mood) => void {
  scene.background = new Color('#05161c')
  scene.fog = new Fog('#05161c', 26, 75)
  const crowd = addCrowd(scene)
  addFloor(scene)
  const { beams, lights } = addTruss(scene)
  const usual = lights.map(light => light.color.clone())
  return (seconds, mood) => {
    lights.forEach((light, i) => {
      light.color.copy(usual[i]!).lerp(mood.color, mood.level)
      light.opacity = BEAM_LIGHT * (1 + 1.3 * mood.level)
    })
    crowd.color.setScalar(1 + 1.1 * mood.level)
    for (let i = 0; i < beams.length; i++) {
      beams[i]!.rotation.z = Math.sin(seconds * 0.35 + i * 1.3) * 0.28
      beams[i]!.rotation.x = 0.25 + Math.cos(seconds * 0.28 + i) * 0.2
    }
  }
}
