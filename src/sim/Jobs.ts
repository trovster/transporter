import { Load } from './Load'
import type { Deck, KindName, Lever, Pose } from './Rig'
import type { CarType } from './Shapes'

/** One step of a recorded solution: hold a lever until it reaches a height (or its end stop), drive a car up to a gap in metres, or back it off to the ground. */
type Step = readonly [lever: Lever, to: number] | readonly [car: number, gap: number] | readonly [car: number, off: 'off']
/** Which cars stand on each deck, from the front stop back. */
type Stack = Partial<Record<Deck, readonly number[]>>

export interface Job {
  name: string
  cars: readonly CarType[]
  /** Metres. */
  limit: number
  hint: string
  /** A bigger transporter than usual. */
  rig?: KindName
  /** It arrives loaded, and these cars get off. `trips` is how many cars have to be backed off to do it. */
  drop?: { stack: Stack; pose: Partial<Pose>; off: readonly number[]; trips: number }
  solution: readonly Step[]
}

export const SHIFTS = ['Morning', 'Afternoon', 'Night', 'Overtime'] as const
export type Shift = 0 | 1 | 2 | 3
export const shiftOf = (job: number) => Math.min(3, Math.floor(job / 4)) as Shift

/** A height limit as signs show it: 4.0 m, 4.25 m. */
export const metres = (n: number) => `${Number.isInteger(n) ? n.toFixed(1) : n} m`

