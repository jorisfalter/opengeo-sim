// Reading building footprints out of open vector tiles, anywhere on earth.
//
// Two small readers with no Cesium in them, so the same code runs in the
// browser and in a Node test:
//
// - Mapbox Vector Tiles (MVT, protobuf), the format every open tile service
//   speaks. Only what a footprint needs is decoded: layer name, extent, the
//   feature's tags and its polygon rings.
// - PMTiles v3, one big file on a static host read with HTTP range requests.
//   That is how Overture Maps publishes its buildings: one 180 GB file, a
//   16 kB header and root directory, a leaf directory per region, and each
//   tile a few kilobytes to a few hundred.
//
// Both are written from their published specifications rather than pulled
// in as packages, because the project does not add dependencies lightly and
// what is needed of each is about a hundred lines.
import { steadyFetch } from './steadyfetch.js';

// ---------------------------------------------------------------- protobuf

/** A cursor over a protobuf buffer. Varints above 2^32 are kept exact up to 2^53. */
class Reader {
  constructor(bytes, start = 0, end = bytes.length) {
    this.b = bytes;
    this.pos = start;
    this.end = end;
  }
  varint() {
    let result = 0;
    let scale = 1;
    for (;;) {
      if (this.pos >= this.end) throw new Error('truncated varint');
      const byte = this.b[this.pos++];
      result += (byte & 0x7f) * scale;
      if (byte < 0x80) return result;
      scale *= 128;
    }
  }
  skip(wire) {
    if (wire === 0) this.varint();
    else if (wire === 1) this.pos += 8;
    else if (wire === 2) {
      // The length first, then the step: `this.pos += this.varint()` reads
      // `pos` before the varint has moved it and lands short.
      const length = this.varint();
      this.pos += length;
    }
    else if (wire === 5) this.pos += 4;
    else throw new Error(`unknown wire type ${wire}`);
  }
  sub() {
    const length = this.varint();
    const r = new Reader(this.b, this.pos, this.pos + length);
    this.pos += length;
    return r;
  }
}

const zigzag = (n) => ((n & 1) ? -(n + 1) / 2 : n / 2);
const decoder = new TextDecoder();

function readValue(r) {
  let value = null;
  while (r.pos < r.end) {
    const tag = r.varint();
    const field = Math.floor(tag / 8);
    const wire = tag & 7;
    if (field === 1) {
      const s = r.sub();
      value = decoder.decode(s.b.subarray(s.pos, s.end));
    } else if (field === 2) {
      value = new DataView(r.b.buffer, r.b.byteOffset + r.pos, 4).getFloat32(0, true);
      r.pos += 4;
    } else if (field === 3) {
      value = new DataView(r.b.buffer, r.b.byteOffset + r.pos, 8).getFloat64(0, true);
      r.pos += 8;
    } else if (field === 4 || field === 5) value = r.varint();
    else if (field === 6) value = zigzag(r.varint());
    else if (field === 7) value = Boolean(r.varint());
    else r.skip(wire);
  }
  return value;
}

/** Polygon rings in tile units, from an MVT geometry command stream. */
function readRings(r) {
  const rings = [];
  let x = 0;
  let y = 0;
  let ring = null;
  while (r.pos < r.end) {
    const command = r.varint();
    const id = command & 7;
    const count = command >>> 3;
    if (id === 7) {
      if (ring && ring.length >= 3) rings.push(ring);
      ring = null;
      continue;
    }
    for (let i = 0; i < count; i += 1) {
      x += zigzag(r.varint());
      y += zigzag(r.varint());
      if (id === 1) ring = [];
      ring?.push([x, y]);
    }
  }
  return rings;
}

/**
 * Signed area of a ring in tile units. In MVT (y down) an outer ring is
 * positive and a hole negative.
 */
export function ringArea(ring) {
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    sum += (ring[j][0] * ring[i][1]) - (ring[i][0] * ring[j][1]);
  }
  return sum / 2;
}

/**
 * The name of a layer, without reading the rest of it: fields are stepped
 * over by their length until the name turns up, wherever the encoder put
 * it. The reader handed in is left where it was.
 */
function layerName(layer) {
  const r = new Reader(layer.b, layer.pos, layer.end);
  while (r.pos < r.end) {
    const t = r.varint();
    if (Math.floor(t / 8) === 1 && (t & 7) === 2) {
      const s = r.sub();
      return decoder.decode(s.b.subarray(s.pos, s.end));
    }
    r.skip(t & 7);
  }
  return '';
}

/**
 * Every feature of one geometry type in the named layers of a tile, with its
 * tags, handed to `emit(layer, extent, props, geometry)` where `geometry`
 * is a reader over the command stream.
 */
