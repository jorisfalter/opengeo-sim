// Roads on the ground, anywhere on earth: which, how wide, and how drawn.
//
// Where a country publishes its orthophotos the ground is 20 cm a pixel and
// every lane is in the photograph. Everywhere else the ground is Sentinel-2
// at ten metres a pixel, and at ten metres a road is not there: a street is
// six metres wide. From a thousand feet over Lagos or Nairobi the streamed
// buildings stood on a soft green-brown smear with nothing between them,
// and the thing a town is organised by — and a pilot reads a town by — was
// missing. See docs/flight-view.md, "Roads on the ground".
//
// So the roads are drawn back in, from the one open source that has them
// everywhere: OpenStreetMap, as OpenFreeMap serves it in vector tiles (the
// OpenMapTiles schema, no key, open CORS). They are not geometry. Each
// imagery tile the globe asks for is painted on a small transparent canvas
// and draped like a photograph, so the roads follow the terrain, go dark at
// night and fade into the haze with the ground they lie on, and cost a
// tablet a texture and not a single triangle.
//
// A road is drawn at its real width in metres, in the grey that asphalt has
// from the air, and that is the whole style. No casing, no colour by class:
// the aim is what an orthophoto shows, not a map.
//
// No Cesium and no DOM in here, so scripts/test-roads.mjs runs it in node.
import { retryImagery } from './imageryretry.js';
import { promptFetch } from './steadyfetch.js';
import { decodeLines, readTile } from './vectortile.js';

export const ROADS_TILEJSON = 'https://tiles.openfreemap.org/planet';
export const ROADS_CREDIT = 'Roads: OpenFreeMap © OpenMapTiles, © OpenStreetMap contributors';

const EARTH = 40075016.686;
// The deepest zoom that is read; finer imagery tiles are cut from it.
// OpenFreeMap goes one deeper, and zoom 14 is not used, for what it weighs:
// a vector tile carries every layer of the map and not only its roads —
// 614 kB unpacked over São Paulo at zoom 14, most of it buildings — and a
// view needs four times as many of them. Zoom 13 already has every street
// and service road, to 1.2 m, half a pixel of the finest canvas drawn here.
// What it lacks is farm tracks. Measured in docs/flight-view.md.
export const SOURCE_MAX_ZOOM = 13;
// Imagery levels, for the 512-pixel tiles roaddrape.js asks for. At level 11
// a pixel is 38 m at the equator and only a motorway still leaves a trace;
// at 15 it is 2.4 m and a residential street is two to three pixels wide,
// which is where a photograph of it would start to show its kerbs.
export const MIN_LEVEL = 11;
export const MAX_LEVEL = 15;

// Asphalt from the air is a middle grey, a little warm; a road nobody has
// surfaced is the colour of the soil, lighter than what grows beside it.
// Where OpenStreetMap does not say, a main road is taken as paved and a back
// street as something between the two, because that is what it is as often
// as not outside Europe.
const ASPHALT = [112, 111, 108];
const UNSURE = [134, 127, 116];
const EARTHEN = [172, 148, 116];
const BALLAST = [96, 88, 82];

// Width is the carriageway in metres: OpenStreetMap maps the two halves of
// a motorway as two lines, so eleven is one half with its shoulder. `rank`
// is the drawing order, least first, so a main road crosses over a lane.
const CLASSES = {
  // Not in a zoom-13 tile, so only seen if the source is ever read deeper.
  track: { rank: 0, width: 2.8, alpha: 0.5, unpaved: true },
  service: { rank: 1, width: 3.6, alpha: 0.6 },
  minor: { rank: 2, width: 6, alpha: 0.78 },
  tertiary: { rank: 3, width: 7, alpha: 0.84, paved: true },
  secondary: { rank: 4, width: 8, alpha: 0.88, paved: true },
  primary: { rank: 5, width: 9, alpha: 0.9, paved: true },
  trunk: { rank: 6, width: 9, alpha: 0.9, paved: true },
  motorway: { rank: 7, width: 11, alpha: 0.92, paved: true },
  rail: { rank: 8, width: 3.4, alpha: 0.75, rail: true },
};

/**
 * How one feature of the `transportation` layer is drawn, or null when it
 * is not: footpaths and ferries, roads under construction, and anything in
 * a tunnel, which nobody above can see.
 *
 * @returns {{rank: number, width: number, alpha: number, rgb: number[]}|null}
 */
