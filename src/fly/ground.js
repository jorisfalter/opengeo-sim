// The ground at an airfield: taxiways, runways and stands, as one graph.
//
// This used to live inside taxi.js, which asked OpenStreetMap for the layout
// so it could route you off the runway after landing. Departing from a stand
// needs exactly the same answer to exactly the same question — where are the
// stands, and how do you get from one to the other — so the query, the cache
// and the graph moved here and both features read them.
//
// It matters that it is one cache and not two. Start at a stand and the first
// thing you will want is a route to the runway; asking Overpass twice for the
// same square kilometre, seconds apart, is rude to a free shared service and
// slow for you.
//
// The data is OpenStreetMap's, under the ODbL, like the buildings and the
// trees. It is fetched from the browser rather than built in advance because
// there are twenty-nine thousand fields in the index and the one you want is
// whichever one you are standing on.

import { createGroundTiles } from './groundtiles.js';
import { MIRRORS, USER_AGENT, backoff, readOverpass } from './overpass.js';

const M = 111320;
// How far around the aeroplane to ask for. Three kilometres used to be the
// answer, on the grounds that it covers Heathrow end to end — and it does,
// and it is still wrong, because Schiphol is not Heathrow. Stand on the
// threshold of the Polderbaan and the terminal is five kilometres away: the
// query came back with 9.7 kB of taxiways, no stands at all, and the Taxi
// button said OpenStreetMap had no stands at Amsterdam Airport Schiphol.
//
// Six kilometres reaches it. The price is paid where airports are big: the
// same query at that threshold goes from 9.7 kB to 188 kB, Heathrow does not
// change at 578 kB because three kilometres already had all of it, and a
// grass strip with one taxiway is a few kilobytes either way.
const RADIUS = 6000;
// How the three mirrors are used, which went through two wrong answers before
// this one.
//
// First they were tried in turn with thirty seconds each, so one sulking
// server cost you the other two and the button sat there for a minute and a
// half. Then each got twelve seconds, on the theory that a server which has
// not answered in twelve is not going to — and that theory is simply false.
// Measured from a browser on a weekday afternoon: overpass-api.de answered
// this very query in 39.2 s and lz4 in 45.5 s, both with a perfectly good
// 200. They were not broken, they were queueing. With twelve seconds apiece
// the feature could not work at all.
//
// So: ask one, and if it has not answered in seven seconds ask the next one
// as well, and take whichever comes back first. A server that is down fails
// at once and the next starts after a short backoff; a server that is merely busy keeps
// working while its neighbour is asked too. The extra load on a free shared
// service is the thing to be careful about, and this only doubles up when the
// first one is already slow — which is exactly when the second has a chance
// of being quicker.
const HEDGE = 7000;
// And a limit on the whole question, because something has to say when to
// stop. Fifty seconds is longer than the slowest honest answer measured and
// short enough to still be waiting for.
const DEADLINE = 50000;

export const metres = (a, b) =>
  Math.hypot(
    (a.lat - b.lat) * M,
    (a.lon - b.lon) * M * Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180),
  );

const bearing = (from, to) => {
  const east = (to.lon - from.lon) * Math.cos((from.lat * Math.PI) / 180);
  return ((Math.atan2(east, to.lat - from.lat) * 180) / Math.PI + 360) % 360;
};

const QUERY = (lat, lon) => `[out:json][timeout:30];
(way["aeroway"~"^(taxiway|taxilane|runway|parking_position)$"](around:${RADIUS},${lat},${lon});
 node["aeroway"~"^(parking_position|gate|holding_position)$"](around:${RADIUS},${lat},${lon}););
out body; >; out skel qt;`;

const why = (error) =>
  /50[02348]|429/.test(error.message)
    ? "that server is busy"
    : `that server said ${error.message}`;

/**
 * One Overpass question, hedged across the mirrors as described above.
 * Exported because osmpaving.js asks its own question of the same servers
 * and should be exactly as patient with them as this is.
 */
