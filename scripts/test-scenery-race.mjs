#!/usr/bin/env node
// A city that arrives after the aeroplane has left.
//
//   npm run build && node scripts/test-scenery-race.mjs
//
// `scenery.update` fetches a box when the aeroplane comes within `near`, and
// removes it again when it passes `far`. The removal branch can only find a
// box that has a primitive, and a box that is still being fetched has none —
// so for the two megabytes and the second or two that the fetch takes, there
// is nothing to remove and nothing watching. When it lands it is added
// wherever the aeroplane now is, and only the *next* `update` takes it away.
//
// If there is no next update there is no taking away. randomlander found this
// on a tablet that kept crashing: their stream lands, throws the viewer
// instance away and starts the next flight, so every landing left a city
// behind. Ours never showed it because our page has one viewer for its whole
// life and keeps calling update.
//
// Both directions are checked, because a test that only proves nothing was
// built would pass just as well on a viewer that cannot build anything:
//
//   1. over JFK, the boxes load — the positive control;
//   2. a fetch is started near a box, the aeroplane leaves, and then the
//      updates stop while the fetch is still in the air. Nothing may be
//      standing when it lands.
//
// The second one has to stop the updates, and the first version of this test
// did not. It started the fetch, let the page's own loop carry on, and
// checked eight seconds later — which passed on the unfixed code too, because
// the next update dutifully removed the box again. It was a check that could
// not fail, measuring the one case that was never broken. The flight ending
// is the whole of the bug, so the test has to end the flight: `update` is
// replaced with a no-op the moment the aeroplane has flown away.
import { startChrome } from './lib/chrome.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { inSlices } from '../src/fly/trees.js';

const PORT = 4523;
const CDP = 9833;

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
await once(ws, 'open');
ws.addEventListener('message', (event) => {
  const msg = JSON.parse(event.data);
  if (msg.id && pending.has(msg.id)) {
    const waiting = pending.get(msg.id);
    pending.delete(msg.id);
    waiting(msg);
  }
});
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const n = ++id;
    const timer = setTimeout(() => { pending.delete(n); reject(new Error(`${method} zweeg 120 s`)); }, 120000);
    pending.set(n, (msg) => {
      clearTimeout(timer);
      if (msg.error) reject(new Error(`${method}: ${msg.error.message ?? 'geweigerd'}`));
      else resolve(msg);
    });
    ws.send(JSON.stringify({ id: n, method, params }));
  });
