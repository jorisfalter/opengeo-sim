#!/usr/bin/env node
// Snow on the ground: the arithmetic, without a browser.
//
//   npm run test:snow           # a second, no network
//   npm run test:snow -- --live # and ask the model about nine real fields
//
// What is checked, each against something it could get wrong:
//   - how much snow is "white": a centimetre is not, four are, and a model
//     that says nothing (the sea) is bare ground;
//   - the look, by doing to a pixel what Cesium's GlobeFS does with the
//     three numbers (gamma, then brightness, then saturation): a meadow
//     comes out white and a spruce wood stays dark, which is the whole
//     difference between snow and an overexposed photograph;
//   - that the way from green to white never passes through a brighter
//     green;
//   - that night stays night: the snow multiplies the light there is;
//   - the asking: once per place, again after twenty kilometres or half an
//     hour, never twice at once, and after a failure not again for two
//     minutes — with bare ground in the meantime, never an exception;
//   - `?snow=20`, which must not ask anybody anything;
//   - the snow line: read off what the model said round Innsbruck, Chambéry
//     and Sion on 28 December 2026, absent on a prairie that is all white, a
//     polder that is all bare and a plain where height decides nothing, and
//     in flight never arriving or leaving in one frame.
import assert from 'node:assert/strict';
import {
  ASK_AGAIN_M, ASK_AGAIN_MS, COVERED_M, DUSTING_M, NO_SNOW, RETRY_MS, SNOW_API,
  LYING_M, askSnowAround, cellsAround, coverOf, createSnow, snowLineOf, snowLook,
} from '../src/fly/snow.js';

let failures = 0;
const check = async (name, fn) => {
  try {
    await fn();
    console.log(`ok    ${name}`);
  } catch (error) {
    failures += 1;
    console.log(`FAIL  ${name}\n      ${error.message}`);
  }
};

/** One pixel through an imagery layer, in the order GlobeFS applies them. */
function throughLayer(rgb, { brightness, gamma, saturation }, gloom = 1) {
  let c = rgb.map((v) => v ** (1 / gamma));
  c = c.map((v) => v * brightness * gloom);
  // czm_saturation: mix(vec3(dot(rgb, W)), rgb, adjustment)
  const luma = 0.2125 * c[0] + 0.7154 * c[1] + 0.0721 * c[2];
  c = c.map((v) => luma + (v - luma) * saturation);
  return c.map((v) => Math.max(0, Math.min(1, v)));
}
const lightness = (rgb) => 0.2125 * rgb[0] + 0.7154 * rgb[1] + 0.0721 * rgb[2];
const chroma = (rgb) => Math.max(...rgb) - Math.min(...rgb);

// Sentinel-2 cloudless, read off the tiles round Samedan and Regina.
const MEADOW = [0.20, 0.33, 0.14];
const STUBBLE = [0.36, 0.31, 0.22];
const SPRUCE = [0.09, 0.15, 0.08];
const LAKE = [0.09, 0.17, 0.12];

await check('a centimetre is a dusting, four are a cover, and no answer is bare ground', () => {
  assert.equal(coverOf(0), 0);
  assert.equal(coverOf(DUSTING_M), 0);
  assert.equal(coverOf(COVERED_M), 1);
  assert.equal(coverOf(1.04), 1, 'a metre of snow is not more than white');
  assert.ok(coverOf(0.025) > 0.3 && coverOf(0.025) < 0.7);
  for (const nothing of [null, undefined, NaN, -1, 'deep']) assert.equal(coverOf(nothing), 0);
  let before = 0;
  for (let d = 0; d <= 0.06; d += 0.002) {
    assert.ok(coverOf(d) >= before, `cover falls at ${d} m`);
    before = coverOf(d);
  }
});

await check('bare ground changes nothing at all', () => {
  assert.equal(snowLook(0), NO_SNOW);
  assert.equal(snowLook(NaN), NO_SNOW);
  assert.equal(snowLook(-3), NO_SNOW);
  assert.deepEqual({ ...NO_SNOW }, { cover: 0, brightness: 1, gamma: 1, saturation: 1 });
  assert.deepEqual(throughLayer(MEADOW, NO_SNOW), MEADOW);
  assert.equal(snowLook(7).cover, 1, 'cover is never more than whole');
});

