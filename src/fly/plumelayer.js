// The steam over power stations, in the page. plumes.js is the arithmetic
// and says why; air.js draws what this hands it.
//
// One file of 77 kB has every such tower on earth (scripts/build-plumes.mjs). It
// is fetched once the flight is going. The few nearest that are running today
// are kept: each needs the height of the ground it stands on, which is one
// coarse terrain tile, asked for once.
//
// The towers under that steam are drawn here too. Six in seven have no height
// in OpenStreetMap, so the building stream makes them 9 m boxes and the skyline
// leaves them out, and beyond eight kilometres nothing stands at all: the cloud
// hung a hundred metres and more above bare ground. One mesh a station.
import { Cartesian2, Cartographic, sampleTerrain } from 'cesium';

import { asset, fetchData } from '../base.js';
import { PLUMES } from './air.js';
import { inNetherlands } from './buildingtiles.js';
import { mouthOf, nearest, piecesOf, plumeShape, towards, towerProfile, towersOf } from './plumes.js';
import { meshPrimitive, paintedAppearance, stand } from './tanks.js';
import { turned } from './tanktiles.js';

const GROUND_LEVEL = 11; // posts 300 m apart: a station stands on flat ground
const PIECES_EACH = 5; // plumeShape gives no more
const LOOK_S = 4; // how often to ask which are nearest
const LUMPS_UP_MS = 2; // the billows climb while the wind carries them (air.js does that part)
const CONCRETE = [0.70, 0.69, 0.66];
const smooth = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

/**
 * How high the ground is under each of these places, in metres above the
 * ellipsoid. Throws when the terrain has no answer: a tile that did not
 * arrive is not sea level, and taken for it a station stood under the ground
 * in Johannesburg and eighty metres above it in India.
 */
export async function groundsUnder(terrain, places, sample = sampleTerrain) {
  // Not a number until the tile says otherwise; Cesium would start them at 0.
  const points = places.map(({ lat, lon }) => Cartographic.fromDegrees(lon, lat, NaN));
  await sample(terrain, GROUND_LEVEL, points, true); // true: a failed tile is an error
  // One the tile has no answer for stands as high as its neighbour.
  const known = points.find((p) => Number.isFinite(p.height))?.height;
  if (known === undefined) throw new Error('no terrain under the station');
  return points.map((p) => (Number.isFinite(p.height) ? p.height : known));
}

/**
 * @param {import('cesium').Viewer} viewer
 * @param {object} o
 * @param {() => (object|null)} o.air   sky.js' `air`, or null where it cannot run
 * @param {number} [o.most]             plumes at once
 * @param {boolean} [o.all]             every tower steams, whatever the day (`?plumes=2`)
 * @param {() => boolean} [o.build]    whether to stand the towers: not in a world that has them
 * @param {typeof sampleTerrain} [o.sample]
 * @param {() => number} [o.day]        days since 1970
 */
