/** Plays a job's recorded solution through the sim, using only the controls a player has. */
const idle = { drive: 0, levers: {} }
const BRAKE = 6.6, FOOT = -3.6

export function replay(load, solution, STEP) {
  const run = (controls, done, what) => {
    for (let n = 0; !done(); n++) {
      if (n > 60 * 60) throw new Error(`stuck: ${what} (${load.events.refused ?? load.events.strained})`)
      load.step(STEP, controls())
    }
  }
  for (const [what, value] of solution) {
    if (typeof what === 'string') {
      const dir = Math.sign(value - load.rig[what])
      if (dir) run(() => ({ drive: 0, levers: { [what]: dir } }), () => (value - load.rig[what]) * dir <= 0 || load.events.stopped.includes(what), `${what} to ${value}`)
      continue
    }
    const car = load.cars[what]
    if (!load.select(car)) throw new Error(`car ${what} can't be selected`)
    if (value === 'off') {
      run(() => ({ ...idle, drive: -1 }), () => !car.deck && car.s <= FOOT, `car ${what} off`)
      continue
    }
    const deck = load.rig.docked ? 'upper' : 'lower'
    const target = Math.min(load.rig.stop(deck), ...load.cars.filter(c => c !== car && c.deck === deck).map(c => c.tail)) - value
    const slow = () => car.v ** 2 / (2 * BRAKE) + car.v / 60
    // Creep up, then tap gently over the last few centimetres.
    run(() => ({ ...idle, drive: car.s + slow() < target - 0.01 && (target - car.s > 0.4 || car.v < 0.3) ? 1 : 0 }), () => car.s >= target - 0.03 && !car.v, `car ${what} to ${value} m`)
  }
  return load
}
