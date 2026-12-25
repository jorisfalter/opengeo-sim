#!/usr/bin/env node
// The last two minutes of a landing, photographed the same way every time.
//
//   npm run build
//   /opt/.../gpu node scripts/final-shots.mjs <outdir> EHAM LFLB KJAC ... [--times day,dusk,night]
//
// For each field it loads the simulator on the runway the wind picks, reads
// where the aeroplane was lined up, and then puts the eye on the extended
// centreline at 5 nm, 2 nm and 0.5 nm on a three-degree path, and on the
// runway itself 300 m past the threshold. The aeroplane is moved there too
// (and paused), because everything that streams — buildings, pavement,
// lamps — streams around the aeroplane and not around the camera.
//
// The times are worked out per field from the sun, not from the browser's
// clock (which `?time=14:00` would be): day is two hours after local solar
// noon, dusk is the sun 4° under the horizon, night 15° under it.
//
// Before-and-after pictures come from running this twice on two builds; the
// views are computed from the field and the date only, so they are the same
// place to the metre as long as the wind picks the same runway. `--wind 0`
// makes that certain.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, writeFileSync } from 'node:fs';
import { startChrome } from './lib/chrome.mjs';
import { sunPosition } from '../src/fly/sun.js';
import { readFileSync } from 'node:fs';

const index = JSON.parse(readFileSync(new URL('../public/airports/index.json', import.meta.url)));

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i < 0 ? fallback : args.splice(i, 2)[1];
};
const times = flag('times', 'day,dusk,night').split(',');
const date = flag('date', '2026-09-30');
const wind = flag('wind', '1');
const settleS = Number(flag('tiles', 45));
const extra = flag('extra', '');
// `--from lflb` boots at another place and then jumps to the field, the way
// the menu and randomlander do; the field's first runway is then the one
// flown, from its low-numbered end.
const from = flag('from', null);
const end = flag('end', 'low'); // with --from: which end of that runway to land on
const runwayAt = Number(flag('runway', 0)); // and which of the field's runways
const [out, ...fields] = args;
if (!out || !fields.length) {
  console.error('final-shots.mjs <outdir> ICAO [ICAO ...] [--times day,dusk,night]');
  process.exit(1);
}
mkdirSync(out, { recursive: true });

const PORT = 4487;
const CDP = 9837;
const origin = `http://127.0.0.1:${PORT}`;
const http = spawn('python3', ['-m', 'http.server', String(PORT), '--directory', process.env.DIST ?? 'dist'], { stdio: 'ignore' });
const chrome = startChrome([
  '--headless=new', `--remote-debugging-port=${CDP}`, '--no-sandbox', '--disable-gpu',
  '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--use-gl=angle',
  '--window-size=1280,800', 'about:blank',
], { stdio: 'ignore' });
const stop = () => { http.kill(); chrome.kill(); };
const bail = (error) => { console.error(String(error?.stack ?? error)); stop(); process.exit(1); };
process.on('unhandledRejection', bail);
process.on('uncaughtException', bail);
process.on('exit', stop);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** UTC instant on `date` when the sun at (lat, lon) is at `elevation`, after noon. */
function sunTime(lat, lon, which) {
  const noon = Date.parse(`${date}T12:00:00Z`) - (lon / 15) * 3600000;
  if (which === 'day') return new Date(noon + 2 * 3600000).toISOString();
  const want = which === 'dusk' ? -4 : -15;
  for (let t = noon; t < noon + 14 * 3600000; t += 60000) {
    if (sunPosition(t, lat, lon).elevationDeg <= want) return new Date(t).toISOString();
  }
  return new Date(noon + 10 * 3600000).toISOString();
}

