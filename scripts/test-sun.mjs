// Where the sun is, against facts that need no almanac.
//
// A solar position routine is easy to write and easy to get subtly wrong — an
// hour out, a sign flipped, the equation of time missing — and the error is
// invisible until somebody notices that the lights come on at four in the
// afternoon in June. So this checks it against things that are true by
// definition rather than against a table somebody has to trust:
//
//   - at the June solstice the declination is +23.44°, so the noon sun stands
//     exactly overhead on the Tropic of Cancer and 23.44° higher than the
//     pole-ward tilt everywhere else;
//   - at an equinox the day is twelve hours long at every latitude;
//   - north of the Arctic Circle the sun does not set in June and does not
//     rise in December;
//   - and at solar noon it is due south from anywhere north of the tropics.
import { sunPosition, horizonDipDeg, nightFactor, darkness, starsOut } from '../src/fly/sun.js';

let bad = 0;
const near = (what, got, want, tol) => {
  const ok = Math.abs(got - want) <= tol;
  if (!ok) bad += 1;
  console.log(`${ok ? '  ok ' : '  XX '} ${what}: ${got.toFixed(3)} (verwacht ${want.toFixed(3)} ±${tol})`);
};
const is = (what, got, want) => {
  const ok = String(got) === String(want);
  if (!ok) bad += 1;
  console.log(`${ok ? '  ok ' : '  XX '} ${what}: ${got} (verwacht ${want})`);
};

const at = (iso) => new Date(iso);
const elevation = (iso, lat, lon) => sunPosition(at(iso), lat, lon).elevationDeg;

// The highest the sun gets in a year, and where it gets there.
console.log('De zonnewende van juni');
// Solar noon on the Greenwich meridian is 12:00 UTC give or take the equation
// of time, which at the solstice is about -2 minutes.
near('overhead op de Kreeftskeerkring', elevation('2026-06-21T12:02:00Z', 23.44, 0), 90, 0.3);
near('Amsterdam om twaalf uur zonnetijd', elevation('2026-06-21T12:02:00Z', 52.37, 0), 90 - 52.37 + 23.44, 0.3);
near('en de kering zelf', sunPosition(at('2026-06-21T12:02:00Z'), 0, 0).elevationDeg, 90 - 23.44, 0.3);

console.log('De zonnewende van december');
near('Amsterdam staat hem 23° lager', elevation('2026-12-21T11:58:00Z', 52.37, 0), 90 - 52.37 - 23.44, 0.3);

console.log('De equinox: overal twaalf uur dag');
// The sharpest statement there is about the equinox, and the one that catches
// a sign error anywhere in the chain: the day is twelve hours long at every
// latitude at once. Counted a minute at a time rather than solved, because a
// count cannot quietly agree with a wrong formula.
const dayMinutes = (iso, lat, lon) => {
  const midnight = Date.parse(`${iso}T00:00:00Z`) - (lon / 15) * 3600000;
  let up = 0;
  for (let minute = 0; minute < 1440; minute += 1) {
    if (sunPosition(midnight + minute * 60000, lat, lon).elevationDeg > 0) up += 1;
  }
  return up;
};
for (const lat of [0, 30, 52.37, -45, 66]) {
  near(`op ${lat}° duurt de dag twaalf uur`, dayMinutes('2026-09-23', lat, 0) / 60, 12, 0.25);
}

console.log('Poolnacht en middernachtzon');
const day = [];
const night = [];
for (let hour = 0; hour < 24; hour += 1) {
  day.push(elevation(`2026-06-21T${String(hour).padStart(2, '0')}:00:00Z`, 78, 15));
  night.push(elevation(`2026-12-21T${String(hour).padStart(2, '0')}:00:00Z`, 78, 15));
}
is('Spitsbergen in juni: de zon gaat niet onder', day.every((e) => e > 0), true);
is('Spitsbergen in december: hij komt niet op', night.every((e) => e < 0), true);
// 90 - 78 - 23.44: the pole's tilt and the latitude, and nothing else.
near('en in december blijft hij 11° onder', Math.max(...night), 90 - 78 - 23.44, 0.3);

console.log('De richting');
near('om zonnetijd twaalf uur staat hij pal zuid',
  sunPosition(at('2026-03-21T12:07:00Z'), 52.37, 0).azimuthDeg, 180, 1.5);
near('en zes uur eerder in het oosten',
  sunPosition(at('2026-03-21T06:07:00Z'), 52.37, 0).azimuthDeg, 90, 3);

