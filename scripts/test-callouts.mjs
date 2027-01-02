#!/usr/bin/env node
// The radio altimeter's voice, flown without a browser.
//
//   npm run test:callouts
//
// src/fly/callouts.js decides which word is said when; this flies it down an
// approach at sixty frames a second and at one, floats it along the runway,
// goes around, teleports it, and checks that the file the words are played
// from has a slot for each of them.
import { existsSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createCallouts, SLOT, slotOf, WORDS } from '../src/fly/callouts.js';
import { FLEET } from '../src/fly/fleet.js';
import { kitFor } from '../src/fly/sound.js';

let failed = 0;
const want = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FOUT'} ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failed += 1;
};

/**
 * Fly a profile: `height(t)` in feet at the wheels, until `until` seconds.
 * Returns every word with the height and time it was said at.
 */
function fly(callouts, { height, until, fps = 60, from = 0, throttle = () => 0.4, gearDown = () => true, onGround = (ft) => ft <= 0 }) {
  const out = [];
  for (let t = from; t <= until; t += 1 / fps) {
    const ft = Math.max(0, height(t));
    const word = callouts.step({ wheelFt: ft, onGround: onGround(ft), gearDown: gearDown(t), throttle: throttle(t, ft), seconds: t });
    if (word) out.push({ word, ft, t });
  }
  return out;
}
const words = (list) => list.map((x) => x.word).join(' ');

// A three-degree approach at 700 ft/min from 1,500 ft, with a flare that
// halves the sink below 30 ft.
const approach = (t) => {
  const ft = 1500 - (700 / 60) * t;
  if (ft > 30) return ft;
  const tFlare = (1500 - 30) / (700 / 60);
  return 30 - (350 / 60) * (t - tFlare);
};
const END = 140;

{
  const said = fly(createCallouts(), { height: approach, until: END });
  want('a business jet is read all nine heights, once each, in order',
    words(said) === 'thousand fiveHundred minimums hundred fifty forty thirty twenty ten', words(said));
  const late = Math.max(...said.map((x) => [1000, 500, 200, 100, 50, 40, 30, 20, 10][said.indexOf(x)] - x.ft));
  want('each within a foot of its height at 60 frames a second', late < 1, `at most ${late.toFixed(2)} ft late`);
  const gaps = said.slice(4).map((x, i, a) => (i ? x.t - a[i - 1].t : null)).filter((x) => x !== null);
  want('fifty to ten are at least 0.8 s apart at 700 ft/min, so each word can be finished',
    Math.min(...gaps) >= 0.8, gaps.map((g) => g.toFixed(2)).join(' '));
}

{
  const said = fly(createCallouts(), { height: approach, until: END, fps: 1 });
  want('at one frame a second nothing is said twice and the last word is "ten"',
    new Set(said.map((x) => x.word)).size === said.length && said.at(-1)?.word === 'ten', words(said));
}

{
  // The levers closed at ten feet, as on a normal landing.
  const said = fly(createCallouts({ kit: 'airbus' }), { height: approach, until: END, throttle: (t, ft) => (ft > 10 ? 0.4 : 0) });
  want('an Airbus says "minimum", and "retard" from twenty feet until the levers are closed',
    words(said) === 'thousand fiveHundred minimum hundred fifty forty thirty twenty retard ten'
      || words(said) === 'thousand fiveHundred minimum hundred fifty forty thirty twenty retard retard ten', words(said));
  const twenty = said.find((x) => x.word === 'twenty');
  const retard = said.find((x) => x.word === 'retard');
  want('"retard" leaves "twenty" room to be heard', retard.t - twenty.t >= 0.45, `${(retard.t - twenty.t).toFixed(2)} s after it`);
}

{
  const said = fly(createCallouts({ kit: 'airbus' }), { height: approach, until: END, throttle: (t, ft) => (ft > 25 ? 0.4 : 0.05) });
  want('levers already closed at twenty feet: no "retard"', !said.some((x) => x.word === 'retard'), words(said));
}

{
  // Levers never closed: told for a while, then left alone.
  const said = fly(createCallouts({ kit: 'airbus' }), { height: approach, until: END + 30, throttle: () => 0.3 });
  const retards = said.filter((x) => x.word === 'retard');
  want('levers forgotten: "retard" repeats about once a second and stops within ten',
    retards.length >= 4 && retards.length <= 9 && retards.at(-1).t - retards[0].t < 10,
    `${retards.length} times over ${(retards.at(-1).t - retards[0].t).toFixed(1)} s`);
  want('a business jet is never told to retard',
    !fly(createCallouts(), { height: approach, until: END, throttle: () => 0.3 }).some((x) => x.word === 'retard'));
}

{
  // A float: 22 → 18 → 22 → 18 ft along the runway, then down.
  const float = (t) => (t < 6 ? 82 - 10 * t : t < 26 ? 20 + 2 * Math.cos((t - 6) * 2) : 20 - (t - 26) * 3);
  const said = fly(createCallouts(), { height: float, until: 36 });
  want('floating at twenty feet is "twenty" once, not a stutter',
    said.filter((x) => x.word === 'twenty').length === 1, words(said));
}

