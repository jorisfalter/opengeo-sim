// The cockpit sounds: that the files are there, load only when asked, play
// when the aeroplane does the thing they are the sound of, and that the
// synthesised sound comes back when a file does not load.
//
// Two halves, the way sky-check does the clouds. `pureSoundChecks` needs no
// browser: the loop seam, the levelling and which aeroplane gets which file
// are arithmetic. `browserSoundChecks` needs one, because decoding an mp3
// and hearing what comes out of a Web Audio graph is the browser's job: it
// makes its own instances of the sound through `__fly.createSound`, so the
// frame loop's own aeroplane cannot overwrite the states it feeds them.
import { readFileSync, statSync } from 'node:fs';
import { RECORDED, normalise, kitFor, seamlessLoop } from '../../src/fly/sound.js';
import { FLEET } from '../../src/fly/fleet.js';

const dB = (ratio) => 20 * Math.log10(ratio);

export function pureSoundChecks(want) {
  // Every file the table names is in the repository, and together they stay
  // inside the budget this project keeps for binary files.
  let bytes = 0;
  const missing = [];
  for (const spec of Object.values(RECORDED)) {
    try {
      const path = new URL(`../../public/sounds/${spec.file}`, import.meta.url);
      bytes += statSync(path).size;
      if (readFileSync(path).subarray(0, 3).toString('latin1') !== 'ID3') missing.push(`${spec.file} (geen mp3)`);
    } catch {
      missing.push(spec.file);
    }
  }
  want('alle acht geluidsbestanden staan in public/sounds', missing.length === 0,
    missing.length ? `ontbreekt: ${missing.join(', ')}` : `${(bytes / 1e6).toFixed(2)} MB`);
  want('en samen onder de 3 MB', bytes < 3e6, `${(bytes / 1e6).toFixed(2)} MB`);

  // Levelled on loudness: the gear's thumps are 7 dB quieter as a file than
  // the beds, and come out on the same footing.
  const gear = dB(normalise(RECORDED.gear.lufs));
  const cockpit = dB(normalise(RECORDED.cockpit.lufs));
  want('het landingsgestel wordt even luid gemaakt als de rest',
    gear > 6 && gear < 8 && Math.abs(cockpit) < 1,
    `gear +${gear.toFixed(1)} dB, cockpit ${cockpit >= 0 ? '+' : ''}${cockpit.toFixed(1)} dB`);

  // Which aeroplane gets which file. The PC-24 has no reverser, the Concorde
  // no flaps; a propeller or fixed-gear type gets none of the airliner's.
  const pc24 = kitFor(FLEET.pc24);
  const concorde = kitFor(FLEET.concorde);
  const a380 = kitFor(FLEET.a380);
  want('PC-24 zonder straalomkeer, A380 en A320 met',
    !pc24.reverse && a380.reverse && kitFor(FLEET.a320).reverse && pc24.gear && pc24.flaps,
    `pc24 ${JSON.stringify(pc24)}`);
  want('Concorde zonder flaps', !concorde.flaps && concorde.gear && concorde.reverse,
    `concorde flaps ${concorde.flaps}`);
  const prop = kitFor({ propeller: true, fixedGear: true, reverserEngines: [0], flapDeg: [0, 10] });
  want('een propellervliegtuig met vast landingsgestel krijgt geen lijnvliegtuiggeluid',
    !prop.cockpit && !prop.reverse && !prop.gear && !prop.flaps && prop.wind && prop.touchdown,
    JSON.stringify(prop));
  want('vast landingsgestel: geen gear-geluid', !kitFor({ fixedGear: true }).gear, 'gear uit');

  // The seam. A bed of noise with encoder padding at both ends, as a decoder
  // that does not trim it would hand over: the loop must not start or end
  // in that silence, and across the wrap the step between two samples must
  // be no bigger than between any two neighbours inside it.
  const rate = 48000;
  const n = rate * 2;
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  for (let i = 1105; i < n - 700; i += 1) {
    // Low-passed noise, so that neighbouring samples are close, like a bed.
    left[i] = left[i - 1] * 0.97 + random() * 0.03;
    right[i] = right[i - 1] * 0.97 + random() * 0.03;
  }
  const [a, b] = seamlessLoop([left, right], rate);
  let typical = 0;
  let worst = 0;
  for (let i = 1; i < a.length; i += 1) {
    const step = Math.abs(a[i] - a[i - 1]);
    typical += step / a.length;
    worst = Math.max(worst, step);
  }
  const wrap = Math.max(Math.abs(a[0] - a[a.length - 1]), Math.abs(b[0] - b[b.length - 1]));
  const quiet = (data, from, to) => {
    let sum = 0;
    for (let i = from; i < to; i += 1) sum += data[i] * data[i];
    return Math.sqrt(sum / (to - from));
  };
  const edges = Math.min(quiet(a, 0, 480), quiet(a, a.length - 480, a.length));
  const body = quiet(a, 10000, 40000);
  want('de lus slaat de stilte van de encoder over',
    a.length === n - 1105 - 700 - rate * 0.25 && edges > body * 0.3,
    `${a.length} samples, rand ${dB(edges / body).toFixed(1)} dB tegen het midden`);
  want('en de naad is niet groter dan een gewone stap',
    wrap <= worst && wrap < typical * 6,
    `naad ${wrap.toExponential(2)}, gewone stap ${typical.toExponential(2)}, grootste ${worst.toExponential(2)}`);
}

