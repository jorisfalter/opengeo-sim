#!/usr/bin/env node
// What an apron full of aeroplanes costs to draw, and whether they look the same.
//
//   npm run build
//   node scripts/measure-apron.mjs                       # what is in public/fly now
//   node scripts/measure-apron.mjs --against <folder>    # beside another set: liners/, props/, light/
//
// Aeroplanes in rows on a bare globe, put there the way tower.js does it, in
// headless Chrome. No network and nothing else in the scene, so two sets of
// models can be held beside each other: draw calls a frame, and the time one
// frame takes the main thread. The canvas is small on purpose: the drawing is
// done in software here and says nothing about a tablet; the calls and the
// script before them are the same calls and script a tablet makes.
//
// With --against it also takes each kind of aeroplane from five sides in both
// sets, pixel against pixel, and the other set against itself as a control.
import { once } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { startChrome } from './lib/chrome.mjs';

const at = process.argv.indexOf('--against');
const other = at > 0 ? resolve(process.argv[at + 1]) : null;
const PORT = 4513;
const CDP = 9863;
const TYPES = { js: 'text/javascript', json: 'application/json', css: 'text/css', wasm: 'application/wasm', glb: 'model/gltf-binary', html: 'text/html' };

const PAGE = `<!doctype html><script src="/cesium/Cesium.js"></script><style>body{margin:0}#s{width:320px;height:200px}</style><div id="s"></div><script>
const C = Cesium;
C.Ion.defaultAccessToken = '';
const viewer = new C.Viewer('s', { baseLayer: false, scene3DOnly: true, animation: false, timeline: false, geocoder: false, homeButton: false,
  baseLayerPicker: false, navigationHelpButton: false, fullscreenButton: false, infoBox: false, selectionIndicator: false, shouldAnimate: false,
  sceneModePicker: false, contextOptions: { webgl: { preserveDrawingBuffer: true } } });
viewer.useDefaultRenderLoop = false;
viewer.clock.currentTime = C.JulianDate.fromIso8601('2026-09-28T09:00:00Z');
const { scene } = viewer;
scene.globe.show = false; scene.skyBox.show = false; scene.skyAtmosphere.show = false; scene.sun.show = false; scene.moon.show = false;
scene.backgroundColor = C.Color.SLATEGRAY; scene.msaaSamples = 1;
const LAT = 45.6; const LON = 5.9;
const turn = () => new Promise((r) => setTimeout(r, 0));
function put(uri, east, north, heading) {
  const position = C.Cartesian3.fromDegrees(LON + east / 78000, LAT + north / 111320, 100);
  const hidden = new C.Cartesian3(0.001, 0.001, 0.001);
  return viewer.entities.add({
    position, orientation: C.Transforms.headingPitchRollQuaternion(position, new C.HeadingPitchRoll(heading, 0, 0)),
    model: { uri, minimumPixelSize: 5, maximumScale: 6, nodeTransformations: { gear: new C.TranslationRotationScale(), shade: new C.TranslationRotationScale(),
      ...(uri.includes('props') && { still: new C.TranslationRotationScale(), spin: new C.TranslationRotationScale(undefined, undefined, hidden) }) } },
  });
}
function look(east, north, up, toEast, toNorth, toUp) {
  const from = C.Cartesian3.fromDegrees(LON + east / 78000, LAT + north / 111320, 100 + up);
  const to = C.Cartesian3.fromDegrees(LON + toEast / 78000, LAT + toNorth / 111320, 100 + toUp);
  viewer.camera.setView({ destination: from, orientation: { direction: C.Cartesian3.normalize(C.Cartesian3.subtract(to, from, new C.Cartesian3()), new C.Cartesian3()),
    up: C.Cartesian3.normalize(from, new C.Cartesian3()) } });
}
/** Draws until every model is there. */
async function ready(count) {
  const until = performance.now() + 60000;
  for (;;) {
    viewer.resize(); viewer.dataSourceDisplay.update(viewer.clock.currentTime); scene.render(viewer.clock.currentTime);
    let there = 0;
    for (let i = 0; i < scene.primitives.length; i += 1) { const p = scene.primitives.get(i); if (p instanceof C.Model && p.ready) there += 1; }
    if (there === count) return;
    if (performance.now() > until) throw new Error(there + ' of ' + count + ' models');
    await new Promise((r) => setTimeout(r, 30));
  }
}
function frame() { viewer.dataSourceDisplay.update(viewer.clock.currentTime); scene.render(viewer.clock.currentTime); }
/** Rows of aeroplanes in view, of each set, loaded once and shown in turn. */
window.fill = async (roots, count) => {
  viewer.entities.removeAll();
  window.rows = Object.fromEntries(roots.map((root) => [root, Array.from({ length: count }, (_, i) => {
    const kind = i % 9 === 8 ? 'props/' + (i % 4) : 'liners/' + (i % 8);
    return put(root + kind + '.glb', (i % 10 - 4.5) * 45, 120 + Math.floor(i / 10) * 60, i);
  })]));
  look(0, -160, 60, 0, 250, 0);
  await ready(count * roots.length);
};
window.only = (root) => {
  for (const [name, list] of Object.entries(window.rows)) for (const entity of list) entity.show = name === root;
  frame(); frame();
};
window.time = async (frames) => {
  const gl = scene.context._gl; let calls = 0;
  for (const name of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) {
    const real = gl[name].bind(gl); gl[name] = (...a) => { calls += 1; return real(...a); };
  }
  frame(); const perFrame = calls;
  for (const name of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) delete gl[name];
  const took = [];
  for (let i = 0; i < frames; i += 1) { const t = performance.now(); frame(); took.push(performance.now() - t); gl.finish(); await turn(); }
  took.sort((a, b) => a - b);
  return { calls: perFrame, ms: took[took.length >> 1], low: took[Math.floor(took.length / 10)] };
};
window.portraits = async (root, kind) => {
  viewer.entities.removeAll();
  const small = kind === 'light'; const d = small ? 11 : 34;
  put(root + kind + '/0.glb', 0, 0, 0.4);
  const out = [];
  for (const [e, n, u] of [[1, 0, 0.2], [-0.8, 0.8, 0.5], [0, -1, 0.15], [0.1, 0.1, 1.2], [0.7, 0.7, -0.35]]) {
    look(e * d, n * d, u * d, 0, 0, 0);
    if (!out.length) await ready(1);
    // Until the picture stands still: the light of the sky is worked out over
    // a number of frames, and on a page just opened that takes a while.
    const gl = scene.context._gl; const w = gl.drawingBufferWidth; const h = gl.drawingBufferHeight;
    let pixels = null;
    const until = performance.now() + 20000;
    for (let same = 0; same < 5;) {
      if (performance.now() > until) throw new Error('the picture of ' + root + kind + ' does not settle');
      frame(); frame();
      const next = new Uint8Array(w * h * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, next);
      same = pixels && next.every((v, i) => v === pixels[i]) ? same + 1 : 0;
      pixels = next;
      await new Promise((r) => setTimeout(r, 40));
    }
    out.push(pixels);
  }
  return out;
};
window.compare = async (kind, one, two) => {
  const a = await window.portraits(one, kind); const b = await window.portraits(two, kind);
  let most = 0; let off = 0; let seen = 0;
  a.forEach((p, k) => { for (let i = 0; i < p.length; i += 4) {
    if (p[i] !== p[0] || p[i + 1] !== p[1] || p[i + 2] !== p[2]) seen += 1;
    const d = Math.max(Math.abs(p[i] - b[k][i]), Math.abs(p[i + 1] - b[k][i + 1]), Math.abs(p[i + 2] - b[k][i + 2]));
    most = Math.max(most, d); if (d > 2) off += 1;
  } });
  return { seen, off, most };
};
window.up = true;
</script>`;

