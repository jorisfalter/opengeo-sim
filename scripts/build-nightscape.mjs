#!/usr/bin/env node
// The lit parts of an aerodrome that are not the runway.
//
//   node scripts/build-nightscape.mjs EHAM KLAS RJBB
//   node scripts/build-nightscape.mjs --from ../randomlander/data/fields.json
//
// A runway's lights are drawn from the published runway ends: two rows, a
// green bar and a red one, and `src/fly/lights.js` has done that for a while.
// Everything else an airfield shows at night has to be looked up, because
// there is no table of it anywhere — taxiways wander, aprons are shaped like
// the terminal they serve, and where a stop bar lies is a fact about one
// particular junction.
//
// OpenStreetMap knows all of it, and knows it well: 296,000 taxiways, 49,000
// aprons and 43,000 holding positions worldwide at the time of writing, with
// the big fields mapped to the metre by people who clearly enjoyed it. What
// it does not know is which lamps are on them, so that is inferred from what
// the geometry is — blue down the edges of a taxiway, red across a holding
// position, floodlights over an apron — which is how aerodrome lighting is
// specified in the first place. ICAO Annex 14 says where the lamps go; OSM
// says where the taxiway goes; between them there is no guesswork left.
//
// The output is deliberately small. Lamp positions are *not* stored: a
// taxiway edge is a line with a lamp every so many metres, and the line is a
// twentieth of the size of the lamps. The viewer lays them out.
import { writeFile, mkdir, readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { cachedOverpass } from './overpass.mjs';

const RADIUS_M = 4000; // half the box around the field
// Which roads carry light at night. A motorway at midnight still has traffic
// on it and a residential street has three parked cars, so the big ones are
// taken and the small ones are left to the street lighting.
const DRIVEN = '^(motorway|trunk|primary|secondary|motorway_link|trunk_link)$';
const ROAD_SIMPLIFY_M = 8;
const SIMPLIFY_M = 2; // Douglas-Peucker tolerance along a taxiway
const FLOOD_SPACING_M = 180; // apron floodlight masts, which stand about this far apart
const M_PER_DEG = 111320;

const round6 = (value) => Math.round(value * 1e6) / 1e6;
const metresPerLon = (lat) => M_PER_DEG * Math.cos((lat * Math.PI) / 180);

/** Perpendicular distance from a point to a segment, in metres. */
function offLine(point, a, b, lat0) {
  const mx = metresPerLon(lat0);
  const px = (point.lon - a.lon) * mx;
  const py = (point.lat - a.lat) * M_PER_DEG;
  const bx = (b.lon - a.lon) * mx;
  const by = (b.lat - a.lat) * M_PER_DEG;
  const len = bx * bx + by * by;
  if (len === 0) return Math.hypot(px, py);
  const t = Math.max(0, Math.min(1, (px * bx + py * by) / len));
  return Math.hypot(px - bx * t, py - by * t);
}

/** Douglas-Peucker: keep the corners, drop the points that lie on the line. */
function simplify(points, tolerance, lat0) {
  if (points.length < 3) return points;
  let worst = 0;
  let at = 0;
  for (let i = 1; i < points.length - 1; i += 1) {
    const d = offLine(points[i], points[0], points[points.length - 1], lat0);
    if (d > worst) {
      worst = d;
      at = i;
    }
  }
  if (worst <= tolerance) return [points[0], points[points.length - 1]];
  return [
    ...simplify(points.slice(0, at + 1), tolerance, lat0).slice(0, -1),
    ...simplify(points.slice(at), tolerance, lat0),
  ];
}

/**
 * Cut a way down to the box that was asked for.
 *
 * Overpass returns a whole way when any part of it falls in the bounding box,
 * which for a motorway means the next forty kilometres of it as well. Left
 * alone that is a file three times the size it should be and a line of
 * traffic running off into a county nobody is looking at. So the line is
 * walked and the runs of points that are inside are kept, each as a line of
 * its own — a road that leaves the box and comes back is two roads, which is
 * true enough for putting headlights on.
 */
function clipTo(line, centre, radius) {
  const away = (p) => Math.hypot(
    (p.lat - centre.lat) * M_PER_DEG,
    (p.lon - centre.lon) * metresPerLon(centre.lat),
  );
  // Where a segment crosses the circle, rather than the vertex on the far
  // side of it. Taking the vertex looks the same on a street with a corner
  // every fifty metres and is wrong by twelve kilometres on the Tokyo Bay
  // Aqua-Line, which runs straight across the water in one segment — found at
  // Haneda, by the check that says nothing may be further out than the box.
  const edge = (a, b) => {
    const da = away(a);
    const db = away(b);
    const t = Math.min(1, Math.max(0, (radius - da) / ((db - da) || 1)));
    return { lat: a.lat + (b.lat - a.lat) * t, lon: a.lon + (b.lon - a.lon) * t };
  };
  const out = [];
  let run = [];
  let previous = null;
  for (const point of line) {
    if (away(point) <= radius) {
      // Coming in: start at the edge, not at the first vertex inside it.
      if (!run.length && previous) run.push(edge(point, previous));
      run.push(point);
    } else if (run.length) {
      run.push(edge(run[run.length - 1], point));
      out.push(run);
      run = [];
    }
    previous = point;
  }
  if (run.length) out.push(run);
  return out.filter((part) => part.length > 1);
}

const bearingOf = (a, b) => {
  const dx = (b.lon - a.lon) * metresPerLon(a.lat);
  const dy = (b.lat - a.lat) * M_PER_DEG;
  return ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360;
};

/**
 * Where to stand the floodlight masts over an apron.
 *
 * A real apron is lit from masts around its edge, thirty metres up, throwing
 * overlapping pools across the stands. Rather than model that, the polygon is
 * covered with a grid at the spacing masts actually use and the points that
 * fall inside it are kept. On a long narrow apron that gives a row; on a
 * square one, a square — which is what is there.
 */
function floodsFor(ring) {
  const lats = ring.map((p) => p.lat);
  const lons = ring.map((p) => p.lon);
  const [south, north] = [Math.min(...lats), Math.max(...lats)];
  const [west, east] = [Math.min(...lons), Math.max(...lons)];
  const lat0 = (south + north) / 2;
  const stepLat = FLOOD_SPACING_M / M_PER_DEG;
  const stepLon = FLOOD_SPACING_M / metresPerLon(lat0);
  const inside = (lat, lon) => {
    let hit = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
      const a = ring[i];
      const b = ring[j];
      if ((a.lat > lat) !== (b.lat > lat)
        && lon < ((b.lon - a.lon) * (lat - a.lat)) / (b.lat - a.lat) + a.lon) hit = !hit;
    }
    return hit;
  };
  const out = [];
  for (let lat = south + stepLat / 2; lat < north; lat += stepLat) {
    for (let lon = west + stepLon / 2; lon < east; lon += stepLon) {
      if (inside(lat, lon)) out.push([round6(lat), round6(lon)]);
    }
  }
  // A small apron falls through the grid entirely; it still has lights on it.
  if (!out.length && ring.length) {
    out.push([round6(lats.reduce((a, b) => a + b) / lats.length),
      round6(lons.reduce((a, b) => a + b) / lons.length)]);
  }
  return out;
}

