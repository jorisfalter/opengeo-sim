#!/usr/bin/env node
// Do the streets on the ground come after the street server could not be
// reached?
//
//   npm run build && npm run test:roads:sky [-- --shots /tmp/dir] [--dist dir]
//
// Cesium asks an imagery layer for a picture once, so a street tile that
// failed used to be a town without streets for as long as you stayed there.
// scripts/test-roads.mjs has the rules in node; this is the real page, whose
// reload hook they lean on. Nairobi, which has no national photograph, is
// opened with OpenFreeMap blocked; once both layers have had tiles fail, and
// OUTAGE seconds more, the block is lifted. SETTLE seconds later every piece of
// ground without a picture of streets is asked for its picture once more by
// hand: one that then has streets is ground the page had given up on.
// Counting the streets that are there would not do, since pictures first
// asked for after the outage always came.
//
// The road worker is refused here, so the page reads the tiles itself
// (tileworker.js): the block is on the page's requests, not a worker's.
//
//   npm run test:roads:sky -- --hang
//
// The same, with OpenFreeMap not refusing but never answering, which is how a
// connection dies on a phone: the requests of the outage stay unanswered for
// good, those made after it are answered. Before the roads had a time limit
// (`promptFetch` in steadyfetch.js) no tile of either layer ever failed, and
// no street came after the outage either.
import { startChrome } from './lib/chrome.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, writeFile } from 'node:fs/promises';

const PORT = 4573;
const CDP = 9879;
const OUTAGE = 15;
const SETTLE = 60;
// Only the ground is looked at. Without the rest, and in a small window, the
// page draws fast enough in software to load its tiles within the test.
const BARE = ['sky', 'vol', 'air', 'buildings', 'skyline', 'trees', 'pylons', 'cars', 'tower', 'windsocks',
  'field', 'paving', 'monuments', 'landmarks', 'craftlights', 'citylights', 'streets', 'glow', 'snow', 'optics']
  .map((part) => `${part}=0`).join('&');
const shotsAt = process.argv.indexOf('--shots');
const shots = shotsAt > 0 ? process.argv[shotsAt + 1] : null;
const distAt = process.argv.indexOf('--dist');
const dist = distAt > 0 ? process.argv[distAt + 1] : 'dist';
const hang = process.argv.includes('--hang');

const http = spawn('python3', ['-m', 'http.server', String(PORT), '--directory', dist], {
  stdio: 'ignore',
});
const chrome = startChrome([
    '--headless=new', `--remote-debugging-port=${CDP}`, '--no-sandbox', '--disable-gpu',
    '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--use-gl=angle',
    '--window-size=560,360', 'about:blank',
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

// Pictures of streets on the ground drawn this frame, for both layers: the
// one roaddrape.js makes and the one groundpaintlayer.js makes.
const census = `(() => {
  const { viewer, roads, groundpaint } = window.__fly;
  const count = (layer) => {
    const pictures = new Set();
    viewer.scene.globe._surface.forEachRenderedTile((tile) => {
      for (const piece of tile.data?.imagery ?? []) {
        if (piece.readyImagery?.imageryLayer === layer) pictures.add(piece.readyImagery);
      }
    });
    return pictures.size;
  };
  return JSON.stringify({ drape: count(roads.layer), paint: count(groundpaint.layer) });
})()`;

// The pieces of drawn ground whose picture is marked failed (5), which is
// also how "no street here" is told, and of those the ones that do have
// streets when asked again.
const abandoned = `(async () => {
  const { viewer, roads, groundpaint } = window.__fly;
  const out = {};
  for (const [name, layer] of [['drape', roads.layer], ['paint', groundpaint.layer]]) {
    const empty = new Map();
    viewer.scene.globe._surface.forEachRenderedTile((tile) => {
      for (const { loadingImagery: piece } of tile.data?.imagery ?? []) {
        if (piece?.imageryLayer === layer && piece.state === 5) empty.set([piece.level, piece.x, piece.y].join('/'), piece);
      }
    });
    let missing = 0;
    for (const { x, y, level } of empty.values()) {
      // Undefined is "busy, ask later".
      let asked;
      while (!(asked = layer.imageryProvider.requestImage(x, y, level))) await new Promise((r) => setTimeout(r, 100));
      if (await asked.then(() => true, () => false)) missing += 1;
    }
    out[name] = missing;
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
await send('Page.addScriptToEvaluateOnNewDocument', {
  source: `window.Worker = class extends window.Worker {
    constructor(url, options) {
      if (String(url).includes('roadworker')) throw new Error('no road worker in this test');
      super(url, options);
    }
  };`,
});
// Never answered, unless the asker gives up on it; `__answer()` ends the
// outage for every request made from then on.
if (hang) {
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `(() => {
      const real = window.fetch;
      let out = true;
      window.__answer = () => { out = false; };
      window.fetch = (input, init) => {
        const url = String(input?.url ?? input);
        if (!out || !url.includes('tiles.openfreemap.org')) return real(input, init);
        return new Promise((_, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
        });
      };
    })();`,
  });
} else await send('Network.setBlockedURLs', { urls: ['*tiles.openfreemap.org*'] });
await send('Page.navigate', {
  url: `http://127.0.0.1:${PORT}/fly.html?start=HKJK&time=12:00&vis=40000&coach=0&${BARE}`,
});
for (let i = 0; i < 180 && !(await evaluate('!!window.__fly?.groundpaint')); i += 1) await sleep(1);
if (!(await evaluate('!!window.__fly?.groundpaint'))) bail('niet geladen');

// Waited for rather than slept through: in software the first picture of
// streets is asked for late, and an outage nobody noticed proves nothing.
const failures = async () => JSON.parse(await evaluate(
  'JSON.stringify([window.__fly.roads.state.failures, window.__fly.groundpaint.state.failed])',
));
let failed = await failures();
for (let i = 0; i < 90 && !failed.every((n) => n > 0); i += 1) {
  await sleep(1);
  failed = await failures();
}
await sleep(OUTAGE);
const during = JSON.parse(await evaluate(census));
// How much ground is drawn, and how fine, to set beside another build's: the
// outage should cost the streets and not the ground.
const ground = JSON.parse(await evaluate(`(() => {
  const levels = [];
  window.__fly.viewer.scene.globe._surface.forEachRenderedTile((tile) => levels.push(tile.level));
  return JSON.stringify({ pieces: levels.length, finest: Math.max(0, ...levels) });
})()`));
console.log(`      ground drawn during the outage: ${ground.pieces} pieces, the finest of level ${ground.finest}`);
await shoot('outage');
check('during the outage tiles of both layers failed', failed.join(' and '), failed.every((n) => n > 0));
check('and no streets are on the ground', JSON.stringify(during), during.drape === 0 && during.paint === 0);

if (hang) await evaluate('window.__answer()');
else await send('Network.setBlockedURLs', { urls: [] });
await sleep(SETTLE);
const after = JSON.parse(await evaluate(census));
await shoot('after');
check('after it both layers have streets on the ground', JSON.stringify(after), after.drape > 0 && after.paint > 0);
const missing = JSON.parse(await evaluate(abandoned));
check('and no ground was given up on', JSON.stringify(missing), missing.drape === 0 && missing.paint === 0);

stop();
if (fails.length) {
  console.error(`\n${fails.length} mislukt: ${fails.join('; ')}`);
  process.exit(1);
}
console.log('\nDe straten komen terug na een storing.');
process.exit(0);
