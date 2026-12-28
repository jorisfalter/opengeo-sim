#!/usr/bin/env node
// The keys, pressed as keyboards from different countries send them.
//
//   node scripts/test-keys.mjs
//
// Every text in the simulator names a key by the letter on it: "hold W",
// "press G". The keys used to be read by position, so on a French or Belgian
// keyboard W did nothing and the first take-off stopped at its second step.
// This drives the page's own `createControls` with the events such keyboards
// send, without a browser.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

class Node extends EventTarget {}
globalThis.HTMLElement = class extends Node {};
globalThis.window = new Node();
globalThis.document = new Node();
Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'test', getGamepads: () => [] }, configurable: true });
const { createControls, controlOf } = await import('../src/fly/controls.js');

const heard = [];
const controls = createControls(new Node(), { onAction: (code) => heard.push(code) });
const send = (type, key, code, more = {}) =>
  window.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { key, code, ...more }));
/** Holds a key for a second and returns what the axes did meanwhile. */
const hold = (key, code) => {
  controls.setThrottle(0.5);
  heard.length = 0;
  send('keydown', key, code);
  const { yaw, roll } = controls.sample(1);
  const throttle = controls.state.throttle - 0.5;
  send('keyup', key, code);
  const after = controls.sample(0);
  assert.equal(Math.abs(after.yaw) + Math.abs(after.roll), 0, `${key} is let go`);
  return { throttle, yaw, roll, action: heard[0] };
};

// Where the letters sit that are not in their American place.
const LAYOUTS = {
  American: {},
  'French / Belgian': { a: 'KeyQ', q: 'KeyA', z: 'KeyW', w: 'KeyZ', m: 'Semicolon', ',': 'KeyM', '-': 'Digit6' },
  German: { y: 'KeyZ', z: 'KeyY', '-': 'Slash' },
  Dvorak: { w: 'Comma', s: 'Semicolon', q: 'KeyX', e: 'KeyD', d: 'KeyH', g: 'KeyU', b: 'KeyN', ',': 'KeyW', '.': 'KeyE' },
};
const SIGNS = { ',': 'Comma', '-': 'Minus' };
for (const [name, moved] of Object.entries(LAYOUTS)) {
  const press = (key) => hold(key, moved[key] ?? SIGNS[key] ?? `Key${key.toUpperCase()}`);
  assert.equal(press('w').throttle, 0.5, `${name}: W opens the throttle`);
  assert.equal(press('W').throttle, 0.5, `${name}: and with caps lock on`);
  assert.equal(press('s').throttle, -0.5, `${name}: S closes it`);
  assert.equal(press('-').throttle, -0.5, `${name}: so does the minus`);
  assert.deepEqual([press('q').yaw, press('e').yaw], [-1, 1], `${name}: Q and E are the rudder`);
  assert.deepEqual([press('a').roll, press('d').roll], [-1, 1], `${name}: A and D roll`);
  const comma = press(',');
  assert.deepEqual([comma.yaw, comma.action], [-1, 'Comma'], `${name}: the comma is rudder, not the control law`);
  assert.equal(press('m').action, 'law', `${name}: M is the control law`);
  for (const key of 'gbpykx') assert.equal(press(key).action, `Key${key.toUpperCase()}`, `${name}: ${key}`);
  console.log(`  ok  ${name}: every key does what is printed on it`);
}

assert.equal(hold('z', 'KeyW').throttle, 0.5, 'the French Z still opens the throttle, by position');
assert.equal(hold('ц', 'KeyW').throttle, 0.5, 'a Cyrillic keyboard goes by position');
assert.equal(hold('&', 'Digit1').action, 'Digit1', 'the French 1 needs no shift');
assert.equal(controlOf({ key: '.', code: 'NumpadDecimal' }), 'NumpadDecimal', 'the number pad is left alone');
assert.equal(controlOf({ code: 'KeyP' }), 'KeyP', 'an event without a character goes by position');
console.log('  ok  what prints no control keeps its position');

// The keyup says another character than the keydown when shift came between.
send('keydown', ',', 'KeyM');
send('keyup', '?', 'KeyM');
assert.equal(controls.sample(0).yaw, 0, 'a key is released whatever its keyup says');
send('keydown', 'w', 'KeyZ');
window.dispatchEvent(new Event('blur'));
assert.equal(controls.isHeld('KeyW'), false, 'leaving the window lets go of everything');
console.log('  ok  nothing stays held');

