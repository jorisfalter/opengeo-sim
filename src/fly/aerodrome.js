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

export const FINAL_M = 17000;
const TAXI = 8.5; // m/s, about sixteen knots
const MOST_STANDS = 60;
const GAP_M = 30; // nose to tail on a taxiway, on top of a fuselage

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
 * @param {number} o.perHour    movements an hour
 * @param {() => number} o.random
 * @param {(kind: string, craft: object, extra?: object) => void} o.say
 * @param {() => object} o.name  a callsign for the next aeroplane
 */
export function createAerodrome({ landing, departures = [landing], graph = null, perHour = 24, random = Math.random, say = () => {}, name }) {
  const crafts = [];
  let serial = 0;
  let clock = 0;
  let nextArrival = 25 + random() * 40;
  let nextDeparture = 20 + random() * 30;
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
      let made = null;
      Object.defineProperty(stand, key, { get: () => (made ??= track(points)) });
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
    // From the hold round onto the centreline.
    const entry = [graph.nodes.get(hold.id), offset(departing, Math.max(30, place(departing, graph.nodes.get(hold.id)).along)), offset(departing, Math.max(30, place(departing, graph.nodes.get(hold.id)).along) + 90)];
    entry.forEach((p) => used.add(p));
    let lined = null;
    return { stands, exit, get lineUp() { return (lined ??= track(entry)); } };
  }

  const make = (phase, more) => {
    const craft = { id: (serial += 1), phase, since: clock, speed: 0, alt: 0, pitch: 0, gear: 1, bank: 0, ...name(), ...more };
    crafts.push(craft);
    return craft;
  };
  const enter = (craft, phase) => { craft.phase = phase; craft.since = clock; };
  const gone = (craft) => { if (craft.stand) craft.stand.taken = null; craft.dead = true; };

  // Half the stands are full when you arrive, which is what an apron is.
  if (routes) {
    for (const stand of routes.stands) {
      if (crafts.length >= 22) break;
      if (random() < 0.55) stand.taken = make('parked', { stand, until: 60 + random() * 1500 });
    }
  }

  const holding = () => crafts.filter((c) => c.phase === 'hold').sort((a, b) => a.since - b.since);
  /** Who has the runway: rolling out, taking off, or lined up on it. */
  const using = (end) => crafts.find((c) => ['landing', 'lineup', 'ready', 'takeoff'].includes(c.phase)
    && (same || c.end.pair === end.pair)) ?? null;
  const nextIn = () => crafts.filter((c) => c.phase === 'final').sort((a, b) => a.out - b.out)[0] ?? null;

  function step(c, dt) {
    const t = clock - c.since;
    if (c.phase === 'final') {
      // A hundred and forty knots, bleeding off to a hundred and thirty.
      c.speed = mix(68, 75, clamp((c.out - 2000) / 8000, 0, 1));
      c.out -= c.speed * dt;
      c.alt = Math.max(0, (c.out + 300) * Math.tan(3 * DEG));
      c.pitch = 2.5;
      Object.assign(c, offset(landing, -c.out), { heading: landing.course });
      if (c.out < 900 && !c.cleared && !c.around) {
        const busy = using(landing) ?? (playerOn === 'runway' ? 'player' : null);
        if (busy) { say('goAround', c, { busy }); c.around = true; enter(c, 'climb'); c.climb = 0; c.from = -c.out; c.end = landing; return; }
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
        const free = routes?.stands.filter((s) => !s.taken && s.canArrive) ?? [];
        if (!free.length) { gone(c); return; }
        c.stand = free[Math.floor(random() * free.length)];
        c.stand.taken = c;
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
      const blocked = [...crafts, ...(player ? [player] : [])].some((o) => {
        if (o === c || o.alt > 20 || o.phase === 'final') return false;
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
      c.stuck = blocked ? (c.stuck ?? 0) + dt : 0;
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
      const clear = !crafts.some((o) => o !== c && ['landing', 'takeoff'].includes(o.phase) && (same || o.end.pair === departing.pair) && !(o.phase === 'takeoff' && o.alt > 60));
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
      c.alt += c.speed * Math.sin(7.5 * DEG) * dt;
      if (t > 6) c.gear = 0;
      // Out along the runway, then a rate-one turn to wherever it is going.
      const want = c.climb > 5500 ? c.turn ?? 0 : 0;
      const target = c.end.course + want;
      const off = wrap(target - c.heading);
      c.bank = clamp(off * 1.2, -22, 22);
      c.heading += clamp(off, -2.2 * dt, 2.2 * dt);
      c.lat += (Math.cos(c.heading * DEG) * c.speed * dt) / M;
      c.lon += (Math.sin(c.heading * DEG) * c.speed * dt) / (M * Math.cos(c.lat * DEG));
      if (c.climb > 30000) gone(c);
    }
  }

  let player = null;
  function control() {
    // Arrivals, each given room behind the last one and round you.
    if (clock > nextArrival) {
      const last = crafts.filter((c) => c.phase === 'final').sort((a, b) => b.out - a.out)[0];
      const room = (!last || last.out < FINAL_M - 8000) && !(playerOn === 'final' && playerOut > FINAL_M - 7000 && playerOut < FINAL_M + 7000);
      const space = !routes || routes.stands.some((s) => !s.taken && s.canArrive);
      if (room && space) {
        const c = make('final', { out: FINAL_M, end: landing, heading: landing.course, ...offset(landing, -FINAL_M), alt: FINAL_M * 0.0524 });
        say('inbound', c);
        nextArrival = clock + (7200 / perHour) * (0.6 + random() * 0.8);
      } else nextArrival = clock + 20;
    }
    if (routes && clock > nextDeparture) {
      const moving = crafts.filter((c) => ['push', 'taxiOut', 'hold'].includes(c.phase)).length;
      const ready = crafts.filter((c) => c.phase === 'parked' && clock - c.since > c.until * 0.15).sort((a, b) => (a.since + a.until) - (b.since + b.until))[0];
      // Nobody is pushed into the way of somebody coming in.
      const coming = ready && crafts.some((c) => c.phase === 'taxiIn' && metres(c, ready) < 1100);
      if (ready && moving < 4 && !coming) {
        ready.nose = ready.heading; ready.s = 0; ready.reach = Math.min(70, ready.stand.out.length * 0.4); ready.end = departing;
        ready.turn = (random() < 0.5 ? -1 : 1) * (30 + random() * 110);
        enter(ready, 'push');
        say('push', ready);
      }
      if (coming) nextDeparture = clock + 12;
      else nextDeparture = clock + (7200 / perHour) * (0.6 + random() * 0.8);
    }
    const first = holding()[0];
    if (first && !using(departing) && playerOn !== 'runway' && !playerCleared) {
      const inbound = same ? Math.min(nextIn()?.out ?? Infinity, playerOn === 'final' ? playerOut : Infinity) : Infinity;
      if (inbound > 7500) { first.s = 0; enter(first, 'lineup'); say('lineUp', first); }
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
    get player() { return { on: playerOn, out: playerOut }; },

    /** @param {object|null} me  { lat, lon, aglM, onGround, heading } */
    update(dt, me = null) {
      player = me && me.onGround ? { lat: me.lat, lon: me.lon, alt: 0, heading: me.heading, phase: 'player' } : null;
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
