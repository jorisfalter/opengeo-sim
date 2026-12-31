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
//     900 m before the threshold, with a crossbar at 300 m — on a paved
//     runway of 1,800 m or more only, because that is where they are in life
//     (`hasApproachLights` in runwaylamps.js, measured there). A club strip
//     has its edge lights and its bars and nothing out in the fields.
//     Each station is a bar of five lamps, as it is in life.
//   - **Centreline and touchdown lights**, at an airport with the airline
//     traffic for them: a line down the middle that turns red towards the
//     end, a white carpet over the first 900 m, and red rows either side of
//     the last of the approach (`runwaySystem` in runwaylamps.js).
//   - **Sequenced flashers** over the outer 600 m of that, where there is
//     one: a strobe at every station from 300 m out to 900 m, firing in turn
//     from the far end inwards, twice a second. Pilots call it the rabbit.
//     On a dark approach it is the first thing you see — a white ball running
//     in towards the field, kilometres before the runway itself is anything
//     at all — and it is the one part of an aerodrome that cannot be drawn
//     as a still picture, which is why it was missing until now.
//   - **Halos**, in murk. A lamp seen through two kilometres of mist is not
//     a point but a point inside a glow, and the size of that glow is how a
//     pilot judges, without thinking about it, how thick the air is. The
//     same figure decides how far out the lamps are visible at all: in
//     2,000 m they have to arrive late, or the approach lighting is doing
//     the one thing it must never do, which is lie about the weather.
//   - **Almost none of it, by day.** All of the above is what a runway shows
//     after dark or in murk. In clear sunshine the edge lights, the bars and
//     the strobes go out entirely and the approach centreline is left at its
//     day setting, because that is what you see from the air: sunlit
//     concrete, markings, and a PAPI. The arithmetic is `lampGlow`.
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

import {
  runwayEdges,
  flasherLit,
  lampGlow,
  murkOf,
  murkRange,
  runwayLamps,
  runwaySystem,
  FINE_RANGE_M,
  HALO_MAX_ALPHA,
  HALO_PIXELS,
  LAMP_RANGE_M,
  RANGE_M,
  STEADY,
} from './runwaylamps.js';
import { airportsReady, nearestAirports } from './airports.js';
import { approachEnds } from './approach.js';

const M = 111320;
const DEG = Math.PI / 180;
const LAMP_HEIGHT = 0.35;

// Measured against the real thing rather than chosen: edge lights are a cold
// white, the threshold a signal green, the end a signal red, the caution
// zone amber. A xenon strobe is bluer and far brighter than a filament edge
// light, and drawing it the same warm white is what makes a still of the
// rabbit read as more approach lights rather than as flashbulbs.
const COLOURS = {
  white: Color.fromCssColorString('#fff6e2'),
  green: Color.fromCssColorString('#2bff7a'),
  red: Color.fromCssColorString('#ff2b16'),
  amber: Color.fromCssColorString('#ffc14d'),
  flash: Color.fromCssColorString('#ffffff'),
};

const offset = (point, course, along, across) => {
  const rad = course * DEG;
  const n = Math.cos(rad) * along - Math.sin(rad) * across;
  const e = Math.sin(rad) * along + Math.cos(rad) * across;
  return {
    lat: point.lat + n / M,
    lon: point.lon + e / (M * Math.cos(point.lat * DEG)),
  };
};

// The closely packed lamps are smaller and shrink sooner: a runway three miles
// off is a dozen pixels wide and has to keep its two edges.
const FINE_SIZE = 4;
const FINE_SCALE = new NearFarScalar(150, 1.1, 4000, 0.4);

// The selected runway has directional signals. For the other lighted strips
// in sight keep just two steady white rows, without implying a landing
// direction. Use only terrain already drawn by the viewer.
export function nearbyRunways(aircraft, active, reach) {
  const strips = [];
  // nearestAirports memoises each radius. Keep it fixed as visibility
  // varies, then allow for a threshold nearer than the airport reference.
  const scale = Math.cos(aircraft.lat * DEG);
  for (const field of nearestAirports(aircraft.lat, aircraft.lon, 60, LAMP_RANGE_M / 1000)) {
    const away = M * Math.hypot(field.lat - aircraft.lat, (field.lon - aircraft.lon) * scale);
    if (away > reach + 4000) break;
    for (const end of approachEnds(field, 0)) {
      if (!end.low || !end.lighted) continue;
      if (field.ident === active?.ident && end.pair === active.pair) continue;
      strips.push(end);
      if (strips.length === 12) return strips;
    }
  }
  return strips;
}