await check('covered: open ground is white, woods and water stay dark, and nothing has a colour', () => {
  const look = snowLook(1);
  const meadow = throughLayer(MEADOW, look);
  const stubble = throughLayer(STUBBLE, look);
  const spruce = throughLayer(SPRUCE, look);
  const lake = throughLayer(LAKE, look);
  assert.ok(lightness(meadow) > 0.8, `meadow ${lightness(meadow).toFixed(2)}`);
  assert.ok(lightness(stubble) > 0.9, `stubble ${lightness(stubble).toFixed(2)}`);
  assert.ok(lightness(spruce) < 0.45, `spruce ${lightness(spruce).toFixed(2)}`);
  assert.ok(lightness(lake) < 0.5, `lake ${lightness(lake).toFixed(2)}`);
  // The gap between a field and a wood is what makes it read as snow.
  assert.ok(lightness(meadow) - lightness(spruce) > 0.45);
  for (const pixel of [meadow, stubble, spruce, lake]) assert.ok(chroma(pixel) < 0.06, `chroma ${chroma(pixel)}`);
});

await check('on the way to white the ground is never a brighter green', () => {
  let before = lightness(MEADOW);
  for (let c = 0; c <= 1.0001; c += 0.05) {
    const look = snowLook(c);
    for (const pixel of [MEADOW, STUBBLE, SPRUCE]) {
      const out = throughLayer(pixel, look);
      assert.ok(chroma(out) <= chroma(pixel) + 1e-9, `more colour at cover ${c.toFixed(2)}: ${chroma(out)}`);
    }
    const now = lightness(throughLayer(MEADOW, look));
    assert.ok(now >= before - 1e-9, `meadow darkens at cover ${c.toFixed(2)}`);
    before = now;
  }
  assert.ok(snowLook(0.5).saturation < 0.1, 'half covered is already grey');
});

await check('night stays night: snow multiplies the light there is', () => {
  const gloom = 0.06; // sky.js at midnight
  const bare = lightness(throughLayer(MEADOW, NO_SNOW, gloom));
  const white = lightness(throughLayer(MEADOW, snowLook(1), gloom));
  assert.ok(white > bare, 'a snowfield at night is lighter than a meadow at night');
  assert.ok(white < 0.1, `and still dark: ${white.toFixed(3)}`);
  // Proportional: the same ratio by day (before the clip) and by night.
  const dusk = lightness(throughLayer(SPRUCE, snowLook(1), 0.5)) / lightness(throughLayer(SPRUCE, snowLook(1), 0.25));
  assert.ok(Math.abs(dusk - 2) < 1e-6);
});

// ---- the asking, with a clock and a network that are both made up
function world({ depth = 0.2, fail = false } = {}) {
  const w = {
    t: 1_000_000, depth, fail, urls: [],
    now: () => w.t,
    fetchImpl: async (url) => {
      w.urls.push(url);
      if (w.fail) throw new Error('offline');
      // As the service answers: one entry per place asked, in that order.
      const places = new URL(url).searchParams.get('latitude').split(',').length;
      const cells = w.cells ?? Array.from({ length: places }, () => [400, w.depth]);
      return {
        ok: true,
        json: async () => cells.map(([elevation, depth], i) => (
          { elevation, current: { snow_depth: i === 0 && w.cells ? w.depth : depth } })),
      };
    },
  };
  return w;
}
/** [height of the cell in metres, centimetres lying], the aeroplane's own cell first. */
const cellsOf = (pairs) => pairs.map(([elevationM, cm]) => ({ elevationM, depthM: cm / 100 }));
// What the model said on 28 December 2026 (scripts/test-snow.mjs --live).
const INNSBRUCK = [[661, 0], [756, 0], [792, 0], [1033, 0], [1134, 1], [1136, 7], [1234, 8], [1349, 14],
  [1356, 18], [1365, 22], [1412, 23], [1641, 39], [1782, 71], [1835, 85], [1883, 88], [1997, 104], [3162, 153]];
