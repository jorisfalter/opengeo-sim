// Where the painted holding positions fall, against where people mapped them.
//
// paving.js works the place out from the taxiway line and the runway axis
// (holdingPositions), because the paving payload carries no holding points
// and most fields have none mapped. At the baked fields OpenStreetMap does
// have many as `aeroway=holding_position` nodes, and this compares the two:
// for every mapped node near a taxiway entry, how far the nearest painted
// one is. One Overpass request for all of them, kept in a cache file, so a
// second run asks nothing.
//
//   node scripts/measure-holds.mjs     (the answer is kept in data/holds/, not committed)
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { frameAt, holdingPositions, runwaysOf, sortSurfaces, unpaved } from '../src/fly/paving.js';

const cache = process.argv[2] ?? 'data/holds/holding-positions.json';
const fields = readdirSync('public/fly/paving').filter((f) => f.endsWith('.json'))
  .map((f) => JSON.parse(readFileSync(`public/fly/paving/${f}`, 'utf8')));

if (!existsSync(cache)) {
  mkdirSync(dirname(cache), { recursive: true });
  const boxes = fields.map(({ bbox: [s, w, n, e] }) => `node["aeroway"="holding_position"](${s},${w},${n},${e});`).join('');
  const res = await fetch('https://overpass-api.de/api/interpreter', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'opengeo-sim measure-holds' },
    body: `data=${encodeURIComponent(`[out:json][timeout:60];(${boxes});out;`)}`,
  });
  if (!res.ok) throw new Error(`Overpass ${res.status}`);
  writeFileSync(cache, await res.text());
}
const nodes = JSON.parse(readFileSync(cache, 'utf8')).elements ?? [];

const rows = [];
const all = [];
for (const data of fields) {
  const surfaces = sortSurfaces(data.surfaces);
  const { to } = frameAt(...surfaces[0].points[0]);
  const { runways } = runwaysOf(surfaces.filter((s) => !unpaved(s)), to, null);
  const holds = holdingPositions(runways, surfaces, to);
  const [s, w, n, e] = data.bbox;
  const mapped = nodes.filter((p) => p.lat >= s && p.lat <= n && p.lon >= w && p.lon <= e)
    .map((p) => to([p.lat, p.lon]));
  // Only mapped points that a painted one could stand for: within 60 m of one.
  // The others are holds on taxiways the payload does not have, or
  // intermediate holds between two taxiways, which are not runway holds.
  const gaps = mapped.map(([x, y]) => Math.min(...holds.map((h) => Math.hypot(h.x - x, h.y - y))))
    .filter((d) => d <= 60).sort((a, b) => a - b);
  all.push(...gaps);
  const median = gaps.length ? gaps[Math.floor(gaps.length / 2)] : NaN;
  rows.push(`${data.icao.padEnd(5)} painted ${String(holds.length).padStart(3)}  mapped ${String(mapped.length).padStart(3)}  matched ${String(gaps.length).padStart(3)}  median ${median.toFixed(1).padStart(5)} m`);
}
console.log(rows.join('\n'));
all.sort((a, b) => a - b);
const q = (f) => all[Math.floor(all.length * f)]?.toFixed(1);
console.log(`\nall ${all.length} matched: median ${q(0.5)} m, 80 % within ${q(0.8)} m, 95 % within ${q(0.95)} m`);
