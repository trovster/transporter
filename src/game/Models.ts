import { BoxGeometry, BufferGeometry, Color, CylinderGeometry, DataTexture, Float32BufferAttribute, Group, InstancedMesh, LatheGeometry,
  Matrix4, Mesh, MeshStandardMaterial, Object3D, SRGBColorSpace, Vector2, Vector3 } from 'three'
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js'
import { LEVERS, RIG } from '../sim/Rig'
import type { Kind, Lever, Rig } from '../sim/Rig'
import { CARS } from '../sim/Shapes'
import type { CarSpec, CarType, Poly, Vec } from '../sim/Shapes'

type V3 = [x: number, y: number, z: number]
type Span = [from: number, to: number]

/** Bright and easy to tell apart. No yellow: that is kept for the parts you can move. */
export const PAINTS = [0xe0322b, 0x1d6fe8, 0x5cc22f, 0xf4f3ee, 0xf26a1b, 0x12b5b0, 0x8b45d6, 0xf25c9c]
const YELLOW = 0xffc20e

/** Every surface in the game: colour, roughness, metalness, and the colour it glows (its own if not given). */
const SWATCHES = {
  paint: [0xffffff, 0.26, 0], accent: [0xf4f3ee, 0.3, 0], glass: [0x141d28, 0.08, 0.35], trim: [0x23272d, 0.75, 0], rubber: [0x1b1c1f, 0.9, 0],
  gap: [0x101216, 1, 0], chrome: [0xd9dfe4, 0.22, 0.85], alloy: [0xc3cad1, 0.35, 0.5], plate: [0xf7f7f2, 0.5, 0], red: [0xc9211c, 0.4, 0],
  head: [0xe6eef2, 0.15, 0.1, 0xfff1c9], tail: [0xa3151a, 0.25, 0, 0xff1c10], amber: [0xe07a16, 0.25, 0, 0xff8400], reverse: [0xdfe3e6, 0.2, 0, 0xffffff],
  beacon: [0xf07a10, 0.2, 0, 0xff7a00], deck: [0x8d98a3, 0.55, 0.25], rail: [0x66717d, 0.5, 0.3], slot: [0x4a535d, 0.8, 0.1],
  front: [YELLOW, 0.38, 0], rear: [YELLOW, 0.38, 0], lower: [YELLOW, 0.38, 0], ramps: [YELLOW, 0.38, 0], extra: [YELLOW, 0.38, 0], edge: [YELLOW, 0.5, 0],
  // The yard.
  kerb: [0xb9bdbd, 0.95, 0], white: [0xf3f5f4, 0.8, 0], cone: [0xf0581c, 0.6, 0], wall: [0xdfe5e6, 0.8, 0], navy: [0x22456e, 0.6, 0],
  mast: [0x7f8a92, 0.6, 0.4], shed: [0x93a3ae, 0.9, 0], lamp: [0xf2f4f0, 0.3, 0, 0xfff4da], window: [0x2a3a49, 0.15, 0.2, 0xffc873],
  leaf: [0x6f9c5b, 0.95, 0], leaves: [0x557f52, 0.95, 0], grass: [0x93b06f, 1, 0],
} satisfies Record<string, [number, number, number, number?]>
export type Swatch = keyof typeof SWATCHES
const NAMES = Object.keys(SWATCHES) as Swatch[]

/** One texel for each swatch. */
const strip = () => new DataTexture(new Uint8Array(NAMES.length * 4), NAMES.length)

/** One material for a whole model. Each vertex's u picks a swatch, so a car is a single draw call, and a lamp lights up by changing one texel. */
export class Skin {
  readonly material: MeshStandardMaterial
  private glow = strip()
  private maps: DataTexture[]
  constructor(tint: Partial<Record<Swatch, number>> = {}) {
    const colour = strip(), surface = strip()
    NAMES.forEach((name, i) => {
      const [hex, rough, metal] = SWATCHES[name], c = tint[name] ?? hex
      colour.image.data!.set([c >> 16, c >> 8 & 255, c & 255, 255], i * 4)
      surface.image.data!.set([0, rough * 255, metal * 255, 255], i * 4)
    })
    colour.colorSpace = this.glow.colorSpace = SRGBColorSpace
    this.maps = [colour, surface, this.glow]
    for (const map of this.maps) map.needsUpdate = true
    this.material = new MeshStandardMaterial({
      map: colour, roughnessMap: surface, metalnessMap: surface, roughness: 1, metalness: 1, emissiveMap: this.glow, emissive: 0xffffff, emissiveIntensity: 1.5,
    })
  }
  /** Lights a swatch up: 0 is off and 1 is full. */
  light(name: Swatch, amount: number) {
    const swatch: readonly (number | undefined)[] = SWATCHES[name], at = NAMES.indexOf(name) * 4, data = this.glow.image.data!
    const hex = new Color(swatch[3] ?? swatch[0]).multiplyScalar(amount).getHex(), rgb = [hex >> 16, hex >> 8 & 255, hex & 255]
    if (rgb.every((v, i) => data[at + i] === v)) return
    data.set(rgb, at)
    this.glow.needsUpdate = true
  }
  dispose() { this.material.dispose(); for (const map of this.maps) map.dispose() }
}

const flip = (points: V3[]) => points.map(([x, y, z]): V3 => [x, y, -z]).reverse()

/** Collects coloured parts into one geometry. */
export class Kit {
  private parts: BufferGeometry[] = []
  add(swatch: Swatch, part: BufferGeometry) {
    const g = part.index ? part.toNonIndexed() : part
    g.setAttribute('uv', new Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2).fill((NAMES.indexOf(swatch) + 0.5) / NAMES.length), 2))
    this.parts.push(g)
    return this
  }
  box(swatch: Swatch, [x0, x1]: Span, [y0, y1]: Span, [z0, z1]: Span) {
    return this.add(swatch, new BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2))
  }
  /** The same box on both sides. */
  boxes(swatch: Swatch, x: Span, y: Span, [z0, z1]: Span) { return this.box(swatch, x, y, [z0, z1]).box(swatch, x, y, [-z1, -z0]) }
  rod(swatch: Swatch, r: number, from: V3, to: V3, sides = 10, r1 = r) {
    const a = new Vector3(...from), d = new Vector3(...to).sub(a), length = d.length()
    const turn = new Object3D()
    turn.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), d.normalize()); turn.position.copy(a); turn.updateMatrix()
    return this.add(swatch, new CylinderGeometry(r1, r, length, sides).translate(0, length / 2, 0).applyMatrix4(turn.matrix))
  }
  rods(swatch: Swatch, r: number, from: V3, to: V3, sides?: number) { return this.rod(swatch, r, from, to, sides).rod(swatch, r, ...flip([to, from]) as [V3, V3], sides) }
  /** A flat convex face, anticlockwise from outside. */
  face(swatch: Swatch, points: V3[]) {
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute(points.slice(2).flatMap((p, i) => [...points[0], ...points[i + 1], ...p]), 3))
    g.computeVertexNormals()
    return this.add(swatch, g)
  }
  faces(swatch: Swatch, points: V3[]) { return this.face(swatch, points).face(swatch, flip(points)) }
  shell(shell: Shell) { this.parts.push(shell.geometry()); return this }
  merge() { return mergeGeometries(this.parts) }
}

