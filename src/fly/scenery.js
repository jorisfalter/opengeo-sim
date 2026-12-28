// What stands on the ground: buildings, and the woods they sit among.
//
// Footprints come from OpenStreetMap with a real height where OSM knows one,
// and each one is placed on the ground elevation measured at its centroid, so
// a village on a slope steps down the hillside instead of floating on a plane.
//
// Everything in an area goes into a single Cesium primitive. Two thousand
// separate primitives would be two thousand draw calls; one batched primitive
// is one, and Cesium builds it on a worker thread so the frame rate does not
// notice it arriving.
import { asset, fetchData, retryDelayMs } from '../base.js';
import { WINDOW_COLOURS, pick, wallAppearance } from './facade.js';
import { windowSpots } from './windowspots.js';
import { LAP_M, roofOf } from './roofs.js';
import { ROOFS_AT_ONCE, SLOPED, roofPrimitive } from './roofmesh.js';
import { plantTrees } from './trees.js';
import { NETHERLANDS, dutchBuildings } from './providers.js';
import {
  Cartesian3,
  Cartographic,
  Cesium3DTileStyle,
  Color,
  ColorGeometryInstanceAttribute,
  GeometryInstance,
  PerInstanceColorAppearance,
  DistanceDisplayCondition,
  NearFarScalar,
  PointPrimitiveCollection,
  PolygonGeometry,
  PolygonHierarchy,
  Primitive,
  sampleTerrainMostDetailed,
} from 'cesium';

const METERS_PER_DEGREE = 111320;
const NEAR = 16000; // metres: build an area when the aeroplane is this close
const FAR = 26000; // and let it go again beyond this

/**
 * How long a box whose file did not come through waits before it is asked
 * for again: 15 s, 30 s, a minute, then every two minutes.
 *
 * `fetchData` has by then already asked four times in five seconds, so this
 * is not for a hiccup: it is for a connection that is gone for a while — a
 * tablet in a tunnel, the half minute in which a new build is copied onto the
 * server. Writing the town off at that point, as this did after one failed
 * request, left a baked city without its buildings, trees and lit windows
 * until the page was reloaded.
 */
const boxRetryMs = (failures) => Math.min(120000, 15000 * 2 ** (Math.max(1, failures) - 1));

// Lit windows: where they are is windowspots.js and their colours are
// facade.js, both shared with the streamed buildings.
const WINDOW_RANGE_M = 14000;

// How a box's baked ground is lifted onto the terrain that is drawn.
//
// A bake stores each building's ground as height above sea level, from the
// Terrarium DEM; the globe is drawn above the ellipsoid, from another DEM.
// The difference is the geoid plus whatever the two DEMs disagree on, and it
// used to be one number for the whole world: the datum of the field the
// flight began at. Begin at Chambéry (+49.5 m) and every building in Los
// Angeles (geoid -35 m) stood 85 m up in the air — measured, all of them, by
// scripts/test-footing.mjs. At Courchevel, whose runway datum absorbs a
// 17 m shelf, Chambéry's left the village 3.4 m in the ground.
//
// So each box measures its own, against the terrain itself: the median of
// terrain minus baked ground at a few buildings spread over the box. A 3 × 3
// spread, because each probe can cost a terrain tile (70 kB at the finest
// level, cached for a month and mostly the tiles the globe draws there
// anyway), and a median of nine is already deaf to the one building that
// sits on a cliff edge where the two DEMs disagree most.
const PROBE_GRID = 3;
const PROBE_WAIT_MS = 8000;
const WALL_SINK_M = 4;
// The geoid is -107 to +86 m; the DEMs can add a few tens in a gorge. A
// measurement outside this is the terrain not answering properly.
const OFFSET_MIN = -140;
const OFFSET_MAX = 120;

/** Centre of a footprint ring, as [lat, lon]. */
function centreOf(ring) {
  let la = 0;
  let lo = 0;
  for (const [y, x] of ring) { la += y; lo += x; }
  return [la / ring.length, lo / ring.length];
}

/**
 * The height to add to a box's baked ground to put it on the drawn terrain.
 *
 * @param {object} terrain  the viewer's terrain provider
 * @param {{p: number[][], g: number}[]} buildings
 * @param {number} fallback  used when the terrain cannot be asked
 * @returns {Promise<{offset: number, probes: number}>}
 */
