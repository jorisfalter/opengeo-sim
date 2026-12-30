#!/usr/bin/env node
// The rules of src/fly/imagerypatience.js, without a browser or the network.
//
//   node scripts/test-imagery-patience.mjs
//
// scripts/test-imagery-hang.mjs shows the ground sharpening in the real page
// while a photograph server says nothing; this is the arithmetic behind it,
// on a clock that is turned by hand and with a stand-in for Cesium's queue
// that does the one thing that matters here: it has twelve places per server
// and a place is only free again when its request ends or is taken back.
//
//   1. a server that answers is left exactly as it was;
//   2. without the limit a silent server is asked for twelve tiles and then
//      for nothing, for ever;
//   3. with it, the first twelve fail at the limit and their places are
//      free; the next ones get the short limit, and four of those take the
//      server for down: what waits fails at once, and so does what is asked
//      from then on, without the server hearing of it;
//   4. while it is down the server is asked for one tile per rest, and the
//      rests grow to two minutes;
//   5. the first answer means it is back: `onBack` once, requests go through;
//   6. a 404 is an answer, a dropped connection is not, and neither is a
//      blank tile the provider hands out itself;
//   7. a server that hangs on one tile in five keeps serving the other four,
//      and a slow one with a longer limit loses nothing;
//   8. Cesium's "ask again later" (undefined) is passed on untouched;
//   9. together with imageryretry.js: the global photograph comes back;
//  10. and on a national photograph only a silent tile is made good, not a 404.
import { DOUBT_MS, REST_MS, SILENT_MS, limitImagery, wasSilent } from '../src/fly/imagerypatience.js';
import { retryImagery } from '../src/fly/imageryretry.js';

const fails = [];
const check = (what, got, want) => {
  const good = typeof want === 'function' ? want(got) : got === want;
  console.log(`${good ? 'ok  ' : 'FOUT'}  ${what}: ${got}`);
  if (!good) fails.push(what);
};
// A macrotask, so every promise that can settle has settled.
const tick = () => new Promise((resolve) => setImmediate(resolve));
const PLACES = 12;
// The first tiles wait the long limit, the next ones the short one.
const DOWN_MS = SILENT_MS + DOUBT_MS;

/**
 * A server and Cesium's queue in front of it. `says(key)` is what the server
 * does with a tile: 'picture', 'silent', '404', 'dropped', or a number of
 * milliseconds after which the picture comes. 'blank' is the provider
 * answering by itself.
 */
