/** 2D side-view geometry in metres: x runs along the trailer towards the cab, y is the height above the ground. */
export type Vec = readonly [x: number, y: number]
export type Poly = readonly Vec[]

/** Two shapes may touch, or press this far into each other, without counting as overlapping. */
export const SLOP = 0.001

/** Separating-axis test for convex polygons. Touching is not overlapping. */
export function overlaps(a: Poly, b: Poly) {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i], q = poly[(i + 1) % poly.length]
      const nx = q[1] - p[1], ny = p[0] - q[0], len = Math.hypot(nx, ny)
      let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity
      for (const v of a) { const d = (v[0] * nx + v[1] * ny) / len; a0 = Math.min(a0, d); a1 = Math.max(a1, d) }
      for (const v of b) { const d = (v[0] * nx + v[1] * ny) / len; b0 = Math.min(b0, d); b1 = Math.max(b1, d) }
      if (Math.min(a1, b1) - Math.max(a0, b0) <= SLOP) return false
    }
  }
  return true
}

/** Turns a shape by `angle` radians about its own origin, then moves that origin to `at`. */
export function place(poly: Poly, at: Vec, angle: number): Poly {
  const c = Math.cos(angle), s = Math.sin(angle)
  return poly.map(([x, y]) => [at[0] + x * c - y * s, at[1] + x * s + y * c] as const)
}

export interface CarSpec {
  name: string
  length: number
  height: number
  wheelbase: number
  /** Front bumper to front axle. */
  overhang: number
  /** Steepest slope it will drive onto, in degrees. */
  slope: number
  wheel: number
  /** Convex side profiles, nose towards +x. x = 0 is the rear bumper and y = 0 is where the wheels touch the deck. */
  body: Poly
  cabin: Poly
}

/** `heights`: ground clearance, tail, belt line, nose. `glass`: x of the cabin's rear base, rear roof, front roof and front base. */
function car(
  name: string, [length, height, wheelbase, slope]: number[], overhang: number, wheel: number,
  [clear, tail, belt, nose]: number[], [rearBase, rearRoof, frontRoof, frontBase]: number[],
): CarSpec {
  return {
    name, length, height, wheelbase, slope, overhang, wheel,
    body: [[0.12, clear], [length - 0.14, clear], [length, clear + 0.2], [length - 0.06, nose], [frontBase, belt], [rearBase, belt], [0, tail], [0, clear + 0.16]],
    cabin: [[rearBase, belt], [frontBase, belt], [frontRoof, height], [rearRoof, height]],
  }
}

export const CARS = {
  city: car('City car', [3.6, 1.5, 2.4, 14], 0.62, 0.29, [0.2, 0.84, 0.92, 0.74], [0.06, 0.34, 1.95, 2.8]),
  hatch: car('Hatchback', [4.1, 1.45, 2.6, 14], 0.8, 0.31, [0.19, 0.84, 0.9, 0.7], [0.08, 0.6, 2.2, 3.08]),
  saloon: car('Saloon', [4.8, 1.45, 2.85, 13], 0.9, 0.32, [0.18, 0.86, 0.92, 0.7], [0.66, 1.38, 2.62, 3.5]),
  estate: car('Estate', [4.9, 1.5, 2.85, 13], 0.94, 0.32, [0.18, 0.86, 0.92, 0.7], [0.08, 0.42, 2.74, 3.62]),
  suv: car('SUV', [4.7, 1.75, 2.8, 18], 0.86, 0.38, [0.27, 1.04, 1.12, 0.96], [0.08, 0.4, 2.62, 3.36]),
  sports: car('Sports car', [4.4, 1.2, 2.6, 8], 0.95, 0.33, [0.13, 0.78, 0.8, 0.54], [0.5, 1.5, 2.2, 3.12]),
  pickup: car('Pickup', [5.4, 1.85, 3.3, 16], 0.92, 0.4, [0.3, 1.1, 1.14, 0.98], [2.0, 2.16, 3.2, 3.94]),
  van: car('Van', [5, 2, 3, 12], 0.9, 0.34, [0.2, 1.04, 1.12, 0.9], [0.03, 0.08, 3.5, 4.32]),
} as const
export type CarType = keyof typeof CARS
