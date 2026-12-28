#!/usr/bin/env node
// Flying into the ground, and landing on it, in the real flight model.
//
//   node scripts/test-crash.mjs            seconds, no network, no browser
//   node scripts/test-crash.mjs --trace    with every arrival's numbers
//
// `src/fly/crash.js` ends the flight when the aeroplane meets the ground in
// a way no aeroplane survives. Two things can be wrong with that and the
// second is the worse one: an arrival that should end the flight and does
// not — which is how it was, the ground was a trampoline — and a landing
// that is taken away from somebody who made it. So this flies both, with the
// browser's own Fdm class and inner loop (src/fly/jsbsim.js), in every
// aeroplane: the ways a first flight ends, which must be caught, and the
// landings a newcomer makes — firm, unflared, bounced, uphill at Courchevel —
// which must not be.
import { readFile } from 'node:fs/promises';
import { JSBSimSdk } from '@0x62/jsbsim-wasm';
import { wasmBinaryUrl, wasmModuleUrl } from '@0x62/jsbsim-wasm/wasm';
import { FLEET, vrefFor } from '../src/fly/fleet.js';
import { wrapFdm } from '../src/fly/jsbsim.js';
import { CLOSE_LIMIT, SINK_LIMIT, createImpactWatch, describeCrash } from '../src/fly/crash.js';

const FT = 0.3048;
const DEG = Math.PI / 180;
const DT = 1 / 60;
const trace = process.argv.includes('--trace');

let bad = 0;
const yes = (what, ok, detail = '') => {
  if (!ok) bad += 1;
  console.log(`${ok ? '  ok ' : '  XX '} ${what}${detail ? `: ${detail}` : ''}`);
};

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

/**
 * Flies one arrival and returns what the watch said about every contact.
 *
 * `hands(a, t, contacts)` is the visitor: it returns the stick and the lever
 * for this frame, or null when it has nothing more to do. `ground(along)` is
 * the height of the ground that far down the track. Every arrival gets a
 * flight model of its own: one that has been through 40 g is not a fair
 * place to start the next landing from.
 */
async function arrive(type, start, hands, { ground = () => 0, frameDt = DT, seconds = 150, stopAtVerdict = false } = {}) {
  const sdk = await boot(type);
  const fdm = wrapFdm(sdk, type, {
    lat: 52.0, lon: 5.0, groundHeight: 0, heading: 90, gear: true, ...start,
  });
  if (start.onGround) fdm.setBrakes(false);
  const a = fdm.aircraft;
  const watch = createImpactWatch();
  const verdicts = [];
  const arrivals = []; // what the test itself saw arrive, in m/s, per contact
  let contacts = 0;
  let touching = a.onGround;
  let along = 0;
  let worst = 0;
  let lastVs = 0;
  for (let t = 0; t < seconds; t += frameDt) {
    const input = hands(a, t, contacts);
    if (!input) break;
    if (!a.onGround) lastVs = a.vs;
    fdm.step({ law: 'assist', roll: 0, yaw: 0, trim: 0, ...input }, frameDt, ground(along));
    along += (a.groundSpeed ?? 0) * frameDt;
    if (contacts) worst = Math.max(worst, a.gLoad);
    const verdict = watch.step(a, frameDt);
    if (verdict) verdicts.push(verdict);
    if (a.onGround && !touching) {
      contacts += 1;
      arrivals.push(-lastVs);
    }
    touching = a.onGround;
    if (verdict && stopAtVerdict) break;
  }
  return { verdicts, contacts, arrivals, worst, a, fdm };
}

const fpm = (ms) => Math.round(ms / FT * 60);
const say = (run) =>
  run.verdicts.length
    ? run.verdicts.map((v) => `${v.kind} ${fpm(v.sink)} ft/min, closing ${fpm(v.closing)}, ${Math.round(v.kias)} kt, nose ${v.pitchDeg.toFixed(0)}°`).join(' | ')
    : `no verdict in ${run.contacts} contact${run.contacts === 1 ? '' : 's'}`;

// The stick in the assisted law is a rate: held, it moves the attitude, and
// let go it stays. So a hand that wants an attitude pushes towards it.
const toPitch = (a, deg) => Math.max(-1, Math.min(1, (deg - a.pitch / DEG) * 0.3));

