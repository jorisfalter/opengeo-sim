// The lights on and in front of a runway.
//
// The PAPI next door tells you whether you are on the path. These tell you
// where the runway is at all, which is the question that comes first and
// which this simulator could not answer in anything but perfect visibility:
// with the fog turned up to the 2,000 m a real METAR reports, a 45 m strip of
// grey asphalt on grey ground is invisible until it is too late to use it.
// That is what approach lighting is for, and it is the oldest piece of
// aviation infrastructure there is.
//
// What is drawn, per runway in use:
//
//   - **Edge lights**, white, every 60 m down both sides. Yellow over the
//     last 600 m, as they are in life, which is the only warning you get that
//     the runway is running out.
//   - **A threshold bar**, green, across the landing threshold — the colour
//     that says "start here", and the one thing on the field that is unlike
//     anything else on it.
//   - **An end bar**, red, across the far end.
//   - **Approach lights** on the extended centreline, white, every 30 m for
//     420 m before the threshold, with a crossbar at 300 m. A real ALSF or
//     CALVERT is a far more elaborate thing than this; a centreline and one
//     bar is the part that does the work, which is telling you where the
//     centreline is and how far out you are.
//
// Drawn as points rather than as geometry for the reason papi.js draws points:
// a light is a light at any range, and a 30 cm lamp housing five kilometres
// away is a thousandth of a pixel.
//
// Which runways have any of this is OurAirports' `lighted` flag, the same
// published fact the PAPI uses — ten thousand runways of thirty-nine
// thousand. A field without it gets nothing, and on a grass strip in daylight
// that is exactly right.
import {
  Cartesian3,
  Cartographic,
  Color,
  DistanceDisplayCondition,
  NearFarScalar,
  PointPrimitiveCollection,
  sampleTerrainMostDetailed,
} from 'cesium';

const M = 111320;
const DEG = Math.PI / 180;
// Spacings, in metres. The real figures: runway edge lights at most 60 m
// apart, approach centreline lights at 30, the crossbar 300 m from the
// threshold.
const EDGE_STEP = 60;
const APPROACH_STEP = 30;
const APPROACH_RUN = 420;
const CROSSBAR_AT = 300;
const CROSSBAR_HALF = 15;
// The last 600 m of edge lights are yellow on a runway longer than 1,800 m.
const CAUTION_ZONE = 600;
const CAUTION_MIN_LENGTH = 1800;
// Beyond this there is no point having put them there, and installing them
// costs a terrain probe.
const RANGE_M = 45000;
const LAMP_HEIGHT = 0.35;

// Measured against the real thing rather than chosen: edge lights are a cold
// white, the threshold a signal green, the end a signal red, the caution
// zone amber.
const WHITE = Color.fromCssColorString('#fff6e2');
const GREEN = Color.fromCssColorString('#2bff7a');
const RED = Color.fromCssColorString('#ff2b16');
const AMBER = Color.fromCssColorString('#ffc14d');

const offset = (point, course, along, across) => {
  const rad = course * DEG;
  const n = Math.cos(rad) * along - Math.sin(rad) * across;
  const e = Math.sin(rad) * along + Math.cos(rad) * across;
  return {
    lat: point.lat + n / M,
    lon: point.lon + e / (M * Math.cos(point.lat * DEG)),
  };
};

/**
 * Every lamp for one runway, as positions in the runway's own frame.
 *
 * `along` is metres from the landing threshold, positive down the runway and
 * negative out in front of it; `across` is metres right of the centreline.
 * Keeping them in this frame rather than in degrees is what makes the whole
 * thing readable — a crossbar is "300 m out, 15 m either side" and not two
 * pages of trigonometry.
 */
function lampsFor(approach) {
  const out = [];
  const half = Math.max(9, approach.widthM / 2);
  const displaced = approach.displacedM ?? 0;
  // The pavement starts behind the threshold when the threshold is displaced.
  const start = -displaced;
  const finish = approach.lengthM - displaced;
  const caution = approach.lengthM >= CAUTION_MIN_LENGTH ? finish - CAUTION_ZONE : finish;

  for (let along = start; along <= finish + 1; along += EDGE_STEP) {
    const colour = along >= caution ? AMBER : WHITE;
    out.push({ along, across: -half, colour });
    out.push({ along, across: half, colour });
  }
  // The bars, seven lamps across each, which is what makes them read as a bar
  // rather than as two more edge lights.
  for (let i = 0; i < 7; i += 1) {
    const across = -half + (i * (half * 2)) / 6;
    out.push({ along: 0, across, colour: GREEN });
    out.push({ along: finish, across, colour: RED });
  }
  // In front of the threshold.
  for (let along = -APPROACH_STEP; along >= -APPROACH_RUN; along -= APPROACH_STEP) {
    out.push({ along, across: 0, colour: WHITE });
  }
  for (let i = -2; i <= 2; i += 1) {
    if (i === 0) continue;
    out.push({ along: -CROSSBAR_AT, across: (i * CROSSBAR_HALF) / 2, colour: WHITE });
  }
  return out;
}

