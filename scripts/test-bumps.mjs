#!/usr/bin/env node
// Is the air bumpy where it should be, smooth where it should be, and can
// every aeroplane still be flown in it?
//
//   node scripts/test-bumps.mjs            the rules, and all four aeroplanes
//   node scripts/test-bumps.mjs pc24       one of them
//
// No network and no browser. The noise is seeded, so a run is repeatable.
import { readFile } from 'node:fs/promises';
import { JSBSimSdk } from '@0x62/jsbsim-wasm';
import { wasmBinaryUrl, wasmModuleUrl } from '@0x62/jsbsim-wasm/wasm';
import { cloudKind, createBumps, mixedDepth, thermalSpeed, thermalsAt } from '../src/fly/bumps.js';
import { FLEET, floorFor } from '../src/fly/fleet.js';
import { holdAutopilot, wrapFdm } from '../src/fly/jsbsim.js';

const DT = 1 / 60;
const DEG = Math.PI / 180;
const fails = [];
const check = (what, good, detail = '') => {
  console.log(`${good ? 'ok  ' : 'FOUT'}  ${what}${detail ? `: ${detail}` : ''}`);
  if (!good) fails.push(what);
};
const seeded = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

// A summer afternoon: scattered cumulus at 4,500 ft, eight knots of wind.
const FAIR = { windKt: 8, tempC: 24, dewC: 13, elevM: 0, wx: '', cover: 'SCT', cloudsFt: [{ cover: 'SCT', baseFt: 4500 }] };
const land = (() => { let x = 0; return () => { x += 1; return 40 + 3 * Math.sin(x / 300); }; })();

/** Rms of the vertical air over two minutes, after thirty seconds to settle. */
const airAt = (o) => {
  const bumps = createBumps({ random: seeded(7) });
  let sum = 0;
  let n = 0;
  for (let t = 0; t < 150; t += DT) {
    const v = bumps.step({ dt: DT, aglM: 700, mslM: 740, speedMs: 90, report: FAIR, sunDeg: 50, inCloud: false, ...o, groundM: o.sea ? 45 : land() });
    if (![v.north, v.east, v.down].every(Number.isFinite)) throw new Error('not a number');
    if (t > 30) { sum += v.down ** 2; n += 1; }
  }
  return Math.sqrt(sum / n);
};

const noon = airAt({});
check('a summer afternoon under the cumulus is bumpy', noon > 1 && noon < 3, `${noon.toFixed(2)} kt rms up and down`);
check('at night it is still', airAt({ sunDeg: -10 }) === 0);
const winter = airAt({ sunDeg: 14 });
check('a low winter sun does less', winter < noon * 0.75, `${winter.toFixed(2)} kt`);
const grey = airAt({ report: { ...FAIR, cloudsFt: [{ cover: 'OVC', baseFt: 4500 }] } });
check('and so does an overcast', grey < noon * 0.75, `${grey.toFixed(2)} kt`);
check('above the base, outside the clouds, it is smooth', airAt({ aglM: 1700, mslM: 1740 }) === 0);
const sea = airAt({ sea: true });
check('over the sea it is smooth', sea < 0.1, `${sea.toFixed(2)} kt`);
check('the last thirty metres of a landing are left alone', airAt({ aglM: 25, mslM: 65 }) === 0);
const inside = airAt({ aglM: 1700, mslM: 1740, inCloud: true, sunDeg: -10 });
check('inside the cumulus it is rougher than below it, also at night', inside > noon && inside > 2.5, `${inside.toFixed(2)} kt`);

const with_ = (cover, baseFt, wx = '') => ({ ...FAIR, wx, cloudsFt: [{ cover, baseFt }] });
check('what sort of cloud', cloudKind(FAIR, 1500) === 'heap' && cloudKind(with_('OVC', 1500), 600) === 'sheet'
  && cloudKind(with_('SCT', 12000), 3800) === 'sheet' && cloudKind(with_('SCT', 3000, '-SHRA'), 1200) === 'shower'
  && cloudKind(with_('BKN', 3000, '+TSRA'), 1200) === 'storm'
  && cloudKind(with_('SCT', 3000, 'VCTS VCSH'), 1200) === 'heap' && cloudKind(null, 1200) === 'sheet');
check('the stirred air ends at the cloud base, or where it would be', Math.abs(mixedDepth(FAIR, 0) - 1371.6) < 1
  && mixedDepth({ ...FAIR, cloudsFt: [] }, 0) === 1375 && mixedDepth(null, 0) > 400);
let worst = 0;
for (let h = 1; h < 1600; h += 1) worst = Math.max(worst, Math.abs(thermalsAt(h + 1, 1400, 2).w - thermalsAt(h, 1400, 2).w));
check('no step anywhere on the way up', worst < 0.05, `${worst.toFixed(3)} kt in a metre at most`);
check('no report is no weather, not NaN', Number.isFinite(thermalSpeed({ sunDeg: undefined, report: null, depthM: 1000 })));
{
  const bumps = createBumps({ random: seeded(5) });
  const at = { dt: DT, aglM: 700, groundM: 40, mslM: 740, speedMs: 90, report: FAIR, sunDeg: 50, inCloud: false };
  bumps.step({ ...at, speedMs: NaN });
  check('one bad frame does not stay in it', Object.values(bumps.step(at)).every(Number.isFinite));
}