export function askOverpass(query, onNotice) {
  // Chrome controls User-Agent. Identify the client in a QL comment on
  // browser requests without adding a non-simple CORS header.
  const body = `/* ${USER_AGENT} */\n${query}`;
  const stops = MIRRORS.map(() => new AbortController());
  const timers = [];
  const reasons = [];
  return new Promise((resolve, reject) => {
    let settled = false;
    let started = 0;
    let finished = 0;
    const stop = () => {
      for (const timer of timers) clearTimeout(timer);
      for (const control of stops) control.abort();
    };
    const win = (data) => {
      if (settled) return;
      settled = true;
      stop();
      resolve(data);
    };
    const lose = () => {
      if (settled) return;
      settled = true;
      stop();
      reject(
        new Error(
          `${reasons[reasons.length - 1] ?? 'no answer'}. OpenStreetMap's taxiway service is ` +
            'shared and free; try again in a minute.',
        ),
      );
    };
    const launch = (i) => {
      if (settled || i >= MIRRORS.length || i < started) return;
      started = i + 1;
      if (i === 1) onNotice?.('Still asking — a second server has been asked as well…');
      fetch(MIRRORS[i], { method: 'POST', body, referrerPolicy: 'no-referrer', signal: stops[i].signal })
        .then(readOverpass)
        .then(win)
        .catch((error) => {
          if (settled) return;
          if (error.name !== 'AbortError') reasons.push(why(error));
          finished += 1;
          // A server that fails outright does not get to hold up its
          // neighbour for the rest of the hedge.
          if (started < MIRRORS.length) {
            const next = started;
            timers.push(setTimeout(() => launch(next), backoff(finished)));
          } else if (finished >= started) lose();
        });
    };
    for (let i = 1; i < MIRRORS.length; i += 1) timers.push(setTimeout(() => launch(i), i * HEDGE));
    timers.push(
      setTimeout(() => {
        reasons.push('none of the servers answered in fifty seconds');
        lose();
      }, DEADLINE),
    );
    launch(0);
  });
}

// A runway is a road you are trying to get off, so every metre of it costs
// four. The route still uses it when it has to — at a field whose only
// taxiway is at the far end, rolling out is the only way off.
const RUNWAY_COST = 4;

/**
 * The taxiways as a graph, joined where ways share a node — which is what
 * makes this routable at all. Overpass is asked for `out body; >; out skel`
 * precisely for those node ids: with geometry alone two taxiways crossing at
 * a junction are two lines that happen to touch, and nothing can turn from
 * one onto the other.
 */
function buildGraph(data) {
  const nodes = new Map();
  const ways = [];
  for (const element of data.elements ?? []) {
    if (element.type === 'node') nodes.set(element.id, { lat: element.lat, lon: element.lon });
    else if (element.type === 'way') ways.push(element);
  }
  const adj = new Map();
  const onRunway = new Set();
  const onTaxiway = new Set();
  // The same ways again, as polylines rather than as a graph. The router
  // wants edges and node ids; a map wants something it can stroke. Keeping
  // both costs one pass and saves the map from reconstructing lines out of
  // an adjacency list, which it cannot do without guessing where a way
  // began and ended.
  const lines = [];
  const edge = (a, b, cost) => {
    if (!adj.has(a)) adj.set(a, []);
    adj.get(a).push({ to: b, cost });
  };
  let taxiways = 0;
  for (const way of ways) {
    const kind = way.tags?.aeroway;
    const weight = kind === 'runway' ? RUNWAY_COST : kind === 'taxiway' || kind === 'taxilane' ? 1 : 0;
    if (!weight) continue;
    if (kind !== 'runway') taxiways += 1;
    for (const id of way.nodes ?? []) {
      if (!nodes.has(id)) continue;
      (kind === 'runway' ? onRunway : onTaxiway).add(id);
    }
    const shape = (way.nodes ?? []).filter((id) => nodes.has(id)).map((id) => nodes.get(id));
    if (shape.length > 1) {
      lines.push({ kind: kind === 'runway' ? 'runway' : 'taxiway', ref: way.tags?.ref ?? '', points: shape });
    }
    for (let i = 1; i < (way.nodes?.length ?? 0); i += 1) {
      const a = way.nodes[i - 1];
      const b = way.nodes[i];
      if (!nodes.has(a) || !nodes.has(b)) continue;
      const cost = metres(nodes.get(a), nodes.get(b)) * weight;
      edge(a, b, cost);
      edge(b, a, cost);
    }
  }
  const { stands, gates } = collectStands(data, nodes, ways, onTaxiway);
  measureStands(stands);
  laneRoom(stands, lines);
  return { nodes, adj, stands, gates, holds: collectHolds(data, nodes), taxiways, lines, onRunway, onTaxiway };
}

/**
 * The holding points: where you stop before the runway.
 *
 * OpenStreetMap maps these as nodes on the taxiway itself, tagged
 * `aeroway=holding_position` and usually carrying the runway they protect in
 * `ref`. Because they are nodes of a taxiway way, they are already in the
 * routing graph — routing *to* one costs nothing extra, and that is the whole
 * of "hold short" as a feature: stop the route one node earlier than the
 * runway, at the place the painted bars are.
 *
 * `ref` is "17" or "17/35" or "RWY 17" depending on who mapped it, so the
 * digits are pulled out and compared as a set.
 */