function eachFeature(bytes, wanted, wantType, emit) {
  const tile = new Reader(bytes);
  while (tile.pos < tile.end) {
    const tag = tile.varint();
    if (tag !== 0x1a) { tile.skip(tag & 7); continue; }
    const layer = tile.sub();
    // The name first, and nothing else of a layer that is not wanted. A tile
    // carries the whole map — over Tokyo at zoom 14 three quarters of a
    // megabyte, most of it buildings and place names in sixty languages —
    // and reading every layer's keys and values to throw them away was most
    // of the time such a tile took: 14 ms for the roads of that one, 3 now
    // (docs/streets.md, "Road tiles off the main thread").
    if (wanted && !wanted.includes(layerName(layer))) continue;
    let name = '';
    let extent = 4096;
    const keys = [];
    const values = [];
    const features = [];
    while (layer.pos < layer.end) {
      const t = layer.varint();
      const field = Math.floor(t / 8);
      if (field === 1) {
        const s = layer.sub();
        name = decoder.decode(s.b.subarray(s.pos, s.end));
      } else if (field === 2) features.push(layer.sub());
      else if (field === 3) {
        const s = layer.sub();
        keys.push(decoder.decode(s.b.subarray(s.pos, s.end)));
      } else if (field === 4) values.push(readValue(layer.sub()));
      else if (field === 5) extent = layer.varint();
      else layer.skip(t & 7);
    }
    for (const f of features) {
      let type = 0;
      let tags = null;
      let geometry = null;
      while (f.pos < f.end) {
        const t = f.varint();
        const field = Math.floor(t / 8);
        if (field === 2) tags = f.sub();
        else if (field === 3) type = f.varint();
        else if (field === 4) geometry = f.sub();
        else f.skip(t & 7);
      }
      if (type !== wantType || !geometry) continue;
      const props = {};
      while (tags && tags.pos < tags.end) {
        const k = tags.varint();
        const v = tags.varint();
        props[keys[k]] = values[v];
      }
      emit(name, extent, props, geometry);
    }
  }
}

/**
 * The polygon features of the named layers of one tile.
 *
 * @returns {{layer: string, extent: number, props: object, polygons: number[][][][]}[]}
 *   each polygon is [outer, ...holes], each ring a list of [x, y] tile units
 */
export function decodeTile(bytes, wanted = null) {
  const out = [];
  eachFeature(bytes, wanted, 3, (layer, extent, props, geometry) => {
    // Group rings into polygons: an outer ring opens one, holes follow it.
    const polygons = [];
    for (const ring of readRings(geometry)) {
      const area = ringArea(ring);
      if (area > 0) polygons.push([ring]);
      else if (area < 0 && polygons.length) polygons[polygons.length - 1].push(ring);
    }
    if (polygons.length) out.push({ layer, extent, props, polygons });
  });
  return out;
}

/**
 * The point features of the named layers of one tile, one row per point.
 *
 * @returns {{layer: string, extent: number, props: object, x: number, y: number}[]}
 */
export function decodePoints(bytes, wanted = null) {
  const out = [];
  eachFeature(bytes, wanted, 1, (layer, extent, props, r) => {
    let x = 0;
    let y = 0;
    while (r.pos < r.end) {
      const count = r.varint() >>> 3; // a point has nothing but move-tos
      for (let i = 0; i < count; i += 1) {
        x += zigzag(r.varint());
        y += zigzag(r.varint());
        out.push({ layer, extent, props, x, y });
      }
    }
  });
  return out;
}

/** Line strings in tile units, from an MVT geometry command stream. */
function readLines(r) {
  const lines = [];
  let x = 0;
  let y = 0;
  let line = null;
  while (r.pos < r.end) {
    const command = r.varint();
    const id = command & 7;
    const count = command >>> 3;
    if (id === 7) continue;
    for (let i = 0; i < count; i += 1) {
      x += zigzag(r.varint());
      y += zigzag(r.varint());
      if (id === 1) {
        if (line && line.length >= 2) lines.push(line);
        line = [];
      }
      line?.push([x, y]);
    }
  }
  if (line && line.length >= 2) lines.push(line);
  return lines;
}

/**
 * The line features of the named layers of one tile: the roads
 * streettiles.js puts lamps along.
 *
 * @returns {{layer: string, extent: number, props: object, lines: number[][][]}[]}
 *   each line a list of [x, y] tile units
 */
export function decodeLines(bytes, wanted = null) {
  const out = [];
  eachFeature(bytes, wanted, 2, (layer, extent, props, geometry) => {
    const lines = readLines(geometry);
    if (lines.length) out.push({ layer, extent, props, lines });
  });
  return out;
}

