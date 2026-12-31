#!/usr/bin/env node
// "Fly it", from the cruise to two hundred feet over the runway.
//
//   node scripts/test-descent.mjs            # every type, every case
//   node scripts/test-descent.mjs a320       # one type
//   node scripts/test-descent.mjs a320 base  # one case: cruise, lap, base, ridge, late, inside, high, autoland
//   node scripts/test-descent.mjs --quick    # a minute: what test:veld runs
//   node scripts/test-descent.mjs --before   # the plan flown as it used to be
//   node scripts/test-descent.mjs --trace    # a line every twenty seconds
//   node scripts/test-descent.mjs a320 autoland --fps=10   # the autopilot asked ten times a second
//
// A type that lands itself (`autoland` in fleet.js) is flown on from there:
// the flare, the wheels, the roll-out to a taxiing pace. What it was doing at
// two hundred feet is still what the checks on the approach look at.
//
// The browser's own code in Node: the Fdm class and `holdAutopilot` from
// src/fly/jsbsim.js, the plan, the way in from arrival.js and the way down
// from descent.js, joined the way main.js joins them. The runway is at sea
// level on flat ground, 24 as at Charleroi.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSBSimSdk } from '@0x62/jsbsim-wasm';
import { wasmBinaryUrl, wasmModuleUrl } from '@0x62/jsbsim-wasm/wasm';
import { GLIDE_DEG, TCH_FT } from '../src/fly/approach.js';
import { createArrival, joinDistance, seenFrom } from '../src/fly/arrival.js';
import { LEVEL_M, MINIMUMS_FT, canAutoland, createDescent, descentSlope, profile } from '../src/fly/descent.js';
import { FLEET, floorFor, vrefFor } from '../src/fly/fleet.js';
import { holdAutopilot, wrapFdm } from '../src/fly/jsbsim.js';
import { flightPathMarker } from '../src/fly/panel.js';
import { createPlan } from '../src/fly/plan.js';

const FT = 0.3048;
const KT = 0.514444;
const DEG = Math.PI / 180;
const DT = 1 / 60;
const M = 111320;

const FLEET_IDS = Object.keys(FLEET);
const args = process.argv.slice(2);
const trace = args.includes('--trace');
const before = args.includes('--before');
const only = args.find((arg) => !arg.startsWith('--') && FLEET_IDS.includes(arg));
// cruise, beacon, lap, base, ridge, late, inside, high, autoland: one case only
const oneCase = args.find((arg) => !arg.startsWith('--') && !FLEET_IDS.includes(arg));
// --quick is what runs with the other field tests: a minute, two types.
const quick = args.includes('--quick');
// The page asks the autopilot once a frame, and a tablet draws twenty of
// them a second where this loop runs sixty: --fps=10 asks it ten times a
// second and flies what it said until the next, as the page does.
const fps = Number(args.find((arg) => arg.startsWith('--fps='))?.slice(6) ?? 60);
const EVERY = Math.max(1, Math.round(60 / fps));
const QUICK = { pc24: ['cruise', 'base'], a320: ['base', 'high'] };
let current = null;
const wanted = (name) => (quick ? QUICK[current]?.includes(name) : !oneCase || oneCase === name);

let failed = 0;
const check = (ok, text) => {
  console.log(`  ${ok ? 'ok ' : 'NOT'} ${text}`);
  if (!ok) failed += 1;
};

// ---- the arithmetic, without an aeroplane ----------------------------------

const end = { ident: 'TEST', runway: '24', lat: 50.4686, lon: 4.4748, course: 243, elevFt: 0, lengthM: 2550 };
const short = { ...end, lengthM: 900 };
{
  const join = joinDistance(end);
  const glide = Math.tan(GLIDE_DEG * DEG);
  assert.equal(profile(0, join, 0.03), 0);
  assert.ok(Math.abs(profile(1852 * 5, join, 0.03) / FT - 1592) < 5, 'final fix: three degrees at five miles');
  assert.equal(profile(join + LEVEL_M / 2, join, 0.03), join * glide, 'level before the join');
  assert.ok(profile(join + LEVEL_M + 1000, join, 0.03) > join * glide);
  assert.equal(joinDistance(short), join / 2, 'a short strip is joined from closer in');
  // Never steeper than the approach, and never more than the type sinks at.
  assert.equal(descentSlope(FLEET.pc24, 60), glide);
  assert.ok(descentSlope(FLEET.concorde, 590) * 590 <= FLEET.concorde.apSink);
  console.log('  ok  the profile: three degrees from the join, level before it, a line above');
}

