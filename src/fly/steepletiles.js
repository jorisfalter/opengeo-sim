// Church towers, domes and minarets, anywhere on earth: where they stand and
// what they look like. steeples.js puts them in the world.
//
// A church, a chapel and a mosque were blocks like every other building, and
// the tower is what a pilot finds a village by. Measured 2026-12-31 at 48
// paved fields drawn at random, eight in each of six regions: 41 have a place
// of worship mapped within 5 km, and not one of them had a tower.
//
// They are read from the zoom-14 tile the skyline reads its tall buildings
// from (skylinetiles.js), so they cost no download: a `place_of_worship` point
// with its religion, and the footprint of the building it lies in. A point in
// no building (one in ten) gets nothing.
//
// The map says that it is a church and how large, not what stands on it. That
// comes from the footprint and from STYLES, which is general knowledge of how
// these places build and not a survey, as the REGIONS of roofs.js are.
//
// No Cesium and no DOM: the tile worker runs it, and a Node test.
import { degreeMetres, dice, rectangle } from './roofs.js';
import { decodePoints, decodeTile, ringArea, tileBounds, tileToLonLat } from './vectortile.js';

const EARTH = 40075016.686;
const DEEP_M = 4; // into the ground, for the slope under it
const MIN_AREA_M2 = 45;
const MAX_AREA_M2 = 12000; // more is a campus or a shopping centre with a chapel in it
export const STEEPLES_AT_MOST = 80; // in one tile; central Florence has 60

/**
 * The height of a church's walls and roof, without its tower, by its
 * footprint. Fitted to the 538 churches with a height in the map in 22 cities
 * (medians 8, 11, 12, 14 and 15 m from under 200 to over 1,500 m²).
 */
export const naveHeight = (area) => Math.min(24, 5.5 + 0.24 * Math.sqrt(area));

/** Whether the height somebody gave a church must be that of its spire. */
export const isSpireHeight = (h, area) => h > 25 && h > 2 * naveHeight(area);

/** Where a church with a height far above its roof has that from its spire. */
export const inEurope = (lat, lon) => lat > 34.5 && lat < 72 && lon > -25 && lon < 45;

// The kinds of church tower, first match wins: [south, west, north, east,
// kind, share of the churches that have one].
const STYLES = [
  [36, 19.5, 43.6, 29.8, 'dome', 0.85], // Greece, Bulgaria, Macedonia
  [42, 19.3, 46.2, 22.8, 'dome', 0.85], // Serbia
  [43.6, 22.8, 48.3, 30, 'dome', 0.85], // Romania, Moldova
  [44, 24, 72, 45, 'dome', 0.85, [53.9, 20, 72, 28.2]], // Ukraine, Belarus, Russia
  [44, 45, 75, 180, 'dome', 0.8], // Russia beyond the Volga
  [38.8, 40, 43.6, 47, 'dome', 0.85], // Georgia, Armenia
  [34.5, -10, 43.9, 19.3, 'campanile', 0.85], // Iberia, Italy, the south of France
  [43.9, 6.6, 46.2, 14, 'campanile', 0.9], // northern Italy
  [34.5, -25, 72, 45, 'spire', 0.88], // the rest of Europe
  [24.5, -170, 72, -52, 'steeple', 0.5], // the United States and Canada
  [-56, -118, 32.6, -34, 'belfry', 0.65], // Latin America
  [4.5, 116, 21, 127, 'belfry', 0.6], // the Philippines
  [-48, 110, -10, 180, 'steeple', 0.35], // Australia and New Zealand
];
const ELSEWHERE = ['belfry', 0.4];

/** What kind of tower churches have round a point, and how many of them have one. */
export function churchStyle(lat, lon) {
  for (const [s, w, n, e, kind, share, not] of STYLES) {
    if (lat < s || lat > n || lon < w || lon > e) continue;
    if (not && lat >= not[0] && lat <= not[2] && lon >= not[1] && lon <= not[3]) continue; // the Baltic states and Finland
    return { kind, share };
  }
  return { kind: ELSEWHERE[0], share: ELSEWHERE[1] };
}

