#!/usr/bin/env node
// Does the photograph on the ground come back after the imagery server could
// not be reached?
//
//   npm run build && node scripts/test-imagery.mjs [--shots /tmp/dir]
//
// Cesium asks for an imagery tile once. A request that fails marks the tile
// failed, the ground there is drawn from whatever ancestor did arrive, and
// nothing asks again for as long as that piece of ground stays loaded. So a
// few seconds without a connection used to leave squares of blurred ground
// — or of bare globe, when it happened at the start — for the rest of the
// visit to that place. `retryImagery` in src/fly/imageryretry.js puts that
// right; its rules are tested in node by scripts/test-imagery-retry.mjs, and
// this is the test that they work in the real page, against the real
// Cesium, whose reload hook it leans on.
//
// The page is opened at a field whose only photograph is the global
// Sentinel-2 layer, with that server blocked. After OUTAGE seconds the block
// is lifted, and the base layer and the corner map are asked what they hold
// until the ground is back, for SETTLE seconds at most. Before the retry: 90
// tiles failed and still failed,
// none on the ground, a black map. After: none failed, 80-odd on the ground.
import { startChrome } from './lib/chrome.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, writeFile } from 'node:fs/promises';

const PORT = 4561;
const CDP = 9867;
const OUTAGE = 20;
const SETTLE = 150;
const shotsAt = process.argv.indexOf('--shots');
const shots = shotsAt > 0 ? process.argv[shotsAt + 1] : null;

const http = spawn('python3', ['-m', 'http.server', String(PORT), '--directory', 'dist'], {
  stdio: 'ignore',
});
const chrome = startChrome([
    '--headless=new', `--remote-debugging-port=${CDP}`, '--no-sandbox', '--disable-gpu',
    '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--use-gl=angle',
    '--window-size=1280,800', 'about:blank',
  ],
  { stdio: 'ignore' },
);
const stop = () => {
  http.kill();
  chrome.kill();
};
const bail = (error) => {
  console.error(String(error?.message ?? error));
  stop();
  process.exit(1);
};
process.on('unhandledRejection', bail);
process.on('uncaughtException', bail);
process.on('exit', stop);

const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));
async function waitFor(url, tries = 120) {
  for (let i = 0; i < tries; i += 1) {
    try {
      return await (await fetch(url)).json();
    } catch {
      await sleep(0.5);
    }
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
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  }
});
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const n = ++id;
    const timer = setTimeout(() => reject(new Error(`${method}: geen antwoord`)), 120000);
    pending.set(n, (value) => {
      clearTimeout(timer);
      resolve(value);
    });
    ws.send(JSON.stringify({ id: n, method, params }));
  });
const evaluate = async (expression) =>
  (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }))
    .result?.result?.value;
const shoot = async (name) => {
  if (!shots) return;
  await mkdir(shots, { recursive: true });
  const { result } = await send('Page.captureScreenshot', { format: 'png' });
  await writeFile(`${shots}/${name}.png`, Buffer.from(result.data, 'base64'));
};

// What the base layer holds: tiles that are on the ground, tiles that failed
// and are still wanted by a piece of ground, and tiles on their way. And
// whether the corner map, which draws the same server's tiles on a canvas,
// has anything but its background on it.
const census = `(() => {
  const layer = window.__fly.viewer.imageryLayers.get(0);
  const provider = layer.imageryProvider;
  const out = {
    ready: 0, failed: 0, loading: 0,
    probes: provider.retried?.() ?? null, reloads: provider.reloads?.() ?? null,
  };
  // Counted on the ground that is drawn this frame, not in the layer's
  // cache: after a reload the cache no longer lists everything, and a piece
  // of ground that is loaded but out of sight keeps its failed tile until
  // it is next looked at.
  window.__fly.viewer.scene.globe._surface.forEachRenderedTile((tile) => {
    for (const piece of tile.data?.imagery ?? []) {
      const wanted = piece.loadingImagery;
      if ((wanted ?? piece.readyImagery)?.imageryLayer !== layer) continue;
      if (!wanted) out.ready += 1;
      else if (wanted.state === 5) out.failed += 1;
      else out.loading += 1;
    }
  });
  const map = document.querySelector('canvas[data-el="canvas"]');
  if (map) {
    const { data } = map.getContext('2d').getImageData(0, 0, map.width, map.height);
    const seen = new Set();
    for (let i = 0; i < data.length; i += 4 * 97) seen.add((data[i] >> 4) * 256 + (data[i + 1] >> 4) * 16 + (data[i + 2] >> 4));
    out.mapColours = seen.size;
  }
  return JSON.stringify(out);
})()`;

const fails = [];
const check = (what, got, good) => {
  console.log(`${good ? 'ok  ' : 'FOUT'}  ${what}: ${got}`);
  if (!good) fails.push(what);
};

await send('Runtime.enable');
await send('Page.enable');
await send('Network.enable');
await send('Network.setBlockedURLs', { urls: ['*tiles.maps.eox.at*'] });
// Nairobi: no national photograph, so what is on the ground is this layer.
await send('Page.navigate', {
  url: `http://127.0.0.1:${PORT}/fly.html?start=HKJK&time=12:00&vis=40000&coach=0&roads=0`,
});
for (let i = 0; i < 120 && !(await evaluate('!!window.__fly')); i += 1) await sleep(1);
if (!(await evaluate('!!window.__fly'))) bail('niet geladen');

await sleep(OUTAGE);
const during = JSON.parse(await evaluate(census));
console.log('      tijdens de storing', JSON.stringify(during));
await shoot('outage');
check('during the outage no photograph is on the ground', during.ready, during.ready === 0);
check('and tiles have failed', during.failed, during.failed > 0);
// A dropped connection fails in milliseconds; asking every tile again for as
// long as it lasts is thousands of requests a minute at a server in trouble.
check('while the server was asked only a few times', during.probes, during.probes !== null && during.probes <= 8);
// The ground itself must stay: holding failed tiles back instead of
// reporting them took the runway away with the photograph.
const drawn = await evaluate('window.__fly.viewer.scene.globe._surface._tilesToRender.length');
check('and the ground is still drawn', drawn, drawn > 0);

await send('Network.setBlockedURLs', { urls: [] });
// Waited for rather than slept through. The next probe can be 30 s away, and
// without a graphics card the page draws a frame a second and loads tiles at
// that pace; with one it is back within a few seconds.
let after = during;
let took = 0;
for (; took < SETTLE; took += 3) {
  await sleep(3);
  after = JSON.parse(await evaluate(census));
  if (after.reloads >= 1 && after.failed === 0 && after.ready >= 10
    && after.mapColours > during.mapColours + 20) break;
}
console.log(`      ${took + 3} s na de storing`, JSON.stringify(after));
await shoot('after');
check('after it, no tile is still failed', after.failed, after.failed === 0);
check('and the photograph is on the ground', after.ready, after.ready >= 10);
check('with one reload of the layer', after.reloads, after.reloads === 1);
check('and the corner map has a picture again', `${during.mapColours} -> ${after.mapColours} colours`,
  after.mapColours > during.mapColours + 20);

stop();
if (fails.length) {
  console.error(`\n${fails.length} mislukt: ${fails.join('; ')}`);
  process.exit(1);
}
console.log('\nDe grond komt terug na een storing van de beeldserver.');
process.exit(0);