// A take-off by somebody who then does one thing wrong, and keeps doing it
// until two seconds after the ground.
const takeOffThen = (type, mistake, fromFt = 400) => {
  let acting = false;
  let hitAt = null;
  return (a, t, contacts) => {
    const up = (a.agl - type.parkedCg) / FT;
    if (!acting && !a.onGround && up > fromFt) acting = true;
    if (!acting) {
      return { pitch: a.kias > type.rotateKias ? (a.pitch / DEG < 12 ? 0.9 : 0) : 0, throttle: 1 };
    }
    if (contacts || a.agl < 1) hitAt ??= t;
    if (hitAt !== null && t - hitAt > 2) return null;
    return mistake(a);
  };
};
// An approach by somebody who points the nose somewhere and leaves it there
// — which is what four arrow keys and an attitude that holds make of a first
// landing. Nose up a little is a landing; nose well down is not.
const noseHeldAt = (deg, throttle) => {
  let rolled = null;
  return (a, t, contacts) => {
    if (contacts) {
      rolled ??= t;
      return t - rolled > 10 ? null : { pitch: 0, throttle: 0 };
    }
    return { pitch: toPitch(a, deg), throttle };
  };
};
// A hand that holds a rate of descent with the nose and the speed with the
// lever. Steady in the PC-24, which is where it is used.
const descendAt = (sink, kias) => {
  let trim = 4;
  let rolled = null;
  return (a, t, contacts) => {
    if (contacts) {
      rolled ??= t;
      return t - rolled > 10 ? null : { pitch: 0, throttle: 0 };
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
  const parked = { alt: type.parkedCg, speed: 0, onGround: true, flaps: 1, throttle: 0 };
  const flaps = type.flapDeg.length - 1;
  const vapp = vrefFor(type, flaps) + 5;
  const onFinal = (agl) => ({
    alt: agl + type.parkedCg, speed: vapp, onGround: false, flaps, throttle: 0.4,
  });

  // ---- what must end the flight
  let run = await arrive(type, parked, takeOffThen(type, () => ({ pitch: -1, throttle: 1 })));
  yes('nose held down after take-off', run.verdicts.length >= 1 && run.verdicts[0].kind === 'sink',
    `${say(run)} — ${run.worst.toFixed(0)} g in the model, and it ${run.a.onGround ? 'stayed down' : 'flew on'}`);
  const dive = run.verdicts[0];

  run = await arrive(type, parked, takeOffThen(type, () => ({ pitch: -1, throttle: 1 }), 60));
  yes('nose pushed down at 60 ft', run.verdicts.length >= 1, say(run));

  run = await arrive(type, parked, takeOffThen(type, () => ({ pitch: -0.3, roll: 1, throttle: 1 })));
  yes('rolled over and left there', run.verdicts.length >= 1, say(run));

  // Level at speed into a valley wall: 60 per cent, starting a kilometre on.
  run = await arrive(type, { alt: 150, speed: 220, onGround: false, flaps: 0, gear: false, throttle: 0.7 },
    (a, t, contacts) => (contacts || a.agl < 1 ? null : { pitch: toPitch(a, 4 - a.vs * 0.5), throttle: 0.7 }),
    { ground: (along) => Math.max(0, (along - 1000) * 0.6) });
  yes('flown level into a valley wall', run.verdicts.length === 1 && run.verdicts[0].kind === 'terrain', say(run));
  const wall = run.verdicts[0];

  // ---- what must not, and where the line is
  run = await arrive(type, parked, (a, t) => (t > 25 ? null : { pitch: 0, throttle: a.kias > 60 ? 0 : 1 }));
  yes('a take-off roll, abandoned', run.verdicts.length === 0, say(run));

  // The nose pointed somewhere and left there, from 150 m, with some power
  // and with more: from a flare to a dive. What arrives is measured by the
  // test itself — the last rate of descent before each contact — and the
  // watch has to agree with it on both sides of the limit.
  const table = [];
  let kept = 0;
  let ended = 0;
  let wrong = 0;
  for (const throttle of [0.3, 0.6]) {
    for (const nose of [12, 6, 0, -6, -12, -15]) {
      run = await arrive(type, onFinal(150), noseHeldAt(nose, throttle));
      const first = run.arrivals[0] ?? 0;
      const hardest = Math.max(0, ...run.arrivals);
      const said = run.verdicts.length > 0;
      // A tenth either side of the limit belongs to nobody: the test reads
      // the frame before the contact and so does the watch, but a bounce
      // is not a frame.
      let verdict = '';
      // With this much power a light jet simply climbs away.
      if (!run.contacts) {
        if (said) wrong += 1;
        verdict = said ? 'WRONGLY ENDED' : 'never came down';
      } else if (hardest < SINK_LIMIT * 0.9) {
        kept += 1;
        if (said) wrong += 1;
        verdict = said ? 'WRONGLY ENDED' : 'a landing';
      } else if (first > SINK_LIMIT * 1.1) {
        ended += 1;
        if (!said) wrong += 1;
        verdict = said ? 'ends the flight' : 'WRONGLY KEPT';
      } else verdict = said ? 'ends the flight (at the limit)' : 'a landing (at the limit)';
      table.push(`${String(nose).padStart(3)}°, ${throttle * 100}% power: ${String(fpm(first)).padStart(5)} ft/min, ` +
        `${run.worst.toFixed(1).padStart(5)} g, ${run.contacts} contact${run.contacts === 1 ? ' ' : 's'} → ${verdict}`);
    }
  }
  if (trace || wrong) for (const line of table) console.log(`        nose held at ${line}`);
  yes('twelve approaches with the nose held between +12° and −15°: landings kept, dives ended',
    wrong === 0 && kept >= 1 && ended >= 1, `${kept} kept, ${ended} ended, ${wrong} wrong`);

  if (type.id === 'pc24') {
    // The landings a newcomer makes, flown to the number.
    for (const sink of [1, 3, 6, 8]) {
      run = await arrive(type, onFinal(120), descendAt(sink, vapp));
      yes(`an unflared arrival at ${fpm(sink)} ft/min is a landing`,
        run.contacts > 0 && run.verdicts.length === 0, `${say(run)}, ${run.worst.toFixed(1)} g`);
    }
    for (const sink of [12, 16]) {
      run = await arrive(type, onFinal(250), descendAt(sink, vapp));
      yes(`flown into the runway at ${fpm(sink)} ft/min is not`,
        run.verdicts.length >= 1 && run.verdicts[0].kind === 'sink', `${say(run)}, ${run.worst.toFixed(1)} g`);
    }
    // Courchevel: 18.5 per cent uphill, flown onto level and on a glide.
    for (const sink of [0, 3]) {
      run = await arrive(type, onFinal(60), descendAt(sink, vapp),
        { ground: (along) => Math.max(0, (along - 1500) * 0.185) });
      yes(`uphill at 18.5 %, ${sink ? 'on a three-degree glide' : 'flown level onto it'}, is a landing`,
        run.contacts > 0 && run.verdicts.length === 0, `${say(run)}, ${run.worst.toFixed(1)} g`);
    }
  }

  // The same dive at a quarter of the frame rate, and at four times speed
  // on a machine managing ten frames a second: fewer, longer frames must
  // come to the same verdict.
  run = await arrive(type, parked, takeOffThen(type, () => ({ pitch: -1, throttle: 1 })), { frameDt: 1 / 15 });
  yes('the same dive at 15 frames a second', run.verdicts.length >= 1, say(run));
  run = await arrive(type, parked, takeOffThen(type, () => ({ pitch: -1, throttle: 1 })), { frameDt: 0.4 });
  yes('the same dive at 4× time and 10 frames a second', run.verdicts.length >= 1, say(run));

  // ---- trying again: the page stops the model on the frame of the verdict
  // and puts the aeroplane back on the runway. It has to fly from there.
  run = await arrive(type, parked, takeOffThen(type, () => ({ pitch: -1, throttle: 1 })), { stopAtVerdict: true });
  {
    const { fdm, a } = run;
    fdm.reset({ lat: 52.0, lon: 5.0, groundHeight: 0, heading: 90, gear: true, ...parked });
    const watch = createImpactWatch();
    const stood = a.onGround && Math.abs(a.vs) < 0.1 && Math.abs(a.pitch / DEG) < 5 && a.kias < 5;
    fdm.setBrakes(false);
    let said = null;
    let top = 0;
    for (let t = 0; t < 120 && top < 300; t += DT) {
      fdm.step({ law: 'assist', roll: 0, yaw: 0, trim: 0,
        pitch: a.kias > type.rotateKias ? (a.pitch / DEG < 12 ? 0.9 : 0) : 0, throttle: 1 }, DT, 0);
      said ??= watch.step(a, DT);
      top = Math.max(top, (a.agl - type.parkedCg) / FT);
    }
    yes('put back on the runway after it, the aeroplane stands still and then flies',
      run.verdicts.length === 1 && stood && top >= 300 && said === null && Number.isFinite(a.kias),
      `stood ${stood}, climbed to ${Math.round(top)} ft at ${Math.round(a.kias)} kt`);
  }

  // ---- the words
  if (dive) {
    for (const device of ['keys', 'mouse', 'touch', 'gamepad']) {
      const text = describeCrash(dive, device, vrefFor(type, dive.flaps));
      const all = `${text.title} ${text.what} ${text.advice}`;
      if (device === 'keys' && trace) console.log(`        "${text.title}. ${text.what} ${text.advice}"`);
      yes(`${device}: says the rate and the speed`,
        /[\d,]+ ft\/min/.test(text.what) && text.what.includes(`${Math.round(dive.kias)} kt`));
      if (device === 'mouse') yes('mouse: no arrow key, nothing missing', !/↓|undefined/.test(all), all);
      else if (device !== 'keys') yes(`${device}: names no key`, !/\b(hold|press) [A-Z↓↑]\b/.test(all), all);
    }
  }
  if (wall) {
    const text = describeCrash(wall, 'touch', vrefFor(type, 0));
    yes('the valley wall is called rising ground', /rising ground/.test(text.title), text.title);
  }
}

// ---- on paper: the things that are not arrivals
console.log('\nOp papier');
{
  const watch = createImpactWatch();
  const flying = { onGround: false, agl: 800, vs: -30, kias: 250, pitch: -0.2, bank: 0 };
  for (let i = 0; i < 120; i += 1) watch.step({ ...flying, agl: 800 - i * 0.5 }, DT);
  // Picked up and put down on a runway between two frames.
  yes('put down on a runway mid-dive, with the watch told',
    (watch.reset(), watch.step({ onGround: true, agl: 1.9, vs: 0, kias: 0, pitch: 0, bank: 0 }, DT)) === null);
  for (let i = 0; i < 120; i += 1) watch.step({ ...flying, agl: 800 - i * 0.5 }, DT);
  yes('and with nobody telling it: 740 m in one frame is not a rate',
    watch.step({ onGround: true, agl: 1.9, vs: 0, kias: 0, pitch: 0, bank: 0 }, DT) === null);
  // Wheels that skip on the take-off roll.
  const roll = createImpactWatch();
  let said = null;
  for (let i = 0; i < 600; i += 1) {
    const hop = i % 40 < 6;
    said ??= roll.step({ onGround: !hop, agl: hop ? 2.4 : 1.9, vs: hop ? -12 : 0, kias: 90, pitch: 0, bank: 0 }, DT);
  }
  yes('wheels skipping for a tenth of a second on the roll', said === null);
  // Terrain that arrives late and lower: the ground leaves at 8 m/s, which is
  // as fast as the model lets it, and the parked aeroplane falls after it.
  {
    const fall = createImpactWatch();
    let heard = null;
    let ground = 0;
    let wheels = 0;
    let speed = 0;
    for (let i = 0; i < 300; i += 1) {
      ground = Math.max(-15, ground - 8 * DT);
      speed += 9.81 * DT;
      wheels -= speed * DT;
      const down = wheels <= ground;
      if (down) {
        wheels = ground;
      }
      heard ??= fall.step({ onGround: down, agl: 1.9 + wheels - ground, vs: down ? 0 : -speed, kias: 0, pitch: 0, bank: 0 }, DT);
      if (down) speed = 0;
    }
    yes('the ground dropping 15 m from under a parked aeroplane', heard === null);
  }
  // The point-mass model has no height above ground.
  yes('an aeroplane with no height above ground is left alone',
    createImpactWatch().step({ onGround: true, vs: -40 }, DT) === null);
  yes('a paused frame is not a frame', createImpactWatch().step({ onGround: false, agl: 100, vs: -40 }, 0) === null);
}

console.log(bad ? `\n${bad} mislukt` : '\nAlles goed');
process.exit(bad ? 1 : 0);
