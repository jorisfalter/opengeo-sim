#!/usr/bin/env node
// What a visit costs: bytes per kind, long tasks, memory, and what a frame
// is made of.
//
//   npm run build
//   node scripts/measure-start.mjs "fly.html?start=lflb" [--wait 40]
//
// A clean profile every run, so nothing comes from a cache. Our own files are
// served uncompressed here; their gzip size is worked out from the build and
// printed next to the raw one, because that is what a visitor downloads.
// Tiles from other hosts come through the service worker and show as 0 MB.
//
// More, each on request:
//   --layers          imagery textures on the drawn ground tiles, per layer
//   --gl              draw calls, texture binds and uniform uploads per frame
//   --shaders [file]  programs linked and what linking cost; sources to file
//   --profile [file]  CPU profile of the whole visit, top self times
//   --steady          with --profile: only the settled seconds at the end
//   --cpu 4           slow the main thread four times, for the frame figures
//   --eval "js"       run in the page before the frame figures are taken
//   --console         print errors, warnings and navigations of the page
//   --dir <build>     measure another build than dist/
//   --mobile          a tablet's user agent and touch
//   --json            the figures as one JSON line
//
// Timings from a shared machine move by a fifth between two runs of the
// same build; the counts (--layers, --gl, --shaders) do not. Compare counts.
import { startChrome } from './lib/chrome.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const where = process.argv[2] ?? 'fly.html?start=lflb';
const flag = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? Number(process.argv[i + 1]) : fallback;
};
const settle = flag('wait', 40);
const mobile = process.argv.includes('--mobile');
const json = process.argv.includes('--json');
const profile = process.argv.includes('--profile');
const dirAt = process.argv.indexOf('--dir');
const dir = dirAt > 0 ? process.argv[dirAt + 1] : 'dist';

const PORT = 4547;
const CDP = 9853;
const origin = `http://127.0.0.1:${PORT}`;

const http = spawn('python3', ['-m', 'http.server', String(PORT), '--directory', dir], { stdio: 'ignore' });
const chrome = startChrome([
  '--headless=new', `--remote-debugging-port=${CDP}`, '--no-sandbox', '--disable-gpu',
  '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--use-gl=angle',
  `--window-size=${mobile ? '1024,768' : '1280,800'}`, 'about:blank',
], { stdio: 'ignore' });
const stop = () => { http.kill(); chrome.kill(); };
const bail = (error) => { console.error(String(error?.message ?? error)); stop(); process.exit(1); };
process.on('unhandledRejection', bail);
process.on('uncaughtException', bail);
process.on('exit', stop);

