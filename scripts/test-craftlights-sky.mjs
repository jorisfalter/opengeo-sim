#!/usr/bin/env node
// The lights of the other aeroplanes, in the page.
//
//   npm run build && npm run test:craftlights:sky
//
// scripts/test-craftlights.mjs checks in Node where each lamp goes and when
// it shows. This is the part it cannot reach: that tower.js and traffic.js
// hand main.js their aeroplanes, that after dark those aeroplanes have lamps
// alight and the ones standing cold have none, and that a lamp is drawn on
// the aeroplane it belongs to and not somewhere else on the globe.
import { startChrome } from './lib/chrome.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

const PORT = 4497;
const CDP = 9847;
const WATCH = Number(process.env.WATCH ?? 240);
const started = Date.now();
const note = (text) => console.log(`      ${Math.round((Date.now() - started) / 1000)} s: ${text}`);
const http = spawn('python3', ['-m', 'http.server', String(PORT), '--directory', 'dist'], { stdio: 'ignore' });
const chrome = startChrome([
  '--headless=new', `--remote-debugging-port=${CDP}`, '--no-sandbox', '--disable-gpu',
  '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--use-gl=angle',
  '--window-size=960,600', 'about:blank',
], { stdio: 'ignore' });
const stop = () => { http.kill(); chrome.kill(); };
process.on('exit', stop);
const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));

async function waitFor(url, json = true) {
  for (let i = 0; i < 120; i += 1) {
    try {
      const response = await fetch(url);
      if (!response.ok) throw Error(response.statusText);
      return json ? await response.json() : await response.text();
    } catch { await sleep(0.5); }
  }
  throw new Error(`niets op ${url}`);
}
const targets = await waitFor(`http://127.0.0.1:${CDP}/json/list`);
await waitFor(`http://127.0.0.1:${PORT}/fly.html`, false);
const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
const problems = [];
await once(ws, 'open');
ws.addEventListener('message', (event) => {
  const msg = JSON.parse(event.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  if (msg.method === 'Runtime.exceptionThrown') {
    problems.push(msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text);
  }
});
const send = (method, params = {}) => new Promise((resolve) => {
  id += 1;
  pending.set(id, resolve);
  ws.send(JSON.stringify({ id, method, params }));
});
const evaluate = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? 'evaluate faalde');
  return r.result?.result?.value;
};
const fails = [];
const check = (what, got, good) => {
  console.log(`${good ? 'ok  ' : 'FOUT'}  ${what}: ${got}`);
  if (!good) fails.push(what);
};