/** What share of the mosques has a dome and a minaret: in much of the West it is a house. */
export function mosqueShare(lat, lon) {
  if (lat > 42.5 && lat < 72 && lon > -25 && lon < 15) return 0.12;
  if (lon < -30) return 0.25;
  return lat < -10 && lon > 110 ? 0.3 : 0.9;
}

// Halls that are built without a tower, by the names they carry.
const NO_TOWER = /kingdom hall|sal[aã]o do reino|sal[oó]n del reino|salle du royaume|k[oö]nigreichssaal|sala del regno|sala kr[oó]lestwa|rikets sal|ministr|ministér|fellowship|gospel|outreach|worship cent|christian cent|assembl[eéy]i?|tabern[aá]c|pentecost|evang[eé]lica|universal do reino|scientist|salvation army|heilsarmee|parish hall|gemeindehaus|gemeindezentrum|parsonage|rectory|office/i;

const mix = (list, value) => list[Math.min(list.length - 1, Math.floor(value * list.length))];
const STONE = [[0.78, 0.74, 0.66], [0.84, 0.81, 0.74], [0.70, 0.66, 0.60], [0.88, 0.86, 0.81]];
const WHITE = [[0.92, 0.92, 0.90], [0.88, 0.87, 0.84]];
const BRICK = [[0.58, 0.38, 0.31], [0.66, 0.50, 0.40]];
const SLATE = [[0.30, 0.32, 0.35], [0.36, 0.37, 0.39], [0.42, 0.55, 0.49], [0.44, 0.31, 0.26]];
const CLAY = [[0.62, 0.40, 0.30], [0.67, 0.46, 0.35], [0.55, 0.38, 0.30]];
const ONION = [[0.80, 0.64, 0.25], [0.30, 0.45, 0.38], [0.29, 0.38, 0.54], [0.45, 0.47, 0.49]];
const LEAD = [[0.52, 0.55, 0.58], [0.58, 0.60, 0.62]];
const DOMES = [[0.28, 0.50, 0.38], [0.86, 0.85, 0.80], [0.78, 0.66, 0.32], [0.34, 0.58, 0.60], [0.74, 0.75, 0.75]];

/**
 * An outline of [radius, height, colour] turned round the point x, y, as
 * triangles added to `mesh`. Four sides make a square tower with its walls
 * along `turn`; the colour is that of the face that ends there.
 */
function turned(mesh, x, y, turn, sides, profile) {
  const wide = sides === 4 ? Math.SQRT2 : 1;
  const from = turn + (sides === 4 ? Math.PI / 4 : 0);
  const at = (r, z, k) => {
    const a = from + ((k % sides) / sides) * 2 * Math.PI;
    return [x + Math.cos(a) * r * wide, y + Math.sin(a) * r * wide, z];
  };
  for (let i = 1; i < profile.length; i += 1) {
    const [r0, z0] = profile[i - 1];
    const [r1, z1, colour] = profile[i];
    for (let k = 0; k < sides; k += 1) {
      const [a, b, c, d] = [at(r0, z0, k), at(r0, z0, k + 1), at(r1, z1, k + 1), at(r1, z1, k)];
      if (r0 > 0) mesh.push([a, b, c, colour]);
      if (r1 > 0) mesh.push([a, c, d, colour]);
    }
  }
}

/** Half a ball or an onion on a wall that ends at height z with radius r. */
const ball = (r, z, colour) => [0.35, 0.7, 1.05, 1.35].map((a) => [r * Math.cos(a), z + r * Math.sin(a), colour])
  .concat([[0, z + r * 1.12, colour]]);
const onion = (r, z, colour) => [
  [r * 1.18, z + r * 0.5, colour], [r * 1.05, z + r * 1.05, colour], [r * 0.5, z + r * 1.7, colour],
  [r * 0.12, z + r * 2.2, colour], [0, z + r * 2.9, colour],
];

const inRing = (p, x, y) => {
  let hit = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i, i += 1) {
    const [a, b] = p[i];
    const [c, d] = p[j];
    if ((b > y) !== (d > y) && x < ((c - a) * (y - b)) / (d - b) + a) hit = !hit;
  }
  return hit;
};

/**
 * The first place on the way from (x, y) to the middle that is inside with
 * `room` to spare along and across, else the first that is inside, or null.
 */