export function roadStyle(props) {
  const kind = CLASSES[props.class];
  if (!kind || props.brunnel === 'tunnel') return null;
  // Sidings and yard tracks are `rail` with a service tag: half the bed.
  if (kind.rail) return { rank: kind.rank, width: props.service ? 2.4 : kind.width, alpha: kind.alpha, rgb: BALLAST };
  const unpaved = props.surface === 'unpaved' || (kind.unpaved && props.surface !== 'paved');
  const paved = props.surface === 'paved' || (kind.paved && !unpaved);
  return {
    rank: kind.rank,
    // A slip road is one lane and a hard shoulder.
    width: props.ramp ? Math.min(kind.width, 6) : kind.width,
    alpha: kind.alpha,
    rgb: unpaved ? EARTHEN : paved ? ASPHALT : UNSURE,
  };
}

/**
 * The roads of one vector tile, ready to be drawn any number of times.
 *
 * Grouped by style, in drawing order; each line is a flat [x, y, x, y, ...]
 * in tile units with its bounding box, so a canvas that shows a sixteenth
 * of the tile can skip the lines that do not cross it.
 *
 * @returns {{extent: number, groups: {rank: number, width: number, alpha: number, rgb: number[],
 *   lines: {xy: Float32Array, box: number[]}[]}[], lines: number}}
 */
export function decodeRoads(bytes) {
  const groups = new Map();
  let extent = 4096;
  let count = 0;
  for (const feature of decodeLines(bytes, ['transportation'])) {
    const style = roadStyle(feature.props);
    if (!style) continue;
    extent = feature.extent;
    const key = `${style.rank}|${style.width}|${style.rgb[0]}`;
    let group = groups.get(key);
    if (!group) {
      group = { ...style, lines: [] };
      groups.set(key, group);
    }
    for (const line of feature.lines) {
      const xy = new Float32Array(line.length * 2);
      let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
      for (let i = 0; i < line.length; i += 1) {
        const [x, y] = line[i];
        xy[i * 2] = x;
        xy[i * 2 + 1] = y;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
      group.lines.push({ xy, box: [minX, minY, maxX, maxY] });
      count += 1;
    }
  }
  return {
    extent,
    groups: [...groups.values()].sort((a, b) => a.rank - b.rank || a.width - b.width),
    lines: count,
  };
}

/**
 * The vector tile an imagery tile is drawn from, and where in it.
 *
 * Down to the source's deepest zoom it is the tile of the same name. Below
 * that it is the ancestor at that zoom, magnified `scale` times, of which
 * the imagery tile is the square that starts `ox`, `oy` of its own widths in.
 */
export function sourceTile(level, x, y) {
  const z = Math.min(level, SOURCE_MAX_ZOOM);
  const scale = 2 ** (level - z);
  const sx = Math.floor(x / scale);
  const sy = Math.floor(y / scale);
  return { z, x: sx, y: sy, scale, ox: x - sx * scale, oy: y - sy * scale };
}

/** Metres of ground under one pixel of an imagery tile, at its middle. */
export function metresPerPixel(level, y, size) {
  const n = 2 ** level;
  const lat = Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 0.5)) / n)));
  return (EARTH * Math.cos(lat)) / (n * size);
}

// A line thinner than this many pixels is not drawn thinner but fainter:
// what a road narrower than a pixel does to a photograph is tint it. Without
// it a town at level 12 is a mat of one-pixel hairlines, which is a map.
const THINNEST_PX = 0.9;
// And below this share of a pixel it is left out: a tint nobody can see is
// still a path to stroke.
const FAINTEST = 0.2;

/**
 * Paint the roads of a decoded vector tile onto the canvas of one imagery
 * tile. `ctx` is a 2D context `size` pixels square, transparent.
 *
 * @returns {number} lines drawn; 0 means the canvas is still empty
 */
