#!/usr/bin/env node
// The steam over cooling towers, in the page.
//
//   npm run build && npm run test:plumes:sky [-- --shots <map>]
//
// scripts/test-plumes.mjs checks in Node which towers steam and how long the
// cloud is. This is the part it cannot reach: that the sky's shader still
// compiles with the plumes in it, that main.js finds the towers round Brussels
// and hands them over with the ground they stand on, and that one is drawn
// where it is: light against the sky, in front of the ground below it, and
// not through a hill.
import { mkdirSync, writeFileSync } from 'node:fs';
import { startChrome } from './lib/chrome.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

const SHOTS = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const PORT = 4631;
const CDP = 9899;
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

await send('Runtime.enable');
await send('Page.enable');
// Brussels at noon with every station running, whatever today's draw is, in
// still air of 2 °C with a dew point of 0, whatever today's weather is; and
// nothing falling, because a flake moves between two pictures.
await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/fly.html?start=EBBR&time=12:00&wind=0&coach=0&cloud=FEW200&vis=60000&plumes=2&temp=2&dew=0&snowfall=0&rain=0` });
for (let i = 0; i < 180 && !(await evaluate('!!window.__fly')); i += 1) await sleep(1);
if (!(await evaluate('!!window.__fly'))) { console.error('niet geladen'); process.exit(1); }
note('page loaded');

const read = async () => JSON.parse(await evaluate(`JSON.stringify((() => {
  const { plumes, sky } = window.__fly;
  return { on: !!sky.air?.state.on, drawn: sky.air?.state.plumes, ...plumes.state() };
})())`));
let real = null;
for (const until = Date.now() + WATCH * 1000; Date.now() < until && !(real?.on && real.plumes?.length === 4);) {
  await sleep(2);
  real = await read();
}
note('the towers have their ground');
check('the sky is drawn by the shader the plumes are in', real.on, real.on);
check('the file came, and four are in reach of Brussels', `${real.towers} towers, ${real.near} near`, real.towers > 1000 && real.near === 4);
check('the nearest is Vilvoorde, six kilometres off, and in still cold air its steam stands up', JSON.stringify(real.plumes[0]),
  Math.abs(real.plumes[0].km - 6) < 1.5 && real.plumes[0].riseM > 200 && real.plumes[0].riseM > real.plumes[0].lengthM && real.plumes[0].show === 1);
check('and the towers under them', `${real.stations} stations`, real.stations === 4);
check('what the layer made is what the shader has', `${real.pieces} pieces, ${real.drawn} drawn`, real.pieces >= 8 && real.pieces <= 20 && real.drawn === real.pieces);

// One made by hand across the middle of the picture, drawn and not drawn
// inside one turn of the page, and the two pictures compared.
const compare = (o) => `(() => {
  const { viewer, sky } = window.__fly; const { scene, camera } = viewer; const { air } = sky;
  const V = camera.positionWC.constructor;
  const lonLat = (p) => { const c = scene.globe.ellipsoid.cartesianToCartographic(p); return { lat: c.latitude * 57.29577951, lon: c.longitude * 57.29577951, alt: c.height }; };
  const o = ${JSON.stringify(o)};
  const at = lonLat(camera.positionWC);
  camera.setView({ destination: V.fromDegrees(at.lon, at.lat, o.alt), orientation: { heading: 0.6, pitch: o.pitch / 57.29577951, roll: 0 } });
  air.update({ layers: [], sunDeg: 40, night: 0, surfaceM: null, murkM: 0, groundM: 40, damp: 0.2, under: 0, wind: null });
  const point = (side) => { const p = new V(); for (const k of ['x', 'y', 'z']) p[k] = camera.positionWC[k] + camera.directionWC[k] * o.away + camera.rightWC[k] * side * o.away; return lonLat(p); };
  const piece = { from: { ...point(-0.12), r: o.away / 60, a: 1 }, to: { ...point(0.12), r: o.away / 30, a: 1 } };
  const picture = (list) => {
    air.plumes(list);
    scene.render();
    const c = document.createElement('canvas'); c.width = scene.canvas.width; c.height = scene.canvas.height;
    const g = c.getContext('2d'); g.drawImage(scene.canvas, 0, 0);
    return { c, d: g.getImageData(0, 0, c.width, c.height).data, w: c.width, h: c.height };
  };
  picture([]);
  const without = picture([]); const { w, h } = without;
  const withIt = picture([piece]);
  // "band" is the mean change along the middle of it; "elsewhere" counts what
  // changed far from it, where nothing may.
  let sum = 0; let n = 0; let changed = 0; let elsewhere = 0; let grey = 0;
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
    const i = (y * w + x) * 4;
    const by = withIt.d[i] + withIt.d[i + 1] + withIt.d[i + 2] - without.d[i] - without.d[i + 1] - without.d[i + 2];
    const inBand = Math.abs(y / h - 0.5) < 0.01 && Math.abs(x / w - 0.5) < 0.06;
    if (inBand) { sum += by; n += 1; grey += Math.max(withIt.d[i], withIt.d[i + 1], withIt.d[i + 2]) - Math.min(withIt.d[i], withIt.d[i + 1], withIt.d[i + 2]); }
    if (Math.abs(by) > 30) { changed += 1; if (Math.abs(y / h - 0.5) > 0.2 || Math.abs(x / w - 0.5) > 0.3) elsewhere += 1; }
  }
  return JSON.stringify({ band: sum / n, grey: grey / n, changed, elsewhere, url: ${Boolean(SHOTS)} ? withIt.c.toDataURL('image/png') : null });
})()`;
const look = async (name, o) => {
  const got = JSON.parse(await evaluate(compare(o)));
  if (SHOTS) writeFileSync(`${SHOTS}/${name}.png`, Buffer.from(got.url.split(',')[1], 'base64'));
  note(`${name}: ${got.band.toFixed(1)} along the middle, ${got.changed} pixels changed, ${got.elsewhere} elsewhere`);
  return got;
};
const open = await look('sky', { alt: 1500, pitch: 12, away: 9000 });
check('against the sky it is a white cloud, where it is', `${open.band.toFixed(1)} lighter, ${open.grey.toFixed(1)} between its colours, ${open.changed} px, ${open.elsewhere} elsewhere`,
  open.band > 60 && open.grey < 40 && open.changed > 1500 && open.elsewhere === 0);
const down = await look('over-ground', { alt: 3000, pitch: -20, away: 4000 });
check('looking down on one it is in front of the ground', `${down.band.toFixed(1)} lighter`, down.band > 60);
const hill = await look('behind-ground', { alt: 1500, pitch: -12, away: 60000 });
// A tile that sharpens between the two pictures is a few pixels; a plume is thousands.
check('under the ground there is none', `${hill.changed} pixels changed`, hill.changed < 50 && Math.abs(hill.band) < 1);

if (SHOTS) {
  // Close by, from the side, with the foot in the picture.
  for (const [name, km, up, pitch] of [['tower-near', 0.9, 120, 0], ['tower-above', 0.6, 420, -0.5], ['tower-far', 5, 200, 0]]) {
    const shot = await evaluate(`(async () => {
      const { viewer, plumes } = window.__fly; const { scene, camera } = viewer;
      const V = camera.positionWC.constructor;
      const t = plumes.state().plumes[0];
      const lat = t.lat - ${km} / 111.32;
      const pin = () => {
        const g = scene.globe.getHeight(scene.globe.ellipsoid.cartesianToCartographic(V.fromDegrees(t.lon, lat))) ?? 60;
        camera.setView({ destination: V.fromDegrees(t.lon, lat, g + ${up}), orientation: { heading: 0, pitch: ${pitch}, roll: 0 } });
      };
      const off = scene.preRender.addEventListener(pin);
      await new Promise((r) => setTimeout(r, 7000));
      scene.render();
      const url = scene.canvas.toDataURL('image/png');
      off();
      return url;
    })()`);
    writeFileSync(`${SHOTS}/${name}.png`, Buffer.from(shot.split(',')[1], 'base64'));
  }
  // The real one: from over the field towards Vilvoorde.
  const url = await evaluate(`(async () => {
    const { viewer, sky, plumes, aircraft } = window.__fly; const { scene, camera } = viewer;
    const V = camera.positionWC.constructor;
    const c = scene.globe.ellipsoid.cartesianToCartographic(camera.positionWC);
    const lat = c.latitude * 57.29577951; const lon = c.longitude * 57.29577951;
    const t = plumes.state().plumes[0];
    const n = (t.lat - lat) * 111; const e = (t.lon - lon) * 111 * Math.cos(c.latitude);
    await new Promise((r) => setTimeout(r, 6000));
    camera.setView({ destination: V.fromDegrees(lon, lat, 300), orientation: { heading: Math.atan2(e, n), pitch: 0.05, roll: 0 } });
    scene.render(); scene.render();
    return scene.canvas.toDataURL('image/png');
  })()`);
  writeFileSync(`${SHOTS}/real.png`, Buffer.from(url.split(',')[1], 'base64'));
}

// Switched off, the shader has none.
await evaluate('window.__fly.plumes.toggle(false)');
let off = null;
for (let i = 0; i < 20 && off !== 0; i += 1) { await sleep(0.5); off = (await read()).drawn; }
check('switched off there are none, and no towers', `${off} drawn`, off === 0 && (await read()).stations === 0);
check('nothing was thrown', problems.length ? problems[0].slice(0, 200) : 'no exceptions', problems.length === 0);

stop();
if (fails.length) { console.error(`\n${fails.length} mislukt: ${fails.join('; ')}`); process.exit(1); }
console.log('\nDe pluimen staan in beeld.');
process.exit(0);