function createEdges(viewer) {
  const { globe, primitives } = viewer.scene;
  const points = primitives.add(new PointPrimitiveCollection());
  const scale = new NearFarScalar(400, 1, 18000, 0.4);
  const strips = new Map();
  let lamps = [];
  let next = 0;
  let selected;
  let reach = 0;
  let alpha = -1;
  let cursor = 0;
  let refresh = 0;

  function clear() {
    strips.clear();
    lamps = [];
    points.removeAll();
    next = cursor = refresh = 0;
    alpha = -1;
  }

  function update(active, aircraft, sky, now) {
    const visibility = sky?.visibility ?? 60000;
    const glow = sky ? lampGlow(visibility, sky.night ?? 0) : STEADY;
    const range = murkRange(LAMP_RANGE_M, visibility);
    if (!glow.runway || !airportsReady() || aircraft.agl > range || !globe?.show) {
      if (strips.size) clear();
      return;
    }
    const key = active && active.ident + '/' + active.pair;
    if (now >= next || key !== selected || Math.abs(range - reach) > 250) {
      const wanted = new Map(nearbyRunways(aircraft, active, range)
        .map(end => [end.ident + '/' + end.pair, end]));
      let changed = false;
      for (const [id, row] of strips) {
        if (wanted.has(id)) continue;
        for (const { point } of row) points.remove(point);
        strips.delete(id);
        changed = true;
      }
      for (const [id, end] of wanted) {
        if (strips.has(id)) continue;
        strips.set(id, runwayEdges(end).map(lamp => {
          const spot = offset(end, end.course, lamp.along, lamp.across);
          const place = Cartographic.fromDegrees(spot.lon, spot.lat);
          const point = points.add({
            position: Cartesian3.fromRadians(place.longitude, place.latitude),
            show: false,
            pixelSize: FINE_SIZE,
            scaleByDistance: scale,
          });
          return { place, point };
        }));
        changed = true;
      }
      if (changed) {
        lamps = [...strips.values()].flat();
        cursor = refresh = 0;
        alpha = -1;
      }
      next = now + 3000;
      selected = key;
    }
    if (Math.abs(glow.runway - alpha) > 0.01 || Math.abs(range - reach) > 250) {
      reach = range;
      alpha = glow.runway;
      const color = COLOURS.white.withAlpha(alpha);
      const fade = new NearFarScalar(reach * 0.62, 1, reach, 0);
      for (const { point } of lamps) {
        point.color = color;
        point.translucencyByDistance = fade;
      }
    }

    // Follow the displayed mesh as finer tiles arrive, even on a hump or
    // cross slope. getHeight is a local ray cast, so spread it over frames.
    if (!lamps.length || now < refresh) return;
    const stop = Math.min(cursor + 8, lamps.length);
    const deadline = performance.now() + 1;
    do {
      const { place, point } = lamps[cursor++];
      const height = globe.getHeight(place);
      point.show = Number.isFinite(height);
      if (point.show && place.height !== height + LAMP_HEIGHT) {
        place.height = height + LAMP_HEIGHT;
        point.position = Cartesian3.fromRadians(place.longitude, place.latitude, place.height);
      }
    } while (cursor < stop && performance.now() < deadline);
    if (cursor === lamps.length) {
      cursor = 0;
      refresh = now + 1000;
    }
  }
  return { update, clear, destroy: () => primitives.remove(points) };
}

/**
 * @param {(ident: string) => number|null} [routesAt]  how many airline routes
 *   leave an airport, null while that is not known. Without it no runway has
 *   centreline or touchdown lights.
 */