let targets = null;
for (let i = 0; i < 120 && !targets; i += 1) {
  try { targets = await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json(); } catch { await sleep(500); }
}
const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
await once(ws, 'open');
const seen = new Set();
ws.addEventListener('message', (event) => {
  const msg = JSON.parse(event.data);
  if (msg.id) { pending.get(msg.id)?.(msg); pending.delete(msg.id); return; }
  const text = msg.method === 'Runtime.exceptionThrown'
    ? msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text
    : msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error'
      ? msg.params.args.map((a) => a.value ?? a.description).join(' ') : null;
  if (text && !seen.has(text)) { seen.add(text); console.log(`  [page] ${text.slice(0, 300)}`); }
});
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const n = ++id;
  const timer = setTimeout(() => reject(new Error(`${method} gave no answer`)), 240000);
  pending.set(n, (msg) => { clearTimeout(timer); resolve(msg); });
  ws.send(JSON.stringify({ id: n, method, params }));
});
const ev = async (expression) => {
  const { result } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (result?.exceptionDetails) console.log('  [error]', result.exceptionDetails.exception?.description?.slice(0, 300));
  return result?.result?.value;
};
await send('Runtime.enable');
await send('Page.enable');

const NM = 1852;
const VIEWS = [
  { name: '5nm', back: 5 * NM, pitch: -3 },
  { name: '2nm', back: 2 * NM, pitch: -3 },
  { name: '0.5nm', back: 0.5 * NM, pitch: -3 },
  { name: 'runway', back: -300, pitch: -1.5 },
];

