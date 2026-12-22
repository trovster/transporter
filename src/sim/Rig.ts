import type { Poly, Vec } from './Shapes'

export type Deck = 'lower' | 'upper'

/** Fixed sizes of the transporter, in metres. */
export const RIG = {
  length: 13, // both decks of the usual transporter, from the rear edge to the front stop
  hinge: 6, // the lower deck's rear section folds down from here
  floor: 0.8, // the lower deck's front section
  thick: 0.15, // the upper deck
  ramp: 3,
  cab: 2.5,
  ramSpeed: 0.3, // m/s
  foldTime: 2.5, // s
} as const

type Range = readonly [min: number, max: number]
export interface Kind {
  length: number
  /** The cab's height. */
  cab: number
  /** A second joint in the upper deck, this far from its rear edge, and the range of the ram that moves it. */
  joint?: { at: number; range: Range }
  /** Where its rear edge stands in the yard. */
  x: number
  start?: Partial<Pose>
}
/** A split deck folds in the middle. A headrack carries on past the front of a longer trailer, over a low cab. */
export const KINDS = {
  standard: { length: RIG.length, cab: 3, x: 0 },
  split: { length: RIG.length, cab: 3, x: 0, joint: { at: 6.5, range: [1.2, 3.2] } },
  headrack: { length: 15, cab: 2.5, x: -3, joint: { at: 20, range: [2.4, 3.4] }, start: { front: 2.75, rear: 2.75, extra: 2.75 } },
} satisfies Record<string, Kind>
export type KindName = keyof typeof KINDS

/** 1 front of the upper deck, 2 rear of the upper deck, 3 rear of the lower deck, 4 tail ramps, 5 the fold in a split deck or the nose of a headrack. */
export const LEVERS = ['front', 'rear', 'lower', 'ramps', 'extra'] as const
export type Lever = (typeof LEVERS)[number]
const RANGE: Record<Exclude<Lever, 'extra'>, Range> = { front: [1.8, 3.2], rear: [0.4, 3.2], lower: [0.25, 0.8], ramps: [0, 1] }

/** The line the wheels follow. Distances `s` run from the deck's rear edge (0) to the front stop; the ramps are -3 to 0 and the ground is before that. */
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
const START: Pose = { front: 2.6, rear: 2.6, lower: 0.5, ramps: 0, extra: 2.6 }
/** The end of a deck section, `run` metres back from its front end, at the height its ram holds it. */
const back = ([x, y]: Vec, run: number, to: number): Vec => [x - Math.sqrt(run ** 2 - (y - to) ** 2), to]

export class Rig implements Pose {
  readonly kind: Kind
  readonly start: Pose
  /** Heights of the deck edges, and how far the ramps are folded (0 down, 1 up). */
  front!: number
  rear!: number
  lower!: number
  ramps!: number
  extra!: number
  constructor(kind: KindName = 'standard') {
    this.kind = KINDS[kind]
    this.start = { ...START, ...this.kind.start }
    this.set(this.start)
  }

  /** The levers this transporter has. */
  get levers() { return this.kind.joint ? LEVERS : LEVERS.slice(0, 4) }
  range(lever: Lever) { return lever === 'extra' ? this.kind.joint!.range : RANGE[lever] }
  set(pose: Partial<Pose>) { return Object.assign(this, pose) }

  /** Moves one ram for a moment. False if it can go no further that way. */
  move(lever: Lever, dir: number, dt: number) {
    const [min, max] = this.range(lever), was = this[lever]
    const next = was + dir * dt * (lever === 'ramps' ? 1 / RIG.foldTime : RIG.ramSpeed)
    this[lever] = Math.min(max, lever === 'lower' ? this.rear - RIG.thick : max, Math.max(min, lever === 'rear' ? this.lower + RIG.thick : min, next))
    return Math.abs(this[lever] - was) > 1e-9
  }

  /** The upper deck's rear edge is resting on the lower deck's, so the ramps lead onto the upper deck. */
  get docked() { return this.rear - this.lower - RIG.thick < 1e-6 }
  get lowerRear(): Vec { return [RIG.hinge - Math.sqrt(RIG.hinge ** 2 - (RIG.floor - this.lower) ** 2), this.lower] }
  /** The upper deck's rear edge, joints and front end, in that order. Everything swings from where it meets the front ram. */
  get upper(): Vec[] {
    const { length, joint } = this.kind, front: Vec = [length, this.front]
    if (!joint) return [back(front, length, this.rear), front]
    if (joint.at > length) return [back(front, length, this.rear), front, [length + Math.sqrt((joint.at - length) ** 2 - (this.extra - this.front) ** 2), this.extra]]
    const fold = back(front, length - joint.at, this.extra)
    return [back(fold, joint.at, this.rear), fold, front]
  }
  get lowerPath() { return new Path(this.lowerRear, [RIG.hinge, RIG.floor], [this.kind.length, RIG.floor]) }
  get upperPath() { return new Path(...this.upper) }
  /** Where a deck's front stop is, as a distance along it. */
  stop(deck: Deck) { return deck === 'upper' ? Math.max(this.kind.length, this.kind.joint?.at ?? 0) : this.kind.length }
  /** One shape for each section. */
  get upperDecks(): Poly[] {
    const { upper } = this
    return upper.slice(1).map(([x1, y1], i) => {
      const [x0, y0] = upper[i], run = Math.hypot(x1 - x0, y1 - y0), nx = (y1 - y0) / run * RIG.thick, ny = (x1 - x0) / run * RIG.thick
      return [[x0, y0], [x0 + nx, y0 - ny], [x1 + nx, y1 - ny], [x1, y1]]
    })
  }
  /** The part of the cab that a headrack can come down on. */
  get cab(): Poly {
    const { length: x, cab: y } = this.kind
    return [[x + 0.3, 1], [x + RIG.cab, 1], [x + RIG.cab, 1.5], [x + RIG.cab - 0.28, y - 0.24], [x + RIG.cab - 0.55, y], [x + 0.3, y]]
  }
}
