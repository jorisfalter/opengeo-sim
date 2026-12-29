#!/usr/bin/env node
// The route planner in a real browser: plan, drag a point, use it, and look
// in the tanks. Needs `dist` and a network; two minutes on software rendering.
//
//   npx vite build && node scripts/test-routeplan-page.mjs [picture.jpg]
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { startChrome } from './lib/chrome.mjs';

const PORT = 4627;
const CDP = 9877;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let failed = 0;
const check = (ok, text) => { console.log(`  ${ok ? 'ok ' : 'NOT'} ${text}`); if (!ok) failed += 1; };

const http = spawn('python3', ['-m', 'http.server', String(PORT), '--directory', process.env.DIST ?? 'dist'], { stdio: 'ignore' });
const chrome = startChrome(['--headless=new', `--remote-debugging-port=${CDP}`, '--no-sandbox', '--enable-unsafe-swiftshader',
  '--use-angle=swiftshader', '--use-gl=angle', '--window-size=1280,800', 'about:blank'], { stdio: 'ignore' });
process.on('exit', () => { http.kill(); chrome.kill(); });
let tabs = [];
for (let i = 0; i < 100 && !tabs.length; i += 1) {
  await wait(300);
  tabs = await fetch(`http://127.0.0.1:${CDP}/json/list`).then((r) => r.json()).catch(() => []);
}
const ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((resolve) => { ws.onopen = resolve; });
const waiting = new Map();
let id = 0;
ws.onmessage = ({ data }) => {
  const m = JSON.parse(data);
  if (m.method === 'Runtime.exceptionThrown') check(false, `the page threw: ${m.params.exceptionDetails.exception?.description?.slice(0, 300)}`);
  waiting.get(m.id)?.(m.result);
};
const send = (method, params = {}) => new Promise((resolve) => { id += 1; waiting.set(id, resolve); ws.send(JSON.stringify({ id, method, params })); });
const run = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? 'failed');
  return r.result.value;
};
const mouse = (type, x, y, more = {}) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: 1, clickCount: 1, ...more });

await send('Runtime.enable');
await send('Page.enable');
await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/fly.html?start=EBZW&time=11:30&wind=0&coach=0&sw=0&tower=0&traffic=0` });
for (let i = 0; i < 240 && !(await run('Boolean(window.__fly)')); i += 1) await wait(1000);

const plan = 'const p = __fly.planMap;';
await run(`document.querySelector('[data-action="plan"]').click()`);
for (let i = 0; i < 60 && !(await run('__fly.planMap.state.from')); i += 1) await wait(500);
check(await run(`__fly.planMap.open && document.querySelector('.fly-route [data-end="from"]').value.startsWith('EBZW')`), 'Plan opens the map, with From filled in');
await run(`document.querySelector('.fly-route [data-do="list"]').click()`);
await wait(300);
check(await run(`!__fly.planMap.open && document.querySelector('.fly-plan').classList.contains('is-open')`), 'and the list is one button away');
await run(`document.querySelector('.fly-plan [data-action="plan-here"]').click()`);
check(await run(`(() => { const box = (s) => document.querySelector('.fly-plan__legs ' + s).getBoundingClientRect(); const a = box('input'), b = box('[data-drop]'); return b.left >= a.right && b.width > 10; })()`), 'the cross stands beside the height, not on it');
if (process.argv[2]) writeFileSync(`${process.argv[2]}.list.jpg`, Buffer.from((await send('Page.captureScreenshot', { format: 'jpeg', quality: 88 })).data, 'base64'));
await run(`document.querySelector('.fly-plan [data-action="plan-map"]').click()`);
await wait(500);
let state = await run(`(async () => { ${plan} await p.show(true); return p.plan(null, 'LFPM'); })()`);
check(state.from === 'EBZW' && state.to === 'LFPM' && state.via.length >= 2, `starts where you stand: ${state.from} ${state.via.join(' ')} ${state.to}`);
check(state.go === 'yes' && state.fuel > 300, `${state.go}, ${Math.round(state.fuel)} kg`);

// Drag the first beacon onto Olno.
await wait(4000);
const spots = await run(`(async () => { ${plan} const n = (await (await fetch('airports/navaids.json')).json()).navaids;
  const at = (i) => { const b = n.find((r) => r[0] === i && r[2] > 48 && r[2] < 52 && r[3] > 2 && r[3] < 7); return p.place({ lat: b[2], lon: b[3] }); };
  return [at('${state.via[0]}'), at('LNO')]; })()`);
await mouse('mousePressed', ...spots[0]);
for (const t of [0.3, 0.7, 1]) await mouse('mouseMoved', spots[0][0] + t * (spots[1][0] - spots[0][0]), spots[0][1] + t * (spots[1][1] - spots[0][1]));
await mouse('mouseReleased', ...spots[1], { buttons: 0 });
state = await run(`(() => { ${plan} return p.state; })()`);
check(state.via[0] === 'LNO', `dragged onto a beacon: ${state.via.join(' ')}`);
await wait(3000);
if (process.argv[2]) writeFileSync(process.argv[2], Buffer.from((await send('Page.captureScreenshot', { format: 'jpeg', quality: 88 })).data, 'base64'));

await run(`document.querySelector('.fly-route [data-do="use"]').click()`);
await wait(2500);
const after = await run(`({ open: __fly.planMap.open, names: __fly.plan.points.map((q) => q.name), alt: __fly.plan.points[0].alt, fuel: __fly.aircraft.fuelKg, mode: __fly.autopilot })`);
check(!after.open && after.names[0] === 'LNO' && after.names.at(-1).startsWith('LFPM'), `it is the flight plan now: ${after.names.join(' · ')}`);
await run(`__fly.planMap.show(true)`);
await wait(500);
await run(`document.querySelector('.fly-route [data-do="list"]').click()`);
const listed = await run(`[...document.querySelectorAll('.fly-plan__legs input')].map((i) => Number(i.value))`);
check(listed.length > 1 && listed.every((ft) => Math.abs(ft - state.altM / 0.3048) < 60), `the list says how high, in feet: ${listed.join(' ')}`);
await run(`document.querySelector('.fly-plan [data-action="plan-close"]').click()`);
check(Math.abs(after.fuel - state.fuel) < 15, `and in the tanks: ${Math.round(after.fuel)} kg`);

// From somewhere else: put down there first.
state = await run(`(async () => { ${plan} await p.show(true); return p.plan('EBKT', 'LFPM'); })()`);
await run(`document.querySelector('.fly-route [data-do="use"]').click()`);
for (let i = 0; i < 90 && (await run('Math.abs(__fly.aircraft.lat - 50.817)')) > 0.05; i += 1) await wait(1000);
await wait(4000);
const there = await run(`({ lat: __fly.aircraft.lat, ground: __fly.aircraft.onGround, fuel: __fly.aircraft.fuelKg, last: __fly.plan.points.at(-1)?.name })`);
check(Math.abs(there.lat - 50.817) < 0.05 && there.ground, 'planned from Kortrijk, it stands at Kortrijk');
check(Math.abs(there.fuel - state.fuel) < 15 && there.last?.startsWith('LFPM'), `with ${Math.round(there.fuel)} kg and the plan`);
console.log(failed ? `\n${failed} failed` : '\nall good');
process.exit(failed ? 1 : 0);
