import { AdditiveBlending, DoubleSide, Group, MathUtils, Mesh, MeshBasicMaterial, type PlaneGeometry, type VideoTexture } from 'three'
import type { VideoFeed } from '../composables/use-video.ts'
import type { PilotPhoto } from './api-types.ts'
import { boardPhoto, DrawnTexture, drawBoard, drawStrip, type News, type Paint, type ScreenSize } from './arena-canvas.ts'
import { FLOOR } from './arena-hall.ts'
import { MAX_SCREENS, type Slot, videoEdges } from './arena-layout.ts'
import { type Frame, PhotoFace } from './arena-photo.ts'
import { BEND, disposeMaterials, HEIGHT, REFLECTED, REFLECTION, type Shapes, WIDTH } from './arena-shapes.ts'
import type { Moment } from './moments.ts'
import { type Board, boardFor, type PilotState } from './race-state.ts'

/** Depth-buffer steps, a little more than a screen is thick where the row stands. */
const LAYER_DEPTH = 1000
/** How long a screen glows for what its pilot did. */
const GLOW_MS = 2600
const NEWS_TONES: Record<Moment['kind'], News['tone']> = { win: 'white', event: 'white', fastest: 'white', finish: 'own', lead: 'own', own: 'own', last: 'own', passed: 'plain' }
/** How far above its place a screen comes from and goes to. */
const FLIGHT = 11

/** Where a point of a 768 by 432 drawing is on the curved screen, just in front of it. */
function onScreen(x: number, y: number): [number, number, number] {
  const angle = (x / 768 - 0.5) * WIDTH / BEND
  return [Math.sin(angle) * BEND, (0.5 - y / 432) * HEIGHT, BEND - Math.cos(angle) * BEND + 0.012]
}

/** One curved screen and its reflection. */
export class Panel {
  readonly group = new Group()
  readonly ghost = new Group()
  readonly slot: Slot = { x: 0, y: 0, z: 0, turn: 0, scale: 1 }
  size: ScreenSize = 'row'
  fresh = true
  /** Flies in when it first gets a place, instead of standing there already. */
  arrives = false
  /** Set while it flies out of the arena. */
  leaving = false
  feed: VideoFeed | null = null
  private readonly board = new DrawnTexture(768, 432)
  private readonly strip = new DrawnTexture(1024, 107)
  private readonly photo: PhotoFace
  private readonly strips: Mesh[] = []
  private lift = 0
  private readonly videoFace: PlaneGeometry
  private readonly boards: Mesh[] = []
  private readonly videos: Mesh<PlaneGeometry, MeshBasicMaterial>[] = []
  private readonly borders: MeshBasicMaterial[] = []
  private readonly dim = new MeshBasicMaterial({ color: '#05161c', transparent: true, opacity: 0.6, depthWrite: false, side: DoubleSide, forceSinglePass: true, fog: false })
  private readonly dimmer: Mesh
  private readonly halo: Mesh<PlaneGeometry, MeshBasicMaterial>
  private glowFrom = -Infinity
  private moment = ''
  private borderColor = ''
  private videoShape = 0

  constructor(readonly id: string, shapes: Shapes, private readonly layer: number) {
    // Screens changing places pass through each other on the same curve. This decides which is in front.
    const inFront = { polygonOffset: true, polygonOffsetUnits: -LAYER_DEPTH * layer }
    Object.assign(this.dim, inFront)
    this.videoFace = shapes.face.clone()
    this.group.visible = this.ghost.visible = false
    for (const ghost of [false, true]) {
      const material = (extra: object = {}): MeshBasicMaterial => new MeshBasicMaterial({
        side: DoubleSide, forceSinglePass: true, fog: false, transparent: ghost, opacity: ghost ? REFLECTION : 1, depthWrite: !ghost, ...inFront, ...extra,
      })
      const border = new Mesh(shapes.border, material())
      border.position.z = -0.05
      const board = new Mesh(shapes.face, material({ map: this.board.texture }))
      const video = new Mesh(this.videoFace, material())
      video.visible = false
      const strip = new Mesh(shapes.strip, material({ map: this.strip.texture, transparent: true }))
      strip.position.z = 0.03
      ;(ghost ? this.ghost : this.group).add(border, board, video, strip)
      this.boards.push(board)
      this.videos.push(video)
      this.strips.push(strip)
      this.borders.push(border.material)
    }
    this.photo = new PhotoFace([this.group, this.ghost], shapes, onScreen, inFront)
    this.dimmer = new Mesh(shapes.face, this.dim)
    this.dimmer.position.z = 0.015
    this.dimmer.visible = false
    this.group.add(this.dimmer)
    this.halo = new Mesh(shapes.halo, new MeshBasicMaterial({ map: shapes.glow, transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false, fog: false }))
    this.halo.position.z = -0.12
    this.halo.visible = false
    this.group.add(this.halo)
    this.ghost.traverse(part => part.layers.set(REFLECTED))
    this.group.traverse(part => part.userData.pilotId = id)
  }

  recolor(color: string): void {
    if (color === this.borderColor) return
    this.borderColor = color
    for (const border of this.borders) border.color.set(color)
  }

  forgetText(): void {
    this.board.forget()
    this.strip.forget()
  }

