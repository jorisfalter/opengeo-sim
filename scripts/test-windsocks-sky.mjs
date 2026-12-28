#!/usr/bin/env node
// The windsocks, in the page.
//
//   npm run build && npm run test:windsocks:sky [-- <map for the pictures>]
//
// scripts/test-windsocks.mjs checks in Node where they stand and how they
// hang. This is the part it cannot reach: that main.js raises them at the
// field you are at, that the shader compiles, and that what is drawn is an
// orange and white cloth on the downwind side of its mast.
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { startChrome } from './lib/chrome.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

const PORT = 4513;
const CDP = 9863;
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

// A lit town strip without a mapped windsock, so its own come from the rule.
const START = process.env.START ?? 'K3J7';
await send('Runtime.enable');
await send('Page.enable');
await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/fly.html?start=${START}&coach=0&traffic=0&cloud=FEW200&vis=40000&buildings=0&trees=0` });
for (let i = 0; i < 180 && !(await evaluate('!!window.__fly')); i += 1) await sleep(1);
if (!(await evaluate('!!window.__fly'))) { console.error('niet geladen'); process.exit(1); }
note('page loaded');
let stands = null;
for (let i = 0; i < 90 && !stands; i += 1) {
  await sleep(2);
  stands = await evaluate(`(() => { const f = window.__fly.windsocks.state.fields.find((x) => x.ident === '${START}'); return f ? f.feet.length : null; })()`);
}
note('windsocks raised');
check('the field has its windsocks', stands, stands >= 1);
if (!stands) { console.error(problems[0] ?? ''); stop(); process.exit(1); }

// The cloth in a wind given by hand, seen from 14 m south of the mast at the
// height of its mouth, all inside one turn of the page so that the frame loop
// cannot put its own wind or camera in between.
const see = (kt, from, night, light) => `(() => {
  const { viewer, windsocks } = window.__fly;
  const { scene, camera } = viewer;
  const C = camera.positionWC.constructor;
  const me = window.__fly.viewer.camera.positionCartographic;
  const field = () => windsocks.state.fields.find((x) => x.ident === '${START}');
  const foot = field().feet[0];
  windsocks.update({ lat: me.latitude * 57.29578, lon: me.longitude * 57.29578, agl: 3 }, {
    report: () => ({ windKt: ${kt}, windDeg: ${from}, gustKt: null }), seconds: 0, night: ${night}, light: ${light},
  });
  const up = C.normalize(foot, new C());
  const east = C.normalize(new C(-foot.y, foot.x, 0), new C());
  const north = C.cross(up, east, new C());
  const add = (p, v, k) => C.add(p, C.multiplyByScalar(v, k, new C()), new C());
  const eye = add(add(foot, north, -14), up, 5.5);
  const was = { destination: C.clone(camera.position), orientation: { direction: C.clone(camera.direction), up: C.clone(camera.up) } };
  camera.setView({ destination: eye, orientation: { direction: north, up } });
  scene.render();
  const url = scene.canvas.toDataURL('image/png');
  const [w, h] = [scene.canvas.width, scene.canvas.height];
  const gl = scene.context._gl;
  const px = new Uint8Array(w * h * 4);
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
  // Orange: twice as much red as blue, and green in between.
  let [n, x, y] = [0, 0, 0];
  for (let i = 0; i < w * h; i += 1) {
    const [r, g, b] = [px[i * 4], px[i * 4 + 1], px[i * 4 + 2]];
    if (r > 90 && r > 1.6 * g && r > 3 * b) { n += 1; x += i % w; y += Math.floor(i / w); }
  }
  camera.setView(was);
  return JSON.stringify({ n, x: x / n / w - 0.5, y: y / n / h - 0.5, light: field().light, url });
})()`;
const look = async (name, ...args) => {
  const got = JSON.parse(await evaluate(see(...args)));
  if (SHOTS) writeFileSync(resolve(SHOTS, `${name}.png`), Buffer.from(got.url.split(',')[1], 'base64'));
  return got;
};
const say = (got) => `${got.n} orange pixels, ${(got.x * 100).toFixed(1)} % right and ${(got.y * 100).toFixed(1)} % up of the middle`;
const west = await look('west-20kt', 20, 270, 0, 1);
check('20 kt from the west: out to the east of the mast', say(west), west.n > 200 && west.x > 0.02);
const east = await look('east-20kt', 20, 90, 0, 1);
check('from the east: to the west', say(east), east.n > 200 && east.x < -0.02);
const calm = await look('calm', 0, 270, 0, 1);
check('no wind: hanging, lower than in the wind', say(calm), calm.n > 60 && calm.y < west.y - 0.02 && Math.abs(calm.x) < west.x);
const dark = await look('night', 12, 270, 1, 0.06);
check('at night a lamp is on it, at a field with runway lights', say(dark), dark.n > 100 && dark.light[1] === 1);
await evaluate('window.__fly.windsocks.toggle(false)');
check('switched off, none are left', await evaluate('window.__fly.windsocks.state.fields.length'), (await evaluate('window.__fly.windsocks.state.fields.length')) === 0);
check('nothing was thrown', problems.length ? problems[0].slice(0, 300) : 'no exceptions', problems.length === 0);

stop();
if (fails.length) { console.error(`\n${fails.length} mislukt: ${fails.join('; ')}`); process.exit(1); }
console.log('\nDe windzakken staan er en wijzen met de wind mee.');
process.exit(0);