const CHAMBERY = [[237, 0], [246, 0], [263, 0], [443, 0], [455, 0], [519, 0], [544, 0], [546, 0], [573, 0],
  [584, 0], [609, 0], [681, 0], [716, 0], [805, 0], [994, 0], [1211, 0], [1287, 9]];
const SION = [[381, 0], [546, 0], [1234, 0], [1407, 28], [1688, 58], [1737, 74], [1896, 83], [2076, 97],
  [2115, 103], [2130, 127], [2244, 128], [2255, 115], [2264, 109], [2281, 118], [2489, 103], [2509, 105], [2703, 98]];
const REGINA = [[516, 18], [566, 21], [569, 27], [574, 19], [574, 21], [574, 11], [574, 17], [575, 18],
  [576, 20], [578, 21], [578, 18], [579, 22], [580, 10], [589, 21], [604, 22], [641, 25], [697, 30]];
const GRANADA = [[583, 0], [616, 0], [635, 0], [677, 0], [718, 0], [781, 0], [790, 0], [794, 0], [797, 0],
  [815, 0], [881, 0], [985, 0], [997, 0], [1143, 0], [1297, 0], [1391, 0], [2674, 20]];
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
/** Calls update as the frame loop does: `seconds` of frames, a tenth apart. */
async function fly(snow, w, lat, lon, seconds) {
  let look = null;
  for (let i = 0; i < seconds * 10; i += 1) {
    w.t += 100;
    look = snow.update(lat, lon);
  }
  await settle();
  return look;
}

await check('asks the model where the aeroplane is, once, and the first answer is there at once', async () => {
  const w = world({ depth: 0.2 });
  const snow = createSnow(w);
  assert.equal(snow.update(50.432, -104.666), NO_SNOW, 'bare until an answer');
  snow.update(50.432, -104.666);
  await settle();
  assert.equal(w.urls.length, 1, 'one request, however many frames');
  assert.ok(w.urls[0].startsWith(`${SNOW_API}?`));
  const asked = new URL(w.urls[0]).searchParams;
  assert.equal(asked.get('current'), 'snow_depth');
  assert.equal(asked.get('latitude').split(',')[0], '50.43');
  assert.equal(asked.get('longitude').split(',')[0], '-104.67');
  assert.equal(asked.get('latitude').split(',').length, 17, 'the aeroplane and sixteen cells round it');
  assert.equal(asked.get('longitude').split(',').length, 17);
  assert.equal(asked.get('elevation'), Array(17).fill('nan').join(','), 'each cell at its own height');
  assert.ok(w.urls[0].length < 600, `a short request: ${w.urls[0].length} characters`);
  const look = snow.update(50.432, -104.666);
  assert.equal(look.cover, 1, 'no fade on the first answer');
  assert.equal(snow.state.depthM, 0.2);
  await fly(snow, w, 50.432, -104.666, 60);
  assert.equal(w.urls.length, 1, 'and not again a minute later');
});

await check('asks again after twenty kilometres or half an hour, and the ground fades', async () => {
  const w = world({ depth: 0.2 });
  const snow = createSnow(w);
  snow.update(50, 10);
  await settle();
  // 0.1 degree of latitude is 11 km: not yet.
  await fly(snow, w, 50.1, 10, 1);
  assert.equal(w.urls.length, 1);
  // 0.2 degree is 22 km, and there the snow has gone.
  w.depth = 0;
  assert.ok(0.2 * 111320 > ASK_AGAIN_M);
  await fly(snow, w, 50.2, 10, 0.1);
  assert.equal(w.urls.length, 2);
  const soon = await fly(snow, w, 50.2, 10, 1);
  assert.ok(soon.cover < 1 && soon.cover > 0.5, `one second in: ${soon.cover}`);
  const later = await fly(snow, w, 50.2, 10, 10);
  assert.equal(later, NO_SNOW, 'bare after the fade');
  // Standing still: half an hour.
  w.t += ASK_AGAIN_MS + 1000;
  await fly(snow, w, 50.2, 10, 0.1);
  assert.equal(w.urls.length, 3);
  // Across the date line 0.1 degree is still 0.1 degree.
  const pacific = world();
  const far = createSnow(pacific);
  far.update(65, 179.98);
  await settle();
  await fly(far, pacific, 65, -179.98, 1);
  assert.equal(pacific.urls.length, 1);
});

