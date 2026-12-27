// The lights of distant towns, checked without a browser.
//
//   node scripts/test-citylights.mjs           offline, seconds
//   node scripts/test-citylights.mjs --live    and one real tile from NASA
//
// A photograph shows whether a city at night looks like one. It cannot show
// the things this checks:
//
// - citylamps.js: what counts as light in NASA's night photograph and what
//   is moonlit ground; that lamps stand only where the light is, more of
//   them where there is more of it and fewer with distance; that a lamp is
//   in the same place every time it exists;
// - citylights.js: nothing fetched or drawn by day, a bounded number of
//   lamps at night however large the city, nothing laid again for standing
//   still, the streets round the aeroplane left to streetlights.js, a dead
//   tile service not hammered, and nothing left behind.
import assert from 'node:assert/strict';
import {
  BLOCKS, BLOCK_PX, GROUND_SIDE, GROUND_STEP, NEAR_DENSITY, PIXEL_M, RUNWAY_CLEAR_M, TILE_PX,
  blockWish, densityAt, glowMap, glowOf, horizonM, latOf, lonOf, scatterBlock, tilesAround,
} from '../src/fly/citylamps.js';

let bad = 0;
const check = async (what, fn) => {
  try {
    await fn();
    console.log(`ok    ${what}`);
  } catch (error) {
    bad += 1;
    console.log(`FAIL  ${what}\n      ${error.message}`);
  }
};

// ---- A tile painted by hand: moonlit land, a sea, a town and a city.
const LAND = [16, 18, 32];
const SEA = [4, 5, 14];
const SNOW = [70, 80, 120];
const SUBURB = [119, 98, 79];
const CORE = [255, 255, 255];
/** A city of `radius` pixels round (cx, cy): white core, warm suburbs. */
function paint(cities) {
  const rgba = new Uint8ClampedArray(TILE_PX * TILE_PX * 4);
  for (let row = 0; row < TILE_PX; row += 1) {
    for (let col = 0; col < TILE_PX; col += 1) {
      let colour = col < 40 ? SEA : row < 20 ? SNOW : LAND;
      for (const [cx, cy, radius] of cities) {
        const d = Math.hypot(col - cx, row - cy);
        if (d <= radius / 2) colour = CORE;
        else if (d <= radius) colour = SUBURB;
      }
      rgba.set([...colour, 255], (row * TILE_PX + col) * 4);
    }
  }
  return rgba;
}
// Tile 132/88 at level 8 is the Alps; its top-left corner is 47.0 N 5.6 E.
const TX = 132;
const TY = 89;
const makeTile = (cities, x = TX, y = TY) => ({
  key: `${x}/${y}`, x, y, ...glowMap(paint(cities)), ground: new Float32Array(GROUND_SIDE * GROUND_SIDE),
});
const CITY = [128, 128, 12];
const tile = makeTile([CITY]);
const cityLat = latOf(TY * TILE_PX + CITY[1] + 0.5);
const cityLon = lonOf(TX * TILE_PX + CITY[0] + 0.5);

await check('light: moonlit land, sea and snow are not lamps; a town and a saturated core are', () => {
  assert.equal(glowOf(...LAND), 0);
  assert.equal(glowOf(...SEA), 0);
  assert.equal(glowOf(...SNOW), 0);
  assert.equal(glowOf(27, 25, 51), 0); // the Nevada desert nightglow.js keys out
  assert.ok(glowOf(...SUBURB) > 0.3 && glowOf(...SUBURB) < 0.6);
  assert.equal(glowOf(...CORE), 1);
  // The halo the sensor spreads round a town is below the line.
  assert.equal(glowOf(46, 40, 36), 0);
});

await check('light: a tile knows which of its blocks have any', () => {
  const lit = [...tile.blocks].filter((v) => v > 0).length;
  assert.ok(lit >= 1 && lit <= 9, `${lit} blocks lit`);
  assert.equal(tile.blocks[0], 0);
  const sum = tile.blocks.reduce((a, b) => a + b, 0);
  const direct = tile.glow.reduce((a, b) => a + b / 255, 0);
  assert.ok(Math.abs(sum - direct) < 0.01);
});