// Small 2D helpers. Polygons are convex.
const area = (p: Poly) => p.reduce((sum, [x, y], i) => { const [u, v] = p[(i + 1) % p.length]; return sum + x * v - u * y }, 0) / 2
const ccw = (p: Poly) => area(p) < 0 ? [...p].reverse() : p
/** Keeps the side of the line where the coordinate, times `sign`, is over the limit. */
function clip(p: Poly, axis: 0 | 1, limit: number, sign: number): Poly {
  return p.flatMap((a, i) => {
    const b = p[(i + 1) % p.length], da = (a[axis] - limit) * sign, db = (b[axis] - limit) * sign, t = da / (da - db)
    return [...da >= 0 ? [a] : [], ...da * db < 0 ? [[a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t] as const] : []]
  })
}
/** Moves every edge inwards. */
function inset(poly: Poly, d: number): Poly {
  const p = ccw(poly), lines = p.map(([x, y], i) => {
    const [u, v] = p[(i + 1) % p.length], l = Math.hypot(u - x, v - y), nx = (y - v) / l, ny = (u - x) / l
    return [nx, ny, nx * x + ny * y + d]
  })
  return lines.map(([a, b, c], i) => { const [d, e, f] = lines.at(i - 1)!, k = a * e - b * d; return [(c * e - b * f) / k, (a * f - c * d) / k] as const })
}
/** Cuts the corners off. */
const soften = (p: Poly, r: number): Poly => p.flatMap((a, i) => [p.at(i - 1)!, p[(i + 1) % p.length]].map(b => {
  const t = Math.min(0.45, r / Math.hypot(b[0] - a[0], b[1] - a[1])); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t] as const
}))
const line = ([x, y]: Vec, [u, v]: Vec, w = 0.014): Poly => { const l = Math.hypot(u - x, v - y) / w * 2, nx = (y - v) / l, ny = (u - x) / l; return [[x - nx, y - ny], [u - nx, v - ny], [u + nx, v + ny], [x + nx, y + ny]] }
const circle = (x: number, y: number, r: number, n = 12): Poly => Array.from({ length: n }, (_, i) => [x + Math.cos(i / n * Math.PI * 2) * r, y + Math.sin(i / n * Math.PI * 2) * r])
/** Half widths `w0` at t0 and `w1` at t1. */
const trapezoid = (t0: number, t1: number, w0: number, w1 = w0): Poly => [[t0, -w0], [t1, -w1], [t1, w1], [t0, w0]]
const block = (t0: number, t1: number, z0: number, z1: number): Poly => [[t0, z0], [t1, z0], [t1, z1], [t0, z1]]

interface Hull {
  poly: Poly
  /** Half the width, a straight line in y between `levels`. */
  half: (x: number, y: number) => number
  levels?: number[]
  arches?: { x: number; y: number; r: number }[]
  /** More places to slice it, where the width curves. */
  xs?: number[]
  /** Where the top sits below the silhouette, because something else reaches up to it. */
  sunk?: (x: number) => number
  bed?: { from: number; to: number; floor: number }
  /** How many slices to an arch. */
  arcs?: number
  colour: (x: number, y: number, part: 'side' | 'top' | 'bed') => Swatch
}
const CHAMFER = 0.04

/** A solid with exactly the side profile of `poly`, as wide as `half` says at each point. */
class Shell {
  readonly hull: Hull
  private xs: number[]
  constructor(hull: Hull) {
    this.hull = hull
    const step = hull.bed ? [hull.bed.from, hull.bed.from + 1e-4, hull.bed.to - 1e-4, hull.bed.to] : []
    const arcs = (hull.arches ?? []).flatMap(({ x, r }) => {
      const n = hull.arcs ?? 12
      return [x - r - 1e-4, ...Array.from({ length: n + 1 }, (_, i) => x - Math.cos(i / n * Math.PI) * r), x + r + 1e-4]
    })
    const all = [...hull.poly.map(p => p[0]), ...hull.xs ?? [], ...step, ...arcs].sort((a, b) => a - b)
    this.xs = all.filter((x, i) => !i || x - all[i - 1] > 5e-5)
  }
  /** The bottom and top of the profile at x. */
  span(x: number): Span {
    const { poly, arches = [], sunk } = this.hull
    let lo = Infinity, hi = -Infinity
    poly.forEach((a, i) => {
      const b = poly[(i + 1) % poly.length]
      if (x < Math.min(a[0], b[0]) - 1e-9 || x > Math.max(a[0], b[0]) + 1e-9) return
      const ys = a[0] === b[0] ? [a[1], b[1]] : [a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0])]
      lo = Math.min(lo, ...ys); hi = Math.max(hi, ...ys)
    })
    if (sunk) hi = Math.max(lo, hi - sunk(x))
    for (const { x: ax, y, r } of arches) if (Math.abs(x - ax) < r) lo = Math.max(lo, Math.min(hi - 0.05, y + Math.sqrt(r * r - (x - ax) ** 2)))
    return [lo, hi]
  }
  /** One slice: y and z from the sill up the side, then across the top to the middle. */
  private ring(x: number) {
    const { half, levels = [], bed } = this.hull, [lo, hi] = this.span(x), c = Math.min(CHAMFER, (hi - lo) / 2), shoulder = hi - c
    const edge = Math.max(0, half(x, shoulder) - c), open = bed && x > bed.from + 5e-5 && x < bed.to - 5e-5, inner = edge * (bed ? 0.9 : 0.6), floor = open ? Math.max(bed.floor, lo + 0.03) : hi
    return [...[lo, ...levels.map(y => Math.min(shoulder, Math.max(lo, y))), shoulder].map(y => [y, half(x, y)]), [hi, edge], [hi, inner], [floor, inner], [floor, 0]]
  }
  geometry() {
    const { colour, levels = [], bed } = this.hull, at: number[] = [], uv: number[] = []
    const quad = (swatch: Swatch, a: V3, b: V3, c: V3, d: V3) => {
      for (const [p, q, r] of [[a, b, c], [a, c, d]]) {
        if (new Vector3(...q).sub(new Vector3(...p)).cross(new Vector3(...r).sub(new Vector3(...p))).length() < 1e-7) continue
        at.push(...p, ...q, ...r)
        for (let i = 0; i < 6; i++) uv.push((NAMES.indexOf(swatch) + 0.5) / NAMES.length)
      }
    }
    const sides = levels.length + 1
    const rings = this.xs.map(x => this.ring(x).map(([y, z]): V3 => [x, y, z]))
    rings.slice(1).forEach((b, i) => {
      const a = rings[i], x = (a[0][0] + b[0][0]) / 2
      for (let j = 0; j < a.length - 1; j++) {
        const four = [a[j], b[j], b[j + 1], a[j + 1]] as [V3, V3, V3, V3]
        const swatch = colour(x, (four[0][1] + four[1][1] + four[2][1] + four[3][1]) / 4, j < sides ? 'side' : bed && j > sides && x > bed.from && x < bed.to ? 'bed' : 'top')
        quad(swatch, ...four); quad(swatch, ...flip(four) as typeof four)
      }
      const [a1, b1] = flip([b[0], a[0]])
      quad('trim', a1, b1, b[0], a[0])
    })
    for (const [ring, end] of [[rings[0], 0], [rings.at(-1)!, 1]] as const) {
      for (let j = 0; j < sides + 1; j++) {
        const [q1, q0] = flip([ring[j], ring[j + 1]])
        const four = [q0, ring[j], ring[j + 1], q1] as [V3, V3, V3, V3]
        quad(colour(ring[0][0], (ring[j][1] + ring[j + 1][1]) / 2, 'side'), ...(end ? four.reverse() as typeof four : four))
      }
    }
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute(at, 3))
    g.setAttribute('uv', new Float32BufferAttribute(uv, 2))
    return toCreasedNormals(g, 0.55)
  }
  /** Lays a shape seen from the side onto both flanks, following their curves. */
  decal(kit: Kit, swatch: Swatch, shape: Poly, out = 0.006) {
    const { half, levels = [] } = this.hull, rows = [-Infinity, ...levels, Infinity]
    for (let i = 1; i < this.xs.length; i++) for (let j = 1; j < rows.length; j++) {
      const [x0, x1] = [this.xs[i - 1], this.xs[i]]
      const cell = clip(clip(clip(clip(ccw(shape), 0, x0, 1), 0, x1, -1), 1, rows[j - 1], 1), 1, rows[j], -1)
      if (cell.length < 3 || Math.abs(area(cell)) < 1e-6) continue
      kit.faces(swatch, cell.map(([x, y]): V3 => { const t = (x - x0) / (x1 - x0); return [x, y, half(x0, y) * (1 - t) + half(x1, y) * t + out] }))
    }
  }
}

