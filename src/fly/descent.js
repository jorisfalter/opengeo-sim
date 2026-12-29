// The way down: what NAV asks of the autopilot between the cruise and the
// runway.
//
// A plan used to be flown at one height. arrival.js draws the way in, with a
// height written against JOIN and FINAL, and the autopilot flew over both of
// them at whatever the cruise was, at the fastest the aeroplane goes, and
// held that over the threshold: "Fly it" took you to a field and past it.
// Noted on Joris' flight from Brussels to Charleroi, 2026-12-26.
//
// This is the rest of it, as a crew would brief it:
//
//   - a top of descent worked back from the runway, at a gradient this type
//     can fly without the speed running away (three degrees, or less when
//     its own rate of descent is the limit);
//   - 250 kt below 10,000 ft, level for a few miles before the join to get
//     rid of the speed, then the approach speed for the flap that is set;
//   - down the same three degrees the needles and the PAPI show, on the
//     runway's own centreline, wind or not;
//   - and at 200 ft the autopilot lets go, as on any approach that is not
//     an autoland: the landing is the pilot's.
//
// The flaps and the gear are the pilot's too; it says when. No Cesium and no
// flight model in here: it turns distances into a height, a rate, a speed and
// a heading for `holdAutopilot`. scripts/test-descent.mjs flies it.
import { GLIDE_DEG, TCH_FT } from './approach.js';
import { joinDistance, seenFrom } from './arrival.js';
import { floorFor, vrefFor } from './fleet.js';

const FT = 0.3048;
const DEG = Math.PI / 180;
const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, value));
const GLIDE = Math.tan(GLIDE_DEG * DEG);

/** Where the autopilot lets go, in feet above the threshold. */
export const MINIMUMS_FT = 200;
/** Level before the join, to slow down in: metres. */
export const LEVEL_M = 10000;
/** How much of the type's own rate of descent the plan counts on. */
const SINK_SHARE = 0.7;
/** The speed limit low down, and where it starts. */
const LOW_KIAS = 250;
const LOW_FT = 10000;
/** Within this of the runway the low speed holds before the descent too: metres. */
const NEAR_M = 50000;
/** Asked for this much higher: an A380 at idle with the brakes out wants it. */
const SLOW_EARLY_FT = 4000;
/** Ground kept under the aeroplane until it is on the approach: metres. */
const CLEAR_M = 300;
/** More than this above the path at the bottom is not a landing: metres. */
const TOO_HIGH_M = 45;
/** And this low further out than this is not one either: metres. */
const MINIMUMS_M = 2000;
/** Centreline: how fast to close on it, per second of metres off, and the most. */
const TRACK_GAIN = 0.05;
const TRACK_MOST_DEG = 30;
/** The speedbrake comes out this many knots over the speed asked for, at idle. */
const BRAKE_OUT = 10;
const BRAKE_IN = 3;

/**
 * The planned height over the touchdown end, in metres above the point fifty
 * feet over the threshold, with `d` metres still to fly.
 *
 * @param slope the gradient above the join, a tangent
 */
export function profile(d, joinM, slope) {
  if (d <= joinM) return Math.max(0, d) * GLIDE;
  return joinM * GLIDE + Math.max(0, d - joinM - LEVEL_M) * slope;
}

/** The gradient this type can come down from the cruise at, at this ground speed. */
export const descentSlope = (type, groundSpeed) =>
  Math.min(GLIDE, (SINK_SHARE * (type.apSink ?? 10)) / Math.max(60, groundSpeed));

/**
 * Where the way down begins, for whoever flies it: metres still to go to the
 * top of descent, negative once it is behind.
 *
 * @param o.alt    the height to come down from, model metres
 * @param o.toGo   metres still to fly to the threshold
 */
export function topOfDescent(type, { end, datum = 0, alt, toGo, groundSpeed }) {
  const joinM = joinDistance(end);
  const joinAlt = datum + (end.elevFt + TCH_FT) * FT + joinM * GLIDE;
  const slope = descentSlope(type, groundSpeed);
  const needs = joinM + LEVEL_M + Math.max(0, alt - joinAlt) / slope;
  return { needs, todIn: toGo - needs, joinFt: (joinAlt - datum) / FT, fpm: (slope * groundSpeed / FT) * 60 };
}

