// Weather you can see: visibility, cloud, and the gloom under a deck.
//
// The observation has carried all of this since the weather went in — cloud
// layers with their bases, visibility in metres, a flight category — and all
// of it was text in a panel. The sky was the same blue at Schiphol in 2,000 m
// of mist as it was over the Alps on a clear morning, which makes the
// instrument approach a formality and the approach lighting next door
// pointless. So:
//
// - **Visibility** is a post-processing pass over the whole frame, keyed on
//   the depth buffer. Not `scene.fog`, which only touches the globe: an
//   aeroplane, a cloud and a runway light are all in the fog too, and fog
//   that stops at the terrain looks like a bug rather than like weather.
//   The curve is Koschmieder's — contrast falls to 5% at the reported
//   visibility, which is the definition of the number.
// - **Cloud** is Cesium's own `CloudCollection`, which draws procedural
//   cumulus billboards, with a flat deck under a broken or overcast layer
//   because at eight oktas what you see from below is a ceiling and not a
//   collection of individual clouds. Cesium has exactly one cloud type —
//   `Object.keys(CloudType)` is `['CUMULUS']` — so everything that is not a
//   cumulus is drawn here instead, by etage: see `BANDS`.
// - **Gloom**, because underneath an overcast the ground is darker, and
//   that is half of what an overcast *looks* like. It is one multiply in the
//   same shader.
//
// Flying into a layer whites the world out, which is the one thing about
// cloud that matters to a pilot: inside it the visibility is a few tens of
// metres and every instrument you have just became the only thing you have.
import { createSea } from './water.js';
import { airSupported, createAir, sunlight } from './air.js';
import { createVolume } from './volcloud.js';
import { darkness, starsOut } from './sun.js';
import {
  Cartesian2,
  JulianDate,
  Cartesian3,
  Cartesian4,
  Matrix3,
  Matrix4,
  Simon1994PlanetaryPositions,
  Transforms,
  CloudCollection,
  Color,
  Material,
  Rectangle,
  RectangleGeometry,
  GeometryInstance,
  MaterialAppearance,
  Primitive,
} from 'cesium';

import { applyCesiumFixes } from './cesiumfix.js';
import { tintMoved, tintOf } from './airtint.js';

const M = 111320;
const FT = 0.3048;

// Why the fog is Cesium's own and not a shader of ours.
//
// The first version of this was a post-processing pass: read the depth
// buffer, work out how far away every pixel is, and mix it towards the fog
// colour by Koschmieder's law. That is the right way to do it and it cannot
// be done here. Measured, with ?fogdebug on a build that rendered the depth
// straight to the screen: this scene runs a near plane at 0.1 m and a far
// plane at ten million kilometres, so a conventional window depth for ground
// three kilometres away is 0.99997 — the depth texture reads a flat 1.0
// across the whole image, and there is nothing left in a 32-bit float to
// reconstruct a distance from. Cesium draws with a logarithmic depth buffer
// for exactly that reason, and `czm_readDepth` hands a post-process stage
// the value already converted back to that unusable conventional depth.
//
// So the fog is `scene.fog`, which runs inside the globe's own shader where
// the distance is still in hand. What that costs is that the fog is on the
// terrain and not on the aeroplane, the clouds or the runway lights. What it
// buys is distance in metres, even far from the camera.
//
// At the reported visibility we want 5% contrast. GlobeFS in Cesium
// 1.145 calls the four-argument czm_fog: transmission is
// exp(-v*(1+v)*x*(1+x)), x = density * distance. Keep x = sqrt(3)
// for tile culling and choose v so the shader also reaches exp(-3).
const FOG_VISUAL = 0.44;
const FOG_K = 1.7320508;
/** The native sky stays in charge until Cesium can execute the replacement. */
export const airCanOwnSky = (air) => Boolean(air?.enabled && air.ready);
// With `air` painting the haze, the least visibility the globe is told about.
// Cesium stops drawing tiles at about three and a half times this.
const GROUND_KEPT_M = 3000;

// What this file calls a layer, from what a METAR calls one. Thickness is not
// reported anywhere — a METAR gives bases and nothing else — so it is assumed,
// and said out loud here rather than hidden in the drawing code.
const THICKNESS = { FEW: 250, SCT: 300, BKN: 500, OVC: 600 };
const DENSITY = { FEW: 0.10, SCT: 0.28, BKN: 0.55, OVC: 0.80 };
// How much darker the underside of a deck is than its top.
//
// A cloud is white because the sun is on it, and the sun is on the *top*.
// Six hundred metres of stratus later there is less of it, which is why a
// stratus base is a flat grey and the same deck from FL300 is a snowfield.
// This file drew both at 0.94 white — not too bright or too dark, but the
// same number for two different things.
//
// A quarter, at the worst a layer can be, and the ceiling of an overcast
// stays well clear of the ground it shades. That bound is the one worth
// holding on to: by day a cloud base is always brighter than the field
// under it, because the field is lit *through* that base and gives back a
// fraction of what it gets. A first attempt used a half, which put the
// ceiling at 92 of 255 against a ground of 100 — and a mast or a ridge then
// reads pale against the cloud instead of black, which is the silhouette
// the wrong way round. Found by review.
//
// What this is not: the answer to "the sky looks artificial". Most of that
// is in TODO.md — a deck is one flat rectangle with no shape to it, and the
// ground still carries the sunlight of the day it was photographed. This is
// one number that was doing the work of two.
export const UNDERSIDE_DARKEN = 0.25;

const clamp01 = (v) => Math.min(1, Math.max(0, v));

/** What is left of the daylight after dark, for anything the sun lights. */
export function nightLight(night) {
  return 1 - 0.86 * clamp01(night);
}

/**
 * How bright one cloud sheet is. Pure, so it can be checked without a browser.
 *
 * `shading` is what stands between this sheet and the sun, plus — only when
 * you are underneath it — the sheet's own thickness. So a deck you are
 * flying over is as white as it was made, a cirrus veil is barely touched
 * because ice is transparent, and a low deck seen from a field is grey.
 */
export function sheetLight(night, shading, darken = UNDERSIDE_DARKEN) {
  return nightLight(night) * (1 - darken * clamp01(shading));
}

/** How much light a layer stops: its cover, weighted by what its etage is. */
export function opacityOf(layer, density = DENSITY, bands = BANDS) {
  return (density[layer.cover] ?? 0) * (bands[layer.band]?.gloom ?? 1);
}

/**
 * How much cloud is above a layer, and so between it and the sun.
 *
 * A property of the sky and not of where the aeroplane is: a cirrus deck
 * takes the edge off the sunlight falling on the stratus below it however
 * low you are. Only layers *above* count, which is the whole point — one
 * number for the whole sky dimmed a cirrus veil by the cumulus beneath it.
 * Found by review, and checked in scripts/sky-check.mjs rather than left to
 * read correctly.
 */
export function aboveOf(layers, layer, density = DENSITY, bands = BANDS) {
  return layers
    .filter((other) => other !== layer && other.height > layer.height)
    .reduce((sum, other) => sum + opacityOf(other, density, bands), 0);
}

