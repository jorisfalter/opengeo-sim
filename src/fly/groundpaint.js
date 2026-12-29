// Streets on the ground, anywhere on earth.
//
// Outside the countries that publish aerial photography the ground is
// Sentinel-2: one pixel is ten metres. From cruise that is a photograph.
// On an approach, three hundred metres up, it is a green and brown smear
// with boxes standing on it, and the thing that makes a town read as a town
// from that height — its streets — is narrower than one pixel and so is not
// there at all. Measured 2026-12-25 on final at eight ordinary airports on
// five continents (Ribeirão Preto, Mombasa, Coimbatore, Townsville, Regina,
// Samarkand, Lombok, Djerba): not one street visible at any of them.
//
// The streets are known, though: OpenStreetMap has them nearly everywhere,
// and OpenFreeMap serves them as vector tiles with no key. So they are
// painted: every road and railway of the tile, at its real width, into a
// transparent picture that is laid over the Sentinel base as one more
// imagery layer. An imagery layer rather than geometry because Cesium then
// does everything that is hard about it: it drapes over the terrain, it is
// tiled and thrown away by the same quadtree as the photograph, it goes
// dark at night with every other layer (sky.js turns their brightness
// down), and it costs a texture, not a draw call.
//
// The layer goes directly above the base and below every national
// photograph. Where a country's own photography is drawn it is opaque and
// covers the paint, which is right: a 20 cm photograph has its own streets
// in it. Where that photography has a hole, or stops at a border, the paint
// shows with the Sentinel that shows there.
//
// No Cesium and no DOM in this file, so scripts/test-groundpaint.mjs runs it
// in node; groundpaintlayer.js is the part that hands it to Cesium.
import { retryImagery } from './imageryretry.js';
import { LINE_M, PITCH_PAINT, STRIPE_M, pitchOf, pitchRings } from './pitches.js';
import { decodeLines, readTile } from './vectortile.js';
import { findStreetTiles } from './streettiles.js';

export const PAINT_CREDIT = 'Streets: OpenFreeMap © OpenMapTiles, © OpenStreetMap contributors';
/** OpenFreeMap's deepest level; everything finer is drawn from it. */
export const VECTOR_ZOOM = 14;
/**
 * The coarsest and finest imagery levels that are painted. At 14 a pixel is
 * nine metres and only the wide roads leave a mark; below it nothing would.
 * At 16 it is 2.4 m at the equator and 1.5 m at fifty degrees, a residential
 * street three or four pixels wide. Level 17 was tried and measured: on
 * final at Ribeirão Preto the paint held 92 MB of texture against 54 MB at
 * 16, and from approach height the two pictures could not be told apart.
 */
export const MIN_LEVEL = 14;
export const MAX_LEVEL = 16;
/**
 * The finest level where a national photograph may lie over the paint. The
 * paint is then drawn and, almost everywhere, never seen, so it is kept
 * coarse there: one level less is a quarter of the texture.
 */
export const COVERED_LEVEL = 15;
export const TILE_PX = 256;

// Where the paint is not made at all: ground that is certainly under a
// national photograph, [south, west, north, east]. The rule for everywhere
// else is in groundpaintlayer.js and needs no list; these few boxes are
// here because measured at Chambéry that rule still left 32 MB of streets
// under BD ORTHO that nobody will ever see, and at JFK 45 MB under NAIP, and
// those are the fields this simulator starts at.
//
// Each box is drawn well inside its country, because the two ways of being
// wrong are not alike: a box too small costs memory along a border, a box
// too large takes the streets away from somebody else's town. So no box
// for Germany (Hamburg and Bremen have no photograph, and Hesse has none
// above zoom 16), none for Italy (the national service comes and goes), and
// the edges stop short of Andorra, Luxembourg, Monaco, Ontario's southern
// tip, Vancouver Island and Mexico.
export const PHOTOGRAPHED = [
  // France between the Pyrenees and the Ardennes, with Geneva and the
  // Savoie; the strip of Piedmont west of 7 E is Italy's photograph.
  [43.9, -1.0, 49.0, 7.0],
  // The western and central United States, under NAIP.
  [33.0, -124.6, 48.2, -97.5],
  // The eastern United States south of Lake Erie.
  [30.8, -97.5, 41.6, -70.0],
];

/** Whether a point is certainly under a national photograph. */
export const photographed = (lat, lon) => PHOTOGRAPHED
  .some(([south, west, north, east]) => lat >= south && lat <= north && lon >= west && lon <= east);

