#!/usr/bin/env node
// Does one dropped request still cost the flight?
//
//   node scripts/test-fetchdata.mjs
//
// Found by resetting exactly one request in a real browser. With the airfield
// index reset once, `?start=EHAM` ended on "Could not load the flight: Failed
// to fetch", and a start at Chambéry flew on with no airfield on the map, no
// tower and an empty search box until the page was reloaded — because the
// rejected promise was kept and handed to everyone who asked afterwards. One
// surveyed field's file reset once did the same to every start.
//
// Checked here, without a network:
//
//   1. a request that is reset, answered 502 or cut off halfway is asked
//      again and the data arrives;
//   2. a 404 is an answer, and so is a page of HTML: asked once, told at once;
//   3. it gives up after four tries, with the last error;
//   4. the index, after a load that failed for good, is asked for again by
//      whoever needs it next — and two askers at once share one request;
//   5. the packed index (scripts/pack-airports.mjs) gives back index.json
//      value for value, is the smaller of the two, is read a few milliseconds
//      at a time, and a copy of the site without it, or with a broken one,
//      still gets its airfields from index.json;
//   6. a request that nobody answers, or that stops halfway, is given up on
//      and asked again, and one that is only slow is not.
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { fetchData, retryDelayMs, silenceMs } from '../src/base.js';
import { airportsReady, loadAirports, searchAirports } from '../src/fly/airports.js';
import { firstDifference, packAirports } from './pack-airports.mjs';

let bad = 0;
const is = (what, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) bad += 1;
  console.log(`${ok ? 'ok  ' : 'FOUT'}  ${what}: ${JSON.stringify(got)}${ok ? '' : ` (verwacht ${JSON.stringify(want)})`}`);
};

const ok = (body) => ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) });
const http = (status) => ({ ok: false, status, json: async () => { throw new Error('geen body'); } });
// A body that stops arriving rejects with a TypeError, like a request that never
// started; a body that arrived whole and is not JSON is a SyntaxError.
const cut = { ok: true, status: 200, json: async () => { throw new TypeError('network error'); } };
const html = { ok: true, status: 200, json: async () => JSON.parse('<!doctype html>') };
const reset = () => { throw new TypeError('Failed to fetch'); };

/** A server that gives these answers in turn, and the last one for ever. */
function server(...answers) {
  const waits = [];
  let calls = 0;
  return {
    get calls() { return calls; },
    waits,
    opts: {
      fetchImpl: async () => {
        const answer = answers[Math.min(calls, answers.length - 1)];
        calls += 1;
        return typeof answer === 'function' ? answer() : answer;
      },
      wait: async (ms) => { waits.push(ms); },
    },
  };
}
const outcome = (promise) => promise.then((value) => value, (error) => `fout: ${error.message}`);

is('de wachttijden', [1, 2, 3].map(retryDelayMs), [400, 1200, 3600]);

let s = server(reset, ok({ a: 1 }));
is('verbinding één keer weg: de data komt', await outcome(fetchData('x', s.opts)), { a: 1 });
is('  in twee vragen, na 0,4 s', [s.calls, s.waits], [2, [400]]);

s = server(http(502), http(503), ok({ a: 2 }));
is('502, 503, dan goed', await outcome(fetchData('x', s.opts)), { a: 2 });
is('  in drie vragen', [s.calls, s.waits], [3, [400, 1200]]);

s = server(cut, ok({ a: 3 }));
is('halverwege afgebroken: opnieuw gevraagd', await outcome(fetchData('x', s.opts)), { a: 3 });
is('  in twee vragen', s.calls, 2);

s = server(http(429), ok({ a: 4 }));
is('429 is "nu niet"', [await outcome(fetchData('x', s.opts)), s.calls], [{ a: 4 }, 2]);

