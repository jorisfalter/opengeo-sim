#!/usr/bin/env node
// The pylons, wind turbines and masts, in the page.
//
//   npm run build && npm run test:pylons:sky [-- <map for the pictures>]
//
// scripts/test-pylons.mjs checks in Node where they stand and what shape they
// have. This is the part it cannot reach: that main.js raises them, that the
// shader compiles, that they are in the picture and that the rotors turn.
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { startChrome } from './lib/chrome.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

const PORT = 4531;
const CDP = 9881;
const SHOTS = process.argv[2];
const started = Date.now();
const note = (text) => console.log(`      ${Math.round((Date.now() - started) / 1000)} s: ${text}`);
const http = spawn('python3', ['-m', 'http.server', String(PORT), '--directory', 'dist'], { stdio: 'ignore' });
const chrome = startChrome([
  '--headless=new', `--remote-debugging-port=${CDP}`, '--no-sandbox', '--disable-gpu',
  '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--use-gl=angle',
  '--window-size=800,520', 'about:blank',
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

// Lindtorp in Denmark: high-voltage lines, and wind farms on every side.
await send('Runtime.enable');
await send('Page.enable');
await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/fly.html?start=EKHO&coach=0&traffic=0&time=12:00&cloud=FEW200&vis=40000&trees=0&buildings=0&roads=0` });
for (let i = 0; i < 180 && !(await evaluate('!!window.__fly')); i += 1) await sleep(1);
if (!(await evaluate('!!window.__fly'))) { console.error('niet geladen'); process.exit(1); }
note('page loaded');
const state = async () => JSON.parse(await evaluate('JSON.stringify(window.__fly.pylons.state())'));
let now = await state();
for (let i = 0; i < 120 && !(now.built === now.cells && now.cells); i += 1) { await sleep(1); now = await state(); }
note('cells built');
console.log('     ', JSON.stringify(now));
check('pylons, wires and turbines stand', `${now.pylons}, ${now.spans}, ${now.turbines}`, now.pylons > 25 && now.spans > 20 && now.turbines > 30);

// The camera put somewhere, the picture taken with and without them, all in
// one turn of the page so that the frame loop cannot come in between.
const see = (lat, lon, up, hdg, pitch, seconds = null) => `(async () => {
  const { viewer, pylons } = window.__fly;
  const { scene, camera } = viewer;
  const C = camera.positionWC.constructor;
  const Carto = camera.positionCartographic.constructor;
  const rad = Math.PI / 180;
  const at = new Carto(${lon} * rad, ${lat} * rad);
  const pin = () => {
    at.height = (scene.globe.getHeight(at) ?? 60) + ${up};
    camera.setView({ destination: scene.globe.ellipsoid.cartographicToCartesian(at), orientation: { heading: ${hdg} * rad, pitch: ${pitch} * rad, roll: 0 } });
  };
  const off = scene.preRender.addEventListener(pin);
  for (let i = 0; i < 24; i += 1) {
    await new Promise((r) => setTimeout(r, 250));
    if (i > 8 && scene.globe.tilesLoaded) break;
  }
  const mine = [...Array(scene.primitives.length).keys()].map((i) => scene.primitives.get(i)).filter((p) => p.appearance?.vertexShaderSource?.includes('u_wind'));
  const gl = scene.context._gl;
  const [w, h] = [scene.canvas.width, scene.canvas.height];
  const shoot = () => {
    scene.render();
    const px = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return px;
  };
  const differ = (a, b) => { let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 36) n += 1; return n; };
  scene.render();
  const url = scene.canvas.toDataURL('image/png');
  // Two frames with nothing changed: what cars, water and cloud do by themselves.
  const before = shoot();
  const first = shoot();
  const wind = mine[0]?.appearance.uniforms.u_wind;
  const was = wind?.w;
  if (wind) wind.w += 1;
  const later = shoot();
  if (wind) wind.w = was;
  for (const p of mine) p.show = false;
  const bare = shoot();
  for (const p of mine) p.show = true;
  // The lamps: red where there was none, once the hour says so.
  const light = mine[0]?.appearance.uniforms.u_light;
  const day = light?.y;
  if (light) light.y = 1;
  const dusk = shoot();
  if (light) light.y = day;
  let red = 0;
  for (let i = 0; i < first.length; i += 4) if (dusk[i] - first[i] > 40 && dusk[i] > 1.8 * dusk[i + 1]) red += 1;
  off();
  return JSON.stringify({ still: differ(before, first), drawn: differ(first, bare), turned: differ(first, later), red, url });
})()`;
const look = async (name, ...args) => {
  const got = JSON.parse(await evaluate(see(...args)));
  if (SHOTS) writeFileSync(resolve(SHOTS, `${name}.png`), Buffer.from(got.url.split(',')[1], 'base64'));
  return got;
};
const line = await look('line', 56.3495, 8.4560, 12, 330, 3);
const say = (got) => `${got.drawn} pixels, ${got.still} change by themselves`;
check('the line is in the picture', say(line), line.drawn > 400 + 2 * line.still);
const above = await look('above', 56.3470, 8.4700, 150, 300, -8);
check('and from above', say(above), above.drawn > 300 + 2 * above.still);
const farm = await look('farm', 56.3700, 8.4660, 40, 30, 4);
check('the wind farm is in the picture', say(farm), farm.drawn > 300 + 2 * farm.still);
check('and a second later its rotors have turned', `${farm.turned} pixels`, farm.turned > 60 + 2 * farm.still);
check('after dark there are red lamps on them', `${farm.red} pixels`, farm.red > 3);
await evaluate('window.__fly.pylons.toggle(false)');
now = await state();
check('switched off, none are left', now.cells, now.cells === 0);
check('nothing was thrown', problems.length ? problems[0].slice(0, 300) : 'no exceptions', problems.length === 0);

stop();
if (fails.length) { console.error(`\n${fails.length} mislukt: ${fails.join('; ')}`); process.exit(1); }
console.log('\nDe masten, de draden en de molens staan er.');
process.exit(0);
