// The wind above the weather station.
//
// A METAR is the air ten metres over one aerodrome. weather.js carries that
// up through the boundary layer — stronger and veered by six hundred metres —
// and until this existed it stopped there: at any height above that the wind
// was the windsock times 1.8, for ever. Measured on the night this was
// written, over Schiphol: 17 kt on the ground, so 33 kt drawn at every level,
// against 51 kt at 10,000 ft and 109 kt at 30,000 ft in the forecast. The jet
// stream was simply not in the simulator, and neither was a calm morning
// under a hundred knots of it.
//
// So this asks the forecast model for the wind at the standard pressure
// levels, for where the aeroplane is, and hands weather.js the wind at the
// aeroplane's own height to blend into above the boundary layer. One request
// per eighty kilometres flown or half an hour, to the service the model
// weather and the snow already come from (Open-Meteo, CC BY 4.0, credited on
// the glass by snow.js's line).
//
// No Cesium and no DOM in here, so scripts/test-aloft.mjs can run it in Node.

export const ALOFT_API = 'https://api.open-meteo.com/v1/forecast';

// The levels asked for, with the height each one is at in the standard
// atmosphere. The real height of a pressure surface wanders a couple of
// hundred metres either side of that with the weather, which is nothing
// against the kilometres between two levels — and asking for it as well
// would make this a third bigger for the service to answer.
export const ALOFT_LEVELS = [
  [925, 762],
  [850, 1457],
  [700, 3012],
  [600, 4206],
  [500, 5574],
  [400, 7185],
  [300, 9164],
  [250, 10363],
  [200, 11784],
  [150, 13608],
  [100, 16180],
];
// And where airliners cruise, how cold and how damp it is: that decides
// whether they leave a trail and how long it stays (contrails.js).
const TRAIL_HPA = [400, 300, 250, 200, 150];

// The model makes a new hour every hour and the wind at height changes over
// hundreds of kilometres, not tens: an airliner crosses eighty in about six
// minutes, which keeps a cruise to ten requests an hour.
const FRESH_MS = 30 * 60 * 1000;
const MOVED_M = 80000;
// After an attempt, however it ended, not again within this.
const RETRY_MS = 60 * 1000;
const FETCH_MS = 12000;

const DEG = Math.PI / 180;
const M_PER_DEG = 111320;
const num = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null);
const metres = (a, b) => {
  // The short way round: a degree either side of the date line is two apart.
  const dLon = ((((a.lon - b.lon + 180) % 360) + 360) % 360) - 180;
  return Math.hypot((a.lat - b.lat) * M_PER_DEG, dLon * M_PER_DEG * Math.cos(((a.lat + b.lat) / 2) * DEG));
};

export const aloftUrl = (lat, lon) =>
  `${ALOFT_API}?latitude=${lat.toFixed(2)}&longitude=${lon.toFixed(2)}&current=` +
  ALOFT_LEVELS.map(([hpa]) => `wind_speed_${hpa}hPa,wind_direction_${hpa}hPa`).join(',') +
  TRAIL_HPA.map((hpa) => `,temperature_${hpa}hPa,relative_humidity_${hpa}hPa`).join('') +
  '&wind_speed_unit=kn';

/**
 * The service's answer as a profile: one entry per level that has a wind,
 * lowest first, as the velocity of the air (north and east, in knots — the
 * same sign as weather.js's `vector`, so a wind *from* the west has a
 * positive east). The levels airliners cruise at also have `tempC` and `rh`
 * (over water, 0 to 1), null where the answer lacks them. Null when fewer than two levels came back, because one
 * level is not a profile.
 */
export function profileFrom(data) {
  const current = data?.current;
  if (!current) return null;
  const levels = [];
  for (const [hpa, altM] of ALOFT_LEVELS) {
    const kt = num(current[`wind_speed_${hpa}hPa`]);
    const deg = num(current[`wind_direction_${hpa}hPa`]);
    if (kt === null || deg === null || kt < 0) continue;
    const damp = num(current[`relative_humidity_${hpa}hPa`]);
    levels.push({
      hpa, altM, north: -Math.cos(deg * DEG) * kt, east: -Math.sin(deg * DEG) * kt,
      tempC: num(current[`temperature_${hpa}hPa`]), rh: damp === null ? null : damp / 100,
    });
  }
  return levels.length >= 2 ? levels : null;
}

/**
 * The wind at a height above the sea, from a profile.
 *
 * Between two levels the two velocities are mixed, not the two directions:
 * 350° and 010° then meet at north instead of at south. Below the lowest
 * level and above the highest it is that level's wind.
 */
