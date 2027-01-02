#!/usr/bin/env node
// How the landing was, measured in the real flight model.
//
//   node scripts/test-landing.mjs            a minute or two, no network, no browser
//   node scripts/test-landing.mjs --trace    with every card
//
// `src/fly/landing.js` tells a visitor how hard, how fast and where on the
// runway the wheels touched. A number on a card is only worth showing if it
// is the number, so this flies landings with the browser's own Fdm class
// (src/fly/jsbsim.js) in every aeroplane — to a chosen rate of descent, onto
// a runway laid at a known place — and compares what the card says with what
// the test measured itself. Then the things that are not landings.
import { readFile } from 'node:fs/promises';
import { JSBSimSdk } from '@0x62/jsbsim-wasm';
import { wasmBinaryUrl, wasmModuleUrl } from '@0x62/jsbsim-wasm/wasm';
import { FLEET, vrefFor } from '../src/fly/fleet.js';
import { wrapFdm } from '../src/fly/jsbsim.js';
import { approachEnds } from '../src/fly/approach.js';
import { createLandingWatch, describeLanding, whereOnRunway } from '../src/fly/landing.js';

const FT = 0.3048;
const DEG = Math.PI / 180;
const M = 111320;
const DT = 1 / 60;
const trace = process.argv.includes('--trace');

let bad = 0;
const yes = (what, ok, detail = '') => {
  if (!ok) bad += 1;
  console.log(`${ok ? '  ok ' : '  XX '} ${what}${detail ? `: ${detail}` : ''}`);
};
const fpm = (ms) => Math.round((ms / FT) * 60);

// Every arrival starts at 52 N 5 E heading east. The runway is 09/27, 3 km
// by 45 m, with the 09 threshold `thresholdM` further east, on latitude `lat`
// (nobody holds the wings level in these arrivals, so they wander).
const LAT = 52;
const LON = 5;
const SCALE = Math.cos(LAT * DEG);
const runwayAt = (thresholdM, lat = LAT, lengthM = 3000) => {
  const le = LON + thresholdM / (M * SCALE);
  const he = LON + (thresholdM + lengthM) / (M * SCALE);
  return approachEnds({
    ident: 'TEST', name: 'Rekenveld', lat, lon: (le + he) / 2, elevationFt: 0, country: 'XX',
    runways: [{
      leLat: lat, leLon: le, heLat: lat, heLon: he,
      lengthFt: lengthM / FT, widthFt: 45 / FT, surface: 'ASP',
      leId: '09', heId: '27', leDisplacedFt: 0, heDisplacedFt: 0, measured: false,
    }],
  }, 0);
};

async function boot(type) {
  const sdk = await JSBSimSdk.create({ moduleUrl: wasmModuleUrl, wasmUrl: wasmBinaryUrl, log: { console: false } });
  const read = (path) => readFile(new URL(`../public/fdm/${path}`, import.meta.url), 'utf8');
  for (const path of type.files) sdk.writeDataFile(path, await read(path));
  sdk.configurePaths({ rootDir: '/runtime', aircraftPath: 'aircraft', enginePath: 'engine', systemsPath: 'systems' });
  if (!sdk.loadModel(type.model)) throw new Error(`JSBSim refused the ${type.name}`);
  sdk.setDt(1 / 120);
  return sdk;
}

/**
 * Flies one arrival; returns the watch's reports and what the test saw
 * itself: the rate of descent on the last frame before each contact, and how
 * far down the track the first one was.
 */