function world({ says = () => 'picture', limit = true, options = {} } = {}) {
  const w = {
    clock: 0, timers: [], server: [], onWire: 0, mostOnWire: 0, refused: 0, back: 0,
    tiles: new Map(), says,
  };
  const later = (fn, ms) => {
    const timer = { at: w.clock + ms, fn };
    w.timers.push(timer);
    return timer;
  };
  const never = (timer) => {
    const at = w.timers.indexOf(timer);
    if (at >= 0) w.timers.splice(at, 1);
  };
  const provider = {
    requestImage(x, y, level, request) {
      const key = `${level}/${x}/${y}`;
      const what = w.says(key);
      if (what === 'blank') return Promise.resolve({ blank: true });
      // Twelve per server, as scene.js sets it; a request of our own (not
      // `throttled`) goes out regardless, as in Cesium.
      if (request?.throttled && w.onWire >= PLACES) {
        w.refused += 1;
        return undefined;
      }
      if (request) request.url = key; // as Cesium does, before it returns
      w.server.push(key);
      w.onWire += 1;
      w.mostOnWire = Math.max(w.mostOnWire, w.onWire);
      return new Promise((resolve, reject) => {
        const end = (hand, value) => {
          if (request?.done) return;
          if (request) request.done = true;
          w.onWire -= 1;
          hand(value);
        };
        // Taken back: the place is free, and the promise fails as Cesium's does.
        if (request) request.cancel = () => end(reject, new Error('Request cancelled'));
        if (what === 'at once') end(resolve, { key });
        else if (what === 'picture') later(() => end(resolve, { key }), 200);
        else if (what === '404') later(() => end(reject, Object.assign(new Error('404'), { statusCode: 404 })), 200);
        else if (what === 'dropped') later(() => end(reject, new Error('net::ERR_FAILED')), 5);
        else if (typeof what === 'number') later(() => end(resolve, { key }), what);
        // 'silent': nothing, ever.
      });
    },
  };
  if (limit) {
    limitImagery(provider, {
      later, never, onBack: () => { w.back += 1; w.provider.answered?.(); },
      probeRequest: () => ({}),
      ...options,
    });
  }
  w.provider = provider;
  // Cesium: a piece of ground asks for its picture every frame until it has
  // an answer, and once it has failed it is not asked for again.
  w.want = (keys) => { for (const key of keys) if (!w.tiles.has(key)) w.tiles.set(key, 'unasked'); };
  const frame = () => {
    for (const [key, state] of w.tiles) {
      if (state !== 'unasked') continue;
      const [level, x, y] = key.split('/').map(Number);
      const asked = provider.requestImage(x, y, level, { throttled: true });
      if (!asked) continue;
      w.tiles.set(key, 'loading');
      asked.then(
        (image) => w.tiles.set(key, image?.blank ? 'blank' : 'ready'),
        () => w.tiles.set(key, 'failed'),
      );
    }
  };
  w.reload = () => { for (const key of w.tiles.keys()) w.tiles.set(key, 'unasked'); };
  // Turn the clock on, a frame every 100 ms, running whatever falls due.
  w.advance = async (ms) => {
    const end = w.clock + ms;
    while (w.clock < end) {
      frame();
      await tick();
      w.clock += 100;
      for (;;) {
        const due = w.timers.filter((t) => t.at <= w.clock).sort((a, b) => a.at - b.at)[0];
        if (!due) break;
        never(due);
        due.fn();
        await tick();
      }
    }
    frame();
    await tick();
  };
  w.count = (state) => [...w.tiles.values()].filter((s) => s === state).length;
  return w;
}

const tiles = (n, level = 16) => Array.from({ length: n }, (_, i) => `${level}/${i}/7`);

console.log('1. Een dienst die antwoordt');
{
  const w = world();
  w.want(tiles(100));
  await w.advance(5000);
  check('all hundred tiles are on the ground', w.count('ready'), 100);
  check('each asked for once', w.server.length, 100);
  check('and the server is not taken for down', w.provider.patience().down, false);
  check('with nothing given up on', w.provider.patience().silent, 0);
}

console.log('\n2. Zonder de grens: twaalf verzoeken en dan niets meer');
{
  const w = world({ says: () => 'silent', limit: false });
  w.want(tiles(100));
  await w.advance(10 * 60000);
  check('after ten minutes, tiles still waiting', w.count('loading') + w.count('unasked'), 100);
  check('of which the server was asked for', w.server.length, PLACES);
}

console.log('\n3. Met de grens: een dienst die niets zegt')
{
  const w = world({ says: () => 'silent' });
  w.want(tiles(100));
  await w.advance(SILENT_MS - 1000);
  check('before the limit nothing has failed', w.count('failed'), 0);
  check('and twelve are on the wire', w.onWire, PLACES);
  await w.advance(2000);
  check(`at the limit the first twelve have failed (${SILENT_MS / 1000} s)`, w.count('failed'), PLACES);
  check('and the next twelve are on the wire', w.onWire, PLACES);
  check('the server is not yet taken for down', w.provider.patience().down, false);
  await w.advance(DOUBT_MS);
  check(`${DOUBT_MS / 1000} s later all hundred have failed`, w.count('failed'), 100);
  check('the server is taken for down', w.provider.patience().down, true);
  check('every place in the queue is free again', w.onWire, 0);
  check('and the server heard of two dozen tiles, not a hundred', w.server.length, 2 * PLACES);
  w.want(tiles(50, 17));
  await w.advance(1000);
  check('fifty more tiles fail at once', w.count('failed'), 150);
  check('without the server hearing of them', w.server.length, 2 * PLACES);
}

