#!/usr/bin/env node
// Does the finest ground come without its picture of the water, and does it
// still know where the water is?
//
//   node scripts/test-leanterrain.mjs           the arithmetic, no network
//   node scripts/test-leanterrain.mjs --live    and seven real places
//
// src/fly/leanterrain.js, without a browser. A made-up server whose tiles
// say what was asked of them, and a made-up water: wet east of a line that
// runs through the parent, so every quarter can be told from the others.
//
// --live fetches a level-13 tile and its four children at seven places, both
// ways, and prints what the children weigh with and without their picture
// and how far the parent's quarter, enlarged, is from the child's own. Some
// seventy requests, kept in the system's temporary directory for a next run.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LEAN_LEVEL, leanTerrain, quarter } from '../src/fly/leanterrain.js';

let wrong = 0;
const check = (what, good, detail = '') => {
  console.log(`${good ? 'ok  ' : 'FOUT'}  ${what}${detail === '' ? '' : `: ${detail}`}`);
  if (!good) wrong += 1;
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// A picture of 256 by 256 in which a point is wet when `wet(col, row)`.
const picture = (wet, side = 256) => {
  const mask = new Uint8Array(side * side);
  for (let row = 0; row < side; row += 1) for (let col = 0; col < side; col += 1) if (wet(col, row)) mask[row * side + col] = 255;
  return mask;
};

console.log('Een kwart van een plaatje');
{
  // Wet in the north-east corner only, a block of 100 by 60 points.
  const mask = picture((col, row) => col >= 156 && row < 60);
  const ne = quarter(mask, 1, 0);
  check('noordoost: 128 bij 128', ne.length === 128 * 128, ne.length);
  check('met het water waar het was', ne[0 * 128 + 28] === 255 && ne[0 * 128 + 27] === 0 && ne[59 * 128 + 127] === 255 && ne[60 * 128 + 127] === 0);
  check('nat geteld', ne.reduce((n, v) => n + (v ? 1 : 0), 0) === 100 * 60);
  for (const [name, east, south] of [['noordwest', 0, 0], ['zuidwest', 0, 1], ['zuidoost', 1, 1]]) {
    const q = quarter(mask, east, south);
    check(`${name}: droog, één byte`, q.length === 1 && q[0] === 0, `${q.length} byte`);
  }
  const sea = quarter(picture((col) => col >= 128), 1, 1);
  check('een kwart dat helemaal zee is: één byte, 255', sea.length === 1 && sea[0] === 255);
  check('een tegel die al één byte was, blijft dat', quarter(new Uint8Array([255]), 0, 1)[0] === 255 && quarter(new Uint8Array([0]), 1, 0)[0] === 0);
  check('geen plaatje, geen kwart', quarter(undefined, 0, 0) === null && quarter(new Uint8Array(0), 0, 0) === null);
  check('een plaatje dat niet vierkant is: niets', quarter(new Uint8Array(1000), 0, 0) === null);
  const grey = quarter(picture(() => false).fill(128), 0, 0);
  check('halfnat blijft een plaatje', grey.length === 128 * 128 && grey[5] === 128);
}

// The made-up server. Wet east of column 100 of each parent, and north of
// row 40: the four quarters are a strip, all water, an L and a corner.
const WATER = picture((col, row) => col >= 100 || row < 40);
function server({ fail = () => false, hang = () => false, busy = () => false, cached = () => false } = {}) {
  const asked = [];
  const provider = {
    _requestWaterMask: true,
    requestTileGeometry(x, y, level, request) {
      const withMask = provider._requestWaterMask;
      const key = `${level}/${x}/${y}`;
      if (busy(key)) return undefined;
      asked.push({ key, withMask, request: Boolean(request) });
      if (hang(key)) return new Promise(() => {});
      if (fail(key, asked.filter((a) => a.key === key).length)) return Promise.reject(new Error('nee'));
      const data = { key, _waterMask: withMask || cached(key) ? WATER : undefined };
      Object.defineProperty(data, 'waterMask', { get() { return this._waterMask; } });
      return sleep(1).then(() => data);
    },
  };
  return { provider, asked };
}
const REQUEST = {};
const wetOf = (mask) => (mask ? [...mask].filter(Boolean).length : -1);

console.log('\nWat er gevraagd wordt');
{
  const { provider, asked } = server();
  check('dezelfde provider terug', leanTerrain(provider) === provider);
  // The four children of parent 13/10/20, and the parent, as the globe asks.
  const [nw, ne, sw, se] = await Promise.all([
    provider.requestTileGeometry(20, 40, LEAN_LEVEL, REQUEST),
    provider.requestTileGeometry(21, 40, LEAN_LEVEL, REQUEST),
    provider.requestTileGeometry(20, 41, LEAN_LEVEL, REQUEST),
    provider.requestTileGeometry(21, 41, LEAN_LEVEL, REQUEST),
  ]);
  const fine = asked.filter((a) => a.key.startsWith(`${LEAN_LEVEL}/`));
  const parents = asked.filter((a) => a.key.startsWith(`${LEAN_LEVEL - 1}/`));
  check('vier fijne tegels, geen met een plaatje gevraagd', fine.length === 4 && fine.every((a) => !a.withMask));
  check('één ouder, één keer, met plaatje', parents.length === 1 && parents[0].key === '13/10/20' && parents[0].withMask, parents.map((a) => a.key).join(' '));
  check('de schakelaar staat weer aan', provider._requestWaterMask === true);
  // Per quarter: columns 0-127 / 128-255, rows 0-127 / 128-255 of WATER.
  check('noordwest: strook in het noorden en het oosten', wetOf(nw.waterMask) === 128 * 40 + 28 * 88, wetOf(nw.waterMask));
  check('noordoost: helemaal water, één byte', ne.waterMask.length === 1 && ne.waterMask[0] === 255);
  check('zuidwest: 28 kolommen', wetOf(sw.waterMask) === 28 * 128, wetOf(sw.waterMask));
  check('zuidoost: helemaal water', se.waterMask.length === 1 && se.waterMask[0] === 255);
  check('een kwart is 128 bij 128', nw.waterMask.length === 128 * 128);

  const before = asked.length;
  const again = await provider.requestTileGeometry(20, 40, LEAN_LEVEL, REQUEST);
  check('nog een keer: de ouder wordt niet opnieuw gehaald', asked.length === before + 1 && wetOf(again.waterMask) === wetOf(nw.waterMask));

  const coarse = await provider.requestTileGeometry(3, 4, 12, REQUEST);
  check('grovere niveaus als altijd, met hun eigen plaatje', asked.at(-1).withMask && coarse.waterMask === WATER);
  const parent = await provider.requestTileGeometry(10, 20, LEAN_LEVEL - 1, REQUEST);
  check('de ouder zelf houdt zijn hele plaatje', parent.waterMask === WATER && asked.at(-1).withMask);
}
{
  const { provider, asked } = server();
  leanTerrain(provider);
  // The globe has the parent first, which is the usual order.
  await provider.requestTileGeometry(10, 20, LEAN_LEVEL - 1, REQUEST);
  const child = await provider.requestTileGeometry(20, 41, LEAN_LEVEL, REQUEST);
  check('ouder al gezien: geen tweede vraag ernaar', asked.filter((a) => a.key === '13/10/20').length === 1 && wetOf(child.waterMask) === 28 * 128);
}
{
  const { provider, asked } = server();
  leanTerrain(provider);
  // Parent and child in the same breath: the child waits for that parent.
  const [, child] = await Promise.all([
    provider.requestTileGeometry(10, 20, LEAN_LEVEL - 1, REQUEST),
    provider.requestTileGeometry(20, 41, LEAN_LEVEL, REQUEST),
  ]);
  check('ouder onderweg: daar wordt op gewacht', asked.filter((a) => a.key === '13/10/20').length === 1 && wetOf(child.waterMask) === 28 * 128);
}
{
  const { provider, asked } = server();
  leanTerrain(provider);
  const data = await provider.requestTileGeometry(20, 40, LEAN_LEVEL);
  check('wie alleen een hoogte wil: geen plaatje en geen ouder', asked.length === 1 && !asked[0].withMask && data.waterMask === undefined);
}

console.log('\nAls het misgaat');
{
  const { provider } = server({ busy: (key) => key.startsWith('14/') });
  leanTerrain(provider);
  check('Cesium heeft het druk: niets terug, als altijd', provider.requestTileGeometry(20, 40, LEAN_LEVEL, REQUEST) === undefined && provider._requestWaterMask === true);
}
{
  const { provider } = server({ fail: (key) => key.startsWith('14/') });
  leanTerrain(provider);
  const outcome = await provider.requestTileGeometry(20, 40, LEAN_LEVEL, REQUEST).then(() => 'gekomen', () => 'geweigerd');
  check('de tegel zelf mislukt: de vrager hoort het', outcome === 'geweigerd');
}
{
  const { provider, asked } = server({ fail: (key, nth) => key === '13/10/20' && nth === 1 });
  leanTerrain(provider);
  const first = await provider.requestTileGeometry(20, 40, LEAN_LEVEL, REQUEST);
  check('de ouder mislukt: de grond komt toch, zonder plaatje', first.key === '14/20/40' && first.waterMask === undefined);
  const second = await provider.requestTileGeometry(21, 40, LEAN_LEVEL, REQUEST);
  check('en de volgende tegel vraagt de ouder opnieuw', asked.filter((a) => a.key === '13/10/20').length === 2 && second.waterMask?.[0] === 255);
}
{
  const { provider, asked } = server({ hang: (key) => key === '13/10/20' && asked.filter((a) => a.key === key).length === 1 });
  leanTerrain(provider, { patienceMs: 30 });
  const started = Date.now();
  const first = await provider.requestTileGeometry(20, 40, LEAN_LEVEL, REQUEST);
  check('de ouder antwoordt nooit: de grond wacht er niet eeuwig op', first.waterMask === undefined && Date.now() - started < 2000, `${Date.now() - started} ms`);
  const second = await provider.requestTileGeometry(21, 40, LEAN_LEVEL, REQUEST);
  check('en daarna wordt hij opnieuw gevraagd', second.waterMask?.[0] === 255);
}
{
  // The globe's own request for the parent hangs, and so does the one made
  // here after giving up on it: one stretch of patience, not two.
  const { provider } = server({ hang: (key) => key === '13/10/20' });
  leanTerrain(provider, { patienceMs: 300 });
  provider.requestTileGeometry(10, 20, LEAN_LEVEL - 1, REQUEST);
  await sleep(20);
  const started = Date.now();
  const data = await provider.requestTileGeometry(20, 40, LEAN_LEVEL, REQUEST);
  const took = Date.now() - started;
  check('ook de tweede vraag naar de ouder hangt: niet twee keer zo lang wachten', data.waterMask === undefined && took < 500, `${took} ms`);
}
{
  const { provider } = server({ cached: (key) => key === '14/20/40' });
  leanTerrain(provider);
  const data = await provider.requestTileGeometry(20, 40, LEAN_LEVEL, REQUEST);
  check('een tegel uit een oude cache houdt zijn eigen plaatje', data.waterMask === WATER);
}
{
  const { provider, asked } = server();
  leanTerrain(provider, { keep: 2 });
  for (const px of [1, 2, 3]) await provider.requestTileGeometry(px * 2, 0, LEAN_LEVEL, REQUEST);
  await provider.requestTileGeometry(2, 1, LEAN_LEVEL, REQUEST); // parent 1 again: it was dropped
  await provider.requestTileGeometry(6, 1, LEAN_LEVEL, REQUEST); // parent 3: still there
  const times = (key) => asked.filter((a) => a.key === key).length;
  check('niet meer ouders bewaard dan afgesproken', times('13/1/0') === 2 && times('13/3/0') === 1, `13/1/0 ${times('13/1/0')}×, 13/3/0 ${times('13/3/0')}×`);
}
{
  const provider = { requestTileGeometry: () => 'oud' };
  leanTerrain(provider);
  check('een Cesium zonder die schakelaar: alles blijft zoals het was', provider.requestTileGeometry(1, 2, LEAN_LEVEL, REQUEST) === 'oud');
}

if (process.argv.includes('--live')) {
  console.log('\nZeven echte plaatsen (terrain.reearth.land)');
  const URL_ROOT = 'https://terrain.reearth.land/cesium-mesh/ellipsoid';
  const dir = join(tmpdir(), 'opengeo-leanterrain');
  mkdirSync(dir, { recursive: true });
  const fetchTile = async (z, x, y, mask) => {
    const file = join(dir, `${z}_${x}_${y}_${mask ? 'mask' : 'lean'}.terrain`);
    if (existsSync(file)) return readFileSync(file);
    const ask = () => fetch(`${URL_ROOT}/${z}/${x}/${y}.terrain`, {
      headers: { Accept: `application/vnd.quantized-mesh;extensions=octvertexnormals${mask ? '-watermask' : ''},application/octet-stream;q=0.9,*/*;q=0.01` },
    });
    let response = await ask();
    // The server answers 503 now and then; once more after a pause is enough.
    if (response.status >= 500) response = await sleep(3000).then(ask);
    if (!response.ok) throw new Error(`${response.status} for ${z}/${x}/${y}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    writeFileSync(file, bytes);
    await sleep(100);
    return bytes;
  };
  /** The water mask of a quantized-mesh tile, or null. */
  const maskOf = (bytes) => {
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    const view = new DataView(buffer);
    let pos = 88;
    const vertices = view.getUint32(pos, true);
    pos += 4 + vertices * 6;
    const size = vertices > 65536 ? 4 : 2;
    if (pos % size) pos += size - (pos % size);
    pos += 4 + view.getUint32(pos, true) * 3 * size;
    for (let edge = 0; edge < 4; edge += 1) pos += 4 + view.getUint32(pos, true) * size;
    while (pos < view.byteLength) {
      const id = view.getUint8(pos);
      const length = view.getUint32(pos + 1, true);
      if (id === 2) return new Uint8Array(buffer, pos + 5, length);
      pos += 5 + length;
    }
    return null;
  };
  const whole = (mask, side) => (mask.length === 1 ? new Uint8Array(side * side).fill(mask[0]) : mask);
  /** Points of the child's own picture that the quarter, enlarged as a graphics chip does it, gets wrong. */
  const apart = (own, part) => {
    const big = whole(own, 256);
    const small = whole(part, 128);
    const at = (row, col) => small[Math.min(127, Math.max(0, row)) * 128 + Math.min(127, Math.max(0, col))];
    let differ = 0;
    for (let row = 0; row < 256; row += 1) {
      for (let col = 0; col < 256; col += 1) {
        const fr = (row + 0.5) / 2 - 0.5;
        const fc = (col + 0.5) / 2 - 0.5;
        const [r, c] = [Math.floor(fr), Math.floor(fc)];
        const [a, b] = [fr - r, fc - c];
        const value = at(r, c) * (1 - a) * (1 - b) + at(r, c + 1) * (1 - a) * b + at(r + 1, c) * a * (1 - b) + at(r + 1, c + 1) * a * b;
        if ((value >= 127.5) !== (big[row * 256 + col] >= 128)) differ += 1;
      }
    }
    return (100 * differ) / 65536;
  };
  const PLACES = [
    ['Schiphol', 52.31, 4.76], ['Amsterdam', 52.375, 4.9], ['Nice', 43.66, 7.21], ['Munich, east', 48.1, 11.73],
    ['Lac du Bourget', 45.725, 5.86], ['Hong Kong', 22.3, 114.17], ['Venice', 45.44, 12.33],
  ];
  const kb = (n) => `${(n / 1000).toFixed(1)} kB`;
  let [withAll, leanAll, worstAll] = [0, 0, 0];
  for (const [name, lat, lon] of PLACES) {
    // The server counts rows from the south; Cesium, and quarter(), from the north.
    const px = Math.floor(((lon + 180) / 180) * 2 ** 13);
    const pyTms = Math.floor(((lat + 90) / 180) * 2 ** 13);
    const parentMask = maskOf(await fetchTile(13, px, pyTms, true));
    let [withMask, lean, worst] = [0, 0, 0];
    for (const [east, north] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      const [x, y] = [px * 2 + east, pyTms * 2 + north];
      const full = await fetchTile(14, x, y, true);
      withMask += full.length;
      lean += (await fetchTile(14, x, y, false)).length;
      worst = Math.max(worst, apart(maskOf(full), quarter(parentMask, east, 1 - north)));
    }
    console.log(`      ${name.padEnd(15)} four tiles ${kb(withMask).padStart(9)} -> ${kb(lean).padStart(9)}, water differs in at most ${worst.toFixed(2)} % of a tile's points`);
    withAll += withMask;
    leanAll += lean;
    worstAll = Math.max(worstAll, worst);
  }
  check('zonder plaatje minder dan een derde', leanAll < withAll / 3, `${kb(withAll)} -> ${kb(leanAll)}`);
  check('het kwart van de ouder is hetzelfde water', worstAll < 5, `hoogstens ${worstAll.toFixed(2)} %`);
}

console.log(wrong ? `\n${wrong} fout` : '\nalles goed');
process.exit(wrong ? 1 : 0);