// ---- flown -----------------------------------------------------------------
const CASES = {
  before: { alt: 700, windOnly: 8 },
  thermals: { alt: 700 },
  cumulus: { alt: 1700, inCloud: true },
  storm: { alt: 1700, inCloud: true, report: { ...FAIR, wx: 'TSRA' } },
};
async function fly(id) {
  const type = FLEET[id];
  const sdk = await JSBSimSdk.create({ moduleUrl: wasmModuleUrl, wasmUrl: wasmBinaryUrl, log: { console: false } });
  for (const path of type.files) sdk.writeDataFile(path, await readFile(new URL(`../public/fdm/${path}`, import.meta.url), 'utf8'));
  sdk.configurePaths({ rootDir: '/runtime', aircraftPath: 'aircraft', enginePath: 'engine', systemsPath: 'systems' });
  if (!sdk.loadModel(type.model)) throw new Error(`JSBSim refused the ${type.name}`);
  sdk.setDt(1 / 120);
  const floor = floorFor(type, 0, false);
  const speed = floor + 40;
  const out = {};
  for (const [name, c] of Object.entries(CASES)) {
    const plane = wrapFdm(sdk, type, {
      lat: 50, lon: 5, alt: c.alt, groundHeight: 40, heading: 90, speed, onGround: false, gear: false, flaps: 0, throttle: 0.6,
    });
    const a = plane.aircraft;
    const bumps = createBumps({ random: seeded(11) });
    // What there was before this: weather.js's bumps, 0.09 of the wind.
    const random = seeded(3);
    const old = [0, 0, 0];
    const target = { heading: 90 * DEG, alt: c.alt, speed, free: true };
    const r = { sum: 0, n: 0, lo: 9, hi: -9, bank: 0, off: 0, slow: 999 };
    for (let t = 0; t < 80; t += DT) {
      const v = c.windOnly ? null : bumps.step({
        dt: DT, aglM: a.alt - 40, groundM: land(), mslM: a.alt, speedMs: a.speed, report: c.report ?? FAIR, sunDeg: 50, inCloud: Boolean(c.inCloud),
      });
      const decay = Math.exp(-DT / 2.6);
      for (let i = 0; i < 3; i += 1) old[i] = old[i] * decay + (random() + random() + random() - 1.5) * 2 * Math.sqrt(1 - decay * decay);
      const s = 0.09 * 8 * 0.7;
      plane.setWind({ north: old[0] * s + (v?.north ?? 0), east: old[1] * s + (v?.east ?? 0), down: old[2] * s * 0.65 + (v?.down ?? 0) });
      const auto = holdAutopilot(plane, target, DT);
      plane.step({
        law: 'assist', pitch: 0, roll: 0, yaw: 0, trim: 0,
        attitude: auto.attitude, throttle: auto.throttle ?? 1, handThrottle: auto.throttle == null,
      }, DT, 40);
      if (!Number.isFinite(a.alt)) throw new Error('the model stopped answering');
      if (t < 20) continue;
      r.sum += (a.gLoad - 1) ** 2; r.n += 1;
      r.lo = Math.min(r.lo, a.gLoad); r.hi = Math.max(r.hi, a.gLoad);
      r.bank = Math.max(r.bank, Math.abs(a.bank) / DEG);
      r.off = Math.max(r.off, Math.abs(a.alt - c.alt));
      r.slow = Math.min(r.slow, a.kias);
    }
    plane.destroy?.();
    r.g = Math.sqrt(r.sum / r.n);
    out[name] = r;
    console.log(`      ${type.name} ${name}: ${r.g.toFixed(3)} g rms, ${r.lo.toFixed(2)} to ${r.hi.toFixed(2)} g, bank ${r.bank.toFixed(1)}°, ${r.off.toFixed(0)} m off its height, slowest ${r.slow.toFixed(0)} of ${speed} kt`);
  }
  check(`${type.name}: thermals can be felt`, out.thermals.g > 1.5 * out.before.g, `${out.before.g.toFixed(3)} to ${out.thermals.g.toFixed(3)} g rms`);
  check(`${type.name}: a cumulus more so`, out.cumulus.g > out.thermals.g);
  for (const name of ['thermals', 'cumulus']) {
    const r = out[name];
    check(`${type.name}: the autopilot holds it in ${name}`, r.lo > 0.2 && r.hi < 1.8 && r.bank < 8 && r.off < 40 && r.slow > floor + 10);
  }
  check(`${type.name}: a thunderstorm is rough and not the end of it`, out.storm.lo > -1 && out.storm.hi < 2.6 && out.storm.off < 120 && out.storm.slow > floor);
}
const ids = process.argv.slice(2).filter((id) => FLEET[id]);
for (const id of ids.length ? ids : Object.keys(FLEET)) await fly(id);

if (fails.length) {
  console.error(`\n${fails.length} van de controles faalde.`);
  process.exit(1);
}
console.log('\nAlles goed.');
