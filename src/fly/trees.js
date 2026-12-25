// Trees, from OpenStreetMap's woods.
//
// The sprites are drawn here rather than downloaded: there is no asset to
// ship and no licence to honour — which matters more in this
// project than a photograph would.
//
// Each tree is a billboard clamped to the terrain, so nothing needs a height:
// the GPU puts them on whatever the ground turns out to be. They fade in a
// couple of kilometres out and are gone by five, because at cruise they are
// invisible anyway and they are the one thing here that scales by the
// thousand.
import { BillboardCollection, Cartesian3, HeightReference, NearFarScalar } from 'cesium';

const METERS_PER_DEGREE = 111320;

/** A small repeatable stream, so the same wood grows back the same way. */
function stream(seed) {
  let s = (seed * 2654435761) >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

/**
 * One tree, painted a twig at a time.
 *
 * Six hundred strokes, back to front, each lit by where it is: the crown and
 * the left take the sky, the inside and the foot are nearly black. From a
 * kilometre that is the whole difference between a wood and a row of paper
 * triangles. The greens are those of the orthophotos the wood stands on,
 * which are a good deal browner than a tree is remembered.
 */
function treeSprite(kind, seed) {
  const W = 96;
  const H = 160;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const next = stream(seed + 5);
  const spruce = kind === 'spruce';
  const hue = spruce ? 100 + next() * 18 : 74 + next() * 22;
  ctx.fillStyle = '#2b241d';
  ctx.fillRect(W / 2 - 2.5, H - (spruce ? 16 : 52), 5, spruce ? 16 : 52);
  const lumps = Array.from({ length: 9 }, () => ({
    x: W / 2 + (next() - 0.5) * W * 0.5, y: 22 + next() * 78, r: 15 + next() * 15,
  }));
  const strokes = spruce ? 900 : 1500;
  for (let i = 0; i < strokes; i += 1) {
    const depth = i / strokes; // later is nearer
    let x;
    let y;
    if (spruce) {
      const t = next() ** 0.72;
      y = 5 + t * (H - 19);
      const tier = 0.72 + 0.28 * Math.sin(t * 34 + seed);
      const half = (1.5 + t * W * 0.40) * tier;
      x = W / 2 + (next() * 2 - 1) * half;
    } else {
      const lump = lumps[Math.floor(next() * lumps.length)];
      const angle = next() * Math.PI * 2;
      const r = Math.sqrt(next()) * lump.r;
      x = lump.x + Math.cos(angle) * r;
      y = lump.y + Math.sin(angle) * r * 0.85;
    }
    const lit = (1 - y / H) * 0.5 + (0.5 - (x - W / 2) / W) * 0.45 + (depth - 0.5) * 0.35;
    const light = (spruce ? 8 : 11) + Math.max(0, lit) * (spruce ? 19 : 26) + next() * 5;
    ctx.fillStyle = `hsla(${hue + next() * 12}, ${spruce ? 24 : 30}%, ${light}%, 0.92)`;
    ctx.beginPath();
    if (spruce) ctx.ellipse(x, y, 5.2, 1.7, (x < W / 2 ? -1 : 1) * 0.42, 0, Math.PI * 2);
    else ctx.ellipse(x, y, 2.9, 2.3, next() * 3, 0, Math.PI * 2);
    ctx.fill();
  }
  return canvas;
}

let sprites = null;
const paint = () => ({
  spruce: [1, 2, 3, 4].map((seed) => treeSprite('spruce', seed)),
  broad: [5, 6, 7, 8].map((seed) => treeSprite('broad', seed)),
});

const inside = (lat, lon, ring) => {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [ay, ax] = ring[i];
    const [by, bx] = ring[j];
    if (ay > lat !== by > lat && lon < ((bx - ax) * (lat - ay)) / (by - ay) + ax) hit = !hit;
  }
  return hit;
};