function inward(p, x, y, box, room = 0) {
  let first = null;
  for (let t = 0; t <= 1; t += 0.05) {
    const [a, b] = [x + (box.x - x) * t, y + (box.y - y) * t];
    if (!inRing(p, a, b)) continue;
    first ??= [a, b];
    if ([[1, 1], [1, -1], [-1, 1], [-1, -1]].every(([u, v]) =>
      inRing(p, a + room * (u * box.c - v * box.s), b + room * (u * box.s + v * box.c)))) return [a, b];
  }
  return first;
}

/**
 * What stands on one place of worship, or null where nothing does.
 *
 * @param {number[][]} p  its footprint, [east, north] in metres from lat, lon
 * @param {{lat: number, lon: number, area: number, religion: string, name?: string, tagged?: number|null}} o
 *   `tagged` is the height the map gives the building, if it gives one
 * @returns {{triangles: Array, top: number, kind: string}|null}  triangles of
 *   three [east, north, up] and a colour
 */
export function steepleOn(p, { lat, lon, area, religion, name = '', tagged = null }) {
  if (area < MIN_AREA_M2 || area > MAX_AREA_M2) return null;
  const box = rectangle(p);
  if (!box || box.half < 2) return null;
  const luck = (salt) => dice(lat, lon, salt);
  const spired = tagged !== null && isSpireHeight(tagged, area);
  // A chapel in a tower block is not a church as tall as the block.
  if (spired && !inEurope(lat, lon)) return null;
  const body = spired || tagged === null ? naveHeight(area) : tagged;
  const turn = Math.atan2(box.s, box.c);
  const root = Math.sqrt(area);
  const mesh = [];

  if (religion === 'muslim') {
    if (luck(11) > mosqueShare(lat, lon)) return null;
    // Overture's walls are 4.5 to 9 m by the same footprint; this one's rise
    // out of any of them.
    const roof = (spired ? null : tagged) ?? (area < 100 ? 4.5 : area < 400 ? 7 : 9);
    const turkish = lat > 35.8 && lat < 47 && lon > 13 && lon < 45;
    const wall = mix(WHITE.concat(STONE.slice(0, 2)), luck(12));
    const cover = mix(turkish ? LEAD : DOMES, luck(13));
    const r = Math.min(11, box.half * (turkish ? 0.72 : 0.5));
    const [x, y] = inward(p, box.x, box.y, box) ?? [box.x, box.y];
    turned(mesh, x, y, turn, 12, [[r, -DEEP_M], [r, roof + r * 0.35, wall], ...ball(r, roof + r * 0.35, cover)]);
    let top = roof + r * 1.5;
    const minarets = area < 90 ? 0 : area < 1100 ? 1 : area < 4000 ? 2 : 4;
    const high = Math.min(62, 14 + 0.75 * root);
    const thin = Math.min(2, 0.8 + high * 0.018);
    const corners = [[-1, -1], [-1, 1], [1, 1], [1, -1]];
    const first = luck(14) < 0.5 ? 0 : 1;
    for (let i = 0; i < minarets; i += 1) {
      const [u, v] = minarets === 1 ? corners[first] : corners[i];
      const [du, dv] = [u * (box.long - thin * 1.3), v * (box.half - thin * 1.3)];
      const spot = inward(p, box.x + du * box.c - dv * box.s, box.y + du * box.s + dv * box.c, box, thin);
      if (!spot) continue;
      const deck = high * 0.72;
      const shaft = [[thin * 1.25, -DEEP_M], [thin * 1.25, high * 0.25, wall], [thin, high * 0.27, wall],
        [thin, deck, wall], [thin * 1.7, deck + 0.8, wall], [thin * 1.7, deck + 1.8, wall], [thin * 0.8, deck + 1.8, wall]];
      turned(mesh, ...spot, turn, 8, turkish
        ? [...shaft, [thin * 0.8, high * 0.82, wall], [thin, high * 0.82, cover], [0, high, cover]]
        : [...shaft, [thin * 0.8, high * 0.9, wall], ...onion(thin * 0.8, high * 0.9, cover)]);
      top = Math.max(top, high);
    }
    return { triangles: mesh, top, kind: 'mosque' };
  }

  if (religion !== 'christian' || NO_TOWER.test(name)) return null;
  const { kind, share } = churchStyle(lat, lon);
  if (!spired && luck(11) > share) return null;
  // Altars are to the east, so the tower is at the west end; a church that
  // lies north and south has it at either.
  const east = Math.abs(box.c) > 0.5 ? Math.sign(box.c) : luck(12) < 0.5 ? 1 : -1;
  const end = (side, off = 0) => {
    const along = -east * (box.long - side);
    return inward(p, box.x + along * box.c - off * box.s, box.y + along * box.s + off * box.c, box, side * 0.8);
  };
  const chapel = area < 110;
  const tower = (side, spot, profile) => { if (spot) turned(mesh, ...spot, turn, 4, [[side, -DEEP_M], ...profile]); };
  let top = 0;

  if (chapel) {
    // A bell-cote: a small turret on the end of the ridge.
    const side = Math.min(1.1, box.half * 0.3);
    const wall = mix(kind === 'steeple' ? WHITE : STONE, luck(13));
    const cover = mix(kind === 'dome' ? ONION : kind === 'campanile' || kind === 'belfry' ? CLAY : SLATE, luck(14));
    top = body + 4.5;
    tower(side, end(side * 1.2), [[side, body + 2, wall], [side * 1.25, body + 2, cover], [0, top, cover]]);
  } else if (kind === 'dome') {
    const wall = mix(WHITE.concat(STONE.slice(0, 2)), luck(13));
    const cover = mix(lat < 43.6 && lon > 19 && lon < 30 ? CLAY : ONION, luck(14));
    const r = Math.min(6, box.half * 0.45);
    const middle = inward(p, box.x, box.y, box) ?? [box.x, box.y];
    const drum = body + r * 1.3;
    turned(mesh, ...middle, turn, 12, [[r, -DEEP_M], [r, drum, wall], ...(lat < 47 ? ball(r, drum, cover) : onion(r, drum, cover))]);
    top = drum + r * (lat < 47 ? 1.12 : 2.9);
    const side = Math.min(3.2, Math.max(1.5, box.half * 0.3));
    const high = Math.min(60, spired ? tagged : 9 + 0.75 * root);
    tower(side, end(side), [[side, high * 0.75, wall], ...onion(side, high * 0.75, cover)]);
    top = Math.max(top, high * 0.75 + side * 2.9);
  } else if (kind === 'campanile') {
    const wall = mix(STONE.concat(BRICK.slice(1)), luck(13));
    const cover = mix(CLAY, luck(14));
    const side = Math.min(3.8, Math.max(1.6, box.half * 0.26));
    top = spired ? tagged : Math.min(65, 9 + 0.9 * root);
    const eave = top - side * 1.3;
    tower(side, end(side), [[side, eave, wall], [side * 1.12, eave, cover], [0, top, cover]]);
  } else if (kind === 'spire') {
    const wall = mix(STONE.concat(BRICK.slice(0, 1)), luck(13));
    const cover = mix(SLATE, luck(14));
    const side = Math.min(4.2, Math.max(1.7, box.half * 0.28)) * (0.85 + 0.3 * luck(16));
    top = spired ? tagged : Math.min(85, 12 + (1 + 0.4 * luck(15)) * root);
    const eave = Math.max(body + 3, top * 0.56);
    tower(side, end(side), [[side, eave, wall], [side * 1.08, eave, cover], [0, Math.max(top, eave + side * 2), cover]]);
    top = Math.max(top, eave + side * 2);
  } else if (kind === 'steeple') {
    if (area > 3500) return null; // a hall with a car park round it
    // A box on the ridge, a lantern and a needle, as they are carpentered.
    const wall = mix(WHITE, luck(13));
    const cover = luck(14) < 0.5 ? WHITE[1] : SLATE[1];
    const side = Math.min(2.6, Math.max(1.2, box.half * 0.22));
    top = Math.min(48, body + 5 + 0.36 * root);
    const eave = body + (top - body) * 0.35;
    tower(side, end(side), [[side, eave, wall], [side * 0.72, eave, wall], [side * 0.72, eave + 1.8, wall], [0, top, cover]]);
  } else {
    const wall = mix(WHITE.concat(STONE.slice(0, 2)), luck(13));
    const cover = mix(CLAY.concat(WHITE), luck(14));
    const side = Math.min(3.2, Math.max(1.4, box.half * 0.26));
    top = Math.min(45, body + 5 + 0.28 * root);
    const eave = top - side * 1.6;
    // Two of them on the front of a wide one.
    const pair = box.half > 7 && area > 450;
    for (const off of pair ? [box.half - side, side - box.half] : [0]) {
      tower(side, end(side, off), [[side, eave, wall], [side * 1.1, eave, cover], [0, top, cover]]);
    }
  }
  return mesh.length ? { triangles: mesh, top, kind } : null;
}

