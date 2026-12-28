// The air is not smooth: thermals under the sun, and what is inside a cloud.
//
// weather.js knows the bumps the wind makes over the ground, and on a day
// without much wind that is next to nothing: 0.016 g in the PC-24 with eight
// knots on the windsock, which nobody can feel. But the bumps a passenger
// remembers are not the wind's. They are the sunny afternoon under the
// cumulus, which goes quiet the moment you climb out of the top of it, and
// the inside of the cumulus itself.
//
// Both follow from what is already here: how high the sun is, how much cloud
// is in its way, how high the base of that cloud is, whether there is sea
// below, and whether the aeroplane is in a cloud that is really drawn. So it
// is the same everywhere on earth and nothing is fetched for it.
//
// No Cesium in here: scripts/test-bumps.mjs flies it without a browser.

const DEG = Math.PI / 180;
const FT = 0.3048;
const KT = 0.514444;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// Rms of the up and down inside a cloud, in knots. Not measured here but
// chosen: a small cumulus is the edge of moderate, a level sheet is a shiver,
// and a thunderstorm is a place to stay out of.
const IN_CLOUD_KT = { heap: 3.2, broken: 2, sheet: 0.9, shower: 4, storm: 5.5 };
// How big the eddies in a cloud are; with the speed, how quickly they pass.
const CLOUD_EDDY_M = 150;
// The last metres of a landing are left as they were: how hard you touch down
// should be your doing, and the wind's own bumps are there already. The thermals come
// in slowly above that, which is gentler than they are: with all of it from
// 150 m the autopilot ended an A380's approach at twice its sink rate.
const QUIET_BELOW_M = 30;
const CLOUD_FROM_M = 150;
const THERMALS_FROM_M = 600;
// In and out of a cloud, on and off a coast: not between two frames.
const EASE_S = 1.5;
const COAST_S = 8;
// Water is level and land is not, not to ten centimetres over half a
// kilometre. The heights are above the ellipsoid, which the sea leaves by
// some five centimetres a kilometre, so this is a range and not a height.
const LEVEL_M = 0.1;
const LEVEL_STEP_M = 100;
const LEVEL_STEPS = 6;

/**
 * How far up the ground's warmth stirs the air, in metres above the ground:
 * to the base of the low cloud, which is where it condenses. Without low
 * cloud, to where it would have: 125 m for every degree between the
 * temperature and the dew point.
 */
export function mixedDepth(report, groundM) {
  const low = (report?.cloudsFt ?? []).filter((c) => c.baseFt > 0 && c.baseFt < 6500).map((c) => c.baseFt);
  const spread = Number.isFinite(report?.tempC) && Number.isFinite(report?.dewC) ? report.tempC - report.dewC : 9;
  const field = report?.elevM ?? groundM;
  const top = low.length ? field + Math.min(...low) * FT - groundM : 125 * spread;
  return clamp(top, 400, 3000);
}

const OKTAS = { FEW: 0.2, SCT: 0.45, BKN: 0.75, OVC: 1 };

/**
 * How fast the thermals go, in m/s: Deardorff's convective velocity scale,
 * (g/T · depth · heat)^(1/3). A quarter of the sunlight that gets through
 * warms the air; what is left of a low winter sun after that goes into
 * nothing at all, and at night there are none.
 */
export function thermalSpeed({ sunDeg, report, depthM, snow = 0 }) {
  const cover = Math.max(0, ...(report?.cloudsFt ?? []).map((c) => OKTAS[c.cover] ?? 0), report?.cloudsFt?.length ? 0 : OKTAS[report?.cover] ?? 0);
  const sun = 1000 * Math.max(0, Math.sin((sunDeg ?? 0) * DEG)) * (1 - 0.75 * cover ** 3.4);
  const heat = Math.max(0, 0.25 * sun * (1 - 0.8 * clamp(snow, 0, 1)) - 30) / 1200;
  return Math.cbrt((9.81 / 290) * depthM * heat);
}

