#!/usr/bin/env node
// Is there something to look at before the 3D engine has arrived?
//
//   npm run build && npm run test:firstpaint
//   node scripts/test-firstpaint.mjs --dist <another build> --measure
//
// The engine is held back at the server, for as long as it takes to look at
// the page. So this does not depend on how fast the machine is: a page that
// waits for the engine is blank however long you look, and one that does not
// has been drawn. Then the engine is let go, and the flight page must still
// get as far as its start menu, which is the first thing its program does.
//
// `--measure` prints the first paint instead, on a line of 10 Mbit/s with
// 60 ms there and back and a processor slowed four times (a middling tablet),
// files compressed as a real server does. The other hosts are kept out of it.
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { createGzip } from 'node:zlib';
import { startChrome } from './lib/chrome.mjs';

const at = process.argv.indexOf('--dist');
const DIST = at > 0 ? process.argv[at + 1] : 'dist';
const measure = process.argv.includes('--measure');
if (!existsSync(join(DIST, 'fly.html'))) {
  console.error(`${DIST}/fly.html ontbreekt: eerst npm run build`);
  process.exit(1);
}

let bad = 0;
const check = (ok, text) => {
  if (!ok) bad += 1;
  console.log(`${ok ? 'ok  ' : 'FOUT'} ${text}`);
};

const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.wasm': 'application/wasm', '.xml': 'text/xml',
};
let held = []; // answers for the engine, not given yet; null once it is let go
let engineAsked = 0;
const server = createServer((req, res) => {
  const { pathname } = new URL(req.url, 'http://x');
  const path = join(DIST, normalize(pathname === '/' ? '/index.html' : pathname));
  if (!existsSync(path) || !statSync(path).isFile()) {
    res.writeHead(404).end();
    return;
  }
  const engine = pathname.endsWith('/Cesium.js');
  const send = () => {
    res.writeHead(200, {
      'Content-Type': TYPES[extname(path)] ?? 'application/octet-stream',
      'Content-Encoding': 'gzip',
      'Cache-Control': engine ? 'max-age=14400' : 'no-store',
    });
    createReadStream(path).pipe(createGzip()).pipe(res);
  };
  if (engine) engineAsked += 1;
  if (engine && held) held.push(send);
  else send();
});
const letGo = () => {
  const waiting = held ?? [];
  held = null;
  for (const send of waiting) send();
};
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;

const CDP = 9861;
const chrome = startChrome([
  '--headless=new', `--remote-debugging-port=${CDP}`, '--no-sandbox', '--disable-gpu',
  '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--use-gl=angle',
  '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1',
  '--window-size=1180,820', 'about:blank',
], { stdio: 'ignore' });
const quit = (code) => {
  chrome.kill();
  process.exit(code);
};
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let target;
for (let i = 0; i < 120 && !target; i += 1) {
  try {
    const list = await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json();
    target = list.find((t) => t.type === 'page');
  } catch { /* not listening yet */ }
  if (!target) await pause(250);
}
if (!target) {
  console.error('Chrome antwoordt niet');
  quit(1);
}
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve) => ws.addEventListener('open', resolve, { once: true }));
let id = 0;
const pending = new Map();
ws.addEventListener('message', (event) => {
  const msg = JSON.parse(event.data);
  pending.get(msg.id)?.(msg);
  pending.delete(msg.id);
});
const send = (method, params = {}) => new Promise((resolve) => {
  const n = ++id;
  pending.set(n, resolve);
  ws.send(JSON.stringify({ id: n, method, params }));
});
const evaluate = async (expression) =>
  (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.result?.value;
/** Polls until the page says yes; false after `seconds`. */
const until = async (expression, seconds) => {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await pause(200)) {
    if (await evaluate(expression)) return true;
  }
  return false;
};
const PAINT = "performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? 0";
const open = (page) => send('Page.navigate', { url: `${origin}/${page}` });
await send('Page.enable');
await send('Runtime.enable');
await send('Network.enable');

if (measure) {
  letGo();
  await send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await send('Network.emulateNetworkConditions', {
    offline: false, latency: 60, downloadThroughput: 1.25e6, uploadThroughput: 1.25e6,
  });
  for (const page of ['', 'fly.html']) {
    const paints = [];
    for (let run = 0; run < 3; run += 1) {
      await send('Page.navigate', { url: 'about:blank' });
      await send('Network.clearBrowserCache');
      await open(page);
      await until(`location.href.startsWith('${origin}') && (${PAINT})`, 60);
      paints.push(Math.round(await evaluate(PAINT)));
    }
    console.log(`/${page.padEnd(9)} first paint ${paints.join(', ')} ms`);
  }
  quit(0);
}

// ---- the flight page, engine held back -------------------------------------
await open('fly.html');
check(await until(PAINT, 20), 'fly.html is getekend terwijl de motor nog onderweg is');
check(
  (await evaluate("typeof Cesium === 'undefined' && document.querySelector('#loading')?.textContent")) === 'Loading flight…',
  'er staat "Loading flight…", en de motor is er echt nog niet',
);
letGo();
check(await until("typeof Cesium !== 'undefined' && !!document.querySelector('.fly-start')", 60),
  'met de motor erbij komt het startmenu');

// ---- the front page ---------------------------------------------------------
held = [];
await send('Page.navigate', { url: 'about:blank' });
await send('Network.clearBrowserCache');
engineAsked = 0;
await open('');
check(await until(PAINT, 20), 'de voorpagina is getekend terwijl de motor nog onderweg is');
check(await until("!!document.querySelector('a[href$=\"fly.html\"]')", 5), 'de kaart naar de vlucht staat er');
for (let i = 0; i < 50 && !engineAsked; i += 1) await pause(100);
check(engineAsked === 1, `de voorpagina haalt de motor alvast op (${engineAsked} keer gevraagd)`);
letGo();
check(
  await until("performance.getEntriesByType('resource').some((r) => r.name.endsWith('/Cesium.js') && r.responseEnd > 0)", 30),
  'en krijgt hem binnen',
);
check((await evaluate('typeof Cesium')) === 'undefined', 'maar voert hem niet uit');
await pause(500);
await open('fly.html');
check(await until("!!document.querySelector('.fly-start')", 60), 'doorklikken naar de vlucht werkt');
check(engineAsked === 1, `de vlucht neemt de motor uit de cache (${engineAsked} keer gevraagd)`);

// ---- the order in the file ----------------------------------------------------
for (const page of ['fly.html', 'ride.html']) {
  const html = readFileSync(join(DIST, page), 'utf8');
  const engine = html.search(/<script defer src="[^"]*\/Cesium\.js">/);
  check(engine > 0 && engine < html.indexOf('<script type="module"'), `${page}: motor uitgesteld en vóór het programma`);
  check(!/<script defer src="https?:/.test(html), `${page}: het programma wacht niet op een andere server`);
}
console.log(bad ? `\n${bad} fout` : '\nAlles goed.');
quit(bad ? 1 : 0);
