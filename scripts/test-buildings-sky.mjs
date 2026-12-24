#!/usr/bin/env node
// Buildings everywhere, in a real browser: does the stream fill places that
// were never baked, and does it leave a baked one alone?
//
//   npm run build && flock /var/lib/quota-worker/ports.lock node scripts/test-buildings-sky.mjs [--shots /tmp/buildings]
//
// For each place the page starts in the air over it and the test waits for
// the cell underneath to stand at full detail. The aeroplane keeps flying —
// pausing the simulator pauses the scenery as well — so this is also the
// stream following a moving aeroplane, at 160 kt.
// It prints how long that took, how many buildings and tiles are up, and the
// JS heap; with --shots it saves a photograph of each, because "the town is
// there" is in the end something to look at.
//
// Then two controls. Over Brooklyn, a baked box, the box must be built and
// the stream must add nothing inside it. And with ?buildings=0 nothing may
// be streamed at all, so the counts above are known to come from the stream.
//
// Needs the network: the tiles come from Overture's archive.
import { startChrome } from './lib/chrome.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, writeFile } from 'node:fs/promises';

const PORT = 4531;
const CDP = 9841;
const shotsAt = process.argv.indexOf('--shots');
const shots = shotsAt > 0 ? process.argv[shotsAt + 1] : null;
// `--only gap` runs one place and skips the controls, for chasing one city;
// `--only controls` runs the controls alone.
const onlyAt = process.argv.indexOf('--only');
const only = onlyAt > 0 ? process.argv[onlyAt + 1] : null;

const PLACES = [
  // name, lat, lon, heading the camera looks along
  ['lagos', 6.5244, 3.3792, 20],
  ['nairobi', -1.2864, 36.8172, 0],
  ['saopaulo', -23.5505, -46.6333, 200],
  ['tokyo', 35.6812, 139.7671, 180],
  ['reykjavik', 64.1466, -21.9426, 90],
  ['gap', 44.5594, 6.0786, 30],
];

