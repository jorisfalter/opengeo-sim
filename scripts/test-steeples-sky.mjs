#!/usr/bin/env node
// The church towers and minarets, in the page.
//
//   npm run build && npm run test:steeples:sky [-- <map for the pictures> [LSZB|OAKB]]
//
// scripts/test-steeples.mjs checks in Node where they stand and what shape
// they have. This is the part it cannot reach: that skyline.js raises them,
// that the shader compiles and that one is in the picture, on its church.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { startChrome } from './lib/chrome.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createSkylineLoader, skylinePlan } from '../src/fly/skylinetiles.js';

const PORT = 4583;
const CDP = 9903;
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

// The camera put somewhere, the picture taken with and without them, all in
// one turn of the page so that the frame loop cannot come in between.
const see = (lat, lon, up, hdg, pitch) => `(async () => {
  const { viewer } = window.__fly;
  const { scene, camera } = viewer;
  const Carto = camera.positionCartographic.constructor;
  const rad = Math.PI / 180;
  const at = new Carto(${lon} * rad, ${lat} * rad);
  const pin = () => {
    at.height = (scene.globe.getHeight(at) ?? 45) + ${up};
    camera.setView({ destination: scene.globe.ellipsoid.cartographicToCartesian(at), orientation: { heading: ${hdg} * rad, pitch: ${pitch} * rad, roll: 0 } });
  };
  const off = scene.preRender.addEventListener(pin);
  for (let i = 0; i < 24; i += 1) {
    await new Promise((r) => setTimeout(r, 250));
    if (i > 8 && scene.globe.tilesLoaded) break;
  }
  const mine = [...Array(scene.primitives.length).keys()].map((i) => scene.primitives.get(i)).filter((p) => p.show && p.appearance?.vertexShaderSource?.includes('in vec3 colour;'));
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
  // Two frames with nothing changed: what water and cloud do by themselves.
  const before = shoot();
  const first = shoot();
  for (const p of mine) p.show = false;
  const bare = shoot();
  for (const p of mine) p.show = true;
  // Where it is in the picture: the rows it covers, from the top down.
  let [top, bottom, pale] = [h, -1, 0];
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
    const i = ((h - 1 - y) * w + x) * 4;
    if (Math.abs(first[i] - bare[i]) + Math.abs(first[i + 1] - bare[i + 1]) + Math.abs(first[i + 2] - bare[i + 2]) <= 36) continue;
    top = Math.min(top, y); bottom = Math.max(bottom, y);
    if (first[i] + first[i + 1] + first[i + 2] > 330) pale += 1;
  }
  // And in the dark it is dark.
  const light = mine[0]?.appearance.uniforms.u_light;
  const [day, night] = [light?.x, light?.y];
  if (light) { light.x = 0.1; light.y = 1; }
  const dusk = shoot();
  if (light) { light.x = day; light.y = night; }
  let dark = 0;
  let lit = 0;
  for (let i = 0; i < first.length; i += 4) {
    if (Math.abs(first[i] - bare[i]) + Math.abs(first[i + 1] - bare[i + 1]) + Math.abs(first[i + 2] - bare[i + 2]) <= 36) continue;
    lit += 1;
    if (dusk[i] + dusk[i + 1] + dusk[i + 2] < 0.5 * (first[i] + first[i + 1] + first[i + 2])) dark += 1;
  }
  off();
  return JSON.stringify({ primitives: mine.length, still: differ(before, first), drawn: differ(first, bare), top, bottom, h, pale, dark, lit, url });
})()`;
const look = async (name, ...args) => {
  const got = JSON.parse(await evaluate(see(...args)));
  if (SHOTS) writeFileSync(resolve(SHOTS, `${name}.png`), Buffer.from(got.url.split(',')[1], 'base64'));
  return got;
};
// Two fields: the villages round Bern and the mosques of Kabul. Each is
// looked at from 260 m to the south and 60 m up, and the picture taken once
// with and once without its towers.
const PLACES = [['LSZB', 8, 'church'], ['OAKB', 20, 'mosque']];
const loader = createSkylineLoader();
for (const [icao, atLeast, what] of PLACES.filter(([code]) => !process.argv[3] || process.argv[3] === code)) {
  const { airports } = JSON.parse(readFileSync(new URL('../public/airports/index.json', import.meta.url)));
  const [, , lat, lon] = airports.find((a) => a[0] === icao);
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/fly.html?start=${icao}&coach=0&traffic=0&time=12:00&cloud=FEW200&vis=40000&trees=0&roads=0&pylons=0&tanks=0&parked=0&cars=0&trains=0` });
  await sleep(2);
  for (let i = 0; i < 120 && !(await evaluate('!!window.__fly')); i += 1) await sleep(1);
  if (!(await evaluate('!!window.__fly'))) { console.error('niet geladen'); process.exit(1); }
  note(`${icao} loaded`);
  const state = async () => JSON.parse(await evaluate('JSON.stringify(window.__fly.skyline.state())'));
  let now = await state();
  for (let i = 0; i < 150 && !(now.steeples >= atLeast); i += 1) { await sleep(1); now = await state(); }
  console.log('     ', JSON.stringify(now));
  check(`${icao}: they stand`, now.steeples, now.steeples >= atLeast && now.failed === 0);
  // The nearest of some size, as the page reads it.
  const near = (await Promise.all(skylinePlan(lat, lon, { reach: 4000, maxTiles: 16 })
    .map((t) => loader.load({ z: t.z, x: t.x, y: t.y, cap: 300 })))).flatMap((f) => f.steeples)
    .filter((s) => s.area > 250 && !s.parted)
    .sort((a, b) => Math.hypot(a.lat - lat, (a.lon - lon) * 0.75) - Math.hypot(b.lat - lat, (b.lon - lon) * 0.75))[0];
  const got = JSON.parse(await evaluate(see(near.lat - 260 / 111320, near.lon, 60, 0, -8)));
  if (SHOTS) writeFileSync(resolve(SHOTS, `${what}.png`), Buffer.from(got.url.split(',')[1], 'base64'));
  check(`${icao}: the ${what} at ${near.lat.toFixed(5)}, ${near.lon.toFixed(5)} is in the picture`, `${got.drawn} pixels, ${got.still} change by themselves`, got.drawn > 150 + 2 * got.still);
  check(`${icao}: and turns dark with the night`, `${got.dark} of ${got.lit}`, got.dark > got.lit * 0.6);
  await evaluate('window.__fly.skyline.toggle(false)');
  check(`${icao}: switched off, none are left`, (await state()).steeples, (await state()).steeples === 0);
}
check('nothing was thrown', problems.length ? problems[0].slice(0, 300) : 'no exceptions', problems.length === 0);

stop();
if (fails.length) { console.error(`\n${fails.length} mislukt: ${fails.join('; ')}`); process.exit(1); }
console.log('\nDe torens staan er.');
process.exit(0);
