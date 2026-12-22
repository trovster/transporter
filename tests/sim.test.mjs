import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { modules } from './harness.mjs'
import { replay } from './replay.mjs'

const { server, result: [{ overlaps, place, CARS }, { RIG, KINDS }, { BUMP, FOOT }, { Load, STEP }, { JOBS, loadFor, shiftOf, titleLoad }, { BAYS, Rush }, Storage] } =
  await modules(['sim/Shapes', 'sim/Rig', 'sim/Car', 'sim/Load', 'sim/Jobs', 'sim/Rush', 'game/Storage'])
after(() => server.close())

const near = (a, b, within = 0.01) => assert(Math.abs(a - b) <= within, `${a} is not within ${within} of ${b}`)
const run = (load, controls, seconds) => {
  const seen = { bump: 0, nudge: 0, stopped: new Set(), strained: new Set(), refused: new Set(), locked: false, docked: false }
  for (let t = 0; t < seconds; t += STEP) {
    const e = load.step(STEP, { drive: 0, levers: {}, ...controls })
    seen.bump = Math.max(seen.bump, e.bump); seen.nudge = Math.max(seen.nudge, e.nudge)
    seen.locked ||= e.locked; seen.docked ||= e.docked
    for (const l of e.stopped) seen.stopped.add(l)
    for (const l of e.strained) seen.strained.add(l)
    if (e.refused) seen.refused.add(e.refused)
  }
  return seen
}
/** Puts a car straight onto a deck. */
const park = (load, i, deck, s) => Object.assign(load.cars[i], { deck, out: true, s })

test('shapes: touching, separate and rotated polygons', () => {
  const box = [[0, 0], [1, 0], [1, 1], [0, 1]], at = (x, y, a = 0) => place(box, [x, y], a)
  assert(overlaps(box, at(0.5, 0.5)))
  assert(!overlaps(box, at(1, 0)), 'touching edges do not overlap')
  assert(!overlaps(box, at(2, 0)))
  // Turned 45°, the corner of the second box points at the first one's side.
  assert(overlaps(box, at(1.6, 0.5 - Math.SQRT1_2, Math.PI / 4)))
  assert(!overlaps(box, at(1.75, 0.5 - Math.SQRT1_2, Math.PI / 4)))
})
test('shapes: every car is convex, and as long and as tall as its spec says', () => {
  for (const spec of Object.values(CARS)) {
    for (const poly of [spec.body, spec.cabin]) {
      poly.forEach((p, i) => {
        const q = poly[(i + 1) % poly.length], r = poly[(i + 2) % poly.length]
        assert((q[0] - p[0]) * (r[1] - q[1]) - (q[1] - p[1]) * (r[0] - q[0]) >= -1e-9, `${spec.name} is not convex at ${q}`)
      })
    }
    const all = [...spec.body, ...spec.cabin]
    near(Math.max(...all.map(p => p[0])), spec.length, 1e-9)
    near(Math.max(...all.map(p => p[1])), spec.height, 1e-9)
  }
})