{
  // Two hundred feet is minimums over the approach lights, not six kilometres
  // out: somebody who switches on that low there is not told to flare.
  const at = (metres, alt) => createDescent(FLEET.pc24).step({
    aircraft: {
      lat: end.lat - (Math.cos(end.course * DEG) * metres) / M,
      lon: end.lon - (Math.sin(end.course * DEG) * metres) / (M * Math.cos(end.lat * DEG)),
      alt, heading: end.course * DEG, groundSpeed: 60, kias: 117, throttle: 0.3, flaps: 2, gear: true,
    },
    end, final: true, toGo: 0, planAlt: alt,
  }).done;
  assert.equal(at(850, 59), 'minimums');
  assert.equal(at(6000, 59), 'high');
  assert.equal(at(6000, 300), null);
  console.log('  ok  minimums only close to the runway');
}

{
  // Which aeroplane is landed by its autopilot, and when.
  const set = { gear: true, flaps: 4 };
  assert.equal(canAutoland(FLEET.a320, set), true);
  assert.equal(canAutoland(FLEET.a320, { ...set, flaps: 3 }), true, 'CONF 3 is a landing flap');
  assert.equal(canAutoland(FLEET.a320, { ...set, flaps: 2 }), false);
  assert.equal(canAutoland(FLEET.a320, { ...set, gear: false }), false, 'not on its belly');
  assert.equal(canAutoland(FLEET.a380, set), true);
  assert.equal(canAutoland(FLEET.pc24, { gear: true, flaps: 2 }), false, 'a PC-24 has no autoland');
  assert.equal(canAutoland(FLEET.concorde, { gear: true, flaps: 0 }), false);
  // And beside the centreline at the minimums it is the pilot's all the same.
  const at = (side) => createDescent(FLEET.a320).step({
    aircraft: {
      lat: end.lat - (Math.cos(end.course * DEG) * 850 + Math.cos((end.course + 90) * DEG) * side) / M,
      lon: end.lon - (Math.sin(end.course * DEG) * 850 + Math.sin((end.course + 90) * DEG) * side) / (M * Math.cos(end.lat * DEG)),
      alt: 59, heading: end.course * DEG, groundSpeed: 66, kias: 128, throttle: 0.5, flaps: 4, gear: true, agl: 59, vs: -3.4,
    },
    end, final: true, toGo: 0, planAlt: 59,
  });
  assert.equal(at(0).done, null);
  assert.equal(at(0).phase, 'land');
  assert.equal(at(30).done, 'minimums');
  // Another end coming into use once it is landing changes nothing.
  {
    const descent = createDescent(FLEET.a320);
    const aircraft = {
      lat: end.lat - (Math.cos(end.course * DEG) * 850) / M,
      lon: end.lon - (Math.sin(end.course * DEG) * 850) / (M * Math.cos(end.lat * DEG)),
      alt: 59, heading: end.course * DEG, groundSpeed: 66, kias: 128, throttle: 0.5, flaps: 4, gear: true, agl: 59, vs: -3.4,
    };
    assert.equal(descent.step({ aircraft, end, final: true, toGo: 0, planAlt: 59 }).phase, 'land');
    const other = { ...end, runway: '06', course: 63 };
    const after = descent.step({ aircraft, end: other, final: false, toGo: 9000, planAlt: 900 });
    assert.equal(descent.landing, true);
    assert.equal(descent.runway, end.runway);
    assert.equal(after.phase, 'land');
    assert.equal(after.done, null);
  }
  console.log('  ok  autoland: only a type that has it, set up for it, and on the centreline');
}

// ---- and with one -----------------------------------------------------------

async function boot(type) {
  const sdk = await JSBSimSdk.create({ moduleUrl: wasmModuleUrl, wasmUrl: wasmBinaryUrl, log: { console: false } });
  const read = (path) => readFile(new URL(`../public/fdm/${path}`, import.meta.url), 'utf8');
  for (const path of type.files) sdk.writeDataFile(path, await read(path));
  sdk.configurePaths({ rootDir: '/runtime', aircraftPath: 'aircraft', enginePath: 'engine', systemsPath: 'systems' });
  if (!sdk.loadModel(type.model)) throw new Error(`JSBSim refused the ${type.name}`);
  sdk.setDt(1 / 120);
  return sdk;
}

const place = (bearing, metres) => ({
  lat: end.lat + (Math.cos(bearing * DEG) * metres) / M,
  lon: end.lon + (Math.sin(bearing * DEG) * metres) / (M * Math.cos(end.lat * DEG)),
});

/**
 * @param o.from     bearing from the field to where the flight starts
 * @param o.km       and how far out
 * @param o.ft       the height it starts at, which is the plan's
 * @param o.pilot    whether somebody sets the flaps and the gear
 * @param o.wind     knots from the north and the east, as `setWind` takes them
 * @param o.ridge    a hill across the way in: [from m, to m, height m] before the threshold
 * @param o.flapsMost the last notch that somebody sets
 * @param o.slope    how the runway climbs from the threshold on: 0.008 is 0.8 per cent up
 */
