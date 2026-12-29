// Where ships sail, from the World Bank's Global Shipping Traffic Density.
//
//   curl -r 0-138156494 -o head.bin \
//     https://datacatalogfiles.worldbank.org/ddh-published/0037580/5/DR0045406/shipdensity_global.zip
//   (unpack the second member, shipdensity_global.tif.ovr, 3.3 GB)
//   node --max-old-space-size=6000 scripts/build-shiplanes.mjs shipdensity_global.tif.ovr
//
// Data: World Bank / IMF, AIS positions 2015-2021, CC BY 4.0.
//
// **What the numbers in it are worth.** They are published as counts and are
// not usable as counts: half the cells with a ship in them say 1, next to
// none lie between a few thousand and a few hundred thousand, and the rest
// are tens of millions, Singapore below the empty middle of the Baltic. What
// does hold up is which of the two a cell is, so a cell counts as sailed or
// not, and a tenth of a degree gets the share of its cells that are. The
// number of ships that makes is set by the size of the world's fleet, in
// shiptracks.js.
//
// Out: public/fly/ships/<row>_<col>.bin, gzip, 20 degrees a side, one byte a
// tenth of a degree, north to south and west to east. High four bits: how
// much is sailed, 0 to 15 (LEVELS); low four: which way, in twelve degree
// steps from north over east, 15 where there is no one way.
import { mkdirSync, openSync, readSync, rmSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { CELLS, NO_WAY, TILE_DEG, WAY_STEP, levelOf } from '../src/fly/shiptracks.js';

const OUT = new URL('../public/fly/ships/', import.meta.url);
const SAILED = 100000;
const f = openSync(process.argv[2], 'r');
const read = (at, n) => { const b = Buffer.alloc(n); readSync(f, b, 0, n, at); return b; };

// The first directory of a BigTIFF: uncompressed int32 in tiles of 128.
const start = Number(read(8, 8).readBigUInt64LE(0));
const entries = read(start + 8, Number(read(start, 8).readBigUInt64LE(0)) * 20);
const tag = {};
for (let i = 0; i < entries.length; i += 20) {
  const [type, value] = [entries.readUInt16LE(i + 2), i + 12];
  tag[entries.readUInt16LE(i)] = type === 3 ? entries.readUInt16LE(value) : type === 4 ? entries.readUInt32LE(value) : Number(entries.readBigUInt64LE(value));
}
const [W, H] = [tag[256], tag[257]];
if (tag[259] !== 1 || tag[322] !== 128 || tag[258] !== 32) throw new Error('not the file this was written for');
const across = Math.ceil(W / 128);
const sailed = new Uint8Array(W * H);
const count = across * Math.ceil(H / 128);
const offsets = read(tag[324], count * 8);
for (let t = 0; t < count; t += 1) {
  const block = read(Number(offsets.readBigUInt64LE(t * 8)), 128 * 128 * 4);
  const [x0, y0] = [(t % across) * 128, Math.floor(t / across) * 128];
  for (let y = 0; y < 128 && y0 + y < H; y += 1) {
    for (let x = 0; x < 128 && x0 + x < W; x += 1) {
      if (block.readInt32LE((y * 128 + x) * 4) > SAILED) sailed[(y0 + y) * W + x0 + x] = 1;
    }
  }
}

// The raster begins at 180.0128 W, 85.0001 N, in steps of a hundredth.
const [COLS, ROWS] = [3600, 1690];
const at = (x, y) => (y < 0 || y >= H ? 0 : sailed[y * W + ((x % 36000) + 36000) % 36000]);
const soft = (x, y) => (at(x - 1, y) + at(x + 1, y) + at(x, y - 1) + at(x, y + 1) + 2 * at(x, y)) / 6;
const shares = new Float32Array(COLS * ROWS);
for (let cy = 0; cy < ROWS; cy += 1) {
  for (let y = cy * 10; y < cy * 10 + 10; y += 1) {
    for (let x = 0; x < COLS * 10; x += 1) if (at(x + 1, y)) shares[cy * COLS + Math.floor(x / 10)] += 0.01;
  }
}
const near = (cx, cy) => (cy < 0 || cy >= ROWS ? 0 : shares[cy * COLS + ((cx % COLS) + COLS) % COLS]);
// Which way the edges of what is sailed face, summed over each cell: the
// structure tensor, whose long axis is across the lane.
const tensors = new Map();
const tensor = (cx, cy) => {
  const key = cy * COLS + ((cx % COLS) + COLS) % COLS;
  let t = tensors.get(key);
  if (t) return t;
  t = [0, 0, 0];
  tensors.set(key, t);
  if (!near(cx, cy)) return t;
  for (let y = cy * 10; y < cy * 10 + 10; y += 1) {
    for (let x = cx * 10 + 1; x < cx * 10 + 11; x += 1) {
      const e = soft(x + 1, y) - soft(x - 1, y);
      const n = soft(x, y - 1) - soft(x, y + 1);
      t[0] += e * e; t[1] += n * n; t[2] += e * n;
    }
  }
  return t;
};
/** The way the lane runs through a cell, from it and the eight round it. */
const way = (cx, cy) => {
  let [ee, nn, en] = [0, 0, 0];
  for (let y = -1; y < 2; y += 1) {
    for (let x = -1; x < 2; x += 1) {
      const t = tensor(cx + x, cy + y);
      ee += t[0]; nn += t[1]; en += t[2];
    }
  }
  const total = ee + nn;
  if (!(total > 0) || Math.hypot(ee - nn, 2 * en) / total < 0.2) return NO_WAY;
  // Judged in the raster's own cells, where specks have no direction, and
  // only then put on the ground, where a cell is narrower than it is high.
  // The gradient, from east to north, is across the lane: a bearing of the
  // same number of degrees clockwise from north is a quarter turn from it.
  const angle = 0.5 * Math.atan2(2 * en, ee - nn);
  const squeeze = Math.cos(((85 - (cy + 0.5) / 10) * Math.PI) / 180);
  const gradient = (Math.atan2(Math.sin(angle), Math.cos(angle) / squeeze) * 180) / Math.PI;
  return Math.round((((-gradient % 180) + 180) % 180) / WAY_STEP) % (180 / WAY_STEP);
};

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
let [files, bytes, area] = [0, 0, 0];
for (let row = 0; row < 180 / TILE_DEG; row += 1) {
  for (let col = 0; col < 360 / TILE_DEG; col += 1) {
    const tile = new Uint8Array(CELLS * CELLS);
    let any = false;
    for (let y = 0; y < CELLS; y += 1) {
      const cy = row * CELLS + y - 50; // the raster starts five degrees below the pole
      if (cy < 0 || cy >= ROWS) continue;
      for (let x = 0; x < CELLS; x += 1) {
        const cx = col * CELLS + x;
        const level = levelOf(near(cx, cy));
        if (!level) continue;
        tile[y * CELLS + x] = level * 16 + way(cx, cy);
        area += near(cx, cy) * 123.9 * Math.cos(((85 - cy / 10) * Math.PI) / 180);
        any = true;
      }
    }
    // An empty one as well, sixty bytes: a missing file cannot be told from
    // a server that is having a bad moment.
    if (any) files += 1;
    const packed = gzipSync(tile, { level: 9 });
    writeFileSync(new URL(`${row}_${col}.bin`, OUT), packed);
    bytes += packed.length;
  }
}
console.log(`${files} tiles with ships, ${(bytes / 1e6).toFixed(2)} MB; ${(area / 1e6).toFixed(2)} million square km sailed`);