/**
 * One tile, fetched and handed to `decode`: what roadtiles.js and
 * groundpaint.js both do with a road tile, in this thread or in a worker
 * (roadread.js).
 *
 * @returns {Promise<{none: true}|{bytes: number, decoded: unknown}>} `none`
 *   where the service has no tile (the sea, beyond the map); `decoded` is
 *   null for a tile of no bytes. Rejects on any other answer and when there
 *   is none.
 */
export async function readTile(fetchImpl, url, decode) {
  const res = await fetchImpl(url);
  if (res.status === 204 || res.status === 404) return { none: true };
  if (!res.ok) throw new Error(`road tile HTTP ${res.status}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  return { bytes: bytes.length, decoded: bytes.length ? decode(bytes) : null };
}

// --------------------------------------------------------------- tile maths

/** Web Mercator tile holding a point. */
export function tileAt(lat, lon, z) {
  const n = 2 ** z;
  const x = Math.floor(((lon + 180) / 360) * n);
  const rad = (Math.max(-85.05, Math.min(85.05, lat)) * Math.PI) / 180;
  const y = Math.floor(((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n);
  return { z, x: Math.max(0, Math.min(n - 1, x)), y: Math.max(0, Math.min(n - 1, y)) };
}

/** Longitude and latitude of a point given in tile units of tile z/x/y. */
export function tileToLonLat(z, x, y, u, v, extent) {
  const n = 2 ** z;
  const lon = ((x + u / extent) / n) * 360 - 180;
  const merc = Math.PI * (1 - (2 * (y + v / extent)) / n);
  const lat = (Math.atan(Math.sinh(merc)) * 180) / Math.PI;
  return [lon, lat];
}

/** [south, west, north, east] of a tile in degrees. */
export function tileBounds(z, x, y) {
  const [west, north] = tileToLonLat(z, x, y, 0, 0, 1);
  const [east, south] = tileToLonLat(z, x, y, 1, 1, 1);
  return [south, west, north, east];
}

/**
 * Cut a ring to the tile square [0, extent]².
 *
 * A tile carries a buffer: a footprint that crosses its edge is in both
 * neighbours, each copy running a little past the line. Drawn twice, the
 * overlap flickers. Cut exactly at the edge, the two halves meet and the
 * building reads as one. Sutherland–Hodgman against four axis-aligned edges.
 */
export function clipRing(ring, extent) {
  let pts = ring;
  const edges = [
    [(p) => p[0] >= 0, (a, b) => { const t = (0 - a[0]) / (b[0] - a[0]); return [0, a[1] + t * (b[1] - a[1])]; }],
    [(p) => p[0] <= extent, (a, b) => { const t = (extent - a[0]) / (b[0] - a[0]); return [extent, a[1] + t * (b[1] - a[1])]; }],
    [(p) => p[1] >= 0, (a, b) => { const t = (0 - a[1]) / (b[1] - a[1]); return [a[0] + t * (b[0] - a[0]), 0]; }],
    [(p) => p[1] <= extent, (a, b) => { const t = (extent - a[1]) / (b[1] - a[1]); return [a[0] + t * (b[0] - a[0]), extent]; }],
  ];
  for (const [inside, cut] of edges) {
    if (pts.length < 3) return [];
    if (pts.every(inside)) continue;
    const next = [];
    for (let i = 0; i < pts.length; i += 1) {
      const a = pts[(i + pts.length - 1) % pts.length];
      const b = pts[i];
      if (inside(b)) {
        if (!inside(a)) next.push(cut(a, b));
        next.push(b);
      } else if (inside(a)) next.push(cut(a, b));
    }
    pts = next;
  }
  // A vertex on the edge comes out twice; Cesium drops repeats itself, but a
  // ring that is only repeats would reach it as a polygon with no area.
  pts = pts.filter((p, i) => {
    const q = pts[(i + pts.length - 1) % pts.length];
    return p[0] !== q[0] || p[1] !== q[1];
  });
  return pts.length >= 3 ? pts : [];
}

// ----------------------------------------------------------------- PMTiles

const TZ = Array.from({ length: 27 }, (_, z) => (4 ** z - 1) / 3);

/** PMTiles' tile id: tiles of all lower zooms, then the Hilbert index. */
export function tileId(z, x, y) {
  const n = 2 ** z;
  let d = 0;
  let tx = x;
  let ty = y;
  for (let s = n / 2; s >= 1; s /= 2) {
    const rx = (tx & s) > 0 ? 1 : 0;
    const ry = (ty & s) > 0 ? 1 : 0;
    d += s * s * ((3 * rx) ^ ry);
    if (ry === 0) {
      if (rx === 1) { tx = s - 1 - tx; ty = s - 1 - ty; }
      const t = tx; tx = ty; ty = t;
    }
    tx &= s - 1;
    ty &= s - 1;
  }
  return TZ[z] + d;
}

export async function gunzip(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

const decompress = (bytes, kind) => (kind === 2 ? gunzip(bytes) : kind <= 1 ? bytes : Promise.reject(new Error(`compression ${kind}`)));

function readDirectory(bytes) {
  const r = new Reader(bytes);
  const n = r.varint();
  const entries = new Array(n);
  let id = 0;
  for (let i = 0; i < n; i += 1) { id += r.varint(); entries[i] = { id, run: 0, length: 0, offset: 0 }; }
  for (let i = 0; i < n; i += 1) entries[i].run = r.varint();
  for (let i = 0; i < n; i += 1) entries[i].length = r.varint();
  for (let i = 0; i < n; i += 1) {
    const v = r.varint();
    entries[i].offset = v === 0 && i > 0 ? entries[i - 1].offset + entries[i - 1].length : v - 1;
  }
  return entries;
}

function findEntry(entries, id) {
  let lo = 0;
  let hi = entries.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (entries[mid].id < id) lo = mid + 1;
    else if (entries[mid].id > id) hi = mid - 1;
    else return entries[mid];
  }
  // The last entry before `id`: a run of tiles or a leaf that may cover it.
  if (hi >= 0) {
    const e = entries[hi];
    if (e.run === 0 || id - e.id < e.run) return e;
  }
  return null;
}

/**
 * A PMTiles archive behind a URL, read with range requests.
 *
 * Directories are kept (a leaf is a few hundred kB and covers a region, so a
 * flight reads one or two of them); tiles are not, that is the caller's job.
 * `fetchImpl` is there so a test can count the requests.
 */
export function openPMTiles(url, { fetchImpl = steadyFetch, maxLeaves = 8 } = {}) {
  let header = null;
  const leaves = new Map();
  const range = async (offset, length, signal) => {
    const res = await fetchImpl(url, { headers: { Range: `bytes=${offset}-${offset + length - 1}` }, signal });
    if (res.status !== 206 && res.status !== 200) throw new Error(`HTTP ${res.status}`);
    const buf = new Uint8Array(await res.arrayBuffer());
    // A server that ignores Range sends the whole archive; refuse to use it.
    if (res.status === 200 && buf.length !== length) throw new Error('range requests not honoured');
    return buf;
  };
  const head = async (signal) => {
    if (header) return header;
    header = (async () => {
      const bytes = await range(0, 16384, signal);
      if (decoder.decode(bytes.subarray(0, 7)) !== 'PMTiles' || bytes[7] !== 3) throw new Error('not PMTiles v3');
      const view = new DataView(bytes.buffer, bytes.byteOffset);
      const u64 = (at) => view.getUint32(at, true) + view.getUint32(at + 4, true) * 2 ** 32;
      const h = {
        rootOffset: u64(8), rootLength: u64(16),
        leafOffset: u64(40), dataOffset: u64(56),
        internal: bytes[97], compression: bytes[98], type: bytes[99],
        minZoom: bytes[100], maxZoom: bytes[101],
      };
      h.root = readDirectory(await decompress(bytes.subarray(h.rootOffset, h.rootOffset + h.rootLength), h.internal));
      return h;
    })();
    header.catch(() => { header = null; });
    return header;
  };
  // A leaf is shared by every tile in its region, so it is fetched without
  // the asking tile's signal: that tile being let go must not fail the
  // others waiting on the same directory.
  const leaf = (h, offset, length) => {
    const key = offset;
    if (!leaves.has(key)) {
      const p = range(h.leafOffset + offset, length).then((b) => decompress(b, h.internal)).then(readDirectory);
      p.catch(() => leaves.delete(key));
      leaves.set(key, p);
      while (leaves.size > maxLeaves) leaves.delete(leaves.keys().next().value);
    }
    return leaves.get(key);
  };
  return {
    header: head,
    /** The decompressed tile, or null when the archive has none there. */
    async tile(z, x, y, signal) {
      const h = await head(signal);
      if (z < h.minZoom || z > h.maxZoom) return null;
      const id = tileId(z, x, y);
      let dir = h.root;
      for (let depth = 0; depth < 4; depth += 1) {
        const e = findEntry(dir, id);
        if (!e) return null;
        if (e.run > 0) return decompress(await range(h.dataOffset + e.offset, e.length, signal), h.compression);
        dir = await leaf(h, e.offset, e.length);
        if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
      }
      return null;
    },
  };
}
