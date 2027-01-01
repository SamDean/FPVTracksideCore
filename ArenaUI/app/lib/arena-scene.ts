import {
  type BufferGeometry, CircleGeometry, Color, DoubleSide, type Group, Mesh, MeshBasicMaterial, NoToneMapping, type Object3D, PerspectiveCamera, Points, Raycaster, Scene,
  SRGBColorSpace, Vector2, Vector3, VideoTexture, WebGLRenderer,
} from 'three'
import type { VideoFeed } from '../composables/use-video.ts'
import type { PilotPhoto } from './api-types.ts'
import { FloorBars } from './arena-bars.ts'
import { loadArenaFont } from './arena-canvas.ts'
import { Confetti } from './arena-confetti.ts'
import { buildHall, type Mood } from './arena-hall.ts'
import { LapGroup } from './arena-laps.ts'
import { MAX_SCREENS, MAX_TILES, placePanel, tilesPerPilot } from './arena-layout.ts'
import { keepPace, newPace, PACE_LEVELS } from './arena-pace.ts'
import { Panel } from './arena-panel.ts'
import { Podium } from './arena-podium.ts'
import { createShapes, REFLECTED, type Shapes } from './arena-shapes.ts'
import { type Card, type LiveShow, type Pose, POSES, type Show } from './arena-show.ts'
import { StartLights } from './arena-start.ts'
import type { Moment } from './moments.ts'
import { arrangeScreens, type Featured, featuredPilot, holdFeatured, type RaceView } from './race-state.ts'

const BOARDS_EVERY_MS = 50
const HALL_LIT_MS = 3500
/** New screens drawn in one frame, so a wall of forty doesn't stop the arena while it is made. */
const CARDS_PER_FRAME = 3

/** Draws the arena. Knows nothing of Vue or the API: pages hand it a race and its clock, or a show. */
export class ArenaScene {
  private readonly renderer: WebGLRenderer
  private readonly scene = new Scene()
  private readonly camera = new PerspectiveCamera(46, 16 / 9, 0.1, 200)
  private readonly swing: (seconds: number, mood: Mood) => void
  private readonly mood: Mood = { color: new Color(), level: 0 }
  private readonly lights = new StartLights()
  private readonly confetti = new Confetti()
  private readonly pace = newPace()
  private readonly shapes: Shapes
  private readonly mark: Mesh
  private readonly panels = new Map<string, Panel>()
  private readonly groups = new Map<string, LapGroup>()
  private readonly videoTextures = new Map<HTMLVideoElement, VideoTexture>()
  private readonly raycaster = new Raycaster()
  private readonly pointer = new Vector2()
  private readonly look = new Vector2()
  private readonly sway = new Vector2()
  private readonly observer: ResizeObserver
  private readonly bars: FloorBars
  private readonly podium: Podium
  /** Never shown. They keep every kind of shader on the graphics card, where making one takes a tenth of a second. */
  private readonly spares: { panel: Panel, group: LapGroup }
  private readonly departing: { panels: Panel[], groups: LapGroup[] } = { panels: [], groups: [] }
  private readonly at = new Vector3(...POSES.live.from)
  private readonly aim = new Vector3(...POSES.live.to)
  private live: LiveShow | null = null
  private show: Show | null = null
  private view: RaceView | null = null
  private pose: Pose = POSES.live
  private placed = false
  private cardsToDraw = false
  private hovered: string | null = null
  private motion = true
  private fontReady = false
  private names = ''
  private tiles = MAX_TILES
  private layer = 0
  private back = 1
  private seconds = 0
  private lastFrame = 0
  private boardsAt = -Infinity
  /** The moment the hall is lit for, and since when. */
  private celebrated = ''
  private celebratedAt = -Infinity

  constructor(private readonly canvas: HTMLCanvasElement, private readonly videoFor: (channelId: string) => VideoFeed | null, private readonly photoOf: (pilotId: string) => PilotPhoto | null) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
    this.renderer.toneMapping = NoToneMapping
    this.camera.layers.enable(REFLECTED)
    this.sharpen()
    this.swing = buildHall(this.scene)
    this.shapes = createShapes()
    this.bars = new FloorBars(this.shapes)
    this.bars.show([{ label: '', bars: [{ id: '', height: 0, color: '#ffffff' }] }])
    this.bars.show([])
    this.podium = new Podium(this.shapes)
    this.spares = { panel: new Panel('', this.shapes, 0), group: new LapGroup(this.shapes) }
    // Moving pictures have shaders of their own, for live video and for clips.
    for (const look of [{}, { vertexColors: true, transparent: true, depthWrite: false }]) {
      const moving = new VideoTexture(document.createElement('video'))
      moving.colorSpace = SRGBColorSpace
      const face = new Mesh(this.shapes.photo, new MeshBasicMaterial({ map: moving, side: DoubleSide, forceSinglePass: true, fog: false, ...look }))
      face.visible = false
      this.scene.add(face)
    }
    this.scene.add(this.spares.panel.group, this.spares.panel.ghost, this.spares.group.group)
    this.scene.add(this.bars.group, this.podium.group, this.lights.group, this.confetti.points)
    this.mark = new Mesh(new CircleGeometry(0.12, 4), new MeshBasicMaterial({ color: '#05161c', fog: false }))
    this.scene.add(this.mark)
    this.warmUp()