export function drawRoads(ctx, roads, { level, x, y, size }) {
  const { scale, ox, oy } = sourceTile(level, x, y);
  const perUnit = (size * scale) / roads.extent;
  const left = ox * size;
  const top = oy * size;
  const pixel = metresPerPixel(level, y, size);
  let drawn = 0;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const group of roads.groups) {
    const real = group.width / pixel;
    const cover = Math.min(1, real / THINNEST_PX);
    if (cover < FAINTEST) continue;
    const width = Math.max(real, THINNEST_PX);
    // In tile units: how far outside the canvas a line can lie and still
    // put half its width on it.
    const reach = (width / 2 + 1) / perUnit;
    const u0 = left / perUnit - reach;
    const v0 = top / perUnit - reach;
    const u1 = (left + size) / perUnit + reach;
    const v1 = (top + size) / perUnit + reach;
    let any = false;
    for (const { xy, box } of group.lines) {
      if (box[2] < u0 || box[0] > u1 || box[3] < v0 || box[1] > v1) continue;
      if (!any) {
        ctx.beginPath();
        any = true;
      }
      ctx.moveTo(xy[0] * perUnit - left, xy[1] * perUnit - top);
      for (let i = 2; i < xy.length; i += 2) ctx.lineTo(xy[i] * perUnit - left, xy[i + 1] * perUnit - top);
      drawn += 1;
    }
    if (!any) continue;
    // One stroke for the whole group, so two streets of a kind that meet do
    // not add up to a darker blot at the junction.
    ctx.globalAlpha = group.alpha * cover;
    ctx.strokeStyle = `rgb(${group.rgb[0]},${group.rgb[1]},${group.rgb[2]})`;
    ctx.lineWidth = width;
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  return drawn;
}

// Ground that lies inside the bounding box of some country's orthophoto
// layer and is not that country: the photograph there is still Sentinel-2,
// so the roads are wanted after all. [south, west, north, east]. A box that
// takes in a strip of the covered country as well costs a few tiles drawn
// under a photograph that hides them; a missing box costs the roads of that
// stretch, which is what it had before. So these err on the wide side.
export const UNCOVERED = [
  [49.44, 5.73, 50.19, 6.54],   // Luxembourg, in France's and Wallonia's boxes
  [50.0, -5.3, 51.2, 1.5],      // the south coast of England, in France's box
  [49.0, -125, 49.4, -95],      // Canada north of the 49th parallel
  [42.0, -83.2, 43.0, -78.9],   // Ontario between the lakes
  [43.0, -83.2, 49.4, -76.0],   // Ontario: Toronto, Ottawa
  [45.0, -76.0, 49.4, -66.9],   // Quebec and New Brunswick
  [24.4, -117.2, 31.3, -106.5], // north-west Mexico
  [31.3, -117.2, 32.6, -114.8], // Baja California: Tijuana, Mexicali
  [24.4, -106.5, 25.8, -97.0],  // Monterrey, Saltillo
  [25.8, -106.5, 29.0, -99.6],  // Chihuahua and Coahuila
  [24.4, -79.5, 27.5, -66.9],   // the Bahamas
  [35.9, -2.2, 37.0, 4.4],      // the Algerian coast, in Spain's box
  [35.3, 6.6, 37.6, 11.6],      // Tunisia, in Italy's box
  [35.3, 14.0, 36.2, 14.8],     // Malta
  [44.4, 13.55, 45.6, 18.8],    // Istria, Rijeka, Slavonia; a strip of Slovenia
  [45.6, 15.6, 46.9, 18.8],     // Zagreb, Varaždin, south-west Hungary
  [43.0, 15.0, 44.4, 18.8],     // Dalmatia: Zadar, Split
  [41.8, 16.6, 43.0, 18.8],     // Dubrovnik, Montenegro
  [48.5, 17.0, 49.5, 18.9],     // western Slovakia, in Czechia's box
  [48.9, 18.9, 49.4, 22.6],     // northern Slovakia, in Poland's box
  [48.9, 22.9, 51.6, 24.2],     // western Ukraine, in Poland's box
  [51.6, 23.6, 53.9, 24.2],     // Brest and Hrodna, in Poland's box
  [54.36, 19.6, 54.9, 24.2],    // Kaliningrad and Lithuania, in Poland's box
  [57.5, 21.7, 57.88, 25.3],    // Latvia, in Estonia's box
  [57.5, 27.5, 59.0, 28.3],     // Pskov, in Estonia's box
  [34.75, 122.9, 45.6, 129.7],  // Korea and Manchuria, in Japan's box
  [33.0, 122.9, 34.75, 128.1],  // Jeju and the south coast of Korea
  [42.2, 129.7, 45.6, 139.0],   // Primorye, in Japan's box
  [45.0, -66.9, 48.0, -64.0],   // New Brunswick, in Quebec's box
  [54.9, 7.86, 55.06, 11.32],   // Denmark, in Schleswig-Holstein's box
];

/**
 * Whether the roads are wanted at a point: not where a sharp orthophoto
 * already shows them. `sharp` are the boxes of the orthophoto layers,
 * [south, west, north, east] in degrees.
 */
