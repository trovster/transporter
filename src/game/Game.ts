import { CubicBezierCurve3, ConeGeometry, Group, Mesh, MeshBasicMaterial, OctahedronGeometry, Raycaster, Scene, Vector2, Vector3, WebGLRenderer } from 'three'
import { FOOT } from '../sim/Car'
import type { Car } from '../sim/Car'
import { JOBS, loadFor, shiftOf, titleLoad } from '../sim/Jobs'
import type { Shift } from '../sim/Jobs'
import { STEP } from '../sim/Load'
import type { Events, Load } from '../sim/Load'
import { KINDS, RIG } from '../sim/Rig'
import type { Lever } from '../sim/Rig'
import { BAYS, Rush } from '../sim/Rush'
import { YardCamera } from './Camera'
import { Input } from './Input'
import { CarModel, PAINTS, TransporterModel } from './Models'
import { Sound, readMuted, saveMuted } from './Sound'
import { isOpen, loadRush, loadStars, rushOpen, saveRush, saveStars } from './Storage'
import { Yard } from './Yard'

/** A job (from 0), or Yard Rush. */
export type Play = number | 'rush'
export type State = 'title' | 'jobs' | 'arriving' | 'loading' | 'unloading' | 'leaving' | 'results'

/** A car as drawn: `t` is how far it has driven from its bay (0) to the foot of the ramps (1), or into the yard to its bay while `arriving`. */
interface View { car: Car; model: CarModel; route: CubicBezierCurve3; arriving: boolean; t: number; x: number; flash: number }

/** Indicators flash three times a second while `flash` counts down. */
const blinking = (view: View) => view.flash > 0 && Math.floor(view.flash * 6) % 2 === 0

const AWAY = 75, OVERSHOOT = 2.5
const ARRIVE = { drive: 3.2, wait: 0.35, reverse: 1.5, ramps: 1.3 }, LEAVE = 3.4
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
const smooth = (t: number) => t * t * (3 - 2 * t)
const ease = (from: number, to: number, step: number) => from + Math.sign(to - from) * Math.min(Math.abs(to - from), step)

export class Game {
  readonly input = new Input()
  readonly view: YardCamera
  state: State = 'title'
  paused = false
  job: number
  /** What the transporter in the yard is carrying. */
  load!: Load
  muted = readMuted()
  /** A short message for the player, and a count that changes with each new one. */
  message = ''
  messages = 0
  /** Yard Rush, while it is being played. */
  rush: Rush | null = null
  /** Stars and whether they beat the old best, once a job is sent. */
  result = { stars: 0, best: false }
  onFrame = () => {}
  private waiting: Load | null = null
  private engine: WebGLRenderer
  private scene = new Scene()
  private yard: Yard
  private truck = new TransporterModel(KINDS.standard)
  private views = new Map<Car, View>()
  private pointer = new Mesh(new ConeGeometry(0.28, 0.5, 4), new MeshBasicMaterial({ color: 0xf7f3e6 }))
  private marker = new Mesh(new ConeGeometry(0.24, 0.55, 4), new MeshBasicMaterial({ color: 0xff3b2f }))
  /** One over each car that gets off here. */
  private drops = new Group()
  private sound?: Sound
  private offset = 0
  private clock = 0
  private time = 0
  private shudder = 0
  private lit = false
  private accumulator = 0
  private last = 0
  private glow = new Set<Lever>()
  private queue: Car[] = []
  private down: { x: number; y: number; id: number } | null = null
  private canvas: HTMLCanvasElement
  private controller = new AbortController()