s = server(http(404), ok({ a: 5 }));
is('404 is een antwoord', await outcome(fetchData('x', s.opts)), 'fout: HTTP 404');
is('  één vraag, geen wachttijd', [s.calls, s.waits], [1, []]);

s = server(html, ok({ a: 6 }));
const told = await outcome(fetchData('x', s.opts));
is('een hele pagina HTML is ook een antwoord', [/^fout: .*JSON/.test(told), s.calls, s.waits], [true, 1, []]);

s = server(reset);
is('blijft het weg, dan de laatste fout', await outcome(fetchData('x', s.opts)), 'fout: Failed to fetch');
is('  na vier vragen', [s.calls, s.waits], [4, [400, 1200, 3600]]);

// Nobody answers: neither the file nor a failure. Real answers here, with a
// body that comes in pieces, and a limit of 200 ms in place of 10 s.
is('hoe lang een poging stil mag zijn', [1, 2, 3, 4, 5].map(silenceMs), [10000, 20000, 40000, 60000, 60000]);
const signals = [];
const silent = (_, { signal }) => { signals.push(signal); return new Promise(() => {}); };
const text = JSON.stringify({ a: 7, naam: 'Zürich' });
const bytes = new TextEncoder().encode(text);
/** A body in pieces, one every `gapMs`; it stops after `stopAfter` of them and never ends. */
const inPieces = (gapMs, stopAfter = Infinity) => {
  const size = Math.ceil(bytes.length / 6);
  let n = 0;
  return new Response(new ReadableStream({
    async pull(controller) {
      if (n >= stopAfter) return new Promise(() => {});
      await new Promise((resolve) => { setTimeout(resolve, gapMs); });
      controller.enqueue(bytes.slice(n * size, (n + 1) * size));
      n += 1;
      if (n * size >= bytes.length) controller.close();
      return undefined;
    },
  }));
};
const patience = (...answers) => {
  let calls = 0;
  const waits = [];
  return {
    get calls() { return calls; },
    waits,
    opts: {
      silent: () => 200,
      wait: async (ms) => { waits.push(ms); },
      fetchImpl: async (...a) => { calls += 1; return answers[Math.min(calls, answers.length) - 1](...a); },
    },
  };
};
s = patience(silent, () => inPieces(1));
is('niemand antwoordt: opnieuw gevraagd, de data komt', [await outcome(fetchData('x', s.opts)), s.calls, s.waits], [JSON.parse(text), 2, [400]]);
is('  en het stille verzoek is afgebroken', signals[0].aborted, true);
s = patience(() => inPieces(1, 3), () => inPieces(1));
is('halverwege stil: opnieuw gevraagd, en heel', [await outcome(fetchData('x', s.opts)), s.calls], [JSON.parse(text), 2]);
s = patience(() => inPieces(80));
is('traag (480 ms, nooit 200 ms stil): één vraag', [await outcome(fetchData('x', s.opts)), s.calls], [JSON.parse(text), 1]);
s = patience(silent);
const never = await fetchData('x', s.opts).catch((error) => error);
is('blijft het stil: vier vragen, dan een fout die later opnieuw mag', [never.message, never.answered, s.calls], ['no answer', false, 4]);
// The page itself was busy: the answer was in long before anybody could look.
s = patience(() => new Promise((resolve) => {
  setTimeout(() => {
    const until = performance.now() + 500;
    while (performance.now() < until);
    setTimeout(() => resolve(inPieces(1)), 20);
  }, 1);
}));
is('de pagina stond zelf 500 ms stil: dat telt niet', [await outcome(fetchData('x', s.opts)), s.calls], [JSON.parse(text), 1]);

// Which of the two it was, for a caller that can ask again later
// (scenery.js): the server said no, or nothing came through.
const answered = (promise) => promise.then(() => 'gelukt', (error) => error.answered);
is('een 404 is beantwoord', await answered(fetchData('x', server(http(404)).opts)), true);
is('HTML ook', await answered(fetchData('x', server(html).opts)), true);
is('een verbinding die wegblijft niet', await answered(fetchData('x', server(reset).opts)), false);
is('en een server die 503 blijft zeggen ook niet', await answered(fetchData('x', server(http(503)).opts)), false);
is('en een antwoord dat halverwege ophoudt ook niet', await answered(fetchData('x', server(cut).opts)), false);

