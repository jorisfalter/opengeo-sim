#!/usr/bin/env node
// Snow in the air, in the page.
//
//   npm run build && npm run test:snowfall:sky
//
// scripts/test-snowfall.mjs checks the arithmetic in Node. This is what it
// cannot reach: that the shader compiles in a real WebGL, that main.js
// switches the pass on when it snows and off when it does not, and that
// there are then white points in the picture that were not there the same
// second without it.
import { startChrome } from './lib/chrome.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

const PORT = 4513;
const CDP = 9863;
const WATCH = Number(process.env.WATCH ?? 300);
const START = process.env.START ?? 'ENBO';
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
    note(`thrown: ${problems.at(-1).slice(0, 300)}`);
  }
  if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
    const text = msg.params.args.map((a) => a.value ?? a.description ?? '').join(' ');
    if (/shader|glsl|snowfall/i.test(text)) { problems.push(text); note(`error: ${text.slice(0, 600)}`); }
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

// The lower part of the drawn frame — the ground, which a flake is lighter
// than — kept in the page, and how many of its pixels are at least 30 of
// 255 lighter or darker than they were in the frame kept before. Read
// inside postRender, while the drawing buffer still holds the frame. The
// frames that are compared are taken right after each other: over half a
// minute the ground itself changes, as its photographs arrive.
const READ = `(async () => {
  const scene = window.__fly.viewer.scene;
  const gl = scene.context._gl;
  const w = gl.drawingBufferWidth, h = Math.floor(gl.drawingBufferHeight * 0.45);
  return await new Promise((resolve) => {
    const once = () => {
      scene.postRender.removeEventListener(once);
      const px = new Uint8Array(w * h * 4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
      const was = window.__kept;
      window.__kept = px;
      let lighter = 0, darker = 0;
      for (let i = 0; was && i < px.length; i += 4) {
        const step = 0.2126 * (px[i] - was[i]) + 0.7152 * (px[i + 1] - was[i + 1]) + 0.0722 * (px[i + 2] - was[i + 2]);
        if (step > 30) lighter += 1;
        if (step < -30) darker += 1;
      }
      resolve({ lighter, darker, pixels: w * h });
    };
    scene.postRender.addEventListener(once);
    scene.requestRender();
  });
})()`;
const frames = (n) => `(async () => { const s = window.__fly.viewer.scene; const a = s.frameState.frameNumber; while (s.frameState.frameNumber < a + ${n}) { s.requestRender(); await new Promise((r) => setTimeout(r, 100)); } return true; })()`;
const snow = '(() => window.__fly.snowfall.state)()';

await send('Runtime.enable');
await send('Page.enable');
// No snow asked for, and a place and a forced sky where none is reported
// either way: `cloud=` replaces the layers, and `rain=0` the precipitation.
await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/fly.html?start=${START}&time=12:00&wind=0&coach=0&cloud=OVC040&vis=20000&traffic=0&rain=0` });
for (let i = 0; i < 180 && !(await evaluate('!!window.__fly')); i += 1) await sleep(1);
if (!(await evaluate('!!window.__fly'))) { console.error('niet geladen'); process.exit(1); }
note('page loaded');
for (const until = Date.now() + WATCH * 1000; Date.now() < until;) {
  await sleep(3);
  if (await evaluate('window.__fly.viewer.scene.frameState.frameNumber > 20 && !!window.__fly.sky.state')) break;
}
await evaluate(frames(3));
let state = await evaluate(snow);
check('without snow the pass is off', JSON.stringify(state), state.on === false && state.amount === 0);

const scrolled = async () => (await evaluate(snow)).scrolled;
await evaluate('window.__fly.setSnowfall(2)');
for (let i = 0; i < 60; i += 1) {
  await evaluate(frames(2));
  state = await evaluate(snow);
  if (state.on && state.amount > 0.1) break;
  await sleep(1);
}
check('asked for, it snows', JSON.stringify(state), state.on === true && state.amount > 0.1);
check('standing still the flakes come from above', `along ${state.along}, ${state.speed} m/s, streak ${state.streakM} m`, state.along[2] > 0.9 && state.streakM === 0);
const before = await scrolled();
await evaluate(frames(3));
const after = await scrolled();
check('and they fall', `${before} → ${after}`, after.every((x, i) => x !== before[i]));

// Paused, so that the aeroplane, the camera and the flakes all hold still
// and two frames can be laid on each other; then wait until the ground has
// stopped arriving as well.
await evaluate('window.__fly.pause(true)');
await evaluate(frames(2));
const held = await scrolled();
await evaluate(frames(3));
const heldStill = await scrolled();
check('paused, they hang where they are', `${held} → ${heldStill}`, heldStill.every((x, i) => x === held[i]));
let calm = null;
await evaluate(READ);
for (const until = Date.now() + WATCH * 1000; Date.now() < until;) {
  await evaluate(frames(2));
  calm = await evaluate(READ);
  if (calm.lighter + calm.darker < 40) break;
  await sleep(2);
}
note(`the picture stands still: ${calm.lighter + calm.darker} pixels changed between two frames`);

// The same view with the pass off: what went dark was a flake. What
// goes lighter is scenery still arriving, and on a slow machine that can
// fail this check (965 lighter once, 29 Dec); the pass itself, on without
// snow in a picture that stood still, changed 0 of 35,000 pixels.
await evaluate('window.__fly.snowfall.toggle(false)');
await evaluate(frames(3));
state = await evaluate(snow);
check('switched off, the pass is off', JSON.stringify(state), state.on === false);
const without = await evaluate(READ);
check('there were flakes in the picture', `${without.darker} of ${without.pixels} pixels darker without, ${without.lighter} lighter`, without.darker > 150 && without.darker > 10 * (calm.lighter + calm.darker) && without.lighter < without.darker / 4);
check('and it was not a white screen', `${(100 * without.darker / without.pixels).toFixed(2)} % of the ground`, without.darker < without.pixels * 0.03);
await evaluate(frames(2));
const still = await evaluate(READ);
check('and without snow nothing is left of it', `${still.lighter + still.darker} pixels changed between two dry frames`, still.lighter + still.darker < 40);
await evaluate('window.__fly.snowfall.toggle(true)');
await evaluate('window.__fly.pause(false)');

const drawn = await evaluate('(async () => { const a = window.__fly.viewer.scene.frameState.frameNumber; await new Promise((r) => setTimeout(r, 4000)); return window.__fly.viewer.scene.frameState.frameNumber - a; })()');
check('the page is still drawing', `${drawn} frames in 4 s`, drawn > 0);
check('nothing was thrown', problems.length ? problems[0].slice(0, 600) : 'no exceptions', problems.length === 0);

if (process.env.SHOT) {
  await evaluate('window.__fly.setSnowfall(2)');
  await sleep(8);
  await evaluate(frames(6));
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  const { writeFileSync } = await import('node:fs');
  writeFileSync(process.env.SHOT, Buffer.from(shot.result.data, 'base64'));
  note(`picture in ${process.env.SHOT}`);
}

stop();
if (fails.length) { console.error(`\n${fails.length} mislukt: ${fails.join('; ')}`); process.exit(1); }
console.log('\nHet sneeuwt in de pagina.');
process.exit(0);
