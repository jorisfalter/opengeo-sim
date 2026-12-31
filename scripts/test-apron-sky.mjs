#!/usr/bin/env node
// The vehicles on the apron, in the page.
//
//   npm run build && npm run test:apron:sky [-- <directory for the pictures>]
//
// scripts/test-apron.mjs checks in Node where they stand and when they drive.
// This is what it cannot reach: that tower.js puts them at a real airport,
// that the shader compiles, that they are in the picture, and that the
// aeroplanes they stand round face the right way.
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { startChrome } from './lib/chrome.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

const PORT = 4551;
const CDP = 9901;
const SHOTS = process.argv[2];
const started = Date.now();
const note = (text) => console.log(`      ${Math.round((Date.now() - started) / 1000)} s: ${text}`);
const http = spawn('python3', ['-m', 'http.server', String(PORT), '--directory', 'dist'], { stdio: 'ignore' });
const chrome = startChrome([
  '--headless=new', `--remote-debugging-port=${CDP}`, '--no-sandbox', '--disable-gpu',
  '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--use-gl=angle',
  '--window-size=640,420', 'about:blank',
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

await send('Runtime.enable');
await send('Page.enable');
const FIELD = process.env.FIELD ?? 'EHAM';
await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/fly.html?start=${FIELD}&time=12:00&coach=0&traffic=0&cars=0&cloud=FEW200&vis=40000&trees=0&pylons=0&buildings=0&roads=0&parked=0&air=0&skyline=0&sound=0` });
for (let i = 0; i < 180 && !(await evaluate('!!window.__fly').catch(() => false)); i += 1) await sleep(1);
note('page loaded');
const read = async () => JSON.parse(await evaluate('JSON.stringify(window.__fly.tower.apron)'));
let now = null;
for (let i = 0; i < 200 && !(now?.standby && now.boxes[0] > 0); i += 1) { await sleep(1); now = await read(); }
note(JSON.stringify(now));
check('the field has stands with vehicles', JSON.stringify(now), now?.near > 0 && now.boxes[0] > 100);

// Which way the parked aeroplanes point, as Cesium has them, against which way
// they should; and that they are there, before their picture is taken.
const probe = `(() => {
  const { viewer, tower } = window.__fly; const { scene } = viewer; const rad = Math.PI / 180;
  const models = []; const walk = (c, d) => { for (let i = 0; i < c.length; i += 1) { const p = c.get(i); if (!p) continue; if (p.modelMatrix && 'ready' in p && 'minimumPixelSize' in p) models.push(p); else if (typeof p.get === 'function' && p.length && d < 4) walk(p, d + 1); } };
  walk(scene.primitives, 0);
  const Carto = viewer.camera.positionCartographic.constructor; const E = scene.globe.ellipsoid;
  const out = [];
  for (const s of tower.sim.standby) {
    const at = E.cartographicToCartesian(new Carto(s.c.lon * rad, s.c.lat * rad, s.origin.h));
    const m = models.find((p) => p.ready && Math.hypot(p.modelMatrix[12] - at.x, p.modelMatrix[13] - at.y, p.modelMatrix[14] - at.z) < 8);
    if (!m) continue;
    const M = m.modelMatrix; const A = m.sceneGraph?._axisCorrectionMatrix ?? m._sceneGraph?._axisCorrectionMatrix;
    if (!A) return JSON.stringify({ noAxis: true, keys: Object.keys(m._sceneGraph ?? m.sceneGraph ?? {}).filter((k) => /xis/.test(k)) });
    // the model's -Z, through the axis correction and the model matrix
    const v = [-A[8], -A[9], -A[10]]; const w = [0, 1, 2].map((r) => M[r] * v[0] + M[4 + r] * v[1] + M[8 + r] * v[2]);
    const [sa, ca, so, co] = [Math.sin(s.c.lat * rad), Math.cos(s.c.lat * rad), Math.sin(s.c.lon * rad), Math.cos(s.c.lon * rad)];
    const e = -so * w[0] + co * w[1]; const n = -sa * co * w[0] - sa * so * w[1] + ca * w[2];
    const drawn = Math.atan2(e, n) / rad;
    out.push(Math.round((((drawn - s.c.heading) % 360) + 540) % 360 - 180));
  }
  return JSON.stringify({ models: models.length, noseMinusHeading: out });
})()`;
let noses = [];
for (let i = 0; i < 12 && noses.length < 6; i += 1) { await sleep(8); noses = JSON.parse(await evaluate(probe)).noseMinusHeading ?? []; }
check('the aeroplanes point the way they stand', `${noses.length} looked at, ${Math.max(...noses.map(Math.abs))} degrees off at most`, noses.length >= 6 && noses.every((a) => Math.abs(a) <= 1));

// The eye behind the wing of a parked airliner, on the side of the taxilane: by
// the nose it can be inside the terminal. And the same picture without the vehicles.
const see = (n, right, ahead, up) => `(async () => {
  const { viewer, tower } = window.__fly;
  const { scene, camera } = viewer;
  const sets = tower.sim.standby.filter((s) => s.set.length > 6);
  const o = sets[${n} % sets.length].origin;
  const rad = Math.PI / 180;
  const Carto = camera.positionCartographic.constructor;
  const h = o.course * rad;
  const at = (r, a, z) => scene.globe.ellipsoid.cartographicToCartesian(new Carto(
    (o.lon + (Math.sin(h) * a + Math.cos(h) * r) / (111320 * Math.cos(o.lat * rad))) * rad, (o.lat + (Math.cos(h) * a - Math.sin(h) * r) / 111320) * rad, o.h + z));
  const look = Math.atan2(-(${right}), -(${ahead})) + h;
  const down = -Math.atan2(${up} - 2, Math.hypot(${right}, ${ahead}));
  const off = scene.preRender.addEventListener(() => camera.setView({ destination: at(${right}, ${ahead}, ${up}), orientation: { heading: look, pitch: down, roll: 0 } }));
  // By the clock and not by the frame: in software a frame can take seconds.
  const from = performance.now();
  let frames = 0;
  const count = scene.postRender.addEventListener(() => { frames += 1; });
  while (performance.now() - from < 25000) { await new Promise((r) => setTimeout(r, 250)); if (frames > 5 && scene.globe.tilesLoaded) break; }
  count();
  const waited = Math.round(performance.now() - from);
  const boxes = [...Array(scene.primitives.length).keys()].map((i) => scene.primitives.get(i)).filter((p) => 'room' in p && 'light' in p && 'dirty' in p);
  const gl = scene.context._gl;
  const shoot = () => { scene.render(); const px = new Uint8Array(scene.canvas.width * scene.canvas.height * 4); gl.readPixels(0, 0, scene.canvas.width, scene.canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, px); return px; };
  scene.render();
  const url = scene.canvas.toDataURL('image/png');
  const withThem = shoot();
  for (const b of boxes) b.show = false;
  const without = shoot();
  for (const b of boxes) b.show = true;
  off();
  let n = 0;
  for (let i = 0; i < withThem.length; i += 4) if (Math.abs(withThem[i] - without[i]) + Math.abs(withThem[i + 1] - without[i + 1]) + Math.abs(withThem[i + 2] - without[i + 2]) > 36) n += 1;
  return JSON.stringify({ share: n / (withThem.length / 4), primitives: boxes.length, frames, waited, url });
})()`;
for (const [name, ...eye] of [['side', 0, 26, -30, 12], ['above', 1, 14, -26, 34]]) {
  const shot = JSON.parse(await evaluate(see(...eye)));
  note(`${name}: ${shot.frames} frames in ${shot.waited} ms`);
  if (SHOTS) writeFileSync(resolve(SHOTS, `apron-${name}.png`), Buffer.from(shot.url.split(',')[1], 'base64'));
  check(`${name}: the vehicles are in the picture`, `${(shot.share * 100).toFixed(1)} % of it, ${shot.primitives} draw calls`, shot.primitives === 2 && shot.share > 0.004);
}
check('no errors in the page', problems.slice(0, 3).join(' | ') || 'none', !problems.length);
stop();
console.log(fails.length ? `${fails.length} fout` : 'Alles goed.');
process.exit(fails.length ? 1 : 0);
