#!/usr/bin/env node
// Does the ground under the aeroplane come back after the terrain server
// could not be reached?
//
//   node scripts/test-terrain.mjs
//
// `terrain.js` keeps a patch of sampled heights that follows the aeroplane.
// It counted failed patches and stopped asking after five. The frame loop
// asks every frame and a request on a dropped connection fails in
// milliseconds, so five was a fraction of a second: one tunnel on the train,
// one wifi hand-over on a tablet, and nothing sampled the ground again until
// the next start. The aeroplane flew on over the globe's coarse guess — and
// with `?tiles=google`, where the globe is hidden, over the last height it
// had.
//
// Checked here, without a browser and without the network:
//
//   1. an outage does not end sampling: the first patch after it arrives;
//   2. during the outage the server is asked a handful of times, not once a
//      frame;
//   3. a patch that arrives resets the pause, so the next move is immediate;
//   4. a start (`prime`) asks at once, whatever went before;
//   5. a request that never answers at all — the usual way a connection dies
//      on a phone — does not hold up the next one for ever, and if it does
//      answer late it does not replace a newer patch.
import { createTerrainService, retryAfterMs, STALL_MS } from '../src/fly/terrain.js';

const fails = [];
const check = (what, got, want) => {
  const good = typeof want === 'function' ? want(got) : got === want;
  console.log(`${good ? 'ok  ' : 'FOUT'}  ${what}: ${got}`);
  if (!good) fails.push(what);
};

let clock = 0;
let network = 'up';
let asked = 0;
let total = 0;
// What Cesium does: a tile that cannot be fetched leaves its points without
// a height and the promise resolves all the same. `throw` is the other way
// a provider can fail.
const hung = [];
const sample = async (_terrain, points) => {
  asked += 1;
  total += 1;
  // Flat, and a metre higher for every request, so that a height read back
  // says which request it came from.
  const height = 400 + total;
  if (network === 'throw') throw new Error('network is gone');
  if (network === 'hang') await new Promise((resolve) => hung.push(resolve));
  for (const point of points) point.height = network === 'empty' ? undefined : height;
  return points;
};
const errors = [];
const service = createTerrainService({}, { sample, now: () => clock, onError: (e) => errors.push(e) });

// One frame of flight: 16 ms on the clock, one `update`, and room for the
// sampler's promise to settle.
const M = 111320;
const plane = { lat: 45.9, lon: 6.0, agl: 800, speed: 120, heading: Math.PI / 2 };
async function fly(seconds) {
  const frames = Math.round(seconds * 60);
  for (let i = 0; i < frames; i += 1) {
    clock += 1000 / 60;
    plane.lon += (plane.speed / 60) / (M * Math.cos((plane.lat * Math.PI) / 180));
    service.update(plane);
    await null;
    await null;
    await null;
  }
}
const under = () => service.heightAt(plane.lat, plane.lon);

console.log('Verbinding goed');
await fly(1);
check('er is een vak onder het vliegtuig', under() !== null, true);
check('en daar is één keer om gevraagd', asked, 1);

console.log('\nVerbinding weg, één minuut (tegels komen leeg terug)');
network = 'empty';
asked = 0;
await fly(60);
check('het vliegtuig is van het oude vak af', under(), null);
check('mislukte vakken op rij', service.failures, (n) => n >= 5);
check('aanvragen in die minuut (was 5 in 0,1 s, dan nooit meer)', asked, (n) => n >= 5 && n <= 10);

console.log('\nVerbinding terug');
network = 'up';
asked = 0;
await fly(retryAfterMs(99) / 1000 + 0.1);
check('binnen een halve minuut ligt er weer grond onder', under() !== null, true);
check('de teller staat weer op nul', service.failures, 0);
asked = 0;
await fly(60);
check('en het vak volgt het vliegtuig weer', under() !== null, true);
check('met een nieuw vak per paar kilometer', asked, (n) => n >= 2 && n <= 8);

console.log('\nEen server die weigert in plaats van zwijgt');
network = 'throw';
asked = 0;
await fly(60);
check('aanvragen in een minuut', asked, (n) => n >= 5 && n <= 10);
check('de fout is doorgegeven', errors.length, asked);
network = 'up';
await fly(retryAfterMs(99) / 1000 + 0.1);
check('en daarna ligt er weer grond onder', under() !== null, true);

console.log('\nEen nieuwe start wacht nergens op');
network = 'empty';
await fly(20);
network = 'up';
asked = 0;
const height = await service.prime(10, 20);
check('prime vraagt meteen', asked, 1);
check('en geeft de hoogte van die plek', Number.isFinite(height), true);

console.log('\nEen aanvraag die nooit antwoordt');
Object.assign(plane, { lat: 10, lon: 20 });
await fly(1);
network = 'hang';
asked = 0;
await fly(40);
check('er hangt één aanvraag', asked, 1);
await fly(STALL_MS / 1000);
check('een halve minuut later is er een tweede gevraagd', asked, 2);
check('en het vliegtuig is intussen van zijn vak af', under(), null);
network = 'up';
await fly(STALL_MS / 1000 + 1);
check('en met de verbinding terug ligt er weer grond onder', under() !== null, true);
const before = under();
check('er hangen er twee', hung.length, 2);
// The two that hung answer after all, for where the aeroplane was then.
for (const point of hung.splice(0)) point();
// Looked at before the next frame: a frame later a patch put in the wrong
// place has already been asked for again.
for (let i = 0; i < 5; i += 1) await null;
// Higher is newer: an old answer put in place would read lower than before.
check('een antwoord dat te laat komt vervangt het nieuwe vak niet', under() >= before, true);
asked = 0;
await fly(60);
check('en daarna wordt er gewoon verder gevraagd', asked, (n) => n >= 2 && n <= 8);

console.log('\nEen oud vak dat mislukt nadat een nieuwer aankwam');
network = 'hang';
Object.assign(plane, { lat: 30, lon: 30 });
await fly(0.1);
network = 'up';
await service.prime(30, 30);
network = 'empty';
for (const point of hung.splice(0)) point();
for (let i = 0; i < 5; i += 1) await null;
check('telt niet als mislukking', service.failures, 0);
network = 'up';

console.log('\nDe pauze');
check('na de eerste mislukking (ms)', retryAfterMs(1), 500);
check('na de vijfde', retryAfterMs(5), 8000);
check('en nooit langer dan', retryAfterMs(40), 30000);

if (fails.length) {
  console.error(`\n${fails.length} van de controles faalde.`);
  process.exit(1);
}
console.log('\nAlles goed.');