test('rig: levers stop at the ends of their range', () => {
  for (const kind of Object.keys(KINDS)) for (const lever of new Load([], 4.6, kind).rig.levers) {
    for (const dir of [1, -1]) {
      const load = new Load(['hatch'], 4.6, kind)
      load.rig.set({ rear: 3.2 })
      const seen = run(load, { levers: { [lever]: dir } }, 14)
      // The cab is in the way of a headrack before its rams run out.
      if (kind === 'headrack' && dir < 0 && (lever === 'front' || lever === 'extra')) { assert(seen.strained.has(lever), `${lever} rests on the cab`); continue }
      assert(seen.stopped.has(lever), `${kind} ${lever}`)
      near(load.rig[lever], lever === 'rear' && dir < 0 ? load.rig.lower + RIG.thick : load.rig.range(lever)[dir > 0 ? 1 : 0], 1e-6)
    }
  }
})
test('rig: the upper deck stops above a car on the lower deck', () => {
  const load = new Load(['hatch'], 4.6)
  park(load, 0, 'lower', 6)
  assert(run(load, { levers: { rear: -1 } }, 10).strained.has('rear'))
  assert(!load.rig.docked)
  assert(!load.shapes(load.cars[0]).some(p => load.rig.upperDecks.some(d => overlaps(p, d))))
})
test('rig: a car on the lower deck cannot be lifted into the upper deck', () => {
  const load = new Load(['suv'], 4.6)
  load.rig.set({ lower: 0.25, front: 2.4 })
  park(load, 0, 'lower', 5)
  run(load, { levers: { rear: -1 } }, 10)
  const { lower } = load.rig
  assert(run(load, { levers: { lower: 1 } }, 3).strained.has('lower'))
  near(load.rig.lower, lower, 0.02)
})
test('rig: every lever is locked while a car is on the ramps', () => {
  const load = new Load(['hatch'], 4.6), pose = { ...load.rig }
  park(load, 0, 'lower', 1)
  assert(run(load, { levers: { front: 1, rear: 1, lower: -1, ramps: 1 } }, 1).locked)
  assert.deepEqual({ ...load.rig }, pose)
})
test('rig: a car takes the upper path only when the deck is docked, and keeps it', () => {
  for (const docked of [true, false]) {
    const load = new Load(['hatch'], 4.6), [car] = load.cars
    if (docked) assert(run(load, { levers: { rear: -1 } }, 8).docked)
    assert.equal(load.rig.docked, docked)
    load.select(car)
    run(load, { drive: 1 }, 5.5)
    assert(car.aboard)
    assert.equal(car.deck, docked ? 'upper' : 'lower')
    run(load, { levers: { rear: 1 } }, 1)
    assert.equal(car.deck, docked ? 'upper' : 'lower')
  }
})
test('rig: cars move with their deck', () => {
  const load = new Load(['hatch'], 4.6), [car] = load.cars
  park(load, 0, 'upper', 12)
  const roof = () => Math.max(...load.shapes(car).flat().map(p => p[1])), before = roof()
  run(load, { levers: { front: 1, rear: 1 } }, 1)
  near(roof() - before, RIG.ramSpeed, 0.02)
  assert.equal(car.s, 12)
})

test('rig: a split deck folds, and only its own section moves', () => {
  const load = new Load([], 4.6, 'split'), [rear, fold, front] = load.rig.upper
  assert.equal(load.rig.upper.length, 3)
  run(load, { levers: { extra: 1 } }, 1)
  const [rear2, fold2, front2] = load.rig.upper
  near(fold2[1] - fold[1], RIG.ramSpeed, 0.02)
  assert.deepEqual([rear2[1], front2], [rear[1], front])
  assert.equal(load.rig.upperDecks.length, 2)
  assert(!new Load([], 4.6).rig.levers.includes('extra'), 'the usual transporter has four levers')
})
test('rig: a car drives over the cab on a headrack, to its nose', () => {
  const load = new Load(['hatch'], 4.6, 'headrack'), [car] = load.cars
  run(load, { levers: { rear: -1 } }, 9)
  load.select(car)
  run(load, { drive: 1 }, 14)
  near(car.s, KINDS.headrack.joint.at)
  assert(car.tail > KINDS.headrack.length, 'it is over the cab')
})

test('car: reaches creep speed, stops within 0.3 m and bumps the front stop', () => {
  const load = new Load(['hatch'], 4.6), [car] = load.cars
  load.select(car)
  run(load, { drive: 1 }, 2.5)
  near(car.v, 2, 1e-6)
  const { s } = car
  run(load, {}, 1)
  near(car.s - s, 0.3, 0.03)
  const seen = run(load, { drive: 1 }, 10)
  assert(seen.bump > BUMP)
  assert.equal(load.bumps, 1, 'holding on does not count again')
  assert.equal(car.dents, 1)
  near(car.s, RIG.length)
})
test('car: slow contact is a nudge, fast contact is a bump', () => {
  for (const [room, bumps] of [[0.06, 0], [0.8, 1]]) {
    const load = new Load(['hatch', 'hatch'], 4.6)
    park(load, 0, 'lower', RIG.length)
    load.active = park(load, 1, 'lower', RIG.length - 4.1 - room)
    const seen = run(load, { drive: 1 }, 2)
    assert.equal(load.bumps, bumps)
    assert(bumps ? seen.bump > BUMP : seen.nudge > 0 && seen.nudge <= BUMP)
    near(load.cars[1].s, RIG.length - 4.1)
  }
})
test('car: too tall for the headroom, it stops under the upper deck', () => {
  const load = new Load(['van'], 4.6)
  load.select(load.cars[0])
  assert(run(load, { drive: 1 }, 12).bump > 0)
  assert(load.cars[0].s < RIG.length - 1)
  assert(load.gap() < 0.01)
})
test('car: a sports car refuses a climb steeper than its limit', () => {
  const load = new Load(['sports'], 4.6), [car] = load.cars
  load.select(car)
  assert(run(load, { drive: 1 }, 5).refused.has('steep'))
  assert.equal(car.deck, null)
  run(load, { levers: { lower: -1 } }, 2)
  assert(load.path(car).steepest < CARS.sports.slope)
  run(load, { drive: 1 }, 6)
  assert(car.aboard)
})
test('car: backs off a deck to the foot, but not over an open edge', () => {
  const load = new Load(['hatch'], 4.6), [car] = load.cars
  load.select(car)
  run(load, { drive: 1 }, 5.5)
  run(load, { levers: { ramps: 1 } }, 3)
  assert(run(load, { drive: -1 }, 5).refused.has('edge'))
  assert(car.aboard)
  run(load, { levers: { ramps: -1 } }, 3)
  run(load, { drive: -1 }, 10)
  assert.equal(car.s, FOOT)
  assert.equal(car.deck, null)
  assert.equal(load.bumps, 0)
})
test('car: the parking sensor measures the gap ahead', () => {
  const load = new Load(['hatch', 'hatch'], 4.6)
  park(load, 0, 'lower', RIG.length)
  load.active = park(load, 1, 'lower', 6)
  assert.equal(load.gap(), null)
  load.cars[1].s = RIG.length - 4.1 - 0.5
  near(load.gap(), 0.5)
})