async function fly(type, { from, km, ft, pilot = true, wind = null, ridge = null, old = false, via = null, flapsMost = Infinity, slope = 0 }) {
  const sdk = await boot(type);
  const start = place(from, km * 1000);
  const clean = floorFor(type, 0, false);
  const fdm = wrapFdm(sdk, type, {
    ...start, alt: ft * FT, groundHeight: 0, heading: (from + 180) % 360,
    speed: Math.min(type.apVmo - 20, clean + 80), onGround: false, gear: false, flaps: 0, throttle: 0.6,
  });
  if (wind) fdm.setWind(wind);
  const a = fdm.aircraft;
  const notes = [];
  const plan = createPlan();
  if (via) plan.add({ name: 'BEACON', ...place(...via), alt: ft * FT });
  plan.add({ name: 'TEST field', lat: end.lat, lon: end.lon, alt: ft * FT });
  plan.arm(a);
  const arrival = createArrival();
  const descent = createDescent(type, { onNotice: (text) => notes.push(text) });
  const gate = (end.elevFt + TCH_FT) * FT;
  const glide = Math.tan(GLIDE_DEG * DEG);
  const groundAt = (p) => {
    if (!ridge) return 0;
    const y = -seenFrom(end, p).y;
    return y > ridge[0] && y < ridge[1] ? ridge[2] : 0;
  };
  // The ground the model flies over: level up to the threshold.
  const runwayAt = () => (slope ? slope * Math.max(0, Math.min(end.lengthM, seenFrom(end, a).y)) : 0);
  const out = {
    notes, done: null, tod: null, joinFt: null, joinKias: null, maxKiasLow: 0, worstPath: 0, worstSide: 0,
    least: Infinity, sinkMost: 0, steepNear: 0, braked: 0, lines: [],
  };
  let passedJoin = false;
  let autoland = false;
  const lastSinks = [];
  let yaw = 0;
  const offCourse = () => Math.atan2(Math.sin(a.heading - end.course * DEG), Math.cos(a.heading - end.course * DEG)) / DEG;
  const snapshot = () => {
    const at = seenFrom(end, a);
    return {
      km: -at.y / 1000, side: at.x, ft: a.alt / FT, offPath: a.alt - (gate + Math.max(0, -at.y) * glide), kias: a.kias,
      vsFpm: (a.vs / FT) * 60, flaps: a.flaps, gear: a.gear, bank: (a.roll ?? 0) / DEG, offCourse: offCourse(),
    };
  };
  let t = 0;
  let frame = 0;
  let held = null; // what the autopilot said last, flown until it is asked again
  for (; t < 3600; t += DT, frame += 1) {
    // The sink it met the runway with: the most in the last half second in
    // the air, since the legs have already taken some by the time the model
    // says the wheels are on. Every frame of the model, whatever --fps is.
    if (autoland && !a.onGround && !out.touch) {
      // Towards the runway, which on a slope is not the sink over the sea.
      const along = seenFrom(end, a).y;
      lastSinks.push(a.vs - (along > 0 ? slope * (a.groundSpeed ?? a.speed) : 0));
      if (lastSinks.length > 30) lastSinks.shift();
      out.touchFpm = (Math.min(...lastSinks) / FT) * 60;
    }
    if (held && frame % EVERY !== 0) {
      fdm.step(held, DT, runwayAt());
      if (!autoland && (a.onGround || a.agl < 1)) { out.done = 'ground'; break; }
      continue;
    }
    const STEP = DT * EVERY;
    // Check the HUD against the velocity components, independently of
    // JSBSim's track property. Undo the ladder rotation to read the drift.
    if (type.id === 'a320' && wind && !out.marker && a.agl <= 500 * FT) {
      const north = fdm.get('velocities/v-north-fps');
      const east = fdm.get('velocities/v-east-fps');
      const across = east * Math.cos(a.heading) - north * Math.sin(a.heading);
      const { x, y } = flightPathMarker(a);
      out.marker = {
        drift: (x * Math.cos(a.bank) - y * Math.sin(a.bank)) / 9,
        expected: Math.asin(across / Math.hypot(north, east)) / DEG,
      };
    }
    plan.approach(arrival.update(end, a), end, arrival.from);
    const final = plan.final || descent.landing;
    const at = seenFrom(end, a);
    let target;
    if (old) {
      const leg = plan.guide(a);
      if (!leg) { out.done = 'plan complete'; break; }
      target = { heading: leg.heading, alt: leg.alt };
    } else {
      const leg = final ? null : plan.guide(a);
      // The ground under it and forty seconds ahead, as main.js asks for it.
      let ground = 0;
      for (const s of [0, 10, 20, 30, 40]) {
        const ahead = (a.groundSpeed ?? a.speed) * s;
        ground = Math.max(ground, groundAt({
          lat: a.lat + (Math.cos(a.heading) * ahead) / M,
          lon: a.lon + (Math.sin(a.heading) * ahead) / (M * Math.cos(a.lat * DEG)),
        }));
      }
      const d = descent.step({
        aircraft: a, end, datum: 0, toGo: leg?.remaining ?? 0, final, planAlt: leg?.alt ?? a.alt,
        fix: arrival.ahead[0] ?? null, ground, dt: STEP,
      });
      if (d.done) { out.done = d.done; break; }
      if (out.tod === null && descent.descending) out.tod = { km: (leg?.remaining ?? 0) / 1000, ft: a.alt / FT };
      target = { heading: d.heading ?? leg.heading, alt: d.alt, vs: d.vs, sink: d.sink, speed: d.speed, idle: d.idle, flare: d.flare };
      // An autoland: what the aeroplane was doing at the minimums is kept for
      // the checks every type gets, and the rest is flown as main.js does.
      autoland = ['land', 'flare', 'rollout'].includes(d.phase);
      if (autoland && !out.atMinimums) out.atMinimums = snapshot();

      if (d.phase === 'flare' && !out.flareFt) out.flareFt = (a.agl - type.parkedCg) / FT;
      // The upwind wing held low in the decrab: the most of it in the flare.
      if (d.phase === 'flare') out.flareBank = Math.max(out.flareBank ?? 0, Math.abs(a.bank ?? 0) / DEG);
      if (d.phase === 'rollout') {
        if (!out.touch) {
          out.touch = { along: at.y, side: at.x, kias: a.kias, kts: (a.groundSpeed ?? a.speed) / KT, crab: offCourse() };
          out.landed = out.touch;
        }
        out.rollSide = Math.max(out.rollSide ?? 0, Math.abs(at.x));
        if (process.env.ROLL && frame % 30 === 0) console.log(`      roll ${at.y.toFixed(0)} m  x ${at.x.toFixed(1)}  hdg ${offCourse().toFixed(1)}  yaw ${(d.yaw ?? 0).toFixed(2)}  ${((a.groundSpeed ?? 0) / KT).toFixed(0)} kt`);
        if (d.stop && !fdm.brakesOn) fdm.setBrakes(true);
      } else if (out.touch) out.skips = (out.skips ?? 0) + DT;
      yaw = d.yaw ?? 0;
      if (process.env.FLARE && d.phase === 'flare' && Math.round(t / DT) % 12 === 0) {
        console.log(`      flare ${((a.agl - type.parkedCg) / FT).toFixed(1).padStart(5)} ft  x ${at.x.toFixed(1)}  hdg ${offCourse().toFixed(1)}  bank ${(a.bank / DEG).toFixed(1)}  yaw ${(d.yaw ?? 0).toFixed(2)}  vs ${(a.vs / FT * 60).toFixed(0).padStart(5)}  asked ${(d.vs / FT * 60).toFixed(0).padStart(5)}  pitch ${(a.pitch / DEG).toFixed(1)}  cmd ${(fdm.cmdPitch / DEG).toFixed(1)}  alpha ${(a.alpha / DEG).toFixed(1)}  ${a.kias.toFixed(0)} kt  thr ${a.throttle.toFixed(2)}`);
      }
      if (type.speedbrake !== false && fdm.speedbrake !== d.brake) fdm.setSpeedbrake(d.brake);
      if (d.brake) out.braked += DT;
      // On the way down to the minimums: past them the path runs on into
      // the runway, and an aeroplane rolling along it is not off it.
      if (final && d.phase === 'final') {
        out.worstPath = Math.max(out.worstPath, Math.abs(a.alt - d.path));
        if (-at.y < 7000) out.worstSide = Math.max(out.worstSide, Math.abs(at.x));
      }
      if (pilot && d.phase !== 'cruise' && d.phase !== 'descent') {
        // Somebody who puts a notch out when the speed allows it, and the
        // wheels down on final.
        const notches = Math.min(type.vref.length - 1, flapsMost);
        const flown = Math.max(floorFor(type, a.flaps, a.gear), vrefFor(type, a.flaps) + 5);
        if (a.flaps < notches && a.kias < flown + 15) fdm.setFlaps(a.flaps + 1);
        if (final && !a.gear) fdm.setGear(true);
      }
    }
    if (!passedJoin && -at.y < joinDistance(end) && Math.abs(at.x) < 3000) {
      passedJoin = true;
      out.joinFt = a.alt / FT;
      out.joinKias = a.kias;
    }
    out.highest = Math.max(out.highest ?? 0, a.alt / FT);
    if (t > 30 && -at.y < 25000) out.steepNear = Math.max(out.steepNear, Math.atan2(-a.vs, a.groundSpeed ?? a.speed) / DEG);
    // After a minute and a half: the flight starts at a cruise speed.
    if (a.alt / FT < 8000 && t > 90) out.maxKiasLow = Math.max(out.maxKiasLow, a.kias);
    if (groundAt(a) > 0) out.least = Math.min(out.least, a.alt - groundAt(a));
    if (t > 90 && -a.vs > out.sinkMost) {
      out.sinkMost = -a.vs;
      out.sinkAt = a.alt / FT;
    }
    const auto = holdAutopilot(fdm, target, STEP);
    held = {
      law: 'assist', pitch: 0, roll: 0, yaw, trim: 0,
      attitude: auto.attitude, throttle: auto.throttle ?? 1, handThrottle: auto.throttle == null,
    };
    fdm.step(held, DT, runwayAt());
    if (!Number.isFinite(a.alt)) throw new Error('the model stopped answering');
    if (!autoland && (a.onGround || a.agl < 1)) { out.done = 'ground'; break; }
    if (trace && Math.round(t / DT) % 1200 === 0) {
      out.lines.push(`      ${t.toFixed(0).padStart(4)} s  ${(-at.y / 1000).toFixed(1).padStart(6)} km  ${(a.alt / FT).toFixed(0).padStart(6)} ft` +
        `  want ${(target.alt / FT).toFixed(0).padStart(6)}  ${a.kias.toFixed(0).padStart(3)} kt  vs ${(a.vs / FT * 60).toFixed(0).padStart(6)}` +
        `  thr ${a.throttle.toFixed(2)}${fdm.speedbrake ? ' brake' : ''}  flaps ${a.flaps}${a.gear ? ' gear' : ''}  x ${at.x.toFixed(0)}`);
    }
  }
  Object.assign(out, { t }, snapshot());
  if (out.atMinimums) {
    // Where it came to rest, and then the figures of the minimums over them.
    const at = seenFrom(end, a);
    out.auto = { done: out.done, along: at.y, side: at.x, kts: (a.groundSpeed ?? a.speed) / KT, throttle: a.throttle };
    Object.assign(out, out.atMinimums);
    if (out.done === 'landed') out.done = 'minimums';
  }
  // And if nobody takes it at minimums: hands off, levers where the
  // autothrottle left them. What main.js does with no input in the assisted
  // law, flown until the wheels are on.
  if (out.done === 'minimums' && !old && !out.atMinimums) {
    for (let more = 0; more < 90 && !a.onGround; more += DT) {
      out.touchFpm = (a.vs / FT) * 60;
      fdm.step({ law: 'assist', handDt: DT, pitch: 0, roll: 0, yaw: 0, trim: 0, throttle: a.throttle }, DT, 0);
    }
    const down = seenFrom(end, a);
    out.touch = a.onGround ? { along: down.y, side: down.x, kias: a.kias } : null;
  }
  fdm.destroy?.();
  return out;
}

