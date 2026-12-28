// The last twenty-six kilometres at somebody else's airport.
//
// traffic.js flies a route as a point on a great circle and tower.js flies
// the field you are at. Between them was a hole: within twenty-five
// kilometres of every other airport an aeroplane was "the field's", and no
// field was there to fly it, so it was taken out of the sky. From Le Bourget
// that is the whole of Charles de Gaulle, eight kilometres away, and Orly;
// from London City it is Heathrow. The sky was fullest far from the airports
// and empty around them, which is the wrong way round.
//
// This file flies that last stretch. An arrival is taken over where the great
// circle would have dropped it and brought in the way tower.js brings its
// own in — straight in, by a base leg or down the downwind, on the runway the
// wind gives — down three degrees to the threshold, and along the runway
// until it is slow. A departure rolls from the other parallel if there is
// one, climbs on runway heading, turns, and is on the great circle at the
// speed and height the sky expects by the time the sky takes over.
//
// The one thing a controller adds is kept: a runway belongs to one aeroplane
// at a time. Arrivals are ninety seconds apart over a threshold and are
// slowed or hurried to fit (up to a quarter slower, 8 % faster);
// departures go in the gaps. What does not fit is not flown here at all, and
// leaves the sky where it always did.
//
// No Cesium and no clock of its own: heights are above the threshold, and
// traffic.js puts that on the ground. scripts/test-terminal.mjs flies a day
// of Paris and Heathrow with it and counts.
import { fillet, inbound, offset, place } from './aerodrome.js';
import { windRunways } from './approach.js';
import { along, courseDeg, cruiseLevel, flown, hash, profileFt, secondsAt, speedAt, FLOOR_ABOVE_FT } from './movements.js';

const DEG = Math.PI / 180;
const FT = 0.3048;
const G = 9.81;
const wrap = (deg) => ((((deg + 180) % 360) + 360) % 360) - 180;
const mix = (a, b, t) => a + (b - a) * t;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const smooth = (x) => { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t); };

/** Where the sky hands an aeroplane over, in km from the field: the reach of an approach in aerodrome.js. */
export const TERMINAL_KM = 26;
/** A route shorter than this is all climb and descent; it keeps to the sky. */
export const MIN_ROUTE_KM = 80;
// The shortest runway an airliner is brought to, and a turboprop.
const RUNWAY_M = { jet: 1400, prop: 900 };
// Seconds between two uses of one runway, by what the first and the second are.
export const GAP_S = { LL: 90, TT: 80, LT: 60, TL: 70 };
// How much slower or faster than the book an arrival may be flown to fit, and a departure.
const K_ARRIVAL = [0.92, 1.25];
const K_DEPARTURE = [0.85, 1.3];
const TAN_GLIDE = Math.tan(3 * DEG);
const AIM_M = 290; // the glide path meets the runway this far past the threshold
const ROTATE = 75; // m/s
const CLIMB_SPEED = 128; // 250 knots, the most below ten thousand feet
const SLOW = 12; // m/s, off the runway
const STEP = 250;
const TAILWIND_KT = 5; // more than this on the runway in use and the field turns round
const LINED_UP_S = 25; // a departure stands on the runway this long before it rolls
// How long after the sky lets an arrival go it can still be on its way in,
// and how long before the sky takes a departure over it can already be rolling.
const ARRIVAL_S = 1500;
const DEPARTURE_S = 900;

/** The runways a field is using in this wind: one list to land on, one to leave from. */
export function fieldRunways(field, report, shortestM = RUNWAY_M.jet) {
  const rows = windRunways(field, report, shortestM).filter((row) => row.usable);
  if (!rows.length) return null;
  const first = rows[0].end;
  const seen = new Set();
  const parallels = rows
    .map((row) => row.end)
    .filter((end) => Math.abs(wrap(end.course - first.course)) < 12 && !seen.has(end.pair) && seen.add(end.pair))
    .map((end) => ({ end, right: place(first, end).right }))
    .sort((a, b) => a.right - b.right)
    .map((item) => item.end);
  if (parallels.length === 1) return { landing: parallels, departing: parallels };
  // One to land on and one to leave from, as tower.js has it; with three or
  // four, every other one across the field.
  if (parallels.length === 2) return { landing: [first], departing: parallels.filter((end) => end !== first) };
  return { landing: parallels.filter((_, i) => i % 2 === 0), departing: parallels.filter((_, i) => i % 2 === 1) };
}