s = server(ok('tekst'));
is('tekst in plaats van JSON', await outcome(fetchData('x', { ...s.opts, as: 'text' })), '"tekst"');

// The index. One row, in the shape public/airports/index.json has.
const INDEX = {
  airports: [['EHAM', 'Amsterdam Airport Schiphol', 52.3086, 4.7639, -11, 'NL',
    [[52.3004, 4.7834, 52.3314, 4.74, 11329, 148, 'ASP', '06', '24', 0, 0, -11, -12, 1]]]],
};
const asked = [];
const world = (indexAnswers) => {
  let n = 0;
  return {
    at: (path) => path,
    wait: async () => {},
    fetchImpl: async (url) => {
      asked.push(url);
      if (url.endsWith('runwayfixes.json')) return http(404);
      // A copy of the site without the packed index: section 5 has the rest.
      if (url.endsWith('index.pack.json')) return http(404);
      const answer = indexAnswers[Math.min(n, indexAnswers.length - 1)];
      n += 1;
      return typeof answer === 'function' ? answer() : answer;
    },
  };
};
const indexAsks = () => asked.filter((url) => url.endsWith('index.json')).length;

const down = world([reset]);
is('index: de server is weg', await outcome(loadAirports(down)), 'fout: Failed to fetch');
is('  vier keer gevraagd, en niets klaar', [indexAsks(), airportsReady()], [4, false]);
is('  zoeken geeft dan niets, en gooit niet', searchAirports('EHAM'), []);

// The flaky minute is over. Before the fix this was the same rejection again,
// without a single request.
asked.length = 0;
const up = world([http(502), ok(INDEX)]);
const [first, second] = await Promise.all([outcome(loadAirports(up)), outcome(loadAirports(up))]);
is('index: wie daarna vraagt, vraagt de server opnieuw', first?.[0]?.ident, 'EHAM');
is('  twee vragers tegelijk delen één verzoek', [first === second, indexAsks()], [true, 2]);
is('  de correcties ontbreken (404) en dat houdt niets op', airportsReady(), true);
is('  en Schiphol is te vinden', searchAirports('schiphol')[0]?.runways[0]?.leId, '06');
asked.length = 0;
await loadAirports(up);
is('  eenmaal geladen wordt er niets meer gevraagd', asked.length, 0);

// The packed index. The real one, all of it: a format that is right for
// Schiphol and wrong for the one row with half a runway end is not right.
const plainText = readFileSync(new URL('../public/airports/index.json', import.meta.url), 'utf8');
const plain = JSON.parse(plainText);
const packedText = packAirports(plain.airports, plain.source);
is('ingepakt: elke rij komt terug zoals hij erin ging', firstDifference(plain.airports, packedText), null);
is('  en het hele bestand is nog steeds JSON', JSON.parse(packedText).pack, 1);
const gz = (text) => gzipSync(text).length;
const share = gz(packedText) / gz(plainText);
is(`  gecomprimeerd ${(gz(packedText) / 1e6).toFixed(2)} MB tegen ${(gz(plainText) / 1e6).toFixed(2)} MB: hooguit 70 %`, share < 0.7, true);
is('  een rij met een half baaneinde blijft half', firstDifference(
  [['X', 'Half', 1.5, 2.5, 10, 'BR', [[2.5, null, 1.6, 2.6, 2952, 66, 'soft', '05', '23']]]],
  packAirports([['X', 'Half', 1.5, 2.5, 10, 'BR', [[2.5, null, 1.6, 2.6, 2952, 66, 'soft', '05', '23']]]]),
), null);
is('  en een baan die niet volgens het boekje heet houdt zijn naam', firstDifference(
  [['Y', 'Odd', -1, -2, 0, 'US', [[-1.01, -2.01, -0.99, -1.99, 900, 0, 'water', 'N', 'S', 0, 0, null, 12, 1], [-1, -2, -1, -2, 800, 30, 'hard', '09', '27L']]]],
  packAirports([['Y', 'Odd', -1, -2, 0, 'US', [[-1.01, -2.01, -0.99, -1.99, 900, 0, 'water', 'N', 'S', 0, 0, null, 12, 1], [-1, -2, -1, -2, 800, 30, 'hard', '09', '27L']]]]),
), null);

