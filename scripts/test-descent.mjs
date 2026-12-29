#!/usr/bin/env node
// "Fly it", from the cruise to two hundred feet over the runway.
//
//   node scripts/test-descent.mjs            # every type, every case
//   node scripts/test-descent.mjs a320       # one type
//   node scripts/test-descent.mjs a320 base  # one case: cruise, lap, base, ridge, late, inside, high
//   node scripts/test-descent.mjs --quick    # a minute: what test:veld runs
//   node scripts/test-descent.mjs --before   # the plan flown as it used to be
//   node scripts/test-descent.mjs --trace    # a line every twenty seconds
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
import { LEVEL_M, MINIMUMS_FT, createDescent, descentSlope, profile } from '../src/fly/descent.js';
import { FLEET, floorFor, vrefFor } from '../src/fly/fleet.js';
import { holdAutopilot, wrapFdm } from '../src/fly/jsbsim.js';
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
// cruise, beacon, lap, base, ridge, late, inside, high: one case only
const oneCase = args.find((arg) => !arg.startsWith('--') && !FLEET_IDS.includes(arg));
// --quick is what runs with the other field tests: a minute, two types.
const quick = args.includes('--quick');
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
 */
async function fly(type, { from, km, ft, pilot = true, wind = null, ridge = null, old = false, via = null }) {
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
  const out = {
    notes, done: null, tod: null, joinFt: null, joinKias: null, maxKiasLow: 0, worstPath: 0, worstSide: 0,
    least: Infinity, sinkMost: 0, steepNear: 0, braked: 0, lines: [],
  };
  let passedJoin = false;
  let t = 0;
  for (; t < 3600; t += DT) {
    plan.approach(arrival.update(end, a), end, arrival.from);
    const final = plan.final;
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
        fix: arrival.ahead[0] ?? null, ground, dt: DT,
      });
      if (d.done) { out.done = d.done; break; }
      if (out.tod === null && descent.descending) out.tod = { km: (leg?.remaining ?? 0) / 1000, ft: a.alt / FT };
      target = { heading: d.heading ?? leg.heading, alt: d.alt, vs: d.vs, sink: d.sink, speed: d.speed };
      if (type.speedbrake !== false && fdm.speedbrake !== d.brake) fdm.setSpeedbrake(d.brake);
      if (d.brake) out.braked += DT;
      if (final) {
        out.worstPath = Math.max(out.worstPath, Math.abs(a.alt - d.path));
        if (-at.y < 7000) out.worstSide = Math.max(out.worstSide, Math.abs(at.x));
      }
      if (pilot && d.phase !== 'cruise' && d.phase !== 'descent') {
        // Somebody who puts a notch out when the speed allows it, and the
        // wheels down on final.
        const notches = type.vref.length - 1;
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
    const auto = holdAutopilot(fdm, target, DT);
    fdm.step({
      law: 'assist', pitch: 0, roll: 0, yaw: 0, trim: 0,
      attitude: auto.attitude, throttle: auto.throttle ?? 1, handThrottle: auto.throttle == null,
    }, DT, 0);
    if (!Number.isFinite(a.alt)) throw new Error('the model stopped answering');
    if (a.onGround || a.agl < 1) { out.done = 'ground'; break; }
    if (trace && Math.round(t / DT) % 1200 === 0) {
      out.lines.push(`      ${t.toFixed(0).padStart(4)} s  ${(-at.y / 1000).toFixed(1).padStart(6)} km  ${(a.alt / FT).toFixed(0).padStart(6)} ft` +
        `  want ${(target.alt / FT).toFixed(0).padStart(6)}  ${a.kias.toFixed(0).padStart(3)} kt  vs ${(a.vs / FT * 60).toFixed(0).padStart(6)}` +
        `  thr ${a.throttle.toFixed(2)}${fdm.speedbrake ? ' brake' : ''}  flaps ${a.flaps}${a.gear ? ' gear' : ''}  x ${at.x.toFixed(0)}`);
    }
  }
  const at = seenFrom(end, a);
  const path = gate + Math.max(0, -at.y) * glide;
  Object.assign(out, {
    t, km: -at.y / 1000, side: at.x, ft: a.alt / FT, offPath: a.alt - path, kias: a.kias, vsFpm: (a.vs / FT) * 60,
    flaps: a.flaps, gear: a.gear, bank: (a.roll ?? 0) / DEG,
    offCourse: Math.atan2(Math.sin(a.heading - end.course * DEG), Math.cos(a.heading - end.course * DEG)) / DEG,
  });
  // And if nobody takes it at minimums: hands off, levers where the
  // autothrottle left them. What main.js does with no input in the assisted
  // law, flown until the wheels are on.
  if (out.done === 'minimums' && !old) {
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

const types = Object.values(FLEET).filter((type) => (quick ? QUICK[type.id] : !only || type.id === only));
if (!types.length) throw new Error(`no such aeroplane: ${only}`);

const say = (run) => {
  for (const line of run.lines) console.log(line);
  console.log(`     ends "${run.done}" after ${(run.t / 60).toFixed(1)} min: ${run.km.toFixed(2)} km out, ${run.ft.toFixed(0)} ft, ` +
    `${run.offPath >= 0 ? '+' : ''}${run.offPath.toFixed(0)} m on the path, ${run.side.toFixed(0)} m beside the centreline, ` +
    `${run.kias.toFixed(0)} kt, ${run.vsFpm.toFixed(0)} fpm, flaps ${run.flaps}${run.gear ? ', gear down' : ''}`);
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
    console.log(`     left alone from there: ${run.touch
      ? `wheels on ${run.touch.along.toFixed(0)} m past the threshold, ${run.touch.side.toFixed(0)} m off the centreline, ${run.touchFpm.toFixed(0)} fpm, ${run.touch.kias.toFixed(0)} kt`
      : 'still flying a minute and a half later'}`);
    check(!run.touch || (run.touchFpm > -1900 && run.touch.along > 0 && run.touch.along < end.lengthM && Math.abs(run.touch.side) < 20),
      `${what}: left alone it is on the runway, and not as a crash`);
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
  }

  // From the far side: round by base, and twenty knots across on final.
  if (wanted('base')) {
    const cross = (end.course + 90) * DEG;
    const run = await fly(type, {
      from: 250, km: 60, ft: 8000, wind: { north: -20 * Math.cos(cross), east: -20 * Math.sin(cross), down: 0 },
    });
    say(run);
    const what = 'round by base, 20 kt across';
    check(run.done === 'minimums', `${what}: handed back at minimums — "${run.done}"`);
    check(Math.abs(run.side) < 20, `${what}: on the centreline — ${run.side.toFixed(1)} m beside it`);
    // The Concorde comes round at 254 kt with a five-kilometre turn, and has
    // seventy seconds of final to lose what the corner left it above.
    check(Math.abs(run.offPath) < 25, `${what}: on the three degrees — ${run.offPath.toFixed(1)} m off`);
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
