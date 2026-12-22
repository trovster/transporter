import { AdditiveBlending, Box3, BoxGeometry, CanvasTexture, Color, CylinderGeometry, DirectionalLight, DoubleSide, EquirectangularReflectionMapping, Float32BufferAttribute,
  Group, IcosahedronGeometry, InstancedMesh, Mesh, MeshBasicMaterial, MeshStandardMaterial, NeutralToneMapping, Object3D, PCFShadowMap, PlaneGeometry,
  RepeatWrapping, SRGBColorSpace, Vector3 } from 'three'
import type { BufferGeometry, Material, Scene, WebGLRenderer } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { Kit, PAINTS, parkedCar, Skin } from './Models'
import { metres } from '../sim/Jobs'
import type { Shift } from '../sim/Jobs'
import { BAYS as PLACES } from '../sim/Rush'
import type { CarType } from '../sim/Shapes'

/** `sun` is where the light comes from: always the camera's side, so the flanks of the cars are lit. */
const SHIFTS = [
  { top: '#79b4e0', middle: '#b5dbf0', haze: '#e2eff4', floor: '#d3d8d8', sun: 0xfff3e0, power: 2.5, from: [-9, 20, 15], air: 0.95, clouds: 0.85 },
  { top: '#7f9fc0', middle: '#f2d3a8', haze: '#ffe2b8', floor: '#e3cfae', sun: 0xffd29a, power: 3.6, from: [-19, 11.5, 13], air: 0.85, clouds: 0.5 },
  { top: '#050a16', middle: '#0f1c33', haze: '#24364f', floor: '#4d5866', sun: 0xe4ecff, power: 2.3, from: [-7, 20, 13], air: 0.5, clouds: 0 },
  { top: '#86a3cf', middle: '#f0cfc6', haze: '#fbe6da', floor: '#d6d2cc', sun: 0xffe0c4, power: 2.8, from: [-17, 12, 14], air: 0.85, clouds: 0.7 },
] as const

const GANTRY = 19, POST = 3.3
/** The floodlights stand on the grass strip in front of the fence. */
const MASTS = [-36, -14, 8, 30], MAST_Z = -16.5
/** One row on the far side of the lane, so the waiting cars show in the side view too. Noses point out towards the ramps. */
const BAYS = Array.from({ length: PLACES }, (_, i) => ({ x: -2.2 - i * 3.05, z: -7.4, heading: -1.1 }))

/** The same numbers every time, so the yard never changes. */
function random(seed: number) {
  return () => { seed = seed + 0x6d2b79f5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t ^= t + Math.imul(t ^ t >>> 7, 61 | t); return ((t ^ t >>> 14) >>> 0) / 4294967296 }
}
function draw(width: number, height: number, paint: (g: CanvasRenderingContext2D, w: number, h: number) => void) {
  const canvas = Object.assign(document.createElement('canvas'), { width, height })
  paint(canvas.getContext('2d')!, width, height)
  const map = new CanvasTexture(canvas)
  map.colorSpace = SRGBColorSpace; map.anisotropy = 8
  return map
}
const tiled = (map: CanvasTexture) => { map.wrapS = map.wrapT = RepeatWrapping; return map }