async function build(field) {
  const { icao, lat, lon } = field;
  const dLat = RADIUS_M / M_PER_DEG;
  const dLon = RADIUS_M / metresPerLon(lat);
  const box = `${(lat - dLat).toFixed(4)},${(lon - dLon).toFixed(4)},`
    + `${(lat + dLat).toFixed(4)},${(lon + dLon).toFixed(4)}`;
  const query = `[out:json][timeout:180];
(
  way["aeroway"="taxiway"](${box});
  way["aeroway"="apron"](${box});
  relation["aeroway"="apron"](${box});
  node["aeroway"="holding_position"](${box});
  way["aeroway"="terminal"](${box});
  node["highway"="street_lamp"](${box});
  way["highway"~"${DRIVEN}"](${box});
  node["man_made"~"^(mast|tower|chimney)$"](${box});
  way["man_made"~"^(mast|tower|chimney)$"](${box});
);
out body geom;`;

  const data = await cachedOverpass(query, `data/nightscape/${icao}.overpass.json`);
  const elements = data.elements ?? [];
  const geom = (element) => (element.geometry ?? []).filter((p) => p?.lat !== undefined);

  const centre = { lat, lon };
  const taxiways = elements
    .filter((e) => e.type === 'way' && e.tags?.aeroway === 'taxiway')
    .flatMap((way) => clipTo(geom(way), centre, RADIUS_M * 1.3))
    .map((line) => simplify(line, SIMPLIFY_M, lat))
    .filter((line) => line.length > 1)
    .map((line) => line.map((p) => [round6(p.lat), round6(p.lon)]));

  // A stop bar lies across the taxiway, so it needs the taxiway's bearing at
  // that point. The holding position is a node *on* the way, so the bearing
  // is the bearing of the segment it sits in — found by looking for itself.
  const holds = [];
  for (const node of elements.filter((e) => e.type === 'node' && e.tags?.aeroway === 'holding_position')) {
    let bearing = null;
    let nearest = Infinity;
    for (const way of elements.filter((e) => e.type === 'way' && e.tags?.aeroway === 'taxiway')) {
      const line = geom(way);
      for (let i = 0; i < line.length - 1; i += 1) {
        const d = offLine(node, line[i], line[i + 1], lat);
        if (d < nearest) {
          nearest = d;
          bearing = bearingOf(line[i], line[i + 1]);
        }
      }
    }
    // Further than a taxiway is wide means it is not on one we fetched.
    if (bearing !== null && nearest < 30) {
      holds.push([round6(node.lat), round6(node.lon), Math.round(bearing) % 360]);
    }
  }

  const aprons = elements.filter((e) => e.tags?.aeroway === 'apron');
  const floods = [];
  for (const apron of aprons) {
    if (apron.type === 'way') {
      floods.push(...floodsFor(geom(apron)));
    } else {
      // A multipolygon's outer ways, each taken on its own: good enough for
      // placing masts, and it avoids stitching rings together.
      for (const member of apron.members ?? []) {
        if (member.role === 'outer' && member.geometry) floods.push(...floodsFor(member.geometry));
      }
    }
  }

  const terminals = elements
    .filter((e) => e.type === 'way' && e.tags?.aeroway === 'terminal')
    .map((way) => simplify(geom(way), SIMPLIFY_M, lat))
    .filter((ring) => ring.length > 2)
    .map((ring) => ring.map((p) => [round6(p.lat), round6(p.lon)]));

  // Street lamps, as mapped. Not inferred from the roads: that is the whole
  // point of them being in OSM. Nearly seven million are, and in the places
  // this looks at — the few kilometres round a field — the mapping is good
  // enough that the pattern of lit and unlit is the real one, which is what
  // makes a town look like a town and the fields between look empty.
  const lamps = elements
    .filter((e) => e.type === 'node' && e.tags?.highway === 'street_lamp')
    .map((node) => [round6(node.lat), round6(node.lon)]);

  // Obstruction lighting.
  //
  // Anything tall enough to hit has a red light on it, and that is not a
  // stylistic choice: ICAO Annex 14 requires low-intensity red obstacle
  // lights on structures above 45 m and more of them as they get taller. So
  // every mast, tower and chimney OSM gives a height for turns into the lamp
  // that is really up there. Near an aerodrome these are the lights you see
  // standing clear of the town, and they are the ones that matter.
  const metres = (tags) => {
    const raw = tags?.height ?? tags?.['building:height'] ?? null;
    if (raw === null) return null;
    const value = Number.parseFloat(String(raw).replace(',', '.'));
    if (!Number.isFinite(value)) return null;
    // A height in feet is written with a quote in OSM, rarely but it happens.
    return /'|ft/.test(String(raw)) ? value * 0.3048 : value;
  };
  const obstructions = [];
  for (const element of elements) {
    const made = element.tags?.man_made;
    if (!['mast', 'tower', 'chimney'].includes(made)) continue;
    const height = metres(element.tags);
    if (height === null || height < 45) continue;
    const here = element.type === 'node'
      ? { lat: element.lat, lon: element.lon }
      : (() => {
        const ring = geom(element);
        if (!ring.length) return null;
        return {
          lat: ring.reduce((a, p) => a + p.lat, 0) / ring.length,
          lon: ring.reduce((a, p) => a + p.lon, 0) / ring.length,
        };
      })();
    if (!here) continue;
    obstructions.push([round6(here.lat), round6(here.lon), Math.round(height)]);
  }

  // The roads worth putting traffic on, with the class kept so the viewer can
  // put more cars on a motorway than on a B-road.
  const roads = elements
    .filter((e) => e.type === 'way' && new RegExp(DRIVEN).test(e.tags?.highway ?? ''))
    .flatMap((way) => clipTo(geom(way), centre, RADIUS_M * 1.3).map((part) => ({
      kind: way.tags.highway.replace('_link', ''),
      line: simplify(part, ROAD_SIMPLIFY_M, lat).map((p) => [round6(p.lat), round6(p.lon)]),
    })))
    .filter((road) => road.line.length > 1);

  return {
    icao,
    lat: round6(lat),
    lon: round6(lon),
    at: new Date().toISOString().slice(0, 10),
    source: 'OpenStreetMap contributors, ODbL',
    taxiways,
    holds,
    floods,
    terminals,
    lamps,
    roads,
    obstructions,
  };
}