  constructor(canvas: HTMLCanvasElement, play: Play | null) {
    this.canvas = canvas
    this.engine = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
    this.yard = new Yard(this.scene, this.engine)
    this.view = new YardCamera(canvas)
    this.pointer.rotation.x = this.marker.rotation.x = Math.PI
    const tag = new Mesh(new OctahedronGeometry(0.3), new MeshBasicMaterial({ color: 0x35b864, depthTest: false, transparent: true }))
    tag.renderOrder = 9 // over the top of everything, or the upper deck would hide it
    this.drops.add(...Array.from({ length: Math.max(...JOBS.map(j => j.drop?.off.length ?? 0)) }, () => tag.clone()))
    this.scene.add(this.truck.root, this.pointer, this.marker, this.drops)
    this.job = this.nextJob
    if (play === null) this.title()
    else this.begin(play)

    const { signal } = this.controller
    const resize = () => {
      const width = canvas.clientWidth || 1, height = canvas.clientHeight || 1
      this.engine.setPixelRatio(Math.min(devicePixelRatio, 2))
      this.engine.setSize(width, height, false)
      this.view.resize(width, height)
      this.draw(0)
    }
    const sizer = new ResizeObserver(resize)
    resize(); this.view.home(); sizer.observe(canvas)
    signal.addEventListener('abort', () => sizer.disconnect())
    const pause = () => this.pause(true)
    addEventListener('blur', pause, { signal })
    document.addEventListener('visibilitychange', () => { if (document.hidden) pause() }, { signal })
    // iOS only lets sound start, or start again after an interruption, inside a gesture.
    for (const type of ['pointerup', 'click', 'keydown']) addEventListener(type, () => this.wake(), { signal, capture: true })
    this.listen(signal)
    this.last = performance.now()
    this.engine.setAnimationLoop(() => this.frame())
  }

  /** The first job not finished yet, or the first of all once every job is. */
  get nextJob() { const best = loadStars(); return Math.max(0, JOBS.findIndex((_, i) => !best[i])) }
  get active() { return this.load.active }
  /** The time of day. It moves on during a rush. */
  get shift() { return this.rush ? Math.floor(this.rush.sent / 3) % 4 as Shift : shiftOf(this.job) }
  /** The active car is at the ramps or aboard, so it can be waved on. */
  get canDrive() {
    const view = this.active && this.views.get(this.active)
    return this.state === 'loading' && view?.t === 1 && !view.arriving
  }
  say(message: string) { this.message = message; this.messages++ }

  // Job flow

  /** The title scene: a loaded transporter ready to leave, and the next job's cars waiting. */
  title() {
    this.clear()
    this.state = 'title'; this.view.side = false
    this.job = this.nextJob
    this.yard.setShift(shiftOf(this.job))
    this.load = titleLoad()
    this.fitTruck()
    this.addCars(this.load)
    this.prepare(this.job)
    this.offset = 0
  }
  showJobs() {
    if (this.state !== 'title') this.title()
    this.state = 'jobs'
  }
  /** Beep-beep: every waiting car flashes twice, and the transporter in the yard makes way. */
  start(play: Play = this.nextJob) {
    if (play === 'rush' ? !rushOpen() : !isOpen(play)) return
    if (this.state !== 'title' && this.state !== 'jobs') { this.begin(play); return }
    if (play !== this.job) this.prepare(play)
    this.sound?.fob()
    for (const car of this.waiting!.cars) this.views.get(car)!.flash = 1.2
    this.state = 'leaving'; this.clock = -0.9
  }
  /** Goes straight to a job: the transporter drives in to a yard of waiting cars. */
  begin(play: Play) {
    this.clear()
    this.prepare(play)
    this.arrive()
  }
  private prepare(play: Play) {
    if (this.waiting) this.removeCars(this.waiting)
    this.rush = play === 'rush' ? new Rush() : null
    if (play !== 'rush') this.job = play
    this.waiting = this.rush?.load ?? loadFor(JOBS[this.job])
    this.addCars(this.waiting)
    this.yard.setShift(this.shift)
    this.yard.setLimit(this.waiting.limit)
  }
  private arrive() {
    if (this.load && this.load !== this.waiting) this.removeCars(this.load)
    this.load = this.waiting!; this.waiting = null
    this.fitTruck()
    this.view.wide = this.load.cars.length > 6 || !!this.rush
    if (this.rush?.sent) {
      this.yard.setLimit(this.load.limit)
      if (this.rush.sent % 3 === 0) this.yard.setShift(this.shift)
    }
    this.load.rig.ramps = 1
    this.state = 'arriving'; this.clock = 0; this.offset = -AWAY
    this.input.clear()
  }
  send() {
    if (this.state !== 'loading') return
    const { problem } = this.load
    if (problem) { this.say(problem); this.sound?.refuse(); return }
    const { active, rush } = this
    if (active && !active.deck) {
      if (!this.house(active)) return
      active.reset()
    }
    this.load.active = null
    if (rush) { rush.ship(); this.waiting = rush.load }
    this.state = 'leaving'; this.clock = 0
    this.sound?.horn()
  }
  unload() {
    if (this.state !== 'loading') return
    if (this.rush || this.load.dropping) { this.say('Hold <b>Back</b> to drive a car off'); return }
    if (!this.load.loaded) { this.say('Nothing to unload yet'); return }
    // Last on, first off: the lower deck from the back, then the upper.
    this.queue = this.load.cars.filter(c => c.deck).sort((a, b) => a.deck === b.deck ? a.s - b.s : a.deck === 'lower' ? -1 : 1)
    for (const car of this.load.cars) { car.v = 0; if (!car.deck) car.reset() }
    this.load.active = null
    this.state = 'unloading'
  }
  select(car: Car) {
    const { active } = this
    if (this.state !== 'loading' || active === car) return
    if (active && !active.deck && !this.house(active)) return
    if (!this.load.select(car)) { this.say('Wait until the ramps are clear'); this.sound?.refuse(); return }
    this.views.get(car)!.flash = 0.7
    this.sound?.fob()
  }
  /** In a rush, a car that has been aboard needs a bay to go back to. */
  private house(car: Car) {
    if (!this.rush || car.bay >= 0) return true
    if (!this.rush.house(car)) { this.say('No free bay. Drive it back on board'); this.sound?.refuse(); return false }
    this.views.get(car)!.route = this.route(car, this.load)
    return true
  }
  /** Tab: the next waiting car, or the next car aboard once none are waiting. A drop-off goes through them all. */
  selectNext() {
    const { cars, active, dropping } = this.load, waiting = cars.filter(c => !c.deck), list = waiting.length && !dropping ? waiting : cars
    this.select(list[(list.indexOf(active!) + 1) % list.length])
  }
  pause(on = !this.paused) {
    if (this.state === 'title' || this.state === 'jobs' || this.state === 'results' || this.paused === on) return
    this.paused = on
    this.input.clear()
    this.sound?.setActive(!on)
  }
  mute() {
    this.muted = !this.muted
    saveMuted(this.muted); this.sound?.setMuted(this.muted)
  }
  private wake() {
    try {
      if (!this.sound) { this.sound = new Sound(this.muted); this.sound.setActive(!this.paused) }
      if (this.sound.ctx.state !== 'running') void this.sound.ctx.resume()
    } catch { /* Web Audio is optional. */ }
  }

