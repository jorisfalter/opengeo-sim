// What stands round an airliner on its stand, and what pushes it off it.
//
// The aprons had aeroplanes and nothing else: at every airport on earth the
// airliners stood alone on the concrete, and a departure rolled backwards off
// its stand with nothing pushing it. This is the rest of it: a tug, a belt
// loader, a baggage tractor with its carts, a fuel truck, a ground power unit
// and a caterer.
//
// They belong to a stand and not to an aeroplane. An empty stand has them
// waiting where no aeroplane ever comes: ahead of the wing on the right, and
// the tug on the left of the nose. When somebody has parked they drive up;
// when that one is about to be pushed they drive back, and the tug hooks on
// (aerodrome.js holds the push for PREP_S), pushes, lets go and comes home.
// The aeroplanes that only stand there have them standing, some at work.
//
// Metres in the frame of the stand: x to the aeroplane's right, y towards its
// nose, from its middle. Every place follows from the measures of the two
// models of scripts/build-liners.mjs, and scripts/test-apron.mjs lays the
// vehicles against those models' own triangles.
//
// No Cesium: apronfleet.js draws the boxes.
import { propScale } from './airframes.js';
import { jetSize, lengthOf, offset, on, piston, place, spanOf } from './aerodrome.js';
import { hash } from './movements.js';

const DEG = Math.PI / 180;
const wrap = (deg) => ((((deg + 180) % 360) + 360) % 360) - 180;

const DRIVE = 3.6; // m/s on the stand
const TUG_DRIVE = 5; // and the tug on its way home
const GAIN = 0.9; // m/s²
const CHOCKS_S = 15; // after it has stopped, before anybody drives up
const UNHOOK_S = 10; // after the push, before the tug drives off
const CART_M = 3.5; // from one baggage cart to the next, and from the tractor to the first

/** The stand by how far it is to the next one: the size of jet it is laid out for, or 0 for none of this. */
export const standSize = (pitch) => (pitch == null ? 1 : pitch >= 62 ? 1.55 : pitch >= 38 ? 1 : pitch >= 31 ? 0.8 : 0);

/** The measures of the aeroplane that decide where a vehicle can go; null for one too small for any of them. */
export function measures(type) {
  if (piston(type)) return null;
  const p = propScale(type);
  if (p) {
    if (p < 0.7) return null;
    return { prop: true, size: p, stand: 0.8, half: spanOf(type) / 2, length: lengthOf(type), lane: 6.1 * p + 1.7, hold: -7 * p, hull: 1.3 * p + 0.25, sill: 1.35 * p, wheel: 11 * p, wing: p };
  }
  const s = jetSize(type);
  if (s < 0.7) return null;
  // The engines reach 7 m out, the rear hold is 9 m behind the middle.
  return { prop: false, size: s, stand: s, half: spanOf(type) / 2, length: lengthOf(type), lane: 7 * s + 2.4, hold: -9 * s, hull: 2 * s + 0.1, sill: 2.3 * s, wheel: 13.6 * s, wing: 3.2 * s };
}

/** Where everything waits on a stand laid out for a jet of this size: ahead of the wing, clear of the nose. */
export function homes(size) {
  const lane = 7 * size + 2.4;
  const y = size > 1.2 ? 18 : size < 1 ? 12.5 : 15;
  return { y, loader: lane - 3.2, train: lane, fuel: lane + 3.1, back: lane + 5.7, tug: [-6, 13.6 * size + 3], power: [-4.6, size > 1.2 ? 14 : 9.5] };
}

