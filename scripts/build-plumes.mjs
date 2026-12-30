#!/usr/bin/env node
// Every large cooling tower OpenStreetMap has at a thermal power station that
// is still one, for the steam that stands over it (src/fly/plumes.js).
//
//   node scripts/build-plumes.mjs              # two Overpass questions, cached in data/plumes/
//   node scripts/build-plumes.mjs --refresh    # ask again
//
// Writes public/fly/plumes.json: `{ plumes: [[lat, lon, mouth, rim, kind, foot,
// ...others], ...] }`: the place of a tower in degrees, the radius of the mouth
// and the height of the rim in metres, what the station burns (`KINDS` in
// plumes.js) and the radius of the tower's foot. Towers that stand together are
// one row, because their steam is one cloud a few hundred metres up: the row is
// at the one nearest their middle, its mouth is all theirs together, and the
// others follow as metres east, metres north, foot and rim, four at a time.
//
// What is left out, and why:
// - a tower narrower than 40 m at the foot: a row of fan cells on a roof, whose
//   steam is gone within the length of the building;
// - an outline that is not round: a long row of such cells on the ground;
// - a tower that is not at a `power=plant` burning or splitting something. A
//   station that has closed is retagged `disused:power` and falls out by
//   itself, which is the point: Ratcliffe-on-Soar still has its eight towers
//   and no steam. Towers of steelworks and refineries fall out with them.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { cachedOverpass } from './overpass.mjs';
import { KINDS, mouthOf, rimOf, FOOT_M, kindOf } from '../src/fly/plumes.js';
import { fromIndexRow } from '../src/fly/airports.js';

const M = 111320;
const DEG = Math.PI / 180;
const NEAR_PLANT_M = 300; // a tower just outside the station's outline is still its tower
const TOGETHER_M = 350; // closer than this, one cloud
const refresh = process.argv.includes('--refresh');

const towers = await cachedOverpass(
  '[out:json][timeout:150];(nwr["tower:type"="cooling"];nwr["man_made"="cooling_tower"];);out tags geom;',
  resolve('data/plumes/towers.json'), refresh,
);
const plants = await cachedOverpass(
  '[out:json][timeout:250];nwr["power"="plant"]["plant:source"~"coal|gas|nuclear|oil|biomass|waste|geothermal|peat|lignite"];out tags bb;',
  resolve('data/plumes/plants.json'), refresh,
);

const gone = (tags) => ['disused', 'abandoned', 'ruins', 'demolished', 'razed', 'proposed'].some((k) => tags[k] && tags[k] !== 'no')
  || Object.keys(tags).some((k) => /^(demolished|razed|removed|abandoned|disused|ruins|proposed|construction):/.test(k))
  || /^(demolished|decommissioned|closed|disused|mothballed)$/.test(tags['plant:status'] ?? tags.status ?? tags.operational_status ?? '');
const boxOf = ({ bounds: b }) => {
  const lat = (b.minlat + b.maxlat) / 2;
  const east = M * Math.cos(lat * DEG);
  return { lat, lon: (b.minlon + b.maxlon) / 2, tall: (b.maxlat - b.minlat) * M, wide: (b.maxlon - b.minlon) * east, east };
};

/** Whether an outline is a circle, or near enough: a row of fan cells is not. */
function isRound(element, box) {
  const ring = element.geometry ?? element.members?.find((m) => m.geometry && m.role !== 'inner')?.geometry;
  if (!ring) return false;
  const at = ring.map((p) => [(p.lon - box.lon) * box.east, (p.lat - box.lat) * M]);
  let twice = 0;
  let round = 0;
  for (let i = 1; i < at.length; i += 1) {
    twice += at[i - 1][0] * at[i][1] - at[i][0] * at[i - 1][1];
    round += Math.hypot(at[i][0] - at[i - 1][0], at[i][1] - at[i - 1][1]);
  }
  const area = Math.abs(twice) / 2;
  return (4 * Math.PI * area) / round ** 2 > 0.8 && area > 0.75 * (Math.PI / 4) * Math.max(box.tall, box.wide) ** 2;
}

const seen = { towers: towers.elements.length, plants: plants.elements.length, small: 0, huge: 0, notRound: 0, gone: 0, noPlant: 0, kept: 0 };
// Stations by a grid of a tenth of a degree, so that 7,000 towers do not each
// read 17,000 stations.
const grid = new Map();
for (const plant of plants.elements) {
  if (!plant.bounds || gone(plant.tags ?? {})) continue;
  const box = boxOf(plant);
  // A "plant" forty kilometres across is a mapping accident, not a fence.
  if (box.tall > 8000 || box.wide > 8000) continue;
  const b = plant.bounds;
  for (let i = Math.floor(b.minlat * 10) - 1; i <= Math.floor(b.maxlat * 10) + 1; i += 1) {
    for (let j = Math.floor(b.minlon * 10) - 1; j <= Math.floor(b.maxlon * 10) + 1; j += 1) {
      const key = `${i},${j}`;
      if (!grid.has(key)) grid.set(key, []);
      grid.get(key).push(plant);
    }
  }
}

