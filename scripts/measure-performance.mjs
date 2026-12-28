#!/usr/bin/env node
// How much runway and how much fuel each aeroplane needs, measured by flying
// it: public/fly/performance.json, which the route planner reads.
//
//   node scripts/measure-performance.mjs           every type, some minutes
//   node scripts/measure-performance.mjs pc24      one, the others kept
//
// Not the manufacturer's numbers. The planner has to be right about the
// aeroplane you are about to fly, and that is the one in public/fdm.
import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { JSBSimSdk } from '@0x62/jsbsim-wasm';
import { wasmBinaryUrl, wasmModuleUrl } from '@0x62/jsbsim-wasm/wasm';
import { FLEET, vrefFor } from '../src/fly/fleet.js';
import { holdAutopilot, wrapFdm } from '../src/fly/jsbsim.js';

const FT = 0.3048;
const KT = 0.514444;
const DEG = Math.PI / 180;
const DT = 1 / 60;
const LB = 0.45359237;
const OUT = new URL('../public/fly/performance.json', import.meta.url);

async function make(type, start, kg) {
  const sdk = await JSBSimSdk.create({ moduleUrl: wasmModuleUrl, wasmUrl: wasmBinaryUrl, log: { console: false } });
  const read = (path) => readFile(new URL(`../public/fdm/${path}`, import.meta.url), 'utf8');
  for (const path of type.files) sdk.writeDataFile(path, await read(path));
  sdk.configurePaths({ rootDir: '/runtime', aircraftPath: 'aircraft', enginePath: 'engine', systemsPath: 'systems' });
  if (!sdk.loadModel(type.model)) throw new Error(`JSBSim refused the ${type.name}`);
  sdk.setDt(1 / 120);
  const fdm = wrapFdm(sdk, type, { lat: 50, lon: 5, groundHeight: 0, heading: 90, gear: true, ...start });
  // JSBSim only adds the fuel up on a step, so the weight is worked out here.
  fdm.zeroFuelKg = mass(fdm) - fdm.aircraft.fuelKg;
  if (kg !== undefined) fdm.loadFuel(kg);
  return fdm;
}
const mass = (fdm) => fdm.get('inertia/weight-lbs') * LB;
const nose = (a, deg) => Math.max(-1, Math.min(1, (deg - a.pitch / DEG) * 0.3));

/** Brakes off to thirty-five feet, flown the way the glass says to. */
async function takeoff(type, kg, elevation = 0, soft = false) {
  const fdm = await make(type, { alt: elevation + type.parkedCg, groundHeight: elevation, onGround: true, flaps: 1 }, kg);
  if (soft) fdm.setSoft(true);
  const a = fdm.aircraft;
  fdm.setBrakes(false);
  const rest = a.agl;
  const m = fdm.zeroFuelKg + kg;
  let along = 0;
  let roll = null;
  for (let t = 0; t < 150; t += DT) {
    fdm.step({ law: 'assist', roll: 0, yaw: 0, trim: 0, throttle: 1, pitch: a.kias < type.rotateKias ? 0 : nose(a, 11) }, DT, elevation);
    along += a.groundSpeed * DT;
    if (!a.onGround) roll ??= along; else if (a.agl - rest < 0.5) roll = null;
    if (a.agl - rest >= 35 * FT) return { m, sigma: a.sigma, roll, to35: along };
  }
  return { m, sigma: a.sigma, roll, to35: null };
}

/** Fifty feet over the threshold to a stop, at the reference speed. */
async function landing(type, kg, elevation = 0, soft = false) {
  const flaps = type.flapDeg.length - 1;
  const vref = vrefFor(type, flaps);
  const fdm = await make(type, { alt: elevation + 40, groundHeight: elevation, onGround: false, flaps, speed: vref, throttle: 0.4 }, kg);
  if (soft) fdm.setSoft(true);
  const a = fdm.aircraft;
  const m = fdm.zeroFuelKg + kg;
  let along = 0;
  let from = null;
  let down = false;
  let trim = 3;
  for (let t = 0; t < 150; t += DT) {
    const wheels = a.agl - type.parkedCg;
    const sink = wheels > 6 ? a.groundSpeed * Math.tan(3 * DEG) : 1;
    const error = -sink - a.vs;
    trim = Math.max(-8, Math.min(14, trim + error * 0.35 * DT));
    down ||= a.onGround;
    fdm.step({
      law: 'assist', roll: 0, yaw: 0, trim: 0,
      pitch: down ? 0 : nose(a, Math.max(-8, Math.min(14, trim + error * 0.5))),
      throttle: down || wheels < 6 ? 0 : Math.max(0, Math.min(1, 0.4 + (vref - a.kias) * 0.06)),
    }, DT, elevation);
    if (down) fdm.setBrakes(true);
    if (a.agl - type.parkedCg <= 50 * FT) from ??= along;
    along += a.groundSpeed * DT;
    if (down && a.groundSpeed < 0.5) return { m, sigma: a.sigma, length: along - from };
  }
  return { m, sigma: a.sigma, length: null };
}