/**
 * What an autoland has to have been. Before it existed the same aeroplanes,
 * let go of at two hundred feet with nobody taking them, met the runway at
 * 680 (A320) and 830 fpm (A380) with the approach power still on.
 */
const landedItself = (type, run, what) => {
  if (!type.autoland) {
    check(!run.auto, `${what}: a ${type.name} is not landed by its autopilot`);
    return;
  }
  const down = run.landed;
  check(run.auto?.done === 'landed' && Boolean(down), `${what}: the autopilot landed it — "${run.auto?.done}"`);
  if (!down) return;
  check(run.touchFpm > -360, `${what}: wheels on at under 360 fpm — ${run.touchFpm.toFixed(0)} fpm`);
  check(down.along > 150 && down.along < (/% down/.test(what) ? 1000 : 900), `${what}: in the touchdown zone — ${down.along.toFixed(0)} m past the threshold`);
  check(Math.abs(down.side) < 8, `${what}: on the centreline — ${down.side.toFixed(1)} m beside it`);
  // Decrabbed in the flare: an A320 in twenty knots across used to come down
  // 8.9° off the runway in the crab it flew down final, an A380 7.3°. The
  // rudder has a second or two for it, and a little is left on the hardest.
  check(Math.abs(down.crab) < 3, `${what}: the nose down the runway on the wheels — ${down.crab.toFixed(1)}° off`);
  check((run.flareBank ?? 0) < 5, `${what}: wings no more than 5° from level in the flare — ${(run.flareBank ?? 0).toFixed(1)}°`);
  check((run.skips ?? 0) < 1, `${what}: and it stays down — ${(run.skips ?? 0).toFixed(1)} s off the ground again`);
  check(run.rollSide < 10, `${what}: rolled out within 10 m of the centreline — ${run.rollSide.toFixed(1)} m`);
  check(run.auto.along < 0.7 * end.lengthM && run.auto.kts < 26 && run.auto.throttle < 0.02,
    `${what}: at a taxiing pace with the levers closed, ${run.auto.along.toFixed(0)} m down the ${end.lengthM} m`);
  check(run.notes.some((note) => /autoland/.test(note)), `${what}: and it said that it would`);
};