/** Four jobs a shift, then overtime. tests/sim.test.mjs replays every solution, so a change to the rig or the cars can't quietly break a job. */
export const JOBS: readonly Job[] = [
  {
    name: 'First Load', cars: ['hatch', 'hatch'], limit: 4.6,
    hint: 'One car on each deck.',
    solution: [['rear', 0], [0, 0.05], ['rear', 2.6], [1, 0.05], ['ramps', 1]],
  },
  {
    name: 'Four Square', cars: ['hatch', 'hatch', 'hatch', 'hatch'], limit: 4.6,
    hint: 'Two cars on each deck. Listen to the parking sensor.',
    solution: [['rear', 0], [0, 0.05], [1, 0.1], ['rear', 2.6], [2, 0.05], [3, 0.1], ['ramps', 1]],
  },
  {
    name: 'Long and Short', cars: ['city', 'saloon', 'city', 'estate', 'saloon'], limit: 4.6,
    hint: 'Three cars must share a deck. Which three are short enough?',
    solution: [['rear', 0], [1, 0.05], [0, 0.1], [2, 0.1], ['rear', 2.6], [4, 0.05], [3, 0.1], ['ramps', 1]],
  },
  {
    name: 'Tall Order', cars: ['hatch', 'suv', 'hatch', 'suv', 'hatch'], limit: 4.6,
    hint: 'SUVs are tall. Raise the whole upper deck to fit them underneath.',
    solution: [['rear', 0], [0, 0.05], [2, 0.1], [4, 0.1], ['rear', 3], ['front', 3], [1, 0.05], [3, 0.1], ['ramps', 1]],
  },
  {
    name: 'Tilt', cars: ['suv', 'estate', 'city', 'hatch', 'suv'], limit: 4.2,
    hint: 'A level deck only just fits. Tilt it, with a tall car under the high end.',
    solution: [['rear', 0], [1, 3.25], [0, 0.1], ['rear', 3.2], ['front', 3.2], [4, 0.05], [3, 0.4], [2, 0.1], ['lower', 0.25], ['front', 3.11], ['rear', 1.92], ['ramps', 1]],
  },
  {
    name: 'Low Rider', cars: ['saloon', 'sports', 'city', 'sports', 'saloon'], limit: 4.2,
    hint: 'Sports cars refuse steep ramps. Lower the back of the bottom deck first.',
    solution: [['rear', 0], [0, 0.05], [4, 0.1], ['rear', 3.2], ['lower', 0.25], [1, 0.05], [3, 0.1], [2, 0.1], ['front', 2.16], ['rear', 2.16], ['ramps', 1]],
  },
  {
    name: 'The Dip', cars: ['suv', 'city', 'suv', 'hatch', 'suv'], limit: 4.25,
    hint: 'Too tall? Drop the back of the bottom deck, with the tallest car on it.',
    solution: [['rear', 0], [0, 0.05], [2, 0.1], ['rear', 3.2], ['front', 3.2], [3, 0.05], [1, 0.1], [4, 0.1], ['lower', 0.25], ['front', 2.46], ['rear', 2.45], ['ramps', 1]],
  },
  {
    name: 'Pickup', cars: ['city', 'pickup', 'sports', 'suv', 'city'], limit: 4.15,
    hint: 'The pickup is long and tall. Find it a high end of its own.',
    solution: [['lower', 0.25], ['front', 2], ['rear', 0], [2, 0.05], [0, 0.1], [3, 0.1], ['rear', 3.2], ['front', 3.2], [1, 0.05], [4, 0.1], ['front', 3.06], ['rear', 2.08], ['ramps', 1]],
  },
  {
    name: 'The Van', cars: ['hatch', 'van', 'sports', 'city', 'hatch'], limit: 4,
    hint: 'The van only fits where the floor drops.',
    solution: [['lower', 0.25], ['front', 2], ['rear', 0], [0, 0.05], [2, 0.1], ['rear', 3.2], ['front', 3.2], [4, 0.05], [3, 0.1], [1, 0.1], ['front', 2.31], ['rear', 2.99], ['ramps', 1]],
  },
  {
    name: 'Six Pack', cars: ['hatch', 'hatch', 'hatch', 'hatch', 'hatch', 'hatch'], limit: 4,
    hint: 'Three on each deck. Keep every gap under 20 cm.',
    solution: [['rear', 0], [0, 0.05], [1, 0.1], [2, 0.1], ['rear', 3.2], [3, 0.05], [4, 0.1], [5, 0.1], ['front', 2.46], ['rear', 2.46], ['ramps', 1]],
  },
  {
    name: 'Mixed Bag', cars: ['city', 'suv', 'estate', 'sports', 'hatch', 'city'], limit: 4,
    hint: 'Six cars, five shapes. Use everything you know.',
    solution: [['lower', 0.25], ['front', 2], ['rear', 0], [3, 0.05], [0, 0.1], [1, 0.1], ['rear', 3.2], ['front', 3.2], [2, 0.05], [4, 0.1], [5, 0.1], ['front', 2.81], ['rear', 2.01], ['ramps', 1]],
  },
  {
    name: 'Full Load', cars: ['city', 'sports', 'saloon', 'city', 'suv', 'city'], limit: 3.95,
    hint: 'The tightest load of the night. Every centimetre counts.',
    solution: [['lower', 0.25], ['front', 2], ['rear', 0], [1, 0.05], [0, 0.1], [4, 0.1], ['rear', 3.2], ['front', 3.2], [3, 0.05], [2, 0.1], [5, 0.1], ['front', 2.81], ['rear', 2.02], ['ramps', 1]],
  },
  {
    name: 'Special Delivery', cars: ['hatch', 'city', 'saloon', 'city'], limit: 4.3,
    hint: 'The marked cars get off here. Hold <b>Back</b>, and leave the others aboard if you can.',
    drop: { stack: { upper: [0, 1], lower: [3, 2] }, pose: { front: 2.75, rear: 2.75 }, off: [1, 2], trips: 2 },
    solution: [[2, 'off'], ['front', 3.2], ['rear', 0], [1, 'off'], ['rear', 2.75], ['front', 2.6], ['ramps', 1]],
  },
  {
    name: 'Last On, First Off', cars: ['saloon', 'hatch', 'city', 'suv', 'city'], limit: 4.2,
    hint: 'One of them is right at the front. Whatever is in its way comes off, then goes back on.',
    drop: { stack: { upper: [0, 1, 4], lower: [2, 3] }, pose: { front: 2.85, rear: 2.85 }, off: [0, 4], trips: 4 },
    solution: [[3, 'off'], ['front', 3.2], ['rear', 0], [4, 'off'], [1, 'off'], [0, 'off'], [1, 0.05], ['rear', 3.2], [3, 0.1], ['lower', 0.25], ['front', 2.5], ['ramps', 1]],
  },
  {
    name: 'The Fold', cars: ['van', 'hatch', 'saloon', 'city', 'pickup'], limit: 4.3, rig: 'split',
    hint: 'Lever 5 folds the upper deck. A van can ride where the back of it drops.',
    solution: [['lower', 0.25], ['extra', 1.6], ['front', 2], ['rear', 0], [1, 0.05], [3, 0.1], [0, 0.1], ['rear', 1.6], ['extra', 3.2], ['front', 3.2], ['rear', 3.2], [4, 0.05], [2, 0.1], ['front', 2.8], ['rear', 1.45], ['extra', 2.86], ['ramps', 1]],
  },
  {
    name: 'Bent Double', cars: ['city', 'suv', 'hatch', 'van', 'city'], limit: 4.2, rig: 'split',
    hint: 'No flat deck could carry this lot. Two tall cars, so find two low places.',
    solution: [['lower', 0.25], ['extra', 1.6], ['front', 2], ['rear', 0], [2, 0.05], [0, 0.1], [3, 0.1], ['rear', 1.6], ['extra', 3.2], ['front', 3.2], ['rear', 3.2], [1, 0.05], [4, 0.1], ['front', 2.7], ['rear', 1.5], ['extra', 2.78], ['ramps', 1]],
  },
  {
    name: 'Top Bunk', cars: ['hatch', 'pickup', 'saloon', 'city', 'suv', 'sports', 'hatch'], limit: 4.3, rig: 'headrack',
    hint: 'The upper deck carries on over the cab. Lever 5 tips its nose.',
    solution: [['lower', 0.25], ['rear', 0], [3, 0.05], [2, 0.1], [0, 0.1], [6, 0.1], ['rear', 3.2], ['front', 3.2], [5, 0.05], [4, 0.1], [1, 0.1], ['front', 2.75], ['rear', 2.75], ['extra', 2.65], ['ramps', 1]],
  },
  {
    name: 'Eight Up', cars: ['city', 'saloon', 'city', 'suv', 'city', 'sports', 'hatch', 'city'], limit: 4.2, rig: 'headrack',
    hint: 'Eight cars, one transporter. Lengths first, then heights.',
    solution: [['lower', 0.25], ['rear', 0], [1, 0.05], [0, 0.1], [2, 0.1], [4, 0.1], [7, 0.1], ['rear', 3.2], ['front', 3.2], [5, 0.05], [6, 0.1], [3, 0.1], ['front', 2.68], ['rear', 2.52], ['extra', 2.68], ['ramps', 1]],
  },
]

/** Stands cars on their decks, nose to tail from the front stop. */
function stack(load: Load, places: Stack) {
  for (const deck of ['upper', 'lower'] as const) {
    let s = load.rig.stop(deck)
    for (const i of places[deck] ?? []) {
      Object.assign(load.cars[i], { deck, out: true, boarded: true, s })
      s -= load.cars[i].spec.length + 0.12
    }
  }
  return load
}

/** A job's transporter as it arrives, and its cars. */
export function loadFor({ cars, limit, rig, drop }: Job) {
  const load = new Load(cars, limit, rig)
  if (!drop) return load
  load.rig.set(drop.pose)
  load.par = drop.trips
  for (const i of drop.off) load.cars[i].drop = true
  return stack(load, drop.stack)
}

/** What the title screen's transporter carries, ready to leave. Every car has to fit: one left off would stand in a bay with the next job's cars. */
export function titleLoad() {
  const load = new Load(['sports', 'hatch', 'city', 'pickup', 'saloon'], 4.6)
  load.rig.set({ front: 3.05, rear: 2.55, ramps: 1 })
  return stack(load, { upper: [0, 1, 2], lower: [3, 4] })
}
