#!/usr/bin/env node
// Bake the things you steer by: what a pilot actually recognises from the
// cockpit, per aerodrome.
//
//   node scripts/build-landmarks.mjs EHAM
//   node scripts/build-landmarks.mjs EHAM LFPG --near 14000 --refresh
//
// Why this exists. The ground renders: there is imagery under the aeroplane,
// buildings stand on it — over the Netherlands the real surveyed ones, from
// PDOK — and the concrete is laid from OpenStreetMap. And still a landing is
// a landing at nowhere in particular, because nothing in the frame says
// *where*. Joris put it exactly: runway 27 at Schiphol has a McDonald's
// beside the touchdown zone, and that kind of detail has to be in there. The
// building already is; it is a grey block of the right shape and the right
// height, and no one can tell what it is.
//
// So this is not geometry. It is the sign on the geometry: the name, the
// brand, how tall the thing is and where it stands. landmarks.js turns each
// one into a pylon sign you can read on short final, which is what makes a
// grey block into the McDonald's on the Loevesteinse Randweg.
//
// Output is one file per field:
//
//   { icao, generated, attribution, centre: [lat, lon], near,
//     landmarks: [ { id, kind, name, brand, lat, lon, height } ] }
//
// kind says what to draw: a brand gets a sign, a chimney gets a chimney.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { cachedOverpass } from './overpass.mjs';

const OUT = 'public/fly/landmarks';
const CACHE = 'data/landmarks';
const M_PER_DEG = 111320;

// How far out to look. Sixteen kilometres is what scenery.js loads and about
// as far as a village is anything at all; twelve is where a tower is tens of
// pixels rather than one, and a sign you cannot read is not a landmark.
const NEAR_M = 12000;
// A cap, because a box over Amsterdam has hundreds of churches in it and a
// cockpit that says the name of every one of them says nothing.
const KEEP = 240;

// What counts, what to draw for it, and how many of them are worth having.
//
// The first bake of Schiphol is why this table has a shape at all. Twelve
// kilometres around the field holds 5,107 candidates: 2,746 branded shops,
// 1,037 masts and 871 towers — because `man_made=mast` is every antenna on
// every roof and half of Schiphol's `man_made=tower` is a floodlight. One
// global cap on a score let the masts eat all 240 places and not a single
// brand got in, which is the exact opposite of what Joris asked for.
//
// So each kind has its own reach and its own quota. `height` is the fallback
// when OSM knows none — each is the rough real thing, a Dutch water tower is
// around forty metres and a village church tower around thirty, and both are
// better than zero, which would bury the sign in the ground. `floor` throws
// away the small ones of a kind that is mostly small, and `named` throws away
// the ones that have nothing to say.
const KINDS = {
  'man_made=tower': { kind: 'tower', height: 40, within: 12000, cap: 20, floor: 30 },
  'man_made=communications_tower': { kind: 'tower', height: 80, within: 12000, cap: 8 },
  'man_made=water_tower': { kind: 'watertower', height: 40, within: 12000, cap: 10 },
  'man_made=chimney': { kind: 'chimney', height: 60, within: 12000, cap: 10 },
  'man_made=cooling_tower': { kind: 'coolingtower', height: 90, within: 12000, cap: 8 },
  'man_made=windmill': { kind: 'windmill', height: 20, within: 12000, cap: 12 },
  'man_made=lighthouse': { kind: 'lighthouse', height: 30, within: 14000, cap: 6 },
  'man_made=storage_tank': { kind: 'tank', height: 18, within: 6000, cap: 8, named: true },
  'man_made=silo': { kind: 'tank', height: 25, within: 8000, cap: 8, named: true },
  'building=church': { kind: 'church', height: 25, within: 12000, cap: 15, named: true },
  'building=cathedral': { kind: 'church', height: 45, within: 14000, cap: 6, named: true },
  'building=chapel': { kind: 'church', height: 12, within: 8000, cap: 6, named: true },
  'building=stadium': { kind: 'stadium', height: 30, within: 14000, cap: 6 },
  'leisure=stadium': { kind: 'stadium', height: 30, within: 14000, cap: 6 },
  'aeroway=terminal': { kind: 'terminal', height: 20, within: 4000, cap: 8, named: true },
  'aeroway=control_tower': { kind: 'controltower', height: 45, within: 6000, cap: 4 },
  'tourism=attraction': { kind: 'attraction', height: 15, within: 9000, cap: 10, named: true },
};
// A brand is a landmark for a different reason than a chimney: not because
// you can see it from ten kilometres but because you recognise it from one.
// So it has a short reach and the nearest ones win — the drive-through on the
// perimeter road, not the fourteenth burger stand in the centre of Amsterdam.
const BRAND = { kind: 'brand', height: 6, within: 3500, cap: 24, named: true };