export function createLights(viewer, terrain) {
  const points = viewer.scene.primitives.add(new PointPrimitiveCollection());
  let key = null;
  let installing = null;
  let retryAt = 0;
  let enabled = true;
  let count = 0;

  const clear = () => {
    points.removeAll();
    key = null;
    count = 0;
  };

  /**
   * Puts the lamps on the ground.
   *
   * Three terrain probes, not one per lamp. A runway is flat or evenly
   * sloped — that is what a runway *is* — so the height is taken at the
   * threshold, the middle and the far end and interpolated along it. A
   * hundred probes would buy a hundred samples of the same straight line, and
   * at a field with a flat platform under it (see field.js) they would also
   * disagree with the platform the wheels are touching.
   */
  async function install(approach) {
    const wanted = `${approach.ident}/${approach.runway}`;
    key = wanted;
    const displaced = approach.displacedM ?? 0;
    const stations = [-displaced, approach.lengthM / 2 - displaced, approach.lengthM - displaced];
    const probes = stations.map((along) => {
      const spot = offset(approach, approach.course, along, 0);
      return Cartographic.fromDegrees(spot.lon, spot.lat);
    });
    try {
      await sampleTerrainMostDetailed(terrain, probes);
    } catch {
      // Nothing to stand on yet.
    }
    if (key !== wanted) return;
    if (!probes.every((probe) => Number.isFinite(probe.height))) {
      key = null;
      retryAt = performance.now() + 2000;
      return;
    }
    const heights = probes.map((probe) => probe.height);
    const heightAt = (along) => {
      const t = (along - stations[0]) / (stations[2] - stations[0] || 1);
      // Linear through the two ends; the middle probe is only used to catch a
      // runway the terrain model has a hump over, by averaging it in.
      const straight = heights[0] + (heights[2] - heights[0]) * t;
      const bulge = heights[1] - (heights[0] + heights[2]) / 2;
      return straight + bulge * Math.max(0, 1 - Math.abs(2 * t - 1)) * 0.5;
    };

    points.removeAll();
    for (const lamp of lampsFor(approach)) {
      const spot = offset(approach, approach.course, lamp.along, lamp.across);
      points.add({
        position: Cartesian3.fromDegrees(spot.lon, spot.lat, heightAt(lamp.along) + LAMP_HEIGHT),
        color: lamp.colour,
        pixelSize: 6,
        outlineWidth: 0,
        // Smaller than the PAPI's eight pixels, because there are a hundred
        // of them and at two miles they must read as two converging rows
        // rather than as a white smear.
        scaleByDistance: new NearFarScalar(400, 1.2, 18000, 0.45),
        translucencyByDistance: new NearFarScalar(12000, 1, 26000, 0.3),
        distanceDisplayCondition: new DistanceDisplayCondition(0, 28000),
      });
    }
    count = points.length;
  }

  return {
    get enabled() {
      return enabled;
    },
    /** How many lamps are on the ground, for the checks in scripts/. */
    get count() {
      return count;
    },
    get runway() {
      return key;
    },

    toggle() {
      enabled = !enabled;
      if (!enabled) clear();
      return enabled;
    },

    /**
     * Throw the lamps away and lay them again on the next frame, because the
     * runway moved. They are installed once per runway and keyed on its
     * name, and when field.js corrects the geometry from OpenStreetMap the
     * name is the one thing that does not change — so without this the lamps
     * stay lying across the grass beside the asphalt, which is exactly what
     * was reported at Twente.
     */
    forget() {
      clear();
      retryAt = 0;
    },

    /** Called every frame with the approach in use, or null when there is none. */
    update(approach, aircraft) {
      if (!enabled) return;
      if (!approach || approach.lighted === false) {
        if (key) clear();
        return;
      }
      const scale = Math.cos(aircraft.lat * DEG);
      const away = Math.hypot(
        (approach.lat - aircraft.lat) * M,
        (approach.lon - aircraft.lon) * M * scale,
      );
      if (away > RANGE_M) {
        if (key) clear();
        return;
      }
      const wanted = `${approach.ident}/${approach.runway}`;
      if (wanted === key) return;
      if (installing || performance.now() < retryAt) return;
      installing = install(approach).finally(() => {
        installing = null;
      });
    },

    destroy() {
      viewer.scene.primitives.remove(points);
    },
  };
}
