#!/usr/bin/env node
// In the page: is the finest ground asked for without its picture of the
// water, and does it have water all the same?
//
//   npm run build && npm run test:leanterrain:sky [-- --full]
//
// scripts/test-leanterrain.mjs checks the arithmetic of src/fly/leanterrain.js
// against a made-up server. This is the other half: the real Cesium, which
// has to write the request the way that file expects and has to draw from
// what it hands over. Low over Amsterdam, where every tile has canals in it,
// until the globe holds ground of the finest level; then
//
// - what each request to the terrain server said it wanted, per level,
// - what came over the line for the finest level,
// - and the water mask on each tile of that level the globe now holds.
//
// `--full` opens the page with `?water=full`, the old way, for the figures to
// put beside it; nothing is checked then.
import { startChrome } from './lib/chrome.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

const PORT = 4547;
const CDP = 9857;
const FINEST = 14;
const LIMIT_MS = 240000;
const ENOUGH = 6; // tiles of the finest level in the globe before looking
const full = process.argv.includes('--full');

const http = spawn('python3', ['-m', 'http.server', String(PORT), '--directory', process.env.DIST ?? 'dist'], { stdio: 'ignore' });
const chrome = startChrome([
  '--headless=new', `--remote-debugging-port=${CDP}`, '--no-sandbox', '--disable-gpu',
  '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--use-gl=angle',
  '--window-size=640,400', 'about:blank',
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
  throw new Error(`niets op ${url}`);
}
const targets = await waitFor(`http://127.0.0.1:${CDP}/json/list`);
const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
await once(ws, 'open');
let id = 0;
const pending = new Map();
const tiles = new Map(); // requestId -> { level, mask, bytes }
function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const n = ++id;
    const timer = setTimeout(() => { pending.delete(n); reject(new Error(`${method} gaf geen antwoord binnen 120 s`)); }, 120000);
    pending.set(n, (msg) => {
      clearTimeout(timer);
      if (msg.error) reject(new Error(`${method}: ${msg.error.message ?? 'geweigerd'}`));
      else resolve(msg);
    });
    ws.send(JSON.stringify({ id: n, method, params }));
  });
}
ws.addEventListener('message', (event) => {
  const msg = JSON.parse(event.data);
  const p = msg.params;
  if (msg.method === 'Network.requestWillBeSent') {
    const m = /\/(\d+)\/\d+\/\d+\.terrain/.exec(p.request.url);
    if (!m) return;
    const accept = Object.entries(p.request.headers).find(([name]) => name.toLowerCase() === 'accept')?.[1] ?? '';
    tiles.set(p.requestId, { level: Number(m[1]), mask: /watermask/.test(accept), bytes: 0 });
  } else if (msg.method === 'Network.loadingFinished') {
    const tile = tiles.get(p.requestId);
    if (tile) tile.bytes = p.encodedDataLength;
  } else if (msg.id && pending.has(msg.id)) {
    const waiting = pending.get(msg.id);
    pending.delete(msg.id);
    waiting(msg);
  }
});
const evaluate = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? 'fout in de pagina');
  return r.result?.result?.value;
};

await send('Page.enable');
await send('Runtime.enable');
await send('Network.enable');
// The server itself, not a cache and not the tile cupboard of sw.js.
await send('Network.setCacheDisabled', { cacheDisabled: true });
await send('Network.setBypassServiceWorker', { bypass: true });

// Every tile of the finest level the globe holds with its own shape: how
// wide its picture of the water is (0 for none), and whether it is its own.
const LOOK = `JSON.stringify((() => {
  const queue = window.__fly?.viewer?.scene?.globe?._surface?._tileReplacementQueue;
  const out = [];
  for (let tile = queue?.head; tile; tile = tile.replacementNext) {
    const data = tile.data?.terrainData;
    if (tile.level !== ${FINEST} || !data || data.wasCreatedByUpsampling()) continue;
    const texture = tile.data.waterMaskTexture;
    out.push({ given: data.waterMask?.length ?? -1, width: texture?.width ?? 0, own: tile.data.waterMaskTranslationAndScale?.z === 1 });
  }
  return { up: Number.isFinite(window.__fly?.aircraft?.alt), tiles: out };
})())`;

// Nothing but the ground, low and looking down a little: a software renderer
// has to get to the finest level within the limit.
const bare = '&cloud=clear&wind=0&buildings=0&trees=0&roads=0&streets=0&cars=0&paving=0&canopy=0&snow=0&traffic=0&ships=0&coach=0';
const t0 = Date.now();
await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/fly.html?lat=52.375&lon=4.90&alt=250&hdg=0${bare}${full ? '&water=full' : ''}` });
let now = { up: false, tiles: [] };
while (Date.now() - t0 < LIMIT_MS) {
  await sleep(2000);
  try { now = JSON.parse(await evaluate(LOOK)); } catch { continue; }
  if (now.tiles.length >= ENOUGH) break;
}
await sleep(3000);
try { now = JSON.parse(await evaluate(LOOK)); } catch { /* the last look stands */ }

let wrong = 0;
const check = (what, good, detail) => {
  console.log(`${good ? 'ok  ' : 'FOUT'}  ${what}: ${detail}`);
  if (!good) wrong += 1;
};
const fine = [...tiles.values()].filter((t) => t.level === FINEST);
const coarse = [...tiles.values()].filter((t) => t.level < FINEST);
const arrived = fine.filter((t) => t.bytes > 0);
const kb = (list) => `${(list.reduce((sum, t) => sum + t.bytes, 0) / 1000).toFixed(0)} kB`;
const each = arrived.length ? arrived.reduce((sum, t) => sum + t.bytes, 0) / arrived.length / 1000 : NaN;
const held = now.tiles;
const widths = [...new Set(held.map((t) => t.width))].sort((a, b) => a - b).map((w) => `${w} × ${held.filter((t) => t.width === w).length}`).join(', ');
console.log(`${full ? '?water=full' : 'lean'}: flying ${now.up ? 'yes' : 'no'}, ${((Date.now() - t0) / 1000).toFixed(0)} s, ${tiles.size} terrain requests`);
console.log(`      level ${FINEST}: ${arrived.length} tiles, ${kb(arrived)}, ${each.toFixed(1)} kB each; coarser: ${coarse.filter((t) => t.bytes > 0).length} tiles, ${kb(coarse)}`);
console.log(`      the globe holds ${held.length} tiles of level ${FINEST}; width of their water mask × how many: ${widths || '-'}`);
if (!full) {
  check('the page came up and the globe got to the finest level', now.up && held.length > 0, `${held.length} tiles`);
  check(`no request for level ${FINEST} asks for the water mask`, fine.length > 0 && fine.every((t) => !t.mask), `${fine.filter((t) => t.mask).length} of ${fine.length} did`);
  check('every coarser request still does', coarse.length > 0 && coarse.every((t) => t.mask), `${coarse.filter((t) => !t.mask).length} of ${coarse.length} did not`);
  check('a tile of the finest level is a tenth of what it was', each < 25, `${each.toFixed(1)} kB each (with the mask: 65.5 kB more)`);
  check('every one of them was told about the water', held.every((t) => t.given === 1 || t.given === 128 * 128), `${held.filter((t) => t.given === -1).length} without, ${held.filter((t) => t.given === 65536).length} with a whole picture`);
  check('and over Amsterdam some of it is drawn, from a quarter of the parent\'s', held.some((t) => t.width === 128 && t.own), widths);
}
console.log(wrong ? `\n${wrong} fout` : '\nalles goed');
stop();
process.exit(wrong ? 1 : 0);