async function arrive(type, start, hands, { ground = () => 0, frameDt = DT, seconds = 200, dump = true, brakes = false, wind = null } = {}) {
  const sdk = await boot(type);
  const fdm = wrapFdm(sdk, type, { lat: LAT, lon: LON, groundHeight: 0, heading: 90, gear: true, ...start });
  if (wind) fdm.setWind({ north: -wind.kt * Math.cos(wind.deg * DEG), east: -wind.kt * Math.sin(wind.deg * DEG) });
  if (start.onGround) fdm.setBrakes(false);
  if (!dump) fdm.dumpLift = () => {}; // as it was before the ground spoilers
  const a = fdm.aircraft;
  const watch = createLandingWatch();
  const reports = [];
  const arrivals = [];
  let contacts = 0;
  let touching = a.onGround;
  let along = 0;
  let firstAt = null;
  let lastVs = 0;
  let lastDrop = 0;
  let lastAgl = a.agl;
  // After the first contact: how high it went back up, how long, how hard;
  // and when the ground spoilers were out.
  let touchAgl = null;
  const after = { up: 0, off: 0, g: 0 };
  const spoilers = [];
  for (let t = 0; t < seconds; t += frameDt) {
    const input = hands(a, t, contacts);
    if (!input) break;
    if (!a.onGround) lastVs = a.vs;
    fdm.step({ law: 'assist', roll: 0, yaw: 0, trim: 0, ...input }, frameDt, ground(along));
    along += (a.groundSpeed ?? 0) * frameDt;
    if (!a.onGround) lastDrop = (lastAgl - a.agl) / frameDt;
    lastAgl = a.agl;
    const report = watch.step(a, frameDt, wind);
    if (report) reports.push(report);
    if (a.onGround && !touching) {
      contacts += 1;
      arrivals.push({ sink: -lastVs, closing: lastDrop });
      firstAt ??= { along: (a.lon - LON) * M * SCALE, lat: a.lat };
    }
    touching = a.onGround;
    if (contacts) {
      touchAgl ??= a.agl;
      after.up = Math.max(after.up, a.agl - touchAgl);
      if (!a.onGround) after.off += frameDt;
      after.g = Math.max(after.g, a.gLoad);
      if (brakes) fdm.setBrakes(true);
    }
    if (Boolean(a.groundSpoilers) !== Boolean(spoilers.at(-1)?.out)) spoilers.push({ out: Boolean(a.groundSpoilers), t, kt: a.groundSpeed / 0.514444, onGround: a.onGround });
  }
  return { reports, contacts, arrivals, firstAt, a, after, spoilers, pos: fdm.get('fcs/ground-spoiler-pos-norm') };
}

const toPitch = (a, deg) => Math.max(-1, Math.min(1, (deg - a.pitch / DEG) * 0.3));
// A hand that holds a rate of descent with the nose and the speed with the
// lever, and after the first contact closes the lever and waits.
const descendAt = (sink, kias, { then = () => ({ pitch: 0, throttle: 0 }), wait = 40 } = {}) => {
  let trim = 4;
  let rolled = null;
  return (a, t, contacts) => {
    if (contacts) {
      rolled ??= t;
      return t - rolled > wait ? null : then(a, t - rolled);
    }
    const error = -sink - a.vs;
    trim = Math.max(-10, Math.min(14, trim + error * 0.35 * DT));
    return {
      pitch: toPitch(a, Math.max(-10, Math.min(14, trim + error * 0.5))),
      throttle: Math.max(0, Math.min(1, 0.45 + (kias - a.kias) * 0.06)),
    };
  };
};