/** Every lamp of a tile from an eye, with the cap applied as the stream does. */
function lampsFrom(t, eye, cap = Infinity) {
  let wish = 0;
  const lit = [];
  for (let by = 0; by < BLOCKS; by += 1) {
    for (let bx = 0; bx < BLOCKS; bx += 1) {
      const w = blockWish(t, bx, by, eye);
      if (w) { wish += w.lamps; lit.push([bx, by]); }
    }
  }
  const scale = Math.min(1, cap / Math.max(1, wish));
  const out = [];
  for (const [bx, by] of lit) {
    const b = scatterBlock(t, bx, by, { ...eye, scale });
    for (let k = 0; k < b.count; k += 1) out.push([b.lat[k], b.lon[k], b.led[k], b.shine[k], b.height[k]]);
  }
  return { lamps: out, wish, blocks: lit.length };
}
const metres = (lat0, lon0, lat1, lon1) => Math.hypot(
  (lat1 - lat0) * 111320, (lon1 - lon0) * 111320 * Math.cos((lat0 * Math.PI) / 180));

const over = { lat: cityLat, lon: cityLon, agl: 1500, reach: 80000 };
const close = lampsFrom(tile, over);
await check(`lamps: a city under the aeroplane is thousands of points (${close.lamps.length}), all inside it`, () => {
  assert.ok(close.lamps.length > 2000, `${close.lamps.length}`);
  const side = PIXEL_M * Math.cos((cityLat * Math.PI) / 180);
  for (const [lat, lon] of close.lamps) {
    assert.ok(metres(cityLat, cityLon, lat, lon) <= (CITY[2] + 1.5) * side, 'a lamp outside the city');
  }
  // What the light asked for is what stands, to within the rounding.
  assert.ok(Math.abs(close.lamps.length - close.wish) < 0.05 * close.wish, `${close.lamps.length} vs ${close.wish}`);
});

await check('lamps: the core is denser than the suburbs, by about its share of the light', () => {
  const side = PIXEL_M * Math.cos((cityLat * Math.PI) / 180);
  let core = 0;
  let ring = 0;
  for (const [lat, lon] of close.lamps) {
    if (metres(cityLat, cityLon, lat, lon) < (CITY[2] / 2) * side) core += 1; else ring += 1;
  }
  // The ring has three times the core's area and 0.43 of its light per pixel.
  const ratio = (core / 1) / (ring / 3);
  assert.ok(ratio > 1.8 && ratio < 3.2, `core is ${ratio.toFixed(2)} × as dense`);
  const perKm2 = core / (Math.PI * ((CITY[2] / 2) * side / 1000) ** 2);
  assert.ok(Math.abs(perKm2 - NEAR_DENSITY) < 0.2 * NEAR_DENSITY, `${perKm2.toFixed(0)} lamps per km²`);
});

await check('lamps: the same eye gives the same lamps, and a step aside keeps nearly all of them', () => {
  const again = lampsFrom(tile, over);
  assert.deepEqual(again.lamps, close.lamps);
  const stepped = lampsFrom(tile, { ...over, lat: over.lat + 0.02 });
  const key = ([lat, lon]) => `${lat.toFixed(7)},${lon.toFixed(7)}`;
  const had = new Set(close.lamps.map(key));
  const kept = stepped.lamps.filter((l) => had.has(key(l))).length;
  assert.ok(kept > 0.9 * Math.min(close.lamps.length, stepped.lamps.length), `${kept} of ${stepped.lamps.length}`);
});

