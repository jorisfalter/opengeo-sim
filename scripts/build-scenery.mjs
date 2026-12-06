#!/usr/bin/env node
// Builds the things that stand on the ground: buildings now, woods alongside
// them, for one area at a time.
//
//   npm run build:scenery -- --area courchevel
//
// Footprints and tags come from OpenStreetMap; the height of each building is
// whatever OSM knows (a `height` tag, else storeys, else a guess from what
// kind of building it is) and the ground under it comes from the same IGN
// elevation service the airports use, which answers worldwide.
//
// Output is one compact JSON per area: a few thousand footprints at six
// decimal places, which is about a metre — finer than the data deserves.
import { writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { cachedOverpass } from './overpass.mjs';
import { elevationAt } from './dem.mjs';

const IGN_ELEVATION = 'https://data.geopf.fr/altimetrie/1.0/calcul/alti/rest/elevation.json';
const ELEVATION_BATCH = 50;
const MIN_FOOTPRINT = 40; // m², below this it is a shed and not worth a draw call
const MAX_BUILDINGS = 6000; // per area, largest first

// Each area is a box around somewhere the aeroplane actually gets close to the
// ground. Four kilometres across is about what you see on an approach.
//
// Two kinds of box, since 2026-12-06. A **core** is the old one: a few
// kilometres across, every building OSM has, sorted by volume, and it is the
// fabric you fly low over. A **ring** (`ring: true`) is forty kilometres
// across, asks Overpass only for the buildings that carry a height or a
// storey count, and keeps those above `floor` metres — it is the skyline on
// the horizon, which is the thing somebody landing at a strange field misses
// first. randomlander asked for it after Joris landed at Delhi and said "the
// horizon is flat, it looks like you are landing in the middle of nowhere".
//
// A ring has to ask for the tagged subset rather than for everything, and
// that is a measurement and not a preference. Over a forty-kilometre box
// around Delhi there are 413,231 buildings and 8,855 of them have a height:
// two per cent. Ask for all of them and you have a very large Overpass query
// whose top six thousand by volume are sorted, in effect, by footprint —
// because the other ninety-eight per cent all get the same guessed height —
// so you get warehouses and shopping centres where you wanted towers. The
// same box around Manhattan is 82 % tagged, which is why New York worked
// first time. `--survey` prints both numbers for a box without baking
// anything; use it before adding a field.
//
// The tagged-subset trick is wired to `ring` only, so a core in a thinly
// tagged city has the same bias the ring exists to dodge. Delhi's core is
// 2.9 % tagged, which means 97 % of its six thousand are ranked on footprint:
// 5,246 of them are under ten metres and twelve are over forty. Nothing is
// broken — the tall ones do survive the cut — but most of the budget goes to
// sheds. A floor or a tagged subset for dense untagged cores is in TODO.md.
// Found by review.
const AREAS = {
  // Flanders. The Netherlands needs none of these: PDOK streams LoD 2.2
  // buildings for the whole country straight into the viewer.
  kiewit: { name: 'Hasselt-Kiewit', bbox: [50.92, 5.33, 50.99, 5.43] },
  genk: { name: 'Genk', bbox: [50.94, 5.46, 51.00, 5.56] },
  lommel: { name: 'Lommel en de grens', bbox: [51.19, 5.25, 51.27, 5.38] },
  courchevel: { name: 'Courchevel', bbox: [45.38, 6.58, 45.44, 6.69] },
  meribel: { name: 'Méribel', bbox: [45.38, 6.54, 45.44, 6.60] },
  megeve: { name: 'Megève', bbox: [45.80, 6.59, 45.88, 6.69] },
  moutiers: { name: 'Moûtiers en Bozel', bbox: [45.43, 6.50, 45.51, 6.60] },
  albertville: { name: 'Albertville', bbox: [45.63, 6.35, 45.70, 6.43] },
  chambery: { name: 'Chambéry en Challes', bbox: [45.54, 5.87, 45.60, 6.00] },
  // The city box stops short of the airfield, which sits further north on the
  // lake; without this one you land at Chambéry-Savoie in open country.
  bourget: { name: 'Aix-les-Bains en LFLB', bbox: [45.61, 5.85, 45.70, 5.94] },
  annecy: { name: 'Annecy', bbox: [45.89, 6.08, 45.94, 6.16] },
  geneve: { name: 'Genève', bbox: [46.20, 6.08, 46.26, 6.18] },
  annemasse: { name: 'Annemasse', bbox: [46.17, 6.21, 46.22, 6.28] },
  alpedhuez: { name: "Alpe d'Huez", bbox: [45.07, 6.05, 45.11, 6.10] },
  // The Pyrenees: Andorra's airport, the town five kilometres up the valley,
  // and the villages between them. Asked for because somebody landed there
  // and found an empty valley — which is what every field outside these
  // boxes still looks like.
  seudurgell: { name: "La Seu d'Urgell en LESU", bbox: [42.31, 1.36, 42.40, 1.52] },
  // Londen. Drie vakken in plaats van een: een vak over heel Londen zou
  // honderdduizenden gebouwen hebben en de kaart zou de grootste grondvlakken
  // houden, wat stations en winkelcentra zijn. Deze drie staan waar je
  // aankomt en waar de torens staan.
  heathrow: { name: 'Heathrow en omgeving', bbox: [51.44, -0.51, 51.50, -0.40] },
  londoncity: { name: 'City of London en Westminster', bbox: [51.49, -0.16, 51.53, -0.06] },
  docklands: { name: 'Canary Wharf en de Docklands', bbox: [51.48, -0.05, 51.52, 0.03] },
  // New York. Gevraagd omdat een landing op JFK uitkwam in een vlak land
  // zonder skyline: buiten deze vakken staat er niets, en de skyline van
  // Manhattan is nu juist het eerste wat iemand van een stad verwacht.
  // Twee vakken over Manhattan om dezelfde reden als drie over Londen, en
  // een derde om JFK, want een veld zonder gebouwen is een veld in een veld.
  // `near` overrules the viewer's default loading radius of sixteen
  // kilometres, which is as far as you can see a village. Manhattan stands
  // twenty-one kilometres from the runway at JFK.
  jfk: { name: 'JFK en Jamaica', bbox: [40.62, -73.83, 40.68, -73.74] },
  lowermanhattan: { name: 'Lower Manhattan', bbox: [40.695, -74.025, 40.735, -73.97], near: 34000 },
  midtown: { name: 'Midtown Manhattan', bbox: [40.735, -74.01, 40.79, -73.955], near: 34000 },
  // The two boxes under the approach, which is the lesson Delhi and Los
  // Angeles both taught: a horizon is made between five and fifteen
  // kilometres, and between JFK and Manhattan there was nothing at all.
  // Queens begins where the `jfk` box ends and reaches to Flushing; the
  // near edge is four kilometres out and the far corner seventeen, which is
  // exactly the band where a tower is tens of pixels tall rather than one.
  // Brooklyn is ten to twenty kilometres west and holds the only other
  // cluster of real height in the city.
  queens: { name: 'Queens: Jamaica tot Flushing', bbox: [40.68, -73.93, 40.76, -73.78], near: 28000 },
  brooklyn: { name: 'Brooklyn: Downtown tot Flatbush', bbox: [40.63, -74.02, 40.695, -73.92], near: 32000 },
  // Delhi. The first field to get the pair: a core over Indira Gandhi and
  // the approach to 11/29, and a ring over the whole of the National Capital
  // Territory.
  //
  // The floor is 14 m, which keeps 3,745 of the 8,855 tagged buildings. It
  // was 20 first, for 798, and that was measurably too few: one building
  // per two square kilometres is a scatter of towers and not a city. Note
  // what the floor is *not* for — it cannot buy a horizon. At 20 km a 50 m
  // building is three pixels tall and a 15 m one is under one, so nothing
  // in this box reaches the far side of it. The floor decides how much of a
  // city you get at five to ten kilometres, where the same buildings are
  // 6 and 3 pixels. See docs/flight-view.md for the arithmetic.
  vidp: { name: 'Indira Gandhi en Dwarka', bbox: [28.52, 77.03, 28.62, 77.16], near: 30000 },
  // Los Angeles. Two cores rather than one, which is the lesson Delhi
  // taught: what makes a horizon is density between five and fifteen
  // kilometres, so the second box sits under the final approach to 24/25
  // where an aeroplane actually is at that distance. The ring is the whole
  // basin, and at 95.2 % tagged — 1,442,056 of 1,515,376 in this box — it is
  // the first one where the floor has to be applied by Overpass rather than
  // here.
  klax: { name: 'LAX, El Segundo en Inglewood', bbox: [33.91, -118.45, 33.98, -118.36], near: 30000 },
  laxfinal: { name: 'Eindnadering 24/25', bbox: [33.91, -118.36, 33.97, -118.27], near: 30000 },
  losangeles: {
    name: 'Los Angeles op de horizon',
    bbox: [33.75, -118.55, 34.15, -118.10],
    ring: true,
    floor: 25,
    near: 55000,
    far: 75000,
  },
  delhi: {
    name: 'Delhi op de horizon',
    bbox: [28.39, 76.90, 28.75, 77.35],
    ring: true,
    floor: 14,
    near: 55000,
    far: 75000,
  },
};

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i === -1 ? fallback : args[i + 1];
};
const flag = (name) => args.includes(`--${name}`);
// Every value given for a repeated flag, not just the first. `arg` reads one,
// which is right for `--out` and wrong for `--area`: `--area queens --area
// brooklyn` surveyed Queens, said nothing about Brooklyn and exited 0. A
// survey that answers about half the boxes you asked for is the same failure
// as a survey that answers about none.
const argAll = (name) =>
  args.reduce((all, token, i) => (token === `--${name}` && args[i + 1] ? [...all, args[i + 1]] : all), []);

