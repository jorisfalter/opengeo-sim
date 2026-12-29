#!/usr/bin/env node
// Your own landing light, in the page.
//
//   npm run build && npm run test:landinglight:sky
//
// scripts/test-landinglight.mjs checks the arithmetic in Node. This is what
// it cannot reach: that the shader compiles in a real WebGL, that main.js
// switches the pass on after dark in the cockpit, and that the ground ahead
// of the nose actually comes out lighter in the picture — read back from the
// frame with the light on and with it off, the same second.
import { startChrome } from './lib/chrome.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

const PORT = 4499;
const CDP = 9849;
const WATCH = Number(process.env.WATCH ?? 300);
const START = process.env.START ?? 'EHAM';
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
    if (/shader|glsl|landing/i.test(text)) { problems.push(text); note(`error: ${text.slice(0, 300)}`); }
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

// The mean of the drawn frame in the lower middle of the picture — the
// runway in front of the nose — and, for a control, in the upper third,
// read inside postRender while the drawing buffer still holds the frame.
const READ = `(async () => {
  const scene = window.__fly.viewer.scene;
  const gl = scene.context._gl;
  const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
  const mean = (x, y, rw, rh) => {
    const px = new Uint8Array(rw * rh * 4);
    gl.readPixels(x, y, rw, rh, gl.RGBA, gl.UNSIGNED_BYTE, px);
    let s = 0;
    for (let i = 0; i < px.length; i += 4) s += 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2];
    return s / (rw * rh);
  };
  return await new Promise((resolve) => {
    const once = () => {
      scene.postRender.removeEventListener(once);
      resolve({
        // Rows counted from the bottom in WebGL.
        ahead: mean(Math.round(w * 0.35), Math.round(h * 0.12), Math.round(w * 0.3), Math.round(h * 0.3)),
        sky: mean(Math.round(w * 0.35), Math.round(h * 0.8), Math.round(w * 0.3), Math.round(h * 0.15)),
      });
    };
    scene.postRender.addEventListener(once);
    scene.requestRender();
  });
})()`;
const twoFrames = '(async () => { const s = window.__fly.viewer.scene; const a = s.frameState.frameNumber; while (s.frameState.frameNumber < a + 3) { s.requestRender(); await new Promise((r) => setTimeout(r, 100)); } return true; })()';

await send('Runtime.enable');
await send('Page.enable');
await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/fly.html?start=${START}&time=22:00&wind=0&coach=0&cloud=FEW200&vis=40000&traffic=0` });
for (let i = 0; i < 180 && !(await evaluate('!!window.__fly')); i += 1) await sleep(1);
if (!(await evaluate('!!window.__fly'))) { console.error('niet geladen'); process.exit(1); }
note('page loaded');

let state = null;
for (const until = Date.now() + WATCH * 1000; Date.now() < until;) {
  await sleep(3);
  state = await evaluate('(() => { const f = window.__fly; return { ...f.landingLight.state, night: f.sky.state?.night ?? null, gloom: f.sky.gloom, tiles: f.viewer.scene.globe.tilesLoaded, depth: !!f.viewer.scene.context.uniformState.globeDepthTexture }; })()');
  // Not every tile: the runway under the nose is enough, and software
  // rendering on a busy machine needs minutes for the rest.
  if (state.drawing && state.depth) break;
}
note('the pass is drawing');
check('it is night there', `night ${state?.night}, gloom ${state?.gloom}`, state?.night > 0.9);
check('the pass is on in the cockpit, on the ground', `drawing ${state?.drawing}, strength ${state?.strength}`, state?.drawing === true && state.strength > 1);
if (!state?.drawing) { stop(); process.exit(1); }

const lit = await evaluate(READ);
note(`read with the light on: ${JSON.stringify(lit)}`);
await evaluate('window.__fly.landingLight.toggle(false)');
await evaluate(twoFrames);
const dark = await evaluate(READ);
await evaluate('window.__fly.landingLight.toggle(true)');
await evaluate(twoFrames);
const again = await evaluate(READ);
const f1 = (x) => x.toFixed(1);
console.log(`      ahead of the nose: on ${f1(lit.ahead)}, off ${f1(dark.ahead)}, on again ${f1(again.ahead)} (of 255); sky ${f1(lit.sky)} / ${f1(dark.sky)}`);
check('the ground ahead is lighter with the light on', `${f1(dark.ahead)} → ${f1(lit.ahead)}`, lit.ahead > dark.ahead * 1.3 && again.ahead > dark.ahead * 1.3);
check('the sky is not lit', `${f1(dark.sky)} → ${f1(lit.sky)}`, Math.abs(lit.sky - dark.sky) < 2);

await evaluate(`document.querySelector('[data-view="chase"]')?.click()`);
const chase = await evaluate('(async () => { await new Promise((r) => setTimeout(r, 1500)); return window.__fly.landingLight.state.drawing; })()');
check('not from the chase camera', `drawing ${chase}`, chase === false);

const frames = await evaluate('(async () => { const a = window.__fly.viewer.scene.frameState.frameNumber; await new Promise((r) => setTimeout(r, 4000)); return window.__fly.viewer.scene.frameState.frameNumber - a; })()');
check('and the page is still drawing', `${frames} frames in 4 s`, frames > 0);
check('nothing was thrown', problems.length ? problems[0].slice(0, 300) : 'no exceptions', problems.length === 0);

stop();
if (fails.length) { console.error(`\n${fails.length} mislukt: ${fails.join('; ')}`); process.exit(1); }
console.log('\nHet landingslicht ligt op de baan.');
process.exit(0);