/** Full of fuel, up to `top` and along it, the way NAV flies it. */
async function trip(type, kg, top) {
  const fdm = await make(type, { alt: 600, onGround: false, gear: false, flaps: 0, speed: 200, throttle: 1 }, kg);
  const a = fdm.aircraft;
  const heading = a.heading;
  let along = 0;
  const from = a.fuelKg;
  const climb = [];
  let next = 1500;
  let level = null;
  for (let t = 0; t < 4200; t += DT) {
    const ap = holdAutopilot(fdm, { heading, alt: top }, DT);
    fdm.step({ law: 'assist', pitch: 0, roll: 0, yaw: 0, trim: 0, ...ap }, DT, 0);
    along += a.groundSpeed * DT;
    while (a.alt >= next - 60 && next <= top) {
      climb.push([next, Math.round(along), Math.round(from - a.fuelKg), Math.round(t)]);
      next += 1500;
    }
    if (!level && a.alt >= top - 60) level = { t, along, fuel: a.fuelKg };
    // Four minutes to settle down in, and eight to measure.
    if (level && !level.from && t - level.t > 240) level.from = { along, fuel: a.fuelKg, t };
    if (level?.from && t - level.from.t > 480) {
      const metres = along - level.from.along;
      return { climb, cruise: [top, +((level.from.fuel - a.fuelKg) / metres * 1000).toFixed(4), Math.round(metres / (t - level.from.t))] };
    }
  }
  return { climb, cruise: null };
}

const had = existsSync(OUT) ? JSON.parse(await readFile(OUT, 'utf8')) : { types: {} };
const only = process.argv[2];
const TOPS = { pc24: [3000, 6000, 9000, 12000], a320: [3000, 6000, 9000, 11000], a380: [3000, 6000, 9000, 11000], concorde: [6000, 9000, 15000] };
for (const type of Object.values(FLEET)) {
  if (only && only !== type.id) continue;
  const probe = await make(type, { alt: type.parkedCg, onGround: true, flaps: 1 });
  const full = probe.aircraft.fuelCapacityKg;
  const empty = probe.zeroFuelKg;
  const out = { zeroFuelKg: Math.round(empty), tankKg: Math.round(full), takeoff: [], landing: [] };
  for (const share of [0.1, 0.4, 0.7, 1]) {
    const up = await takeoff(type, full * share);
    const down = await landing(type, full * share);
    out.takeoff.push([Math.round(up.m), up.to35 && Math.round(up.to35)]);
    out.landing.push([Math.round(down.m), down.length && Math.round(down.length)]);
    console.log(type.id, share, 'takeoff', up.roll?.toFixed(0), up.to35?.toFixed(0), 'landing', down.length?.toFixed(0));
  }
  // What thin air costs: distance goes with the density to some power.
  const power = (low, high, key) => +(Math.log(high[key] / low[key]) / Math.log(low.sigma / high.sigma)).toFixed(2);
  const mid = full * 0.5;
  const [u0, u1, us] = [await takeoff(type, mid), await takeoff(type, mid, 1800), await takeoff(type, mid, 0, true)];
  const [l0, l1, ls] = [await landing(type, mid), await landing(type, mid, 1800), await landing(type, mid, 0, true)];
  out.thin = [power(u0, u1, 'to35'), power(l0, l1, 'length')];
  out.soft = [us.to35 && +(us.to35 / u0.to35).toFixed(2), ls.length && +(ls.length / l0.length).toFixed(2)];
  out.cruise = [];
  for (const top of TOPS[type.id]) {
    const { climb, cruise } = await trip(type, full * 0.7, top);
    out.climb = climb.length ? climb : out.climb;
    if (cruise) out.cruise.push(cruise);
  }
  console.log(type.id, JSON.stringify(out));
  had.types[type.id] = out;
}
had.about = 'Measured by scripts/measure-performance.mjs. takeoff [kg, m to 35 ft], landing [kg, m from 50 ft], thin: power of 1/sigma, soft: factor on grass, climb [m, m along, kg, s], cruise [m, kg per km, m/s]';
await writeFile(OUT, `${JSON.stringify(had)}\n`);
