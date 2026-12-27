// The other aeroplanes at the field: who lands, who taxis, who waits.
//
// traffic.js fills the sky with airliners on their way somewhere else. This
// is the part you share a runway with. Aircraft stand on the stands that
// OpenStreetMap has, are pushed back, taxi along its taxiways to the holding
// point, wait for a gap and go; others come down the glide path to the same
// threshold you would use, slow down, leave at an exit that is ahead of them
// and roll to a stand somebody has left.
//
// One rule holds it together, and it is the one a controller has: a runway
// belongs to one aeroplane at a time. You are one of them.
//
// No Cesium and no clock of its own, so scripts/test-aerodrome.mjs can run an
// hour of a busy field in a second and count the times two were on it.
import { dijkstra, metres } from './ground.js';

const M = 111320;
const DEG = Math.PI / 180;
const FT = 0.3048;
const KT = 0.514444;
const wrap = (deg) => ((((deg + 180) % 360) + 360) % 360) - 180;
const mix = (a, b, t) => a + (b - a) * t;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

const TAXI = 8.5; // m/s, about sixteen knots
const MOST_STANDS = 60;
const GAP_M = 30; // nose to tail on a taxiway, on top of a fuselage
const GIVE_UP_S = 420; // longer than anybody waits for a one-way zone; then it goes anyway
const GIVE_WAY_M = 45; // where to wait for somebody coming the other way
const SPACING_S = 110; // between two arrivals over the threshold
// On a runway that is landed on and taken off from, the gap behind an
// arrival that a departure waiting at the hold needs: the one in front off
// the runway, two minutes clear to line up and roll.
const DEPARTURE_GAP_S = 200;
const MOST_STRETCH_S = 300; // the most an arrival is vectored out of its way to fit in behind the last
const LINE_UP_S = 120; // the least time to the next arrival that a departure lines up in
const PUSH_LOOK_M = 700; // how far ahead of a taxiing aeroplane a push is held for it
const PUSH_CLEAR_M = 60; // and how close to the push counts as in the way
const PUSH_S = 90; // about how long a push takes, tug off included
const G = 9.81;

/** Anything small enough to fly a circuit rather than be vectored. */
const light = (type) => /^(CNJ|CN|BE)/.test(String(type ?? ''));

/**
 * Speed on the way in, by how far there is still to fly: two hundred knots
 * out at the entry, a hundred and forty on a ten-mile final, a hundred and
 * thirty over the fence. Light aircraft fly the same shape at six tenths of
 * it. Because the speed depends on nothing but the distance left, two of the
 * same kind on the same profile can never overtake each other.
 */
export const inbound = (out, scale = 1) => scale * (out < 10000
  ? mix(68, 75, clamp((out - 2000) / 8000, 0, 1))
  : mix(75, 105, clamp((out - 10000) / 15000, 0, 1)));
/** Seconds from this far out to the threshold, on that profile. */
function eta(out, scale = 1) {
  let t = 0;
  for (let d = 0; d < out; d += 250) t += Math.min(250, out - d) / inbound(d + 125, scale);
  return t;
}

/**
 * The way in from wherever an arrival comes from, made of the runway alone.
 *
 * Seen from the threshold, somebody behind the final within forty degrees of
 * it is given a straight-in; somebody off to one side flies to that side's
 * base turn; anybody else joins the downwind on the side they come from and
 * flies it down past the field. Airliners do it on vectors, ten kilometres
 * out and six to the side; a light aircraft flies the circuit, a mile and a
 * half out and under a mile to the side. Every corner is an arc at
 * twenty-five degrees of bank, so the turn is one a pilot would fly.
 *
 * Returns points in metres, x to the right of the runway and y along it from
 * the threshold, with the curvature of the stretch that ends at each one.
 */
export function approachRoute(end, from, small) {
  const join = small ? 2400 : 11000; // where the final begins
  const side = small ? 1400 : 6000; // how far out the downwind is
  const base = join + (small ? 700 : 4000); // where the base turn is
  const reach = small ? 9000 : 26000; // where it comes in from
  const rel = wrap(from - end.course - 180); // 0 is straight behind the final
  const e = { x: Math.sin(rel * DEG) * -reach, y: -Math.cos(rel * DEG) * reach };
  // Which side it is on, and the side of the runway the circuit is flown on.
  const s = e.x >= 0 ? 1 : -1;
  const corners = [e];
  let kind = 'straight';
  if (Math.abs(rel) < 40) corners.push({ x: 0, y: -(join + 5000 * (small ? 0.3 : 1)) });
  else {
    kind = e.y < -base + (small ? 1200 : 4000) ? 'base' : 'downwind';
    // At least a few kilometres of downwind, so the turns onto it and off it
    // each have room.
    if (kind === 'downwind') corners.push({ x: s * side, y: clamp(e.y, -base + (small ? 1500 : 6000), end.lengthM + (small ? 1200 : 6000)) });
    corners.push({ x: s * side, y: -base });
    corners.push({ x: 0, y: -join });
  }
  corners.push({ x: 0, y: 0 });
  // Each corner as wide as the speed there wants at twenty-five degrees.
  let left = 0;
  const radii = corners.map(() => 0);
  for (let i = corners.length - 2; i >= 0; i -= 1) {
    left += Math.hypot(corners[i + 1].x - corners[i].x, corners[i + 1].y - corners[i].y);
    const v = inbound(left, small ? 0.62 : 1);
    radii[i] = (v * v) / (G * Math.tan(25 * DEG));
  }
  return { kind, ...fillet(corners, radii) };
}

// The one airliner model is 35.2 m from tip to tip, and tower.js draws it at
// one of four sizes; these are the same four, so that what is planned here
// is as wide as what is drawn there.
const SPAN_M = 35.2;
const drawnSize = (type) => (/^(7[4-8]|33|34|35|38)/.test(type ?? '') ? 1.55 : light(type) ? 0.46
  : /^(DH|AT|ER|CR|E7|E9|SF)/.test(type ?? '') ? 0.8 : 1);
/** Tip to tip, as drawn. */
export const spanOf = (type) => SPAN_M * drawnSize(String(type ?? ''));
// The room a stand has to have for each of the four, narrowest first: the
// span and three metres, and for a widebody the 7.5 m that code E asks for
// and a little, which also keeps it off a stand built for an A321.
const ROOM_M = [0.46, 0.8, 1, 1.55].map((size) => SPAN_M * size + (size > 1 ? 7.5 : 3));
const TIP_M = 3; // the least air between two wingtips
const SAME_STAND_M = 10; // one stand drawn twice
const SAME_NAME_M = 60; // and the same stand drawn as two lead-in lines