/**
 * The page is loaded; `evaluate` runs an expression in it, `check` reports.
 * `kits` are the kits node worked out from the fleet, handed in as JSON.
 */
export async function browserSoundChecks(evaluate, check) {
  const kits = { pc24: kitFor(FLEET.pc24), a380: kitFor(FLEET.a380) };
  // Every step says where it is, so that a hang names its step instead of
  // eating the job's whole timeout; and the whole of it is bounded.
  const run = evaluate(`(async () => {
    const f = window.__fly;
    const step = (name) => { window.__soundStep = name; };
    // A context that will not start — no audio device — must not hang the
    // check: toggle() awaits resume(), and that is allowed five seconds.
    const toggle = (s) => Promise.race([s.toggle(), settle(5000)]);
    const kits = ${JSON.stringify(kits)};
    const settle = (ms) => new Promise((done) => setTimeout(done, ms));
    // The radio altimeter's words are a ninth file with a test of its own
    // (scripts/test-callouts-sky.mjs); these counts are of the eight.
    const mp3s = () => performance.getEntriesByType('resource')
      .filter((e) => e.name.endsWith('.mp3') && !e.name.endsWith('callouts.mp3')).map((e) => e.name.split('/').pop());
    const out = { before: mp3s(), counted: performance.getEntriesByType('resource').length };

    // Hold a state for a while, the way the frame loop would: every 50 ms.
    const hold = async (s, a, ms, air = {}) => {
      const until = performance.now() + ms;
      while (performance.now() < until) {
        s.update(a, air);
        await settle(50);
      }
      return s.levels;
    };
    const waitLoaded = async (s) => {
      for (let i = 0; i < 200 && Object.values(s.samples).some((v) => v === 'loading'); i += 1) await settle(100);
      return s.samples;
    };
    // Mean RMS of a probe over about two seconds, steadier than one read.
    const listen = async (s, a, probe, air) => {
      await hold(s, a, 1200, air);
      let sum = 0;
      for (let i = 0; i < 30; i += 1) {
        s.update(a, air);
        sum += probe.level() ** 2;
        await settle(60);
      }
      return Math.sqrt(sum / 30);
    };
    const parked = {
      throttle: 0.1, kias: 0, alt: 300, groundSpeed: 0, onGround: true, vs: 0,
      reverse: 0, gear: true, gearPos: 1, flaps: 0, flapDeg: 0, sigma: 1, stall: false,
    };
    const cruise = { ...parked, onGround: false, kias: 250, groundSpeed: 128, alt: 600 };

    // ---- the A380: every file there is --------------------------------
    // The globe is drawn by SwiftShader on the CPU here, at about a frame a
    // second, and every timer below waits behind that frame. Nothing in the
    // sound needs the picture, so the drawing stops while it is measured.
    f.draw(false);

    step('A380 aan');
    const s = f.createSound({ kit: kits.a380, voice: f.type.voice });
    await toggle(s);
    out.state = s.state;
    s.update(cruise);
    s.update(cruise, { rainMmH: 6, frozen: true });
    out.dry = await waitLoaded(s);
    out.beforeRain = mp3s();
    out.loop = s.duration('cockpit');

    step('toestanden');
    out.parked = await hold(s, parked, 1000, { rainMmH: 6 });
    out.loaded = await waitLoaded(s);
    out.rainLoop = s.duration('rain');
    out.cruise = await hold(s, cruise, 1000, { rainMmH: 6 });
    out.snow = await hold(s, cruise, 1500, { rainMmH: 6, frozen: true });
    out.thin = await hold(s, { ...cruise, sigma: 0.4 }, 1000);
    out.roll = await hold(s, { ...parked, groundSpeed: 51 }, 1000);

    // A firm arrival, and then a soft one.
    await hold(s, { ...cruise, kias: 140, groundSpeed: 72, vs: -2 }, 300);
    out.firm = await hold(s, { ...parked, groundSpeed: 72, kias: 140, vs: -2 }, 200);
    await hold(s, { ...cruise, kias: 140, groundSpeed: 72, vs: -0.1 }, 3500);
    out.soft = await hold(s, { ...parked, groundSpeed: 72, kias: 140, vs: -0.1 }, 200);

    // The reversers out, then stowed.
    out.reverse = await hold(s, { ...parked, groundSpeed: 60, throttle: 0.8, reverse: 1 }, 600);
    out.stowed = await hold(s, { ...parked, groundSpeed: 20, reverse: 0 }, 1200);

    // The gear: a teleport that arrives with it down, then a real extension.
    await hold(s, { ...cruise, gear: false, gearPos: 0 }, 300);
    out.teleport = await hold(s, { ...cruise, gear: true, gearPos: 1 }, 300);
    await hold(s, { ...cruise, gear: false, gearPos: 0 }, 300);
    let pos = 0;
    for (let i = 0; i < 10; i += 1) {
      pos += 0.01;
      s.update({ ...cruise, gear: true, gearPos: pos });
      await settle(50);
    }
    out.gear = s.levels;

    // The flaps: travelling, then still.
    let deg = 0;
    for (let i = 0; i < 12; i += 1) {
      deg += 0.4;
      s.update({ ...cruise, flapDeg: deg, flaps: 1 });
      await settle(50);
    }
    out.flaps = s.levels;
    out.flapsStill = await hold(s, { ...cruise, flapDeg: deg, flaps: 1 }, 1200);

    // ---- levels: each recording against what it replaces, or against
    // the engines where nothing did ----
    step('niveaus');
    // Each voice on its own analyser, so that a quiet one is measured as
    // itself and not as the small difference it makes to everything.
    const tap = (instance, voice) => instance.probe({ voice });
    const engineTap = tap(s, 'engine');
    const windRms = await listen(s, cruise, tap(s, 'wind'));
    const jointsRms = await listen(s, { ...parked, groundSpeed: 51 }, tap(s, 'joints'));
    const cockpitRms = await listen(s, parked, tap(s, 'cockpit'));
    const idleRms = await listen(s, parked, engineTap);
    // Rain at six millimetres an hour on the approach, against the engines
    // at the same moment; then each event at the loudest quarter-second of
    // its first seconds, against the engines.
    const approach = { ...cruise, kias: 140, groundSpeed: 72, throttle: 0.5 };
    await hold(s, approach, 4000, { rainMmH: 6 });
    out.rainDb = 20 * Math.log10(await listen(s, approach, tap(s, 'rain'), { rainMmH: 6 })
      / await listen(s, approach, engineTap, { rainMmH: 6 }));
    await hold(s, cruise, 4000);
    const burst = async (name, setup, go, ms) => {
      await hold(s, setup, 800);
      const voice = tap(s, name);
      const engine = await listen(s, setup, engineTap);
      const until = performance.now() + ms;
      let loudest = 0;
      let sum = 0;
      let n = 0;
      while (performance.now() < until) {
        s.update(go());
        sum += voice.level() ** 2;
        n += 1;
        if (n % 4 === 0) { loudest = Math.max(loudest, Math.sqrt(sum / 4)); sum = 0; }
        await settle(60);
      }
      return { db: 20 * Math.log10(Math.max(1e-6, loudest) / engine) };
    };
    out.events = {};
    out.events.touchdown = await burst('touchdown', { ...cruise, kias: 140, groundSpeed: 0, vs: -2.2 },
      () => ({ ...parked, kias: 140, vs: -2.2 }), 1500);
    let g = 0;
    out.events.gear = await burst('gear', { ...cruise, kias: 180, gear: false, gearPos: 0 },
      () => ({ ...cruise, kias: 180, gear: true, gearPos: (g = Math.min(1, g + 0.004)) }), 8000);
    let d = 0;
    out.events.flaps = await burst('flaps', { ...cruise, kias: 180, flapDeg: 0 },
      () => ({ ...cruise, kias: 180, flapDeg: (d += 0.2) }), 5000);
    out.events.reverse = await burst('reverse', { ...parked, groundSpeed: 60, throttle: 0.8 },
      () => ({ ...parked, groundSpeed: 60, throttle: 0.8, reverse: 1 }), 8000);
    await hold(s, parked, 1500);

    step('luidspreker');
    const speaker = s.probe({ out: true });
    out.loud = await listen(s, { ...parked, groundSpeed: 70, throttle: 1, reverse: 1 }, speaker, { rainMmH: 30 });
    let peak = 0;
    await hold(s, { ...cruise, kias: 150, groundSpeed: 77, vs: -2.2 }, 300);
    for (let i = 0; i < 20; i += 1) {
      s.update({ ...parked, groundSpeed: 70, throttle: 1, reverse: 1, vs: -2.2 }, { rainMmH: 30 });
      peak = Math.max(peak, speaker.peak());
      await settle(25);
    }
    out.peak = peak;
    s.duck(true);
    out.ducked = await listen(s, { ...parked, groundSpeed: 70, throttle: 1, reverse: 1 }, speaker, { rainMmH: 30 });
    s.duck(false);
    const master = s.probe();
    out.unducked = await listen(s, cruise, master);
    out.stall = await listen(s, { ...cruise, stall: true }, master);
    await toggle(s);
    out.after = mp3s();

    // ---- the PC-24: no reversers, so no reverser file -----------------
    step('PC-24');
    const p = f.createSound({ kit: kits.pc24, voice: f.type.voice });
    await toggle(p);
    out.pc24 = await waitLoaded(p);
    out.pc24Reverse = await hold(p, { ...parked, groundSpeed: 60, throttle: 0.8, reverse: 1 }, 600);
    await toggle(p);

    // ---- the fallback: no files at all --------------------------------
    step('terugval');
    const b = f.createSound({ kit: kits.a380, voice: f.type.voice, base: 'no-such-sounds/' });
    await toggle(b);
    b.update(parked, { rainMmH: 6 });
    out.fallback = await waitLoaded(b);
    out.fbCruise = await hold(b, cruise, 1000);
    out.fbRoll = await hold(b, { ...parked, groundSpeed: 51 }, 1000);
    await hold(b, { ...cruise, kias: 140, groundSpeed: 72, vs: -2 }, 300);
    out.fbFirm = await hold(b, { ...parked, groundSpeed: 72, kias: 140, vs: -2 }, 200);
    const airRms = await listen(b, cruise, tap(b, 'air'));
    const wheelsRms = await listen(b, { ...parked, groundSpeed: 51 }, tap(b, 'wheels'));
    await toggle(b);
    step('klaar');
    f.draw(true);

    out.windDb = 20 * Math.log10(windRms / airRms);
    out.jointsDb = 20 * Math.log10(jointsRms / wheelsRms);
    out.cockpitDb = 20 * Math.log10(cockpitRms / idleRms);
    out.windRms = windRms;
    out.airRms = airRms;
    return out;
  })()`);
  const r = await Promise.race([run, new Promise((done) => setTimeout(() => done(null), 420000))]);
  if (!r) {
    check('de geluidscontrole loopt af', false, `vast bij: ${await evaluate('window.__soundStep')}`);
    return;
  }

  const all = Object.keys(RECORDED);
  check('geen mp3 voordat het geluid aan gaat', r.before.length === 0, `${r.before.length} van ${r.counted} downloads`);
  if (r.state !== 'running') {
    // A headless browser with no audio device may refuse, and then there is
    // nothing more to measure. Said, not hidden: the loading checks below
    // still run because fetching and decoding do not need the device.
    console.log(`      AudioContext: ${r.state}`);
  }
  check('droog en in sneeuw geen regenbestand',
    !('rain' in r.dry) && !r.beforeRain.includes(RECORDED.rain.file) && r.beforeRain.length === all.length - 1,
    r.beforeRain.join(', '));
  check('alle acht bestanden geladen en gedecodeerd bij regen',
    all.every((name) => r.loaded[name] === 'ready'), JSON.stringify(r.loaded));
  check('regenlus al op de stand geladen', r.rainLoop > 19.6 && r.rainLoop < 19.8, `${r.rainLoop} s`);
  check('elk bestand één keer opgehaald, ook na een tweede bui',
    r.after.length === all.length && all.every((name) => r.after.includes(RECORDED[name].file)), r.after.join(', '));
  check('de lus is het bestand min de overvloei', r.loop > 19.6 && r.loop < 19.8, `${r.loop?.toFixed(3)} s`);

  check('stilstaand: cockpit aan, geen wind, geen regen, geen naden',
    r.parked.cockpit === 1 && r.parked.wind === 0 && r.parked.rain === 0 && r.parked.joints === 0,
    `cockpit ${r.parked.cockpit}, wind ${r.parked.wind}, regen ${r.parked.rain}, naden ${r.parked.joints}`);
  check('250 kt in regen: wind en regen, de synthetische lucht zwijgt',
    r.cruise.wind > 0.9 && r.cruise.rain > 0.8 && r.cruise.air === 0,
    `wind ${r.cruise.wind.toFixed(2)}, regen ${r.cruise.rain.toFixed(2)}, synth ${r.cruise.air}`);
  check('sneeuw is geen regen op het glas', r.snow.rain === 0, `regen ${r.snow.rain}`);
  check('dunne lucht, minder wind', r.thin.wind < r.cruise.wind * 0.5, `${r.thin.wind.toFixed(2)} bij sigma 0.4`);
  check('rollen: de naden, en het synthetische gerommel zwijgt',
    r.roll.joints > 0.5 && r.roll.roll === 0 && r.roll.rattle === 0,
    `naden ${r.roll.joints.toFixed(2)}, synth ${r.roll.roll}/${r.roll.rattle}`);
  check('een stevige landing klinkt, zo hard als hij was',
    r.firm.playing.includes('touchdown') && Math.abs(r.firm.touchdown - 2 / 2.2) < 0.01,
    `${r.firm.playing.join(',')} op ${r.firm.touchdown?.toFixed(2)}`);
  check('een zachte niet', !r.soft.playing.includes('touchdown'), r.soft.playing.join(',') || 'stil');
  check('straalomkeer klinkt zolang hij uit is',
    r.reverse.playing.includes('reverse') && r.reverse.reverse > 0.8 && !r.stowed.playing.includes('reverse'),
    `uit ${r.reverse.reverse?.toFixed(2)}, daarna ${r.stowed.playing.join(',') || 'stil'}`);
  check('een teleport met het wiel uit is geen landingsgestel',
    !r.teleport.playing.includes('gear'), r.teleport.playing.join(',') || 'stil');
  check('het wiel dat echt uitklapt wel', r.gear.playing.includes('gear'), r.gear.playing.join(','));
  check('flaps klinken zolang ze lopen',
    r.flaps.playing.includes('flaps') && !r.flapsStill.playing.includes('flaps'),
    `lopend ${r.flaps.playing.join(',')}, stil ${r.flapsStill.playing.join(',') || 'stil'}`);
  check('de wind staat waar de synthetische stond (±4 dB)', Math.abs(r.windDb) < 4,
    `${r.windDb >= 0 ? '+' : ''}${r.windDb.toFixed(1)} dB`);
  check('de naden staan waar het rolgeluid stond (±4 dB)', Math.abs(r.jointsDb) < 4,
    `${r.jointsDb >= 0 ? '+' : ''}${r.jointsDb.toFixed(1)} dB`);
  check('de cockpit zelf ligt onder de motoren stationair, maar is er',
    r.cockpitDb > -20 && r.cockpitDb < 0, `${r.cockpitDb.toFixed(1)} dB tegen de motoren`);
  console.log(`      wind ${dB(r.windRms).toFixed(1)} dBFS, synthetisch ${dB(r.airRms).toFixed(1)} dBFS bij 250 kt`);
  // Not a number to hit, a window to stay in: an event under the engine by
  // more than about twenty decibels is lost, and one far over it is a
  // bang that drowns the aeroplane. Where each one sits is printed.
  for (const [name, e] of Object.entries({ rain: { db: r.rainDb }, ...r.events })) {
    check(`${name} is te horen naast de motoren en overstemt ze niet`, e.db > -20 && e.db < 8,
      `${e.db >= 0 ? '+' : ''}${e.db.toFixed(1)} dB tegen de motoren`);
  }
  check('de begrenzer houdt alles samen onder 0 dBFS', r.peak < 1, `piek ${r.peak.toFixed(2)}`);
  check('de radio duwt het geluid weg', r.ducked < r.loud * 0.3,
    `${dB(r.ducked / r.loud).toFixed(1)} dB`);
  check('de overtrekhoorn klinkt erbovenuit', r.stall > r.unducked * 1.05,
    `+${dB(r.stall / r.unducked).toFixed(1)} dB`);
  check('PC-24 bij droog weer: geen regen of omkeerbestand gehaald, geen omkeer gespeeld',
    !('reverse' in r.pc24) && !('rain' in r.pc24) && !r.pc24Reverse.playing.includes('reverse')
      && Object.keys(r.pc24).length === all.length - 2,
    JSON.stringify(r.pc24));
  check('zonder bestanden: alles mislukt, niets gooit',
    all.every((name) => String(r.fallback[name]).startsWith('failed')), Object.values(r.fallback)[0]);
  check('en dan blijft het synthetische geluid',
    r.fbCruise.air > 0.3 && r.fbCruise.wind === 0 && r.fbRoll.roll > 0.2 && r.fbRoll.rattle > 0
      && !r.fbFirm.playing.length && r.fbFirm.touchdown > 0.8,
    `lucht ${r.fbCruise.air.toFixed(2)}, rollen ${r.fbRoll.roll.toFixed(2)}/${r.fbRoll.rattle.toFixed(2)}`);
}
