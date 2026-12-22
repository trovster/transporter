const MASTER = 0.8
const KEY = 'tp:muted'
// Engine notes (Hz) at rest: the oscillators start here, not at the 440 Hz default, or the first update glides down audibly
const DIESEL = 34, CAR = 62, WHINE = 430
// Parking sensor, metres: beeps quicken from FAR and turn steady under NEAR
const FAR = 1.5, NEAR = 0.2
const SENSOR_LEVEL = 0.05, REVERSE_LEVEL = 0.04
const LOOKAHEAD = 0.1 // beeps are booked this far ahead on the audio clock, so a slow frame can't delay one

export function readMuted() {
  try { return localStorage.getItem(KEY) === '1' } catch { return false }
}
export function saveMuted(muted: boolean) {
  try { localStorage.setItem(KEY, muted ? '1' : '0') } catch { /* Storage may be disabled. */ }
}

interface Voice { osc: OscillatorNode; gain: GainNode }
interface Note { type?: OscillatorType; to?: number; attack?: number; hold?: number; out?: AudioNode }

/** Synthesised diesel, hydraulics, beepers and one-shots. Never changes simulation state. */
export class Sound {
  readonly ctx: AudioContext
  private master: GainNode
  private drive: GainNode
  private diesel: OscillatorNode[]
  private dieselFilter: BiquadFilterNode
  private dieselGain: GainNode
  private lope: OscillatorNode
  private car: Voice
  private ram: Voice
  private ramOver: OscillatorNode
  private reverse: Voice
  private sensor: Voice
  private white: AudioBuffer
  private pink: AudioBuffer
  private active = false
  private lastReverse = -1
  private lastSensor = -1
  private steady = false
  private called: Record<string, number> = {}

  /** Construct synchronously inside the start-button gesture for iOS audio unlock. */
  constructor(muted = false) {
    const ctx = this.ctx = new AudioContext()
    this.master = ctx.createGain(); this.master.gain.value = muted ? 0 : MASTER; this.master.connect(ctx.destination)
    this.drive = ctx.createGain(); this.drive.gain.value = 0; this.drive.connect(this.master)

    // White noise for one-shots; pink (equal energy per octave) for thumps and the diesel's breath, since white sounds like hiss
    this.white = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
    const data = this.white.getChannelData(0)
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
    this.pink = this.pinkNoise()

    const filter = (type: BiquadFilterType, hz: number, q = 0.7) => {
      const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = hz; f.Q.value = q
      return f
    }
    const osc = (hz: number, type: OscillatorType = 'sine') => {
      const o = ctx.createOscillator(); o.type = type; o.frequency.value = hz; o.start()
      return o
    }
    const gain = (value = 0, out: AudioNode = this.drive) => {
      const g = ctx.createGain(); g.gain.value = value; g.connect(out)
      return g
    }

    // Diesel: harmonics carry the note, as iPad speakers can't reproduce the fundamental
    const imag = new Float32Array(13)
    for (let n = 1; n < imag.length; n++) imag[n] = 1 / n ** 0.8
    const wave = ctx.createPeriodicWave(new Float32Array(imag.length), imag)
    this.dieselGain = gain()
    const flutter = gain(0.8, this.dieselGain) // the lope of cylinders firing
    this.dieselFilter = filter('lowpass', DIESEL * 8); this.dieselFilter.connect(flutter)
    this.diesel = [1, 1.01].map(scale => {
      const o = ctx.createOscillator(); o.setPeriodicWave(wave); o.frequency.value = DIESEL * scale; o.connect(this.dieselFilter); o.start()
      return o
    })
    this.lope = osc(DIESEL / 3)
    this.lope.connect(gain(0.2, flutter)).connect(flutter.gain)
    const breath = ctx.createBufferSource(); breath.buffer = this.pink; breath.loop = true
    breath.connect(filter('bandpass', 260)).connect(flutter); breath.start()

    // The active car: a small, muffled hum
    const hum = filter('lowpass', 420)
    this.car = { osc: osc(CAR, 'sawtooth'), gain: gain() }
    this.car.osc.connect(hum).connect(this.car.gain)

    // Hydraulic whine: soft triangle with a quiet, slightly sharp octave for the pump's shimmer
    const soft = filter('lowpass', 1500)
    this.ram = { osc: osc(WHINE, 'triangle'), gain: gain() }
    this.ramOver = osc(WHINE * 2.01)
    soft.connect(this.ram.gain); this.ram.osc.connect(soft); this.ramOver.connect(gain(0.25, soft))

    this.reverse = { osc: osc(1050, 'triangle'), gain: gain() }
    this.reverse.osc.connect(this.reverse.gain)
    this.sensor = { osc: osc(1450), gain: gain() }
    this.sensor.osc.connect(this.sensor.gain)

    void ctx.resume()
    // Browsers may still start suspended: resume on the first interaction
    const resume = () => void ctx.resume()
    addEventListener('pointerdown', resume, { once: true }); addEventListener('keydown', resume, { once: true })
  }

