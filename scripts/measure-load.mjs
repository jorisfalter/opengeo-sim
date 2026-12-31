#!/usr/bin/env node
// What a visit costs: bytes over the wire, time on the main thread, memory.
//
//   npm run build
//   node scripts/measure-load.mjs "fly.html?start=EHAM"            # 40 s
//   node scripts/measure-load.mjs "fly.html?start=LFLB" --wait 60 --cpu 4
//   node scripts/measure-load.mjs "fly.html?start=EHAM" --top 30
//   node scripts/measure-load.mjs "fly.html?start=EHAM" --dist /tmp/old-dist
//   node scripts/measure-load.mjs fly.html --menu --wait 60     # the start menu, read for a minute
//
// It opens the page in a fresh profile (a first visit: nothing cached), waits,
// and prints
//   - the bytes received, per kind of thing and per host, and the largest
//     single responses;
//   - when the simulator was up (`window.__fly`), and how long the main
//     thread was blocked in tasks over 50 ms, with the longest;
//   - the JavaScript heap at the end.
//
// `--cpu 4` slows the processor four times, which is roughly a mid-range
// tablet against the machine this runs on. The bytes do not change with it;
// the blocked time does.
//
// dist/ is served by python's http.server, which does not compress. Our own
// JSON and JavaScript are therefore counted at full size here and travel at
// roughly a third of that from a real server; the `gzip` column says what
// they would be. Tiles from other hosts are counted as received.
import { startChrome } from './lib/chrome.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';

const where = process.argv[2] ?? 'fly.html?start=EHAM';
const flag = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? Number(process.argv[i + 1]) : fallback;
};
const settle = flag('wait', 40);
const cpu = flag('cpu', 1);
const top = flag('top', 12);
const width = flag('width', 1280);
const height = flag('height', 800);
// Which build to serve: `--dist <dir>` measures another one, so a build from
// before a change can be held beside the one after it.
const distAt = process.argv.indexOf('--dist');
const dist = distAt > 0 ? process.argv[distAt + 1] : 'dist';

const PORT = 4497;
const CDP = 9847;
const origin = `http://127.0.0.1:${PORT}`;

const http = spawn('python3', ['-m', 'http.server', String(PORT), '--directory', dist], {
  stdio: 'ignore',
});
const chrome = startChrome([
  '--headless=new', `--remote-debugging-port=${CDP}`, '--no-sandbox', '--disable-gpu',
  '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--use-gl=angle',
  `--window-size=${width},${height}`, 'about:blank',
], { stdio: 'ignore' });
const stop = () => {
  http.kill();
  chrome.kill();
};
const bail = (error) => {
  console.error(String(error?.message ?? error));
  stop();
  process.exit(1);
};
process.on('unhandledRejection', bail);
process.on('uncaughtException', bail);
process.on('exit', stop);

async function waitFor(url, tries = 120) {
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
const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
await once(ws, 'open');
let id = 0;
const pending = new Map();
const requests = new Map(); // requestId -> { url, bytes, done }
ws.addEventListener('message', (event) => {
  const msg = JSON.parse(event.data);
  if (msg.id && pending.has(msg.id)) {
    const waiting = pending.get(msg.id);
    pending.delete(msg.id);
    waiting(msg);
    return;
  }
  const p = msg.params;
  if (msg.method === 'Network.requestWillBeSent') {
    requests.set(p.requestId, { url: p.request.url, bytes: 0, at: p.timestamp, sent: Date.now() });
  } else if (msg.method === 'Network.loadingFinished') {
    const r = requests.get(p.requestId);
    if (r) {
      r.bytes = p.encodedDataLength;
      r.done = p.timestamp;
    }
  }
});
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const n = ++id;
    const timer = setTimeout(() => {
      pending.delete(n);
      reject(new Error(`${method} gaf geen antwoord`));
    }, 120000);
    pending.set(n, (value) => {
      clearTimeout(timer);
      resolve(value);
    });
    ws.send(JSON.stringify({ id: n, method, params }));
  });
