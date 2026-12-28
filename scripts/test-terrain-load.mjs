#!/usr/bin/env node
// Does one bad answer from the terrain server still cost the flight?
//
//   npm run build && node scripts/test-terrain-load.mjs [word ...]
//
// The ground comes from one server that is not ours: a small layer.json that
// says what there is, and then a tile per piece of ground. Each case spoils
// some of those requests in a real browser, starts at Denver (5,434 ft, so a
// wrong ground cannot hide), and checks three things: the flight comes up,
// the aeroplane stands at the height of the field, and no piece of the drawn
// globe has been written off for good. A word on the command line picks the
// cases whose name holds it.
import { startChrome } from './lib/chrome.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

const PORT = 4541;
const CDP = 9851;
const FIELD_M = 1656; // KDEN's published 5,434 ft
const LIMIT_MS = 100000;

const bad = (code) => ({ responseCode: code, body: Buffer.from('<h1>no</h1>').toString('base64') });
const LAYER = /layer\.json/;
const TILE = /\.terrain/;
// name, and what to do with a request: return null to let it through, an
// error name, an answer, or 'hang'. `nth` counts the asking of this url.
const CASES = [
  ['nothing spoiled', () => null],
  ['layer.json reset once', (url, nth) => (LAYER.test(url) && nth === 1 ? 'ConnectionReset' : null)],
  ['layer.json 503 twice', (url, nth) => (LAYER.test(url) && nth <= 2 ? bad(503) : null)],
  ['layer.json 404 once', (url, nth) => (LAYER.test(url) && nth === 1 ? bad(404) : null)],
  ['layer.json never answers once', (url, nth) => (LAYER.test(url) && nth === 1 ? 'hang' : null)],
  ['every tile reset once', (url, nth) => (TILE.test(url) && nth === 1 ? 'ConnectionReset' : null)],
  ['every tile reset twice', (url, nth) => (TILE.test(url) && nth <= 2 ? 'ConnectionReset' : null)],
  ['server away for 20 s', (url, nth, ms) => (ms < 20000 ? 'ConnectionRefused' : null)],
];
const only = process.argv.slice(2);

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
let spoil = null; // { how, seen: Map, from, hits }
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
  if (msg.method === 'Fetch.requestPaused') {
    const { requestId, request } = msg.params;
    let how = null;
    if (spoil) {
      const nth = (spoil.seen.get(request.url) ?? 0) + 1;
      spoil.seen.set(request.url, nth);
      how = spoil.how(request.url, nth, Date.now() - spoil.from);
      if (how) spoil.hits += 1;
    }
    if (how === 'hang') return;
    const answer = how === null ? send('Fetch.continueRequest', { requestId })
      : typeof how === 'string' ? send('Fetch.failRequest', { requestId, errorReason: how })
        : send('Fetch.fulfillRequest', { requestId, responseHeaders: [{ name: 'Access-Control-Allow-Origin', value: '*' }], ...how });
    answer.catch(() => {});
    return;
  }
  const waiting = pending.get(msg.id);
  if (waiting) {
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
// Every case asks the server itself, not the last case's cache, and not the
// tile cupboard in sw.js, whose requests this connection does not see.
await send('Network.setCacheDisabled', { cacheDisabled: true });
await send('Network.setBypassServiceWorker', { bypass: true });
await send('Fetch.enable', { patterns: [{ urlPattern: '*terrain.reearth.land/*' }] });

const LOOK = `JSON.stringify((() => {
  const f = window.__fly;
  const tiles = f?.viewer?.scene?.globe?._surface?._tilesToRender ?? [];
  return {
    alt: f?.aircraft?.alt ?? null,
    tiles: tiles.length,
    lost: tiles.filter((t) => t.data?.terrainState === 0).length,
    line: document.querySelector('#loading')?.textContent?.trim() ?? '',
    error: !!document.querySelector('#loading')?.classList.contains('is-error'),
  };
})())`;

let wrong = 0;
for (const [name, how] of CASES) {
  if (only.length && !only.some((word) => name.includes(word))) continue;
  await send('Page.navigate', { url: 'about:blank' });
  const t0 = Date.now();
  spoil = { how, seen: new Map(), from: t0, hits: 0 };
  // Nothing but the ground: the rest only makes a software renderer slower.
  const bare = '&cloud=clear&wind=0&buildings=0&trees=0&roads=0&streets=0&cars=0&paving=0&canopy=0&snow=0';
  await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/fly.html?start=KDEN${bare}&n=${t0}` });
  let now = {};
  while (Date.now() - t0 < LIMIT_MS) {
    await sleep(500);
    try { now = JSON.parse(await evaluate(LOOK)); } catch { continue; }
    if (now.error || Number.isFinite(now.alt)) break;
  }
  const seconds = ((Date.now() - t0) / 1000).toFixed(0);
  const flying = !now.error && Number.isFinite(now.alt);
  // The first frames, and the retries that go with them. A globe that comes
  // gets half a minute; at least eight seconds, so a late jump is seen too.
  if (flying) {
    await sleep(8000);
    const until = Date.now() + 22000;
    for (;;) {
      now = JSON.parse(await evaluate(LOOK));
      if ((now.tiles > 0 && now.lost === 0) || Date.now() > until) break;
      await sleep(1000);
    }
  }
  const off = now.alt - FIELD_M; // the geoid is -17 m, and the runways lie up to 35 m below the highest point
  const good = flying && Math.abs(off) < 60 && now.tiles > 0 && now.lost === 0;
  if (!good) wrong += 1;
  console.log(`${good ? 'ok  ' : 'FOUT'}  ${name}: ${flying
    ? `flying after ${seconds} s, ${off.toFixed(0)} m from the field's height, ${now.lost} of ${now.tiles} drawn tiles written off`
    : `${now.error ? 'gave up' : 'still waiting'} after ${seconds} s — "${now.line}"`} (${spoil.hits} spoiled)`);
}
console.log(wrong ? `\n${wrong} fout` : '\nalles goed');
stop();
process.exit(wrong ? 1 : 0);
