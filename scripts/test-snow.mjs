#!/usr/bin/env node
// Snow on the ground: the arithmetic, without a browser.
//
//   npm run test:snow           # a second, no network
//   npm run test:snow -- --live # and ask the model about six real fields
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
//   - `?snow=20`, which must not ask anybody anything.
import assert from 'node:assert/strict';
import {
  ASK_AGAIN_M, ASK_AGAIN_MS, COVERED_M, DUSTING_M, NO_SNOW, RETRY_MS, SNOW_API,
  askSnow, coverOf, createSnow, snowLook,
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
      return { ok: true, json: async () => ({ current: { snow_depth: w.depth } }) };
    },
  };
  return w;
}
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
  assert.match(w.urls[0], /latitude=50\.43&longitude=-104\.67&current=snow_depth$/);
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
  for (const body of [{}, { current: {} }, { current: { snow_depth: null } }, { current: { snow_depth: 'x' } }, null]) {
    assert.equal(await askSnow(0, 0, async () => ({ ok: true, json: async () => body })), 0);
  }
  await assert.rejects(askSnow(0, 0, async () => ({ ok: false, status: 429 })), /429/);
  assert.equal(await askSnow(0, 0, async () => ({ ok: true, json: async () => ({ current: { snow_depth: 0.31 } }) })), 0.31);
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
  // Six fields, one request each, a second apart. Nothing is asserted about
  // the depth: it is the weather.
  const fields = [
    ['CYQR Regina', 50.432, -104.666], ['LSZS Samedan', 46.534, 9.884], ['UAFM Bishkek', 43.061, 74.478],
    ['EHAM Schiphol', 52.308, 4.764], ['HKJK Nairobi', -1.319, 36.928], ['NZQN Queenstown', -45.021, 168.739],
  ];
  for (const [name, lat, lon] of fields) {
    try {
      const depth = await askSnow(lat, lon);
      console.log(`      ${name.padEnd(16)} ${(depth * 100).toFixed(0).padStart(4)} cm  cover ${coverOf(depth).toFixed(2)}`);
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