const EQUATOR_PIXEL = 156543.03; // metres per pixel at level 0, 256 px tiles

// What is painted, widest last so that a main road lies over the side
// streets that join it. Widths are of the paved surface in metres. OSM draws
// a dual carriageway as two lines, so a motorway's width is one carriageway.
//
// An allowlist: the tile also carries ferries (a line across the sea), piers,
// footpaths (in a well-mapped town every pavement is one, and painted they
// double every street) and roads under construction.
export const STYLES = [
  { key: 'track', classes: ['track'], width: 3, colour: [136, 122, 100] },
  { key: 'service', classes: ['service'], width: 4, colour: [112, 112, 110] },
  { key: 'minor', classes: ['minor', 'busway', 'raceway'], width: 6, colour: [104, 104, 103] },
  { key: 'tertiary', classes: ['tertiary'], width: 7.5, colour: [98, 98, 98] },
  { key: 'secondary', classes: ['secondary'], width: 9, colour: [94, 94, 95] },
  { key: 'primary', classes: ['primary', 'trunk'], width: 10.5, colour: [90, 90, 92] },
  { key: 'motorway', classes: ['motorway'], width: 11.5, colour: [86, 86, 89] },
  // Ballast and sleepers, seen from above: a dark, slightly brown band.
  { key: 'rail', classes: ['rail'], width: 3.5, colour: [84, 76, 70] },
];
// A road OSM knows to be unpaved is the colour of the ground it is made of,
// and a little narrower than its paved class.
const UNPAVED = { colour: [146, 130, 106], scale: 0.8 };
const STYLE_OF = new Map(STYLES.flatMap((style, order) => style.classes.map((c) => [c, { ...style, order }])));

/** Metres one pixel of a 256 px tile covers at this level and latitude. */
export const metresPerPixel = (level, lat) => (EQUATOR_PIXEL * Math.cos((lat * Math.PI) / 180)) / 2 ** level;

/** Latitude of the middle of a Web Mercator tile row. */
export function tileMidLat(level, y) {
  const n = Math.PI - (2 * Math.PI * (y + 0.5)) / 2 ** level;
  return (180 / Math.PI) * Math.atan(Math.sinh(n));
}

/** Longitude of the middle of a Web Mercator tile column. */
export const tileMidLon = (level, x) => ((x + 0.5) / 2 ** level) * 360 - 180;

/**
 * The roads of one vector tile, grouped by how they are painted.
 *
 * Coordinates are kept as fractions of the tile (0 to 1, a little outside
 * for the tile's buffer), so the same strokes paint any imagery tile under
 * it by one scale and one shift.
 *
 * @returns {{order: number, key: string, width: number, colour: number[],
 *   lines: {points: Float32Array, box: number[]}[]}[]} sorted in painting order
 */
export function strokesOf(bytes) {
  const groups = new Map();
  for (const feature of decodeLines(bytes, ['transportation'])) {
    const { props, extent } = feature;
    const style = STYLE_OF.get(props.class);
    // A tunnel is under the ground the photograph shows.
    if (!style || props.brunnel === 'tunnel') continue;
    const unpaved = props.surface === 'unpaved' && style.key !== 'rail';
    const key = unpaved ? `${style.key}:unpaved` : style.key;
    let group = groups.get(key);
    if (!group) {
      group = {
        // Unpaved under paved of the same class.
        order: style.order * 2 + (unpaved ? 0 : 1),
        key,
        width: style.width * (unpaved ? UNPAVED.scale : 1),
        colour: unpaved ? UNPAVED.colour : style.colour,
        lines: [],
      };
      groups.set(key, group);
    }
    for (const line of feature.lines) {
      const points = new Float32Array(line.length * 2);
      let minU = Infinity; let minV = Infinity; let maxU = -Infinity; let maxV = -Infinity;
      for (let i = 0; i < line.length; i += 1) {
        const u = line[i][0] / extent;
        const v = line[i][1] / extent;
        points[i * 2] = u;
        points[i * 2 + 1] = v;
        if (u < minU) minU = u; if (u > maxU) maxU = u;
        if (v < minV) minV = v; if (v > maxV) maxV = v;
      }
      group.lines.push({ points, box: [minU, minV, maxU, maxV] });
    }
  }
  // Sports pitches, under every road: outlines only, which paintTile turns
  // into grass and white lines (pitches.js). In the shape of a group of
  // lines, so that it crosses from the worker as the roads do (roadread.js).
  const pitches = pitchRings(bytes);
  if (pitches.length) groups.set('pitch', { order: -1, key: 'pitch', pitch: true, width: 0, colour: PITCH_PAINT.field.colour, lines: pitches });
  return [...groups.values()].sort((a, b) => a.order - b.order);
}