const evaluate = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  return r.result?.result?.value;
};

await send('Runtime.enable');
await send('Page.enable');
await send('Network.enable');
// The page's own service worker keeps tiles (public/sw.js), and what it hands
// over is counted as nothing received. A first visit has no worker yet, so
// it is kept out of the way and every tile is counted as it comes down.
await send('Network.setBypassServiceWorker', { bypass: true });
if (cpu > 1) await send('Emulation.setCPUThrottlingRate', { rate: cpu });
// Long tasks, from before the first script: the observer has to exist before
// the bundle runs or the parse of the bundle itself is not in the list.
await send('Page.addScriptToEvaluateOnNewDocument', {
  source: `window.__long = [];
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) window.__long.push([Math.round(e.startTime), Math.round(e.duration)]);
    }).observe({ type: 'longtask', buffered: true });`,
});
const target = /[?&]coach=/.test(where) ? where : `${where}${where.includes('?') ? '&' : '?'}coach=0`;
const began = Date.now();
await send('Page.navigate', { url: `${origin}/${target}` });

// `--menu`: nobody answers the start menu, so the simulator never comes up;
// what is measured is what the page asks for while a visitor reads it.
const menu = process.argv.includes('--menu');
let up = null;
let upAt = Infinity;
for (let i = 0; i < (menu ? 0 : 480); i += 1) {
  if (await evaluate('!!window.__fly')) {
    upAt = Date.now();
    up = (upAt - began) / 1000;
    break;
  }
  await new Promise((r) => setTimeout(r, 250));
}
if (up === null && !menu) bail('niet geladen');
await new Promise((r) => setTimeout(r, Math.max(0, settle * 1000 - (Date.now() - began))));

// `--profile 20` samples the main thread for that many seconds after the wait
// and prints where the JavaScript time went, per drawn frame. The drawing
// itself is software here and says nothing; the script time per frame is the
// same script a tablet runs.
const profileFor = flag('profile', 0);
if (profileFor > 0) {
  await send('Profiler.enable');
  await send('Profiler.setSamplingInterval', { interval: 500 });
  await evaluate(`(() => { window.__frames = 0; const tick = () => { window.__frames += 1; requestAnimationFrame(tick); }; requestAnimationFrame(tick); })()`);
  await send('Profiler.start');
  await new Promise((r) => setTimeout(r, profileFor * 1000));
  const { result } = await send('Profiler.stop');
  const frames = await evaluate('window.__frames');
  const { nodes, timeDeltas, samples } = result.profile;
  const self = new Map();
  const byId = new Map(nodes.map((n) => [n.id, n]));
  samples.forEach((nodeId, i) => {
    const f = byId.get(nodeId).callFrame;
    const name = `${f.functionName || '(anonymous)'} ${f.url.split('/').pop()}:${f.lineNumber + 1}:${f.columnNumber + 1}`;
    self.set(name, (self.get(name) ?? 0) + (timeDeltas[i] ?? 0));
  });
  const all = [...self.entries()].sort((a, b) => b[1] - a[1]);
  const idle = all.filter(([n]) => /^\((idle|program|garbage collector)\)/.test(n));
  const script = all.filter(([n]) => !/^\((idle|program)\)/.test(n));
  const scriptMs = script.reduce((s, [, t]) => s + t, 0) / 1000;
  console.log(`profile: ${profileFor} s, ${frames} frames, ${scriptMs.toFixed(0)} ms of script = ${(scriptMs / Math.max(1, frames)).toFixed(1)} ms per frame`);
  for (const [n, t] of idle) console.log(`  ${(t / 1000).toFixed(0).padStart(7)} ms  ${n}`);
  for (const [n, t] of script.slice(0, top * 2)) console.log(`  ${(t / 1000 / Math.max(1, frames)).toFixed(2).padStart(7)} ms/frame  ${n}`);
  console.log('');
}

