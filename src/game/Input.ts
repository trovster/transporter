import { LEVERS } from '../sim/Rig'
import type { Lever } from '../sim/Rig'

export type Control = `${Lever}Up` | `${Lever}Down` | 'on' | 'back' | 'next' | 'unload' | 'send' | 'side' | 'pause' | 'mute'
const KEYS: Record<string, Control> = {
  ArrowUp: 'on', ArrowDown: 'back',
  KeyQ: 'frontUp', KeyA: 'frontDown', KeyW: 'rearUp', KeyS: 'rearDown', KeyE: 'lowerUp', KeyD: 'lowerDown', KeyR: 'rampsUp', KeyF: 'rampsDown', KeyT: 'extraUp', KeyG: 'extraDown',
  Tab: 'next', KeyU: 'unload', Enter: 'send', KeyV: 'side', KeyP: 'pause', Escape: 'pause', KeyM: 'mute',
}

/** Keys and pointers are separate sources, so releasing one finger never releases another. */
export class Input {
  /** Off while a menu is open, so Tab and Enter work its buttons as usual. */
  playing = false
  private held = new Map<Control, Set<string>>()
  private actions = new Set<Control>()
  private controller?: AbortController

  constructor(listen = true) {
    if (!listen) return
    const controller = this.controller = new AbortController(), options = { signal: controller.signal }
    window.addEventListener('keydown', e => {
      const c = KEYS[e.code]
      if (!c || e.metaKey || e.ctrlKey || e.altKey || !this.playing && c !== 'pause' && c !== 'mute') return
      // Enter still presses a button that was reached with the keyboard.
      if (e.code === 'Enter' && e.target instanceof HTMLButtonElement && e.target.matches(':focus-visible')) return
      e.preventDefault()
      if (!e.repeat) this.press(c, 'key:' + e.code)
    }, options)
    window.addEventListener('keyup', e => { if (KEYS[e.code]) this.release(KEYS[e.code], 'key:' + e.code) }, options)
    addEventListener('blur', () => this.clear(), options)
    document.addEventListener('visibilitychange', () => document.hidden && this.clear(), options)
  }

  bind(el: HTMLElement, control: Control) {
    el.style.touchAction = 'none'
    const up = (e: PointerEvent) => {
      this.release(control, 'ptr:' + e.pointerId)
      el.classList.toggle('pressed', this.isHeld(control))
    }
    el.addEventListener('pointerdown', e => {
      e.preventDefault()
      el.setPointerCapture(e.pointerId)
      this.press(control, 'ptr:' + e.pointerId)
      el.classList.add('pressed')
    })
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
    el.addEventListener('lostpointercapture', up)
    el.addEventListener('contextmenu', e => e.preventDefault())
    // Space and Enter hold a focused button, as a finger would.
    el.addEventListener('keydown', e => { if ((e.code === 'Space' || e.code === 'Enter') && !e.repeat) { e.preventDefault(); e.stopPropagation(); this.press(control, 'btn:' + control) } })
    const off = () => this.release(control, 'btn:' + control)
    el.addEventListener('keyup', off)
    el.addEventListener('blur', off)
  }
  press(c: Control, source: string) {
    if (!this.isHeld(c)) this.actions.add(c)
    let set = this.held.get(c)
    if (!set) this.held.set(c, set = new Set())
    set.add(source)
  }
  release(c: Control, source: string) { this.held.get(c)?.delete(source) }
  isHeld(c: Control) { return (this.held.get(c)?.size ?? 0) > 0 }
  consume(c: Control) { const pressed = this.actions.has(c); this.actions.delete(c); return pressed }
  clear() {
    this.held.clear(); this.actions.clear()
    if (typeof document !== 'undefined') document.querySelectorAll('.pressed').forEach(el => el.classList.remove('pressed'))
  }
  private axis(up: Control, down: Control) { return Number(this.isHeld(up)) - Number(this.isHeld(down)) }
  get drive() { return this.axis('on', 'back') }
  get levers() { return Object.fromEntries(LEVERS.map(l => [l, this.axis(`${l}Up`, `${l}Down`)])) as Record<Lever, number> }
  dispose() { this.controller?.abort(); this.clear() }
}