/**
 * How much of a layer stands between a point and the sun.
 *
 * `own` is the layer's own opacity, `below` how far under it you are: 1 at
 * its base and 0 at the sheet itself, so crossing it is a ramp and not a
 * step. The step is why this is a function: a cirrus deck has no white-out
 * to hide it behind, and at FL290 the sheet is still eight hundred metres
 * above you when `alt` passes the base. `sheetM` is where the rectangle is
 * actually drawn — a third of the way up the layer — and not the layer's
 * nominal top, or the deck would still count as being over you for the
 * whole climb after you had broken out through it. Both found by review.
 *
 * An altitude that is not a number means the deck is overhead, which is
 * what every other reader of a missing altitude in this file assumes. The
 * alternative is a NaN that reaches `Color` and paints the ceiling black.
 */
export function shadingOf(above, own, alt, baseM, sheetM) {
  if (!Number.isFinite(alt)) return clamp01(above + own);
  const span = Math.max(1, sheetM - baseM);
  const below = clamp01((sheetM - alt) / span);
  return clamp01(above + own * below);
}
// How many billboards a layer gets at full density, over the band's circle.
const CLOUDS = 150;
// Past this the deck is drawn as a sheet instead of as individual clouds.
const SHEET_FROM = 0.5;
// How far the aeroplane may move before the clouds are laid out again.
//
// Two distances, because the two halves cost different amounts. A sheet is a
// rectangle up to 600 km across and rebuilding one is real work, so it is
// left alone until the aeroplane has gone six kilometres. The billboards are
// cheap, and they have to be relaid much more often than that: when there is
// a volume (see volcloud.js) they are left out of the space it occupies, and
// that space follows the aeroplane.
const RELAY_M = 6000;
const PUFF_RELAY_M = 800;

// The three etages, because how high a cloud is is most of what it is.
//
// This is the whole answer to "the sky is always the same cumulus". A cover
// figure arrives with a height, and the height says which of three quite
// different things is up there:
//
// - **Low**, below 6,500 ft: cumulus and stratus. Lumps whose shape you can
//   see, a sheet once the layer is broken or overcast, and the white-out when
//   you fly into one. This is what the file did for everything.
// - **Middle**, to 20,000 ft: altocumulus and altostratus. The same water,
//   but the elements are far wider than they are tall, and from below a
//   mackerel sky reads as a pattern and not as a crowd of lumps. Wide flat
//   billboards, a thinner sheet, and a dappled texture on it.
// - **High**: cirrus. Ice, and the one etage that does not white you out — it
//   is thin enough to see the sun through, which is why it makes haloes
//   rather than darkness. One large streaked sheet and no billboards at all,
//   because a cumulus billboard at 29,000 ft is a lump of cotton wool in a
//   place where the sky has brush strokes.
//
// `spread` and `deckKm` grow with height for the dull reason that you see
// further at altitude: at FL300 the horizon is nearly 400 km away, so a 90 km
// sheet would be a visible lid. The high sheet is 600 km across, which is
// most of the way there and as much geometry as is worth building.
const BANDS = {
  low: {
    to: 6500, spread: 24000, deckKm: 90, alpha: 0.95, gloom: 1, thick: 1,
    puffs: 1, scale: [1800, 900], max: [900, 420, 900], texture: 'stratus',
    whiteout: true,
  },
  mid: {
    to: 20000, spread: 60000, deckKm: 220, alpha: 0.72, gloom: 0.6, thick: 1.4,
    puffs: 0.5, scale: [3400, 800], max: [1700, 190, 1700], texture: 'altocumulus',
    whiteout: true,
  },
  high: {
    to: Infinity, spread: 90000, deckKm: 600, alpha: 0.5, gloom: 0.18, thick: 4,
    puffs: 0, scale: [4000, 700], max: [2000, 120, 2000], texture: 'cirrus',
    whiteout: false,
  },
};

/**
 * What to call a layer on the glass.
 *
 * Not "cumulus" and not "stratus": a METAR reports a base and a cover and
 * never which of the two it is (only TCU and CB are named, because those two
 * are a warning rather than a description). So the glass says which etage it
 * is in, which is the part that is known.
 */
const NAMES = { low: '', mid: 'mid-level', high: 'cirrus' };
export const cloudName = (layer) =>
  NAMES[BANDS[layer.band] ? layer.band : bandOf(layer.baseFt)] ?? '';

/**
 * Which etage a base belongs to, from its height above the field.
 *
 * Above the field, not above the sea, because that is how both the WMO's
 * etages and a METAR's cloud groups are measured: cloud 2,000 ft over a
 * 6,000 ft plateau is low cloud, with the lumps and the white-out of low
 * cloud, and calling it altocumulus because of the altimeter would draw the
 * wrong thing. A model report does not come through here at all — it carries
 * its own band, because the band is what was asked for.
 */
const bandOf = (aglFt) => (aglFt < BANDS.low.to ? 'low' : aglFt < BANDS.mid.to ? 'mid' : 'high');

// Cirrus and a mackerel sky, drawn here rather than shipped as a picture.
//
// Two reasons, and the second is the real one. A photograph of cirrus is
// somebody's copyright and this repository is MIT; but more to the point a
// sheet 600 km across has to tile, and a photograph does not tile. So the
// textures use value noise — a hash on a lattice, smoothstepped, four to six
// octaves, with the lattice wrapped so that the edges meet exactly.
//
// Cirrus is
// noise stretched eight to one, because ice at 30,000 ft is drawn out into
// fibres by a wind that is always stronger up there, and it is thresholded
// high so that most of the sheet is empty sky. Altocumulus is barely
// stretched and thresholded low, which leaves rounded cells with lanes
// between them — which is what a mackerel sky is named after.
const TEX = 512;
const textures = new Map();

const smoothstep = (t) => t * t * (3 - 2 * t);

/** A wrapping lattice of random values, `gx` by `gy`. */
function lattice(gx, gy, seed) {
  const out = new Float32Array(gx * gy);
  let state = (seed * 2654435761) >>> 0;
  for (let i = 0; i < out.length; i += 1) {
    state = (state * 1664525 + 1013904223) >>> 0;
    out[i] = state / 4294967296;
  }
  return out;
}

/** Value noise at `u`,`v` in [0,1), periodic in both. */
function noise(grid, gx, gy, u, v) {
  const x = u * gx;
  const y = v * gy;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = smoothstep(x - x0);
  const fy = smoothstep(y - y0);
  const ax = ((x0 % gx) + gx) % gx;
  const ay = ((y0 % gy) + gy) % gy;
  const bx = (ax + 1) % gx;
  const by = (ay + 1) % gy;
  const v00 = grid[ay * gx + ax];
  const v10 = grid[ay * gx + bx];
  const v01 = grid[by * gx + ax];
  const v11 = grid[by * gx + bx];
  return (v00 * (1 - fx) + v10 * fx) * (1 - fy) + (v01 * (1 - fx) + v11 * fx) * fy;
}

/**
 * A tiling cloud sheet with opacity and illumination in separate channels.
 *
 * The alpha channel carries the cloud density, which lets
 * one texture serve every opacity: the sheet's own `color` uniform multiplies
 * it, so FEW and OVC share a texture and differ in one number.
 */