test('load: each send reason appears when it should', () => {
  const load = new Load(['hatch', 'suv'], 4.2)
  assert.equal(load.problem, '2 cars to load')
  park(load, 0, 'upper', RIG.length)
  assert.equal(load.problem, '1 car to load')
  park(load, 1, 'lower', 2)
  assert.equal(load.problem, 'Car on the ramps')
  load.cars[1].s = RIG.length
  assert.equal(load.problem, 'Ramps down')
  load.rig.set({ ramps: 1, front: 2.87, rear: 2.87 })
  assert.equal(load.problem, 'Too tall by 0.12 m')
  load.rig.set({ front: 2.72, rear: 2.72 })
  assert.equal(load.problem, null)
})
test('load: the height is the highest point of any deck or loaded car', () => {
  const load = new Load(['hatch', 'van'], 4.6)
  load.rig.set({ front: 3.2, rear: 2 })
  near(load.top[1], 3.2)
  load.cars[0].out = true
  near(load.top[1], 3.2)
  load.rig.set({ rear: 3.2 })
  park(load, 0, 'upper', 9)
  near(load.top[1], 4.65)
})
test('load: stars drop for bumps and for unloading, once each', () => {
  const load = new Load(['hatch'], 4.6)
  assert(!load.loaded)
  assert.equal(load.stars, 3)
  load.bumps = 4
  assert.equal(load.stars, 2)
  park(load, 0, 'lower', RIG.length)
  assert(load.loaded)
  load.unload()
  assert.equal(load.cars[0].deck, null)
  assert.equal(load.stars, 1)
})
test('load: calling another car sends the waiting one home, unless the ramps are busy', () => {
  const load = new Load(['hatch', 'hatch'], 4.6), [a, b] = load.cars
  load.select(a); load.select(b)
  assert(!a.out && b.out)
  run(load, { drive: 1 }, 2.5)
  assert(load.rampsBusy)
  assert(!load.select(a))
})

test('load: a drop-off is done when the marked cars are off and the rest are aboard', () => {
  const load = loadFor(JOBS[12]), [hatch, , saloon] = load.cars
  assert(!load.pressed())
  assert.equal(load.problem, '2 cars to drop off')
  load.select(saloon)
  assert(run(load, { drive: -1 }, 4).locked === false)
  run(load, { drive: -1 }, 4)
  assert(!saloon.out && !load.active, 'it goes to its bay by itself')
  assert.equal(load.trips, 1)
  assert.equal(load.problem, '1 car to drop off')
  // Taking off a car that should stay costs a star, once the allowance is used up.
  hatch.reset(); load.cars[1].reset()
  load.rig.ramps = 1
  assert.equal(load.problem, '1 car to load')
  load.trips = load.par
  assert.equal(load.stars, 3)
  load.trips++
  assert.equal(load.stars, 2)
})