export function windAt(profile, mslM) {
  if (!profile?.length || !Number.isFinite(mslM)) return null;
  let north;
  let east;
  const last = profile[profile.length - 1];
  if (mslM <= profile[0].altM) ({ north, east } = profile[0]);
  else if (mslM >= last.altM) ({ north, east } = last);
  else {
    let i = 1;
    while (profile[i].altM < mslM) i += 1;
    const below = profile[i - 1];
    const above = profile[i];
    const t = (mslM - below.altM) / (above.altM - below.altM);
    north = below.north + (above.north - below.north) * t;
    east = below.east + (above.east - below.east) * t;
  }
  const kt = Math.hypot(north, east);
  return { north, east, kt, deg: kt < 0.01 ? 0 : (Math.atan2(-east, -north) / DEG + 360) % 360 };
}

/**
 * No wind arrives all at once.
 *
 * With a jet stream in it, the wind can change by a hundred knots between two
 * frames: the forecast answers a few seconds into a flight that began at
 * cruise, or somebody presses Wind on or off up there. The aeroplane has its
 * speed over the ground and keeps it, so all of that comes off the airspeed
 * in one frame. So a step in the steady wind is taken out as it happens and
 * let back in at EASE_KT_S, which an autothrottle can follow. Whatever
 * changes smoothly — a climb, a gust, a bump — goes through untouched, and
 * on the ground everything does.
 */
const STEP_KT = 2;
const EASE_KT_S = 1.5;
export function createEase() {
  let last = { north: 0, east: 0 };
  let owed = { north: 0, east: 0 };
  return {
    /** Put somewhere else: the flight model starts again in still air. */
    reset() {
      last = { north: 0, east: 0 };
      owed = { north: 0, east: 0 };
    },
    /** `wind` is what weather.js's `vector` answers; null is still air. */
    apply(wind, dt, onGround = false) {
      const kt = wind?.kt ?? 0;
      const from = (wind?.deg ?? 0) * DEG;
      const north = -Math.cos(from) * kt;
      const east = -Math.sin(from) * kt;
      if (onGround) owed = { north: 0, east: 0 };
      else {
        if (Math.hypot(north - last.north, east - last.east) > STEP_KT) {
          owed = { north: owed.north + last.north - north, east: owed.east + last.east - east };
        }
        const size = Math.hypot(owed.north, owed.east);
        const left = size > 0 ? Math.max(0, size - EASE_KT_S * dt) / size : 0;
        owed = { north: owed.north * left, east: owed.east * left };
      }
      last = { north, east };
      if (!owed.north && !owed.east) return wind;
      const n = north + owed.north;
      const e = east + owed.east;
      return {
        ...wind,
        north: (wind?.north ?? 0) + owed.north,
        east: (wind?.east ?? 0) + owed.east,
        down: wind?.down ?? 0,
        kt: Math.hypot(n, e),
        deg: (Math.atan2(-e, -n) / DEG + 360) % 360,
      };
    },
  };
}

export function createAloft() {
  let profile = null;
  let place = 0;
  let at = null;
  let fetchedAt = -Infinity;
  let triedAt = -Infinity;
  let busy = false;

  /**
   * Ask again if it is time to. Safe to call every few seconds: it answers
   * from what it has unless that is half an hour old or eighty kilometres
   * behind, and never asks twice in a minute. A request that fails leaves the
   * profile it had, which is nearer the truth than no wind at height at all.
   */
  async function refresh(lat, lon) {
    const now = Date.now();
    if (busy || now - triedAt < RETRY_MS) return profile;
    if (profile && now - fetchedAt < FRESH_MS && metres(at, { lat, lon }) < MOVED_M) return profile;
    busy = true;
    triedAt = now;
    const asked = place;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_MS);
    try {
      const response = await fetch(aloftUrl(lat, lon), { signal: controller.signal });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const next = profileFrom(await response.json());
      if (next && asked === place) {
        profile = next;
        at = { lat, lon };
        fetchedAt = Date.now();
      }
    } catch (error) {
      console.warn('wind aloft', error?.message ?? error);
    } finally {
      clearTimeout(timer);
      busy = false;
    }
    return profile;
  }

  return {
    refresh,
    /**
     * The aeroplane has been put down somewhere else. Another continent's
     * jet stream is worse than none, so a profile from far away is dropped,
     * an answer still on its way is ignored, and the next tick may ask.
     */
    moved(lat, lon) {
      if (at && metres(at, { lat, lon }) < MOVED_M) return;
      place += 1;
      profile = null;
      at = null;
      triedAt = -Infinity;
    },
    get profile() {
      return profile;
    },
    /** The wind at a height above the sea, or null while there is no profile. */
    at: (mslM) => windAt(profile, mslM),
  };
}
