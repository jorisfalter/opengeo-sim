#!/usr/bin/env node
// The rules of src/fly/imageryretry.js, without a browser or the network.
//
//   node scripts/test-imagery-retry.mjs
//
// scripts/test-imagery.mjs shows the ground coming back in the real page;
// this is the arithmetic behind it, on a clock that is turned by hand and
// with a stand-in for Cesium that does the one thing that matters here: it
// asks for a tile once, and asks again only when the layer is reloaded.
//
//   1. a failure is still reported to Cesium as a failure;
//   2. during an outage the server is asked for one tile per pause, with the
//      pauses growing to 30 s — not for every tile, and not every frame;
//   3. the first answer reloads the layer, once, and every tile arrives;
//   4. an ordinary tile arriving ends the pause at once;
//   5. a tile the server does not have costs three reloads and then no more;
//   6. a request Cesium cancelled itself is not a failure;
//   7. a connection that keeps dropping requests gets its reloads spaced out;
//   8. a provider without the reload hook is left exactly as it was.
import { PROBE_MS, RELOAD_MS, retryImagery } from '../src/fly/imageryretry.js';

const fails = [];
const check = (what, got, want) => {
  const good = typeof want === 'function' ? want(got) : got === want;
  console.log(`${good ? 'ok  ' : 'FOUT'}  ${what}: ${got}`);
  if (!good) fails.push(what);
};
// A macrotask, so every promise that can settle has settled.
const tick = () => new Promise((resolve) => setImmediate(resolve));

function world(options = {}) {
  const w = {
    up: true, bad: new Set(), asked: [], clock: 0, timers: [],
    cached: new Set(), server: 0, reloaded: 0,
    tiles: new Map(), // what "Cesium" has on the ground: key -> state
  };
  const works = options.works ?? (() => w.up);
  const provider = {
    requestImage(x, y, level) {
      const key = `${level}/${x}/${y}`;
      w.asked.push(key);
      // What arrived once is in the browser's cache and needs no server.
      if (w.cached.has(key)) return Promise.resolve({ key });
      w.server += 1;
      if (works(key) && !w.bad.has(key)) {
        w.cached.add(key);
        return Promise.resolve({ key });
      }
      return Promise.reject(new Error('net::ERR_FAILED'));
    },
  };
  const want = (key) => {
    const [level, x, y] = key.split('/').map(Number);
    w.tiles.set(key, 'loading');
    provider.requestImage(x, y, level, {}).then(
      () => w.tiles.set(key, 'ready'),
      () => w.tiles.set(key, 'failed'),
    );
  };
  if (options.hook !== false) {
    provider._reload = () => {
      w.reloaded += 1;
      for (const key of [...w.tiles.keys()]) want(key);
    };
  }
  retryImagery(provider, {
    later: (fn, ms) => w.timers.push({ at: w.clock + ms, fn }),
    now: () => w.clock,
    ...options.retry,
  });
  // Turn the clock on, running whatever falls due, in order.
  w.advance = async (ms) => {
    const end = w.clock + ms;
    for (;;) {
      await tick();
      w.timers.sort((a, b) => a.at - b.at);
      if (!w.timers.length || w.timers[0].at > end) break;
      const next = w.timers.shift();
      w.clock = next.at;
      next.fn();
    }
    w.clock = end;
    await tick();
  };
  w.want = (x, y, level = 12) => want(`${level}/${x}/${y}`);
  w.count = (state) => [...w.tiles.values()].filter((s) => s === state).length;
  w.provider = provider;
  return w;
}

// 1–3. Ninety tiles asked for with the server away for 64 s.
{
  const w = world();
  w.up = false;
  for (let i = 0; i < 90; i += 1) w.want(i, 0);
  await w.advance(64000);
  check('outage: Cesium is told they failed', w.count('failed'), 90);
  check('outage: all of them are owed', w.provider.owed(), 90);
  // 1 + 2 + 4 + 8 + 15 + 30 = 60 s: six probes in 64 s.
  check('outage: requests in 64 s', w.provider.retried(), 6);
  check('outage: the pauses end at 30 s', PROBE_MS.at(-1), 30000);
  check('outage: a different tile each time', new Set(w.asked.slice(90)).size, 6);
  check('outage: no reload', w.reloaded, 0);
  w.up = true;
  await w.advance(31000);
  check('after it: every tile arrived', w.count('ready'), 90);
  check('after it: one reload', w.reloaded, 1);
  check('after it: nothing is owed', w.provider.owed(), 0);
  // 90 at first, 6 probes that failed, 1 that did not, and the reload: the
  // probed tile is in the cache, the other 89 are fetched.
  check('after it: requests to the server in all', w.server, 90 + 6 + 1 + 89);
  await w.advance(600000);
  check('and then it is quiet', `${w.provider.retried()} probes, ${w.reloaded} reload`, '7 probes, 1 reload');
}

// 4. The connection comes back between two probes, and an ordinary tile
// says so before the next probe is due.
{
  const w = world();
  w.up = false;
  for (let i = 0; i < 20; i += 1) w.want(i, 1);
  await w.advance(40000); // probes at 1, 3, 7, 15, 30 s; the next is at 60 s
  w.up = true;
  w.want(99, 1);
  await w.advance(RELOAD_MS[0] + 10);
  check('a new tile arriving brings the rest back at once', w.count('ready'), 21);
  check('with one reload', w.reloaded, 1);
}

// 5. One tile the server does not have, among tiles it does.
{
  const w = world();
  w.bad.add('12/7/7');
  w.want(7, 7);
  for (let i = 0; i < 40; i += 1) {
    w.want(i, 2);
    await w.advance(5000);
  }
  await w.advance(600000);
  check('a bad tile among good ones stays failed', w.tiles.get('12/7/7'), 'failed');
  check('and the good ones arrive', w.count('ready'), 40);
  check('it costs three reloads', w.reloaded, 3);
  check('and then nothing is owed', w.provider.owed(), 0);
  const before = w.server;
  for (let i = 40; i < 60; i += 1) w.want(i, 2);
  await w.advance(600000);
  check('nor asked for again', w.server - before, 20);
}

// 6. Cancelled by Cesium: its own business.
{
  const w = world({ retry: { cancelled: () => true } });
  w.up = false;
  w.want(1, 3);
  await w.advance(60000);
  check('a cancelled request is not owed', w.provider.owed(), 0);
  check('and nothing is asked for it', w.provider.retried(), 0);
}

// 7. One request in three is dropped, for ever. Tiles keep being asked for,
// as they are in flight.
{
  let n = 0;
  const w = world({ works: () => (n += 1) % 3 !== 0 });
  for (let s = 0; s < 300; s += 1) {
    w.want(s, 6);
    await w.advance(1000);
  }
  // Unspaced this is a reload every 1.4 s: about 200 of them.
  check('a lossy connection: reloads in five minutes', w.reloaded, (r) => r >= 3 && r <= 12);
  check('a lossy connection: most tiles are on the ground', w.count('ready'), (r) => r >= 280);
}

// 8. No hook, no harm.
{
  const w = world({ hook: false });
  w.up = false;
  for (let i = 0; i < 5; i += 1) w.want(i, 8);
  await w.advance(5000);
  w.up = true;
  await w.advance(60000);
  check('without the hook the tiles stay as Cesium left them', w.count('failed'), 5);
  check('and the asking stops', w.provider.owed(), 0);
}

if (fails.length) {
  console.error(`\n${fails.length} mislukt: ${fails.join('; ')}`);
  process.exit(1);
}
console.log('\nEen tegel die niet aankwam wordt opnieuw gevraagd, rustig.');
