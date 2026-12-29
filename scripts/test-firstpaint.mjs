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
let engineGone = false; // answer 404 for the engine
const server = createServer((req, res) => {
  const { pathname } = new URL(req.url, 'http://x');
  const path = join(DIST, normalize(pathname === '/' ? '/index.html' : pathname));
  if (!existsSync(path) || !statSync(path).isFile() || (engineGone && pathname.endsWith('/Cesium.js'))) {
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
  // When the start menu is on the page, which is the first thing a visitor
  // can answer: noted by the page itself, in its own milliseconds.
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `new MutationObserver((_, watch) => {
    if (!document.querySelector('.fly-start')) return;
    window.__menuAt = performance.now();
    watch.disconnect();
  }).observe(document, { childList: true, subtree: true });
  // And when the simulator begins, which must not be later for it:
  // window.__dice is the first thing main.js says.
  Object.defineProperty(window, '__dice', { configurable: true, set(dice) {
    window.__simAt = performance.now();
    Object.defineProperty(window, '__dice', { configurable: true, writable: true, value: dice });
  } });` });
  for (const page of ['', 'fly.html']) {
    const paints = [];
    const menus = [];
    const sims = [];
    for (let run = 0; run < 3; run += 1) {
      await send('Page.navigate', { url: 'about:blank' });
      await send('Network.clearBrowserCache');
      await open(page);
      await until(`location.href.startsWith('${origin}') && (${PAINT})`, 60);
      paints.push(Math.round(await evaluate(PAINT)));
      if (page && await until('window.__menuAt > 0 && window.__simAt > 0', 90)) {
        menus.push(Math.round(await evaluate('window.__menuAt')));
        sims.push(Math.round(await evaluate('window.__simAt')));
      }
    }
    console.log(`/${page.padEnd(9)} first paint ${paints.join(', ')} ms`
      + (page ? `; start menu ${menus.join(', ')} ms; simulator begins ${sims.join(', ')} ms` : ''));
  }
  quit(0);
}

// ---- the flight page, engine held back -------------------------------------
// A link that says where to begin has no menu to show: the loading line.
await open('fly.html?start=lflb');
check(await until(PAINT, 20), 'fly.html?start=lflb is getekend terwijl de motor nog onderweg is');
check(
  (await evaluate("typeof Cesium === 'undefined' && !document.querySelector('.fly-start') && document.querySelector('#loading')?.textContent")) === 'Loading flight…',
  'er staat "Loading flight…" zonder menu, en de motor is er echt nog niet',
);
// Without one, the start menu: it needs nothing of the engine (boot.js).
held = [];
await send('Page.navigate', { url: 'about:blank' });
await send('Network.clearBrowserCache');
await open('fly.html');
check(await until("location.pathname.endsWith('fly.html') && !location.search && !!document.querySelector('.fly-start [data-region]')", 20),
  'het startmenu staat er terwijl de motor nog onderweg is');
check((await evaluate('typeof Cesium')) === 'undefined', 'en de motor is er echt nog niet');
// And it answers: a region opens its fields, the other aeroplane is taken.
check(
  await evaluate(`(() => {
    document.querySelector('.fly-start [data-region]').click();
    const other = [...document.querySelectorAll('.fly-start [data-aircraft]')].find((b) => !b.classList.contains('is-on'));
    other?.click();
    return document.querySelectorAll('.fly-start [data-place]').length > 0 && !!other?.classList.contains('is-on');
  })()`),
  'het menu antwoordt al: een regio toont haar velden, het andere toestel is gekozen',
);
letGo();
// window.__dice is the first thing main.js says once the engine lets it run.
check(await until("typeof Cesium !== 'undefined' && !!window.__dice", 60), 'met de motor erbij begint de simulator');
check(
  await evaluate("document.querySelectorAll('.fly-start').length === 1 && document.querySelectorAll('.fly-start [data-place]').length > 0"),
  'onder hetzelfde menu, met wat er al in gekozen was',
);
check(
  await until("!/^Loading…$/.test(document.querySelector('.fly-start [data-el=\"status\"]')?.textContent ?? 'Loading…')", 20),
  'en het menu meldt het laden eronder',
);

// The worker that keeps the tiles between visits was registered on `load`,
// which may be over before main.js, imported by boot.js, has its turn.
check(
  await until("navigator.serviceWorker.getRegistration().then((r) => Boolean(r))", 20),
  'de tegelkast (sw.js) wordt aangemeld',
);

// ---- the engine does not come at all ----------------------------------------
engineGone = true;
await send('Page.navigate', { url: 'about:blank' });
await send('Network.clearBrowserCache');
await open('fly.html');
check(
  await until("!document.querySelector('.fly-start') && /^Could not load the flight/.test(document.querySelector('#loading.is-error')?.textContent ?? '')", 20),
  'komt de motor niet, dan zegt de pagina dat, zonder menu ervoor',
);
engineGone = false;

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
check(await until("typeof Cesium !== 'undefined' && !!window.__dice", 60), 'en de simulator begint daar ook');
check(engineAsked === 1, `de vlucht neemt de motor uit de cache (${engineAsked} keer gevraagd)`);

// ---- the order in the file ----------------------------------------------------
for (const page of ['fly.html', 'ride.html']) {
  const html = readFileSync(join(DIST, page), 'utf8');
  const engine = html.search(/<script defer src="[^"]*\/Cesium\.js">/);
  const program = html.search(/<script (?:async )?type="module"/);
  check(engine > 0 && program > 0, `${page}: motor uitgesteld, en er is een programma`);
  check(!/<script defer src="https?:/.test(html), `${page}: het programma wacht niet op een andere server`);
  if (page === 'fly.html') {
    // The menu first: the program does not stand in the engine's queue, and
    // the part that needs the engine is fetched beside it, not after it.
    check(/<script async type="module"/.test(html), `${page}: het programma (het startmenu) wacht niet op de motor`);
    const later = /<link rel="modulepreload" crossorigin href="([^"]*\/assets\/main-[^"]+\.js)">/.exec(html)?.[1];
    const file = later && join(DIST, 'assets', later.split('/').pop());
    check(Boolean(file) && existsSync(file), `${page}: de simulator wordt alvast opgehaald (${later ?? 'geen modulepreload'})`);
    check(Boolean(file) && existsSync(file) && statSync(file).size > 200000, `${page}: en dat is het grote deel`);
  } else {
    check(engine < program, `${page}: motor vóór het programma`);
  }
}
console.log(bad ? `\n${bad} fout` : '\nAlles goed.');
quit(bad ? 1 : 0);