const R = 6378137;
const toRad = (deg) => (deg * Math.PI) / 180;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Footprint area in square metres, by the shoelace formula in a local plane. */
function footprintArea(points) {
  const lat0 = points[0].lat;
  const mLon = (Math.PI / 180) * R * Math.cos(toRad(lat0));
  const mLat = (Math.PI / 180) * R;
  let sum = 0;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    sum += a.lon * mLon * (b.lat * mLat) - b.lon * mLon * (a.lat * mLat);
  }
  return Math.abs(sum) / 2;
}

const centroid = (points) => ({
  lat: points.reduce((s, p) => s + p.lat, 0) / points.length,
  lon: points.reduce((s, p) => s + p.lon, 0) / points.length,
});

/**
 * How tall. OSM gives a height often enough in towns and almost never in
 * villages, so there is a ladder of fallbacks ending in a guess by type —
 * which is still better than making every building the same box.
 */
const BY_TYPE = {
  chapel: 9, church: 16, cathedral: 30, hangar: 10, terminal: 12,
  apartments: 14, residential: 9, house: 7, detached: 7, bungalow: 5,
  hotel: 15, commercial: 9, retail: 7, industrial: 10, warehouse: 9,
  barn: 7, farm: 8, chalet: 9, garage: 3, garages: 3, shed: 3, roof: 3,
  school: 9, hospital: 18, office: 16, tower: 25,
};