/** What sort of cloud this is to fly through, by the layer the aeroplane is in. */
export function cloudKind(report, mslM) {
  // `VCTS` and `VCSH` are somewhere else, as weather.js has it for the rain.
  const here = String(report?.wx ?? '').split(/\s+/).filter((group) => !group.startsWith('VC'));
  if (here.some((group) => group.includes('TS'))) return 'storm';
  const field = report?.elevM ?? 0;
  const layers = (report?.cloudsFt?.length ? report.cloudsFt : [{ cover: report?.cover, baseFt: 4000 }])
    .filter((c) => field + c.baseFt * FT < mslM + 60).sort((a, b) => b.baseFt - a.baseFt);
  const layer = layers[0];
  if (!layer?.cover || layer.baseFt >= 6500 || layer.cover === 'OVC') return 'sheet';
  if (here.some((group) => group.includes('SH'))) return 'shower';
  return layer.cover === 'BKN' ? 'broken' : 'heap';
}

/** Rms up-and-down and sideways of the thermals at a height, in knots. */
export function thermalsAt(aglM, depthM, wStar) {
  const h = aglM / depthM;
  if (!(h > 0) || h >= 1.1) return { w: 0, u: 0 };
  // Lenschow's profile through a mixed layer, ended at its top.
  const w = 1.34 * Math.cbrt(h) * Math.max(0, 1 - 0.8 * h) * wStar;
  const share = smooth(QUIET_BELOW_M, THERMALS_FROM_M, aglM) * (1 - smooth(0.95, 1.1, h));
  return { w: (w * share) / KT, u: (0.59 * wStar * share) / KT };
}

export function createBumps({ random = Math.random } = {}) {
  const noise = () => (random() + random() + random() - 1.5) * 2; // unit variance
  const air = { n: 0, e: 0, d: 0 };
  let cloud = 0; // 0 clear, 1 in it
  let kind = 'heap';
  let land = 1; // 0 over water
  let grounds = []; // the last heights of the ground, one every LEVEL_STEP_M
  let gone = LEVEL_STEP_M;
  let felt = 0;

  const overWater = (groundM, metres) => {
    gone += metres;
    if (gone >= LEVEL_STEP_M) {
      gone = 0;
      grounds.push(groundM);
      if (grounds.length > LEVEL_STEPS) grounds.shift();
    }
    return grounds.length === LEVEL_STEPS && Math.max(...grounds) - Math.min(...grounds) < LEVEL_M;
  };

  return {
    /** How rough it is, in knots rms, for the panel. */
    get kt() { return felt; },

    /**
     * What to add to the wind, in knots north, east and down.
     *
     * @param {object} o
     * @param {number} o.dt       seconds of flight
     * @param {number} o.aglM     above the ground
     * @param {number} o.groundM  the ground under it, above the ellipsoid
     * @param {number} o.mslM     above the sea
     * @param {number} o.speedMs  through the air
     * @param {object} o.report   the weather
     * @param {number} o.sunDeg   the sun's height
     * @param {boolean} o.inCloud whether the aeroplane is in a cloud
     * @param {number} [o.snow]   how much of the ground is white, 0 to 1
     */
    step({ dt, aglM, groundM, mslM, speedMs, report, sunDeg, inCloud, snow = 0 }) {
      // One bad frame would stay in the running values below for good.
      if (![dt, aglM, groundM, mslM, speedMs].every(Number.isFinite)) return { north: 0, east: 0, down: 0 };
      const wet = overWater(groundM, speedMs * dt);
      land += ((wet ? 0 : 1) - land) * (1 - Math.exp(-dt / COAST_S));
      if (inCloud) kind = cloudKind(report, mslM);
      cloud += ((inCloud ? 1 : 0) - cloud) * (1 - Math.exp(-dt / EASE_S));

      const depthM = mixedDepth(report, mslM - aglM);
      const heat = thermalsAt(aglM, depthM, thermalSpeed({ sunDeg, report, depthM, snow }) * land);
      const inside = IN_CLOUD_KT[kind] * cloud * smooth(QUIET_BELOW_M, CLOUD_FROM_M, aglM);
      const w = Math.hypot(heat.w, inside);
      const u = Math.hypot(heat.u, inside);
      felt = w;

      // The eddies of a thermal are as wide as it is high; the faster you go
      // the sooner you are through one, which is why speed makes it rougher.
      const eddyM = inside > heat.w ? CLOUD_EDDY_M : clamp(0.2 * Math.sqrt(aglM * depthM), 60, 400);
      const decay = Math.exp((-dt * Math.max(20, speedMs)) / eddyM);
      const kick = Math.sqrt(1 - decay * decay);
      for (const axis of ['n', 'e', 'd']) air[axis] = air[axis] * decay + noise() * kick;
      return { north: air.n * u, east: air.e * u, down: air.d * w };
    },
  };
}