// How long one go at planting may hold the page.
//
// A tree is cheap to draw and dear to plant: a billboard clamped to the
// ground asks the terrain for its height the moment it is added, and that
// answer is a ray into the tile underneath. Measured at Chambéry on a
// desktop GPU: 0.29 ms a tree, and with seven thousand trees to a box, two
// seconds in which nothing moved — once for every town that came into
// range, and twice in the first ten seconds of a flight from LFLB, which has
// two boxes. So a wood is planted a few milliseconds at a time.
//
// That turned out to make it cheaper as well as smoother: 4.0 s of planting
// became 0.5 s. Cesium sorts a tile's triangles for picking on a worker, a
// step per pick, and the answer cannot come back while the page is still in
// the loop that asked — so seven thousand picks in one go were all made
// against the unsorted tile.
//
// A slice is four milliseconds, or a fifth of the time since the last one
// when frames are slower than that — a page drawing one frame a second (a
// software renderer, a tab in the background) would otherwise need an hour
// for a forest. The allowance is never more than twelve, which is less than
// one frame at sixty a second: the slow page is slow because something else
// is holding it, and that is no moment to hold it longer. It is an allowance
// and not a promise, because a tree cannot be planted by halves: the first
// one on a tile nobody has asked about yet has been seen to take 20 to 100
// ms by itself.
const SLICE_MS = 4;
const SLICE_SHARE = 0.2;
const SLICE_MAX_MS = 12;

/**
 * Runs `work(item)` over `items` a slice at a time, and returns the tally.
 *
 * `schedule` is asked for the next slice and `now` for the time, so a test
 * can drive this with its own clock; `alive` is asked before every slice and
 * a false answer drops whatever is left, which is how a wood stops growing
 * when its box is unloaded halfway.
 *
 * The first slice runs at once rather than a timer later: a box with five
 * trees is then finished before the caller has the result in its hands.
 */
export function inSlices(items, work, {
  schedule = (run) => setTimeout(run, 16),
  now = () => performance.now(),
  alive = () => true,
} = {}) {
  const tally = { done: 0, total: items.length, slices: 0, longest: 0, spent: 0, finished: items.length === 0 };
  let rested = now();
  const slice = () => {
    if (tally.finished) return;
    if (!alive()) {
      tally.finished = true;
      return;
    }
    const began = now();
    const allowed = Math.min(SLICE_MAX_MS, Math.max(SLICE_MS, (began - rested) * SLICE_SHARE));
    do {
      work(items[tally.done]);
      tally.done += 1;
    } while (tally.done < tally.total && now() - began < allowed);
    rested = now();
    tally.slices += 1;
    tally.longest = Math.max(tally.longest, rested - began);
    tally.spent += rested - began;
    if (tally.done >= tally.total) tally.finished = true;
    else schedule(slice);
  };
  if (items.length) slice();
  return tally;
}

/**
 * Scatters trees through the woods of one area and returns the collection.
 * `budget` is a hard cap: the largest woods are planted first, so running out
 * costs you the copses and not the forests.
 *
 * Which trees there will be is decided here and now; putting them in the
 * ground is spread over the frames that follow (see `inSlices`), nearest the
 * camera first, so the wood beside the runway is standing before the one on
 * the far ridge. `planted` in the result therefore grows — it is a getter —
 * and `total` is where it will stop. Removing the collection from the scene
 * is all it takes to stop the planting.
 */