async function waitFor(url, tries = 120) {
  for (let i = 0; i < tries; i += 1) {
    try { return await (await fetch(url)).json(); } catch { await new Promise((r) => setTimeout(r, 500)); }
  }
  throw new Error(`niets op ${url}`);
}
const targets = await waitFor(`http://127.0.0.1:${CDP}/json/list`);
const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
const requests = new Map();
const done = [];
const said = [];
let loads = 0;
await once(ws, 'open');
ws.addEventListener('message', (event) => {
  const msg = JSON.parse(event.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); return; }
  const p = msg.params;
  if (msg.method === 'Runtime.exceptionThrown') said.push(`exception: ${p.exceptionDetails?.exception?.description ?? p.exceptionDetails?.text}`);
  if (msg.method === 'Runtime.consoleAPICalled' && (p.type === 'error' || p.type === 'warning')) {
    said.push(`${p.type}: ${p.args.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 300)}`);
  }
  if (msg.method === 'Page.frameNavigated' && !p.frame.parentId && p.frame.url !== 'about:blank') {
    loads += 1;
    said.push(`navigated: ${p.frame.url}`);
  }
  if (msg.method === 'Network.requestWillBeSent') requests.set(p.requestId, { url: p.request.url, t0: p.timestamp });
  if (msg.method === 'Network.loadingFinished') {
    const r = requests.get(p.requestId);
    if (r) done.push({ ...r, bytes: p.encodedDataLength, t1: p.timestamp });
  }
});
const send = (method, params = {}) => new Promise((resolve) => {
  const n = ++id;
  pending.set(n, resolve);
  ws.send(JSON.stringify({ id: n, method, params }));
});
const evaluate = async (expression) =>
  (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.result?.value;

await send('Runtime.enable');
await send('Page.enable');
await send('Network.enable');
if (mobile) {
  await send('Emulation.setUserAgentOverride', {
    userAgent: 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
  });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
}
await send('Page.addScriptToEvaluateOnNewDocument', {
  source: `window.__long = []; try { new PerformanceObserver((l) => { for (const e of l.getEntries())
    window.__long.push([Math.round(e.startTime), Math.round(e.duration)]); }).observe({ type: 'longtask', buffered: true }); } catch {}`,
});
if (process.argv.includes('--shaders')) {
  // Every program the page links, with what the link cost on the main thread.
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `(() => {
      window.__programs = [];
      for (const C of [window.WebGL2RenderingContext, window.WebGLRenderingContext]) {
        if (!C) continue;
        const P = C.prototype;
        const src = new WeakMap(); const of = new WeakMap(); const born = new WeakMap();
        const { shaderSource, attachShader, linkProgram, getProgramParameter } = P;
        P.shaderSource = function (sh, text) { src.set(sh, text); return shaderSource.call(this, sh, text); };
        P.attachShader = function (pr, sh) { (of.get(pr) ?? of.set(pr, []).get(pr)).push(src.get(sh) ?? ''); return attachShader.call(this, pr, sh); };
        P.linkProgram = function (pr) { born.set(pr, performance.now()); return linkProgram.call(this, pr); };
        P.getProgramParameter = function (pr, what) {
          const out = getProgramParameter.call(this, pr, what);
          if (what === this.LINK_STATUS && born.has(pr)) {
            const texts = of.get(pr) ?? [];
            window.__programs.push({ at: Math.round(born.get(pr)), ms: +(performance.now() - born.get(pr)).toFixed(1),
              vs: texts[0] ?? '', fs: texts[1] ?? '' });
            born.delete(pr);
          }
          return out;
        };
      }
    })();`,
  });
}
if (process.argv.includes('--gl')) {
  // What one frame asks of the graphics driver, counted rather than timed:
  // a count is the same on a loaded machine and an idle one.
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `(() => {
      const n = window.__gl = { uniforms: 0, values: 0, binds: 0, draws: 0 };
      for (const C of [window.WebGL2RenderingContext, window.WebGLRenderingContext]) {
        if (!C) continue;
        const P = C.prototype;
        for (const name of Object.getOwnPropertyNames(P)) {
          if (!/^uniform(Matrix)?[1-4]/.test(name)) continue;
          const real = P[name];
          const data = /v$/.test(name) ? (name.startsWith('uniformMatrix') ? 2 : 1) : -1;
          P[name] = function (...a) { n.uniforms += 1; n.values += data < 0 ? a.length - 1 : (a[data]?.length ?? 1); return real.apply(this, a); };
        }
        const { bindTexture, drawElements, drawArrays } = P;
        P.bindTexture = function (t, x) { if (x) n.binds += 1; return bindTexture.call(this, t, x); };
        P.drawElements = function (...a) { n.draws += 1; return drawElements.apply(this, a); };
        P.drawArrays = function (...a) { n.draws += 1; return drawArrays.apply(this, a); };
      }
    })();`,
  });
}
const target = /[?&]coach=/.test(where) ? where : `${where}${where.includes('?') ? '&' : '?'}coach=0`;
const steady = process.argv.includes('--steady');
const startProfile = async () => { await send('Profiler.enable'); await send('Profiler.setSamplingInterval', { interval: 1000 }); await send('Profiler.start'); };
if (profile && !steady) await startProfile();
const began = Date.now();
await send('Page.navigate', { url: `${origin}/${target}` });
let ready = null;
for (let i = 0; i < 480; i += 1) {
  if (await evaluate('!!window.__fly')) { ready = Date.now() - began; break; }
  await new Promise((r) => setTimeout(r, 250));
}
if (ready === null) bail(new Error(`not loaded: ${await evaluate("document.querySelector('#loading')?.textContent")}`));
await new Promise((r) => setTimeout(r, settle * 1000));

