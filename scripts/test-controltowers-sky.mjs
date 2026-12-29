#!/usr/bin/env node
// The control towers, in the page.
//
//   npm run build && npm run test:towers:sky [-- <map for the pictures>]
//   START=GMMX npm run test:towers:sky       # at a field whose tower is mapped
//
// scripts/test-controltowers.mjs checks in Node where they stand and what shape
// they have. This is the part it cannot reach: that main.js raises one at the
// field you are at, that the shader compiles, and that it is in the picture.
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { startChrome } from './lib/chrome.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

const PORT = 4547;
const CDP = 9897;
const SHOTS = process.argv[2];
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

// Coimbatore has a tower and nobody mapped it, so this one comes from the rule.
const START = process.env.START ?? 'VOCB';
await send('Runtime.enable');
await send('Page.enable');
await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/fly.html?start=${START}&coach=0&traffic=0&time=12:00&cloud=FEW200&vis=40000&trees=0&buildings=0&roads=0` });
for (let i = 0; i < 180 && !(await evaluate('!!window.__fly')); i += 1) await sleep(1);
if (!(await evaluate('!!window.__fly'))) { console.error('niet geladen'); process.exit(1); }
note('page loaded');
const find = `window.__fly.controlTowers.state.fields.find((x) => x.ident === '${START}')`;
let stands = null;
for (let i = 0; i < 90 && !stands; i += 1) {
  await sleep(2);
  stands = await evaluate(`(() => { const f = ${find}; return f?.ready ? JSON.stringify({ n: f.feet.length, floors: f.floors, mapped: f.mapped }) : null; })()`);
}
note('tower raised');
check('the field has its tower', stands, Boolean(stands));
if (!stands) { console.error(problems[0] ?? ''); stop(); process.exit(1); }

// Seen from 90 m to the south at half its height, with and without it, inside
// one turn of the page so that the frame loop cannot come in between.
const see = (night, light) => `(() => {
  const { viewer, controlTowers } = window.__fly;
  const { scene, camera } = viewer;
  const C = camera.positionWC.constructor;
  const me = camera.positionCartographic;
  const { feet: [foot], floors: [floor] } = ${find};
  controlTowers.update({ lat: me.latitude * 57.29578, lon: me.longitude * 57.29578, agl: 3 }, { night: ${night}, light: ${light} });
  const up = C.normalize(foot, new C());
  const east = C.normalize(new C(-foot.y, foot.x, 0), new C());
  const north = C.cross(up, east, new C());
  const add = (p, v, k) => C.add(p, C.multiplyByScalar(v, k, new C()), new C());
  const eye = add(add(foot, north, -90), up, floor * 0.7);
  const was = { destination: C.clone(camera.position), orientation: { direction: C.clone(camera.direction), up: C.clone(camera.up) } };
  camera.setView({ destination: eye, orientation: { direction: north, up } });
  const gl = scene.context._gl;
  const [w, h] = [scene.canvas.width, scene.canvas.height];
  const shot = () => {
    scene.render();
    const px = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return px;
  };
  const primitive = scene.primitives._primitives.find((p) => p.appearance?.uniforms?.u_light && p.appearance.vertexShaderSource.includes('in vec3 look;'));
  // Without, with, without: the ground may still be getting sharper, and what
  // changed between the two without is not the tower.
  primitive.show = false;
  const bare = shot();
  primitive.show = true;
  const px = shot();
  const url = scene.canvas.toDataURL('image/png');
  primitive.show = false;
  const after = shot();
  primitive.show = true;
  const apart = (a, b, i) => Math.abs(a[i * 4] - b[i * 4]) + Math.abs(a[i * 4 + 1] - b[i * 4 + 1]) + Math.abs(a[i * 4 + 2] - b[i * 4 + 2]);
  let [n, left, right, top, sum] = [0, w, 0, 0, 0];
  for (let i = 0; i < w * h; i += 1) {
    if (apart(px, bare, i) < 24 || apart(px, after, i) < 24 || apart(bare, after, i) >= 12) continue;
    const [x, y] = [i % w, Math.floor(i / w)];
    if (Math.abs(x / w - 0.5) > 0.2) continue;
    n += 1; sum += px[i * 4 + 1];
    left = Math.min(left, x); right = Math.max(right, x); top = Math.max(top, y);
  }
  camera.setView(was);
  return JSON.stringify({ n, wide: (right - left) / w, top: top / h, tone: n ? sum / n : 0, url });
})()`;
const look = async (name, ...args) => {
  const got = JSON.parse(await evaluate(see(...args)));
  if (SHOTS) writeFileSync(resolve(SHOTS, `${name}.png`), Buffer.from(got.url.split(',')[1], 'base64'));
  return got;
};
const say = (got) => `${got.n} pixels, ${(got.wide * 100).toFixed(0)} % wide, top at ${(got.top * 100).toFixed(0)} %, green ${got.tone.toFixed(0)}`;
const day = await look(`${START}-day`, 0, 1);
check('it stands in the picture by day', say(day), day.n > 1500 && day.wide > 0.04 && day.wide < 0.4 && day.top > 0.5);
const dark = await look(`${START}-night`, 1, 0.06);
check('and does not shine at night', say(dark), dark.n > 1500 && dark.tone < day.tone * 0.6);
await evaluate('window.__fly.controlTowers.toggle(false)');
const left = await evaluate('window.__fly.controlTowers.state.fields.length');
check('switched off, none are left', left, left === 0);
check('nothing was thrown', problems.length ? problems[0].slice(0, 300) : 'no exceptions', problems.length === 0);

stop();
if (fails.length) { console.error(`\n${fails.length} mislukt: ${fails.join('; ')}`); process.exit(1); }
console.log('\nDe verkeerstoren staat er.');
process.exit(0);