// And not every brand. The second bake of Schiphol filled all thirty places
// with the shops inside the terminal — WHSmith, Burberry, Victoria's Secret,
// in a row at two kilometres and six hundred metres right of the centreline
// of 27 — and left out the one Joris asked for. They are nearest to the
// aerodrome's own centre, so nearest-wins put them first, and they are also
// the one kind of shop you cannot see at all: they are indoors, upstairs,
// airside.
//
// The rule that sorts this out is not a filter on where they are but on what
// they are, and it is the same rule in the real world: does this kind of
// business have a sign you can see from outside? A filling station has a
// pylon by the road. A drive-through has one at the entrance. A supermarket
// and a builders' merchant have their name across the front of the shed. A
// perfume counter in a departure hall has none of that, and giving it a
// fifteen-metre mast would be an invention rather than a landmark.
//
// `true` means the kind always has one; a string means it needs that tag as
// well. `level`, `indoor` and `location=indoor` are OSM saying the thing is
// inside a building, and then there is nothing to put a sign on.
const SIGNED = {
  'amenity=fuel': true,
  'shop=supermarket': true,
  'shop=department_store': true,
  'shop=car': true,
  'shop=doityourself': true,
  'shop=hardware': true,
  'shop=furniture': true,
  'shop=trade': true,
  'amenity=fast_food': 'drive_through',
  'amenity=restaurant': 'drive_through',
  'amenity=cafe': 'drive_through',
};
// `man_made=mast` is deliberately not in the table. A thousand of them around
// one aerodrome, nearly all of them an antenna on a roof, and nothing a pilot
// has ever navigated by.

// The quota per kind, pulled out of the table above so that two entries that
// draw the same thing — a church and a cathedral, a tank and a silo — share
// one quota instead of each getting a full one.
const CAPS = {};
for (const rule of [...Object.values(KINDS), BRAND]) {
  CAPS[rule.kind] = Math.max(CAPS[rule.kind] ?? 0, rule.cap);
}

const args = process.argv.slice(2);
const refresh = args.includes('--refresh');
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i === -1 ? fallback : Number(args[i + 1]);
};
const near = flag('near', NEAR_M);
const keep = flag('keep', KEEP);
if (!Number.isFinite(near) || near <= 0 || !Number.isFinite(keep) || keep <= 0) {
  console.error('--near en --keep willen een positief getal');
  process.exit(1);
}

const wanted = new Set(args.filter((a) => !a.startsWith('--') && !/^\d+$/.test(a))
  .map((a) => a.toUpperCase()));
if (!wanted.size) {
  console.error('Welke velden? Bijvoorbeeld: node scripts/build-landmarks.mjs EHAM');
  process.exit(1);
}

const index = JSON.parse(await readFile(resolve('public/airports/index.json'), 'utf8'));
const column = Object.fromEntries(index.fields.map((name, i) => [name, i]));
const fields = index.airports
  .filter((row) => wanted.has(String(row[column.ident]).toUpperCase()))
  .map((row) => ({
    icao: String(row[column.ident]).toUpperCase(),
    lat: row[column.lat],
    lon: row[column.lon],
  }));
const missing = [...wanted].filter((icao) => !fields.some((f) => f.icao === icao));
if (missing.length) {
  console.error(`niet in de index: ${missing.join(' ')}`);
  process.exit(1);
}

/** The height OSM knows, in metres, or null when it knows none. */
function heightOf(tags) {
  const direct = Number.parseFloat(tags.height ?? tags['building:height'] ?? '');
  if (Number.isFinite(direct) && direct > 0) return direct;
  const levels = Number.parseFloat(tags['building:levels'] ?? '');
  if (Number.isFinite(levels) && levels > 0) return levels * 3.2;
  return null;
}

/**
 * Which of our kinds this element is, or null for the ones the query drags in
 * on a tag we asked about but a value we did not. Order matters: a church
 * that is also tagged `man_made=tower` is a tower, because the tower is the
 * part you see from ten kilometres.
 */
function kindOf(tags) {
  // Een `building:part` is geen gebouw maar een stuk van er een. OpenStreetMap
  // tekent een zendmast in vier schijven van 72, 94, 113 en 146 meter boven
  // elkaar, en zonder deze regel zijn dat vier bakens op dezelfde pixel die
  // samen vier van de twintig plaatsen voor torens opeten. Gevonden door
  // review, in het eerste gebakken bestand. */
  if (tags['building:part'] && tags.building === undefined) return null;
  for (const key of ['man_made', 'aeroway', 'leisure', 'building', 'tourism']) {
    const hit = KINDS[`${key}=${tags[key]}`];
    if (hit) return hit;
  }
  if (!tags['brand:wikidata']) return null;
  if (tags.level !== undefined || tags.indoor || tags.location === 'indoor') return null;
  for (const key of ['amenity', 'shop']) {
    if (tags[key] === undefined) continue;
    const rule = SIGNED[`${key}=${tags[key]}`];
    if (rule === true) return BRAND;
    if (typeof rule === 'string' && tags[rule] && tags[rule] !== 'no') return BRAND;
  }
  return null;
}