  /** Paul Kellet's pink noise filter. */
  private pinkNoise() {
    const buffer = this.ctx.createBuffer(1, this.ctx.sampleRate * 4, this.ctx.sampleRate), data = buffer.getChannelData(0)
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0
    for (let i = 0; i < data.length; i++) {
      const w = Math.random() * 2 - 1
      b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852
      b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11
      b6 = w * 0.115926
    }
    return buffer
  }

  setMuted(muted: boolean) { this.master.gain.setTargetAtTime(muted ? 0 : MASTER, this.ctx.currentTime, 0.03) }
  setActive(active: boolean) {
    this.active = active
    this.drive.gain.setTargetAtTime(active ? 1 : 0, this.ctx.currentTime, 0.12)
    if (active) void this.ctx.resume()
    else { this.hushSensor(); this.hushReverse() }
  }

  update(s: { diesel: number; reversing: boolean; ram: number; load: number; car: number; gap: number | null }) {
    const t = this.ctx.currentTime
    const effort = Math.max(0, Math.min(1, s.diesel)), note = DIESEL + effort * 24
    this.diesel[0].frequency.setTargetAtTime(note, t, 0.2)
    this.diesel[1].frequency.setTargetAtTime(note * 1.01, t, 0.2)
    this.lope.frequency.setTargetAtTime(note / 3, t, 0.2)
    this.dieselFilter.frequency.setTargetAtTime(note * 8 + effort * 300, t, 0.2)
    this.dieselGain.gain.setTargetAtTime(s.diesel < 0 ? 0 : 0.052 + effort * 0.038, t, 0.2)

    const speed = Math.min(1, Math.abs(s.car) / 2)
    this.car.osc.frequency.setTargetAtTime(CAR + speed * 34, t, 0.1)
    this.car.gain.gain.setTargetAtTime(speed && 0.025 + speed * 0.035, t, 0.08)

    const whine = WHINE - s.load * 140 + s.ram * 30
    this.ram.osc.frequency.setTargetAtTime(whine, t, 0.08)
    this.ramOver.frequency.setTargetAtTime(whine * 2.01, t, 0.08)
    this.ram.gain.gain.setTargetAtTime(Math.min(1, s.ram) * 0.045, t, 0.06)

    if (!this.active) return
    if (!s.reversing) this.hushReverse()
    else if (this.lastReverse + 0.8 <= t + LOOKAHEAD) {
      this.lastReverse = this.beep(this.reverse, Math.max(t, this.lastReverse + 0.8), 0.38, REVERSE_LEVEL)
    }

    if (s.gap === null) this.hushSensor()
    else if (s.gap < NEAR) {
      if (!this.steady) { this.hold(this.sensor, SENSOR_LEVEL); this.steady = true }
    } else {
      // Coming off the steady tone: fade it first, and leave a gap before the next beep
      if (this.steady) { this.hushSensor(); this.lastSensor = t }
      const every = 0.11 + Math.min(1, (s.gap - NEAR) / (FAR - NEAR)) * 0.55
      // Timed from the last beep, so a closing gap speeds up the one already due
      if (this.lastSensor + every <= t + LOOKAHEAD) {
        this.lastSensor = this.beep(this.sensor, Math.max(t, this.lastSensor + every), 0.06, SENSOR_LEVEL)
      }
    }
  }

  private beep({ gain: { gain } }: Voice, at: number, len: number, level: number) {
    gain.setValueAtTime(0, at); gain.linearRampToValueAtTime(level, at + 0.006)
    gain.setValueAtTime(level, at + len); gain.linearRampToValueAtTime(0, at + len + 0.012)
    return at
  }
  /** Drop whatever is booked and ramp to a level without a click. */
  private hold({ gain: { gain } }: Voice, level: number) {
    const t = this.ctx.currentTime, now = gain.value
    gain.cancelScheduledValues(t); gain.setValueAtTime(now, t); gain.linearRampToValueAtTime(level, t + 0.012)
  }
  private hushSensor() {
    if (this.lastSensor < 0 && !this.steady) return
    this.hold(this.sensor, 0); this.lastSensor = -1; this.steady = false
  }
  private hushReverse() {
    if (this.lastReverse < 0) return
    this.hold(this.reverse, 0); this.lastReverse = -1
  }