function collectHolds(data, nodes) {
  const holds = [];
  for (const element of data.elements ?? []) {
    if (element.type !== 'node' || element.tags?.aeroway !== 'holding_position') continue;
    const point = nodes.get(element.id);
    if (!point) continue;
    const ref = String(element.tags.ref ?? element.tags.name ?? '');
    holds.push({
      id: element.id,
      ...point,
      ref,
      // Which runway designators this hold is for, as plain strings: 17, 35L.
      runways: (ref.match(/\d{1,2}[LRC]?/g) ?? []).map((value) => value.toUpperCase()),
    });
  }
  return holds;
}

// How far from a gate's door its stand may be: a jet bridge and a little.
const GATE_REACH_M = 120;

/**
 * The stands, each with a place to park and a direction to face.
 *
 * OSM draws a parking position either as a point or as the line an aeroplane
 * follows onto it. The line is the useful one: one end is where the nose
 * finishes and the other is where it came from, so it gives the heading as
 * well as the spot. Which end is which is decided by the taxiways — the end
 * further from them is the one against the terminal.
 *
 * The heading stored is the way OUT. A real aeroplane is parked nose-in and
 * pushed back by a tug, and there is no tug here, so the simulator puts you
 * on the stand already facing the taxiway. That is a small lie and the
 * alternative is a large one: an aeroplane that cannot move.
 */
function collectStands(data, nodes, ways, onTaxiway) {
  const taxiPoints = [...onTaxiway].map((id) => nodes.get(id)).filter(Boolean);
  const nearestTaxi = (point) => {
    let best = null;
    for (const candidate of taxiPoints) {
      const d = metres(point, candidate);
      if (!best || d < best.d) best = { d, point: candidate };
    }
    return best;
  };
  const stands = [];
  for (const element of data.elements ?? []) {
    if (element.type !== 'node') continue;
    if (!/^(parking_position|gate)$/.test(element.tags?.aeroway ?? '')) continue;
    const point = nodes.get(element.id);
    if (!point) continue;
    // A stand drawn as a point says nothing about which way an aeroplane
    // stands on it, so face it at the nearest taxiway and leave it at that.
    const taxi = nearestTaxi(point);
    const gate = element.tags.aeroway === 'gate';
    stands.push({
      id: element.id,
      ...point,
      ref: element.tags.ref ?? element.tags.name ?? '',
      heading: taxi ? bearing(point, taxi.point) : null,
      pitch: null,
      // A parking position drawn as a point is where the nose wheel stops;
      // a gate is the door in the terminal the passengers walk through.
      // One that is itself a node of a taxilane faces nowhere in particular.
      ...(gate ? { gate: true } : { nose: taxi ? taxi.d > 1 : false }),
    });
  }
  for (const way of ways) {
    if (way.tags?.aeroway !== 'parking_position') continue;
    const ends = [way.nodes?.[0], way.nodes?.[way.nodes.length - 1]].filter((id) => nodes.has(id));
    if (ends.length !== 2) continue;
    const [a, b] = ends.map((id) => nodes.get(id));
    const da = nearestTaxi(a)?.d ?? 0;
    const db = nearestTaxi(b)?.d ?? 0;
    const standEnd = da >= db ? a : b;
    const outEnd = da >= db ? b : a;
    stands.push({
      id: da >= db ? ends[0] : ends[1],
      ...standEnd,
      ref: way.tags.ref ?? way.tags.name ?? '',
      heading: bearing(standEnd, outEnd),
      pitch: null,
      nose: true,
    });
  }
  // A gate is not a stand. It is the door in the terminal, or the end of the
  // jet bridge against it, and an aeroplane put there stands with its nose
  // through the wall: at Schiphol half the parked ones did. Where a parking
  // position is mapped near it, that is the stand, and the gate is kept only
  // to find it by the name on the gate. A gate with none near it is the best
  // there is, as before: at Delhi one terminal has its stands mapped and
  // another only its gates, and that one would stand empty.
  const mapped = stands.filter((stand) => !stand.gate);
  const gates = stands.filter((stand) => stand.gate && mapped.some((one) => metres(one, stand) < GATE_REACH_M));
  const doors = new Set(gates);
  return { stands: stands.filter((stand) => !doors.has(stand)), gates };
}

/**
 * How far each stand's nose-wheel stop is from the nearest taxiway or
 * taxilane, as a line and not to its nearest node: `lane`, in metres. It
 * says how far back an aeroplane can be put on the stand before its tail is
 * over the lane the others taxi along (aerodrome.js standSpot).
 */