// A click on the picture makes the mouse the stick, and an arrow key takes it
// back. In pointer events: Cesium cancels them on the same canvas, and then a
// browser sends no mouse events at all (scripts/sky-check.mjs clicks for real).
{
  const canvas = new Node();
  const lock = (node) => {
    document.pointerLockElement = node;
    document.dispatchEvent(new Event('pointerlockchange'));
  };
  canvas.requestPointerLock = () => lock(canvas);
  document.exitPointerLock = () => lock(null);
  window.innerWidth = 1280;
  window.innerHeight = 800;
  const said = [];
  let mouseFlies = true;
  const yoke = createControls(canvas, { onNotice: (text) => said.push(text), mouseFlies: () => mouseFlies });
  const click = (pointerType = 'mouse') => canvas.dispatchEvent(Object.assign(new Event('pointerdown'), { pointerType, button: 0 }));
  const move = (movementX, movementY, buttons = 0) =>
    window.dispatchEvent(Object.assign(new Event('pointermove'), { pointerType: 'mouse', buttons, movementX, movementY }));

  click();
  move(0, 200);
  assert.equal(yoke.sample(0).pitch, 0.5, 'the mouse pulled back lifts the nose, as ↓ does');
  move(200, 0);
  assert.equal(yoke.sample(0).roll, 0.5, 'and to the right rolls right');
  move(-190, -190);
  assert.deepEqual([yoke.sample(0).pitch, yoke.sample(0).roll], [0, 0], 'near the middle is the middle');
  send('keydown', 'w', 'KeyW');
  send('keyup', 'w', 'KeyW');
  assert.deepEqual([yoke.state.yoke, yoke.state.source], [true, 'mouse'], 'the throttle leaves the mouse flying');
  send('keydown', 'Shift', 'ShiftLeft', { shiftKey: true });
  send('keydown', 'ArrowLeft', 'ArrowLeft', { shiftKey: true });
  send('keyup', 'ArrowLeft', 'ArrowLeft', { shiftKey: true });
  send('keyup', 'Shift', 'ShiftLeft');
  assert.equal(yoke.state.yoke, true, 'a glance leaves the mouse flying');

  for (const [key, axis, want] of [['ArrowDown', 'pitch', 1], ['ArrowUp', 'pitch', -1], ['ArrowLeft', 'roll', -1], ['ArrowRight', 'roll', 1]]) {
    if (!yoke.state.yoke) click();
    move(90, 90);
    send('keydown', key, key);
    assert.equal(yoke.sample(0)[axis], want, `${key} steers after a click on the picture`);
    assert.deepEqual([document.pointerLockElement, yoke.state.source], [null, 'keyboard'], `${key} frees the pointer`);
    click();
    assert.equal(yoke.state.yoke, false, 'a click while an arrow is held does not take the stick');
    send('keyup', key, key);
  }
  assert.match(said.at(-1), /arrow keys/, 'and it is said');

  click();
  move(200, 200);
  lock(null); // Escape: the browser's own, no key event
  click();
  const { pitch, roll } = yoke.sample(0);
  assert.deepEqual([pitch, roll], [0, 0], 'the next click starts from the middle');
  // The browser hands the pointer over a frame later; an arrow can be first.
  yoke.releaseYoke();
  canvas.requestPointerLock = () => {};
  click();
  send('keydown', 'ArrowDown', 'ArrowDown');
  lock(canvas);
  assert.deepEqual([yoke.sample(0).pitch, document.pointerLockElement], [1, null], 'an arrow before the hand-over wins');
  send('keyup', 'ArrowDown', 'ArrowDown');
  click();
  send('keydown', 'ArrowDown', 'ArrowDown');
  send('keyup', 'ArrowDown', 'ArrowDown');
  lock(canvas);
  assert.deepEqual([yoke.state.yoke, document.pointerLockElement], [false, null], 'also when it was only a tap');
  canvas.requestPointerLock = () => lock(canvas);
  click();
  assert.equal(yoke.state.yoke, true, 'and the next click works again');
  mouseFlies = false;
  yoke.sample(0);
  assert.equal(document.pointerLockElement, null, 'a menu or Free look gets the pointer back');
  click();
  assert.equal(yoke.state.yoke, false, 'and a click there does not take it');
  mouseFlies = true;
  click('touch');
  assert.equal(yoke.state.yoke, false, 'a finger is not a mouse');
  move(100, 0, 2);
  assert.ok(yoke.sample(0).look.yaw > 0.3, 'a drag with the right button turns the head');
  console.log('  ok  the arrow keys fly, also after a click on the picture');
}

// A letter the page gives a job must not be on the list that falls back to
// its position: on some keyboard it would then do another key's work.
const main = await readFile(new URL('../src/fly/main.js', import.meta.url), 'utf8');
for (const [, code] of main.matchAll(/case '(Key[A-Z])'/g)) {
  assert.equal(controlOf({ key: code[3].toLowerCase(), code: 'Slash' }), code, `${code} goes by its letter`);
}
console.log('  ok  every letter main.js listens to goes by its letter');