// One of the tower's own aeroplanes, as tower.js hands it over this frame,
// given a phase by hand and put through the drawing: which lamps are alight,
// in which colours, and how far each is from the model it belongs to. All
// inside one turn of the page, so the frame loop cannot run in between —
// which also means no waiting for a pushback, which in software rendering is
// a quarter of an hour away. The eye is put where the question needs it.
const probe = (phase, ms, night = 1, eyeDeg = 0) => `(() => {
  const fly = window.__fly;
  const mine = fly.tower.lit[0];
  if (!mine) return null;
  const craft = { ...mine, phase: '${phase}', landing: ${phase === 'final'} };
  // An eye 800 m from it, so many degrees off its nose, 30 m up.
  const d2r = Math.PI / 180; const b = (craft.heading + ${eyeDeg}) * d2r;
  const lat = craft.lat + 800 * Math.cos(b) / 111320;
  const lon = craft.lon + 800 * Math.sin(b) / (111320 * Math.cos(craft.lat * d2r));
  const a = 6378137, e2 = 6.69437999014e-3, la = lat * d2r, lo = lon * d2r, h = craft.alt + 30;
  const N = a / Math.sqrt(1 - e2 * Math.sin(la) ** 2);
  const eye = { x: (N + h) * Math.cos(la) * Math.cos(lo), y: (N + h) * Math.cos(la) * Math.sin(lo), z: (N * (1 - e2) + h) * Math.sin(la) };
  fly.craftLights.update([craft], { night: ${night}, visibility: 40000 }, ${ms} - fly.craftLights.seedOf(craft.id), eye);
  const entity = fly.viewer.entities.values.filter((e) => e.model)
    .map((e) => e.position.getValue(fly.viewer.clock.currentTime)).filter(Boolean);
  const points = fly.craftLights.points;
  const hex = (c) => '#' + [c.red, c.green, c.blue].map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
  const out = { colours: [], astray: 0, state: fly.craftLights.state, far: 0 };
  for (let k = 0; k < points.length; k += 1) {
    const p = points.get(k);
    if (!p.show) continue;
    out.colours.push(hex(p.color));
    const nearest = Math.min(...entity.map((e) => Math.hypot(e.x - p.position.x, e.y - p.position.y, e.z - p.position.z)));
    out.far = Math.max(out.far, nearest);
    if (!(nearest < 21 * craft.size)) out.astray += 1;
  }
  out.colours.sort();
  return JSON.stringify(out);
})()`;
const RED = '#ff3324'; const GREEN = '#27f58a'; const WHITE = '#fff3dc'; const BEACON = '#ff1f14'; const FLASH = '#ffffff'; const LANDING = '#fff6dc';
const same = (got, want) => JSON.stringify(got) === JSON.stringify([...want].sort());

await send('Runtime.enable');
await send('Page.enable');
// A hub at ten in the evening, no wind so the runway is the same every run.
await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/fly.html?start=EHAM&time=22:00&wind=0&coach=0&cloud=FEW200&vis=40000` });
for (let i = 0; i < 180 && !(await evaluate('!!window.__fly')); i += 1) await sleep(1);
if (!(await evaluate('!!window.__fly'))) { console.error('niet geladen'); process.exit(1); }
note('page loaded');

let handed = null;
for (const until = Date.now() + WATCH * 1000; Date.now() < until && !handed;) {
  await sleep(3);
  handed = JSON.parse(await evaluate(`JSON.stringify((() => {
    const fly = window.__fly; const lit = fly.tower.lit;
    if (!lit.length) return null;
    return {
      n: lit.length, night: fly.sky.state?.night ?? null,
      whole: lit.every((c) => [c.lat, c.lon, c.alt, c.heading, c.pitch, c.bank, c.size].every(Number.isFinite) && typeof c.phase === 'string' && c.id !== undefined),
      phases: [...new Set(lit.map((c) => c.phase))].join(' '),
      // The aeroplanes at the fields around come from traffic.js, with or without ?traffic=1.
      sky: fly.traffic.lit.length,
      own: fly.craftLights.state,
    };
  })())`));
}
note('the tower has its aeroplanes');
check('the tower hands over the aeroplanes it draws', handed ? `${handed.n}, in phase: ${handed.phases}` : 'none', Boolean(handed?.n));
if (!handed) { stop(); process.exit(1); }
check('and the field was already at work when it opened: not everybody on a stand', handed.phases, handed.phases.split(' ').some((p) => p !== 'parked'));
check('each with a place, an attitude, a size and a phase', handed.whole, handed.whole);
check('it is night there', `night ${handed.night}`, handed.night > 0.9);
check('nine points for each that is not cold on its stand, none for the rest', `${handed.own.points} points, ${handed.own.crafts} aeroplanes of ${handed.n} here and ${handed.sky} around`, handed.own.points % 9 === 0 && handed.own.points >= handed.own.crafts * 9 && handed.own.points <= (handed.n + handed.sky) * 9);

const see = async (what, phase, ms, want, { night = 1, eyeDeg = 0 } = {}) => {
  const got = JSON.parse(await evaluate(probe(phase, ms, night, eyeDeg)));
  check(what, got.colours.join(' ') || 'dark', same(got.colours, want));
  return got;
};
await see('parked: dark', 'parked', 300, [], { eyeDeg: 0 });
await see('taxiing, seen from ahead: red and green', 'taxiOut', 300, [RED, GREEN], { eyeDeg: 0 });
await see('taxiing, from its right: green', 'taxiOut', 300, [GREEN], { eyeDeg: 70 });
await see('taxiing, from behind: white', 'taxiOut', 300, [WHITE], { eyeDeg: 180 });
await see('and its beacon when that flashes, never a strobe', 'taxiOut', 600, [WHITE, BEACON, BEACON], { eyeDeg: 180 });
await see('taxiing, in the strobes\' moment: still no strobe', 'taxiOut', 20, [WHITE], { eyeDeg: 180 });
const final = await see('on final, from ahead: red, green and the landing light', 'final', 300, [RED, GREEN, LANDING], { eyeDeg: 0 });
await see('on final, the strobes fire', 'final', 20, [RED, GREEN, LANDING, FLASH, FLASH, FLASH], { eyeDeg: 0 });
await see('by day: the landing light, no position lamps', 'final', 300, [LANDING], { night: 0, eyeDeg: 0 });
await see('by day the strobes still fire', 'final', 20, [LANDING, FLASH, FLASH, FLASH], { night: 0, eyeDeg: 0 });
check('every lamp sits on the model it belongs to', `furthest ${final.far.toFixed(1)} m from the model's middle`, final.astray === 0 && final.far > 5);