function laneRoom(stands, lines) {
  if (!stands.length) return;
  // On flat metres, worked out once: a hub has six hundred stands and ten
  // thousand stretches of taxiway, and this runs while the page waits.
  const DEG_M = 111320;
  const east = DEG_M * Math.cos((stands[0].lat * Math.PI) / 180);
  const flat = [];
  for (const line of lines) {
    if (line.kind !== 'taxiway') continue;
    for (let i = 1; i < line.points.length; i += 1) {
      const [a, b] = [line.points[i - 1], line.points[i]];
      flat.push(a.lon * east, a.lat * DEG_M, (b.lon - a.lon) * east, (b.lat - a.lat) * DEG_M);
    }
  }
  for (const stand of stands) {
    if (!stand.nose) continue;
    const x = stand.lon * east;
    const y = stand.lat * DEG_M;
    let best = Infinity;
    for (let i = 0; i < flat.length; i += 4) {
      const [px, py, dx, dy] = [x - flat[i], y - flat[i + 1], flat[i + 2], flat[i + 3]];
      const len = dx * dx + dy * dy;
      const t = len ? Math.max(0, Math.min(1, (px * dx + py * dy) / len)) : 0;
      best = Math.min(best, (px - dx * t) ** 2 + (py - dy * t) ** 2);
    }
    stand.lane = Math.sqrt(best);
  }
}

// How close two stand points have to be before they are the same stand drawn
// twice. OSM often maps a stand as several lines — a lead-in and a lead-out,
// or the two halves of a MARS position — and they share or nearly share the
// point at the terminal end.
const SAME_STAND = 10;
// How far apart two stands can be and still belong to the same row.
const SAME_ROW = 150;

/**
 * How big an aeroplane each stand will take, measured rather than read.
 *
 * OpenStreetMap does not say. The `aircraft:type` tag exists in the wiki and
 * is simply not used: at Schiphol, Heathrow, Charles de Gaulle, Frankfurt,
 * Brussels, Nice, Rotterdam, Lelystad, Le Bourget and Chambéry together —
 * 2,002 stands — it appears exactly zero times. Neither does `width`.
 *
 * What the geometry does say is how far apart the stands are, and that is
 * the number aerodrome design is actually built on: a row of stands is
 * pitched at the wingspan it is meant to hold plus a clearance, which ICAO
 * sets at 4.5 m for code C and 7.5 m for code E and F. Measured at the ten
 * fields above, the pitch separates the classes cleanly — Schiphol's D pier
 * 43 m and its E stands 69 to 82, Rotterdam 46 throughout, Chambéry 6 to 25.
 *
 * Two things stop that being naive. A stand alone in a corner has a nearest
 * neighbour a hundred metres away and would read as a superjumbo berth, so
 * only rows of three or more are trusted at all; and the stand at the end of
 * a row has no neighbour on one side, so the pitch is capped at half again
 * the row's median. Both were measured: without them Chambéry and Lelystad
 * each offered a stand for an A380.
 */
function measureStands(stands) {
  const unique = [];
  for (const stand of stands) {
    const twin = unique.find((other) => metres(stand, other) < SAME_STAND);
    if (twin) {
      twin.twins.push(stand);
      // Prefer a name over no name when the same stand is drawn twice.
      if (!twin.ref && stand.ref) twin.ref = stand.ref;
      continue;
    }
    unique.push(Object.assign(stand, { twins: [] }));
  }
  // Rows: stands joined to each other within SAME_ROW, as components.
  const seen = new Map();
  for (const stand of unique) {
    if (seen.has(stand)) continue;
    const row = [stand];
    seen.set(stand, row);
    for (let i = 0; i < row.length; i += 1) {
      for (const other of unique) {
        if (seen.has(other)) continue;
        if (metres(row[i], other) > SAME_ROW) continue;
        seen.set(other, row);
        row.push(other);
      }
    }
    if (row.length < 3) continue;
    const gaps = row.map((one) => {
      let best = Infinity;
      for (const other of row) {
        if (other === one) continue;
        best = Math.min(best, metres(one, other));
      }
      return Number.isFinite(best) ? best : null;
    });
    const known = gaps.filter((gap) => gap !== null).sort((x, y) => x - y);
    if (known.length < 3) continue;
    const cap = known[Math.floor(known.length / 2)] * 1.5;
    row.forEach((one, i) => {
      if (gaps[i] !== null) one.pitch = Math.min(gaps[i], cap);
    });
  }
  // The twins of a measured stand inherit its measurement, so that naming a
  // stand by its ref lands on something that knows how big it is.
  for (const stand of unique) {
    for (const twin of stand.twins) twin.pitch = stand.pitch;
    delete stand.twins;
  }
  return stands;
}

