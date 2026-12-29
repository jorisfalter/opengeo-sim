#!/usr/bin/env node
// The trains, in the page.
//
//   npm run build && node scripts/test-trains-sky.mjs [<map for the pictures>]
//
// scripts/test-trains.mjs checks in Node where the trains are. This is the
// part it cannot reach: that cars.js lays the tracks of a real tile, that the
// shader compiles, that a train is in the picture where traintiles.js says
// it is, that it moves, and that its windows are lit after dark.
import { tileAt } from '../src/fly/vectortile.js';
import { createCarLoader } from '../src/fly/cartiles.js';
import { PITCH_M, carriageAt } from '../src/fly/traintiles.js';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { startChrome } from './lib/chrome.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

const PORT = 4583;
const CDP = 9891;
const SHOTS = process.argv[2];
const started = Date.now();
const note = (text) => console.log(`      ${Math.round((Date.now() - started) / 1000)} s: ${text}`);
const http = spawn('python3', ['-m', 'http.server', String(PORT), '--directory', 'dist'], { stdio: 'ignore' });
const chrome = startChrome([
  '--headless=new', `--remote-debugging-port=${CDP}`, '--no-sandbox', '--disable-gpu',
  '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--use-gl=angle',
  '--window-size=800,520', 'about:blank',
], { stdio: 'ignore' });
const stop = () => { http.kill(); chrome.kill(); };
process.on('exit', stop);
const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));

async function waitFor(url, json = true) {
  for (let i = 0; i < 120; i += 1) {
    try {
      const response = await fetch(url);
      if (!response.ok) throw Error(response.statusText);
      return json ? await response.json() : await response.text();
    } catch { await sleep(0.5); }
  }
  throw new Error(`niets op ${url}`);
}
const targets = await waitFor(`http://127.0.0.1:${CDP}/json/list`);
await waitFor(`http://127.0.0.1:${PORT}/fly.html`, false);
const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
const problems = [];
await once(ws, 'open');
ws.addEventListener('message', (event) => {
  const msg = JSON.parse(event.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  if (msg.method === 'Runtime.exceptionThrown') {
    problems.push(msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text);
  }
});
const send = (method, params = {}) => new Promise((resolve) => {
  id += 1;
  pending.set(id, resolve);
  ws.send(JSON.stringify({ id, method, params }));
});
const evaluate = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? 'evaluate faalde');
  return r.result?.result?.value;
};
const fails = [];
const check = (what, got, good) => {
  console.log(`${good ? 'ok  ' : 'FOUT'}  ${what}: ${got}`);
  if (!good) fails.push(what);
};


// Chambéry: the line to Aix-les-Bains runs along the lake, past the end of
// the runway. The piece of track nearest the apron, and a moment at which the
// middle of a passenger train is on it.
const FIELD = [45.6381, 5.8802];
const { x, y } = tileAt(...FIELD, 13);
let spot = null;
for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [-1, 0], [0, -1]]) {
  const { rails } = await createCarLoader().load({ z: 13, x: x + dx, y: y + dy });
  for (let i = 0; i < (rails?.runs.length ?? 0) / 4; i += 1) {
    const [lat, lon] = [(rails.points[i * 4] + rails.points[i * 4 + 2]) / 2, (rails.points[i * 4 + 1] + rails.points[i * 4 + 3]) / 2];
    const far = Math.hypot((lat - FIELD[0]) * 111320, (lon - FIELD[1]) * 111320 * Math.cos((lat * Math.PI) / 180));
    const run = [...rails.runs.subarray(i * 4, i * 4 + 4)];
    if (run[1] > 60 && (!spot || far < spot.far)) spot = { far, lat, lon, run };
  }
  if (spot && spot.far < 2000) break;
}
if (!spot || spot.far > 2500) { console.error(`geen spoor bij het veld: ${JSON.stringify(spot)}`); process.exit(1); }
const [u, du, way, seed] = spot.run;
for (let s = 0; s < 3600 && spot.seconds == null; s += 0.25) {
  for (let k = 0; k <= Math.ceil(du / PITCH_M); k += 1) {
    const c = carriageAt([u, k, du, way, seed], s, 1);
    if (c && !c.goods && c.cars >= 4 && c.j >= 1 && c.j < c.cars - 1 && c.t > 0.4 && c.t < 0.6) { spot.seconds = s; spot.train = c; }
  }
}
note(`track ${Math.round(spot.far)} m from the field at ${spot.lat.toFixed(5)}, ${spot.lon.toFixed(5)}; a train of ${spot.train.cars} at ${spot.seconds} s`);

