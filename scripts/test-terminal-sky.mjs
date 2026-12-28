#!/usr/bin/env node
// Do aeroplanes land at the airport next door, in the real page?
//
//   npm run build && node scripts/test-terminal-sky.mjs [--shots /tmp/dir]
//
// scripts/test-terminal.mjs flies a day of it in node and counts. This is
// the part node cannot see: that the page hands terminal.js its fields and
// its wind, that the ground it stands them on is the ground Cesium draws,
// and what it looks like. Opened on the runway at Le Bourget with the other
// traffic on; Charles de Gaulle is eight kilometres away and until this
// nothing flew within twenty-five kilometres of it.
//
// Watched for four minutes at most: aeroplanes inside 26 km of Charles de
// Gaulle, one of them low on an approach or a climb-out, one of them on a
// runway, and that one standing on the terrain. With --shots the camera is
// put beside the first one found low and the first one found rolling.
import { startChrome } from './lib/chrome.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, writeFile } from 'node:fs/promises';

const PORT = 4567;
const CDP = 9873;
const WATCH = 240;
const CDG = { lat: 49.0097, lon: 2.5479, elevFt: 392 };
const shotsAt = process.argv.indexOf('--shots');
const shots = shotsAt > 0 ? process.argv[shotsAt + 1] : null;

const http = spawn('python3', ['-m', 'http.server', String(PORT), '--directory', 'dist'], { stdio: 'ignore' });
const chrome = startChrome([
    '--headless=new', `--remote-debugging-port=${CDP}`, '--no-sandbox', '--disable-gpu',
    '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--use-gl=angle',
    '--window-size=1280,800', 'about:blank',
  ],
  { stdio: 'ignore' },
);
const stop = () => { http.kill(); chrome.kill(); };
const bail = (error) => { console.error(String(error?.message ?? error)); stop(); process.exit(1); };
process.on('unhandledRejection', bail);
process.on('uncaughtException', bail);
process.on('exit', stop);