/**
 * Which stand to put this aeroplane on.
 *
 * The smallest one it fits on, which is the whole point: a PC-24 belongs on
 * the light-aircraft apron and an A380 does not, and at a field with both the
 * difference is visible from the cockpit. `pitch` is what fleet.js asks for —
 * the stand spacing the aeroplane wants, a little over its own span.
 *
 * `ref` names one instead, for `?gate=B12`, and then nothing else applies:
 * if you ask for a stand by name you get it.
 */
export function chooseStand(ground, { pitch = 0, ref = null } = {}) {
  const stands = ground.stands ?? [];
  if (!stands.length) return null;
  if (ref) {
    const want = String(ref).trim().toLowerCase();
    const named = stands.filter((stand) => stand.ref.trim().toLowerCase() === want);
    if (named.length) return { stand: named[0], fit: 'named' };
    // The name on a gate: the stand nearest that door, which is the one its
    // jet bridge reaches. There is one, or the gate would be a stand itself.
    const door = (ground.gates ?? []).find((gate) => gate.ref.trim().toLowerCase() === want);
    if (!door) return null;
    let near = null;
    for (const stand of stands) {
      const d = metres(stand, door);
      if (!near || d < near.d) near = { d, stand };
    }
    return { stand: near.stand, fit: 'named' };
  }
  const measured = stands.filter((stand) => stand.pitch !== null);
  const fits = measured.filter((stand) => stand.pitch >= pitch);
  if (fits.length) {
    // The snuggest stand it fits on, and among equals one at random, so that
    // the same field twice is not the same stand twice.
    const snug = Math.min(...fits.map((stand) => stand.pitch));
    const best = fits.filter((stand) => stand.pitch <= snug + 2);
    return { stand: best[Math.floor(Math.random() * best.length)], fit: 'fits' };
  }
  if (measured.length) {
    // Nothing is plainly big enough. The roomiest is the honest answer, and
    // the caller says so rather than pretending.
    const widest = Math.max(...measured.map((stand) => stand.pitch));
    const best = measured.filter((stand) => stand.pitch >= widest - 2);
    return { stand: best[Math.floor(Math.random() * best.length)], fit: 'tight' };
  }
  return { stand: stands[Math.floor(Math.random() * stands.length)], fit: 'unknown' };
}

// How far a stand may sit from the nearest taxiway and still be reached: the
// last stretch across the apron is drawn straight, because OSM maps aprons as
// areas and an area is not a route.
const APRON_REACH = 160;
// A stand on its own in a corner cannot be measured. It is taken for one a
// narrowbody fits on and nothing wider, which is what aerodrome.js takes it
// for when it parks the others.
const LONE_PITCH = 38;
// What a stand of the wrong size costs, in metres of taxiing. A bizjet rolls
// most of a kilometre further to its own apron rather than park at a pier;
// an airliner goes a long way round before it squeezes in where it does not fit.
const TOO_WIDE_M = 60; // per metre of pitch beyond LOOSE times what was asked
const TOO_NARROW_M = 300; // per metre of pitch short of it
const LOOSE = 1.6;
const WINGTIP_M = 1; // the least air between your wingtip and a neighbour's

/**
 * The stand a taxi route ends on, coming off the runway.
 *
 * It used to be the cheapest one to reach and nothing else. But the cheapest
 * stand from a runway exit is the same stand for everybody who lands there,
 * and since the aprons have aeroplanes on them it mostly has one on it: at
 * Schiphol fourteen landings in twenty at noon were sent to a gate with
 * somebody at it, nineteen at night. So now: a stand nobody is on or has been
 * given, with room between your wings and the neighbours', about the size of
 * your aeroplane — and of those, the nearest.
 *
 * `cost` is dijkstra's, from where the aeroplane is. `occupied` is whatever
 * stands on the apron or is on its way to a stand: `{ lat, lon, span }`.
 * With every stand taken the nearest is given after all, and `full` says so.
 */
