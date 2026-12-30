// The lights an aeroplane carries, and what of them you can see.
//
// After dark another aeroplane is not a shape. It is a red lamp, a green
// one, a white one, a red flash and a white flash, and which of them you see
// tells you which way it is going: red and green together is one coming at
// you, a single white one is one going away. Until this file the traffic at
// the field and in the sky had none of them, so at night it was not there.
//
// Split from craftlights.js for the reason runwaylamps.js is split from
// lights.js: this half is arithmetic with no Cesium in it — where each lamp
// sits on the airframe, through which arc it shows, when it flashes and how
// far it carries — so `npm run test:craftlights` checks it in Node against
// the published figures instead of against a screenshot.
//
// The figures (ICAO Annex 6 / FAR 25.1385–25.1401, the same everywhere):
//   - left wingtip red, right wingtip green, each from dead ahead to 110°
//     on its own side; the tail white, through the 140° that is left;
//   - an anti-collision beacon, red, above and below the fuselage, flashing
//     40 to 100 times a minute, on whenever an engine runs or the aeroplane
//     is being pushed;
//   - white strobes on the wingtips and the tail, on from entering the
//     runway to leaving it. An Airbus flashes them twice, a Boeing once.
// The landing light is not regulation but habit: on below ten thousand feet,
// and a beam, so it is seen from in front only.
import { lampGlow } from './runwaylamps.js';

const DEG = Math.PI / 180;
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const wrap = (deg) => ((((deg + 180) % 360) + 360) % 360) - 180;

// Arcs, in degrees from the nose.
export const NAV_ARC = 110;
export const LANDING_ARC = 35;
// A lamp does not go out at a line: its lens lets it fade over a few degrees,
// and ahead the red and the green overlap by as much. Without this a lamp on
// an aeroplane turning past you would pop.
const SOFT = 6;

// Steeper than about 70° above or below the aeroplane, the position lamps
// stop being told apart by bearing: fully from about 78° (the share of the
// line of sight that runs along the ground, cos 70° and cos 78°).
const OVERHEAD_FLAT = 0.34;
const OVERHEAD_FULL = 0.2;

// One clock for both flashing lights, so that the beacon falls in the dark
// between the strobes, which is how the Airbus has them wired.
export const FLASH_PERIOD_MS = 1100; // 55 a minute
export const STROBE_ON_MS = 80; // five frames at 60 a second, two at 30
export const STROBE_AGAIN_MS = 170; // the second of a double flash
export const BEACON_AT_MS = 550;
export const BEACON_ON_MS = 150;

// How far each carries on a clear night, in metres. A wingtip lamp is a few
// tens of watts behind a coloured lens; a strobe is the thing you see first.
export const REACH_M = { nav: 14000, beacon: 24000, strobe: 40000, landing: 40000 };
// By day a lamp competes with the sunlit aeroplane it is on, and loses
// beyond a few kilometres.
const DAY_REACH = 0.15;

/**
 * Where the lamps sit: metres right of the centreline, forward of the middle
 * and above the fuselage axis, on the 37.6 m narrowbody every other
 * aeroplane is drawn as (scripts/build-liners.mjs). Each is a hand's breadth
 * outside the skin, so the airframe hides a lamp from the far side — the
 * belly beacon from above, the tail lamp from in front — and not from its
 * own.
 */
export const LAMPS = Object.freeze([
  { kind: 'nav', colour: 'red', at: [-16.75, -2.8, 0.25] },
  { kind: 'nav', colour: 'green', at: [16.75, -2.8, 0.25] },
  { kind: 'nav', colour: 'white', at: [0, -19.1, 1.25] },
  { kind: 'beacon', colour: 'beacon', at: [0, 3, 2.4] },
  { kind: 'beacon', colour: 'beacon', at: [0, 3, -2.4] },
  { kind: 'strobe', colour: 'flash', at: [-17.85, -5.2, 2.75] },
  { kind: 'strobe', colour: 'flash', at: [17.85, -5.2, 2.75] },
  { kind: 'strobe', colour: 'flash', at: [0, -19.1, 1.5] },
  { kind: 'landing', colour: 'landing', at: [0, 19.2, -0.4] },
].map((lamp) => Object.freeze(lamp)));