// Where the flight began, for telling the terrain it needed from the rest.
const startAt = menu ? null : await evaluate('({ lat: window.__fly.aircraft.lat, lon: window.__fly.aircraft.lon })');
// What the ground in memory knows about the water, per level: how many tiles
// have their shape, how many of them a picture of the water and how wide it
// is. The finest level borrows its parent's (src/fly/leanterrain.js), so its
// pictures are half as wide and none of them came over the line.
const water = menu ? null : await evaluate(`(() => {
  const out = {};
  const queue = window.__fly.viewer.scene.globe._surface?._tileReplacementQueue;
  for (let tile = queue?.head; tile; tile = tile.replacementNext) {
    if (!tile.data?.terrainData || tile.data.terrainData.wasCreatedByUpsampling()) continue;
    const row = (out[tile.level] ??= { tiles: 0, pictures: 0, widths: {}, bytes: 0 });
    row.tiles += 1;
    const texture = tile.data.waterMaskTexture;
    if (!texture) continue;
    row.pictures += 1;
    row.widths[texture.width] = (row.widths[texture.width] ?? 0) + 1;
    const own = tile.data.waterMaskTranslationAndScale?.z === 1;
    if (own && texture.width > 1) row.bytes += texture.width * texture.height;
  }
  return JSON.stringify(out);
})()`).then(JSON.parse).catch(() => null);
const long = (await evaluate('JSON.stringify(window.__long)').then(JSON.parse)) ?? [];
const heap = await evaluate('performance.memory ? performance.memory.usedJSHeapSize : 0');
await send('HeapProfiler.collectGarbage').catch(() => {});
const heapAfter = await evaluate('performance.memory ? performance.memory.usedJSHeapSize : 0');

const kind = (url) => {
  const u = new URL(url);
  const own = u.origin === origin;
  const path = u.pathname;
  if (own && path.startsWith('/cesium/')) return 'cesium (engine)';
  if (own && /\.(js|mjs|css|html)$/.test(path)) return 'own code';
  if (own && path.startsWith('/fdm/')) return 'flight model';
  if (own && path.startsWith('/sounds/')) return 'own sounds';
  if (own) return 'own data';
  if (/\.terrain|terrain/.test(u.href)) return 'terrain';
  if (/\.(pbf|mvt)|overpass|overture|openfreemap|pmtiles/.test(u.href)) return 'vector (buildings, roads)';
  if (/metar|weather|open-meteo|aviationweather/.test(u.href)) return 'weather';
  return 'imagery and other';
};
const groups = new Map();
const hosts = new Map();
// What was asked for while the loading screen was still up: nothing of it is
// seen, so whatever is not needed for the first frame is pure waiting.
const early = new Map();
let total = 0;
let earlyTotal = 0;
for (const r of requests.values()) {
  if (!r.url.startsWith('http')) continue;
  total += r.bytes;
  const k = kind(r.url);
  if (r.sent < upAt) {
    earlyTotal += r.bytes;
    const e = early.get(k) ?? { n: 0, bytes: 0 };
    e.n += 1;
    e.bytes += r.bytes;
    early.set(k, e);
  }
  const g = groups.get(k) ?? { n: 0, bytes: 0 };
  g.n += 1;
  g.bytes += r.bytes;
  groups.set(k, g);
  const h = new URL(r.url).host;
  const hh = hosts.get(h) ?? { n: 0, bytes: 0 };
  hh.n += 1;
  hh.bytes += r.bytes;
  hosts.set(h, hh);
}
const mb = (b) => (b / 1e6).toFixed(2).padStart(7) + ' MB';
const table = (map) => [...map.entries()].sort((a, b) => b[1].bytes - a[1].bytes)
  .map(([k, v]) => `  ${mb(v.bytes)}  ${String(v.n).padStart(4)}×  ${k}`).join('\n');

