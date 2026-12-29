// The lights of the other aeroplanes, checked against the rule book.
//
// src/fly/craftlamps.js decides where each lamp sits on the airframe, through
// which arc it shows, when it flashes and how far it carries. None of it
// needs a browser, and a screenshot would not catch an error in it: a green
// lamp on the left wing looks like a lamp. So it is checked here, against
// the figures every aeroplane is certified to (red left and green right
// through 110° each, white aft through 140°, a beacon 40 to 100 times a
// minute), and against the model the lamps have to sit on.
//
// What this cannot check is how it reads in the dark. That is a pair of
// eyes: `fly.html?start=EHAM&time=22:00`.
import { readFileSync } from 'node:fs';
import { SHAPES } from '../src/fly/aircraft.js';
import { PROP } from '../src/fly/airframes.js';
import { FLEET } from '../src/fly/fleet.js';
import {
  LAMPS, LIGHT_LAMPS, PROP_LAMPS, OWN_LAMPS, OWN_STROBE_KT, NAV_ARC, LANDING_ARC, FLASH_PERIOD_MS, REACH_M,
  arc, burn, carried, fixed, flashing, frameOf, lampAt, lampsNow, ownCraft, seenFrom, switchedOn,
} from '../src/fly/craftlamps.js';

let bad = 0;
const ok = (what, detail = '') => console.log(`  ok  ${what}${detail ? ` — ${detail}` : ''}`);
const fail = (what, detail) => {
  bad += 1;
  console.log(`  XX  ${what}${detail ? ` — ${detail}` : ''}`);
};
const check = (cond, what, detail = '') => (cond ? ok(what, detail) : fail(what, detail));
const near = (a, b, tol) => Math.abs(a - b) <= tol;

/** How far `p` is above `origin` along the local vertical at `where`, in metres. */
const dot3 = (p, origin, where) => {
  const la = where.lat * (Math.PI / 180); const lo = where.lon * (Math.PI / 180);
  const zenith = [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)];
  return (p[0] - origin[0]) * zenith[0] + (p[1] - origin[1]) * zenith[1] + (p[2] - origin[2]) * zenith[2];
};
const lamp = (colour, kind = 'nav') => LAMPS.find((l) => l.kind === kind && l.colour === colour);
const red = lamp('red'); const green = lamp('green'); const white = lamp('white');
const landing = lamp('landing', 'landing');
const M = 111320;
const DEG = Math.PI / 180;
/** A place `north` and `east` metres from another, `up` metres higher. */
const from = (p, north, east, up = 0) => fixed(p.lat + north / M, p.lon + east / (M * Math.cos(p.lat * DEG)), (p.alt ?? 0) + up);

console.log('Which lamp you see from where');
{
  const seen = (rel) => ['red', 'green', 'white'].filter((c) => arc(lamp(c), rel) > 0.5).join('+') || 'none';
  check(seen(0) === 'red+green', 'head on: red and green together', seen(0));
  check(seen(60) === 'green', 'from its right: green only', seen(60));
  check(seen(-60) === 'red', 'from its left: red only', seen(-60));
  check(seen(180) === 'white' && seen(-150) === 'white' && seen(150) === 'white', 'from behind: white only');
  check(seen(NAV_ARC - 4) === 'green' && seen(NAV_ARC + 4) === 'white', `the green hands over to the white at ${NAV_ARC}°`);
  check(seen(-NAV_ARC + 4) === 'red' && seen(-NAV_ARC - 4) === 'white', `and the red at −${NAV_ARC}°`);
  // Never dark and never all three: walked round in half degrees.
  let dark = 0; let most = 0; let whiteDeg = 0;
  for (let rel = -180; rel < 180; rel += 0.5) {
    const sum = arc(red, rel) + arc(green, rel) + arc(white, rel);
    if (sum < 0.99) dark += 1;
    most = Math.max(most, [red, green, white].filter((l) => arc(l, rel) > 0.01).length);
    whiteDeg += arc(white, rel) * 0.5;
  }
  check(dark === 0, 'no bearing from which nothing shows', `${dark} of 720`);
  check(most === 2, 'never more than two colours at once', `${most}`);
  check(near(whiteDeg, 360 - 2 * NAV_ARC, 1), 'the tail lamp covers 140°', `${whiteDeg.toFixed(1)}°`);
  check(arc(red, 400) === arc(red, 40) && arc(green, -320) === arc(green, 40), 'bearings past ±180° are wrapped');
  check(arc(landing, 0) === 1 && arc(landing, LANDING_ARC + 10) === 0 && arc(landing, 180) === 0, 'the landing light is a beam: ahead only');
  check(arc(lamp('beacon', 'beacon'), 123) === 1 && arc(lamp('flash', 'strobe'), -77) === 1, 'beacon and strobes show all round');
}

