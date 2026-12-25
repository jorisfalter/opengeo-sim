#!/usr/bin/env node
// Does anything stand above or below the ground it is on?
//
//   npm run build && node scripts/test-footing.mjs [--only courchevel]
//
// A building is put on a height that was worked out somewhere else — at bake
// time from another DEM for a baked box, from a lattice of terrain samples
// for a streamed tile — and then drawn on the terrain the globe has. Where
// the two disagree it floats, with daylight under its walls, or sinks until
// only its roof shows. Neither shows in any number the scenery itself keeps,
// so this asks the terrain directly: for a sample of the buildings standing,
// the most detailed terrain height under the centre against the ground the
// building was given and the bottom of its walls.
//
// Floating is the bad one and the check is strict about it: a wall bottom
// more than half a metre over the terrain at the centre. Sunk is a building
// whose ground is more than four metres under the terrain, a storey and a
// bit of it gone. Both are counted per place and have to stay under a few
// per cent; the median and 90th percentile of the error are printed, because
// they are the numbers that say whether a change made things better. Only
// buildings within a few kilometres of the aeroplane are measured: they are
// the ones a pilot on final can see standing, and asking the finest terrain
// under buildings ten kilometres off would fetch a hundred tiles for nothing.
//
// The places: Los Angeles entered from the URL, which keeps the boot datum
// of Chambéry — the case of a baked box far from the field the flight began
// at, which is every jump in randomlander — two baked Alpine boxes on a
// slope, and streamed towns on flat ground and in hills.
//
// Needs the network: terrain from Re:Earth, buildings from Overture.
import { startChrome } from './lib/chrome.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

const PORT = 4535;
const CDP = 9845;
const onlyAt = process.argv.indexOf('--only');
const only = onlyAt > 0 ? process.argv[onlyAt + 1].split(',') : null;

// name, lat, lon, metres above sea level, which kind of building to check
const PLACES = [
  ['losangeles', 33.952, -118.36, 700, 'baked'],
  ['chambery', 45.575, 5.905, 900, 'baked'],
  ['courchevel', 45.405, 6.64, 2600, 'baked'],
  ['lagos', 6.5244, 3.3792, 500, 'stream'],
  ['gap', 44.5594, 6.0786, 1300, 'stream'],
  ['genova', 44.415, 8.935, 600, 'stream'],
  ['innsbruck', 47.262, 11.40, 1100, 'stream'],
];
const SAMPLE = 200;
const REACH_M = 3000;
const FLOAT_M = 0.5;
const SUNK_M = 4;
const MAX_SHARE = 0.03;
// Except sunk, for a streamed tile: its ground is a lattice of samples 70 m
// apart, and on the steepest streets there are — Genova, 30 % slopes — that
// still leaves one house in twenty a storey deep (5.5 % measured 2026-12-24,
// from 21.7 % with the old 200 m lattice). Floating is held at 3 % for both.
const MAX_SUNK_STREAM = 0.06;