// Each load below is a page of its own: the module keeps the index once it
// has it, so a second copy of the module is a second visitor.
const visitor = async (name) => (await import(`../src/fly/airports.js?${name}`)).loadAirports;
const textOf = (text) => ({ ok: true, status: 200, text: async () => text, json: async () => JSON.parse(text) });
const site = (answers) => {
  const urls = [];
  return {
    urls,
    asks: (ending) => urls.filter((url) => url.endsWith(ending)).length,
    opts: {
      at: (path) => path,
      wait: async () => {},
      fetchImpl: async (url) => {
        urls.push(url);
        const answer = answers[url.split('/').pop()] ?? http(404);
        return typeof answer === 'function' ? answer() : answer;
      },
    },
  };
};

// A clock that moves a millisecond every time it is read, so the slices are
// the same on every machine: the loader may hold the page for six.
let clock = 0;
let pauses = 0;
let longest = 0;
let sinceRest = 0;
const sliced = {
  now: () => {
    clock += 1;
    longest = Math.max(longest, clock - sinceRest);
    return clock;
  },
  pause: async () => {
    pauses += 1;
    sinceRest = clock;
  },
};
let here = site({ 'index.pack.json': textOf(packedText), 'index.json': textOf(plainText) });
const fromPack = await (await visitor('pack'))({ ...here.opts, ...sliced });
is('ingepakt geladen: alle velden', fromPack.length, plain.airports.length);
is('  index.json is niet gevraagd', [here.asks('index.pack.json'), here.asks('/index.json')], [1, 0]);
is(`  in stukjes: ${pauses} keer de pagina aan de beurt, nooit meer dan 7 ms achter elkaar`, [pauses > 1000, longest <= 7], [true, true]);

here = site({ 'index.json': textOf(plainText) });
const fromPlain = await (await visitor('plain'))(here.opts);
is('zonder ingepakt bestand (404): index.json, zelfde velden', [here.asks('/index.json'), JSON.stringify(fromPlain) === JSON.stringify(fromPack)], [1, true]);

here = site({ 'index.pack.json': textOf('<!doctype html><title>front page</title>'), 'index.json': textOf(plainText) });
is('een voorpagina in plaats van het ingepakte bestand: index.json', [(await (await visitor('html'))(here.opts)).length, here.asks('/index.json')], [plain.airports.length, 1]);

here = site({ 'index.pack.json': textOf(packedText.slice(0, packedText.length / 2)), 'index.json': textOf(plainText) });
const warn = console.warn;
console.warn = () => {};
const afterCut = await (await visitor('cut'))(here.opts);
console.warn = warn;
is('een half ingepakt bestand: index.json', [afterCut.length, here.asks('/index.json')], [plain.airports.length, 1]);

here = site({ 'index.pack.json': reset, 'index.json': textOf(plainText) });
is('de server is weg: de fout, en niet nog eens 4 MB gevraagd',
  [await outcome((await visitor('weg'))(here.opts)), here.asks('index.pack.json'), here.asks('/index.json')],
  ['fout: Failed to fetch', 4, 0]);

console.log(bad ? `\n${bad} fout` : '\nalles goed');
process.exit(bad ? 1 : 0);