function heightOf(tags) {
  const direct = Number.parseFloat(tags.height ?? '');
  // The ceiling is against nonsense tags, not against tall buildings. At 400
  // it threw away exactly the ones a skyline is made of: One World Trade is
  // tagged 541, the Empire State 443, and both then fell back to a guess from
  // the storey count, which is a hundred metres short. One building on earth
  // stands above 900 m and it is not finished.
  if (Number.isFinite(direct) && direct > 1 && direct < 900) return direct;
  const levels = Number.parseFloat(tags['building:levels'] ?? '');
  if (Number.isFinite(levels) && levels > 0) return levels * 3 + 1.5;
  return BY_TYPE[tags.building] ?? BY_TYPE[tags['building:part']] ?? 8;
}

/**
 * Does IGN's "wld" resource actually answer here? It is not in fact
 * worldwide: over Belgium, the Netherlands and anywhere outside Europe it
 * answers -99999. One probe at the centre of the box saves a round trip per
 * fifty points for a city it has never heard of.
 */
async function ignCovers(lat, lon) {
  const url =
    `${IGN_ELEVATION}?resource=ign_rge_alti_wld&zonly=true` +
    `&lon=${lon.toFixed(6)}&lat=${lat.toFixed(6)}`;
  // The probe retries the way the batch below does, and a probe that never
  // gets an answer assumes IGN *does* cover the box. Those are the two
  // halves of the same rule: a rate-limited probe must not quietly rebake an
  // alpine village off 27 m tiles when it has been using RGE ALTI, and if
  // IGN is really down the batch says so out loud instead. Found by review.
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      const res = await fetch(url);
      if (res.ok) {
        const json = await res.json();
        const first = json.elevations?.[0];
        const z = typeof first === 'number' ? first : first?.z;
        // An answer, and it is "not my country".
        if (!Number.isFinite(z)) return true;
        return z > -1000;
      }
      if (res.status !== 429 && res.status < 500) return true;
    } catch {
      /* network: try again */
    }
    await sleep(1000 * 2 ** attempt);
  }
  return true;
}

