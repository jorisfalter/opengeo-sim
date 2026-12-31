#!/usr/bin/env node
// "Fly it" in the page: the way down is flown, and let go of at minimums.
//
//   npm run build && node scripts/test-descent-page.mjs
//   npm run build && node scripts/test-descent-page.mjs --autoland
//
// `scripts/test-descent.mjs` flies whole approaches in Node, every type. This
// is what only the page has: that NAV there hands the last leg to descent.js
// — the glass says a height and a speed, the aeroplane comes down — and that
// at two hundred feet the autopilot is off, says so, and the speedbrake is
// not left out. Software rendering flies at a fraction of real time, so the
// aeroplane is put where each thing happens rather than flown there.
import { startChrome } from './lib/chrome.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

// --autoland: the same in an A320, which is not let go of at minimums but
// landed: LAND, FLARE, ROLL OUT on the glass, and off with the brakes on.
const autoland = process.argv.includes('--autoland');

const PORT = 4561;
const CDP = 9867;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let bad = 0;
const yes = (what, ok, detail = '') => {
  if (!ok) bad += 1;
  console.log(`${ok ? '  ok ' : '  XX '} ${what}${detail ? `: ${detail}` : ''}`);
};

const http = spawn('python3', ['-m', 'http.server', String(PORT), '--directory', 'dist'], { stdio: 'ignore' });
const chrome = startChrome([
  '--headless=new', `--remote-debugging-port=${CDP}`, '--no-sandbox', '--disable-gpu',
  '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--use-gl=angle',
  '--window-size=960,600', 'about:blank',
], { stdio: 'ignore' });
const stop = () => {
  http.kill();
  chrome.kill();
};
const bail = (error) => {
  console.error(String(error?.stack ?? error));
  stop();
  process.exit(1);
};
process.on('unhandledRejection', bail);
process.on('uncaughtException', bail);
process.on('exit', stop);

let targets;
for (let i = 0; i < 120 && !targets; i += 1) {
  try {
    targets = await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json();
  } catch {
    await sleep(500);
  }
}
if (!targets) bail('Chrome start niet');
const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
await once(ws, 'open');
let id = 0;
const pending = new Map();
const thrown = [];
ws.addEventListener('message', (event) => {
  const msg = JSON.parse(event.data);
  if (msg.method === 'Runtime.exceptionThrown') {
    thrown.push(msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text);
  }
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
const evaluate = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) {
    throw new Error(r.result.exceptionDetails.exception?.description ?? r.result.exceptionDetails.text);
  }
  return r.result?.result?.value;
};
const state = async () => JSON.parse(await evaluate(`JSON.stringify((() => {
  const a = __fly.aircraft;
  return {
    alt: a.alt, agl: a.agl, kias: a.kias, vs: a.vs, onGround: a.onGround,
    mode: __fly.autopilot().mode,
    glass: document.querySelector('[data-el="ap"]')?.textContent ?? '',
    notice: document.querySelector('[data-el="notice"]')?.textContent ?? '',
    brake: __fly.sim.speedbrake,
    wheelBrakes: a.brakes === true,
    throttle: a.throttle,
    kts: (a.groundSpeed ?? 0) / 0.514444,
    lat: a.lat, lon: a.lon,
    line: __fly.plan.line.map((p) => ({ name: p.name, lat: p.lat, lon: p.lon })),
    final: __fly.plan.final,
    crashed: __fly.crashed?.kind ?? null,
  };
})())`));