console.log('Where the lamps sit');
{
  const tips = LAMPS.filter((l) => l.kind === 'nav' && l.colour !== 'white');
  const span = Math.abs(tips[0].at[0] - tips[1].at[0]);
  check(near(span, 34, 1.5), 'wingtip lamps a narrowbody span apart', `${span.toFixed(1)} m (A320 34.1, 737 34.3)`);
  check(red.at[0] < 0 && green.at[0] > 0, 'red on the left, green on the right');
  check(white.at[1] < -18.8 && Math.abs(white.at[0]) < 0.01, 'white behind the tail cone', `${white.at[1]} m, cone ends at −18.8`);
  check(landing.at[1] > 18.8, 'landing light ahead of the nose', `${landing.at[1]} m`);
  const beacons = LAMPS.filter((l) => l.kind === 'beacon');
  check(beacons.length === 2 && beacons[0].at[2] > 2.04 && beacons[1].at[2] < -2.04, 'a beacon above and one below the fuselage', 'skin at ±2.04 m');
  check(LAMPS.filter((l) => l.kind === 'strobe').length === 3, 'strobes on both tips and the tail');

  // Heading east at Schiphol: the right wing points south.
  const craft = { lat: 52.31, lon: 4.76, alt: 300, heading: 90, size: 1 };
  const body = frameOf(craft);
  const g = lampAt(body, green); const r = lampAt(body, red); const w = lampAt(body, white);
  const south = from(craft, -16.75, -2.8, 0.25);
  const off = Math.hypot(g[0] - south[0], g[1] - south[1], g[2] - south[2]);
  check(off < 0.05, 'heading east, the green lamp is on the south tip', `${off.toFixed(3)} m off`);
  check(near(Math.hypot(g[0] - r[0], g[1] - r[1], g[2] - r[2]), span, 0.001), 'tip to tip is the span in the world too');
  const behind = from(craft, 0, -19.1, 1.25);
  check(Math.hypot(w[0] - behind[0], w[1] - behind[1], w[2] - behind[2]) < 0.05, 'and the tail lamp to the west');
  // Banked 30° to the right the right tip is lower, pitched up the nose is higher.
  const height = (p) => Math.hypot(...p) - Math.hypot(...fixed(craft.lat, craft.lon, 0));
  const banked = frameOf({ ...craft, bank: 30 });
  const drop = height(lampAt(banked, red)) - height(lampAt(banked, green));
  check(near(drop, span * Math.sin(30 * DEG), 0.2), 'banked right 30°, the green tip is lower', `${drop.toFixed(1)} m`);
  const up = frameOf({ ...craft, pitch: 10 });
  const rise = height(lampAt(up, landing)) - height(lampAt(up, white));
  // 38.3 m between them along the axis, and the tail lamp sits 1.65 m higher on the airframe.
  const want = 38.3 * Math.sin(10 * DEG) - 1.65 * Math.cos(10 * DEG);
  check(near(rise, want, 0.05), 'pitched up 10°, the nose lamp is above the tail lamp', `${rise.toFixed(2)} m, by hand ${want.toFixed(2)}`);
  const big = frameOf({ ...craft, size: 1.55 });
  const wide = Math.hypot(...lampAt(big, green).map((v, i) => v - lampAt(big, red)[i]));
  check(near(wide, span * 1.55, 0.01), 'a widebody carries them further apart', `${wide.toFixed(1)} m`);
  // The earth-fixed frame is the one Cesium uses: the poles and the equator.
  const eq = fixed(0, 0, 0); const pole = fixed(90, 0, 0);
  check(near(eq[0], 6378137, 0.001) && near(pole[2], 6356752.314, 0.01), 'WGS 84 radii', `${eq[0]} and ${pole[2].toFixed(3)}`);
}