/**
 * The aeroplanes that are simply there: the rest of the apron.
 *
 * The traffic above moves between sixty stands at most, because every one of
 * them needs a way out and a way in and somebody to give way to. Schiphol
 * has four hundred and has ninety aeroplanes on them at noon; with only the
 * moving ones drawn, a pier is a row of empty gates with one aeroplane
 * somewhere along it. These are the others. They do not move, so they cost
 * nothing to decide: who they are and where they stand is settled once.
 *
 * Who: the field's own timetable, through the same `name` the traffic uses,
 * so the tails on the stands are the airlines that fly here.
 *
 * Where: on a stand that has the room. How much room a stand has is how far
 * it is to the next one, as ground.js measures it — but OpenStreetMap often
 * draws one stand as two lead-in lines with the same name twenty metres
 * apart, and measured between those two a gate for an A321 reads as a
 * bizjet's. So stands of one name within sixty metres are one stand first.
 * An aeroplane goes on the snuggest kind of stand it fits, a widebody never
 * on a narrow one, nothing where its wing would be within three metres of
 * a neighbour's, and nothing in reach of a stand the moving traffic uses.
 * A stand on its own in a corner has no neighbour to measure against and
 * takes nothing bigger than a narrowbody.
 *
 * Which first: the stands nearest the middle of all of them, with a good
 * deal of chance. The piers fill and the remote stands stay half empty,
 * which is the order a real field uses them in.
 *
 * @param {object[]} stands  ground.js stands: lat, lon, ref, heading, pitch
 * @param {object} o
 * @param {number} o.want     how many, at most
 * @param {() => object} o.name   the next aeroplane: sign, airline, type
 * @param {object[]} [o.clear]    places to stay clear of: the stands in use
 */
export function standing(stands, { want, name, random = Math.random, clear = [] }) {
  if (!(want >= 1) || !stands?.length || !name) return [];
  const lat0 = stands[0].lat;
  const flat = (p) => ({ x: (p.lon - stands[0].lon) * M * Math.cos(lat0 * DEG), y: (p.lat - lat0) * M });
  const apart = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const sites = [];
  for (const stand of stands) {
    if (!Number.isFinite(stand.lat + stand.lon + stand.heading)) continue;
    const one = { ...flat(stand), stand, ref: String(stand.ref ?? '').trim(), room: Infinity };
    if (sites.some((o) => { const d = apart(o, one); return d < SAME_STAND_M || (one.ref && o.ref === one.ref && d < SAME_NAME_M); })) continue;
    sites.push(one);
  }
  for (const a of sites) {
    for (const b of sites) if (a !== b) a.room = Math.min(a.room, apart(a, b));
    if (a.stand.pitch == null) a.room = Math.min(a.room, ROOM_M[3] - 1);
  }
  const mid = { x: sites.reduce((sum, s) => sum + s.x, 0) / sites.length, y: sites.reduce((sum, s) => sum + s.y, 0) / sites.length };
  for (const s of sites) s.order = apart(s, mid) * (0.4 + random());
  sites.sort((a, b) => a.order - b.order);
  const busy = clear.map((p) => ({ ...flat(p), span: SPAN_M }));
  const made = [];
  // A few more draws than aeroplanes wanted: a field's third 747 in a row
  // may find its two wide stands taken, and the next name is an A320.
  for (let tries = Math.ceil(want * 1.5) + 4; tries > 0 && made.length < want; tries -= 1) {
    const who = name();
    const span = spanOf(who.type);
    const kind = ROOM_M.findIndex((room) => room > span);
    const fits = (s, most) => !s.taken && s.room >= ROOM_M[kind] && s.room < most
      && busy.every((o) => apart(o, s) >= (o.span + span) / 2 + TIP_M);
    const site = sites.find((s) => fits(s, ROOM_M[kind + 1] ?? Infinity)) ?? sites.find((s) => fits(s, Infinity));
    if (!site) continue;
    site.taken = true;
    busy.push({ x: site.x, y: site.y, span });
    made.push({
      id: `s${made.length}`, phase: 'parked', ...who, span, lat: site.stand.lat, lon: site.stand.lon,
      // Nose in, as the ones that move are parked: against the way out.
      heading: wrap(site.stand.heading + 180), alt: 0, pitch: 0, bank: 0, gear: 1, speed: 0, stand: { ref: site.ref },
    });
  }
  return made;
}

/**
 * The same way in, begun further out along its first leg: what vectoring an
 * arrival out of its way does, seen from the field. Long enough to take this
 * many seconds more on the inbound profile; everything inside the entry is
 * the route as it was, turns and all.
 */
export function stretched(way, seconds, scale = 1) {
  if (!(seconds > 0) || way.pts.length < 2) return way;
  let d = 0;
  for (let t = 0; t < seconds - 1e-6;) {
    const v = inbound(way.length + d + 125, scale);
    const step = Math.min(250, (seconds - t) * v);
    t += step / v; d += step;
  }
  const [a, b] = way.pts;
  const l = Math.hypot(a.x - b.x, a.y - b.y) || 1;
  const first = { x: a.x + ((a.x - b.x) / l) * d, y: a.y + ((a.y - b.y) / l) * d, k: 0 };
  return { ...way, pts: [first, ...way.pts], at: [0, ...way.at.map((x) => x + d)], length: way.length + d };
}

