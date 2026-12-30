// The steam over power stations, in the page. plumes.js is the arithmetic
// and says why; air.js draws what this hands it.
//
// One file of 47 kB has every such tower on earth (scripts/build-plumes.mjs). It
// is fetched once the flight is going. The few nearest that are running today
// are kept: each needs the height of the ground it stands on, which is one
// coarse terrain tile, asked for once.
import { Cartographic, sampleTerrain } from 'cesium';

import { asset, fetchData } from '../base.js';
import { PLUMES } from './air.js';
import { nearest, piecesOf, plumeShape, towards } from './plumes.js';

const GROUND_LEVEL = 11; // posts 300 m apart: a station stands on flat ground
const PIECES_EACH = 5; // plumeShape gives no more
const LOOK_S = 4; // how often to ask which are nearest
const LUMPS_UP_MS = 2; // the billows climb while the wind carries them (air.js does that part)
const smooth = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

/**
 * @param {import('cesium').Viewer} viewer
 * @param {object} o
 * @param {() => (object|null)} o.air   sky.js' `air`, or null where it cannot run
 * @param {number} [o.most]             plumes at once
 * @param {boolean} [o.all]             every tower steams, whatever the day (`?plumes=2`)
 * @param {typeof sampleTerrain} [o.sample]
 * @param {() => number} [o.day]        days since 1970
 */
export function createPlumes(viewer, {
  air, most = 4, all = false, sample = sampleTerrain, day = () => Math.floor(Date.now() / 86400000),
}) {
  const count = Math.min(most, Math.floor(PLUMES / PIECES_EACH));
  let enabled = true;
  let rows = null;
  let asked = false;
  /** @type {Map<number, number|null>} the ground under a tower; null while asked */
  const grounds = new Map();
  let picked = [];
  let lookedAt = -Infinity;
  let last = null;
  let clock = 0;
  let drawn = [];
  let pieces = [];

  const groundOf = (index) => {
    if (grounds.has(index)) return grounds.get(index);
    grounds.set(index, null);
    const [lat, lon] = rows[index];
    const points = [Cartographic.fromDegrees(lon, lat)];
    Promise.resolve()
      .then(() => sample(viewer.terrainProvider, GROUND_LEVEL, points))
      .then(() => { grounds.set(index, Number.isFinite(points[0].height) ? points[0].height : 0); lookedAt = -Infinity; })
      // Asked again the next time it is among the nearest, but not at once.
      .catch(() => { setTimeout(() => grounds.delete(index), 20000); });
    return null;
  };

  return {
    /**
     * @param {{lat: number, lon: number, alt: number}} me
     * @param {object} o
     * @param {object|null} o.report   weather.js' report: wind, temperature, dew point
     * @param {number} o.seconds       the flight's clock, so a paused plume hangs still
     */
    update(me, { report = null, seconds = 0 } = {}) {
      const sky = air();
      if (!sky?.enabled) return;
      if (!enabled) {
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
        pieces = [];
        drawn = [];
        for (const { index, km, weight } of picked) {
          const ground = groundOf(index);
          if (ground === null) continue;
          const [lat, lon, mouthM, rimM] = rows[index];
          // No report (the weather is off, or not in yet): an ordinary day.
          const tempC = report?.tempC ?? 15 - 0.0065 * Math.max(0, ground);
          const shape = plumeShape({ mouthM, rimM }, {
            tempC, dewC: report?.dewC ?? null, windMs, ceilingM: deckM === null ? null : deckM - ground,
          });
          if (!shape) continue;
          const show = weight * (1 - hidden);
          if (show > 0.01) pieces.push(...piecesOf({ lat, lon, groundM: ground, rimM }, shape.points, towards(report?.windDeg, rows[index]), show));
          drawn.push({ lat, lon, km: Math.round(km * 10) / 10, lengthM: shape.lengthM, riseM: Math.round(shape.riseM), cloud: shape.cloud, show });
        }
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
      return { on: enabled, towers: rows ? rows.length : null, near: picked.length, pieces: pieces.length, plumes: drawn };
    },
  };
}
