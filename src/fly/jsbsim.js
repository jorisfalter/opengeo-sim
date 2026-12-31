// The real flight model: JSBSim, the same engine FlightGear flies on, compiled
// to WebAssembly and stepped from the browser.
//
// It replaces the point-mass model in flight.js and keeps its interface, so the
// view code does not care which one it is flying. What changes is that the
// aerodynamics are now solved rather than approximated: thrust lapses with
// altitude, a climb bleeds speed, the wing stalls because it runs out of lift,
// and the gear and brakes bring the aeroplane to a stop by themselves.
//
// The aircraft and engine definitions in public/fdm are our own work, written
// against published PC-24 figures and checked by scripts/test-fdm.mjs. JSBSim
// itself is LGPL 2.1 and is loaded as an unmodified library; see ATTRIBUTION.md.
import { createPace } from './pace.js';
import { asset, fetchData, retryDelayMs } from '../base.js';
import { FLEET, floorFor } from './fleet.js';

import { JSBSimSdk } from '@0x62/jsbsim-wasm';

const DT = 1 / 120; // JSBSim runs at a fixed rate; frames are split into steps.
// A JSBSim step costs about 23 microseconds, so 160 of them is under four
// milliseconds of a frame — affordable, and enough to deliver sixteen times
// real time even on a machine managing only twelve frames a second. Beyond
// that the physics would eat the frame it is meant to fit inside.
const MAX_STEPS = 160;
const FT = 0.3048;
const KT = 0.514444;
const LB = 0.45359237; // kilograms in a pound, for the fuel
// How many tanks to look for. JSBSim answers 0 for a tank that is not there,
// so this is a ceiling rather than a count: the A380 has four, the PC-24 two.
const TANKS = 12;
const DEG = Math.PI / 180;
const G = 9.80665; // metres a second squared
const KT_FPS = 1 / 1.68781; // knots per foot-a-second
// The ground spoilers: with the lever below this, over this speed on the
// ground, and shut again below that one or this far off it. See dumpLift.
const SPOILER_LEVER = 0.05;
const SPOILER_KT = 72;
const SPOILER_STOW_KT = 30;
const SPOILER_SKIP_M = 3;
// How far round the reverser turns the jet. See `throttle()` for why it is
// 120° and not 180°.
const REVERSE_RAD = (120 * Math.PI) / 180;

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// The five requests a flight cannot do without, each asked for again when it
// does not come.
//
// Measured by spoiling exactly one of them, once, in a real browser
// (scripts/test-fdm-load.mjs). An aircraft or engine file answered with a 502
// — a server in the second a new build is copied onto it, a proxy having a
// bad moment — ended on "Could not load the flight: JSBSim refused the
// aircraft model" until the page was reloaded: the answer's status was never
// looked at, so the error page itself was written into JSBSim as the
// aeroplane. A connection that dropped was survived once, by the second ask
// in createFdm, and not twice.
//
// The files now go through `fetchData`, which reads the status, asks again
// after 0.4, 1.2 and 3.6 s for a dropped connection or a "not now", and takes
// a 404 as the answer it is. The engine is asked for the same number of times.
// A file that stays away is named in the error, because "HTTP 404" on the
// loading line tells nobody which of five.
async function loadSdk({ tries = 4 } = {}) {
  for (let attempt = 1; ; attempt += 1) {
    // A browser may remember that a module failed to load and hand the same
    // failure back without asking the server; a different address is a
    // different module. Only the loader needs it: the WebAssembly is a plain
    // fetch, and it is found through `wasmUrl`, not relative to the loader.
    const again = attempt > 1 ? `?try=${attempt}` : '';
    try {
      return await JSBSimSdk.create({
        moduleUrl: asset(`fdm/wasm/jsbsim_wasm.mjs${again}`),
        wasmUrl: asset('fdm/wasm/jsbsim_wasm.wasm'),
        log: { console: false },
      });
    } catch (error) {
      if (attempt >= tries) throw error;
      await pause(retryDelayMs(attempt));
    }
  }
}
const fetchText = (path) =>
  fetchData(asset(`fdm/${path}`), { as: 'text' }).catch((error) => {
    throw new Error(`${path}: ${error.message}`);
  });

// One engine, asked for before anybody needs it.
//
// createFdm is reached at the end of a long start-up: the scene, sixteen
// surveyed fields measured against the terrain, the airfield looked up. Only
// then did the engine's loader go out, then its half megabyte of WebAssembly,
// then the aeroplane — three requests each waiting for the one before, at the
// moment the visitor is looking at "Loading JSBSim…". None of them depends on
// anything start-up works out, so `warmFdm` lets the page ask for them when
// it opens, and they arrive while the rest is busy. Measured on a link of
// 8 Mbit/s with 80 ms of latency, the chain took two seconds on its own and
// four at 3 Mbit/s; from the menu, a click on Chambéry was followed by the
// aeroplane after 2.7 s at 3 Mbit/s and is now followed by it after 0.5 s.
let warm = null;

/**
 * Starts downloading and compiling JSBSim, and the files of `type` when the
 * page already knows which aeroplane it will be. Safe to call more than once
 * and safe to never follow up; a failure here is kept quiet and tried again
 * by createFdm, which is the one that has somebody to tell.
 */
export function warmFdm(type = null) {
  warm ??= { sdk: loadSdk(), files: new Map() };
  warm.sdk.catch(() => {});
  for (const path of type?.files ?? []) {
    if (warm.files.has(path)) continue;
    const text = fetchText(path);
    text.catch(() => {});
    warm.files.set(path, text);
  }
}

/**
 * Loads JSBSim and the aeroplane. Resolves once the model is in place.
 *
 * Which aeroplane comes from src/fly/fleet.js, and so does every number this
 * file used to carry as a literal. Nothing here knows what a PC-24 is.
 */
export async function createFdm(start, { onStatus, type = FLEET.pc24 } = {}) {
  onStatus?.('Loading JSBSim…');
  // The warmed engine is used once: every flight model owns its instance.
  const early = warm;
  warm = null;
  // The aeroplane's files do not need the engine to be fetched, only to be
  // written into it, so they travel alongside it rather than after it.
  const texts = type.files.map(
    (path) => early?.files.get(path)?.catch(() => fetchText(path)) ?? fetchText(path),
  );
  for (const text of texts) text.catch(() => {});
  const sdk = await (early ? early.sdk.catch(() => loadSdk()) : loadSdk());

  onStatus?.(`Loading the ${type.name}…`);
  const sources = await Promise.all(texts);
  type.files.forEach((path, i) => sdk.writeDataFile(path, sources[i]));
  sdk.configurePaths({
    rootDir: '/runtime',
    aircraftPath: 'aircraft',
    enginePath: 'engine',
    systemsPath: 'systems',
  });
  if (!sdk.loadModel(type.model)) throw new Error('JSBSim refused the aircraft model');
  sdk.setDt(DT);
  return wrapFdm(sdk, type, start);
}

/**
 * The flight model around a JSBSim that already has its aeroplane loaded.
 *
 * Apart from `createFdm` only so that Node can make one: the loading above
 * fetches through the page, and scripts/test-autopilot.mjs reads the same
 * files from disk and then flies exactly this, autopilot and inner loop
 * included, without a browser.
 */
export function wrapFdm(sdk, type, start) {
  const fdm = new Fdm(sdk, type);
  fdm.reset(start);
  return fdm;
}

// What the assisted law does with the wings when the stick is let go: hold,
// up to the bank an airliner's own law holds; level from the last few degrees.
const BANK_HOLD = 33 * DEG;
const BANK_LEVEL = 3 * DEG;
// How far past the wings the command may still be when the key comes up, times
// the type's roll rate: 6° for the PC-24, and 19° for the A380, whose wings
// have barely started to move by then.
const BANK_AHEAD = 270 * DEG;
// Full rudder in two thirds of a second, and out again in the same.
const FOOT_RATE = 1.5;
const YAW_DAMP = 3;

class Fdm {
  constructor(sdk, type) {
    this.sdk = sdk;
    this.type = type;
    // Commanded attitude. The keyboard moves these and an inner loop flies to
    // them, which is what makes a real flight model keyboard-flyable: you ask
    // for ten degrees of pitch, the aeroplane works out the elevator.
    this.cmdPitch = 0;
    this.cmdBank = 0;
    this.rolling = false;
    this.handBank = false;
    this.foot = 0;
    this.trim = 0;
    this.law = 'assist';
    this.overGuard = 0;
    this.axes = { pitch: 0, roll: 0, yaw: 0, trim: 0 };
    this.ground = 0;
    this.steer = 0;
    // The heading the assisted law keeps on the ground when nobody is
    // pressing a pedal; null in the air and while the pedals are being used.
    this.groundHeading = null;
    // Whether the pilot has the brakes on, and whether the heading hold is
    // using one of them: both so that the two cannot overwrite each other.
    this.brakesOn = false;
    this.diffBrake = false;
    // How far the reverser buckets are out, 0 to 1. Not a switch, because
    // they are not one: it takes a second or so for them to travel, they pass
    // through a position where the engine is pushing sideways and producing
    // nothing useful, and a stop that arrives the instant you ask for it is a
    // stop nobody believes. See `throttle()` for the angle this becomes.
    this.reverse = 0;
    // How much of the throttle the overspeed limit is letting through, and
    // how far over the limit it was last frame, which is what lets the limit
    // lead the speed rather than chase it. `capTrim` is where the limit has
    // learned the thrust that holds VMO sits; `thrustCap` is that plus this
    // instant's correction.
    this.thrustCap = 1;
    this.capTrim = 1;
    this.lastOver = 0;
    this.overTrend = 0;
    this.aircraft = { type: type.id };
    // How many notches the lever has below its last detent, and never zero:
    // the Concorde has no flaps at all, and `flap-cmd-norm` is a fraction of
    // the last detent — so a one-entry flapDeg divided by nothing, wrote NaN
    // into the flight model, and the button read "Flaps NaN".
    this.notches = Math.max(1, type.flapDeg.length - 1);
    // The fuel, read from the model rather than declared here. The tanks are
    // in the aircraft file with a capacity and a load, and neither number is
    // worth writing down twice: JSBSim will tell us what it loaded, and what
    // fraction of full that is, which between them give the capacity.
    this.tanks = [];
    this.fuelCapacityLb = 0;
    this.soft = false;
  }

