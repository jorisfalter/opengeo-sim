#!/usr/bin/env node
// Does the photograph on the ground come back after its server took requests
// and never answered them?
//
//   npm run build && node scripts/test-imagery-hang.mjs [--national] [--shots /tmp/dir]
//
// scripts/test-imagery.mjs is the server that cannot be reached: every
// request fails within milliseconds and is asked again later. This is the
// other way it goes wrong, and the usual way a connection dies on a phone:
// the request is taken and nothing comes back. Cesium keeps twelve requests
// per server and waits for each as long as the browser does, so twelve
// tiles nobody answered were the last that server was ever asked for: no
// photograph on any ground the visit came to afterwards, also when the
// server had long been answering again. `limitImagery` in
// src/fly/imagerypatience.js puts that right; its rules are tested in node
// by scripts/test-imagery-patience.mjs, and this is the test that they work
// in the real page, on the real Cesium, whose request queue it leans on.
//
// The page is opened at Nairobi, whose only photograph is the global one,
// with every request for it left unanswered. When the page has given up on
// them the server answers again — new requests only; the old ones stay
// silent for ever — and the ground is asked what it holds until the
// photograph is back. `--national` does the same to PDOK at Groningen: a
// national photograph over the global one. DIST=dir tests another build.
import { startChrome } from './lib/chrome.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, writeFile } from 'node:fs/promises';

const PORT = 4577;
const CDP = 9883;
// How long the page is given to give up: 45 s for the first tiles and 15 s
// for the next (SILENT_MS and DOUBT_MS), and without a graphics card it
// draws a frame a second.
const GIVE_UP = 130;
// And how long for the photograph after that: a question that was out when
// the server came back is waited for first (45 s), the server is then left
// alone for 30 or 60 s, and in software the tiles take their time as well.
const SETTLE = 200;
const national = process.argv.includes('--national');
const HOST = national ? 'service.pdok.nl' : 'tiles.maps.eox.at';
const START = national ? 'EHGG' : 'HKJK';
const DIST = process.env.DIST ?? 'dist';
const shotsAt = process.argv.indexOf('--shots');
const shots = shotsAt > 0 ? process.argv[shotsAt + 1] : null;

const http = spawn('python3', ['-m', 'http.server', String(PORT), '--directory', DIST], {
  stdio: 'ignore',
});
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
const bail = (error) => {
  console.error(String(error?.message ?? error));
  stop();
  process.exit(1);
};
process.on('unhandledRejection', bail);
process.on('uncaughtException', bail);
process.on('exit', stop);

const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));
async function waitFor(url, tries = 120) {
  for (let i = 0; i < tries; i += 1) {
    try {
      return await (await fetch(url)).json();
    } catch {
      await sleep(0.5);
    }
  }
  throw new Error(`niets op ${url}`);
}

const targets = await waitFor(`http://127.0.0.1:${CDP}/json/list`);
const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
await once(ws, 'open');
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
const evaluate = async (expression) =>
  (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }))
    .result?.result?.value;
const shoot = async (name) => {
  if (!shots) return;
  await mkdir(shots, { recursive: true });
  const { result } = await send('Page.captureScreenshot', { format: 'png' });
  await writeFile(`${shots}/${name}.png`, Buffer.from(result.data, 'base64'));
};

// The ground that is drawn this frame, and what this server's layer has on
// it: pieces with its photograph, pieces where it failed, pieces that still
// wait for it. And what the page asked of the server: how many requests it
// ever sent, and how many are out now.
const census = `(() => {
  const out = { pieces: 0, ready: 0, failed: 0, waiting: 0, asked: window.__asked, out: window.__out };
  const ours = (imagery) => String(imagery?.imageryLayer.imageryProvider.url ?? '').includes('${HOST}');
  window.__fly.viewer.scene.globe._surface.forEachRenderedTile((tile) => {
    out.pieces += 1;
    for (const piece of tile.data?.imagery ?? []) {
      const wanted = piece.loadingImagery;
      if (!ours(wanted ?? piece.readyImagery)) continue;
      if (!wanted) out.ready += 1;
      else if (wanted.state === 5) out.failed += 1;
      else out.waiting += 1;
    }
  });
  const patience = window.__fly.photoPatience?.find((p) => '${HOST}'.includes(p.host) && p.host);
  if (patience) out.patience = patience.state();
  return JSON.stringify(out);
})()`;