console.log('On a light aircraft');
{
  // scripts/build-light.mjs: 11.04 m across, 8.2 m from spinner to tail cone.
  check(LIGHT_LAMPS.length === LAMPS.length && LIGHT_LAMPS.every((l, i) => l.kind === LAMPS[i].kind && l.colour === LAMPS[i].colour),
    'the same nine lamps, in the same order');
  const xs = LIGHT_LAMPS.map((l) => l.at[0]); const ys = LIGHT_LAMPS.map((l) => l.at[1]);
  check(near(Math.max(...xs) - Math.min(...xs), 11.04, 0.3), 'tip to tip as the model', `${(Math.max(...xs) - Math.min(...xs)).toFixed(2)} m`);
  check(Math.max(...ys) < 3.6 && Math.min(...ys) > -5.1, 'nothing ahead of the spinner or behind the tail');
  const p = { lat: 52, lon: 5, alt: 10, heading: 90, pitch: 0, bank: 0, size: 0.46, light: true };
  const body = frameOf(p);
  check(body.lamps === LIGHT_LAMPS && body.size === 1, 'a light aircraft hangs them on its own airframe, at its own size');
  check(frameOf({ ...p, light: false }).lamps === LAMPS, 'an airliner on the narrowbody');
  const tip = lampAt(body, body.lamps[1]);
  const d = Math.hypot(...tip.map((v, i) => v - body.origin[i]));
  check(d < 6, 'its green lamp is at its own wingtip, not a liner\'s', `${d.toFixed(2)} m from the middle`);
}

console.log('On a propeller airliner');
{
  const xs = PROP_LAMPS.map((l) => l.at[0]);
  check(PROP_LAMPS.length === LAMPS.length && PROP_LAMPS.every((l, i) => l.kind === LAMPS[i].kind && l.colour === LAMPS[i].colour), 'the same nine lamps, in the same order');
  check(near(Math.max(...xs) - Math.min(...xs), PROP.span, 0.6), 'tip to tip as the model', `${(Math.max(...xs) - Math.min(...xs)).toFixed(1)} m`);
  const body = frameOf({ lat: 60, lon: 5, alt: 10, size: 0.76, prop: true });
  check(body.lamps === PROP_LAMPS && body.size === 0.76, 'on its own airframe, as big as that is drawn');
}

console.log('Seen from the cockpit');
{
  const night = burn(1, 40000);
  const craft = { lat: 52.31, lon: 4.76, alt: 600, heading: 0, size: 1, phase: 'final', landing: true, seed: 0, twice: false };
  const body = frameOf(craft);
  const colours = (eye, ms = 300) => {
    const now = lampsNow(craft, body, eye, night, ms) ?? [];
    return LAMPS.filter((l, i) => now[i] > 0).map((l) => l.colour).join('+') || 'none';
  };
  const where = seenFrom(body, from(craft, 3000, 3000));
  check(near(where.rel, 45, 0.5) && near(where.distance, 4243, 15), 'an eye 3 km north-east is 45° to its right', `${where.rel.toFixed(1)}°, ${where.distance.toFixed(0)} m`);
  check(near(seenFrom(body, from(craft, 0, -2000)).rel, -90, 0.5), 'and one to the west is on its left');
  check(colours(from(craft, 4000, 0)) === 'red+green+landing', 'ahead of it, between flashes: red, green and the landing light', colours(from(craft, 4000, 0)));
  check(colours(from(craft, -4000, 0)) === 'white', 'behind it: one white lamp', colours(from(craft, -4000, 0)));
  check(colours(from(craft, 0, 4000)) === 'green', 'abeam on its right: green', colours(from(craft, 0, 4000)));
  check(colours(from(craft, -4000, 0), 20) === 'white+flash+flash+flash', 'in the strobe flash: the three strobes as well', colours(from(craft, -4000, 0), 20));
  check(colours(from(craft, -4000, 0), 600) === 'white+beacon+beacon', 'and half a second later the beacon', colours(from(craft, -4000, 0), 600));
  check(colours(from(craft, -20000, 0)) === 'none' && colours(from(craft, -20000, 0), 20).startsWith('flash'), 'at 20 km the position lamps are gone and the strobes are not');
  check(lampsNow(craft, body, from(craft, -60000, 0), night, 20) === null, 'at 60 km nothing', 'so no point is written');
  // Above it and banking does not change which side you are on.
  const turned = frameOf({ ...craft, bank: 25 });
  check(near(seenFrom(turned, from(craft, 0, 4000, 800)).rel, 90, 0.5), 'the arc is by the compass, whatever the bank');
}