export function plantTrees(viewer, forest, { budget = 7000, spacing = 42 } = {}) {
  if (!forest?.length) return null;
  const eye = viewer.camera?.positionWC ?? Cartesian3.ZERO;
  const spots = [];

  const withArea = forest
    .map((wood) => {
      const ring = wood.p;
      let south = 90;
      let north = -90;
      let west = 180;
      let east = -180;
      for (const [lat, lon] of ring) {
        south = Math.min(south, lat);
        north = Math.max(north, lat);
        west = Math.min(west, lon);
        east = Math.max(east, lon);
      }
      const mLon = METERS_PER_DEGREE * Math.cos((((south + north) / 2) * Math.PI) / 180);
      return { ring, south, north, west, east, span: (north - south) * METERS_PER_DEGREE * (east - west) * mLon };
    })
    .sort((a, b) => b.span - a.span);

  let planted = 0;
  for (const wood of withArea) {
    if (planted >= budget) break;
    const mLon = METERS_PER_DEGREE * Math.cos((((wood.south + wood.north) / 2) * Math.PI) / 180);
    // OSM hardly ever says what a wood is made of. Latitude and height do:
    // this side of the taiga and below the mountains it is mostly not spruce.
    const cold = Math.min(1, Math.max(0, (Math.abs(wood.north) - 47) / 14 + (wood.north > 44.5 && wood.north < 47.6 && wood.west > 5.5 && wood.west < 15 ? 0.6 : 0.1)));
    const stepLat = spacing / METERS_PER_DEGREE;
    const stepLon = spacing / mLon;
    for (let lat = wood.south; lat < wood.north && planted < budget; lat += stepLat) {
      for (let lon = wood.west; lon < wood.east && planted < budget; lon += stepLon) {
        // Jittered, or a forest looks like an orchard.
        const jLat = lat + (Math.random() - 0.5) * stepLat * 0.9;
        const jLon = lon + (Math.random() - 0.5) * stepLon * 0.9;
        if (!inside(jLat, jLon, wood.ring)) continue;
        const kind = Math.random() < cold ? 'spruce' : 'broad';
        const which = Math.floor(Math.random() * 4);
        const tall = kind === 'spruce' ? 15 + Math.random() * 13 : 10 + Math.random() * 9;
        const position = Cartesian3.fromDegrees(jLon, jLat);
        spots.push({ position, kind, which, tall, far: Cartesian3.distanceSquared(position, eye) });
        planted += 1;
      }
    }
  }
  spots.sort((a, b) => a.far - b.far);
  return plantSpots(viewer, spots);
}

/**
 * Puts trees that have already been decided in the ground, a slice at a
 * time, in the order given. What plantTrees ends with, and what the stream
 * of trees outside the baked boxes (treestream.js) uses directly, so a tree
 * is the same tree on either side of a box edge.
 *
 * @param {{position: Cartesian3, kind: 'spruce'|'broad', which: number, tall: number}[]} spots
 * @param {{fade?: NearFarScalar, color?: Color}} [options]
 *   `fade` is how far the trees are drawn: full strength to `near`, gone by
 *   `far`; `color` multiplies the sprite, which is how a tree goes dark at
 *   night (left out, it is the sprite as painted)
 */
export function plantSpots(viewer, spots, { fade = new NearFarScalar(4200, 1, 7500, 0), color = undefined } = {}) {
  sprites = sprites ?? paint();
  const billboards = new BillboardCollection({ scene: viewer.scene });
  viewer.scene.primitives.add(billboards);
  const tally = inSlices(spots, ({ position, kind, which, tall }) => {
    billboards.add({
      position,
      image: sprites[kind][which],
      imageId: `tree-${kind}-${which}`,
      heightReference: HeightReference.CLAMP_TO_GROUND,
      verticalOrigin: 1, // BOTTOM: the trunk sits on the ground
      // In metres. In pixels, a tree four kilometres off is as tall on the
      // screen as one across the road, and a wood on the horizon stands
      // there like a palisade.
      sizeInMeters: true,
      width: tall * (kind === 'spruce' ? 0.6 : 0.78),
      height: tall,
      translucencyByDistance: fade,
      color,
    });
  }, {
    // Taken out of the scene is destroyed, and so is everything in a viewer
    // that was thrown away; either way there is nothing left to plant in.
    alive: () => !billboards.isDestroyed() && !viewer.isDestroyed?.(),
  });
  return {
    billboards,
    tally,
    total: spots.length,
    get planted() { return tally.done; },
  };
}