const kept = [];
for (const tower of towers.elements) {
  if (!tower.bounds) continue; // a point has no size to go by
  const tags = tower.tags ?? {};
  if (gone(tags)) { seen.gone += 1; continue; }
  const box = boxOf(tower);
  const foot = Math.max(box.tall, box.wide);
  if (foot < FOOT_M) { seen.small += 1; continue; }
  if (foot > 260) { seen.huge += 1; continue; } // an outline round a whole block of them (Cattenom's are 217 m)
  if (!isRound(tower, box)) { seen.notRound += 1; continue; }
  const padLat = NEAR_PLANT_M / M;
  const padLon = NEAR_PLANT_M / box.east;
  const plant = (grid.get(`${Math.floor(box.lat * 10)},${Math.floor(box.lon * 10)}`) ?? []).find(({ bounds: b }) =>
    box.lat > b.minlat - padLat && box.lat < b.maxlat + padLat && box.lon > b.minlon - padLon && box.lon < b.maxlon + padLon);
  if (!plant) { seen.noPlant += 1; continue; }
  const said = parseFloat(String(tags.height ?? '').replace(',', '.'));
  kept.push({
    lat: box.lat, lon: box.lon, foot: foot / 2, mouth: mouthOf(foot), rim: rimOf(foot, said),
    kind: kindOf(plant.tags['plant:source']), plant: plant.tags.name ?? '',
  });
}
seen.kept = kept.length;

// Towers that stand together are one cloud, as wide as their mouths together.
// It starts at the rim of the one nearest their middle: over the middle itself
// it hung in the air between two towers, at six rows in ten.
kept.sort((a, b) => b.mouth - a.mouth);
const rows = [];
const used = new Set();
for (const [i, first] of kept.entries()) {
  if (used.has(i)) continue;
  const group = [first];
  used.add(i);
  for (let j = i + 1; j < kept.length; j += 1) {
    if (used.has(j) || Math.abs(kept[j].lat - first.lat) > 0.01) continue;
    const north = (kept[j].lat - first.lat) * M;
    const east = (kept[j].lon - first.lon) * M * Math.cos(first.lat * DEG);
    if (Math.hypot(north, east) < TOGETHER_M) { group.push(kept[j]); used.add(j); }
  }
  const area = group.reduce((sum, t) => sum + t.mouth ** 2, 0);
  const lat = group.reduce((sum, t) => sum + t.lat * t.mouth ** 2, 0) / area;
  const lon = group.reduce((sum, t) => sum + t.lon * t.mouth ** 2, 0) / area;
  const metres = (t, from) => [(t.lon - from.lon) * M * Math.cos(from.lat * DEG), (t.lat - from.lat) * M];
  group.sort((a, b) => Math.hypot(...metres(a, { lat, lon })) - Math.hypot(...metres(b, { lat, lon })));
  const [middle, ...others] = group;
  rows.push({
    lat: middle.lat, lon: middle.lon, mouth: Math.sqrt(area), rim: middle.rim, foot: middle.foot,
    others: others.flatMap((t) => [...metres(t, middle), t.foot, t.rim]),
    kind: first.kind, plant: first.plant, towers: group.length,
  });
}
rows.sort((a, b) => a.lat - b.lat || a.lon - b.lon);

const round = (v, n) => Math.round(v * 10 ** n) / 10 ** n;
const out = {
  credit: '© OpenStreetMap contributors (cooling towers, power stations) ODbL',
  built: new Date().toISOString().slice(0, 10),
  fields: ['lat', 'lon', 'mouthM', 'rimM', 'kind', 'footM', 'then for each other tower: eastM, northM, footM, rimM'],
  plumes: rows.map((r) => [round(r.lat, 5), round(r.lon, 5), ...[r.mouth, r.rim, r.kind, r.foot, ...r.others].map((v) => Math.round(v))]),
};
const path = resolve('public/fly/plumes.json');
writeFileSync(path, `${JSON.stringify(out)}\n`);

// How often there is one to see.
const read = (file) => JSON.parse(readFileSync(resolve(file), 'utf8'));
const fields = read('public/airports/index.json').airports.map((row) => fromIndexRow(row))
  .filter((f) => f.runways.some((r) => r.lengthFt >= 3280 && /^(asp|con|pem|bit|hard|paved)/i.test(r.surface ?? '')));
const within = (km) => fields.filter((f) => rows.some((r) => Math.abs(r.lat - f.lat) < km / 111
  && Math.hypot((r.lat - f.lat) * M, (r.lon - f.lon) * M * Math.cos(f.lat * DEG)) < km * 1000)).length;
const byKind = {};
for (const r of rows) byKind[KINDS[r.kind].name] = (byKind[KINDS[r.kind].name] ?? 0) + 1;
console.log(JSON.stringify(seen));
console.log(`${rows.length} plumes from ${kept.length} towers`, JSON.stringify(byKind), `${(JSON.stringify(out).length / 1024).toFixed(0)} kB`);
console.log(`paved fields of 1,000 m or more: ${fields.length}; one within 20 km: ${within(20)}, 40 km: ${within(40)}, 70 km: ${within(70)}`);
if (process.argv.includes('--near')) {
  const [lat, lon] = process.argv[process.argv.indexOf('--near') + 1].split(',').map(Number);
  for (const r of rows) {
    const d = Math.hypot((r.lat - lat) * M, (r.lon - lon) * M * Math.cos(lat * DEG)) / 1000;
    if (d < 90) console.log(`  ${d.toFixed(0)} km  ${r.plant}  ${r.towers} tower(s), mouth ${r.mouth.toFixed(0)} m, rim ${r.rim.toFixed(0)} m, ${KINDS[r.kind].name}`);
  }
}
