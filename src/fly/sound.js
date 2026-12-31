// Engine and airflow, synthesised; the cabin around it, recorded.
//
// The engine is synthesised and stays that way, because it has to follow the
// throttle: a jet is a low core rumble, a turbine whine an octave and a half
// above it, and both move with the lever every frame. A file cannot do that.
//
// Everything that is not the engine — the cockpit's own hum, the wind over
// the nose, rain on the glass, the runway joints, the touchdown, the
// reversers, the gear and the flaps — is a recording in public/sounds (see
// RECORDED below and ATTRIBUTION.md for where they came from). Each one is
// tied to the aeroplane's real state, and each one that has a synthesised
// counterpart replaces it rather than playing on top of it: the noise-band
// airflow goes quiet when the wind file is playing, the wheel rumble and
// rattle when the runway joints are. If a file does not load, its
// synthesised counterpart simply carries on, which is what the simulator
// sounded like before the files existed.
//
// A browser will not make a sound until somebody has tapped something, so the
// graph is built on the first tap. That fetches the recordings, except for
// the rain loop: a dry flight saves its 470 kB and about 7 MB decoded.
//
// Which engine it is comes from `voice` in src/fly/fleet.js, and those numbers
// are the engine's rather than a mixing desk's. A turbofan's tones are set by
// how fast its fan turns and how many blades it has. An FJ44's fan is 1.28 m
// across and spins at about 16,000 rpm; a Trent 900's is 2.95 m and turns at
// 2,700. Everything follows from that ratio: the low spool's fundamental
// drops from 42 Hz to 24, and the blade-passing whine from five kilohertz to
// about one — which is why a business jet sounds like a hairdryer and a
// widebody sounds like weather.
//
// `beat` is the only term that is not one engine's property but the fleet's.
// Four spools never run at exactly the same speed, so what you hear is the
// sum of four nearly-equal tones, and that sum throbs. It is the sound of a
// widebody taxiing past and of almost nothing else, and it costs one
// oscillator at 0.6 Hz wired into the core's gain.
import { asset } from '../base.js';
import { SLOT, slotOf } from './callouts.js';

const DEFAULT_VOICE = {
  core: 42,
  coreLow: 320,
  coreGain: [0.22, 0.55],
  whine: [900, 2600],
  whineQ: 9,
  whineGain: [0.04, 0.30],
  air: [420, 1500],
  airGain: 0.55,
  roll: 150,
  // The rattle of the wheels over the surface, as a band of noise: where it
  // sits when the aeroplane is barely moving, and how far up it climbs at
  // speed. Small wheels on short legs rattle high and a two-storey bogie
  // rumbles low, so this is per type like everything else in `voice`.
  rattle: [320, 900],
  beat: 0,
};

function noiseBuffer(ctx, seconds = 2) {
  const buffer = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
  return buffer;
}

const noiseSource = (ctx, buffer) => {
  const node = ctx.createBufferSource();
  node.buffer = buffer;
  node.loop = true;
  node.start();
  return node;
};

/** iPhones and iPads mute Web Audio with the hardware switch, silently. */
const isApple = () =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

// About a sixth: 16 dB under, which is where speech stops being a struggle.
const DUCK = 0.16;

// ---- the recordings -------------------------------------------------------
//
// Eight files, generated and edited rather than recorded (ATTRIBUTION.md).
// `lufs` is each file's integrated loudness as ffmpeg's ebur128 filter reads
// it, and is what puts them on one level before the mix does anything: the
// gear is a few thumps in ten seconds of near-silence and averages -33 dB
// against -21 for the beds, and played at the same gain it would be lost
// under the engines. Loudness rather than the plain average because the
// average counts the silence between the thumps, and nobody hears silence.
// `mix` is then where each one sits against the synthesised engine, set by
// ear and checked by scripts/lib/sound-check.mjs against the synthesised
// sound it replaces where there is one.
//
// The four loops are beds that run all the time at a level the update sets;
// the four others are events, started when the thing really happens.
export const RECORDED = {
  cockpit: { file: 'cockpit.mp3', loop: true, lufs: -20.9, mix: 0.55 },
  wind: { file: 'approach-wind.mp3', loop: true, lufs: -18.6, mix: 2.2 },
  rain: { file: 'windscreen-rain.mp3', loop: true, lufs: -18.1, mix: 1.6 },
  joints: { file: 'runway-joints.mp3', loop: true, lufs: -21.4, mix: 0.45 },
  touchdown: { file: 'touchdown.mp3', loop: false, lufs: -20.2, mix: 1.4 },
  reverse: { file: 'reverse-thrust.mp3', loop: false, lufs: -19.4, mix: 1.8 },
  gear: { file: 'gear-down.mp3', loop: false, lufs: -28.1, mix: 0.9 },
  flaps: { file: 'flaps.mp3', loop: false, lufs: -26.0, mix: 0.7 },
};