/** Lays a shape onto an edge of the silhouette that runs from p to q (anticlockwise). Its points are metres along the edge, then z. */
function panel(kit: Kit, swatch: Swatch, p: Vec, q: Vec, shape: Poly, out = 0.005) {
  const l = Math.hypot(q[0] - p[0], q[1] - p[1]), dx = (q[0] - p[0]) / l, dy = (q[1] - p[1]) / l
  kit.face(swatch, ccw(shape).map(([t, z]): V3 => [p[0] + dx * t + dy * out, p[1] + dy * t - dx * out, z]))
}
/** The same shape on the left and the right. */
function panels(kit: Kit, swatch: Swatch, p: Vec, q: Vec, shape: Poly, out?: number) {
  panel(kit, swatch, p, q, shape, out); panel(kit, swatch, p, q, shape.map(([t, z]) => [t, -z] as const), out)
}

/** A pair of wheels on one axle, turning about z. */
function axle(r: number, width: number, outer: number, spokes: number, rim: Swatch = 'alloy') {
  const kit = new Kit(), w = width / 2, z = outer - w
  for (const side of [0, Math.PI]) {
    const add = (swatch: Swatch, g: BufferGeometry) => kit.add(swatch, g.translate(0, 0, z).rotateY(side))
    add('rubber', new LatheGeometry([[0.1, -w], [0.94, -w], [1, -w * 0.7], [1, w * 0.7], [0.94, w], [0.7, w], [0.66, w - 0.03]].map(([x, y]) => new Vector2(x * r, y)), 22).rotateX(Math.PI / 2))
    add(spokes ? 'gap' : rim, new CylinderGeometry(r * 0.68, r * 0.68, 0.02, 22).rotateX(Math.PI / 2).translate(0, 0, w - 0.035))
    add(rim, new LatheGeometry([[0.6, w - 0.02], [0.7, w + 0.002]].map(([x, y]) => new Vector2(x * r, y)), 22).rotateX(Math.PI / 2))
    for (let i = 0; i < spokes; i++) add(rim, new BoxGeometry(r * Math.min(0.2, 0.9 / spokes), r * 0.6, 0.025).translate(0, r * 0.34, w - 0.018).rotateZ(i / spokes * Math.PI * 2))
    if (!spokes) for (let i = 0; i < 6; i++) add('gap', new CylinderGeometry(r * 0.09, r * 0.09, 0.02, 8).rotateX(Math.PI / 2).translate(0, r * 0.46, w - 0.032).rotateZ(i / 6 * Math.PI * 2))
    add(spokes ? rim : 'trim', new CylinderGeometry(r * 0.16, r * 0.2, 0.05, 10).rotateX(Math.PI / 2).translate(0, 0, w - 0.018))
  }
  return kit.merge()
}

interface Style {
  /** Half the width of the roof. */
  roof: number
  windows: Span[]
  /** Shut lines. */
  doors: number[]
  handles: number[]
  spokes: number
  lamp: 'round' | 'slim' | 'block' | 'tall'
  grille: { width: number; from: number; to: number; bars?: number; chrome?: boolean }
  clad?: boolean
  rails?: boolean
  chrome?: boolean
}
const STYLES: Record<CarType, Style> = {
  city: { roof: 0.7, windows: [[0.5, 1.16], [1.25, 2.62]], doors: [1.2, 2.44], handles: [1.38], spokes: 4, lamp: 'round', grille: { width: 0.34, from: 0.5, to: 0.66 } },
  hatch: { roof: 0.68, windows: [[0.56, 1.66], [1.75, 2.9]], doors: [1.1, 1.7, 2.74], handles: [1.2, 1.88], spokes: 5, lamp: 'block', grille: { width: 0.44, from: 0.56, to: 0.88 } },
  saloon: { roof: 0.67, windows: [[1.12, 2.02], [2.11, 3.3]], doors: [1.47, 2.06, 3.16], handles: [1.58, 2.24], spokes: 8, lamp: 'slim', chrome: true, grille: { width: 0.34, from: 0.42, to: 0.94, bars: 5, chrome: true } },
  estate: { roof: 0.69, windows: [[0.36, 1.2], [1.29, 2.14], [2.23, 3.44]], doors: [1.53, 2.18, 3.26], handles: [1.64, 2.36], spokes: 5, lamp: 'slim', rails: true, chrome: true, grille: { width: 0.42, from: 0.52, to: 0.9, bars: 3 } },
  suv: { roof: 0.72, windows: [[0.34, 1.08], [1.18, 2.02], [2.12, 3.2]], doors: [1.52, 2.07, 3.04], handles: [1.63, 2.24], spokes: 6, lamp: 'block', clad: true, rails: true, grille: { width: 0.44, from: 0.36, to: 0.92, bars: 6, chrome: true } },
  sports: { roof: 0.6, windows: [[1.0, 1.36], [1.45, 2.95]], doors: [1.42, 2.86], handles: [1.56], spokes: 10, lamp: 'slim', grille: { width: 0.56, from: 0.06, to: 0.44 } },
  pickup: { roof: 0.7, windows: [[2.16, 2.78], [2.87, 3.8]], doors: [2.06, 2.82, 3.64], handles: [2.2, 2.98], spokes: 6, lamp: 'block', clad: true, grille: { width: 0.5, from: 0.3, to: 0.94, bars: 3, chrome: true } },
  van: { roof: 0.79, windows: [[3.12, 4.2]], doors: [1.62, 3.02, 3.98], handles: [2.84, 3.2], spokes: 0, lamp: 'tall', grille: { width: 0.46, from: 0.4, to: 0.86, bars: 2 } },
}

