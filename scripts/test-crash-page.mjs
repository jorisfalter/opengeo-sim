#!/usr/bin/env node
// Flying into the ground, in the page: the card, and the way back.
//
//   npm run build && node scripts/test-crash-page.mjs
//
// `scripts/test-crash.mjs` flies the arrivals through the rule in Node. This
// is the other half, which only a browser has: that the page stops when the
// rule says so, that the card says what happened in the words of the device
// in the visitor's hands, that one press puts the aeroplane back on the
// runway it started from — parked, on the brake, no taxi route — and that it
// does all of that on a phone held sideways as well as at a desk.
//
// The aeroplane is not flown up: software rendering runs the simulation at a
// fraction of real time and a take-off would take minutes. It is lifted
// seventy metres over its own runway with the model's own reset, behind the
// page's back, and the nose is then pushed down with the arrow key — which
// is the newcomer's mistake, made the newcomer's way.
import { startChrome } from './lib/chrome.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

const PORT = 4547;
const CDP = 9853;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let bad = 0;
const yes = (what, ok, detail = '') => {
  if (!ok) bad += 1;
  console.log(`${ok ? '  ok ' : '  XX '} ${what}${detail ? `: ${detail}` : ''}`);
};

const http = spawn('python3', ['-m', 'http.server', String(PORT), '--directory', 'dist'], { stdio: 'ignore' });
const chrome = startChrome([
  '--headless=new', `--remote-debugging-port=${CDP}`, '--no-sandbox', '--disable-gpu',
  '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--use-gl=angle',
  '--window-size=1280,800', 'about:blank',
], { stdio: 'ignore' });
const stop = () => {
  http.kill();
  chrome.kill();
};
const bail = (error) => {
  console.error(String(error?.stack ?? error));
  stop();
  process.exit(1);
};
process.on('unhandledRejection', bail);
process.on('uncaughtException', bail);
process.on('exit', stop);

let targets;
for (let i = 0; i < 120 && !targets; i += 1) {
  try {
    targets = await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json();
  } catch {
    await sleep(500);
  }
}
if (!targets) bail('Chrome start niet');
const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
await once(ws, 'open');
let id = 0;
const pending = new Map();
ws.addEventListener('message', (event) => {
  const msg = JSON.parse(event.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  }
});
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const n = ++id;
    const timer = setTimeout(() => reject(new Error(`${method}: geen antwoord`)), 120000);
    pending.set(n, (value) => {
      clearTimeout(timer);
      resolve(value);
    });
    ws.send(JSON.stringify({ id: n, method, params }));
  });
const evaluate = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) {
    throw new Error(r.result.exceptionDetails.exception?.description ?? r.result.exceptionDetails.text);
  }
  return r.result?.result?.value;
};
const key = async (name, code, vk, down, text) =>
  send('Input.dispatchKeyEvent', {
    type: down ? 'keyDown' : 'keyUp', key: name, code, windowsVirtualKeyCode: vk, ...(down && text ? { text } : {}),
  });
const state = async () => JSON.parse(await evaluate(`JSON.stringify((() => {
  const a = __fly.aircraft;
  const card = document.querySelector('.fly-crash');
  const box = (n) => { const r = n.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, h: r.height }; };
  return {
    agl: a.agl, kias: a.kias, lat: a.lat, lon: a.lon, onGround: a.onGround, brakes: a.brakes,
    crashed: __fly.crashed?.kind ?? null,
    open: card.classList.contains('is-open'),
    text: card.querySelector('.fly-crash__sheet').innerText,
    focus: document.activeElement?.dataset?.crash ?? null,
    buttons: [...card.querySelectorAll('button')].map(box),
    sheet: box(card.querySelector('.fly-crash__sheet')),
    view: { w: innerWidth, h: innerHeight },
    brakeKey: document.querySelector('[data-action="brakes"]')?.textContent ?? '',
    taxi: Boolean(__fly.taxi.active),
    role: card.getAttribute('role'),
  };
})())`));

await send('Runtime.enable');
await send('Page.enable');