for (const type of Object.values(FLEET)) {
  console.log(`\n${type.name}`);
  const flaps = type.flapDeg.length - 1;
  const vref = vrefFor(type, flaps);
  const vapp = vref + 5;
  const onFinal = (agl) => ({ alt: agl + type.parkedCg, speed: vapp, onGround: false, flaps, throttle: 0.4 });
  const parked = { alt: type.parkedCg, speed: 0, onGround: true, flaps: 1, throttle: 0 };

  // Flown onto the runway at three rates, with a threshold laid 400 m before
  // wherever the wheels touched. The hand is tuned for the PC-24 and the
  // heavier three arrive harder than asked; what is checked is that the card
  // says what arrived, whatever that was.
  for (const sink of [1, 2.5, 4]) {
    const run = await arrive(type, onFinal(100), descendAt(sink, vapp));
    const report = run.reports[0];
    const first = run.arrivals[0];
    if (!report || !first) {
      yes(`asked for ${fpm(sink)} ft/min: a report`, false, `${run.contacts} contacts, ${run.reports.length} reports`);
      continue;
    }
    const spot = whereOnRunway(runwayAt(run.firstAt.along - 400, run.firstAt.lat), report);
    const text = describeLanding(report, spot, vref);
    if (trace) console.log(`        "${text.title}" / "${text.where}" / "${text.how}"`);
    yes(`asked for ${fpm(sink)} ft/min: one report, and the rate is the one that arrived`,
      run.reports.length === (report.away ? 2 : 1) && Math.abs(report.sink - first.sink) < 0.05
        && (type.id !== 'pc24' || (Math.abs(report.sink - sink) < 0.3 && !report.away)),
      `card ${fpm(report.sink)} ft/min, model ${fpm(first.sink)} on the last frame, ${run.contacts} contact${run.contacts === 1 ? '' : 's'}`);
    yes(report.away
      ? 'it went back up more than 15 m, which is said, and came down to a second report'
      : 'it stayed down, and no more bounces than contacts after the first',
      report.bounces <= run.contacts - 1 && run.a.onGround && run.reports.at(-1).away === false,
      `${report.bounces} of ${run.contacts - 1}${report.away ? `, then ${fpm(run.reports[1]?.sink ?? 0)} ft/min` : ''}`);
    yes('400 m past the threshold, on the centreline',
      spot?.runway === '09' && Math.abs(spot.alongM - 400) < 8 && Math.abs(spot.crossM) < 2 && spot.onPavement && !spot.long,
      spot ? `${spot.alongM.toFixed(0)} m along, ${spot.crossM.toFixed(1)} m across, ${spot.leftM.toFixed(0)} m left` : 'no runway');
    yes('the card says the same', text.title.includes(`${Math.max(10, Math.round((report.sink / FT) * 6) * 10).toLocaleString('en-US')} ft/min`)
      && /Runway 09 · 400 m past the threshold, on the centreline/.test(text.where)
      && text.how.includes(`${Math.round(report.kias)} kt`) && /2,600 m of runway left/.test(text.how) === !report.away
      && /touch-and-go/.test(text.title) === report.away
      && (report.bounces === 0) === !/bounced/.test(text.how),
      `${text.title} | ${text.where} | ${text.how}`);
  }

  // It stays down. With the flaps out the wing still carries the aeroplane at
  // touchdown, and until the ground spoilers it flew off again.
  let run;
  if (type.speedbrake !== false) {
    const was = await arrive(type, onFinal(100), descendAt(2.5, vapp, { wait: 18 }), { dump: false });
    run = await arrive(type, onFinal(100), descendAt(2.5, vapp, { wait: 28 }), { brakes: true });
    const said = ({ after }) => `up ${after.up.toFixed(1)} m, ${after.off.toFixed(1)} s off the ground, ${after.g.toFixed(2)} g`;
    yes('the ground spoilers keep it on the runway', run.after.up < Math.max(0.5, was.after.up / 10) && run.after.off < Math.max(0.5, was.after.off / 4),
      `${said(run)}; without them ${said(was)}`);
    yes('and do not make it a harder one', run.after.g < was.after.g + 0.15);
    yes('out at the first touch, away again at thirty knots',
      run.spoilers.length === 2 && run.spoilers[0].out && run.spoilers[0].onGround && Math.abs(run.spoilers[1].kt - 30) < 1,
      run.spoilers.map((x) => `${x.out ? 'out' : 'in'} at ${x.kt.toFixed(0)} kt`).join(', '));

    // Three seconds on the runway with them out, then the levers: they shut,
    // and it climbs away. The one thing that must never go wrong with them.
    run = await arrive(type, onFinal(100), descendAt(2.5, vapp, {
      wait: 30,
      then: (a, t) => (t < 3 ? { pitch: 0, throttle: 0 }
        : { pitch: a.kias > type.rotateKias ? toPitch(a, 10) : 0, throttle: 1 }),
    }));
    yes('a touch-and-go: shut with the lever, and it climbs away',
      run.spoilers.length === 2 && !run.spoilers[1].out && run.pos === 0 && !run.a.onGround && run.a.agl > 15,
      `${run.spoilers.map((x) => (x.out ? 'out' : 'in')).join(', ')}, ${run.a.agl.toFixed(0)} m up`);

    let closed = false;
    run = await arrive(type, parked, (a, t) => {
      closed ||= a.kias > 95;
      return t > 60 || (closed && a.kias < 70) ? null : { pitch: 0, throttle: closed ? 0 : 1 };
    });
    yes('a take-off given up at speed: out as the levers close', run.spoilers[0]?.out && run.spoilers[0].kt > 85,
      run.spoilers.map((x) => `${x.out ? 'out' : 'in'} at ${x.kt.toFixed(0)} kt`).join(', ') || 'never');
    run = await arrive(type, { ...onFinal(100), flaps: 0, speed: vref + 60 }, (a, t) => (a.agl < 30 || t > 15 ? null : { pitch: 0, throttle: 0 }));
    yes('never in the air, lever closed or not', run.spoilers.length === 0 && !run.a.onGround);
  }

  // A take-off is not a landing, and neither is giving one up.
  run = await arrive(type, parked, (a, t) => (t > 25 ? null : { pitch: 0, throttle: a.kias > 60 ? 0 : 1 }));
  yes('a take-off roll, abandoned: no report', run.reports.length === 0, `${run.reports.length}`);
  run = await arrive(type, parked,
    (a, t) => (t > 60 ? null : { pitch: a.kias > type.rotateKias ? (a.pitch / DEG < 12 ? 0.9 : 0) : 0, throttle: 1 }));
  yes('a take-off and a climb: no report', run.reports.length === 0 && !run.a.onGround, `${run.reports.length}`);

  // The same landing at a quarter of the frame rate.
  run = await arrive(type, onFinal(100), descendAt(2.5, vapp), { frameDt: 1 / 15 });
  yes('the same landing at 15 frames a second',
    run.reports.length >= 1 && Math.abs(run.reports[0].sink - run.arrivals[0].sink) < 0.15,
    run.reports[0] ? `card ${fpm(run.reports[0].sink)}, model ${fpm(run.arrivals[0].sink)} ft/min` : 'no report');

  if (type.id === 'pc24') {
    // Fly east with wind from either side. As above, put the centreline
    // under the wheels to isolate nose alignment from sideways displacement.
    for (const [deg, side] of [[0, 'left'], [180, 'right']]) {
      const run = await arrive(type, { ...onFinal(60), heading: deg ? 96 : 84 },
        descendAt(2, vapp, { wait: 5 }), { wind: { deg, kt: 12 } });
      const report = run.reports[0];
      const spot = whereOnRunway(runwayAt(run.firstAt.along - 400, run.firstAt.lat), report);
      const text = describeLanding(report, spot, vref);
      yes(`12 kt from the ${side} on 09`, text.wind === `12 kt crosswind from the ${side} · nose 11° ${side} of runway heading`,
        `heading ${report.heading.toFixed(2)}°, ${text.wind || 'no wind line'}`);
    }

    // A touch-and-go: full power on the first contact, and away.
    run = await arrive(type, onFinal(100), descendAt(2, vapp, {
      wait: 40,
      then: (a) => ({ pitch: a.kias > type.rotateKias ? (a.pitch / DEG < 10 ? 0.9 : 0) : 0, throttle: 1 }),
    }));
    yes('a touch-and-go is one report, and says so',
      run.reports.length === 1 && run.reports[0].away && /touch-and-go/.test(describeLanding(run.reports[0], null, vref).title),
      run.reports.map((r) => `${fpm(r.sink)} ft/min, away ${r.away}`).join(' | ') || 'none');

    // Courchevel: level flight onto 18.5 per cent. The altimeter says
    // nothing is coming down; the wheels meet ground rising at ~9 m/s.
    run = await arrive(type, onFinal(60), descendAt(0, vapp), { ground: (along) => Math.max(0, (along - 1500) * 0.185) });
    {
      const report = run.reports[0];
      const first = run.arrivals[0];
      yes('level onto an 18.5 % slope: the rate is the ground coming up, not the descent',
        Boolean(report) && Math.abs(report.sink - first.closing) < 1 && report.sink > first.sink + 4,
        report ? `card ${fpm(report.sink)} ft/min, closing ${fpm(first.closing)}, descending ${fpm(first.sink)}` : 'no report');
    }
  }
}

