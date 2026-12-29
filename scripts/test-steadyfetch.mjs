#!/usr/bin/env node
// Does one dropped request still cost a town its houses?
//
//   npm run test:steadyfetch      # seconds, no network but this machine's own
//
// Against a server on this machine that resets, stalls, cuts off and refuses,
// because those are what a connection does and a made-up `fetch` is not:
//
//   1. steadyFetch: what is asked again, what is an answer, what an asker that
//      gave up costs, and that it does give up in the end;
//   2. every layer that reads map tiles on demand, as its worker makes it
//      (no arguments), with the first request for the service's list dropped
//      and after that the first request for the tile: the tile arrives;
//   3. the painted roads, which must fail at once instead (imageryretry.js).
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createSteadyFetch, WAITS_MS } from '../src/fly/steadyfetch.js';
import { createLoader, findArchives } from '../src/fly/buildingtiles.js';
import { createCarLoader } from '../src/fly/cartiles.js';
import { createStrokeSource } from '../src/fly/groundpaint.js';
import { createPylonLoader } from '../src/fly/pylontiles.js';
import { createRoadReader } from '../src/fly/roadread.js';
import { createRoadSource } from '../src/fly/roadtiles.js';
import { createSkylineLoader } from '../src/fly/skylinetiles.js';
import { createStreetLoader } from '../src/fly/streettiles.js';
import { createTreeLoader } from '../src/fly/treetiles.js';
import { openPMTiles } from '../src/fly/vectortile.js';
import { createSockGround } from '../src/fly/windsockground.js';

let failures = 0;
const check = async (name, fn) => {
  try {
    await fn();
    console.log(`ok    ${name}`);
  } catch (error) {
    failures += 1;
    console.log(`FAIL  ${name}\n      ${error.message}`);
  }
};