const types = Object.values(FLEET).filter((type) => (quick ? QUICK[type.id] : !only || type.id === only));
if (!types.length) throw new Error(`no such aeroplane: ${only}`);

const say = (run) => {
  for (const line of run.lines) console.log(line);
  console.log(`     ends "${run.done}" after ${(run.t / 60).toFixed(1)} min: ${run.km.toFixed(2)} km out, ${run.ft.toFixed(0)} ft, ` +
    `${run.offPath >= 0 ? '+' : ''}${run.offPath.toFixed(0)} m on the path, ${run.side.toFixed(0)} m beside the centreline, ` +
    `${run.kias.toFixed(0)} kt, ${run.vsFpm.toFixed(0)} fpm, flaps ${run.flaps}${run.gear ? ', gear down' : ''}`);
  if (run.auto) {
    const down = run.landed;
    console.log(`     autoland "${run.auto.done}": flare from ${run.flareFt?.toFixed(0)} ft under the wheels; ` + (down
      ? `wheels on ${down.along.toFixed(0)} m past the threshold, ${down.side.toFixed(1)} m off the centreline, ${run.touchFpm.toFixed(0)} fpm, ` +
        `${down.kias.toFixed(0)} kt, nose ${down.crab.toFixed(1)}° off the runway, most bank in the flare ${(run.flareBank ?? 0).toFixed(1)}°; off the ground again ${(run.skips ?? 0).toFixed(1)} s; ` +
        `furthest from the centreline on the roll ${run.rollSide.toFixed(1)} m; at ${run.auto.kts.toFixed(0)} kt ${run.auto.along.toFixed(0)} m down the runway, ${run.auto.side.toFixed(1)} m off`
      : 'never on the wheels'));
  }
};