  get(prop) {
    return this.sdk.getPropertyValue(prop);
  }

  set(prop, value) {
    this.sdk.setPropertyValue(prop, value);
  }

  /**
   * Grass or gravel under the wheels instead of tarmac: they roll heavier and
   * the brakes hold less. Usual figures for short dry grass. For the PC-24
   * that is 30 m more to the rotate speed and half as far again to stop.
   */
  setSoft(soft) {
    if (soft === this.soft) return;
    this.soft = soft;
    const units = [0, 1, 2].map((i) => (i ? `gear/unit[${i}]` : 'gear/unit'));
    const names = ['rolling_friction_coeff', 'dynamic_friction_coeff', 'static_friction_coeff'];
    this.tarmac ??= units.map((unit) => names.map((name) => this.get(`${unit}/${name}`)));
    units.forEach((unit, i) => names.forEach((name, j) => {
      const paved = this.tarmac[i][j];
      if (Number.isFinite(paved)) this.set(`${unit}/${name}`, soft ? paved * [2.5, 0.72, 0.6][j] : paved);
    }));
  }

  /**
   * The same lever to every engine, however many there are — and backwards
   * through the ones that can do that.
   *
   * A negative lever is reverse thrust, which in JSBSim is not a separate
   * command but the angle the thruster is pointing: the nozzle is turned
   * through `reverser-angle-rad` and the thrust comes out multiplied by its
   * cosine. Straight back would be 180°, and no reverser on any aeroplane
   * does that — a cowl or a bucket turns the efflux forward and outward, and
   * perhaps half of it ends up usefully opposing the direction of travel.
   * 120° gives cos = -0.5, which is that half, and it is the one number in
   * here worth arguing about.
   *
   * Only the engines in `reverserEngines` are turned. On the A380 that is the
   * inboard pair, so asking for full reverse on four engines gives you two
   * reversing and two at the same throttle pushing forward — which is the
   * real aeroplane, and is why its reverse is worth so much less than a
   * twin's.
   */
  throttle(value, dt = DT) {
    const engines = this.type.reverserEngines ?? [];
    const want = value < 0 && engines.length ? 1 : 0;
    // About a second and a quarter out, and the same back in.
    const travel = Math.min(1, Math.max(dt, 0) / 1.25);
    this.reverse += clamp(want - this.reverse, -travel, travel);
    // A lever below idle in an aeroplane with no reverser is idle, not its own
    // absolute value: nothing upstream should ever send one, and if something
    // does, the answer must not be full forward thrust.
    const lever = clamp(value < 0 ? (engines.length ? -value : 0) : value, 0, 1);
    for (let i = 0; i < this.type.engines; i += 1) {
      // An engine with no reverser is at idle while the lever is behind the
      // gate, not at the power the lever is asking for. Without this the two
      // outboard engines of an A380 spend the roll-out at 85% pushing the
      // aeroplane *down* the runway while the inboard pair pushes back, and
      // reverse thrust measurably lengthens the landing. It took a 788 m roll
      // becoming an 806 m one to notice.
      const reversing = want > 0 && !engines.includes(i);
      this.set(`fcs/throttle-cmd-norm[${i}]`, reversing ? 0 : lever);
    }
    if (this.reverse > 0 || want) {
      for (const i of engines) {
        this.set(this.engine(i, 'reverser-angle-rad'), this.reverse * REVERSE_RAD);
      }
    }
  }

  /** JSBSim writes the first engine without the `[0]`. */
  engine(i, leaf) {
    return i === 0 ? `propulsion/engine/${leaf}` : `propulsion/engine[${i}]/${leaf}`;
  }

  /** The property path for a tank, which JSBSim writes without the [0]. */
  tank(i, leaf) {
    return i === 0 ? `propulsion/tank/${leaf}` : `propulsion/tank[${i}]/${leaf}`;
  }

  /**
   * Reads the tanks the aircraft file loaded, once, and works out how big
   * they are. There is no capacity property to ask — `capacity-lbs` reads 0 —
   * but `pct-full` is the load as a percentage of it, so the two together
   * give the full tank: the PC-24 starts with 3,600 lb at 69.2%, which is the
   * 5,200 lb its file declares.
   */
  readTanks() {
    this.tanks = [];
    this.fuelCapacityLb = 0;
    for (let i = 0; i < TANKS; i += 1) {
      const contents = this.get(this.tank(i, 'contents-lbs'));
      const pct = this.get(this.tank(i, 'pct-full'));
      if (pct <= 0) continue;
      const capacity = (contents / pct) * 100;
      this.tanks.push({ index: i, load: contents, capacity });
      this.fuelCapacityLb += capacity;
    }
  }

  /**
   * Fills the tanks to `kg` altogether, each to the same share, and returns
   * what went in. It is a tanker's job: ask only of an aeroplane that stands.
   */
  loadFuel(kg) {
    if (!this.tanks.length) this.readTanks();
    const share = clamp(kg / LB / this.fuelCapacityLb, 0, 1);
    for (const tank of this.tanks) this.set(this.tank(tank.index, 'contents-lbs'), tank.capacity * share);
    this.sample();
    return share * this.fuelCapacityLb * LB;
  }

  /** Puts the aeroplane somewhere, on the ground or in the air, and trims it. */
  reset(start) {
    const sdk = this.sdk;
    this.ground = start.groundHeight ?? start.alt - this.type.parkedCg;
    this.set('ic/lat-geod-deg', start.lat);
    this.set('ic/long-gc-deg', start.lon);
    this.set('ic/terrain-elevation-ft', this.ground / FT);
    this.set('ic/psi-true-deg', start.heading);
    this.set('ic/vc-kts', start.speed ?? 0);
    this.set('ic/gamma-deg', 0);
    if (start.onGround) this.set('ic/h-agl-ft', this.type.parkedCg / FT);
    else this.set('ic/h-sl-ft', start.alt / FT);
    this.set('propulsion/set-running', -1);
    sdk.runIc();

    this.throttle(start.throttle ?? 0);
    this.set('gear/gear-cmd-norm', start.gear ? 1 : 0);
    // Clamped to the detents this aeroplane actually has. Every field in the
    // index hands out a take-off flap setting of 1, and the Concorde has no
    // flaps: it would have started with the lever in a position that does not
    // exist and the glass reading "flaps 1" on an aeroplane with none.
    const notch = Math.min(this.type.flapDeg.length - 1, Math.max(0, start.flaps ?? 0));
    this.set('fcs/flap-cmd-norm', notch / this.notches);
    // Gear and flaps travel on a timer; in the air they are wanted now.
    if (!start.onGround) {
      this.set('gear/gear-pos-norm', start.gear ? 1 : 0);
      this.set('fcs/flap-pos-deg', this.type.flapDeg[notch]);
    }
    this.cmdPitch = this.get('attitude/theta-rad');
    this.cmdBank = 0;
    this.rolling = false;
    this.handBank = false;
    this.foot = 0;
    this.groundSpoilers = false;
    this.aircraft.groundSpoilers = false;
    this.set('fcs/ground-spoiler-cmd-norm', 0);
    this.set('fcs/ground-spoiler-pos-norm', 0);
    // Every flight starts with the fuel the aircraft file loads. Running the
    // initial conditions again does not refill the tanks — fuel is state, not
    // a condition — so arriving at a new airport after burning two hours of
    // it would otherwise leave you to take off on what was left.
    if (!this.tanks.length) this.readTanks();
    else for (const tank of this.tanks) this.set(this.tank(tank.index, 'contents-lbs'), tank.load);
    this.sample();
    this.pace?.settle();
    if (start.onGround) this.settle();
  }

  /**
   * Stands the aeroplane on its undercarriage before anyone looks at it.
   *
   * `ic/h-agl-ft` above is a guess at where the centre of gravity sits when
   * the aeroplane is parked — and 1.6 m is a third of a metre too low, so the
   * wheels start underground. The springs answer for that in the first second
   * of flight: the aeroplane comes up to 2.07 m, sinks back to the 1.90 m it
   * actually rests at, and what you see on arriving at a field is a small
   * drop, exactly where a parked aeroplane should be doing nothing at all.
   *
   * So that second is spent here instead, with the brakes on and the stick
   * still, while the loading screen is up — and spent until the aeroplane is
   * quiet rather than for a fixed count, because the gear rings for a few
   * seconds and two of them left a centimetre of it to be seen. It runs until
   * the vertical speed has been under six millimetres a second for half a
   * second, and gives up after ten. The model then stands wherever its own
   * gear puts it, which is the point of settling rather than of correcting
   * the guess: the figure is never written down anywhere.
   */
  settle() {
    this.setBrakes(true);
    this.set('fcs/elevator-cmd-norm', 0);
    this.set('fcs/aileron-cmd-norm', 0);
    this.set('fcs/rudder-cmd-norm', 0);
    this.set('position/terrain-elevation-asl-ft', this.ground / FT);
    const limit = Math.round(10 / DT);
    const needed = Math.round(0.5 / DT);
    let quiet = 0;
    for (let i = 0; i < limit && quiet < needed; i += 1) {
      if (!this.sdk.run()) break;
      quiet = Math.abs(this.get('velocities/h-dot-fps')) < 0.02 ? quiet + 1 : 0;
    }
    this.cmdPitch = this.get('attitude/theta-rad');
    this.sample();
    this.pace?.settle();
  }

