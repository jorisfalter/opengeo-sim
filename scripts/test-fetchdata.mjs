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
//      whoever needs it next — and two askers at once share one request.
import { fetchData, retryDelayMs } from '../src/base.js';
import { airportsReady, loadAirports, searchAirports } from '../src/fly/airports.js';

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

console.log(bad ? `\n${bad} fout` : '\nalles goed');
process.exit(bad ? 1 : 0);