// What each outline is painted as, worked out once: the outlines live as
// long as their vector tile does (createStrokeSource).
const pitchKept = new WeakMap();

/**
 * Paint the pitches of a group: grass first, then the mower's stripes, then
 * the lines, so that two pitches side by side share an unbroken edge.
 *
 * @returns {number} how many pitches reach into this tile
 */
function paintPitches(ctx, group, { u0, v0, span, scale, mpp, unit }) {
  const seen = [];
  for (const ring of group.lines) {
    const { box } = ring;
    if (box[2] < u0 || box[0] > u0 + 1 / span || box[3] < v0 || box[1] > v0 + 1 / span) continue;
    let pitch = pitchKept.get(ring);
    if (pitch === undefined) {
      pitch = pitchOf(ring.points, unit);
      pitchKept.set(ring, pitch);
    }
    if (pitch) seen.push([ring.points, pitch]);
  }
  if (!seen.length) return 0;
  const trace = (points) => {
    ctx.moveTo((points[0] - u0) * scale, (points[1] - v0) * scale);
    for (let i = 2; i < points.length; i += 2) ctx.lineTo((points[i] - u0) * scale, (points[i + 1] - v0) * scale);
  };
  const fill = ({ colour: [r, g, b], alpha }, shapes) => {
    if (!shapes.length) return;
    ctx.fillStyle = `rgba(${r},${g},${b},${alpha})`;
    // One at a time: two outlines that overlap would otherwise cancel out.
    for (const shape of shapes) {
      ctx.beginPath();
      trace(shape);
      ctx.closePath();
      ctx.fill();
    }
  };
  for (const kind of ['plain', 'small', 'field', 'court']) {
    fill(PITCH_PAINT[kind], seen.filter(([, pitch]) => pitch.kind === kind).map(([points]) => points));
  }
  // A stripe under two pixels wide is a moiré, not a mown lawn.
  if (STRIPE_M / mpp >= 2) fill(PITCH_PAINT.stripe, seen.flatMap(([, pitch]) => pitch.stripes));
  const px = LINE_M / mpp;
  const lines = seen.flatMap(([, pitch]) => pitch.lines);
  if (px >= 0.2 && lines.length) {
    ctx.beginPath();
    for (const line of lines) trace(line);
    const [r, g, b] = PITCH_PAINT.line.colour;
    ctx.strokeStyle = `rgba(${r},${g},${b},${Math.min(1, px).toFixed(2)})`;
    ctx.lineWidth = Math.max(1, px);
    ctx.stroke();
  }
  return seen.length;
}

/** The vector tile an imagery tile is painted from, and where in it the imagery tile lies. */
export function sourceOf(level, x, y) {
  const down = Math.max(0, level - VECTOR_ZOOM);
  const span = 2 ** down;
  const vx = Math.floor(x / span);
  const vy = Math.floor(y / span);
  // Fraction of the vector tile at the imagery tile's west and north edge.
  return { z: VECTOR_ZOOM, x: vx, y: vy, span, u0: (x - vx * span) / span, v0: (y - vy * span) / span };
}

/**
 * Paint one imagery tile.
 *
 * `ctx` is a 2D canvas context, or anything with the members used here,
 * which is how the tests read back what was drawn. A road narrower than a
 * pixel is drawn one pixel wide and proportionally fainter, so from further
 * away the streets fade out rather than turn into a mesh of hairlines; below
 * a fifth of a pixel it is left out.
 *
 * @param {boolean} [pitches] false leaves the sports pitches out (under snow)
 * @returns {number} how many lines and pitches were drawn; 0 means the tile is empty
 */