  /** Copies JSBSim's state into the plain object the view code reads. */
  sample() {
    const a = this.aircraft;
    a.lat = this.get('position/lat-geod-deg');
    a.lon = this.get('position/long-gc-deg');
    a.alt = this.get('position/h-sl-ft') * FT;
    a.agl = this.get('position/h-agl-ft') * FT;
    a.heading = this.get('attitude/psi-rad');
    a.pitch = this.get('attitude/theta-rad');
    a.bank = this.get('attitude/phi-rad');
    a.alpha = this.get('aero/alpha-rad');
    a.speed = this.get('velocities/vtrue-kts') * KT;
    a.kias = this.get('velocities/vc-kts');
    a.mach = this.get('velocities/mach');
    a.vs = this.get('velocities/h-dot-fps') * FT;
    // Speed over the ground, which is not airspeed the moment there is a
    // wind: a wheel does not know what the air is doing, and the noise it
    // makes goes with how fast it is turning.
    a.groundSpeed = this.get('velocities/vg-fps') * FT;
    a.groundTrack = this.get('flight-path/psi-gt-rad');
    a.gLoad = this.get('accelerations/Nz');
    // Which way the speed is going, in knots a second, smoothed over about
    // two seconds.
    //
    // Nothing else in the model carries this, and `accelerations/*` is not
    // it: those are body axes with gravity in them, which answers a different
    // question — an aeroplane pitched up is decelerating in the only sense
    // that matters here while `udot` says otherwise. The autopilot needs it
    // to tell a climb that is being paid for out of thrust from one that is
    // being paid for out of airspeed, and those look identical in a snapshot.
    // Timed on the simulation's own clock, because the step is not always
    // a sixtieth of a second: scripts/fly-check.mjs runs it as fast as it can.
    const clock = this.get('simulation/sim-time-sec');
    const since = this._trendAt == null ? 0 : clock - this._trendAt;
    if (since > 0 && since < 2 && this._trendKias != null) {
      const weight = Math.min(1, since / 2);
      a.kiasTrend = (a.kiasTrend ?? 0) * (1 - weight) + ((a.kias - this._trendKias) / since) * weight;
    } else if (a.kiasTrend == null) {
      a.kiasTrend = 0;
    }
    this._trendAt = clock;
    this._trendKias = a.kias;
    // What the engines are getting. This is the *delivered* throttle, which is
    // not the same thing as the lever: the overspeed limit sits between them,
    // and the glass has to show both or a limit looks like a lever moving by
    // itself. thrustCap is where that limit currently stands.
    a.throttle = this.get('fcs/throttle-cmd-norm[0]');
    // How far the buckets are out, for the glass. It is its own number rather
    // than a negative throttle because the engines really are being asked for
    // that much power — the N1 gauge is right — and only the direction of the
    // jet has changed.
    a.reverse = this.reverse;
    a.gear = this.get('gear/gear-cmd-norm') > 0.5;
    a.flaps = Math.round(this.get('fcs/flap-cmd-norm') * this.notches);
    // What that notch is called on the glass. The PC-24 counts 0, 1, 2; the
    // A380's lever reads 0, 1, 2, 3, FULL, and printing "flaps 4" for the
    // last one would be the simulator's bookkeeping leaking into the cockpit.
    a.flapLabel = this.type.flapNames?.[a.flaps] ?? String(a.flaps);
    // Where the gear and the flaps actually are, as against where the lever
    // is: both travel on a timer in the FCS, and the sound of them running is
    // heard while they travel and not when the lever is moved.
    a.gearPos = this.get('gear/gear-pos-norm');
    a.flapDeg = this.get('fcs/flap-pos-deg');
    // Where the surfaces are, in radians, for whoever looks from outside.
    const s = (a.surfaces ??= {});
    s.aileronL = this.get('fcs/left-aileron-pos-rad');
    s.aileronR = this.get('fcs/right-aileron-pos-rad');
    s.elevator = this.get('fcs/elevator-pos-rad');
    s.rudder = this.get('fcs/rudder-pos-rad');
    s.brake = Math.max(this.get('fcs/speedbrake-pos-norm'), this.get('fcs/ground-spoiler-pos-norm') || 0);
    s.steer = this.get('fcs/steer-cmd-norm');
    // The air's density against the standard sea-level day, from the real
    // temperature and pressure once setAir has been given them.
    a.sigma = this.get('atmosphere/sigma');
    a.brakes = this.get('fcs/left-brake-cmd-norm') > 0.5;
    // Any wheel on the ground is on the ground. Reading only the nose and the
    // left main was enough for a light jet put down on both mains at once; an
    // aeroplane with 260 feet of span lands one wing at a time.
    a.onGround =
      this.get('gear/unit/WOW') > 0.5 ||
      this.get('gear/unit[1]/WOW') > 0.5 ||
      this.get('gear/unit[2]/WOW') > 0.5;
    a.mainsDown = this.get('gear/unit[1]/WOW') > 0.5 || this.get('gear/unit[2]/WOW') > 0.5;
    a.thrust = 0;
    let flow = 0;
    for (let i = 0; i < this.type.engines; i += 1) {
      a.thrust += this.get(i === 0 ? 'propulsion/engine/thrust-lbs' : `propulsion/engine[${i}]/thrust-lbs`);
      flow += this.get(
        i === 0 ? 'propulsion/engine/fuel-flow-rate-pps' : `propulsion/engine[${i}]/fuel-flow-rate-pps`,
      );
    }
    // What is left in the tanks, added up here rather than read from
    // `propulsion/total-fuel-lbs`, which is only recomputed on a step — so
    // after a reset that total is a lap behind and the glass would show the
    // fuel of the flight before this one.
    let fuel = 0;
    for (const tank of this.tanks) fuel += this.get(this.tank(tank.index, 'contents-lbs'));
    a.fuelKg = fuel * LB;
    a.fuelCapacityKg = this.fuelCapacityLb * LB;
    a.fuelFraction = this.fuelCapacityLb > 0 ? fuel / this.fuelCapacityLb : null;
    // Pounds a second from every engine together, as kilograms an hour: the
    // figure a fuel log is kept in, and the one that turns what is left into
    // how long it lasts.
    a.fuelFlowKgH = flow * 3600 * LB;
    // Angle of attack means nothing without air going over the wing. JSBSim
    // works it out from the velocity vector, so a parked aeroplane settling a
    // millimetre onto its gear is flying straight down at 127 degrees alpha —
    // which lit the stall warning on the glass and handed the stick to the
    // alpha protection, on the runway, with the brakes on.
    a.flying = (a.kias ?? 0) > 40;
    a.stall = a.flying && a.alpha > this.type.stallAlpha * DEG;
    return a;
  }

