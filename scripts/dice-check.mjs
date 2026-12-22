#!/usr/bin/env node
// Measures what rolling the dice ahead of time is worth.
//
//   node scripts/dice-check.mjs
//
// Three numbers, in one headless browser:
//
//   1. How long it takes, with the start menu open and nobody touching
//      anything, for the field at the head of the queue to be ready. That is
//      the wait this whole feature removes — it is spent while you are
//      reading the menu instead of after you have pressed the button.
//   2. How long that field then takes to start from, at a stand, with the
//      answer already on the shelf.
//   3. How long the same field takes with the shelf emptied, which is the
//      simulator as it was.
//
// The page is driven over the DevTools protocol, like scripts/fly-check.mjs.
// Software rendering manages about a frame a second, so both starts pay the
// same slow boot and the difference between them is the honest one.
import { startChrome } from './lib/chrome.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

const PORT = 4198;
const CDP = 9779;
const WAIT = Number(process.argv[2] ?? 300); // seconds to allow for a warm-up

const http = spawn('python3', ['-m', 'http.server', String(PORT), '--directory', 'dist'], { stdio: 'ignore' });
const chrome = startChrome([
    '--headless=new', `--remote-debugging-port=${CDP}`, '--no-sandbox', '--disable-gpu',
    '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--use-gl=angle',
    '--window-size=1280,800', 'about:blank',
  ],
  { stdio: 'ignore' },
);
const stop = () => {
  http.kill();
  chrome.kill();
};
process.on('exit', stop);

async function waitFor(url, tries = 40) {
  for (let i = 0; i < tries; i += 1) {
    try {
      return await (await fetch(url)).json();
    } catch {
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  throw new Error(`niets op ${url}`);
}

const targets = await waitFor(`http://127.0.0.1:${CDP}/json/list`);
await waitFor(`http://127.0.0.1:${PORT}/fly.html`).catch(() => {});
const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
await once(ws, 'open');
ws.addEventListener('message', (e) => {
  const msg = JSON.parse(e.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  }
});
const send = (method, params = {}) =>
  new Promise((resolve) => {
    const n = ++id;
    pending.set(n, resolve);
    ws.send(JSON.stringify({ id: n, method, params }));
  });
const evaluate = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? 'evaluate faalde');
  return r.result?.result?.value;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const go = async (url) => {
  await send('Page.navigate', { url });
  await sleep(1500);
};

await send('Runtime.enable');
await send('Page.enable');

// ---- 1. the menu, left alone -------------------------------------------
await go(`http://127.0.0.1:${PORT}/fly.html`);
await evaluate('localStorage.clear()');
await go(`http://127.0.0.1:${PORT}/fly.html`);

for (let i = 0; i < 60; i += 1) {
  if (await evaluate('!!window.__dice')) break;
  await sleep(500);
}
let queue = null;
for (let i = 0; i < 60; i += 1) {
  queue = await evaluate('window.__dice ? JSON.stringify(window.__dice.queue()) : null');
  if (queue && JSON.parse(queue).covered.length) break;
  await sleep(500);
}
if (!queue) {
  console.error('geen voorraad; menu niet geladen');
  process.exit(1);
}
const list = JSON.parse(queue);
console.log(`voorraad scherp : ${list.covered.join(' ')}`);
console.log(`voorraad wereld : ${list.world.join(' ')}`);

const began = Date.now();
let warm = null;
for (let i = 0; i < WAIT * 2; i += 1) {
  if (await evaluate('window.__dice.ready("covered")')) {
    warm = (Date.now() - began) / 1000;
    break;
  }
  await sleep(500);
}
const head = list.covered[0];
if (warm === null) {
  console.log(`${head}: niet klaar binnen ${WAIT} s — Overpass is traag of stil`);
  process.exit(1);
}
console.log(`${head} klaar na ${warm.toFixed(1)} s met het menu open`);
const shelf = await evaluate('JSON.stringify(JSON.parse(localStorage.getItem("fly.ground.index") || "[]"))');
console.log(`op de plank: ${shelf}`);
// What the readiness line under the dice says at this moment.
console.log(`onder de dobbelstenen: "${await evaluate('document.querySelector(\'[data-el="ready"]\')?.textContent ?? ""')}"`);

// ---- 2. starting there, with the answer in hand -------------------------
//
// What is timed is the loading line itself. "Looking for a stand…" is the
// line that was on the screen in the report that started this work, and the
// seconds it stays there are the seconds this feature is about.
const boot = async (label) => {
  const t0 = Date.now();
  await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/fly.html?start=${head}&from=stand` });
  let stand = 0;
  let last = null;
  let since = Date.now();
  let up = null;
  for (let i = 0; i < WAIT * 10; i += 1) {
    const line = await evaluate("document.querySelector('#loading')?.textContent ?? ''");
    const now = Date.now();
    if (line !== last) {
      if (last && /stand|asking/i.test(last)) stand += now - since;
      last = line;
      since = now;
    }
    if (await evaluate('!!window.__fly')) {
      if (last && /stand|asking/i.test(last)) stand += now - since;
      up = (now - t0) / 1000;
      break;
    }
    await sleep(100);
  }
  const state = await evaluate(
    'window.__fly ? JSON.stringify({stands: window.__fly.fieldGround?.stands?.length ?? 0, plank: (JSON.parse(localStorage.getItem("fly.ground.index") || "[]")).length}) : null',
  );
  console.log(
    `${label}: ${up === null ? 'niet geladen' : up.toFixed(1) + ' s totaal'}, ` +
      `${(stand / 1000).toFixed(1)} s zoekend naar een opstelplaats ${state ?? ''}`,
  );
  return { up, stand: stand / 1000 };
};
const hot = await boot(`${head} vanaf de plank`);

// ---- 3. the same field, cold -------------------------------------------
//
// With a pause first, and the pause is not politeness for its own sake. Ask
// Overpass the same question twice inside a minute and the second one comes
// back "that server is busy" in ten seconds flat — which measures the rate
// limiter rather than the feature.
console.log('even wachten, zodat Overpass dezelfde vraag niet als spam ziet…');
await sleep(150000);
await evaluate('localStorage.clear()');
const cold = await boot(`${head} koud`);

if (hot.up !== null && cold.up !== null) {
  console.log(
    `scheelt ${(cold.stand - hot.stand).toFixed(1)} s op het laadscherm ` +
      `(${(cold.up - hot.up).toFixed(1)} s op de hele start)`,
  );
}
process.exit(0);