export function createLights(viewer, terrain, { routesAt = () => null, sample = sampleTerrainMostDetailed } = {}) {
  const edges = createEdges(viewer);
  const points = viewer.scene.primitives.add(new PointPrimitiveCollection());
  let key = null;
  let laid = null; // the system the lamps on the ground were laid for
  let installing = null;
  let retryAt = 0;
  let enabled = true;
  let count = 0;
  // The lamps that have to be told something every frame: the strobes, and
  // the glow around every steady lamp. Kept as plain arrays of primitive
  // handles, because walking a PointPrimitiveCollection and asking each
  // point what it is would be the same work done again sixty times a second.
  let flashers = [];
  let halos = [];
  // The steady lamps, with the two things the hour of the day decides for
  // them: which opacity floor they have (an approach light has a day
  // setting, an edge light does not) and how big they are drawn.
  let lamps = [];
  let fines = []; // those of them that stand metres apart
  let murk = { halo: -1, reach: -1 };
  let glow = { show: -1 };

  const clear = () => {
    points.removeAll();
    key = null;
    count = 0;
    flashers = [];
    halos = [];
    lamps = [];
    fines = [];
    murk = { halo: -1, reach: -1 };
    glow = { show: -1 };
  };

  const systemOf = (approach, routes) => Object.values(runwaySystem(approach, routes)).join();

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
  async function install(approach, routes) {
    const wanted = `${approach.ident}/${approach.runway}`;
    if (key && key !== wanted) clear();
    key = wanted;
    laid = systemOf(approach, routes);
    const displaced = approach.displacedM ?? 0;
    const stations = [-displaced, approach.lengthM / 2 - displaced, approach.lengthM - displaced];
    const probes = stations.map((along) => {
      const spot = offset(approach, approach.course, along, 0);
      return Cartographic.fromDegrees(spot.lon, spot.lat);
    });
    let sampled = false;
    try {
      await sample(terrain, probes);
      sampled = probes.every(probe => Number.isFinite(probe.height));
    } catch {
      // Cartographic defaults to zero even when sampling failed.
    }
    if (key !== wanted) return;
    if (!sampled) {
      clear();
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
    flashers = [];
    halos = [];
    lamps = [];
    fines = [];
    murk = { halo: -1, reach: -1 };
    glow = { show: -1 };
    for (const lamp of runwayLamps(approach, routes)) {
      const spot = offset(approach, approach.course, lamp.along, lamp.across);
      const flashing = lamp.flash !== undefined;
      const colour = COLOURS[lamp.colour];
      // The strobe sits a hand above the steady lamp it shares a station
      // with, so that the two are not one point fighting itself for depth.
      const up = LAMP_HEIGHT + (flashing ? 0.15 : 0);
      const position = Cartesian3.fromDegrees(spot.lon, spot.lat, heightAt(lamp.along) + up);
      if (!flashing && !lamp.fine) {
        // The glow, laid down first and left invisible. update() gives it an
        // opacity once it knows how thick the air is; in clear weather it
        // stays at zero and costs a point that is never drawn.
        halos.push({
          point: points.add({
            position,
            color: colour.withAlpha(0),
            pixelSize: HALO_PIXELS,
            outlineWidth: 0,
            scaleByDistance: new NearFarScalar(400, 1.1, 18000, 0.7),
            distanceDisplayCondition: new DistanceDisplayCondition(0, LAMP_RANGE_M),
          }),
          colour,
        });
      }
      const size = flashing ? 9 : lamp.fine ? FINE_SIZE : 6;
      const point = points.add({
        position,
        // Dark until update() has been told what hour it is. One frame, and
        // better than a frame of noon lamps at full blast.
        color: colour.withAlpha(0),
        pixelSize: size,
        outlineWidth: 0,
        // Smaller than the PAPI's eight pixels, because there are a hundred
        // of them and at two miles they must read as two converging rows
        // rather than as a white smear.
        scaleByDistance: lamp.fine ? FINE_SCALE : new NearFarScalar(400, 1.2, 18000, 0.45),
        translucencyByDistance: new NearFarScalar(12000, 1, 26000, 0.3),
        distanceDisplayCondition: new DistanceDisplayCondition(0, LAMP_RANGE_M),
      });
      if (flashing) {
        flashers.push({ point, order: lamp.flash, colour });
      } else {
        // The approach system keeps a day setting; the runway's own lamps do
        // not. Which is which comes from runwaylamps.js, because a displaced
        // threshold puts runway edge lights in front of the threshold too.
        lamps.push({ point, colour, size, approach: lamp.approach === true });
        if (lamp.fine) fines.push(point);
      }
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
      if (!enabled) {
        clear();
        edges.clear();
      }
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
      edges.clear();
      clear();
      retryAt = 0;
    },

    /** How many strobes are alight this frame, for the checks in scripts/. */
    get flashing() {
      let lit = 0;
      for (const strobe of flashers) if (strobe.point.color.alpha > 0.2) lit += 1;
      return lit;
    },
    /** The halo opacity in use, for the checks in scripts/. */
    get halo() {
      return Math.round(Math.max(0, murk.halo) * 100) / 100;
    },
    /**
     * How much of itself the system is showing: 0 in clear sunshine, 1 at
     * night. For the checks in scripts/, which is how the daylight blaze was
     * found in the first place — by a photograph, not by reading the code.
     */
    get glow() {
      return Math.round(Math.max(0, glow.show) * 100) / 100;
    },

    /**
     * Called every frame with the approach in use, or null when there is none.
     *
     * @param {object} sky  `{ night, visibility }` from sky.js, or nothing,
     *                      in which case the lamps are steady and clear — a
     *                      runway in a world with no weather in it.
     */
    update(approach, aircraft, sky = null, now = performance.now()) {
      if (!enabled) return;
      edges.update(approach, aircraft, sky, now);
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
      // The route table can come in after the lamps are down: then they are
      // laid again, and the old ones burn until the new ones are there.
      const routes = routesAt(approach.ident);
      if (wanted !== key || systemOf(approach, routes) !== laid) {
        if (installing || now < retryAt) return;
        installing = install(approach, routes).finally(() => {
          installing = null;
        });
        return;
      }

      // The weather, when it has moved enough to be worth two hundred
      // property writes. Below that the lamps are left where they are: this
      // runs every frame, and visibility wanders by a metre at a time.
      const night = sky?.night ?? 0;
      const visibility = sky?.visibility ?? 60000;
      const haze = murkOf(visibility, night);
      // The same cut nightscape.js makes, from the same function, against
      // this lamp's own clear-air range. Without that the runway and the
      // apron disagree about the weather they are in, which is the thing
      // this was supposed to stop.
      const wantMurk = { halo: haze.halo, reach: murkRange(LAMP_RANGE_M, visibility) };
      if (Math.abs(wantMurk.halo - murk.halo) > 0.01
        || Math.abs(wantMurk.reach - murk.reach) > 250) {
        murk = wantMurk;
        // A lamp fades over the last third of its reach rather than
        // vanishing at a line, which is what happens in life and also the
        // only way the eye is not told exactly where the edge of the
        // simulation is.
        const fade = new NearFarScalar(murk.reach * 0.62, 1, murk.reach, 0);
        const visible = new DistanceDisplayCondition(0, murk.reach);
        for (const ring of halos) {
          ring.point.color = ring.colour.withAlpha(murk.halo);
          ring.point.translucencyByDistance = fade;
          ring.point.distanceDisplayCondition = visible;
          ring.point.pixelSize = HALO_PIXELS * (0.5 + 1.5 * (murk.halo / HALO_MAX_ALPHA));
        }
        for (let i = 0; i < points.length; i += 1) {
          const point = points.get(i);
          point.translucencyByDistance = fade;
          point.distanceDisplayCondition = visible;
        }
        const reach = murkRange(FINE_RANGE_M, visibility);
        const fineFade = new NearFarScalar(reach * 0.62, 1, reach, 0);
        const fineVisible = new DistanceDisplayCondition(0, reach);
        for (const point of fines) {
          point.translucencyByDistance = fineFade;
          point.distanceDisplayCondition = fineVisible;
        }
      }

      // And the hour of the day, on the same terms: only when it has moved
      // far enough to see. Dusk takes twenty minutes, so this runs perhaps
      // fifty times in it rather than seventy thousand.
      const wantGlow = sky ? lampGlow(visibility, night) : STEADY;
      if (Math.abs(wantGlow.show - glow.show) > 0.01) {
        glow = wantGlow;
        for (const lamp of lamps) {
          lamp.point.color = lamp.colour.withAlpha(lamp.approach ? glow.approach : glow.runway);
          lamp.point.pixelSize = lamp.size * glow.size;
        }
      }

      // The rabbit. Nothing else in this file moves, and it moves every
      // frame: twenty-one writes, which is cheaper than deciding not to.
      if (flashers.length) {
        for (const strobe of flashers) {
          const lit = glow.flash > 0 && flasherLit(now, strobe.order, flashers.length);
          const alpha = lit ? glow.flash : 0;
          if (strobe.point.color.alpha !== alpha) {
            strobe.point.color = strobe.colour.withAlpha(alpha);
          }
        }
      }
    },

    destroy() {
      clear();
      edges.destroy();
      viewer.scene.primitives.remove(points);
    },
  };
}