/** A polyline with every corner rounded into an arc, as dense points. */
export function fillet(corners, radii) {
  const pts = [{ x: corners[0].x, y: corners[0].y, k: 0 }];
  for (let i = 1; i < corners.length - 1; i += 1) {
    const [a, p, b] = [corners[i - 1], corners[i], corners[i + 1]];
    const la = Math.hypot(p.x - a.x, p.y - a.y); const lb = Math.hypot(b.x - p.x, b.y - p.y);
    const u = { x: (p.x - a.x) / la, y: (p.y - a.y) / la }; const w = { x: (b.x - p.x) / lb, y: (b.y - p.y) / lb };
    const turn = wrap((Math.atan2(w.x, w.y) - Math.atan2(u.x, u.y)) / DEG) * DEG; // + is to the right
    if (Math.abs(turn) < 0.5 * DEG) { pts.push({ x: p.x, y: p.y, k: 0 }); continue; }
    // As tight as the legs allow, and never tighter than asked.
    const t = Math.min(radii[i] * Math.tan(Math.abs(turn) / 2), la * 0.5, lb * 0.5);
    const r = t / Math.tan(Math.abs(turn) / 2);
    const start = { x: p.x - u.x * t, y: p.y - u.y * t };
    const n = turn > 0 ? { x: u.y, y: -u.x } : { x: -u.y, y: u.x };
    const centre = { x: start.x + n.x * r, y: start.y + n.y * r };
    const phi = Math.atan2(start.x - centre.x, start.y - centre.y);
    pts.push({ ...start, k: 0 });
    const steps = Math.ceil(Math.abs(turn) / (2 * DEG));
    for (let j = 1; j <= steps; j += 1) {
      const f = phi + (turn * j) / steps;
      pts.push({ x: centre.x + r * Math.sin(f), y: centre.y + r * Math.cos(f), k: Math.sign(turn) / r });
    }
  }
  const last = corners[corners.length - 1];
  pts.push({ x: last.x, y: last.y, k: 0 });
  const at = [0];
  for (let i = 1; i < pts.length; i += 1) at.push(at[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  return { pts, at, length: at[at.length - 1] };
}

const bearingOf = (a, b) => Math.atan2((b.lon - a.lon) * Math.cos(a.lat * DEG), b.lat - a.lat) / DEG;

/** A point some metres down a runway from a threshold, and to its right. */
export const offset = (end, along, right = 0) => {
  const c = end.course * DEG;
  return {
    lat: end.lat + (Math.cos(c) * along - Math.sin(c) * right) / M,
    lon: end.lon + (Math.sin(c) * along + Math.cos(c) * right) / (M * Math.cos(end.lat * DEG)),
  };
};
/** The reverse: how far past the threshold, and how far right of the line. */
export const place = (end, p) => {
  const c = end.course * DEG;
  const n = (p.lat - end.lat) * M;
  const e = (p.lon - end.lon) * M * Math.cos(end.lat * DEG);
  return { along: n * Math.cos(c) + e * Math.sin(c), right: e * Math.cos(c) - n * Math.sin(c) };
};

/** Corners cut twice, so that nobody pivots on a node. */
function soften(points) {
  let out = points;
  for (let k = 0; k < 2; k += 1) {
    const next = [out[0]];
    for (let i = 0; i + 1 < out.length; i += 1) {
      const a = out[i]; const b = out[i + 1];
      const t = Math.min(0.25, 14 / Math.max(1, metres(a, b)));
      for (const f of [t, 1 - t]) next.push({ lat: mix(a.lat, b.lat, f), lon: mix(a.lon, b.lon, f), h: mix(a.h, b.h, f) });
    }
    next.push(out[out.length - 1]);
    out = next;
  }
  return out;
}

/** A line to run along, with its distances worked out once. */
export function track(points) {
  const line = soften(points.filter((p, i) => i === 0 || metres(p, points[i - 1]) > 0.5));
  const at = [0];
  for (let i = 1; i < line.length; i += 1) at.push(at[i - 1] + metres(line[i - 1], line[i]));
  return { line, at, length: at[at.length - 1] };
}
/**
 * The stretches of taxiway a track runs over, node to node, each with the
 * part of the track it is and the one-way zone it belongs to, if any.
 */
function lane(made, points, number, zoneOf) {
  const raw = [0];
  for (let i = 1; i < points.length; i += 1) raw.push(raw[i - 1] + metres(points[i - 1], points[i]));
  const k = raw[raw.length - 1] > 0 ? made.length / raw[raw.length - 1] : 1;
  made.edges = [];
  for (let i = 1; i < points.length; i += 1) {
    if (raw[i] - raw[i - 1] < 0.5) continue;
    const a = number(points[i - 1]); const b = number(points[i]);
    made.edges.push({ from: raw[i - 1] * k, to: raw[i] * k, zone: zoneOf(a, b) });
  }
  return made;
}
export function on({ line, at, length }, s) {
  const d = clamp(s, 0, length);
  let i = 1;
  while (i < line.length - 1 && at[i] < d) i += 1;
  const t = at[i] > at[i - 1] ? (d - at[i - 1]) / (at[i] - at[i - 1]) : 0;
  const a = line[i - 1]; const b = line[i];
  return {
    lat: mix(a.lat, b.lat, t), lon: mix(a.lon, b.lon, t), heading: bearingOf(a, b),
    h: Number.isFinite(a.h) && Number.isFinite(b.h) ? mix(a.h, b.h, t) : null,
  };
}

/**
 * @param {object} o
 * @param {object} o.landing    the end in use, from approachEnds()
 * @param {object[]} o.departures  ends to take off from, best first. The first
 *   that can be taxied to is used: nobody has ever departed from 18R at
 *   Schiphol, because there is no way to get to that end of it.
 * @param {object|null} o.graph the ground, from groundAt(); null flies only
 * @param {number|(ahead: number) => number} o.perHour  movements an hour; or
 *   what it is this many seconds from now, for a field whose day goes by
 * @param {number} o.parked     the most aeroplanes on the stands at the start
 * @param {() => number} o.random
 * @param {(kind: string, craft: object, extra?: object) => void} o.say
 * @param {() => object} o.name  a callsign for the next aeroplane
 */
export function createAerodrome({ landing, departures = [landing], graph = null, perHour = 24, parked = 22, random = Math.random, say = () => {}, name }) {
  const crafts = [];
  let serial = 0;
  let clock = 0;
  /**
   * Seconds until this many average gaps between two arrivals (or two
   * departures) have gone by. At a steady rate that is a multiplication; for
   * a day that goes by it is walked in five-minute steps, so that a gap
   * drawn at two in the morning ends when the first bank of the day begins
   * rather than forty hours later.
   */
  const gap = (need) => {
    if (typeof perHour !== 'function') return (7200 / perHour) * need;
    let t = 0;
    let left = need;
    while (t < 86400) {
      const step = (Math.max(0, perHour(t)) / 7200) * 300;
      if (step >= left) return t + (left / step) * 300;
      left -= step;
      t += 300;
    }
    return t;
  };
  // Something soon at a steady field, which is what the tests fly; somewhere
  // within the first gap at a real one, which at Lilongwe can be an hour.
  let nextArrival = typeof perHour === 'function' ? gap(random()) : 25 + random() * 40;
  let nextDeparture = typeof perHour === 'function' ? gap(random()) : 20 + random() * 30;
  let playerOn = null; // 'runway' | 'final' | null
  let playerOut = Infinity; // metres to the threshold, if on final
  let playerCleared = false;
  const used = new Set(); // every point somebody may roll over
  let departing = departures[0] ?? landing;
  let routes = null;
  for (const end of graph?.taxiways ? departures : []) {
    departing = end;
    routes = plan();
    if (routes) break;
    used.clear();
  }
  if (!routes) departing = departures[0] ?? landing;
  const same = landing.pair === departing.pair;

  /** Every way in and out, once: from the hold to each stand and back. */
  function plan() {
    // Taxiing down the runway is legal in the graph and wrong on a busy
    // field, so that is made expensive rather than impossible: some small
    // fields have no other way.
    const adj = new Map();
    for (const [id, list] of graph.adj) {
      adj.set(id, list.map((e) => (graph.onRunway.has(id) && graph.onRunway.has(e.to) ? { to: e.to, cost: e.cost * 12 } : e)));
    }
    const dear = { adj };
    const near = (p, ids) => {
      let best = null;
      for (const id of ids) {
        const d = metres(p, graph.nodes.get(id));
        if (!best || d < best.d) best = { d, id };
      }
      return best;
    };
    const taxi = [...graph.adj.keys()].filter((id) => !graph.onRunway.has(id));
    if (!taxi.length) return null;
    const wanted = String(departing.runway).toUpperCase();
    const start = offset(departing, 40);
    const holds = graph.holds
      .filter((h) => graph.adj.has(h.id) && (!h.runways.length || h.runways.includes(wanted)))
      .map((h) => ({ id: h.id, d: metres(h, start) })).filter((h) => h.d < 1400).sort((a, b) => a.d - b.d);
    // Without a mapped holding point: the nearest taxiway that is clear of it.
    const clearOf = taxi.filter((id) => {
      const p = place(departing, graph.nodes.get(id));
      return Math.abs(p.right) > 60 && Math.abs(p.right) < 480 && p.along > -200 && p.along < departing.lengthM / 2;
    });
    const hold = holds[0] ?? near(start, clearOf);
    if (!hold) return null;
    const out = dijkstra(dear, hold.id);
    // Every node gets a number, so that a line can say which stretches of
    // taxiway it runs over and in which direction.
    const numbers = new Map();
    const number = (p) => { let k = numbers.get(p); if (k === undefined) numbers.set(p, (k = numbers.size)); return k; };
    const both = (a, b) => (a < b ? `${a}-${b}` : `${b}-${a}`);
    const zones = new Map(); // stretch to zone
    const zoneOf = (a, b) => zones.get(both(a, b)) ?? -1;
    const drawn = []; // every line, as nodes, for finding the zones
    const walk = (prev, from) => {
      const path = [];
      for (let id = from; id !== undefined; id = prev.get(id)) path.push(graph.nodes.get(id));
      return path;
    };
    const stands = [];
    const reach = taxi.filter((id) => out.cost.has(id));
    // A big field has four hundred stands and nobody can see them all. Every
    // so many of them, so that each pier has its share.
    const every = Math.max(1, graph.stands.length / MOST_STANDS);
    const some = graph.stands.filter((_, i) => Math.floor(i / every) !== Math.floor((i - 1) / every));
    // The line a stand uses is only drawn when somebody needs it.
    const lazily = (stand, key, points) => {
      points.forEach((p) => used.add(p));
      drawn.push({ key, points });
      let made = null;
      Object.defineProperty(stand, key, { get: () => (made ??= lane(track(points), points, number, zoneOf)) });
    };
    for (const stand of some) {
      const via = out.cost.has(stand.id) ? { id: stand.id, d: 0 } : near(stand, reach);
      if (!via || via.d > 130) continue;
      if (stands.some((s) => metres(s.at, stand) < 42)) continue;
      const path = walk(out.prev, via.id);
      const spot = { lat: stand.lat, lon: stand.lon };
      if (via.d > 1) path.unshift(spot);
      if (path.length < 2) continue;
      const one = { at: stand, spot, ref: String(stand.ref ?? ''), via: via.id, taken: null, canArrive: false };
      lazily(one, 'out', path);
      stands.push(one);
    }
    if (!stands.length) return null;
    // The exits: taxiway nodes joined to the runway, far enough down it.
    const exits = [];
    for (const id of graph.onRunway) {
      const p = place(landing, graph.nodes.get(id));
      if (Math.abs(p.right) > 40 || p.along < 1150 || p.along > landing.lengthM - 20) continue;
      if (graph.adj.get(id)?.some((e) => !graph.onRunway.has(e.to))) exits.push({ id, along: p.along });
    }
    exits.sort((a, b) => a.along - b.along);
    const exit = exits.find((e) => e.along > 1500) ?? exits[exits.length - 1] ?? null;
    if (exit) {
      const back = dijkstra(dear, exit.id);
      for (const stand of stands) {
        if (!back.cost.has(stand.via)) continue;
        const path = walk(back.prev, stand.via).reverse();
        if (metres(path[path.length - 1], stand.at) > 1) path.push(stand.spot);
        lazily(stand, 'in', path);
        stand.canArrive = true;
      }
    }
    // The one-way zones: every stretch that some arrival drives one way and
    // some departure the other, joined into one zone where they touch or
    // come within eighty metres of each other — so that nobody can wait for
    // a zone while still standing in the last one.
    const seen = { in: new Set(), out: new Set() };
    for (const { key, points } of drawn) {
      for (let i = 1; i < points.length; i += 1) seen[key].add(`${number(points[i - 1])}>${number(points[i])}`);
    }
    const parent = new Map();
    const root = (n) => {
      while (parent.get(n) !== n) { parent.set(n, parent.get(parent.get(n))); n = parent.get(n); }
      return n;
    };
    const shared = [];
    for (const d of seen.in) {
      const [a, b] = d.split('>').map(Number);
      if (a === b || !seen.out.has(`${b}>${a}`) || zones.has(both(a, b))) continue;
      zones.set(both(a, b), -1);
      shared.push([a, b]);
      for (const n of [a, b]) if (!parent.has(n)) parent.set(n, n);
      parent.set(root(a), root(b));
    }
    // Near is looked up in eighty-metre squares, not between every two.
    const where = new Map([...numbers].map(([p, k]) => [k, p]));
    const square = (p) => [Math.floor((p.lat * M) / 80), Math.floor((p.lon * M * Math.cos(landing.lat * DEG)) / 80)];
    const grid = new Map();
    for (const n of parent.keys()) {
      const [i, j] = square(where.get(n));
      for (let di = -1; di <= 1; di += 1) {
        for (let dj = -1; dj <= 1; dj += 1) {
          for (const m of grid.get(`${i + di},${j + dj}`) ?? []) {
            if (root(m) !== root(n) && metres(where.get(m), where.get(n)) < 80) parent.set(root(m), root(n));
          }
        }
      }
      if (!grid.has(`${i},${j}`)) grid.set(`${i},${j}`, []);
      grid.get(`${i},${j}`).push(n);
    }
    for (const [a, b] of shared) zones.set(both(a, b), root(a));
    // From the hold round onto the centreline.
    const entry = [graph.nodes.get(hold.id), offset(departing, Math.max(30, place(departing, graph.nodes.get(hold.id)).along)), offset(departing, Math.max(30, place(departing, graph.nodes.get(hold.id)).along) + 90)];
    entry.forEach((p) => used.add(p));
    let lined = null;
    return { stands, exit, get lineUp() { return (lined ??= track(entry)); } };
  }

  const make = (phase, more) => {
    const craft = { id: (serial += 1), phase, since: clock, speed: 0, alt: 0, pitch: 0, gear: 1, bank: 0, ...(more.sign ? {} : name()), ...more };
    crafts.push(craft);
    return craft;
  };
  const enter = (craft, phase) => { craft.phase = phase; craft.since = clock; craft.claim = null; };
  const gone = (craft) => { if (craft.stand) craft.stand.taken = null; craft.dead = true; };

  // Half the stands are full when you arrive, which is what an apron is.
  if (routes) {
    for (const stand of routes.stands) {
      if (crafts.length >= parked) break;
      if (random() < 0.55) stand.taken = make('parked', { stand, until: 60 + random() * 1500 });
    }
  }

  // The stand the player has been sent to, if any: { spot, span }.
  let yours = null;
  /** A stand an arrival of this type may be given: free, and clear of yours by its own wing. */
  const open = (s, type) => !s.taken && s.canArrive
    && !(yours && metres(s.at, yours.spot) < (yours.span + spanOf(type)) / 2 + TIP_M);
  const holding = () => crafts.filter((c) => c.phase === 'hold').sort((a, b) => a.since - b.since);
  /** Who has the runway: rolling out, taking off, or lined up on it. */
  const using = (end) => crafts.find((c) => (['landing', 'lineup', 'ready', 'takeoff'].includes(c.phase)
    && (same || c.end.pair === end.pair)) || (c.phase === 'taxiIn' && onStrip(c))) ?? null;
  /** Off the runway it landed on, or not yet: an arrival waiting at its exit still has it. */
  const onStrip = (c) => c.s < 400 && Math.abs(place(landing, c).right) < landing.widthM / 2 + 30;
  const nextIn = () => crafts.filter((c) => c.phase === 'final').sort((a, b) => a.out - b.out)[0] ?? null;

  /** Where an arrival is on its way in, from how far it still has to go. */
  function fly(c, dt) {
    const way = c.route;
    if (!way || c.out <= 0) {
      Object.assign(c, offset(landing, -c.out), { heading: landing.course });
      c.bank = 0;
      return;
    }
    const s = clamp(way.length - c.out, 0, way.length);
    let i = c.ri ?? 1;
    while (i < way.pts.length - 1 && way.at[i] < s) i += 1;
    c.ri = i;
    const a = way.pts[i - 1]; const b = way.pts[i];
    const t = way.at[i] > way.at[i - 1] ? (s - way.at[i - 1]) / (way.at[i] - way.at[i - 1]) : 0;
    Object.assign(c, offset(landing, mix(a.y, b.y, t), mix(a.x, b.x, t)));
    // The heading turns smoothly from the middle of one piece to the next.
    const towards = (j) => (j < 1 || j >= way.pts.length ? null
      : Math.atan2(way.pts[j].x - way.pts[j - 1].x, way.pts[j].y - way.pts[j - 1].y) / DEG);
    const here = towards(i);
    const other = t < 0.5 ? towards(i - 1) : towards(i + 1);
    c.heading = landing.course + here + (other === null ? 0 : wrap(other - here) * Math.abs(t - 0.5));
    // Rolled into the turn the way the turn needs, at a few degrees a second.
    const bank = clamp(Math.atan((c.speed * c.speed * b.k) / G) / DEG, -30, 30);
    c.bank += clamp(bank - (c.bank ?? 0), -6 * dt, 6 * dt);
  }

  /** The next one-way zone on this one's way, and where on its line it begins. */
  function nextZone(c) {
    const e = c.path?.edges?.find((x) => x.to > c.s && x.zone >= 0);
    return e ? { zone: e.zone, at: e.from, out: c.path.edges.findLast((x) => x.zone === e.zone).to } : null;
  }

  /**
   * Who this one has to give way to before it enters a one-way zone, or null.
   *
   * Most fields have one taxiway beside the runway and everybody uses it,
   * arrivals one way and departures the other. A zone belongs to one
   * direction at a time: whoever has claimed it keeps it until through, and
   * the others wait short of it. Between the two, the arrival has it, since
   * it is coming off a runway that somebody else wants: a departure also
   * waits for an arrival that has not got there yet, or not landed yet, when
   * it would meet it inside. For a minute and a half: on a field with the
   * stands at one end and the holding point at the other the arrivals never
   * stop coming, so after that the departure is next: the arrivals still in
   * the zone finish, and the ones that have not got there yet wait for it.
   */
  function giveWay(c, zone) {
    const patient = (c.waiting ?? 0) < 90;
    const through = (nextZone(c).out - c.s) / TAXI + 30;
    for (const o of crafts) {
      if (o === c) continue;
      const taxiing = o.phase === 'taxiIn' || o.phase === 'taxiOut';
      if (taxiing && o.claim === zone && o.phase !== c.phase) return o.id;
      // A departure that has waited its minute and a half is next, and the
      // arrivals behind it let it through.
      if (taxiing && o.phase !== c.phase && o.yieldTo != null && (o.waiting ?? 0) >= 90 && c.phase === 'taxiIn' && nextZone(o)?.zone === zone) return o.id;
      if (!patient || c.phase !== 'taxiOut') continue;
      if (o.phase === 'taxiIn') {
        const n = nextZone(o);
        if (n?.zone === zone && n.at - o.s < 300) return o.id;
      } else if ((o.phase === 'final' || o.phase === 'landing') && o.stand?.canArrive) {
        const e = o.stand.in.edges.find((x) => x.zone === zone);
        const exit = routes?.exit?.along ?? landing.lengthM;
        const there = e && (o.phase === 'final' ? eta(o.out, o.scale) + exit / 30 : (exit - o.at) / 20) + e.from / TAXI;
        if (e && there < through) return o.id;
      }
    }
    return null;
  }

  /**
   * Whether this one is standing still for a reason that ends by itself: it
   * is giving way, at the holding point, lining up, or in a queue behind one
   * of those. A ring of aeroplanes each waiting for the next has no such
   * reason, and is left to the clock that breaks it.
   */
  function waitingTurn(o, depth = 0) {
    if (!o || depth > 8) return false;
    if (o.yieldTo != null || o.phase === 'hold' || o.phase === 'lineup') return true;
    return o.phase?.startsWith('taxi') ? waitingTurn(o.blocker, depth + 1) : false;
  }

  function step(c, dt) {
    const t = clock - c.since;
    if (c.phase === 'final') {
      c.speed = inbound(c.out, c.scale);
      c.out -= c.speed * dt;
      // On the glide path from wherever it is, and level until it meets it.
      const glide = Math.max(0, (c.out + 300) * Math.tan(3 * DEG));
      c.alt = Math.min(c.top, glide);
      c.pitch = c.alt < glide - 1 ? 1 : 2.5;
      fly(c, dt);
      if (c.out < 900 && !c.cleared && !c.around) {
        const busy = using(landing) ?? (playerOn === 'runway' ? 'player' : null);
        if (busy) {
          say('goAround', c, { busy }); c.around = true; enter(c, 'climb'); c.climb = 0; c.from = -c.out; c.end = landing;
          // Straight ahead on the runway's heading, and the stand is somebody else's.
          c.away = null; c.turn = 0;
          if (c.stand) { c.stand.taken = null; c.stand = null; }
          return;
        }
      }
      if (c.out < 5500 && !c.cleared && !using(landing) && playerOn !== 'runway' && nextIn() === c) {
        c.cleared = true;
        say('clearedLand', c);
      }
      // The flare: the last twenty metres take longer than the slope says.
      if (c.out < 60) { c.alt = Math.max(0, 19 * (1 - clamp((60 - c.out) / 400, 0, 1)) ** 2); c.pitch = 5; }
      if (c.out < -330) { c.alt = 0; c.at = -c.out; enter(c, 'landing'); }
      return;
    }
    if (c.phase === 'landing') {
      const exit = routes?.exit?.along ?? landing.lengthM - 60;
      const left = exit - c.at;
      const slow = left > 0 ? Math.max(8, Math.sqrt(64 + 2 * 1.7 * left)) : 8;
      c.speed = Math.max(8, Math.min(slow, c.speed - (c.speed > slow ? 2.4 : 0.9) * dt));
      c.at += c.speed * dt;
      c.pitch = Math.max(0, 4 - t * 1.6);
      Object.assign(c, offset(landing, c.at), { heading: landing.course });
      if (c.at >= exit) {
        if (!c.stand?.canArrive) {
          const free = routes?.stands.filter((s) => open(s, c.type)) ?? [];
          if (!free.length) { gone(c); return; }
          c.stand = free[Math.floor(random() * free.length)];
          c.stand.taken = c;
        }
        c.path = c.stand.in; c.s = 0;
        enter(c, 'taxiIn');
        say('vacated', c);
      }
      return;
    }
    if (c.phase === 'taxiIn' || c.phase === 'taxiOut') {
      const left = c.path.length - c.s;
      // Look a little ahead for the bend, and for whoever is in the way.
      const here = on(c.path, c.s); const ahead = on(c.path, c.s + 26);
      const bend = Math.abs(wrap(ahead.heading - here.heading));
      let want = Math.min(TAXI * (1 - clamp(bend / 110, 0, 0.6)), Math.sqrt(2 * 0.6 * Math.max(0, left)) + 0.35);
      // A one-way zone ahead: claim it, or wait short of it for whoever has it.
      const next = nextZone(c);
      // Kept until the last of that zone is behind, gaps included.
      if (c.claim != null && next?.zone !== c.claim) c.claim = null;
      c.yieldTo = null;
      if (next && c.claim !== next.zone && c.s > next.at - GIVE_WAY_M - 80) {
        c.yieldTo = (c.waiting ?? 0) < GIVE_UP_S ? giveWay(c, next.zone) : null;
        if (c.yieldTo === null) c.claim = next.zone;
      }
      if (c.yieldTo !== null) {
        c.waiting = (c.waiting ?? 0) + dt;
        want = Math.min(want, Math.sqrt(2 * 0.6 * Math.max(0, next.at - GIVE_WAY_M - c.s)));
      } else if (c.speed > 2) c.waiting = 0;
      const blocked = [...crafts, ...(player ? [player] : [])].find((o) => {
        if (o === c || o.alt > 20 || o.phase === 'final') return false;
        // Waiting short of a junction for somebody to go by is waiting off
        // to one side of whoever is going by — unless it is ahead of us on
        // our own way, facing where we are going.
        if (o.yieldTo && Math.abs(wrap((o.heading ?? 0) - here.heading)) > 60) return false;
        const d = metres(here, o);
        if (d > 95) return false;
        const off = Math.abs(wrap(bearingOf(here, o) - here.heading));
        if (off > 40) return false;
        // Two nose to nose would wait for ever; the lower number goes.
        const facing = Math.abs(wrap((o.heading ?? 0) - here.heading)) > 120;
        if (facing && o.id && o.id > c.id) return false;
        if (o.phase === 'parked' && d > 45) return false;
        return d < 40 + GAP_M;
      });
      // Queueing behind somebody who is waiting their turn is not being stuck,
      // and nor is the queue for the runway, however long: whoever is at its
      // head goes when the runway is free, and the third in line is not to
      // drive over the second.
      c.blocker = blocked ?? null;
      c.stuck = !blocked ? 0 : waitingTurn(blocked) ? c.stuck ?? 0 : (c.stuck ?? 0) + dt;
      if (blocked && c.stuck < 90) want = 0;
      c.speed += clamp(want - c.speed, -1.4 * dt, 0.6 * dt);
      c.s += Math.max(0, c.speed) * dt;
      const now = on(c.path, c.s);
      Object.assign(c, { lat: now.lat, lon: now.lon, alt: 0, pitch: 0 });
      c.heading += clamp(wrap(on(c.path, c.s + 9).heading - c.heading), -22 * dt, 22 * dt);
      if (left < 0.6) {
        c.speed = 0;
        if (c.phase === 'taxiIn') { enter(c, 'parked'); c.until = 420 + random() * 1500; } else { enter(c, 'hold'); say('atHold', c); }
      }
      return;
    }
    if (c.phase === 'parked') {
      // Nose in: facing against the way out.
      const out = c.stand.out;
      const h = wrap(on(out, 3).heading + 180);
      c.heading ??= h;
      if (!c.lat) Object.assign(c, { lat: c.stand.at.lat, lon: c.stand.at.lon });
      c.speed = 0; c.alt = 0; c.pitch = 0;
      return;
    }
    if (c.phase === 'push') {
      // Backwards behind the tug, and swung round to face the way out.
      c.s = Math.min(c.reach, c.s + 1.4 * dt);
      const now = on(c.stand.out, c.s);
      Object.assign(c, { lat: now.lat, lon: now.lon });
      const turn = clamp((c.s - c.reach * 0.45) / (c.reach * 0.55), 0, 1);
      c.heading = c.nose + wrap(on(c.stand.out, c.reach + 8).heading - c.nose) * turn;
      if (c.s >= c.reach && t > c.reach / 1.4 + 35) {
        c.path = c.stand.out; c.stand.taken = null; c.stand = null; c.speed = 0;
        enter(c, 'taxiOut');
        say('taxi', c);
      }
      return;
    }
    if (c.phase === 'lineup') {
      c.speed = Math.min(6, c.speed + 0.7 * dt);
      c.s += c.speed * dt;
      const now = on(routes.lineUp, c.s);
      Object.assign(c, { lat: now.lat, lon: now.lon });
      c.heading += clamp(wrap(on(routes.lineUp, c.s + 9).heading - c.heading), -25 * dt, 25 * dt);
      if (c.s >= routes.lineUp.length) { c.heading = departing.course; c.at = place(departing, c).along; c.speed = 0; enter(c, 'ready'); }
      return;
    }
    if (c.phase === 'ready') {
      const other = same ? nextIn() : null;
      const clear = !crafts.some((o) => o !== c && ((['landing', 'takeoff'].includes(o.phase) && (same || o.end.pair === departing.pair) && !(o.phase === 'takeoff' && o.alt > 60))
        // Nor under somebody who has just gone around.
        || (o.phase === 'climb' && o.around && o.climb < 5000)));
      if (clear && playerOn !== 'runway' && (t > 4 || (other && other.out < 6000))) { say('clearedTakeoff', c); enter(c, 'takeoff'); }
      return;
    }
    if (c.phase === 'takeoff') {
      if (t < 5) return;
      c.speed = Math.min(86, c.speed + 2.3 * dt);
      c.at += c.speed * dt;
      const flying = c.speed > 74;
      c.pitch = clamp(c.pitch + (flying ? 2.6 : -3) * dt, 0, 14);
      if (flying && c.pitch > 7) c.alt += c.speed * Math.sin((c.pitch - 4) * DEG) * dt;
      Object.assign(c, offset(departing, c.at), { heading: departing.course });
      if (c.alt > 130) { c.from = c.at; c.climb = 0; enter(c, 'climb'); say('airborne', c); }
      return;
    }
    if (c.phase === 'climb') {
      c.climb += c.speed * dt;
      c.speed = Math.min(125, c.speed + 0.9 * dt);
      c.pitch = clamp(c.pitch + 3 * dt, 0, 11);
      // "Climb to three thousand feet": kept a thousand feet under anybody
      // coming in within ten kilometres until clear of them, as a controller
      // would. Already level with them or above, it climbs on and away. Never
      // below a thousand feet, though: held at four hundred it would fly on
      // for kilometres just over the ground and never make its turn.
      let ceiling = Infinity;
      for (const o of crafts) {
        if (o.phase === 'final' && o.alt > c.alt + 150 && metres(o, c) < 10000) ceiling = Math.min(ceiling, Math.max(300, o.alt - 300));
      }
      if (c.alt < ceiling) c.alt = Math.min(Math.max(c.alt, ceiling), c.alt + c.speed * Math.sin(7.5 * DEG) * dt);
      if (t > 6) c.gear = 0;
      // Out along the runway to a thousand feet, then round to wherever it is
      // going: the destination's bearing when the route table knows it.
      const high = c.alt >= 300;
      const target = !high ? c.end.course : Number.isFinite(c.away) ? c.away : c.end.course + (c.turn ?? 0);
      const off = wrap(target - c.heading);
      c.bank = clamp(off * 1.2, -22, 22);
      c.heading += clamp(off, -2.2 * dt, 2.2 * dt);
      c.lat += (Math.cos(c.heading * DEG) * c.speed * dt) / M;
      c.lon += (Math.sin(c.heading * DEG) * c.speed * dt) / (M * Math.cos(c.lat * DEG));
      if (c.climb > 30000) gone(c);
    }
  }

  let player = null;

  /**
   * Down and not yet off the runway, or about to be: it will be taxiing in
   * before a push that began now is done.
   */
  const comingIn = (c) => (c.phase === 'landing' || (c.phase === 'final' && eta(c.out, c.scale) < PUSH_S)) && c.stand?.canArrive;
  /** Seconds until an arrival drives into one of these one-way zones, if it will. */
  function untilZone(c, zones) {
    const taxiing = c.phase === 'taxiIn';
    if (!taxiing && !(['final', 'landing'].includes(c.phase) && c.stand?.canArrive)) return Infinity;
    const s = taxiing ? c.s : 0;
    const e = (taxiing ? c.path : c.stand.in).edges.find((x) => x.to > s && zones.has(x.zone));
    if (!e) return Infinity;
    const exit = routes?.exit?.along ?? landing.lengthM;
    // The same reckoning as giveWay: down the glide path, off the runway, along the taxiway.
    const off = c.phase === 'final' ? eta(c.out, c.scale) + exit / 30 : c.phase === 'landing' ? (exit - c.at) / 20 : 0;
    return off + Math.max(0, e.from - s) / TAXI;
  }
  /** How far back a stand's aeroplane is pushed before it taxis. */
  const pushReach = (stand) => Math.min(70, stand.out.length * 0.4);
  /**
   * Where everybody moving on the ground will be in the next minute and a
   * half or so, which is how long a push takes: points every twenty metres
   * along the rest of the push, or the next seven hundred metres of taxiway.
   */
  function taxiing() {
    const ahead = [];
    for (const c of crafts) {
      const push = c.phase === 'push';
      const line = push ? c.stand.out : comingIn(c) ? c.stand.in : c.phase === 'taxiIn' || c.phase === 'taxiOut' ? c.path : null;
      if (!line) continue;
      const from = push || c.phase.startsWith('taxi') ? c.s : 0;
      const to = Math.min(line.length, push ? c.reach + 100 : from + PUSH_LOOK_M);
      for (let s = from; s <= to; s += 20) ahead.push(on(line, s));
    }
    // You, if you are taxiing; standing on your own stand is in nobody's way.
    if (player && player.speed > 1) ahead.push(player);
    return ahead;
  }
  /**
   * Whether a push from this stand would be into somebody's way: the stretch
   * the tail swings over and the first of the taxiway after it, against
   * where everybody else will be. Ground holds a push for traffic that is
   * about to pass behind the stand, not for traffic on the other side of
   * the apron, which is what lets a hub push one aeroplane while another
   * taxis in a pier away.
   */
  function inTheWay(stand, ahead) {
    const line = stand.out;
    // Nor onto a one-way stretch of taxiway, beginning just behind the stand,
    // that somebody coming in is about to drive the other way: it would wait
    // for them where the push ends, which is in their way. A stretch further
    // on has its own place to wait short of it, and somebody a few minutes
    // away gets there after this one is through.
    const zones = new Set(line.edges.filter((e) => e.zone >= 0 && e.from < pushReach(stand) + GIVE_WAY_M + 80 + PUSH_CLEAR_M).map((e) => e.zone));
    if (zones.size && crafts.some((c) => untilZone(c, zones) < PUSH_S + 60)) return true;
    const to = Math.min(line.length, pushReach(stand) + 40);
    for (let s = 0; s <= to; s += 15) {
      const p = on(line, s);
      if (ahead.some((q) => metres(p, q) < PUSH_CLEAR_M)) return true;
    }
    return false;
  }
  /**
   * How many may be on their way out at once, pushing, taxiing or at the
   * hold. Four on a field where the runway is a minute's taxi from the
   * stands; at Denver the way out is six kilometres, and four at a time
   * there is twelve departures an hour whatever the timetable says. So: as
   * many as the departures asked for keep busy over the average way out, with
   * half as many again for the bunching, and never more than ten.
   */
  let longWayOut = null;
  function outbound() {
    longWayOut ??= routes.stands.reduce((sum, s) => sum + s.out.length, 0) / routes.stands.length;
    const rate = Math.max(0, typeof perHour === 'function' ? perHour(0) : perHour) / 2;
    const busy = (rate / 3600) * (PUSH_S + longWayOut / (TAXI * 0.6));
    return clamp(Math.ceil(busy * 1.5), 4, 10);
  }
  let queued = null; // the next arrival, until there is room for it
  function control() {
    // Arrivals, from where they come from, each given room behind the last
    // one and round you: two minutes apart over the threshold. One whose way
    // in is shorter than the gap it has to fit into — a straight-in behind a
    // long downwind — is sequenced the way a controller would, by sending it
    // further out before it turns in, rather than held until the downwind is
    // nearly down; up to five minutes of that, and beyond it, it waits. A
    // light aircraft waits, as it always did.
    if (clock > nextArrival) {
      // Decided once and kept until there is room: asking again every twenty
      // seconds would let the long ways in through and never the short ones.
      if (!queued) {
        const who = name();
        const small = light(who.type);
        const from = Number.isFinite(who.away) ? who.away : random() * 360;
        queued = { who, small, scale: small ? 0.62 : 1, route: approachRoute(landing, from, small) };
      }
      const { who, small, scale, route } = queued;
      const when = eta(route.length, scale);
      // With somebody waiting to go from the same runway, room for them too.
      const spacing = same && crafts.some((c) => c.phase === 'hold' || c.phase === 'taxiOut') ? DEPARTURE_GAP_S : SPACING_S;
      let slot = when;
      for (const c of crafts) if (c.phase === 'final') slot = Math.max(slot, eta(c.out, c.scale) + spacing);
      if (playerOn === 'final') slot = Math.max(slot, playerOut / 70 + SPACING_S);
      // Not a light aircraft: its circuit begins nine kilometres out, and
      // sent further out it would be under the airliners on their final.
      const room = slot - when <= (small ? 0 : MOST_STRETCH_S);
      const free = routes ? routes.stands.filter((s) => open(s, who.type)) : [];
      if (room && (!routes || free.length)) {
        const way = stretched(route, slot - when, scale);
        const c = make('final', { ...who, out: way.length, route: way, scale, end: landing, top: small ? 460 : 1220, bank: 0 });
        // The stand is known before it lands, so ground knows where it will taxi.
        if (free.length) { c.stand = free[Math.floor(random() * free.length)]; c.stand.taken = c; }
        c.alt = Math.min(c.top, (c.out + 300) * Math.tan(3 * DEG));
        fly(c, 0);
        queued = null;
        say('inbound', c);
        nextArrival = clock + gap(0.6 + random() * 0.8);
      } else nextArrival = clock + 20;
    }
    if (routes && clock > nextDeparture) {
      const moving = crafts.filter((c) => ['push', 'taxiOut', 'hold'].includes(c.phase)).length;
      const most = outbound();
      const due = crafts.filter((c) => c.phase === 'parked' && clock - c.since > c.until * 0.15).sort((a, b) => (a.since + a.until) - (b.since + b.until));
      // Nobody is pushed into the way of somebody coming in: the first one
      // due whose push nobody will drive through, as ground would do it.
      const busy = moving < most && due.length ? taxiing() : [];
      const ready = moving < most ? due.find((c) => !inTheWay(c.stand, busy)) : null;
      const coming = moving < most && due.length > 0 && !ready;
      if (ready) {
        ready.nose = ready.heading; ready.s = 0; ready.reach = pushReach(ready.stand); ready.end = departing;
        ready.turn = (random() < 0.5 ? -1 : 1) * (30 + random() * 110);
        enter(ready, 'push');
        say('push', ready);
      }
      if (coming) nextDeparture = clock + 12;
      else nextDeparture = clock + gap(0.6 + random() * 0.8);
    }
    const first = holding()[0];
    if (first && !using(departing) && playerOn !== 'runway' && !playerCleared) {
      // Two minutes before the next one is over the fence: line up, roll, go.
      const next = same ? nextIn() : null;
      const inbound = Math.min(next ? eta(next.out, next.scale) : Infinity, same && playerOn === 'final' ? playerOut / 70 : Infinity);
      if (inbound > LINE_UP_S) { first.s = 0; enter(first, 'lineup'); say('lineUp', first); }
    }
  }

  return {
    get crafts() { return crafts; },
    get stands() { return routes?.stands ?? []; },
    /** Points to stand on the terrain; write `h` on them before the first update. */
    get points() { return [...used]; },
    landing, departing, same,
    /** What stands between somebody and the runway, for the tower to say. */
    conflict(end = departing) {
      const busy = using(end);
      if (busy) return { kind: 'runway', craft: busy };
      const next = same || end === landing ? nextIn() : null;
      return next && next.out < 6500 ? { kind: 'final', craft: next } : null;
    },
    /** How many are ahead of somebody this far out. */
    ahead: (out) => crafts.filter((c) => c.phase === 'final' && c.out < out),
    /** The tower has given you the runway: nobody else lines up. */
    hold(yes) { playerCleared = yes; },
    /**
     * The stand you have been sent to is yours: no arrival is given it, nor
     * one so close that its wing would reach yours. `null` gives it back.
     */
    reserve(spot, span = SPAN_M) { yours = spot ? { spot, span } : null; },
    get player() { return { on: playerOn, out: playerOut }; },

    /** @param {object|null} me  { lat, lon, aglM, onGround, heading } */
    update(dt, me = null) {
      player = me && me.onGround ? { lat: me.lat, lon: me.lon, alt: 0, heading: me.heading, speed: me.speed ?? 0, phase: 'player' } : null;
      playerOn = null; playerOut = Infinity;
      if (me) {
        for (const end of same ? [landing] : [landing, departing]) {
          const p = place(end, me);
          const strip = p.along > -80 && p.along < end.lengthM + 80 && Math.abs(p.right) < end.widthM / 2 + 12;
          if (strip && (me.aglM ?? 0) < 60) playerOn = 'runway';
        }
        const p = place(landing, me);
        if (!me.onGround && !playerOn && p.along < 0 && p.along > -30000 && Math.abs(p.right) < 400 - p.along * 0.22
          && Math.abs(wrap(me.heading - landing.course)) < 45 && me.aglM < 300 - p.along * 0.11) {
          playerOn = 'final'; playerOut = -p.along;
        }
      }
      let left = Math.min(dt, 20);
      while (left > 1e-6) {
        const h = Math.min(0.25, left);
        clock += h; left -= h;
        control();
        for (const c of crafts) step(c, h);
        for (let i = crafts.length - 1; i >= 0; i -= 1) if (crafts[i].dead) crafts.splice(i, 1);
      }
    },
  };
}
export { KT, FT };