// Your own aeroplane: dark from the flight deck, lit from outside.
const ownLamps = () => evaluate(`(async () => {
  const fly = window.__fly; const scene = fly.viewer.scene;
  const from = scene.frameState.frameNumber;
  for (let i = 0; i < 600 && scene.frameState.frameNumber < from + 3; i += 1) await new Promise((r) => setTimeout(r, 100));
  const m = fly.own.primitive.modelMatrix; const points = fly.craftLights.points;
  const hex = (c) => '#' + [c.red, c.green, c.blue].map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
  const out = [];
  for (let k = 0; k < points.length; k += 1) {
    const p = points.get(k);
    if (p.show && Math.hypot(p.position.x - m[12], p.position.y - m[13], p.position.z - m[14]) < 12) out.push(hex(p.color));
  }
  return JSON.stringify(out.sort());
})()`).then(JSON.parse);
const inside = await ownLamps();
check('from the flight deck your own aeroplane carries no points', inside.join(' ') || 'none', inside.length === 0);
await evaluate(`document.querySelector('#hud button[data-view="chase"]').click()`);
const outside = await ownLamps();
check('from outside, behind it at night: its white tail lamp, and neither wingtip colour',
  outside.join(' ') || 'none', outside.includes(WHITE) && !outside.includes(RED) && !outside.includes(GREEN));
await evaluate(`document.querySelector('#hud button[data-view="cockpit"]').click()`);
const again = await ownLamps();
check('and back in the seat they are gone again', again.join(' ') || 'none', again.length === 0);

await evaluate('window.__fly.craftLights.toggle(false)');
const off = JSON.parse(await evaluate(probe('final', 20, 1, 0)));
check('switched off, nothing is alight', off.colours.join(' ') || 'dark', off.colours.length === 0 && off.state.lit === 0);
await evaluate('window.__fly.craftLights.toggle(true)');
const frames = await evaluate('(async () => { const a = window.__fly.viewer.scene.frameState.frameNumber; await new Promise((r) => setTimeout(r, 6000)); return window.__fly.viewer.scene.frameState.frameNumber - a; })()');
check('and the page is still drawing', `${frames} frames in 6 s`, frames > 0);
check('nothing was thrown', problems.length ? problems[0].slice(0, 200) : 'no exceptions', problems.length === 0);

stop();
if (fails.length) { console.error(`\n${fails.length} mislukt: ${fails.join('; ')}`); process.exit(1); }
console.log('\nDe toestellen dragen hun lichten.');
process.exit(0);