await send('Runtime.enable');
await send('Page.enable');
// Charleroi, to Charleroi: the plan is the field under the aeroplane, so the
// runway in use and the way in to it are known as soon as the index is.
await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/fly.html?start=EBCI&to=EBCI&wind=0&coach=0&traffic=0&bare&vol=0${autoland ? '&aircraft=a320' : ''}` });
let loaded = false;
for (let i = 0; i < 300 && !loaded; i += 1) {
  await sleep(500);
  loaded = await evaluate('!!window.__fly').catch(() => false);
}
if (!loaded) bail('de pagina laadde niet');

/** Puts the aeroplane `km` before the threshold on the centreline, `up` metres above the three degrees. */
const put = async (km, up, kt, config) => evaluate(`(() => {
  const line = __fly.plan.line;
  const end = line[line.length - 1];
  const fix = line[line.length - 2];
  const M = 111320, c = Math.cos(end.lat * Math.PI / 180);
  const n = (fix.lat - end.lat) * M, e = (fix.lon - end.lon) * M * c, far = Math.hypot(n, e);
  const lat = end.lat + (n / far) * ${km * 1000} / M;
  const lon = end.lon + (e / far) * ${km * 1000} / (M * c);
  const ground = __fly.groundHeight(end.lat, end.lon);
  const here = __fly.groundHeight(lat, lon);
  __fly.sim.teleport({
    lat, lon, alt: ground + 15 + ${km * 1000} * Math.tan(3 * Math.PI / 180) + ${up}, groundHeight: Number.isFinite(here) ? here : ground,
    heading: (Math.atan2(-e, -n) * 180 / Math.PI + 360) % 360,
    speed: ${kt}, onGround: false, gear: ${config.gear}, flaps: ${config.flaps}, throttle: 0.5,
  });
  __fly.controls.setThrottle(0.5);
  __fly.armPlan();
})()`);

// Off the ground first: standing on the field the plan ends at counts as
// having arrived, and no way in is drawn then.
await evaluate(`(() => {
  const a = __fly.aircraft;
  const ground = __fly.groundHeight(a.lat, a.lon);
  __fly.sim.teleport({
    lat: a.lat, lon: a.lon, alt: a.alt + 2500, groundHeight: Number.isFinite(ground) ? ground : a.alt,
    heading: 63, speed: 180, onGround: false, gear: false, flaps: 0, throttle: 0.6,
  });
  __fly.controls.setThrottle(0.6);
})()`);

// The way in: the plan's line ends JOIN, FINAL, threshold once the runway is known.
let known = null;
for (let i = 0; i < 240 && !known; i += 1) {
  await sleep(500);
  const now = await state();
  if (now.line.length >= 3 && /FINAL/.test(now.line[now.line.length - 2].name ?? '')) known = now;
}
yes('the plan ends in a way in to a runway', Boolean(known), known ? known.line.map((p) => p.name).join(' → ') : 'no fixes');
if (!known) bail('geen aanvliegroute');

// (Not with --autoland: that one is about the last two hundred feet.)
if (!autoland) {
// 1. Out beyond the join and a thousand metres too high: NAV comes down.
console.log('\nBeyond the join, 1,000 m above the plan');
// The way in was drawn from the runway the aeroplane stood on, round by
// downwind and base. Arrival.js draws it again when the aeroplane turns out
// to be going another way, which is ten kilometres further from the first
// fix than it has been: so nearer first, then where it is wanted.
const high = 1000 - (24 - 16.668) * 1000 * Math.tan(3 * Math.PI / 180);
await put(14, high, 220, { gear: false, flaps: 0 });
await sleep(1500);
await put(24, high, 220, { gear: false, flaps: 0 });
await sleep(1500);
const top = await state();
yes('straight in from there: the join, the final fix, the runway',
  /JOIN/.test(top.line[top.line.length - 3]?.name ?? '') && !top.line.some((p) => /BASE|DOWNWIND/.test(p.name ?? '')),
  top.line.map((p) => p.name).join(' → '));
let down = null;
for (let i = 0; i < 360 && !down; i += 1) {
  await sleep(500);
  const now = await state();
  if (now.mode !== 'nav' || now.crashed) { down = now; break; }
  if (now.alt < top.alt - 60 && /NAV · [\d]+ ft · \d+ kt/.test(now.glass)) down = now;
}
yes('NAV is still the autopilot', down?.mode === 'nav', down?.mode);
yes('the aeroplane is coming down', Boolean(down) && down.alt < top.alt - 60 && down.vs < 0,
  down ? `${Math.round(top.alt - down.alt)} m lower, ${Math.round(down.vs * 196.85)} fpm` : 'no');
yes('the glass says the height and the speed it is flying to', /NAV · [\d]+ ft · \d+ kt/.test(down?.glass ?? ''), down?.glass);

}

// 2. On the three degrees just above two hundred feet: let go there. No
// further out: in software a second of flying takes half a minute.
console.log('\nOn final, 950 m out');
if (autoland) {
  await put(0.95, 0, 130, { gear: true, flaps: 4 });
  await sleep(500);
  const armed = await state();
  yes('armed on final it is NAV', armed.mode === 'nav', armed.mode);
  // In software a second of flying can take half a minute, and the landing
  // is thirty of them. Four times the clock, which is what the page allows
  // this low: the autopilot is then asked every 0.4 s of flight, so this
  // says that the page lands it and stops it, not how softly (that is
  // scripts/test-descent.mjs, and its --fps for a slow frame).
  await evaluate(`(() => { const up = document.querySelector('[data-action="rate-up"]'); up.click(); up.click(); })()`);
  const seen = new Set();
  const said = new Set();
  let wheels = null;
  let end = null;
  const began = Date.now();
  const clock = () => `${Math.round((Date.now() - began) / 1000)} s`;
  for (let i = 0; i < 2200 && !end; i += 1) {
    await sleep(250);
    const now = await state();
    if (now.notice) said.add(now.notice);
    const mode = /AUTOLAND · (.+)/.exec(now.glass)?.[1];
    if (mode && !seen.has(mode)) {
      seen.add(mode);
      console.log(`     ${clock()}: ${mode}, ${Math.round(now.agl / 0.3048)} ft, ${Math.round(now.vs * 196.85)} fpm, ${Math.round(now.kias)} kt`);
    }
    if (now.onGround && !wheels) {
      wheels = now;
      console.log(`     ${clock()}: on the wheels, ${Math.round(now.kias)} kt`);
    }
    if (now.mode !== 'nav' || now.crashed) end = now;
  }
  // The line as it was before the aeroplane was put on final: there the
  // final fix is still ahead of it, and with the threshold that is the runway's own line.
  const line = known.line;
  const threshold = line[line.length - 1];
  const fix = line[line.length - 2];
  // Metres beside the line from the final fix through the threshold.
  const beside = (p) => {
    const c = Math.cos(threshold.lat * Math.PI / 180);
    const n = (threshold.lat - fix.lat) * 111320, e = (threshold.lon - fix.lon) * 111320 * c, far = Math.hypot(n, e);
    const pn = (p.lat - threshold.lat) * 111320, pe = (p.lon - threshold.lon) * 111320 * c;
    return (pe * n - pn * e) / far;
  };
  yes('the glass went through LAND, FLARE and ROLL OUT', ['LAND', 'FLARE', 'ROLL OUT'].every((mode) => seen.has(mode)), [...seen].join(', '));
  yes('it said at the minimums that it would land', [...said].some((text) => /Minimums — autoland/.test(text)), [...said].join(' | '));
  yes('the wheels came on with the autopilot still flying', wheels?.mode === 'nav' && !wheels.crashed, wheels ? wheels.mode : 'never on the ground');
  yes('on the centreline', Boolean(wheels) && Math.abs(beside(wheels)) < 10, wheels ? `${beside(wheels).toFixed(1)} m beside it` : '');
  yes('and it ends on the ground with the autopilot off, not as a crash', end?.mode === 'off' && end.onGround && !end.crashed, end ? `${end.mode}${end.crashed ? `, ${end.crashed}` : ''}` : 'still going');
  yes('at a taxiing pace, the levers closed and the brakes on', Boolean(end) && end.kts < 27 && end.throttle < 0.02 && end.wheelBrakes,
    end ? `${end.kts.toFixed(0)} kt, lever ${end.throttle.toFixed(2)}, brakes ${end.wheelBrakes ? 'on' : 'off'}` : '');
  yes('still on the centreline there', Boolean(end) && Math.abs(beside(end)) < 10, end ? `${beside(end).toFixed(1)} m beside it` : '');
  yes('and it says that it is done', [...said].some((text) => /Autoland complete/.test(text)) || /Autoland complete/.test((await state()).notice));
  yes('nothing was thrown in the page', thrown.length === 0, thrown.slice(0, 3).join(' | '));
  stop();
  if (bad) {
    console.log(`\n${bad} niet goed`);
    process.exit(1);
  }
  console.log('\nAlles goed');
  process.exit(0);
}
await put(0.95, 0, 125, { gear: true, flaps: 2 });
await sleep(500);
const short = await state();
yes('armed on final it is NAV', short.mode === 'nav', short.mode);
let let_go = null;
const notices = new Set();
for (let i = 0; i < 960 && !let_go; i += 1) {
  await sleep(250);
  const now = await state();
  if (now.notice) notices.add(now.notice);
  if (now.mode !== 'nav' || now.onGround || now.crashed) let_go = now;
}
for (let i = 0; i < 8; i += 1) {
  await sleep(250);
  const now = await state();
  if (now.notice) notices.add(now.notice);
}
const said = [...notices].find((text) => /Minimums/.test(text));
yes('the autopilot is off at minimums, in the air', let_go?.mode === 'off' && !let_go.onGround && !let_go.crashed,
  let_go ? `${let_go.mode}, ${Math.round(let_go.agl / 0.3048)} ft above the ground` : 'never');
yes('at about two hundred feet', Boolean(let_go) && let_go.agl > 35 && let_go.agl < 90, let_go ? `${Math.round(let_go.agl / 0.3048)} ft` : '');
yes('and it says so', Boolean(said), said ?? [...notices].join(' | '));
yes('the speedbrake is not left out', let_go?.brake === false);
yes('nothing was thrown in the page', thrown.length === 0, thrown.slice(0, 3).join(' | '));

stop();
if (bad) {
  console.log(`\n${bad} niet goed`);
  process.exit(1);
}
console.log('\nAlles goed');
process.exit(0);