/** Everything but the wheels. x = 0 is the rear bumper, as in the spec. `far` leaves out what can't be seen from across the yard. */
function carBody(type: CarType, far = false) {
  const spec: CarSpec = CARS[type], style = STYLES[type], kit = new Kit()
  const { length: L, height: H, wheel, body, cabin } = spec, [[tailBase, belt], [frontBase], [frontRoof], [rearRoof]] = cabin
  const clear = body[0][1], nose = body[3][1], crease = clear + (belt - clear) * 0.52, sill = clear + (style.clad ? 0.17 : 0.07), axles = [L - spec.overhang - spec.wheelbase, L - spec.overhang]
  const arch = wheel + 0.045
  const bed = type === 'pickup' ? { from: 0.07, to: tailBase - 0.05, floor: 0.72 } : undefined
  const wing = type === 'sports'

  const plan = (x: number) => 1 - 0.19 * Math.max(0, 1 - (L - x) / 0.55) ** 2 - 0.1 * Math.max(0, 1 - x / 0.4) ** 2
  const flare = (x: number) => 0.022 * Math.max(0, ...axles.map(a => 1 - (Math.abs(x - a) / (arch + 0.14)) ** 2))
  const lower = new Shell({
    poly: body, bed, arcs: far ? 6 : 12, levels: [sill, crease], arches: axles.map(x => ({ x, y: wheel, r: arch })), xs: far ? [0.4, L - 0.42] : [0.2, 0.3, 0.4, L - 0.22, L - 0.3, L - 0.42, L - 0.55, ...axles.flatMap(a => [a - arch - 0.14, a + arch + 0.14]), ...wing ? [0.44, 0.45] : []],
    half: (x, y) => plan(x) * (y < crease ? 0.88 - 0.035 * (crease - y) / (crease - clear) : 0.88 - 0.03 * (y - crease) / (belt - crease)) + flare(x) * Math.min(1, Math.max(0, (belt - y) / (belt - crease))),
    sunk: wing ? x => x < 0.445 ? 0.075 : 0 : undefined,
    colour: (_, y, part) => part === 'bed' || y < sill ? 'trim' : 'paint',
  })
  kit.shell(lower)
  const railed = style.rails ? 0.05 : 0, base = type === 'van' ? 0.835 : 0.815
  const upper = new Shell({
    poly: cabin, half: (_, y) => base + (style.roof - base) * (y - belt) / (H - belt), sunk: x => x > rearRoof - 1e-6 && x < frontRoof + 1e-6 ? railed : 0,
    colour: (_, y) => type === 'city' && y > H - 0.12 ? 'accent' : 'paint',
  })
  kit.shell(upper)
  // The insides, so that you can't see through under the arches.
  kit.box('gap', [0.3, L - 0.35], [clear + 0.01, Math.min(0.66, nose - 0.1)], [-0.6, 0.6])
  for (const x of axles) kit.faces('gap', circle(x, wheel, arch, 24).slice(0, 13).map(([u, v]): V3 => [u, Math.min(v, lower.span(x)[0] + 0.02), 0.61]))

  // Glass. The pillars are the paint left showing between the panes.
  const side = inset(cabin, 0.055)
  for (const [x0, x1] of style.windows) upper.decal(kit, 'glass', soften(clip(clip(side, 0, x0, 1), 0, x1, -1), 0.05))
  const w = (y: number) => upper.hull.half(0, y) - 0.085, slope = Math.hypot(frontBase - frontRoof, H - belt), back = Math.hypot(rearRoof - tailBase, H - belt)
  panel(kit, 'glass', [frontBase, belt], [frontRoof, H], soften(trapezoid(0.05, slope - 0.06, w(belt), w(H)), 0.06))
  if (type === 'van') for (const z of [-1, 1]) panel(kit, 'glass', [rearRoof, H], [tailBase, belt], soften(block(0.14, 0.62, z * 0.36 - 0.28, z * 0.36 + 0.28), 0.05))
  else panel(kit, 'glass', [rearRoof, H], [tailBase, belt], soften(trapezoid(0.09, back - 0.05, w(H) - 0.02, w(belt) - 0.04), 0.06))
  if (far) return kit.merge()
  if (style.chrome) upper.decal(kit, 'chrome', [[style.windows[0][0] - 0.1, belt + 0.02], [style.windows.at(-1)![1] + 0.04, belt + 0.02], [style.windows.at(-1)![1] + 0.02, belt + 0.045], [style.windows[0][0] - 0.08, belt + 0.045]], 0.008)

  // Doors, handles and mirrors.
  for (const x of style.doors) lower.decal(kit, 'gap', line([x, Math.max(sill + 0.02, lower.span(x)[0] + (style.clad ? 0.1 : 0.04))], [x, belt - 0.03]))
  lower.decal(kit, 'gap', line([Math.max(style.doors[0], axles[0] + arch + 0.03), sill + 0.02], [Math.min(style.doors.at(-1)!, axles[1] - arch - 0.03), sill + 0.02], 0.012))
  for (const x of style.handles) lower.decal(kit, style.chrome ? 'chrome' : 'trim', [[x, belt - 0.12], [x + 0.17, belt - 0.12], [x + 0.17, belt - 0.085], [x, belt - 0.085]], 0.016)
  const mirror = frontBase - 0.2 * (frontBase - frontRoof) / (H - belt) - 0.1
  kit.boxes('paint', [mirror - 0.05, mirror + 0.05], [belt + 0.05, belt + 0.17], [0.86, 1]).boxes('glass', [mirror - 0.055, mirror - 0.05], [belt + 0.065, belt + 0.155], [0.875, 0.985])
    .boxes('amber', [mirror + 0.03, mirror + 0.055], [belt + 0.09, belt + 0.12], [0.9, 1.004])

  // The front, from the bumper up.
  const p = body[2], q = body[3], face = Math.hypot(q[0] - p[0], q[1] - p[1]), { grille } = style
  const front = (swatch: Swatch, shape: Poly, out?: number) => panel(kit, swatch, p, q, shape, out), pair = (swatch: Swatch, shape: Poly, out?: number) => panels(kit, swatch, p, q, shape, out)
  const [g0, g1] = [grille.from * face, grille.to * face]
  if (grille.chrome) front('chrome', soften(trapezoid(g0 - 0.018, g1 + 0.015, grille.width + 0.015, grille.width + 0.03), 0.04), 0.003)
  front('gap', soften(trapezoid(g0, g1, grille.width, grille.width + 0.015), 0.035))
  for (let i = 0; i < (grille.bars ?? 0); i++) {
    if (type === 'suv') front('chrome', block(g0 + 0.02, g1 - 0.02, (i - 2.5) * 0.14 - 0.022, (i - 2.5) * 0.14 + 0.022), 0.008)
    else { const t = g0 + (g1 - g0) * (i + 0.5) / grille.bars!; front(grille.chrome ? 'chrome' : 'alloy', trapezoid(t - 0.009, t + 0.009, grille.width - 0.03), 0.008) }
  }
  if (type === 'hatch') front('red', trapezoid(g0 + 0.012, g0 + 0.03, grille.width - 0.03), 0.008)
  front('plate', trapezoid(0.012, 0.012 + Math.min(0.1, face * 0.32), 0.24), 0.01)
  front('gap', trapezoid(0.035, 0.012 + Math.min(0.1, face * 0.32) - 0.023, 0.18), 0.0105)
  const lamps: Record<Style['lamp'], Poly> = {
    round: circle(face * 0.62, 0.5, 0.12, 16), slim: [[face * 0.6, 0.42], [face * 0.95, 0.45], [face * 0.95, 0.71], [face * 0.66, 0.71]],
    block: block(face * 0.5, face * 0.94, grille.width + 0.05, 0.71), tall: block(face * 0.4, face * 0.95, 0.5, 0.71),
  }
  const lamp = lamps[style.lamp], round = style.lamp === 'round'
  pair(round ? 'chrome' : 'gap', round ? circle(face * 0.62, 0.5, 0.145, 16) : inset(lamp, -0.02), 0.003)
  pair('head', round ? lamp : soften(lamp, 0.025), 0.007)
  if (round) pair('glass', circle(face * 0.62, 0.5, 0.045, 10), 0.009)
  pair('amber', round ? circle(face * 0.2, 0.62, 0.04, 10) : block(lamp[0][0] - 0.065, lamp[0][0] - 0.025, 0.52, 0.71), 0.008)
  // The lamps wrap round the corners, so that they show from the side.
  const eye = nose - 0.035, deep = round ? 0.07 : Math.min(0.17, face * 0.42)
  if (!round) {
    lower.decal(kit, 'gap', [[L - 0.31, eye - 0.05], [L - 0.2, eye - deep - 0.065], [L - 0.04, eye - deep - 0.065], [L - 0.05, eye + 0.012], [L - 0.29, eye + 0.012]], 0.004)
    lower.decal(kit, 'head', [[L - 0.29, eye - 0.04], [L - 0.2, eye - deep], [L - 0.045, eye - deep], [L - 0.055, eye], [L - 0.28, eye]], 0.008)
  }
  lower.decal(kit, 'amber', round ? circle(L - 0.42, crease + 0.04, 0.035, 10) : [[L - 0.19, eye - deep - 0.055], [L - 0.04, eye - deep - 0.055], [L - 0.04, eye - deep - 0.012], [L - 0.205, eye - deep - 0.012]], 0.009)

  // The bonnet.
  const bonnet = Math.hypot(q[0] - frontBase, belt - nose), hood = (swatch: Swatch, shape: Poly, out?: number) => panels(kit, swatch, q, [frontBase, belt], shape, out)
  hood('gap', block(0.05, bonnet - 0.08, 0.6, 0.612), 0.004); hood('gap', block(0.04, 0.052, 0, 0.61), 0.004)
  hood('trim', block(bonnet - 0.08, bonnet - 0.005, 0, 0.74), 0.004)

  // The back.
  const r = [body[6], body[7]] as const, drop = r[0][1] - r[1][1], rear = (swatch: Swatch, shape: Poly, out?: number) => panels(kit, swatch, ...r, shape, out)
  const from = wing ? 0.1 : 0.05, upright = type === 'van' || type === 'pickup' || type === 'suv' || type === 'estate'
  if (wing) rear('gap', block(from - 0.015, from + 0.115, 0, 0.76), 0.004)
  // Red, amber and white: stacked up the corners of tall cars, and side by side on low ones.
  const stack: [Swatch, number, number][] = upright ? [['tail', 0, drop * 0.34], ['amber', drop * 0.355, drop * 0.47], ['reverse', drop * 0.485, drop * 0.58]] : [['tail', 0, 0.105], ['amber', 0.12, 0.17]]
  for (const [swatch, t0, t1] of stack) {
    rear(swatch, block(from + t0, from + t1, upright ? 0.63 : 0.5, 0.775), 0.007)
    const y = body[6][1] - from, reach = upright ? 0.09 : 0.2
    if (swatch !== 'reverse') lower.decal(kit, swatch, [[0, y - t1], [reach * 0.7, y - t1], [reach, y - t0], [0, y - t0]], 0.007)
  }
  if (!upright) rear('reverse', block(from + 0.02, from + 0.085, 0.37, 0.48), 0.007)
  panel(kit, 'trim', ...r, trapezoid(drop - 0.1, drop - 0.005, 0.72, 0.7), 0.006)
  const plate = Math.min(drop - 0.12, wing ? 0.36 : drop * 0.6)
  panel(kit, 'plate', ...r, trapezoid(plate - 0.1, plate, 0.26), 0.008); panel(kit, 'gap', ...r, trapezoid(plate - 0.075, plate - 0.025, 0.2), 0.0085)

  // What makes each type itself.
  if (style.clad) for (const x of axles) for (let i = 0; i < 10; i++) {
    const at = (k: number, rr: number): Vec => [x - Math.cos(k / 10 * Math.PI) * rr, Math.min(belt - 0.05, wheel + Math.sin(k / 10 * Math.PI) * rr)]
    lower.decal(kit, 'trim', [at(i, arch), at(i + 1, arch), at(i + 1, arch + 0.075), at(i, arch + 0.075)], 0.012)
  }
  if (style.rails) {
    const z = style.roof - 0.09
    kit.boxes('trim', [rearRoof + 0.02, frontRoof - 0.02], [H - 0.024, H], [z - 0.02, z + 0.02])
    for (const t of [0.03, 0.5, 0.97]) { const x = rearRoof + (frontRoof - rearRoof) * t; kit.boxes('trim', [x - 0.04, x + 0.04], [H - 0.06, H - 0.02], [z - 0.02, z + 0.02]) }
  }
  const roof = (swatch: Swatch, shape: Poly, out = 0.004) => panel(kit, swatch, [frontRoof, H - railed], [rearRoof, H - railed], shape, out)
  if (type === 'saloon' || type === 'suv' || type === 'hatch') roof('glass', soften(trapezoid(0.12, 0.72, 0.48), 0.05))
  if (type === 'hatch' || type === 'estate') panel(kit, 'trim', [rearRoof, H], [tailBase, belt], trapezoid(0.005, 0.065, w(H) + 0.02), 0.009)
  if (wing) {
    // Racing stripes, louvres and a wing that reaches exactly as high as the silhouette.
    for (const z of [0.17, -0.17]) {
      panel(kit, 'accent', q, [frontBase, belt], block(0.02, bonnet - 0.08, z - 0.09, z + 0.09), 0.006)
      roof('accent', block(0.01, frontRoof - rearRoof - 0.01, z - 0.09, z + 0.09))
    }
    kit.boxes('trim', [0.06, 0.24], [body[6][1] - 0.08, body[6][1] - 0.03], [0.5, 0.54]).box('paint', [0.005, 0.3], [body[6][1] - 0.034, body[6][1] - 0.002], [-0.78, 0.78])
    kit.boxes('paint', [0.005, 0.32], [body[6][1] - 0.075, body[6][1] + 0.002], [0.78, 0.805])
    lower.decal(kit, 'gap', [[1.24, 0.42], [1.4, 0.38], [1.4, 0.6], [1.3, 0.62]])
  }
  if (type === 'van') {
    // Pressed panels and the sliding door's rail.
    for (const [x0, x1] of [[0.24, 1.52], [1.7, 2.94]]) for (const [a, b] of [[[x0, belt + 0.12], [x1, belt + 0.12]], [[x1, belt + 0.12], [x1, H - 0.16]], [[x1, H - 0.16], [x0, H - 0.16]], [[x0, H - 0.16], [x0, belt + 0.12]]] as [Vec, Vec][]) upper.decal(kit, 'gap', line(a, b, 0.016))
    for (const x of [1.62, 3.02]) upper.decal(kit, 'gap', line([x, belt], [x, H - 0.07]))
    lower.decal(kit, 'trim', line([0.5, belt - 0.06], [1.62, belt - 0.06], 0.035), 0.01)
    lower.decal(kit, 'trim', line([1.5, crease - 0.1], [2.98, crease - 0.1], 0.07), 0.01)
    rear('gap', block(0, drop - 0.1, 0, 0.008)); panel(kit, 'gap', [rearRoof, H], [tailBase, belt], trapezoid(0.05, back, 0.008), 0.006)
  }
  if (type === 'pickup') {
    for (let i = 0; i < 5; i++) kit.box('slot', [0.1, tailBase - 0.07], [0.71, 0.735], [-0.55 + i * 0.25, -0.45 + i * 0.25])
    panel(kit, 'trim', ...r, trapezoid(0.03, 0.08, 0.14), 0.009)
  }
  if (style.clad) panel(kit, 'alloy', body[1], body[2], trapezoid(0.03, 0.2, 0.4, 0.5), 0.006) // skid plate
  if (!style.clad && type !== 'van') kit.rods('chrome', 0.032, [0.055, clear + 0.115, wing ? 0.3 : 0.48], [0.3, clear + 0.115, wing ? 0.3 : 0.48], 10)
  return kit.merge()
}