console.log('What is switched on when');
{
  check(switchedOn('parked') === null && switchedOn(undefined) === null, 'cold on the stand: nothing');
  for (const phase of ['push', 'taxiOut', 'hold', 'taxiIn']) {
    const on = switchedOn(phase);
    if (!(on && on.nav && on.beacon && !on.strobe)) fail(`${phase}: beacon and position lamps, no strobes`);
  }
  ok('pushed back and taxiing: beacon and position lamps, no strobes');
  for (const phase of ['lineup', 'ready', 'takeoff', 'climb', 'final', 'landing', 'air']) {
    const on = switchedOn(phase);
    if (!(on && on.nav && on.beacon && on.strobe)) fail(`${phase}: strobes as well`);
  }
  ok('on the runway and in the air: strobes as well');
  const craft = { lat: 10, lon: 20, alt: 100, heading: 0, size: 1, phase: 'parked', landing: true };
  check(lampsNow(craft, frameOf(craft), from(craft, 500, 0), burn(1, 40000), 20) === null, 'a parked aeroplane writes no lamp');
  const taxi = { ...craft, phase: 'taxiOut', landing: false };
  const now = lampsNow(taxi, frameOf(taxi), from(taxi, 500, 0), burn(1, 40000), 20);
  check(now && LAMPS.every((l, i) => (l.kind === 'strobe' || l.kind === 'landing' ? now[i] === 0 : true)), 'a taxiing one never flashes white');
}

console.log('The flashing');
{
  let beacon = 0; let strobe = 0; let twice = 0; let both = 0; let starts = 0; let was = false;
  for (let ms = 0; ms < 60000; ms += 1) {
    const b = flashing('beacon', ms); const s = flashing('strobe', ms);
    beacon += b; strobe += s; twice += flashing('strobe', ms, 0, true); both += b && s;
    if (b && !was) starts += 1;
    was = b;
  }
  check(starts >= 40 && starts <= 100, 'the beacon flashes 40 to 100 times a minute', `${starts}`);
  check(both === 0, 'beacon and strobe are never alight together');
  check(twice === strobe * 2, 'a double flash is two of the single one');
  const on = strobe / (60000 / FLASH_PERIOD_MS);
  check(on >= 50 && on <= 120, 'a strobe flash lasts at least three frames at 60 a second', `${on.toFixed(0)} ms`);
  check(flashing('strobe', 10, 0) && !flashing('strobe', 10, 500), 'two aeroplanes with different seeds do not flash as one');
  check(flashing('strobe', -1090, 0), 'a clock before zero still flashes');
  check(near(beacon / starts, 150, 3), 'a beacon flash is 150 ms', `${(beacon / starts).toFixed(0)} ms`);
}