// ---- on paper
console.log('\nOp papier');
{
  // One frame in which the ground jumps (a finer terrain tile) is not a rate.
  const watch = createLandingWatch();
  let report = null;
  let agl = 60;
  for (let i = 0; i < 6000 && !report; i += 1) {
    const down = agl <= 1.9;
    if (!down) agl -= 1 * DT;
    // Three frames before the wheels touch, the ground comes up two metres.
    if (!down && agl < 4 && agl > 3.95) agl -= 2;
    report = watch.step({ onGround: agl <= 1.9, agl: Math.max(1.9, agl), vs: -1, kias: 100, groundSpeed: 50, pitch: 0.05, bank: 0, lat: 0, lon: 0, heading: 0 }, DT);
  }
  yes('a two-metre jump in the ground just before the wheels is not read as the rate',
    Boolean(report) && Math.abs(report.sink - 1) < 0.1, report ? `${fpm(report.sink)} ft/min for a 197 ft/min arrival` : 'no report');

  // Wheels that skip on the take-off roll.
  const roll = createLandingWatch();
  let said = null;
  for (let i = 0; i < 900; i += 1) {
    const hop = i % 40 < 6;
    said ??= roll.step({ onGround: !hop, agl: hop ? 2.4 : 1.9, vs: hop ? -2 : 0, kias: 90, pitch: 0, bank: 0, lat: 0, lon: 0, heading: 0 }, DT);
  }
  yes('wheels skipping on the roll: no report', said === null);

  // Put down on a runway from the air, with the watch told.
  const jump = createLandingWatch();
  for (let i = 0; i < 600; i += 1) jump.step({ onGround: false, agl: 800 - i * 0.05, vs: -3, kias: 200, pitch: 0, bank: 0, lat: 0, lon: 0, heading: 0 }, DT);
  jump.reset();
  let after = null;
  for (let i = 0; i < 300; i += 1) after ??= jump.step({ onGround: true, agl: 1.9, vs: 0, kias: 0, pitch: 0, bank: 0, lat: 0, lon: 0, heading: 0 }, DT);
  yes('put down on a runway from the air, with the watch told: no report', after === null);
  for (let i = 0; i < 600; i += 1) jump.step({ onGround: false, agl: 800 - i * 0.05, vs: -3, kias: 200, pitch: 0, bank: 0, lat: 0, lon: 0, heading: 0 }, DT);
  after = null;
  for (let i = 0; i < 300; i += 1) after ??= jump.step({ onGround: true, agl: 1.9, vs: 0, kias: 0, pitch: 0, bank: 0, lat: 0, lon: 0, heading: 0 }, DT);
  yes('and with nobody telling it: 770 m in one frame is not a landing', after === null);
  yes('an aeroplane with no height above ground is left alone',
    createLandingWatch().step({ onGround: true, vs: 0 }, DT) === null);

  // Bounces, counted.
  const hop = createLandingWatch();
  let got = null;
  const wind = { deg: 329, kt: 20 };
  let heading = 2 * DEG;
  const frame = (onGround, agl) => {
    got ??= hop.step({ onGround, agl, vs: onGround ? 0 : -1.5, kias: 110, pitch: 0.06, bank: 0, lat: 0, lon: 0, heading }, DT, wind);
  };
  for (let i = 0; i < 600; i += 1) frame(false, 40 - i * 0.06);
  for (let i = 0; i < 20; i += 1) frame(true, 1.9);
  heading = 359 * DEG;
  wind.deg = 90; // already changed when it comes down again
  for (let i = 0; i < 40; i += 1) frame(false, 2.6); // 0.67 s in the air
  for (let i = 0; i < 20; i += 1) frame(true, 1.9);
  for (let i = 0; i < 5; i += 1) frame(false, 2.0); // a skip, not a bounce
  for (let i = 0; i < 200; i += 1) frame(true, 1.9);
  yes('two contacts and a skip: bounced once', got?.bounces === 1 && !got.away, `${got?.bounces}`);
  const spot = { course: 359, runway: '36', alongM: 0, crossM: 0, leftM: 800, onPavement: true };
  const line = (report) => describeLanding(report, spot, 105).wind;
  yes('first wind survives a bounce, only its cross component counts, nose across north',
    line(got) === '10 kt crosswind from the left · nose 3° right of runway heading', line(got));
  const atThirty = (windKt) => line({ ...got, wind: { windKt, windDeg: 329 } });
  yes('3 kt across counts, just below does not', atThirty(6).startsWith('3 kt crosswind') && !atThirty(5.99));
  yes('aligned nose', line({ ...got, heading: 359.2 }).endsWith('nose on runway heading'));
  yes('no wind line without a runway or in less than 3 kt across',
    !describeLanding(got, null, 105).wind && !line({ ...got, wind: { windKt: 25, windDeg: 0 } }) && !line({ ...got, wind: null }));
  yes('and the card says so', /bounced once/.test(describeLanding(got, null, 105).how), describeLanding(got, null, 105).how);
}

