// Several photographs from one session, with the glass out of the way.
//
//   npm run build
//   node scripts/studio.mjs <outdir> "fly.html?start=LFMN&cloud=SCT3500&time=14:00" \
//     zee=43.63,7.21,300,150,-4 hoog=43.6,7.2,3000,60,-8 [--tiles 40] [--size 1280x720] [--site https://…]
//
// shot.mjs loads the whole simulator for every picture, which is most of a
// minute each; judging a sky takes a dozen. This loads once, pins the camera
// at each place in turn and waits for the ground under it. It prints what the
// page complained about, because a shader that does not compile is otherwise
// a photograph of the old sky.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, writeFileSync } from 'node:fs';
import { startChrome } from './lib/chrome.mjs';

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i < 0 ? fallback : args.splice(i, 2)[1];
};
const tilesS = Number(flag('tiles', 40));
const size = flag('size', '1280x720').replace('x', ',');
const site = flag('site', null);
const script = flag('eval', null);
const [out, where, ...views] = args;
mkdirSync(out, { recursive: true });
const PORT = 4483;
const CDP = 9833;
const origin = site ?? `http://127.0.0.1:${PORT}`;
const http = site ? null : spawn('python3', ['-m', 'http.server', String(PORT), '--directory', 'dist'], { stdio: 'ignore' });
const chrome = startChrome([
  '--headless=new', `--remote-debugging-port=${CDP}`, '--no-sandbox', '--disable-gpu',
  '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--use-gl=angle',
  `--window-size=${size}`, 'about:blank',
], { stdio: 'ignore' });
const stop = () => { http?.kill(); chrome.kill(); };
const bail = (error) => { console.error(String(error?.message ?? error)); stop(); process.exit(1); };
process.on('unhandledRejection', bail);
process.on('uncaughtException', bail);
process.on('exit', stop);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
    : msg.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(msg.params.type)
      ? msg.params.args.map((a) => a.value ?? a.description).join(' ') : null;
  if (text && !seen.has(text)) { seen.add(text); console.log(`  [pagina] ${text.slice(0, 1500)}`); }
});
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const n = ++id;
  const timer = setTimeout(() => reject(new Error(`${method} zweeg`)), 240000);
  pending.set(n, (msg) => { clearTimeout(timer); resolve(msg); });
  ws.send(JSON.stringify({ id: n, method, params }));
});
const ev = async (expression) => {
  const { result } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (result?.exceptionDetails) console.log('  [fout]', result.exceptionDetails.exception?.description);
  return result?.result?.value;
};
await send('Runtime.enable');
await send('Page.enable');
await send('Page.navigate', { url: `${origin}/${where}` });
for (let i = 0; i < 150 && !(await ev('!!window.__fly')); i += 1) await sleep(1000);
await ev(`(() => {
  const css = document.createElement('style');
  css.textContent = '#hud, #minimap, [class*=minimap], .fly-map, .fly-credits, #loading, .cesium-widget-errorPanel { visibility: hidden !important }'
    + '#hud * { visibility: hidden !important }';
  document.head.append(css);
})()`);
// Software rendering has no time to spare for anti-aliasing.
await ev('window.__fly.viewer.scene.msaaSamples = 1');
if (script) console.log('  eval:', await ev(script));
for (const view of views) {
  const [name, numbers] = view.split('=');
  const [lat, lon, alt, hdg, pitch] = numbers.split(',').map(Number);
  await ev(`(() => {
    const { viewer } = window.__fly; const cam = viewer.camera; const r = Math.PI / 180;
    const la = ${lat} * r, lo = ${lon} * r, a = 6378137, e2 = 0.00669437999014;
    const N = a / Math.sqrt(1 - e2 * Math.sin(la) ** 2);
    const P = [(N + ${alt}) * Math.cos(la) * Math.cos(lo), (N + ${alt}) * Math.cos(la) * Math.sin(lo), (N * (1 - e2) + ${alt}) * Math.sin(la)];
    const E = [-Math.sin(lo), Math.cos(lo), 0];
    const No = [-Math.sin(la) * Math.cos(lo), -Math.sin(la) * Math.sin(lo), Math.cos(la)];
    const Up = [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)];
    const mix = (e, n, u) => E.map((_, i) => e * E[i] + n * No[i] + u * Up[i]);
    const h = ${hdg} * r, p = ${pitch} * r;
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
  const until = Date.now() + tilesS * 1000;
  let steady = 0;
  while (Date.now() < until && steady < 3) {
    await sleep(1000);
    steady = (await ev('window.__frames > 4 && window.__fly.viewer.scene.globe.tilesLoaded')) ? steady + 1 : 0;
  }
  const { result } = await send('Page.captureScreenshot', { format: 'jpeg', quality: 90 });
  writeFileSync(`${out}/${name}.jpg`, Buffer.from(result.data, 'base64'));
  console.log(`  ${name}: ${steady >= 3 ? 'tegels klaar' : 'tegels nog bezig'}, ${await ev('window.__frames')} beelden, ${
    JSON.stringify(await ev('({ sun: __fly.sky.state.sunDeg, air: __fly.sky.air?.state })'))}`);
}
stop();
process.exit(0);