/**
 * The runways of a list that somebody at this point is given: with two or
 * more side by side, the one on the side it is on, so that nobody crosses
 * the other runway's traffic to get to theirs; from straight ahead or
 * behind, any of them.
 */
function onItsSide(ends, point) {
  if (ends.length < 2) return ends;
  const right = place(ends[ends.length >> 1], point).right;
  if (Math.abs(right) < 4000) return ends;
  return [right > 0 ? ends[ends.length - 1] : ends[0]];
}

/** A point of a filleted path, this far along it. */
function onPath(way, s, hint = 1) {
  const d = clamp(s, 0, way.length);
  let i = clamp(hint, 1, way.pts.length - 1);
  while (i > 1 && way.at[i - 1] > d) i -= 1;
  while (i < way.pts.length - 1 && way.at[i] < d) i += 1;
  const a = way.pts[i - 1]; const b = way.pts[i];
  const t = way.at[i] > way.at[i - 1] ? (d - way.at[i - 1]) / (way.at[i] - way.at[i - 1]) : 0;
  const towards = (j) => (j < 1 || j >= way.pts.length ? null
    : Math.atan2(way.pts[j].x - way.pts[j - 1].x, way.pts[j].y - way.pts[j - 1].y) / DEG);
  const here = towards(i);
  const other = t < 0.5 ? towards(i - 1) : towards(i + 1);
  return {
    x: mix(a.x, b.x, t), y: mix(a.y, b.y, t), k: b.k, i,
    // Turning smoothly from the middle of one piece to the middle of the next.
    heading: here + (other === null ? 0 : wrap(other - here) * Math.abs(t - 0.5)),
  };
}

/** Seconds along a path as two sums, so that the time at any pace k is A + k·B. */
function clock(length, pace) {
  const s = [0]; const A = [0]; const B = [0];
  for (let d = 0; d < length - 1e-6;) {
    const step = Math.min(STEP, length - d);
    const [a, b] = pace(d + step / 2);
    d += step;
    s.push(d); A.push(A[A.length - 1] + a * step); B.push(B[B.length - 1] + b * step);
  }
  return { s, A, B, a: A[A.length - 1], b: B[B.length - 1] };
}
/** How far along after this many seconds at pace k, and how fast there. */
function reached({ s, A, B }, k, seconds) {
  let lo = 0; let hi = s.length - 1;
  if (seconds >= A[hi] + k * B[hi]) return { s: s[hi], speed: (s[hi] - s[hi - 1]) / ((A[hi] - A[hi - 1]) + k * (B[hi] - B[hi - 1])) };
  while (hi - lo > 1) {
    const midpoint = (lo + hi) >> 1;
    if (A[midpoint] + k * B[midpoint] <= seconds) lo = midpoint; else hi = midpoint;
  }
  const t0 = A[lo] + k * B[lo]; const t1 = A[hi] + k * B[hi];
  return { s: mix(s[lo], s[hi], t1 > t0 ? (seconds - t0) / (t1 - t0) : 0), speed: (s[hi] - s[lo]) / Math.max(1e-6, t1 - t0) };
}

/**
 * The way in to one runway from the point the sky lets go at.
 *
 * @param end    the runway end, from approachEnds()
 * @param entry  { lat, lon, heading } where the great circle is left, and the way it points there
 * @param speed  m/s, what the sky was flying it at
 */
