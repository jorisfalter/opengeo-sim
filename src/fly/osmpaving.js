// Any aerodrome's concrete, from OpenStreetMap, on the day you fly there.
//
// The baked files in public/fly/paving/ are sixteen fields out of twenty-nine
// thousand. Everywhere else pavement.js drew nothing, so the runway was
// whatever the orthophoto showed, which at eye height is a smear and where
// the photo is 10 m Sentinel is sand. Baking more does not scale. So the
// question build-paving.mjs asks once per baked field is asked here from the
// browser, for whichever field is next, and the answer is turned into the
// same shape and kept in the browser for a month.
//
// Four sources, best first:
//
//   1. the baked file, when there is one. It is the same query, so the
//      answer is the same, and it costs nobody's Overpass server anything;
//   2. the Overpass answer, from IndexedDB if it was fetched before and from
//      the network if not;
//   3. the same lines from the vector tiles (pavingtiles.js), when Overpass
//      is slow or does not answer: no widths and no surfaces, but the
//      taxiways and aprons are there;
//   4. the runways in the index, drawn: a ribbon on the line OurAirports
//      gives, the published width, the designators painted on. That is
//      what shows while the others are still on their way, and it stays at
//      a field OpenStreetMap has not traced — and runways the tracing has missed are
//      added to it, because a paved runway in the index that the map leaves out
//      still has to be drawn.
//
// The conversion is shared with scripts/build-paving.mjs, so the baked
// files and the fetched answers are one shape by construction rather than by
// agreement. Nothing in this file needs Cesium; scripts/test-paving.mjs runs
// it in node.
import { plainLine, runwayLine } from './airports.js';
import { endName, frameAt, runwaysOf, unpaved } from './paving.js';

const M_PER_DEG = 111320;
const FT = 0.3048;
// How far around the runway ends to ask. Schiphol's furthest apron is a
// kilometre and a bit from the nearest threshold.
export const PAD_M = 1500;

export const KINDS = new Set(['runway', 'taxiway', 'taxilane', 'apron', 'stopway', 'blast_pad']);

/** The box round every runway end, padded, which is what an aerodrome is. */
export function pavingBox(field) {
  const lats = [field.lat];
  const lons = [field.lon];
  for (const rw of field.runways ?? []) {
    if (Number.isFinite(rw.leLat)) lats.push(rw.leLat, rw.heLat);
    if (Number.isFinite(rw.leLon)) lons.push(rw.leLon, rw.heLon);
  }
  // A row whose two ends are on different continents (see runwayLine) would
  // make this a box the size of an ocean. Nothing worth drawing is more than
  // ten kilometres from the airport point.
  const keep = (values, centre, span) => values.filter((v) => Math.abs(v - centre) < span);
  const padLat = PAD_M / M_PER_DEG;
  const padLon = PAD_M / (M_PER_DEG * Math.cos(field.lat * (Math.PI / 180)));
  const la = keep(lats, field.lat, 0.1);
  const lo = keep(lons, field.lon, 0.1 / Math.max(0.05, Math.cos(field.lat * (Math.PI / 180))));
  return [
    Math.min(...la) - padLat,
    Math.min(...lo) - padLon,
    Math.max(...la) + padLat,
    Math.max(...lo) + padLon,
  ];
}

/** The Overpass question for one box: the same one the baker asks. */
export function pavingQuery([s, w, n, e], timeout = 180) {
  const box = `${s},${w},${n},${e}`;
  return `[out:json][timeout:${timeout}];
(
  way["aeroway"~"^(runway|taxiway|taxilane|apron|stopway)$"](${box});
  way["area:aeroway"~"^(runway|taxiway|taxilane|apron)$"](${box});
  relation["aeroway"="apron"](${box});
);
out body geom;`;
}

/** The index runways whose designator matches an OpenStreetMap ref. */
function indexRunways(field, ref) {
  if (!ref) return [];
  const names = String(ref).split('/').map((s) => s.trim().toUpperCase());
  return (field?.runways ?? []).filter((rw) => names.includes(String(rw.leId ?? '').toUpperCase())
    || names.includes(String(rw.heId ?? '').toUpperCase()));
}