console.log(`${target}   (${settle} s, cpu ÷${cpu}, ${width}×${height})`);
console.log(menu ? 'the start menu, left unanswered' : `simulator up after ${up.toFixed(1)} s`);
console.log(`received ${mb(total).trim()} in ${requests.size} requests\n`);
console.log('per kind\n' + table(groups) + '\n');
if (!menu) console.log(`asked for before the simulator was up: ${mb(earlyTotal).trim()}\n` + table(early) + '\n');
// The coarse terrain asked for while loading, levels 1 to 6 (90 to 2.8
// degrees a tile): within 60 degrees of longitude of the start, or further —
// which is what drawing Cesium's opening view of the Americas behind the
// loading screen used to cost.
const coarse = { near: { n: 0, bytes: 0 }, far: { n: 0, bytes: 0 } };
for (const r of menu ? [] : requests.values()) {
  const m = /\/(\d+)\/(\d+)\/(\d+)\.terrain/.exec(r.url);
  if (!m || !(r.sent < upAt)) continue;
  const [z, x] = m.slice(1).map(Number);
  if (z < 1 || z > 6) continue;
  const size = 180 / 2 ** z;
  const middle = -180 + (x + 0.5) * size;
  const near = Math.abs(((middle - startAt.lon + 540) % 360) - 180) - size / 2 <= 60;
  const c = near ? coarse.near : coarse.far;
  c.n += 1;
  c.bytes += r.bytes;
}
if (!menu) console.log(`coarse terrain (levels 1–6) before the simulator was up: ${coarse.near.n} on the start's side of the world (${mb(coarse.near.bytes).trim()}),`
  + ` ${coarse.far.n} elsewhere (${mb(coarse.far.bytes).trim()})\n`);
const levels = new Map();
for (const r of requests.values()) {
  const m = /\/(\d+)\/\d+\/\d+\.terrain/.exec(r.url);
  if (m) levels.set(Number(m[1]), (levels.get(Number(m[1])) ?? 0) + 1);
}
console.log('terrain tiles per level: ' + [...levels.entries()].sort((a, b) => a[0] - b[0])
  .map(([z, n]) => `${z}: ${n}`).join(', ') + '\n');
if (water && Object.keys(water).length) {
  console.log('water masks on the ground in memory (level: tiles, with a mask, its width in points × how many, memory)');
  for (const [z, row] of Object.entries(water).sort((a, b) => a[0] - b[0])) {
    const widths = Object.entries(row.widths).map(([w, n]) => `${w} × ${n}`).join(', ') || '-';
    console.log(`  ${String(z).padStart(2)}: ${String(row.tiles).padStart(3)} tiles, ${String(row.pictures).padStart(3)} with a mask (${widths}), ${(row.bytes / 1e6).toFixed(2)} MB`);
  }
  console.log('');
}
console.log('per host\n' + table(hosts) + '\n');
console.log(`largest ${top} responses`);
const biggest = [...requests.values()].sort((a, b) => b.bytes - a.bytes).slice(0, top);
for (const r of biggest) {
  let gz = '';
  if (r.url.startsWith(origin)) {
    try {
      const file = await readFile(dist + new URL(r.url).pathname);
      gz = `  (gzip ${(gzipSync(file).length / 1e6).toFixed(2)} MB)`;
    } catch {}
  }
  console.log(`  ${mb(r.bytes)}  ${r.url.replace(origin, '').slice(0, 110)}${gz}`);
}
const blocked = long.reduce((s, [, d]) => s + Math.max(0, d - 50), 0);
const longest = long.reduce((m, e) => (e[1] > m[1] ? e : m), [0, 0]);
console.log(`\nmain thread: ${long.length} tasks over 50 ms, ${(blocked / 1000).toFixed(2)} s blocked,`
  + ` longest ${longest[1]} ms at ${(longest[0] / 1000).toFixed(1)} s`);
console.log('  the ten longest: ' + [...long].sort((a, b) => b[1] - a[1]).slice(0, 10)
  .map(([t, d]) => `${d} ms @ ${(t / 1000).toFixed(1)} s`).join(', '));
console.log(`heap: ${mb(heap).trim()} in use, ${mb(heapAfter).trim()} after a collection`);
stop();
process.exit(0);