const carAxle = (type: CarType) => axle(CARS[type].wheel, 0.2, 0.89, STYLES[type].spokes)

/** A simpler car in one piece, for the rows of parked stock, with its own patch of shade. Its origin is on the ground under its middle. */
export function parkedCar(type: CarType) {
  const { length, overhang, wheelbase, wheel } = CARS[type], front = length - overhang, body = carBody(type, true).translate(-length / 2, 0, 0), kit = new Kit()
  for (const x of [front, front - wheelbase]) for (const z of [0.78, -0.78]) {
    const at = (w: number): [V3, V3] => [[x - length / 2, wheel, z - w], [x - length / 2, wheel, z + w]]
    kit.rod('rubber', wheel, ...at(0.1), 14).rod('alloy', wheel * 0.62, ...at(0.108), 10)
  }
  const u = length / 2 + 0.12
  kit.face('gap', [[-u, 0.012, 1.02], [u, 0.012, 1.02], [u, 0.012, -1.02], [-u, 0.012, -1.02]])
  return mergeGeometries([body, kit.merge()])
}

const spin = new Matrix4(), size = new Vector3()

export class CarModel {
  readonly root = new Group()
  private skin: Skin
  private car = new Group() // pitches about the rear wheel, which leaves the root's heading free
  private body: Mesh
  private wheels: InstancedMesh
  private spec: CarSpec
  private turned = 0
  private dented = 0
  private smooth: Record<'position' | 'normal', Float32Array>

  constructor(type: CarType, paint: number) {
    this.spec = CARS[type]
    this.skin = new Skin({ paint, accent: paint === PAINTS[3] ? 0x23272d : 0xf4f3ee })
    const g = carBody(type).translate(this.spec.overhang + this.spec.wheelbase - this.spec.length, 0, 0)
    this.smooth = { position: g.attributes.position.array.slice() as Float32Array, normal: g.attributes.normal.array.slice() as Float32Array }
    this.body = new Mesh(g, this.skin.material)
    this.wheels = new InstancedMesh(carAxle(type), this.skin.material, 2)
    this.wheels.frustumCulled = false
    for (const m of [this.body, this.wheels]) m.castShadow = m.receiveShadow = true
    this.car.add(this.body, this.wheels)
    this.root.add(this.car)
    this.roll(0)
  }
  pose(x: number, y: number, angle: number) {
    this.root.position.x = x; this.root.position.y = y
    this.car.rotation.z = angle
  }
  roll(distance: number) {
    this.turned = (this.turned - distance / this.spec.wheel) % (Math.PI * 2)
    for (let i = 0; i < 2; i++) this.wheels.setMatrixAt(i, spin.makeRotationZ(this.turned).setPosition(i * this.spec.wheelbase, this.spec.wheel, 0))
    this.wheels.instanceMatrix.needsUpdate = true
  }
  lights({ indicator, brake, reverse, head }: Record<'indicator' | 'brake' | 'reverse' | 'head', boolean>) {
    this.skin.light('amber', +indicator)
    this.skin.light('tail', brake ? 1 : head ? 0.16 : 0)
    this.skin.light('reverse', +reverse)
    this.skin.light('head', +head)
  }
  /** Crumples the bumpers, one corner at a time. Always inwards, so the silhouette never grows. */
  dents(n: number) {
    n = Math.min(n, 6)
    if (n === this.dented) return
    this.dented = n
    const { position, normal } = this.body.geometry.attributes, { length, overhang, wheelbase, body } = this.spec, tail = overhang + wheelbase - length
    position.array.set(this.smooth.position); normal.array.set(this.smooth.normal)
    const v = new Vector3(), at = new Vector3(), corners = [0, 1, 2].map(() => new Vector3())
    for (let i = 0; i < n; i++) {
      const front = i % 2 === 0, dir = front ? -1 : 1, y = body[0][1] + 0.3
      at.set(front ? tail + length : tail, y, [0.6, -0.55, -0.6, 0.55, 0, 0][i])
      for (let t = 0; t < position.count; t += 3) {
        let moved = false
        corners.forEach((c, k) => {
          v.fromBufferAttribute(position, t + k)
          const push = Math.max(0, 1 - v.distanceTo(at) / 0.62) * (0.16 + 0.07 * Math.sin(v.y * 47 + v.z * 31))
          if (push > 0) { moved = true; v.x += dir * push; v.z *= 1 - push * 0.6; position.setXYZ(t + k, v.x, v.y, v.z) }
          c.copy(v)
        })
        if (!moved) continue
        v.copy(corners[1]).sub(corners[0]).cross(corners[2].sub(corners[0])).normalize()
        for (let k = 0; k < 3; k++) normal.setXYZ(t + k, v.x, v.y, v.z)
      }
    }
    position.needsUpdate = normal.needsUpdate = true
  }
  dispose() {
    this.root.removeFromParent()
    this.body.geometry.dispose(); this.wheels.geometry.dispose(); this.wheels.dispose(); this.skin.dispose()
  }
}