/**
 * The same nine lamps on the high-wing single of scripts/build-light.mjs,
 * drawn at its own size (8.2 m long, 11 m across, the wing 0.9 m above the
 * axis): position lamps and strobes at the wingtips, the beacon on the fin
 * and under the belly, the tail lamp on the tail cone, the landing light in
 * the cowling. Same order and kinds as LAMPS.
 */
export const LIGHT_LAMPS = Object.freeze([
  [-5.6, 1.0, 0.95], [5.6, 1.0, 0.95], [0, -4.95, 0.3],
  [0, -4.4, 1.95], [0, 0, -0.65],
  [-5.6, 0.75, 0.95], [5.6, 0.75, 0.95], [0, -4.95, 0.45],
  [0, 3.4, -0.05],
].map((at, i) => Object.freeze({ ...LAMPS[i], at })));

/** And on the propeller airliner (scripts/build-liners.mjs, public/fly/props/), at the size of its 27 m original. */
export const PROP_LAMPS = Object.freeze([
  [-13.7, 1.2, 1.55], [13.7, 1.2, 1.55], [0, -13.85, 0.95],
  [0, -11.9, 5.75], [0, 1, -1.65],
  [-13.7, 0.8, 1.55], [13.7, 0.8, 1.55], [0, -13.85, 1.15],
  [0, 13.9, -0.4],
].map((at, i) => Object.freeze({ ...LAMPS[i], at })));

/**
 * And on the aeroplane you fly yourself, which until 2026-12-29 was the one
 * aeroplane in the sky without a lamp on it, by night or by day, with every
 * other aeroplane lit around it.
 *
 * One table per type in fleet.js, in metres from the centre of gravity, which
 * is where aircraft.js draws from. The PC-24's are where
 * scripts/build-pc24.mjs paints its own lamps (the glass on the wingtip, the
 * tail lamp at the end of the fuselage, the beacon on the fin's bullet, the
 * taxi light on the nose leg); the others are read off the shapes in
 * aircraft.js: the wingtip, the tail cone, the crown and the belly, the nose.
 * Same order and kinds as LAMPS, each a few centimetres outside the skin, and
 * the wingtip strobes at the trailing edge: further forward the winglet stands
 * between them and the chase camera. The test follows both on the models.
 */
const own = (rows) => Object.freeze(rows.map((at, i) => Object.freeze({ ...LAMPS[i], at })));
export const OWN_LAMPS = Object.freeze({
  pc24: own([
    [-8.56, 0.1, -0.08], [8.56, 0.1, -0.08], [0, -6.7, 0.33],
    [0, -6.05, 3.5], [0, 0.5, -1.4],
    [-8.56, -0.3, -0.05], [8.56, -0.3, -0.05], [0, -6.7, 0.42],
    [0, 6.85, -1.2],
  ]),
  a320: own([
    [-18.08, -5.3, 0.85], [18.08, -5.3, 0.85], [0, -20.7, 1.7],
    [0, 2, 2.2], [0, 2, -2.2],
    [-18.08, -7, 0.95], [18.08, -7, 0.95], [0, -20.7, 1.88],
    [0, 17.3, 0.48],
  ]),
  a380: own([
    [-40.15, -15.7, 1.2], [40.15, -15.7, 1.2], [0, -36.85, 2.5],
    [0, 10, 4.35], [0, 10, -4.35],
    [-40.15, -19.9, 1.3], [40.15, -19.9, 1.3], [0, -36.85, 2.72],
    [0, 36.45, 1.05],
  ]),
  concorde: own([
    [-12.9, -17.4, -0.25], [12.9, -17.4, -0.25], [0, -32.7, 0.98],
    [0, 6, 1.75], [0, 6, -1.75],
    [-12.9, -25.6, -0.25], [12.9, -25.6, -0.25], [0, -32.7, 1.18],
    [0, 29.4, -0.62],
  ]),
});
// Strobes go on with the runway. Where no tower says which pavement is the
// runway, a roll this fast is one: nobody taxies at forty knots.
export const OWN_STROBE_KT = 40;
// Seen from its own chase camera an aeroplane is tens of metres off, not the
// kilometres the other traffic is at, and a lamp that close has a glare
// round it: drawn this much bigger than on the others.
export const OWN_GLOW = 1.4;
const RAD = 180 / Math.PI;