export function arrivalPath(end, entry, speed) {
  const at = place(end, entry);
  // The shape aerodrome.js vectors its own arrivals on — straight in from
  // within forty degrees of the final, else to the base turn on the side it
  // comes from, by the downwind when it comes from beyond the field — but
  // begun where this aeroplane really is: the sky lets go 26 km from the
  // middle of the field, and at Schiphol that is 20 km from one threshold
  // and 31 from another.
  const e = { x: at.right, y: at.along };
  const side = e.x >= 0 ? 6000 : -6000;
  const corners = [e];
  if (Math.abs(Math.atan2(e.x, -e.y) / DEG) < 40) corners.push({ x: 0, y: Math.max(-16000, e.y * 0.7) });
  else {
    if (e.y >= -11000) corners.push({ x: side, y: clamp(e.y, -9000, end.lengthM + 6000) });
    corners.push({ x: side, y: -15000 }, { x: 0, y: -11000 });
  }
  corners.push({ x: 0, y: 0 });
  // From the sky's speed to the approach's over the first twelve kilometres;
  // only the approach's part of it stretches when a controller says "reduce".
  const legs = corners.slice(1).map((c, i) => Math.hypot(c.x - corners[i].x, c.y - corners[i].y));
  const total = legs.reduce((sum, leg) => sum + leg, 0);
  const slowing = Math.min(12000, total * 0.5);
  const pace = (s, length) => {
    const w = smooth(s / slowing);
    return [(1 - w) / speed, w / inbound(length - s)];
  };
  // Each corner as wide as the speed there wants at twenty-five degrees.
  let flown = 0;
  const radii = corners.map((_, i) => {
    if (i === 0 || i === corners.length - 1) return 0;
    flown += legs[i - 1];
    const [a, b] = pace(flown, total);
    return (1 / (a + b)) ** 2 / (G * Math.tan(25 * DEG));
  });
  const way = fillet(corners, radii);
  const time = clock(way.length, (s) => pace(s, way.length));
  return { end, way, time, turnIn: wrap(entry.heading - end.course - onPath(way, 0).heading) };
}

/**
 * The way out from one runway to the point the sky takes over at.
 *
 * @param end    the runway end taken off from
 * @param exit   { lat, lon, heading } where the great circle is joined
 * @param speed  m/s, what the sky will fly it at
 */
export function departurePath(end, exit, speed) {
  const roll = Math.min(1800, end.lengthM * 0.6);
  const p = place(end, exit);
  const P = { x: p.right, y: p.along };
  const out = (exit.heading - end.course) * DEG;
  // On the great circle for the last ten kilometres, so it is joined pointing along it.
  const Q = { x: P.x - Math.sin(out) * 10000, y: P.y - Math.cos(out) * 10000 };
  const up = { x: 0, y: roll + 5500 };
  const corners = [{ x: 0, y: 0 }, up];
  const radii = [0, 1800];
  // Somewhere behind: a turn to the side it is on first, not a pivot.
  if (Math.abs(Math.atan2(Q.x, Q.y - up.y) / DEG) > 100) {
    corners.push({ x: (Q.x || P.x) >= 0 ? 7000 : -7000, y: up.y + 3500 });
    radii.push(2700);
  }
  corners.push(Q, P);
  radii.push(3500, 0);
  const way = fillet(corners, radii);
  const air = way.length - roll;
  const time = clock(air, (d) => {
    const w = smooth((d - (air - 6000)) / 6000);
    // Off the ground at the speed it rotated at, whatever pace it is given after.
    const u = smooth(d / 3000);
    const book = (1 - w) / mix(ROTATE, CLIMB_SPEED, clamp(d / 20000, 0, 1));
    return [w / speed + (1 - u) * book, u * book];
  });
  return { end, way, time, roll, air, rollS: (2 * roll) / ROTATE };
}