export function taxiStand(graph, cost, { skip = null, pitch = 0, span = 0, occupied = [] } = {}) {
  const free = (stand) => occupied.every((o) => metres(o, stand) >= ((o.span ?? 0) + span) / 2 + WINGTIP_M);
  let best = null;
  let nearest = null;
  for (const stand of graph.stands ?? []) {
    let total = cost.get(stand.id);
    let via = stand.id;
    if (total === undefined) {
      // Not on the taxiway graph: find the nearest node that is, and add
      // the straight line across the apron to it.
      let close = null;
      for (const [nodeId] of graph.adj) {
        if (!cost.has(nodeId) || nodeId === skip) continue;
        const d = metres(stand, graph.nodes.get(nodeId));
        if (!close || d < close.d) close = { d, nodeId };
      }
      if (!close || close.d > APRON_REACH) continue;
      total = cost.get(close.nodeId) + close.d;
      via = close.nodeId;
    }
    if (!nearest || total < nearest.total) nearest = { total, target: stand, via, full: true };
    if (!free(stand)) continue;
    const size = stand.pitch ?? LONE_PITCH;
    // No size asked for is no opinion about size: the nearest, as it was.
    const score = total + (pitch > 0 ? TOO_WIDE_M * Math.max(0, size - LOOSE * pitch) + TOO_NARROW_M * Math.max(0, pitch - size) : 0);
    if (!best || score < best.score) best = { score, total, target: stand, via, full: false };
  }
  return best ?? nearest;
}

/** The point on segment a→b nearest p, as a fraction along it. */
export function along(p, a, b) {
  const scale = Math.cos((a.lat * Math.PI) / 180);
  const ax = a.lon * scale;
  const bx = b.lon * scale;
  const px = p.lon * scale;
  const dx = bx - ax;
  const dy = b.lat - a.lat;
  const len = dx * dx + dy * dy;
  if (!len) return 0;
  return Math.max(0, Math.min(1, ((px - ax) * dx + (p.lat - a.lat) * dy) / len));
}

/**
 * Where to start from: the nearest point on the nearest edge, not the nearest
 * node. A runway is two points six hundred metres apart, so the nearest
 * *node* to an aeroplane that has just rolled out is a threshold, and a route
 * from there sends you back to it.
 */
export function graft(graph, position) {
  let best = null;
  for (const [from, list] of graph.adj) {
    for (const { to } of list) {
      if (to < from) continue; // each edge once
      const a = graph.nodes.get(from);
      const b = graph.nodes.get(to);
      const t = along(position, a, b);
      const point = { lat: a.lat + (b.lat - a.lat) * t, lon: a.lon + (b.lon - a.lon) * t };
      const d = metres(position, point);
      if (!best || d < best.d) best = { d, from, to, point };
    }
  }
  return best;
}

export function dijkstra(graph, startId) {
  const cost = new Map([[startId, 0]]);
  const prev = new Map();
  // A binary heap. Sorting the whole queue at every step was fine for one
  // route on a button press; the traffic asks for every stand at Schiphol at
  // once, and that was most of a second with the picture standing still.
  const heap = [[0, startId]];
  const push = (item) => {
    let i = heap.length;
    heap.push(item);
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (heap[up][0] <= item[0]) break;
      heap[i] = heap[up];
      i = up;
    }
    heap[i] = item;
  };
  const pop = () => {
    const top = heap[0];
    const item = heap.pop();
    if (heap.length) {
      let i = 0;
      for (;;) {
        let k = 2 * i + 1;
        if (k >= heap.length) break;
        if (k + 1 < heap.length && heap[k + 1][0] < heap[k][0]) k += 1;
        if (heap[k][0] >= item[0]) break;
        heap[i] = heap[k];
        i = k;
      }
      heap[i] = item;
    }
    return top;
  };
  while (heap.length) {
    const [c, id] = pop();
    if (c > (cost.get(id) ?? Infinity)) continue;
    for (const { to, cost: w } of graph.adj.get(id) ?? []) {
      const next = c + w;
      if (next < (cost.get(to) ?? Infinity)) {
        cost.set(to, next);
        prev.set(to, id);
        push([next, to]);
      }
    }
  }
  return { cost, prev };
}

const cache = new Map();
const pending = new Map();
// What the vector tiles gave for a field Overpass did not answer about
// (groundtiles.js), and when. Never written to the shelf and never taken for
// "known": it stands in until Overpass can be asked again.
const standIns = new Map();
// Who is asked, and how patiently. Overpass answers in a second or two when
// it answers at once (measured: 0.9 to 1.5 s at four of five airports), and
// otherwise after anything up to fifty. Ten seconds also lets in the second
// server, asked after seven, and a slow hub (Istanbul: 8.2 s): whoever is
// given the stand-in keeps it for the visit, and it is the lesser field. The
// tiles are only asked for then, or when Overpass has failed: they are a few
// megabytes for a large airport, and mostly the paving has them already.
const sources = { overpass: askOverpass, tiles: null, waitMs: 10000, againMs: 300000, now: () => Date.now() };

/** For scripts/: other sources and other patience. Forgets what this page had. */
export function groundSources(other = {}) {
  Object.assign(sources, other);
  cache.clear();
  pending.clear();
  standIns.clear();
}
// How far from where an answer was fetched it is still the right answer. The
// fetch covers six kilometres, so anywhere within two and a half of its
// centre has its own three kilometres of ground inside what was already
// asked for — which is what stops taxiing from the stand to the far threshold
// asking Overpass a second time for the same airport.
const REUSE = 2500;