{
  // A bounce that takes eight seconds is still a bounce; fifty feet up and
  // climbing is a touch-and-go, said as soon as it is one.
  const state = (onGround, agl) => ({ onGround, agl, vs: onGround ? 0 : -2, kias: 120, pitch: 0.05, bank: 0, lat: 0, lon: 0, heading: 0 });
  const long = createLandingWatch();
  let got = null;
  let at = 0;
  for (let i = 0; i < 600; i += 1) long.step(state(false, 50 - i * 0.08), DT);
  for (let i = 0; i < 10; i += 1) got ??= long.step(state(true, 1.9), DT);
  for (let i = 0; i < 480 && !got; i += 1) got ??= long.step(state(false, 6), DT);
  yes('eight seconds off the ground at 4 m: nothing said yet', got === null);
  for (let i = 0; i < 200; i += 1) got ??= long.step(state(true, 1.9), DT);
  yes('and then down: a landing that bounced once', got?.bounces === 1 && got.away === false, JSON.stringify(got));
  const go = createLandingWatch();
  got = null;
  for (let i = 0; i < 600; i += 1) go.step(state(false, 50 - i * 0.08), DT);
  for (let i = 0; i < 120; i += 1) got ??= go.step(state(true, 1.9), DT);
  for (let i = 0; i < 2000 && !got; i += 1) {
    got ??= go.step(state(false, 1.9 + i * 0.05), DT);
    at = 1.9 + i * 0.05;
  }
  yes('rolling two seconds... is a landing; said before it leaves again', got?.away === false, `${at.toFixed(1)} m`);
}