await check('lamps: fewer with distance, none out of reach, and never more than from close by', () => {
  const at = (km) => lampsFrom(tile, { ...over, lat: cityLat - km / 111.32 }).lamps.length;
  const counts = [0, 10, 20, 40, 70].map(at);
  for (let i = 1; i < counts.length; i += 1) assert.ok(counts[i] < counts[i - 1], counts.join(' > '));
  assert.ok(counts[4] > 0, 'a city 70 km off has gone dark');
  assert.equal(at(95), 0);
  // The square law: twice as far, a quarter of the lamps.
  assert.ok(Math.abs(counts[2] / counts[3] - 4) < 0.6, `${counts[2]} / ${counts[3]}`);
  assert.equal(densityAt(1000), NEAR_DENSITY);
  assert.ok(Math.abs(densityAt(10000) - NEAR_DENSITY / 4) < 1e-9);
});

await check('lamps: one in three is white, and they are not all one brightness', () => {
  const white = close.lamps.filter((l) => l[2]).length / close.lamps.length;
  assert.ok(white > 0.28 && white < 0.38, `${white}`);
  const shines = new Set(close.lamps.map((l) => l[3]));
  assert.ok(shines.size > 50 && Math.min(...shines) >= 140);
});

await check('lamps: a pixel with no ground yet gets none, and says which nodes it wants', () => {
  const bare = makeTile([CITY]);
  bare.ground.fill(NaN);
  const bx = Math.floor(CITY[0] / BLOCK_PX);
  const by = Math.floor(CITY[1] / BLOCK_PX);
  const none = scatterBlock(bare, bx, by, over);
  assert.equal(none.count, 0);
  // A lattice node every four pixels: a 16-pixel block has 25 at most.
  assert.ok(none.missing.length >= 4 && none.missing.length <= 25, `${none.missing.length}`);
  assert.equal(new Set(none.missing).size, none.missing.length);
  // Most of the block answered: lamps there, the rest still owed.
  const answered = none.missing.length - 2;
  for (const node of none.missing.slice(0, answered)) bare.ground[node] = 400;
  const some = scatterBlock(bare, bx, by, over);
  assert.ok(some.count > 0 && some.missing.length === 2, `${some.count}, ${some.missing.length}`);
  for (let k = 0; k < some.count; k += 1) assert.equal(some.height[k], 400);
});

await check('lamps: on a gentle slope a lamp stands on the slope, not on a terrace', () => {
  const slope = makeTile([CITY]);
  // 10 m higher every pixel to the east: 40 m between nodes, not rugged.
  for (let j = 0; j < GROUND_SIDE; j += 1) for (let i = 0; i < GROUND_SIDE; i += 1) slope.ground[j * GROUND_SIDE + i] = i * GROUND_STEP * 10;
  const all = lampsFrom(slope, over).lamps;
  let worst = 0;
  for (const [, lon, , , height] of all) {
    const col = ((lon + 180) / 360) * TILE_PX * 256 - TX * TILE_PX;
    worst = Math.max(worst, Math.abs(height - col * 10));
  }
  assert.ok(worst <= 0.5, `${worst.toFixed(1)} m off the slope`);
});

await check('lamps: in a valley between steep nodes a lamp stands at the lowest node, not in the air', () => {
  const valley = makeTile([CITY]);
  // A floor along one lattice column, walls rising 300 m a node either side.
  const floorCol = Math.round(CITY[0] / GROUND_STEP);
  for (let j = 0; j < GROUND_SIDE; j += 1) {
    for (let i = 0; i < GROUND_SIDE; i += 1) valley.ground[j * GROUND_SIDE + i] = 200 + 300 * Math.abs(i - floorCol);
  }
  const all = lampsFrom(valley, over).lamps;
  assert.ok(all.length > 50, `${all.length} lamps`);
  for (const [, lon, , , height] of all) {
    const col = ((lon + 180) / 360) * TILE_PX * 256 - TX * TILE_PX;
    const lowest = 200 + 300 * Math.min(Math.abs(Math.floor(col / GROUND_STEP) - floorCol),
      Math.abs(Math.floor(col / GROUND_STEP) + 1 - floorCol));
    assert.equal(height, lowest);
  }
});

