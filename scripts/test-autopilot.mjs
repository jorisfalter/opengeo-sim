#!/usr/bin/env node
// The autopilot, switched on by somebody who has just left the ground.
//
//   node scripts/test-autopilot.mjs            # every type, every case
//   node scripts/test-autopilot.mjs a320       # one type
//   node scripts/test-autopilot.mjs --trace    # with a line every two seconds
//
// scripts/test-fdm.mjs checks the aeroplanes against their book figures with
// a harness of its own. This flies the browser's own code instead — the Fdm
// class with its inner loop and `holdAutopilot` from src/fly/jsbsim.js — in
// Node, in a few seconds, because the question here is not what the aeroplane
// does but what the autopilot asks of it.
//
// The case is the one a visitor produces without trying: full thrust, pull,
// and the moment the wheels are off, P. The panel arms all three rows on what
// the aeroplane is doing at that instant, which is a few dozen feet up, well
// under the speed the autopilot will fly that wing at, and climbing hard with
// the nose high. What it must not do with that is find the ground: sixteen of
// the first twenty-four hand-overs below did, before 2026-12-25.
import { readFile } from 'node:fs/promises';
import { JSBSimSdk } from '@0x62/jsbsim-wasm';
import { wasmBinaryUrl, wasmModuleUrl } from '@0x62/jsbsim-wasm/wasm';
import { FLEET, floorFor } from '../src/fly/fleet.js';
import { apSeed, holdAutopilot, wrapFdm } from '../src/fly/jsbsim.js';

const FT = 0.3048;
const DEG = Math.PI / 180;
const DT = 1 / 60;

const args = process.argv.slice(2);
const trace = args.includes('--trace');
const only = args.find((arg) => !arg.startsWith('--'));

async function boot(type) {
  const sdk = await JSBSimSdk.create({
    moduleUrl: wasmModuleUrl,
    wasmUrl: wasmBinaryUrl,
    log: { console: false },
  });
  const read = (path) => readFile(new URL(`../public/fdm/${path}`, import.meta.url), 'utf8');
  for (const path of type.files) sdk.writeDataFile(path, await read(path));
  sdk.configurePaths({ rootDir: '/runtime', aircraftPath: 'aircraft', enginePath: 'engine', systemsPath: 'systems' });
  if (!sdk.loadModel(type.model)) throw new Error(`JSBSim refused the ${type.name}`);
  sdk.setDt(1 / 120);
  return sdk;
}

/** What the P key does in main.js: all three rows, armed on the present. */
function seed(a, type) {
  const now = apSeed(a, type, 0);
  return {
    heading: now.hdg * DEG,
    alt: Math.min(type.apCeiling ?? 45000, Math.max(0, now.altFt)) * FT,
    speed: Math.min(type.apVmo ?? 400, Math.max(60, now.spd)),
    free: true,
  };
}

/**
 * Takes off by hand, hands over at `engageFt` above the runway, and watches.
 *
 * @param gearUp raise the gear first — positive rate, gear up — which also
 *   raises the autopilot's own minimum speed by a twentieth
 * @param held   keep the stick back all the way, which is the up arrow not
 *   let go of: the nose is then at eighteen or twenty degrees at hand-over
 *   and not at the twelve a climb is flown at
 * @param select what to put on the panel instead of the seeded numbers
 */