  // Cars in the yard

  /** A car's colour. The list of cars uses it too. */
  paint(car: Car) { return PAINTS[(car.paint + (this.rush ? 0 : this.job)) % PAINTS.length] }
  private addCars(load: Load) { for (const car of load.cars) this.addCar(car, load) }
  private addCar(car: Car, load: Load, arriving = false) {
    const model = new CarModel(car.type, this.paint(car))
    this.scene.add(model.root)
    this.views.set(car, { car, model, route: this.route(car, load, arriving), arriving, t: car.out ? 1 : 0, x: 0, flash: 0 })
  }
  /** From a car's bay to the foot of the ramps, exactly where the sim holds it. Or from the far end of the yard into its bay. */
  private route(car: Car, load: Load, arriving = false) {
    const bay = this.yard.bays[car.bay], forward = new Vector3(Math.cos(bay.heading), 0, -Math.sin(bay.heading)), at = new Vector3(bay.x, 0, bay.z)
    if (arriving) return new CubicBezierCurve3(new Vector3(-56, 0, -13), new Vector3(bay.x - 14, 0, -13), at.clone().addScaledVector(forward, -7), at)
    const to = new Vector3(load.path(car).at(FOOT)[0] - car.spec.length / 2 + load.rig.kind.x, 0, 0), reach = at.distanceTo(to) * 0.45
    return new CubicBezierCurve3(at, at.clone().addScaledVector(forward, reach), new Vector3(to.x - reach, 0, 0), to)
  }
  /** Brings in the right model for this load. */
  private fitTruck() {
    const { kind } = this.load.rig
    if (this.truck.kind === kind) return
    this.truck.dispose()
    this.truck = new TransporterModel(kind)
    this.scene.add(this.truck.root)
  }
  private removeCars(load: Load) {
    for (const car of load.cars) {
      const view = this.views.get(car)
      view?.model.root.removeFromParent(); view?.model.dispose()
      this.views.delete(car)
    }
  }
  private clear() {
    for (const load of [this.load, this.waiting]) if (load) this.removeCars(load)
    if (this.paused) { this.paused = false; this.sound?.setActive(true) }
    this.waiting = this.rush = null; this.message = ''; this.queue = []; this.glow.clear(); this.shudder = 0
    this.input.clear()
  }

