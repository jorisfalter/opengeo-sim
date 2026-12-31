#!/usr/bin/env node
// A request that nobody answers, while the flight is loading: does it start?
//
//   npm run build && node scripts/test-silent-start.mjs [--dir dist] [--hang regex] [--wait 75]
//
// Not a request that fails: one that is taken and then left hanging, which is
// how a connection dies on a phone. The server here does that to the first
// ask for each file `--hang` names, half of them before the first byte and
// half in the middle of the file, and answers every later ask.
// `scripts/test-fetchdata.mjs` holds the rules to account in Node; this is a
// real browser, with its own cache and its own idea of a request.
//
// About a minute in software. The ground has to come from its own server.
import { startChrome } from './lib/chrome.mjs';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { once } from 'node:events';
import { extname, join, normalize } from 'node:path';

const arg = (name, fallback) => {
  const at = process.argv.indexOf(name);
  return at > 0 ? process.argv[at + 1] : fallback;
};
const DIR = arg('--dir', 'dist');
const HANG = new RegExp(arg('--hang', 'fly/(lflb|kjac)\\.json|index\\.pack\\.json|jsbsim_wasm\\.(mjs|wasm)|pc24\\.xml'));
const WAIT_S = Number(arg('--wait', 75));
const PORT = 4561;
const CDP = 9861;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.xml': 'text/xml', '.svg': 'image/svg+xml' };

const asks = new Map(); // the files left hanging -> how often each was asked for
const server = createServer(async (request, response) => {
  const path = normalize(decodeURIComponent(new URL(request.url, 'http://x').pathname));
  const body = await readFile(join(DIR, path)).catch(() => null);
  if (!body) return response.writeHead(404).end();
  const head = { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream', 'content-length': body.length, 'cache-control': 'max-age=600' };
  if (HANG.test(path)) {
    const n = (asks.get(path) ?? 0) + 1;
    asks.set(path, n);
    if (n === 1) {
      if (asks.size % 2 === 0) response.writeHead(200, head).write(body.subarray(0, body.length >> 1));
      return undefined;
    }
  }
  return response.writeHead(200, head).end(body);
});
server.listen(PORT, '127.0.0.1');
const chrome = startChrome([
  '--headless=new', `--remote-debugging-port=${CDP}`, '--no-sandbox', '--disable-gpu',
  '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--use-gl=angle',
  '--window-size=400,250', 'about:blank',
], { stdio: 'ignore' });
const bail = (error) => {
  console.error(String(error?.stack ?? error));
  process.exit(1);
};
process.on('unhandledRejection', bail);
process.on('exit', () => chrome.kill());

let targets;
for (let i = 0; i < 120 && !targets; i += 1) {
  targets = await fetch(`http://127.0.0.1:${CDP}/json/list`).then((r) => r.json(), () => null);
  if (!targets) await sleep(250);
}
if (!targets) bail('Chrome start niet');
const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
await once(ws, 'open');
let id = 0;
const pending = new Map();
ws.addEventListener('message', (event) => {
  const msg = JSON.parse(event.data);
  pending.get(msg.id)?.(msg);
  pending.delete(msg.id);
});
const send = (method, params = {}) => new Promise((resolve) => {
  pending.set(++id, resolve);
  ws.send(JSON.stringify({ id, method, params }));
});

await send('Page.enable');
await send('Network.enable');
await send('Network.setBlockedURLs', { urls: ['*/wmts*', '*tiles.maps.eox.at*', '*arcgis*', '*overturemaps*', '*openfreemap*', '*overpass*', '*open-meteo*', '*analytics*'] });
const t0 = Date.now();
await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/fly.html?start=LFLB&coach=0&traffic=0&air=0&sw=0&vol=0&wind=0` });
let now = {};
while (Date.now() - t0 < WAIT_S * 1000) {
  await sleep(250);
  const r = await send('Runtime.evaluate', { returnByValue: true, expression: `(() => { const l = document.querySelector('#loading'); return {
    line: l?.textContent.trim(), failed: !!l?.classList.contains('is-error'),
    flying: !!window.__fly && !!l?.classList.contains('is-hidden') }; })()` });
  now = r.result?.result?.value ?? now;
  if (now.flying || now.failed) break;
}
const seconds = ((Date.now() - t0) / 1000).toFixed(1);
console.log(now.flying ? `ok    flying after ${seconds} s` : `FOUT  ${now.failed ? 'gave up' : 'still waiting'} after ${seconds} s: "${now.line}"`);
for (const [path, n] of asks) console.log(`      ${path}: asked ${n}×`);
// Without this a renamed file would leave nothing hanging and pass.
const few = asks.size < 1;
if (few) console.log('FOUT  nothing was left hanging');
process.exit(now.flying && !few ? 0 : 1);
