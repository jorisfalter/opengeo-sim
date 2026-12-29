#!/usr/bin/env node
// A flight started and left for another tab goes on loading, and the
// aeroplane waits.
//
//   node scripts/test-background.mjs               the rules, a second
//   npx vite build && node scripts/test-background.mjs --page    in Chrome, minutes
import { QUIET_MS, LONGEST_MS, keepLoading } from '../src/fly/background.js';

let failed = 0;
const check = (ok, text) => { console.log(`  ${ok ? 'ok ' : 'NOT'} ${text}`); if (!ok) failed += 1; };

{
  const listeners = [];
  const page = { hidden: false, addEventListener: (_, f) => listeners.push(f) };
  const hide = (hidden) => { page.hidden = hidden; listeners.forEach((f) => f()); };
  let t = 0;
  let loaded = false;
  let drawn = 0;
  const beats = [];
  const beat = () => { const w = { asked: 0, postMessage() { w.asked += 1; }, terminate() { w.dead = true; } }; beats.push(w); return w; };
  const load = keepLoading({ draw: () => { drawn += 1; }, loaded: () => loaded, page, beat, now: () => t });
  const step = (ms, times) => { for (let i = 0; i < times && load.running; i += 1) { t += ms; beats.at(-1).onmessage(); } };
  check(!load.running && beats.length === 0, 'in a tab you see it does nothing');
  hide(true);
  step(100, 50);
  check(load.running && drawn === 50 && beats[0].asked === 51, 'hidden, it draws, one picture asked for at a time');
  loaded = true;
  step(100, 100);
  loaded = false;
  step(100, 1);
  loaded = true;
  step(100, QUIET_MS / 100 - 10);
  check(load.running, 'a tile asked for late starts the wait again');
  step(100, 20);
  check(!load.running && beats[0].dead, 'the world is in: it stops');
  hide(false);
  hide(true);
  loaded = false;
  step(100, 5);
  hide(false);
  check(!load.running && beats[1].dead, 'you come back: it stops at once');
  hide(true);
  step(1000, LONGEST_MS / 1000 + 5);
  check(!load.running, 'and never longer than four minutes');
}

if (process.argv.includes('--page')) {
  const { spawn } = await import('node:child_process');
  const { startChrome } = await import('./lib/chrome.mjs');
  const PORT = 4629;
  const CDP = 9879;
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const http = spawn('python3', ['-m', 'http.server', String(PORT), '--directory', process.env.DIST ?? 'dist'], { stdio: 'ignore' });
  const chrome = startChrome(['--headless=new', `--remote-debugging-port=${CDP}`, '--no-sandbox', '--enable-unsafe-swiftshader',
    '--use-angle=swiftshader', '--use-gl=angle', '--window-size=900,600', 'about:blank'], { stdio: 'ignore' });
  process.on('exit', () => { http.kill(); chrome.kill(); });
  const list = () => fetch(`http://127.0.0.1:${CDP}/json/list`).then((r) => r.json()).catch(() => []);
  let tabs = [];
  for (let i = 0; i < 100 && !tabs.length; i += 1) { await wait(300); tabs = await list(); }
  const ws = new WebSocket(tabs.find((x) => x.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve) => { ws.onopen = resolve; });
  const waiting = new Map();
  let id = 0;
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.method === 'Runtime.exceptionThrown') check(false, `the page threw: ${m.params.exceptionDetails.exception?.description?.slice(0, 300)}`);
    waiting.get(m.id)?.(m.result);
  };
  const send = (method, params = {}) => new Promise((resolve) => { id += 1; waiting.set(id, resolve); ws.send(JSON.stringify({ id, method, params })); });
  const run = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.value;
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/fly.html?start=EBZW&time=11:30&coach=0&sw=0&tower=0&traffic=0` });
  await wait(1500);
  // Another tab on top of it, as a pilot who goes and does something else.
  await fetch(`http://127.0.0.1:${CDP}/json/new?about:blank`, { method: 'PUT' });
  await wait(500);
  check(await run('document.hidden'), 'another tab is on top');
  for (let i = 0; i < 240 && !(await run('Boolean(window.__fly?.hiddenLoad)')); i += 1) await wait(1000);
  const look = () => run(`(() => { const f = __fly, g = f.scene.globe; return { hidden: document.hidden, running: f.hiddenLoad?.running, pictures: f.hiddenLoad?.pictures, tiles: g._surface._tilesToRender.length, level: Math.max(...g._surface._tilesToRender.map((q) => q.level), 0), kias: f.aircraft.kias, lat: f.aircraft.lat, agl: f.aircraft.agl }; })()`);
  const first = await look();
  await wait(90000);
  const later = await look();
  console.log(`     ${JSON.stringify(first)}\n     ${JSON.stringify(later)}`);
  check(later.hidden && later.level >= 14 && later.tiles > first.tiles, `ninety seconds unseen: ${later.pictures ?? 0} pictures, tiles down to level ${later.level}`);
  check(Math.abs(later.lat - first.lat) < 1e-7 && Math.abs(later.agl - first.agl) < 0.01, 'and the aeroplane has not moved');
  await send('Page.bringToFront');
  await wait(5000);
  const back = await look();
  check(!back.hidden && !back.running, 'back in front, the page draws for itself again');
}
console.log(failed ? `\n${failed} failed` : '\nall good');
process.exit(failed ? 1 : 0);