  /**
   * What the assisted law will not let you do.
   *
   * The attitude limits stop you rolling past 67 degrees or pointing the nose
   * somewhere silly, but attitude is not the whole envelope: you can hold a
   * perfectly reasonable twenty degrees nose-up until the wing stops flying,
   * or twelve degrees down until you arrive at the red line. So three more
   * limits, all of which work by moving the commanded attitude rather than by
   * fighting your hands, because a protection you can feel pulling against
   * you is worse than none at all.
   *
   * Measured on the PC-24: the wing breaks at 15.4 degrees clean and 14.0
   * with gear and flap, so the guard sits at 12, and the speed limits are
   * VMO 290 KIAS and MMO M0.74. All four of those numbers now come from
   * fleet.js, because the A380's are 15.3, 12, 340 and M0.89 — the argument
   * below is the same, the figures are not.
   *
   * None of this exists in direct law. That is what direct law is for.
   */
  protect(a, hand, sim = hand) {
    const { guardAlpha, vmo, mmo, gUp, gDown } = this.type;
    const alpha = a.flying ? (a.alpha ?? 0) / DEG : 0;
    if (alpha > guardAlpha) {
      // Give back exactly the attitude the wing is complaining about. You keep
      // your turn and your climb; you simply cannot ask for the stall.
      this.cmdPitch = Math.min(this.cmdPitch, a.pitch - (alpha - guardAlpha) * DEG);
    }
    // Past the limit the nose comes up and will not go back down until the
    // speed has. Mach becomes knots of urgency so that one number drives this
    // at every altitude.
    //
    // The first version of this was too polite — four degrees against full
    // power and full forward stick, which held 297 knots quite happily, past
    // the red line. It now asks for up to twelve, but walks there at five
    // degrees a second: a guard that snaps the nose up pulls three and a half
    // g, and breaking the aeroplane to save it from an overspeed is no trade.
    // Two limits, and they do different jobs. VMO and MMO take the power off;
    // six knots further on, the stick. Sharing one threshold made them fight:
    // the throttle came off, the nose came up, the speed fell under the
    // limit, both let go, and the aeroplane porpoised through five degrees
    // every three seconds. Power first, then attitude, is also the order a
    // pilot would do it in.
    //
    // Both of these used to sit eight knots low, at 282 and M0.72, on the
    // theory that a margin is free. It is not: MMO is M0.74 and this
    // aeroplane cruises at M0.72 to M0.74, so the limit was inside the
    // cruise. Hold full thrust at FL350 and it would reach M0.728, the cap
    // would shut to its floor, and the throttle would sit at 15% for a
    // minute while the speed bled off — with the autopilot off and nothing
    // on the glass saying why. The limits are now the aeroplane's own.
    const over = Math.max((a.kias ?? 0) - vmo, ((a.mach ?? 0) - mmo) * 350);
    const past = Math.max((a.kias ?? 0) - (vmo + 6), ((a.mach ?? 0) - (mmo + 0.015)) * 350);
    // Take the power off before taking the aeroplane. Pitch alone could stop
    // the descent but not the overspeed: at full thrust it settled into a
    // 4000 fpm climb at 294 knots, still over the line, with the stick fully
    // forward and nothing saying why. So the limit eats the throttle first —
    // a hand asking for more than the airframe will take gets as much as it
    // will take — and that is visible on the gauge, where a pitch protection
    // quietly fighting your hand is not.
    //
    // How it moves matters as much as when, and this is the third version of
    // how. The first switched: full travel off while over, full travel on
    // while under — a bang-bang controller on a loop with a long lag, so it
    // did not regulate, it slammed to the floor and waited. The second made
    // the cap move at a *rate* set by how far over the limit the speed was
    // going to be, which is an integrator, and an integrator is the second
    // version of this mistake rather than a cure for the first.
    //
    // The trend has to be smoothed, and that is not a refinement. Differences
    // taken frame to frame are divided by a sixtieth of a second, so a tenth
    // of a knot of numerical noise reads as six knots a second of trend, and
    // several seconds of that is the whole error term. Measured raw, the speed
    // sat dead on 290 while the thrust swung between 48% and 79% — the limit
    // was regulating against its own arithmetic. Averaged over about a
    // second it keeps the lead and loses the noise.
    //
    // And it has to be a proportional term with a slow integral under it,
    // not an integral on its own, which is what it was. An integrator has no
    // idea where the answer is: it can only walk towards it, and at 0.6 of
    // travel a second it walks the whole range in under two seconds. In the
    // PC-24 at low level, where there is a great deal of thrust over what
    // holding VMO needs, that produced exactly the limit cycle you would
    // expect — the lever slammed to the floor, the speed fell away under the
    // limit, the cap opened all the way back up because nothing told it where
    // to stop, and round again. Joris flew it and called it sickening, which
    // is the right word for a two-second oscillation in longitudinal
    // acceleration.
    //
    // So: the cap is `trim − 0.03 per knot of error`, where the error is the
    // exceedance four seconds ahead of itself, and `trim` creeps at a
    // hundredth of travel per knot per second. The proportional term does the
    // regulating — five knots over takes 15% of the thrust off at once, and
    // takes it back the moment the speed does — while the trim quietly learns
    // the setting that holds the limit, which is the number the old loop had
    // to rediscover every time. At equilibrium the error is zero and the cap
    // is the trim, so it comes to rest instead of passing through.
    //
    // The four seconds of lead are what keep it from overshooting on the way
    // in: approaching VMO at three knots a second, the cap is already a fifth
    // of the way shut five knots before the limit.
    //
    // Both this and the trend run on simulated time, not on the hand's clock.
    // The thrust limit is physics, not a control input: at four times speed
    // the aeroplane accelerates four times as fast per second of your life,
    // and a limiter that answers in wall-clock seconds would be four times
    // too slow to catch it.
    const raw = sim > 0 ? (over - this.lastOver) / sim : 0;
    this.lastOver = over;
    this.overTrend += (raw - this.overTrend) * Math.min(1, sim / 0.8);
    const error = over + clamp(this.overTrend * 4, -15, 15);
    this.capTrim = clamp(this.capTrim - error * 0.01 * sim, 0.15, 1);
    this.thrustCap = clamp(this.capTrim - clamp(error * 0.03, -0.6, 0.6), 0.15, 1);
    const wanted = past > 0 ? Math.min(12 * DEG, past * 0.6 * DEG) : 0;
    const rate = 5 * DEG * hand;
    this.overGuard += clamp(wanted - this.overGuard, -rate, rate);
    if (this.overGuard > 0) this.cmdPitch = Math.max(this.cmdPitch, this.overGuard);
    // Say which protection has the stick. A limit you cannot see is
    // indistinguishable from an aeroplane that has stopped answering: at full
    // thrust down low this one holds the nose up and nothing on the glass
    // said so, or why.
    // A tenth of a degree, not a whole one. The guard does not nudge the nose
    // up by its own size, it puts a floor under the commanded attitude — so
    // the first tenth of a degree it asks for already cancels a thirteen
    // degree dive, and reporting from one degree meant the stick moved with
    // nothing on the glass.
    a.guard = this.overGuard > 0.1 * DEG ? 'speed' : alpha > guardAlpha ? 'alpha' : null;
    // Last word: a pull already at the structural limit does not get to grow,
    // whoever asked for it — the pilot or the guard above.
    if ((a.gLoad ?? 1) > gUp) this.cmdPitch = Math.min(this.cmdPitch, a.pitch);
    else if ((a.gLoad ?? 1) < gDown) this.cmdPitch = Math.max(this.cmdPitch, a.pitch);
  }

  /**
   * Advances the model by `dt` seconds of simulated time.
   *
   * `input` arrives in one of three shapes:
   *   { attitude: { pitch, bank }, throttle }   the autopilot, flying an attitude
   *   { law: 'assist', pitch, roll, yaw, ... }  axes command an attitude
   *   { law: 'direct', pitch, roll, yaw, ... }  axes are the control surfaces
   */
  step(input, dt, groundHeight) {
    if (Number.isFinite(groundHeight)) {
      // The ground must not teleport. Terrain data has holes and coarse tiles
      // in it, and a height that jumps a few hundred metres in one frame puts
      // the gear that far inside the hillside; the spring then answers with a
      // few million pounds and throws the aeroplane into orbit. Under the
      // aircraft the ground can only change as fast as it is flying over it, so
      // that is the limit: a hundred per cent gradient at the current speed.
      // The floor is low enough that running off the end into a hillside
      // stops the aeroplane rather than quietly lifting it up the slope.
      // On the wheels at walking pace it may only creep, so that a better
      // height arriving for the ground you stand on is not a kick.
      const rate = Math.max(this.aircraft.onGround ? 0.5 : 8, this.aircraft.groundSpeed ?? this.aircraft.speed ?? 0) * Math.max(dt, DT);
      this.ground += clamp(groundHeight - this.ground, -rate, rate);
    }
    const a = this.aircraft;

    // The autopilot hands over an attitude straight away — and it may hand
    // over only half of one. A null axis is an axis it is not flying, and
    // those go back to the hands, which is what makes "speed only" mean speed
    // only: arm SPD and you still turn and climb the aeroplane yourself.
    // Before this, an attitude from the autopilot was all or nothing, so an
    // unarmed heading came through as "wings level" and an unarmed altitude
    // as "hold what you have" — two commands nobody had given.
    const auto = input.attitude ?? null;
    const autoPitch = auto ? auto.pitch != null : false;
    const autoBank = auto ? auto.bank != null : false;
    this.law = input.law === 'direct' && !autoPitch && !autoBank ? 'direct' : 'assist';
    this.axes = input;
    if (autoPitch) this.cmdPitch = auto.pitch;
    if (autoBank) this.cmdBank = auto.bank;
    if (this.law === 'assist' && !(autoPitch && autoBank)) {
      // Keyboard and mouse: pitch moves at 7°/s, bank at 45°/s, and both hold
      // where they are let go, which is what makes four keys enough to fly.
      //
      // The hand moves in real time, not simulated time. Integrating these on
      // the simulated step would make a tap on the arrow key worth sixteen
      // times as much attitude at sixteen times speed, which is unflyable.
      const hand = input.handDt ?? dt;
      const { pitchRate, rollRate, trimRate, pitchRange, bankLimit } = this.type;
      if (!autoPitch) {
        this.cmdPitch += (input.pitch ?? 0) * pitchRate * DEG * hand;
        this.cmdPitch = clamp(
          this.cmdPitch + (input.trim ?? 0) * trimRate * DEG * hand,
          pitchRange[0] * DEG,
          pitchRange[1] * DEG,
        );
      }
      if (!autoBank) {
        this.cmdBank += (input.roll ?? 0) * rollRate * DEG * hand;
        // Let go, and the bank stays where it is, as it does in the aeroplane.
        // The wings used to roll themselves level at once, so every turn had
        // to be held in with the key and sprang back out of the hand; Joris,
        // 2026-12-28. What still comes back by itself: anything steeper than
        // BANK_HOLD, down to that, and the last few degrees, to wings level,
        // because four keys cannot find exactly zero. So does a bank the hand
        // did not put there: at the minimums the autopilot lets go of whatever
        // four degrees it was correcting with, and that is not a turn.
        if (!input.roll) {
          if (this.rolling) {
            // The command runs ahead of the wings. Stop near where they are
            // now, not where the command had got to half a second early.
            const wings = this.aircraft.bank ?? 0;
            const ahead = this.cmdBank - wings;
            this.cmdBank = wings + Math.sign(ahead) * Math.min(Math.abs(ahead), BANK_AHEAD / rollRate);
          }
          const size = Math.abs(this.cmdBank);
          const rest = !this.handBank || size < BANK_LEVEL ? 0 : Math.min(size, BANK_HOLD);
          this.cmdBank = Math.sign(this.cmdBank) * (rest + (size - rest) * Math.max(0, 1 - 1.2 * hand));
        }
        this.rolling = Boolean(input.roll);
        if (this.rolling) this.handBank = true;
        this.cmdBank = clamp(this.cmdBank, -bankLimit * DEG, bankLimit * DEG);
      }
      this.protect(a, hand, dt);
    }
    // On the ground below rotate speed there is nothing to command but the nose.
    if (a.onGround && this.law === 'assist') this.cmdBank = 0;
    if (autoBank || a.onGround) {
      this.rolling = false;
      this.handBank = false;
    }
    // The rudder pedals steer the nosewheel on the ground and yaw in the air.
    this.steer = clamp(input.yaw ?? 0, -1, 1);

    // The overspeed limit holds the throttle back in the assisted law; direct
    // law is direct, and the autopilot flies its own autothrottle.
    // ...and the throttle is the pilot's whenever the autopilot is not flying
    // it, half-armed or not: a hand on the lever gets the overspeed limit.
    const capped = this.law === 'assist' && (!input.attitude || input.handThrottle === true);
    const throttle = capped ? Math.min(input.throttle, this.thrustCap) : input.throttle;
    // Say so when the limit is taking thrust the pilot asked for, rather than
    // only when it has the stick. A lever that moves by itself and a lever
    // that is simply where you left it look the same on the gauge.
    a.thrustLimited = capped && this.thrustCap < input.throttle - 0.02;
    // Where the limit stands, for the mark on the lever. Outside the assisted
    // law there is no limit, and a mark for one would be a lie.
    a.thrustCap = capped ? this.thrustCap : 1;
    this.throttle(throttle, input.handDt ?? dt);
    // It has to be the -asl- property. Writing position/terrain-elevation-ft at
    // runtime reads back fine and changes nothing: the aeroplane keeps touching
    // down on the height it was initialised with, which on a mountain approach
    // means landing a few hundred metres under the runway.
    this.set('position/terrain-elevation-asl-ft', this.ground / FT);

    // Whole steps, with what is left over carried to the next frame; pace.js.
    this.pace ??= createPace(DT, MAX_STEPS);
    this.pace.run(a, dt, () => {
      this.dumpLift(throttle);
      this.fly(a.onGround);
      if (!this.sdk.run()) return false;
      this.sample();
      return true;
    });
    return this.aircraft;
  }