/**
 * Ground elevations. IGN where it answers, the Terrarium tiles where it does
 * not — they cover the globe and are what the rail builder already uses.
 * Outside IGN's coverage the tiles are asked straight away.
 */
async function elevations(points, { ign = true } = {}) {
  const out = [];
  if (!ign) {
    for (const [i, point] of points.entries()) {
      out.push(await elevationAt(point.lat, point.lon, { zoom: 12 }));
      if (i % 500 === 0) process.stdout.write(`    hoogtes ${i}/${points.length}\r`);
    }
    process.stdout.write('\n');
    return out;
  }
  for (let i = 0; i < points.length; i += ELEVATION_BATCH) {
    const batch = points.slice(i, i + ELEVATION_BATCH);
    const url =
      `${IGN_ELEVATION}?resource=ign_rge_alti_wld&zonly=true&delimiter=|` +
      `&lon=${batch.map((p) => p.lon.toFixed(6)).join('|')}` +
      `&lat=${batch.map((p) => p.lat.toFixed(6)).join('|')}`;
    let json = null;
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const res = await fetch(url);
      if (res.ok) {
        json = await res.json();
        break;
      }
      if (res.status !== 429 && res.status < 500) throw new Error(`IGN elevation: HTTP ${res.status}`);
      await sleep(1500 * 2 ** attempt);
    }
    if (!json) throw new Error('IGN elevation: gaf het op na zes pogingen');
    const values = json.elevations.map((value) => (typeof value === 'number' ? value : value.z));
    // -99999 is IGN for "outside my coverage".
    for (const [k, value] of values.entries()) {
      out.push(Number.isFinite(value) && value > -1000 ? value : await elevationAt(batch[k].lat, batch[k].lon, { zoom: 12 }));
    }
    if (i % (ELEVATION_BATCH * 10) === 0) {
      process.stdout.write(`    hoogtes ${Math.min(i + ELEVATION_BATCH, points.length)}/${points.length}\r`);
    }
    await sleep(320);
  }
  process.stdout.write('\n');
  return out;
}

/**
 * The index the viewer reads, written on every bake.
 *
 * The browser needs the boxes before it has any of them, to know when to ask
 * for one. That list used to be typed a second time in the viewer, which
 * means a box can be baked and never loaded because somebody forgot the
 * other copy — and nothing says so: an area that is never near is an area
 * that is never missed. One file, written from AREAS, ends that.
 */
async function writeIndex(path) {
  const dir = dirname(path);
  const boxes = Object.fromEntries(
    Object.entries(AREAS)
      // Only what is actually baked. A box in the index without a file is a
      // fetch that 404s as you fly near it, after which the area is marked
      // failed and never tried again, and in a viewer that reports progress
      // a "Loading buildings for klax…" that never clears. With the list of
      // cities still to bake sitting in TODO.md, that is not hypothetical.
      // Found by review.
      .filter(([id]) => existsSync(resolve(dir, `${id}.json`)))
      .map(([id, a]) => [id, {
        bbox: a.bbox,
        // Both halves of the range travel, or the viewer quietly uses its
        // own far distance for a box that asked for another.
        ...(a.near ? { near: a.near } : {}),
        ...(a.far ? { far: a.far } : {}),
      }]),
  );
  await mkdir(dir, { recursive: true });
  await writeFile(path, `${JSON.stringify(boxes, null, 1)}\n`);
  console.log(`    ${path} — ${Object.keys(boxes).length} vakken`);
}