function cloudTexture(kind) {
  const cached = textures.get(kind);
  if (cached) return cached;
  const canvas = document.createElement('canvas');
  canvas.width = TEX;
  canvas.height = TEX;
  const context = canvas.getContext('2d');
  const image = context.createImageData(TEX, TEX);
  const cirrus = kind === 'cirrus';
  const low = kind === 'stratus';
  const warp = lattice(6, 6, 1729);
  // Features this many times longer across the sheet than along it.
  const stretch = cirrus ? 8 : low ? 2 : 3.5;
  // How much of the sheet is sky rather than cloud.
  const floor = cirrus ? 0.5 : 0.36;
  const octaves = [];
  for (let o = 0; o < (cirrus ? 4 : 6); o += 1) {
    const gy = 4 * 2 ** o;
    const gx = Math.max(2, Math.round(gy / stretch));
    octaves.push({ gx, gy, amp: (cirrus ? 0.5 : low ? 0.86 : 0.68) ** o, grid: lattice(gx, gy, 0x51c + o * 7919) });
  }
  const total = octaves.reduce((sum, o) => sum + o.amp, 0);
  for (let y = 0; y < TEX; y += 1) {
    for (let x = 0; x < TEX; x += 1) {
      const u = x / TEX;
      const v = y / TEX;
      // Periodic displacement bends the rows without introducing tile seams.
      const bend = cirrus ? 0 : (noise(warp, 6, 6, u, v) - 0.5) * 0.18;
      let n = 0;
      for (const o of octaves) n += noise(o.grid, o.gx, o.gy, u + bend * 0.6, v + bend) * o.amp;
      n /= total;
      let a = clamp((n - floor) / (1 - floor), 0, 1);
      // Cirrus has hard-edged fibres and soft ends; altocumulus has soft
      // cells. One exponent each.
      a = cirrus ? a ** 1.5 : a ** 0.8;
      const i = (y * TEX + x) * 4;
      if (low) {
        // Vary the reflected light more than the transmission. A closed
        // stratus base should stay opaque even in the darkest folds.
        const grey = Math.round(clamp(229 + (n - 0.5) * 295, 148, 250));
        image.data[i] = grey - 4;
        image.data[i + 1] = grey;
        image.data[i + 2] = grey + 5;
        image.data[i + 3] = Math.round(242 + 13 * n);
        continue;
      }
      // Ice is slightly bluer than water cloud, and a shade of that is worth
      // having even when the sheet is mostly white.
      image.data[i] = cirrus ? 247 : 250;
      image.data[i + 1] = cirrus ? 250 : 251;
      image.data[i + 2] = 255;
      image.data[i + 3] = Math.round(a * 255);
    }
  }
  context.putImageData(image, 0, 0);
  textures.set(kind, canvas);
  return canvas;
}

const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, value));

// What a clear day comes to. The same forty kilometres weather.js turns
// "6 miles or more" into, for the same reason: it is a floor the observer
// stopped counting at, not a measurement.
const CLEAR_M = 40000;

/** A repeatable scatter, so the clouds do not jump about when they are relaid. */
function scatter(seed, count, spread, grouped) {
  const out = [];
  let state = seed >>> 0;
  const next = () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
  for (let i = 0; i < count; i += 1) {
    // Square root of a uniform gives an even density over the disc rather
    // than a crowd in the middle.
    const r = Math.sqrt(next()) * spread;
    const a = next() * Math.PI * 2;
    // Altocumulus travels in loose banks. Reuse an anchor for two
    // neighbours, stretching the cluster along the sheet's long axis.
    const anchor = grouped && i % 3 ? out[i - i % 3] : null;
    out.push({
      x: anchor ? anchor.x + Math.cos(a) * r * 0.09 : Math.cos(a) * r,
      y: anchor ? anchor.y + Math.sin(a) * r * 0.035 : Math.sin(a) * r,
      up: (next() - 0.5) * 120,
      size: 0.6 + next() * 0.9,
      slice: 0.3 + next() * 0.4,
    });
  }
  return out;
}

// One ground program per kind of tile, whatever the light.
//
// Cesium writes the ground's shader per tile from what the tile's pictures
// ask for, and "brightness is not exactly 1" is one of those questions, with
// saturation and gamma beside it. A picture at exactly 1 gets a program
// without the multiplication; at 0.99 it gets another, and a program is
// compiled and linked on the main thread the first time it is drawn. This
// file sets all three: the brightness is 1 by clear day and less under a deck
// or after sunset, the saturation and gamma are the colour of the daylight
// and 1 at night. So every program the ground had was thrown away and made
// again the first time the weather was read (a few seconds into every
// flight), again when a cloud first came overhead, and again at dusk: a
// burst of them at once, each a stopped frame.
//
// The answer is to never say "exactly 1". A millionth under it is the same
// colour on any screen and the same question answered the same way all day,
// so the programs made behind the loading screen are the ones the flight
// keeps. `steadyGround` says it for every picture before the first frame and
// for each that is added later; `applied` is for whoever writes the three
// afterwards, which is `createSky` below.
const ALMOST_ONE = 1 - 2 ** -20;
/** A brightness, saturation or gamma as it may be written to a layer. */
export const applied = (value) => (value === 1 ? ALMOST_ONE : value);
const steadied = new WeakSet();
/** Before the first frame: no layer, now or later, starts at exactly 1. */
export function steadyGround(imageryLayers) {
  if (steadied.has(imageryLayers)) return;
  steadied.add(imageryLayers);
  const steady = (layer) => {
    layer.brightness = applied(layer.brightness);
    layer.saturation = applied(layer.saturation);
    layer.gamma = applied(layer.gamma);
  };
  for (let i = 0; i < imageryLayers.length; i += 1) steady(imageryLayers.get(i));
  imageryLayers.layerAdded.addEventListener(steady);
}

// The same again for the three other questions that are asked of every piece
// of ground at once, and were answered differently in the first seconds of a
// flight than for the rest of it. Each change of answer is every ground
// program compiled and linked once more, on the main thread, while the
// visitor is looking at the runway for the first time.
//
// Cesium's own haze on the ground (`showGroundAtmosphere`). It was on until
// `air` had compiled and took the sky over, a second or so into the flight,
// and then off. It is off from the start now, with or without `air`,
// because below 3,600 km it draws nothing: on ground near enough to have no
// fog it is mixed in by a factor that is zero until the camera is that far
// out (`lightingFadeOutDistance`, a quarter of the way round the planet),
// and on ground with fog the shader takes the fog and never reaches it.
// `test:groundprograms` holds Cesium to both.
//
// Whether the haze has a colour of its own (`COLOR_CORRECT`): no while the
// three shifts are zero, which they are until the first weather is read, and
// yes from then on by day and by night. `shifted` keeps the brightness a
// millionth off zero, which is no colour at all and the same answer always.
//
// And what the ground is made of. The sea (water.js) is a material on the
// whole globe, and it was laid when the sky was made, seconds after the
// first tiles had been drawn behind the loading screen. `laySea` lays it
// before them; `createSky` picks the same one up.
const NEVER_ZERO = 1e-6;
/** One of the globe's three atmosphere shifts as it may be written. */
export const shifted = (value) => (Math.abs(value) < NEVER_ZERO ? NEVER_ZERO : value);
/** Before the first frame: the ground's haze asks its shader the same thing all flight. */
export function steadyHaze(globe) {
  globe.showGroundAtmosphere = false;
  globe.atmosphereBrightnessShift = shifted(globe.atmosphereBrightnessShift);
}
const seas = new WeakMap();
/**
 * The sea of this viewer, on the globe from the first call on unless the
 * globe had a material of its own. `original` is what was there before.
 */
export function laySea(viewer) {
  let laid = seas.get(viewer);
  if (!laid) {
    laid = { sea: createSea(viewer), original: viewer.scene.globe.material };
    seas.set(viewer, laid);
  }
  if (!laid.original) viewer.scene.globe.material = laid.sea.material;
  return laid;
}

