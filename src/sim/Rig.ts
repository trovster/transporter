import type { Poly, Vec } from './Shapes'

/** Fixed sizes of the transporter, in metres. */
export const RIG = {
  length: 13, // both decks, from the rear edge to the front stop
  hinge: 6, // the lower deck's rear section folds down from here
  floor: 0.8, // the lower deck's front section
  thick: 0.15, // the upper deck
  ramp: 3,
  cab: { x: 13, length: 2.5, height: 3 },
  ramSpeed: 0.3, // m/s
  foldTime: 2.5, // s
} as const

/** 1 front of the upper deck, 2 rear of the upper deck, 3 rear of the lower deck, 4 tail ramps. */
export const LEVERS = ['front', 'rear', 'lower', 'ramps'] as const
export type Lever = (typeof LEVERS)[number]
export const RANGE: Record<Lever, readonly [min: number, max: number]> = { front: [1.8, 3.2], rear: [0.4, 3.2], lower: [0.25, 0.8], ramps: [0, 1] }

/** The line the wheels follow. Distances `s` run from the deck's rear edge (0) to the front stop (13); the ramps are -3 to 0 and the ground is before that. */
export class Path {
  readonly foot: Vec
  private knots: { s: number; at: Vec }[]
  constructor(...deck: Vec[]) {
    const [x, y] = deck[0]
    this.foot = [x - Math.sqrt(RIG.ramp ** 2 - y ** 2), 0]
    this.knots = [{ s: -RIG.ramp, at: this.foot }]
    let s = 0
    deck.forEach((at, i) => {
      if (i) s += Math.hypot(at[0] - deck[i - 1][0], at[1] - deck[i - 1][1])
      this.knots.push({ s, at })
    })
  }
  at(s: number): Vec {
    const k = this.knots
    if (s <= k[0].s) return [k[0].at[0] + s - k[0].s, 0]
    let i = 1
    while (i < k.length - 1 && s > k[i].s) i++
    const a = k[i - 1], b = k[i], t = (s - a.s) / (b.s - a.s)
    return [a.at[0] + (b.at[0] - a.at[0]) * t, a.at[1] + (b.at[1] - a.at[1]) * t]
  }
  /** The steepest climb from the foot of the ramps to the front stop, in degrees. */
  get steepest() {
    return Math.max(...this.knots.slice(1).map((b, i) => Math.atan2(b.at[1] - this.knots[i].at[1], b.at[0] - this.knots[i].at[0]) * 180 / Math.PI))
  }
}

export type Pose = Record<Lever, number>
/** How a transporter arrives, before it lowers its ramps. */
export const START: Pose = { front: 2.6, rear: 2.6, lower: 0.5, ramps: 0 }

export class Rig implements Pose {
  /** Heights of the deck edges, and how far the ramps are folded (0 down, 1 up). */
  front = START.front
  rear = START.rear
  lower = START.lower
  ramps = START.ramps

  set(pose: Partial<Pose>) { return Object.assign(this, pose) }

  /** Moves one ram for a moment. False if it can go no further that way. */
  move(lever: Lever, dir: number, dt: number) {
    const [min, max] = RANGE[lever], was = this[lever]
    const next = was + dir * dt * (lever === 'ramps' ? 1 / RIG.foldTime : RIG.ramSpeed)
    this[lever] = Math.min(max, lever === 'lower' ? this.rear - RIG.thick : max, Math.max(min, lever === 'rear' ? this.lower + RIG.thick : min, next))
    return Math.abs(this[lever] - was) > 1e-9
  }

  /** The upper deck's rear edge is resting on the lower deck's, so the ramps lead onto the upper deck. */
  get docked() { return this.rear - this.lower - RIG.thick < 1e-6 }
  get lowerRear(): Vec { return [RIG.hinge - Math.sqrt(RIG.hinge ** 2 - (RIG.floor - this.lower) ** 2), this.lower] }
  get upperRear(): Vec { return [RIG.length - Math.sqrt(RIG.length ** 2 - (this.front - this.rear) ** 2), this.rear] }
  get lowerPath() { return new Path(this.lowerRear, [RIG.hinge, RIG.floor], [RIG.length, RIG.floor]) }
  get upperPath() { return new Path(this.upperRear, [RIG.length, this.front]) }
  get upperDeck(): Poly {
    const [x, y] = this.upperRear, nx = (this.front - y) / RIG.length * RIG.thick, ny = (RIG.length - x) / RIG.length * RIG.thick
    return [[x, y], [x + nx, y - ny], [RIG.length + nx, this.front - ny], [RIG.length, this.front]]
  }
}
