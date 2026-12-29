#!/usr/bin/env node
// The condensation trails, in the page.
//
//   npm run build && npm run test:contrails:sky [-- --shots <map>]
//
// scripts/test-contrails.mjs checks in Node when there is one and where. This
// is the part it cannot reach: that the sky's shader still compiles with them
// in it, that main.js hands it the ones behind the real traffic with the
// Traffic button off, and that one is drawn where it is: light against the
// sky, behind a mountain and behind a cloud deck, in front of the deck below.
import { mkdirSync, writeFileSync } from 'node:fs';
import { startChrome } from './lib/chrome.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

const SHOTS = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const PORT = 4498;
const CDP = 9848;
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
// Noon over the Alps, where the airways cross; no wind, so the standard
// atmosphere and trails whatever the weather is today.
await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/fly.html?start=LFLB&time=12:00&wind=0&coach=0&cloud=FEW200&vis=60000` });
for (let i = 0; i < 180 && !(await evaluate('!!window.__fly')); i += 1) await sleep(1);
if (!(await evaluate('!!window.__fly'))) { console.error('niet geladen'); process.exit(1); }
note('page loaded');

let real = null;
for (const until = Date.now() + WATCH * 1000; Date.now() < until && !(real?.trails && real.on);) {
  await sleep(2);
  real = JSON.parse(await evaluate(`JSON.stringify((() => {
    const { traffic, sky } = window.__fly;
    return {
      on: !!sky.air?.state.on, drawn: sky.air?.state.trails, trails: traffic.trails.length, enabled: traffic.enabled,
      list: traffic.list.length, up: traffic.drawn.length,
      whole: traffic.trails.every((t) => [t.head.lat, t.head.lon, t.head.alt, t.tail.lat, t.tail.lon, t.tail.alt, t.life, t.phase, t.weight].every(Number.isFinite)),
    };
  })())`));
}
note('the sky has its trails');
check('the sky is drawn by the shader the trails are in', real.on, real.on);
check('with the traffic off there are trails, and nobody on the map', `${real.trails} trails, ${real.up} aeroplanes, traffic ${real.enabled ? 'on' : 'off'}, ${real.list} on the map`,
  !real.enabled && real.trails > 0 && real.trails <= 16 && real.list === 0 && real.up > 0);
check('every one has two ends', real.whole, real.whole);

// One made by hand, straight across the middle of the picture, drawn and not
// drawn inside one turn of the page, and the two pictures compared.
const compare = (o) => `(() => {
  const { viewer, sky } = window.__fly; const { scene, camera } = viewer; const { air } = sky;
  const V = camera.positionWC.constructor;
  const lonLat = (p) => { const c = scene.globe.ellipsoid.cartesianToCartographic(p); return { lat: c.latitude * 57.29577951, lon: c.longitude * 57.29577951, alt: c.height }; };
  const o = ${JSON.stringify(o)};
  const at = lonLat(camera.positionWC);
  camera.setView({ destination: V.fromDegrees(at.lon, at.lat, o.alt), orientation: { heading: 0.6, pitch: o.pitch / 57.29577951, roll: 0 } });
  air.update({ layers: o.deck ? [{ band: 'low', cover: 'OVC', height: 1800 }] : [], sunDeg: 40, night: 0, surfaceM: null, murkM: 0, groundM: 230, damp: 0.2, under: 0, wind: null });
  const point = (side) => { const p = new V(); for (const k of ['x', 'y', 'z']) p[k] = camera.positionWC[k] + camera.directionWC[k] * o.away + camera.rightWC[k] * side * o.away; return lonLat(p); };
  const trail = { head: { ...point(-0.3), age: 1 }, tail: { ...point(0.9), age: 90 }, life: 420, phase: 0, weight: 1 };
  const picture = (list) => {
    air.trails(list);
    scene.render();
    const c = document.createElement('canvas'); c.width = scene.canvas.width; c.height = scene.canvas.height;
    const g = c.getContext('2d'); g.drawImage(scene.canvas, 0, 0);
    return { c, d: g.getImageData(0, 0, c.width, c.height).data, w: c.width, h: c.height };
  };
  picture([]);
  const without = picture([]); const { w, h } = without;
  const withIt = picture([trail]);
  // "band" is the mean change along the line itself, where a tile that
  // sharpened between the two pictures averages out.
  let sum = 0; let n = 0;
  let most = 0; let row = 0; let lit = 0; let left = w; let elsewhere = 0;
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
    const i = (y * w + x) * 4;
    const by = withIt.d[i] + withIt.d[i + 1] + withIt.d[i + 2] - without.d[i] - without.d[i + 1] - without.d[i + 2];
    if (Math.abs(y / h - 0.5) < 0.004 && x > w * 0.35 && x < w * 0.7) { sum += by; n += 1; }
    if (by > most) { most = by; row = y / h; }
    if (by > 30) { lit += 1; left = Math.min(left, x); if (Math.abs(y / h - 0.5) > 0.12) elsewhere += 1; }
  }
  return JSON.stringify({ band: sum / n, most, row, lit, left: left / w, elsewhere, url: ${Boolean(SHOTS)} ? withIt.c.toDataURL('image/png') : null });
})()`;
const look = async (name, o) => {
  const got = JSON.parse(await evaluate(compare(o)));
  if (SHOTS) writeFileSync(`${SHOTS}/${name}.png`, Buffer.from(got.url.split(',')[1], 'base64'));
  note(`${name}: ${got.band.toFixed(2)} along the line, ${got.most} brighter at most, ${got.lit} pixels`);
  return got;
};
const open = await look('sky', { alt: 1500, pitch: 25, away: 22000 });
check('a trail is a light line across the sky, where it is', `${open.most} brighter at ${(open.row * 100).toFixed(0)} % down, from ${(open.left * 100).toFixed(0)} % across, ${open.elsewhere} px elsewhere`,
  open.most > 60 && Math.abs(open.row - 0.5) < 0.06 && open.left > 0.08 && open.left < 0.4 && open.elsewhere === 0 && open.lit > 200);
const under = await look('under-deck', { alt: 1500, pitch: 25, away: 22000, deck: true });
check('behind a closed deck there is none', `${under.band.toFixed(2)} along the line`, Math.abs(under.band) < 0.5);
const above = await look('above-deck', { alt: 11500, pitch: -12, away: 6000, deck: true });
// White on white: against a deck in the sun it is a little darker.
check('and looking down on one above the deck it is there', `${above.band.toFixed(2)} along the line`, Math.abs(above.band) > 2);
const hill = await look('behind-ground', { alt: 1500, pitch: -12, away: 60000 });
check('under the ground there is none', `${hill.band.toFixed(2)} along the line`, Math.abs(hill.band) < 0.5);

if (SHOTS) {
  // The real ones: straight up from the field, and towards the nearest.
  const url = await evaluate(`(() => {
    const { viewer, sky, traffic } = window.__fly; const { scene, camera } = viewer;
    const V = camera.positionWC.constructor;
    const c = scene.globe.ellipsoid.cartesianToCartographic(camera.positionWC);
    const t = traffic.trails[0].head; const lat = c.latitude * 57.29577951; const lon = c.longitude * 57.29577951;
    const n = (t.lat - lat) * 111; const e = (t.lon - lon) * 111 * Math.cos(c.latitude);
    camera.setView({ destination: V.fromDegrees(lon, lat, 600), orientation: { heading: Math.atan2(e, n), pitch: Math.min(1.2, Math.atan2(10, Math.hypot(e, n))), roll: 0 } });
    sky.air.trails(traffic.trails); scene.render(); scene.render();
    return scene.canvas.toDataURL('image/png');
  })()`);
  writeFileSync(`${SHOTS}/real.png`, Buffer.from(url.split(',')[1], 'base64'));
}
check('nothing was thrown', problems.length ? problems[0].slice(0, 200) : 'no exceptions', problems.length === 0);

stop();
if (fails.length) { console.error(`\n${fails.length} mislukt: ${fails.join('; ')}`); process.exit(1); }
console.log('\nDe strepen staan aan de hemel.');
process.exit(0);