/** The times in [lo, hi] that keep every gap on a runway, the nearest to `want` first. */
export function slots(events, kind, want, lo, hi) {
  const fits = (t) => events.every((e) => (e.t <= t ? t - e.t >= GAP_S[e.kind + kind] - 1e-6 : e.t - t >= GAP_S[kind + e.kind] - 1e-6));
  const tries = [want, ...events.flatMap((e) => [e.t + GAP_S[e.kind + kind], e.t - GAP_S[kind + e.kind]])];
  // And a few in between, for when it is not the runway that is in the way.
  for (let d = 20; d <= 100; d += 20) tries.push(want + d, want - d);
  return [...new Set(tries.filter((t) => t >= lo && t <= hi && fits(t)))].sort((p, q) => Math.abs(p - want) - Math.abs(q - want));
}
/** The best of them, or null. */
export const slot = (...args) => slots(...args)[0] ?? null;

// Two in the air nearer than this, at heights closer than this, are too close.
const APART_M = 2200;
const APART_UP_M = 220;
const PROBE_S = 10;
const MOST_TRIES = 6;

/**
 * @param {object} o
 * @param {(ident: string, lat: number, lon: number) => object|null|undefined} o.fieldOf
 *   the airfield with its runways; undefined while the index is not there yet
 * @param {() => object|null} o.report  the wind
 */