// ---- A server that does what it is told, one instruction per request.
let script = [];
let calls = 0;
const server = createServer((req, res) => {
  const act = script[Math.min(calls, script.length - 1)];
  calls += 1;
  if (act === 'reset') req.socket.destroy();
  else if (act === 'silent') { /* nobody answers */ } else if (act === 'cut') {
    res.writeHead(200, { 'content-length': 100 });
    res.write('half');
    setTimeout(() => req.socket.destroy(), 20);
  } else if (act === 'slow') {
    // Six pieces, 60 ms apart: longer in all than the limit, never silent.
    res.writeHead(200);
    let n = 0;
    const timer = setInterval(() => { res.write('x'); if ((n += 1) === 6) { clearInterval(timer); res.end(); } }, 60);
  } else {
    res.writeHead(act, { 'content-type': 'text/plain' });
    res.end(act === 204 ? undefined : 'body');
  }
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const url = `http://127.0.0.1:${server.address().port}/`;

const waits = [];
const steady = createSteadyFetch({ silentMs: 200, wait: async (ms) => { waits.push(ms); } });
const play = (...acts) => { script = acts; calls = 0; waits.length = 0; };

await check('a reset, an answer cut off halfway, silence and a 503 are asked again', async () => {
  play('reset', 'cut', 'silent', 503, 200);
  const res = await steady(url);
  assert.equal(await res.text(), 'body');
  assert.equal(res.headers.get('content-type'), 'text/plain');
  assert.equal(calls, 5);
  assert.deepEqual(waits, WAITS_MS);
});

await check('206, 204, 404, 410 and 429 are answers: asked once, status kept', async () => {
  for (const status of [206, 204, 404, 410, 429]) {
    play(status);
    assert.equal((await steady(url)).status, status);
    assert.equal(calls, 1, `${status} asked ${calls} times`);
  }
});

await check('a slow answer that keeps coming is not cut off', async () => {
  play('slow');
  assert.equal(await (await steady(url)).text(), 'xxxxxx');
  assert.equal(calls, 1);
});

await check('it gives up: five tries, then the error or the last answer', async () => {
  play('reset');
  await assert.rejects(steady(url), TypeError);
  assert.equal(calls, 5);
  play('silent');
  await assert.rejects(steady(url), /no answer/);
  play(500);
  assert.equal((await steady(url)).status, 500);
  assert.equal(calls, 5);
});

await check('an asker that gives up stops it at once, also in a pause', async () => {
  const real = createSteadyFetch({ waits: [60000] });
  for (const act of ['silent', 'reset']) {
    play(act);
    const control = new AbortController();
    setTimeout(() => control.abort(), 50);
    const began = Date.now();
    await assert.rejects(real(url, { signal: control.signal }), { name: 'AbortError' });
    assert.ok(Date.now() - began < 5000);
    assert.equal(calls, 1);
  }
});
server.closeAllConnections();
server.close();

// ---- The layers, through the global fetch their defaults use. `drop` says
// which request is lost; the pauses are the real ones, 0.4 s each.
const varint = (n) => { const out = []; while (n >= 128) { out.push((n % 128) | 128); n = Math.floor(n / 128); } out.push(n); return out; };
// The smallest PMTiles archive that has every tile, all of them empty layers:
// header, one directory entry that runs over all of them, one tile.
const tile = Uint8Array.from([0x1a, 10, 0x78, 2, 0x0a, 5, ...new TextEncoder().encode('empty')]);
function archive() {
  const root = [1, 0, ...varint(2 ** 40), ...varint(tile.length), 1];
  const bytes = new Uint8Array(16384);
  bytes.set(new TextEncoder().encode('PMTiles'));
  bytes[7] = 3;
  const view = new DataView(bytes.buffer);
  view.setUint32(8, 127, true);
  view.setUint32(16, root.length, true);
  view.setUint32(56, 8192, true);
  bytes.set([1, 1, 1, 0, 14], 97);
  bytes.set(root, 127);
  bytes.set(tile, 8192);
  return bytes;
}
const LISTS = {
  'https://stac.overturemaps.org/catalog.json': { links: [{ rel: 'child', href: './2026-01-01.0/catalog.json' }] },
  'https://tiles.openfreemap.org/planet': { tiles: ['https://tiles.test/{z}/{x}/{y}.pbf'] },
};
const isList = (address) => address in LISTS;
const bare = globalThis.fetch;

/** Runs `ask` with the first request that matches `drop` lost; the lost ones. */
async function losing(drop, ask) {
  const lost = [];
  globalThis.fetch = async (address, init = {}) => {
    if (!lost.length && drop(address)) {
      lost.push(address);
      throw new TypeError('Failed to fetch');
    }
    if (isList(address)) return Response.json(LISTS[address]);
    const range = /bytes=(\d+)-(\d+)/.exec(init.headers?.Range ?? '');
    if (range) return new Response(archive().slice(Number(range[1]), Number(range[2]) + 1), { status: 206 });
    return new Response(tile);
  };
  try {
    await ask();
  } finally {
    globalThis.fetch = bare;
  }
  return lost;
}

const at = { x: 8374, y: 5413 };
const field = { ident: 'TEST', lat: 52, lon: 4, runways: [{ leLat: 52, leLon: 4, heLat: 52.01, heLon: 4.01, lengthFt: 4000, widthFt: 100 }] };
const LAYERS = {
  buildings: () => createLoader({ photo: null }).load({ z: 14, ...at, cap: 10 }),
  pylons: () => createPylonLoader().load({ x: 4187, y: 2706 }),
  lamps: () => createStreetLoader().load({ z: 14, ...at, cap: 10 }),
  skyline: () => createSkylineLoader().load({ z: 14, ...at, cap: 10 }),
  trees: () => createTreeLoader({ canopy: null }).load({ z: 14, ...at }),
  cars: () => createCarLoader().load({ z: 14, ...at }),
  windsocks: () => createSockGround()(field),
};
for (const [name, ask] of Object.entries(LAYERS)) {
  await check(`${name}: neither the list nor a tile is lost to one dropped request`, async () => {
    for (const drop of [isList, (address) => !isList(address)]) {
      assert.equal((await losing(drop, ask)).length, 1, 'nothing was dropped');
    }
  });
}
await check('the release list and an archive opened by themselves', async () => {
  const any = () => true;
  assert.equal((await losing(any, () => findArchives())).length, 1);
  assert.equal((await losing(any, () => openPMTiles('https://tiles.test/a.pmtiles').header())).length, 1);
});

// Cesium does not draw ground while a picture of it is on its way: a road tile
// held back for the pauses would be a hole in the ground for as long.
await check('a painted road fails at the first lost request, and is not held back', async () => {
  const roads = {
    streets: () => assert.rejects(createStrokeSource().strokes(14, at.x, at.y)),
    drape: async () => {
      const source = createRoadSource();
      await source.tile(14, at.x, at.y);
      assert.equal(source.stats.failures, 1);
    },
    worker: () => assert.rejects(createRoadReader().load({ url: 'https://tiles.test/1/1/1.pbf', kind: 'drape' })),
  };
  for (const [name, ask] of Object.entries(roads)) {
    const began = Date.now();
    assert.equal((await losing(() => true, ask)).length, 1);
    assert.ok(Date.now() - began < WAITS_MS[0] / 2, `${name} was held back`);
  }
});

console.log(failures ? `\n${failures} failed` : '\nall good');
process.exit(failures ? 1 : 0);