const query = (lat, lon, radius) => `[out:json][timeout:180];
(
  nwr["man_made"~"^(tower|communications_tower|mast|water_tower|chimney|cooling_tower|windmill|lighthouse|storage_tank|silo)$"](around:${radius},${lat},${lon});
  nwr["building"~"^(church|cathedral|chapel|stadium)$"](around:${radius},${lat},${lon});
  nwr["leisure"="stadium"](around:${radius},${lat},${lon});
  nwr["aeroway"~"^(terminal|control_tower)$"](around:${radius},${lat},${lon});
  nwr["tourism"="attraction"]["name"](around:${radius},${lat},${lon});
  nwr["brand:wikidata"]["amenity"](around:${radius},${lat},${lon});
  nwr["brand:wikidata"]["shop"](around:${radius},${lat},${lon});
);
out center tags;`;

// Hoe ver de vraag zelf reikt. Een soort met een bereik van veertien
// kilometer is onbereikbaar als er maar twaalf opgehaald worden: dan staat er
// een getal in de tabel dat nooit iets doet, en dat is erger dan een lager
// getal, want het leest alsof het werkt. Gevonden door review.
const reach = Math.max(near, ...Object.values(KINDS).map((k) => k.within), BRAND.within);

await mkdir(OUT, { recursive: true });

for (const field of fields) {
  console.log(`${field.icao}`);
  const data = await cachedOverpass(
    query(field.lat, field.lon, Math.round(reach)),
    `${CACHE}/${field.icao}.overpass.json`,
    refresh,
  );

  const seen = new Map();
  for (const el of data.elements ?? []) {
    const tags = el.tags ?? {};
    const lat = el.lat ?? el.center?.lat;
    const lon = el.lon ?? el.center?.lon;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const what = kindOf(tags);
    if (!what) continue;
    const name = tags.name ?? tags.brand ?? tags.operator ?? null;
    if (what.named && !name) continue;

    const dx = (lon - field.lon) * M_PER_DEG * Math.cos(field.lat * Math.PI / 180);
    const dy = (lat - field.lat) * M_PER_DEG;
    const away = Math.hypot(dx, dy);
    // `--near` is the circle that was asked for; each kind's own reach is how
    // far that kind is worth carrying, and the smaller of the two wins.
    if (away > Math.min(near, what.within)) continue;

    const known = heightOf(tags);
    // A floor only throws away the ones whose height OSM *knows* is small.
    // Applying it to the fallback would delete the whole kind at a stroke:
    // every unmeasured tower would be exactly 40 m and either all of them
    // pass or none do.
    if (what.floor && known !== null && known < what.floor) continue;

    const key = `${el.type}/${el.id}`;
    seen.set(key, {
      id: key,
      kind: what.kind,
      name,
      brand: tags['brand:wikidata'] ?? null,
      lat: Number(lat.toFixed(6)),
      lon: Number(lon.toFixed(6)),
      height: Math.round(known ?? what.height),
      away: Math.round(away),
    });
  }

  // Each kind fills its own quota, tallest first and nearest to break a tie.
  // One list sorted on one score cannot do this: the kind with the highest
  // fallback height takes every place and the rest of the aerodrome is
  // silent, which is what the first bake of Schiphol did.
  // En wat er dan nog dubbel staat, ontdubbeld op de plek zelf. `building:part`
  // is niet de enige manier waarop OpenStreetMap één ding meer dan eens
  // noteert: boven Schiphol staan vier losse knopen van 144 tot 149 meter op
  // dezelfde honderdste graad, en dat is één zendmast. Vier decimalen is
  // ongeveer elf meter; wat daarbinnen van dezelfde soort is, is hetzelfde
  // ding, en de hoogste wint.
  const opPlek = new Map();
  for (const mark of seen.values()) {
    const spot = `${mark.kind}@${mark.lat.toFixed(4)},${mark.lon.toFixed(4)}`;
    const had = opPlek.get(spot);
    if (!had || mark.height > had.height) opPlek.set(spot, mark);
  }

  const byKind = new Map();
  for (const mark of opPlek.values()) {
    if (!byKind.has(mark.kind)) byKind.set(mark.kind, []);
    byKind.get(mark.kind).push(mark);
  }
  const landmarks = [];
  for (const [kind, list] of byKind) {
    list.sort((a, b) => b.height - a.height || a.away - b.away);
    landmarks.push(...list.slice(0, CAPS[kind] ?? 10));
  }
  landmarks.sort((a, b) => a.away - b.away);
  if (landmarks.length > keep) landmarks.length = keep;
  const out = landmarks.map(({ away, ...rest }) => rest);

  const tally = {};
  for (const l of out) tally[l.kind] = (tally[l.kind] ?? 0) + 1;
  console.log(`  ${out.length} van ${seen.size} gehouden (${seen.size - opPlek.size} dubbel):`,
    Object.entries(tally).map(([k, n]) => `${k} ${n}`).join(', '));

  await writeFile(`${OUT}/${field.icao}.json`, `${JSON.stringify({
    icao: field.icao,
    generated: new Date().toISOString(),
    attribution: '© OpenStreetMap contributors, ODbL',
    centre: [field.lat, field.lon],
    near: Math.round(near),
    landmarks: out,
  })}\n`);
  console.log(`  ${OUT}/${field.icao}.json`);
}