// The radio altimeter's voice: one file with every word in its own slot (see
// callouts.js for which word when, scripts/build-callouts.mjs for the file).
// It is not in RECORDED because it is not mixed like the rest: it does not go
// through the engines' bus, so the radio's duck does not push it under a
// controller who is talking at fifty feet — a height read late or not heard
// is worse than none. Every word peaks at -3 dB in the file; this is where
// that sits against engines the limiter holds at about -10.
const CALLOUT_FILE = 'callouts.mp3';
const CALLOUT_LEVEL = 0.5;

// The loudness every file is brought to before its `mix` applies.
const REFERENCE_LUFS = -21;

/** The gain that brings a file to the reference loudness. */
export const normalise = (lufs) => 10 ** ((REFERENCE_LUFS - lufs) / 20);

/**
 * Which of the recordings belong in this aeroplane.
 *
 * All four in the fleet today are jets with retractable gear, so the
 * differences are the ones that exist: the PC-24 has no thrust reverser and
 * the Concorde no flaps, and a sound for a thing the aeroplane does not have
 * is never loaded, let alone played. `propeller` and `fixedGear` are not set
 * on any type yet; they are here so that the first piston single to join the
 * fleet does not get an airliner's cockpit hum, reversers, hydraulic gear and
 * flap motors by default.
 */
export function kitFor(type = {}) {
  const airliner = type.propeller !== true;
  return {
    cockpit: airliner,
    wind: true,
    rain: true,
    joints: true,
    touchdown: true,
    reverse: airliner && (type.reverserEngines ?? []).length > 0,
    gear: airliner && type.fixedGear !== true,
    flaps: airliner && (type.flapDeg?.length ?? 2) > 1,
    // A radio altimeter that talks is an airliner's and a business jet's.
    callouts: airliner,
  };
}

/**
 * A loop with no gap and no click at the seam, from a decoded mp3.
 *
 * An mp3 does not start and end where its audio does: the encoder puts about
 * a thousand samples of priming in front and pads the last frame out, and
 * whether the decoder takes them off again depends on the browser. Chrome
 * reads the gapless header; whether every Safari does is not something to
 * bet a loop on. So both ends are trimmed here of anything that is near
 * silence — a bed of cockpit noise has none of its own — and the last
 * `fade` seconds are then crossfaded into the first, equal-power, so that
 * the sample before the wrap and the sample after it are neighbours in the
 * original. The result is `fade` shorter than the file and loops on its
 * own, with `loop = true` and nothing else, in every browser.
 *
 * Pure: arrays in, arrays out, so it can be tested without a browser.
 */
export function seamlessLoop(channels, sampleRate, fade = 0.25) {
  const n = channels[0].length;
  const limit = Math.round(sampleRate * 0.1);
  const loud = (i) => channels.some((c) => Math.abs(c[i]) > 1e-3);
  let start = 0;
  while (start < Math.min(limit, n - 1) && !loud(start)) start += 1;
  let end = n;
  while (end > Math.max(n - limit, start + 1) && !loud(end - 1)) end -= 1;
  const length = end - start;
  const x = Math.min(Math.round(sampleRate * fade), Math.floor(length / 3));
  const out = length - x;
  return channels.map((c) => {
    const src = c.subarray(start, end);
    const dst = new Float32Array(out);
    dst.set(src.subarray(0, out));
    for (let i = 0; i < x; i += 1) {
      const t = (i + 0.5) / x;
      dst[i] = src[i] * Math.sin((t * Math.PI) / 2) + src[out + i] * Math.cos((t * Math.PI) / 2);
    }
    return dst;
  });
}

/** Old Safari only has the callback form; new everything has the promise. */
const decode = (ctx, data) =>
  new Promise((resolve, reject) => {
    const promise = ctx.decodeAudioData(data, resolve, reject);
    promise?.then?.(resolve, reject);
  });

