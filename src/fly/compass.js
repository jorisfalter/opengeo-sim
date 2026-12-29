// North as the cockpit has it.
//
// The world, the map and the flight model are kept in true bearings, and so
// were the heading tape, the autopilot's HDG box and the wind until December
// 2026. No aeroplane reads that way. Runway 28 at San Francisco lies on 298
// degrees true: lined up on it a real compass says 285 and this one said 298.
// In Seattle, Boston, Cape Town, São Paulo or Queenstown the number on the
// glass was twelve to twenty-seven degrees away from the number painted on
// the runway, and the tower's wind with it.
//
// So: true inside, magnetic wherever a pilot reads it, hears it or types it.
// Nothing is flown differently; the numbers change, the directions do not.
// What is in here is the difference between the two (magvar.js has the model
// of the earth's field) and the few ways of writing it down.
//
// Reported winds are in degrees true, from a METAR as from a forecast. A
// controller reads them out magnetic, because that is what the runway is.
import { trueNorthAt, variation } from './magvar.js';

const wrap = (deg) => ((deg % 360) + 360) % 360;

/** A true bearing in degrees as a pilot writes it at `at` ({ lat, lon }): '285'. */
export const compassText = (trueDeg, at) =>
  String(Math.round(wrap(trueDeg - variation(at.lat, at.lon))) % 360).padStart(3, '0');

/** The same weather with its wind by the compass, for reading out. Not for working with. */
export function byCompass(report, lat, lon) {
  if (!report || !Number.isFinite(report.windDeg)) return report;
  // 360, not 000: a wind from the north, and nought is for no wind at all.
  return { ...report, windDeg: Math.round(wrap(report.windDeg - variation(lat, lon))) || 360 };
}

// More than this between two frames is not a compass drifting on the way: it
// is another place, or the line behind which directions are given in true.
const JUMP_DEG = 3;

/** The compass on board: what it is out by, where the aeroplane is now. */
export function createCompass() {
  let error = 0;
  let at = null;
  return {
    /** Degrees, east positive: true minus magnetic. */
    get variation() { return error; },
    /** Whether the numbers are given on true north here. */
    get trueNorth() { return at !== null && trueNorthAt(at.lat, at.lon); },
    /**
     * @returns {number} how far a heading that was set on the old compass has
     *   to be turned to still mean the same way; nought in ordinary flight
     */
    moved(lat, lon) {
      if (at && Math.abs(lat - at.lat) < 0.01 && Math.abs(lon - at.lon) < 0.01) return 0;
      const next = variation(lat, lon);
      const by = at ? error - next : 0;
      at = { lat, lon };
      error = next;
      return Math.abs(by) > JUMP_DEG ? by : 0;
    },
  };
}