console.log('The hour and the weather');
{
  const day = burn(0, 40000); const dusk = burn(0.5, 40000); const night = burn(1, 40000);
  check(day.alpha.nav === 0, 'position lamps are nothing in sunshine');
  check(day.alpha.strobe > 0.4 && day.alpha.beacon > 0.4 && day.alpha.landing === 1, 'strobe, beacon and landing light are on by day');
  check(day.reach.strobe < 8000 && day.reach.strobe > 3000, 'but by day a strobe carries a few kilometres', `${day.reach.strobe} m`);
  check(day.reach.landing > 20000, 'and the landing light is seen from far off at noon, as before', `${day.reach.landing} m`);
  check(night.alpha.nav === 1 && night.alpha.strobe === 1, 'at night everything burns fully');
  check(night.reach.nav === REACH_M.nav && night.reach.strobe === REACH_M.strobe, 'and carries its design range', `${REACH_M.nav / 1000} and ${REACH_M.strobe / 1000} km`);
  check(dusk.alpha.nav > day.alpha.nav && dusk.alpha.nav < night.alpha.nav && dusk.size > day.size && dusk.size < night.size, 'dusk is in between', `${dusk.alpha.nav.toFixed(2)}`);
  const fog = burn(1, 800); const mist = burn(0, 3000);
  check(fog.reach.strobe < 1300 && fog.reach.nav < 1300, 'in 800 m of fog nothing carries past the fog', `${fog.reach.strobe} m`);
  check(mist.alpha.nav > 0.5, 'in daytime mist the position lamps are worth having on', `${mist.alpha.nav.toFixed(2)}`);
  check(carried(10000, 5000) === 1 && carried(10000, 10000) === 0 && carried(10000, 9000) > 0 && carried(10000, 9000) < 1, 'a lamp fades over the last of its reach');
  const blind = burn(1, NaN);
  check(carried(0, 0) === 0 && blind.reach.nav === REACH_M.nav && blind.alpha.nav === 1, 'no visibility reported: clear air, and no NaN');
}

