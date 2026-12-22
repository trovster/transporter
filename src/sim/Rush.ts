import { Car } from './Car'
import { Load } from './Load'
import type { CarType } from './Shapes'

/** How many cars the yard holds. */
export const BAYS = 8
const FIRST = 4
/** Small cars turn up more often than the awkward ones. */
const TYPES: readonly CarType[] = ['city', 'city', 'hatch', 'hatch', 'saloon', 'saloon', 'estate', 'suv', 'suv', 'sports', 'pickup', 'van']
/** One transporter after another. */
const LIMITS = [4.6, 4.4, 4.6, 4.2, 4.4, 4.6, 4.1]
/** Seconds until the next car, once `n` have arrived. It speeds up until nobody could keep pace. */
const wait = (n: number) => Math.max(8, 30 - n * 0.7)

/** Yard Rush: cars keep arriving and transporters keep leaving, until a car turns up and every bay is taken. */
export class Rush {
  /** The transporter being loaded, or once it has left, the next one. Every car in the yard belongs to it. */
  load: Load
  /** Seconds until the next car. */
  next = wait(0)
  /** How long that wait was to begin with. */
  every = this.next
  arrived = 0
  shipped = 0
  /** Transporters sent. */
  sent = 0
  over = false
  private random: () => number

  constructor(random = Math.random) {
    this.random = random
    this.load = this.transporter([])
    for (let i = 0; i < FIRST; i++) this.arrive()
  }
  private transporter(cars: Car[]) {
    const load = new Load([], LIMITS[this.sent % LIMITS.length])
    load.partial = true
    load.cars.push(...cars)
    return load
  }
  /** Bays taken, counting one for a car that has been called but isn't aboard yet. */
  get full() { return this.load.cars.filter(c => c.bay >= 0).length }

  /** Finds a car a bay, if it has none. False if they are all taken. */
  house(car: Car) {
    if (car.bay < 0) car.bay = Array.from({ length: BAYS }, (_, i) => i).find(i => !this.load.cars.some(c => c.bay === i)) ?? -1
    return car.bay >= 0
  }
  private arrive() {
    const car = Object.assign(new Car(TYPES[Math.floor(this.random() * TYPES.length)]), { bay: -1, paint: this.arrived })
    if (!this.house(car)) return null
    this.arrived++
    this.load.cars.push(car)
    return car
  }
  /** Moves the clock on. Returns a car when one arrives. */
  step(dt: number): Car | null {
    if (this.over) return null
    for (const car of this.load.cars) if (car.aboard) car.bay = -1
    this.next -= dt
    if (this.next > 0) return null
    const car = this.arrive()
    this.over = !car
    this.next = this.every = wait(this.arrived - FIRST)
    return car
  }
  /** Sends the transporter off with whatever is aboard. The rest wait for the next one. */
  ship() {
    const left = this.load, aboard = left.cars.filter(c => c.deck)
    this.shipped += aboard.length
    this.sent++
    this.load = this.transporter(left.cars.filter(c => !c.deck))
    left.cars.splice(0, left.cars.length, ...aboard)
  }
}
