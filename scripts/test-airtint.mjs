// The colour of the light, checked where it can be.
//
// src/fly/airtint.js turns a thermometer and a dew point into what the air
// does to the colour of everything in it. Whether the result *looks* like a
// cold morning is scripts/shot.mjs and a pair of eyes — and the measurement
// there is the ratio of red to blue in the frame, which moved from 0.66 to
// 0.96 between a cold dry morning and a warm humid one over the same
// aerodrome at the same minute.
//
// What is checked here is the part that would be wrong without looking
// wrong: that it is monotonic, that it is bounded, that it switches itself
// off when there is no sun to have a colour, and that it never asks Cesium
// for a value outside what Cesium takes.
import { tintMoved, tintOf, COLD_C, DRY_SPREAD_C, LOW_SUN_DEG, WARM_C } from '../src/fly/airtint.js';

let bad = 0;
const ok = (what, detail = '') => console.log(`  ok  ${what}${detail ? ` — ${detail}` : ''}`);
const fail = (what, detail) => {
  bad += 1;
  console.log(`  XX  ${what}${detail ? ` — ${detail}` : ''}`);
};
const check = (cond, what, detail = '') => (cond ? ok(what, detail) : fail(what, detail));

const HIGH_SUN = { sunDeg: 45 };
const cold = tintOf({ ...HIGH_SUN, tempC: -4, dewC: -16 });
const warm = tintOf({ ...HIGH_SUN, tempC: 26, dewC: 23 });

console.log('Koud en warm');
{
  check(cold.warmth === 0, 'min vier graden is niet warm', `warmte ${cold.warmth}`);
  check(warm.warmth === 1, 'zesentwintig wel', `warmte ${warm.warmth}`);
  check(tintOf({ ...HIGH_SUN, tempC: (COLD_C + WARM_C) / 2, dewC: 0 }).warmth > 0.45,
    'en dertien graden zit er halverwege tussenin');
  const ladder = [-10, 0, 8, 16, 24, 30]
    .map((t) => tintOf({ ...HIGH_SUN, tempC: t, dewC: t - 10 }).warmth);
  check(ladder.every((v, i) => i === 0 || v >= ladder[i - 1]),
    'warmer is nooit kouder');
  // A low sun is warm whatever the thermometer says: the blue has been
  // scattered out of it on its way through the atmosphere.
  const frozen = tintOf({ tempC: -8, dewC: -20, sunDeg: 1 });
  check(frozen.warmth > 0.6,
    `een zon op een graad is goud, ook bij min acht`, `warmte ${frozen.warmth.toFixed(2)}`);
  check(tintOf({ tempC: -8, dewC: -20, sunDeg: LOW_SUN_DEG + 5 }).warmth === 0,
    'en een hoge zon in de vrieskou niet');
}

console.log('Droog en vochtig');
{
  check(cold.damp < 0.1, 'twaalf graden spreiding is droge lucht', `vocht ${cold.damp.toFixed(2)}`);
  check(warm.damp > 0.7, 'drie graden spreiding is niet droog', `vocht ${warm.damp.toFixed(2)}`);
  check(tintOf({ ...HIGH_SUN, tempC: 10, dewC: 10 }).damp === 1,
    'en op het dauwpunt is het verzadigd');
  const spread = [0, 3, 6, 9, DRY_SPREAD_C]
    .map((d) => tintOf({ ...HIGH_SUN, tempC: 10, dewC: 10 - d }).damp);
  check(spread.every((v, i) => i === 0 || v <= spread[i - 1]), 'meer spreiding is minder vocht');
  // Without a dew point the visibility has to answer, because what makes
  // air hard to see through is the same water.
  const blind = tintOf({ ...HIGH_SUN, tempC: 10, visibilityM: 1500 });
  check(blind.damp > 0.9, 'zonder dauwpunt vertelt het zicht het', `vocht ${blind.damp.toFixed(2)}`);
  check(tintOf({ ...HIGH_SUN, tempC: 10, visibilityM: 40000 }).damp === 0,
    'en veertig kilometer zicht is droog');
}

console.log('Wat het met het beeld doet');
{
  check(warm.saturation > cold.saturation,
    'warme lucht is voller van kleur dan koude',
    `${warm.saturation.toFixed(3)} tegen ${cold.saturation.toFixed(3)}`);
  check(cold.skySaturation > warm.skySaturation,
    'maar de koude lucht heeft de diepste hemel',
    `${cold.skySaturation.toFixed(2)} tegen ${warm.skySaturation.toFixed(2)}`);
  check(warm.skyBrightness > cold.skyBrightness,
    'en de vochtige de bleekste', `${warm.skyBrightness.toFixed(2)} tegen ${cold.skyBrightness.toFixed(2)}`);
  // Everything that reaches Cesium has to be inside what Cesium takes, and
  // the ground multipliers have to stay near one or the photograph stops
  // being a photograph.
  const corners = [];
  for (const t of [-20, 0, 15, 40]) {
    for (const d of [0, 5, 15]) {
      for (const sunDeg of [-6, 0, 10, 60]) {
        for (const night of [0, 0.5, 1]) {
          corners.push(tintOf({ tempC: t, dewC: t - d, sunDeg, night }));
        }
      }
    }
  }
  check(corners.every((c) => c.saturation > 0.9 && c.saturation < 1.1),
    'de verzadiging van de grond blijft binnen een tiende van een',
    `${Math.min(...corners.map((c) => c.saturation)).toFixed(3)} tot `
    + `${Math.max(...corners.map((c) => c.saturation)).toFixed(3)}`);
  check(corners.every((c) => c.gamma > 0.9 && c.gamma < 1.1), 'en de gamma ook');
  check(corners.every((c) => Math.abs(c.skySaturation) <= 1 && Math.abs(c.skyBrightness) <= 1
    && Math.abs(c.skyHue) <= 0.2), 'en niets valt buiten wat Cesium aanneemt');
}

console.log('Als er geen zon is');
{
  const dark = tintOf({ tempC: -10, dewC: -20, sunDeg: -20, night: 1 });
  check(dark.saturation === 1 && dark.gamma === 1 && dark.skySaturation === 0,
    's nachts heeft zonlicht geen kleur, want er is geen zonlicht');
  const dusk = tintOf({ tempC: -10, dewC: -20, sunDeg: 0, night: 0.5 });
  check(Math.abs(dusk.saturation - 1) < Math.abs(tintOf({ tempC: -10, dewC: -20, sunDeg: 0 }).saturation - 1),
    'en in de schemering dooft het uit in plaats van om te klappen');
  check(tintOf(null).warmth === 0, 'zonder waarneming gebeurt er niets');
  check(tintOf({ dewC: 3 }).warmth === 0, 'en zonder thermometer ook niet');
}

console.log('Wanneer het de moeite waard is');
{
  check(tintMoved(cold, warm), 'koud tegen warm is het schrijven waard');
  check(!tintMoved(cold, cold), 'hetzelfde tegen zichzelf niet');
  const nudge = tintOf({ ...HIGH_SUN, tempC: -4.05, dewC: -16 });
  check(!tintMoved(cold, nudge), 'en een twintigste graad ook niet');
  check(tintMoved(null, cold) && tintMoved(cold, null), 'de eerste keer altijd wel');
}

console.log(bad === 0 ? '\nAlles klopt.' : `\n${bad} keer niet goed.`);
process.exit(bad === 0 ? 0 : 1);