export function paintTile(ctx, strokes, level, x, y, size = TILE_PX, pitches = true) {
  if (level < MIN_LEVEL) return 0;
  const { span, u0, v0, y: vy } = sourceOf(level, x, y);
  const mpp = metresPerPixel(level, tileMidLat(level, y)) * (TILE_PX / size);
  const scale = span * size;
  let drawn = 0;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (const group of strokes) {
    if (group.pitch) {
      if (!pitches) continue;
      // Metres in one vector tile, at its own latitude: the same for every
      // picture painted from it.
      const unit = metresPerPixel(VECTOR_ZOOM, tileMidLat(VECTOR_ZOOM, vy)) * TILE_PX;
      drawn += paintPitches(ctx, group, { u0, v0, span, scale, mpp, unit });
      continue;
    }
    const px = group.width / mpp;
    if (px < 0.2) continue;
    const width = Math.max(1, px);
    // What reaches into this tile, with the half width of the stroke.
    const margin = width / 2 / scale;
    const west = u0 - margin;
    const north = v0 - margin;
    const east = u0 + 1 / span + margin;
    const south = v0 + 1 / span + margin;
    let any = false;
    for (const { points, box } of group.lines) {
      if (box[2] < west || box[0] > east || box[3] < north || box[1] > south) continue;
      if (!any) {
        ctx.beginPath();
        any = true;
      }
      ctx.moveTo((points[0] - u0) * scale, (points[1] - v0) * scale);
      for (let i = 2; i < points.length; i += 2) {
        ctx.lineTo((points[i] - u0) * scale, (points[i + 1] - v0) * scale);
      }
      drawn += 1;
    }
    if (!any) continue;
    const [r, g, b] = group.colour;
    ctx.strokeStyle = `rgba(${r},${g},${b},${Math.min(1, px).toFixed(2)})`;
    ctx.lineWidth = width;
    ctx.stroke();
  }
  return drawn;
}

/**
 * The tile URL template for OpenFreeMap's current planet: the same TileJSON
 * the street lamps read (streettiles.js), so one copy of how it is found.
 */
export const findPaintTiles = findStreetTiles;

/**
 * The strokes of any vector tile, fetched once and kept.
 *
 * Sixteen imagery tiles at level 16 lie under one vector tile, so the
 * same tile is asked for many times in a second; they all wait on one
 * request. A tile that fails is forgotten, so the next imagery tile over it
 * asks again, and a service that cannot be found at all is left alone for a
 * minute rather than asked once per tile.
 *
 * The globe asks for a picture once, so `onBack` is called when vector tiles
 * failed and the service answers again: the moment to lay the pictures anew.
 * The asking in between is imageryretry.js, one tile at a time.
 *
 * @param {object} [options]
 * @param {number} [options.keep] vector tiles held decoded; oldest goes first
 * @param {(url: string) => Promise<object>} [options.read] what fetches and
 *   decodes one tile; left out, it is done here. groundpaintlayer.js hands in
 *   one that has it done in a worker (roadread.js).
 */
export function createStrokeSource({
  fetchImpl = (...a) => fetch(...a), template = null, keep = 48, now = () => Date.now(),
  read = (url) => readTile(fetchImpl, url, strokesOf), onBack = null,
} = {}) {
  const tiles = new Map();
  let found = template ? Promise.resolve(template) : null;
  let quietUntil = 0;
  // Vector tiles read, their decoded size, and requests that failed.
  const stats = { fetched: 0, bytes: 0, errors: 0 };

  // The retry's own questions come without a `request` and are let through
  // while the rest wait out the minute.
  const load = async (z, x, y, request) => {
    if (request && now() < quietUntil) throw new Error('street tiles not reachable');
    if (!found) {
      found = findPaintTiles(fetchImpl);
      found.catch(() => {
        found = null;
        quietUntil = now() + 60000;
      });
    }
    const url = (await found).replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y));
    const got = await read(url);
    quietUntil = 0;
    // The sea, and beyond the edge of the map.
    if (got.none) return [];
    stats.fetched += 1;
    stats.bytes += got.bytes;
    return got.decoded ?? [];
  };
  const asker = { requestImage: (x, y, z, request) => load(z, x, y, request) };
  if (onBack) retryImagery(asker, { reload: onBack });

  return {
    stats,
    /** @returns {Promise<object[]>} the strokes; rejects when the tile could not be read */
    strokes(z, x, y) {
      const key = `${z}/${x}/${y}`;
      let entry = tiles.get(key);
      if (entry) {
        // Asked for again: the newest once more.
        tiles.delete(key);
        tiles.set(key, entry);
        return entry;
      }
      entry = asker.requestImage(x, y, z, {});
      entry.catch(() => {
        stats.errors += 1;
        if (tiles.get(key) === entry) tiles.delete(key);
      });
      tiles.set(key, entry);
      while (tiles.size > keep) tiles.delete(tiles.keys().next().value);
      return entry;
    },
  };
}
