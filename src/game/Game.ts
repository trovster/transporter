import { CubicBezierCurve3, ConeGeometry, Mesh, MeshBasicMaterial, Raycaster, Scene, Vector2, Vector3, WebGLRenderer } from 'three'
import { FOOT } from '../sim/Car'
import type { Car } from '../sim/Car'
import { JOBS, shiftOf } from '../sim/Jobs'
import { Load, STEP } from '../sim/Load'
import type { Events } from '../sim/Load'
import { RIG, START } from '../sim/Rig'
import type { Lever } from '../sim/Rig'
import type { CarType } from '../sim/Shapes'
import { YardCamera } from './Camera'
import { Input } from './Input'
import { CarModel, PAINTS, TransporterModel } from './Models'
import { Sound, readMuted, saveMuted } from './Sound'
import { isOpen, loadStars, saveStars } from './Storage'
import { Yard } from './Yard'

export type State = 'title' | 'jobs' | 'arriving' | 'loading' | 'unloading' | 'leaving' | 'results'

/** A car as drawn: `t` is how far it has driven from its bay (0) to the foot of the ramps (1). */
interface View { car: Car; model: CarModel; route: CubicBezierCurve3; t: number; x: number; flash: number }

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
  /** Stars and whether they beat the old best, once a job is sent. */
  result = { stars: 0, best: false }
  onFrame = () => {}
  private waiting: Load | null = null
  private engine: WebGLRenderer
  private scene = new Scene()
  private yard: Yard
  private truck = new TransporterModel()
  private views = new Map<Car, View>()
  private pointer = new Mesh(new ConeGeometry(0.28, 0.5, 4), new MeshBasicMaterial({ color: 0xf7f3e6 }))
  private marker = new Mesh(new ConeGeometry(0.24, 0.55, 4), new MeshBasicMaterial({ color: 0xff3b2f }))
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

  constructor(canvas: HTMLCanvasElement, job: number | null) {
    this.canvas = canvas
    this.engine = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
    this.yard = new Yard(this.scene, this.engine)
    this.view = new YardCamera(canvas)
    this.pointer.rotation.x = this.marker.rotation.x = Math.PI
    this.scene.add(this.truck.root, this.pointer, this.marker)
    this.job = job ?? this.nextJob
    if (job === null) this.title()
    else this.begin(job)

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
  get nextJob() { return loadStars().length % JOBS.length }
  get active() { return this.load.active }
  /** The active car is at the ramps or aboard, so it can be waved on. */
  get canDrive() { return this.state === 'loading' && !!this.active && this.views.get(this.active)!.t === 1 }
  say(message: string) { this.message = message; this.messages++ }

  // Job flow

  /** The title scene: a loaded transporter ready to leave, and the next job's cars waiting. */
  title() {
    this.clear()
    this.state = 'title'; this.view.side = false
    this.job = this.nextJob
    this.yard.setShift(shiftOf(this.job))
    this.load = new Load(['sports', 'hatch', 'suv', 'pickup', 'city', 'saloon'] satisfies CarType[], 4.6)
    this.load.rig.set({ front: 3.05, rear: 2.55, lower: 0.5, ramps: 1 })
    const ends = { upper: RIG.length, lower: RIG.length }
    this.load.cars.forEach((car, i) => {
      const deck = i < 3 ? 'upper' : 'lower'
      if (ends[deck] - car.spec.length < 0) return
      Object.assign(car, { deck, out: true, s: ends[deck] })
      ends[deck] -= car.spec.length + 0.12
    })
    this.addCars(this.load)
    this.prepare(this.job)
    this.offset = 0
  }
  showJobs() {
    if (this.state !== 'title') this.title()
    this.state = 'jobs'
  }
  /** Beep-beep: every waiting car flashes twice, and the transporter in the yard makes way. */
  start(job = this.nextJob) {
    if (!isOpen(job)) return
    if (this.state !== 'title' && this.state !== 'jobs') { this.begin(job); return }
    if (job !== this.job) this.prepare(job)
    this.job = job
    this.sound?.fob()
    for (const car of this.waiting!.cars) this.views.get(car)!.flash = 1.2
    this.state = 'leaving'; this.clock = -0.9
  }
  /** Goes straight to a job: the transporter drives in to a yard of waiting cars. */
  begin(job: number) {
    this.clear()
    this.job = job
    this.prepare(job)
    this.arrive()
  }
  private prepare(job: number) {
    if (this.waiting) this.removeCars(this.waiting)
    this.waiting = new Load(JOBS[job].cars, JOBS[job].limit)
    this.addCars(this.waiting, job)
    this.yard.setShift(shiftOf(job))
    this.yard.setLimit(JOBS[job].limit)
  }
  private arrive() {
    if (this.load && this.load !== this.waiting) this.removeCars(this.load)
    this.load = this.waiting!; this.waiting = null
    this.load.rig.ramps = 1
    this.state = 'arriving'; this.clock = 0; this.offset = -AWAY
    this.input.clear()
  }
  send() {
    if (this.state !== 'loading') return
    const { problem } = this.load
    if (problem) { this.say(problem); this.sound?.refuse(); return }
    this.state = 'leaving'; this.clock = 0
    this.sound?.horn()
  }
  unload() {
    if (this.state !== 'loading') return
    if (!this.load.loaded) { this.say('Nothing to unload yet'); return }
    // Last on, first off: the lower deck from the back, then the upper.
    this.queue = this.load.cars.filter(c => c.deck).sort((a, b) => a.deck === b.deck ? a.s - b.s : a.deck === 'lower' ? -1 : 1)
    for (const car of this.load.cars) { car.v = 0; if (!car.deck) car.reset() }
    this.load.active = null
    this.state = 'unloading'
  }
  select(car: Car) {
    if (this.state !== 'loading' || this.load.active === car) return
    if (!this.load.select(car)) { this.say('Wait until the ramps are clear'); this.sound?.refuse(); return }
    this.views.get(car)!.flash = 0.7
    this.sound?.fob()
  }
  /** Tab: the next waiting car, or the next car aboard once none are waiting. */
  selectNext() {
    const { cars, active } = this.load, waiting = cars.filter(c => !c.deck), list = waiting.length ? waiting : cars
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

  private addCars(load: Load, job = this.job) {
    load.cars.forEach((car, i) => {
      const model = new CarModel(car.type, PAINTS[(i + job) % PAINTS.length]), bay = this.yard.bays[i]
      const { length } = car.spec, forward = new Vector3(Math.cos(bay.heading), 0, -Math.sin(bay.heading))
      // Ends exactly where the sim holds a car at the foot of the ramps.
      const from = new Vector3(bay.x, 0, bay.z), to = new Vector3(load.path(car).at(FOOT)[0] - length / 2, 0, 0), reach = from.distanceTo(to) * 0.45
      const route = new CubicBezierCurve3(from, from.clone().addScaledVector(forward, reach), new Vector3(to.x - reach, 0, 0), to)
      this.scene.add(model.root)
      this.views.set(car, { car, model, route, t: car.out ? 1 : 0, x: 0, flash: 0 })
    })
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
    this.waiting = null; this.message = ''; this.queue = []; this.glow.clear(); this.shudder = 0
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
      view.t = ease(view.t, view.car.out ? 1 : 0, dt * 6.5 / view.route.getLength())
      view.flash = Math.max(0, view.flash - dt)
    }
    const lit = [...this.views.values()].some(blinking)
    if (lit && !this.lit) this.sound?.tick()
    this.lit = lit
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
        rig.ramps = START.ramps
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
    this.truck.lights({ brake: this.state === 'arriving' && !reversing || this.state === 'loading', beacon: this.state === 'arriving' || this.glow.size > 0, head: shiftOf(this.job) === 2 })
    this.hum(diesel, reversing)
  }
  private unloading(dt: number) {
    const { rig } = this.load, [car] = this.queue
    const reach = (lever: Lever, to: number, speed: number) => { rig[lever] = ease(rig[lever], to, speed * dt); return rig[lever] === to }
    if (!car) {
      if (!['front', 'rear', 'lower'].map(l => reach(l as Lever, START[l as Lever], 1.4)).every(Boolean)) return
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
    truck.root.position.set(offset, shake, 0)
    truck.update(load.rig, this.glow, dt)
    const night = shiftOf(this.job) === 2
    for (const view of this.views.values()) this.drawCar(view, shake, night, dt)

    const { active } = this, loading = this.state === 'loading', bob = calm ? 0 : Math.sin(this.time * 5) * 0.12
    const top = load.top, over = loading && top[1] > load.limit + 0.0005
    this.marker.visible = over
    this.marker.position.set(top[0], top[1] + 0.45 + bob, 0)
    this.pointer.visible = loading && !!active && !over
    if (active) {
      const { root } = this.views.get(active)!.model
      this.pointer.position.set(root.position.x + active.spec.wheelbase / 2, root.position.y + active.spec.height + 0.7 + bob, root.position.z)
    }
    this.yard.showScale(this.view.side && this.state !== 'title')
    this.view.update(dt, this.state === 'title' || this.state === 'jobs')
    this.engine.render(this.scene, this.view.camera)
  }
  private drawCar(view: View, shake: number, night: boolean, dt: number) {
    const { car, model, route, t } = view, load = this.load.cars.includes(car) ? this.load : this.waiting!
    const axle = car.spec.length / 2 - (car.spec.length - car.spec.overhang - car.spec.wheelbase)
    let travelled = 0
    if (t === 1) {
      const { rear, angle } = car.pose(load.path(car))
      model.root.position.z = 0; model.root.rotation.y = 0
      model.pose(rear[0] + this.offset, rear[1] + (car.deck ? shake : 0), angle)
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
    const moving = dt > 0 && Math.abs(travelled) > 1e-4, out = car.out || t > 0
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