const http = spawn('python3', ['-m', 'http.server', String(PORT), '--directory', process.env.DIST ?? 'dist'], { stdio: 'ignore' });
const chrome = startChrome([
  '--headless=new', `--remote-debugging-port=${CDP}`, '--no-sandbox', '--disable-gpu',
  '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--use-gl=angle',
  '--window-size=1024,640', 'about:blank',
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
  const timer = setTimeout(() => { pending.delete(n); reject(new Error(`${method} silent for 300 s`)); }, 300000);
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

const fails = [];
const check = (what, good) => {
  console.log(`${good ? 'ok  ' : 'FAIL'}  ${what}`);
  if (!good) fails.push(what);
};
const pct = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];

await send('Page.enable');
await send('Runtime.enable');
// The browser keeps 250 resource timings by default, which the imagery fills
// in the first seconds; the terrain bytes below need all of them.
await send('Page.addScriptToEvaluateOnNewDocument', { source: 'performance.setResourceTimingBufferSize(200000)' });

const COMMON = 'speed=120&fdm=simple&traffic=0&tower=0&time=13:00&sw=0&cloud=0';
for (const [name, lat, lon, alt, kind] of PLACES.filter(([n]) => !only || only.includes(n))) {
  await open(`lat=${lat}&lon=${lon}&alt=${alt}&hdg=90&${COMMON}`);
  const read = kind === 'baked' ? 'window.__fly.scenery' : 'window.__fly.buildings';
  // The buildings standing, and a moment more for the next tile.
  let feet = [];
  for (let i = 0; i < 240; i += 1) {
    await sleep(500);
    const ready = await evaluate(kind === 'baked'
      ? '(() => { const s = window.__fly.scenery.state(); return s.built > 0 && s.loading === 0; })()'
      : '(() => { const s = window.__fly.buildings.state(); return s.near >= 1 && s.loading === 0 && s.buildings > 0; })()');
    if (ready) break;
  }
  const result = await evaluate(`(async () => {
    // The ones within reach of the eye on final: the nearest few kilometres,
    // which is also what keeps the number of finest terrain tiles this has
    // to fetch to a few dozen.
    const a = window.__fly.aircraft;
    const k = Math.cos(a.lat * Math.PI / 180);
    const all = ${read}.footings()
      .filter(([la, lo]) => Math.hypot(la - a.lat, (lo - a.lon) * k) * 111320 < ${REACH_M});
    const step = Math.max(1, Math.floor(all.length / ${SAMPLE}));
    const picked = all.filter((_, i) => i % step === 0).slice(0, ${SAMPLE});
    const probes = picked.map(([la, lo]) => Cesium.Cartographic.fromDegrees(lo, la));
    await Cesium.sampleTerrainMostDetailed(window.__fly.viewer.terrainProvider, probes);
    // What the terrain cost, everything the page fetched from the terrain
    // service so far: the globe's own tiles and the ones asked for here.
    // Counted, not weighed: a cross-origin response without
    // Timing-Allow-Origin reports its size as nought. At the finest levels a
    // tile is 70-110 kB.
    const tiles = new Set(performance.getEntriesByType('resource')
      .map((e) => e.name).filter((n) => n.includes('.terrain'))).size;
    return { standing: all.length, tiles, rows: picked.map((f, i) => [f[2], f[3], probes[i].height, f[4] ?? 0]) };
  })()`);
  feet = result.rows.filter(([, , t]) => Number.isFinite(t));
  if (!feet.length) {
    check(`${name}: no ${kind} buildings standing to measure (${result.standing})`, false);
    continue;
  }
  const errors = feet.map(([, g, t]) => g - t);
  const abs = errors.map(Math.abs).sort((a, b) => a - b);
  const floating = feet.filter(([b, , t]) => b > t + FLOAT_M).length / feet.length;
  const sunk = feet.filter(([, g, t]) => g < t - SUNK_M).length / feet.length;
  const signed = [...errors].sort((a, b) => a - b);
  console.log(`      ${name}: ${result.standing} ${kind} within ${REACH_M / 1000} km, ${feet.length} measured; ground - terrain median ${pct(signed, 0.5).toFixed(1)} m, |error| p50 ${pct(abs, 0.5).toFixed(1)} p90 ${pct(abs, 0.9).toFixed(1)} max ${abs.at(-1).toFixed(1)} m; ${result.tiles} terrain tiles fetched`);
  for (const z of kind === 'stream' ? [14, 13] : []) {
    const level = feet.filter((f) => f[3] === z).map(([, g, t]) => Math.abs(g - t)).sort((x, y) => x - y);
    if (level.length) console.log(`        ${z === 14 ? 'near' : 'far '} tiles: ${level.length} measured, |error| p50 ${pct(level, 0.5).toFixed(1)} p90 ${pct(level, 0.9).toFixed(1)} m`);
  }
  check(`${name}: ${(floating * 100).toFixed(1)} % float more than ${FLOAT_M} m over the terrain`, floating <= MAX_SHARE);
  check(`${name}: ${(sunk * 100).toFixed(1)} % sunk more than ${SUNK_M} m into it`, sunk <= (kind === 'stream' ? MAX_SUNK_STREAM : MAX_SHARE));
}

stop();
if (fails.length) {
  console.error(`\n${fails.length} failed`);
  process.exit(1);
}
console.log('\nall passed');
process.exit(0);