export function createTerminal({ fieldOf, report = () => null }) {
  const fields = new Map(); // ident to { field, using } or null
  const strips = new Map(); // "ident/pair" to the uses of that runway, [{ t, kind, key }]
  const records = new Map(); // "a|d index/n" to what was decided about that flight
  const paths = new Map();
  const flying = new Map(); // ident to the records booked at that field
  let last = null;

  function reset() { strips.clear(); records.clear(); flying.clear(); }

  /** Knots of wind from behind on this runway. */
  function tailwind(end) {
    const wind = report();
    if (!wind || !Number.isFinite(wind.windKt) || !Number.isFinite(wind.windDeg)) return 0;
    return -wind.windKt * Math.cos((wind.windDeg - end.course) * DEG);
  }

  /** The runways in use at a field for this kind of aeroplane, or null. */
  function runways(row, kind) {
    const ident = row[0];
    let known = fields.get(ident);
    if (known === undefined) {
      const field = fieldOf(ident, row[1], row[2]);
      if (field === undefined) return null; // not known yet; ask again
      known = field ? { field, using: null } : null;
      fields.set(ident, known);
    }
    if (!known) return null;
    const turned = known.using?.jet && tailwind(known.using.jet.landing[0]) > TAILWIND_KT;
    if (turned) {
      // The wind has gone round: the field turns, and everybody on their way
      // in to it is planned again.
      for (const [key, record] of records) if (record.ident === ident) records.delete(key);
      for (const key of strips.keys()) if (key.startsWith(`${ident}/`)) strips.delete(key);
      flying.delete(ident);
    }
    if (!known.using || turned) {
      const jet = fieldRunways(known.field, report(), RUNWAY_M.jet);
      // A turboprop goes where the jets go when the jets have somewhere to go.
      known.using = { jet, prop: jet ?? fieldRunways(known.field, report(), RUNWAY_M.prop) };
    }
    return known.using[kind === 'turboprop' || kind === 'light' ? 'prop' : 'jet'];
  }

  const stripOf = (end) => {
    const key = `${end.ident}/${end.pair}`;
    if (!strips.has(key)) strips.set(key, []);
    return strips.get(key);
  };

  function pathFor(kind, entry, end, make) {
    const key = `${kind}${entry.index}/${end.pair}${end.low ? 'l' : 'h'}`;
    let path = paths.get(key);
    if (!path) {
      if (paths.size > 600) paths.clear();
      path = make();
      paths.set(key, path);
    }
    return path;
  }

  /**
   * Whether this one, flown like this, keeps clear of everybody already
   * planned at its field. Looked at every ten seconds of the time they are
   * both there. Side by side on two parallel runways is not too close, and
   * neither is anybody on the ground.
   */
  function clear(mine) {
    for (const other of flying.get(mine.ident) ?? []) {
      const from = Math.max(mine.begins, other.begins);
      const to = Math.min(mine.ends, other.ends);
      for (let t = from; t <= to; t += PROBE_S) {
        const a = state(mine, t);
        const b = state(other, t);
        if (!a || !b || a.ground || b.ground || Math.abs(a.agl - b.agl) > APART_UP_M) continue;
        if (a.straight && b.straight && a.end.pair !== b.end.pair) continue;
        const north = (a.lat - b.lat) * 111320;
        const east = (a.lon - b.lon) * 111320 * Math.cos(a.lat * DEG);
        if (north * north + east * east < APART_M * APART_M) return false;
      }
    }
    return true;
  }

  /**
   * The runway and the time that fit this flight best, booked; or null.
   *
   * @param plan (end) => { want, lo, hi, make(t) }: when it would use that
   *   runway by the book, how far that can be moved, and the flight as it
   *   would be flown for a given time
   */
  function book(kind, ends, plan) {
    let best = null;
    for (const end of ends) {
      const p = plan(end);
      for (const t of slots(stripOf(end), kind, p.want, p.lo, p.hi).slice(0, MOST_TRIES)) {
        if (best && Math.abs(t - p.want) >= best.off) break;
        const record = p.make(t);
        if (!clear(record)) continue;
        best = { record, t, off: Math.abs(t - p.want) };
        break;
      }
    }
    if (!best) return null;
    const { record } = best;
    stripOf(record.end).push({ t: best.t, kind, key: record.key });
    if (!flying.has(record.ident)) flying.set(record.ident, []);
    flying.get(record.ident).push(record);
    return record;
  }

  /**
   * Everybody on this route who is in the last stretch at either end, now.
   *
   * @param table  the route table
   * @param entry  from routeSchedule()
   * @param now    seconds, the traffic's clock
   * @param ends   { from: boolean, to: boolean } which ends to fly at all
   */
  function flightsOn(table, entry, now, ends = { from: true, to: true }) {
    const out = [];
    if (entry.km < MIN_ROUTE_KM) return out;
    // A clock that has been set, not run: everything decided is void.
    if (last !== null && Math.abs(now - last) > 600) reset();
    last = now;
    const { period, offset: first, km, route } = entry;
    const from = table.airports[route[1]];
    const to = table.airports[route[2]];
    const gone = TERMINAL_KM / km;
    const floorFt = Math.max(from[3], to[3]) + FLOOR_ABOVE_FT;
    const point = (f) => {
      const [lat, lon] = along(from[1], from[2], to[1], to[2], f);
      const ahead = along(from[1], from[2], to[1], to[2], f + 0.002);
      return { lat, lon, heading: courseDeg(lat, lon, ahead[0], ahead[1]) };
    };

    if (ends.to) {
      const handed = first + secondsAt(entry, 1 - gone); // when candidate 0 is let go by the sky
      for (let n = Math.ceil((now - ARRIVAL_S - handed) / period); n <= Math.floor((now - handed) / period); n += 1) {
        const key = `a${entry.index}/${n}`;
        let record = records.get(key);
        if (record === undefined) {
          record = null;
          const using = flown(table, entry, n) ? runways(to, entry.kind) : null;
          // Kept for as long as this loop can ask about it: forgotten sooner,
          // it would be planned a second time and land twice.
          const t0 = handed + n * period;
          const forget = t0 + ARRIVAL_S + 60;
          if (using) {
            const entryPoint = point(1 - gone);
            const top = cruiseLevel(km, entry.course, entry.kind, hash('l', entry.index, n), floorFt);
            // Above the threshold, where the sky had it.
            const height = (end) => Math.max(300, (profileFt(km - TERMINAL_KM, TERMINAL_KM, top, from[3], to[3]) - end.elevFt) * FT);
            record = book('L', onItsSide(using.landing, entryPoint), (end) => {
              const path = pathFor('a', entry, end, () => arrivalPath(end, entryPoint, speedAt(entry, 1 - gone)));
              const at = (k) => t0 + path.time.a + k * path.time.b;
              return {
                want: at(1), lo: at(K_ARRIVAL[0]), hi: at(K_ARRIVAL[1]),
                make: (t) => ({
                  arrival: true, key, ident: to[0], entry, n, end, path, t0, k: (t - t0 - path.time.a) / path.time.b,
                  agl: height(end), begins: t0, ends: t, until: t + 120, forget,
                }),
              };
            });
          }
          records.set(key, record ?? { ident: to[0], forget });
          record = records.get(key);
        }
        if (record.arrival && now < record.until) out.push(record);
      }
    }

    if (ends.from) {
      const joins = first + secondsAt(entry, gone); // when candidate 0 is taken over by the sky
      for (let n = Math.ceil((now - joins) / period); n <= Math.floor((now + DEPARTURE_S - joins) / period); n += 1) {
        const key = `d${entry.index}/${n}`;
        let record = records.get(key);
        if (record === undefined) {
          record = null;
          const using = flown(table, entry, n) ? runways(from, entry.kind) : null;
          const t1 = joins + n * period;
          if (using) {
            const exitPoint = point(gone);
            const top = cruiseLevel(km, entry.course, entry.kind, hash('l', entry.index, n), floorFt);
            const height = (end) => Math.max(300, (profileFt(TERMINAL_KM, km - TERMINAL_KM, top, from[3], to[3]) - end.elevFt) * FT);
            record = book('T', onItsSide(using.departing, exitPoint), (end) => {
              const path = pathFor('d', entry, end, () => departurePath(end, exitPoint, speedAt(entry, gone)));
              const at = (k) => t1 - path.rollS - path.time.a - k * path.time.b;
              return {
                want: at(1), lo: at(K_DEPARTURE[1]), hi: at(K_DEPARTURE[0]),
                make: (t) => ({
                  arrival: false, key, ident: from[0], entry, n, end, path, t1, t0: t,
                  k: (t1 - t - path.rollS - path.time.a) / path.time.b,
                  agl: height(end), begins: t, ends: t1, until: t1, forget: t1 + 60,
                }),
              };
            });
          }
          records.set(key, record ?? { ident: from[0], forget: t1 + 60 });
          record = records.get(key);
        }
        if (record.arrival === false && now >= record.t0 - LINED_UP_S && now < record.until) out.push(record);
      }
    }
    return out;
  }

  /**
   * Where one of them is. Heights are above its runway's threshold.
   *
   * @returns null when it is not there (not lined up yet, or off the runway)
   */
  function state(record, now) {
    const { end, path, k } = record;
    let s; let speed; let agl; let pitch; let ground = false; let ease = 1; let extra = 0;
    let slope = 0; // metres up per metre along
    if (record.arrival) {
      const t = now - record.t0;
      const L = path.way.length;
      const airborne = path.time.a + k * path.time.b;
      if (t < 0) return null;
      if (t < airborne) {
        ({ s, speed } = reached(path.time, k, t));
        // Level at the height the sky had it until the glide path comes down
        // to meet it; or, let go above the glide path (a runway that points
        // at where it came from), down onto it over the first half.
        const high = record.agl / ((L + AIM_M) * TAN_GLIDE);
        const glide = (d) => (L - d + AIM_M) * TAN_GLIDE * (high > 1 ? 1 + (high - 1) * (1 - smooth(d / (L * 0.5))) : 1);
        agl = Math.min(record.agl, glide(s));
        slope = (Math.min(record.agl, glide(s + 20)) - agl) / 20;
        ease = smooth(s / 5000);
        extra = path.turnIn * (1 - smooth(s / 2500));
        // Nose up down the glide path, as an airliner with its flaps out is.
        pitch = Math.atan(slope) / DEG + 4 * smooth((14000 - (L - s)) / 6000);
      } else {
        // Over the threshold at fifty feet, down at the aiming point, and
        // then as slow as the runway asks for.
        const v0 = inbound(0) / k;
        const stop = Math.max(AIM_M + 300, Math.min(end.lengthM - 150, AIM_M + (v0 * v0 - SLOW * SLOW) / (2 * 1.7)));
        const brake = (v0 * v0 - SLOW * SLOW) / (2 * (stop - AIM_M));
        const tr = t - airborne;
        const flare = AIM_M / v0;
        let y;
        if (tr < flare) { y = v0 * tr; speed = v0; agl = AIM_M * TAN_GLIDE * (1 - tr / flare) ** 2; pitch = 5; } else {
          const tb = tr - flare;
          if (tb >= (v0 - SLOW) / brake) return null;
          y = AIM_M + v0 * tb - 0.5 * brake * tb * tb; speed = v0 - brake * tb; agl = 0; ground = true;
          pitch = 5 * Math.max(0, 1 - tb / 4);
        }
        const p = offset(end, y);
        return { lat: p.lat, lon: p.lon, agl, along: y, heading: end.course, pitch, bank: 0, speed, vs: 0, ground, ease: 1, end, straight: true, out: null };
      }
    } else {
      const t = now - record.t0;
      if (t < -LINED_UP_S || now >= record.t1) return null;
      if (t < path.rollS) {
        const tr = Math.max(0, t);
        const a = ROTATE / path.rollS;
        const y = 0.5 * a * tr * tr;
        const p = offset(end, y);
        // The nose comes up in the last three seconds of the roll.
        return { lat: p.lat, lon: p.lon, agl: 0, along: y, heading: end.course, pitch: 9 * smooth((tr - path.rollS + 3) / 3), bank: 0, speed: a * tr, vs: 0, ground: true, ease: 1, end, straight: true, out: null };
      }
      const at = reached(path.time, k, t - path.rollS);
      s = path.roll + at.s; speed = at.speed;
      // Steeper first, as a climb is, and at the sky's height when the sky takes it.
      const x = at.s / path.air;
      agl = record.agl * (x + 0.5 * x * (1 - x));
      slope = (record.agl / path.air) * (1.5 - x);
      ease = 1 - smooth((at.s - (path.air - 5000)) / 5000);
      pitch = Math.atan(slope) / DEG + 6 * (1 - smooth(at.s / 9000));
    }
    const here = onPath(path.way, s, record.hint);
    record.hint = here.i;
    const p = offset(end, here.y, here.x);
    return {
      lat: p.lat, lon: p.lon, agl,
      // Metres down the runway while it is over it, for the ground under the wheels.
      along: Math.abs(here.x) < 100 && here.y > -50 && here.y < end.lengthM + 50 ? here.y : null,
      heading: (((end.course + here.heading + extra) % 360) + 360) % 360,
      pitch,
      // Rolled the way the turn needs: positive is right wing down.
      bank: clamp(Math.atan((speed * speed * here.k) / G) / DEG, -30, 30),
      speed, vs: slope * speed, ground, ease, end,
      // Metres still to fly to the threshold, for an arrival.
      out: record.arrival ? path.way.length - s : null,
      // On the runway's own line: down the final, or not yet turned after take-off.
      straight: record.arrival ? path.way.length - s < 10500 : s - path.roll < 2500,
    };
  }

  /** Forgets what is over. Asked now and then, not every frame. */
  function tidy(now) {
    for (const [key, record] of records) if (record.forget < now) records.delete(key);
    for (const [ident, list] of flying) {
      const kept = list.filter((record) => record.until >= now - 60);
      if (kept.length) flying.set(ident, kept); else flying.delete(ident);
    }
    for (const [key, events] of strips) {
      const kept = events.filter((e) => e.t > now - 300);
      if (kept.length) strips.set(key, kept); else strips.delete(key);
    }
  }

  return { flightsOn, state, tidy, reset, runways };
}