// The stars, and when to fetch them.
//
// Cesium puts a star map behind every scene: six JPEGs of 1024 pixels square,
// 0.87 MB together, asked for on the first frame and kept as 25 MB of
// texture. The default flight is a morning, so every visitor downloaded a
// night sky next to the first terrain tiles and never saw a star of it.
//
// Held back, the sky box is not hidden but given six black pixels instead.
// `update` below hides it by day anyway, but only from its first call, and
// the viewer draws frames before that — the first of which asks for the
// star map. With `?sky=0` that call never comes, and the sky box keeps
// Cesium's default of shown; black pixels there are what the star map is
// between its stars, until `toggle(false)` gives the real one back.
//
// Once out they stay out: a flight that starts at night and lands after
// sunrise keeps what it has, as it always did.
const heldStars = new WeakMap();
const FACES = ['positiveX', 'negativeX', 'positiveY', 'negativeY', 'positiveZ', 'negativeZ'];

/** Before the first frame: no star map until `releaseStars`. */
export function holdStars(scene) {
  const box = scene.skyBox;
  if (!box || heldStars.has(box)) return;
  heldStars.set(box, box.sources);
  box.sources = Object.fromEntries(FACES.map((face) => [
    face, { width: 1, height: 1, arrayBufferView: new Uint8Array([0, 0, 0, 255]) },
  ]));
}

/** Whether the star map is still waiting to be asked for. */
export const starsHeld = (scene) => Boolean(scene.skyBox && heldStars.has(scene.skyBox));

/** Puts the star map back, which is what makes Cesium fetch it. */
export function releaseStars(scene) {
  const box = scene.skyBox;
  const stars = box && heldStars.get(box);
  if (!stars) return;
  heldStars.delete(box);
  box.sources = stars;
}

