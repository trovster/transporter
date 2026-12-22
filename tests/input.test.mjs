import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { modules } from './harness.mjs'
const { server, result: [{ Input }] } = await modules(['game/Input'])
after(() => server.close())
class Button extends EventTarget {
  style = {}; classes = new Set()
  classList = { add: c => this.classes.add(c), toggle: (c, on) => on ? this.classes.add(c) : this.classes.delete(c) }
  setPointerCapture() {}
  pointer(type, pointerId) { const event = new Event(type, { cancelable: true }); event.pointerId = pointerId; this.dispatchEvent(event) }
}
test('two fingers can hold two controls and release them independently', () => {
  const input = new Input(false), up = new Button(), on = new Button()
  input.bind(up, 'rearUp'); input.bind(on, 'on')
  up.pointer('pointerdown', 1); on.pointer('pointerdown', 2)
  assert.equal(input.levers.rear, 1); assert.equal(input.drive, 1)
  on.pointer('pointerup', 2)
  assert.equal(input.drive, 0); assert.equal(input.levers.rear, 1)
  up.pointer('pointercancel', 1)
  assert.equal(input.levers.rear, 0)
})
test('a key and a finger on one control do not release one another, and opposites cancel', () => {
  const input = new Input(false)
  input.press('frontUp', 'key:KeyQ'); input.press('frontUp', 'ptr:1'); input.release('frontUp', 'ptr:1')
  assert.equal(input.levers.front, 1)
  input.press('frontDown', 'key:KeyA')
  assert.equal(input.levers.front, 0)
  input.clear()
  assert.equal(input.levers.front, 0)
})