export async function groundOffset(terrain, buildings, fallback) {
  if (!buildings.length || !terrain?.availability) return { offset: fallback, probes: 0 };
  let south = 90;
  let north = -90;
  let west = 180;
  let east = -180;
  const centres = buildings.map((b) => {
    const c = centreOf(b.p);
    south = Math.min(south, c[0]);
    north = Math.max(north, c[0]);
    west = Math.min(west, c[1]);
    east = Math.max(east, c[1]);
    return c;
  });
  // The building nearest the middle of each cell of a grid over the box.
  const best = new Map();
  const dLat = (north - south) / PROBE_GRID || 1e-9;
  const dLon = (east - west) / PROBE_GRID || 1e-9;
  centres.forEach(([la, lo], i) => {
    const r = Math.min(PROBE_GRID - 1, Math.floor((la - south) / dLat));
    const c = Math.min(PROBE_GRID - 1, Math.floor((lo - west) / dLon));
    const off = Math.hypot((la - south) / dLat - r - 0.5, (lo - west) / dLon - c - 0.5);
    const key = r * PROBE_GRID + c;
    if (!best.has(key) || off < best.get(key).off) best.set(key, { i, off });
  });
  const picked = [...best.values()].map(({ i }) => i);
  const probes = picked.map((i) => Cartographic.fromDegrees(centres[i][1], centres[i][0]));
  // A terrain request that never answers must not hold the town back: after
  // PROBE_WAIT_MS the box is built on the fallback, as it always was.
  let timer;
  try {
    const answered = await Promise.race([
      sampleTerrainMostDetailed(terrain, probes).then(() => true),
      new Promise((resolve) => { timer = setTimeout(() => resolve(false), PROBE_WAIT_MS); }),
    ]);
    if (!answered) return { offset: fallback, probes: 0 };
  } catch {
    return { offset: fallback, probes: 0 };
  } finally {
    clearTimeout(timer);
  }
  const deltas = probes
    .map((probe, k) => probe.height - buildings[picked[k]].g)
    .filter((d) => Number.isFinite(d) && d > OFFSET_MIN && d < OFFSET_MAX)
    .sort((a, b) => a - b);
  // Fewer than half answering is a terrain that is not there yet.
  if (deltas.length < Math.ceil(picked.length / 2)) return { offset: fallback, probes: 0 };
  const mid = deltas.length >> 1;
  const offset = deltas.length % 2 ? deltas[mid] : (deltas[mid - 1] + deltas[mid]) / 2;
  return { offset, probes: deltas.length };
}

/**
 * Work out which of a box's buildings have a sloping roof (`b.cap`, see
 * roofs.js), a few milliseconds at a time: a box has up to six thousand.
 */
async function capAll(buildings) {
  let since = performance.now();
  for (const b of buildings) {
    b.cap = roofOf(b.p.flatMap(([lat, lon]) => [lon, lat]), b);
    if (performance.now() - since < 5) continue;
    await new Promise((resolve) => { setTimeout(resolve, 0); });
    since = performance.now();
  }
}

/** Where the lit windows of one baked building are. */
function windowsOf(building, datum, out) {
  windowSpots(building.p, building.cap?.eave ?? building.h, building.g + datum, (lat, lon, height, tone) => {
    out.push({ lat, lon, height, colour: WINDOW_COLOURS[tone] });
  });
}