// Answers given in a server's place, for part 4: which requests are caught,
// and what each is told. `answer(n, url)` gets the number of times this rule
// has been asked and returns 'reset' (the connection drops), a status code, or
// nothing for the real answer.
let rules = [];
ws.addEventListener('message', (event) => {
  const msg = JSON.parse(event.data);
  if (msg.method !== 'Fetch.requestPaused') return;
  const { requestId, request } = msg.params;
  const rule = rules.find((r) => r.match.test(request.url));
  let answer = null;
  if (rule) {
    rule.asked += 1;
    answer = rule.answer(rule.asked, request.url) ?? null;
  }
  const done = answer === 'reset'
    ? send('Fetch.failRequest', { requestId, errorReason: 'ConnectionReset' })
    : answer
      ? send('Fetch.fulfillRequest', { requestId, responseCode: answer, body: '' })
      : send('Fetch.continueRequest', { requestId });
  // A page that has navigated away has no request left to answer.
  done.catch(() => {});
});
const rule = (match, answer) => {
  const made = { match, answer, asked: 0 };
  rules.push(made);
  return made;
};
const evaluate = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) {
    throw new Error(r.result.exceptionDetails.exception?.description ?? 'fout in de pagina');
  }
  return r.result?.result?.value;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function open(query) {
  await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/fly.html?${query}` });
  for (let i = 0; i < 120; i += 1) {
    if (await evaluate('!!window.__fly?.scenery')) return;
    await sleep(500);
  }
  throw new Error('de pagina kwam niet op');
}
const state = async () => JSON.parse(await evaluate('JSON.stringify(window.__fly.scenery.state())'));

const fails = [];
const check = (what, got, want) => {
  const good = typeof want === 'function' ? want(got) : got === want;
  console.log(`${good ? 'ok  ' : 'FOUT'}  ${what}: ${got}`);
  if (!good) fails.push(what);
};

// 0. Trees go into the ground a slice at a time, and the slicing is plain
//    arithmetic on a clock, so it is checked here against a clock that is
//    not real: every tree costs one millisecond, and the next slice comes
//    `gap` milliseconds after the last. Planting a box in one go held the
//    page for two seconds per town (measured at Chambéry); what has to stay
//    true is that no slice is longer than its allowance plus one tree.
{
  const run = (count, { gap = 16, cost = () => 1, stopAfter = Infinity } = {}) => {
    let clock = 0;
    const queue = [];
    const seen = [];
    let tally = null;
    tally = inSlices(Array.from({ length: count }, (_, i) => i), (i) => {
      seen.push(i);
      clock += cost(i);
    }, {
      now: () => clock,
      schedule: (next) => queue.push(next),
      // Null during the first slice, which runs before inSlices returns.
      alive: () => !tally || tally.slices < stopAfter,
    });
    let turns = 0;
    while (queue.length && turns < 100000) {
      clock += gap;
      queue.shift()();
      turns += 1;
    }
    return { tally, seen, clock };
  };
  const smooth = run(1000);
  check('bomen: alle duizend geplant', smooth.tally.done, 1000);
  check('bomen: in volgorde', smooth.seen.every((v, i) => v === i), true);
  check('bomen: vier milliseconde per keer bij 60 beelden', smooth.tally.longest, 4);
  check('bomen: dus in 250 keer', smooth.tally.slices, 250);
  check('bomen: klaar gemeld', smooth.tally.finished, true);
  const slow = run(1000, { gap: 1000 });
  check('bomen: een trage pagina krijgt meer per keer, maar nooit meer dan 12 ms', slow.tally.longest, 12);
  const medium = run(1000, { gap: 40 });
  check('bomen: een vijfde van de tijd bij 25 beelden', medium.tally.longest, 8);
  const lump = run(10, { cost: (i) => (i === 3 ? 70 : 1) });
  check('bomen: een dure boom houdt de rest niet tegen', lump.tally.done, 10);
  check('bomen: en kost alleen zichzelf', lump.tally.longest, (ms) => ms >= 70 && ms <= 74);
  const felled = run(1000, { stopAfter: 3 });
  check('bomen: een opgeruimd vak plant niet verder', felled.tally.done, 12);
  check('bomen: en meldt zich af', felled.tally.finished, true);
  const none = run(0);
  check('bomen: niets te planten is meteen klaar', none.tally.finished && none.tally.slices === 0, true);
}

await send('Page.enable');
await send('Runtime.enable');

// 1. The positive control. Over JFK the boxes must actually arrive, or every
//    "nothing was built" below means nothing.
await open('lat=40.65&lon=-73.78&alt=1500&fdm=simple');
let over = await state();
for (let i = 0; i < 60 && over.built === 0; i += 1) {
  await sleep(1000);
  over = await state();
}
check('vakken geregistreerd', over.registered, (n) => n > 0);
check('boven JFK gebouwd', over.built, (n) => n > 0);
check('en er staan gebouwen', over.buildings, (n) => n > 0);
// The trees of those boxes are on their way and not all there yet: that they
// arrive in more than one go is the point. Not waited to the end — a
// software renderer gives planting twelve milliseconds a frame — only until
// it has visibly been at it more than once.
for (let i = 0; i < 90 && (over.treeSlices < 3 || over.trees === 0); i += 1) {
  await sleep(1000);
  over = await state();
}
check('en er worden bomen geplant', over.trees, (n) => n > 0);
check('niet meer dan er gevraagd zijn', over.trees <= over.treesWanted, true);
check('in meer dan een keer', over.treeSlices, (n) => n >= 3);

// 1b. `destroy()` is the half randomlander asked for, and the rest of this
//     test never touches it: it mimics a thrown-away viewer by silencing
//     `update`, which exercises the guard and not the sweep. A typo in there
//     — removing `area.windows` instead of `area.windows.points`, forgetting
//     the trees — would ship green. Found by review.
await evaluate('window.__fly.scenery.destroy()');
const swept = await state();
check('na destroy() niets meer gebouwd', swept.built, 0);
check('en geen gebouwen meer', swept.buildings, 0);
check('en Nederland is weg', swept.dutch, false);
check('en de bomen ook', swept.trees + swept.treesWanted, 0);

// 2. The race, as it actually happens: near a box, then away from it, then
//    the flight ends with the fetch still in the air.
await open('lat=25.0&lon=10.0&alt=3000&fdm=simple');
// `registerAll()` is not awaited by main.js, so a page that answers
// `window.__fly.scenery` may still have an empty list of boxes — and then
// `update` starts no fetch at all and every "nothing was built" below is true
// for the wrong reason. Measured: the first run of this check read 0. Found
// by review, and it was right.
let desert = await state();
for (let i = 0; i < 60 && desert.registered === 0; i += 1) {
  await sleep(500);
  desert = await state();
}
check('vakken geregistreerd', desert.registered, (n) => n > 0);
check('boven de Sahara niets gebouwd', desert.built, 0);
await evaluate(`(() => {
  const sc = window.__fly.scenery;
  sc.update(40.65, -73.78, 0);   // near JFK: the fetch starts
  sc.update(25.0, 10.0, 0);      // and the aeroplane has gone again
  sc.update = () => {};          // flight over, viewer thrown away
  return true;
})()`);
// Until the fetch has actually landed — ten megabytes of JFK, Brooklyn,
// Queens, Midtown and Lower Manhattan, over a software renderer that is also
// drawing. A fixed wait would have made this a check that cannot fail again:
// a box still in the air counts zero built and zero buildings on the broken
// code just as happily as on the fixed code. `loading` is the number still in
// the air, and nought of it is the only moment the question can be asked.
// Found by review.
let after = await state();
for (let i = 0; i < 120 && after.loading > 0; i += 1) {
  await sleep(500);
  after = await state();
}
check('alle vakken geland', after.loading, 0);
check('en na de gestaakte vlucht nog steeds niets', after.built, 0);
check('en nog steeds geen gebouwen', after.buildings, 0);
check('en niets gaf een fout', after.failed, 0);

// 3. A box that brings its own buildings, asked for by randomlander: as an
//    object, and as a function that is only asked once the box is near.
await open('lat=25.0&lon=10.0&alt=3000&fdm=simple');
const own = JSON.parse(await evaluate(`(async () => {
  const sc = window.__fly.scenery;
  const house = (lat, lon) => ({ p: [[lat, lon], [lat, lon + 2e-4], [lat + 2e-4, lon + 2e-4], [lat + 2e-4, lon]], h: 12, g: 300 });
  const asked = [];
  const real = window.fetch;
  window.fetch = (url, ...rest) => { if (/scenery\\/eigen/.test(String(url))) asked.push(url); return real(url, ...rest); };
  let calls = 0;
  sc.register('eigen-data', [25.0, 10.0, 25.01, 10.01], { data: { buildings: [house(25.001, 10.001)] } });
  sc.register('eigen-functie', [25.0, 10.0, 25.01, 10.01], { data: async () => { calls += 1; return { buildings: [house(25.002, 10.002), house(25.003, 10.003)], forest: [] }; } });
  sc.register('eigen-ver', [-25.0, 10.0, -24.9, 10.1], { data: () => { calls += 100; return { buildings: [] }; } });
  for (let i = 0; i < 60 && sc.state().buildings < 3; i += 1) { sc.update(25.0, 10.0, 0); await new Promise((r) => setTimeout(r, 250)); }
  return JSON.stringify({ ...sc.state(), calls, asked: asked.length });
})()`));
check('eigen data gebouwd', own.built, 2);
check('met alle drie de gebouwen', own.buildings, 3);
check('de functie is een keer gevraagd, de verre niet', own.calls, 1);
check('en niets opgehaald', own.asked, 0);
check('en niets mislukt', own.failed, 0);

// 4. A download that does not arrive. Every box used to be one plain request:
//    reset once, and the town was written off until the page was reloaded —
//    and the list of boxes was one request as well, so one reset there and
//    not a single baked town on earth was built that session. Measured before
//    the change with exactly the answers below: 0 boxes registered in 4a; in
//    4b three boxes failed and none of them was ever asked for again.
await send('Fetch.enable', {
  patterns: [{ urlPattern: '*/scenery/*' }, { urlPattern: '*/gebouwen/3dtiles?f=json' }],
});
// Past the service worker: it keeps PDOK's answers (public/sw.js) and asks
// for them itself, where the rules below cannot reach.
await send('Network.enable');
await send('Network.setBypassServiceWorker', { bypass: true });

// The page of the part before is still flying and still asking; it must not
// be the one that uses up the answers meant for the next.
const leave = async () => {
  await send('Page.navigate', { url: 'about:blank' });
  await sleep(1000);
};

// 4a. The list is reset once, and comes the second time.
await leave();
rules = [];
const list = rule(/scenery\/boxes\.json/, (n) => (n === 1 ? 'reset' : null));
await open('lat=40.65&lon=-73.78&alt=1500&fdm=simple');
// By the clock and not by the count: a software renderer takes seconds over
// one question to the page.
let listed = await state();
for (const until = Date.now() + 30000; Date.now() < until && listed.registered === 0;) {
  await sleep(500);
  listed = await state();
}
check('de lijst is een keer afgebroken', list.asked >= 1, true);
check('en toch zijn de vakken geregistreerd', listed.registered, (n) => n > 0);
check('na twee vragen', list.asked, 2);

// 4b. Three of the five boxes around JFK, each failing its own way:
//     - jfk: reset, then a 503, then there — inside the first five seconds;
//     - queens: reset four times, which is all of those tries, so it has
//       to be asked again later;
//     - brooklyn: a 404. That is an answer; it is not asked twice, and the
//       building stream may have the place.
await leave();
rules = [];
const jfk = rule(/scenery\/jfk\.json/, (n) => (n === 1 ? 'reset' : n === 2 ? 503 : null));
const queens = rule(/scenery\/queens\.json/, (n) => (n <= 4 ? 'reset' : null));
const brooklyn = rule(/scenery\/brooklyn\.json/, () => 404);
await open('lat=40.65&lon=-73.78&alt=1500&fdm=simple');
let hit = await state();
let waited = 0;
for (const until = Date.now() + 150000; Date.now() < until && hit.built < 4;) {
  await sleep(500);
  hit = await state();
  waited = Math.max(waited, hit.waiting ?? 0);
}
check('jfk staat er na drie vragen', jfk.asked, 3);
check('queens is een kwartminuut later opnieuw gevraagd', queens.asked, 5);
check('en stond in de tussentijd te wachten', waited, (n) => n >= 1);
check('vier van de vijf vakken staan', hit.built, 4);
check('brooklyn is een keer gevraagd', brooklyn.asked, 1);
check('en is het enige dat is afgeschreven', hit.failed, 1);
const left = JSON.parse(await evaluate('JSON.stringify(window.__fly.scenery.owned().boxes)'));
check('en is aan de stroom gelaten', left.some(([s, w]) => s === 40.63 && w === -74.02), false);

// 4c. The Netherlands is one stream from PDOK, opened by one request. Only
//     asked when PDOK answers at all today: it is somebody else's server.
await leave();
rules = [];
const pdokUp = await fetch('https://api.pdok.nl/kadaster/3d-basisvoorziening/ogc/v1/collections/gebouwen/3dtiles?f=json', {
  signal: AbortSignal.timeout(15000),
}).then((res) => res.ok, () => false);
if (pdokUp) {
  const pdok = rule(/gebouwen\/3dtiles\?f=json$/, (n) => (n === 1 ? 'reset' : null));
  await open('lat=52.31&lon=4.76&alt=1500&fdm=simple');
  let dutch = await state();
  for (const until = Date.now() + 90000; Date.now() < until && !dutch.dutch;) {
    await sleep(500);
    dutch = await state();
  }
  check('PDOK is een keer afgebroken', pdok.asked >= 1, true);
  check('en Nederland staat er toch', dutch.dutch, true);
  const nl = JSON.parse(await evaluate('JSON.stringify(window.__fly.scenery.owned().netherlands)'));
  check('en is niet aan de stroom gegeven', nl, true);

  // 4d. And PDOK down for good. Before the change there was a new request
  //     the moment the last one had failed, for as long as the outage
  //     lasted (5 in the seconds this part takes, where 4 is now the end of
  //     it), and whenever one got through the country was drawn twice: in
  //     4c the tileset stood and the stream had been given the country too.
  await leave();
  rules = [];
  const down = rule(/gebouwen\/3dtiles\?f=json$/, () => 'reset');
  await open('lat=52.31&lon=4.76&alt=1500&fdm=simple');
  let given = true;
  for (const until = Date.now() + 60000; Date.now() < until && given;) {
    await sleep(500);
    given = JSON.parse(await evaluate('JSON.stringify(window.__fly.scenery.owned().netherlands)'));
  }
  check('PDOK weg: Nederland gaat naar de stroom', given, false);
  await sleep(8000);
  check('na vier vragen, en daarna geen enkele meer', down.asked, 4);
  check('en er staat geen tweede Nederland', (await state()).dutch, false);
} else {
  console.log('--    PDOK antwoordt nu niet: de Nederlandse stroom is niet getest');
}
await send('Fetch.disable');

stop();
if (fails.length) {
  console.error(`\n${fails.length} van de controles faalde.`);
  process.exit(1);
}
console.log('\nAlles goed.');
process.exit(0);
