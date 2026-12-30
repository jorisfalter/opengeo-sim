#!/usr/bin/env node
// The bridges, in the page.
//
//   npm run build && node scripts/test-bridges-sky.mjs [<map for the pictures>]
//
// scripts/test-bridges.mjs checks in Node which ways are bridges and how high
// their decks stand. This is the part it cannot reach: that cars.js lays the
// decks of a real tile on real terrain, that the shader compiles, and that a
// deck is in the picture over the water where there was none.
import { tileAt } from '../src/fly/vectortile.js';
import { createCarLoader } from '../src/fly/cartiles.js';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { startChrome } from './lib/chrome.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

const PORT = 4587;
const CDP = 9895;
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



// Lagos: the Third Mainland Bridge, eleven kilometres over the lagoon. The
// middle of the longest bridge in the tile under the place.
const PLACE = [6.50, 3.40];
const { x, y } = tileAt(...PLACE, 13);
const { bridges } = await createCarLoader().load({ z: 13, x, y });
let spot = null;
for (let i = 0; i < bridges.starts.length - 1; i += 1) {
  const [from, to] = [bridges.starts[i], bridges.starts[i + 1]];
  if (!spot || to - from > spot.points) {
    const mid = (from + to) >> 1;
    spot = { points: to - from, lat: bridges.points[mid * 2], lon: bridges.points[mid * 2 + 1] };
  }
}
if (!spot || spot.points < 40) { console.error(`geen lange brug in de tegel: ${JSON.stringify(spot)}`); process.exit(1); }
note(`${bridges.starts.length - 1} bridges, ${bridges.km.toFixed(1)} km; the longest has its middle at ${spot.lat.toFixed(5)}, ${spot.lon.toFixed(5)}`);

await send('Runtime.enable');
await send('Page.enable');
await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/fly.html?lat=${spot.lat}&lon=${spot.lon}&alt=400&hdg=0&coach=0&traffic=0&time=12:00&cloud=FEW200&vis=40000&trees=0&buildings=0&pylons=0&ships=0` });
for (let i = 0; i < 180 && !(await evaluate('!!window.__fly')); i += 1) await sleep(1);
if (!(await evaluate('!!window.__fly'))) { console.error('niet geladen'); process.exit(1); }
note('page loaded');
// Held where it is: paused, or the aeroplane flies out of the tile while it
// loads. The page dresses the ground only while its clock runs, so the cars'
// cells are asked for from here.
await evaluate(`(() => {
  window.__fly.pause(true);
  setInterval(() => window.__fly.cars.update(${spot.lat}, ${spot.lon}, 0, { night: 0, agl: 300, hour: 12 }), 300);
})()`);
const state = async () => JSON.parse(await evaluate('JSON.stringify(window.__fly.cars.state())'));
let now = await state();
for (let i = 0; i < 300 && !(now.cells && now.built + now.failed === now.cells); i += 1) {
  await sleep(1);
  now = await state();
  if (i % 30 === 29) note(`${now.built} of ${now.cells} cells built, ${now.failed} failed${problems.length ? `; ${problems[0].slice(0, 200)}` : ''}`);
}
note('cells built');
console.log('     ', JSON.stringify(now));
check('bridges laid, on piers', `${now.bridges} bridges, ${now.bridgeKm} km, ${now.piers} piers`, now.bridges >= 3 && now.bridgeKm >= 3 && now.piers > 20);

// The camera beside the bridge and above it, and the picture taken with and
// without the decks in one turn of the page.
const see = (cars) => `(async () => {
  const { viewer } = window.__fly;
  const { scene, camera } = viewer;
  const Carto = camera.positionCartographic.constructor;
  const rad = Math.PI / 180;
  const at = new Carto(${spot.lon} * rad, (${spot.lat} - 0.0045) * rad);
  const pin = () => {
    at.height = (scene.globe.getHeight(at) ?? 0) + 180;
    camera.setView({ destination: scene.globe.ellipsoid.cartographicToCartesian(at), orientation: { heading: 0, pitch: -20 * rad, roll: 0 } });
  };
  const off = scene.preRender.addEventListener(pin);
  for (let i = 0; i < 24; i += 1) {
    await new Promise((r) => setTimeout(r, 250));
    if (i > 8 && scene.globe.tilesLoaded) break;
  }
  const all = [...Array(scene.primitives.length).keys()].map((i) => scene.primitives.get(i));
  const mine = all.filter((p) => p.kind === 'decks');
  const moving = all.filter((p) => p.shared?.mesh && p.kind !== 'decks');
  if (!mine.length) { off(); return JSON.stringify({ none: true }); }
  for (const p of moving) p.show = ${cars};
  const gl = scene.context._gl;
  const [w, h] = [scene.canvas.width, scene.canvas.height];
  const shoot = () => {
    scene.render();
    const px = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return px;
  };
  const differ = (a, b) => { let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 36) n += 1; return n; };
  scene.render();
  const url = scene.canvas.toDataURL('image/png');
  const before = shoot();
  const first = shoot();
  for (const p of mine) p.show = false;
  const bare = shoot();
  const bareUrl = scene.canvas.toDataURL('image/png');
  for (const p of mine) p.show = true;
  for (const p of moving) p.show = true;
  off();
  // The waves move between two pictures, so not "what changed" but "what
  // turned the grey of a deck": no colour in it, neither dark nor white.
  const grey = (px, i) => Math.abs(px[i] - px[i + 1]) < 14 && Math.abs(px[i + 1] - px[i + 2]) < 14 && px[i] > 45 && px[i] < 215;
  const turned = (a, b) => { let n = 0; for (let i = 0; i < a.length; i += 4) if (grey(a, i) && !grey(b, i)) n += 1; return n; };
  return JSON.stringify({ still: turned(first, before), drawn: turned(first, bare), changed: differ(first, bare), url, bareUrl });
})()`;
const got = JSON.parse(await evaluate(see(false)));
check('the decks are drawn', got.none ? 'no deck primitive' : 'a primitive of decks', !got.none);
if (!got.none) {
  if (SHOTS) {
    writeFileSync(resolve(SHOTS, 'bridge.png'), Buffer.from(got.url.split(',')[1], 'base64'));
    writeFileSync(resolve(SHOTS, 'no-bridge.png'), Buffer.from(got.bareUrl.split(',')[1], 'base64'));
    const withCars = JSON.parse(await evaluate(see(true)));
    writeFileSync(resolve(SHOTS, 'bridge-cars.png'), Buffer.from(withCars.url.split(',')[1], 'base64'));
  }
  check('a bridge stands in the picture where there was none', `${got.drawn} pixels turned deck grey, ${got.still} by themselves`, got.drawn > 1500 + 2 * got.still);
}
await evaluate('window.__fly.cars.toggle(false)');
check('switched off with the cars', 'hidden', await evaluate(`(() => { const s = window.__fly.viewer.scene.primitives; return [...Array(s.length).keys()].map((i) => s.get(i)).filter((p) => p.kind === 'decks').every((p) => !p.show); })()`));
check('nothing was thrown', problems.length ? problems[0].slice(0, 300) : 'no exceptions', problems.length === 0);

stop();
if (fails.length) { console.error(`\n${fails.length} mislukt: ${fails.join('; ')}`); process.exit(1); }
console.log('\nDe bruggen staan.');
process.exit(0);