const WIDE = 1.25 // half the width of a deck
const TRACK: Span = [0.44, 1.08]
const RAM_Z = 1.34 // the rams stand outside the decks
/** Where the upper deck's rams hold it: the front one behind its front end and the rear one ahead of its rear edge, this far below its surface. */
const FRONT_PIN = -0.42, REAR_PIN = 3.9, PIN_Y = -0.075
/** Where the nose ram holds a headrack, ahead of its rear end. */
const NOSE_PIN = 2.3
/** The ramps fold a little past upright, leaning away from the load. */
const UP = -1.46

/** Two open wheel tracks between side rails. The wheels stand on `y`. */
function deck(kit: Kit, x0: number, x1: number, y = 0) {
  const { thick } = RIG, bays = Math.round((x1 - x0) / 1.15)
  kit.boxes('rail', [x0, x1], [y - thick, y + 0.025], [1.12, WIDE]).boxes('deck', [x0, x1], [y - 0.045, y], TRACK).boxes('rail', [x0, x1], [y - 0.09, y + 0.015], [0.41, 0.44])
  for (let i = 0; i <= bays; i++) { const x = x0 + 0.05 + (x1 - x0 - 0.1) * i / bays; kit.box('rail', [x - 0.05, x + 0.05], [y - thick, y - 0.045], [-1.12, 1.12]) }
  for (let x = x0 + 0.12; x < x1 - 0.1; x += 0.17) kit.faces('slot', [[x, y + 0.003, 1], [x + 0.06, y + 0.003, 1], [x + 0.06, y + 0.003, 0.52], [x, y + 0.003, 0.52]])
  for (let x = x0 + 0.5; x < x1; x += 2) kit.faces('amber', [[x, y - 0.09, WIDE + 0.003], [x + 0.12, y - 0.09, WIDE + 0.003], [x + 0.12, y - 0.045, WIDE + 0.003], [x, y - 0.045, WIDE + 0.003]])
}

function cab(kit: Kit, { length, cab: top, joint }: Kind) {
  const x0 = length + 0.3, x1 = length + RIG.cab, axis = x1 - 1
  const poly: Poly = [[x0, 0.42], [x1 - 0.12, 0.42], [x1, 0.56], [x1, 1.5], [x1 - 0.28, top - 0.24], [x1 - 0.55, top], [x0 + 0.14, top], [x0, top - 0.12]]
  const shell = new Shell({
    poly, levels: [0.62, 1.5], arches: [{ x: axis, y: 0.46, r: 0.56 }], xs: [x1 - 0.04, x1 - 0.1, x1 - 0.2, x1 - 0.34, x0 + 0.1],
    half: (x, y) => 1.24 - 0.2 * Math.max(0, 1 - (x1 - x) / 0.34) ** 2 - 0.03 * Math.max(0, 1 - (x - x0) / 0.1) - (y > 1.5 ? 0.09 * (y - 1.5) : y < 0.62 ? 0.12 * (0.62 - y) : 0),
    colour: (_, y) => y < 0.62 ? 'trim' : 'paint',
  })
  kit.shell(shell).box('gap', [x0 + 0.1, x1 - 0.2], [0.46, 1], [-0.75, 0.75])
  const door: Span = [x0 + 0.62, x1 - 0.22]
  // A white band that sweeps up the side.
  shell.decal(kit, 'accent', [[x0, 0.86], [x0 + 0.5, 0.86], [x0 + 0.5, 1], [x0, 1]], 0.004)
  shell.decal(kit, 'accent', [[x0 + 0.5, 0.86], [x0 + 1.2, 1.28], [x0 + 1.2, 1.42], [x0 + 0.5, 1]], 0.004)
  shell.decal(kit, 'accent', [[x0 + 1.2, 1.28], [x1, 1.28], [x1, 1.42], [x0 + 1.2, 1.42]], 0.004)
  shell.decal(kit, 'glass', soften([[door[0] + 0.08, 1.56], [x1 - 0.16, 1.56], [x1 - 0.36, 2.52], [door[0] + 0.08, 2.52]], 0.07))
  shell.decal(kit, 'glass', soften([[x0 + 0.16, 1.7], [x0 + 0.5, 1.7], [x0 + 0.5, 2.5], [x0 + 0.16, 2.5]], 0.07))
  for (const x of door) shell.decal(kit, 'gap', line([x, x === door[0] ? 0.98 : 1], [x, x === door[0] ? 2.62 : 1.5], 0.018))
  shell.decal(kit, 'gap', line([door[0], 2.62], [x1 - 0.4, 2.62], 0.018))
  shell.decal(kit, 'chrome', [[door[0] + 0.06, 1.12], [door[0] + 0.28, 1.12], [door[0] + 0.28, 1.17], [door[0] + 0.06, 1.17]], 0.02)
  for (let i = 0; i < 10; i++) {
    const at = (k: number, r: number): Vec => [axis - Math.cos(k / 10 * Math.PI) * r, 0.46 + Math.sin(k / 10 * Math.PI) * r]
    shell.decal(kit, 'trim', [at(i, 0.56), at(i + 1, 0.56), at(i + 1, 0.64), at(i, 0.64)], 0.02)
  }
  // The front.
  const p: Vec = [x1, 0.56], q: Vec = [x1, 1.5], roof: Vec = [x1 - 0.28, top - 0.24], glass = Math.hypot(0.28, top - 1.74)
  panel(kit, 'trim', p, q, soften(trapezoid(0, 0.3, 1.04), 0.03)); panel(kit, 'gap', p, q, soften(trapezoid(0.36, 0.86, 0.74, 0.8), 0.05))
  for (let i = 0; i < 4; i++) panel(kit, 'chrome', p, q, trapezoid(0.42 + i * 0.115, 0.45 + i * 0.115, 0.7 + i * 0.015), 0.01)
  panels(kit, 'head', p, q, soften(block(0.07, 0.25, 0.62, 0.98), 0.04), 0.012); panels(kit, 'amber', p, q, block(0.1, 0.22, 0.48, 0.58), 0.012)
  panel(kit, 'plate', p, q, trapezoid(0.1, 0.22, 0.28), 0.012); panel(kit, 'gap', p, q, trapezoid(0.13, 0.19, 0.2), 0.013)
  panel(kit, 'glass', q, roof, soften(trapezoid(0.06, glass - 0.06, 0.98, 0.92), 0.09))
  for (const z of [0.12, -0.72]) panel(kit, 'gap', q, roof, [[0.07, z], [0.09, z], [0.5, z + 0.5], [0.5, z + 0.47]], 0.01) // wipers
  panel(kit, 'trim', roof, [x1 - 0.55, top], trapezoid(0.02, 0.34, 1.0, 0.98), 0.012)
  kit.box('trim', [x1 - 0.32, x1 - 0.06], [top - 0.3, top - 0.25], [-1.02, 1.02]) // visor
  // Mirrors, steps, horns and beacons.
  kit.boxes('trim', [x1 - 0.12, x1 + 0.02], [1.72, 2.24], [1.24, 1.42]).boxes('glass', [x1 - 0.126, x1 - 0.12], [1.76, 2.2], [1.26, 1.4]).boxes('trim', [x1 - 0.1, x1 - 0.04], [2.12, 2.17], [1.05, 1.28])
  kit.boxes('trim', [x0 + 0.02, x0 + 0.42], [0.3, 0.36], [0.95, 1.2]).boxes('trim', [x0 + 0.06, x0 + 0.38], [0.6, 0.64], [1.15, 1.24])
  if (joint && joint.at > length) return // no room for these under a headrack
  kit.rods('chrome', 0.03, [x1 - 1.1, top + 0.05, 0.42], [x1 - 0.62, top + 0.05, 0.42]).rods('chrome', 0.07, [x1 - 0.64, top + 0.05, 0.42], [x1 - 0.6, top + 0.05, 0.42])
  kit.box('trim', [x0 + 0.42, x0 + 0.66], [top - 0.01, top + 0.04], [-0.95, 0.95])
  for (const z of [-0.78, 0.78]) kit.rod('beacon', 0.1, [x0 + 0.54, top + 0.04, z], [x0 + 0.54, top + 0.2, z], 14, 0.075)
}

