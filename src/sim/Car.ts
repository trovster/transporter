import type { Deck, Path } from './Rig'
import { CARS, place } from './Shapes'
import type { CarSpec, CarType, Poly } from './Shapes'

/** Where a car waits, just short of the ramps (its front bumper, along the path). */
export const FOOT = -3.6
const CREEP = 2, ACCEL = 1.6, BRAKE = CREEP ** 2 / (2 * 0.3) // stops within 0.3 m
/** Touching something faster than this leaves a dent. */
export const BUMP = 0.6

export class Car {
  readonly spec: CarSpec
  readonly type: CarType
  /** Set as it drives onto the ramps, and kept until it reverses off them. */
  deck: Deck | null = null
  /** In the bay, or somewhere on the drive path. */
  out = false
  /** The front bumper's distance along the path. */
  s = FOOT
  v = 0
  dents = 0
  /** It gets off at this stop. */
  drop = false
  /** It has been fully on a deck since it last left the ground. */
  boarded = false
  /** Its place in the yard, or -1 once somebody else may have it. */
  bay = 0
  /** Picks its colour. */
  paint = 0
  constructor(type: CarType) { this.type = type; this.spec = CARS[type] }

  get tail() { return this.s - this.spec.length }
  get onRamps() { return this.deck !== null && this.tail < 0 }
  /** Fully on a deck. */
  get aboard() { return this.deck !== null && this.tail >= 0 }
  reset() { this.deck = null; this.out = false; this.s = FOOT; this.v = 0; this.boarded = false }

  accelerate(drive: number, dt: number) {
    const target = drive * CREEP, rate = drive && this.v * drive >= 0 ? ACCEL : BRAKE
    this.v += Math.sign(target - this.v) * Math.min(Math.abs(target - this.v), rate * dt)
  }
  /** The rear wheel's contact point and the pitch in radians: the wheels sit on the path and the body leans between them. */
  pose(path: Path, s = this.s) {
    const front = path.at(s - this.spec.overhang), rear = path.at(s - this.spec.overhang - this.spec.wheelbase)
    return { rear, angle: Math.atan2(front[1] - rear[1], front[0] - rear[0]) }
  }
  /** The body and cabin, in place. */
  shapes(path: Path, s = this.s): Poly[] {
    const { rear, angle } = this.pose(path, s), axle = this.spec.length - this.spec.overhang - this.spec.wheelbase
    return [this.spec.body, this.spec.cabin].map(poly => place(poly.map(([x, y]) => [x - axle, y] as const), rear, angle))
  }
}