console.log('Your own aeroplane');
{
  const KT = 0.514444;
  const here = { lat: 45.64, lon: 5.88, alt: 600 };
  const night = burn(1, 40000);
  const flying = { ...here, heading: 30 * DEG, pitch: 4 * DEG, bank: -10 * DEG, onGround: false, groundSpeed: 120 * KT };
  for (const [id, type] of Object.entries(FLEET)) {
    const lamps = OWN_LAMPS[type.shape];
    if (!lamps) { fail(`${id}: a table of lamps`); continue; }
    const half = type.spanM / 2;
    const [port, starboard, tail, top, belly, flashL, flashR, flashTail, nose] = lamps;
    check(lamps.length === LAMPS.length && lamps.every((l, i) => l.kind === LAMPS[i].kind && l.colour === LAMPS[i].colour),
      `${id}: the same nine lamps in the same order`);
    check(port.colour === 'red' && port.at[0] < 0 && starboard.colour === 'green' && starboard.at[0] > 0 && port.at[0] === -starboard.at[0],
      `${id}: red on the left tip, green on the right`);
    check(starboard.at[0] > half && starboard.at[0] - half < 0.35 && flashR.at[0] > half && flashR.at[0] - half < 0.35 && flashL.at[0] === -flashR.at[0],
      `${id}: tip lamps just outside its ${type.spanM} m of span`, `${(starboard.at[0] - half).toFixed(2)} m outside`);
    check(tail.at[1] < 0 && lamps.every((l) => l.at[1] >= tail.at[1]) && flashTail.at[1] === tail.at[1] && tail.at[0] === 0,
      `${id}: nothing is further aft than the tail lamp`, `${tail.at[1]} m`);
    check(top.at[2] > 0 && belly.at[2] < 0 && top.at[0] === 0 && belly.at[0] === 0, `${id}: a beacon above and one below`);
    check(nose.at[1] > 0 && lamps.every((l) => l.at[1] <= nose.at[1]), `${id}: the landing light furthest forward`, `${nose.at[1]} m`);

    // From its own chase camera: behind and above. The tail lamp, never the
    // wingtip colours; the strobes when they fire; the beacon in its turn.
    const craft = ownCraft(type.shape, flying, { outside: true, at: null, landing: true });
    const frame = frameOf(craft);
    const back = type.chase.back; const up = type.chase.up;
    const eye = [0, 1, 2].map((i) => frame.origin[i] - back * frame.forward[i] + up * frame.up[i]);
    const steady = [...lampsNow({ ...craft, seed: 0, twice: false }, frame, eye, night, 300)];
    check(steady[0] === 0 && steady[1] === 0 && steady[2] === 1 && steady[8] === 0,
      `${id}: from the chase camera the white tail lamp, no red, no green, no landing light`);
    const flash = [...lampsNow({ ...craft, seed: 0, twice: false }, frame, eye, night, 20)];
    check(flash[5] === 1 && flash[6] === 1 && flash[7] === 1, `${id}: and its strobes when they fire`);
    // From ahead of the nose, as the free camera or the film may be.
    const ahead = [0, 1, 2].map((i) => frame.origin[i] + 300 * frame.level.forward[i]);
    const front = [...lampsNow({ ...craft, seed: 0, twice: false }, frame, ahead, night, 300)];
    check(front[0] > 0.9 && front[1] > 0.9 && front[2] === 0 && front[8] === 1, `${id}: from ahead red, green and the landing light`);
    // From straight above, the top-down view: all three position lamps, steadily.
    const level = frameOf(ownCraft(type.shape, { ...flying, pitch: 0, bank: 0 }));
    const overhead = (east) => {
      const p = fixed(here.lat, here.lon + east / (M * Math.cos(here.lat * DEG)), here.alt + 900);
      return [...lampsNow({ ...craft, seed: 0, twice: false }, level, p, night, 300)];
    };
    check([-2, 0, 2].every((east) => { const o = overhead(east); return o[0] === 1 && o[1] === 1 && o[2] === 1 && o[8] === 0; }),
      `${id}: from straight above red, green and white together, whichever side of the middle the camera is`);
    // The lamps turn with the aeroplane: the tip lamp is where the wing is.
    const tip = lampAt(frame, starboard);
    const want = [0, 1, 2].map((i) => frame.origin[i] + starboard.at[0] * frame.right[i] + starboard.at[1] * frame.forward[i] + starboard.at[2] * frame.up[i]);
    const below = dot3(tip, frame.origin, here);
    check(Math.hypot(tip[0] - want[0], tip[1] - want[1], tip[2] - want[2]) < 1e-6 && below > 0,
      `${id}: banked left, the right tip is ${below.toFixed(1)} m above the middle`);
  }
  const craft = (a, how) => ownCraft('pc24', { ...here, heading: 0, pitch: 0, bank: 0, ...a }, how);
  check(craft({ onGround: true, groundSpeed: 5 }, { outside: false }) === null, 'from the flight deck: no lamps drawn at all');
  check(ownCraft('zeppelin', { ...here }) === null && ownCraft('pc24', { lat: NaN, lon: 0 }) === null, 'an unknown type or no position: none, and nothing thrown');
  const taxi = craft({ onGround: true, groundSpeed: 8 * KT });
  check(taxi.phase === 'taxiOut' && switchedOn(taxi.phase).strobe === false && switchedOn(taxi.phase).beacon, 'taxiing: position lamps and beacon, no strobes');
  check(craft({ onGround: true, groundSpeed: 0 }, { onRunway: true }).phase === 'air', 'lined up on the runway: strobes on');
  check(craft({ onGround: true, groundSpeed: (OWN_STROBE_KT + 5) * KT }).phase === 'air', `rolling faster than ${OWN_STROBE_KT} kt where no tower knows the runway: strobes on`);
  check(craft({ onGround: false, groundSpeed: 90 * KT }).phase === 'air', 'in the air: strobes on');
  check(ownCraft('a320', { ...here }).flashes === 2 && ownCraft('pc24', { ...here }).flashes === 1, 'the Airbus flashes twice, the PC-24 once');
  // Drawn where the model is drawn, not where lat/lon/alt say (the stance lifts it).
  const lifted = fixed(here.lat, here.lon, here.alt + 0.37);
  const placed = frameOf(craft({ onGround: true }, { at: { x: lifted[0], y: lifted[1], z: lifted[2] } }));
  check(placed.origin.every((v, i) => v === lifted[i]) && placed.lamps === OWN_LAMPS.pc24 && placed.size === 1, 'hung on the place the model is drawn at, at its own size');
  const day = lampsNow({ ...craft({ onGround: false }), seed: 0, twice: false }, placed, [placed.origin[0] + 60, placed.origin[1], placed.origin[2]], burn(0, 40000), 20);
  check(day && day[0] === 0 && day[5] > 0.4, 'by day: strobes, no position lamps');
}

