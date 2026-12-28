/**
 * A flight plan, and the guidance that flies it.
 *
 * The autopilot already knew how to hold a heading and a height; what it
 * could not do was be told where to go. This turns a list of places into the
 * two numbers that loop wants — a heading and an altitude — and keeps them
 * coming until the last waypoint is behind you.
 *
 * The navigation is great-circle rather than flat: over a sixty-kilometre
 * Alpine leg the difference is metres, but the formulae are no harder and
 * they do not break when somebody plans Reykjavik to Samedan.
 */
const R = 6371000;
const DEG = Math.PI / 180;
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

export function distanceBetween(from, to) {
  const φ1 = from.lat * DEG;
  const φ2 = to.lat * DEG;
  const dφ = φ2 - φ1;
  const dλ = (to.lon - from.lon) * DEG;
  const a = Math.sin(dφ / 2) ** 2 + Math.cos(φ1) * Math.cos(φ2) * Math.sin(dλ / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Initial bearing along the great circle, in radians from north. */
export function bearingBetween(from, to) {
  const φ1 = from.lat * DEG;
  const φ2 = to.lat * DEG;
  const dλ = (to.lon - from.lon) * DEG;
  const y = Math.sin(dλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(dλ);
  return Math.atan2(y, x);
}

/** Signed metres off the leg: positive means the aeroplane is right of it. */
function crossTrack(from, to, pos) {
  const d13 = distanceBetween(from, pos) / R;
  if (d13 === 0) return 0;
  const θ13 = bearingBetween(from, pos);
  const θ12 = bearingBetween(from, to);
  return Math.asin(clamp(Math.sin(d13) * Math.sin(θ13 - θ12), -1, 1)) * R;
}

export function createPlan({ onNotice } = {}) {
  const points = [];
  let index = 0;
  // Where the aeroplane was when the plan was armed, so the first leg is a
  // line from there rather than from nowhere.
  let origin = null;
  // The fixes between the last leg and the runway, from arrival.js, and the
  // threshold they lead to. They are not the pilot's own waypoints, so they
  // are kept apart: the plan sheet lists what was planned.
  let via = [];
  let aim = null;
  const last = () => (aim ? { ...points[points.length - 1], lat: aim.lat, lon: aim.lon } : points[points.length - 1]);
  /** What is still to be flown, the active one first. */
  const ahead = () => (index >= points.length ? [] : [...points.slice(index, -1), ...via, last()]);
  const total = (from, list) => list.reduce(
    (sum, point, i) => sum + distanceBetween(i ? list[i - 1] : from, point), 0);

  const api = {
    get points() {
      return points;
    },
    get index() {
      return index;
    },
    get finished() {
      return index >= points.length;
    },
    /** Nothing left to fly to but the runway the way in ends at. */
    get final() {
      return index === points.length - 1 && aim !== null && via.length === 0;
    },
    /** The way in, as arrival.js has it now. Nothing clears it. */
    approach(fixes = [], threshold = null, from = null) {
      if (index === points.length - 1 && fixes[0] !== via[0]) {
        // A fix behind you: the leg to the next one starts there. More than
        // one at once when you lined up on final by your own way, and then
        // it is the last of them, which lies on the centreline. None left
        // but a runway still aimed at is all of them behind you.
        const passed = fixes.length ? via.indexOf(fixes[0]) : threshold || via.length === 1 ? via.length : -1;
        if (passed > 0) origin = { lat: via[passed - 1].lat, lon: via[passed - 1].lon };
        // Plotted again, from somewhere else: then the line to its first
        // fix starts there too. Left where the plan was armed, the line
        // could have the aeroplane already past the fix, and it was then
        // flown outbound for ever: a line has no end to turn back at.
        else if (fixes.length && from) origin = { lat: from.lat, lon: from.lon };
      }
      via = fixes;
      aim = threshold;
    },
    /** The whole line for the map: what is behind, then what is ahead. */
    get line() {
      return [...points.slice(0, Math.min(index, points.length)), ...ahead()];
    },
    add(point) {
      points.push({ name: point.name, lat: point.lat, lon: point.lon, alt: point.alt ?? null });
      return points.length;
    },
    remove(i) {
      points.splice(i, 1);
      if (index > points.length) index = points.length;
    },
    clear() {
      points.length = 0;
      via = [];
      aim = null;
      index = 0;
      origin = null;
    },

    /**
     * Start flying it from wherever you are. The leg picked is the first one
     * whose waypoint is still ahead of the aeroplane — fly halfway down a
     * plan by hand, arm it, and it carries on rather than turning back.
     */
    arm(aircraft) {
      origin = { lat: aircraft.lat, lon: aircraft.lon };
      index = 0;
      let best = Infinity;
      points.forEach((point, i) => {
        const d = distanceBetween(aircraft, point);
        const course = bearingBetween(aircraft, point);
        let off = course - (aircraft.heading ?? course);
        while (off > Math.PI) off -= 2 * Math.PI;
        while (off < -Math.PI) off += 2 * Math.PI;
        // Behind you counts double, so a waypoint you have passed only wins
        // when there is nothing ahead at all.
        const cost = d * (Math.abs(off) > Math.PI / 2 ? 2.5 : 1);
        if (cost < best) {
          best = cost;
          index = i;
        }
      });
      return points[index] ?? null;
    },

    /**
     * The same target, without flying it: where the active waypoint is, how
     * far off it is and which way it lies. `guide` cannot answer this —
     * sequencing the plan is a side effect of it, so calling it to draw a
     * line would tick waypoints off while the autopilot was switched off.
     */
    preview(aircraft) {
      if (index >= points.length) return null;
      const list = ahead();
      const target = list[0];
      const distance = distanceBetween(aircraft, target);
      const remaining = total(aircraft, list);
      return {
        name: target.name,
        lat: target.lat,
        lon: target.lon,
        alt: target.alt ?? null,
        index,
        ft: target.ft ?? null,
        last: points[points.length - 1],
        bearing: ((bearingBetween(aircraft, target) / DEG) % 360 + 360) % 360,
        distance,
        remaining,
        seconds: remaining / Math.max(40, aircraft.speed ?? 120),
      };
    },

    /** Everything the autopilot and the glass need, or null when it is done. */
    guide(aircraft) {
      if (index >= points.length) return null;
      let target = ahead()[0];
      const distance = distanceBetween(aircraft, target);

      // Turn early, and know when you have missed.
      //
      // The first version captured at nine seconds of flying — 1.3 km at
      // cruise — and flew straight past, because the autopilot banks 25
      // degrees and at 283 knots that is a turn radius of 4.6 kilometres. A
      // waypoint inside your own turning circle cannot be reached, and with
      // nothing to say so the aeroplane chased it over the horizon. (It ended
      // up in the Jura.)
      //
      // So: capture at most of a turn radius, and sequence anyway the moment
      // the waypoint falls behind the wing, which is what the second test
      // means — bearing to it more than ninety degrees off the leg.
      const groundSpeed = Math.max(40, aircraft.speed ?? 120);
      const radius = (groundSpeed * groundSpeed) / (9.81 * Math.tan(25 * DEG));
      const capture = Math.max(700, radius * 0.9);
      const legCourse = bearingBetween(origin ?? points[index - 1] ?? aircraft, target);
      let behind = bearingBetween(aircraft, target) - legCourse;
      while (behind > Math.PI) behind -= 2 * Math.PI;
      while (behind < -Math.PI) behind += 2 * Math.PI;
      // The fixes of the way in are ticked off by arrival.js, for hands and
      // autopilot alike.
      if (!target.via && (distance < capture || Math.abs(behind) > Math.PI / 2)) {
        index += 1;
        origin = { lat: target.lat, lon: target.lon };
        if (index >= points.length) {
          onNotice?.(`${target.name} — plan complete`);
          return null;
        }
        target = ahead()[0];
        onNotice?.(`Next: ${target.name}`);
      }

      const from = origin ?? points[index - 1] ?? aircraft;
      const direct = bearingBetween(aircraft, target);
      const left = distanceBetween(aircraft, target);
      // Close in, go straight at it; further out, fly the line between the
      // waypoints and cut back onto it at up to thirty-five degrees.
      let heading = direct;
      if (left > 3000) {
        const course = bearingBetween(from, target);
        const off = crossTrack(from, target, aircraft);
        heading = course + clamp(-off * 0.03, -35, 35) * DEG;
      }

      const remaining = total(aircraft, ahead());

      return {
        heading,
        // A fix of the way in has a height to be at, not one to cruise to it
        // at: until the way down begins that is the plan's own last height.
        alt: target.alt ?? (target.via ? points[points.length - 1].alt : null) ?? aircraft.alt,
        name: target.name,
        distance: left,
        remaining,
        seconds: remaining / groundSpeed,
      };
    },
  };
  return api;
}