  show(pilot: PilotState, now: number | null, waiting: string, feed: VideoFeed | null, textureOf: (feed: VideoFeed) => VideoTexture, photo: PilotPhoto | null, moment: Moment | null): void {
    this.feed = feed
    for (const board of this.boards) board.visible = !feed
    for (const strip of this.strips) strip.visible = true
    for (const video of this.videos) video.visible = !!feed
    this.dimmer.visible = !!feed && (pilot.out || !!pilot.crashed)
    this.cheer(pilot, moment)
    const board = boardFor(pilot, now)
    if (feed) {
      this.photo.show(null, null)
      this.frameVideo(feed, textureOf(feed))
    }
    else {
      if (board.kind === 'waiting') board.title = waiting
      // The time is there already, and large.
      if (moment && ['own', 'fastest', 'event'].includes(moment.kind) && (board.kind === 'lap' || board.kind === 'fastest')) board.title = moment.text.replace(/ [\d:.]+$/, '')
      const frame = photo && boardPhoto(pilot, board)
      this.photo.show(photo, frame)
      drawBoard(this.board, pilot, board, this.size, frame)
    }
    drawStrip(this.strip, pilot, this.size, !!feed || this.size !== 'small', this.newsOf(pilot, moment, feed && board.kind))
  }

  private newsOf(pilot: PilotState, moment: Moment | null, landed: Board['kind'] | null): News | null {
    if (pilot.crashed) return { text: 'Crashed out', tone: 'plain' }
    if (moment) return { text: moment.text, tone: NEWS_TONES[moment.kind] }
    // In training the lap that just landed is the news, and a picture leaves only the strip to tell it.
    if (pilot.packMs === undefined || (landed !== 'lap' && landed !== 'fastest')) return null
    return { text: null, tone: landed === 'fastest' ? 'white' : 'own' }
  }

  private cheer(pilot: PilotState, moment: Moment | null): void {
    const bright = !!moment && moment.kind !== 'passed'
    this.recolor(pilot.crashed ? '#2a6475' : bright && NEWS_TONES[moment.kind] === 'white' ? '#ffffff' : pilot.color)
    const key = bright ? `${moment.kind}${moment.atMs}` : ''
    if (key === this.moment) return
    this.moment = key
    if (!bright) return
    this.glowFrom = performance.now()
    this.halo.material.color.set(pilot.color)
  }

  /** Fills the whole screen with one drawing, in place of a pilot's live board. Returns whether it had to be drawn. */
  card(key: string, scale: number, paint: Paint, photo: PilotPhoto | null, frame: Frame | null): boolean {
    this.photo.show(photo, frame)
    this.feed = null
    for (const board of this.boards) board.visible = true
    for (const video of this.videos) video.visible = false
    for (const strip of this.strips) strip.visible = false
    this.glowFrom = -Infinity
    this.dimmer.visible = false
    return this.board.draw(`card|${key}`, scale, paint)
  }

  /** Starts above the arena and flies down to its place. */
  enter(): void {
    Object.assign(this.group.position, { x: this.slot.x, y: this.slot.y + FLIGHT, z: this.slot.z })
    this.group.rotation.y = this.slot.turn
    this.group.scale.setScalar(this.slot.scale)
    this.fresh = this.arrives = false
  }

  /** Is in its place at the next frame, without flying there. */
  cut(): void {
    this.fresh = true
  }

  leave(): void {
    this.leaving = true
    this.slot.y += FLIGHT
  }

  get gone(): boolean {
    return this.leaving && this.slot.y - this.group.position.y < FLIGHT * 0.1
  }

  /** Steps out of the wall, for the pointer or the keyboard. */
  highlight(on: boolean, color: string): void {
    this.recolor(on ? '#ffffff' : color)
    if (on === this.lift > 0) return
    this.lift = on ? 0.1 : 0
    const layer = this.layer + (on ? MAX_SCREENS + 1 : 0)
    this.group.traverse((part) => {
      if (part instanceof Mesh) (part.material as MeshBasicMaterial).polygonOffsetUnits = -LAYER_DEPTH * layer
    })
  }

  private frameVideo(feed: VideoFeed, texture: VideoTexture): void {
    const { videoWidth, videoHeight } = feed.element
    if (!videoWidth || !videoHeight) return
    if (this.videos[0]!.material.map !== texture) {
      for (const video of this.videos) {
        video.material.map = texture
        video.material.needsUpdate = true
      }
      this.videoShape = 0
    }
    const edges = videoEdges(feed.crop, videoWidth, videoHeight, feed.flipX, feed.flipY)
    const shape = edges.left + edges.right * 7 + edges.bottom * 53 + edges.top * 401
    if (shape === this.videoShape) return
    this.videoShape = shape
    const uv = this.videoFace.attributes.uv!
    const columns = uv.count / 2
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, MathUtils.lerp(edges.left, edges.right, (i % columns) / (columns - 1)), i < columns ? edges.top : edges.bottom)
    }
    uv.needsUpdate = true
  }

  glide(ease: number, glows = false): void {
    const glow = glows ? 1 - (performance.now() - this.glowFrom) / GLOW_MS : 0
    this.halo.visible = glow > 0
    this.halo.material.opacity = Math.max(0, glow) * 0.8
    const k = this.fresh ? 1 : ease
    this.fresh = false
    this.group.visible = this.ghost.visible = true
    this.photo.update()
    const { group, ghost, slot } = this
    group.position.x += (slot.x - group.position.x) * k
    group.position.y += (slot.y - group.position.y) * k
    group.position.z += (slot.z + this.lift * 10 - group.position.z) * k
    group.rotation.y += (slot.turn - group.rotation.y) * k
    group.scale.setScalar(group.scale.x + (slot.scale * (1 + this.lift) - group.scale.x) * k)
    ghost.position.set(group.position.x, 2 * FLOOR - group.position.y, group.position.z)
    ghost.rotation.y = group.rotation.y
    ghost.scale.set(group.scale.x, -group.scale.x, group.scale.x)
  }

  dispose(): void {
    this.board.dispose()
    this.strip.dispose()
    this.videoFace.dispose()
    this.photo.dispose()
    disposeMaterials(this.group)
    disposeMaterials(this.ghost)
  }
}