/** A line to drive along: corners cut three times, with its distances. */
export function trail(points) {
  let line = points;
  for (let k = 0; k < 3; k += 1) {
    const next = [line[0]];
    for (let i = 0; i + 1 < line.length; i += 1) {
      const [a, b] = [line[i], line[i + 1]];
      for (const f of [0.25, 0.75]) next.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
    }
    next.push(line[line.length - 1]);
    line = next;
  }
  const at = [0];
  for (let i = 1; i < line.length; i += 1) at.push(at[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  return { line, at, length: at[at.length - 1] };
}
/** Where on it, and which way it goes there; straight on beyond either end. */
export function along({ line, at, length }, s) {
  const point = (d) => {
    let i = 1;
    while (i < line.length - 1 && at[i] < d) i += 1;
    const t = (d - at[i - 1]) / (at[i] - at[i - 1] || 1);
    return [line[i - 1][0] + (line[i][0] - line[i - 1][0]) * t, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t];
  };
  const [x, y] = point(s);
  const [a, b] = [point(Math.max(0, Math.min(length - 1, s - 0.8))), point(Math.min(length, Math.max(1, s + 0.8)))];
  return { x, y, heading: Math.atan2(b[0] - a[0], b[1] - a[1]) / DEG };
}

/**
 * The ways from where they wait to where they work, for this aeroplane on a
 * stand laid out for `size`; null where it is bigger than its stand, and
 * everything stays where it waits.
 *
 * The loader and the fuel truck back out the way they came. The baggage
 * tractor cannot with its carts behind it: it goes round, outside the truck.
 */
export function ways(m, size) {
  if (!m || m.stand > size + 0.01) return null;
  const h = homes(size);
  // The end of the belt against the hold; the carts at the other end of it.
  const loader = m.hull + LOADER_M / 2;
  const train = m.hull + LOADER_M + 1.4;
  const fuel = m.lane + 3.1;
  // How far the front of the tractor is past the middle of its carts.
  const nose = CART_M;
  const y = m.hold - nose;
  const top = h.y + CART_M + 1.5;
  return {
    loader: trail([[h.loader, h.y], [h.loader, h.y - 3], [m.lane, h.y - 6.5], [m.lane, m.hold + 5], [m.lane + 0.4, m.hold], [m.lane - 2, m.hold], [loader, m.hold]]),
    train: {
      out: trail([[h.train, h.y + CART_M], [h.train, h.y - nose], [m.lane, h.y - nose - 3], [m.lane, m.hold + 7], [train, m.hold + 3], [train, y]]),
      back: trail([[train, y], [train, y - 3.5], [(train + h.back) / 2, y - 6], [h.back, y - 3.5], [h.back, y + 3], [h.back, top], [(h.train + h.back) / 2, top + 3.5], [h.train, top], [h.train, h.y - nose]]),
    },
    fuel: fuel + 1.3 < m.half ? trail([[h.fuel, h.y], [h.fuel, h.y - 3], [fuel, m.wing + 3.5], [fuel, m.wing]]) : null,
    tug: trail([h.tug, [-2.6, h.tug[1] + 1.4], [0, Math.max(m.wheel + 2.5, h.tug[1] - 0.5)], [0, m.wheel]]),
  };
}
/** The front of the baggage train where it waits is this far along `train.out`. */
const TRAIN_FROM = CART_M * 2;

// --- What they look like: boxes ---------------------------------------------
//
// x, y, z of the middle of the underside, width, length, height, colour,
// then `pitch` (degrees nose up, about that point), `taper` (metres its top
// is shorter at the front) and `glow` (1 a headlamp, 2 a tail lamp, 3 a
// beacon). Origin on the ground in the middle of the vehicle; for the tug
// it is the nose wheel it holds.
const LOADER_M = 6;
const DARK = 0x1a1b1d;
const GLASS = 0x1c252c;
const STEEL = 0x8d9296;
const box = (x, y, z, w, l, h, colour, { pitch = 0, taper = 0, glow = 0 } = {}) => ({ x, y, z, w, l, h, colour, pitch, taper, glow });
const axles = (w, ...ys) => ys.map((y) => box(0, y, 0, w, 0.8, 0.8, DARK));
const lamps = (w, front, back, z) => [-1, 1].flatMap((s) => [
  box(s * w, front, z, 0.25, 0.06, 0.18, 0xe8e6da, { glow: 1 }), box(s * w, back, z, 0.22, 0.06, 0.16, 0x7a1512, { glow: 2 })]);

export const SHAPES = {
  // Low enough to go under the nose of a regional jet, and holds the wheel between two arms.
  tug: (body, { big = 1 } = {}) => [
    ...axles(2.5 * big, 1.4, 5 * big),
    box(-1.05 * big, 0.2, 0.25, 0.6, 2.2, 0.65, body), box(1.05 * big, 0.2, 0.25, 0.6, 2.2, 0.65, body),
    box(0, 1.2 + 2.6 * big, 0.3, 2.7 * big, 5.2 * big, 0.75, body),
    box(-0.6, 1 + 4.2 * big, 1.05, 1.2, 1.5, 0.42, GLASS, { taper: 0.3 }), box(0.75, 1 + 4.2 * big, 1.05, 0.16, 0.16, 0.16, 0xe08a10, { glow: 3 }),
    ...lamps(1 * big, 1.24 + 5.2 * big, 1.18, 0.6),
  ],
  // For a turboprop, whose belly is lower than that: a bar, and a small tractor ahead of the nose.
  bartug: (body) => [
    box(0, 1.9, 0.3, 0.14, 3.6, 0.12, 0xc9a21a), ...axles(1.8, 4.6, 6.7),
    box(0, 5.6, 0.3, 1.8, 3.7, 0.75, body), box(0, 5.3, 1.05, 1.5, 1.5, 0.85, GLASS, { taper: 0.3 }),
    box(0, 5.3, 1.9, 0.18, 0.18, 0.16, 0xe08a10, { glow: 3 }), ...lamps(0.65, 7.48, 3.72, 0.6),
  ],
  loader: (body, { sill = 2.3 } = {}) => {
    // The belt, from knee height behind to the sill of the hold in front.
    const rise = Math.asin(Math.min(0.7, (sill - 0.85) / (LOADER_M + 0.2)));
    const mid = 0.85 + Math.sin(rise) * (LOADER_M / 2);
    return [
      ...axles(1.9, -1.8, 1.3), box(0, -0.35, 0.35, 2, 4.9, 0.4, body), box(-0.75, -1.2, 0.75, 0.5, 1.1, 0.75, GLASS, { taper: 0.2 }),
      box(0.3, 0, mid, 0.95, LOADER_M, 0.16, DARK, { pitch: rise / DEG }), box(-0.22, 0, mid, 0.08, LOADER_M, 0.26, body, { pitch: rise / DEG }), box(0.82, 0, mid, 0.08, LOADER_M, 0.26, body, { pitch: rise / DEG }),
      ...lamps(0.8, 2.12, -2.82, 0.5),
    ];
  },
  tractor: (body) => [
    ...axles(1.4, -0.9, 0.9), box(0, 0, 0.35, 1.45, 2.9, 0.55, body), box(0, -0.35, 0.9, 1.3, 1.2, 0.8, GLASS, { taper: 0.25 }), box(0, -0.4, 1.7, 1.4, 1.3, 0.07, body),
    ...lamps(0.5, 1.47, -1.47, 0.6),
  ],
  cart: (body, { load = 0 } = {}) => [
    ...axles(1.3, -0.9, 0.9), box(0, 0, 0.45, 1.5, 2.8, 0.12, STEEL), box(0, 1.65, 0.45, 0.1, 0.6, 0.1, DARK),
    box(0, -1.36, 0.57, 1.5, 0.06, 1.15, STEEL), box(0, 1.36, 0.57, 1.5, 0.06, 1.15, STEEL), box(0, 0, 1.72, 1.55, 2.85, 0.07, body),
    ...[[-0.8, 0x2b3a55, 0.62], [-0.1, 0x5a2a2a, 0.8], [0.7, 0x26282b, 0.55]].slice(0, load).map(([y, c, h]) => box(0, y, 0.57, 1.2, 0.62, h, c)),
  ],
  fuel: (body) => [
    ...axles(2.3, -2.9, -1.8, 2.6), box(0, 0, 0.5, 1.1, 7.8, 0.3, DARK),
    box(0, 2.95, 0.5, 2.35, 1.9, 0.75, body), box(0, 2.95, 1.25, 2.25, 1.8, 0.95, GLASS, { taper: 0.45 }), box(0, 2.75, 2.2, 2.2, 1.35, 0.06, body),
    box(0, -1.05, 0.8, 2.4, 5.7, 1.1, 0xdfe2e4), box(0, -1.05, 1.9, 1.7, 5.7, 0.45, 0xdfe2e4), box(0, -1.05, 1.25, 2.44, 5.5, 0.22, body), ...lamps(0.95, 3.92, -3.93, 0.7),
  ],
  power: (body) => [
    ...axles(1.3, -0.8, 0.8), box(0, 0, 0.4, 1.4, 2.7, 1.05, body), box(0, 0.5, 0.75, 1.44, 1, 0.45, DARK), box(0, 1.75, 0.45, 0.1, 0.9, 0.1, DARK),
  ],
  // Its box up against the door behind the cockpit, on the scissors.
  caterer: (body, { door = 3.3 } = {}) => [
    ...axles(2.3, -2.6, 2.4), box(0, 0, 0.5, 1.1, 7.2, 0.3, DARK),
    // It backs up to the door: its cab is the end away from the aeroplane.
    box(0, 2.6, 0.5, 2.3, 1.8, 0.75, body), box(0, 2.6, 1.25, 2.2, 1.7, 0.9, GLASS, { taper: 0.4 }),
    box(-0.8, -0.9, 0.8, 0.14, 2.6, door - 0.8, STEEL), box(0.8, -0.9, 0.8, 0.14, 2.6, door - 0.8, STEEL),
    box(0, -0.95, door, 2.4, 5.4, 2.1, 0xe6e8ea), box(0, -0.95, door + 0.75, 2.44, 5.2, 0.4, body), ...lamps(0.95, 3.52, -3.5, 0.65),
  ],
};
const PAINT = [0xe9ebec, 0xe3b51c, 0xdfe2e4, 0xd97a1c, 0x2f6fb3];
const paintOf = (seed) => PAINT[Math.floor(hash('gse', seed) * PAINT.length) % PAINT.length];

/** A place in the frame of a stand, on the globe, with the height of the ground there. */
export function onGlobe(stand, { x, y, heading }) {
  const { origin, slope } = stand;
  return { ...offset(origin, y, x), heading: origin.course + heading, h: (origin.h ?? 0) + (slope ? slope[0] * x + slope[1] * y : 0) };
}
/** The three points that say how a stand slopes, for the terrain to be asked at; `h` is written on them. */
export const slopePoints = (origin) => [[0, 0], [14, 0], [0, 16]].map(([x, y]) => ({ ...offset(origin, y, x), fine: true }));
export function slopeOf([middle, right, ahead]) {
  const ok = [middle.h, right.h, ahead.h].every(Number.isFinite);
  const grade = (rise, run) => Math.max(-0.04, Math.min(0.04, rise / run));
  return ok ? [grade(right.h - middle.h, 14), grade(ahead.h - middle.h, 16)] : null;
}

/** The share of the airliners on their stands that somebody is working on. */
export const working = (hour) => (hour >= 5.5 && hour < 22.5 ? 0.75 : 0.25);

/**
 * What stands round an aeroplane that only stands there, settled once.
 * @param {object} c  from aerodrome.js `standing`
 */
export function still(c, share) {
  const m = measures(c.type);
  if (!m) return [];
  const w = ways(m, m.stand);
  const seed = c.sign ?? c.id;
  const busy = hash('busy', seed) < share;
  const u = (k) => hash(k, seed);
  const out = parkedSet(w, homes(m.stand), busy, m, seed);
  if (!busy || u('fuel') > 0.6) out.splice(out.findIndex((v) => v.kind === 'fuel') >>> 0, 1);
  // Its lifted box stands where the others wait, so only while they work.
  if (busy && !m.prop && u('cater') < 0.4) out.push({ kind: 'caterer', x: m.hull + 3.75, y: 14 * m.size, heading: 90, door: 3.25 * m.size, paint: paintOf(`c${seed}`) });
  return out;
}
/** All of it at rest, at work or waiting. */
function parkedSet(w, h, busy, m, seed) {
  const paint = paintOf(seed);
  const out = [];
  const put = (kind, p, more = {}) => out.push({ kind, ...p, paint, ...more });
  put('loader', along(w.loader, busy ? w.loader.length : 0), { sill: m.sill });
  const s = busy ? w.train.out.length : TRAIN_FROM;
  for (let k = 0; k < 3; k += 1) put(k ? 'cart' : 'tractor', along(w.train.out, s - k * CART_M), { load: k ? Math.floor(hash('bags', seed, k) * 4) : 0 });
  if (w.fuel) put('fuel', along(w.fuel, busy ? w.fuel.length : 0), { paint: paintOf(`f${seed}`) });
  put('power', { x: h.power[0], y: h.power[1], heading: 0 });
  return out;
}

/** The way home for the tug, from the aeroplane it has pushed: round its wing on the side of the stand. */
export function wayHome(stand, craft, m, home) {
  const plane = { lat: craft.lat, lon: craft.lon, course: craft.heading };
  const side = place(plane, stand.origin).right < 0 ? -1 : 1;
  const wide = side * (m.half + 5);
  const there = [[0, m.wheel], [0, m.wheel + 7], [wide * 0.4, m.wheel + 12], [wide, m.wheel + 5], [wide, -8]]
    .map(([x, y]) => { const p = place(stand.origin, offset(plane, y, x)); return [p.right, p.along]; });
  return trail([...there, [1, -4], [0.5, home[1] - 4], [home[0] + 3.4, home[1] + 1.4], home]);
}

/**
 * The stands of the moving traffic, with what belongs to them.
 *
 * @param {object[]} stands  the simulator's: `spot`, `at`, `out`, `taken`
 * @param {(craft: object) => boolean} [serves]  whether this one is worked on, by craft
 */
export function createApron(stands, serves = () => true) {
  const all = [];
  for (const s of stands) {
    const size = standSize(s.at.pitch);
    if (!size) continue;
    const course = wrap(on(s.out, 3).heading + 180);
    const h = homes(size);
    all.push({
      stand: s, size, h, paint: paintOf(s.ref || `${s.spot.lat}`), origin: { lat: s.spot.lat, lon: s.spot.lon, course, h: 0 }, slope: null,
      craft: null, since: 0, kind: 'tug', big: size > 1.2 ? 1.3 : 1,
      m: null, w: null, u: { loader: drive(), train: drive(), fuel: drive(), tug: drive() }, home: null,
    });
  }
  let first = true;

  function step(one, dt) {
    const taken = one.stand.taken;
    const c = taken && (taken.phase === 'parked' || taken.phase === 'push') ? taken : null;
    if (c !== one.craft) {
      one.craft = c;
      one.since = 0;
      if (c) {
        one.m = measures(c.type);
        one.w = ways(one.m, one.size);
        one.serve = Boolean(one.w) && serves(c);
        // A tug still on its way from the last one is simply there.
        one.home = null;
        if (one.m) one.kind = one.m.prop ? 'bartug' : 'tug';
        for (const d of Object.values(one.u)) Object.assign(d, drive());
      }
    }
    one.since += dt;
    const { u, w } = one;
    if (w) {
      const work = Boolean(c) && one.serve && c.phase === 'parked' && (first || one.since > CHOCKS_S);
      move(u.loader, work, w.loader.length, dt, first);
      if (w.fuel) move(u.fuel, work, w.fuel.length, dt, first);
      // Round: out along one way and home along the other.
      const t = u.train;
      if (work && !t.home) move(t, true, w.train.out.length - TRAIN_FROM, dt, first);
      else if (!work && (t.home || t.s > 0)) {
        // Turned round before it had got there: it drives on to the end first.
        if (!t.home) { move(t, true, w.train.out.length - TRAIN_FROM, dt); if (t.s >= w.train.out.length - TRAIN_FROM) { t.home = true; t.s = 0; t.v = 0; } }
        else { move(t, true, w.train.back.length, dt); if (t.s >= w.train.back.length) Object.assign(t, drive()); }
      }
      if (c?.phase === 'push' && one.m) {
        const { s: gone, since } = c;
        if (gone >= c.reach) one.done = (one.done ?? 0) + dt; else one.done = 0;
        // Hooked on before it moves; found in the middle of a push, it already is.
        move(u.tug, true, w.tug.length, dt, gone > 0);
        if (one.done > UNHOOK_S && !one.home) { one.home = wayHome(one, c, one.m, one.h.tug); one.homeH = Number.isFinite(c.ground) ? c.ground : null; one.back = drive(); }
      } else if (!c && !one.home && u.tug.s > 0) Object.assign(u.tug, drive());
    }
    if (one.home) {
      move(one.back, true, one.home.length, dt, false, TUG_DRIVE);
      if (one.back.s >= one.home.length) { one.home = null; Object.assign(u.tug, drive()); one.done = 0; }
    }
    one.moving = Boolean(one.home) || c?.phase === 'push' || Object.values(u).some((d) => d.v > 0);
  }

  /** Everything on this stand, now, as { kind, lat, lon, heading, h } and what the shape wants to know. */
  function vehicles(one) {
    const { u, w, m, h, craft: c } = one;
    const out = [];
    const put = (kind, p, more = {}) => out.push({ kind, paint: one.paint, ...more, ...onGlobe(one, p) });
    if (w) {
      put('loader', along(w.loader, u.loader.s), { sill: m.sill });
      const line = u.train.home ? w.train.back : w.train.out;
      // On the first metres of the way home the carts are still on the way out.
      const at = (s) => (u.train.home && s < 0 ? along(w.train.out, w.train.out.length + s) : along(line, s));
      const s = u.train.home ? u.train.s : TRAIN_FROM + u.train.s;
      for (let k = 0; k < 3; k += 1) put(k ? 'cart' : 'tractor', at(s - k * CART_M), { load: k ? Math.floor(hash('bags', one.paint, k, one.stand.ref) * 4) : 0 });
      if (w.fuel) put('fuel', along(w.fuel, u.fuel.s), { paint: paintOf(`f${one.stand.ref}`) });
      else put('fuel', { x: h.fuel, y: h.y, heading: 180 }, { paint: paintOf(`f${one.stand.ref}`) });
    } else {
      put('loader', { x: h.loader, y: h.y, heading: 180 });
      for (let k = 0; k < 3; k += 1) put(k ? 'cart' : 'tractor', { x: h.train, y: h.y + (k - 1) * CART_M, heading: 180 }, { load: 0 });
      put('fuel', { x: h.fuel, y: h.y, heading: 180 }, { paint: paintOf(`f${one.stand.ref}`) });
    }
    put('power', { x: h.power[0], y: h.power[1], heading: 0 });
    const tug = { big: one.big };
    if (one.home) {
      const at = onGlobe(one, along(one.home, one.back.s));
      const f = one.back.s / one.home.length;
      out.push({ kind: one.kind, paint: one.paint, ...tug, ...at, h: one.homeH === null ? at.h : one.homeH + (at.h - one.homeH) * f });
    } else if (c?.phase === 'push' && c.s > 0 && m && w) {
      // On the nose wheel, wherever that has got to.
      out.push({ kind: one.kind, paint: one.paint, ...tug, ...offset({ lat: c.lat, lon: c.lon, course: c.heading }, m.wheel), heading: c.heading, h: Number.isFinite(c.ground) ? c.ground : one.origin.h });
    } else {
      // It drives up backwards.
      const p = w ? along(w.tug, u.tug.s) : along(trail([h.tug, [-2.6, h.tug[1] + 1.4]]), 0);
      put(one.kind, { ...p, heading: p.heading + 180 }, tug);
    }
    return out;
  }

  return {
    stands: all,
    vehicles,
    update(dt) {
      // In steps, so that eight times the speed drives the same way.
      for (let left = Math.min(dt, 20); left > 1e-6 || first;) {
        const h = Math.min(0.25, left);
        for (const one of all) step(one, h);
        first = false;
        left -= h;
      }
    },
  };
}

const drive = () => ({ s: 0, v: 0, home: false });
/** Along its way to the end of it, or back to the start; `at once` when nobody has seen it yet. */
function move(d, there, length, dt, atOnce = false, most = DRIVE) {
  if (atOnce) { d.s = there ? length : 0; d.v = 0; return; }
  const left = there ? length - d.s : d.s;
  if (left <= 0) { d.v = 0; return; }
  d.v = Math.min(most, d.v + GAIN * dt, Math.sqrt(2 * GAIN * left) + 0.25);
  d.s = there ? Math.min(length, d.s + d.v * dt) : Math.max(0, d.s - d.v * dt);
  if (d.s === (there ? length : 0)) d.v = 0;
}
export { TRAIN_FROM };