/** The published width of the runway whose designator matches, in metres. */
function runwayWidth(field, ref) {
  const [rw] = indexRunways(field, ref);
  return rw?.widthFt > 0 ? Math.round(rw.widthFt * FT) : null;
}

/**
 * Whether the index says the runway of this name is grass or gravel. Every
 * row of that name has to say so: 289 fields carry one pair of numbers twice,
 * once as asphalt and once as the grass beside it.
 */
function softInIndex(field, ref) {
  const rows = indexRunways(field, ref);
  return rows.length > 0 && rows.every((rw) => rw.surface === 'soft');
}

const round = (value) => Math.round(value * 1e7) / 1e7;

const samePoint = (a, b) => a[0] === b[0] && a[1] === b[1];
const isClosed = (line) => line.length > 3 && samePoint(line[0], line[line.length - 1]);

/**
 * The member ways of one role, joined end to end into rings.
 *
 * A multipolygon's outline is whatever ways the mapper had to hand: the
 * apron's own edge, a stretch of taxiway edge, the terminal's wall. Each
 * arrives as its own member, in any order and pointing either way, and an
 * apron in several parts has several such outlines. Reading the first
 * member as "the outline" drew one part of several, or one side of a
 * shape closed straight across: Zürich had 30 of its 60 hectares of apron,
 * and of OpenStreetMap's 1,040 apron relations 641 are of this kind, at
 * 334 airfields, most of the large hubs among them (2026-12-30).
 *
 * Closed rings come first; a line that never closes is a relation with a
 * member missing and is returned after them, for the caller to judge.
 */
export function ringsOf(members, role) {
  const loose = (members ?? [])
    .filter((m) => m.role === role && (m.geometry ?? []).length >= 2)
    .map((m) => m.geometry.map((p) => [round(p.lat), round(p.lon)]));
  const lines = [];
  while (loose.length) {
    let line = loose.shift();
    for (let grown = true; grown && !isClosed(line);) {
      grown = false;
      const head = line[0];
      const tail = line[line.length - 1];
      for (let i = 0; i < loose.length; i += 1) {
        const way = loose[i];
        if (samePoint(way[0], tail)) line = line.concat(way.slice(1));
        else if (samePoint(way[way.length - 1], tail)) line = line.concat(way.slice(0, -1).reverse());
        else if (samePoint(way[way.length - 1], head)) line = way.slice(0, -1).concat(line);
        else if (samePoint(way[0], head)) line = way.slice(1).reverse().concat(line);
        else continue;
        loose.splice(i, 1);
        grown = true;
        break;
      }
    }
    lines.push(line);
  }
  return [...lines.filter(isClosed), ...lines.filter((line) => !isClosed(line))];
}

/** Whether [lat, lon] lies inside a closed ring of such points. */
function inRing([lat, lon], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [a, b] = ring[i];
    const [c, d] = ring[j];
    if ((a > lat) !== (c > lat) && lon < b + ((lat - a) / (c - a)) * (d - b)) inside = !inside;
  }
  return inside;
}

/**
 * The outlines of one element, each with the holes that lie in it: a way is
 * its own outline, a relation is its outer members joined into rings.
 */
function outlinesOf(element) {
  if (element.geometry) {
    return [{ points: element.geometry.map((p) => [round(p.lat), round(p.lon)]), holes: [] }];
  }
  const outers = ringsOf(element.members, 'outer');
  // Whatever closes. Where nothing does, the longest piece, which is what
  // a relation of one open way has always been drawn from.
  const rings = outers.some(isClosed)
    ? outers.filter(isClosed)
    : outers.sort((a, b) => b.length - a.length).slice(0, 1);
  const inners = ringsOf(element.members, 'inner').filter((ring) => ring.length >= 3);
  // A hole is in the part that holds most of its corners: one corner is
  // not enough to go by, a grass island often shares a node with the edge.
  const holder = (hole) => {
    const inside = rings.map((ring) => hole.filter((point) => inRing(point, ring)).length);
    const most = Math.max(...inside);
    return most > 0 ? inside.indexOf(most) : -1;
  };
  const held = rings.length === 1 ? null : inners.map(holder);
  return rings.map((points, i) => ({
    points,
    holes: held ? inners.filter((_, k) => held[k] === i) : inners,
  }));
}