/**
 * Your own aeroplane as craftlights.js wants an aeroplane, or null while you
 * sit in it: from the flight deck none of its lamps can be seen, and the
 * landing light on the ground ahead is landinglight.js.
 *
 * @param {string} shape     a key of OWN_LAMPS (fleet.js `shape`)
 * @param {object} aircraft  the flight model's state: lat and lon in degrees,
 *   heading, pitch and bank in radians, onGround, groundSpeed in m/s
 * @param {object} how  `outside`: seen from outside; `at`: where it is drawn,
 *   earth-fixed `{x, y, z}`; `onRunway`: the tower has you on a runway;
 *   `landing`: the landing or taxi light is on (landingbeam.js)
 */
export function ownCraft(shape, aircraft, { outside = true, at = null, onRunway = false, landing = false } = {}) {
  const lamps = OWN_LAMPS[shape];
  if (!lamps || !outside || !aircraft || !Number.isFinite(aircraft.lat) || !Number.isFinite(aircraft.lon)) return null;
  const rolling = (aircraft.groundSpeed ?? 0) / 0.514444 >= OWN_STROBE_KT;
  return {
    id: 'own',
    lamps,
    lat: aircraft.lat,
    lon: aircraft.lon,
    alt: aircraft.alt ?? 0,
    at: at ? [at.x, at.y, at.z] : null,
    heading: (aircraft.heading ?? 0) * RAD,
    pitch: (aircraft.pitch ?? 0) * RAD,
    bank: (aircraft.bank ?? 0) * RAD,
    phase: !aircraft.onGround || onRunway || rolling ? 'air' : 'taxiOut',
    landing: Boolean(landing),
    // An Airbus flashes twice; the others once.
    flashes: shape === 'a320' || shape === 'a380' ? 2 : 1,
    glow: OWN_GLOW,
  };
}

const TAXIING = Object.freeze({ nav: true, beacon: true, strobe: false });
const FLYING = Object.freeze({ nav: true, beacon: true, strobe: true });

/**
 * Which lights are switched on in a phase of aerodrome.js, or null for an
 * aeroplane that stands cold on its stand. `air` is anything traffic.js
 * flies.
 */
export function switchedOn(phase) {
  switch (phase) {
    case 'push': case 'taxiOut': case 'taxiIn': case 'hold':
      return TAXIING;
    case 'lineup': case 'ready': case 'takeoff': case 'climb': case 'final': case 'landing': case 'air':
      return FLYING;
    default:
      return null;
  }
}

/**
 * How much of a lamp shows towards somebody `rel` degrees off the nose
 * (positive to the right, ±180 dead astern): 0 to 1.
 */
export function arc(lamp, rel) {
  const r = wrap(rel);
  const inside = (edge, x) => clamp01((edge - x) / SOFT + 0.5);
  if (lamp.kind === 'landing') return inside(LANDING_ARC, Math.abs(r));
  if (lamp.kind !== 'nav') return 1;
  if (lamp.colour === 'white') return inside(-NAV_ARC, -Math.abs(r));
  const own = lamp.colour === 'green' ? r : -r; // degrees round its own side
  // Full strength dead ahead, both of them: that pair is what "coming at
  // you" looks like.
  return inside(NAV_ARC, own) * inside(SOFT / 2, -own);
}

/**
 * Whether a flashing light is alight at this moment.
 *
 * @param {'beacon'|'strobe'} kind
 * @param {number} ms      any clock
 * @param {number} seed    this aeroplane's own, so that a full apron does
 *                         not blink as one
 * @param {boolean} twice  a double-flash strobe
 */
