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
//
// The ground they are laid on is checked here too, against a made-up
// hillside rather than the terrain service: folds a few hundred metres long
// and thirty high, which is Annemasse, and which a 250 m grid cannot follow.
// Whether the real terrain agrees is `scripts/surface-check.mjs`.
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { planGround, ROAD_STEP_M, SURFACE_SLACK_M } from '../src/fly/nightground.js';

import { obstacleHeight } from './lib/obstacle-height.mjs';
import { GeographicTilingScheme } from 'cesium';
import { createNightscape, taxiLamp } from '../src/fly/nightscape.js';
import { CASES, oldLamp, newLamp, picture, runwayLamp } from './measure-taxilamps.mjs';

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

  // A fourth field is the build saying the height is not tagged but
  // estimated; it is `1` or absent, nothing else.
  check((data.obstructions ?? []).every((o) => o.length === 3 || (o.length === 4 && o[3] === 1)),
    'een obstakel is gemeten of als schatting gemerkt',
    `${(data.obstructions ?? []).filter((o) => o[3] === 1).length} geschat`);

  check(typeof data.source === 'string' && /ODbL/.test(data.source),
    'de licentie staat erin', data.source);
}

// The ground. A hillside with folds of about a kilometre and thirty metres
// high, the same everywhere, so each field is tested on relief the grid
// cannot see.
const CAR_ABOVE_M = 0.8;
const STREET_ABOVE_M = 8;
const hill = (lat, lon) => {
  const n = lat * M_PER_DEG;
  const e = lon * M_PER_DEG * Math.cos((lat * Math.PI) / 180);
  return 450 + 30 * Math.sin(n / 150) * Math.cos(e / 170);
};
console.log('De grond onder de lampen');
for (const name of files) {
  const data = JSON.parse(readFileSync(join(DIR, name), 'utf8'));
  const roads = (data.roads ?? []).filter((road) => KINDS.has(road.kind));
  const { spots, finish } = planGround(data, data.lat, data.lon, { roads });
  const at = finish(spots.map(([y, x]) => hill(y, x)));
  if (!at) {
    fail(`${data.icao}: alles heeft een grond`, 'geen oppervlak');
    continue;
  }
  const off = (list, ground) => list.reduce((most, p, i) => Math.max(most,
    Math.abs(ground(i) - SURFACE_SLACK_M - hill(p[0], p[1]))), 0);
  const lampOff = off(data.lamps ?? [], (i) => at.lamps[i]);
  const obstacleOff = off(data.obstructions ?? [], (i) => at.obstructions[i]);
  // A car is read between two road vertices; half way is where that is
  // worst, and it has to stay above the ground it drives on.
  let longest = 0;
  let carLow = Infinity;
  let vertexOff = 0;
  for (const road of at.roads) {
    for (let i = 0; i < road.line.length; i += 1) {
      const [y, x, h] = road.line[i];
      vertexOff = Math.max(vertexOff, Math.abs(h - SURFACE_SLACK_M - hill(y, x)));
      const b = road.line[i + 1];
      if (!b) continue;
      longest = Math.max(longest, Math.hypot((b[0] - y) * M_PER_DEG,
        (b[1] - x) * M_PER_DEG * Math.cos((data.lat * Math.PI) / 180)));
      const my = (y + b[0]) / 2;
      const mx = (x + b[1]) / 2;
      carLow = Math.min(carLow, (h + b[2]) / 2 + CAR_ABOVE_M - hill(my, mx));
    }
  }
  check(at.roads.length === roads.length && at.lamps.length === (data.lamps ?? []).length,
    `${data.icao}: alles heeft een grond`, `${at.probes} probes, raster ${at.gridProbes}`);
  check(lampOff < 1e-6 && obstacleOff < 1e-6,
    `${data.icao}: lantaarns en obstakels staan op hun eigen grond`,
    `${(data.lamps ?? []).length} lantaarns, ${(data.obstructions ?? []).length} obstakels`);
  check(vertexOff < 1e-6 && longest <= ROAD_STEP_M + 0.01 && (!at.roads.length || carLow > 0),
    `${data.icao}: geen auto in de grond`,
    `${at.roads.length} wegen, punten hoogstens ${longest.toFixed(1)} m uit elkaar, `
    + `laagste auto ${Number.isFinite(carLow) ? carLow.toFixed(2) : '-'} m boven de grond`);
}

