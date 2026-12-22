import { Load } from './Load'
import { RIG } from './Rig'
import type { Lever } from './Rig'
import type { CarType } from './Shapes'

/** One step of a recorded solution: hold a lever until it reaches a height (or its end stop), or drive a car up to a gap in metres. */
type Step = readonly [lever: Lever, to: number] | readonly [car: number, gap: number]

export interface Job {
  name: string
  cars: readonly CarType[]
  /** Metres. */
  limit: number
  hint: string
  solution: readonly Step[]
}

export const SHIFTS = ['Morning', 'Afternoon', 'Night'] as const
export const shiftOf = (job: number) => Math.floor(job / 4) as 0 | 1 | 2

/** A height limit as signs show it: 4.0 m, 4.25 m. */
export const metres = (n: number) => `${Number.isInteger(n) ? n.toFixed(1) : n} m`

/** Four jobs a shift. tests/sim.test.mjs replays every solution, so a change to the rig or the cars can't quietly break a job. */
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
]

/** What the title screen's transporter carries, ready to leave. Every car has to fit: one left off would stand in a bay with the next job's cars. */
export function titleLoad() {
  const load = new Load(['sports', 'hatch', 'city', 'pickup', 'saloon'], 4.6), ends = { upper: RIG.length, lower: RIG.length }
  load.rig.set({ front: 3.05, rear: 2.55, lower: 0.5, ramps: 1 })
  load.cars.forEach((car, i) => {
    const deck = i < 3 ? 'upper' : 'lower'
    Object.assign(car, { deck, out: true, s: ends[deck] })
    ends[deck] -= car.spec.length + 0.12
  })
  return load
}
