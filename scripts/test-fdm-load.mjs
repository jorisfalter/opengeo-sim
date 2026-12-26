#!/usr/bin/env node
// Does one bad answer for the flight model still cost the flight?
//
//   npm run build && node scripts/test-fdm-load.mjs [name ...]
//
// The flight model is five requests the page cannot fly without: JSBSim's
// loader, its WebAssembly and three XML files for the aeroplane. Each case
// below spoils exactly one of them, once, in a real browser — the way a
// connection that hiccups or a server in the middle of a deploy does — and
// then waits for the aeroplane. What it prints per case is whether the flight
// came up, how long that took and what the loading line said if it did not.
import { startChrome } from './lib/chrome.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

const PORT = 4537;
const CDP = 9847;

const BAD_GATEWAY = Buffer.from('<html><body><h1>502 Bad Gateway</h1></body></html>').toString('base64');
const html = (code) => ({ responseCode: code, body: BAD_GATEWAY, responseHeaders: [{ name: 'Content-Type', value: 'text/html' }] });
// name, the request it spoils, how, and how many times
const CASES = [
  ['nothing spoiled', null, null, 0],
  ['aircraft XML answered 502', /fdm\/aircraft\/pc24\/pc24\.xml/, html(502), 1],
  ['aircraft XML connection reset twice', /fdm\/aircraft\/pc24\/pc24\.xml/, 'ConnectionReset', 2],
  ['engine XML answered 503 twice', /fdm\/engine\/fj44\.xml/, html(503), 2],
  ['wasm connection reset twice', /jsbsim_wasm\.wasm/, 'ConnectionReset', 2],
  ['wasm answered 502', /jsbsim_wasm\.wasm/, html(502), 1],
  ['loader script connection reset', /jsbsim_wasm\.mjs/, 'ConnectionReset', 1],
  ['loader script answered 502 twice', /jsbsim_wasm\.mjs/, html(502), 2],
  // Not a hiccup: the file is not there. Told at once, by name.
  ['aircraft XML is a 404', /fdm\/aircraft\/pc24\/pc24\.xml/, html(404), 99, 'refused'],
];
const only = process.argv.slice(2);

const http = spawn('python3', ['-m', 'http.server', String(PORT), '--directory', 'dist'], { stdio: 'ignore' });
const chrome = startChrome([
  '--headless=new', `--remote-debugging-port=${CDP}`, '--no-sandbox', '--disable-gpu',
  '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--use-gl=angle',
  '--window-size=1280,800', 'about:blank',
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
let id = 0;
const pending = new Map();
await once(ws, 'open');
let spoil = null; // { pattern, how, left, hits }
ws.addEventListener('message', (event) => {
  const msg = JSON.parse(event.data);
  if (msg.method === 'Fetch.requestPaused') {
    const { requestId, request } = msg.params;
    if (spoil && spoil.pattern.test(request.url)) {
      spoil.hits += 1;
      if (spoil.left > 0) {
        spoil.left -= 1;
        if (typeof spoil.how === 'string') send('Fetch.failRequest', { requestId, errorReason: spoil.how }).catch(() => {});
        else send('Fetch.fulfillRequest', { requestId, ...spoil.how }).catch(() => {});
        return;
      }
    }
    send('Fetch.continueRequest', { requestId }).catch(() => {});
    return;
  }
  if (msg.id && pending.has(msg.id)) {
    const waiting = pending.get(msg.id);
    pending.delete(msg.id);
    waiting(msg);
  }
});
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
const evaluate = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? 'fout in de pagina');
  return r.result?.result?.value;
};

await send('Page.enable');
await send('Runtime.enable');
await send('Network.enable');
// A fresh fetch every time: the second case must not be answered from the
// first case's cache.
await send('Network.setCacheDisabled', { cacheDisabled: true });
await send('Fetch.enable', { patterns: [{ urlPattern: '*/fdm/*' }] });

let bad = 0;
for (const [name, pattern, how, times, expect = 'flies'] of CASES) {
  if (only.length && !only.some((word) => name.includes(word))) continue;
  spoil = pattern ? { pattern, how, left: times, hits: 0 } : null;
  await send('Page.navigate', { url: 'about:blank' });
  const t0 = Date.now();
  await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/fly.html?start=LFLB&cloud=clear&n=${t0}` });
  let flying = false;
  let line = '';
  let failed = false;
  while (Date.now() - t0 < 90000) {
    await sleep(250);
    let now;
    try {
      now = JSON.parse(await evaluate(`JSON.stringify({
        fly: !!(window.__fly && window.__fly.aircraft && Number.isFinite(window.__fly.aircraft.lat)),
        line: document.querySelector('#loading')?.textContent?.trim() ?? '',
        error: !!document.querySelector('#loading')?.classList.contains('is-error') })`));
    } catch { continue; }
    line = now.line;
    if (now.fly) { flying = true; break; }
    if (now.error) { failed = true; break; }
  }
  const seconds = ((Date.now() - t0) / 1000).toFixed(1);
  const got = flying ? 'flies' : 'refused';
  const good = got === expect && (expect === 'flies' || /pc24\.xml/.test(line));
  if (!good) bad += 1;
  console.log(`${good ? 'ok  ' : 'FOUT'}  ${name}: ${flying ? `flying after ${seconds} s` : `${failed ? 'gave up' : 'still waiting'} after ${seconds} s — "${line}"`}`
    + `${spoil ? ` (asked ${spoil.hits}×)` : ''}`);
}
console.log(bad ? `\n${bad} fout` : '\nalles goed');
stop();
process.exit(bad ? 1 : 0);
