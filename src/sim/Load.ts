import { BUMP, Car, FOOT } from './Car'
import type { Deck } from './Car'
import { LEVERS, RIG, Rig, START } from './Rig'
import type { Lever, Path } from './Rig'
import { overlaps } from './Shapes'
import type { CarType, Poly, Vec } from './Shapes'

export const STEP = 1 / 60
/** The parking sensor starts here, in metres. */
export const SENSOR = 1.5

export interface Controls {
  /** 1 Come on, -1 Back. */
  drive: number
  levers: Partial<Record<Lever, number>>
}
export type Refusal = 'steep' | 'ramps' | 'edge'
/** What happened in the last step, for sounds, prompts and the shudder. */
export interface Events {
  /** Contact speed, m/s: over BUMP it leaves a dent. */
  bump: number
  nudge: number
  moved: Lever[]
  /** At the end of its range. */
  stopped: Lever[]
  /** Pressing on something, so it can't move. */
  strained: Lever[]
  /** Levers do nothing while a car is on the ramps. */
  locked: boolean
  docked: boolean
  refused: Refusal | null
}
const quiet = (): Events => ({ bump: 0, nudge: 0, moved: [], stopped: [], strained: [], locked: false, docked: false, refused: null })

/** One job: a transporter, its cars and a height limit. */
export class Load {
  readonly rig = new Rig()
  readonly cars: Car[]
  readonly limit: number
  active: Car | null = null
  bumps = 0
  unloads = 0
  events = quiet()

  constructor(cars: readonly CarType[], limit: number) {
    this.cars = cars.map(type => new Car(type))
    this.limit = limit
  }

  get rampsBusy() { return this.cars.some(c => c.onRamps) }
  /** The path a car is on, or would take from the foot of the ramps. */
  path(car: Car): Path { return this.deckFor(car) === 'upper' ? this.rig.upperPath : this.rig.lowerPath }
  private deckFor(car: Car): Deck { return car.deck ?? (this.rig.docked ? 'upper' : 'lower') }
  shapes(car: Car, s = car.s) { return car.shapes(this.path(car), s) }

  /** Calls a waiting car to the foot of the ramps, or picks one that is already aboard. */
  select(car: Car) {
    if (car === this.active) return true
    if (this.rampsBusy) return false
    if (this.active && !this.active.deck) this.active.reset()
    this.active = car
    car.out = true
    return true
  }

  get loaded() { return this.cars.some(c => c.deck) }
  /** Sends every car back to its bay and starts again, for a star. */
  unload() {
    for (const car of this.cars) car.reset()
    this.active = null
    this.rig.set(START)
    this.unloads++
  }

  step(dt: number, { drive, levers }: Controls) {
    const e = this.events = quiet()
    for (const lever of LEVERS) this.lever(lever, levers[lever] ?? 0, dt)
    for (const car of this.cars) if (car.out) this.drive(car, car === this.active ? drive : 0, dt)
    return e
  }

  private lever(lever: Lever, dir: number, dt: number) {
    if (!dir) return
    if (this.rampsBusy) { this.events.locked = true; return }
    const { rig } = this, was = rig[lever], docked = rig.docked
    if (!rig.move(lever, dir, dt)) {
      this.events[lever === 'lower' && dir > 0 && docked ? 'strained' : 'stopped'].push(lever)
      return
    }
    if (this.pressed()) {
      rig[lever] = was
      this.events.strained.push(lever)
      return
    }
    this.events.moved.push(lever)
    this.events.docked = rig.docked && !docked
  }
  /** A deck is pressing into a car, or the hinge is pressing two cars together. */
  private pressed() {
    const loaded = this.cars.filter(c => c.deck), deck = this.rig.upperDeck
    const shapes = loaded.map(c => this.shapes(c))
    return loaded.some((car, i) =>
      car.deck === 'lower' && shapes[i].some(p => overlaps(p, deck)) ||
      loaded.some((_, j) => j > i && hits(shapes[i], shapes[j])))
  }

  /** Would the car touch something at `s`? */
  private touches(car: Car, s: number) {
    if (s > RIG.length) return true
    const shapes = this.shapes(car, s)
    return this.deckFor(car) === 'lower' && shapes.some(p => overlaps(p, this.rig.upperDeck)) ||
      this.cars.some(other => other !== car && other.out && hits(shapes, this.shapes(other)))
  }
  private refuse(car: Car, next: number): Refusal | null {
    const { rig } = this
    if (car.s <= -RIG.ramp && next > -RIG.ramp) {
      if (rig.ramps > 0) return 'ramps'
      // Checks the whole climb here, not slope by slope: the levers lock once a car is on the ramps, so it could only back off again.
      if (this.path(car).steepest > car.spec.slope) return 'steep'
    }
    // Backing off a deck needs the ramps down and leading to that deck.
    if (car.aboard && next < car.spec.length && (rig.ramps > 0 || rig.docked !== (car.deck === 'upper'))) return 'edge'
    return null
  }
  private drive(car: Car, drive: number, dt: number) {
    car.accelerate(drive, dt)
    if (!car.v) return
    const next = Math.max(FOOT, car.s + car.v * dt)
    const refusal = this.refuse(car, next)
    if (refusal) { this.events.refused = refusal; car.v = 0; return }
    if (this.touches(car, next)) {
      let clear = car.s, hit = next
      for (let i = 0; i < 8; i++) {
        const mid = (clear + hit) / 2
        if (this.touches(car, mid)) hit = mid
        else clear = mid
      }
      const speed = Math.abs(car.v)
      car.s = clear
      car.v = 0
      if (speed > BUMP) { this.events.bump = speed; this.bumps++; car.dents++ }
      else this.events.nudge = speed
    } else {
      car.s = next
      if (next === FOOT) car.v = 0
    }
    car.deck = car.s > -RIG.ramp ? this.deckFor(car) : null
  }

  /** Clear distance ahead of the active car (behind it, for dir = -1), up to SENSOR. Null if nothing is that close. */
  gap(dir = 1): number | null {
    const car = this.active
    if (!car) return null
    for (let d = 0.05; d <= SENSOR; d += 0.05) {
      if (!this.touches(car, car.s + d * dir)) continue
      let clear = d - 0.05, hit = d
      for (let i = 0; i < 6; i++) {
        const mid = (clear + hit) / 2
        if (this.touches(car, car.s + mid * dir)) hit = mid
        else clear = mid
      }
      return clear
    }
    return null
  }

  /** The highest point of any deck or loaded car. */
  get top(): Vec {
    const { rig } = this
    const points: Vec[] = [[RIG.cab.x + 1, RIG.cab.height], ...rig.upperDeck, ...this.cars.filter(c => c.deck).flatMap(c => this.shapes(c).flat())]
    return points.reduce((a, b) => b[1] > a[1] ? b : a)
  }

  /** Why the transporter can't leave yet, or null when it is ready to send. */
  get problem(): string | null {
    const waiting = this.cars.filter(c => !c.deck).length
    if (waiting) return `${waiting} ${waiting === 1 ? 'car' : 'cars'} to load`
    if (this.rampsBusy) return 'Car on the ramps'
    if (this.rig.ramps < 1) return 'Ramps down'
    const over = this.top[1] - this.limit
    return over > 0.0005 ? `Too tall by ${(Math.ceil(over * 100 - 0.05) / 100).toFixed(2)} m` : null
  }
  get stars() { return 3 - Number(this.bumps > 0) - Number(this.unloads > 0) }
}

const hits = (a: Poly[], b: Poly[]) => a.some(p => b.some(q => overlaps(p, q)))