test('rush: cars arrive, get a bay, and leave with the transporter while the rest wait', () => {
  const rush = new Rush(() => 0), first = rush.load, bays = () => first.cars.map(c => c.bay)
  assert.deepEqual(bays(), [0, 1, 2, 3])
  assert.equal(first.problem, 'No cars on board')
  const wait = rush.next
  assert.equal(rush.step(wait / 2), null)
  assert.equal(rush.step(wait).bay, 4)
  assert(rush.every < wait, 'the next one comes sooner')
  park(first, 1, 'lower', RIG.length)
  first.rig.ramps = 1
  assert.equal(first.problem, null)
  rush.step(STEP)
  assert.equal(rush.full, 4)
  assert.equal(rush.step(rush.next).bay, 1, 'a loaded car leaves its bay free')
  rush.ship()
  assert.equal(rush.shipped, 1)
  assert.equal(first.cars.length, 1)
  assert.equal(rush.load.cars.length, 5)
  assert(rush.load !== first && rush.load.partial)
})
test('rush: it ends when a car arrives and every bay is taken', () => {
  const rush = new Rush()
  let time = 0
  while (!rush.over && time < 600) { rush.step(STEP); time += STEP }
  assert(rush.over)
  assert.equal(rush.load.cars.length, BAYS)
  assert.equal(new Set(rush.load.cars.map(c => c.bay)).size, BAYS)
  assert.equal(rush.step(99), null)
})
test('rush: a car can only go back to the yard if there is a bay for it', () => {
  const rush = new Rush(), [car] = rush.load.cars
  park(rush.load, 0, 'lower', RIG.length)
  while (rush.full < BAYS) rush.step(1)
  assert.equal(car.bay, -1)
  assert(!rush.house(car))
  rush.load.cars.splice(1, 1)
  assert(rush.house(car))
  assert.equal(car.bay, 1)
})

JOBS.forEach((job, i) => test(`job ${i + 1}, ${job.name}: the recorded solution earns 3 stars`, () => {
  const load = replay(loadFor(job), job.solution, STEP)
  assert.equal(load.problem, null, `${load.problem} at ${load.top[1].toFixed(3)} m`)
  assert(load.cars.every(c => c.drop ? !c.deck : c.aboard))
  assert.equal(load.stars, 3)
}))
test('jobs: twelve in three shifts, each lower than the last, and six in overtime', () => {
  assert.equal(JOBS.length, 18)
  assert.equal(shiftOf(17), 3)
  const limits = [0, 1, 2].map(s => JOBS.filter((_, i) => shiftOf(i) === s).map(j => j.limit))
  assert(Math.min(...limits[0]) > Math.max(...limits[1]) && Math.min(...limits[1]) > Math.max(...limits[2]))
})

test('title: every car on the transporter fits, so none is left in the bays', () => {
  const load = titleLoad()
  for (const car of load.cars) assert(car.out && car.s >= car.spec.length, `the ${car.type} hangs off the back`)
  assert.equal(load.problem, null)
  assert.equal(load.pressed(), false, 'nothing touches')
})

test('progress: finishing a job opens the next, and bad saved data starts fresh', () => {
  const data = new Map()
  globalThis.localStorage = { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) }
  const { loadStars, saveStars, isOpen, loadRush, saveRush, rushOpen } = Storage
  assert(isOpen(0) && !isOpen(1) && !rushOpen())
  saveStars(0, 2)
  assert(rushOpen(), 'Yard Rush opens after the first job')
  saveRush(9); saveRush(4)
  assert.equal(loadRush(), 9, 'the best rush is kept')
  data.set('tp:rush', 'lots')
  assert.equal(loadRush(), 0)
  assert(isOpen(1) && !isOpen(2))
  saveStars(0, 1)
  assert.deepEqual(loadStars(), [2], 'the best result is kept')
  saveStars(5, 3)
  assert.deepEqual(loadStars(), [2], 'jumping ahead with ?job= leaves no gaps')
  for (const bad of ['{', '{"a":1}', '[null,3]', '[9]', '"x"']) {
    data.set('tp:stars', bad)
    assert.deepEqual(loadStars(), [], bad)
  }
})
test('progress: unlocking opens everything and is not saved, but finished jobs are', () => {
  const data = new Map([['tp:stars', '[2]']])
  globalThis.localStorage = { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) }
  const { loadStars, saveStars, isOpen, rushOpen, setUnlocked } = Storage, open = () => JOBS.flatMap((_, i) => isOpen(i) ? i + 1 : [])
  setUnlocked(true)
  assert.equal(open().length, JOBS.length)
  assert(rushOpen())
  saveStars(4, 3)
  setUnlocked(false)
  assert.deepEqual(loadStars(), [2, 0, 0, 0, 3])
  assert.deepEqual(open(), [1, 2, 6], 'the locks are back, except after a finished job')
  saveStars(1, 1)
  assert.deepEqual(loadStars(), [2, 1, 0, 0, 3])
})