const VOLUME_KEY = 'fly.volume';
/** Where the slider stands until somebody moves it. It used to be all the way up. */
export const DEFAULT_VOLUME = 0.55;
/** A slider that halves the sound at half way: the ear hears ratios. */
export const loudness = (v) => v * v;
/** Voices go down more slowly than engines, so that a quiet cockpit is one you can hear the radio in. */
export const voiceLoudness = (v) => (v > 0 ? Math.min(1, 0.15 + 1.05 * v) : 0);
function storedVolume() {
  try {
    const kept = localStorage.getItem(VOLUME_KEY);
    const v = kept === null ? NaN : Number(kept);
    return v >= 0 && v <= 1 ? v : DEFAULT_VOLUME;
  } catch { return DEFAULT_VOLUME; }
}

/**
 * @param {object} [options]
 * @param {object} [options.voice]  the engine's numbers, from fleet.js
 * @param {object} [options.kit]    which recordings belong in this aeroplane,
 *   from kitFor(type); all of them when it is not given
 * @param {string} [options.base]   where the files are, under the site's base
 */
export function createSound({ onNotice, voice, kit, base = 'sounds/' } = {}) {
  const V = { ...DEFAULT_VOICE, ...(voice ?? {}) };
  const KIT = kit ?? kitFor();
  let ctx = null;
  let parts = null;
  let on = false;
  let ducked = false;
  let volume = storedVolume();
  // Whether the wheels were down last frame, so that the moment they arrive
  // can be heard.
  let wasDown = true;
  // One slot per recording this aeroplane has: its state ('loading',
  // 'ready', 'failed'), its decoded buffer, the gain it plays through, and
  // for the events the one that is sounding now.
  const samples = {};
  // What update() last asked of each voice, recorded and synthesised, so a
  // test can read the decisions without having to hear them.
  const levels = {};
  // The previous frame's gear and flap positions, to tell motion from a
  // teleport, and whether the gear and the reversers are mid-event.
  let last = null;
  let gearRunning = false;
  let reverseOn = false;
  let flapsMovedAt = -Infinity;
  // The radio altimeter's voice: its state, its buffer, and the word in the air.
  const calls = { state: 'none', buffer: null, shot: null, error: null, last: null };

  function build() {
    ctx = new (window.AudioContext ?? window.webkitAudioContext)();
    const master = ctx.createGain();
    master.gain.value = 0.0;
    // Everything got louder, so a limiter sits between it and the speaker.
    const guard = ctx.createDynamicsCompressor();
    guard.threshold.value = -10;
    guard.knee.value = 6;
    guard.ratio.value = 8;
    guard.attack.value = 0.005;
    guard.release.value = 0.2;
    // The engines step back while somebody is talking on the radio, as a
    // headset's intercom does. The horn goes with them; it is still heard.
    const duck = ctx.createGain();
    duck.gain.value = ducked ? DUCK : 1;
    // The pilot's own volume, last of all, so that the mix above stays the mix.
    const loud = ctx.createGain();
    loud.gain.value = loudness(volume);
    loud.connect(ctx.destination);
    const callLoud = ctx.createGain();
    callLoud.gain.value = voiceLoudness(volume);
    callLoud.connect(ctx.destination);
    master.connect(guard).connect(duck).connect(loud);

    const buffer = noiseBuffer(ctx);

    // Core: three sawtooths an octave apart through a low-pass, which is what
    // makes it a turbine rather than a buzzer.
    const coreGain = ctx.createGain();
    coreGain.gain.value = 0;
    const coreFilter = ctx.createBiquadFilter();
    coreFilter.type = 'lowpass';
    coreFilter.frequency.value = V.coreLow;
    coreFilter.Q.value = 0.8;
    coreFilter.connect(coreGain).connect(master);
    const oscillators = [1, 2, 3.02].map((ratio) => {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = V.core * ratio;
      const gain = ctx.createGain();
      gain.gain.value = [0.6, 0.3, 0.14][[1, 2, 3.02].indexOf(ratio)];
      osc.connect(gain).connect(coreFilter);
      osc.start();
      return { osc, ratio };
    });

    // Turbine whine: narrow band noise that climbs with the throttle.
    const whineGain = ctx.createGain();
    whineGain.gain.value = 0;
    const whine = ctx.createBiquadFilter();
    whine.type = 'bandpass';
    whine.frequency.value = V.whine[0] + V.whine[1] * 0.1;
    whine.Q.value = V.whineQ;
    noiseSource(ctx, buffer).connect(whine).connect(whineGain).connect(master);

    // Airflow over the airframe: broad noise, brighter the faster you go.
    const airGain = ctx.createGain();
    airGain.gain.value = 0;
    const air = ctx.createBiquadFilter();
    air.type = 'bandpass';
    air.frequency.value = V.air[0];
    air.Q.value = 0.6;
    noiseSource(ctx, buffer).connect(air).connect(airGain).connect(master);

    // Wheels: low rumble, only while something is touching the ground.
    const rollGain = ctx.createGain();
    rollGain.gain.value = 0;
    const roll = ctx.createBiquadFilter();
    roll.type = 'lowpass';
    roll.frequency.value = V.roll;
    noiseSource(ctx, buffer).connect(roll).connect(rollGain).connect(master);

    // And the rattle on top of it.
    //
    // A runway is not smooth and a wheel is not a loudspeaker: what you hear
    // at a hundred knots is a hard, irregular clatter through the legs, and
    // filtered noise at a steady level is a hiss. So the band is modulated
    // by *another* noise source, lowpassed to about nine hertz and wired
    // into this gain as an audio-rate input — the same trick the four-engine
    // beat uses. That is what makes it uneven rather than loud.
    const rattleGain = ctx.createGain();
    rattleGain.gain.value = 0;
    const rattle = ctx.createBiquadFilter();
    rattle.type = 'bandpass';
    rattle.frequency.value = V.rattle[0];
    rattle.Q.value = 0.8;
    noiseSource(ctx, buffer).connect(rattle).connect(rattleGain).connect(master);
    const shakeDepth = ctx.createGain();
    shakeDepth.gain.value = 0;
    const shake = ctx.createBiquadFilter();
    shake.type = 'lowpass';
    shake.frequency.value = 9;
    noiseSource(ctx, buffer).connect(shake).connect(shakeDepth).connect(rattleGain.gain);

    // Stall warning: the one sound that is meant to be unpleasant.
    const hornGain = ctx.createGain();
    hornGain.gain.value = 0;
    const horn = ctx.createOscillator();
    horn.type = 'square';
    horn.frequency.value = 760;
    horn.connect(hornGain).connect(master);
    horn.start();

    // The throb of engines that are not quite in step. It is wired into the
    // core's gain as an audio-rate input, so it adds to whatever `update`
    // sets there rather than fighting it.
    if (V.beat > 0) {
      const beat = ctx.createOscillator();
      beat.type = 'sine';
      beat.frequency.value = V.beat;
      const depth = ctx.createGain();
      depth.gain.value = 0.11;
      beat.connect(depth).connect(coreGain.gain);
      beat.start();
    }

    // A gain per recording, at zero until its file is there. Into `master`
    // like everything else, so the limiter and the radio's duck apply to
    // them exactly as they do to the engines.
    const recorded = {};
    for (const name of Object.keys(RECORDED)) {
      if (!KIT[name]) continue;
      const gain = ctx.createGain();
      // An event plays at its own gain under this one, so this one is only
      // its level against the rest; a bed's level is set every frame.
      gain.gain.value = RECORDED[name].loop ? 0 : normalise(RECORDED[name].lufs) * RECORDED[name].mix;
      gain.connect(master);
      recorded[name] = gain;
    }

    // The callouts, past the limiter and the duck: see CALLOUT_LEVEL.
    const callGain = ctx.createGain();
    callGain.gain.value = CALLOUT_LEVEL;
    callGain.connect(callLoud);

    parts = {
      callGain, callLoud, loud,
      duck, master, coreGain, coreFilter, oscillators, whine, whineGain, air, airGain,
      roll, rollGain, rattle, rattleGain, shakeDepth, hornGain, recorded,
    };
  }

  /**
   * Fetch and decode each recording once. Until a file is ready its
   * synthesised counterpart plays, and a file that fails stays that way.
   */
  function load(names) {
    for (const name of names) {
      if (!KIT[name] || samples[name]) continue;
      const spec = RECORDED[name];
      const slot = { state: 'loading', gain: parts.recorded[name], buffer: null, shot: null };
      samples[name] = slot;
      fetch(asset(`${base}${spec.file}`))
        .then((response) => {
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          return response.arrayBuffer();
        })
        .then((data) => decode(ctx, data))
        .then((decoded) => {
          if (spec.loop) {
            const channels = [];
            for (let c = 0; c < decoded.numberOfChannels; c += 1) channels.push(decoded.getChannelData(c));
            const made = seamlessLoop(channels, decoded.sampleRate);
            const buffer = ctx.createBuffer(made.length, made[0].length, decoded.sampleRate);
            made.forEach((data, c) => buffer.getChannelData(c).set(data));
            slot.buffer = buffer;
            const source = ctx.createBufferSource();
            source.buffer = buffer;
            source.loop = true;
            source.connect(slot.gain);
            source.start();
            slot.source = source;
          } else {
            slot.buffer = decoded;
          }
          slot.state = 'ready';
        })
        .catch((error) => {
          slot.state = 'failed';
          slot.error = String(error?.message ?? error);
          console.warn(`sound: ${spec.file} did not load (${slot.error}); the synthesised sound stays`);
        });
    }
  }

  /** The callouts' one file, on the same tap and with the same patience. */
  function loadCalls() {
    if (!KIT.callouts || calls.state !== 'none') return;
    calls.state = 'loading';
    fetch(asset(`${base}${CALLOUT_FILE}`))
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.arrayBuffer();
      })
      .then((data) => decode(ctx, data))
      .then((decoded) => {
        calls.buffer = decoded;
        calls.state = 'ready';
      })
      .catch((error) => {
        calls.state = 'failed';
        calls.error = String(error?.message ?? error);
        console.warn(`sound: ${CALLOUT_FILE} did not load (${calls.error}); no height callouts`);
      });
  }

  const ready = (name) => samples[name]?.state === 'ready';

  /** Start an event from the top, at `level`; a previous one is let go. */
  function fire(name, level) {
    const slot = samples[name];
    if (slot?.state !== 'ready') return false;
    release(name, 0.05);
    const source = ctx.createBufferSource();
    source.buffer = slot.buffer;
    const gain = ctx.createGain();
    gain.gain.value = level;
    source.connect(gain).connect(slot.gain);
    source.start();
    const shot = { source, gain };
    slot.shot = shot;
    source.onended = () => {
      if (slot.shot === shot) slot.shot = null;
    };
    return true;
  }

  /** Fade an event out over `time` seconds and stop it. */
  function release(name, time = 0.3) {
    const slot = samples[name];
    if (!slot?.shot) return;
    const { source, gain } = slot.shot;
    const now = ctx.currentTime;
    gain.gain.setTargetAtTime(0, now, time / 4);
    source.stop(now + time);
    slot.shot = null;
  }

  const ramp = (param, value, time = 0.08) =>
    param.setTargetAtTime(value, ctx.currentTime, time);

  /**
   * A short rising note when the sound is switched on. It is not decoration:
   * "I hear nothing" and "the engine mix is too quiet" look the same from
   * here, and a deliberate blip separates them in one tap.
   */
  function chirp() {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(440, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.18);
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.35, ctx.currentTime + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.35);
    osc.connect(gain).connect(parts.loud);
    osc.start();
    osc.stop(ctx.currentTime + 0.4);
  }

  return {
    get enabled() {
      return on;
    },

    /** 0 to 1, as the slider has it; kept for the next flight. */
    get volume() { return volume; },
    set volume(to) {
      volume = Math.min(1, Math.max(0, Number(to) || 0));
      try { localStorage.setItem(VOLUME_KEY, String(volume)); } catch { /* private window */ }
      if (!parts) return;
      ramp(parts.loud.gain, loudness(volume), 0.03);
      ramp(parts.callLoud.gain, voiceLoudness(volume), 0.03);
    },

    /**
     * What the browser thinks of our audio, in its own words: "suspended"
     * means it is refusing to play, "running" means the sound is leaving the
     * graph and anything still silent is the device's own doing.
     */
    get state() {
      return ctx ? ctx.state : 'none';
    },

    get ducked() { return ducked; },

    /** Each recording's state: 'loading', 'ready' or 'failed'. */
    get samples() {
      return Object.fromEntries(
        Object.entries(samples).map(([name, slot]) => [name, slot.error ? `${slot.state}: ${slot.error}` : slot.state]),
      );
    },

    /** Which recordings this aeroplane has at all. */
    get kit() {
      return { ...KIT };
    },

    /**
     * What the last update asked of every voice, 0 to about 1, and which
     * events are sounding. For scripts/lib/sound-check.mjs and the console.
     */
    get levels() {
      const playing = Object.keys(samples).filter((name) => samples[name].shot);
      return { ...levels, playing };
    },

    /** The length of a loaded recording as it plays, in seconds, or null. */
    duration(name) {
      return samples[name]?.buffer?.duration ?? null;
    },

    /** The callouts' file: 'none', 'loading', 'ready' or 'failed: why'. */
    get callouts() {
      return { state: calls.error ? `${calls.state}: ${calls.error}` : calls.state, last: calls.last, playing: Boolean(calls.shot) };
    },

    /**
     * Say one word of the radio altimeter's (a key of WORDS in callouts.js),
     * now. The word before it is cut short if it is still going, because at
     * seven hundred feet a minute "forty" is due before a slow "fifty" ends
     * and the height that matters is the newer one.
     *
     * @returns {boolean} whether it is sounding
     */
    say(word) {
      const offset = slotOf(word);
      if (!on || !parts || calls.state !== 'ready' || offset === null) return false;
      const now = ctx.currentTime;
      if (calls.shot) {
        calls.shot.gain.gain.setTargetAtTime(0, now, 0.012);
        calls.shot.source.stop(now + 0.06);
      }
      const source = ctx.createBufferSource();
      source.buffer = calls.buffer;
      const gain = ctx.createGain();
      source.connect(gain).connect(parts.callGain);
      // The slot and no further, or the next word would follow this one.
      source.start(now, offset, SLOT - 0.05);
      const shot = { source, gain };
      calls.shot = shot;
      calls.last = word;
      source.onended = () => {
        if (calls.shot === shot) calls.shot = null;
      };
      return true;
    },

    /** Engines down while the radio talks, and back up slowly after. */
    duck(yes) {
      ducked = yes;
      if (parts) ramp(parts.duck.gain, yes ? DUCK : 1, yes ? 0.08 : 0.45);
    },

    /** Must be called from a real tap, or the browser will refuse. */
    async toggle() {
      if (on) {
        on = false;
        if (parts) ramp(parts.master.gain, 0, 0.1);
        await ctx?.suspend();
        onNotice?.('Sound off');
        return false;
      }
      if (!ctx) build();
      // Fetched here, on the tap, and never before it.
      load(Object.keys(RECORDED).filter((name) => name !== 'rain'));
      loadCalls();
      await ctx.resume();
      on = true;
      ramp(parts.master.gain, 1.0, 0.25);
      chirp();
      // Three things can still leave you in silence after this point, and the
      // only honest thing to do is name them. A context that will not run is
      // the browser refusing; an iPhone with its ringer switch flicked across
      // mutes Web Audio entirely and tells nobody; and the chirp is there so
      // that "I hear the beep but not the engine" is a different report from
      // "I hear nothing at all".
      if (ctx.state !== 'running') {
        onNotice?.('The browser is still blocking sound — tap once more');
      } else if (isApple()) {
        onNotice?.('Sound on — silent? check the ringer switch');
      } else {
        onNotice?.('Sound on');
      }
      return true;
    },

    /**
     * An analyser on the master bus, so a test can prove sound comes out —
     * or, with `{ out: true }`, after the limiter and the radio's duck, which
     * is what reaches the speaker; or, with `{ voice }`, on one voice alone:
     * a recording by name, 'callouts' for the radio altimeter's words, or
     * 'engine', 'air' or 'wheels' for the synthesised ones.
     */
    probe({ out = false, voice = null } = {}) {
      if (!ctx || !parts) return null;
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      const taps = {
        engine: [parts.coreGain, parts.whineGain],
        air: [parts.airGain],
        wheels: [parts.rollGain, parts.rattleGain],
        callouts: [parts.callGain],
      };
      const from = voice
        ? taps[voice] ?? [parts.recorded[voice]].filter(Boolean)
        : [out ? parts.duck : parts.master];
      if (!from.length) return null;
      for (const node of from) node.connect(analyser);
      const data = new Float32Array(analyser.fftSize);
      return {
        level() {
          analyser.getFloatTimeDomainData(data);
          let sum = 0;
          for (const sample of data) sum += sample * sample;
          return Math.sqrt(sum / data.length);
        },
        peak() {
          analyser.getFloatTimeDomainData(data);
          let top = 0;
          for (const sample of data) top = Math.max(top, Math.abs(sample));
          return top;
        },
      };
    },

    /**
     * Called every frame; everything follows the aeroplane's own state.
     *
     * @param {object} aircraft  the flight model's state
     * @param {object} [air]     what is falling out of the sky: `rainMmH` and
     *   `frozen`, from the same observation the windscreen is wetted by
     */
    update(aircraft, air = {}) {
      if (!on || !parts) return;
      const throttle = aircraft.throttle ?? 0;
      const kias = aircraft.kias ?? 0;
      const altFt = (aircraft.alt ?? 0) / 0.3048;
      const now = ctx.currentTime;
      // Set a recorded bed to `level` of its full mix, and remember it.
      const bed = (name, level, time) => {
        levels[name] = level;
        const gain = parts.recorded[name];
        if (gain) ramp(gain.gain, level * normalise(RECORDED[name].lufs) * RECORDED[name].mix, time);
      };

      // Spool speed follows the lever but lags it, the way a turbine does.
      const spool = 0.22 + throttle * 0.78;
      for (const { osc, ratio } of parts.oscillators) {
        ramp(osc.frequency, V.core * ratio * (0.8 + spool * 1.5), 0.25);
      }
      ramp(parts.coreGain.gain, V.coreGain[0] + spool * V.coreGain[1], 0.2);
      ramp(parts.coreFilter.frequency, V.coreLow * 0.75 + spool * V.coreLow * 1.63, 0.2);

      ramp(parts.whine.frequency, V.whine[0] + spool * V.whine[1], 0.25);
      ramp(parts.whineGain.gain, V.whineGain[0] + spool * V.whineGain[1], 0.2);

      // The cockpit itself: fans, avionics, the air conditioning. Always,
      // whenever the sound is on.
      bed('cockpit', 1, 0.5);

      // Airflow: roughly the square of the speed, thinner in thin air. The
      // indicated airspeed already carries the density — it is what the
      // dynamic pressure reads as — and `thin` is the quieter sound of a
      // thinner medium on top of that: the density ratio JSBSim computes from
      // the real temperature and pressure when there is one, and the
      // altitude's rule of thumb when there is not.
      const q = (kias / 250) ** 2;
      const thin = Math.max(0.35, Number.isFinite(aircraft.sigma) ? aircraft.sigma : 1 - altFt / 45000);
      const wind = Math.min(1, q) * thin;
      if (ready('wind')) {
        // The recording replaces the noise band; it does not join it.
        bed('wind', wind, 0.15);
        ramp(samples.wind.source.playbackRate, 0.85 + Math.min(1, kias / 300) * 0.3, 0.3);
        levels.air = 0;
        ramp(parts.airGain.gain, 0, 0.15);
      } else {
        bed('wind', 0, 0.15);
        levels.air = Math.min(V.airGain, q * V.airGain) * thin;
        ramp(parts.airGain.gain, levels.air, 0.15);
      }
      ramp(parts.air.frequency, V.air[0] + Math.min(1, kias / 300) * V.air[1], 0.15);

      // The wheels. Speed over the ground and not indicated airspeed: with
      // twenty knots on the nose a stationary aeroplane indicates twenty and
      // its wheels are not turning at all.
      const vg = ((aircraft.groundSpeed ?? aircraft.speed ?? 0) / 0.514444);
      const rolling = aircraft.onGround ? Math.min(1.3, vg / 70) : 0;
      // The clatter starts where a taxi stops being a taxi and climbs all
      // the way to touchdown speed.
      const hard = aircraft.onGround ? Math.min(1, Math.max(0, (vg - 25) / 95)) : 0;
      const joints = ready('joints');
      if (joints) {
        // The recorded joints are both the rumble and the clatter, so both
        // synthesised bands step aside. Faster over the ground is more
        // joints a second, which is the playback rate, within the range
        // where it still sounds like the same runway.
        bed('joints', aircraft.onGround && vg > 2 ? Math.min(1.2, vg / 90) : 0, 0.1);
        ramp(samples.joints.source.playbackRate, 0.7 + Math.min(1, vg / 140) * 0.45, 0.2);
      } else {
        bed('joints', 0, 0.1);
      }
      levels.roll = joints ? 0 : rolling * 0.32;
      levels.rattle = joints ? 0 : hard * 0.15;
      ramp(parts.rollGain.gain, levels.roll, 0.08);
      // And it gets brighter as it gets faster, instead of being the same
      // rumble at taxi speed and at touchdown.
      ramp(parts.roll.frequency, V.roll * (0.55 + Math.min(1.7, vg / 75)), 0.1);
      ramp(parts.rattleGain.gain, levels.rattle, 0.12);
      ramp(parts.shakeDepth.gain, joints ? 0 : hard * 0.14, 0.12);
      ramp(parts.rattle.frequency, V.rattle[0] + hard * V.rattle[1], 0.12);

      // Rain on the windscreen: only when it is raining — snow is soft and
      // is not this sound — and only when the aeroplane is moving through
      // it. Parked, the drops are falling on a roof you cannot hear from
      // the cockpit over the fans. Harder with the speed, as it would be.
      const mmH = air.frozen ? 0 : Math.max(0, Number(air.rainMmH) || 0);
      // Fetch even on the stand, so it can be ready for taxi. Keep the gain
      // at zero until the loop starts, then fade in even if already airborne.
      if (mmH > 0 && KIT.rain && !samples.rain) load(['rain']);
      if (samples.rain?.state === 'ready') {
        const moving = !aircraft.onGround || vg > 3;
        bed('rain', moving ? Math.min(1, Math.sqrt(mmH / 8)) * (0.55 + 0.45 * Math.min(1, kias / 160)) : 0, 1.2);
      } else {
        levels.rain = 0;
      }

      // Touchdown: one bang, as loud as the arrival was firm. The recording
      // if there is one; otherwise the synthesised wheels are kicked and
      // left to decay through the ramps above rather than scheduled — which
      // is what a wheel spinning up actually sounds like.
      if (aircraft.onGround && !wasDown) {
        const firm = Math.min(1, Math.abs(aircraft.vs ?? 0) / 2.2);
        if (firm > 0.08) {
          levels.touchdown = firm;
          if (!fire('touchdown', firm ** 0.7)) {
            parts.rollGain.gain.cancelScheduledValues(now);
            parts.rollGain.gain.setValueAtTime(levels.roll + firm * 0.5, now);
            parts.rattleGain.gain.cancelScheduledValues(now);
            parts.rattleGain.gain.setValueAtTime(levels.rattle + firm * 0.22, now);
          }
        }
      }
      wasDown = aircraft.onGround;

      // The reversers: from the moment the buckets start to move, as loud
      // as they are out and as the engines are pushing through them, and
      // gone when they stow. Only in an aeroplane that has them; KIT knows.
      const reverse = KIT.reverse ? aircraft.reverse ?? 0 : 0;
      if (reverse > 0.05 && !reverseOn) {
        reverseOn = true;
        fire('reverse', 0);
      }
      if (reverseOn) {
        levels.reverse = reverse * (0.45 + 0.55 * throttle);
        if (samples.reverse?.shot) ramp(samples.reverse.shot.gain.gain, levels.reverse, 0.15);
        if (reverse < 0.02) {
          reverseOn = false;
          levels.reverse = 0;
          release('reverse', 0.8);
        }
      }

      // Gear and flaps, when they really move. JSBSim moves both on a timer
      // and reports where they are, so it is the position that is read and
      // not the lever: a gear lever pulled with weight on the wheels does
      // nothing, and makes no sound. A position that jumps in one frame is a
      // teleport putting the aeroplane somewhere with its gear already down,
      // not a gear coming down. The point-mass model has no travel at all,
      // so there it is the lever after all.
      const gearPos = Number.isFinite(aircraft.gearPos) ? aircraft.gearPos : null;
      const flapPos = Number.isFinite(aircraft.flapDeg) ? aircraft.flapDeg : null;
      if (last) {
        if (gearPos !== null && last.gearPos !== null) {
          const step = gearPos - last.gearPos;
          if (Math.abs(step) < 0.3) {
            // The recording is of the gear coming down, so it is played for
            // that; a retraction starting mid-way stops it.
            if (step > 1e-4 && !gearRunning) {
              gearRunning = true;
              fire('gear', 1);
            }
            if (step < -1e-4 && gearRunning) {
              gearRunning = false;
              release('gear', 0.6);
            }
          }
          if (gearPos >= 1 || gearPos <= 0) gearRunning = false;
        } else if (gearPos === null && aircraft.gear && !last.gear) {
          fire('gear', 1);
        }
        if (flapPos !== null && last.flapPos !== null) {
          const step = Math.abs(flapPos - last.flapPos);
          if (step > 1e-3 && step < 8) flapsMovedAt = now;
          // A flap motor runs as long as the flaps travel, in both
          // directions: started when they start, begun again if they are
          // still going when the recording runs out, and let go when they
          // stop. Six-tenths of a second of stillness is "stopped", so that a
          // slow frame does not cut it.
          const travelling = now - flapsMovedAt < 0.6;
          if (travelling && !samples.flaps?.shot) fire('flaps', 1);
          if (!travelling && samples.flaps?.shot) release('flaps', 0.4);
        } else if (flapPos === null && aircraft.flaps !== last.flaps) {
          fire('flaps', 1);
        }
      }
      last = { gearPos, flapPos, gear: aircraft.gear, flaps: aircraft.flaps };

      ramp(parts.hornGain.gain, aircraft.stall ? 0.10 : 0, 0.05);
    },
  };
}