// A 3 km runway straight through the middle of the city, east-west.
const RUNWAY = {
  lat1: cityLat, lon1: cityLon - 0.02, lat2: cityLat, lon2: cityLon + 0.02, half: RUNWAY_CLEAR_M,
};
const crossing = (lat, lon) => {
  const k = Math.cos((cityLat * Math.PI) / 180);
  const along = (lon - RUNWAY.lon1) * 111320 * k;
  const length = (RUNWAY.lon2 - RUNWAY.lon1) * 111320 * k;
  return { along, across: Math.abs(lat - cityLat) * 111320, length };
};
await check('lamps: none on a runway or its strip, and the rest of the town as it was', () => {
  const kept = lampsFrom(tile, { ...over, clear: [RUNWAY] }).lamps;
  let before = 0;
  for (const [lat, lon] of close.lamps) {
    const { along, across, length } = crossing(lat, lon);
    if (across < RUNWAY.half && along > -300 && along < length + 300) before += 1;
  }
  assert.ok(before > 100, `only ${before} lamps on the strip to begin with`);
  for (const [lat, lon] of kept) {
    const { along, across, length } = crossing(lat, lon);
    assert.ok(!(across < RUNWAY.half && along > -300 && along < length + 300), `a lamp ${across.toFixed(0)} m off the centreline`);
  }
  assert.equal(kept.length, close.lamps.length - before);
  // A runway in another block costs this one nothing.
  const elsewhere = { ...RUNWAY, lat1: cityLat + 1, lat2: cityLat + 1 };
  assert.deepEqual(lampsFrom(tile, { ...over, clear: [elsewhere] }).lamps, close.lamps);
});

await check('tiles: one tile in the middle of nowhere, its neighbours near an edge, the date line crossed', () => {
  const mid = tilesAround(latOf(TY * TILE_PX + 128), lonOf(TX * TILE_PX + 128), 30000);
  assert.deepEqual(mid.map((t) => t.key), [`${TX}/${TY}`]);
  const corner = tilesAround(latOf(TY * TILE_PX + 2), lonOf(TX * TILE_PX + 2), 30000);
  assert.equal(corner.length, 4);
  assert.equal(corner[0].key, `${TX}/${TY}`);
  const line = tilesAround(0, 179.99, 30000).map((t) => t.x);
  assert.ok(line.includes(255) && line.includes(0), line.join());
  assert.ok(tilesAround(60, 10, 80000).length <= 9);
  assert.ok(horizonM(0) > 25000 && horizonM(0) < 40000 && horizonM(3000) > 150000);
});

