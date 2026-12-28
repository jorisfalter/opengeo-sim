#!/usr/bin/env node
// Is the ground asked for again when it did not arrive, and for how long?
//
//   node scripts/test-terrain-retry.mjs
//
// The arithmetic of src/fly/terrainretry.js, without a browser and without
// the network: who is asked again, how often, and when it stops. That the
// page and Cesium do the right thing with it is scripts/test-terrain-load.mjs.
import { persist, retryTerrain, waitAfter } from '../src/fly/terrainretry.js';

let wrong = 0;
const check = (what, got, want) => {
  const good = typeof want === 'function' ? want(got) : got === want;
  console.log(`${good ? 'ok  ' : 'FOUT'}  ${what}: ${got}`);
  if (!good) wrong += 1;
};
const CANCELLED = 4;
const FAILED = 5;
const error = (statusCode) => Object.assign(new Error('nee'), { statusCode });

// A provider that fails the first `times` requests per tile, and a clock that
// only counts what was waited.
function setup(times, { code, fail = () => true, ...options } = {}) {
  const asked = new Map();
  const waits = [];
  const provider = {
    requestTileGeometry(x, y, level, request) {
      const key = `${level}/${x}/${y}`;
      const nth = (asked.get(key) ?? 0) + 1;
      asked.set(key, nth);
      if (options.busy) return undefined;
      if (options.hang && nth <= times) return new Promise(() => {});
      if (nth <= times && fail(key)) {
        if (request) request.state = FAILED;
        return Promise.reject(error(code));
      }
      return Promise.resolve({ key });
    },
  };
  retryTerrain(provider, {
    cancelledState: CANCELLED, silentMs: options.silentMs ?? 1000,
    wait: async (ms) => { waits.push(ms); },
  });
  return { provider, asked, waits };
}
const outcome = (promise) => promise.then((data) => data?.key ?? 'niets', () => 'geweigerd');

console.log('Iemand wacht op een hoogte');
{
  const { provider, asked, waits } = setup(2);
  check('twee keer mis, dan raak', await outcome(provider.requestTileGeometry(1, 2, 14)), '14/1/2');
  check('gevraagd', asked.get('14/1/2'), 3);
  check('pauzes', waits.join(' '), '400 1200');
}
{
  const { provider, asked, waits } = setup(99);
  check('server weg: na een paar keer een nee', await outcome(provider.requestTileGeometry(1, 2, 14)), 'geweigerd');
  check('gevraagd', asked.get('14/1/2'), 4);
  check('en dat duurt seconden', waits.reduce((a, b) => a + b, 0), (ms) => ms > 3000 && ms < 10000);
}
for (const [code, times] of [[404, 1], [403, 1], [429, 2], [503, 2]]) {
  const { provider, asked } = setup(1, { code });
  await outcome(provider.requestTileGeometry(0, 0, 9));
  check(`een ${code}: zo vaak gevraagd`, asked.get('9/0/0'), times);
}
{
  const { provider, asked } = setup(1, { hang: true, silentMs: 20 });
  check('een verzoek dat nooit antwoordt', await outcome(provider.requestTileGeometry(3, 3, 3)), '3/3/3');
  check('gevraagd', asked.get('3/3/3'), 2);
}

console.log('\nDe globe vraagt');
// What GlobeSurfaceTile does: after a rejection it looks at the request. Marked
// as cancelled means ask again next frame, anything else is written off.
async function globe(provider, x, y, level, limit) {
  for (let i = 1; i <= limit; i += 1) {
    const request = { state: 0, cancel() { this.cancelled = true; } };
    const got = await outcome(provider.requestTileGeometry(x, y, level, request));
    if (got !== 'geweigerd') return { got, rounds: i };
    if (request.state !== CANCELLED) return { got: 'afgeschreven', rounds: i };
  }
  return { got: 'vraagt nog steeds', rounds: limit };
}
{
  const { provider } = setup(1);
  check('een wortel-tegel die een keer valt', (await globe(provider, 0, 0, 0, 5)).got, '0/0/0');
}
{
  const { provider, waits } = setup(20);
  const { got, rounds } = await globe(provider, 5, 5, 14, 60);
  check('een lange storing', got, '14/5/5');
  check('in zoveel rondes', rounds, 21);
  check('nooit vaker dan twee keer per minuut als het lang duurt', waits.at(-1), 30000);
}
{
  const { provider, asked } = setup(99, { fail: (key) => key === '14/7/7' });
  let last;
  for (let i = 0; i < 9 && last?.got !== 'afgeschreven'; i += 1) {
    last = await globe(provider, 7, 7, 14, 1);
    await globe(provider, i, 0, 13, 1); // the neighbours do arrive
  }
  check('een kapotte tegel tussen goede wordt losgelaten', last.got, 'afgeschreven');
  check('na zoveel keer', asked.get('14/7/7'), (n) => n >= 5 && n <= 7);
}
{
  const { provider, waits } = setup(1);
  const request = { state: 0 };
  const asking = provider.requestTileGeometry(1, 1, 1, request);
  request.state = CANCELLED;
  check('door Cesium ingetrokken: geen fout van de server', await outcome(asking), 'geweigerd');
  check('en geen pauze', waits.length, 0);
}
{
  const { provider } = setup(0, { busy: true });
  check('geen plek in de wachtrij gaat ongewijzigd door', provider.requestTileGeometry(1, 1, 1, {}), undefined);
}

console.log('\nDe lijst van de server');
{
  let asked = 0;
  const said = [];
  const waits = [];
  const got = await persist(async () => { asked += 1; if (asked < 4) throw error(); return 'lijst'; }, {
    tries: 12, onWait: (n) => said.push(n), wait: async (ms) => { waits.push(ms); },
  });
  check('komt alsnog', got, 'lijst');
  check('en elke keer is het gezegd', said.join(' '), '1 2 3');
  check('pauzes', waits.join(' '), '400 1200 3600');
}
{
  const got = await persist(() => Promise.reject(error()), { tries: 3, wait: async () => {} }).catch(() => 'opgegeven');
  check('blijft weg', got, 'opgegeven');
  check('pauze na honderd keer', waitAfter(100), 30000);
}

console.log(wrong ? `\n${wrong} fout` : '\nalles goed');
process.exit(wrong ? 1 : 0);