  /**
   * The inner loop: elevator and aileron to hold the commanded attitude, rudder
   * to take the sideslip out. Positive elevator is trailing edge down, so a
   * nose-up correction is a negative command.
   *
   * The elevator needs an integrator, not just a proportional term. Holding an
   * attitude takes a standing deflection that changes with speed, flap setting
   * and centre of gravity, and a proportional loop can only produce that by
   * sitting on a standing error — eight degrees of it on the approach, which is
   * the difference between landing and flying into a mountain. The integrator is
   * the trim wheel, and it does the same job here as it does in the cockpit.
   */
  fly(onGround) {
    if (this.law === 'direct') {
      // Nothing between the pilot and the surfaces but the trim.
      const axes = this.axes;
      this.set('fcs/elevator-cmd-norm', clamp(-axes.pitch - (axes.trim ?? 0), -1, 1));
      this.set('fcs/aileron-cmd-norm', clamp(axes.roll, -1, 1));
      this.set('fcs/rudder-cmd-norm', clamp(axes.yaw ?? 0, -1, 1));
      // Keep the auto-trim where the pilot left it, so switching laws back
      // does not snap the nose.
      this.trim = clamp(-(axes.trim ?? 0), -0.8, 0.8);
      return;
    }
    const pitch = this.get('attitude/theta-rad');
    const bank = this.get('attitude/phi-rad');
    const q = this.get('velocities/q-aero-rad_sec');
    const p = this.get('velocities/p-aero-rad_sec');
    const beta = this.get('aero/beta-rad');
    // Gains fall off with airspeed the way a real surface's authority rises, so
    // the loop stays steady from 60 knots to 440.
    const scale = clamp(200 / Math.max(60, this.get('velocities/vc-kts')), 0.45, 2.2);

    // Rolling on the wheels, the attitude loop has nothing to do and doing it
    // anyway is harmful: the gear holds the attitude, the loop sees no
    // response, its integrator winds up, and the moment the wheels go light
    // the stored-up elevator throws the aeroplane into the air. Going down
    // Courchevel that produced two dozen hops before rotate speed. So below
    // rotate speed on the ground the stick goes straight to the elevator and
    // the integrator is held still, and the loop fades in over the twenty
    // knots either side of rotation rather than switching.
    const kias = this.get('velocities/vc-kts');
    const { rotateKias, rotateFade, gains } = this.type;
    const onWheels = onGround ? clamp((rotateKias - kias) / rotateFade, 0, 1) : 0;

    const error = this.cmdPitch - pitch;
    const demand = -(error * gains.pitch - q * gains.pitchRate) * scale;
    const stick = -(this.axes.pitch ?? 0) - (this.axes.trim ?? 0);
    const elevator = clamp(
      (demand + this.trim) * (1 - onWheels) + stick * onWheels,
      -1,
      1,
    );
    // Anti-windup: the trim only moves while the surface has somewhere to go,
    // and never while the aeroplane is sitting on its wheels.
    if (onWheels < 0.5 && (Math.abs(elevator) < 0.98 || Math.sign(error) !== -Math.sign(elevator))) {
      this.trim = clamp(this.trim - error * gains.trim * DT, -0.8, 0.8);
    }
    this.set('fcs/elevator-cmd-norm', elevator);
    // Keep the commanded attitude on the aeroplane's own while it is rolling,
    // so rotation starts from where the nose actually is.
    if (onWheels > 0.5) this.cmdPitch = pitch;
    const aileron = ((this.cmdBank - bank) * gains.roll - p * gains.rollRate) * scale;
    this.set('fcs/aileron-cmd-norm', clamp(aileron, -1, 1));
    // On the ground the rudder steers; in the air it only keeps the ball centred.
    // Pedals. Two corrections live here, both found by measuring rather than
    // reasoning about conventions:
    //
    //  - The sign was inverted. With this aeroplane's CnDr, a positive rudder
    //    command yaws the nose LEFT, so right pedal has to be negative. Full
    //    right pedal used to turn the aeroplane twenty degrees to the left.
    //  - On the ground the rudder alone barely does anything at taxi speed.
    //    The nosewheel is driven by fcs/steer-cmd-norm, which was never set,
    //    so there was effectively no steering below flying speed.
    const pedal = -this.steer;
    // Keeping it straight on the ground, which the assisted law owed you from
    // the moment there was a wind.
    //
    // Measured before this existed: an A320 on Chambéry's runway 36 with
    // twenty knots of crosswind from the right, full thrust and nobody
    // touching the pedals, weathervaned into the wind and left the paved
    // surface — 356 m off the centreline before it reached rotate speed, and
    // airborne on a heading of 125°. That is not wrong of JSBSim. A free
    // nosewheel and a big fin do exactly that, and a pilot answers with a
    // bootful of rudder. But it made every crosswind departure impossible on
    // a keyboard, which would have made a real wind a step backwards.
    //
    // So in the assisted law, on the ground, with no pedal pressed, the
    // aeroplane holds the heading it had: the error against that heading,
    // damped by the yaw rate. Press a pedal and it is yours, and the heading
    // it holds becomes wherever you leave the nose pointing — which is also
    // how taxiing should have worked all along. Direct law keeps the raw
    // pedals, because that is what direct law is for.
    let steer = pedal;
    let groundError = 0;
    if (onGround) {
      const psi = (this.get('attitude/psi-rad') / DEG + 360) % 360;
      const r = this.get('velocities/r-aero-rad_sec') / DEG; // degrees a second
      if (Math.abs(pedal) > 0.02 || this.law === 'direct' || this.groundHeading === null) {
        this.groundHeading = psi;
      } else {
        // Signs, measured rather than reasoned about, like the pedals above:
        // a positive rudder command yaws the nose LEFT on these models, so
        // wanting the heading to come back up means a negative command. With
        // the signs the other way round the hold saturated the rudder in the
        // direction the aeroplane was already departing in.
        const error = ((this.groundHeading - psi) % 360 + 540) % 360 - 180;
        steer = clamp(pedal - error * 0.08 + r * 0.04, -1, 1);
        groundError = error;
      }
    } else {
      this.groundHeading = null;
    }
    // In the air a foot takes time, going in and coming out. A key is all or
    // nothing, and the full rudder let go in one step sent the nose through
    // the middle and out the other side: 8.7° over, back to 0.6, out to 4.
    // The yaw rate a turn does not account for is damped, as a yaw damper
    // does, so it comes back once.
    if (onGround) this.foot = pedal;
    else this.foot += clamp(pedal - this.foot, -FOOT_RATE * DT, FOOT_RATE * DT);
    const turning = (9.81 * Math.sin(bank)) / Math.max(30, this.get('velocities/vt-fps') * FT);
    const swing = (this.get('velocities/r-aero-rad_sec') - turning) * (1 - Math.abs(this.foot));
    this.set('fcs/rudder-cmd-norm', clamp(onGround ? steer : this.foot * 0.6 - beta * 2.0 + swing * YAW_DAMP, -1, 1));
    // Nosewheel authority tapers off with speed, or a bootful of pedal during
    // the take-off roll would put the aeroplane in the grass.
    const ground = this.get('velocities/vg-fps');
    const taper = clamp(1.4 - ground / 70, 0.15, 1);
    // The nosewheel turns the other way from the rudder, measured rather than
    // assumed: rolling at 15 knots with the rudder held at zero,
    // `fcs/steer-cmd-norm` at +0.5 turned the A320 120° to the right in ten
    // seconds, and at −0.5 it went left. A positive *rudder* command yaws the
    // nose left on these models (see the pedals above), so the two commands
    // need opposite signs — and they did not have them. Right pedal was
    // steering the nosewheel left, which at taxi speed is the only thing that
    // steers at all, and on the take-off roll it meant the nosewheel spent
    // the whole of it fighting the rudder.
    this.set('fcs/steer-cmd-norm', clamp(onGround ? -steer * taper : 0, -1, 1));
    // And a touch of brake on one side, which is the other half of what a
    // pilot does. Measured at the point it was needed: between twenty and
    // sixty knots the nosewheel's authority has been tapered away and the fin
    // has not enough air over it yet, and in a twenty-knot crosswind the A320
    // lost forty-five degrees of heading in that window with the rudder hard
    // over. A main wheel is nine metres behind the centre of gravity and
    // carries most of the weight, so a third of its brake is worth more yaw
    // than everything else here put together.
    //
    // Bounded on purpose: a third of full brake, nothing under five knots
    // (where the steering is already enough and a brake would only make
    // taxiing sticky), nothing over a hundred (where the nose is coming up),
    // and a two-degree deadband so it is not riding the brakes all the way
    // down the runway.
    const diff =
      onGround && this.law === 'assist' && ground > 8 && ground < 170 && Math.abs(groundError) > 2
        ? clamp(groundError * 0.05, -0.35, 0.35)
        : 0;
    if (diff !== 0 || this.diffBrake) {
      this.diffBrake = diff !== 0;
      const base = this.brakesOn ? 1 : 0;
      this.set('fcs/left-brake-cmd-norm', clamp(base + Math.max(0, -diff), 0, 1));
      this.set('fcs/right-brake-cmd-norm', clamp(base + Math.max(0, diff), 0, 1));
    }
  }

