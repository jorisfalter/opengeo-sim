// V1, VR and V2, and the voice that calls them.
//
// A take-off has three speeds. V1 is the last one at which you can still stop
// on the runway that is left: after it you go, whatever happens. At VR you lift
// the nose, and V2 is the least you climb away at. The pilot who is not flying
// reads them out, because the one who is looks at the runway.
//
// Like callouts.js this is only the decision, with no audio and no browser, so
// scripts/test-takeoff.mjs can fly it.
//
// VR is the speed the flight model lifts its nose at (`rotateKias` in fleet.js)
// whatever the weight. V1 is worked out for the runway ahead, the wind and the
// load; on a long runway it is VR itself, as it is in an airliner.

const KT = 0.514444;
// Between the engine failing and the brakes biting, as the books count it.
const THINK_S = 2;
// What is rolled while the engines are still coming up, and a little over.
const SPOOL_M = 40;
// Metres per second squared: pulling away with empty and with full tanks, and
// braking with the levers closed. V2 is the speed at 35 ft less ten knots, which
// is what having every engine is worth. Measured by scripts/measure-stop.mjs.
const ROLL = {
  pc24: { empty: 4.7, full: 3.3, brake: 4.6, v2: 113 },
  a320: { empty: 3.2, full: 2.65, brake: 4.3, v2: 151 },
  a380: { empty: 2.7, full: 1.9, brake: 4.5, v2: 163 },
  concorde: { empty: 5.9, full: 2.95, brake: 4.6, v2: 220 },
};
// Grass holds a braked wheel about a quarter less.
const SOFT = 0.75;
// Below this much of VR the rudder cannot hold an engine failure, so there is
// no lower V1: on a runway shorter than that there is no stopping from it.
const LEAST = 0.8;

/**
 * @param {object} type  from fleet.js
 * @param {object} o
 * @param {number|null} o.leftM   runway ahead, or null when it is not known
 * @param {number} [o.headKt]     wind against you
 * @param {number} [o.sigma]      density against sea level
 * @param {number} [o.fuel]       0..1 of the tanks
 * @returns {{v1, vr, v2}|null} whole knots, indicated
 */
export function takeoffSpeeds(type, { leftM = null, headKt = 0, sigma = 1, fuel = 0.5, soft = false }) {
  const roll = ROLL[type.id];
  if (!roll) return null;
  const vr = type.rotateKias;
  let v1 = vr;
  if (Number.isFinite(leftM)) {
    const pull = (roll.empty + (roll.full - roll.empty) * fuel) * sigma;
    const brake = roll.brake * (soft ? SOFT : 1);
    // To v, two seconds more with the power still on, and from there to a stop.
    const needs = (v) => {
      const top = v + pull * THINK_S;
      return SPOOL_M + top * top / (2 * pull) + top * top / (2 * brake);
    };
    let [g, high] = [0, 150];
    for (let i = 0; i < 20; i += 1) { const mid = (g + high) / 2; if (needs(mid) <= leftM) g = mid; else high = mid; }
    v1 = Math.min(vr, Math.max(vr * LEAST, (g / KT + headKt) * Math.sqrt(sigma)));
  }
  return { v1: Math.floor(v1), vr, v2: roll.v2 };
}

const SLOW_KT = 40; // under this nothing has begun, or it is over
const POWER = 0.6; // a lever that means it
const CUT = 0.3; // and one that means stopping
const AHEAD_S = 0.6; // "V one" is over by V1, so it starts this much before
const WORD_S = 0.75; // and is let finish before "rotate"
const AWAY_FT = 35; // clear of the ground for good, and not a bounce

/** @param {{kit?: 'standard'|'airbus'}} [options] as in callouts.js */
export function createTakeoff({ kit = 'standard' } = {}) {
  const check = kit === 'airbus' ? [100, 'hundredKnots'] : [80, 'eightyKnots'];
  const climb = kit === 'airbus' ? 'positiveClimb' : 'positiveRate';
  let speeds = null;
  let next = null; // the call that is due: 'check', 'v1', 'rotate', 'climb', or null
  let before = null;
  let spoke = -Infinity;
  const said = [];

  return {
    reset() { speeds = null; next = null; before = null; spoke = -Infinity; },
    /** For the tape: the speeds of the take-off that is set up or under way. */
    get speeds() { return speeds; },
    get said() { return said.slice(); },

    /**
     * One frame; the word to say now, or null. `plan()` gives the speeds
     * and is not asked once the power is on: on the roll they stay what they
     * were, like the ones written on the card.
     */
    step({ kias, wheelFt, vs = 0, onGround, throttle = 0, seconds, plan }) {
      if (!Number.isFinite(kias)) return null;
      const gain = before && seconds > before.seconds ? (kias - before.kias) / (seconds - before.seconds) : 0;
      before = { kias, seconds };
      if (onGround && kias < SLOW_KT) {
        // Worked out from standing: with the power on and rolling, the same sum
        // over the runway that is left by then would come out too low.
        if (next !== 'check' || throttle < CUT) speeds = plan();
        next = speeds && throttle >= (next === 'check' ? CUT : POWER) ? 'check' : null;
        return null;
      }
      if (!next) {
        // Away, or stopped rolling for it: the speeds have done their work.
        speeds = null;
        return null;
      }
      if (onGround && throttle < CUT) { next = null; speeds = null; return null; }

      const say = (word, then) => {
        next = then;
        spoke = seconds;
        said.push({ word, kias: Math.round(kias), t: seconds });
        if (said.length > 12) said.shift();
        return word;
      };
      // A slow frame can cross several at once: the newest is the true one.
      if (onGround) {
        const soon = kias + Math.max(0, Math.min(12, gain)) * AHEAD_S;
        if (next !== 'climb' && kias >= speeds.vr && (next === 'rotate' ? seconds - spoke >= WORD_S : true)) return say('rotate', 'climb');
        if ((next === 'check' || next === 'v1') && soon >= speeds.v1) return say('v1', 'rotate');
        if (next === 'check' && kias >= check[0]) return say(check[1], 'v1');
        return null;
      }
      if (wheelFt > AWAY_FT && vs > 0.5) return say(climb, null);
      return null;
    },
  };
}