const args = process.argv.slice(2);
let fields = [];
const fromAt = args.indexOf('--from');
if (fromAt >= 0) {
  const list = JSON.parse(await readFile(resolve(args[fromAt + 1]), 'utf8'));
  fields = (Array.isArray(list) ? list : list.fields ?? []).map((f) => ({
    icao: String(f.icao ?? f.ident).toUpperCase(),
    lat: f.lat ?? f.latitude,
    lon: f.lon ?? f.longitude,
  }));
} else {
  // The global index is column-oriented to keep it small; `fields` names the
  // columns, so this reads the names rather than counting commas.
  const index = JSON.parse(await readFile(resolve('public/airports/index.json'), 'utf8'));
  const column = Object.fromEntries(index.fields.map((name, i) => [name, i]));
  const wanted = new Set(args.filter((a) => !a.startsWith('--')).map((a) => a.toUpperCase()));
  fields = index.airports
    .filter((row) => wanted.has(String(row[column.ident]).toUpperCase()))
    .map((row) => ({
      icao: String(row[column.ident]).toUpperCase(),
      lat: row[column.lat],
      lon: row[column.lon],
    }));
  const missing = [...wanted].filter((icao) => !fields.some((f) => f.icao === icao));
  if (missing.length) console.warn(`niet in de index: ${missing.join(', ')}`);
}

if (!fields.length) {
  console.error('gebruik: node scripts/build-nightscape.mjs <ICAO…> | --from <fields.json>');
  process.exit(2);
}

for (const field of fields) {
  if (!(field.lat && field.lon)) {
    console.warn(`${field.icao}: geen positie`);
    continue;
  }
  try {
    const out = await build(field);
    const path = resolve(`public/fly/nightscape/${field.icao}.json`);
    await mkdir(dirname(path), { recursive: true });
    const json = JSON.stringify(out);
    await writeFile(path, json);
    console.log(`${field.icao}: ${out.taxiways.length} taxibanen, ${out.holds.length} stopposities, `
      + `${out.floods.length} masten, ${out.terminals.length} terminals, `
      + `${out.lamps.length} lantaarns, ${out.roads.length} wegen, `
      + `${out.obstructions.length} obstakels — ${Math.round(json.length / 1024)} kB`);
  } catch (error) {
    console.warn(`${field.icao}: ${error.message}`);
  }
}