const keyFor = (lat, lon) => `${lat.toFixed(2)},${lon.toFixed(2)}`;

/** The first key in `keys` whose centre is within REUSE of this spot. */
const near = (lat, lon, keys) => {
  for (const at of keys) {
    const [centreLat, centreLon] = at.split(',').map(Number);
    if (!Number.isFinite(centreLat)) continue;
    if (metres({ lat, lon }, { lat: centreLat, lon: centreLon }) < REUSE) return at;
  }
  return null;
};

// ---- the answer, kept past the end of the page --------------------------
//
// The cache above lives as long as the tab does, which used to be long
// enough, because nothing asked Overpass until the flight had already begun.
// Now that dice.js fetches a field *before* you choose it, the lifetime
// matters: going back to the start menu reloads the page (see backToStart in
// main.js), and an in-memory cache would throw away the very answer that was
// fetched to make the next roll instant.
//
// So the raw Overpass reply — not the graph, which is Maps and Sets and does
// not survive JSON — is written to localStorage under one key per airfield.
// Rebuilding the graph from it costs a millisecond or two; fetching it again
// costs forty seconds and a request to a free shared service.
//
// The budget is deliberately small. localStorage is about 5 MB in every
// browser and it is shared with everything else this origin keeps, so the
// store takes two of them at the outside and throws away the oldest answer
// when it is full. Heathrow is 578 kB of taxiways and Schiphol 188 kB, which
// is the worst this will ever meet; a grass strip with one taxiway is four.
const STORE = 'fly.ground:';
const BUDGET = 2_000_000;
// A taxiway does not move, but a terminal is rebuilt and OpenStreetMap is
// edited every day. A month is long enough to be worth keeping and short
// enough that a field that has been redrawn is not wrong for a year.
const MAX_AGE = 30 * 24 * 3600 * 1000;

// What is on the shelf is kept as a list of its own, next to the answers.
// Without it, "do we already have this field?" means reading and parsing
// every stored answer — and dice.js asks that question about ten fields
// every time it considers fetching one, which would be two megabytes of
// JSON parsed to decide not to do anything. The list is the index: key, when
// it was fetched, and how big it is.
const INDEX = 'fly.ground.index';

let shelf = null;

function load() {
  if (shelf) return shelf;
  shelf = [];
  try {
    const kept = JSON.parse(localStorage.getItem(INDEX) ?? '[]');
    if (Array.isArray(kept)) {
      shelf = kept.filter((entry) => entry && typeof entry.k === 'string').map((entry) => ({
        k: entry.k,
        at: Number(entry.at) || 0,
        n: Number(entry.n) || 0,
      }));
    }
  } catch {
    // No localStorage at all — a private window with storage blocked. The
    // simulator works without it; the store is only ever a shortcut.
    shelf = [];
  }
  shelf.sort((a, b) => b.at - a.at);
  return shelf;
}

function writeIndex() {
  try {
    localStorage.setItem(INDEX, JSON.stringify(shelf));
  } catch {
    // An index that cannot be written down costs a refetch, not a bug.
  }
}

const drop = (key) => {
  shelf = load().filter((entry) => entry.k !== key);
  try {
    localStorage.removeItem(STORE + key);
  } catch {
    // Nothing to be done, and nothing that matters.
  }
};

/** The keys on the shelf, newest first — free to ask for. */
const storeKeys = () => load().map((entry) => entry.k);

function readStore(key) {
  const entry = load().find((one) => one.k === key);
  if (!entry) return null;
  if (Date.now() - entry.at > MAX_AGE) {
    drop(key);
    writeIndex();
    return null;
  }
  let text;
  try {
    text = localStorage.getItem(STORE + key);
  } catch {
    return null;
  }
  if (!text) {
    // The index says it is there and it is not — a quota eviction by the
    // browser, or another tab clearing up. Believe the storage.
    drop(key);
    writeIndex();
    return null;
  }
  try {
    return JSON.parse(text);
  } catch {
    drop(key);
    writeIndex();
    return null;
  }
}

