import { MathUtils, PerspectiveCamera, Spherical, Vector3 } from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'

const FOV = 34, SIDE_FOV = 9
const radians = MathUtils.degToRad

/** Orbits the loading bay, and eases to a flat side view for judging heights. */
export class YardCamera {
  readonly camera = new PerspectiveCamera(FOV, 1, 1, 600)
  side = false
  /** Pulls back to show every bay. */
  wide = false
  private room = 0
  private orbit = new PerspectiveCamera(FOV, 1, 1, 600)
  private controls: OrbitControls
  private blend = 0
  private title = 1
  private fit = 30
  private width = 1
  private height = 1
  private drift = 0

  constructor(canvas: HTMLElement) {
    const c = this.controls = new OrbitControls(this.orbit, canvas)
    c.target.set(1, 1.6, 0)
    c.enablePan = false
    c.enableDamping = true
    c.minAzimuthAngle = -radians(48); c.maxAzimuthAngle = radians(48)
    c.minPolarAngle = radians(38); c.maxPolarAngle = radians(87)
    this.home()
  }
  /** Behind the tail and to one side, with both decks, the ramps and the bays in view. */
  home() {
    this.orbit.position.setFromSpherical(new Spherical(this.fit, radians(70), -radians(30))).add(this.controls.target)
    this.controls.update()
  }
  resize(width: number, height: number) {
    const zoom = this.orbit.position.distanceTo(this.controls.target) / this.fit
    this.width = width; this.height = height
    this.fit = this.halfWidth / (Math.tan(radians(FOV / 2)) * width / height)
    this.controls.minDistance = this.fit * 0.45; this.controls.maxDistance = this.fit * 1.25
    this.orbit.position.sub(this.controls.target).setLength(this.fit * zoom).add(this.controls.target)
  }
  private get halfWidth() { return this.width < this.height ? 13.5 : 17.5 }

  update(dt: number, title: boolean) {
    this.controls.enabled = !title
    this.controls.update()
    const ease = 1 - Math.exp(-6 * dt), { camera, controls } = this
    this.blend += (Number(this.side && !title) - this.blend) * ease
    this.room += (Number(this.wide && !title) - this.room) * (1 - Math.exp(-2 * dt))
    this.title += (Number(title) - this.title) * (1 - Math.exp(-3 * dt))
    this.drift += title ? dt : 0
    const at = new Spherical().setFromVector3(this.orbit.position.clone().sub(controls.target)), k = this.blend
    const fov = MathUtils.lerp(FOV, SIDE_FOV, k)
    // Narrowing the lens while pulling back keeps the transporter the same size on screen.
    const flat = Math.tan(radians(FOV / 2)) / Math.tan(radians(fov / 2))
    at.theta = at.theta * (1 - k) + Math.sin(this.drift * 0.12) * 0.16 * this.title
    at.phi = MathUtils.lerp(at.phi, Math.PI / 2 - 0.012, k)
    at.radius = MathUtils.lerp(at.radius, this.fit * 0.92, k) * flat * (1 - 0.1 * this.title) * (1 + 0.24 * this.room * (1 - k))
    // The title and the side view centre on the transporter, and the play view leaves room for the bays.
    const target = controls.target.clone()
    target.x += 5.4 * Math.max(k, this.title) - 4 * this.room * (1 - k)
    camera.position.setFromSpherical(at).add(target)
    camera.lookAt(target)
    camera.fov = fov; camera.near = Math.max(1, at.radius * 0.1); camera.far = at.radius + 260
    camera.aspect = this.width / this.height
    // Shifts the picture clear of the controls along the bottom, or of the title.
    const wide = this.width > this.height, short = this.height < 520, { title: t, width: w, height: h } = this
    const x = t * (wide ? -0.17 : 0) - (1 - t) * (short ? 0.07 : 0), y = (1 - t) * (wide ? short ? 0.02 : 0.07 : 0.05) - t * (wide ? 0.02 : 0.17)
    camera.setViewOffset(w, h, x * w, y * h, w, h)
  }
  /** Screen position of a point, in CSS pixels. */
  project(point: Vector3) {
    const p = point.clone().project(this.camera)
    return [(p.x + 1) / 2 * this.width, (1 - p.y) / 2 * this.height] as const
  }
  dispose() { this.controls.dispose() }
}
