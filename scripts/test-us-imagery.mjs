#!/usr/bin/env node
// Where the US photograph is asked for, and whether the service still answers
// the way providers.js was written against.
//
//   node scripts/test-us-imagery.mjs            # seconds, no network
//   node scripts/test-us-imagery.mjs --live     # also asks USGS, ~40 tiles
//
// The US ground came from NAIP's image service alone, which mosaics every
// tile to order and took 4 to 51 s a tile on 28 December 2026: Sentinel's
// 10 m smear for the first half minute at every American field. USGS's tile
// cache of the same photograph answers in a tenth of a second up to zoom 16,
// and now lies under NAIP (`usCachedLayers` in src/fly/providers.js). Three
// things that design leans on are checked here:
//
// - the boxes take in every American field in the index but Alaska's, and
//   the two island boxes take in no other country's field;
// - inside the US the cache answers a photograph at zoom 13 to 16, quickly;
// - outside it, from zoom 13, it answers a 404 or one flat sheet, which the
//   layer keys out (black) — never a photograph of somebody else's country.
import { readFile } from 'node:fs/promises';
import { US_CACHE_BOXES } from '../src/fly/outlines.js';

const live = process.argv.includes('--live');
const fails = [];
const check = (what, got, good) => {
  console.log(`${good ? 'ok  ' : 'FOUT'}  ${what}: ${got}`);
  if (!good) fails.push(what);
};

const { airports } = JSON.parse(await readFile(new URL('../public/airports/index.json', import.meta.url)));
const inside = (lat, lon, [south, west, north, east]) => lat >= south && lat <= north && lon >= west && lon <= east;
const boxed = (lat, lon) => Object.values(US_CACHE_BOXES).some((box) => inside(lat, lon, box));
const american = airports.filter(([, , , , , country]) => country === 'US' || country === 'PR');
const alaska = ([, , lat, lon]) => lat > 51 || lon < -129;
const left = american.filter((a) => !boxed(a[2], a[3]));
const covered = american.length - left.length;
check('American fields under the cache', `${covered} of ${american.length}`, covered > 12000);
check('and every one left out is in Alaska', `${left.filter((a) => !alaska(a)).length} elsewhere, ${left.length} in Alaska`,
  left.every(alaska));
const islands = [US_CACHE_BOXES.hawaii, US_CACHE_BOXES.puertoRico];
const foreign = airports.filter(([, , lat, lon, , country]) =>
  country !== 'US' && country !== 'PR' && islands.some((box) => inside(lat, lon, box)));
check('no other country\'s field in the Hawaii and Puerto Rico boxes', foreign.map((a) => a[0]).join(', ') || 'none',
  foreign.length === 0);

if (live) {
  const url = (lat, lon, z) => {
    const n = 2 ** z;
    const x = Math.floor(((lon + 180) / 360) * n);
    const r = (lat * Math.PI) / 180;
    const y = Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n);
    return `https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/${z}/${y}/${x}`;
  };
  const ask = async (lat, lon, z) => {
    const t = performance.now();
    try {
      const response = await fetch(url(lat, lon, z), { signal: AbortSignal.timeout(20000) });
      const body = Buffer.from(await response.arrayBuffer());
      return {
        status: response.status, bytes: body.length, ms: performance.now() - t,
        // JPEG on land; PNG with a transparent sea on some tiles along a coast.
        picture: (body[0] === 0xff && body[1] === 0xd8) || body.subarray(1, 4).toString() === 'PNG',
        cors: response.headers.get('access-control-allow-origin'),
      };
    } catch (error) {
      return { status: error.name, bytes: 0, ms: performance.now() - t };
    }
  };
  // Fields, not cities: where a flight starts.
  const fields = {
    KLAX: [33.94, -118.40], KJFK: [40.64, -73.78], KDEN: [39.85, -104.67], KAVL: [35.44, -82.54],
    KSEA: [47.45, -122.31], KAUS: [30.19, -97.67], KMSP: [44.88, -93.22], TJSJ: [18.44, -66.00],
    PHNL: [21.32, -157.92], PHKO: [19.74, -156.05],
  };
  const times = [];
  let photos = 0;
  let asked = 0;
  for (const [ident, [lat, lon]] of Object.entries(fields)) {
    for (const z of [13, 16]) {
      const got = await ask(lat, lon, z);
      asked += 1;
      times.push(got.ms);
      // A real photograph of 256² is tens of kilobytes; a flat sheet is under 3.
      if (got.status === 200 && got.picture && got.bytes > 5000 && got.cors === '*') photos += 1;
      else console.log(`      ${ident} z${z}: ${got.status}, ${got.bytes} B, CORS ${got.cors}`);
    }
  }
  times.sort((a, b) => a - b);
  check('the cache answers a photograph, CORS open, at US fields', `${photos} of ${asked}`, photos === asked);
  check('and quickly', `median ${Math.round(times[times.length >> 1])} ms, slowest ${Math.round(times.at(-1))} ms`,
    times[times.length >> 1] < 2000);
  // Inside the boxes, outside the US.
  const abroad = {
    Victoria: [48.65, -123.43], Winnipeg: [49.3, -97.0], Windsor: [42.27, -82.96], Montreal: [45.47, -73.74],
    Monterrey: [25.78, -100.1], Freeport: [26.55, -78.7], 'Gulf of Mexico': [27.0, -90.0],
    'sea off Oahu': [21.0, -158.2], 'Mona Passage': [18.4, -67.9],
  };
  const flat = [];
  for (const [place, [lat, lon]] of Object.entries(abroad)) {
    for (const z of [13, 15]) {
      const got = await ask(lat, lon, z);
      if (!(got.status === 404 || (got.status === 200 && got.bytes < 3000))) flat.push(`${place} z${z} ${got.status} ${got.bytes} B`);
    }
  }
  check('outside the US it answers a 404 or a flat sheet', flat.join('; ') || 'everywhere', flat.length === 0);
}

if (fails.length) {
  console.error(`\n${fails.length} mislukt: ${fails.join('; ')}`);
  process.exit(1);
}
console.log(`\nDe Amerikaanse luchtfoto ligt waar hij hoort${live ? ' en de dienst antwoordt zoals verwacht' : ''}.`);