await check('a tab left in the background does not jump: one step when it comes back', async () => {
  const w = world({ depth: 0.2 });
  const snow = createSnow(w);
  snow.update(50, 10);
  await settle();
  snow.update(50, 10);
  w.depth = 0;
  w.t += ASK_AGAIN_MS + 1;
  snow.update(50, 10); // asks
  await settle();
  w.t += 3_600_000;
  const back = snow.update(50, 10);
  assert.ok(back.cover > 0.9, `cover ${back.cover}`);
});

await check('no network is bare ground, no exception, and no hammering', async () => {
  const w = world({ fail: true });
  const snow = createSnow(w);
  assert.equal(await fly(snow, w, 60, 25, 30), NO_SNOW);
  assert.equal(w.urls.length, 1, 'one try in thirty seconds');
  assert.equal(snow.state.errors, 1);
  w.t += RETRY_MS;
  w.fail = false;
  await fly(snow, w, 60, 25, 0.1);
  assert.equal(w.urls.length, 2, 'and again after two minutes');
  assert.equal((await fly(snow, w, 60, 25, 0.1)).cover, 1);
});

await check('an answer the model does not have is no snow', async () => {
  const answer = (body) => askSnowAround(0, 0, async () => ({ ok: true, json: async () => body }));
  for (const body of [{}, { current: {} }, { current: { snow_depth: null } }, { current: { snow_depth: 'x' } }, null, [], [null]]) {
    const { depthM, lineM } = await answer(body);
    assert.equal(depthM, 0);
    assert.equal(lineM, null);
  }
  await assert.rejects(askSnowAround(0, 0, async () => ({ ok: false, status: 429 })), /429/);
  assert.equal((await answer({ current: { snow_depth: 0.31 } })).depthM, 0.31, 'one place, as an object');
  assert.equal((await answer([{ elevation: 5, current: { snow_depth: 0.31 } }])).depthM, 0.31);
});

await check('the cells asked about lie round the aeroplane, also at the pole and the date line', () => {
  const km = (a, b) => {
    let dLon = Math.abs(a.lon - b.lon);
    if (dLon > 180) dLon = 360 - dLon;
    return Math.hypot((a.lat - b.lat) * 111.32, dLon * 111.32 * Math.cos((a.lat * Math.PI) / 180));
  };
  const cells = cellsAround(47.26, 11.34);
  assert.equal(cells.length, 17);
  assert.deepEqual(cells[0], { lat: 47.26, lon: 11.34 });
  const far = cells.slice(1).map((c) => km(cells[0], c));
  assert.ok(far.slice(0, 8).every((d) => Math.abs(d - 12) < 0.5), `inner ring ${far.slice(0, 8).map((d) => d.toFixed(1))}`);
  assert.ok(far.slice(8).every((d) => Math.abs(d - 35) < 1), `outer ring ${far.slice(8).map((d) => d.toFixed(1))}`);
  // No two of them the same cell of a 2 km model.
  for (let i = 0; i < cells.length; i += 1) {
    for (let j = i + 1; j < cells.length; j += 1) assert.ok(km(cells[i], cells[j]) > 5, `${i} and ${j}`);
  }
  for (const [lat, lon] of [[89.95, 0], [-89.99, 30], [65, 179.98], [65, -179.98], [0, 0]]) {
    for (const c of cellsAround(lat, lon)) {
      assert.ok(Number.isFinite(c.lat) && Math.abs(c.lat) <= 90, `lat ${c.lat}`);
      assert.ok(Number.isFinite(c.lon) && c.lon >= -180 && c.lon <= 180, `lon ${c.lon}`);
    }
  }
});