{
  // Down to 60 ft, around, and back: everything below the top of the
  // go-around is said again, nothing above it.
  const c = createCallouts({ kit: 'airbus' });
  const first = fly(c, { height: (t) => 700 - 10 * t, until: 64 });
  const up = fly(c, { height: (t) => 60 + 20 * (t - 64), until: 84, from: 64, throttle: () => 1 });
  const second = fly(c, { height: (t) => 460 - 10 * (t - 84), until: 135, from: 84, throttle: (t, ft) => (ft > 15 ? 0.4 : 0) });
  want('a go-around from 60 ft: 500, minimum, 100 on the way down, silence on the way up',
    words(first) === 'fiveHundred minimum hundred' && up.length === 0, `${words(first)} | ${words(up)}`);
  want('and the second approach from 460 ft starts again at "minimum"',
    words(second).startsWith('minimum hundred fifty forty thirty twenty'), words(second));
}

{
  const said = fly(createCallouts(), { height: approach, until: END, gearDown: () => false });
  want('wheels up: silence (a low pass over a ridge is not an approach)', said.length === 0, words(said));
  const lateGear = fly(createCallouts(), { height: approach, until: END, gearDown: (t) => approach(t) < 800 });
  want('gear lowered at 800 ft: from "five hundred" on', words(lateGear).startsWith('fiveHundred minimums'), words(lateGear));
}

{
  // The start menu: from 3,000 ft straight to 300 ft on final, and from the
  // air to a stand.
  const c = createCallouts();
  c.step({ wheelFt: 3000, seconds: 0 });
  const jump = c.step({ wheelFt: 300, seconds: 0.02 });
  const onFinal = fly(c, { height: (t) => 300 - 10 * t, until: 40, from: 0.04 });
  want('a jump to 300 ft says nothing, and the approach from there starts at "minimums"',
    jump === null && words(onFinal).startsWith('minimums hundred'), words(onFinal));
  const d = createCallouts();
  d.step({ wheelFt: 800, seconds: 0 });
  const parked = [d.step({ wheelFt: 0, onGround: true, seconds: 0.02 }), d.step({ wheelFt: 0, onGround: true, seconds: 0.04 })];
  want('a jump to the ground says nothing', parked.every((x) => x === null));
  const off = fly(createCallouts({ kit: 'airbus' }), { height: (t) => Math.max(0, (t - 30) * 30), until: 90, throttle: () => 1 });
  want('a take-off says nothing', off.length === 0, words(off));
  const lost = createCallouts();
  lost.step({ wheelFt: 600, seconds: 0 });
  lost.step({ wheelFt: NaN, seconds: 1 });
  want('no ground height: silence, and no word for the height it comes back at',
    lost.step({ wheelFt: 450, seconds: 2 }) === null);
}

{
  // Touch and go: on the wheels, power on, away, and round again.
  const c = createCallouts({ kit: 'airbus' });
  const down = fly(c, { height: (t) => 80 - 8 * t, until: 12, throttle: (t, ft) => (ft > 12 ? 0.4 : 0) });
  const away = fly(c, { height: (t) => (t < 16 ? 0 : (t - 16) * 25), until: 40, from: 12, throttle: () => 1 });
  want('touch and go: the roll and the climb away are silent', away.length === 0 && down.at(-1).word === 'ten', `${words(down)} | ${words(away)}`);
}

// The file the words are played from.
{
  const file = fileURLToPath(new URL('../public/sounds/callouts.mp3', import.meta.url));
  want('public/sounds/callouts.mp3 is there', existsSync(file));
  if (existsSync(file)) {
    // 48 kbit/s constant, so the size is the length.
    const seconds = (statSync(file).size * 8) / 48000;
    want(`it is as long as ${WORDS.length} slots of ${SLOT} s`, Math.abs(seconds - WORDS.length * SLOT) < 0.3, `${seconds.toFixed(2)} s`);
  }
  const used = ['thousand', 'fiveHundred', 'minimums', 'minimum', 'hundred', 'fifty', 'forty', 'thirty', 'twenty', 'ten', 'retard',
    'eightyKnots', 'hundredKnots', 'v1', 'rotate', 'positiveRate', 'positiveClimb'];
  want('every word that can be said has a slot, and no two share one',
    used.every((w) => slotOf(w) !== null) && new Set(used.map(slotOf)).size === used.length && slotOf('nonsense') === null);
  want('the two Airbuses are Airbuses, the PC-24 and Concorde are not',
    FLEET.a320.callouts === 'airbus' && FLEET.a380.callouts === 'airbus' && !FLEET.pc24.callouts && !FLEET.concorde.callouts);
  want('every aeroplane in the fleet has the voice; a propeller single would not',
    Object.values(FLEET).every((type) => kitFor(type).callouts) && !kitFor({ propeller: true }).callouts);
}

console.log(failed ? `\n${failed} mislukt` : '\nalles goed');
process.exit(failed ? 1 : 0);