/** Cast slabs with a little staining, 12 m to a tile. */
const concrete = () => tiled(draw(1024, 1024, (g, w, h) => {
  const next = random(7)
  g.fillStyle = '#dcdedb'; g.fillRect(0, 0, w, h)
  for (let i = 0; i < 4; i++) { g.fillStyle = ['#d6d9d6', '#e0e1dd', '#dadcd8', '#dedfdc'][i]; g.fillRect(i % 2 * w / 2, Math.floor(i / 2) * h / 2, w / 2, h / 2) }
  for (let i = 0; i < 70; i++) {
    const x = next() * w, y = next() * h, r = 30 + next() * 130
    for (const dx of [-w, 0, w]) for (const dy of [-h, 0, h]) {
      const blot = g.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r)
      blot.addColorStop(0, i % 3 ? '#8f968f16' : '#ffffff24'); blot.addColorStop(1, '#8f968f00')
      g.fillStyle = blot; g.fillRect(x + dx - r, y + dy - r, r * 2, r * 2)
    }
  }
  for (let i = 0; i < 5000; i++) { g.fillStyle = next() > 0.5 ? '#ffffff30' : '#6f767318'; g.fillRect(next() * w, next() * h, 2, 2) }
  g.fillStyle = '#a3a9a7'
  for (const t of [0, w / 2]) { g.fillRect(t, 0, 4, h); g.fillRect(0, t, w, 4) }
}))
/** Diagonal wires, clear between them. */
const chainLink = () => tiled(draw(128, 128, g => {
  g.strokeStyle = '#c3ccd2'; g.lineWidth = 7
  for (let i = -128; i <= 256; i += 64) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 128, 128); g.moveTo(i + 128, 0); g.lineTo(i, 128); g.stroke() }
}))
const hazard = () => tiled(draw(64, 4, g => { g.fillStyle = '#17181b'; g.fillRect(0, 0, 64, 4); g.fillStyle = '#ffc20e'; g.fillRect(0, 0, 32, 4) }))
const halo = () => draw(128, 128, g => {
  const soft = g.createRadialGradient(64, 64, 0, 64, 64, 64)
  soft.addColorStop(0, '#fff'); soft.addColorStop(0.25, '#ffffff66'); soft.addColorStop(0.6, '#ffffff1c'); soft.addColorStop(1, '#fff0')
  g.fillStyle = soft; g.fillRect(0, 0, 128, 128)
})
/** Height marks every half metre, on a board 0.9 m by 5.5 m. */
const ruler = () => draw(180, 1100, (g, w, h) => {
  g.fillStyle = '#fbfcfb'; g.fillRect(0, 0, w, h)
  g.fillStyle = '#16202c'; g.fillRect(0, 0, 8, h); g.font = '700 84px Barlow, Arial, sans-serif'; g.textAlign = 'right'; g.textBaseline = 'middle'
  for (let i = 1; i < 11; i++) {
    const y = h - i * 100, whole = i % 2 === 0
    g.fillRect(0, y - (whole ? 6 : 4), whole ? 70 : 100, whole ? 12 : 8)
    if (whole) g.fillText(String(i / 2), w - 18, y + 6)
  }
})
/** A sky to look at and to light the paint. Below the horizon it turns into the colour of the ground, which fades out into it. */
function sky({ top, middle, haze, floor, sun, from, clouds }: (typeof SHIFTS)[number]) {
  const map = draw(1024, 512, (g, w, h) => {
    const next = random(21), up = g.createLinearGradient(0, 0, 0, h), [x, y, z] = from, l = Math.hypot(x, y, z)
    for (const [t, c] of [[0, top], [0.3, top], [0.43, middle], [0.497, haze], [0.503, haze], [0.525, floor], [1, floor]] as const) up.addColorStop(t, c)
    g.fillStyle = up; g.fillRect(0, 0, w, h)
    const sx = (Math.atan2(z, x) / Math.PI / 2 + 0.5) * w, sy = (0.5 - Math.asin(y / l) / Math.PI) * h, glare = g.createRadialGradient(sx, sy, 0, sx, sy, 120)
    glare.addColorStop(0, '#fff'); glare.addColorStop(0.15, new Color(sun).getStyle()); glare.addColorStop(1, 'transparent')
    g.globalAlpha = 0.9; g.fillStyle = glare; g.fillRect(0, 0, w, h / 2)
    for (let i = 0; i < (clouds ? 16 : 0); i++) {
      const cx = next() * w, cy = h * (0.34 + next() * 0.12), size = 14 + next() * 26
      for (let j = 0; j < 7; j++) {
        const px = cx + (j - 3) * size * 0.62, r = size * (0.45 + next() * 0.4) * (1 - Math.abs(j - 3) * 0.14), puff = g.createRadialGradient(px, cy, 0, px, cy, r)
        puff.addColorStop(0, '#fff'); puff.addColorStop(0.55, '#ffffffb0'); puff.addColorStop(1, '#fff0')
        g.globalAlpha = clouds * 0.6; g.fillStyle = puff; g.save(); g.translate(0, cy * 0.62); g.scale(1, 0.38); g.fillRect(px - r, cy - r, r * 2, r * 2); g.restore()
      }
    }
    if (!clouds) for (let i = 0; i < 260; i++) { g.globalAlpha = 0.25 + next() * 0.6; g.fillStyle = '#fff'; g.fillRect(next() * w, next() * h * 0.44, 1.3, 1.3) }
  })
  map.mapping = EquirectangularReflectionMapping
  return map
}

