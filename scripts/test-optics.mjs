// The eye, checked where it can be: the arithmetic.
//
// How a picture *looks* is not a number and is not checked here — that is
// scripts/shot.mjs and a pair of eyes, and it is how the bloom was tuned and
// how Cesium's HDR was found to be wrong for this scene. What is checked
// here is the part that would be wrong in a way nobody notices: that the eye
// adapts at the rate an eye adapts, in the direction an eye adapts, and that
// it takes the same time on a slow machine as on a fast one.
import {
  adapt,
  shakeAt,
  wantedExposure,
  NIGHT_EXPOSURE,
  CLOUD_EXPOSURE,
  OPEN_UP_S,
  STOP_DOWN_S,
} from '../src/fly/optics.js';

let bad = 0;
const ok = (what, detail = '') => console.log(`  ok  ${what}${detail ? ` — ${detail}` : ''}`);
const fail = (what, detail) => {
  bad += 1;
  console.log(`  XX  ${what}${detail ? ` — ${detail}` : ''}`);
};
const check = (cond, what, detail = '') => (cond ? ok(what, detail) : fail(what, detail));

console.log('De pupil');
{
  check(wantedExposure(null) === 1, 'zonder weer verandert er niets aan het beeld');
  check(wantedExposure({ night: 0 }) === 1, 'en op klaarlichte dag ook niet');
  check(Math.abs(wantedExposure({ night: 1 }) - NIGHT_EXPOSURE) < 1e-9,
    's nachts gaat hij open', `${wantedExposure({ night: 1 }).toFixed(2)}`);
  check(wantedExposure({ night: 0, inCloud: true }) < 1,
    'in de wolk knijpt hij dicht', `${wantedExposure({ night: 0, inCloud: true }).toFixed(2)}`);
  check(Math.abs(wantedExposure({ night: 0, inCloud: true }) - CLOUD_EXPOSURE) < 1e-9,
    'en precies zoveel als opgeschreven staat');
  const veil = wantedExposure({ night: 0, veil: true });
  check(veil < 1 && veil > CLOUD_EXPOSURE,
    'een sluier cirrus is minder dan erin zitten, maar niet niets', `${veil.toFixed(2)}`);
  const stappen = [0, 0.25, 0.5, 0.75, 1].map((n) => wantedExposure({ night: n }));
  check(stappen.every((v, i) => i === 0 || v > stappen[i - 1]),
    'donkerder is altijd meer pupil, nooit minder');
}

console.log('De aanpassing');
{
  check(adapt(1, 1.5, 0) === 1, 'zonder tijd gebeurt er niets');
  // Dark to light is protective and fast; light to dark takes far longer.
  // The classic asymmetry, and the reason a tunnel is black for a moment.
  const dicht = adapt(1.5, 1, STOP_DOWN_S);
  const open = adapt(1, 1.5, STOP_DOWN_S);
  check(Math.abs(dicht - 1) < Math.abs(open - 1.5),
    'dichtknijpen gaat sneller dan opengaan',
    `na ${STOP_DOWN_S}s: ${dicht.toFixed(2)} tegen ${open.toFixed(2)}`);
  check(Math.abs(adapt(1.5, 1, STOP_DOWN_S) - (1 + 0.5 * Math.exp(-1))) < 1e-9,
    'en precies met de opgegeven tijdconstante');
  // Same wall-clock on a phone and on a desktop: sixty small steps must land
  // where four big ones do.
  let traag = 1;
  for (let i = 0; i < 4; i += 1) traag = adapt(traag, NIGHT_EXPOSURE, OPEN_UP_S / 4);
  let snel = 1;
  for (let i = 0; i < 60; i += 1) snel = adapt(snel, NIGHT_EXPOSURE, OPEN_UP_S / 60);
  check(Math.abs(traag - snel) < 0.01,
    'vier grote stappen komen uit waar zestig kleine uitkomen',
    `${traag.toFixed(3)} tegen ${snel.toFixed(3)}`);
  // Twenty-four seconds at sixty frames, which is ten time constants. Six
  // seconds is not "eventually": at one time constant and a bit it is still
  // 1.465, which is the kind of number that looks like an error and is not.
  let eye = 1;
  for (let i = 0; i < 1500; i += 1) eye = adapt(eye, NIGHT_EXPOSURE, 0.016);
  check(Math.abs(eye - NIGHT_EXPOSURE) < 0.001, 'en uiteindelijk is hij er', `${eye.toFixed(3)}`);
  let half = 1;
  for (let i = 0; i < Math.round(OPEN_UP_S * 60); i += 1) half = adapt(half, NIGHT_EXPOSURE, 1 / 60);
  check(Math.abs(half - (1 + (NIGHT_EXPOSURE - 1) * (1 - Math.exp(-1)))) < 0.005,
    'en na een tijdconstante is hij twee derde van de weg', `${half.toFixed(3)}`);
}

console.log('De trilling');
{
  const air = { onGround: false, speedKt: 250 };
  const stil = shakeAt(3.2, air, false);
  check(stil.right === 0 && stil.up === 0 && stil.forward === 0,
    'in rustige lucht staat het beeld stil');
  const bonk = shakeAt(3.2, air, true);
  check(Math.abs(bonk.up) > 0 || Math.abs(bonk.right) > 0, 'in de wolk niet meer');
  const stil2 = shakeAt(5.0, { onGround: true, groundSpeedKt: 0 });
  check(stil2.up === 0, 'en met de rem erop aan de grond ook niet');
  // The ride gets rougher with speed and then smooths out again: past about
  // eighty knots the wheels skip the joints rather than drop into them.
  const amp = (kt) => {
    let most = 0;
    for (let t = 0; t < 6; t += 0.01) {
      most = Math.max(most, Math.abs(shakeAt(t, { onGround: true, groundSpeedKt: kt }).up));
    }
    return most;
  };
  const taxi = amp(15);
  const rol = amp(60);
  const snelrol = amp(140);
  check(rol > taxi, 'harder rijden is meer schudden', `${rol.toFixed(4)} tegen ${taxi.toFixed(4)} m`);
  check(snelrol < rol, 'maar bij afzetsnelheid wordt het weer glad',
    `${snelrol.toFixed(4)} tegen ${rol.toFixed(4)} m`);
  check(rol < 0.05, 'en het blijft centimeters, geen aardbeving', `${(rol * 100).toFixed(1)} cm`);
  // Nothing here may repeat in a way the eye can catch.
  const a = shakeAt(10, { onGround: true, groundSpeedKt: 50 });
  const b = shakeAt(11, { onGround: true, groundSpeedKt: 50 });
  check(Math.abs(a.up - b.up) > 1e-6, 'en het herhaalt zich niet elke seconde');
}

console.log(bad === 0 ? '\nAlles klopt.' : `\n${bad} keer niet goed.`);
process.exit(bad === 0 ? 0 : 1);