async function fly(type, { engageFt, gearUp = false, held = false, select = null, seconds = 90 }) {
  const sdk = await boot(type);
  const fdm = wrapFdm(sdk, type, {
    lat: 52.0, lon: 5.0, alt: type.parkedCg, groundHeight: 0, heading: 90,
    speed: 0, onGround: true, gear: true, flaps: 1, throttle: 0,
  });
  // Grass under the wheels and back: the tarmac's own friction has to return.
  const roll = () => fdm.get('gear/unit[1]/rolling_friction_coeff');
  const paved = roll();
  fdm.setSoft(true);
  check(roll() > paved * 2, 'grass rolls heavier than tarmac');
  fdm.setSoft(false);
  check(roll() === paved, 'and tarmac is tarmac again');
  fdm.setBrakes(false);
  const a = fdm.aircraft;
  const wheels = () => (a.agl - type.parkedCg) / FT;
  let t = 0;
  let target = null;
  let engaged = null;
  let low = Infinity;
  let lowPitch = Infinity;
  let touched = false;
  const lines = [];
  while (t < 240) {
    let input;
    if (!target) {
      const pitch = held || a.onGround || wheels() < 35
        ? (a.kias > type.rotateKias ? 0.9 : 0)
        : Math.max(-1, Math.min(1, (12 - a.pitch / DEG) * 0.3));
      input = { law: 'assist', pitch, roll: 0, yaw: 0, trim: 0, throttle: 1 };
      if (!a.onGround && wheels() >= engageFt) {
        if (gearUp) fdm.setGear(false);
        target = { ...seed(a, type), ...(select ?? {}) };
        engaged = { t, ft: wheels(), kias: a.kias, vs: a.vs / FT * 60, target };
      }
    } else {
      const auto = holdAutopilot(fdm, target, DT);
      input = {
        law: 'assist', pitch: 0, roll: 0, yaw: 0, trim: 0,
        attitude: auto.attitude, throttle: auto.throttle ?? 1, handThrottle: auto.throttle == null,
      };
      low = Math.min(low, wheels());
      lowPitch = Math.min(lowPitch, a.pitch / DEG);
      // Wheels on it, or — with the gear up there are none — the belly.
      if (a.onGround || a.agl < 1) touched = true;
      if (trace && Math.round((t - engaged.t) / DT) % 120 === 0) {
        lines.push(`      +${(t - engaged.t).toFixed(0).padStart(2)} s  ${wheels().toFixed(0).padStart(5)} ft  ${a.kias.toFixed(0).padStart(3)} kt` +
          `  pitch ${(a.pitch / DEG).toFixed(1).padStart(5)}  cmd ${(auto.attitude.pitch / DEG).toFixed(1).padStart(5)}` +
          `  vs ${(a.vs / FT * 60).toFixed(0).padStart(6)}  thr ${a.throttle.toFixed(2)}`);
      }
      if (touched || t - engaged.t > seconds) break;
    }
    fdm.step(input, DT, 0);
    t += DT;
    if (!Number.isFinite(a.alt)) throw new Error('the model stopped answering');
  }
  fdm.destroy?.();
  if (!engaged) throw new Error(`${type.name} never reached ${engageFt} ft`);
  return { engaged, low, lowPitch, touched, end: { ft: wheels(), kias: a.kias, vs: a.vs / FT * 60 }, lines };
}

/**
 * Level at 5,000 ft, clean, forty knots over the clean minimum, all three
 * rows armed: ninety seconds for the air start to settle, then one minute
 * measured. Before 2026-12-25 the A380's levers went from idle to full and
 * back every twenty seconds for as long as the autopilot was on, the
 * Concorde's nearly so, with the height swinging fifty feet either side.
 *
 * @param slow wind the speed down to forty knots under the clean minimum
 *   after that, and watch two more minutes: the height has to stay
 */
async function level(type) {
  const sdk = await boot(type);
  const clean = floorFor(type, 0, false);
  const alt = 5000 * FT;
  const fdm = wrapFdm(sdk, type, {
    lat: 52.0, lon: 5.0, alt, groundHeight: 0, heading: 90,
    speed: clean + 40, onGround: false, gear: false, flaps: 0, throttle: 0.6,
  });
  const a = fdm.aircraft;
  const target = { heading: 90 * DEG, alt, speed: Math.round(clean + 40), free: true };
  const held = { lo: Infinity, hi: -Infinity, travel: 0, leverLo: 1, leverHi: 0 };
  const slow = { lo: Infinity, hi: -Infinity, kias: Infinity, said: null };
  let last = a.throttle;
  for (let t = 0; t < 270; t += DT) {
    if (t >= 150) target.speed = Math.round(clean - 40);
    const auto = holdAutopilot(fdm, target, DT);
    fdm.step({
      law: 'assist', pitch: 0, roll: 0, yaw: 0, trim: 0,
      attitude: auto.attitude, throttle: auto.throttle ?? 1, handThrottle: auto.throttle == null,
    }, DT, 0);
    if (!Number.isFinite(a.alt)) throw new Error('the model stopped answering');
    const off = (a.alt - alt) / FT;
    if (t >= 90 && t < 150) {
      held.lo = Math.min(held.lo, off); held.hi = Math.max(held.hi, off);
      held.leverLo = Math.min(held.leverLo, a.throttle); held.leverHi = Math.max(held.leverHi, a.throttle);
      held.travel += Math.abs(a.throttle - last);
    } else if (t >= 150) {
      slow.lo = Math.min(slow.lo, off); slow.hi = Math.max(slow.hi, off);
      slow.kias = Math.min(slow.kias, a.kias);
      slow.said = auto.minKias ?? null;
    }
    last = a.throttle;
  }
  fdm.destroy?.();
  return { clean, speed: Math.round(clean + 40), asked: Math.round(clean - 40), held, slow };
}