  setGear(down) {
    // Retracting the gear with weight on the wheels would drop the aeroplane
    // through the runway, so it is simply not allowed.
    if (!down && this.aircraft.onGround) return;
    this.set('gear/gear-cmd-norm', down ? 1 : 0);
  }

  setFlaps(notch) {
    this.set('fcs/flap-cmd-norm', clamp(notch / this.notches, 0, 1));
  }

  setBrakes(on) {
    this.brakesOn = on;
    this.set('fcs/left-brake-cmd-norm', on ? 1 : 0);
    this.set('fcs/right-brake-cmd-norm', on ? 1 : 0);
    this.set('fcs/center-brake-cmd-norm', on ? 1 : 0);
  }

  /**
   * The ground spoilers, which nobody pulls.
   *
   * With the flaps down the wing still carries the whole aeroplane at
   * touchdown: an A320 put on the runway at 700 ft/min went back up two to
   * six metres and flew for another five seconds. What keeps a real one down
   * is every spoiler panel opening by itself when the main wheels touch with
   * the levers closed, and shutting when a lever is opened to go around. The
   * same speed opens them on a take-off given up. Out through a skip, shut
   * once it is properly flying again: they are a brake on the ground and a
   * trapdoor in the air. A Concorde has none.
   */
  dumpLift(lever) {
    if (this.type.speedbrake === false) return;
    const a = this.aircraft;
    const out = this.groundSpoilers;
    const kt = (a.groundSpeed ?? 0) / KT;
    const high = !a.onGround && a.agl > this.type.parkedCg + SPOILER_SKIP_M;
    const want = lever < SPOILER_LEVER && !high
      && (out ? kt > SPOILER_STOW_KT : a.mainsDown && kt > SPOILER_KT);
    if (want === out) return;
    this.groundSpoilers = want;
    a.groundSpoilers = want;
    this.set('fcs/ground-spoiler-cmd-norm', want ? 1 : 0);
  }

  setSpeedbrake(on) {
    this.set('fcs/speedbrake-cmd-norm', on ? 1 : 0);
  }

  /**
   * The wind, in knots, as north/east/down.
   *
   * JSBSim wants feet a second, and it wants the velocity of the air rather
   * than the direction it is coming from: `atmosphere/wind-north-fps` is how
   * fast the air is moving towards the north, so a wind *from* the north is a
   * negative number. Measured on the PC-24, parked, brakes on, with ten knots
   * of headwind written here: the airspeed indicator reads 9.89 knots. That
   * is the whole test — the air is moving and the aeroplane knows.
   *
   * `atmosphere/total-wind-north-fps` is read-only and reports the same
   * value, so this is the right end to write to.
   */
  setWind({ north = 0, east = 0, down = 0 } = {}) {
    this.set('atmosphere/wind-north-fps', north / KT_FPS);
    this.set('atmosphere/wind-east-fps', east / KT_FPS);
    this.set('atmosphere/wind-down-fps', down / KT_FPS);
    this.windKt = Math.hypot(north, east);
  }

  /**
   * The air itself: pressure and temperature, which is what makes a hot day
   * at altitude a different aeroplane.
   *
   * QNH is a sea-level pressure, which is exactly what JSBSim's
   * `atmosphere/P-sl-psf` is, so the one converts straight into the other.
   * Temperature goes in as `atmosphere/delta-T`, the deviation from ISA in
   * Rankine, because a METAR gives the temperature at the field and ISA at
   * the field is a known number: 15 °C less 6.5 per kilometre.
   *
   * Neither changes the altimeter here — altitude on the glass is geometric,
   * and the QNH correction is applied where it is displayed, not in the
   * physics — but both change the air the wing and the engines are working
   * in, which is where they belong.
   */
  setAir({ qnhHpa = null, tempC = null, elevM = 0 } = {}) {
    if (qnhHpa !== null && qnhHpa > 800 && qnhHpa < 1100) {
      // 1 hPa = 100 Pa, 1 Pa = 0.0208854 psf.
      this.set('atmosphere/P-sl-psf', qnhHpa * 100 * 0.0208854);
    }
    if (tempC !== null) {
      const isa = 15 - 0.0065 * elevM;
      this.set('atmosphere/delta-T', (tempC - isa) * 1.8);
    }
  }

  /** Still air at standard pressure: what the simulator was before weather. */
  setStandardAir() {
    this.setWind({ north: 0, east: 0, down: 0 });
    this.set('atmosphere/P-sl-psf', 2116.228);
    this.set('atmosphere/delta-T', 0);
  }

  get speedbrake() {
    return this.get('fcs/speedbrake-cmd-norm') > 0.5;
  }

  /** Nose wheel steering, -1..1, used on the ground. */
  steerBy(value) {
    this.steer = clamp(value, -1, 1);
  }

  destroy() {
    this.sdk.destroy?.();
  }
}

const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, value));

/**
 * Autopilot for the real flight model. Three cascaded loops, the way an
 * autopilot is actually built: the route gives a heading, heading gives a bank,
 * and the altitude gives a vertical speed which gives a pitch attitude.
 *
 * The throttle is flown on energy rather than on speed alone. Speed alone looks
 * right until the aeroplane ends up below its profile: it is then fast for the
 * leg, so the thrust comes back, while the nose is up to climb — which is how a
 * real aeroplane ends up mushing down at high alpha with the engines at idle.
 * Adding the vertical speed error means being low commands thrust.
 *
 * The last leg is different. Flying to a point will not land an aeroplane; it
 * will circle one. A leg marked `land` is flown as an approach instead: track
 * the runway axis, hold a gradient down to the threshold, flare, and brake.
 */
export function autopilot(fdm, route, state, dt = 1 / 60) {
  const a = fdm.aircraft;
  const type = fdm.type;
  const target = route[state.leg];
  if (!target) return { attitude: { pitch: 0, bank: 0 }, throttle: a.throttle };

  const METERS_PER_DEGREE = 111320;
  const dNorth = (target.lat - a.lat) * METERS_PER_DEGREE;
  const dEast = (target.lon - a.lon) * METERS_PER_DEGREE * Math.cos(a.lat * DEG);
  const distance = Math.hypot(dNorth, dEast);
  if (distance < (target.radius ?? 900) && state.leg < route.length - 1) state.leg += 1;

  let course = Math.atan2(dEast, dNorth);
  let wantedAlt = target.alt;
  let wantedSpeed = (target.speed ?? 220) * KT;
  let flare = false;

  if (target.land) {
    // Along-track and cross-track against the runway axis, so the aeroplane
    // flies the centreline rather than aiming at the threshold from wherever it
    // happens to be.
    const axis = target.heading * DEG;
    const along = dNorth * Math.cos(axis) + dEast * Math.sin(axis);
    const across = -dNorth * Math.sin(axis) + dEast * Math.cos(axis);
    course = axis + clamp(Math.atan2(across, Math.max(300, along)), -40 * DEG, 40 * DEG);
    // Courchevel is flown at about six degrees, twice an airliner's approach.
    wantedAlt = target.alt + Math.max(0, along) * (target.glide ?? 0.105);
    // Hold the approach speed to the threshold, then flare: nose up, idle, and
    // aim a couple of metres into the runway so the aeroplane keeps settling.
    // Where the flare begins is the aeroplane's, not the runway's: nine metres
    // is a light jet's height over the threshold and a widebody's main wheels
    // are nearly that far below the pilot.
    if (a.agl < type.flareAgl) {
      flare = true;
      wantedAlt = a.alt - 2;
      wantedSpeed = (target.speed ?? 115) * 0.88 * KT;
    }
  }

  let error = course - a.heading;
  while (error > Math.PI) error -= 2 * Math.PI;
  while (error < -Math.PI) error += 2 * Math.PI;
  const bank = clamp(error * 1.3, -type.apBank * DEG, type.apBank * DEG);

  // Vertical speed first, then the pitch attitude that flies it. Pitch is the
  // flight path angle plus the angle of attack, which is why this loop needs
  // the aeroplane's own alpha rather than a guess.
  // Both ends from the type: see fleet.js. With the gear down the descent is
  // held to half of it, because a 2,000-fpm descent on final is not an
  // approach, it is an arrival.
  const maxDown = a.gear ? (type.apSink ?? 12) / 2 : (type.apSink ?? 12);
  // And the climb only with what the speed is not already using — the same
  // rule, and for the same reason, as the one in holdAutopilot below, where
  // it is explained. A route is flown to a height and a speed as much as a
  // free flight is.
  const routeKias = Math.min(wantedSpeed / KT, limitKias(fdm));
  const routeAfford =
    routeKias - a.kias < 5 ? 1 : clamp(0.3 + (a.kiasTrend ?? 0) * 2.5, 0, 1);
  // Asked for, and allowed: see holdAutopilot below for why the thrust lever
  // is given the first and the elevator the second.
  const askedVs = clamp((wantedAlt - a.alt) * 0.03, flare ? -0.8 : -maxDown, type.apClimb ?? 14);
  const wantedVs = Math.min(askedVs, (type.apClimb ?? 14) * routeAfford);
  const gamma = Math.asin(clamp(wantedVs / Math.max(a.speed, 50), -0.3, 0.3));
  let pitch = clamp(gamma + a.alpha, -12 * DEG, 16 * DEG);

  // Speed protection. The flight model will stall if asked to, so the autopilot
  // has to not ask: below the configuration's minimum the nose comes down, and
  // the climb waits.
  const floor = floorFor(type, a.flaps, a.gear);
  if (a.kias < floor) pitch = Math.min(pitch, a.alpha - (floor - a.kias) * 0.4 * DEG);

  let throttle = autoThrottle(a, tasFor(a, routeKias), askedVs, dt);
  if (flare) throttle = Math.min(throttle, 0.1);

  // Down: everything that stops an aeroplane, at once. Courchevel's runway is
  // 500 m long, so there is no waiting for the speed to come off by itself.
  if (a.onGround && target.land) {
    fdm.setBrakes(true);
    fdm.setSpeedbrake(true);
    throttle = 0;
    pitch = 0;
  }

  const config = { gear: target.gear ?? a.gear, flaps: target.flaps ?? a.flaps };
  return { attitude: { pitch, bank }, throttle, config, distance, target, flare };
}