for (const type of types) {
  console.log(`\n${type.name}`);
  current = type.id;
  const cruise = type.id === 'pc24' ? 15000 : 24000;
  const far = type.id === 'pc24' ? 190 : 330;

  if (before) {
    const run = await fly(type, { from: 60, km: far, ft: cruise, old: true });
    say(run);
    console.log(`     over the join at ${run.joinFt?.toFixed(0)} ft and ${run.joinKias?.toFixed(0)} kt`);
    continue;
  }

  // Straight in from the cruise, with somebody working the flaps.
  if (wanted('cruise')) {
    const run = await fly(type, { from: 60, km: far, ft: cruise });
    say(run);
    console.log(`     top of descent ${run.tod?.km.toFixed(0)} km out; over the join at ${run.joinFt?.toFixed(0)} ft and ${run.joinKias?.toFixed(0)} kt; ` +
      `fastest under 8,000 ft ${run.maxKiasLow.toFixed(0)} kt; most sink ${(run.sinkMost / FT * 60).toFixed(0)} fpm at ${run.sinkAt?.toFixed(0)} ft; speedbrake out ${run.braked.toFixed(0)} s`);
    const what = 'from the cruise';
    check(run.done === 'minimums', `${what}: it is handed back at minimums — "${run.done}"`);
    check(Math.abs(run.ft - MINIMUMS_FT) < 25, `${what}: at ${MINIMUMS_FT} ft over the threshold — ${run.ft.toFixed(0)} ft`);
    check(Math.abs(run.offPath) < 12, `${what}: on the three degrees — ${run.offPath.toFixed(1)} m off`);
    check(Math.abs(run.side) < 15, `${what}: on the centreline — ${run.side.toFixed(1)} m beside it`);
    check(Math.abs(run.offCourse) < 4, `${what}: pointing down the runway — ${run.offCourse.toFixed(1)}° off`);
    const threeDeg = -(run.kias * KT * Math.tan(GLIDE_DEG * DEG) / FT) * 60;
    check(Math.abs(run.vsFpm / threeDeg - 1) < 0.25, `${what}: sinking as three degrees at that speed does — ${run.vsFpm.toFixed(0)} of ${threeDeg.toFixed(0)} fpm`);
    check(run.worstPath < 40, `${what}: never more than 40 m off the path on final — ${run.worstPath.toFixed(0)} m`);
    check(run.worstSide < 120, `${what}: within 120 m of the centreline from 7 km in — ${run.worstSide.toFixed(0)} m`);
    const joinFt = (joinDistance(end) * Math.tan(GLIDE_DEG * DEG)) / FT + TCH_FT;
    check(Math.abs(run.joinFt - joinFt) < 250, `${what}: at the join's height at the join — ${run.joinFt.toFixed(0)} of ${joinFt.toFixed(0)} ft`);
    // 250 kt, or what the clean wing needs when that is more: the Concorde's 265.
    const slowest = floorFor(type, 0, false);
    const low = Math.max(250, slowest + 3);
    check(run.maxKiasLow < low + 12, `${what}: ${low.toFixed(0)} kt under eight thousand feet — ${run.maxKiasLow.toFixed(0)} kt`);
    check(run.joinKias < Math.max(slowest + 25, type.vref[0] + 35), `${what}: slowed down by the join — ${run.joinKias.toFixed(0)} kt`);
    const last = type.vref.length - 1;
    check(run.gear && run.kias < Math.max(floorFor(type, last, true) + 3, vrefFor(type, last) + 5) + 8,
      `${what}: at the landing speed with everything out — ${run.kias.toFixed(0)} kt`);
    // The autopilot's own figure, and half as much again for the seconds
    // after the speedbrake comes out.
    check(run.sinkMost <= (type.apSink ?? 10) * 1.5, `${what}: never sinking much faster than the type does — ${(run.sinkMost / FT * 60).toFixed(0)} fpm at ${run.sinkAt?.toFixed(0)} ft`);
    check(run.notes.some((note) => /Top of descent/.test(note)), `${what}: and it said so at the top of descent`);
    // Nobody is asked to do this, but somebody will: not touch anything.
    if (!type.autoland) console.log(`     left alone from there: ${run.touch
      ? `wheels on ${run.touch.along.toFixed(0)} m past the threshold, ${run.touch.side.toFixed(0)} m off the centreline, ${run.touchFpm.toFixed(0)} fpm, ${run.touch.kias.toFixed(0)} kt`
      : 'still flying a minute and a half later'}`);
    if (type.autoland) landedItself(type, run, what);
    else {
      check(!run.auto, `${what}: a ${type.name} is not landed by its autopilot`);
      check(!run.touch || (run.touchFpm > -1900 && run.touch.along > 0 && run.touch.along < end.lengthM && Math.abs(run.touch.side) < 20),
        `${what}: left alone it is on the runway, and not as a crash`);
    }
  }

  // By a beacon 55 km out, which is long after the top of descent: Zwartberg
  // to Melun by BSN, 2026-12-29, where the way down began at the beacon.
  if (wanted('beacon')) {
    const run = await fly(type, { from: 50, km: far + 60, ft: type.id === 'pc24' ? 27000 : 30000, via: [35, 55000] });
    say(run);
    const what = 'by a beacon close in';
    check(run.tod?.km > 100, `${what}: down from ${run.tod?.km.toFixed(0)} km out, before the beacon`);
    check(run.done === 'minimums' && Math.abs(run.offPath) < 15, `${what}: handed back at minimums — "${run.done}"`);
    check(Math.abs(run.joinFt - ((joinDistance(end) * Math.tan(GLIDE_DEG * DEG)) / FT + TCH_FT)) < 400, `${what}: not high at the join — ${run.joinFt?.toFixed(0)} ft`);
  }

  // Nobody touches anything: clean, and it still arrives where it should.
  if (wanted('lap')) {
    const run = await fly(type, { from: 60, km: 80, ft: 9000, pilot: false });
    say(run);
    const what = 'hands in the lap';
    check(run.done === 'minimums', `${what}: handed back at minimums — "${run.done}"`);
    check(Math.abs(run.offPath) < 15 && Math.abs(run.side) < 15, `${what}: on the path and the centreline — ${run.offPath.toFixed(1)} m, ${run.side.toFixed(1)} m`);
    check(run.kias < floorFor(type, 0, false) + 15, `${what}: no faster than the clean wing needs — ${run.kias.toFixed(0)} kt`);
    check(run.notes.some((note) => /Gear down/.test(note)), `${what}: told about the gear`);
    check(!run.auto, `${what}: and clean with the wheels up nothing lands it`);
  }

  // From the far side: round by base, and twenty knots across on final.
  if (wanted('base')) {
    const cross = (end.course + 90) * DEG;
    const run = await fly(type, {
      from: 250, km: 60, ft: 8000, wind: { north: -20 * Math.cos(cross), east: -20 * Math.sin(cross), down: 0 },
    });
    say(run);
    const what = 'round by base, 20 kt across';
    if (type.id === 'a320') {
      const { drift = NaN, expected = NaN } = run.marker ?? {};
      check(expected < -5 && Math.abs(drift - expected) < 0.01,
        `${what}: HUD drift at 500 ft ${drift.toFixed(2)}°, ground motion ${expected.toFixed(2)}°`);
    }
    check(run.done === 'minimums', `${what}: handed back at minimums — "${run.done}"`);
    check(Math.abs(run.side) < 20, `${what}: on the centreline — ${run.side.toFixed(1)} m beside it`);
    // The Concorde comes round at 254 kt with a five-kilometre turn, and has
    // seventy seconds of final to lose what the corner left it above.
    check(Math.abs(run.offPath) < 25, `${what}: on the three degrees — ${run.offPath.toFixed(1)} m off`);
    landedItself(type, run, what);
  }

  // The landing by itself, in the winds an autoland is allowed in and with
  // the flap one notch short: from the centreline 30 km out, as `late`.
  if (type.autoland && wanted('autoland')) {
    const on = end.course * DEG;
    const along = (kt) => ({ north: kt * Math.cos(on), east: kt * Math.sin(on), down: 0 });
    // Blowing towards the right of the runway: from the left, the other side from `base`.
    const across = (kt) => ({ north: kt * Math.cos(on + 90 * DEG), east: kt * Math.sin(on + 90 * DEG), down: 0 });
    for (const [what, o] of [
      ['autoland, calm', {}],
      ['autoland, 25 kt on the nose', { wind: along(-25) }],
      ['autoland, 10 kt behind', { wind: along(10) }],
      ['autoland, 15 kt across from the left', { wind: across(15) }],
      ['autoland, a runway 0.8 % up', { slope: 0.008 }],
      ['autoland, a runway 0.8 % down', { slope: -0.008 }],
      ['autoland, one notch short of full flap', { flapsMost: type.vref.length - 2 }],
    ]) {
      const run = await fly(type, { from: 63, km: 30, ft: 1500, ...o });
      say(run);
      if (run.landed) console.log(`     over the ground at ${run.landed.kts.toFixed(0)} kt with ${run.landed.kias.toFixed(0)} kt on the clock`);
      landedItself(type, run, what);
    }
  }

  // A ridge 750 m high between 30 and 20 km out, where the plan is at 900 m.
  if (wanted('ridge')) {
    const run = await fly(type, { from: 60, km: 90, ft: 9000, ridge: [20000, 30000, 750] });
    say(run);
    const what = 'over a ridge';
    check(run.least > 200, `${what}: never under 200 m above the ground — ${run.least.toFixed(0)} m`);
    check(run.done === 'minimums', `${what}: and still handed back at minimums — "${run.done}"`);
  }

  // Switched on late and low: on the centreline 30 km out at 1,500 ft, under
  // the three degrees. It waits for the path where it is; it does not climb.
  if (wanted('late')) {
    const run = await fly(type, { from: 63, km: 30, ft: 1500 });
    say(run);
    const what = 'switched on under the path';
    check(run.highest < 1650, `${what}: no climb back to a cruise — highest ${run.highest.toFixed(0)} ft`);
    check(run.done === 'minimums' && Math.abs(run.offPath) < 15, `${what}: and down the three degrees from where they meet — "${run.done}", ${run.offPath.toFixed(1)} m off`);
    check(run.maxKiasLow < Math.max(250, floorFor(type, 0, false) + 3) + 12, `${what}: not at the cruise speed this close in — ${run.maxKiasLow.toFixed(0)} kt`);
  }

  // Inside the join and pointing at the runway, 12 km out: the way in is
  // then round by base, behind it. Before 2026-12-27 a fast aeroplane that
  // missed the first fix flew away from the field for ever.
  if (wanted('inside')) {
    const run = await fly(type, { from: 63, km: 12, ft: 3000 });
    say(run);
    check(run.done === 'minimums', `switched on inside the join: round and back to minimums — "${run.done}" after ${(run.t / 60).toFixed(0)} min`);
  }

  // And far too high, 20 km out at 9,000 ft: it does not dive at the runway.
  if (wanted('high')) {
    const run = await fly(type, { from: 63, km: 20, ft: 9000 });
    say(run);
    const what = 'switched on far too high';
    check(run.done === 'high', `${what}: given up as too high — "${run.done}"`);
    check(run.ft > 400, `${what}: and well clear of the ground when it is — ${run.ft.toFixed(0)} ft`);
    check(run.steepNear < 6, `${what}: never a dive at the runway — ${run.steepNear.toFixed(1)}° down at most`);
  }
}

if (failed) {
  console.log(`\n${failed} wrong`);
  process.exit(1);
}
console.log('\nAlles goed');