await send('Runtime.enable');
await send('Page.enable');
await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/fly.html?start=LFLB&coach=0&traffic=0&time=12:00&cloud=FEW200&vis=40000&trees=0&buildings=0&pylons=0` });
for (let i = 0; i < 180 && !(await evaluate('!!window.__fly')); i += 1) await sleep(1);
if (!(await evaluate('!!window.__fly'))) { console.error('niet geladen'); process.exit(1); }
note('page loaded');
const state = async () => JSON.parse(await evaluate('JSON.stringify(window.__fly.cars.state())'));
let now = await state();
for (let i = 0; i < 240 && !(now.cells && now.built + now.failed === now.cells); i += 1) { await sleep(1); now = await state(); }
note('cells built');
console.log('     ', JSON.stringify(now));
check('tracks laid, with places for carriages', `${now.railKm} km, ${now.carriages} places`, now.railKm >= 3 && now.carriages > 100);
check('by day most trains run', now.trains, now.trains > 0.7 && now.trains <= 0.8);

// The camera above the piece, the trains' clock set, and the picture taken
// with and without them in one turn of the page, so that the frame loop
// cannot come in between.
const see = (seconds, night) => `(async () => {
  const { viewer } = window.__fly;
  const { scene, camera } = viewer;
  const Carto = camera.positionCartographic.constructor;
  const rad = Math.PI / 180;
  const at = new Carto(${spot.lon} * rad, ${spot.lat} * rad);
  const pin = () => {
    at.height = (scene.globe.getHeight(at) ?? 235) + 260;
    camera.setView({ destination: scene.globe.ellipsoid.cartographicToCartesian(at), orientation: { heading: 0, pitch: -88 * rad, roll: 0 } });
  };
  const off = scene.preRender.addEventListener(pin);
  for (let i = 0; i < 24; i += 1) {
    await new Promise((r) => setTimeout(r, 250));
    if (i > 8 && scene.globe.tilesLoaded) break;
  }
  const mine = [...Array(scene.primitives.length).keys()].map((i) => scene.primitives.get(i)).filter((p) => p.shared?.vs?.includes('livery'));
  if (!mine.length) { off(); return JSON.stringify({ none: true }); }
  const light = mine[0].shared.light;
  const was = { ...light };
  const gl = scene.context._gl;
  const [w, h] = [scene.canvas.width, scene.canvas.height];
  const shoot = () => {
    scene.render();
    const px = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return px;
  };
  const differ = (a, b) => { let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 36) n += 1; return n; };
  Object.assign(light, { time: ${seconds}, busy: 1, night: ${night} });
  scene.render();
  const url = scene.canvas.toDataURL('image/png');
  const before = shoot();
  const first = shoot();
  light.time = ${seconds} + 1;
  const later = shoot();
  light.time = ${seconds};
  for (const p of mine) p.show = false;
  const bare = shoot();
  for (const p of mine) p.show = true;
  // Lit windows: bright and warm where there was no train.
  let lit = 0;
  for (let i = 0; i < first.length; i += 4) if (first[i] > 200 && first[i] - bare[i] > 60 && first[i] >= first[i + 2]) lit += 1;
  Object.assign(light, was);
  off();
  return JSON.stringify({ still: differ(before, first), drawn: differ(first, bare), moved: differ(first, later), lit, url });
})()`;
const look = async (name, ...args) => {
  const got = JSON.parse(await evaluate(see(...args)));
  if (SHOTS && got.url) writeFileSync(resolve(SHOTS, `${name}.png`), Buffer.from(got.url.split(',')[1], 'base64'));
  return got;
};
const day = await look('train', spot.seconds, 0);
check('the trains are drawn', day.none ? 'no train primitive' : 'a primitive with the train shader', !day.none);
if (!day.none) {
  const say = (got) => `${got.drawn} pixels, ${got.still} change by themselves`;
  check('a train is in the picture where the timetable says', say(day), day.drawn > 300 + 2 * day.still);
  check('a second later it has driven on', `${day.moved} pixels`, day.moved > 150 + 2 * day.still);
  const dark = await look('train-night', spot.seconds, 1);
  check('after dark its windows are lit', `${dark.lit} pixels`, dark.lit > 40);
  const empty = await look('no-train', spot.seconds + 225, 0);
  check('and between two trains the track is empty', say(empty), empty.drawn < 40 + 2 * empty.still);
}
await evaluate('window.__fly.cars.toggle(false)');
check('switched off with the cars', 'hidden', await evaluate(`(() => { const s = window.__fly.viewer.scene.primitives; return [...Array(s.length).keys()].map((i) => s.get(i)).filter((p) => p.shared?.vs?.includes('livery')).every((p) => !p.show); })()`));
check('nothing was thrown', problems.length ? problems[0].slice(0, 300) : 'no exceptions', problems.length === 0);

stop();
if (fails.length) { console.error(`\n${fails.length} mislukt: ${fails.join('; ')}`); process.exit(1); }
console.log('\nDe treinen rijden.');
process.exit(0);