// ---- where on which runway
{
  const ends = runwayAt(0); // 09 threshold at 5 E, 27 threshold 3 km east
  const at = (alongM, crossM, heading) => ({
    lat: LAT - crossM / M, lon: LON + alongM / (M * SCALE), heading,
  });
  let spot = whereOnRunway(ends, at(300, 0, 92));
  yes('heading east 300 m in: runway 09, 2,700 m left', spot?.runway === '09' && Math.abs(spot.leftM - 2700) < 3, JSON.stringify(spot));
  spot = whereOnRunway(ends, at(2600, 0, 265));
  yes('heading west 400 m from the east end: runway 27, 400 m past its threshold',
    spot?.runway === '27' && Math.abs(spot.alongM - 400) < 3, JSON.stringify(spot));
  spot = whereOnRunway(ends, at(1400, 0, 90));
  yes('1,400 m down a 3 km runway is long', spot?.long === true);
  spot = whereOnRunway(ends, at(500, 12, 90));
  yes('12 m south of the line heading east is right of the centreline, on the pavement',
    spot && Math.abs(spot.crossM - 12) < 0.5 && spot.onPavement, JSON.stringify(spot));
  spot = whereOnRunway(ends, at(500, -40, 90));
  yes('40 m north is beside the runway, and the card says so',
    spot && !spot.onPavement && /^Beside runway 09 · 500 m past the threshold, 40 m left/.test(
      describeLanding({ sink: 1, kias: 100, bounces: 0, away: false }, spot, 100).where),
    describeLanding({ sink: 1, kias: 100, bounces: 0, away: false }, spot, 100).where);
  spot = whereOnRunway(ends, at(-120, 0, 90));
  yes('120 m before the threshold is short of it', spot && !spot.onPavement && Math.abs(spot.alongM + 120) < 3
    && /120 m short of the threshold/.test(describeLanding({ sink: 1, kias: 100, bounces: 0, away: false }, spot, 100).where));
  yes('a field two kilometres from any runway is on none, and the card then names none',
    whereOnRunway(ends, at(500, 2000, 90)) === null
    && describeLanding({ sink: 1, kias: 100, bounces: 0, away: false }, null, 100).where === '');
  yes('across the runway at right angles is on none', whereOnRunway(ends, at(500, 0, 180)) === null);

  const words = (sink) => describeLanding({ sink: sink * FT / 60, kias: 118, bounces: 0, away: false }, null, 110).title;
  yes('60, 200, 450 and 800 ft/min are soft, good, firm and hard',
    /^Soft/.test(words(60)) && /^Good/.test(words(200)) && /^Firm/.test(words(450)) && /^Hard/.test(words(800)),
    [60, 200, 450, 800].map(words).join(' | '));
  const fast = describeLanding({ sink: 1, kias: 131, bounces: 0, away: false }, null, 110).how;
  yes('21 kt fast is said', /131 kt, 21 above approach speed/.test(fast), fast);
}

console.log(bad ? `\n${bad} fout` : '\nAlles goed');
process.exit(bad ? 1 : 0);