const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));
async function waitFor(url, tries = 120) {
  for (let i = 0; i < tries; i += 1) {
    try { return await (await fetch(url)).json(); } catch { await sleep(0.5); }
  }
  throw new Error(`niets op ${url}`);
}
const targets = await waitFor(`http://127.0.0.1:${CDP}/json/list`);
const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
await once(ws, 'open');
ws.addEventListener('message', (event) => {
  const msg = JSON.parse(event.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
});
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const n = ++id;
  const timer = setTimeout(() => reject(new Error(`${method}: geen antwoord`)), 120000);
  pending.set(n, (value) => { clearTimeout(timer); resolve(value); });
  ws.send(JSON.stringify({ id: n, method, params }));
});
const evaluate = async (expression) =>
  (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.result?.value;

// Everybody the page is drawing.
const census = 'JSON.stringify(window.__fly.traffic.list)';
// The ground at a point, from the finest terrain tile there is for it: what
// Cesium draws once you are near. (Asking the globe itself is no use from
// eight kilometres off: there the terrain is a few coarse triangles, whose
// flat faces cut tens of metres under the curve of the earth.)
const groundAt = (t) => `(async () => {
  const provider = window.__fly.viewer.terrainProvider;
  const at = { longitude: ${t.lon} * Math.PI / 180, latitude: ${t.lat} * Math.PI / 180, height: 0 };
  const level = provider.availability.computeMaximumLevelAtPosition(at);
  const { x, y } = provider.tilingScheme.positionToTileXY(at, level);
  const tile = await provider.requestTileGeometry(x, y, level);
  return tile.interpolateHeight(provider.tilingScheme.tileXYToRectangle(x, y, level), at.longitude, at.latitude);
})()`;
// The camera beside one of them, a few hundred metres off and a little above, looking at it.
const lookAt = (t, awayM, upM) => `(() => {
  const d2r = Math.PI / 180;
  const side = ${t.heading} + Math.PI / 2 + 0.5;
  const lat = ${t.lat} + (Math.cos(side) * ${awayM}) / 111320;
  const lon = ${t.lon} + (Math.sin(side) * ${awayM}) / (111320 * Math.cos(${t.lat} * d2r));
  const alt = ${t.alt} + ${upM};
  const hdg = side + Math.PI;
  const pitch = Math.atan2(-${upM} + 6, ${awayM});
  const a = 6378137, f = 1 / 298.257223563, e2 = f * (2 - f);
  const la = lat * d2r, lo = lon * d2r;
  const N = a / Math.sqrt(1 - e2 * Math.sin(la) ** 2);
  const P = { x: (N + alt) * Math.cos(la) * Math.cos(lo), y: (N + alt) * Math.cos(la) * Math.sin(lo), z: (N * (1 - e2) + alt) * Math.sin(la) };
  const east = { x: -Math.sin(lo), y: Math.cos(lo), z: 0 };
  const north = { x: -Math.sin(la) * Math.cos(lo), y: -Math.sin(la) * Math.sin(lo), z: Math.cos(la) };
  const up = { x: Math.cos(la) * Math.cos(lo), y: Math.cos(la) * Math.sin(lo), z: Math.sin(la) };
  const mix = (ke, kn, ku) => ({ x: ke * east.x + kn * north.x + ku * up.x, y: ke * east.y + kn * north.y + ku * up.y, z: ke * east.z + kn * north.z + ku * up.z });
  const D = mix(Math.sin(hdg) * Math.cos(pitch), Math.cos(hdg) * Math.cos(pitch), Math.sin(pitch));
  const U = mix(-Math.sin(hdg) * Math.sin(pitch), -Math.cos(hdg) * Math.sin(pitch), Math.cos(pitch));
  const put = (v, w) => { v.x = w.x; v.y = w.y; v.z = w.z; };
  const scene = window.__fly.viewer.scene;
  const cam = scene.camera;
  window.__pin && scene.preRender.removeEventListener(window.__pin);
  window.__pin = () => {
    put(cam.position, P); put(cam.direction, D); put(cam.up, U);
    put(cam.right, { x: D.y * U.z - D.z * U.y, y: D.z * U.x - D.x * U.z, z: D.x * U.y - D.y * U.x });
  };
  cam.setView = window.__pin;
  scene.preRender.addEventListener(window.__pin);
  window.__fly.pause(true);
  return true;
})()`;
/** A photograph from beside it, held there while the ground loads. */
const shoot = async (name, t, awayM, upM) => {
  if (!shots) return;
  // Paused, so that the aeroplane is still where the camera was aimed when the ground has arrived.
  await evaluate(lookAt(t, awayM, upM));
  await sleep(Number(process.env.SETTLE ?? 20));
  await mkdir(shots, { recursive: true });
  const { result } = await send('Page.captureScreenshot', { format: 'png' });
  await writeFile(`${shots}/${name}.png`, Buffer.from(result.data, 'base64'));
  await evaluate('window.__fly.pause(false)');
};

const fails = [];
const check = (what, got, good) => {
  console.log(`${good ? 'ok  ' : 'FOUT'}  ${what}: ${got}`);
  if (!good) fails.push(what);
};
const km = (a, b) => Math.hypot((a.lat - b.lat) * 111.32, (a.lon - b.lon) * 111.32 * Math.cos(a.lat * Math.PI / 180));

await send('Runtime.enable');
await send('Page.enable');
// No wind, so the runway in use is the same one every run; and a clear day,
// so the photographs are of aeroplanes and not of the inside of a cloud.
await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/fly.html?start=LFPB&time=10:00&traffic=1&wind=0&coach=0&cloud=FEW200&vis=40000` });
for (let i = 0; i < 120 && !(await evaluate('!!window.__fly')); i += 1) await sleep(1);
if (!(await evaluate('!!window.__fly'))) bail('niet geladen');

let most = 0; let lowSeen = null; let rolling = null; let bad = 0; let everybody = 0;
for (let t = 0; t < WATCH && !(most >= 3 && lowSeen && rolling); t += 2) {
  await sleep(2);
  const list = JSON.parse(await evaluate(census) ?? '[]');
  everybody = Math.max(everybody, list.length);
  bad += list.filter((p) => ![p.lat, p.lon, p.alt, p.heading].every(Number.isFinite)).length;
  const near = list.filter((p) => km(p, CDG) < 26);
  most = Math.max(most, near.length);
  const low = near.find((p) => !p.onGround && p.ft < CDG.elevFt + 1500 && p.ft > CDG.elevFt + 150);
  if (low && !lowSeen) { lowSeen = low; await shoot('approach', low, 320, 25); }
  const onIt = near.find((p) => p.onGround);
  if (onIt && !rolling) { rolling = onIt; rolling.ground = await evaluate(groundAt(onIt)); await shoot('runway', onIt, 260, 18); }
}
check('aeroplanes drawn at all', everybody, everybody > 0);
check('inside 26 km of Charles de Gaulle, where there were none', most, most >= 3);
check('one of them low on its way in or out', lowSeen ? `${lowSeen.callsign} ${lowSeen.type} at ${Math.round(lowSeen.ft)} ft, ${km(lowSeen, CDG).toFixed(1)} km from the field` : 'none', Boolean(lowSeen));
check('one of them on a runway', rolling ? `${rolling.callsign} ${rolling.from}-${rolling.to}` : 'none', Boolean(rolling));
if (rolling) check('standing on the terrain under it', `${(rolling.alt - rolling.ground).toFixed(1)} m above it`, Math.abs(rolling.alt - rolling.ground) < 3);
check('every one of them somewhere', `${bad} without a position`, bad === 0);
// Near, the field's own airliner in its airline's paint; far off, the speck.
// Le Bourget is eight kilometres from Charles de Gaulle, so its traffic is near.
let drawn = [];
for (let i = 0; i < 30; i += 1) {
  drawn = (await evaluate('window.__fly.traffic.drawn')) ?? [];
  if (drawn.some((d) => d.model === 'liner' && d.uri?.startsWith('blob:'))) break;
  await sleep(1);
}
const count = (m) => drawn.filter((d) => d.model === m).length;
const painted = drawn.filter((d) => d.model === 'liner' && d.uri?.startsWith('blob:'));
check('near ones in the field\'s model, some in their airline\'s paint', `${count('liner')} airliners (${painted.length} painted: ${[...new Set(painted.map((d) => d.airline))].join(' ')}), ${count('sky')} specks, ${count('light')} light`, count('liner') > 0 && painted.length > 0);
const frames = await evaluate('(async () => { const a = window.__fly.viewer.scene.frameState.frameNumber; await new Promise((r) => setTimeout(r, 3000)); return window.__fly.viewer.scene.frameState.frameNumber - a; })()');
check('and the page is still drawing', `${frames} frames in 3 s`, frames > 0);

stop();
if (fails.length) { console.error(`\n${fails.length} mislukt: ${fails.join('; ')}`); process.exit(1); }
console.log('\nEr wordt geland op het veld hiernaast.');
process.exit(0);