export function createSky(viewer) {
  const scene = viewer.scene;
  // Already there where the page laid it before the first frame.
  const { sea, original: originalMaterial } = laySea(viewer);
  const water = sea.material;
  steadyHaze(scene.globe);
  // Before the first cloud exists, because the thing being fixed is the
  // class and not the collection. See cesiumfix.js: without this there is no
  // weather on an iPhone, there is a black screen.
  applyCesiumFixes();
  const clouds = scene.primitives.add(new CloudCollection({ noiseDetail: 16 }));
  // What the scene looked like before the weather touched it, so that
  // switching the sky off puts back exactly that and not an approximation
  // of it.
  const clear = {
    density: scene.fog.density,
    heightScalar: scene.fog.heightScalar,
    heightFalloff: scene.fog.heightFalloff,
    visualDensityScalar: scene.fog.visualDensityScalar,
    minimumBrightness: scene.fog.minimumBrightness,
    saturation: scene.skyAtmosphere.saturationShift,
    brightness: scene.skyAtmosphere.brightnessShift,
    globeSaturation: scene.globe.atmosphereSaturationShift,
    globeBrightness: scene.globe.atmosphereBrightnessShift,
  };
  // The last value handed out, for what is drawn on the ground rather than
  // photographed: pavement.light() and the surveyed fields take the same.
  let gloom = 1;
  // Night is made by turning the daylight photography down, because the
  // photography has the sun of its own morning baked into it and cannot be
  // relit. A layer that is already a photograph *of* the night — nightglow's
  // city lights — must be left alone, or the one thing that is supposed to
  // glow is dimmed along with everything that is supposed to go dark. Such a
  // layer marks itself `unlit`.
  //
  // Snow is the other thing a photograph cannot have had done to it: every
  // one of them is a summer. snow.js works out what lying snow does to a
  // photograph, as multipliers on the three controls set here, and they are
  // folded in at the one place each control is written. A layer that is
  // drawn rather than photographed (the roads painted on the ground) marks
  // itself `drawn` and stays the colour it was painted: a ploughed road.
  let snow = { cover: 0, brightness: 1, gamma: 1, saturation: 1 };
  const snowOn = (layer) => (layer.drawn ? 1 : snow.brightness);
  const setGloom = (value) => {
    gloom = value;
    for (let i = 0; i < viewer.imageryLayers.length; i += 1) {
      const layer = viewer.imageryLayers.get(i);
      if (!layer.unlit) layer.brightness = applied(value * snowOn(layer));
    }
    // Ground whose photograph has not arrived. Cesium's own is navy blue, which
    // at night is the brightest thing in the picture and by day a blue shard.
    // Under snow it is the grey-white the photograph will be when it comes.
    const g = clamp(value, 0.08, 1);
    const w = snow.cover;
    scene.globe.baseColor = new Color(
      (0.24 + 0.58 * w) * g, (0.26 + 0.57 * w) * g, (0.21 + 0.64 * w) * g, 1,
    );
  };

  /**
   * The colour of the light, which is a different question from how much of
   * it there is.
   *
   * See airtint.js for why this is saturation and gamma and the colour of
   * the atmosphere, and never a hue rotation on the ground.
   */
  let tint = null;
  let tinting = true;
  // Saturation and gamma of one layer: the light's colour, times the snow.
  const colourLayer = (layer) => {
    if (layer.unlit) return;
    const lying = layer.drawn ? null : snow;
    layer.saturation = applied((tint?.saturation ?? 1) * (lying?.saturation ?? 1));
    layer.gamma = applied((tint?.gamma ?? 1) * (lying?.gamma ?? 1));
  };
  const colourLayers = () => {
    for (let i = 0; i < viewer.imageryLayers.length; i += 1) colourLayer(viewer.imageryLayers.get(i));
  };
  const setTint = (want) => {
    if (!tinting || !tintMoved(want, tint)) return;
    tint = want;
    colourLayers();
    scene.skyAtmosphere.hueShift = want.skyHue;
    scene.globe.atmosphereHueShift = want.skyHue;
  };
  // A national photograph is added when its service answers, which can be
  // well after the snow was laid. Brightness is written every frame and
  // reaches it by itself; saturation and gamma are written only when they
  // change, and a layer with snow's brightness and summer's colour is a
  // country in overexposed green.
  // With the sky switched off nothing writes brightness every frame, so it
  // is given here as well.
  const onLayerAdded = (layer) => {
    if (snow.cover <= 0) return;
    colourLayer(layer);
    if (!layer.unlit) layer.brightness = applied(gloom * snowOn(layer));
  };
  viewer.imageryLayers.layerAdded.addEventListener(onLayerAdded);

  const sunAt = new Cartesian3(0, 0, 1);
  const sunFixed = new Cartesian3();
  const localFrame = new Matrix4();
  const column = new Cartesian4();
  /** The sun as east, north and up from where the camera is. */
  const sunLocal = () => {
    const now = viewer.clock.currentTime;
    Simon1994PlanetaryPositions.computeSunPositionInEarthInertialFrame(now, sunFixed);
    Matrix3.multiplyByVector(Transforms.computeTemeToPseudoFixedMatrix(now), sunFixed, sunFixed);
    Cartesian3.normalize(sunFixed, sunFixed);
    Transforms.eastNorthUpToFixedFrame(viewer.camera.positionWC, undefined, localFrame);
    ['x', 'y', 'z'].forEach((axis, i) => {
      sunAt[axis] = Cartesian3.dot(Matrix4.getColumn(localFrame, i, column), sunFixed);
    });
  };
  const volume = createVolume(viewer);
  // The one that does all of it in a single pass, where the browser can. The
  // sheets, the billboards and the box stay for the ones that cannot, and
  // for `?air=0`.
  const air = airSupported(scene) && new URLSearchParams(location.search).get('air') !== '0'
    ? createAir(viewer) : null;
  let owned = false;
  /** Hands the sky, the haze and the sun's disc to `air`, or takes them back. */
  const hand = (over) => {
    if (over === owned) return;
    owned = over;
    scene.skyAtmosphere.show = !over;
    // Not the haze on the ground: that is off either way, see `steadyHaze`.
    if (scene.sun) scene.sun.show = !over;
    if (over) {
      clouds.removeAll();
      dropDecks();
      volume.toggle(false);
    } else {
      volume.toggle(enabled);
      shape = '';
      puffShape = '';
    }
  };
  let decks = [];
  // Every deck material now on the scene, with the colour it was made with.
  let sheets = [];
  // What the clouds were last dimmed to, so the pass is not run every frame.
  let cloudLit = -1;
  // And the same for the sheets, which follow the aeroplane as well: the
  // height it was last done at, in metres.
  let sheetLit = -1;
  let sheetAt = -1e9;
  let laidAt = null;
  let puffsAt = null;
  let shape = '';
  let puffShape = '';
  let puffHole = '';
  let enabled = true;
  let state = { visibility: 60000, ceilingFt: null, inCloud: false, layers: 0 };

  const dropDecks = () => {
    for (const deck of decks) scene.primitives.remove(deck);
    decks = [];
    sheets = [];
    cloudLit = -1;
    sheetLit = -1;
    sheetAt = -1e9;
  };

  /**
   * A flat sheet at `height`, big enough to be a ceiling rather than a lid.
   */
  function sheet(centre, height, alpha, band, shade) {
    const halfLat = (band.deckKm * 1000) / 2 / M;
    const halfLon = halfLat / Math.cos(centre.lat * (Math.PI / 180));
    const geometry = new RectangleGeometry({
      rectangle: Rectangle.fromDegrees(
        centre.lon - halfLon,
        centre.lat - halfLat,
        centre.lon + halfLon,
        centre.lat + halfLat,
      ),
      height,
      vertexFormat: MaterialAppearance.MaterialSupport.TEXTURED.vertexFormat,
    });
    // A 3 km patch brings the fine folds down to roughly 25 metres.
    const tiles = band === BANDS.low ? 32 : band === BANDS.mid ? 5 : 4;
    const material = Material.fromType('Image', {
      image: cloudTexture(band.texture),
      repeat: new Cartesian2(tiles, tiles),
      color: new Color(1, 1, 1, alpha),
    });
    const primitive = new Primitive({
      geometryInstances: new GeometryInstance({ geometry }),
      appearance: new MaterialAppearance({
        material,
        translucent: true,
        // Seen from both sides: from underneath it is the ceiling, from on
        // top it is the floor you are flying over.
        faceForward: false,
        closed: false,
      }),
      asynchronous: false,
    });
    // Kept so that night and the deck's own shadow can turn it down. The
    // colour it was built with goes with it: reading the current one back
    // would read the dimmed one, and the deck would get darker every frame
    // until it was black. `shade` is what stands between this sheet and the
    // sun — the layers above it, and its own thickness once you are under
    // it — and is per sheet rather than per scene, because one number for
    // the whole sky dims a cirrus veil by the cumulus underneath it.
    sheets.push({ material, base: Color.clone(material.uniforms.color), ...shade });
    return scene.primitives.add(primitive);
  }

  /** How thick this file is treating a layer as being, in metres. */
  const thickFor = (layer) => THICKNESS[layer.cover] * (BANDS[layer.band]?.thick ?? 1);

  /**
   * The sheets: the ceiling under a broken layer and the veil of a high one.
   * Called when the layers change or when the aeroplane has moved six
   * kilometres.
   */
  function layDecks(centre, layers) {
    dropDecks();
    laidAt = centre;
    for (const layer of layers) {
      const band = BANDS[layer.band];
      const density = DENSITY[layer.cover] ?? 0.2;
      // Cirrus gets a sheet at any cover, because that is what cirrus is: a
      // veil at two oktas is still a veil, and three billboards at 29,000 ft
      // would be three lumps of cotton wool. Water cloud gets one only once
      // it is broken or overcast.
      if (density >= SHEET_FROM || band.puffs === 0) {
        decks.push(
          sheet(
            centre,
            layer.height + thickFor(layer) * 0.35,
            clamp(density + (band.puffs === 0 ? 0.3 : 0), 0.18, 1) * band.alpha,
            band,
            {
              above: aboveOf(layers, layer),
              own: opacityOf(layer),
              baseM: layer.height,
              // Where the rectangle really is, which is the surface you are
              // above or below: see sheet()'s own `height` argument.
              sheetM: layer.height + thickFor(layer) * 0.35,
            },
          ),
        );
      }
    }
  }

  /**
   * The billboards, with a hole in them where the ray-marched volume is.
   *
   * The hole is the whole reason this is a function of its own. Without it
   * the same cloud is drawn twice in the same place — once as a volume you
   * can fly into and once as a billboard that turns to face you — and the
   * billboard wins, because it is nearer the camera as often as not.
   */
  function layPuffs(centre, layers, hole) {
    clouds.removeAll();
    // A new billboard is born white. The dimming below only runs when the
    // sun has moved, so cloud laid down after dusk would stay white until
    // dawn — which at Las Vegas at two in the morning is a sky full of
    // noon-lit cumulus over a black desert. Asking for the pass again is one
    // assignment; noticing why it was needed cost a photograph.
    cloudLit = -1;
    puffsAt = centre;
    const scale = Math.cos(centre.lat * (Math.PI / 180));
    layers.forEach((layer, index) => {
      const band = BANDS[layer.band];
      const density = DENSITY[layer.cover] ?? 0.2;
      if (band.puffs === 0) return;
      // Metres from the lay centre to the middle of the hole, which is the
      // aeroplane and so is usually nearly zero.
      const holeX = hole && hole.layer === layer ? (hole.lon - centre.lon) * M * scale : null;
      const holeY = hole && hole.layer === layer ? (hole.lat - centre.lat) * M : null;
      // A layer that has a sheet needs only a handful of billboards for
      // texture along its edge; a hundred and fifty of them behind an
      // opaque ceiling is three hundred quads nobody can see.
      const count = Math.round(
        (density >= SHEET_FROM ? 50 : CLOUDS * (density / SHEET_FROM)) * band.puffs,
      );
      for (const spot of scatter(0x9e37 + index * 977, count, band.spread, band === BANDS.mid)) {
        if (holeX !== null && Math.hypot(spot.x - holeX, spot.y - holeY) < hole.radiusM * 1.05) {
          continue;
        }
        clouds.add({
          position: Cartesian3.fromDegrees(
            centre.lon + spot.x / (M * scale),
            centre.lat + spot.y / M,
            layer.height + spot.up,
          ),
          scale: new Cartesian2(band.scale[0] * spot.size, band.scale[1] * spot.size),
          maximumSize: new Cartesian3(
            band.max[0] * spot.size,
            band.max[1] * spot.size,
            band.max[2] * spot.size,
          ),
          slice: spot.slice,
          brightness: 1.0,
        });
      }
    });
  }

  return {
    get enabled() {
      return enabled;
    },
    /** What the sky is doing, for the glass and for the checks in scripts/. */
    get state() {
      return state;
    },

    /**
     * How far the photography is turned down, 1 by clear day: about 0.06 at
     * night, three quarters under an overcast. Anything drawn on the ground
     * in its own colour has to be multiplied by this, or it glows.
     */
    get gloom() {
      return gloom;
    },

    /** The ray-marched box, so `?vol=0` and the console can reach it. */
    volume,

    /** The single pass that draws all of it, or null where it cannot run. */
    air,
    sea,

    /**
     * The colour of the light, which is the one thing in here that is a
     * judgement about how a picture should look rather than a measurement.
     * `?tint=0` gives back the photograph as the aeroplane flew over it.
     */
    tint(on) {
      tinting = on ?? !tinting;
      tint = null;
      if (!tinting) {
        colourLayers();
        scene.skyAtmosphere.hueShift = 0;
        scene.globe.atmosphereHueShift = 0;
      }
      return tinting;
    },

    /**
     * Snow lying on the ground: the look from snow.js (`snowLook`), or
     * nothing for bare ground. Works with the sky switched off as well,
     * because the snow is on the ground and not in the weather.
     */
    snow(look) {
      const next = look ?? { cover: 0, brightness: 1, gamma: 1, saturation: 1 };
      const same = next.cover === snow.cover && next.brightness === snow.brightness;
      // Kept either way: the snow line it may carry is read by update().
      snow = next;
      if (same) return;
      colourLayers();
      setGloom(gloom);
    },

    toggle(on) {
      enabled = on ?? !enabled;
      // The volume follows the sky switch, in both directions: turning the
      // weather back on and getting a scene with no cloud in it would be a
      // switch that only works once.
      if (air) {
        air.toggle(enabled);
        hand(airCanOwnSky(air));
      }
      volume.toggle(enabled && !owned);
      if (!originalMaterial) scene.globe.material = enabled ? water : originalMaterial;
      if (!enabled) {
        clouds.removeAll();
        dropDecks();
        shape = '';
        puffShape = '';
        laidAt = null;
        puffsAt = null;
        scene.fog.density = clear.density;
        scene.fog.heightScalar = clear.heightScalar;
        scene.fog.heightFalloff = clear.heightFalloff;
        scene.fog.visualDensityScalar = clear.visualDensityScalar;
        scene.fog.minimumBrightness = clear.minimumBrightness;
        scene.skyAtmosphere.saturationShift = clear.saturation;
        scene.skyAtmosphere.brightnessShift = clear.brightness;
        scene.globe.atmosphereSaturationShift = clear.globeSaturation;
        scene.globe.atmosphereBrightnessShift = clear.globeBrightness;
        setGloom(1);
        // With the sky switched off nobody here follows the sun any more, so
        // the stars go back to being Cesium's: always there.
        releaseStars(scene);
      }
      return enabled;
    },

    /**
     * @param {object|null} report   the observation, or null for clear air
     * @param {object} aircraft
     * @param {(ft: number) => number} heightOf  feet above the field to metres
     *                                           above the ellipsoid
     * @param {number|null} seaM  sea level above the ellipsoid here
     */
    update(report, aircraft, heightOf, seaM = null) {
      if (!enabled) return;
      const layers = (report?.cloudsFt ?? [])
        .filter((layer) => THICKNESS[layer.cover] && layer.baseFt > 0)
        .slice(0, 3)
        .map((layer) => ({
          cover: layer.cover,
          baseFt: layer.baseFt,
          // What the observation says, or what its height says.
          band: BANDS[layer.band] ? layer.band : bandOf(layer.baseFt),
          height: heightOf(layer.baseFt),
        }));
      // A model report has a cover word and no base, which is honest about
      // what it knows: a cloud cover percentage is not a ceiling. It gets a
      // deck at a plausible height and the panel says where the number came
      // from.
      if (!layers.length && report?.cover && THICKNESS[report.cover]) {
        layers.push({
          cover: report.cover,
          baseFt: 4000,
          band: bandOf(4000),
          height: heightOf(4000),
          guessed: true,
        });
      }

      const here = { lat: aircraft.lat, lon: aircraft.lon };

      // How dark it is, from the sun rather than from a clock.
      //
      // This globe is drawn unlit on purpose — `enableLighting` is off in
      // scene.js — and that is not an oversight to be corrected now that
      // there is night. The imagery is orthophotography, flown in daylight,
      // with the sun of that morning already in it: every shadow, every lit
      // south face. Letting Cesium light it again multiplies two suns
      // together, and the valleys go black at four in the afternoon.
      //
      // So night is done the way the gloom under an overcast is already
      // done: by turning the only lamp in this scene down, which is the
      // imagery itself. What that gives up is the terminator — the line of
      // dusk does not sweep across a two-hundred-kilometre view, the whole
      // view dims together. What it keeps is a daylight that still looks
      // like the photograph it is.
      const sun = darkness(
        JulianDate.toDate(viewer.clock.currentTime),
        aircraft.lat, aircraft.lon, Math.max(0, aircraft.alt ?? 0),
      );
      // The stars, which scene.js held back until they can be seen.
      if (starsOut(sun.elevationDeg)) releaseStars(scene);
      const want = layers
        .map((layer) => `${layer.band}${layer.cover}${Math.round(layer.baseFt)}`)
        .join(',');
      const far = (from) =>
        !from ||
        Math.hypot(
          (from.lat - here.lat) * M,
          (from.lon - here.lon) * M * Math.cos(here.lat * (Math.PI / 180)),
        );
      hand(airCanOwnSky(air));
      if (!owned && (want !== shape || far(laidAt) > RELAY_M)) {
        shape = want;
        layDecks(here, layers);
      }
      // Where the volume is, which decides where the billboards are not.
      const hole = owned ? null : volume.place(aircraft, layers, thickFor);
      const holeKey = hole ? `${hole.lat.toFixed(3)},${hole.lon.toFixed(3)}` : '';
      if (!owned && (want !== puffShape || holeKey !== puffHole || far(puffsAt) > PUFF_RELAY_M)) {
        puffShape = want;
        puffHole = holeKey;
        layPuffs(here, layers, hole);
      }

      // Inside a layer, or under one.
      //
      // Two kinds of inside, because there are two kinds of cloud. Water
      // closes in: sixty metres, and every instrument you have is the only
      // thing you have. Ice does not — a cirrus deck is thin enough to put a
      // halo round the sun, and an aeroplane crossing one goes milky rather
      // than blind. Treating the two the same meant a Concorde in the cruise
      // at FL500 could be white-outed by a cirrus layer it was nowhere near
      // the density of.
      let inCloud = false;
      let veil = false;
      let shade = 0;
      let ceilingFt = null;
      // The top of what precipitation falls out of: the lowest deck, and
      // whatever lies on it with less than a kilometre of clear air between;
      // with no deck, the lowest layer there is. Above it the air is dry: a
      // sheet of cirrus six kilometres higher is not where the snow is from.
      let deckTopM = null;
      let anyTopM = null;
      for (const layer of layers) {
        const band = BANDS[layer.band];
        const top = layer.height + THICKNESS[layer.cover] * band.thick;
        anyTopM ??= top;
        if (deckTopM === null) {
          if ((DENSITY[layer.cover] ?? 0) >= SHEET_FROM) deckTopM = top;
        } else if (layer.height - deckTopM < 1000) deckTopM = Math.max(deckTopM, top);
        const inside = aircraft.alt > layer.height - 30 && aircraft.alt < top;
        // Where the cloud has a real shape, `air` is asked below and this
        // band is not: it starts 30 m under the base and has its own idea of
        // the top, so an aeroplane in clear air was told it was blind.
        if (inside && band.whiteout && !owned) inCloud = true;
        if (inside && !band.whiteout) veil = true;
        if (aircraft.alt < layer.height) {
          // Layers add up: a day with three decks is darker underneath than a
          // day with one, and the upper two count for less because less of
          // the light they take was going to reach the ground anyway.
          shade += (DENSITY[layer.cover] ?? 0) * band.gloom;
          if ((DENSITY[layer.cover] ?? 0) >= SHEET_FROM && ceilingFt === null) ceilingFt = layer.baseFt;
        }
      }
      if (owned && air.inCloud(aircraft.lat, aircraft.lon, aircraft.alt)) inCloud = true;
      const under = clamp(shade, 0, 1);

      // Visibility. The reported figure is the one on the ground; above the
      // haze layer the air is usually clearer, so it is relaxed with height —
      // except inside cloud, where it is sixty metres whatever the ground
      // says.
      // "6 miles or more" is turned into forty kilometres where it is
      // parsed, in weather.js, because that is where it is known to be a
      // floor rather than a measurement. Everything here is a number.
      const raw = report?.visM ?? null;
      const agl = aircraft.agl ?? 1000;

      // The murk has a top, and above it the sky is blue.
      //
      // This used to be one ramp — the reported visibility multiplied by up
      // to six as you climbed — which never quite got out of it: four hundred
      // metres of fog was still 2,400 m at any height, and 2,400 m of
      // visibility paints a white sky. Reported from randomlander, where the
      // page sits on an approach rather than flying out of one: over a fog
      // layer you see blue, and the app showed white.
      //
      // Surface visibility is a surface measurement and the thing it measures
      // is shallow. Radiation fog is a couple of hundred metres deep, which
      // is why it burns off from the edges and why the climb out of it takes
      // seconds; mist under an inversion is a few hundred more; haze is a
      // kilometre or two and its top is the inversion. Past that top there is
      // nothing in the way and the visibility is the clear-day figure.
      //
      // The depth is read off the visibility itself, because that is the only
      // thing the observation says about it — a station reports what it can
      // see from the ground and never how deep the layer is. Three steps
      // rather than a curve, because they are three different phenomena.
      //
      // And never deeper than the first closed deck: mist, drizzle and the
      // deck are one damp layer with a lid on it, and the lid is the top of
      // the cloud. Without this a drizzly morning kept its five kilometres
      // of murk to 1,500 m, eight hundred metres over the top of its own
      // overcast, so there was no moment of breaking out of it and no
      // surface to be seen from above.
      const lidM = layers
        .filter((layer) => (layer.cover === 'OVC' || layer.cover === 'BKN') && BANDS[layer.band].whiteout)
        .reduce((low, layer) => Math.min(low, layer.height - (aircraft.alt - agl)), Infinity);
      const deepM = raw === null ? 0 : raw < 1000 ? 150 : raw < 5000 ? 600 : 1500;
      const murkM = clamp(lidM, Math.min(60, deepM), deepM);
      const murkFadeM = murkM < deepM ? 120 : Math.max(120, murkM * 0.5);
      // Inside the layer it thins a little with height; above it, it is over
      // with — and quickly, because a fog top is sharp.
      const inside = raw === null ? CLEAR_M : clamp(raw * (1 + agl / 900), 60, 60000);
      const above = clamp((agl - murkM) / Math.max(120, murkM * 0.8), 0, 1);
      const base = inside + (CLEAR_M - inside) * above;
      // Fourteen kilometres inside cirrus: enough to lose the far mountains
      // and keep the near ones, which is what crossing an ice deck looks
      // like from the cockpit.
      const visibility = inCloud ? 60 : veil ? Math.min(base, 14000) : base;
      const mist = clamp(1 - visibility / 14000, 0, 1);
      // Visibility already accounts for height above ground. Cesium's
      // second falloff uses ellipsoid height and clears mountain airports
      // even with the wheels on the runway.
      scene.fog.heightScalar = 1;
      scene.fog.heightFalloff = 0;
      // `air` paints the haze itself; the density still decides which tiles
      // are drawn at all, so it must never hide ground the haze does not.
      // Being in cloud is left out of it: sixty metres drops everything past
      // 200 m, and an approach that breaks out at 300 ft came out over a hole
      // with the houses floating in it.
      // Without `air` the fog is Cesium's, and the same number paints it. So
      // in cloud the density stays where the ground is kept and the paint is
      // laid on thicker instead: still 5% contrast left at sixty metres.
      const blind = !owned && inCloud;
      scene.fog.density = clamp(FOG_K / (owned || blind ? Math.max(base, GROUND_KEPT_M) : visibility), 2e-5, 0.03);
      const x = scene.fog.density * visibility;
      scene.fog.visualDensityScalar = owned ? 0
        : blind ? Math.sqrt(0.25 + 3 / (x * (1 + x))) - 0.5 : FOG_VISUAL;
      // How dark the fog may get, for a globe that is lit. This one is not —
      // `enableLighting` is off in scene.js — so this never reaches the
      // shader; it is kept so that turning the sun on later does not also
      // turn the fog to night. The line that does the work on an unlit globe
      // is the pair of atmosphere shifts below.
      scene.fog.minimumBrightness = 0.7;
      // The sky loses its blue before it loses its brightness, which is what
      // a misty day looks like from the ground up.
      // Night takes the light out of the sky before it takes it out of the
      // ground, which is the right way round: at the end of civil twilight
      // the west is still pale and the fields below are already black.
      const night = sun.night;
      // No stars by day: from above the weather the sky is dark enough to show
      // the star box through it.
      if (scene.skyBox) scene.skyBox.show = night > 0;
      // Mist is bright because daylight scatters in it. After dark there is
      // no daylight to scatter, and fog is the darkest thing there is —
      // which is why an approach in night fog is flown on the lights alone.
      // Without the `1 - night` the two terms fight: a field in 3 km
      // visibility at ten at night came out the pale grey of a foggy
      // afternoon, lit by a sun that had set five hours before.
      const murk = (inCloud ? 1 : mist) * (1 - night);
      // And the colour of the light, which is a different question from how
      // much of it there is: a cold dry morning is a deep blue sky and a
      // hard edge on everything, a warm humid afternoon is pale and milky.
      // See airtint.js — dew point is what separates them, because the
      // spread between temperature and dew point is how far the air is from
      // saturated. Added to the murk terms rather than replacing them: fog
      // still decides most of this, and this decides what kind of day the
      // fog is sitting in.
      const hue = tintOf({
        tempC: report?.tempC ?? null,
        dewC: report?.dewC ?? null,
        sunDeg: sun.elevationDeg,
        visibilityM: visibility,
        night,
      });
      setTint(hue);
      scene.skyAtmosphere.saturationShift = clamp(
        -0.95 * (inCloud ? 1 : mist) - 0.5 * night + hue.skySaturation, -1, 1,
      );
      // Humidity already lifts the sky. A second large lift in mist
      // clips the whole horizon before the ground has faded into it.
      const skyLift = inCloud
        ? hue.skyBrightness + 0.45 * murk
        : hue.skyBrightness * (1 - mist) - 0.16 * murk;
      scene.skyAtmosphere.brightnessShift = clamp(
        skyLift - 0.92 * night, -1, 1,
      );
      // And the same two numbers again, on the globe, because that is where
      // the fog's own colour comes from.
      //
      // This is the one line that makes fog look like fog. Cesium does not
      // have a fog colour you can set: inside the globe's shader the fog is
      // painted in `groundAtmosphereColor`, the Rayleigh and Mie scattering
      // worked out for where the camera is. Five hundred metres above a field
      // that colour is a dark, saturated blue — correct for an atmosphere
      // seen from inside it, and nothing at all like mist. So at `density
      // = sqrt(3)/60`, which is what being inside a cloud comes to, the
      // terrain was replaced not by a white-out but by a navy-out: a black
      // landscape with the cloud billboards still white on top of it, which
      // is what was reported from a flight out of Périgueux.
      //
      // `scene.fog.minimumBrightness` is the knob that looks like it should
      // fix this, and it is the reason it went unnoticed for so long. It only
      // does anything in the branch guarded by `ENABLE_VERTEX_LIGHTING` or
      // `ENABLE_DAYNIGHT_SHADING`, and this globe is drawn unlit — so the 0.7
      // set above has never once been read. The shifts below are read, by the
      // same `czm_applyHSBShift` the sky atmosphere uses: take the blue out,
      // put the light in, and the fog is the colour fog is.
      // The same colour shift again, on the globe. It has to move with the
      // sky and not independently: with the sky lifted for humid air and
      // this left where it was, a dark navy band stood along the horizon
      // under a pale sky — the haze and the air above it disagreeing about
      // what day it was.
      scene.globe.atmosphereSaturationShift = clamp(
        -1 * (inCloud ? 1 : mist) - 0.5 * night + hue.skySaturation * 0.7, -1, 1,
      );
      scene.globe.atmosphereBrightnessShift = shifted(clamp(
        0.75 * murk - 0.9 * night + hue.skyBrightness * 1.2, -1, 1,
      ));
      // Under an overcast the ground loses about a quarter of its light, and
      // the only lamp in this scene that can be turned down is the imagery
      // itself: the globe is drawn unlit, so there is no sun to dim.
      // Not to nothing. A moonless night over open country is as near black
      // as makes no difference, but a photograph turned to zero is a hole in
      // the world: you lose the coastline, the lake, the shape of the hill
      // against the sky. Six percent is about what a quarter moon gives, and
      // it is what a pilot actually has to look at between the lit places.
      setGloom((inCloud ? 1.15 : 1 - under * 0.28) * (1 - 0.94 * night));

      // Cloud is white because the sun is on it.
      //
      // After dark nothing is on it but the towns underneath, and an overcast
      // at night is the darkest thing in the sky — darker than the sky
      // itself, which still has the last of the twilight and the stars in it.
      // Left white it turns midnight into an overcast noon, which is exactly
      // what the first night build looked like from Schiphol: a black field
      // under a bright grey lid.
      //
      // That is all the billboards and the volume get. A billboard is a
      // whole cloud seen from the side, with its sunlit flank and its top in
      // the same sprite, and in broken cumulus those flanks are the
      // brightest thing in the frame; dimming them for being under a deck
      // made a field brighter than the clouds over it. Only a sheet is a
      // deck's underside, so only a sheet gets the underside term, and it
      // gets its own rather than the sky's. Both found by review.
      const lit = nightLight(night);
      if (Math.abs(lit - cloudLit) > 0.02) {
        cloudLit = lit;
        for (let i = 0; i < clouds.length; i += 1) {
          clouds.get(i).color = new Color(lit, lit, lit, 1);
        }
        volume.light(lit);
      }
      // The sheets, each by what stands between it and the sun. This follows
      // the aeroplane as well as the clock, so it is gated on both.
      if (Math.abs(lit - sheetLit) > 0.02 || Math.abs(aircraft.alt - sheetAt) > 15) {
        sheetLit = lit;
        sheetAt = aircraft.alt;
        for (const deck of sheets) {
          const shading = shadingOf(deck.above, deck.own, aircraft.alt, deck.baseM, deck.sheetM);
          const on = sheetLight(night, shading);
          const base = deck.base;
          deck.material.uniforms.color = new Color(
            base.red * on, base.green * on, base.blue * on, base.alpha,
          );
        }
      }

      // The sea takes its light from the same numbers the sky is painted with.
      const windNow = report?.windKt ? { dir: report.windDeg, kt: report.windKt } : null;
      sunLocal();
      const beam = sunlight(sun.elevationDeg, 0, 0.06);
      const lift = smoothstep(clamp((sun.elevationDeg + 9) / 31, 0, 1));
      const glow = smoothstep(clamp((sun.elevationDeg + 8) / 8, 0, 1))
        * (1 - smoothstep(clamp(sun.elevationDeg / 14, 0, 1)));
      sea.update({
        wind: windNow,
        sun: sunAt,
        sunColor: new Cartesian3(beam[0], beam[1], beam[2]),
        zenith: new Cartesian3(0.003 + 0.055 * lift, 0.004 + 0.125 * lift, 0.008 + 0.30 * lift),
        horizon: new Cartesian3(
          0.004 + 0.40 * lift + 0.30 * glow, 0.006 + 0.50 * lift + 0.13 * glow, 0.010 + 0.62 * lift + 0.05 * glow,
        ),
        under,
        night,
        // Leave scattered cloud, clear days and the night lights alone.
        fill: tinting && !inCloud ? 0.16 * smoothstep(clamp((under - 0.4) / 0.4, 0, 1)) * (1 - night) : 0,
        seaM,
        // Snow above the snow line, where the ground under the aeroplane
        // is not white already (then every photograph is, by its layer).
        // At night it is all but left out: it would lie over the lights of
        // a mountain town, which are a layer under it.
        snow: Number.isFinite(snow.lineM)
          ? { lineM: snow.lineM, draw: (snow.line ?? 1) * (1 - snow.cover) * (1 - 0.7 * night) }
          : null,
        light: gloom,
      });

      if (owned) {
        air.update({
          layers,
          sunDeg: sun.elevationDeg,
          night,
          surfaceM: raw,
          murkM,
          murkFadeM,
          groundM: aircraft.alt - agl,
          damp: tint?.damp ?? 0.4,
          under,
          wind: windNow && { dir: windNow.dir ?? 0, kt: windNow.kt },
        });
      }

      state = {
        air: owned,
        visibility: Math.round(visibility),
        reportedM: raw,
        murkM: Math.round(murkM),
        ceilingFt,
        // The sun, for everything that switches on after dark.
        night,
        sunDeg: Math.round(sun.elevationDeg * 10) / 10,
        // The shader-facing geometric sun height. Unlike sunDeg this has no
        // cockpit-horizon correction, so it matches czm_sunDirectionEC.
        sunUp: sunAt.z,
        // Whether the star map has been asked for yet (see holdStars).
        stars: !starsHeld(scene),
        // How warm and how damp the light is, for the checks in scripts/.
        warmth: Math.round((tint?.warmth ?? 0) * 100) / 100,
        damp: Math.round((tint?.damp ?? 0) * 100) / 100,
        inCloud,
        veil,
        precipTopM: deckTopM ?? anyTopM,
        layers: layers.length,
        volume: volume.state,
        // Which etages are up there, lowest first, for the glass and for the
        // checks in scripts/.
        bands: layers.map((layer) => layer.band),
        clouds: clouds.length,
        decks: decks.length,
      };
    },

    destroy() {
      scene.primitives.remove(clouds);
      dropDecks();
      volume.destroy();
      hand(false);
      air?.destroy();
      if (scene.globe.material === water) scene.globe.material = originalMaterial;
      viewer.imageryLayers.layerAdded.removeEventListener(onLayerAdded);
      // The photographs get their summer back; the light keeps its colour.
      snow = { cover: 0, brightness: 1, gamma: 1, saturation: 1 };
      colourLayers();
      setGloom(1);
    },
  };
}