// And that the hillside is a real test: read off the grid alone, as the town
// was until 24 December 2026, Annemasse's lamps are not on it.
{
  const data = JSON.parse(readFileSync(join(DIR, 'LFLI.json'), 'utf8'));
  const town = [...data.floods, ...data.lamps, ...data.obstructions, ...data.roads.flatMap((r) => r.line)];
  const old = planGround({ ...data, floods: town, lamps: [], obstructions: [] }, data.lat, data.lon, { roads: [] });
  const grid = old.finish(old.spots.map(([y, x]) => hill(y, x)));
  const gone = data.lamps.filter(([y, x]) => grid(y, x) + STREET_ABOVE_M < hill(y, x)).length;
  check(gone > 0, 'het oude raster zou op deze heuvel lantaarns begraven', `${gone} van ${data.lamps.length}`);
  const now = planGround(data, data.lat, data.lon, { roads: data.roads });
  const fresh = now.finish(now.spots.map(([y, x]) => hill(y, x)));
  check(fresh.gridProbes < grid.gridProbes, 'het raster ligt alleen nog over het veld',
    `raster ${grid.gridProbes} → ${fresh.gridProbes} probes`);

  // A probe that failed — its tile did not come — falls back to the grid; and
  // too few answers is no surface at all, so the caller tries again.
  const heights = now.spots.map(([y, x], i) => (i % 7 === 0 ? undefined : hill(y, x)));
  const patchy = now.finish(heights);
  check(patchy !== null && patchy.lamps.every(Number.isFinite)
    && patchy.roads.every((road) => road.line.every(([, , h]) => Number.isFinite(h))),
    'een mislukte probe valt terug op het raster');
  check(now.finish(now.spots.map(() => undefined)) === null, 'en zonder antwoord geen grond');
}

// The heights the build uses when OSM gives none. No browser and no data
// file needed: these are the rules themselves.
console.log('hoogtes');
const sure = (tags, height, estimated, what) => {
  const got = obstacleHeight(tags);
  check(got !== null && Math.abs(got.height - height) < 0.01 && got.estimated === estimated,
    what, got ? `${got.height} m${got.estimated ? ', geschat' : ''}` : 'niets');
};
sure({ man_made: 'mast', height: '120' }, 120, false, 'een getagde hoogte is gemeten');
sure({ man_made: 'tower', height: "300'" }, 91.44, false, 'voeten worden meters');
sure({ man_made: 'tower', height: 'onbekend', 'building:height': '50,5' }, 50.5, false,
  'een onleesbare height valt terug op building:height');
sure({ man_made: 'tower', 'building:levels': '18' }, 55.5, true, 'verdiepingen geven een geschatte hoogte');
sure({ man_made: 'mast', 'tower:type': 'lighting' }, 30, true, 'een lichtmast zonder hoogte is 30 m, geschat');
sure({ man_made: 'mast', 'tower:type': 'communication' }, 25, true, 'een zendmast zonder hoogte is 25 m, geschat');
sure({ man_made: 'chimney' }, 10, true, 'een schoorsteen zonder iets is laag, geschat');
sure({ man_made: 'mast', 'tower:type': 'constructor' }, 25, true, 'een vreemde tower:type is gewoon een mast');
check(obstacleHeight({ man_made: 'water_tower' }) === null && obstacleHeight(undefined) === null,
  'geen mast, toren of schoorsteen: geen hoogte');
// The point of the defaults: a guess never puts a red light up on its own.
// Only a tagged height or a storey count can reach the 45 m that is lit.
const guesses = ['mast', 'tower', 'chimney'].flatMap((kind) => ['', 'lighting', 'communication', 'radar',
  'bell_tower', 'aircraft_control', 'observation', 'cooling', 'diving', 'siren']
  .map((purpose) => obstacleHeight({ man_made: kind, ...(purpose ? { 'tower:type': purpose } : {}) }).height));
check(Math.max(...guesses) < 45, 'geen standaardhoogte haalt de 45 m van een obstakellicht',
  `hoogste ${Math.max(...guesses)} m`);