  fob() {
    const t = this.ctx.currentTime
    for (const at of [t, t + 0.13]) this.tone(1760, at, 0.08, 0.13, { hold: 0.05, out: this.master })
  }
  tick() { this.tone(1900, this.ctx.currentTime, 0.03, 0.07, { type: 'triangle', to: 1300 }) }
  bump(speed: number) {
    if (!this.held('bump', 0.12)) return
    const t = this.ctx.currentTime, loud = Math.min(1, 0.35 + speed * 0.35)
    this.burst(this.white, t, 0.22, loud * 0.22, 'bandpass', 1100, 350)
    this.burst(this.white, t + 0.04, 0.12, loud * 0.1, 'bandpass', 2400)
    this.tone(150, t, 0.28, loud * 0.3, { to: 50 })
  }
  nudge() {
    if (!this.held('nudge', 0.25)) return
    const t = this.ctx.currentTime
    this.tone(190, t, 0.14, 0.14, { to: 110, attack: 0.012 })
    this.burst(this.pink, t, 0.1, 0.2, 'lowpass', 500)
  }
  strain() {
    const t = this.ctx.currentTime
    if (t < (this.called.strain ?? 0)) return
    this.called.strain = t + 1.4
    this.tone(125, t, 0.7, 0.09, { type: 'sawtooth', to: 92, attack: 0.12, hold: 0.45, out: this.lowpass(600) })
    this.tone(250, t, 0.7, 0.05, { type: 'triangle', to: 205, attack: 0.15, hold: 0.45 })
  }
  clunk() {
    if (!this.held('clunk', 0.25)) return
    const t = this.ctx.currentTime
    this.tone(120, t, 0.16, 0.22, { to: 60 })
    this.burst(this.white, t, 0.05, 0.09, 'bandpass', 900)
  }
  clang() {
    const t = this.ctx.currentTime
    // Inharmonic partials ring like a steel plate
    for (const [hz, len, level] of [[183, 0.7, 0.14], [431, 0.55, 0.08], [742, 0.4, 0.05], [1187, 0.25, 0.03]]) this.tone(hz, t, len, level)
    this.burst(this.white, t, 0.14, 0.14, 'lowpass', 1400)
  }
  airBrakes() {
    const t = this.ctx.currentTime
    this.burst(this.white, t, 0.7, 0.18, 'bandpass', 2800, 1500)
    this.burst(this.pink, t, 0.4, 0.22, 'lowpass', 700)
  }
  horn() {
    const t = this.ctx.currentTime, out = this.lowpass(1100)
    for (const hz of [277, 349]) this.tone(hz, t, 1, 0.09, { type: 'sawtooth', attack: 0.05, hold: 0.8, out })
  }
  refuse() {
    if (!this.held('refuse', 0.25)) return
    const t = this.ctx.currentTime
    this.tone(330, t, 0.11, 0.12, { type: 'triangle', hold: 0.06 })
    this.tone(247, t + 0.13, 0.18, 0.12, { type: 'triangle', hold: 0.08 })
  }
  star(n: number) {
    const t = this.ctx.currentTime, hz = [523.25, 659.25, 783.99][n] ?? 783.99
    this.tone(hz, t, 0.5, 0.12, { out: this.master })
    this.tone(hz * 1.5, t + 0.08, 0.55, 0.09, { out: this.master })
  }

  /** Callers repeat every sim step while a button is held: sound once, then re-arm after a quiet spell. */
  private held(key: string, quiet: number) {
    const t = this.ctx.currentTime, last = this.called[key]
    this.called[key] = t
    return last === undefined || t - last > quiet
  }
  /** A filter for one-shot tones; disconnected by a timer on the audio clock, after the longest of them. */
  private lowpass(hz: number) {
    const filter = this.ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = hz
    filter.connect(this.drive)
    const timer = this.ctx.createConstantSource(); timer.offset.value = 0; timer.connect(filter)
    timer.onended = () => { timer.disconnect(); filter.disconnect() }
    timer.start(); timer.stop(this.ctx.currentTime + 1.5)
    return filter
  }
  private tone(hz: number, at: number, len: number, level: number, { type = 'sine', to, attack = 0.005, hold = 0, out = this.drive }: Note = {}) {
    const osc = this.ctx.createOscillator(), gain = this.ctx.createGain()
    osc.type = type; osc.frequency.setValueAtTime(hz, at)
    if (to) osc.frequency.exponentialRampToValueAtTime(to, at + len)
    this.envelope(gain.gain, at, len, level, attack, hold)
    osc.connect(gain).connect(out)
    osc.onended = () => { osc.disconnect(); gain.disconnect() }
    osc.start(at); osc.stop(at + len + 0.02)
  }
  private burst(buffer: AudioBuffer, at: number, len: number, level: number, type: BiquadFilterType, hz: number, to?: number) {
    const source = this.ctx.createBufferSource(), filter = this.ctx.createBiquadFilter(), gain = this.ctx.createGain()
    source.buffer = buffer
    filter.type = type; filter.frequency.setValueAtTime(hz, at)
    if (to) filter.frequency.exponentialRampToValueAtTime(to, at + len)
    this.envelope(gain.gain, at, len, level, 0.005, 0)
    source.connect(filter).connect(gain).connect(this.drive)
    source.onended = () => { source.disconnect(); filter.disconnect(); gain.disconnect() }
    source.start(at, Math.random()); source.stop(at + len + 0.02)
  }
  /** Up in `attack`, level until `hold`, then an exponential fall to silence at `len`. */
  private envelope(gain: AudioParam, at: number, len: number, level: number, attack: number, hold: number) {
    gain.setValueAtTime(0, at); gain.linearRampToValueAtTime(level, at + attack)
    if (hold) gain.setValueAtTime(level, at + hold)
    gain.exponentialRampToValueAtTime(0.001, at + len)
    gain.linearRampToValueAtTime(0, at + len + 0.015)
  }

  dispose() { void this.ctx.close() }
}