console.log('\n4. Zolang hij plat is: één vraag per rust');
{
  const w = world({ says: () => 'silent' });
  w.want(tiles(100));
  await w.advance(DOWN_MS + 1000);
  const before = w.server.length;
  let most = 0;
  for (let i = 0; i < 600; i += 1) {
    await w.advance(1000);
    most = Math.max(most, w.onWire);
  }
  const asked = w.server.length - before;
  // A rest and then the limit, each time: 30 + 45, 60 + 45, then 120 + 45.
  check('in the next ten minutes the server is asked', `${asked} times`, () => asked >= 3 && asked <= 6);
  check('for different tiles', new Set(w.server.slice(before)).size, asked);
  check('never more than one at a time', most, 1);
  check('and it is still down', w.provider.patience().down, true);
  check('with the rests growing to two minutes', REST_MS[REST_MS.length - 1], 120000);
}

console.log('\n5. Hij is terug');
{
  const w = world({ says: () => 'silent' });
  w.want(tiles(100));
  await w.advance(DOWN_MS + 1000);
  w.says = () => 'picture';
  await w.advance(REST_MS[0] + 1000);
  check('the first question that is answered ends it', w.provider.patience().down, false);
  check('and `onBack` is told, once', w.back, 1);
  w.reload();
  await w.advance(5000);
  check('and all hundred tiles are on the ground', w.count('ready'), 100);
  check('nothing is still on the wire', w.onWire, 0);
}

console.log('\n6. Wat een antwoord is');
{
  // A national layer over the neighbours: every tile a 404.
  const w = world({ says: () => '404' });
  w.want(tiles(100));
  await w.advance(5000);
  check('a server that says 404 to everything is not down', w.provider.patience().down, false);
  check('and every tile failed as before', w.count('failed'), 100);
}
{
  // No connection at all: fails at once, which is imageryretry.js's business.
  const w = world({ says: () => 'dropped' });
  w.want(tiles(100));
  await w.advance(5000);
  check('a dropped connection is not silence', w.provider.patience().silent, 0);
  check('nor a reason to stop asking', w.provider.patience().down, false);
}
{
  // Below a layer's floor providers.js answers blank by itself, in between
  // the tiles the server is asked for. That must not pass for the server
  // speaking.
  const w = world({ says: (key) => (key.startsWith('12/') ? 'blank' : 'silent') });
  w.want(tiles(40));
  for (let i = 0; i < 55; i += 1) {
    w.want([`12/${i}/3`]);
    await w.advance(1000);
  }
  check('blank tiles of our own are handed on', w.count('blank'), 55);
  await w.advance(DOWN_MS - 55000 + 1000);
  check('and do not hide a silent server', w.provider.patience().down, true);
  check('whose tiles have failed', w.count('failed'), 40);
}
{
  // Down, and then the connection goes as well: still down.
  const w = world({ says: () => 'silent' });
  w.want(tiles(20));
  await w.advance(DOWN_MS + 1000);
  w.says = () => 'dropped';
  await w.advance(REST_MS[0] + 1000);
  check('a question that is dropped is not "back"', w.provider.patience().down, true);
  w.says = () => '404';
  await w.advance(REST_MS[1] + 1000);
  check('a question answered with 404 is', w.provider.patience().down, false);
}