await check('the snow line is between the highest bare cell and the lowest white one', () => {
  const innsbruck = snowLineOf(cellsOf(INNSBRUCK));
  assert.ok(innsbruck > 1100 && innsbruck < 1250, `Innsbruck ${innsbruck}`);
  const sion = snowLineOf(cellsOf(SION));
  assert.equal(sion, (1234 + 1407) / 2);
  const chambery = snowLineOf(cellsOf(CHAMBERY));
  assert.ok(chambery > 1211 && chambery < 1287, `Chambéry ${chambery}`);
  // The order they arrive in is the order of the rings, not of height.
  assert.equal(snowLineOf(cellsOf([...SION].reverse())), sion);
  // One summit cell over a plain says where snow lies, not how far down.
  const granada = snowLineOf(cellsOf(GRANADA));
  assert.ok(granada >= 2674 - 300 && granada < 2674, `Granada ${granada}`);
  // A dusting is not a cover.
  assert.ok(LYING_M > 0.01 && LYING_M < 0.04);
});

await check('no line where the cells do not sort by height', () => {
  assert.equal(snowLineOf(cellsOf(REGINA)), null, 'a prairie that is all white');
  assert.equal(snowLineOf(cellsOf(REGINA.map(([h]) => [h, 0]))), null, 'and one that is all bare');
  assert.equal(snowLineOf(cellsOf(INNSBRUCK.map(([h]) => [h, 0]))), null, 'the Alps in August');
  assert.equal(snowLineOf(cellsOf(INNSBRUCK.map(([h]) => [h, 40]))), null, 'white down to the valley floor');
  // A front across a plain: white in the north, bare in the south, 80 m of relief.
  const plain = REGINA.map(([h], i) => [h - 500 + (i % 5) * 20, i % 2 ? 20 : 0]);
  assert.equal(snowLineOf(cellsOf(plain)), null);
  // Hills where snow lies here and there at any height.
  const patchy = [[100, 0], [200, 12], [300, 0], [400, 9], [500, 0], [600, 15], [700, 0], [800, 11], [900, 0]];
  assert.equal(snowLineOf(cellsOf(patchy)), null);
  // One cell out of place is a cold hollow; two are not a line.
  const hollow = SION.map(([h, cm]) => (h === 546 ? [h, 12] : [h, cm]));
  assert.equal(snowLineOf(cellsOf(hollow)), (1234 + 1407) / 2);
  const twoHollows = hollow.map(([h, cm]) => (h === 381 ? [h, 12] : [h, cm]));
  assert.equal(snowLineOf(cellsOf(twoHollows)), null);
  // Too few answers, or none that mean anything.
  assert.equal(snowLineOf(cellsOf(SION.slice(0, 5))), null);
  for (const nothing of [null, undefined, [], [null, {}, { elevationM: NaN, depthM: 1 }]]) {
    assert.equal(snowLineOf(nothing), null);
  }
});

await check('a green valley under white mountains: the look carries the line and leaves the valley alone', async () => {
  const w = world({ depth: 0 });
  w.cells = INNSBRUCK.map(([h, cm]) => [h, cm / 100]);
  const snow = createSnow(w);
  snow.update(47.26, 11.34);
  await settle();
  const look = snow.update(47.26, 11.34);
  assert.equal(w.urls.length, 1, 'the line costs no second request');
  assert.equal(look.cover, 0, 'the valley floor is bare');
  assert.equal(look.brightness, 1);
  assert.ok(look.lineM > 1100 && look.lineM < 1250, `line ${look.lineM}`);
  assert.equal(look.line, 1, 'no fade on the first answer');
  assert.equal(snow.state.cells, 17);
});