const kind = (url) => {
  const u = new URL(url);
  if (u.origin === origin) {
    if (u.pathname.startsWith('/cesium/')) return 'own: cesium';
    if (u.pathname.startsWith('/assets/')) return 'own: bundle';
    if (u.pathname.startsWith('/airports/')) return `own: ${u.pathname}`;
    if (u.pathname.startsWith('/scenery/')) return 'own: scenery';
    if (u.pathname.startsWith('/fdm/')) return 'own: fdm';
    return `own: ${u.pathname.split('/').slice(0, 3).join('/')}`;
  }
  return u.hostname;
};
const groups = new Map();
for (const r of done) {
  if (r.url.startsWith('data:') || r.url.startsWith('blob:')) continue;
  const k = kind(r.url);
  const g = groups.get(k) ?? { n: 0, raw: 0, gz: 0 };
  g.n += 1;
  g.raw += r.bytes;
  if (k.startsWith('own')) {
    try {
      const body = readFileSync(dir + decodeURIComponent(new URL(r.url).pathname));
      g.gz += /\.(js|json|css|html|xml|mjs|svg|glsl|txt|geojson)$/.test(new URL(r.url).pathname) ? gzipSync(body).length : body.length;
    } catch { g.gz += r.bytes; }
  } else g.gz += r.bytes;
  groups.set(k, g);
}
const evalAt = process.argv.indexOf('--eval');
if (evalAt > 0) { console.log('  eval:', await evaluate(process.argv[evalAt + 1])); await new Promise((r) => setTimeout(r, 6000)); }
const cpu = flag('cpu', 1);
if (cpu > 1) await send('Emulation.setCPUThrottlingRate', { rate: cpu });
if (profile && steady) await startProfile();
const page = JSON.parse(await evaluate(`(async () => {
  const scene = window.__fly?.viewer?.scene;
  let frames = 0; const t0 = performance.now();
  const gl0 = window.__gl ? { ...window.__gl } : null;
  let began = 0; let busy = 0; const each = [];
  const before = () => { began = performance.now(); };
  const count = () => { frames += 1; const d = performance.now() - began; busy += d; each.push(d); };
  scene?.preUpdate.addEventListener(before);
  scene?.postRender.addEventListener(count);
  await new Promise((r) => setTimeout(r, 8000));
  scene?.preUpdate.removeEventListener(before);
  scene?.postRender.removeEventListener(count);
  each.sort((a, b) => a - b);
  const long = window.__long ?? [];
  return JSON.stringify({
    frameMs: busy / Math.max(1, frames), frameMedian: each[each.length >> 1] ?? null, frameP95: each[Math.floor(each.length * 0.95)] ?? null,
    fps: frames / ((performance.now() - t0) / 1000),
    heapMB: performance.memory ? performance.memory.usedJSHeapSize / 1048576 : null,
    longTasks: long.length,
    longTotal: long.reduce((s, e) => s + e[1], 0),
    longest: long.slice().sort((a, b) => b[1] - a[1]).slice(0, 8),
    loading: document.querySelector('#loading')?.textContent ?? null,
    gl: gl0 && Object.fromEntries(Object.keys(gl0).map((k) => [k, Math.round((window.__gl[k] - gl0[k]) / Math.max(1, frames))])),
    tiles: scene?.globe?._surface?._tilesToRender?.length ?? null,
    commands: scene?.frameState?.commandList?.length ?? null,
    layers: scene?.imageryLayers?.length ?? null,
    perLayer: (() => {
      const tiles = scene?.globe?._surface?._tilesToRender ?? [];
      const layers = scene?.imageryLayers?._layers ?? [];
      const count = new Map(); const hist = {}; const empty = new Map();
      let textures = 0;
      for (const tile of tiles) {
        let n = 0;
        for (const ti of tile.data?.imagery ?? []) {
          // What Cesium itself skips when it draws the tile.
          const im = ti.readyImagery; if (!im || im.imageryLayer.alpha === 0) continue;
          n += 1;
          count.set(im.imageryLayer, (count.get(im.imageryLayer) ?? 0) + 1);
          const t = im.textureWebMercator ?? im.texture;
          if ((t?.width ?? 2) <= 1) empty.set(im.imageryLayer, (empty.get(im.imageryLayer) ?? 0) + 1);
        }
        textures += n; hist[n] = (hist[n] ?? 0) + 1;
      }
      return { textures, hist, rows: layers.map((l, i) => ({ i, tiles: count.get(l) ?? 0, empty: empty.get(l) ?? 0, show: l.show, alpha: typeof l.alpha === 'number' ? +l.alpha.toFixed(3) : 'fn',
        c2a: !!l.colorToAlpha, min: l._minimumTerrainLevel, max: l._maximumTerrainLevel,
        what: (l.imageryProvider?.constructor?.name ?? '?') + ' ' + String(l.imageryProvider?.url ?? l.imageryProvider?._resource?.url ?? l.imageryProvider?._layers ?? l.name ?? '').slice(0, 70) })) };
    })(),
  });
})()`) ?? '{}');
if (profile) {
  const { profile: prof } = (await send('Profiler.stop')).result;
  const save = process.argv[process.argv.indexOf('--profile') + 1];
  if (save && !save.startsWith('--')) (await import('node:fs')).writeFileSync(save, JSON.stringify(prof));
  const self = new Map();
  const dt = prof.timeDeltas; const byId = new Map(prof.nodes.map((n) => [n.id, n]));
  prof.samples.forEach((sid, i) => {
    const f = byId.get(sid).callFrame;
    const key = `${f.functionName || '(anon)'} ${f.url.split('/').pop()}:${f.lineNumber + 1}`;
    self.set(key, (self.get(key) ?? 0) + (dt[i] ?? 0) / 1000);
  });
  console.log('  self time, ms:');
  for (const [k, v] of [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 45)) console.log(`  ${v.toFixed(0).padStart(7)}  ${k}`);
}
if (process.argv.includes('--shaders')) {
  const out = process.argv[process.argv.indexOf('--shaders') + 1];
  const programs = JSON.parse(await evaluate('JSON.stringify(window.__programs ?? [])'));
  if (out && !out.startsWith('--')) (await import('node:fs')).writeFileSync(out, JSON.stringify(programs));
  const ms = programs.reduce((s, p) => s + p.ms, 0);
  const distinct = new Set(programs.map((p) => p.vs + p.fs)).size;
  console.log(`  shader programs linked: ${programs.length} (${distinct} different), ${Math.round(ms)} ms on the main thread`);
}
const rows = [...groups.entries()].sort((a, b) => b[1].gz - a[1].gz);
const total = rows.reduce((s, [, g]) => ({ n: s.n + g.n, raw: s.raw + g.raw, gz: s.gz + g.gz }), { n: 0, raw: 0, gz: 0 });
if (json) {
  console.log(JSON.stringify({ where, ready, total, rows, page }));
} else {
  const mb = (b) => (b / 1048576).toFixed(2).padStart(7);
  console.log(`${where}  (${mobile ? 'tablet' : 'desktop'}, ${settle} s after ready)`);
  console.log(`  __fly ready after ${ready} ms`);
  // Seen once: every file fetched twice and a globe with no imagery on it.
  if (loads > 1) console.log(`  WARNING: the page loaded ${loads} times; the figures below are of a start cut short`);
  console.log('  requests   raw MB  wire MB  what');
  for (const [k, g] of rows) console.log(`  ${String(g.n).padStart(8)} ${mb(g.raw)} ${mb(g.gz)}  ${k}`);
  console.log(`  ${String(total.n).padStart(8)} ${mb(total.raw)} ${mb(total.gz)}  total`);
  if (process.argv.includes('--layers')) { console.log(`  imagery textures on drawn tiles: ${page.perLayer.textures}, tiles by texture count ${JSON.stringify(page.perLayer.hist)}`); for (const r of page.perLayer.rows) console.log(`   ${String(r.i).padStart(2)} tiles ${String(r.tiles).padStart(4)} (1 px: ${String(r.empty).padStart(3)}) show ${r.show} alpha ${r.alpha} c2a ${r.c2a} lv ${r.min ?? ''}-${r.max ?? ''} ${r.what}`); }
  if (process.argv.includes('--console')) for (const line of said) console.log(`  ${line}`);
  console.log(`  globe tiles drawn ${page.tiles}, draw commands ${page.commands}, imagery layers ${page.layers}`);
  if (page.gl) console.log(`  per frame: ${page.gl.draws} draw calls, ${page.gl.binds} texture binds, ${page.gl.uniforms} uniform uploads carrying ${page.gl.values} numbers`);
  console.log(`  main thread per frame: mean ${page.frameMs?.toFixed(2)} ms, median ${page.frameMedian?.toFixed(2)}, p95 ${page.frameP95?.toFixed(2)}`);
  console.log(`  frames/s ${page.fps?.toFixed(1)}, JS heap ${page.heapMB?.toFixed(0)} MB, long tasks ${page.longTasks} (${page.longTotal} ms), longest [start,ms] ${JSON.stringify(page.longest)}`);
}
stop();
process.exit(0);
