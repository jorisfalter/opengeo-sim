// The baked night data, checked without a browser.
//
// `scripts/build-nightscape.mjs` turns an Overpass answer into the lines and
// points a field is lit by. Everything downstream trusts that file: the
// viewer lays lamps along it without looking at whether it makes sense, so a
// bad build is a field with its taxiway lights in the next village and
// nothing to say so.
//
// This is the cheap half of checking that — no network, no WebGL, no terrain,
// so it runs in CI in under a second. The other half, whether the lamps look
// like lamps, is `scripts/shot.mjs` and a pair of eyes.
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const DIR = 'public/fly/nightscape';
const KINDS = new Set(['motorway', 'trunk', 'primary', 'secondary']);
const BOX_M = 4000;
const M_PER_DEG = 111320;

let bad = 0;
const ok = (what, detail = '') => console.log(`  ok  ${what}${detail ? ` — ${detail}` : ''}`);
const fail = (what, detail) => {
  bad += 1;
  console.log(`  XX  ${what}${detail ? ` — ${detail}` : ''}`);
};
const check = (cond, what, detail = '') => (cond ? ok(what, detail) : fail(what, detail));

if (!existsSync(DIR)) {
  console.log(`${DIR} bestaat niet — nog geen veld gebakken.`);
  process.exit(0);
}

const files = readdirSync(DIR).filter((name) => name.endsWith('.json'));
check(files.length > 0, 'er is iets gebakken', `${files.length} velden`);

for (const name of files) {
  const data = JSON.parse(readFileSync(join(DIR, name), 'utf8'));
  console.log(`${data.icao}`);

  const far = (lat, lon) => Math.hypot(
    (lat - data.lat) * M_PER_DEG,
    (lon - data.lon) * M_PER_DEG * Math.cos((data.lat * Math.PI) / 180),
  );
  // Everything has to be inside the box that was asked for, with a little
  // slack for a way that crosses the edge. A coordinate outside it means the
  // latitude and longitude have been swapped somewhere, which is the one
  // mistake in this kind of code that produces a plausible-looking file.
  const slack = BOX_M * 1.6;
  let strays = 0;
  let points = 0;
  const walk = (lat, lon) => {
    points += 1;
    if (far(lat, lon) > slack) strays += 1;
  };
  for (const line of data.taxiways) for (const [lat, lon] of line) walk(lat, lon);
  for (const [lat, lon] of data.holds) walk(lat, lon);
  for (const [lat, lon] of data.floods) walk(lat, lon);
  for (const ring of data.terminals) for (const [lat, lon] of ring) walk(lat, lon);
  for (const [lat, lon] of data.lamps ?? []) walk(lat, lon);
  for (const [lat, lon] of data.obstructions ?? []) walk(lat, lon);
  for (const road of data.roads ?? []) for (const [lat, lon] of road.line) walk(lat, lon);
  check(strays === 0, 'alles ligt bij het veld', `${points} punten, ${strays} erbuiten`);

  check(data.taxiways.every((line) => line.length >= 2),
    'elke taxibaan is een lijn', `${data.taxiways.length} banen`);
  check(data.holds.every(([, , bearing]) => Number.isFinite(bearing) && bearing >= 0 && bearing < 360),
    'elke stoppositie heeft een richting', `${data.holds.length} stuks`);
  check(data.terminals.every((ring) => ring.length >= 3),
    'elke terminal is een vlak', `${data.terminals.length} stuks`);
  check((data.roads ?? []).every((road) => KINDS.has(road.kind)),
    'elke weg is er een met verkeer erop', `${(data.roads ?? []).length} wegen`);
  check((data.roads ?? []).every((road) => road.line.length >= 2),
    'en elke weg is een lijn');

  // A lamp has to be a lamp and not a repeat of the last one: the build reads
  // nodes, and a node read twice is a light twice as bright in one spot.
  const seen = new Set((data.lamps ?? []).map(([lat, lon]) => `${lat},${lon}`));
  check(seen.size === (data.lamps ?? []).length,
    'geen dubbele lantaarns', `${seen.size} van ${(data.lamps ?? []).length}`);

  check((data.obstructions ?? []).every(([, , height]) => height >= 45 && height < 1000),
    'elk obstakel is hoog genoeg om er een lamp op te zetten',
    `${(data.obstructions ?? []).length} stuks`);

  check(typeof data.source === 'string' && /ODbL/.test(data.source),
    'de licentie staat erin', data.source);
}

console.log(bad === 0 ? '\nAlles klopt.' : `\n${bad} keer niet goed.`);
process.exit(bad === 0 ? 0 : 1);