/**
 * An Overpass answer as the surfaces pavement.js draws.
 *
 * kind is runway | taxiway | taxilane | apron | stopway | blast_pad.
 * area=true means `points` is an outline; area=false means it is a
 * centreline that `width` metres wide. A relation in several parts is a
 * surface per part: `r12`, `r12.2`, `r12.3`.
 */
export function surfacesFromOverpass(data, field) {
  const surfaces = [];
  for (const element of data?.elements ?? []) {
    const tags = element.tags ?? {};
    const kind = tags['area:aeroway'] ?? tags.aeroway;
    if (!KINDS.has(kind)) continue;
    const tagged = Number.parseFloat(tags.width);
    for (const [part, { points, holes }] of outlinesOf(element).entries()) {
      if (points.length < 2) continue;
      const closed = isClosed(points);
      // An outline is an outline: anything tagged area:aeroway, anything that
      // is an apron, and any closed way. Everything else is a centreline, and
      // then the width is what matters.
      const area = Boolean(tags['area:aeroway']) || kind === 'apron' || tags.area === 'yes'
        || (closed && kind !== 'runway' && kind !== 'taxiway');
      const width = area ? null
        : (Number.isFinite(tagged) && tagged > 0 ? tagged
          : (kind === 'runway' ? runwayWidth(field, tags.ref) : null));
      surfaces.push({
        id: `${element.type[0]}${element.id}${part ? `.${part + 1}` : ''}`,
        kind,
        ref: tags.ref ?? null,
        width,
        closed,
        area,
        // A runway traced without a surface is drawn as asphalt, which is
        // right for most. Where the index says the runway of that name is
        // grass or gravel, it is that (04V Saguache, 7,745 ft of gravel).
        surface: tags.surface
          ?? (kind === 'runway' && softInIndex(field, tags.ref) ? 'unpaved' : null),
        points,
        ...(holes.length ? { holes } : {}),
      });
    }
  }
  return surfaces;
}

/** The whole payload, in the shape of a baked file. */
export function pavingPayload(icao, surfaces, bbox, generated = new Date().toISOString()) {
  return {
    icao,
    generated,
    attribution: '© OpenStreetMap contributors (ODbL)',
    bbox: bbox.map(round),
    surfaces,
  };
}

// ---- the runway when OpenStreetMap has none ------------------------------

// Shorter than this is a strip a drawn slab would only make worse: grass
// fields are `soft` in the index anyway, and a hard runway under two hundred
// metres is a helipad that has been typed in as a runway.
const MIN_DRAWN_M = 200;
// Further than this from the airport point, a runway is another airport's.
const FAR_M = 5000;

/**
 * How wide to draw a runway the index does not give a width for: by length,
 * the way runways are built. A 45 m default on a 700 m strip draws a car
 * park.
 */
const widthForLength = (length) => (length >= 2400 ? 45 : length >= 1200 ? 30 : 18);

/**
 * Whether an index runway is paved. `hard` is, and so is a long `other`:
 * what is left in `other` is the surface OurAirports leaves empty or writes
 * as UNK, X, C or N, and then the length decides: 4,000 ft of runway is
 * taken to be paved. Concrete itself (CON, the way Los Angeles and Zürich
 * spell it) and grass and gravel (GRS, GRE, GRVL) are sorted into `hard` and
 * `soft` by scripts/lib/runway-surface.mjs since 2026-12-25; before that
 * they were `other` too, and 409 long gravel and grass strips were drawn
 * here as concrete.
 */
export const paved = (rw) => rw.surface === 'hard' || (rw.surface === 'other' && rw.lengthFt >= 4000);