const http = spawn('python3', ['-m', 'http.server', String(PORT), '--directory', 'dist'], { stdio: 'ignore' });
const chrome = startChrome([
  '--headless=new', `--remote-debugging-port=${CDP}`, '--no-sandbox', '--disable-gpu',
  '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--use-gl=angle',
  '--window-size=1280,800', '--enable-precise-memory-info', 'about:blank',
], { stdio: 'ignore' });
const stop = () => { http.kill(); chrome.kill(); };
const bail = (error) => { console.error(String(error?.message ?? error)); stop(); process.exit(1); };
process.on('unhandledRejection', bail);
process.on('uncaughtException', bail);
process.on('exit', stop);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(url, tries = 120) {
  for (let i = 0; i < tries; i += 1) {
    try { return await (await fetch(url)).json(); } catch { await sleep(500); }
  }
  throw new Error(`nothing at ${url}`);
}
const targets = await waitFor(`http://127.0.0.1:${CDP}/json/list`);
const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
await once(ws, 'open');
ws.addEventListener('message', (event) => {
  const msg = JSON.parse(event.data);
  if (msg.id && pending.has(msg.id)) {
    const done = pending.get(msg.id);
    pending.delete(msg.id);
    done(msg);
  }
});
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const n = ++id;
  const timer = setTimeout(() => { pending.delete(n); reject(new Error(`${method} silent for 120 s`)); }, 120000);
  pending.set(n, (msg) => {
    clearTimeout(timer);
    if (msg.error) reject(new Error(`${method}: ${msg.error.message}`));
    else resolve(msg);
  });
  ws.send(JSON.stringify({ id: n, method, params }));
});
const evaluate = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? 'page error');
  return r.result?.result?.value;
};
async function open(query) {
  await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/fly.html?${query}` });
  for (let i = 0; i < 180; i += 1) {
    if (await evaluate('!!window.__fly?.buildings')) return;
    await sleep(500);
  }
  throw new Error('the page did not come up');
}
const streamState = async () => JSON.parse(await evaluate('JSON.stringify(window.__fly.buildings.state())'));

const fails = [];
const check = (what, got, good) => {
  console.log(`${good ? 'ok  ' : 'FAIL'}  ${what}: ${got}`);
  if (!good) fails.push(what);
};

await send('Page.enable');
await send('Runtime.enable');
if (shots) await mkdir(shots, { recursive: true });

const COMMON = 'alt=1800&speed=160&fdm=simple&traffic=0&tower=0&time=13:00&sw=0&cloud=0';
for (const [name, lat, lon, hdg] of PLACES.filter(([n]) => !only || n === only)) {
  await open(`lat=${lat}&lon=${lon}&hdg=${hdg}&${COMMON}`);
  const t0 = Date.now();
  let s = await streamState();
  // Full detail underneath, and everything that was asked for has landed.
  for (let i = 0; i < 240 && !(s.near >= 1 && s.loading === 0 && s.buildings > 0) && !s.dead; i += 1) {
    await sleep(500);
    s = await streamState();
  }
  const seconds = ((Date.now() - t0) / 1000).toFixed(0);
  const heap = await evaluate('performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : -1');
  check(`${name}: ${s.buildings} buildings in ${s.shownTiles} tiles, ${s.near} near + ${s.far} far of ${s.cells} cells, ${s.failed} failed, heap ${heap} MB, ${seconds} s`,
    s.buildings, s.buildings > 500 && s.near >= 1 && !s.dead);
  if (shots) {
    // Behind and above the aeroplane, looking down along its track, pinned
    // so the cockpit view does not decide what is in the picture.
    await evaluate(`(() => {
      const f = window.__fly;
      const cam = f.viewer.scene.camera;
      const a = f.aircraft;
      const d2r = Math.PI / 180;
      const back = 2500;
      const h = a.heading;
      const lat = a.lat - (Math.cos(h) * back) / 111320;
      const lon = a.lon - (Math.sin(h) * back) / (111320 * Math.cos(a.lat * d2r));
      const at = f.viewer.scene.globe.ellipsoid.cartographicToCartesian({ longitude: lon * d2r, latitude: lat * d2r, height: a.alt + 600 });
      // The flight loop sets the camera every frame; take that away from it.
      const setView = cam.setView.bind(cam);
      cam.setView = () => {};
      const pin = () => setView({ destination: at, orientation: { heading: h, pitch: -22 * d2r, roll: 0 } });
      f.viewer.scene.preRender.addEventListener(pin);
      return true;
    })()`);
    await sleep(8000);
    const { data } = (await send('Page.captureScreenshot', { format: 'png' })).result;
    await writeFile(`${shots}/${name}.png`, Buffer.from(data, 'base64'));
  }
}

// A baked box keeps its own buildings: over Brooklyn the stream may stand
// around the box but not in it.
if (only && only !== 'controls') { stop(); process.exit(fails.length ? 1 : 0); }
await open(`lat=40.66&lon=-73.95&hdg=0&${COMMON}`);
let baked = null;
let s = null;
for (let i = 0; i < 240; i += 1) {
  await sleep(500);
  baked = JSON.parse(await evaluate('JSON.stringify(window.__fly.scenery.state())'));
  s = await streamState();
  if (baked.built > 0 && s.loading === 0 && s.cells > 0 && s.near + s.far >= Math.min(s.cells, 4)) break;
}
check('brooklyn: the baked box is built', baked.built, baked.built > 0);
const inside = await evaluate(`(() => {
  const { boxes } = window.__fly.scenery.owned();
  return window.__fly.buildings.centroids().filter(([la, lo]) =>
    boxes.some(([so, we, no, ea]) => la >= so && la < no && lo >= we && lo < ea)).length;
})()`);
check('brooklyn: streamed buildings inside a baked box', inside, inside === 0);
check(`brooklyn: the stream fills around it (${s.buildings} buildings)`, s.buildings, s.buildings > 0);

// The control: switched off, nothing is streamed.
await open(`lat=6.5244&lon=3.3792&hdg=20&buildings=0&${COMMON}`);
await sleep(8000);
s = await streamState();
const heapOff = await evaluate('performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : -1');
check(`?buildings=0 streams nothing (heap ${heapOff} MB over Lagos without it)`, s.buildings, s.buildings === 0 && s.tiles === 0);

stop();
if (fails.length) {
  console.error(`\n${fails.length} failed`);
  process.exit(1);
}
console.log('\nall passed');
process.exit(0);