// How the taxiway lamps are drawn against the runway's (nightscape.js
// taxiLamp, scripts/measure-taxilamps.mjs). On final they were a carpet of
// blue discs as big as the runway's own lamps, up to seventeen times the
// runway's light on the screen at Schiphol.
console.log('taxibaanlampen');
const runwayBigger = [300, 500, 1000, 2000, 4000, 7000]
  .filter((d) => taxiLamp('edge', d).pixels > runwayLamp(d).pixels);
check(runwayBigger.length === 0, 'vanaf 300 m is een blauwe lamp kleiner dan een baanlamp',
  `1 km: ${taxiLamp('edge', 1000).pixels.toFixed(1)} tegen ${runwayLamp(1000).pixels.toFixed(1)} px`);
check(taxiLamp('edge', 40).pixels === 8 && taxiLamp('centre', 40).pixels === 6,
  'naast je bij het taxien even groot als voorheen', `${taxiLamp('edge', 40).pixels} px`);
check(taxiLamp('edge', 5000).alpha < 0.4 && taxiLamp('edge', 600).alpha === 1,
  'ver weg vervaagt een blauwe lamp, dichtbij niet', `5 km: ${taxiLamp('edge', 5000).alpha.toFixed(2)}`);
check(taxiLamp('edge', 2000, 0.5).pixels < taxiLamp('edge', 2000, 1).pixels,
  'in de schemering kleiner, zoals de baanlampen');
check(taxiLamp('edge', 300, 1, 400).alpha < taxiLamp('edge', 300).alpha && taxiLamp('edge', 500, 1, 400).alpha === 0,
  'mist snijdt in het bereik zoals bij elke lamp');
for (const [icao, ident, nm] of CASES) {
  const before = picture(icao, ident, nm, 1, oldLamp);
  const after = picture(icao, ident, nm, 1, newLamp);
  // Below one: the runway you land on outshines every taxiway together,
  // except at the half mile of the very biggest fields, where it has to be
  // at least five times less than it was.
  const fine = after.share < 1 || after.share * 5 < before.share;
  check(fine && after.share < before.share / 3, `${icao} ${ident} op ${nm} NM: taxibanen tegen de baan`,
    `${before.share.toFixed(2)} -> ${after.share.toFixed(2)}`);
}

// And the module itself, through a dusk that falls as slowly as a real one:
// the lamps have to follow it, and go out again in the morning.
{
  const collections = [];
  const viewer = { scene: { primitives: { add: (p) => { collections.push(p); return p; }, remove() {} } } };
  const terrain = {
    tilingScheme: new GeographicTilingScheme(),
    availability: { computeMaximumLevelAtPosition: () => 0 },
    loadTileDataAvailability: () => undefined,
    requestTileGeometry: async () => ({ interpolateHeight: () => 100 }),
  };
  const airport = { ident: 'TEST', lat: 45, lon: 6 };
  const field = createNightscape(viewer, terrain, {
    fallback: async () => ({ surfaces: [{ kind: 'taxiway', points: [[45, 6], [45.005, 6]] }] }),
  });
  const at = (night) => field.update('TEST', 45, 6, night, 60000, airport);
  at(0.05);
  for (let i = 0; i < 100 && !field.state.edge; i += 1) await new Promise((done) => { setTimeout(done, 20); });
  at(0.05);
  const [points] = collections;
  const lamp = points.length ? points.get(0) : null;
  const early = lamp ? { size: lamp.pixelSize, alpha: lamp.color.alpha } : null;
  for (let night = 0.05; night < 1; night += 0.001) at(night);
  at(1);
  check(lamp !== null && early.size < 3 && lamp.pixelSize > 3.9 && lamp.color.alpha === 1,
    'een langzame schemering maakt de taxibaanlampen groter en feller',
    lamp ? `${early.size.toFixed(1)} -> ${lamp.pixelSize.toFixed(1)} px, ${early.alpha.toFixed(2)} -> ${lamp.color.alpha.toFixed(2)}` : 'geen lampen');
  check(lamp !== null && lamp.translucencyByDistance.near === 800 && lamp.scaleByDistance.farValue === 0.6,
    'de lampen krijgen de regel van taxiLamp mee');
  at(0);
  const off = !points.show;
  at(0.5);
  check(off && points.show, 'overdag uit, de volgende avond weer aan');
}

console.log(bad === 0 ? '\nAlles klopt.' : `\n${bad} keer niet goed.`);
process.exit(bad === 0 ? 0 : 1);