export function flashing(kind, ms, seed = 0, twice = false) {
  const t = (((ms + seed) % FLASH_PERIOD_MS) + FLASH_PERIOD_MS) % FLASH_PERIOD_MS;
  if (kind === 'beacon') return t >= BEACON_AT_MS && t < BEACON_AT_MS + BEACON_ON_MS;
  if (t < STROBE_ON_MS) return true;
  return twice && t >= STROBE_AGAIN_MS && t < STROBE_AGAIN_MS + STROBE_ON_MS;
}

/**
 * How brightly each kind burns against this sky, and how far it carries.
 *
 * The same `show` the runway's lamps are dimmed by (runwaylamps.js), so the
 * aeroplane and the runway under it agree about the hour. Position lamps are
 * nothing in sunshine; a beacon and a strobe are still seen by day, close
 * to, and the landing light is the one lamp that is seen at noon.
 *
 * @param {number} night        0 by day, 1 after the end of civil twilight
 * @param {number} visibilityM
 */
export function burn(night, visibilityM = 60000) {
  // No visibility known is clear air, not a number that poisons the rest.
  const visibility = Number.isFinite(visibilityM) ? visibilityM : 60000;
  const { show } = lampGlow(visibility, night);
  const murk = Math.max(900, visibility * 1.45);
  const far = DAY_REACH + (1 - DAY_REACH) * show;
  const reach = (kind, scale = far) => Math.min(REACH_M[kind] * scale, murk);
  return {
    show,
    size: 0.6 + 0.4 * show,
    alpha: {
      nav: show < 0.05 ? 0 : show,
      beacon: 0.5 + 0.5 * show,
      strobe: 0.55 + 0.45 * show,
      landing: 1,
    },
    reach: {
      nav: reach('nav'),
      beacon: reach('beacon'),
      strobe: reach('strobe'),
      landing: reach('landing', 0.65 + 0.35 * show),
    },
  };
}

/** A lamp fades over the last third of its reach rather than at a line. */
export function carried(reachM, distanceM) {
  return reachM > 0 ? clamp01((reachM - distanceM) / (reachM * 0.38)) : 0;
}

// WGS 84.
const A = 6378137;
const E2 = 6.69437999014e-3;

/** Earth-fixed metres of a place, as Cesium has them. */
export function fixed(lat, lon, alt = 0) {
  const sinLat = Math.sin(lat * DEG);
  const cosLat = Math.cos(lat * DEG);
  const n = A / Math.sqrt(1 - E2 * sinLat * sinLat);
  return [
    (n + alt) * cosLat * Math.cos(lon * DEG),
    (n + alt) * cosLat * Math.sin(lon * DEG),
    (n * (1 - E2) + alt) * sinLat,
  ];
}