export class Yard {
  readonly root = new Group()
  readonly bays: { x: number; z: number; heading: number }[] = BAYS
  private scene: Scene
  private renderer: WebGLRenderer
  private skin = new Skin({ paint: 0xffffff })
  private sun = new DirectionalLight()
  /** Everything that moves to the limit: the gantry's crossbar and its sign. */
  private bar = new Group()
  /** The scale and the dashed line, for the side view. */
  private scale = new Group()
  private line: Mesh
  private night: Mesh
  private mist: MeshBasicMaterial
  private sign = draw(512, 288, () => {})
  private limit = 4.6

  constructor(scene: Scene, renderer: WebGLRenderer) {
    this.scene = scene
    this.renderer = renderer
    renderer.toneMapping = NeutralToneMapping
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = PCFShadowMap
    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(2048, 2048); this.sun.shadow.normalBias = 0.035; this.sun.shadow.bias = -0.0004
    this.root.add(this.sun, this.sun.target, this.bar, this.scale)

    this.add(this.ground(), new MeshStandardMaterial({ map: concrete(), vertexColors: true, transparent: true, roughness: 1 })).renderOrder = -2
    this.add(this.markings(), this.skin.material)
    this.add(this.buildings(), this.skin.material).castShadow = true
    this.fence()
    this.stock()

    this.mist = new MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: DoubleSide, toneMapped: false })
    const card = new PlaneGeometry(320, 14, 1, 2).translate(0, 7, -46.5)
    card.setAttribute('color', new Float32BufferAttribute([0, 0, 0.42, 0.42, 0.8, 0.8].flatMap(a => [1, 1, 1, a]), 4))
    this.add(card, this.mist).receiveShadow = false

    // The gantry. Its stripes run diagonally over every face, because u is x + y + z.
    const stripes = new MeshStandardMaterial({ map: hazard(), roughness: 0.55 })
    const striped = (g: BufferGeometry) => {
      const { position, uv } = g.attributes
      for (let i = 0; i < position.count; i++) uv.setXY(i, (position.getX(i) + position.getY(i) + position.getZ(i)) / 0.75, 0)
      return g
    }
    const box = (w: number, h: number, d: number, x: number, y: number, z: number) => striped(new BoxGeometry(w, h, d).translate(x, y, z))
    this.add(mergeGeometries([-POST, POST].map(z => box(0.28, 5.1, 0.28, GANTRY, 2.55, z))), stripes).castShadow = true
    this.add(box(0.24, 0.32, POST * 2 + 0.5, GANTRY, 0.16, 0), stripes, this.bar).castShadow = true
    const board = (w: number, h: number) => new PlaneGeometry(w, h), face = new MeshStandardMaterial({ map: this.sign, roughness: 0.6, emissiveMap: this.sign, emissive: 0xffffff, emissiveIntensity: 0.25 })
    const tilt = -Math.PI / 2 + 0.42 // turned a little towards the camera
    this.add(mergeGeometries([board(2.5, 1.4).rotateY(tilt).translate(GANTRY - 0.24, 1.12, 0)]), face, this.bar)
    const back = new Kit().add('mast', new BoxGeometry(2.56, 1.46, 0.05).rotateY(tilt).translate(GANTRY - 0.17, 1.12, 0.012)).box('mast', [GANTRY - 0.06, GANTRY + 0.06], [0.3, 0.6], [-0.7, -0.6]).box('mast', [GANTRY - 0.06, GANTRY + 0.06], [0.3, 0.6], [0.6, 0.7])
    this.add(back.merge(), this.skin.material, this.bar).castShadow = true

    // The scale: the board on the near post, and the dashed line drawn over the top of everything.
    this.add(new PlaneGeometry(0.9, 5.5).translate(GANTRY - 0.1, 2.75, POST + 0.18), new MeshBasicMaterial({ map: ruler(), toneMapped: false }), this.scale)
    const dashes = Array.from({ length: 35 }, (_, i) => new PlaneGeometry(0.36, 0.05).translate(-1.6 + i * 0.6, 0, 0))
    this.line = this.add(mergeGeometries([...dashes, new PlaneGeometry(1.1, 0.07).translate(GANTRY - 0.1, 0, POST + 0.2)]), new MeshBasicMaterial({ color: 0xff2d3c, depthTest: false, transparent: true, toneMapped: false }), this.scale)
    this.line.renderOrder = 10

    // Night: halos round the floodlights and pools of light under them.
    const spot = (size: number, x: number, y: number, z: number) => new PlaneGeometry(size, size).rotateX(-0.25).rotateY(-0.35).translate(x, y, z)
    const pool = (w: number, d: number, x: number, z: number) => new PlaneGeometry(w, d).rotateX(-Math.PI / 2).translate(x, 0.03, z)
    this.night = this.add(mergeGeometries([...MASTS.map(x => spot(7, x, 9.2, MAST_Z + 0.5)), pool(46, 26, 5, 0), pool(24, 34, -16, 0)]), new MeshBasicMaterial({ map: halo(), color: 0x8d96a8, blending: AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false }))
    this.night.receiveShadow = false

    scene.add(this.root)
    this.setShift(0); this.setLimit(this.limit); this.showScale(false)
  }

  private add(geometry: BufferGeometry, material: Material, parent: Object3D = this.root) {
    const mesh = new Mesh(geometry, material)
    mesh.receiveShadow = true
    parent.add(mesh)
    return mesh
  }

  /** Fades out at the edges, into the ground colour of the sky. */
  private ground() {
    const next = random(3), g = new PlaneGeometry(260, 330, 52, 66).rotateX(-Math.PI / 2).translate(0, 0, 37), { position, uv } = g.attributes
    const colours: number[] = []
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i), z = position.getZ(i), shade = 0.955 + next() * 0.045
      const edge = Math.hypot(x / 122, z > 0 ? z / 200 : z / 122)
      uv.setXY(i, x / 12, z / 12)
      colours.push(shade, shade, shade, Math.min(1, Math.max(0, (1 - edge) / 0.28)))
    }
    g.setAttribute('color', new Float32BufferAttribute(colours, 4))
    return g
  }

  private markings() {
    const kit = new Kit()
    /** A painted strip from one point to another. */
    const strip = (x0: number, z0: number, x1: number, z1: number, w = 0.13) => {
      const l = Math.hypot(x1 - x0, z1 - z0) / w * 2, nx = -(z1 - z0) / l, nz = (x1 - x0) / l, y = 0.012
      kit.face('white', [[x0 + nx, y, z0 + nz], [x1 + nx, y, z1 + nz], [x1 - nx, y, z1 - nz], [x0 - nx, y, z0 - nz]])
    }
    for (const { x, z, heading } of BAYS) {
      const c = Math.cos(heading), s = -Math.sin(heading), at = (u: number, v: number) => [x + u * c - v * s, z + u * s + v * c] as const
      for (const v of [-1.36, 1.36]) strip(...at(-3, v), ...at(2.75, v))
      strip(...at(-3, -1.42), ...at(-3, 1.42))
    }
    // The lane, the loading bay and the hatching where the ramps come down.
    for (const z of [-2.75, 2.75]) {
      for (let x = -62; x < 62; x += 3) if (x < -9 || x > 17) strip(x, z, x + 1.6, z)
      strip(-7.4, z, 16.6, z, 0.16)
    }
    strip(16.6, -2.83, 16.6, 2.83, 0.3); strip(-7.4, -2.83, -7.4, 2.83)
    for (let x = -7.4; x < -0.5; x += 1.15) strip(x + 0.2, 2.68, x + 0.95, 1.55, 0.2)
    for (let x = -7.4; x < -0.5; x += 1.15) strip(x + 0.2, -2.68, x + 0.95, -1.55, 0.2)
    for (const x of [24, 34, -26, -38]) {
      strip(x, 0, x + 2.6, 0, 0.24)
      kit.face('white', [[x + 2.5, 0.012, 0.62], [x + 4, 0.012, 0], [x + 2.5, 0.012, -0.62]])
    }
    return kit.merge()
  }

  /** Kerbs, cones, floodlights, the office, and the sheds and trees far off. */
  private buildings() {
    const kit = new Kit(), next = random(11)
    kit.boxes('kerb', [GANTRY - 1.5, GANTRY + 1.5], [0, 0.15], [POST - 0.42, POST + 0.55])
    kit.box('kerb', [-58, 58], [0, 0.14], [-16.1, -15.8]).box('grass', [-58, 58], [0, 0.1], [-17.6, -16.1])
    const cone = (x: number, z: number) => kit.box('cone', [x - 0.19, x + 0.19], [0, 0.04], [z - 0.19, z + 0.19]).add('cone', new CylinderGeometry(0.03, 0.14, 0.6, 12).translate(x, 0.34, z)).add('white', new CylinderGeometry(0.079, 0.108, 0.15, 12).translate(x, 0.37, z))
    for (const z of [-3.1, 3.1]) { for (const x of [-7.4, -4.2, -1]) cone(x, z); cone(GANTRY - 2.1, z * 1.12); cone(GANTRY + 2.1, z * 1.12) }
    for (const [x, z] of [[21.6, -8.2], [30, -8.4], [22.6, -7.8]]) cone(x, z)

    for (const x of MASTS) {
      kit.rod('mast', 0.13, [x, 0, MAST_Z], [x, 9, MAST_Z], 8, 0.08).box('kerb', [x - 0.35, x + 0.35], [0, 0.4], [MAST_Z - 0.35, MAST_Z + 0.35]).box('mast', [x - 1.15, x + 1.15], [8.95, 9.05], [MAST_Z - 0.05, MAST_Z + 0.05])
      for (const u of [-0.88, -0.3, 0.3, 0.88]) {
        kit.add('mast', new BoxGeometry(0.5, 0.42, 0.14).rotateX(0.5).translate(x + u, 9.2, MAST_Z + 0.14)).add('lamp', new PlaneGeometry(0.42, 0.34).rotateX(0.5).translate(x + u, 9.2 - 0.036, MAST_Z + 0.205))
      }
    }

    // The site office: a cabin on blocks, with a navy fascia, steps and lit windows.
    const [x0, x1, z0, z1] = [22.5, 29.5, -13.2, -9.8]
    kit.box('kerb', [x0 + 0.2, x1 - 0.2], [0, 0.3], [z0 + 0.2, z1 - 0.2]).box('wall', [x0, x1], [0.3, 3], [z0, z1]).box('navy', [x0 - 0.12, x1 + 0.12], [2.72, 3.12], [z0 - 0.12, z1 + 0.12])
    for (const x of [x0 + 0.5, x0 + 4.4]) kit.box('white', [x - 0.06, x + 1.96], [1.04, 2.36], [z1, z1 + 0.04]).box('window', [x, x + 0.92], [1.1, 2.3], [z1, z1 + 0.05]).box('window', [x + 0.98, x + 1.9], [1.1, 2.3], [z1, z1 + 0.05])
    kit.box('white', [x0 - 0.04, x0], [1.04, 2.36], [-12.5, -10.6]).box('window', [x0 - 0.05, x0], [1.1, 2.3], [-12.44, -10.66])
    kit.box('navy', [x0 + 2.95, x0 + 3.95], [0.32, 2.5], [z1, z1 + 0.05]).box('window', [x0 + 3.15, x0 + 3.75], [1.5, 2.25], [z1, z1 + 0.06])
    for (let i = 0; i < 3; i++) kit.box('kerb', [x0 + 2.8, x0 + 4.1], [0, 0.3 - i * 0.1], [z1, z1 + 0.35 + i * 0.3])
    kit.box('mast', [x1 - 1.7, x1 - 0.7], [3.12, 3.7], [-12.4, -11.6]).box('gap', [x1 - 1.6, x1 - 0.8], [3.2, 3.62], [-11.6, -11.58])

    for (const [x, w, h] of [[-62, 34, 9], [-20, 26, 7], [26, 40, 10], [74, 30, 8]]) {
      kit.box('shed', [x - w / 2, x + w / 2], [0, h], [-78, -58]).box('wall', [x - w / 2 - 0.3, x + w / 2 + 0.3], [h - 0.9, h + 0.2], [-78.3, -57.7])
      for (let u = x - w / 2 + 3; u < x + w / 2 - 4; u += 7) kit.box('mast', [u, u + 4], [0, 4.6], [-58, -57.9])
    }
    for (let x = -96; x < 96; x += 2.6 + next() * 3.4) {
      const r = 1.3 + next() * 1.1, z = -49.5 - next() * 5
      kit.add(next() > 0.5 ? 'leaf' : 'leaves', new IcosahedronGeometry(r, 1).scale(1, 1.15, 1).rotateY(next() * 6).translate(x, r + 0.6, z))
    }
    return kit.merge()
  }

  private fence() {
    const kit = new Kit(), wire: BufferGeometry[] = [], high = 2.3
    const run = (x0: number, z0: number, x1: number, z1: number) => {
      const l = Math.hypot(x1 - x0, z1 - z0), n = Math.round(l / 3), g = new PlaneGeometry(l, high), { uv } = g.attributes
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * l / 0.5, uv.getY(i) * high / 0.5)
      wire.push(g.rotateY(-Math.atan2(z1 - z0, x1 - x0)).translate((x0 + x1) / 2, high / 2 + 0.1, (z0 + z1) / 2))
      for (let i = 0; i <= n; i++) { const x = x0 + (x1 - x0) * i / n, z = z0 + (z1 - z0) * i / n; kit.rod('mast', 0.045, [x, 0, z], [x, high + 0.18, z], 6) }
      kit.rod('mast', 0.03, [x0, high + 0.1, z0], [x1, high + 0.1, z1], 5)
    }
    run(-58, -16.9, 58, -16.9)
    for (const x of [-58, 58]) run(x, -16.9, x, -4)
    this.add(kit.merge(), this.skin.material)
    this.add(mergeGeometries(wire), new MeshStandardMaterial({ map: chainLink(), transparent: true, depthWrite: false, side: DoubleSide, roughness: 0.6 })).receiveShadow = false
  }

  /** New cars waiting beyond the fence, one draw call to a type. */
  private stock() {
    const next = random(5), at = new Object3D(), colour = new Color(), types: CarType[] = ['hatch', 'suv', 'saloon'], places: { x: number; z: number; turn: number }[][] = types.map(() => [])
    for (const [z, turn] of [[-21.5, 1], [-27.6, -1], [-35, 1]]) for (let x = -56; x < 57; x += 2.75) if (next() > 0.09) places[Math.floor(next() * types.length)].push({ x, z: z + next() * 0.3, turn: turn * Math.PI / 2 })
    types.forEach((type, k) => {
      const mesh = new InstancedMesh(parkedCar(type), this.skin.material, places[k].length)
      places[k].forEach(({ x, z, turn }, i) => {
        at.position.set(x, 0, z); at.rotation.y = turn; at.updateMatrix()
        mesh.setMatrixAt(i, at.matrix); mesh.setColorAt(i, colour.setHex(next() > 0.35 ? PAINTS[Math.floor(next() * PAINTS.length)] : 0xe9ecec).lerp(new Color(0xd8dde0), 0.25))
      })
      this.root.add(mesh)
    })
  }

  /** 0 Morning, 1 Afternoon, 2 Night, 3 Overtime, which starts at dawn. */
  setShift(shift: Shift) {
    const look = SHIFTS[shift], { scene, sun } = this, night = shift === 2
    scene.background?.valueOf() instanceof CanvasTexture && (scene.background as CanvasTexture).dispose()
    scene.background = scene.environment = sky(look)
    scene.environmentIntensity = look.air
    sun.color.setHex(look.sun); sun.intensity = look.power
    sun.position.set(...look.from as unknown as [number, number, number])
    this.mist.color.set(look.haze)
    this.night.visible = night
    this.skin.light('lamp', +night); this.skin.light('window', night ? 0.75 : 0)
    // Fits the shadow map to the transporter and the bays.
    const eye = sun.shadow.camera, bounds = new Box3(), corner = new Vector3()
    eye.position.copy(sun.position); eye.lookAt(0, 0, 0); eye.updateMatrixWorld()
    for (const x of [-25, 20]) for (const y of [0, 5]) for (const z of [-13, 13]) bounds.expandByPoint(corner.set(x, y, z).applyMatrix4(eye.matrixWorldInverse))
    Object.assign(eye, { left: bounds.min.x, right: bounds.max.x, bottom: bounds.min.y, top: bounds.max.y, near: -bounds.max.z - 1, far: -bounds.min.z + 1 })
    eye.updateProjectionMatrix()
  }
  setLimit(metres: number) {
    this.limit = metres
    this.bar.position.y = this.line.position.y = metres
    this.write()
    void document.fonts.load('700 10px Barlow').then(() => this.write()) // the fonts may still be on their way
  }
  private write() {
    const canvas = this.sign.image as HTMLCanvasElement, g = canvas.getContext('2d')!, { width: w, height: h } = canvas
    g.fillStyle = '#fff'; g.fillRect(0, 0, w, h)
    g.strokeStyle = '#d3202a'; g.lineWidth = 26; g.strokeRect(13, 13, w - 26, h - 26)
    g.fillStyle = '#14181d'; g.textAlign = 'center'; g.textBaseline = 'alphabetic'
    g.font = '700 168px Barlow, "Arial Narrow", Arial, sans-serif'; g.fillText(metres(this.limit), w / 2, 190)
    g.font = '700 46px Barlow, "Arial Narrow", Arial, sans-serif'; g.fillText('MAX HEIGHT', w / 2, 243)
    this.sign.needsUpdate = true
  }
  showScale(on: boolean) { this.scale.visible = on }

  dispose() {
    this.root.removeFromParent()
    this.root.traverse(m => {
      if (!(m instanceof Mesh)) return
      m.geometry.dispose()
      const { map } = m.material as MeshStandardMaterial
      if (m.material !== this.skin.material) { map?.dispose(); m.material.dispose() }
      if (m instanceof InstancedMesh) m.dispose()
    })
    this.skin.dispose(); this.sun.dispose()
    ;(this.scene.background as CanvasTexture).dispose()
    this.scene.background = this.scene.environment = null
    this.renderer.shadowMap.needsUpdate = true
  }
}