{
  // Down, and all that is asked meanwhile is ground below the layer's floor,
  // which is answered blank without the server. The questions must still
  // reach the server.
  const w = world({ says: (key) => (key.startsWith('12/') ? 'blank' : 'silent') });
  w.want(tiles(40));
  await w.advance(DOWN_MS + 1000);
  w.want(Array.from({ length: 30 }, (_, i) => `12/${i}/3`));
  await w.advance(1000);
  w.says = (key) => (key.startsWith('12/') ? 'blank' : 'picture');
  await w.advance(REST_MS[0] + REST_MS[1] + 2000);
  check('blank tiles turned away do not stand in for the server', w.provider.patience().down, false);
}
{
  // Every tile of one level hangs and the rest are fine. Taken for down on
  // the first, the server is heard again through a tile of the second.
  const w = world({ says: (key) => (key.startsWith('16/') ? 'silent' : 'picture') });
  w.want(tiles(40));
  await w.advance(DOWN_MS + 1000);
  check('a server that hangs on all that is asked is down', w.provider.patience().down, true);
  w.want(tiles(40, 17));
  await w.advance(REST_MS[0] + 2000);
  check('until a tile it does answer is put to it', w.provider.patience().down, false);
}

console.log('\n7. Een dienst die op sommige tegels blijft hangen');
{
  // One tile in five is never answered; the rest come. The silent ones fill
  // the queue, and only when they are out of the way are the others heard.
  const w = world({ says: (key) => (Number(key.split('/')[1]) % 5 === 0 ? 'silent' : 'picture') });
  w.want(tiles(100));
  await w.advance(SILENT_MS + DOUBT_MS + SILENT_MS);
  check('the tiles it answers are all on the ground', w.count('ready'), 80);
  check('the ones it hangs on have failed', w.count('failed'), 20);
  check('and the server is not taken for down', w.provider.patience().down, false);
  w.want(tiles(50, 17));
  await w.advance(SILENT_MS + DOUBT_MS + SILENT_MS);
  check('so the next ground gets its photograph too', w.count('ready'), 120);
}
{
  // NAIP: a tile takes up to 51 s, and main.js gives it three times the limit.
  const w = world({ says: () => 51000, options: { silentMs: 3 * SILENT_MS } });
  w.want(tiles(30));
  await w.advance(4 * 60000);
  check('a slow server with a longer limit loses nothing', w.count('ready'), 30);
}

{
  // The page stands still for 50 s (another app, a shader): the wall clock is
  // past the limit, but the page has not waited that long.
  const w = world({ says: () => 55000 });
  w.want(tiles(12));
  await w.advance(1000);
  w.clock += 50000;
  await w.advance(6000);
  check('a page that stood still gives up on nothing', w.provider.patience().silent, 0);
  check('and has its pictures', w.count('ready'), 12);
}

console.log('\n8. "Vraag het later nog eens"');
{
  const w = world();
  w.onWire = PLACES;
  check('undefined is passed on', w.provider.requestImage(1, 2, 3, { throttled: true }), undefined);
  w.onWire = 0;
}

console.log('\n9. Met imageryretry.js erboven: de wereldfoto');
{
  const w = world({ says: () => 'silent' });
  let reloads = 0;
  w.provider._reload = () => { reloads += 1; w.reload(); };
  retryImagery(w.provider, {
    later: (fn, ms) => { w.timers.push({ at: w.clock + ms, fn }); },
    now: () => w.clock,
  });
  w.want(tiles(100));
  await w.advance(DOWN_MS + 1000);
  check('silent tiles are failed tiles to the retry', w.provider.owed(), 100);
  const before = w.server.length;
  await w.advance(5 * 60000);
  const asked = w.server.length - before;
  check('five minutes of silence cost the server', `${asked} requests`, () => asked <= 4);
  // Down for five minutes: the next question is at most a rest away, and
  // the reload follows it at once rather than at the retry's own next probe.
  w.says = () => 'picture';
  await w.advance(REST_MS[2] + SILENT_MS);
  check('once it answers the layer is reloaded', reloads, 1);
  await w.advance(10000);
  check('and all hundred tiles are on the ground', w.count('ready'), 100);
}

{
  // A page that draws a frame a second: a picture can be there before a
  // timer of zero gets its turn. It is still the server's answer.
  const w = world({ says: () => 'silent' });
  w.want(tiles(100));
  await w.advance(DOWN_MS + 1000);
  check('(the server is down)', w.provider.patience().down, true);
  w.says = () => 'at once';
  await w.advance(REST_MS[0] + 1000);
  check('an answer that beats every timer still brings the server back', w.provider.patience().down, false);
}