for (const device of ['keys', 'touch']) {
  console.log(device === 'keys' ? '\nAan een bureau' : '\nEen telefoon op zijn kant, 844 × 390');
  if (device === 'touch') {
    await send('Emulation.setDeviceMetricsOverride', { width: 844, height: 390, deviceScaleFactor: 1, mobile: true });
    await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  }
  await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/fly.html?start=lflb&coach=0&traffic=0&bare&vol=0` });
  let loaded = false;
  for (let i = 0; i < 300 && !loaded; i += 1) {
    await sleep(500);
    loaded = await evaluate('!!window.__fly').catch(() => false);
  }
  if (!loaded) bail('de pagina laadde niet');
  await sleep(2000);
  const home = await state();
  yes('parked on the runway, no card', home.onGround && !home.open && home.crashed === null);

  await evaluate(`(() => {
    const a = __fly.aircraft;
    const ground = __fly.groundHeight(a.lat, a.lon);
    __fly.sim.teleport({
      lat: a.lat, lon: a.lon, alt: ground + 70, groundHeight: ground, heading: a.heading * 180 / Math.PI,
      speed: 160, onGround: false, gear: true, flaps: 1, throttle: 0.6,
    });
    __fly.controls.setThrottle(0.6);
  })()`);
  await key('ArrowUp', 'ArrowUp', 38, true);
  let hit = null;
  for (let i = 0; i < 400 && !hit; i += 1) {
    await sleep(500);
    const now = await state();
    if (now.open) hit = now;
    else if (now.onGround && i > 20 && now.kias < 5) break;
  }
  await key('ArrowUp', 'ArrowUp', 38, false);
  yes('the nose held down from 70 m ends the flight', Boolean(hit) && hit.crashed === 'sink', hit ? hit.text.replace(/\s+/g, ' ') : 'no card');
  if (!hit) continue;

  yes('it is an alert dialog with the first button focused', hit.role === 'alertdialog' && hit.focus === 'again');
  yes('it says the rate and what to do', /[\d,]+ ft\/min/.test(hit.text) && /Try again from /.test(hit.text));
  yes(device === 'touch' ? 'in a thumb\'s words, with no key in it' : 'in a keyboard\'s words',
    device === 'touch' ? /thumb/.test(hit.text) && !/hold ↓/.test(hit.text) : /hold ↓/.test(hit.text));
  yes('the whole card is on the screen and the buttons are 44 px',
    hit.sheet.left >= 0 && hit.sheet.top >= 0 && hit.sheet.right <= hit.view.w && hit.sheet.bottom <= hit.view.h &&
      hit.buttons.every((b) => b.h >= 44),
    `${Math.round(hit.sheet.left)},${Math.round(hit.sheet.top)} – ${Math.round(hit.sheet.right)},${Math.round(hit.sheet.bottom)} of ${hit.view.w}×${hit.view.h}`);

  // Stopped: the same aeroplane a second later, and still after the keys a
  // startled visitor presses.
  await sleep(1200);
  const still = await state();
  yes('the flight has stopped', still.open && still.agl === hit.agl && still.kias === hit.kias);
  await key('Tab', 'Tab', 9, true);
  await key('Tab', 'Tab', 9, false);
  const tabbed = await state();
  await key('Tab', 'Tab', 9, true);
  await key('Tab', 'Tab', 9, false);
  const round = await state();
  yes('Tab goes round the two buttons', tabbed.focus === 'menu' && round.focus === 'again');

  if (device === 'keys') {
    await key('Enter', 'Enter', 13, true, '\r');
    await key('Enter', 'Enter', 13, false);
  } else {
    await evaluate(`document.querySelector('[data-crash="again"]').click()`);
  }
  let back = null;
  for (let i = 0; i < 240 && !back; i += 1) {
    await sleep(500);
    const now = await state();
    if (!now.open) back = now;
  }
  await sleep(2500);
  back = back && (await state());
  const metres = back ? Math.hypot((back.lat - home.lat) * 111320, (back.lon - home.lon) * 77800) : NaN;
  yes(device === 'keys' ? 'Return puts the aeroplane back where it started' : 'a tap puts the aeroplane back where it started',
    Boolean(back) && back.onGround && metres < 30 && back.crashed === null, `${Math.round(metres)} m from the start`);
  yes('parked on the brake, and the button says so', Boolean(back) && back.brakes && /ON/.test(back.brakeKey), back?.brakeKey);
  yes('the tower does not mistake it for a landing', Boolean(back) && !back.taxi);
}

console.log(bad ? `\n${bad} mislukt` : '\nAlles goed');
stop();
process.exit(bad ? 1 : 0);