/**
 * The index's paved runways, as centreline surfaces.
 *
 * The line is the one the rest of the simulator uses: `runwayLine` for the
 * runway a field is started on, so that you start on the slab and not beside
 * it, and `plainLine` for the others, which draws a secondary runway where the
 * data says or not at all. A runway the start had to lay out from its number
 * (`laidOut`) is a guess about where the asphalt is, and a guess is not drawn.
 * Nor is anything unpaved: a grey slab on a grass strip is worse than the
 * photograph. Those are `drawnStrips`, below.
 */
export const drawnRunways = (airport) => runwaysFromIndex(airport, paved, null);

/**
 * The index's grass and gravel runways, as centreline surfaces: the same
 * lines under the same rules, but `unpaved`, which pavement.js draws as a row
 * of white markers down each side and, where the photograph is coarse, a
 * thin wash for the strip itself. 14,484 fields have no
 * other runway, and until 2026-12-27 nothing at all was drawn at them: on a
 * photograph of ten metres to the pixel the strip you were standing on was
 * not there.
 */
export const drawnStrips = (airport) => runwaysFromIndex(airport, (rw) => rw.surface === 'soft', 'unpaved');

function runwaysFromIndex(airport, wanted, surface) {
  const out = [];
  const scale = M_PER_DEG * Math.cos((airport.lat * Math.PI) / 180);
  (airport.runways ?? []).forEach((rw, i) => {
    if (!wanted(rw)) return;
    let line;
    if (i === 0) {
      const first = runwayLine(airport);
      if (!first || first.laidOut) return;
      line = first;
    } else {
      line = plainLine(airport, rw);
    }
    if (!line || !(line.length >= MIN_DRAWN_M)) return;
    // A row that agrees with itself and is somewhere else entirely: Laboulaye
    // (SASQ) carries the ends of a runway 1,300 km north, at Jujuy. Its two
    // ends are consistent, so neither line function can tell; the airport
    // point can.
    const away = Math.hypot((line.lat - airport.lat) * M_PER_DEG, (line.lon - airport.lon) * scale);
    if (away > FAR_M) return;
    const rad = (line.heading * Math.PI) / 180;
    const half = line.length / 2;
    const dLat = (Math.cos(rad) * half) / M_PER_DEG;
    const dLon = (Math.sin(rad) * half) / scale;
    const width = rw.widthFt > 0
      ? Math.min(80, Math.max(10, Math.round(rw.widthFt * FT)))
      : widthForLength(line.length);
    const ref = [rw.leId, rw.heId].filter(Boolean).join('/') || null;
    out.push({
      id: `idx${i}`,
      kind: 'runway',
      ref,
      width,
      closed: false,
      area: false,
      surface,
      drawn: true,
      points: [
        [round(line.lat - dLat), round(line.lon - dLon)],
        [round(line.lat + dLat), round(line.lon + dLon)],
      ],
    });
  });
  return out;
}

/**
 * How far each runway end's threshold is displaced, in metres, from the
 * index: `{ '18R': 270, '36L': 0, ... }`. pavement.js counts the rubber from
 * the threshold, and OpenStreetMap does not say where that is.
 */
export function displacedEnds(airport) {
  const out = {};
  for (const rw of airport?.runways ?? []) {
    for (const [name, ft] of [[rw.leId, rw.leDisplacedFt], [rw.heId, rw.heDisplacedFt]]) {
      const key = endName(name);
      if (key && Number.isFinite(ft) && !(key in out)) out[key] = Math.round(ft * FT);
    }
  }
  return out;
}

/** '09L/27R' and '9L/27R' and '27R/09L' are the same runway. */
const refEnds = (ref) => new Set(String(ref ?? '').toUpperCase().split(/[/;,]/)
  .map((s) => s.trim().replace(/^0+(?=\d)/, '')).filter(Boolean));

// How close an OpenStreetMap runway has to come to the index line, at a
// quarter, half and three quarters of its length, to be that runway. Parallel
// runways are at least 210 m apart where they are used at the same time and
// rarely closer than 120 m anywhere; a crossing runway passes near the middle
// point and nowhere near the other two.
const COVER_M = 80;