export function roadsWanted(lat, lon, sharp) {
  const inside = ([south, west, north, east]) => lat >= south && lat <= north && lon >= west && lon <= east;
  return !sharp.some(inside) || UNCOVERED.some(inside);
}

/**
 * The tile URL template of OpenFreeMap's current planet, from its TileJSON.
 * Read rather than written down: the path carries the build date, and an
 * old build stops being served.
 */
export async function findRoadTiles(fetchImpl = promptFetch) {
  const res = await fetchImpl(ROADS_TILEJSON);
  if (!res.ok) throw new Error(`TileJSON HTTP ${res.status}`);
  const json = await res.json();
  const template = (json.tiles ?? []).find((t) => typeof t === 'string' && t.includes('{z}'));
  if (!template) throw new Error('no tile URL in the TileJSON');
  return template;
}

const EMPTY = { extent: 4096, groups: [], lines: 0 };

/**
 * Decoded vector tiles, fetched once and kept.
 *
 * An imagery tile at level 15 is a sixteenth of a zoom-13 vector tile, so
 * every vector tile is asked for several times in the same second; the
 * answer is one promise, shared. The last `keep` decoded tiles stay, which
 * at a few thousand points each is a megabyte or two. A tile that is not
 * there (open sea) is empty, and so is one that failed — but a failure is
 * not kept, and three in a row stop the asking for `retryMs`, so a service
 * that is down costs a few requests a minute and not one per tile.
 *
 * `onBack` is called when tiles failed and the service answers again. The
 * globe asks for a picture once, so without it one dropped request is a town
 * without roads for as long as that ground stays loaded. How often is asked
 * in the meantime, and when `onBack` is due, is imageryretry.js, handed the
 * vector tiles here in place of pictures.
 *
 * `read` is what fetches and decodes one tile, given its URL. Left out, that
 * is done here; roaddrape.js hands in one that has it done in a worker
 * (roadread.js), because a tile over a city takes 5 to 12 ms to decode on a
 * desktop and a view over a city is thirty of them.
 */
export function createRoadSource({
  fetchImpl = promptFetch, template = null, keep = 96, retryMs = 60000, now = () => Date.now(),
  read = (url) => readTile(fetchImpl, url, decodeRoads), onBack = null,
} = {}) {
  let found = template ? Promise.resolve(template) : null;
  const tiles = new Map(); // key -> promise of decoded roads, oldest first
  let pending = 0;
  let failures = 0;
  let quietUntil = 0;
  let bytes = 0;
  let fetched = 0;

  // `request` is what tells an ordinary question from one of the retry's own
  // (imageryretry.js sends those without): there is one of them at a time, so
  // it is let through while the rest are held, and its answer ends the hold.
  async function load(z, x, y, request) {
    if (request && now() < quietUntil) throw new Error('road tiles not reachable');
    try {
      if (!found) {
        found = findRoadTiles(fetchImpl);
        found.catch(() => { found = null; });
      }
      const url = (await found).replace('{z}', z).replace('{x}', x).replace('{y}', y);
      const got = await read(url);
      failures = 0;
      quietUntil = 0;
      if (got.none) return EMPTY;
      bytes += got.bytes;
      fetched += 1;
      return got.decoded ?? EMPTY;
    } catch (error) {
      failures += 1;
      if (failures >= 3) quietUntil = now() + retryMs;
      throw error;
    }
  }
  const asker = { requestImage: (x, y, z, request) => load(z, x, y, request) };
  if (onBack) retryImagery(asker, { reload: onBack });

  return {
    /** Requests on the wire right now; roaddrape.js holds back above a few. */
    get pending() { return pending; },
    get stats() { return { tiles: fetched, bytes, kept: tiles.size, failures }; },
    has: (z, x, y) => tiles.has(`${z}/${x}/${y}`),
    /** The decoded roads of a vector tile. Never rejects. */
    tile(z, x, y) {
      const key = `${z}/${x}/${y}`;
      const kept = tiles.get(key);
      if (kept) {
        // Asked for again, so the last to go.
        tiles.delete(key);
        tiles.set(key, kept);
        return kept;
      }
      pending += 1;
      const promise = asker.requestImage(x, y, z, {}).catch(() => {
        if (tiles.get(key) === promise) tiles.delete(key);
        return EMPTY;
      }).finally(() => { pending -= 1; });
      tiles.set(key, promise);
      if (tiles.size > keep) tiles.delete(tiles.keys().next().value);
      return promise;
    },
  };
}