const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (path === '/') { res.setHeader('content-type', 'text/html'); res.end(PAGE); return; }
  const file = path.startsWith('/other/') ? join(other ?? '', path.slice(7)) : path.startsWith('/fly/') ? join('public', path) : join('dist', path);
  if (path.includes('..') || !existsSync(file)) { res.statusCode = 404; res.end(); return; }
  res.setHeader('content-type', TYPES[file.split('.').pop()] ?? 'application/octet-stream');
  res.end(readFileSync(file));
});
server.listen(PORT);
await once(server, 'listening');
const chrome = startChrome([
  '--headless=new', `--remote-debugging-port=${CDP}`, '--no-sandbox', '--disable-gpu', '--enable-unsafe-swiftshader',
  '--use-angle=swiftshader', '--use-gl=angle', '--window-size=400,300', 'about:blank',
], { stdio: 'ignore' });
const done = (code) => { chrome.kill(); server.close(); process.exit(code); };
const bail = (error) => { console.error(String(error?.message ?? error)); done(1); };
process.on('unhandledRejection', bail);

let targets;
for (let i = 0; i < 60 && !targets; i += 1) {
  try { targets = await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json(); } catch { await new Promise((r) => setTimeout(r, 250)); }
}
const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
await once(ws, 'open');
let id = 0;
const pending = new Map();
ws.addEventListener('message', (event) => {
  const msg = JSON.parse(event.data);
  pending.get(msg.id)?.(msg);
  pending.delete(msg.id);
});
const send = (method, params = {}) => new Promise((ok) => { id += 1; pending.set(id, ok); ws.send(JSON.stringify({ id, method, params })); });
const evaluate = async (expression) => {
  const { result } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
  return result.result.value;
};
await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/` });
for (let i = 0; i < 120 && !(await evaluate('window.up === true')); i += 1) await new Promise((r) => setTimeout(r, 250));

const sets = [...(other ? [['before', '/other/']] : []), ['now', '/fly/']];
if (other) {
  // The old set against itself first: what that finds is the page, not the models.
  for (const [what, one, two] of [['before and before', '/other/', '/other/'], ['before and now', '/other/', '/fly/']]) {
    for (const kind of ['liners', 'props', 'light']) {
      const { seen, off, most } = await evaluate(`compare('${kind}', '${one}', '${two}')`);
      console.log(`${what}, ${kind} from five sides: ${seen} pixels of aeroplane, ${off} more than 2 of 255 apart, ${most} at most`);
    }
  }
}
// Turn and turn about: what else this machine does falls on both alike.
for (const count of [20, 80]) {
  await evaluate(`fill(${JSON.stringify(sets.map(([, root]) => root))}, ${count})`);
  const rounds = Object.fromEntries(sets.map(([name]) => [name, []]));
  for (let round = 0; round < 5; round += 1) {
    for (const [name, root] of sets) rounds[name].push(await evaluate(`only('${root}'); time(12)`));
  }
  for (const [name] of sets) {
    const r = rounds[name];
    const middle = (key) => r.map((x) => x[key]).sort((a, b) => a - b)[2];
    console.log(`${String(count).padStart(3)} aeroplanes, ${name.padEnd(6)}: ${String(r[0].calls).padStart(4)} draw calls, ${middle('ms').toFixed(1)} ms of the main thread a frame (quick ones ${middle('low').toFixed(1)})`);
  }
}
done(0);