/**
 * Two counts for a box, and nothing baked: how many buildings OSM has there
 * and how many of them it gives a height or a storey count.
 *
 * The ratio is what decides whether a box can be a ring. The bake sorts by
 * volume, and a height OSM does not know falls back to a guess from the
 * building's type — so where the tagging is thin, sorting by volume is
 * sorting by footprint with a constant in front of it, and the six thousand
 * kept are warehouses and shopping centres rather than towers. Measured
 * 2026-12-06 over a scratch box of about forty kilometres centred on each
 * field — not the AREAS entries, which are smaller and give their own
 * numbers: Los Angeles 96.8 %, Miami 87.3 %, Manhattan 82.2 %, San
 * Francisco 30.6 %, Delhi 2.1 %, Seattle 1.7 %. The
 * same script would have produced six different kinds of result, and no
 * amount of reading the code would have said so.
 */
async function survey(id, area) {
  const [south, west, north, east] = area.bbox;
  const box = `${south},${west},${north},${east}`;
  // One cache file per query. Both counts used to write the same path, so
  // the second overwrote the first and the file on disk held the tagged
  // count under the name of the total. It happened to be harmless because
  // the refresh is hardcoded — and it would stop being harmless the day
  // somebody makes that conditional, at which point `all` reads back
  // `tagged`, the share computes as 100 % and the script says "ring kan
  // alles nemen" about the two-per-cent city this was written to catch.
  // Found by review.
  const count = async (q, what) => {
    const d = await cachedOverpass(q, resolve(`data/scenery/${id}.${what}.json`), true);
    const t = d.elements?.[0]?.tags ?? {};
    return Number(t.ways ?? t.total ?? 0);
  };
  const all = await count(`[out:json][timeout:300];way["building"](${box});out count;`, 'count-all');
  const tagged = await count(`[out:json][timeout:300];`
    + `(way["building"]["height"](${box});way["building"]["building:levels"](${box}););out count;`,
  'count-tagged');
  // And the number that actually decides whether a ring is worth baking and
  // what it will weigh: how many of them are tall enough to be seen.
  const floor = area.floor ?? 14;
  const above = await count(`[out:json][timeout:300];`
    + `(way["building"]["height"](if: number(t["height"]) >= ${floor})(${box});`
    + `way["building"]["building:levels"](if: number(t["building:levels"]) * 3 + 1.5 >= ${floor})(${box}););`
    + 'out count;', 'count-floor');
  const km2 = (north - south) * 111 * (east - west) * 111 * Math.cos((south * Math.PI) / 180);
  const share = (tagged / Math.max(1, all)) * 100;
  console.log(`${id.padEnd(16)} ${Math.round(km2).toString().padStart(5)} km²`
    + ` ${all.toString().padStart(8)} gebouwen`
    + ` ${tagged.toString().padStart(8)} met hoogte  ${share.toFixed(1).padStart(5)} %`
    + `  ${above.toString().padStart(7)} boven ${floor} m`);
  return { all, tagged, share, above };
}

/** Area of a bbox in square degrees, which is all that is needed to rank. */
const span = ([south, west, north, east]) => (north - south) * (east - west);

/**
 * Whether this box is the one that should bake the building at `point`.
 *
 * Overpass returns every way that *touches* a box, so a building on the line
 * between two boxes arrives in both and is drawn twice as two coplanar
 * extrusions, lit twice. A centroid test with half-open north and east edges
 * fixed that for boxes that merely touch — Lower Manhattan and Midtown
 * shared 35 — but it does nothing for a box *inside* another one, which is
 * exactly what a ring and the core it surrounds are: 172 buildings were
 * baked into both Delhi files, byte for byte, and both load at once over the
 * airport. Found by review.
 *
 * So the rule is the smallest box that contains the centroid, which settles
 * touching and nesting with one test. Boxes baked before this (the alpine
 * ones, which overlap in pairs) keep what they have until they are baked
 * again; nothing about them changes until then.
 */
