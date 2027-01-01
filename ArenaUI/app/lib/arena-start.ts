import { AdditiveBlending, BoxGeometry, CircleGeometry, Group, Mesh, MeshBasicMaterial, PlaneGeometry } from 'three'
import { DrawnTexture, NIGHT, write } from './arena-canvas.ts'
import { glowTexture } from './arena-hall.ts'

const LAMPS = 5
const PITCH = 1.34
/** In the gap over the big screen, where it covers nobody. */
const AT = { y: 10.72, z: -9 }
const ABOVE = 5
const RED = '#ff2d37'
const GREEN = '#2fe07c'

export type Start = 'lights' | 'go' | null

/**
 * The start lights. All red at once while the race is about to start, because nobody is told when that will be,
 * and then GO.
 */
export class StartLights {
  readonly group = new Group()
  private readonly lamps = new Group()
  private readonly go: Mesh
  private readonly word = new DrawnTexture(1024, 200)
  private readonly glow = new MeshBasicMaterial({ map: glowTexture(128, [[0, '#ffffff'], [0.35, 'rgba(255, 255, 255, 0.5)'], [1, 'rgba(255, 255, 255, 0)']]), color: RED, transparent: true, opacity: 0.55, blending: AdditiveBlending, depthWrite: false, fog: false })
  private shown: Start = null

  constructor() {
    const width = LAMPS * PITCH + 0.3
    const frame = new Mesh(new BoxGeometry(width + 0.12, 1.47, 0.3), new MeshBasicMaterial({ color: '#2a6475', fog: false }))
    frame.position.z = -0.1
    const housing = new Mesh(new BoxGeometry(width, 1.35, 0.3), new MeshBasicMaterial({ color: '#08161b', fog: false }))
    const disc = new CircleGeometry(0.52, 40)
    const halo = new PlaneGeometry(2.3, 2.3)
    const red = new MeshBasicMaterial({ color: RED, fog: false })
    for (let i = 0; i < LAMPS; i++) {
      const lamp = new Mesh(disc, red)
      const light = new Mesh(halo, this.glow)
      lamp.position.set((i - (LAMPS - 1) / 2) * PITCH, 0, 0.17)
      light.position.set(lamp.position.x, 0, 0.19)
      light.renderOrder = 6
      this.lamps.add(lamp, light)
    }
    this.go = new Mesh(new PlaneGeometry(width, 1.35), new MeshBasicMaterial({ map: this.word.texture, fog: false }))
    this.go.position.z = 0.18
    this.group.add(frame, housing, this.lamps, this.go)
    this.group.position.set(0, AT.y + ABOVE, AT.z)
    this.group.visible = false
  }

  forgetText(): void {
    this.word.forget()
  }

  show(start: Start): void {
    this.shown = start
    if (!start) return
    this.group.visible = true
    this.lamps.visible = start === 'lights'
    this.go.visible = start === 'go'
    this.word.draw('go', 1, (c, width, height) => {
      c.fillStyle = GREEN
      c.fillRect(0, 0, width, height)
      c.fillStyle = NIGHT
      c.textAlign = 'center'
      c.textBaseline = 'middle'
      write(c, 'GO', width / 2, height / 2 + 12, 700, 190, width)
    })
  }

  glide(ease: number): void {
    if (!this.group.visible) return
    const to = AT.y + (this.shown ? 0 : ABOVE)
    this.group.position.y += (to - this.group.position.y) * ease
    if (!this.shown && to - this.group.position.y < 0.3) this.group.visible = false
  }

  /** The scene disposes of the meshes with everything else in it. */
  dispose(): void {
    this.word.dispose()
  }
}