/**
 * The towers, domes and minarets of one OpenMapTiles tile.
 *
 * @returns {{list: {lat: number, lon: number, top: number, area: number, kind: string, parted: boolean,
 *   xyz: Float32Array, rgb: Float32Array}[], spired: Set<object>}}
 *   `xyz` triangles, nine numbers each, metres east, north and up from the
 *   ground at lat, lon; `rgb` a colour for each triangle. `parted`: the map
 *   has the building in three dimensions, which the skyline draws from afar.
 *   `spired` holds the tile's building features whose height is their spire's
 */
export function steeples(bytes, z, x, y, { cap = STEEPLES_AT_MOST, skip = null, buildings = null } = {}) {
  const points = decodePoints(bytes, ['poi']).filter(({ props, extent, x: u, y: v }) =>
    props.class === 'place_of_worship' && (props.subclass === 'christian' || props.subclass === 'muslim')
    // What lies in the margin is the neighbour's.
    && u >= 0 && v >= 0 && u < extent && v < extent);
  const list = [];
  const spired = new Set();
  if (!points.length) return { list, spired };
  const [south, , north] = tileBounds(z, x, y);
  const metres = (EARTH * Math.cos((((south + north) / 2) * Math.PI) / 180)) / 2 ** z;
  const houses = (buildings ?? decodeTile(bytes, ['building'])).flatMap((f) => f.polygons.map((polygon) => {
    const ring = polygon[0];
    let [w, s, e, n] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [u, v] of ring) { w = Math.min(w, u); e = Math.max(e, u); s = Math.min(s, v); n = Math.max(n, v); }
    return { f, ring, w, s, e, n };
  }));
  const taken = new Set();
  for (const { props, extent, x: u, y: v } of points) {
    // The whole building, not a part of it, where it is mapped in both.
    const house = houses.filter((b) => u >= b.w && u <= b.e && v >= b.s && v <= b.n && inRing(b.ring, u, v))
      .sort((a, b) => Math.abs(ringArea(b.ring)) - Math.abs(ringArea(a.ring)))[0];
    if (!house || taken.has(house)) continue;
    taken.add(house);
    const { f, ring } = house;
    const unit = metres / f.extent;
    const area = Math.abs(ringArea(ring)) * unit * unit;
    const [cu, cv] = [(house.w + house.e) / 2, (house.s + house.n) / 2];
    const [lon, lat] = tileToLonLat(z, x, y, cu, cv, f.extent);
    if (skip?.(lat, lon)) continue;
    const [perLat, perLon] = degreeMetres(lat);
    const p = ring.map(([a, b]) => {
      const [lo, la] = tileToLonLat(z, x, y, a, b, f.extent);
      return [(lo - lon) * perLon, (la - lat) * perLat];
    });
    // OpenMapTiles writes 5 where nobody gave a height.
    const h = f.props.render_height;
    const tagged = Number.isFinite(h) && h > 5 ? h : null;
    const made = steepleOn(p, { lat, lon, area, religion: props.subclass, name: props.name ?? '', tagged });
    if (!made) continue;
    if (made.kind !== 'mosque' && tagged !== null && isSpireHeight(tagged, area)) spired.add(f);
    list.push({
      lat, lon, area, top: made.top, kind: made.kind, parted: Boolean(f.props.hide_3d),
      xyz: Float32Array.from(made.triangles.flatMap(([a, b, c]) => [...a, ...b, ...c])),
      rgb: Float32Array.from(made.triangles.flatMap(([, , , colour]) => colour)),
    });
  }
  list.sort((a, b) => b.top - a.top);
  if (list.length > cap) list.length = cap;
  return { list, spired };
}