const mix = (a, x, b, y) => [a * x[0] + b * y[0], a * x[1] + b * y[1], a * x[2] + b * y[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/**
 * The aeroplane's own axes in the earth's frame.
 *
 * @param {object} craft  lat, lon in degrees; alt of its middle in metres
 *   above the ellipsoid; heading (compass), pitch (nose up) and bank (right
 *   wing down) in degrees; `light` or `prop` when it is drawn as one of
 *   those and not as the jet; size, against that model; `lamps` for a table
 *   of its own and `at` ([x, y, z], earth-fixed) for where exactly it is
 *   drawn, which is how your own aeroplane comes in (ownCraft)
 * @returns {{ lamps, origin, right, forward, up, level: { right, forward }, size }}
 *   `level` is the same pair before pitch and bank: the compass, for arcs
 */
export function frameOf(craft) {
  const lat = craft.lat * DEG;
  const lon = craft.lon * DEG;
  const east = [-Math.sin(lon), Math.cos(lon), 0];
  const north = [-Math.sin(lat) * Math.cos(lon), -Math.sin(lat) * Math.sin(lon), Math.cos(lat)];
  const zenith = [Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)];
  const h = (craft.heading ?? 0) * DEG;
  const forward0 = mix(Math.sin(h), east, Math.cos(h), north);
  const right0 = mix(Math.cos(h), east, -Math.sin(h), north);
  const p = (craft.pitch ?? 0) * DEG;
  const forward = mix(Math.cos(p), forward0, Math.sin(p), zenith);
  const up1 = mix(-Math.sin(p), forward0, Math.cos(p), zenith);
  const b = (craft.bank ?? 0) * DEG;
  const right = mix(Math.cos(b), right0, -Math.sin(b), up1);
  const up = mix(Math.sin(b), right0, Math.cos(b), up1);
  return {
    lamps: craft.lamps ?? (craft.light ? LIGHT_LAMPS : craft.prop ? PROP_LAMPS : LAMPS),
    origin: craft.at ?? fixed(craft.lat, craft.lon, craft.alt ?? 0),
    right, forward, up,
    level: { right: right0, forward: forward0 },
    size: craft.light ? 1 : craft.size ?? 1,
  };
}

/** Where one lamp is, earth-fixed, written into `out` ([x, y, z]). */
export function lampAt(frame, lamp, out = [0, 0, 0]) {
  const [r, f, u] = lamp.at;
  const s = frame.size;
  for (let i = 0; i < 3; i += 1) {
    out[i] = frame.origin[i] + s * (r * frame.right[i] + f * frame.forward[i] + u * frame.up[i]);
  }
  return out;
}

/**
 * Where an eye is, seen from the aeroplane: metres away, degrees off its
 * nose by the compass (positive to its right), and how level the line is.
 *
 * @param {object} frame  from frameOf
 * @param {number[]} eye  earth-fixed metres
 */
export function seenFrom(frame, eye) {
  const to = [eye[0] - frame.origin[0], eye[1] - frame.origin[1], eye[2] - frame.origin[2]];
  const right = dot(to, frame.level.right);
  const forward = dot(to, frame.level.forward);
  const distance = Math.hypot(to[0], to[1], to[2]);
  return {
    distance,
    rel: Math.atan2(right, forward) / DEG,
    // How much of that distance is along the ground: 0 from straight above
    // or below, where "degrees off the nose" is no direction at all.
    flat: distance > 0 ? Math.min(1, Math.hypot(right, forward) / distance) : 1,
  };
}

/**
 * Everything about one aeroplane's lamps at one moment: for each of LAMPS,
 * its opacity (0 is dark) — the switch, the arc, the flash, the hour and the
 * distance multiplied out. Written into `out`, which is returned, or null
 * when nothing of it can be seen at all.
 *
 * @param {object} craft   as for frameOf, plus `phase`, `seed`, `twice` and
 *   `landing` (whether its landing lights are on)
 * @param {object} frame   frameOf(craft)
 * @param {number[]} eye   earth-fixed metres
 * @param {object} glow    burn(night, visibility)
 * @param {number} ms
 */
export function lampsNow(craft, frame, eye, glow, ms, out = []) {
  const on = switchedOn(craft.phase);
  if (!on) return null;
  const { distance, rel, flat } = seenFrom(frame, eye);
  // From nearly straight above or below (the top-down view of your own
  // aeroplane) the three position lamps are all in sight: their arcs are
  // drawn on the compass, and there the compass has no say.
  const overhead = clamp01((OVERHEAD_FLAT - flat) / (OVERHEAD_FLAT - OVERHEAD_FULL));
  let any = false;
  for (let i = 0; i < LAMPS.length; i += 1) {
    const lamp = LAMPS[i];
    const { kind } = lamp;
    let alpha = 0;
    const switched = kind === 'landing' ? Boolean(craft.landing) : on[kind];
    if (switched && distance < glow.reach[kind]
      && (kind === 'nav' || kind === 'landing' || flashing(kind, ms, craft.seed, craft.twice))) {
      // And the landing light, a beam along the nose, is not: it would
      // otherwise flare up whenever the bearing happened to read "ahead".
      const shows = kind === 'nav' ? Math.max(arc(lamp, rel), overhead)
        : kind === 'landing' ? arc(lamp, rel) * (1 - overhead) : arc(lamp, rel);
      alpha = glow.alpha[kind] * shows * carried(glow.reach[kind], distance);
      if (alpha < 0.03) alpha = 0;
    }
    out[i] = alpha;
    any ||= alpha > 0;
  }
  return any ? out : null;
}