let failed = 0;
const check = (ok, text) => {
  console.log(`  ${ok ? 'ok ' : 'NOT'} ${text}`);
  if (!ok) failed += 1;
};

const types = Object.values(FLEET).filter((type) => !only || type.id === only);
if (!types.length) throw new Error(`no such aeroplane: ${only}`);

for (const type of types) {
  console.log(`\n${type.name}`);
  for (const engageFt of [40, 150, 400]) {
    for (const [gearUp, held] of [[false, false], [true, false], [false, true]]) {
      const run = await fly(type, { engageFt, gearUp, held });
      const e = run.engaged;
      const what = `P at ${e.ft.toFixed(0)} ft and ${e.kias.toFixed(0)} kt${gearUp ? ', gear up' : ''}${held ? ', stick held back' : ''}`;
      console.log(`     ${what}, ${e.vs.toFixed(0)} fpm, arms ${(e.target.alt / FT).toFixed(0)} ft: lowest ${run.low.toFixed(0)} ft, nose down to ${run.lowPitch.toFixed(1)}°, ` +
        `after ${run.touched ? 'hitting the ground' : '90 s'} ${run.end.ft.toFixed(0)} ft at ${run.end.kias.toFixed(0)} kt`);
      for (const line of run.lines) console.log(line);
      check(!run.touched, `${what}: stays off the ground`);
      // How much of its height it may give away finding the level. Hardly
      // any now that P arms the height the climb can level off at; what is
      // left is an aeroplane handed over already mushing (the A380 at 400 ft
      // and 172 kt, eight under its floor) and the fifty feet either side
      // that the A380 hunts at any speed — docs/flight-view.md has both.
      const least = Math.max(10, e.ft * 0.3);
      check(run.low >= least, `${what}: never under ${least.toFixed(0)} ft — ${run.low.toFixed(0)}`);
      // And it is still the height hold that was asked for, not a climb away.
      const heldFt = e.target.alt / FT;
      const endFt = run.end.ft + type.parkedCg / FT;
      check(Math.abs(endFt - heldFt) < 250, `${what}: holding ${heldFt.toFixed(0)} ft a minute and a half later — ${endFt.toFixed(0)} ft`);
      // The speed it holds is one it will fly: the panel was seeded with it.
      check(run.end.kias > e.target.speed - 12, `${what}: and the ${e.target.speed} kt it armed — ${run.end.kias.toFixed(0)}`);
    }
  }
  // The other thing people do: P, then wind the height up. That is a climb
  // from low and slow, and it has to go up from the first second.
  const run = await fly(type, { engageFt: 60, select: { alt: 5000 * FT, speed: null }, seconds: 150 });
  console.log(`     P at ${run.engaged.ft.toFixed(0)} ft with 5,000 ft selected: lowest ${run.low.toFixed(0)} ft, ` +
    `after 150 s ${run.end.ft.toFixed(0)} ft at ${run.end.kias.toFixed(0)} kt`);
  for (const line of run.lines) console.log(line);
  check(!run.touched && run.low >= run.engaged.ft - 20, `5,000 ft selected at ${run.engaged.ft.toFixed(0)} ft: goes up, not down — lowest ${run.low.toFixed(0)} ft`);
  check(run.end.ft > 3000, `5,000 ft selected: above 3,000 ft after two and a half minutes — ${run.end.ft.toFixed(0)}`);

  {
    const r = await level(type);
    const h = r.held;
    console.log(`     level at 5,000 ft and ${r.speed} kt, one minute: height ${h.lo.toFixed(0)}..${h.hi.toFixed(0)} ft, ` +
      `lever ${h.leverLo.toFixed(2)}..${h.leverHi.toFixed(2)}, travelled ${h.travel.toFixed(2)} of its range`);
    check(h.travel < 0.2 && h.lo > -20 && h.hi < 20, `level at 5,000 ft: steady — within 20 ft and under a fifth of the lever's range a minute`);
    const s = r.slow;
    console.log(`     ${r.asked} kt selected, minimum ${r.clean.toFixed(0)}: height ${s.lo.toFixed(0)}..${s.hi.toFixed(0)} ft, ` +
      `slowest ${s.kias.toFixed(0)} kt, glass ${s.said ? `MIN ${Math.round(s.said)} kt` : 'says nothing'}`);
    check(s.lo > -100 && s.hi < 100 && s.kias > r.clean - 3, `${r.asked} kt selected: keeps the height and the minimum`);
    check(s.said > r.clean, `${r.asked} kt selected: tells the glass which speed it flies instead`);
  }
}

console.log(failed ? `\n${failed} failed` : '\nall good');
process.exit(failed ? 1 : 0);