// ---- The stream, against fake tiles and a fake scene.
{
  const { EllipsoidTerrainProvider, sampleTerrain } = await import('cesium');
  const { createCityLights } = await import('../src/fly/citylights.js');
  let clock = 1000;
  performance.now = () => clock;
  const standing = new Set();
  let added = 0;
  const viewer = {
    isDestroyed: () => false,
    terrainProvider: new EllipsoidTerrainProvider(),
    scene: { primitives: { add(p) { standing.add(p); added += 1; return p; }, remove(p) { standing.delete(p); return true; } } },
  };
  const asked = [];
  let failing = 0;
  let groundCalls = 0;
  // A megacity: lit from edge to edge, which is more than any cap allows.
  const everywhere = paint([[128, 128, 400]]);
  const town = paint([CITY]);
  const pixels = async (x, y) => {
    asked.push(`${x}/${y}`);
    if (failing > 0) { failing -= 1; throw new Error('HTTP 503'); }
    return x === TX && y === TY ? town : x === 10 ? everywhere : paint([]);
  };
  const sample = (provider, level, points) => { groundCalls += 1; return sampleTerrain(provider, level, points); };
  const lights = createCityLights(viewer, { pixels, sample });
  const settle = () => new Promise((r) => setTimeout(r, 0));
  const step = async (lat, lon, night, { agl = 1500, vis = 60000, near = 0, rounds = 40 } = {}) => {
    for (let i = 0; i < rounds; i += 1) {
      clock += 250;
      lights.update(lat, lon, night, agl, vis, near);
      for (let k = 0; k < 4; k += 1) await settle();
    }
    return lights.state();
  };
  const shownLamps = () => [...standing].reduce((sum, p) => sum + (p.show ? p.length : 0), 0);

  let st = await step(cityLat, cityLon, 0);
  await check('stream: by day nothing is fetched and nothing stands', () => {
    assert.equal(asked.length, 0);
    assert.equal(standing.size, 0);
    assert.equal(st.lamps, 0);
    assert.equal(lights.lit, false);
  });

  st = await step(cityLat, cityLon, 1);
  await check(`stream: after dark the town stands (${st.lamps} lamps in ${st.blocks} blocks, ${asked.length} tiles, ${groundCalls} terrain request)`, () => {
    // Eighty kilometres round the middle of a 108 km tile: it and its eight neighbours.
    assert.equal(asked.length, 9);
    assert.equal(new Set(asked).size, 9);
    assert.equal(st.tiles, 9);
    assert.ok(Math.abs(st.lamps - close.lamps.length) < 0.02 * close.lamps.length, `${st.lamps} vs ${close.lamps.length}`);
    assert.equal(shownLamps(), st.lamps);
    assert.equal(lights.lit, true);
    assert.equal(st.queued, 0);
    assert.equal(groundCalls, 1);
    // The ground is asked on a lattice, not under each of the town's 450 pixels.
    assert.ok(st.groundAsked > 20 && st.groundAsked < 120, `${st.groundAsked} nodes`);
  });

  const laid = added;
  const fetched = asked.length;
  const grounded = groundCalls;
  st = await step(cityLat, cityLon, 1, { rounds: 80 });
  await check('stream: standing still lays nothing again and asks nothing again', () => {
    assert.equal(added, laid);
    assert.equal(asked.length, fetched);
    assert.equal(groundCalls, grounded);
  });

  await check('stream: the lamps stand on the ground plus a little, in the town', () => {
    for (const p of standing) {
      for (let k = 0; k < p.length; k += 5) {
        const c = Cartographic(p.get(k).position);
        assert.ok(c.height > 20 && c.height < 30, `${c.height}`);
        assert.ok(metres(cityLat, cityLon, c.lat, c.lon) < 8000);
      }
    }
  });
  function Cartographic(c) {
    const lon = Math.atan2(c.y, c.x) * (180 / Math.PI);
    const p = Math.hypot(c.x, c.y);
    const e2 = 0.00669437999014;
    let lat = Math.atan2(c.z, p * (1 - e2));
    let N = 0;
    for (let i = 0; i < 6; i += 1) {
      N = 6378137 / Math.sqrt(1 - e2 * Math.sin(lat) ** 2);
      lat = Math.atan2(c.z + e2 * N * Math.sin(lat), p);
    }
    return { lat: lat * (180 / Math.PI), lon, height: p / Math.cos(lat) - N };
  }

  st = await step(cityLat, cityLon, 1, { near: 2520 });
  await check('stream: within the streets\' reach the lamps are told not to draw', () => {
    assert.equal(st.near, 2520);
    for (const p of standing) assert.equal(p.get(0).distanceDisplayCondition.near, 2520);
  });

  st = await step(cityLat, cityLon, 1, { vis: 5000 });
  await check(`stream: in five kilometres of haze they stop at ${st.reach} m`, () => {
    assert.ok(st.reach >= 6000 && st.reach <= 8000);
    for (const p of standing) assert.equal(p.get(0).distanceDisplayCondition.far, st.reach);
  });

  st = await step(cityLat - 0.3, cityLon, 1);
  const far = st.lamps;
  await check(`stream: thirty kilometres off the same town is ${far} lamps`, () => {
    assert.ok(far > 50 && far < close.lamps.length / 8, `${far}`);
  });

  st = await step(cityLat, cityLon, 0, { rounds: 4 });
  await check('stream: by day what stands is hidden, not thrown away', () => {
    assert.equal(st.lamps, 0);
    assert.ok(standing.size > 0 && [...standing].every((p) => !p.show));
    assert.equal(lights.lit, false);
  });

  // The megacity, from low over the middle of it.
  const bigLat = latOf(100 * TILE_PX + 128);
  const bigLon = lonOf(10 * TILE_PX + 128);
  st = await step(bigLat, bigLon, 1, { agl: 600, rounds: 400 });
  await check(`stream: a city lit from edge to edge is held to the cap (${st.lamps} lamps, ${st.blocks} blocks)`, () => {
    assert.ok(st.lamps > 30000 && st.lamps <= 36000 * 1.03, `${st.lamps}`);
    assert.equal(st.queued, 0);
    assert.ok(st.blocks <= 400, `${st.blocks} blocks`);
  });
  let most = 0;
  for (let i = 1; i <= 40; i += 1) {
    const s = await step(bigLat, bigLon + 0.02 * i, 1, { agl: 600, rounds: 2 });
    most = Math.max(most, s.lamps, shownLamps());
  }
  await check(`stream: and stays held on a flight across it (at most ${most})`, () => assert.ok(most <= 36000 * 1.1, `${most}`));

  // A service that is down.
  failing = 100;
  const before = asked.length;
  st = await step(-1.29, 36.82, 1, { rounds: 60 });
  const during = asked.length - before;
  await check(`stream: a dead tile service is asked once a tile and left alone (${during} requests in 15 s)`, () => {
    assert.ok(during >= 1 && during <= 4, `${during}`);
    assert.equal(st.lamps, 0);
  });
  failing = 0;
  clock += 61000;
  st = await step(-1.29, 36.82, 1, { rounds: 20 });
  await check('stream: ... and asked again after a minute', () => {
    assert.ok(asked.length > before + during);
    assert.equal(st.failed, 0);
  });

  lights.toggle(false);
  await check('stream: switched off, nothing stands', () => assert.equal(standing.size, 0));
  lights.toggle(true);
  st = await step(cityLat, cityLon, 1);
  await check('stream: switched on again, the town is back', () => assert.ok(st.lamps > 2000));
  // The airport index arrives after the town is standing.
  {
    let index = null;
    const strips = [];
    const runwaysAt = () => index;
    const second = createCityLights(viewer, { pixels, sample, runways: runwaysAt });
    const at = async (rounds) => {
      for (let i = 0; i < rounds; i += 1) {
        clock += 250;
        second.update(cityLat, cityLon, 1, 1500, 60000, 0);
        for (let k = 0; k < 4; k += 1) await settle();
      }
      return second.state();
    };
    const onStrip = () => {
      let n = 0;
      for (const p of standing) {
        for (let k = 0; k < p.length; k += 1) {
          const c = Cartographic(p.get(k).position);
          const { along, across, length } = crossing(c.lat, c.lon);
          if (across < RUNWAY.half - 1 && along > -299 && along < length + 299) n += 1;
        }
      }
      return n;
    };
    lights.toggle(false);
    await at(40);
    const early = onStrip();
    index = strips;
    strips.push({ ...RUNWAY, half: 60 });
    const late = await at(40);
    await check(`stream: when the airports arrive the runway is cleared (${early} lamps on it before, ${onStrip()} after)`, () => {
      assert.ok(early > 100, `${early}`);
      assert.equal(onStrip(), 0);
      assert.ok(late.lamps > 2000 && late.queued === 0, `${late.lamps}`);
    });
    second.destroy();
    lights.toggle(true);
    await step(cityLat, cityLon, 1);
  }

  lights.destroy();
  await check('stream: destroy leaves nothing standing', () => assert.equal(standing.size, 0));
}

// ---- One real tile, when asked: Buenos Aires.
if (process.argv.includes('--live')) {
  const url = 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_Black_Marble'
    + '/default/2016-01-01/GoogleMapsCompatible_Level8/8/154/86.png';
  const response = await fetch(url);
  await check(`live: NASA answers and lets a page read the pixels (${response.status}, ${response.headers.get('content-length')} bytes)`, () => {
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('access-control-allow-origin'), '*');
    assert.match(response.headers.get('content-type') ?? '', /image\/png/);
  });
}

console.log(bad ? `\n${bad} failed` : '\nall passed');
process.exit(bad ? 1 : 0);