export function createPlumes(viewer, {
  air, most = 4, all = false, build = () => true, sample = sampleTerrain, day = () => Math.floor(Date.now() / 86400000),
}) {
  const count = Math.min(most, Math.floor(PLUMES / PIECES_EACH));
  let enabled = true;
  let rows = null;
  let asked = false;
  /** @type {Map<number, number[]|null>} the ground under each tower of a row; null while asked */
  const grounds = new Map();
  const missed = new Map(); // how often the terrain had no answer, by row
  let picked = [];
  let lookedAt = -Infinity;
  let last = null;
  let clock = 0;
  let drawn = [];
  let pieces = [];

  /** @type {Map<number, object>} the towers that stand, by row */
  const standing = new Map();
  const light = new Cartesian2(1, 0);
  let paint = null;

  const fell = (index) => {
    if (!viewer.isDestroyed?.()) viewer.scene.primitives.remove(standing.get(index));
    standing.delete(index);
  };
  const raise = (index, under) => {
    // The Netherlands has them already, in PDOK's buildings.
    if (!build() || standing.has(index) || inNetherlands(rows[index][0], rows[index][1])) return;
    paint ??= paintedAppearance(light);
    const into = { position: [], face: [], colour: [], index: [] };
    towersOf(rows[index]).forEach((tower, i) => stand(into, { ...tower, ground: under[i] },
      turned(towerProfile(tower), (_, shade) => CONCRETE.map((c) => c * shade))));
    standing.set(index, viewer.scene.primitives.add(meshPrimitive(into, paint)));
  };

  const groundOf = (index) => {
    if (grounds.has(index)) return grounds.get(index);
    grounds.set(index, null);
    groundsUnder(viewer.terrainProvider, towersOf(rows[index]), sample)
      .then((under) => { grounds.set(index, under); lookedAt = -Infinity; })
      // Asked again the next time it is among the nearest, but not at once,
      // and each time after a longer while.
      .catch(() => {
        const misses = (missed.get(index) ?? 0) + 1;
        missed.set(index, misses);
        setTimeout(() => grounds.delete(index), 20000 * 2 ** Math.min(misses - 1, 5));
      });
    return null;
  };

  return {
    /**
     * @param {{lat: number, lon: number, alt: number}} me
     * @param {object} o
     * @param {object|null} o.report   weather.js' report: wind, temperature, dew point
     * @param {number} o.seconds       the flight's clock, so a paused plume hangs still
     * @param {number} [o.night]       0 to 1
     * @param {number} [o.light]       what is left of the photograph's own light, for the towers
     */
    update(me, { report = null, seconds = 0, night = 0, light: left = 1 } = {}) {
      light.x = left;
      light.y = night;
      const sky = air();
      if (!sky?.enabled) return;
      if (!enabled) {
        for (const index of [...standing.keys()]) fell(index);
        if (pieces.length) { pieces = []; drawn = []; sky.plumes(pieces); }
        return;
      }
      if (!rows) {
        if (!asked) {
          asked = true;
          fetchData(asset('fly/plumes.json')).then((data) => { rows = data?.plumes ?? []; })
            .catch(() => { setTimeout(() => { asked = false; }, 60000); });
        }
        return;
      }
      // On the flight's own clock: paused, the billows stop climbing.
      const dt = last === null ? 0 : Math.min(1, Math.max(0, seconds - last));
      last = seconds;
      clock += dt;
      const windMs = (report?.windKt ?? 0) * 0.5144;

      if (clock - lookedAt >= LOOK_S) {
        lookedAt = clock;
        picked = nearest(rows, me.lat, me.lon, { most: count, day: day(), all });
        // The base of the deck, as air.js has it: under it the steam stops
        // climbing, and from above it nothing under it is seen.
        const deckM = sky.deckM;
        const hidden = deckM === null ? 0 : smooth(deckM, deckM + 150, me.alt);
        const clouds = [];
        drawn = [];
        for (const index of [...standing.keys()]) if (!picked.some((p) => p.index === index)) fell(index);
        for (const { index, km, weight } of picked) {
          const under = groundOf(index);
          if (under === null) continue;
          raise(index, under);
          const [ground] = under;
          const [lat, lon, mouthM, rimM, , footM] = rows[index];
          // No report (the weather is off, or not in yet): an ordinary day.
          const tempC = report?.tempC ?? 15 - 0.0065 * Math.max(0, ground);
          const shape = plumeShape({ mouthM, rimM, startM: mouthOf(2 * footM) }, {
            tempC, dewC: report?.dewC ?? null, windMs, ceilingM: deckM === null ? null : deckM - ground,
          });
          if (!shape) continue;
          const show = weight * (1 - hidden);
          if (show > 0.01) clouds.push(piecesOf({ lat, lon, groundM: ground, rimM }, shape.points, towards(report?.windDeg, rows[index]), show));
          drawn.push({ lat, lon, km: Math.round(km * 10) / 10, lengthM: shape.lengthM, riseM: Math.round(shape.riseM), cloud: shape.cloud, show });
        }
        // The shader lays each over the one before: the nearest goes last.
        pieces = clouds.reverse().flat();
      }
      sky.plumes(pieces, clock * LUMPS_UP_MS);
    },

    toggle(on) {
      enabled = on ?? !enabled;
      lookedAt = -Infinity;
      return enabled;
    },

    /** What stands, for scripts/ and the console. */
    state() {
      return { on: enabled, towers: rows ? rows.length : null, near: picked.length, pieces: pieces.length, stations: standing.size, plumes: drawn };
    },
  };
}