console.log('\n10. Een landsfoto: alleen wat zweeg is verschuldigd');
{
  // A phone in a tunnel: what is on the wire is never answered, and half a
  // minute later the server answers everything again.
  const w = world({ says: () => 'silent' });
  let reloads = 0;
  w.provider._reload = () => { reloads += 1; w.reload(); };
  retryImagery(w.provider, {
    later: (fn, ms) => { w.timers.push({ at: w.clock + ms, fn }); },
    now: () => w.clock,
    owes: wasSilent,
  });
  w.want(tiles(100));
  await w.advance(30000);
  w.says = () => 'picture';
  await w.advance(SILENT_MS - 30000 + 1000);
  check('the twelve in the tunnel are given up on', w.provider.patience().silent, PLACES);
  await w.advance(5000);
  check('the server, heard again, is not taken for down', w.provider.patience().down, false);
  check('the layer is laid again for them, once', reloads, 1);
  check('and all hundred tiles are on the ground', w.count('ready'), 100);
}
{
  // Over the neighbours every tile is a 404, and that is nothing to make good.
  const w = world({ says: () => '404' });
  let reloads = 0;
  w.provider._reload = () => { reloads += 1; };
  retryImagery(w.provider, {
    later: (fn, ms) => { w.timers.push({ at: w.clock + ms, fn }); },
    now: () => w.clock,
    owes: wasSilent,
  });
  w.want(tiles(100));
  await w.advance(60000);
  check('a 404 is not owed', w.provider.owed(), 0);
  check('nor asked for again', w.server.length, 100);
  check('nor a reason to lay the layer again', reloads, 0);
}

{
  // Below its floor and outside its outline a national layer answers blank by
  // itself (providers.js), and every reload asks for those again. They must
  // not pass for the server answering: each would be a reason to lay the
  // layer again, and after three the silent tiles are nobody's any more.
  const w = world({ says: (key) => (key.startsWith('12/') ? 'blank' : 'silent') });
  let reloads = 0;
  w.provider._reload = () => { reloads += 1; w.reload(); };
  retryImagery(w.provider, {
    later: (fn, ms) => { w.timers.push({ at: w.clock + ms, fn }); },
    now: () => w.clock,
    owes: wasSilent,
    own: w.provider.ownTile,
  });
  w.want([...tiles(40), ...tiles(20, 12)]);
  for (let i = 100; i < 700; i += 1) {
    w.want([`12/${i}/3`]);
    await w.advance(1000);
  }
  check('blank tiles are no reason to lay a silent layer again', reloads, 0);
  w.says = (key) => (key.startsWith('12/') ? 'blank' : 'picture');
  await w.advance(REST_MS[2] + SILENT_MS + 10000);
  check('and once it answers all forty tiles are on the ground', w.tiles.size && tiles(40).filter((k) => w.tiles.get(k) === 'ready').length, 40);
}
{
  // A few tiles go silent just over the border; asked again they are a 404.
  // That settles them: the server must not be asked for them for ever.
  const w = world({ says: () => 'silent' });
  let reloads = 0;
  w.provider._reload = () => { reloads += 1; w.reload(); };
  retryImagery(w.provider, {
    later: (fn, ms) => { w.timers.push({ at: w.clock + ms, fn }); },
    now: () => w.clock,
    owes: wasSilent,
    own: w.provider.ownTile,
  });
  w.want(tiles(3));
  await w.advance(1000);
  w.says = () => '404';
  await w.advance(SILENT_MS + 60000);
  check('a silent tile that turns out a 404 is no longer owed', w.provider.owed(), 0);
  const before = w.server.length;
  await w.advance(10 * 60000);
  check('and not asked for in the next ten minutes', w.server.length - before, 0);
}

if (fails.length) {
  console.error(`\n${fails.length} mislukt: ${fails.join('; ')}`);
  process.exit(1);
}
console.log('\nEen foto waar niemand op antwoordt houdt de grond niet meer op.');
