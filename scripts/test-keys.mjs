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

// A letter the page gives a job must not be on the list that falls back to
// its position: on some keyboard it would then do another key's work.
const main = await readFile(new URL('../src/fly/main.js', import.meta.url), 'utf8');
for (const [, code] of main.matchAll(/case '(Key[A-Z])'/g)) {
  assert.equal(controlOf({ key: code[3].toLowerCase(), code: 'Slash' }), code, `${code} goes by its letter`);
}
console.log('  ok  every letter main.js listens to goes by its letter');