for (const icao of fields) {
  for (const when of times) {
    const row = index.airports.find((a) => a[0] === icao.toUpperCase());
    if (!row) { console.log(`${icao}: not in the index`); continue; }
    const when0 = sunTime(row[2], row[3], when);
    // Twice if need be: a cold first page can take longer than the wait.
    for (let attempt = 0; attempt < 2; attempt += 1) {
      await send('Page.navigate', { url: `${origin}/fly.html?start=${from ?? icao}&time=${when0}&tower=0&sw=0&wind=${wind}${extra}` });
      await sleep(1500);
      for (let i = 0; i < 150 && !(await ev('!!window.__fly?.aircraft')); i += 1) await sleep(1000);
      if (await ev('!!window.__fly?.aircraft')) break;
    }
    const rw = row[6][runwayAt] ?? row[6][0];
    const [leLat, leLon, heLat, heLon] = end === 'high' ? [rw[2], rw[3], rw[0], rw[1]] : rw;
    const found = from
      ? await ev(`(async () => {
          const p = [Cesium.Cartographic.fromDegrees(${leLon}, ${leLat})];
          await Cesium.sampleTerrainMostDetailed(window.__fly.viewer.terrainProvider, p);
          const east = (${heLon} - ${leLon}) * Math.cos(${leLat} * Math.PI / 180);
          const hdg = (Math.atan2(east, ${heLat} - ${leLat}) * 180 / Math.PI + 360) % 360;
          return { lat: ${leLat}, lon: ${leLon}, hdg, ground: p[0].height, datum: window.__fly.datum };
        })()`)
      : await ev(`(() => { const a = window.__fly.aircraft; return { lat: a.lat, lon: a.lon, hdg: ((a.heading * 180 / Math.PI) % 360 + 360) % 360, ground: window.__fly.groundHeight(a.lat, a.lon), datum: window.__fly.datum }; })()`);
    if (!found) { console.log(`${icao} ${when}: did not load`); continue; }
    await ev(`(() => {
      const css = document.createElement('style');
      css.textContent = '#hud, #minimap, [class*=minimap], .fly-map, .fly-credits, #loading, .cesium-widget-errorPanel, [class*=notice], [class*=panel] { visibility: hidden !important }'
        + '#hud * { visibility: hidden !important }';
      document.head.append(css);
      window.__fly.pause(true);
    })()`);
    const { lat, lon, hdg, ground, datum } = found;
    console.log(`${icao} ${when} ${when0}: ${lat.toFixed(5)}, ${lon.toFixed(5)} hdg ${hdg.toFixed(1)} ground ${ground.toFixed(1)} m`);
    for (const view of VIEWS) {
      const r = Math.PI / 180;
      const dLat = (-Math.cos(hdg * r) * view.back) / 111320;
      const dLon = (-Math.sin(hdg * r) * view.back) / (111320 * Math.cos(lat * r));
      const vLat = lat + dLat;
      const vLon = lon + dLon;
      const eye = view.back > 0 ? ground + 15 + view.back * Math.tan(3 * r) : ground + 3.2;
      await ev(`(async () => {
        const f = window.__fly;
        f.pause(false);
        await f.goTo({ id: 'shot', name: 'shot', lat: ${vLat}, lon: ${vLon}, msl: ${eye - datum}, heading: ${hdg}, speed: 140, throttle: 0.3 });
        f.pause(true);
        // Paused, the flight loop does not move the streams along, and they
        // stream around the aeroplane: drive them from here instead.
        clearInterval(window.__drive);
        window.__drive = setInterval(() => {
          const night = f.sky?.state?.night ?? 0;
          f.scenery?.update(${vLat}, ${vLon}, night);
          f.buildings?.update(${vLat}, ${vLon}, night, ${Math.max(3, eye - ground)});
        }, 100);
      })()`);
      // The ground under a runway view has to be what the terrain says, not
      // the threshold's height, or a sloping runway buries the eye.
      const here = view.back > 0 ? eye : (await ev(`window.__fly.groundHeight(${vLat}, ${vLon})`)) + 3.2;
      await ev(`(() => {
        const { viewer } = window.__fly; const cam = viewer.camera; const r = Math.PI / 180;
        const la = ${vLat} * r, lo = ${vLon} * r, a = 6378137, e2 = 0.00669437999014;
        const N = a / Math.sqrt(1 - e2 * Math.sin(la) ** 2);
        const P = [(N + ${here}) * Math.cos(la) * Math.cos(lo), (N + ${here}) * Math.cos(la) * Math.sin(lo), (N * (1 - e2) + ${here}) * Math.sin(la)];
        const E = [-Math.sin(lo), Math.cos(lo), 0];
        const No = [-Math.sin(la) * Math.cos(lo), -Math.sin(la) * Math.sin(lo), Math.cos(la)];
        const Up = [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)];
        const mix = (e, n, u) => E.map((_, i) => e * E[i] + n * No[i] + u * Up[i]);
        const h = ${hdg} * r, p = ${view.pitch} * r;
        const D = mix(Math.sin(h) * Math.cos(p), Math.cos(h) * Math.cos(p), Math.sin(p));
        const U = mix(-Math.sin(h) * Math.sin(p), -Math.cos(h) * Math.sin(p), Math.cos(p));
        const X = [D[1] * U[2] - D[2] * U[1], D[2] * U[0] - D[0] * U[2], D[0] * U[1] - D[1] * U[0]];
        const put = (v, w) => { [v.x, v.y, v.z] = w; };
        const pin = () => { put(cam.position, P); put(cam.direction, D); put(cam.up, U); put(cam.right, X); };
        if (window.__pin) viewer.scene.preRender.removeEventListener(window.__pin);
        window.__pin = pin; cam.setView = pin; viewer.scene.preRender.addEventListener(pin); pin();
        window.__frames = 0;
        if (!window.__count) { window.__count = true; viewer.scene.postRender.addEventListener(() => { window.__frames += 1; }); }
      })()`);
      const until = Date.now() + settleS * 1000;
      let steady = 0;
      await sleep(3000);
      while (Date.now() < until && steady < 3) {
        await sleep(1000);
        steady = (await ev(`(() => {
          const f = window.__fly;
          const b = f.buildings?.state?.() ?? { loading: 0 };
          return window.__frames > 4 && f.viewer.scene.globe.tilesLoaded && !b.loading;
        })()`)) ? steady + 1 : 0;
      }
      await sleep(1500);
      const { result } = await send('Page.captureScreenshot', { format: 'jpeg', quality: 88 });
      const file = `${out}/${icao.toLowerCase()}${from ? `-via-${from}` : ''}-${when}-${view.name}.jpg`;
      writeFileSync(file, Buffer.from(result.data, 'base64'));
      const b = await ev('JSON.stringify(window.__fly.buildings?.state?.() ?? null)');
      console.log(`  ${view.name}: ${steady >= 3 ? 'settled' : 'still loading'}, eye ${here.toFixed(0)} m, buildings ${b}`);
    }
  }
}
stop();
process.exit(0);
