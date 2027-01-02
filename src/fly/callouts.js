// The voice that counts the last feet for you.
//
// Below a thousand feet an aeroplane with a radio altimeter reads it out
// loud: "one thousand", "five hundred", "minimums", "one hundred", and then
// the five that matter — fifty, forty, thirty, twenty, ten — which are how a
// pilot who is looking at the runway knows when to flare. An Airbus adds
// "retard" at twenty feet for as long as the thrust levers are not at idle.
// Until this file the simulator landed in silence, and the flare was a guess
// made from a number in the corner of the glass.
//
// This is only the decision: which word, when. It knows nothing about audio
// (sound.js plays the word from public/sounds/callouts.mp3) and nothing about
// the browser, so scripts/test-callouts.mjs can fly it through an approach.
//
// What it deliberately is not:
// - a ground proximity warning. Nothing here says "pull up" or "sink rate";
//   those are on the glass (panel.js) and have no voice yet.
// - active with the wheels up. A real radio altimeter calls regardless, but
//   this simulator's showcase fields are in the Alps, and a low pass over a
//   ridge with the gear up would be read a string of heights for ground it
//   is not landing on. Gear down is what says "this is an approach".

/**
 * Every word in the file, in the order they are recorded. Each has a slot of
 * SLOT seconds in public/sounds/callouts.mp3 (scripts/build-callouts.mjs),
 * so a word's place in the file is its index here times SLOT and there is no
 * table of offsets to go stale.
 */
export const WORDS = [
  ['thousand', 'one thousand'],
  ['fiveHundred', 'five hundred'],
  ['minimums', 'minimums'],
  ['minimum', 'minimum'],
  ['hundred', 'one hundred'],
  ['fifty', 'fifty'],
  ['forty', 'forty'],
  ['thirty', 'thirty'],
  ['twenty', 'twenty'],
  ['ten', 'ten'],
  ['retard', 'retard'],
  // The take-off: see takeoff.js.
  ['eightyKnots', 'eighty knots'],
  ['hundredKnots', 'one hundred knots'],
  ['v1', 'vee one'],
  ['rotate', 'rotate'],
  ['positiveRate', 'positive rate'],
  ['positiveClimb', 'positive climb'],
];
export const SLOT = 1.25;

/** Where a word is in the recording: seconds from the start, or null. */
export function slotOf(word) {
  const index = WORDS.findIndex(([key]) => key === word);
  return index < 0 ? null : index * SLOT;
}

// Feet on the radio altimeter, wheels to ground. 200 is the decision height
// of an ordinary ILS, which is where "minimums" is said when nobody has set
// anything else.
const HEIGHTS = [
  [1000, 'thousand'],
  [500, 'fiveHundred'],
  [200, 'minimums'],
  [100, 'hundred'],
  [50, 'fifty'],
  [40, 'forty'],
  [30, 'thirty'],
  [20, 'twenty'],
  [10, 'ten'],
];

// A height is said once on the way down and not again until the aeroplane
// has been clearly above it: a fifth more, and never less than fifteen feet,
// so that a float along the runway at nineteen-twenty-one feet is "twenty"
// once and not a stutter.
const rearmFt = (h) => h + Math.max(15, h * 0.2);
// More than this in one step is not a descent, it is the start menu putting
// the aeroplane somewhere else. 150 ft is nine thousand feet a minute at one
// frame a second, which a slow headless renderer can still not reach.
const JUMP_FT = 150;
// The lever position that counts as closed. The autopilot's own flare holds
// a tenth, so the line is just above that.
const IDLE = 0.12;
// "Retard, retard": a little over a second apart, as the aeroplane says it.
const RETARD_EVERY_S = 1.1;
// And not for ever: a landing rolled out with the levers forgotten stops
// being told about it.
const RETARD_FOR_S = 8;

/**
 * @param {object} [options]
 * @param {'standard'|'airbus'} [options.kit]  an Airbus says "minimum" and
 *   "retard"; everything else says "minimums" and leaves the levers to you
 */
export function createCallouts({ kit = 'standard' } = {}) {
  const airbus = kit === 'airbus';
  const armed = new Map(HEIGHTS.map(([h]) => [h, false]));
  let before = null; // the last height seen, or null after a gap
  let retardSince = null; // when "retard" became due, in flight seconds
  let retardSaid = -Infinity;
  const said = []; // the last few, for the tests and the console

  function reset() {
    for (const [h] of HEIGHTS) armed.set(h, false);
    before = null;
    retardSince = null;
  }

  const note = (word, ft, seconds) => {
    said.push({ word, ft: Math.round(ft), t: seconds });
    if (said.length > 24) said.shift();
    return word;
  };

  return {
    reset,
    /** What has been said lately: `{ word, ft, t }`, oldest first. */
    get said() {
      return said.slice();
    },

    /**
     * One frame. Returns the word to say now, or null.
     *
     * @param {object} s
     * @param {number} s.wheelFt   feet between the wheels and the ground
     * @param {boolean} s.onGround
     * @param {boolean} s.gearDown
     * @param {number} s.throttle  0..1, the lever
     * @param {number} s.seconds   the flight's own clock
     */
    step({ wheelFt, onGround = false, gearDown = true, throttle = 0, seconds = 0 }) {
      if (!Number.isFinite(wheelFt)) {
        reset();
        return null;
      }
      const jumped = before !== null && Math.abs(wheelFt - before) > JUMP_FT;
      if (jumped) reset();
      before = wheelFt;

      let word = null;
      let at = null;
      for (const [h, name] of HEIGHTS) {
        if (wheelFt > rearmFt(h)) armed.set(h, true);
        else if (wheelFt <= h && armed.get(h)) {
          armed.set(h, false);
          // Several crossed in one slow frame: the lowest is the true one.
          if (!onGround && gearDown) { word = name; at = h; }
        }
      }
      if (onGround) for (const [h] of HEIGHTS) armed.set(h, false);
      if (word === 'minimums' && airbus) word = 'minimum';

      // Retard. Due from twenty feet on the way down, repeated until the
      // levers are closed, and given up on a go-around or after a while.
      if (airbus) {
        if (at === 20) retardSince = seconds;
        if (retardSince !== null) {
          const goAround = (onGround && throttle > 0.5) || wheelFt > 50;
          if (throttle <= IDLE || goAround || seconds - retardSince > RETARD_FOR_S) retardSince = null;
        }
        if (word) retardSaid = seconds - RETARD_EVERY_S * 0.45; // let the height be heard first
        else if (retardSince !== null && seconds - retardSaid >= RETARD_EVERY_S) {
          retardSaid = seconds;
          word = 'retard';
        }
      }
      return word ? note(word, wheelFt, seconds) : null;
    },
  };
}