/**
 * @param type the aeroplane, from fleet.js
 * @param {(text: string) => void} [o.onNotice]
 */
export function createDescent(type, { onNotice } = {}) {
  let key = null;
  let slope = null; // latched at the top of descent
  let cmd = null; // the height being flown to; it only goes down
  let rate = 0; // how fast that is going down, metres a second
  let across = null; // metres right of the centreline last time, and how fast that changes
  let drift = 0;
  let brake = false;
  let said = {};

  const reset = () => {
    key = null;
    slope = null;
    cmd = null;
    rate = 0;
    across = null;
    drift = 0;
    brake = false;
    said = {};
  };
  const say = (what, text) => {
    if (said[what]) return;
    said[what] = true;
    onNotice?.(text);
  };

  return {
    reset,
    /** Whether the top of descent is behind. */
    get descending() { return slope !== null; },

    /**
     * @param o.aircraft   the flight model's state
     * @param o.end        the runway end, from approach.js
     * @param o.datum      what turns a height above the sea into the model's
     * @param o.toGo       metres still to fly to the threshold, along the plan
     * @param o.final      nothing left between the aeroplane and the threshold
     * @param o.planAlt    the height the plan has for this leg, model metres
     * @param o.fix        the next fix of the way in, for the height on it
     * @param o.ground     the highest ground under and just ahead, model
     *                     metres, or null when that is not known
     * @returns {{ alt: number, vs: number, sink: number|null, speed: number|null, heading: number|null,
     *   brake: boolean, phase: string, done: null|'minimums'|'high' }}
     */
    step({ aircraft: a, end, datum = 0, toGo, final = false, planAlt, fix = null, ground = null, dt = 1 / 60 }) {
      const now = `${end.ident}/${end.runway}`;
      if (now !== key) {
        reset();
        key = now;
      }
      const gate = datum + (end.elevFt + TCH_FT) * FT; // fifty feet over the threshold
      const joinM = joinDistance(end);
      const groundSpeed = Math.max(40, a.groundSpeed ?? a.speed ?? 100);
      const at = seenFrom(end, a);
      // On final the distance is the runway's own, not the plan's: this is
      // then the same path the needles and the lamps are showing.
      const d = final ? Math.max(0, -at.y) : toGo;

      // Until the top of descent the gradient is whatever this speed allows;
      // from there it is a line, and a line does not change with the speed.
      const use = slope ?? descentSlope(type, groundSpeed);
      const wanted = gate + profile(d, joinM, use);
      // What is flown until the way down begins. En route that is the plan's
      // height. Switched on close in and low, it is not a climb to a cruise
      // that is behind: up to the join's height at most, and inside the join
      // level where it is, until the three degrees come down to meet it.
      const joinAlt = gate + joinM * GLIDE;
      let level;
      if (d > joinM + LEVEL_M) level = planAlt;
      else if (d > joinM) level = Math.min(planAlt, Math.max(joinAlt, cmd ?? a.alt));
      else level = cmd ?? a.alt;
      const before = cmd ?? level;
      if (slope === null && wanted < Math.min(level, a.alt + 30)) {
        slope = use;
        const down = Math.round((joinAlt - datum) / FT / 100) * 100;
        if (d > joinM + LEVEL_M) say('tod', `Top of descent — down to ${down} ft for runway ${end.runway}`);
      }
      // Down only: cutting a corner makes the plan shorter and the path
      // higher, and nobody climbs back up to a descent.
      let next = slope === null ? level : Math.min(before, wanted);
      // And not into a hill. The plan knows the runway, not what is between;
      // on the last three degrees the ground is the runway's own business.
      let held = false;
      if (ground !== null && Number.isFinite(ground) && slope !== null && !final) {
        const room = Math.min(CLEAR_M, 0.45 * Math.max(0, wanted - gate));
        if (next < ground + room) {
          next = ground + room;
          held = true;
        }
      }
      // A fix that arrival.js lifted over a mountain is a height to be at
      // until it is behind, whatever three degrees says.
      if (fix && Number.isFinite(fix.ft) && slope !== null) {
        const plain = end.elevFt + (Math.min(-seenFrom(end, fix).y, joinM) * GLIDE) / FT;
        const least = datum + fix.ft * FT;
        if (fix.ft > plain + 150 && next < least) {
          next = least;
          held = true;
        }
      }
      const moved = dt > 0 ? (next - before) / dt : 0;
      rate += (clamp(moved, -(type.apSink ?? 10), held ? 3 : 0) - rate) * Math.min(1, dt / 0.8);
      cmd = next;

      // The speed.
      const mslFt = (a.alt - datum) / FT;
      const slowAt = joinM + LEVEL_M;
      let speed = null; // the cruise, whatever the type's is
      let phase = slope === null ? 'cruise' : 'descent';
      const near = d < slowAt + 2000;
      if ((slope !== null || d < NEAR_M) && mslFt < LOW_FT + SLOW_EARLY_FT) speed = LOW_KIAS;
      // Close in a descent is an approach: half as much again as three
      // degrees takes at this speed and not over 1,500 fpm, whatever the
      // type can do — or a fifth more than three degrees, for the Concorde,
      // whose three degrees are 1,350 fpm by themselves.
      const three = groundSpeed * GLIDE;
      const sink = near ? Math.max(5, Math.min(7.5, 1.5 * three), 1.2 * three) : null;
      if (near) {
        phase = final ? 'final' : 'approach';
        // Ten knots over the reference with miles to go, five on final. The
        // autopilot will not fly under its own floor for the flap that is
        // set, so with nothing out this is the clean speed and no slower.
        speed = vrefFor(type, a.flaps) + (final ? 5 : 10);
        const clean = a.flaps === 0 && (type.vref?.length ?? 1) > 1;
        if (clean && a.kias < floorFor(type, 0, a.gear) + 25) {
          say('flaps', 'Slowing for the approach — flaps when you are ready; the autopilot slows down with each notch');
        }
        if (final && !a.gear && a.alt - gate < 460) say('gear', 'Gear down for landing');
      }

      // The speedbrake, as a hand would use it: out when the levers are
      // closed and the speed is still not coming back, in again when it has.
      // Three degrees clean is downhill for every type here.
      if (speed !== null && type.speedbrake !== false) {
        const asked = Math.max(speed, floorFor(type, a.flaps, a.gear));
        if (a.kias > asked + BRAKE_OUT && a.throttle < 0.05) brake = true;
        else if (a.kias < asked + BRAKE_IN || a.throttle > 0.15) brake = false;
      } else brake = false;

      // The centreline, once there is nothing else to fly to. Flown on the
      // track over the ground and not on the heading: how fast the line is
      // coming closer is measured, so a crosswind is flown out as the crab
      // it needs without anybody having to know the wind.
      let heading = null;
      let done = null;
      if (final) {
        if (across !== null && dt > 0) drift += ((at.x - across) / dt - drift) * Math.min(1, dt / 0.4);
        across = at.x;
        const most = Math.sin(TRACK_MOST_DEG * DEG);
        const want = clamp((-at.x * TRACK_GAIN) / groundSpeed, -most, most);
        const have = clamp(drift / groundSpeed, -1, 1);
        // Pointing somewhere else altogether, the drift says nothing yet
        // about the wind: round to the runway's course first.
        const off = Math.atan2(Math.sin(a.heading - end.course * DEG), Math.cos(a.heading - end.course * DEG));
        heading = Math.abs(off) < 60 * DEG
          ? a.heading + Math.asin(want) - Math.asin(have)
          : end.course * DEG + Math.asin(want);
        const above = a.alt - gate;
        const low = above < (MINIMUMS_FT - TCH_FT) * FT;
        if (low || d < 500) {
          done = low && d < MINIMUMS_M && a.alt - wanted < TOO_HIGH_M && Math.abs(at.x) < 60 ? 'minimums' : 'high';
        } else if (d < 1500 && a.alt - wanted > 2 * TOO_HIGH_M) done = 'high';
        if (done) brake = false;
      } else across = null;
      return { alt: cmd, vs: rate, sink, speed, heading, brake, phase, done, path: wanted };
    },
  };
}