console.log('Your own lamps against the model they hang on');
{
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  // Metres of the line from `lamp` to `eye` before it leaves the last skin; 0 is a clear view.
  const hidden = (triangles, eye, lamp) => {
    const d = sub(eye, lamp); let far = 0;
    for (const [a, b, c] of triangles) {
      const e1 = sub(b, a); const e2 = sub(c, a); const p = cross(d, e2); const det = dot(e1, p);
      if (Math.abs(det) < 1e-12) continue;
      const t = sub(lamp, a); const u = dot(t, p) / det;
      if (u < 0 || u > 1) continue;
      const q = cross(t, e1); const v = dot(d, q) / det;
      if (v < 0 || u + v > 1) continue;
      const k = dot(e2, q) / det;
      if (k > 1e-6 && k <= 1) far = Math.max(far, k * Math.hypot(...d));
    }
    return far;
  };
  /** The detailed PC-24: every triangle of the file, in metres right, forward, up. */
  const fromGlb = (path) => {
    const file = readFileSync(new URL(path, import.meta.url));
    const size = file.readUInt32LE(12);
    const json = JSON.parse(file.subarray(20, 20 + size).toString());
    const read = (index, n) => {
      const a = json.accessors[index]; const view = json.bufferViews[a.bufferView];
      const [bytes, get] = { 5126: [4, 'readFloatLE'], 5125: [4, 'readUInt32LE'], 5123: [2, 'readUInt16LE'], 5121: [1, 'readUInt8'] }[a.componentType];
      const from = 28 + size + (view.byteOffset ?? 0) + (a.byteOffset ?? 0);
      return Array.from({ length: a.count }, (_, i) => Array.from({ length: n }, (__, k) => file[get](from + i * (view.byteStride ?? bytes * n) + k * bytes)));
    };
    return json.nodes.flatMap((node) => json.meshes[node.mesh].primitives.flatMap((p) => {
      const m = node.matrix;
      const at = read(p.attributes.POSITION, 3).map((v) => [0, 1, 2].map((k) => m[k] * v[0] + m[4 + k] * v[1] + m[8 + k] * v[2] + m[12 + k]));
      const ids = read(p.indices, 1);
      return Array.from({ length: ids.length / 3 }, (_, i) => [0, 1, 2].map((k) => at[ids[3 * i + k][0]]));
    }));
  };
  const fromShape = (shape) => SHAPES[shape]().flatMap(({ faces }) => faces.flatMap((face) => {
    const f = face.map(([x, y, z]) => [-y, x, z]);
    return f.slice(2).map((c, i) => [f[0], f[i + 1], c]);
  }));
  for (const [id, type] of Object.entries(FLEET)) {
    const triangles = type.shape === 'pc24' ? fromGlb('../public/fly/own/pc24.glb') : fromShape(type.shape);
    const far = type.spanM * 2;
    const names = ['red', 'green', 'tail', 'top beacon', 'belly beacon', 'left strobe', 'right strobe', 'tail strobe', 'landing light'];
    const sees = (from, eye, which) => {
      const lost = which.map((i) => [names[i], hidden(triangles, eye, OWN_LAMPS[type.shape][i].at)]).filter(([, m]) => m > 0);
      check(!lost.length, `${id}: ${from}, nothing of the aeroplane in front of ${which.map((i) => names[i]).join(', ')}`, lost.map(([n, m]) => `${n} hidden, ${m.toFixed(2)} m deep`).join('; '));
    };
    sees('from the chase camera', [0, -type.chase.back, type.chase.up], [2, 5, 6, 7]);
    sees('from the left', [-far, 0, 4], [0, 3, 5]);
    sees('from the right', [far, 0, 4], [1, 3, 6]);
    sees('from ahead', [0, far, 3], [0, 1, 8]);
    sees('from above', [0, 0, 200], [0, 1, 3, 5, 6]);
    sees('from below', [0, 10, -200], [4]);
  }
}

console.log(bad ? `\n${bad} check(s) failed` : '\nAll checks passed');
process.exit(bad ? 1 : 0);