const DECK_WHEEL = 0.33, CAB_WHEEL = 0.46
/** The axles: three under the back of the front section, two driven, and one that steers. */
const axles = (length: number) => [7.2, 7.98, 8.76, length - 1.64, length - 0.86, length + RIG.cab - 1]
interface Ram { body: Mesh; rod: Mesh }

export class TransporterModel {
  readonly kind: Kind
  readonly root = new Group()
  private skin = new Skin({ paint: 0xd92b2b })
  private lowerDeck = new Group()
  /** The upper deck's sections, from the rear. */
  private sections: Group[] = []
  private ramps = new Group()
  private rams: Partial<Record<Lever, Ram>>
  private wheels: InstancedMesh
  private glow: Record<Lever, number> = { front: 0, rear: 0, lower: 0, ramps: 0, extra: 0 }
  private turned = 0
  private clock = 0
  private flashing = false

  constructor(kind: Kind) {
    this.kind = kind
    const { hinge, floor, thick, ramp } = RIG, { length, joint } = kind, back = length - 13 // how much further forward the cab end is than usual
    this.lowerDeck.position.set(hinge, floor, 0)
    this.root.add(this.lowerDeck, this.ramps)

    // The chassis, the fixed front of the lower deck and the cab.
    const kit = new Kit()
    deck(kit, hinge, length, floor)
    kit.boxes('trim', [hinge + 0.15, length + 0.5], [0.4, 0.655], [0.32, 0.44])
    for (const x of [6.6, 9.6, 10.7 + back, 12.8 + back]) kit.box('trim', [x - 0.05, x + 0.05], [0.45, 0.62], [-1.1, 1.1])
    kit.boxes('trim', [6.72, 9.2], [0.685, 0.71], [0.78, 1.2]).boxes('trim', [10.92 + back, 12.6 + back], [0.685, 0.71], [0.78, 1.2]) // mudguards
    kit.boxes('rubber', [6.71, 6.74], [0.2, 0.7], [0.78, 1.2]).boxes('rubber', [10.9 + back, 10.93 + back], [0.2, 0.7], [0.78, 1.2]).boxes('white', [6.7, 6.712], [0.24, 0.3], [0.8, 1.18])
    kit.boxes('paint', [9.38, 9.98], [0.22, 0.66], [0.8, 1.2]).boxes('trim', [9.42, 9.94], [0.42, 0.44], [1.2, 1.206]).boxes('chrome', [9.62, 9.74], [0.36, 0.39], [1.2, 1.215]) // lockers
    kit.rods('alloy', 0.215, [10.08, 0.44, 0.985], [10.78, 0.44, 0.985], 18)
    for (const x of [10.2, 10.6]) kit.rods('trim', 0.222, [x, 0.44, 0.985], [x + 0.05, 0.44, 0.985], 18)
    if (back) kit.boxes('paint', [11, 12.5], [0.24, 0.66], [0.8, 1.2]).boxes('trim', [11.04, 12.46], [0.44, 0.46], [1.2, 1.206]).boxes('chrome', [11.68, 11.82], [0.38, 0.41], [1.2, 1.215])
    kit.boxes('trim', [6.2, 6.42], [0.36, 0.58], [0.4, RAM_Z + 0.06]).boxes('trim', [12.66 + back, 12.88 + back], [0.16, 0.36], [0.4, RAM_Z + 0.06]).boxes('trim', [12.7 + back, 12.84 + back], [0.3, 0.5], [0.4, 0.6])
    // The headboard: the front stop on the lower deck, and the posts behind the cab.
    kit.boxes('rail', [length + 0.07, length + 0.19], [0.5, kind.cab], [1.02, 1.14]).box('rail', [length + 0.07, length + 0.19], [kind.cab - 0.1, kind.cab], [-1.02, 1.02])
    kit.box('rail', [length, length + 0.07], [floor - 0.1, floor + 0.32], [-1.1, 1.1]).box('red', [length - 0.004, length], [floor + 0.18, floor + 0.28], [-1, 1])
    kit.rod('chrome', 0.055, [length + 0.2, 0.7, -0.75], [length + 0.2, kind.cab + (back ? -0.1 : 0.06), -0.75], 12)
    // The feet of the second pair of upper rams: beside the hinge, or on the posts behind the cab.
    if (joint) back ? kit.boxes('trim', [length + 0.06, length + 0.3], [1.72, 1.94], [1.02, RAM_Z + 0.06]) : kit.boxes('trim', [6.82, 7.02], [0.42, 0.6], [1.1, RAM_Z + 0.06])
    cab(kit, kind)
    this.mesh(this.root, kit)

    // The hinged rear of the lower deck, seen from its hinge.
    const rear = new Kit()
    deck(rear, -hinge, 0)
    rear.box('trim', [-hinge - 0.02, -hinge + 0.02], [-thick, -0.05], [-1.12, 1.12])
    rear.faces('tail', [[-hinge - 0.024, -0.14, 0.78], [-hinge - 0.024, -0.14, 1.1], [-hinge - 0.024, -0.06, 1.1], [-hinge - 0.024, -0.06, 0.78]])
    rear.face('plate', [[-hinge - 0.025, -0.14, -0.26], [-hinge - 0.025, -0.14, 0.26], [-hinge - 0.025, -0.035, 0.26], [-hinge - 0.025, -0.035, -0.26]])
    rear.face('gap', [[-hinge - 0.027, -0.11, -0.2], [-hinge - 0.027, -0.11, 0.2], [-hinge - 0.027, -0.065, 0.2], [-hinge - 0.027, -0.065, -0.2]])
    rear.rods('rail', 0.04, [-hinge + 0.95, -0.07, WIDE], [-hinge + 0.95, -0.07, RAM_Z + 0.06]).boxes('rail', [-hinge + 1.36, -hinge + 1.5], [-0.12, -0.02], [WIDE - 0.02, RAM_Z])
    this.mesh(this.lowerDeck, rear)

    // The upper deck's sections, each seen from its front end.
    const ends = [0, ...(joint ? [joint.at] : []), length].sort((a, b) => a - b)
    ends.slice(1).forEach((end, i) => {
      const upper = new Kit(), run = end - ends[i], group = new Group(), pins = [i === 0 && REAR_PIN - end, end === length && FRONT_PIN, end === joint?.at && (back ? NOSE_PIN - run : -0.1)]
      deck(upper, -run, 0)
      if (i === ends.length - 2) upper.box('rail', [0, 0.06], [-0.1, 0.32], [-1.1, 1.1]).box('red', [-0.004, 0], [0.18, 0.28], [-1, 1])
      else upper.rod('rail', 0.07, [0, -0.07, -WIDE - 0.02], [0, -0.07, WIDE + 0.02], 12) // the hinge
      if (!i) upper.faces('tail', [[-run - 0.004, -0.13, 1.1], [-run - 0.004, -0.13, 1.24], [-run - 0.004, -0.02, 1.24], [-run - 0.004, -0.02, 1.1]])
      for (const x of pins) if (x !== false) upper.rods('rail', 0.05, [x, PIN_Y, 1.1], [x, PIN_Y, RAM_Z + 0.08])
      this.mesh(group, upper)
      this.root.add(group)
      this.sections.push(group)
    })

    // The tail ramps, which taper to nothing at the foot.
    const tail = new Kit(), wedge = (swatch: Swatch, z: Span, top: number, deep: number) => {
      const g = new BoxGeometry(ramp, 1, z[1] - z[0]).translate(-ramp / 2, 0, (z[0] + z[1]) / 2), { position } = g.attributes
      for (let i = 0; i < position.count; i++) position.setY(i, position.getY(i) > 0 ? top * (position.getX(i) < -1 ? 0.3 : 1) : position.getX(i) < -1 ? 0 : -deep)
      g.computeVertexNormals()
      tail.add(swatch, g)
    }
    for (const side of [1, -1]) {
      const span = (a: number, b: number): Span => side > 0 ? [a, b] : [-b, -a]
      wedge('deck', span(...TRACK), 0, 0.09); wedge('edge', span(TRACK[1] - 0.02, TRACK[1] + 0.05), 0.035, 0.11); wedge('edge', span(TRACK[0] - 0.05, TRACK[0] + 0.02), 0.035, 0.11)
    }
    for (let x = 0.12; x < ramp - 0.05; x += 0.2) tail.boxes('slot', [-x - 0.03, -x], [-0.005, 0.01], [TRACK[0] + 0.03, TRACK[1] - 0.03])
    tail.rod('rail', 0.035, [-0.05, -0.06, -TRACK[0]], [-0.05, -0.06, TRACK[0]]).rod('rail', 0.03, [-1.1, -0.04, -TRACK[0]], [-1.1, -0.04, TRACK[0]])
    tail.rods('rail', 0.035, [-0.9, -0.045, TRACK[1]], [-0.9, -0.045, RAM_Z + 0.06])
    this.mesh(this.ramps, tail)

    this.rams = { front: this.ram('front', 0.085, 1.42), rear: this.ram('rear', 0.085, 2.05), lower: this.ram('lower', 0.065, 0.46, true), ramps: this.ram('ramps', 0.055, 1.05) }
    if (joint) this.rams.extra = this.ram('extra', 0.075, back ? 1.35 : 0.62)
    this.wheels = new InstancedMesh(axle(DECK_WHEEL, 0.36, 1.2, 0, 'alloy'), this.skin.material, axles(length).length)
    this.wheels.castShadow = this.wheels.receiveShadow = true
    this.wheels.frustumCulled = false
    this.root.add(this.wheels)
    this.roll(0)
  }