console.log('De lengtegraad telt mee');
// An hour of time is fifteen degrees of longitude: noon at 15°E is 11:00 UTC.
near('middag op 15° oost is elf uur UTC',
  sunPosition(at('2026-03-21T11:07:00Z'), 52.37, 15).azimuthDeg, 180, 1.5);

console.log('De kim zakt weg als je klimt');
near('op 35.000 voet', horizonDipDeg(35000 * 0.3048), 3.03, 0.05);
near('op 1.000 voet', horizonDipDeg(1000 * 0.3048), 0.51, 0.05);
is('op de grond niets', horizonDipDeg(0), 0);

console.log('Van zonshoogte naar nacht');
near('de zon staat op: klaarlichte dag', nightFactor(10), 0, 0.001);
near('twee graden boven: nog net dag', nightFactor(2), 0, 0.001);
near('op de horizon: halverwege de schemer', nightFactor(0), 0.25, 0.01);
near('zes graden onder: nacht', nightFactor(-6), 1, 0.001);
near('en dieper blijft nacht', nightFactor(-30), 1, 0.001);

console.log('Hoogte koopt daglicht');
// The same instant over the same field, on the ground and at altitude: the
// aeroplane is still in the sun when the field below it is not.
// Ten past ten on a June evening over Amsterdam: the sun has just gone down
// there, and from 35,000 ft it is still a degree and three quarters up.
const when = '2026-06-21T20:10:00Z';
const ground = darkness(at(when), 52.37, 4.9, 0);
const cruise = darkness(at(when), 52.37, 4.9, 35000 * 0.3048);
is('op de grond is de zon onder', ground.elevationDeg < 0, true);
near('en drie graden hoger vanuit de cockpit', cruise.elevationDeg - ground.elevationDeg, 3.03, 0.05);
is('boven staat hij nog net op', cruise.elevationDeg > 0, true);
is('het veld schemert al', ground.night > 0.3, true);
is('de cockpit nog niet', cruise.night < 0.1, true);

// The star map is only fetched once the sun is low (`starsOut`), so that a
// morning flight does not download 0.87 MB of sky it cannot see. What has to
// hold: none by day, all of them by night, and there before the first lamp.
console.log('\nDe sterren');
is('midden op de dag geen sterren', starsOut(40), false);
is('de standaardochtend ook niet', starsOut(sunPosition(at('2026-09-27T08:00:00Z'), 45.64, 5.88).elevationDeg), false);
is('als de eerste lamp aangaat zijn ze er', starsOut(2), true);
is('en de hele nacht', starsOut(-30), true);
is('net boven de grens: nog niet', starsOut(4.5), false);
// The shortest warning there is: the equator at an equinox, where the sun
// goes straight down. Minutes from "ask for the stars" to "a lamp is on"
// (nightFactor leaves zero) and to the end of civil twilight.
{
  const start = Date.parse('2026-03-20T15:00:00Z');
  const minuteWhen = (test) => {
    for (let m = 0; m < 600; m += 1) if (test(sunPosition(start + m * 60000, 0, 0).elevationDeg)) return m;
    return NaN;
  };
  const asked = minuteWhen((deg) => starsOut(deg));
  const lamp = minuteWhen((deg) => nightFactor(deg) > 0);
  const dark = minuteWhen((deg) => deg < -6);
  near('evenaar: minuten van sterren vragen tot de eerste lamp', lamp - asked, 8, 1);
  near('en tot de eerste ster', dark - asked, 40, 2);
}

// Not an assertion, a number to look at: when the disc's upper limb touches
// the horizon, which is -0.833° once refraction and the semidiameter are
// allowed for, and which is the sunset a newspaper prints.
let set = null;
for (let minute = 0; minute < 1440 && set === null; minute += 1) {
  const t = Date.parse('2026-06-21T00:00:00Z') + minute * 60000;
  if (sunPosition(t, 52.37, 4.9).elevationDeg < -0.833
    && sunPosition(t - 60000, 52.37, 4.9).elevationDeg >= -0.833 && minute > 720) {
    set = new Date(t);
  }
}
console.log(`      zonsondergang Amsterdam 21 juni: ${set?.toISOString().slice(11, 16)} UTC`
  + ` (${new Date((set?.getTime() ?? 0) + 7200000).toISOString().slice(11, 16)} zomertijd)`);

console.log(bad === 0 ? '\nAlles klopt.' : `\n${bad} keer niet goed.`);
process.exit(bad === 0 ? 0 : 1);
