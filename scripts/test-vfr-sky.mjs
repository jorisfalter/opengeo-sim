#!/usr/bin/env node
// Do the light aircraft stay down in fog, in the real page?
//
//   npm run build && node scripts/test-vfr-sky.mjs
//
// scripts/test-vfr.mjs has the rules on paper and flies a strip in node. This
// is the part node cannot see: that the page hands the tower the sky it
// draws (`?vis=` and `?cloud=` included), and that the tower then flies the
// field accordingly. Palo Alto, which the FAA counts at four hundred
// movements a day and nearly all of them with a propeller: once in fog,
// where nobody may move, and once on a clear day, where somebody does.
import { startChrome } from './lib/chrome.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

const PORT = 4567;
const CDP = 9873;
const WATCH = 240;

const http = spawn('python3', ['-m', 'http.server', String(PORT), '--directory', 'dist'], { stdio: 'ignore' });
const chrome = startChrome([
    '--headless=new', `--remote-debugging-port=${CDP}`, '--no-sandbox', '--disable-gpu',
    '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--use-gl=angle',
    '--window-size=400,250', 'about:blank',
  ],
  { stdio: 'ignore' },
);
const stop = () => { http.kill(); chrome.kill(); };
const bail = (error) => { console.error(String(error?.message ?? error)); stop(); process.exit(1); };
process.on('unhandledRejection', bail);
process.on('uncaughtException', bail);
process.on('exit', stop);

const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));
async function waitFor(url, tries = 120) {
  for (let i = 0; i < tries; i += 1) {
    try { return await (await fetch(url)).json(); } catch { await sleep(0.5); }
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
  // An error in the page is said, not waited out.
  if (msg.method === 'Runtime.exceptionThrown') console.log(`page: ${msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text}`);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
});
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const n = ++id;
  const timer = setTimeout(() => reject(new Error(`${method}: geen antwoord`)), 120000);
  pending.set(n, (value) => { clearTimeout(timer); resolve(value); });
  ws.send(JSON.stringify({ id: n, method, params }));
});
const evaluate = async (expression) =>
  (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.result?.value;


const fails = [];
const check = (what, got, good) => {
  console.log(`${good ? 'ok  ' : 'FOUT'}  ${what}: ${got}`);
  if (!good) fails.push(what);
};
await send('Runtime.enable');
await send('Page.enable');

// What the tower says of the weather, and who of its aeroplanes is not parked.
const state = `(() => {
  const tower = window.__fly?.tower;
  if (!tower?.field || !tower.sim) return null;
  const crafts = tower.sim.crafts;
  return JSON.stringify({ field: tower.field.ident, flying: tower.flying, all: crafts.length, moving: crafts.filter((c) => c.phase !== 'parked').map((c) => c.type + ' ' + c.phase) });
})()`;
/** Opens the field under this sky and watches it; the last state seen, and the most that moved at once. */
async function watch(sky, seconds, until = () => false) {
  await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/fly.html?start=KPAO&time=11:00&coach=0&${sky}` });
  let seen = null; let most = 0;
  // By the clock: in software one look at the page can take as long as five of these sleeps.
  const from = Date.now();
  for (let t = 0; t < WATCH; t = (Date.now() - from) / 1000) {
    await sleep(2);
    const now = JSON.parse((await evaluate(state)) ?? 'null');
    if (!now) continue;
    if (!seen) console.log(`      ${now.field} open after ${Math.round(t)} s`);
    seen ??= { ...now, since: t };
    Object.assign(seen, now);
    most = Math.max(most, now.moving.length);
    if (t - seen.since >= seconds || until(now)) break;
  }
  return seen && { ...seen, most };
}

const fog = await watch('vis=300&cloud=OVC001', 60);
if (!fog) bail('the tower never opened Palo Alto in fog');
check('in fog the tower knows nobody with a propeller flies', `${fog.field} ${fog.flying?.category}, pistons ${fog.flying?.piston}, jets ${fog.flying?.jet}`, fog.flying?.category === 'LIFR' && fog.flying?.piston === 0);
check('the aeroplanes are there', `${fog.all} at the field`, fog.all > 0);
check('and every one of them stays parked for a minute', fog.most ? fog.moving.join(', ') || `${fog.most} moved` : 'nobody moved', fog.most === 0);

const clear = await watch('vis=40000&cloud=FEW200', WATCH, (now) => now.moving.length > 0);
if (!clear) bail('the tower never opened Palo Alto on a clear day');
check('on a clear day everybody may fly', `${clear.flying?.category}, pistons ${clear.flying?.piston}`, clear.flying?.category === 'VFR' && clear.flying?.piston === 1);
check('and somebody does', clear.moving.join(', ') || 'nobody', clear.most > 0);
const frames = await evaluate('(async () => { const a = window.__fly.viewer.scene.frameState.frameNumber; await new Promise((r) => setTimeout(r, 3000)); return window.__fly.viewer.scene.frameState.frameNumber - a; })()');
check('and the page is still drawing', `${frames} frames in 3 s`, frames > 0);

stop();
if (fails.length) { console.error(`\n${fails.length} mislukt: ${fails.join('; ')}`); process.exit(1); }
console.log('\nIn de mist blijft iedereen staan.');
process.exit(0);