  // Every frame

  private frame() {
    const now = performance.now(), dt = Math.min(0.1, (now - this.last) / 1000)
    this.last = now
    const { input } = this
    input.playing = this.state === 'loading' && !this.paused
    if (input.consume('mute')) this.mute()
    if (input.consume('pause')) this.pause()
    if (!this.paused) {
      if (input.consume('next')) this.selectNext()
      if (input.consume('unload')) this.unload()
      if (input.consume('send')) this.send()
      if (input.consume('side')) this.view.side = !this.view.side
      this.clock += dt; this.time += dt
      this.advance(dt)
    }
    this.draw(this.paused ? 0 : dt)
    this.onFrame()
  }
  private advance(dt: number) {
    const before = this.offset
    let diesel = this.state === 'results' ? -1 : 0, reversing = false
    this.glow.clear()
    for (const view of this.views.values()) {
      view.t = ease(view.t, view.arriving || view.car.out ? 1 : 0, dt * (view.arriving ? 11 : 6.5) / view.route.getLength())
      if (view.arriving && view.t === 1) Object.assign(view, { arriving: false, t: 0, x: 0, route: this.route(view.car, this.waiting ?? this.load) })
      view.flash = Math.max(0, view.flash - dt)
    }
    const lit = [...this.views.values()].some(blinking)
    if (lit && !this.lit) this.sound?.tick()
    this.lit = lit
    if (this.rush && !this.rush.over && (this.rush.sent || this.state === 'loading') && this.hurry(this.rush, dt)) return
    if (this.state === 'loading') {
      this.accumulator += dt
      while (this.accumulator >= STEP) {
        this.accumulator -= STEP
        this.react(this.load.step(STEP, { drive: this.canDrive ? this.input.drive : 0, levers: this.input.levers }))
      }
      diesel = this.glow.size ? 0.35 : 0
    } else if (this.state === 'unloading') this.unloading(dt)
    else if (this.state === 'arriving') {
      const t = this.clock, { drive, wait, reverse, ramps } = ARRIVE, { rig } = this.load
      const back = (t - drive - wait) / reverse, lower = (t - drive - wait - reverse - 0.3) / ramps
      if (t < drive) this.offset = OVERSHOOT - (AWAY + OVERSHOOT) * (1 - t / drive) ** 2
      else this.offset = OVERSHOOT * (1 - smooth(Math.min(1, Math.max(0, back))))
      if (before > 0 && !this.offset) this.sound?.airBrakes()
      reversing = back > 0 && back < 1
      diesel = t < drive ? 0.9 - 0.6 * t / drive : reversing ? 0.3 : 0
      rig.ramps = 1 - smooth(Math.min(1, Math.max(0, lower)))
      if (lower >= 1) {
        rig.ramps = 0
        this.state = 'loading'; this.accumulator = 0
        this.sound?.clang()
      }
    } else if (this.state === 'leaving') {
      const t = Math.max(0, this.clock) / LEAVE
      this.offset = AWAY * t * t
      diesel = 0.4 + 0.6 * t
      if (t >= 1) {
        if (this.waiting) this.arrive()
        else this.finish()
      }
    }
    this.truck.roll(this.offset - before)
    this.truck.lights({ brake: this.state === 'arriving' && !reversing || this.state === 'loading', beacon: this.state === 'arriving' || this.glow.size > 0, head: this.shift === 2 })
    this.hum(diesel, reversing)
  }
  /** Lets the next car into the yard. True once there is no room for it and the rush is over. */
  private hurry(rush: Rush, dt: number) {
    const car = rush.step(dt)
    if (car) {
      this.addCar(car, rush.load, true)
      this.sound?.tick()
      if (rush.full === BAYS) this.say('The yard is full. Get a car on board')
    }
    if (!rush.over) return false
    this.result = { stars: 0, best: rush.shipped > loadRush() }
    saveRush(rush.shipped)
    this.load.active = null
    this.state = 'results'
    this.sound?.horn()
    this.hum(-1, false)
    return true
  }
  private unloading(dt: number) {
    const { rig } = this.load, [car] = this.queue
    const reach = (lever: Lever, to: number, speed: number) => { rig[lever] = ease(rig[lever], to, speed * dt); return rig[lever] === to }
    if (!car) {
      if (!['front', 'rear', 'lower'].concat(rig.kind.joint ? 'extra' : []).map(l => reach(l as Lever, rig.start[l as Lever], 1.4)).every(Boolean)) return
      this.load.unload()
      this.state = 'loading'; this.accumulator = 0
      return
    }
    if (!reach('ramps', 0, 1.2) || !reach('rear', car.deck === 'upper' ? rig.lower + RIG.thick : 3.2, 1.6)) return
    car.v = -5
    car.s += car.v * dt
    if (car.s > FOOT) return
    car.reset()
    this.queue.shift()
  }
  private finish() {
    const { stars } = this.load, was = loadStars()[this.job] ?? 0
    saveStars(this.job, stars)
    this.result = { stars, best: stars > was }
    this.state = 'results'
    this.load.active = null
    this.removeCars(this.load)
    for (let i = 0; i < stars; i++) setTimeout(() => this.sound?.star(i), 350 + i * 380)
  }