function segmentDistance(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

function inside(p, ring) {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

/** Metres from a point to a surface's pavement, in a local frame. */
function distanceTo(p, surface, to) {
  const xy = surface.points.map(to);
  if (surface.area && xy.length >= 3 && inside(p, xy)) return 0;
  let best = Infinity;
  for (let i = 1; i < xy.length; i += 1) best = Math.min(best, segmentDistance(p, xy[i - 1], xy[i]));
  if (!surface.area) best -= (surface.width > 0 ? surface.width : 45) / 2;
  return Math.max(0, best);
}

/**
 * Whether OpenStreetMap already has the runway the index draws: by name, or
 * by lying along it. By name first, because the index line can be hundreds
 * of metres out (LICP is 550 m along its own axis) and then drawing it as
 * well would put a second runway next to the real one.
 */
export function covered(drawn, surfaces) {
  const runways = surfaces.filter((s) => s.kind === 'runway' && !s.drawn);
  if (!runways.length) return false;
  const want = refEnds(drawn.ref);
  if (want.size && runways.some((s) => [...refEnds(s.ref)].some((end) => want.has(end)))) return true;
  const [a, b] = drawn.points;
  const lat0 = (a[0] + b[0]) / 2;
  const scale = M_PER_DEG * Math.cos((lat0 * Math.PI) / 180);
  const to = ([lat, lon]) => [(lon - a[1]) * scale, (lat - a[0]) * M_PER_DEG];
  const [ax, ay] = to(a);
  const [bx, by] = to(b);
  return [0.25, 0.5, 0.75].every((t) => {
    const p = [ax + (bx - ax) * t, ay + (by - ay) * t];
    return runways.some((s) => distanceTo(p, s, to) <= COVER_M);
  });
}

/**
 * What to draw at a field: the surfaces OpenStreetMap has, plus every runway
 * of the index it does not, paved (a slab) or not (its markers). With no OSM
 * surfaces at all this is the drawn runways alone.
 */
export function withDrawnRunways(surfaces, airport) {
  const have = surfaces ?? [];
  if (!airport) return have;
  const slabs = drawnRunways(airport).filter((rw) => !covered(rw, have));
  // A grass strip the index lays on top of a paved runway it also has — the
  // same ends typed in twice, once per surface — would put markers on the
  // asphalt. Beside it is fine: that is where a club field's grass runway is.
  const strips = drawnStrips(airport)
    .filter((rw) => !covered(rw, have) && !slabs.some((slab) => overlapping(rw, slab)));
  const missing = [...slabs, ...strips];
  return missing.length ? [...have, ...missing] : have;
}

/** Whether two drawn runways lie on the same ground: their ribbons overlap at a quarter, half or three quarters. */
function overlapping(strip, slab) {
  const [a, b] = slab.points;
  const scale = M_PER_DEG * Math.cos((a[0] * Math.PI) / 180);
  const to = ([lat, lon]) => [(lon - a[1]) * scale, (lat - a[0]) * M_PER_DEG];
  const [p, q] = strip.points.map(to);
  const reach = (strip.width + slab.width) / 2;
  return [0.25, 0.5, 0.75].some((t) => segmentDistance(
    [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t], to(a), to(b),
  ) < reach);
}

/**
 * How good the pavement at a field is, for the survey:
 *
 *   full    OpenStreetMap's runways and its taxiways or aprons, nothing drawn
 *           from the index;
 *   mixed   OpenStreetMap's surfaces plus a runway it did not have, drawn;
 *   runways OpenStreetMap's runways and nothing else;
 *   ground  OpenStreetMap's taxiways or aprons and no runway at all;
 *   drawn   only the index's runways, drawn on its line;
 *   none    nothing drawn at all.
 */
export function pavingGrade(surfaces) {
  // The grade is about pavement: a grass strip's markers from the index
  // are neither a gap in OpenStreetMap's concrete nor concrete of ours.
  const list = (surfaces ?? []).filter((s) => !(s.drawn && unpaved(s)));
  const osm = list.filter((s) => !s.drawn);
  const drawn = list.length > osm.length;
  if (!osm.length) return drawn ? 'drawn' : 'none';
  if (drawn) return 'mixed';
  const runway = osm.some((s) => s.kind === 'runway');
  const ground = osm.some((s) => s.kind !== 'runway');
  if (runway && ground) return 'full';
  return runway ? 'runways' : 'ground';
}

/**
 * The surfaces of the vector tiles, less the runways nobody can say are paved.
 *
 * A tile does not carry the surface. A runway with a name has the index to say
 * so; one without is as often the gliding club's grass beside the asphalt,
 * and stays only where it lies in line with a named one, which is how the
 * displaced ends are mapped. A name the index does not have (runways are
 * renumbered) says nothing either at a field that also has grass or gravel.
 * A paved runway left out here is drawn from the index by `withDrawnRunways`.
 */
export function withoutDoubtfulRunways(surfaces, field) {
  if (!surfaces.length) return surfaces;
  const soft = (field?.runways ?? []).some((rw) => rw.surface === 'soft');
  const known = surfaces.filter((s) => s.kind !== 'runway' || !s.ref || !soft
    || indexRunways(field, s.ref).length > 0);
  const { to } = frameAt(...surfaces[0].points[0]);
  const { runways } = runwaysOf(known.filter((s) => !unpaved(s)), to);
  const inLine = new Set([...runways.values()].flatMap((rw) => rw.ends.pieces ?? []));
  return known.filter((s) => s.kind !== 'runway' || s.ref || inLine.has(s));
}

// ---- fetching and keeping ------------------------------------------------

// A taxiway does not move, but OpenStreetMap is edited every day. The same
// month ground.js keeps its answers for.
const MAX_AGE = 30 * 24 * 3600 * 1000;
// A field OpenStreetMap has nothing for is asked again after a week: it may
// have been traced since, and asking every visit is rude.
const EMPTY_AGE = 7 * 24 * 3600 * 1000;
// A field whose question failed is not asked again for two minutes, and not
// at all after the second failure on one page: a box Overpass times out on
// will time out again, and the drawn runway is already there.
const RETRY_MS = 120000;
const MAX_TRIES = 2;
// How long Overpass has before the tiles are asked as well. It answers a
// field in about a second when it is well.
const STAND_IN_MS = 3000;
// A hard ceiling on how often one page asks Overpass for pavement, prefetch
// and all. A two-hour cross-country passes perhaps a dozen fields.
const PAGE_BUDGET = 24;
// Of which a prefetch may not spend the last few: those are for the field
// you are actually at.
const WARM_RESERVE = 4;
// What the browser store may hold, roughly: Charles de Gaulle is 324 kB, a
// regional field 10 to 40.
const STORE_BUDGET = 25_000_000;

/**
 * IndexedDB as a key-value shelf, or nothing. localStorage is five megabytes
 * shared with everything else, and ground.js already uses two of them; one
 * large airport would fill what is left.
 */
export function idbShelf(name = 'opengeo-paving') {
  if (typeof indexedDB === 'undefined') return null;
  let opened = null;
  const open = () => {
    opened ??= new Promise((resolve, reject) => {
      const request = indexedDB.open(name, 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore('fields');
        request.result.createObjectStore('meta');
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    return opened;
  };
  const run = (stores, mode, work) => open().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(stores, mode);
    let result;
    Promise.resolve(work(tx)).then((value) => { result = value; }, (error) => {
      reject(error);
      try { tx.abort(); } catch { /* already finished */ }
    });
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  }));
  const req = (request) => new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return {
    async get(key) {
      return run(['fields'], 'readonly', (tx) => req(tx.objectStore('fields').get(key)));
    },
    async put(key, value, size) {
      await run(['fields', 'meta'], 'readwrite', async (tx) => {
        tx.objectStore('fields').put(value, key);
        tx.objectStore('meta').put({ at: value.at, size }, key);
      });
      // Oldest out when the shelf is over budget.
      const meta = await run(['meta'], 'readonly', async (tx) => {
        const store = tx.objectStore('meta');
        const [keys, values] = await Promise.all([req(store.getAllKeys()), req(store.getAll())]);
        return keys.map((k, i) => ({ k, ...values[i] }));
      });
      let used = meta.reduce((sum, m) => sum + (m.size || 0), 0);
      if (used <= STORE_BUDGET) return;
      meta.sort((x, y) => x.at - y.at);
      const out = [];
      for (const m of meta) {
        if (used <= STORE_BUDGET || m.k === key) continue;
        used -= m.size || 0;
        out.push(m.k);
      }
      await run(['fields', 'meta'], 'readwrite', (tx) => {
        for (const k of out) {
          tx.objectStore('fields').delete(k);
          tx.objectStore('meta').delete(k);
        }
      });
    },
  };
}

// How relations are read, written on the shelf beside each answer. 2 is
// every part of a multipolygon (`ringsOf`); an answer shelved before that
// which has a relation in it may hold a first part only, and is asked again
// rather than kept for the rest of its month. Answers of ways alone were
// read the same way then as now and stay.
const READING = 2;
const misread = (kept) => (kept.reading ?? 1) < READING
  && kept.data.surfaces.some((surface) => String(surface.id).startsWith('r'));

/** A field with a paved runway, or any runway of 3,000 ft or more. */
export const worthAsking = (airport) => (airport.runways ?? [])
  .some((rw) => paved(rw) || rw.lengthFt >= 3000);

/**
 * Where a field's concrete comes from, with the memory of what was asked.
 *
 * @param {object} deps
 * @param {(icao: string) => Promise<object|null>} deps.baked  the baked file, or null
 * @param {(query: string) => Promise<object>} deps.ask        an Overpass answer
 * @param {((box: number[]) => Promise<object>)|null} [deps.tiles]  the same
 *   answer from the vector tiles, for when `ask` fails or is slow
 * @param {object|null} [deps.shelf]                           get/put store, or null
 * @param {() => number} [deps.now]
 */
export function createPavingSource({ baked, ask, tiles = null, shelf = null, now = () => Date.now() }) {
  const memory = new Map();
  const failed = new Map();
  const tries = new Map();
  let busy = null;
  let issued = 0;
  const stats = { baked: 0, shelf: 0, network: 0, tiles: 0, failed: 0 };

  /** The baked file, else a fresh answer on the shelf, else null. */
  async function nearby(airport) {
    const icao = airport.ident.toUpperCase();
    const file = await baked(icao).catch(() => null);
    if (file?.surfaces) {
      stats.baked += 1;
      return { ...file, from: 'baked' };
    }
    // A grass strip or a heliport is not worth a question to somebody
    // else's server: there is nothing on it a drawn surface would improve.
    // Flying across the United States passes one of those every few miles.
    if (!worthAsking(airport)) {
      return { ...pavingPayload(icao, [], pavingBox(airport)), from: 'skipped' };
    }
    const kept = shelf ? await shelf.get(icao).catch(() => null) : null;
    if (kept?.data?.surfaces && !misread(kept)
      && now() - kept.at < (kept.data.surfaces.length ? MAX_AGE : EMPTY_AGE)) {
      stats.shelf += 1;
      return { ...kept.data, from: 'shelf' };
    }
    return null;
  }

  async function network(airport) {
    const icao = airport.ident.toUpperCase();
    // One question at a time, whoever asks.
    while (busy) await busy.catch(() => {});
    if (issued >= PAGE_BUDGET) throw new Error('page budget spent');
    issued += 1;
    const box = pavingBox(airport);
    const job = ask(pavingQuery(box, 60)).then((data) => {
      const payload = pavingPayload(icao, surfacesFromOverpass(data, airport), box);
      stats.network += 1;
      if (shelf) {
        const text = JSON.stringify(payload);
        shelf.put(icao, { at: now(), reading: READING, data: payload }, text.length).catch(() => {});
      }
      return { ...payload, from: 'network' };
    });
    busy = job;
    try {
      return await job;
    } finally {
      if (busy === job) busy = null;
    }
  }

  const standIns = new Map();
  /**
   * The field from the vector tiles; rejects where they have nothing either.
   * Kept for the page and not on the shelf: next time Overpass is asked again.
   */
  function standIn(airport) {
    const icao = airport.ident.toUpperCase();
    if (!standIns.has(icao)) {
      const job = (async () => {
        // Where the index has no paved runway the taxiways are grass or gravel
        // as well, and a tile would have them all drawn as asphalt.
        if (!tiles || !(airport.runways ?? []).some(paved)) throw new Error('no tiles');
        const box = pavingBox(airport);
        const surfaces = withoutDoubtfulRunways(surfacesFromOverpass(await tiles(box), airport), airport);
        if (!surfaces.length) throw new Error('not in the tiles');
        stats.tiles += 1;
        return { ...pavingPayload(icao, surfaces, box), from: 'tiles' };
      })();
      standIns.set(icao, job);
      job.catch(() => standIns.delete(icao));
    }
    return standIns.get(icao);
  }

  const refused = (icao) => (tries.get(icao) ?? 0) >= MAX_TRIES
    || now() - (failed.get(icao) ?? -Infinity) < RETRY_MS;

  /**
   * The best payload there is for a field, OpenStreetMap's or baked, without
   * the drawn runways — or a rejection when none can be had right now. When
   * Overpass fails that is the tiles' answer, `from: 'tiles'`.
   *
   * With `network: false` only what costs nobody anything is looked at, the
   * baked file and the shelf, and a field that would need a question
   * rejects with `deferred` and is not remembered as a failure.
   */
  function get(airport, { network: online = true } = {}) {
    const icao = airport.ident.toUpperCase();
    if (memory.has(icao)) return memory.get(icao);
    if (refused(icao)) return Promise.reject(new Error('asked recently'));
    const job = (async () => {
      const found = await nearby(airport);
      if (found) return found;
      if (!online) {
        const error = new Error('deferred');
        error.deferred = true;
        throw error;
      }
      return network(airport).catch((error) => standIn(airport).catch(() => { throw error; }));
    })();
    memory.set(icao, job);
    job.catch((error) => {
      if (memory.get(icao) === job) memory.delete(icao);
      if (error.deferred) return;
      failed.set(icao, now());
      tries.set(icao, (tries.get(icao) ?? 0) + 1);
      stats.failed += 1;
    });
    return job;
  }

  /**
   * `get`, for somebody who is looking at the field: when the answer is not
   * there after `waitMs`, `draw` is given the tiles' in the meantime, and
   * then the real one when it comes. Resolves when there is nothing more to
   * come, and rejects like `get`.
   */
  async function follow(airport, draw, waitMs = STAND_IN_MS) {
    let over = false;
    let early = false;
    const timer = setTimeout(() => {
      standIn(airport).then((payload) => {
        if (over) return;
        early = true;
        draw(payload);
      }, () => {});
    }, waitMs);
    let data;
    try {
      data = await get(airport);
    } finally {
      over = true;
      clearTimeout(timer);
    }
    if (!(early && data.from === 'tiles')) draw(data);
  }

  return {
    get,
    follow,
    /**
     * Fetch a field ahead of arriving there. Does nothing while another
     * question is out, so a prefetch never queues behind or in front of the
     * field you are actually at.
     */
    warm(airport) {
      if (!airport || busy || issued >= PAGE_BUDGET - WARM_RESERVE) return false;
      const icao = airport.ident.toUpperCase();
      if (memory.has(icao) || refused(icao)) return false;
      get(airport).catch(() => {});
      return true;
    },
    known: (icao) => memory.has(String(icao).toUpperCase()),
    get state() {
      return { ...stats, issued, busy: Boolean(busy), fields: memory.size };
    },
  };
}