function writeStore(key, data) {
  const text = JSON.stringify(data);
  drop(key);
  // Make room first, oldest out, and again if the browser disagrees about
  // how much room there was. A quota error that survives emptying the whole
  // store is one this module cannot fix, and does not need to: the answer is
  // in memory for as long as this page lasts either way.
  let used = shelf.reduce((sum, entry) => sum + entry.n, 0) + text.length;
  while (shelf.length && used > BUDGET) {
    const oldest = shelf[shelf.length - 1];
    used -= oldest.n;
    drop(oldest.k);
  }
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      localStorage.setItem(STORE + key, text);
      shelf.unshift({ k: key, at: Date.now(), n: text.length });
      writeIndex();
      return true;
    } catch {
      if (!shelf.length) break;
      drop(shelf[shelf.length - 1].k);
    }
  }
  writeIndex();
  return false;
}

/** Throws every stored answer away. For the console and for scripts/. */
export function groundForget() {
  for (const key of storeKeys()) drop(key);
  writeIndex();
  cache.clear();
}

/** What is on the shelf, for the console and the checks. */
export const groundShelf = () =>
  load().map((entry) => ({ at: entry.k, fetched: new Date(entry.at).toISOString(), bytes: entry.n }));

/**
 * The ground layout around a point, fetched once and kept.
 *
 * Keyed to two decimal places of latitude and longitude, which is about a
 * kilometre, and reused from a neighbouring key when one is close enough:
 * everything at one airfield shares an answer, and the next airfield gets its
 * own.
 *
 * The answer is Overpass's. When that does not come, it is what the vector
 * tiles have of the same field (groundtiles.js), marked `standIn`: taxiways,
 * runways and gates, enough for aeroplanes to taxi and park and for a route.
 * `standIn: false` is for whoever fetches ahead and would rather have
 * nothing than that.
 */
export function groundAt(lat, lon, { onNotice, standIn: mayStandIn = true } = {}) {
  const key = keyFor(lat, lon);
  if (cache.has(key)) return Promise.resolve(cache.get(key));
  if (pending.has(key)) return pending.get(key);
  const warm = near(lat, lon, cache.keys());
  if (warm) return Promise.resolve(cache.get(warm));
  const flying = near(lat, lon, pending.keys());
  if (flying) return pending.get(flying);
  // Nothing in this page's memory. The store may still have it from the last
  // one — fetched while the menu was open, or during the cruise before the
  // flight that ended with a reload.
  const kept = storeKeys();
  const saved = kept.includes(key) ? key : near(lat, lon, kept);
  if (saved) {
    const data = readStore(saved);
    if (data) {
      const graph = buildGraph(data);
      cache.set(saved, graph);
      return Promise.resolve(graph);
    }
  }
  // A stand-in that is still good: Overpass said no here a moment ago, and
  // is not asked again for every aeroplane that wants to taxi.
  const stood = standIns.get(key) ?? standIns.get(near(lat, lon, standIns.keys()));
  if (stood && sources.now() - stood.at < sources.againMs) return Promise.resolve(stood.graph);
  // The tiles' answer, asked for once and only when it is needed; null when
  // they have none either, and for whoever did not want one.
  let standIn = null;
  const fromTiles = () => (standIn ??= !mayStandIn ? Promise.resolve(null)
    : Promise.resolve().then(() => (sources.tiles ??= createGroundTiles())(lat, lon))
      .then((data) => Object.assign(buildGraph(data), { standIn: true }))
      .catch(() => null));
  const job = new Promise((resolve, reject) => {
    // Overpass's own answer whenever it comes in time. When it has not come
    // after a while, or has failed, the tiles': less of a field, but a field.
    // Overpass is left to finish, and whoever asks after that gets its answer.
    const waiting = setTimeout(() => fromTiles().then((graph) => graph && resolve(graph)), sources.waitMs);
    sources.overpass(QUERY(lat, lon), onNotice)
      .then((data) => {
        clearTimeout(waiting);
        const graph = buildGraph(data);
        cache.set(key, graph);
        standIns.delete(key);
        pending.delete(key);
        writeStore(key, data);
        resolve(graph);
      })
      .catch(async (error) => {
        clearTimeout(waiting);
        const graph = await fromTiles();
        if (graph) standIns.set(key, { graph, at: sources.now() });
        pending.delete(key);
        if (graph) resolve(graph);
        else reject(error);
      });
  });
  pending.set(key, job);
  return job;
}

/** Whether a fetch for this spot is already in the air. */
export const groundBusy = (lat, lon) => pending.has(keyFor(lat, lon));

/**
 * Whether asking for this spot would answer without going to the network —
 * which is the question dice.js asks about the field at the head of its
 * queue, and the one the menu answers with "ready to go".
 */
export function groundKnown(lat, lon) {
  const key = keyFor(lat, lon);
  if (cache.has(key) || near(lat, lon, cache.keys())) return true;
  const kept = storeKeys();
  return kept.includes(key) || Boolean(near(lat, lon, kept));
}