function owns(id, point) {
  const inside = ([south, west, north, east]) =>
    point.lat >= south && point.lat < north && point.lon >= west && point.lon < east;
  if (!inside(AREAS[id].bbox)) return false;
  for (const [other, area] of Object.entries(AREAS)) {
    if (other === id || !inside(area.bbox)) continue;
    if (span(area.bbox) < span(AREAS[id].bbox)) return false;
  }
  return true;
}

async function main() {
  const asked = argAll('area');
  const id = asked[0] ?? 'courchevel';
  // `--survey` counts and bakes nothing, for deciding what kind of box a
  // field wants before spending an Overpass query on its geometry.
  if (flag('survey')) {
    const chosen = asked.length ? asked : Object.keys(AREAS);
    for (const each of chosen) {
      // Silence here read as "surveyed, nothing to say", which is the one
      // answer a survey must never give. Found by review.
      if (!AREAS[each]) {
        console.error(`Onbekend gebied: ${each}. Kies uit: ${Object.keys(AREAS).join(', ')}`);
        process.exit(1);
      }
      await survey(each, AREAS[each]);
    }
    return;
  }
  // `--index` rewrites that list and nothing else, for when a box moves or
  // changes its radius without its buildings changing.
  if (flag('index')) {
    await writeIndex(resolve(arg('index-out', 'public/scenery/boxes.json')));
    return;
  }
  if (asked.length > 1) {
    console.error(`Bakken doet een gebied per keer; je gaf ${asked.length}: ${asked.join(', ')}.`);
    process.exit(1);
  }
  const area = AREAS[id];
  if (!area) {
    console.error(`Onbekend gebied: ${id}. Kies uit: ${Object.keys(AREAS).join(', ')}`);
    process.exit(1);
  }
  const out = resolve(arg('out', `public/scenery/${id}.json`));
  // The floor is in the cache name for a ring, because since it moved into
  // the Overpass query it is part of what was asked for. The cache is keyed
  // on the path alone and never compares the query it holds with the one
  // being made, so without this, lowering a ring's floor and re-baking reads
  // back the answer to the *old* floor, filters it against the new one,
  // writes a byte-identical file and reports success. That is exactly the
  // loop Delhi's floor went through — 20 down to 14 after measuring — and it
  // would have silently stopped working. Found by review.
  const cacheName = area.ring
    ? `data/scenery/${id}.v${area.floor ?? 14}.overpass.json`
    : `data/scenery/${id}.overpass.json`;
  const cachePath = resolve(arg('cache', cacheName));
  const [south, west, north, east] = area.bbox;

  console.log(`Gebied ${area.name}${area.ring ? ' — ring' : ''}`);
  console.log(area.ring ? '1/4 OSM-gebouwen met een hoogte' : '1/4 OSM-gebouwen en bos');
  // A ring asks only for the buildings OSM gives a height or a storey count,
  // and a core asks for everything. Which is right depends on the city and
  // cannot be guessed — see the comment on AREAS and `--survey`.
  // The floor goes to Overpass and not only to the filter below, because at
  // Delhi the tagged subset was 8,855 ways and at Los Angeles it is
  // 1,442,056 — the same query, two orders of magnitude apart, and the
  // second one is not a query anybody should send. `(if:)` is evaluated on
  // the server, so what comes back is already the skyline. The arithmetic
  // mirrors heightOf(): a storey is three metres plus a metre and a half.
  const floor = area.floor ?? 14;
  const query = area.ring
    ? `[out:json][timeout:300];
(
  way["building"]["height"](if: number(t["height"]) >= ${floor})(${south},${west},${north},${east});
  way["building"]["building:levels"](if: number(t["building:levels"]) * 3 + 1.5 >= ${floor})(${south},${west},${north},${east});
);
out geom tags;`
    : `[out:json][timeout:180];
(
  way["building"](${south},${west},${north},${east});
  way["natural"="wood"](${south},${west},${north},${east});
  way["landuse"="forest"](${south},${west},${north},${east});
);
out geom tags;`;
  const data = await cachedOverpass(query, cachePath, flag('refresh'));
  const ways = data.elements.filter((element) => element.type === 'way' && element.geometry?.length > 3);

  const raw = ways.filter((way) => way.tags?.building);
  const woods = ways.filter((way) => way.tags?.natural === 'wood' || way.tags?.landuse === 'forest');
  console.log(`    ${raw.length} gebouwen, ${woods.length} bospercelen`);

  console.log('2/4 Grondvlakken filteren');
  const kept = raw
    .map((way) => {
      const points = way.geometry.filter(Boolean);
      return { points, area: footprintArea(points), tags: way.tags };
    })
    .filter((b) => b.area >= MIN_FOOTPRINT)
    // Overpass returns every way that *touches* the box, so a building on
    // the line between two boxes is baked into both, drawn twice as two
    // coplanar extrusions and lit twice. Lower Manhattan and Midtown share
    // an edge and shared 35 buildings. The centroid decides, and the north
    // and east edges belong to the box above and to the right, so adjacent
    // boxes tile without a gap and without an overlap. Found by review.
    .filter((b) => owns(id, centroid(b.points)))
    // A ring is forty kilometres across and exists to put something on the
    // horizon, so the two-storey houses in it are weight without a picture:
    // at that distance a twelve-metre building is under a pixel. The floor
    // is only applied to a ring — a core keeps everything, because a core is
    // what you fly low over.
    // Overpass has already applied this for a ring, and it runs again
    // because the two do not agree — but not for the reason first written
    // here. That said Overpass's `number()` chokes on a unit suffix; checked
    // against the live API, `number("12 m")` is 12 and `number("100'")` is
    // 100, so the server is not looser. Found by review.
    //
    // The real reason is that the query is a union. A building that matches
    // the `building:levels` branch comes back even when heightOf prefers a
    // shorter `height` tag on the same building: seven of Los Angeles's
    // 2,244 have heightOf under 25, one of them `height=7.6` with
    // `building:levels=22`. This filter is what keeps those out.
    .filter((b) => !area.ring || heightOf(b.tags) >= floor)
    // By volume rather than by footprint. Six thousand is a ceiling you only
    // meet in a city, and in a city the largest footprints are the stations
    // and the shopping centres — flat things you fly over without noticing —
    // while what you actually see from the air is the tall ones. Below the
    // ceiling this changes nothing: everything is kept either way.
    .sort((a, b) => b.area * heightOf(b.tags) - a.area * heightOf(a.tags))
    .slice(0, MAX_BUILDINGS);
  console.log(`    ${kept.length} gehouden (minimaal ${MIN_FOOTPRINT} m²)`);
  if (!kept.length) throw new Error('geen gebouwen in dit vak');

  const ign = await ignCovers((south + north) / 2, (west + east) / 2);
  console.log(ign ? '3/4 Grondhoogtes bij IGN' : '3/4 Grondhoogtes uit Terrarium-tegels');
  const grounds = await elevations(kept.map((b) => centroid(b.points)), { ign });

  console.log('4/4 Schrijven');
  const round = (value, places) => Number(value.toFixed(places));
  const buildings = kept.map((b, i) => ({
    // Footprints are closed by the renderer, so the repeated last point goes.
    p: b.points
      .slice(0, b.points.at(-1).lat === b.points[0].lat && b.points.at(-1).lon === b.points[0].lon ? -1 : undefined)
      .map((point) => [round(point.lat, 6), round(point.lon, 6)]),
    h: round(heightOf(b.tags), 1),
    g: round(grounds[i] ?? 0, 1),
  }));

  const forest = woods.map((way) => ({
    p: way.geometry.filter(Boolean).map((point) => [round(point.lat, 5), round(point.lon, 5)]),
  }));

  const payload = { area: area.name, bbox: area.bbox, buildings, forest };
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, JSON.stringify(payload));
  const kb = Math.round(JSON.stringify(payload).length / 1024);
  console.log(`    ${out} — ${kb} kB, ${buildings.length} gebouwen, ${forest.length} bospercelen`);
  await writeIndex(resolve(dirname(out), 'boxes.json'));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