  /** Turns what happened in a sim step into sounds, shakes and messages. */
  private react(e: Events) {
    const { sound } = this
    for (const lever of [...e.moved, ...e.strained]) this.glow.add(lever)
    if (e.stopped.length) sound?.clunk()
    if (e.moved.includes('ramps') && this.load.rig.ramps === 0) sound?.clang()
    if (e.strained.length) {
      if (!calm) this.shudder = 0.25
      sound?.strain()
      this.once('Something is in the way')
    }
    if (e.docked) { sound?.clunk(); this.say('Docked. The ramps now lead to the upper deck') }
    if (e.delivered) { sound?.fob(); this.say('Delivered') }
    if (e.locked) { sound?.refuse(); this.once('Levers lock while a car is on the ramps') }
    if (e.nudge > 0.05) sound?.nudge()
    if (e.bump) { sound?.bump(e.bump); if (!calm) this.shudder = 0.3; this.say('Crunch! That left a dent') }
    if (e.refused) {
      const car = this.active!
      sound?.refuse()
      if (e.refused === 'steep') { this.views.get(car)!.flash = 2; this.once(`Too steep for the ${car.spec.name.replace(/^[A-Z](?=[a-z])/, c => c.toLowerCase())}. Flatten the way up`) }
      else this.once(e.refused === 'ramps' ? 'The ramps are folded. Lower them with lever 4' : 'The ramps must be down and lined up with this deck')
    }
  }
  /** Says something that is true for many steps in a row, without restarting the message each time. */
  private once(message: string) { if (this.message !== message) this.say(message) }

  private hum(diesel: number, reversing: boolean) {
    const { active } = this, view = active && this.views.get(active), driving = this.canDrive && (this.input.drive || active!.v)
    const speed = driving ? Math.abs(active!.v) : view && view.t > 0 && view.t < 1 || this.state === 'unloading' ? 2 : 0
    this.sound?.update({
      diesel: this.state === 'title' || this.state === 'jobs' ? -1 : diesel, reversing,
      ram: this.glow.size ? 1 : 0, load: this.load.cars.filter(c => c.deck === 'upper').length / 3, car: speed,
      gap: driving ? this.load.gap(Math.sign(this.input.drive || active!.v)) : null,
    })
  }

