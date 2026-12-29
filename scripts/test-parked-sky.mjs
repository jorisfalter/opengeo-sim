#!/usr/bin/env node
// The car parks, in the page.
//
//   npm run build && npm run test:parked:sky [-- <directory for the pictures>]
//
// scripts/test-parked.mjs checks in Node where the cars stand. This is the
// part it cannot reach: that main.js lays them, that the shader compiles, that
// cars and asphalt are in the picture, and that a field under a sharp
// photograph gets none.
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { startChrome } from './lib/chrome.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

const PORT = 4537;
const CDP = 9887;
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
const QUIET = 'coach=0&traffic=0&cars=0&cloud=FEW200&vis=40000&trees=0&pylons=0&buildings=0&roads=0';
/** Opens a start and waits until its car parks are laid. */
async function open(query) {
  await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/fly.html?${query}&${QUIET}` });
  await sleep(1);
  for (let i = 0; i < 180 && !(await evaluate('!!window.__fly')); i += 1) await sleep(1);
  if (!(await evaluate('!!window.__fly'))) { console.error('niet geladen'); process.exit(1); }
  note('page loaded');
  const read = async () => JSON.parse(await evaluate('JSON.stringify(window.__fly.parked.state())'));
  let now = await read();
  for (let i = 0; i < 150 && !(now.cells && now.built === now.cells && (now.paved || !now.parks)); i += 1) { await sleep(1); now = await read(); }
  note(JSON.stringify(now));
  return now;
}

// The camera put somewhere, the picture taken with and without them, all in
// one turn of the page so that the frame loop cannot come in between.
const see = (lat, lon, up, hdg, pitch) => `(async () => {
  const { viewer, parked } = window.__fly;
  const { scene, camera } = viewer;
  const Carto = camera.positionCartographic.constructor;
  const rad = Math.PI / 180;
  const at = new Carto(${lon} * rad, ${lat} * rad);
  const off = scene.preRender.addEventListener(() => {
    at.height = (scene.globe.getHeight(at) ?? 60) + ${up};
    camera.setView({ destination: scene.globe.ellipsoid.cartographicToCartesian(at), orientation: { heading: ${hdg} * rad, pitch: ${pitch} * rad, roll: 0 } });
  });
  for (let i = 0; i < 16; i += 1) {
    await new Promise((r) => setTimeout(r, 250));
    if (i > 8 && scene.globe.tilesLoaded) break;
  }
  const all = [...Array(scene.primitives.length).keys()].map((i) => scene.primitives.get(i));
  const cars = all.filter((p) => p.shared?.vs);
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
  const before = shoot();
  const first = shoot();
  for (const p of cars) p.show = false;
  const empty = shoot();
  parked.toggle(false);
  const bare = shoot();
  const bareUrl = (scene.render(), scene.canvas.toDataURL('image/png'));
  parked.toggle(true);
  off();
  return JSON.stringify({ still: differ(before, first), cars: differ(first, empty), asphalt: differ(empty, bare), url, bareUrl });
})()`;
const look = async (name, ...args) => {
  const got = JSON.parse(await evaluate(see(...args)));
  if (SHOTS) for (const [end, url] of [['', got.url], ['-without', got.bareUrl]]) writeFileSync(resolve(SHOTS, `${name}${end}.png`), Buffer.from(url.split(',')[1], 'base64'));
  check(`${name}: cars in the picture`, `${got.cars} pixels, ${got.still} change by themselves`, got.cars > 800 + 2 * got.still);
  check(`${name}: asphalt under them`, `${got.asphalt} pixels`, got.asphalt > 800 + 2 * got.still);
};

// Gatwick: the long-stay car parks, and no open photograph of Britain.
const gatwick = await open('start=EGKK&time=12:00');
check('car parks laid, with cars', `${gatwick.parks}, ${gatwick.cars}`, gatwick.parks > 100 && gatwick.cars > 5000);
await look('low', 51.1505, -0.1575, 60, 0, -12);
// Two minutes more in software, so only when somebody wants the pictures.
if (SHOTS) await look('approach', 51.1400, -0.1650, 350, 20, -12);
// Chambéry: IGN's photograph has the cars in it.
const sharp = await open('start=lflb&time=12:00');
check('none where the photograph shows them', `${sharp.built} cells, ${sharp.parks} car parks`, sharp.built > 0 && sharp.parks === 0);
check('nothing was thrown', problems.length ? problems[0].slice(0, 300) : 'no exceptions', problems.length === 0);

stop();
if (fails.length) { console.error(`\n${fails.length} mislukt: ${fails.join('; ')}`); process.exit(1); }
console.log('\nDe parkeerterreinen staan vol.');
process.exit(0);