    this.observer = new ResizeObserver(() => this.resize())
    this.observer.observe(canvas.parentElement!)
    this.resize()
    window.addEventListener('pointermove', this.onLook)
    canvas.addEventListener('pointermove', this.onHover)
    canvas.addEventListener('click', this.onClick)
    document.addEventListener('visibilitychange', this.onVisibility)
    this.onVisibility()
  }

  /** Live and Replay. */
  setLive(live: LiveShow): void {
    const arriving = !!this.show
    const changed = live.view?.raceId !== this.view?.raceId || arriving
    this.live = live
    if (changed) this.places = []
    if (arriving) {
      this.show = null
      this.podium.show([])
      this.bars.show([])
    }
    if (live.floor && this.fontReady) this.bars.show(live.floor)
    this.pose = POSES.live
    this.view = live.view
    const ids = new Set(live.view?.pilots.map(pilot => pilot.id))
    if (live.card) ids.add(live.card.id)
    this.lights.show(live.start ?? null)
    // A new race is simply there. Coming from another page, pilots already on a screen glide to their place.
    this.keepPanels(arriving || !changed ? ids : new Set(), !arriving)
    this.keepGroups(!live.floor && (arriving || !changed) ? ids : new Set(), !arriving)
    if (live.card) this.panelFor(live.card.id).panel.highlight(false, live.card.color)
    for (const pilot of live.view?.pilots ?? []) {
      const { panel, isNew } = this.panelFor(pilot.id)
      if (isNew) panel.arrives = arriving && this.motion
      panel.highlight(false, pilot.color)
      if (!live.floor) this.groupFor(pilot.id, arriving).recolor(pilot.color)
    }
    this.tiles = live.view ? tilesPerPilot(live.view) : MAX_TILES
    this.boardsAt = -Infinity
    this.useFont((live.card?.key ?? '') + (live.text ?? '') + (live.view?.pilots.map(pilot => pilot.name).join('') ?? ''))
  }

  /** Every other page. */
  setShow(show: Show): void {
    this.live = null
    this.show = show
    this.lights.show(null)
    this.celebratedAt = -Infinity
    this.pose = show.pose
    this.view = show.laps
    this.keepPanels(new Set(show.cards.map(card => card.id)), false)
    this.keepGroups(new Set(show.laps?.pilots.map(pilot => pilot.id)), false)
    for (const pilot of show.laps?.pilots ?? []) {
      const group = this.groupFor(pilot.id, true)
      group.rises = true
      group.recolor(pilot.color)
    }
    for (const card of show.cards) {
      const panel = this.panels.get(card.id)
      if (!panel) continue
      Object.assign(panel.slot, card.slot)
      panel.highlight(this.stands(card), card.color)
    }
    this.tiles = show.laps ? tilesPerPilot(show.laps) : MAX_TILES
    this.cardsToDraw = true
    this.useFont(show.text)
    if (this.fontReady) this.showFloor(show)
  }

  setMotion(on: boolean): void {
    this.motion = on
  }

  dispose(): void {
    this.renderer.setAnimationLoop(null)
    this.observer.disconnect()
    window.removeEventListener('pointermove', this.onLook)
    this.canvas.removeEventListener('pointermove', this.onHover)
    this.canvas.removeEventListener('click', this.onClick)
    document.removeEventListener('visibilitychange', this.onVisibility)
    this.keepPanels(new Set(), true)
    this.keepGroups(new Set(), true)
    for (const panel of this.departing.panels) panel.dispose()
    for (const group of this.departing.groups) group.dispose()
    this.spares.panel.dispose()
    this.spares.group.dispose()
    this.bars.dispose()
    this.podium.dispose()
    this.lights.dispose()
    for (const texture of this.videoTextures.values()) texture.dispose()
    this.scene.traverse((part) => {
      if (!(part instanceof Mesh || part instanceof Points)) return
      const material = part.material as MeshBasicMaterial
      material.map?.dispose()
      material.dispose()
      ;(part.geometry as BufferGeometry).dispose()
    })
    for (const shape of Object.values(this.shapes)) shape.dispose()
    this.renderer.dispose()
    this.renderer.forceContextLoss()
  }

  /** Draws one of everything into a single pixel, so that no shader is made in the middle of a movement. */
  private warmUp(): void {
    const hidden: Object3D[] = []
    const culled: Object3D[] = []
    this.scene.traverse((part) => {
      if (!part.visible) hidden.push(part)
      if (part.frustumCulled) culled.push(part)
      part.visible = true
      part.frustumCulled = false
    })
    this.renderer.setViewport(0, 0, 1, 1)
    this.renderer.render(this.scene, this.camera)
    for (const part of hidden) part.visible = false
    for (const part of culled) part.frustumCulled = true
  }

  private panelFor(id: string): { panel: Panel, isNew: boolean } {
    const known = this.panels.get(id)
    if (known) return { panel: known, isNew: false }
    const panel = new Panel(id, this.shapes, this.layer++ % (MAX_SCREENS + 1))
    this.panels.set(id, panel)
    this.scene.add(panel.group, panel.ghost)
    return { panel, isNew: true }
  }

  private groupFor(id: string, rises: boolean): LapGroup {
    let group = this.groups.get(id)
    if (!group) {
      group = new LapGroup(this.shapes)
      group.rises = rises
      this.groups.set(id, group)
      this.scene.add(group.group)
    }
    return group
  }

  private keepPanels(ids: Set<string>, atOnce: boolean): void {
    for (const [id, panel] of this.panels) {
      if (ids.has(id)) continue
      this.panels.delete(id)
      if (atOnce || !this.motion || !panel.group.visible) this.dropPanel(panel)
      else {
        panel.leave()
        this.departing.panels.push(panel)
      }
    }
  }

  private keepGroups(ids: Set<string>, atOnce: boolean): void {
    for (const [id, group] of this.groups) {
      if (ids.has(id)) continue
      this.groups.delete(id)
      if (atOnce || !this.motion || !group.group.visible) this.dropGroup(group)
      else this.departing.groups.push(group)
    }
  }

  private dropPanel(panel: Panel): void {
    this.scene.remove(panel.group, panel.ghost)
    panel.dispose()
  }

  private dropGroup(group: LapGroup): void {
    this.scene.remove(group.group)
    group.dispose()
  }

  private useFont(text: string): void {
    const names = [...new Set(text)].sort().join('')
    if (names === this.names && this.fontReady) return
    this.names = names
    loadArenaFont(names)
      .catch((error: unknown) => console.warn('The arena font could not load', error))
      .finally(() => {
        if (names !== this.names) return
        this.fontReady = true
        for (const panel of this.panels.values()) panel.forgetText()
        for (const group of this.groups.values()) group.forgetText()
        this.bars.forgetText()
        this.podium.forgetText()
        this.lights.forgetText()
        this.boardsAt = -Infinity
        this.cardsToDraw = true
        if (this.show) this.showFloor(this.show)
        else if (this.live?.floor) this.bars.show(this.live.floor)
      })
  }

  private showFloor(show: Show): void {
    this.bars.show(show.floor)
    this.podium.show(show.podium)
  }

  private drawCards(cards: Card[]): void {
    let drawn = 0
    this.cardsToDraw = false
    for (const card of cards) {
      if (drawn >= CARDS_PER_FRAME) {
        this.cardsToDraw = true
        return
      }
      const { panel, isNew } = this.panelFor(card.id)
      if (isNew) {
        Object.assign(panel.slot, card.slot)
        panel.highlight(this.stands(card), card.color)
        if (this.motion) panel.enter()
      }
      if (panel.card(card.key, card.detail, card.paint, card.photo ? this.photoOf(card.id) : null, card.photo ?? null)) drawn++
    }
  }

  private resize(): void {
    const { clientWidth, clientHeight } = this.canvas.parentElement!
    if (!clientWidth || !clientHeight) return
    this.renderer.setSize(clientWidth, clientHeight, false)
    this.camera.aspect = clientWidth / clientHeight
    this.camera.updateProjectionMatrix()
    this.back = Math.max(1, 1.55 / this.camera.aspect)
    // Changing the size clears the picture, and the next frame is too late to hide it.
    if (this.placed) this.renderer.render(this.scene, this.camera)
  }

  private readonly onVisibility = (): void => {
    this.lastFrame = performance.now()
    this.renderer.setAnimationLoop(document.hidden ? null : this.frame)
  }

  private readonly onLook = (event: PointerEvent): void => {
    this.look.set(event.clientX / window.innerWidth * 2 - 1, event.clientY / window.innerHeight * 2 - 1)
  }

  private readonly onHover = (event: PointerEvent): void => {
    const id = this.pilotAt(event)
    this.canvas.style.cursor = id ? 'pointer' : ''
    if (id === this.hovered) return
    this.hovered = id
    for (const card of this.show?.cards ?? []) this.panels.get(card.id)?.highlight(this.stands(card), card.color)
  }

  private readonly onClick = (event: MouseEvent): void => {
    const id = this.pilotAt(event)
    if (id) (this.live ?? this.show)?.onPick(id)
  }

  private pilotAt(event: MouseEvent): string | null {
    const box = this.canvas.getBoundingClientRect()
    this.pointer.set((event.clientX - box.left) / box.width * 2 - 1, 1 - (event.clientY - box.top) / box.height * 2)
    this.raycaster.setFromCamera(this.pointer, this.camera)
    const screens = this.raycaster.intersectObjects(this.onScreens(), true)[0]?.object.userData.pilotId as string | undefined
    if (screens || (this.live && !this.live.floor)) return screens ?? null
    const bar = this.raycaster.intersectObjects(this.bars.group.children.filter(child => child.visible), true).find(hit => hit.object.visible && hit.object.parent?.userData.pick)
    return (bar?.object.parent?.userData.pick as string | undefined) ?? null
  }

  /** Whether a screen comes forward, for the keyboard or the pointer. */
  private stands(card: Card): boolean {
    return card.id === this.show?.highlight || (card.id === this.hovered && card.picks !== false)
  }

  private onScreens(): Group[] {
    return [...this.panels.values()].filter(panel => panel.group.visible).map(panel => panel.group)
  }

  private readonly textureOf = (feed: VideoFeed): VideoTexture => {
    let texture = this.videoTextures.get(feed.element)
    if (!texture) {
      texture = new VideoTexture(feed.element)
      texture.colorSpace = SRGBColorSpace
      this.videoTextures.set(feed.element, texture)
    }
    return texture
  }

  private featured: Featured = { id: null, since: -Infinity }
  /** Whose screen is where, the big one first. */
  private places: string[] = []
  private pinned: string | null = null

  /** Text, and who is on which screen. Times show tenths, so this needn't run every frame. */
  private updateScreens({ pinned, waiting, card, moments = [] }: LiveShow, view: RaceView, now: number | null): void {
    let featured = featuredPilot(view, now, pinned)
    const training = view.pilots[0]?.packMs !== undefined
    if (training) {
      this.featured = featured === pinned ? { id: pinned, since: performance.now() } : holdFeatured(featured, this.featured, view, performance.now())
      featured = this.featured.id
    }
    const big = card?.id ?? featured
    const before = this.places[0]
    this.places = arrangeScreens(this.places, [...card ? [card.id] : [], ...view.pilots.map(({ id }) => id)], big)
    // The picture changes at once instead of flying across the others. Only someone's own click lets it fly.
    if (before && before !== big && (training || pinned === this.pinned)) {
      const swapped = this.panels.has(before) && !card
      for (const [id, panel] of this.panels) if (!swapped || id === before || id === big) panel.cut()
    }
    this.pinned = pinned
    if (card) {
      const panel = this.panels.get(card.id)!
      placePanel(panel.slot, 0, this.places.length)
      panel.card(card.key, card.detail, card.paint, null, null)
    }
    for (const pilot of view.pilots) {
      const panel = this.panels.get(pilot.id)!
      const moment = moments.find(({ pilotId }) => pilotId === pilot.id) ?? null
      placePanel(panel.slot, this.places.indexOf(pilot.id), this.places.length)
      if (panel.arrives) panel.enter()
      panel.size = pilot.id === big ? 'big' : panel.slot.scale < 0.9 ? 'small' : 'row'
      panel.show(pilot, now, waiting, this.videoFor(pilot.channel.id), this.textureOf, this.photoOf(pilot.id), moment)
      const group = this.groups.get(pilot.id)
      if (!group) continue
      group.show(pilot)
      if (group.cheered !== (moment?.lap ?? null)) {
        group.cheered = moment?.lap ?? null
        group.cheer = 1
      }
    }
    this.celebrate(moments[0], view)
    for (const [element, texture] of this.videoTextures) {
      if (element.srcObject) continue
      texture.dispose()
      this.videoTextures.delete(element)
    }
  }

  /** Lights the hall in the pilot's colour, and throws confetti for a winner. */
  private celebrate(moment: Moment | undefined, view: RaceView): void {
    const key = moment && moment.kind !== 'passed' ? `${view.raceId}${moment.kind}${moment.pilotId}${moment.atMs}` : ''
    if (key === this.celebrated) return
    this.celebrated = key
    if (!moment || !key) return
    const color = view.pilots.find(({ id }) => id === moment.pilotId)!.color
    this.mood.color.set(color)
    this.celebratedAt = performance.now()
    if (moment.kind === 'win' && this.motion) this.confetti.burst(color)
  }

  private moodNow(): Mood {
    const { mood } = this
    const start = this.live?.start
    if (start) mood.color.set(start === 'go' ? '#2fe07c' : '#ff2d37')
    mood.level = !this.motion ? 0 : start ? 0.9 : Math.max(0, 1 - (performance.now() - this.celebratedAt) / HALL_LIT_MS) * 0.9
    return mood
  }

  private sharpen(): void {
    const { sharpness, reflections } = PACE_LEVELS[this.pace.level]!
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5) * sharpness)
    if (reflections) this.camera.layers.enable(REFLECTED)
    else this.camera.layers.disable(REFLECTED)
  }

  private readonly frame = (time: number): void => {
    if (this.placed && keepPace(this.pace, time - this.lastFrame)) this.sharpen()
    const delta = Math.min(0.1, Math.max(0, (time - this.lastFrame) / 1000))
    this.lastFrame = time
    if (this.motion) this.seconds += delta
    this.swing(this.seconds, this.moodNow())
    this.confetti.fall(delta, this.motion)

    const ease = this.motion ? 1 - Math.exp(-4 * delta) : 1
    const { live, show, view } = this
    let marked = false
    if (this.fontReady) {
      const now = live ? live.clock() : Infinity
      if (live && view && time - this.boardsAt >= BOARDS_EVERY_MS) {
        this.boardsAt = time
        this.updateScreens(live, view, now)
      }
      if (show && this.cardsToDraw) this.drawCards(show.cards)
      for (const panel of this.panels.values()) panel.glide(ease, this.motion)
      this.lights.glide(ease)
      for (let i = 0; view && i < view.pilots.length; i++) {
        const pilot = view.pilots[i]!
        const group = this.groups.get(pilot.id)
        if (!group) continue
        if (show) group.show(pilot)
        group.cheer = this.motion ? group.cheer - delta / 1.6 : 0
        if (group.glide(pilot, i, view.pilots.length, this.tiles, now, ease, this.mark)) marked = true
      }
      this.bars.glide(ease)
      this.podium.glide(ease, !this.motion)
      this.clearDeparted(ease)
    }
    this.mark.visible = marked
    this.moveCamera(delta)
    this.renderer.render(this.scene, this.camera)
    this.placed = true
  }

  private clearDeparted(ease: number): void {
    const { panels, groups } = this.departing
    for (let i = panels.length - 1; i >= 0; i--) {
      panels[i]!.glide(ease)
      if (panels[i]!.gone || !this.motion) this.dropPanel(panels.splice(i, 1)[0]!)
    }
    for (let i = groups.length - 1; i >= 0; i--) {
      if (groups[i]!.sink(ease * 1.6) || !this.motion) this.dropGroup(groups.splice(i, 1)[0]!)
    }
  }

  private moveCamera(delta: number): void {
    const { from, to } = this.pose
    const travel = this.motion && this.placed ? 1 - Math.exp(-2.6 * delta) : 1
    this.at.x += (from[0] - this.at.x) * travel
    this.at.y += (from[1] - this.at.y) * travel
    this.at.z += (from[2] * this.back - this.at.z) * travel
    this.aim.x += (to[0] - this.aim.x) * travel
    this.aim.y += (to[1] - this.aim.y) * travel
    this.aim.z += (to[2] - this.aim.z) * travel

    const settle = this.motion ? 1 - Math.exp(-2.5 * delta) : 1
    this.sway.x += ((this.motion ? this.look.x * 1.5 : 0) - this.sway.x) * settle
    this.sway.y += ((this.motion ? -this.look.y * 0.7 : 0) - this.sway.y) * settle
    this.camera.position.set(this.at.x + this.sway.x, this.at.y + this.sway.y, this.at.z)
    this.camera.lookAt(this.aim)
  }
}