const fails = [];
const check = (what, got, good) => {
  console.log(`${good ? 'ok  ' : 'FOUT'}  ${what}: ${got}`);
  if (!good) fails.push(what);
};

await send('Runtime.enable');
await send('Page.enable');
// Taken and never answered: the request leaves the page and nothing comes
// back, until the page itself gives up on it. Cesium fetches a photograph
// with XMLHttpRequest, so that is where it is held. `__answer()` ends the
// silence for every request made from then on.
await send('Page.addScriptToEvaluateOnNewDocument', {
  source: `(() => {
    window.__asked = 0;
    window.__out = 0;
    let silent = true;
    window.__answer = () => { silent = false; };
    const { open, send, abort } = XMLHttpRequest.prototype;
    const ours = new WeakSet();
    const held = new WeakSet();
    XMLHttpRequest.prototype.open = function (method, url, ...rest) {
      if (String(url).includes('${HOST}')) ours.add(this);
      return open.call(this, method, url, ...rest);
    };
    XMLHttpRequest.prototype.send = function (...body) {
      if (ours.has(this)) window.__asked += 1;
      if (!silent || !ours.has(this)) return send.apply(this, body);
      held.add(this);
      window.__out += 1;
    };
    XMLHttpRequest.prototype.abort = function () {
      if (held.has(this)) { held.delete(this); window.__out -= 1; }
      return abort.call(this);
    };
  })();`,
});
const began = Date.now();
await send('Page.navigate', {
  url: `http://127.0.0.1:${PORT}/fly.html?start=${START}&time=12:00&vis=40000&coach=0&roads=0`
    + '&buildings=0&trees=0&cars=0&streets=0&pylons=0&parked=0&traffic=0&wind=0',
});
for (let i = 0; i < 180 && !(await evaluate('!!window.__fly')); i += 1) await sleep(1);
if (!(await evaluate('!!window.__fly'))) bail('niet geladen');
console.log(`      geladen na ${Math.round((Date.now() - began) / 1000)} s`);

// Waited for rather than slept through: until the page has taken its
// requests back and no piece of ground waits for the silent server.
let during = null;
let took = 0;
for (; took < GIVE_UP; took += 5) {
  await sleep(5);
  during = JSON.parse(await evaluate(census));
  if (during.asked > 0 && during.out <= 1 && during.waiting === 0) break;
}
console.log(`      ${took + 5} s in de stilte`, JSON.stringify(during));
await shoot('silent');
check('the server was asked', during.asked, during.asked > 0);
check('the page has taken its requests back', `${during.out} still out`, during.out <= 1);
check('no piece of ground waits for the silent server', during.waiting, during.waiting === 0);
check('which has none of its photograph on the ground', during.ready, during.ready === 0);
// A dozen, a dozen more under suspicion, and then one at a time.
check('and was asked only a few times', during.asked, during.asked <= 30);
check('while the ground is still drawn', during.pieces, during.pieces > 0);

await evaluate('window.__answer()');
const askedThen = during.asked;
let after = during;
for (took = 0; took < SETTLE; took += 5) {
  await sleep(5);
  after = JSON.parse(await evaluate(census));
  if (after.ready >= 10 && (national || (after.failed === 0 && after.waiting === 0))) break;
}
console.log(`      ${took + 5} s nadat de dienst weer antwoordt`, JSON.stringify(after));
await shoot('after');
check('once it answers again, the server is asked again', `${after.asked - askedThen} more requests`, after.asked > askedThen);
check('its photograph is on the ground', after.ready, after.ready >= 10);
// Only held to on the global layer. A national photograph goes down to 8 cm,
// which in software is still arriving minutes later, and tiles beyond its
// own ground fail there by design.
if (national) console.log(`      nog onderweg of mislukt: ${after.waiting} en ${after.failed}`);
else check('and no tile is still failed or waiting', after.failed + after.waiting, after.failed + after.waiting === 0);

stop();
if (fails.length) {
  console.error(`\n${fails.length} mislukt: ${fails.join('; ')}`);
  process.exit(1);
}
console.log('\nDe foto komt terug na een dienst die niets zei.');
process.exit(0);