export function createScenery(viewer, { datum, onStatus, trees = true } = {}) {
  const areas = new Map();
  let lit = 0;
  // All batches share the same uniform, including those still on a worker
  // at dusk. Windows live in a separate point collection.
  const walls = { wallLight: 1 };
  const shadeDutch = () => {
    if (!dutch) return;
    const c = walls.wallLight;
    dutch.style = c === 1 ? undefined : new Cesium3DTileStyle({ color: `vec4(${c}, ${c}, ${c}, 1.0)` });
  };
  // Where the aeroplane was at the last `update`. A fetch that was started
  // because a box was near can arrive long after the box stopped being near,
  // and the `.then` has no other way to know that. See `update`.
  let at = null;
  // Whether this viewer has been thrown away. A stream that lands, discards
  // the instance and starts the next flight leaves fetches in the air.
  let gone = false;

  /**
   * Dim one area's woods with its walls. A tree is a billboard, drawn as
   * painted whatever the hour, so the night over Chambéry had bright green
   * forests in it under a black sky: the brightest things on the ground
   * after the runway lights. Trees are planted a few at a time over the
   * frames after a box loads (trees.js), so `from` lets `update` dim the ones
   * that came up since the last call, and only those.
   */
  const shade = (area, from = 0) => {
    if (!area.trees || area.trees.isDestroyed?.()) return;
    const n = area.trees.length;
    if (walls.wallLight !== 1 || from === 0) {
      const c = walls.wallLight;
      const colour = new Color(c, c, c, 1);
      for (let i = from; i < n; i += 1) area.trees.get(i).color = colour;
    }
    area.shaded = n;
  };

  /** Fade one area's windows to the hour. */
  const shine = (area) => {
    if (!area.windows) return;
    const on = lit > 0.04;
    area.windows.points.show = on;
    if (!on) return;
    // A window comes on earlier than a street lamp does: people put the light
    // on while there is still something left in the sky.
    const alpha = Math.min(1, lit * 1.8);
    const { points, shades } = area.windows;
    for (let i = 0; i < points.length && i < shades.length; i += 1) {
      points.get(i).color = shades[i].withAlpha(alpha);
    }
  };

  // A phone has a tenth of the fill rate, so it gets a tenth of the forest.
  const budget = window.matchMedia?.('(pointer: coarse)').matches ? 1200 : 7000;

  // The Netherlands is not a box of footprints like the others: PDOK streams
  // the whole country as 3D Tiles, so it is one tileset switched on when you
  // are over it and off again when you are not.
  let dutch = null;
  let dutchPending = false;
  let dutchFailed = false;
  // The whole country hangs on the one request that opens the tileset. One
  // that was dropped used to set `dutchFailed`, which hands the Netherlands
  // to the building stream — and then the next frame asked PDOK again all
  // the same, so the tileset arrived after all and the country stood there
  // twice, PDOK's buildings inside the stream's. With PDOK really down it
  // was a new request as soon as the last had failed, for as long as the
  // outage lasted. Now it is asked four times over five seconds,
  // like our own files, and after that the stream has the country for good.
  async function openDutch() {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await dutchBuildings();
      } catch (error) {
        if (attempt >= 4 || gone) throw error;
        await new Promise((resolve) => { setTimeout(resolve, retryDelayMs(attempt)); });
      }
    }
  }
  function updateDutch(lat, lon) {
    const [south, west, north, east] = NETHERLANDS;
    const over = lat > south - 0.4 && lat < north + 0.4 && lon > west - 0.4 && lon < east + 0.4;
    if (over && !dutch && !dutchPending && !dutchFailed) {
      dutchPending = true;
      openDutch()
        .then((tileset) => {
          // Same race as the boxes in `update`: this arrives from the network
          // and the aeroplane may have left the country, or the viewer may be
          // gone, in between.
          // Dropping it is not enough. A Cesium3DTileset that was never
          // added to a scene still holds its request scheduler and goes on
          // asking PDOK for tiles for the life of the tab — which is this
          // same per-flight leak, moved from the buildings to the stream.
          // main.js already does this for the Google tileset; so does this.
          // Found by review.
          const [s2, w2, n2, e2] = NETHERLANDS;
          const stillOver = at
            && at.lat > s2 - 0.4 && at.lat < n2 + 0.4 && at.lon > w2 - 0.4 && at.lon < e2 + 0.4;
          if (gone || viewer.isDestroyed?.() || (at && !stillOver)) {
            tileset.destroy?.();
            return;
          }
          dutch = tileset;
          shadeDutch();
          viewer.scene.primitives.add(tileset);
        })
        .catch(() => {
          // Four requests have gone unanswered: PDOK is down, not hiccuping.
          // The stream builds the country from here on, and PDOK is not
          // asked again — its buildings would stand inside the stream's.
          dutchFailed = true;
        })
        .finally(() => {
          dutchPending = false;
        });
    } else if (!over && dutch) {
      viewer.scene.primitives.remove(dutch);
      dutch = null;
    }
  }

  function build(data, area, offset) {
    // Where each building stands, four numbers a building, for the check
    // that nothing floats (scripts/test-footing.mjs): its centre, the
    // bottom of its walls and the ground it was put on.
    const feet = new Float32Array(data.buildings.length * 4);
    const instances = data.buildings.map((b, i) => {
      const positions = b.p.map(([lat, lon]) => Cartesian3.fromDegrees(lon, lat));
      // Sunk into the ground: the terrain is a 30 m DEM and a building standing
      // exactly on its own measured elevation hovers over the mesh as often as
      // it meets it. Four metres, not the one and a half this had: with the
      // box's offset measured the median error is a decimetre, but the two
      // DEMs still disagree by a few metres under one building in twenty in
      // Los Angeles' hills, and a wall that goes on into the ground costs
      // nothing where a gap under it is the first thing you see.
      const base = b.g + offset - WALL_SINK_M;
      feet.set([...centreOf(b.p), base, b.g + offset], i * 4);
      return new GeometryInstance({
        geometry: new PolygonGeometry({
          polygonHierarchy: new PolygonHierarchy(positions),
          height: base,
          extrudedHeight: b.g + offset + (b.cap ? b.cap.eave + LAP_M : b.h),
          closeTop: !b.cap,
          closeBottom: false,
          vertexFormat: PerInstanceColorAppearance.VERTEX_FORMAT,
        }),
        attributes: { color: ColorGeometryInstanceAttribute.fromColor(pick(b.p[0][0], b.p[0][1])) },
      });
    });
    area.feet = feet;
    area.appearance = wallAppearance(walls);
    area.toRoof = data.buildings.filter((b) => b.cap)
      .map((b) => ({ cap: b.cap, ground: b.g + offset, colour: pick(b.p[0][0], b.p[0][1]) }));
    area.roofs = [];
    return new Primitive({
      geometryInstances: instances,
      appearance: area.appearance,
      asynchronous: true,
      releaseGeometryInstances: true,
      show: !area.toRoof.length,
    });
  }

  /**
   * A box's sloping roofs, a few hundred a frame, and shown together with
   * the walls: those come off a worker some time later.
   */
  function roofOver(area) {
    if (area.toRoof?.length) {
      const roof = roofPrimitive(area.toRoof.splice(0, ROOFS_AT_ONCE), area.appearance, false);
      area.roofs.push(viewer.scene.primitives.add(roof));
    } else if (area.primitive.ready && area.roofs.every((roof) => roof.ready)) {
      for (const roof of area.roofs) roof.show = true;
      area.primitive.show = true;
      area.toRoof = null;
    }
  }

  /** Take a box's roofs away again. */
  function unroof(area) {
    for (const roof of area.roofs ?? []) viewer.scene.primitives.remove(roof);
    area.roofs = null;
    area.toRoof = null;
  }

  /**
   * The same buildings, lit from inside.
   *
   * Built once with the area and then left alone; only the colours are
   * touched as dusk comes on. A phone gets a quarter of the budget for the
   * same reason it gets a tenth of the forest — a budget rather than a
   * fixed share, so a village it could always afford now arrives whole and
   * only a city is thinned.
   *
   * The budget is spread over the whole box rather than spent from the
   * front. A baked file is sorted by volume, so walking it until the budget
   * runs out lights the towers and leaves the city round them black: Midtown
   * reached sixty thousand windows after 258 of its 6000 buildings. So a
   * sample decides the stride first, which also gives a phone back the
   * reduction it is supposed to have — at a stride of four it still met the
   * same cap and drew just as many points. Found by review.
   */
  function lightWindows(data, offset) {
    const spots = [];
    const phone = window.matchMedia?.('(pointer: coarse)').matches;
    const budget = phone ? 15000 : 60000;
    const count = data.buildings.length;
    const sample = [];
    const step = Math.max(1, Math.floor(count / 200));
    let sampled = 0;
    for (let i = 0; i < count; i += step) {
      windowsOf(data.buildings[i], offset, sample);
      sampled += 1;
    }
    const perBuilding = sampled ? sample.length / sampled : 0;
    const share = perBuilding > 0 ? Math.max(1, Math.ceil((count * perBuilding) / budget)) : 1;
    for (let i = 0; i < count; i += share) {
      windowsOf(data.buildings[i], offset, spots);
      // The sample is an estimate, so the cap stays as the thing that holds.
      if (spots.length > budget) break;
    }
    if (!spots.length) return null;
    const points = new PointPrimitiveCollection();
    for (const spot of spots) {
      points.add({
        position: Cartesian3.fromDegrees(spot.lon, spot.lat, spot.height),
        color: spot.colour,
        pixelSize: 2.5,
        outlineWidth: 0,
        distanceDisplayCondition: new DistanceDisplayCondition(0, WINDOW_RANGE_M),
        scaleByDistance: new NearFarScalar(300, 2, 5000, 1),
      });
    }
    points.show = false;
    return { points, shades: spots.map((spot) => spot.colour) };
  }

  const distanceTo = (bbox, lat, lon) => {
    const [south, west, north, east] = bbox;
    const dLat = Math.max(south - lat, 0, lat - north) * METERS_PER_DEGREE;
    const dLon =
      Math.max(west - lon, 0, lon - east) * METERS_PER_DEGREE * Math.cos((lat * Math.PI) / 180);
    return Math.hypot(dLat, dLon);
  };

  /**
   * Registers an area without loading it; loading waits until you fly near.
   *
   * Sixteen kilometres is the radius for a village, which is all you can see
   * of one. A skyline is visible from much further: Manhattan stands
   * twenty-one kilometres from the runway at JFK, so a box may ask for its
   * own radius and keep its buildings while you taxi.
   *
   * `data` is for a box that is not a file of ours: `{buildings, forest}` as
   * a bake has them, or a function that returns it, or a promise of it. The
   * function is asked each time the box comes near, not when it registers.
   *
   * @param {{near?: number, far?: number, data?: object|(() => object|Promise<object>)}} [range]
   */
  function registerBox(id, bbox, range = {}) {
    if (areas.has(id)) return;
    const near = range.near ?? NEAR;
    areas.set(id, {
      id,
      bbox,
      near,
      far: range.far ?? Math.max(near + 10000, FAR),
      data: range.data ?? null,
      primitive: null,
      loading: false,
      failed: false,
      // A file that did not come through: how often, and when to ask again.
      failures: 0,
      retryAt: 0,
    });
  }

  /**
   * What stands in a box: handed over when it registered, or ours to fetch —
   * and a fetch that drops is tried again (see fetchData).
   */
  async function read({ id, data }) {
    if (data) return typeof data === 'function' ? data() : data;
    return fetchData(asset(`scenery/${id}.json`));
  }

  return {
    register: registerBox,

    /**
     * Where the baked world already has the buildings: every registered box
     * that has not failed, and the Netherlands while PDOK's stream has not
     * failed. buildingstream.js leaves these alone, so a baked town is not
     * drawn a second time on top of itself — and a box that could not be
     * read is filled from the stream instead of staying flat.
     */
    owned: () => ({
      boxes: [...areas.values()].filter((a) => !a.failed).map((a) => a.bbox),
      netherlands: !dutchFailed,
    }),

    /**
     * Throw this viewer's world away.
     *
     * Our own page has one viewer for its whole life, so nothing here ever
     * needed taking down. randomlander's stream is the other shape: it lands,
     * discards the instance and starts the next flight, and anything still in
     * the air at that moment has nowhere to be put down. This removes what is
     * standing and makes every fetch still on its way a no-op.
     */
    destroy() {
      gone = true;
      const scene = viewer.isDestroyed?.() ? null : viewer.scene;
      for (const area of areas.values()) {
        if (scene) {
          if (area.primitive) scene.primitives.remove(area.primitive);
          unroof(area);
          if (area.windows) scene.primitives.remove(area.windows.points);
          if (area.trees) scene.primitives.remove(area.trees);
        }
        area.primitive = null;
        area.windows = null;
        area.trees = null;
        area.planting = null;
      }
      if (dutch && scene) scene.primitives.remove(dutch);
      dutch = null;
    },

    /**
     * What is registered and what is standing, for a test to read.
     *
     * Needed because "the buildings are there" is otherwise only answerable
     * by looking at a photograph, and a photograph cannot tell a city that
     * failed to load from a city that was never registered. `scripts/
     * test-google.mjs` uses it to check that switching Google's tiles on
     * without a key leaves our own world intact.
     */
    state: () => ({
      registered: areas.size,
      built: [...areas.values()].filter((a) => a.primitive).length,
      failed: [...areas.values()].filter((a) => a.failed).length,
      // Boxes whose file did not come through and that will be asked again.
      waiting: [...areas.values()].filter((a) => !a.failed && !a.primitive && a.failures > 0).length,
      // The count, not the names: `loaded` below is for reading, this is for
      // a check that has to fail. A photograph of a flat horizon over
      // Brooklyn and a photograph of a bake that never arrived are the same
      // picture, and this is the number that tells them apart.
      buildings: [...areas.values()]
        .filter((a) => a.primitive)
        .reduce((total, a) => total + (a.count ?? 0), 0),
      // The Netherlands does not come out of a baked box: it is PDOK's 3D
      // Tiles stream, kept in its own variable, and it has no building count
      // to add. Without this flag a frame over Rotterdam reads "0 of 28, 0
      // buildings" with buildings plainly standing in it — the same "the bake
      // never arrived" misreading the count above was added to rule out, one
      // step to the side. Found by review.
      dutch: Boolean(dutch),
      // Trees are planted a slice at a time, so "how many" has more
      // than one answer: in the ground, wanted, in how many slices, the
      // longest the page was held for any one of them — the number the
      // slicing exists to keep small — and what it cost altogether.
      trees: [...areas.values()].reduce((n, a) => n + (a.planting?.planted ?? 0), 0),
      treesWanted: [...areas.values()].reduce((n, a) => n + (a.planting?.total ?? 0), 0),
      treeSlices: [...areas.values()].reduce((n, a) => n + (a.planting?.tally.slices ?? 0), 0),
      treeSliceMs: [...areas.values()].reduce((n, a) => Math.max(n, a.planting?.tally.longest ?? 0), 0),
      treeMs: [...areas.values()].reduce((n, a) => n + (a.planting?.tally.spent ?? 0), 0),
      // Boxes with a fetch still in the air. A check that nothing was built
      // cannot tell "the box arrived and was correctly discarded" from "the
      // box never arrived" without it, and on a slow runner the second one
      // would pass against code with the bug still in it. Found by review.
      loading: [...areas.values()].filter((a) => a.loading).length,
    }),

    /**
     * Registers every box there is, from the list the bake publishes.
     *
     * The alternative is a copy of that list in each viewer, and then a box
     * can be baked and never loaded because the other copy was not touched —
     * which nothing reports, because an area that is never near is an area
     * that is never missed. Resolves to how many were registered; a missing
     * or unreadable list is nought and no scenery, not a broken page.
     */
    async registerAll(url = asset('scenery/boxes.json')) {
      // Asked again when the request drops: this one small file decides
      // whether any baked town on earth is built this session.
      let boxes = null;
      try {
        boxes = await fetchData(url);
      } catch {
        boxes = null;
      }
      // Saying nothing here would be the same silence this list was written
      // to end: no box registered means every city on earth is flat, and
      // without a word about it that reads as "nothing was ever baked".
      // Found by review.
      if (!boxes || !Object.keys(boxes).length) {
        const message = `No scenery boxes: ${url} could not be read. Nothing will be built.`;
        onStatus?.(message);
        console.warn(message);
        return 0;
      }
      for (const [id, box] of Object.entries(boxes)) {
        if (Array.isArray(box?.bbox) && box.bbox.length === 4) registerBox(id, box.bbox, box);
      }
      return areas.size;
    },

    /**
     * Called every frame: brings nearby areas in, lets distant ones go, and
     * turns the lights on as dusk comes.
     *
     * @param {number} night  0 by day, 1 after civil twilight — sky.state.night
     */
    update(lat, lon, night = 0) {
      if (Math.abs(night - lit) > 0.02 || (night !== lit && (night === 0 || night === 1))) {
        lit = night;
        walls.wallLight = 1 - 0.88 * lit;
        shadeDutch();
        for (const area of areas.values()) {
          shine(area);
          shade(area);
        }
      }
      if (gone) return;
      at = { lat, lon };
      updateDutch(lat, lon);
      for (const area of areas.values()) {
        if (area.trees && area.trees.length > (area.shaded ?? 0)) shade(area, area.shaded ?? 0);
        if (area.toRoof && area.primitive) roofOver(area);
        const distance = distanceTo(area.bbox, lat, lon);
        if (distance < area.near && !area.primitive && !area.loading && !area.failed
          && performance.now() >= area.retryAt) {
          area.loading = true;
          onStatus?.(`Loading buildings for ${area.id}…`);
          read(area)
            .then(async (data) => {
              area.failures = 0;
              if (gone || viewer.isDestroyed?.()) return;
              if (SLOPED) await capAll(data.buildings ?? []);
              const { offset, probes } = await groundOffset(viewer.terrainProvider, data.buildings ?? [], datum);
              // A box is fetched because it was near. Two megabytes later the
              // aeroplane may be somewhere else entirely, and until this
              // `.then` has run there is no `area.primitive` for the unload
              // branch below to find — so the box is added wherever you now
              // are, and only the *next* `update` takes it away again. If
              // there is no next update, because the flight ended and the
              // viewer was thrown away, it stays for ever. randomlander found
              // this on a tablet that kept crashing: a stream of landings
              // leaks a city per flight. So the distance is asked again here,
              // before anything is built — building six thousand instances to
              // throw them away would be the same waste one step later.
              if (gone || viewer.isDestroyed?.()) return;
              if (at && distanceTo(area.bbox, at.lat, at.lon) > area.far) return;
              area.offset = offset;
              area.probes = probes;
              area.primitive = build(data, area, offset);
              area.count = data.buildings.length;
              viewer.scene.primitives.add(area.primitive);
              area.windows = lightWindows(data, offset);
              if (area.windows) {
                viewer.scene.primitives.add(area.windows.points);
                area.windowCount = area.windows.shades.length;
                shine(area);
              }
              if (trees) {
                const planted = plantTrees(viewer, data.forest, { budget });
                area.trees = planted?.billboards ?? null;
                // Trees go in a few milliseconds at a time (trees.js), so
                // the count is asked for when it is wanted, not kept.
                area.planting = planted;
                area.shaded = 0;
              }
            })
            .catch((error) => {
              // Written off only when there is an answer and the answer is
              // no — a 404, a file that is not JSON, a box whose own `data`
              // threw. Then the building stream may have the place. A file
              // that simply did not come through stays ours and is asked
              // for again, or one bad half minute would cost the town.
              if (area.data || error?.answered !== false) {
                area.failed = true;
                return;
              }
              area.failures += 1;
              area.retryAt = performance.now() + boxRetryMs(area.failures);
            })
            .finally(() => {
              area.loading = false;
            });
        } else if (distance > area.far && area.primitive) {
          viewer.scene.primitives.remove(area.primitive);
          area.primitive = null;
          unroof(area);
          area.feet = null;
          if (area.windows) {
            viewer.scene.primitives.remove(area.windows.points);
            area.windows = null;
          }
          if (area.trees) {
            viewer.scene.primitives.remove(area.trees);
            area.trees = null;
          }
          area.planting = null;
        }
      }
    },

    /** [lat, lon, wall bottom, ground] of every baked building standing, for a test. */
    footings() {
      const out = [];
      for (const area of areas.values()) {
        if (!area.primitive || !area.feet) continue;
        for (let i = 0; i < area.feet.length; i += 4) out.push(Array.from(area.feet.subarray(i, i + 4)));
      }
      return out;
    },

    get loaded() {
      const loaded = [...areas.values()]
        .filter((a) => a.primitive)
        .map((a) => `${a.id}: ${a.count} gebouwen, ${a.planting?.planted ?? 0} bomen, `
          + `${a.windowCount ?? 0} ramen`);
      if (dutch) loaded.unshift('PDOK 3D-gebouwen (heel NL)');
      return loaded;
    },
  };
}