/**
 * The fastest this aeroplane may legally go where it is now, in KIAS: Vmo low
 * down, Mmo high up, whichever bites first, with a margin so the autopilot
 * does not live on the red line.
 */
function limitKias(fdm) {
  // The autopilot's own ceiling, deliberately under the airframe's: an
  // autothrottle that cruises on the limit spends its life setting off the
  // overspeed protection. A hand on the lever may fly to the limit; the
  // machine keeps eight knots and two hundredths of Mach in hand, and what
  // those are a margin on is in fleet.js.
  const a = fdm.aircraft;
  const byMach = (a.mach ?? 0) > 0.15 ? (a.kias * fdm.type.apMmo) / a.mach : Infinity;
  return Math.min(fdm.type.apVmo, byMach);
}

// Where the speed protection stops being allowed to dive, in feet above the
// ground under the aeroplane: all of it above the higher, none of it below
// the lower. Measured on the worst case, the A380 handed over at 400 ft and
// 172 kt: unprotected it is doing 1,100 fpm down when it meets the runway.
const DIVE_ROOM_FT = [500, 2000];
// How fast the autopilot moves the nose, in degrees a second: half of what the
// stick is allowed in the slowest type, and several times what holding a
// height ever needs once it is there.
const AP_PITCH_RATE = 3;
// The flare. Degrees the nose is asked ahead for each degree the flight path
// is short of the one wanted (GAIN), degrees a second it is moved for as long
// as that lasts (KEEP), how much of both when it is sinking less than asked
// (EASE: nobody pushes a floating aeroplane at the runway), the furthest the
// nose is asked ahead of where it is (the elevator works on that gap), and
// the highest it is taken: a tail has to clear the runway.
// Measured with scripts/test-descent.mjs on both types that land themselves;
// docs/flight-view.md has the table.
const FLARE_GAIN = 2;
const FLARE_KEEP = 0.6;
const FLARE_EASE = 0.3;
const FLARE_LEAD_DEG = 5;
const FLARE_MOST_DEG = 9;
// How far over its own floor the autopilot holds the speed, in knots, when it
// is asked for less: outside the autothrottle's deadband, which is about two.
const FLOOR_MARGIN = 3;
// How much of the speed's own trend the autothrottle counts as energy
// already on its way. See the end of holdAutopilot.
const SPEED_TREND = 0.3;

/**
 * The highest nose the speed protection allows while holding a height.
 *
 * The flight model will stall if asked to, so the autopilot has to not ask:
 * below the configuration's minimum the nose comes down, 0.4° of flight path
 * for every knot short, and the climb waits. That trades height for speed,
 * which is the right trade only where there is height. Switched on at sixty
 * feet with the wheels just off — which is where a first-time visitor reaches
 * for it — every type in the fleet was flown into the runway it had just
 * left: the Concorde at 220 kt against a floor of 250 was asked for twelve
 * degrees of descent. Close to the ground the protection therefore stops at
 * level flight: no climb until the speed is there, and no dive either. The
 * thrust gets the speed back, which near the ground is the only place it can
 * come from. Alpha is the flight path's zero: pitch equal to it is level.
 */
function floorPitch(type, a) {
  const floor = floorFor(type, a.flaps, a.gear);
  if (!(a.kias < floor)) return Infinity;
  const [none, all] = DIVE_ROOM_FT;
  const room = clamp(((a.agl ?? Infinity) / FT - none) / (all - none), 0, 1);
  return a.alpha - (floor - a.kias) * 0.4 * DEG * room;
}

/** Indicated to true, measured from the aeroplane rather than assumed. */
const tasFor = (a, kias) => kias * KT * (a.speed / Math.max(1, a.kias * KT));

/**
 * Autothrottle.
 *
 * The old one added a speed error straight onto the lever every frame, which
 * is an integrator with a gain of about twenty. It did exactly what that
 * predicts: slammed to full, overshot, slammed to idle, and hunted between the
 * stops for the whole flight.
 *
 * This one asks for a *rate* of lever movement, bounded to what a thrust lever
 * actually does — about three seconds from idle to full — and works on total
 * energy, because climbing and accelerating both need thrust while trading one
 * for the other needs none. The deadband stops it fidgeting once it is there.
 *
 * `wantedVs` here must be the climb the aeroplane is being *asked* for and not
 * the one the stick is allowed to fly: those are two different numbers the
 * moment the pitch loop gives up climb to get speed back, and handing this the
 * second one makes it take the power off at precisely the moment the aeroplane
 * is short of energy. See holdAutopilot.
 *
 * `gaining` is the rate the aeroplane is already putting energy into speed,
 * as metres a second of climb; holdAutopilot says why it is there. The route
 * autopilot does not pass it and flies as it always has.
 */
function autoThrottle(a, wantedTas, wantedVs, dt, gaining = 0) {
  const energyError = (wantedVs - a.vs) + (wantedTas - a.speed) * 0.35 - gaining;
  if (Math.abs(energyError) < 0.3) return a.throttle;
  const rate = clamp(energyError * 0.05, -0.3, 0.3);
  return clamp(a.throttle + rate * Math.min(dt, 0.5), 0, 1);
}

/**
 * The other autopilot: no route, just hold what the aeroplane is doing. This
 * is the one that matters in free flight — wings level, a heading, a height —
 * and it is what the autopilot button gives you away from the valley route.
 */