  private mesh(parent: Object3D, kit: Kit) {
    const mesh = new Mesh(kit.merge(), this.skin.material)
    mesh.castShadow = mesh.receiveShadow = true
    parent.add(mesh)
    return mesh
  }
  /** A pair of rams, one each side. The rod is one metre long and is stretched to reach. */
  private ram(lever: Lever, r: number, length: number, foot = false): Ram {
    const body = new Kit(), rod = new Kit()
    body.rods(lever, r, [0, 0, RAM_Z], [0, length, RAM_Z], 14).rods('trim', r + 0.012, [0, length - 0.06, RAM_Z], [0, length, RAM_Z], 14).rods('trim', r + 0.012, [0, 0, RAM_Z], [0, 0.05, RAM_Z], 14)
    rod.rods('chrome', r * 0.6, [0, 0, RAM_Z], [0, 1, RAM_Z], 12)
    if (foot) rod.boxes('trim', [-0.11, 0.11], [0.95, 1], [RAM_Z - 0.1, RAM_Z + 0.1])
    return { body: this.mesh(this.root, body), rod: this.mesh(this.root, rod) }
  }
  private aim(lever: Lever, [ax, ay]: Vec, [bx, by]: Vec) {
    const { body, rod } = this.rams[lever]!
    for (const m of [body, rod]) { m.position.set(ax, ay, 0); m.rotation.z = Math.atan2(by - ay, bx - ax) - Math.PI / 2 }
    rod.scale.y = Math.hypot(bx - ax, by - ay)
  }

  update(rig: Rig, glow: ReadonlySet<Lever>, dt: number) {
    const { hinge, floor, thick, ramp } = RIG, { length, joint } = this.kind, { upper } = rig, from = (x: number, y: number, a: number, u: number, v: number): Vec => [x + u * Math.cos(a) - v * Math.sin(a), y + u * Math.sin(a) + v * Math.cos(a)]
    const low = Math.asin((floor - rig.lower) / hinge)
    this.lowerDeck.rotation.z = low
    this.sections.forEach((group, i) => {
      const [ax, ay] = upper[i], [bx, by] = upper[i + 1]
      group.position.set(bx, by, 0); group.rotation.z = Math.atan2(by - ay, bx - ax)
    })
    /** A point on a section, from its front end. */
    const on = (section: number, u: number) => from(...upper[section + 1], this.sections[section].rotation.z, u, PIN_Y)
    const back = joint && joint.at > length, first = joint && !back ? joint.at : length

    // As the upper deck comes down to dock, the ramps' hinge moves over to its edge, so they lead exactly where the sim's path does.
    const t = Math.max(0, 1 - (rig.rear - rig.lower - thick) / 0.25), [lx, ly] = rig.lowerRear, [ux, uy] = upper[0]
    const x = lx + (ux - lx) * t, y = ly + (uy - ly) * t, down = Math.asin(y / ramp), angle = down + (UP - down) * rig.ramps
    this.ramps.position.set(x, y, 0); this.ramps.rotation.z = angle

    this.aim('front', [length - 0.23, 0.26], on(joint && !back ? 1 : 0, FRONT_PIN))
    this.aim('rear', [hinge + 0.31, 0.47], on(0, REAR_PIN - first))
    if (joint) back ? this.aim('extra', [length + 0.18, 1.84], on(1, NOSE_PIN - joint.at + length)) : this.aim('extra', [6.92, 0.5], on(0, -0.1))
    this.aim('ramps', from(hinge, floor, low, 0.95 - hinge, -0.07), from(x, y, angle, -0.9, -0.045))
    // The lower deck's jacks stand on the ground, and lift clear of it to drive away.
    const jack = from(hinge, floor, low, 1.43 - hinge, 0.26)
    this.aim('lower', jack, [jack[0], Math.min(rig.ramps * 0.12, jack[1] - 0.48)])

    this.clock += dt
    for (const lever of LEVERS) {
      this.glow[lever] += (+glow.has(lever) - this.glow[lever]) * Math.min(1, dt * 14)
      this.skin.light(lever, this.glow[lever] * (0.42 + 0.12 * Math.sin(this.clock * 9)))
    }
    this.skin.light('beacon', this.flashing ? Math.max(0, Math.sin(this.clock * 8)) ** 3 : 0)
  }
  roll(distance: number) {
    this.turned -= distance
    axles(this.kind.length).forEach((x, i, all) => {
      const r = i === all.length - 1 ? CAB_WHEEL : DECK_WHEEL, k = r / DECK_WHEEL
      this.wheels.setMatrixAt(i, spin.makeRotationZ(this.turned / r % (Math.PI * 2)).scale(size.set(k, k, 1)).setPosition(x, r, 0))
    })
    this.wheels.instanceMatrix.needsUpdate = true
  }
  lights({ brake, beacon, head }: { brake: boolean; beacon: boolean; head: boolean }) {
    this.flashing = beacon
    this.skin.light('tail', brake ? 1 : head ? 0.2 : 0)
    this.skin.light('head', +head)
    this.skin.light('amber', head ? 0.35 : 0)
  }
  dispose() {
    this.root.removeFromParent()
    this.root.traverse(m => { if (m instanceof Mesh) m.geometry.dispose() })
    this.wheels.dispose(); this.skin.dispose()
  }
}