  private draw(dt: number) {
    const { load, truck, offset } = this
    this.shudder = Math.max(0, this.shudder - dt)
    const shake = Math.sin(this.time * 90) * this.shudder * 0.06
    const { x } = load.rig.kind
    truck.root.position.set(offset + x, shake, 0)
    truck.update(load.rig, this.glow, dt)
    const night = this.shift === 2
    for (const view of this.views.values()) this.drawCar(view, shake, night, dt)

    const { active } = this, loading = this.state === 'loading', bob = calm ? 0 : Math.sin(this.time * 5) * 0.12
    const top = load.top, over = loading && top[1] > load.limit + 0.0005
    this.marker.visible = over
    this.marker.position.set(top[0] + x, top[1] + 0.45 + bob, 0)
    this.pointer.visible = loading && !!active && !over
    if (active) {
      const { root } = this.views.get(active)!.model
      this.pointer.position.set(root.position.x + active.spec.wheelbase / 2, root.position.y + active.spec.height + 0.7 + bob, root.position.z)
    }
    const off = loading ? load.cars.filter(c => c.drop && c.deck) : []
    this.drops.children.forEach((tag, i) => {
      tag.visible = !!off[i] && off[i] !== active
      if (!tag.visible) return
      const { position } = this.views.get(off[i])!.model.root
      tag.position.set(position.x + off[i].spec.wheelbase / 2, position.y + off[i].spec.height + 0.5 + bob, 0)
      tag.rotation.y = this.time * 1.5
    })
    this.yard.showScale(this.view.side && this.state !== 'title')
    this.view.update(dt, this.state === 'title' || this.state === 'jobs')
    this.engine.render(this.scene, this.view.camera)
  }
  private drawCar(view: View, shake: number, night: boolean, dt: number) {
    const { car, model, route, t } = view, load = this.load.cars.includes(car) ? this.load : this.waiting!
    // Cars that come with the next transporter stay out of sight until it does.
    model.root.visible = load === this.load || !car.deck
    const axle = car.spec.length / 2 - (car.spec.length - car.spec.overhang - car.spec.wheelbase)
    let travelled = 0
    if (t === 1 && !view.arriving) {
      const { rear, angle } = car.pose(load.path(car))
      model.root.position.z = 0; model.root.rotation.y = 0
      model.pose(rear[0] + load.rig.kind.x + (car.deck ? this.offset : 0), rear[1] + (car.deck ? shake : 0), angle)
      travelled = car.s - view.x
      view.x = car.s
    } else {
      const u = smooth(t), at = route.getPoint(u), way = route.getTangent(u)
      model.pose(at.x - way.x * axle, 0, 0)
      model.root.position.z = at.z - way.z * axle
      model.root.rotation.y = Math.atan2(-way.z, way.x)
      const along = u * route.getLength()
      travelled = along - view.x
      view.x = along
    }
    if (Math.abs(travelled) < 1) model.roll(travelled)
    const moving = dt > 0 && Math.abs(travelled) > 1e-4, out = car.out || t > 0 && !view.arriving
    model.dents(car.dents)
    model.lights({
      indicator: blinking(view),
      brake: out && !moving && t === 1 && !car.aboard || moving && this.input.drive === 0 && t === 1 && this.state === 'loading',
      reverse: moving && travelled < 0, head: night || moving,
    })
  }

  // Tapping cars

  private listen(signal: AbortSignal) {
    const { canvas } = this
    canvas.addEventListener('pointerdown', e => { this.down = this.down ? null : { x: e.clientX, y: e.clientY, id: e.pointerId } }, { signal })
    canvas.addEventListener('pointermove', e => {
      // A drag orbits, which also leaves the side view.
      if (this.down?.id === e.pointerId && Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) > 10) { this.down = null; this.view.side = false }
    }, { signal })
    canvas.addEventListener('pointerup', e => {
      const tap = this.down?.id === e.pointerId
      this.down = null
      if (tap && !this.paused) { const car = this.pick(e.offsetX, e.offsetY); if (car) this.select(car) }
    }, { signal })
    canvas.addEventListener('pointercancel', () => { this.down = null }, { signal })
    canvas.addEventListener('contextmenu', e => e.preventDefault(), { signal })
  }
  /** The car under a tap, or failing that the nearest within a fingertip. */
  private pick(x: number, y: number) {
    if (this.state !== 'loading') return null
    const { clientWidth: w, clientHeight: h } = this.canvas, ray = new Raycaster()
    ray.setFromCamera(new Vector2(x / w * 2 - 1, 1 - y / h * 2), this.view.camera)
    const views = [...this.views.values()]
    const hits = views.map(v => ({ car: v.car, d: ray.intersectObject(v.model.root, true)[0]?.distance ?? Infinity })).filter(v => v.d < Infinity).sort((a, b) => a.d - b.d)
    if (hits.length) return hits[0].car
    const near = views.map(v => {
      const [px, py] = this.view.project(v.model.root.localToWorld(new Vector3(v.car.spec.wheelbase / 2, 0.7, 0)))
      return { car: v.car, d: Math.hypot(px - x, py - y) }
    }).sort((a, b) => a.d - b.d)[0]
    return near && near.d < 44 ? near.car : null
  }

  dispose() {
    this.controller.abort(); this.engine.setAnimationLoop(null)
    this.clear(); this.input.dispose(); this.sound?.dispose(); this.view.dispose()
    this.truck.dispose(); this.yard.dispose(); this.engine.dispose()
  }
}