export function holdAutopilot(fdm, target, dt = 1 / 60) {
  const a = fdm.aircraft;
  const type = fdm.type;
  // `free` is what the three-row panel asks for and the flight plan does not:
  // an axis with no number against it is an axis the pilot is flying, not one
  // the autopilot flies to a default. Without it, arming the speed alone also
  // levelled the wings and froze the altitude — two orders nobody gave. The
  // flight plan leaves `free` off, so an absent speed still means "cruise",
  // which is what following a route wants.
  const free = target.free === true;
  const holdHeading = target.heading != null || !free;
  const holdAlt = target.alt != null || !free;
  const holdSpeed = target.speed != null || !free;

  let error = (target.heading ?? a.heading) - a.heading;
  while (error > Math.PI) error -= 2 * Math.PI;
  while (error < -Math.PI) error += 2 * Math.PI;
  const limit = Math.min(25, type.apBank) * DEG;
  const bank = holdHeading ? clamp(error * 1.6, -limit, limit) : null;

  // With nothing asked for, cruise at the limit: that is what the aeroplane is
  // for, and anything slower is a choice nobody made.
  //
  // And, while it is the autopilot that has the elevator, never slower than
  // the floor further down, whatever the box says. P arms the speed on what
  // the aeroplane is doing, and seconds after take-off that is thirty knots
  // under what the autopilot will fly a clean wing at: the lever was then
  // holding 110 knots while the elevator dived for 147, and the two never
  // met. A few knots over the floor, so that it is the lever that holds the
  // speed in level flight and not the protection. With the height in the
  // pilot's hands there is no protection to quarrel with, and the number in
  // the box is the number flown — an approach on the autothrottle alone is
  // flown at its reference speed, which for the A320 is under the floor.
  const slowest = holdAlt ? floorFor(type, a.flaps, a.gear) + FLOOR_MARGIN : 0;
  const wantedKias = Math.min(Math.max(target.speed ?? limitKias(fdm), slowest), limitKias(fdm));

  // The climb, limited twice.
  //
  // First by what the aeroplane has in it, which is a number in fleet.js and
  // used to be a hard 12 m/s here for everything that flies — the fifth
  // number of its kind found in a week, after the PC-24's VMO, its MMO, its
  // ceiling and its autopilot speed, and the most visible of them: every
  // type, from the PC-24 to the Concorde, climbed at exactly 2,360 fpm.
  //
  // And then by whether it can afford it, which is the limit that matters and
  // the one that was missing. Height and speed come out of the same account.
  // Raising the Concorde's cap to 25 m/s and leaving it at that was measured
  // out of Lyon: FL340 at eight minutes and still 449 kt, 321 kt two minutes
  // later, and by twelve minutes it had spent everything — 254 kt, falling
  // back to FL380, where it sat at M0.82 for the next half hour. The
  // aeroplane that used to reach FL500 and M1.84 could no longer get there,
  // because it was allowed to climb faster than it could pay for.
  //
  // The test for "can it afford this" is not how far below the speed it is.
  // Measured, both ways: two minutes after take-off the Concorde is sixty
  // knots below its cruise speed and climbing at full rate is exactly right,
  // because it is accelerating hard; at FL380 it is fifty knots below and
  // climbing at all is wrong, because it is not. The deficit is the same and
  // the answer is the opposite. What tells them apart is which way the speed
  // is going.
  //
  // So: at or near the speed being held, climb. Below it, climb with as much
  // as the speed is gaining — and with nothing at all while it is falling.
  // The aeroplane then levels off, accelerates, and goes up again, which is
  // the technique written down rather than a number that happens to produce
  // it, and is why the Concorde's note says to climb on speed and let the
  // height follow.
  const afford =
    !holdSpeed || wantedKias - a.kias < 5
      ? 1
      : clamp(0.3 + (a.kiasTrend ?? 0) * 2.5, 0, 1);
  // Two climbs, and the difference between them is the whole of the
  // autothrottle's business.
  //
  // `askedVs` is the climb the aeroplane is being asked for: altitude error,
  // capped by what the type has. `wantedVs` is what the stick is allowed to
  // fly after the affordability rule above has had its say. The elevator gets
  // the second; the thrust lever gets the first — and giving it the second
  // was measured doing exactly the wrong thing. Cutting the demanded climb to
  // nothing to convert thrust into speed told the autothrottle the aeroplane
  // was climbing twenty metres a second more than anybody wanted, so it
  // closed the levers to 15% N1 and the Concorde lost fifty knots at the one
  // moment it was already short of them. The throttle came off *because* the
  // aeroplane needed the power.
  //
  // Which is the textbook arrangement, arrived at the hard way: in a climb
  // the thrust is set and the elevator flies the speed. The autothrottle only
  // holds speed once the climbing is over, and then the two numbers are the
  // same anyway.
  // `target.vs` is for a height that is itself moving: a descent path. The
  // error alone follows a slope from behind — three degrees at 140 kt is
  // 3.7 m/s, which at this gain is 120 m above the path all the way down.
  // `target.sink` is the most it may come down at, when that is less than
  // the type's own: close to a runway a descent is an approach.
  const askedVs = holdAlt
    ? clamp(((target.alt ?? a.alt) - a.alt) * 0.03 + (target.vs ?? 0),
        -Math.min(type.apSink ?? 10, target.sink ?? Infinity), type.apClimb ?? 12)
    : (a.vs ?? 0);
  const wantedVs = holdAlt ? Math.min(askedVs, (type.apClimb ?? 12) * afford) : askedVs;
  let pitch = null;
  if (holdAlt) {
    const gamma = Math.asin(clamp(wantedVs / Math.max(a.speed, 50), -0.25, 0.25));
    pitch = clamp(gamma + a.alpha, -10 * DEG, 14 * DEG);
    pitch = Math.min(pitch, floorPitch(type, a));
    // And no faster than a hand would move it. The attitude loop underneath
    // trims with an integrator, and a step is what winds one up: handed an
    // A380 at eighteen degrees nose up — the up arrow held since rotation —
    // and asked for level in one frame, it went through level to three and
    // a half degrees nose down and 2,100 fpm of descent that nobody had
    // asked for, with 440 ft to do it in. From where the nose is being held
    // now, which on the first frame is where the pilot left it.
    const step = AP_PITCH_RATE * DEG * Math.min(dt, 0.5);
    pitch = clamp(pitch, fdm.cmdPitch - step, fdm.cmdPitch + step);
    // The flare of an autoland is flown on the sink itself. The law above
    // asks for the flight path it wants plus the angle of attack it has,
    // which finds a height in its own time and has five seconds here: an
    // A320 asked that way to run 650 fpm off from thirty feet met the runway
    // at 730 with the nose where it had been. So here the nose is asked for
    // ahead of where it is by what the flight path is short, and kept moving
    // for as long as it is short.
    if (target.flare) {
      let short = (askedVs - (a.vs ?? 0)) / Math.max(a.speed, 50) / DEG; // degrees of flight path
      if (short < 0) short *= FLARE_EASE;
      const base = fdm.flareBase ?? fdm.cmdPitch;
      const near = a.pitch ?? 0;
      fdm.flareBase = clamp(base + short * FLARE_KEEP * DEG * Math.min(dt, 0.5), near - FLARE_LEAD_DEG * DEG, near + FLARE_LEAD_DEG * DEG);
      pitch = clamp(fdm.flareBase + short * FLARE_GAIN * DEG, fdm.cmdPitch - 2 * step, fdm.cmdPitch + 2 * step);
      pitch = clamp(pitch, -10 * DEG, FLARE_MOST_DEG * DEG);
    } else fdm.flareBase = null;
  }

  // What the speed is already doing, as the climb it would buy: V·dV/dt ÷ g,
  // in metres a second. Without it the lever worked on half of the energy it
  // is meant to work on: height traded for speed and back is no change in
  // energy, but the vertical-speed term saw every swing of it and the lever
  // followed, with nothing in the sum saying the speed was already on its
  // way. On the two heavy types that never settled — level at 5,000 ft the
  // A380's levers went from idle to full and back every twenty seconds, the
  // height swinging fifty feet either side.
  //
  // At a third of its weight: all of it settles the levers too, but then
  // fifty knots more takes two minutes instead of under one (A320 250 to
  // 300 kt: 20 s and hunting before, 128 s at full weight, 44 s at this).
  const gaining = ((a.kiasTrend ?? 0) * KT * (a.speed / Math.max(1, a.kias * KT)) * a.speed) / G;
  let throttle = holdSpeed ? autoThrottle(a, tasFor(a, wantedKias), askedVs, dt, gaining * SPEED_TREND) : null;
  // Below the floor the lever only goes forward. The autothrottle works on
  // total energy, and an aeroplane handed over in a 2,800 fpm climb has more
  // of that than a level-off wants, so it closed the levers — on an A380 at
  // 171 kt with a floor of 180, which was at 151 kt six seconds later and
  // sinking at 2,400 fpm with the nose asked up. Too much climb is the
  // elevator's to take off; too little speed is never a reason for less thrust.
  if (throttle !== null && holdAlt && a.kias < floorFor(type, a.flaps, a.gear)) {
    throttle = Math.max(throttle, clamp(a.throttle + 0.3 * Math.min(dt, 0.5), 0, 1));
  }
  // The flare of an autoland: the levers come back at the rate a hand closes
  // them, whatever the speed is doing. The floor above is for an aeroplane
  // that is staying in the air. And until they do the lever does not go
  // forward: with the autothrottle still answering the nose coming up, an
  // A380 floated the length of the runway and never came down.
  if (target.idle) throttle = clamp(a.throttle - 0.5 * Math.min(dt, 0.5), 0, 1);
  else if (target.flare && throttle !== null) throttle = Math.min(throttle, a.throttle);
  // `minKias` only when the floor is being flown instead of the number on
  // the panel, so the glass can say why the speed is not the one typed.
  const minKias = holdSpeed && target.speed != null && target.speed < wantedKias ? wantedKias : null;
  return { attitude: { pitch, bank }, throttle, minKias };
}

/**
 * What the autopilot panel is filled with when it is switched on: what the
 * aeroplane is doing, in the panel's own steps — a degree, a hundred feet,
 * five knots — and with two exceptions, both of them close to the ground.
 *
 * The height. To the nearest hundred feet is right at altitude and wrong at
 * forty feet, where the nearest hundred is zero: the autopilot was armed to
 * hold the runway's own elevation and flew back down onto it. Under a
 * thousand feet above the ground the hundred is the next one up, never the
 * one below.
 *
 * And it is the height the aeroplane can level off at, not the one it is
 * passing. Going up at 3,000 fpm it will be three hundred feet higher before
 * it is level however it is flown, and a height hold armed on the instant
 * then has to bring it back down — which close to the ground is a descent
 * towards it that nobody asked for. So the height leads the vertical speed by
 * what a tenth of a g takes to stop it — downwards only above a thousand
 * feet, so that P in a descent close to the ground holds where it is.
 *
 * The speed. Not under what `holdAutopilot` will fly this configuration at
 * with all three rows armed, because it will not fly it, and a box reading
 * 110 over an aeroplane held at 150 is a box that is wrong.
 *
 * @param datumM what the glass subtracts from the model's height
 * @param variation what the compass subtracts from a true heading (compass.js)
 * @returns {{ hdg: number, altFt: number, spd: number }}
 */
// What the autopilot levels off with, in metres a second squared: a tenth of
// a g, which is a level-off the passengers would not remark on.
const LEVEL_OFF = 1;

export function apSeed(a, type, datumM = 0, variation = 0) {
  const vs = a.onGround ? 0 : (a.vs ?? 0);
  const low = !a.onGround && (a.agl ?? Infinity) / FT < 1000;
  // Close to the ground only upwards: P in a steep descent at 400 ft would
  // otherwise arm a height a few dozen feet off the ground.
  const lead = (vs * Math.abs(vs)) / (2 * LEVEL_OFF);
  const ft = (a.alt - datumM + (low ? Math.max(0, lead) : lead)) / FT;
  const slowest = Math.ceil((floorFor(type, a.flaps, a.gear) + FLOOR_MARGIN) / 5) * 5;
  return {
    hdg: Math.round((((a.heading / DEG - variation) % 360) + 360) % 360) % 360,
    altFt: (low ? Math.ceil(ft / 100) : Math.round(ft / 100)) * 100,
    spd: Math.max(a.onGround ? 0 : slowest, Math.round(Math.max(80, a.kias ?? 220) / 5) * 5),
  };
}

export const toKnots = (ms) => ms / KT;
export const toFeet = (m) => m / FT;
export const toFpm = (ms) => (ms / FT) * 60;