await check('a line found, moved or lost in flight never does so in one frame', async () => {
  const w = world({ depth: 0 });
  const snow = createSnow(w);
  snow.update(48.2, 11.6);
  await settle();
  assert.equal(snow.update(48.2, 11.6), NO_SNOW, 'no mountains, no line');
  // Twenty-two kilometres on, the Alps are in the answer.
  w.cells = SION.map(([h, cm]) => [h, cm / 100]);
  await fly(snow, w, 48.0, 11.6, 0.1);
  const soon = await fly(snow, w, 48.0, 11.6, 1);
  assert.ok(soon.line > 0.05 && soon.line < 0.5, `a second in: ${soon.line}`);
  assert.equal(soon.lineM, 1320.5);
  assert.equal((await fly(snow, w, 48.0, 11.6, 10)).line, 1);
  // The next answer puts it elsewhere: it walks there.
  w.cells = INNSBRUCK.map(([h, cm]) => [h, cm / 100]);
  await fly(snow, w, 47.8, 11.6, 0.1);
  const moving = await fly(snow, w, 47.8, 11.6, 1);
  assert.ok(moving.lineM < 1320.5 && moving.lineM > 1135, `walking: ${moving.lineM}`);
  assert.equal((await fly(snow, w, 47.8, 11.6, 10)).lineM, 1135);
  // And out over the plain again it fades, rather than vanishing.
  w.cells = null;
  await fly(snow, w, 47.6, 11.6, 0.1);
  const going = await fly(snow, w, 47.6, 11.6, 1);
  assert.ok(going.line < 1 && going.line > 0.5, `fading: ${going.line}`);
  assert.equal(await fly(snow, w, 47.6, 11.6, 10), NO_SNOW);
  assert.equal(snow.state.lineM, null);
});

await check('?snowline=1200 is a line whatever the model says, and still asks for the depth', async () => {
  const w = world({ depth: 0 });
  const snow = createSnow({ ...w, lineM: 1200 });
  const before = snow.update(-13.54, -71.94);
  assert.equal(before.lineM, 1200, 'there before any answer');
  assert.equal(before.line, 1);
  await settle();
  assert.equal(w.urls.length, 1);
  assert.equal((await fly(snow, w, -13.54, -71.94, 5)).lineM, 1200);
  const both = createSnow({ ...world(), depthM: 0.2, lineM: 1200 });
  assert.equal(both.update(0, 0).cover, 1);
  assert.equal(both.update(0, 0).lineM, 1200);
  assert.equal(both.state.asked, 0);
  assert.equal(createSnow({ ...world(), lineM: 1200, enabled: false }).update(0, 0), NO_SNOW);
});

await check('?snow=20 asks nobody, ?snow=0 is bare whatever the model says', async () => {
  const w = world({ depth: 0 });
  const forced = createSnow({ ...w, depthM: 0.2 });
  assert.equal((await fly(forced, w, -1.3, 36.9, 5)).cover, 1);
  assert.equal(w.urls.length, 0);
  assert.equal(forced.state.source, 'forced');
  const off = createSnow({ ...world({ depth: 0.5 }), enabled: false });
  assert.equal(off.update(60, 25), NO_SNOW);
  await settle();
  assert.equal(off.update(60, 25), NO_SNOW);
  assert.equal(off.state.asked, 0);
});

if (process.argv.includes('--live')) {
  // Nine fields, one request each, a second apart. Nothing is asserted about
  // the depth: it is the weather.
  const fields = [
    ['CYQR Regina', 50.432, -104.666], ['LSZS Samedan', 46.534, 9.884], ['UAFM Bishkek', 43.061, 74.478],
    ['EHAM Schiphol', 52.308, 4.764], ['HKJK Nairobi', -1.319, 36.928], ['NZQN Queenstown', -45.021, 168.739],
    ['LOWI Innsbruck', 47.26, 11.344], ['LFLB Chambéry', 45.638, 5.88], ['LSGS Sion', 46.219, 7.327],
  ];
  for (const [name, lat, lon] of fields) {
    try {
      const { depthM, lineM, cells } = await askSnowAround(lat, lon);
      const line = lineM === null ? 'no line' : `line ${Math.round(lineM)} m`;
      console.log(`      ${name.padEnd(16)} ${(depthM * 100).toFixed(0).padStart(4)} cm  cover ${coverOf(depthM).toFixed(2)}  ${line}`);
      console.log(`        ${cells.sort((a, b) => a.elevationM - b.elevationM).map((c) => `${Math.round(c.elevationM)}:${Math.round(c.depthM * 100)}`).join(' ')}`);
    } catch (error) {
      console.log(`      ${name.padEnd(16)} ${error.message}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
}

if (failures) {
  console.log(`\n${failures} failed`);
  process.exit(1);
}
console.log('\nsnow: all good');
