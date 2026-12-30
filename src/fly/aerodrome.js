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
import { PROP, propScale } from './airframes.js';
import { dijkstra, metres } from './ground.js';
import { SESSION } from './movements.js';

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
// And between two airliners on a runway nobody takes off from: three miles at
// a hundred and forty knots, which is what an approach controller at a busy
// airport works to; longer where getting off the runway takes longer.
const CLOSE_S = 80;
// What to ask of a field at most, in movements an hour: with one runway for
// everybody, and with one for the arrivals and another for the departures.
// Beyond the second the taxiways fill up rather than the runways.
export const MOST_ON_ONE = 44;
// And where the runway is the taxiway as well, one aeroplane at a time on the
// whole of it: an airport like that does a dozen an hour on its best day.
const MOST_BACK = 12;
const MOST_ON_TWO = 64;
// Off the runway this long before the next is over the threshold: at nine
// hundred metres out, thirteen seconds, that one is sent round.
const CLEAR_S = 22;
const CLEAR_BY_M = 400; // this far down its taxiway an arrival is off the runway, whatever that runs beside
// On a runway that is landed on and taken off from, the gap behind an
// arrival that a departure waiting at the hold needs: the one in front off
// the runway, two minutes clear to line up and roll.
const DEPARTURE_GAP_S = 200;
const MOST_STRETCH_S = 300; // the most an arrival is vectored out of its way to fit in behind the last
// A light aircraft that stays at the field flies its circuit on this side of
// the runway (-1 is left, as everywhere that has not published otherwise),
// and waits no longer than this, by flying further out before it turns, to
// fit in behind somebody: past that it leaves the circuit and goes elsewhere.
const CIRCUIT_SIDE = -1;
const MOST_EXTEND_S = 120;
// On the runway between the wheels touching and the power going on again.
const TOUCH_S = 4;
// With that, how long before the next one over the threshold it has to have
// been: on the runway, off it again, and the one behind not yet at the point
// where it would be sent round.
const TOUCH_GAP_S = 75;
// Behind somebody who lands to stay: this long after it has left the runway,
// which is the half minute before the threshold at which the one behind is
// sent round if it has not, and a little over.
const VACATED_S = 45;
// Somebody on final nearer than this, and the runway is not yours to take off
// from; and nearer than this, it is cleared to land. Metres for an airliner,
// and for anything slower as many seconds (`within`): a Cessna 6.5 km out is
// three minutes away, and three of those in the circuit kept you at the hold
// for a quarter of an hour. The second is the nearer of the two, so nobody is
// ever cleared to land on a runway that was then given to you.
const YOURS_OUT_M = 6500;
const CLEARED_OUT_M = 5500;
// From lining up to over the threshold again, about: the take-off and once round.
const CIRCUIT_S = 360;
// And this far round, on its crosswind, before the next one behind it rolls.
const CIRCUIT_CLEAR_M = 1500;
const LINE_UP_S = 120; // the least time to the next arrival that a departure lines up in
// Where the way on to a runway is well down it, an aeroplane does not go
// from there: it turns towards the threshold, taxis back along the runway,
// turns round at the end and has all of it. Done when going from the
// intersection would leave less than this, or less than this share of a
// shorter runway (`handling` fits a take-off to the whole length), and never
// for the first few hundred metres.
const BACKTRACK = { left: 2000, share: 0.85, least: 240, taxi: 11, turn: 3 };
const LINED_UP_S = 30; // what lining up takes where the way on is at the end: LINE_UP_S allows for it
const PUSH_LOOK_M = 700; // how far ahead of a taxiing aeroplane a push is held for it
const PUSH_CLEAR_M = 60; // and how close to the push counts as in the way
const PUSH_S = 90; // about how long a push takes, tug off included
// A taxiway that crosses a runway is on it for its width, or three times that
// at a slant. A way that stays on it for longer than this runs along it.
const CROSSING_M = 300;
// With you standing on a runway, nobody crosses it this near to you; and
// nobody anywhere on it once you are faster than a taxi.
const CROSS_YOU_M = 1500;
const CROSS_YOU_SPEED = 10;
// What you find round you when a field begins: nobody on your final or your
// runway for this long, nobody in the air this near, nor on the ground.
const YOURS_S = 240;
const ROOM_AIR_M = 4000;
const ROOM_GROUND_M = 80;
/** How long a field runs before you see it: a way in, a turnround and a way out. */
export const LEAD_IN_S = 1500;
const G = 9.81;

/** Anything small enough to fly a circuit rather than be vectored. */
const light = (type) => /^(CNJ|CN|BE|PA)/.test(String(type ?? ''));
/**
 * Of those, the ones with a propeller on the nose and wheels that stay down:
 * Cessnas and Pipers. A Beech in an airline's timetable is a 1900, which is
 * neither.
 */
export const piston = (type) => /^(CN(?!J)|PA)/.test(String(type ?? ''));

/** The shortest runway anything here flies from, and the shortest with a tower. */
export const STRIP_M = 450;
export const TOWER_M = 1400;

/**
 * What an aeroplane of this type does on this runway, as far as somebody
 * watching can tell: how fast it comes over the fence, where it puts its
 * wheels down, when it lifts off and how it climbs away.
 *
 * Everything used to fly an airliner's numbers, which a light aircraft wore
 * badly: a Cessna rotated at 144 knots after 1,200 m of runway and climbed
 * out at 240. Four kinds now, and each is then fitted to the runway it is on,
 * because the aeroplanes that use a 500 m strip are the ones that can: the
 * touchdown point moves up to a quarter of the way down, the approach is
 * flown slowly enough to stop by the end, and the take-off run is done at six
 * tenths of the length, or with 250 m to spare.
 *
 * `scale` is against `inbound`, which is the airliner's approach.
 */
export function handling(type, runwayM = 3000) {
  const t = String(type ?? '');
  const p = piston(t) ? { scale: 0.5, rotate: 29, accel: 1.5, climb: 41, angle: 5, nose: 9, touch: 130, far: 12000, fixed: true }
    : light(t) ? { scale: 0.62, rotate: 54, accel: 2.3, climb: 95, angle: 7.5, nose: 12, touch: 280, far: 30000 }
      : propScale(t) ? { scale: 0.86, rotate: 58, accel: 2, climb: 90, angle: 6.5, nose: 10, touch: 300, far: 30000 }
        : { scale: 1, rotate: 74, accel: 2.3, climb: 125, angle: 7.5, nose: 14, touch: 330, far: 30000 };
  p.touch = Math.min(p.touch, runwayM * 0.25);
  // As fast over the fence as the roll-out in `landing` can lose again.
  const stop = 0.95 * Math.sqrt(64 + 2 * 1.7 * Math.max(50, runwayM - 60 - p.touch));
  const slower = Math.min(1, stop / inbound(0) / p.scale);
  p.scale *= slower;
  p.rotate = Math.min(p.rotate, Math.sqrt(2 * p.accel * Math.max(120, Math.min(0.6 * runwayM, runwayM - 250))));
  p.climb = Math.max(p.climb * slower, p.rotate * 1.2);
  return p;
}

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
/** The speed of a landing roll a moment later, with this far left to the exit. */
function rolling(speed, left, dt) {
  const slow = left > 0 ? Math.max(8, Math.sqrt(64 + 2 * 1.7 * left)) : 8;
  // Down to a fast taxi and no slower until the exit is near: a light
  // aircraft is on the ground at sixty knots with a mile of runway to go.
  return Math.max(Math.min(slow, 15), Math.min(slow, speed - (speed > slow ? 2.4 : 0.9) * dt));
}
/** Seconds an airliner is on this runway, from the threshold to the exit. */
function rollOut(end, exit = end.lengthM - 60) {
  const { touch } = handling('', end.lengthM);
  let speed = inbound(0);
  let t = touch / speed;
  for (let at = touch; at < exit; t += 0.5) { speed = rolling(speed, exit - at, 0.5); at += speed * 0.5; }
  return t;
}
/** Seconds this one is on a runway from the threshold to an exit this far down it. */
function rollS(perf, exit) {
  let speed = inbound(0, perf.scale);
  let t = perf.touch / speed;
  for (let at = perf.touch; at < exit && t < 600; t += 0.5) { speed = rolling(speed, exit - at, 0.5); at += speed * 0.5; }
  return t;
}
/** Seconds from this far out to the threshold, on that profile. */
function eta(out, scale = 1) {
  let t = 0;
  for (let d = 0; d < out; d += 250) t += Math.min(250, out - d) / inbound(d + 125, scale);
  return t;
}

/** Whether somebody on final is as near, in time, as an airliner this far out. */
const within = (c, out) => eta(c.out, c.scale) < eta(out);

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
export function approachRoute(end, from, small, scale = small ? 0.62 : 1) {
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
    const v = inbound(left, scale);
    radii[i] = (v * v) / (G * Math.tan(25 * DEG));
  }
  return { kind, ...fillet(corners, radii) };
}

/**
 * Once round the field: from where it is on the climb-out, `at` metres past
 * the threshold and `right` of the line, up to the crosswind turn, across,
 * back down the downwind, and in by the same base turn and final a light
 * arrival flies (`approachRoute`, small). `extend` metres further upwind
 * before it turns, and so as many more coming back, is how a circuit is made
 * to wait. Not a longer downwind past the base turn: from the moment two of
 * them are on the same line they then have the same distance to go from the
 * same place, and so whoever is a minute and a half behind over the threshold
 * is three kilometres behind all the way round.
 */
export function circuitRoute(end, at, scale = 0.5, { side = CIRCUIT_SIDE, extend = 0, right = 0 } = {}) {
  const turn = at + 600 + extend;
  const corners = [{ x: right, y: at }, { x: 0, y: turn }, { x: side * 1400, y: turn }, { x: side * 1400, y: -3100 }, { x: 0, y: -2400 }, { x: 0, y: 0 }];
  let left = 0;
  const radii = corners.map(() => 0);
  for (let i = corners.length - 2; i >= 0; i -= 1) {
    left += Math.hypot(corners[i + 1].x - corners[i].x, corners[i + 1].y - corners[i].y);
    const v = inbound(left, scale);
    radii[i] = (v * v) / (G * Math.tan(25 * DEG));
  }
  return { kind: 'circuit', ...fillet(corners, radii) };
}

// The jet model is 35.2 m from tip to tip, and is drawn at one of four sizes;
// the propeller airliner has its own (airframes.js).
const SPAN_M = 35.2;
/** How big tower.js draws the jet for this type. */
export const jetSize = (type) => (/^(7[4-8]|33|34|35|38)/.test(type ?? '') ? 1.55 : light(type) ? 0.46
  : /^(ER|CR|E7|E9)/.test(type ?? '') ? 0.8 : 1);
/** Tip to tip, as drawn. */
export const spanOf = (type) => (propScale(type) ? PROP.span * propScale(type) : SPAN_M * jetSize(type));
// The room a stand has to have for each of the four, narrowest first: the
// span and three metres, and for a widebody the 7.5 m that code E asks for
// and a little, which also keeps it off a stand built for an A321.
const ROOM_M = [0.46, 0.8, 1, 1.55].map((size) => SPAN_M * size + (size > 1 ? 7.5 : 3));
/** A stand an airliner does not fit on: a light aircraft's own. */
export const ownStand = (stand) => Number.isFinite(stand?.pitch) && stand.pitch < ROOM_M[2];
const TIP_M = 3; // the least air between two wingtips
// Nose to tail as drawn, at size 1: liners/*.glb and light/*.glb.
const LINER_LENGTH_M = 43;
const LIGHT_LENGTH_M = 9.6;
/** Nose to tail, as drawn. */
export const lengthOf = (type) => (piston(type) ? LIGHT_LENGTH_M : propScale(type) ? PROP.length * propScale(type) : LINER_LENGTH_M * jetSize(type));
// OpenStreetMap puts a parking position where the nose wheel stops, and the
// nose wheel is about a seventh of the way back from the nose — an A320's
// five metres in thirty-eight, a Cessna's one in eight. A model is drawn
// round its middle, so its middle goes this much of its length back from
// that point, towards the way out. Put on the point itself, the nose stood
// half a fuselage further in, through the pier: at Schiphol half the parked
// aeroplanes had theirs inside a building.
const NOSE_WHEEL = 0.36;
// But never so far back that the tail is within this of the middle of the
// taxilane behind the stand, where the others drive past it: half a wide
// wingspan. A stand drawn too short for that keeps its aeroplane where it was.
const TAIL_CLEAR_M = 20;
/** The point an aeroplane this long stands on, at a stand: its middle; `most` metres back at most. */
export function standSpot(stand, length, most = Infinity) {
  const back = Math.min(length * NOSE_WHEEL, (stand.lane ?? Infinity) - length / 2 - TAIL_CLEAR_M, most);
  if (!stand.nose || !Number.isFinite(stand.heading) || !(back > 0)) return { lat: stand.lat, lon: stand.lon };
  return offset({ lat: stand.lat, lon: stand.lon, course: stand.heading }, back);
}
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
  const busy = clear.map((p) => ({ ...flat(p), at: flat(p), span: SPAN_M, length: LINER_LENGTH_M, heading: p.heading }));
  // Room at the stops, and room where the two really stand: set back from
  // stops that face each other, two aeroplanes come closer, tail to tail.
  // Side by side it is the wings that need the room; at an angle, or one
  // behind the other, whichever way round is the longer.
  const reach = (o, wings) => (wings ? o.span : Math.max(o.span, o.length));
  const roomy = (o, s, one) => {
    if (apart(o, s) < (o.span + one.span) / 2 + TIP_M) return false;
    const at = flat(standSpot(s.stand, one.length));
    const h = s.stand.heading * DEG;
    const [dx, dy] = [o.at.x - at.x, o.at.y - at.y];
    const beside = Math.abs(dx * Math.cos(h) - dy * Math.sin(h)) > Math.abs(dx * Math.sin(h) + dy * Math.cos(h));
    const wings = beside && !(Math.abs(wrap(o.heading - s.stand.heading)) > 30);
    return Math.hypot(dx, dy) >= (reach(o, wings) + reach(one, wings)) / 2 + TIP_M;
  };
  const made = [];
  // A few more draws than aeroplanes wanted: a field's third 747 in a row
  // may find its two wide stands taken, and the next name is an A320.
  for (let tries = Math.ceil(want * 1.5) + 4; tries > 0 && made.length < want; tries -= 1) {
    const who = name();
    const span = spanOf(who.type);
    const length = lengthOf(who.type);
    const kind = ROOM_M.findIndex((room) => room > span);
    const fits = (s, most) => !s.taken && s.room >= ROOM_M[kind] && s.room < most
      && busy.every((o) => roomy(o, s, { span, length }));
    const site = sites.find((s) => fits(s, ROOM_M[kind + 1] ?? Infinity)) ?? sites.find((s) => fits(s, Infinity));
    if (!site) continue;
    site.taken = true;
    const spot = standSpot(site.stand, length);
    busy.push({ x: site.x, y: site.y, at: flat(spot), span, length, heading: site.stand.heading });
    made.push({
      id: `s${made.length}`, phase: 'parked', ...who, span, ...spot,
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

/** Metres from a point to a line of points. */
function offLine(p, points) {
  let best = Infinity;
  const k = Math.cos(p.lat * DEG);
  for (let i = 1; i < points.length; i += 1) {
    const ax = (points[i - 1].lon - p.lon) * M * k; const ay = (points[i - 1].lat - p.lat) * M;
    const bx = (points[i].lon - p.lon) * M * k; const by = (points[i].lat - p.lat) * M;
    const len = (bx - ax) ** 2 + (by - ay) ** 2;
    const t = len > 0 ? clamp(-(ax * (bx - ax) + ay * (by - ay)) / len, 0, 1) : 0;
    best = Math.min(best, Math.hypot(ax + (bx - ax) * t, ay + (by - ay) * t));
  }
  return best;
}

/**
 * Somewhere to stand where the map has taxiways and not one parking position,
 * which is how most small fields are drawn: where a taxiway ends away from
 * the runway there is an apron or a hangar, mapped or not, and that is where
 * the aeroplanes are.
 *
 * On a strip that is seldom enough places, and its aeroplanes are small: the
 * rest stand beside the taxiways furthest from the runway, a wing's length
 * off them and clear of every other one, which is the grass along the
 * taxilane that such a field parks on.
 */
export function deadEnds(graph, strip = false, most = strip ? 6 : 12) {
  const runways = (graph.lines ?? []).filter((line) => line.kind === 'runway');
  const away = (p) => Math.min(Infinity, ...runways.map((line) => offLine(p, line.points)));
  const taxi = [...graph.adj].filter(([id]) => !graph.onRunway.has(id) && graph.nodes.get(id))
    .map(([id, list]) => ({ id, p: graph.nodes.get(id), next: [...new Set(list.map((e) => e.to))] }));
  const found = [];
  const room = (p, apart) => found.every((other) => metres(other, p) >= apart);
  for (const { id, p, next } of taxi) {
    if (found.length >= most) break;
    if (next.length !== 1 || away(p) < (strip ? 45 : 70) || !room(p, 30)) continue;
    found.push({ id, lat: p.lat, lon: p.lon, ref: '' });
  }
  if (!strip || found.length >= 4) return found;
  const k = (p) => Math.cos(p.lat * DEG);
  const far = taxi.filter((n) => n.next.length === 2).map((n) => ({ ...n, off: away(n.p) })).filter((n) => n.off >= 60 && n.off < 500).sort((a, b) => b.off - a.off);
  for (const { p, next } of far) {
    if (found.length >= most) break;
    const [a, b] = next.map((id) => graph.nodes.get(id));
    if (!a || !b) continue;
    // Thirteen metres off the taxiway, to whichever side is further from the runway.
    const along = Math.atan2((b.lon - a.lon) * k(p), b.lat - a.lat);
    const spots = [1, -1].map((side) => ({ lat: p.lat - (Math.sin(along) * 13 * side) / M, lon: p.lon + (Math.cos(along) * 13 * side) / (M * k(p)), ref: '' }))
      .sort((s1, s2) => away(s2) - away(s1));
    const spot = spots.find((q) => room(q, 24) && taxi.every((n) => metres(n.p, q) > 9));
    if (spot) found.push(spot);
  }
  return found;
}

/** The stands of a made-up apron: G1, G2 and so on, for grass. */
const APRON = { light: { pitch: 26, stands: 4 }, airline: { pitch: 40, stands: 3 } };

/**
 * The ground at a field where OpenStreetMap has a runway and nothing else,
 * which is most of the world's airfields: a strip of grass, and the
 * aeroplanes stand beside the end they take off from.
 *
 * So that is what is laid out, in the same form `groundAt()` gives: a short
 * lane beside the runway at the departure end, a few places to park along
 * it, a way on to the runway with a holding point on it, and a way off. With
 * no taxiway, whoever lands turns round on the runway and rolls back, which
 * is what happens on such a field; where the runway is one-way, up a
 * mountain, the lane is at the top, and landing ends where taking off begins.
 *
 * @param {number} side  1 for the right of the take-off direction, -1 for the left
 */
export function stripGround(landing, departing, { side = 1, airline = false } = {}) {
  const { pitch, stands: count } = APRON[airline ? 'airline' : 'light'];
  const L = departing.lengthM;
  const nodes = new Map(); const adj = new Map(); const onRunway = new Set();
  const put = (id, along, right = 0) => { nodes.set(id, offset(departing, along, right * side)); adj.set(id, []); return id; };
  const join = (a, b) => { const cost = metres(nodes.get(a), nodes.get(b)); adj.get(a).push({ to: b, cost }); adj.get(b).push({ to: a, cost }); };
  // Close in: every metre further from the runway is a metre nearer to
  // whatever the field has beside it, a ditch or a hedge or a road.
  const lane = departing.widthM / 2 + 26;
  // The way on is at the very end, the way off beyond the last stand, and
  // sixty metres of lane lie between the stands and the holding point: whoever
  // taxis in must never find the one waiting there in front of its nose, or
  // each waits for the other and the runway is shut.
  const on_ = 25; const first = on_ + 60; const off = first + pitch * count;
  // Where a landing ends: at the way off when it is ahead, and otherwise
  // where the roll-out is over and the aeroplane turns round.
  const opposite = Math.abs(wrap(landing.course - departing.course)) > 90;
  const stop = opposite ? off : Math.max(off + 80, Math.min(L - 60, 750));
  const marks = [...new Set([on_, off, stop, ...Array.from({ length: Math.floor(L / 150) }, (_, i) => (i + 1) * 150).filter((d) => d < L - 20 && [on_, off, stop].every((m) => Math.abs(m - d) > 40))])].sort((a, b) => a - b);
  marks.forEach((d, i) => { onRunway.add(put(`r${d}`, d)); if (i) join(`r${marks[i - 1]}`, `r${d}`); });
  put('hold', on_, departing.widthM / 2 + 14); put('in', on_, lane); put('out', off, lane);
  join(`r${on_}`, 'hold'); join('hold', 'in'); join(`r${off}`, 'out');
  const stands = [];
  let before = 'in';
  for (let k = 0; k < count; k += 1) {
    const d = first + pitch * (k + 0.5);
    put(`l${k}`, d, lane); put(`s${k}`, d, lane + 16);
    join(before, `l${k}`); join(`l${k}`, `s${k}`);
    before = `l${k}`;
    stands.push({ id: `s${k}`, ...nodes.get(`s${k}`), ref: `G${k + 1}` });
  }
  join(before, 'out');
  return {
    nodes, adj, onRunway, stands, holds: [{ id: 'hold', ...nodes.get('hold'), runways: [] }], taxiways: 1,
    made: true, pitch, exit: `r${stop}`,
  };
}

/**
 * Whether a take-off from this far down a runway begins with a taxi back to
 * its threshold. At an airport with a taxiway to each end the answer is no,
 * and at one with a single way on to the middle of the runway, which is most
 * of the small ones in the world, it is yes.
 */
export function backtrackFrom(end, along) {
  return along > BACKTRACK.least && end.lengthM - along < Math.min(BACKTRACK.left, end.lengthM * BACKTRACK.share);
}
/** As wide a turn as a runway has room for, wheels on the surface. */
const turnRadius = (end) => clamp(end.widthM / 2 - 5, 4, 18);
/**
 * The turn at the end of a backtrack, as points to follow from the
 * centreline: to one edge of the runway, round through the other on as wide
 * a half circle as the runway has, and back on to the line. `side` is the
 * edge it swings to first, 1 for the right of the take-off direction.
 */
export function turnRound(end, side = 1) {
  const r = turnRadius(end);
  const mid = 22 + r;
  const round = [0, 45, 90, 135, 180].map((deg) => offset(end, mid - r * Math.sin(deg * DEG), side * r * Math.cos(deg * DEG)));
  return [offset(end, mid + r + 30), ...round, offset(end, mid + 35), offset(end, mid + 70)];
}
/**
 * How fast a backtrack is taxied a moment later: briskly down the runway, at
 * a walk through the turns, and slowly up to where the roll begins.
 */
function backSpeed(way, s, speed, dt, walk = BACKTRACK.turn) {
  const here = on(way, s).heading;
  const bend = Math.max(Math.abs(wrap(on(way, s + 14).heading - here)), Math.abs(wrap(on(way, s + 40).heading - here)));
  const left = way.length - s;
  const want = bend > 12 ? walk : Math.min(BACKTRACK.taxi, Math.sqrt(36 + 2 * 0.8 * Math.max(0, left - 100)));
  return Math.max(0.5, speed + clamp(want - speed, -1.6 * dt, 0.7 * dt));
}

/** The longest runway a field has that is not water, in metres. */
export const longestM = (field) => (field?.runways ?? []).reduce((best, r) => (r.surface === 'water' ? best : Math.max(best, (r.lengthFt ?? 0) * FT)), 0);

/**
 * Which of the fields near you is the one whose traffic you are part of.
 *
 * An airport with a tower, as it always was, whenever there is one in the
 * list: nobody on final for Geneva loses the controller to the grass at
 * Annemasse. A strip when there is no such airport near, or when the strip is
 * the field you are at, within two and a half kilometres of it — which
 * standing on the apron at Annemasse is.
 *
 * @param {object[]} near  fields, nearest first, each with `runways`
 */
export function homeField(near, me) {
  const tower = near.find((f) => longestM(f) > TOWER_M);
  const strip = near.find((f) => longestM(f) >= STRIP_M);
  if (!tower || strip === tower) return strip ?? null;
  return metres(me, strip) < 2500 ? strip : tower;
}

/**
 * @param {object} o
 * @param {object} o.landing    the end in use, from approachEnds()
 * @param {object[]} o.departures  ends to take off from, best first. The first
 *   that can be taxied to is used: nobody has ever departed from 18R at
 *   Schiphol, because there is no way to get to that end of it.
 * @param {object|null} o.graph the ground, from groundAt(); null flies only
 * @param {object|null} o.apron when the ground has no taxiway at all, or on a
 *   strip none that gets an arrival to a stand, lay an apron out beside the
 *   runway: `{ side, airline }`, see stripGround()
 * @param {number|(ahead: number) => number} o.perHour  movements an hour; or
 *   what it is this many seconds from now, for a field whose day goes by
 * @param {number} o.parked     the most aeroplanes on the stands at the start
 * @param {() => number} o.random
 * @param {(kind: string, craft: object, extra?: object) => void} o.say
 * @param {() => object} o.name  a callsign for the next aeroplane
 * @param {object[]} o.ends     every end of the field, from approachEnds(), so
 *   that somebody on final for the far end of a runway in use is seen
 * @param {number} o.circuits   of the light aircraft that leave a stand, the
 *   part that stays in the circuit and flies touch-and-goes (movements.js'
 *   `circuitOdds`); none where the runway is landed on one way and left the other
 */
export function createAerodrome({ landing, departures = [landing], graph: mapped = null, apron = null, perHour = 24, parked = 22, random = Math.random, say = () => {}, name, ends = [], circuits = 0 }) {
  let graph = mapped;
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
  let playerOn = null; // 'runway' | 'final' | 'against' | null
  let playerOut = Infinity; // metres to the threshold, if on final
  let playerAt = null; // on a runway: which, how far along it and how fast
  // 'against': on final for the other end of a runway in use, towards the
  // ones that land on it or take off from it. This is that end.
  let playerAgainst = null;
  let playerCleared = false;
  let playerWaiting = false; // at the hold, and told to wait there
  const used = new Set(); // every point somebody may roll over
  let departing = departures[0] ?? landing;
  let routes = null;
  // Every end that can be taxied to first; only then one that takes a backtrack
  // from the far half of it, or Schiphol would leave from 18R after all.
  for (const back of [false, true]) {
    for (const end of graph?.taxiways && !routes ? departures : []) {
      departing = end;
      routes = plan(back);
      if (routes) break;
      used.clear();
    }
  }
  if (!routes) departing = departures[0] ?? landing;
  // On a strip, taxiways that do not get an arrival from the runway to a
  // stand are no use either: nobody could ever land.
  const strip = Math.max(landing.lengthM, departing.lengthM) < TOWER_M;
  if (routes && strip && apron && !routes.stands.some((stand) => stand.canArrive)) { routes = null; used.clear(); }
  if (!routes && apron && (!graph?.taxiways || strip)) {
    // Nothing mapped but the runway, or nothing a small field's aeroplanes can
    // use: the same runway both ways, and an apron of our own.
    departing = departures.find((end) => end.pair === landing.pair) ?? landing;
    graph = stripGround(landing, departing, apron);
    routes = plan();
    if (!routes) used.clear();
  }
  const same = landing.pair === departing.pair;
  // An airport where the runway is somebody's taxiway. Everything that keeps
  // such a runway one aeroplane's is for those alone: where the taxiways go
  // round it, the field is run as it always was.
  const narrow = Boolean(routes?.narrow);
  // How much longer than usual a departure has the runway before it rolls.
  const backS = routes?.backS ?? 0;
  // And the gap in the arrivals that takes, or that the way to the holding
  // point takes where it runs along the runway itself.
  const roomS = Math.max(backS, narrow ? (routes?.outRun ?? 0) / (TAXI * 0.75) : 0);
  // One runway, landed on one way and left the other: up the hill and down it.
  const opposite = same && Math.abs(wrap(landing.course - departing.course)) > 90;
  const shortest = Math.min(landing.lengthM, departing.lengthM);
  // Circuits are flown where one runway is landed on and left the same way:
  // the field of a flying school, and not Courchevel.
  const training = circuits > 0 && same && !opposite ? circuits : 0;
  // Between two arrivals; and where the one in front has to roll back down the
  // runway to leave it, the time that takes as well.
  const apart = SPACING_S + (graph?.made && routes?.exit && !opposite ? (routes.exit.along - 60) / TAXI + 40
    : !graph?.made && routes?.rollBack ? routes.rollBack / TAXI + 40 : 0);
  // A runway of its own for the arrivals, and airliners: as close as they
  // come at a hub. A light aircraft in front or behind keeps the longer gap:
  // it flies the same way in at another speed.
  // How long the one in front needs is the field's own: a fast exit at Denver
  // runs beside the runway for three hundred metres before it is clear of it.
  const close = same || strip ? apart : clamp(rollOut(landing, routes?.exit?.along) + Math.max(routes?.leave ?? 0, routes?.rollBack ?? 0) / TAXI + CLEAR_S, CLOSE_S, apart);
  const AIRLINER = { scale: 1 };
  const between = (a, b) => (a.scale > 0.8 && b.scale > 0.8 ? close : apart);
  // The far ends of the runways in use: landed on from there, you meet
  // everybody else nose to nose. On a one-way strip that is the end they take
  // off from.
  const reverse = ends.filter((e) => (e.pair === landing.pair && e.low !== landing.low)
    || (e.pair === departing.pair && e.pair !== landing.pair && e.low !== departing.low));
  function besideRunway(p) { return Math.abs(place(landing, p).right) < landing.widthM / 2 + (graph?.made ? 12 : 30); }
  /** On this runway itself, wheels on its surface. */
  function upon(end, p) { const q = place(end, p); return Math.abs(q.right) < end.widthM / 2 + 6 && q.along > -40 && q.along < end.lengthM + 40; }
  /** You, coming the other way down this runway, and this far from it. */
  const meeting = (end, within = Infinity) => playerOn === 'against' && playerAgainst.pair === end.pair && playerOut < within;
  // A departure leaves towards you, so none lines up with you closer than
  // this, and one already lined up goes only while you are further out than
  // that: it is then off the ground and turned away before you are close.
  const HEAD_ON_LINE_UP_M = 21000;
  const HEAD_ON_ROLL_M = 16000;

  /** Metres along this way in, from the exit, until the runway is free. */
  function leaving(points) {
    let most = 0;
    let at = 0;
    for (let i = 1; i < points.length && at < CLEAR_BY_M; i += 1) {
      const [a, b] = [points[i - 1], points[i]];
      const long = metres(a, b);
      for (let s = 0; s < long && at + s < CLEAR_BY_M; s += 10) {
        if (besideRunway({ lat: mix(a.lat, b.lat, s / long), lon: mix(a.lon, b.lon, s / long) })) most = at + s + 10;
      }
      at += long;
    }
    return most;
  }

  /**
   * Whether the runway is the only way to its own threshold: one runway for
   * everybody, and no taxiway from any stand to near enough its beginning.
   * Everything about backtracking is for such a field alone. A hub whose map
   * has a holding point or an exit in an odd place (Boston, Madrid, Zurich)
   * would otherwise be run one aeroplane at a time.
   */
  function onlyWay(mappedStands) {
    if (graph.made || landing.pair !== departing.pair) return false;
    const seen = new Set();
    for (const id of graph.onRunway) {
      const p = place(departing, graph.nodes.get(id));
      if (Math.abs(p.right) > 40 || p.along < -60 || p.along > departing.lengthM || backtrackFrom(departing, p.along)) continue;
      for (const e of graph.adj.get(id) ?? []) if (!graph.onRunway.has(e.to)) seen.add(e.to);
    }
    for (const id of seen) for (const e of graph.adj.get(id) ?? []) if (!graph.onRunway.has(e.to)) seen.add(e.to);
    const reached = [...seen].map((id) => graph.nodes.get(id));
    return !mappedStands.some((stand) => seen.has(stand.id) || reached.some((p) => metres(p, stand) < 130));
  }

  /** Every way in and out, once: from the hold to each stand and back. */
  function plan(far = false) {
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
    // Where nobody mapped a stand, the ends of the taxiways are the stands.
    const mappedStands = graph.stands?.length ? graph.stands : deadEnds(graph, departing.lengthM < TOWER_M);
    const lone = onlyWay(mappedStands);
    // Forty-two metres between two that are used, for airliners; what stands
    // on a strip is half the size.
    const pitch = graph.pitch ?? (departing.lengthM < TOWER_M ? 22 : graph.stands?.length ? 43 : 31);
    const wanted = String(departing.runway).toUpperCase();
    const start = offset(departing, 40);
    const holds = graph.holds
      .filter((h) => graph.adj.has(h.id) && (!h.runways.length || h.runways.includes(wanted)))
      .map((h) => ({ id: h.id, d: metres(h, start) })).filter((h) => h.d < 1400).sort((a, b) => a.d - b.d);
    // Without a mapped holding point: the nearest taxiway that is clear of it.
    // Sixty metres from the centreline at an airport; beside a strip, as far
    // as the strip is wide.
    const clear = departing.lengthM < TOWER_M ? departing.widthM / 2 + 6 : 60;
    const clearOf = taxi.filter((id) => {
      const p = place(departing, graph.nodes.get(id));
      return Math.abs(p.right) > clear && Math.abs(p.right) < 480 && p.along > -200 && p.along < departing.lengthM / 2;
    });
    // And where the only way on is in the far half: that one, and back down
    // the runway from it. Half the wind directions at a field with one
    // taxiway used to have nobody on the ground at all.
    const hold = holds[0] ?? near(start, clearOf) ?? near(start, !far || !lone ? [] : taxi.filter((id) => {
      const p = place(departing, graph.nodes.get(id));
      return Math.abs(p.right) > clear && Math.abs(p.right) < 480 && p.along >= departing.lengthM / 2 && p.along < departing.lengthM + 200;
    }));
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
    const every = Math.max(1, mappedStands.length / MOST_STANDS);
    const some = mappedStands.filter((_, i) => Math.floor(i / every) !== Math.floor((i - 1) / every));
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
      if (stands.some((s) => metres(s.at, stand) < pitch - 1)) continue;
      const path = walk(out.prev, via.id);
      // Whoever uses this stand, of about the size its neighbours leave
      // room for; never so far back that it passes the taxiway it leaves by.
      const length = clamp(stand.pitch ?? LINER_LENGTH_M, LIGHT_LENGTH_M, LINER_LENGTH_M * 1.55);
      let spot = standSpot(stand, length, via.d - 10);
      // Set back towards another one's tail: then on the stop, as it is drawn.
      if (stands.some((s) => metres(s.spot, spot) < pitch - 1)) spot = { lat: stand.lat, lon: stand.lon };
      if (stands.some((s) => metres(s.spot, spot) < pitch - 1)) continue;
      if (via.d > 1) path.unshift(spot);
      if (path.length < 2) continue;
      const one = { at: stand, spot, ref: String(stand.ref ?? ''), via: via.id, taken: null, canArrive: false };
      lazily(one, 'out', path);
      stands.push(one);
    }
    if (!stands.length) return null;
    // The exits: taxiway nodes joined to the runway, far enough down it.
    // On a short runway they are as far down it in proportion.
    const exits = [];
    for (const id of graph.onRunway) {
      const p = place(landing, graph.nodes.get(id));
      if (Math.abs(p.right) > 40 || p.along < Math.min(1150, landing.lengthM * 0.45) || p.along > landing.lengthM - 20) continue;
      if (graph.adj.get(id)?.some((e) => !graph.onRunway.has(e.to))) exits.push({ id, along: p.along });
    }
    exits.sort((a, b) => a.along - b.along);
    // And where every way off is behind an arrival by the time it has slowed
    // down: it stops, turns round on the runway and goes back to the last of
    // them. Nobody could land at such a field, so nobody left it either.
    const behind = () => {
      let last = null;
      for (const id of graph.onRunway) {
        const p = place(landing, graph.nodes.get(id));
        if (Math.abs(p.right) > 40 || p.along < 0 || p.along >= Math.min(1150, landing.lengthM * 0.45) || (last && p.along < last.along)) continue;
        if (graph.adj.get(id)?.some((e) => !graph.onRunway.has(e.to))) last = { id, along: p.along };
      }
      if (!last) return null;
      const along = clamp(landing.lengthM * 0.62, last.along + 150, landing.lengthM - 60);
      return { id: last.id, along, stop: offset(landing, along) };
    };
    const exit = graph.exit ? { id: graph.exit, along: place(landing, graph.nodes.get(graph.exit)).along }
      : exits.find((e) => e.along > Math.min(1500, landing.lengthM * 0.6)) ?? exits[exits.length - 1] ?? (lone ? behind() : null);
    let leave = 0; // the longest way off the runway
    let rollBack = 0; // and the longest way back along it first
    // On a runway in use, that is: another one is a taxiway today.
    const onIt = new Set([...graph.onRunway].map((id) => graph.nodes.get(id)).filter((p) => upon(landing, p) || upon(departing, p)));
    if (exit) {
      const back = dijkstra(dear, exit.id);
      for (const stand of stands) {
        if (!back.cost.has(stand.via)) continue;
        const path = walk(back.prev, stand.via).reverse();
        if (exit.stop) path.unshift(exit.stop);
        if (metres(path[path.length - 1], stand.spot) > 1) path.push(stand.spot);
        lazily(stand, 'in', path);
        leave = Math.max(leave, leaving(path));
        // With no way off ahead of it an arrival goes back down the runway
        // to one: this far, and the runway is its own until then.
        stand.backM = 0;
        for (let i = 1, d = 0; lone && i < path.length && onIt.has(path[i]); i += 1) { d += metres(path[i - 1], path[i]); stand.backM = d + 40; }
        rollBack = Math.max(rollBack, stand.backM);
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
    // Ninety metres to straighten up in, where the runway has them to give.
    const from = place(departing, graph.nodes.get(hold.id));
    const joins = Math.min(departing.lengthM - 30, Math.max(30, from.along));
    const back = lone && backtrackFrom(departing, joins);
    const entry = [graph.nodes.get(hold.id), offset(departing, joins),
      ...(back ? turnRound(departing, from.right < 0 ? -1 : 1) : [offset(departing, joins + Math.min(90, departing.lengthM * 0.07))])];
    entry.forEach((p) => used.add(p));
    // And where the way to the holding point itself runs along the runway, how far.
    let outRun = 0;
    for (const { key, points } of drawn) {
      if (key !== 'out') continue;
      let d = 0;
      for (let i = 1; i < points.length; i += 1) if (onIt.has(points[i - 1]) && onIt.has(points[i])) d += metres(points[i - 1], points[i]);
      outRun = Math.max(outRun, d);
    }
    let lined = null;
    let takes = null;
    // Round a turn no faster than its nose can follow: on a narrow runway that is a crawl.
    const crawl = Math.min(BACKTRACK.turn, turnRadius(departing) * 0.3);
    // A strip with one way between runway and apron: whoever waits at the
    // holding point stands in the way of whoever has just landed. Such a field
    // has one aeroplane moving at a time, and control() sees to that.
    // And so has an airport where the runway is somebody's taxiway: back down
    // it to the threshold, back along it to the way off, or along it to the
    // holding point. Whoever is on it that long is in the way of everybody.
    const narrow = lone && (back || rollBack > 0 || outRun > 150);
    const tight = narrow || (departing.lengthM < TOWER_M && drawn.some((d) => d.key === 'in' && d.points.some((p) => metres(p, graph.nodes.get(hold.id)) < 45)));
    return {
      stands, exit, leave, rollBack, tight, narrow, back, crawl, get lineUp() { return (lined ??= track(entry)); },
      /** Seconds more than an ordinary line-up that the runway is somebody's before the roll begins. */
      get backS() {
        if (!back) return 0;
        if (takes === null) {
          const way = this.lineUp;
          let v = 0; let at = 0;
          for (takes = 0; at < way.length && takes < 1200; takes += 0.5) { v = backSpeed(way, at, v, 0.5, crawl); at += v * 0.5; }
        }
        return Math.max(0, takes - LINED_UP_S);
      },
      outRun,
    };
  }

  const make = (phase, more) => {
    const craft = { id: (serial += 1), phase, since: clock, speed: 0, alt: 0, pitch: 0, gear: 1, bank: 0, ...(more.sign ? {} : name()), ...more };
    craft.perf ??= handling(craft.type, shortest);
    craft.scale = craft.perf.scale;
    crafts.push(craft);
    return craft;
  };
  const enter = (craft, phase) => { craft.phase = phase; craft.since = clock; craft.claim = null; };
  const gone = (craft) => { if (craft.stand) craft.stand.taken = null; craft.dead = true; };

  // Half the stands are full when you arrive, which is what an apron is.
  if (routes) {
    for (const stand of routes.stands) {
      if (crafts.length >= parked) break;
      // On grass they live there, and most of them are at home.
      if (random() < (graph.made ? 0.8 : 0.55)) stand.taken = make('parked', { stand, until: 60 + random() * 1500 });
    }
  }

  /**
   * One of these stands for an aeroplane of this type. A light aircraft goes
   * where an airliner does not fit, when there is such a place: it is on the
   * light aircraft's apron, and not between two airliners at the terminal.
   */
  const own = (s) => ownStand(s.at);
  const pickStand = (free, type) => {
    const tight = light(type) ? free.filter(own) : [];
    const from = tight.length ? tight : free;
    return from[Math.floor(random() * from.length)];
  };
  // Whoever is there already was put on the first stand that came up.
  if (routes) {
    for (const c of crafts) {
      if (!light(c.type) || own(c.stand)) continue;
      const free = routes.stands.filter((s) => !s.taken && own(s));
      if (!free.length) break;
      c.stand.taken = null;
      c.stand = pickStand(free, c.type);
      c.stand.taken = c;
    }
  }

  // The stand the player has been sent to, if any: { spot, span }.
  let yours = null;
  /** A stand an arrival of this type may be given: free, and clear of yours by its own wing. */
  const open = (s, type, mine = null) => !s.taken && s.canArrive
    && !(yours && metres(s.at, yours.spot) < (yours.span + spanOf(type)) / 2 + TIP_M)
    // Nor the place of somebody who is only out in the circuit.
    && !crafts.some((c) => c.circuit && c.home === s && c !== mine);
  const holding = () => crafts.filter((c) => c.phase === 'hold').sort((a, b) => a.since - b.since);
  /** Who has the runway: rolling out, taking off, or lined up on it. */
  const using = (end) => crafts.find((c) => (['landing', 'lineup', 'ready', 'takeoff'].includes(c.phase)
    && (same || c.end.pair === end.pair)) || (c.phase === 'taxiIn' && onStrip(c)) || (narrow && c.phase === 'taxiOut' && upon(end, c))) ?? null;
  /**
   * Somebody whose way crosses a runway in use, or runs along it, and is
   * about to drive on to it: whether it is anybody's just now. It waits short
   * of it for a landing or a take-off that has still to come by, for
   * somebody half a minute from the threshold, and for a backtrack. Taxiways
   * used to cross a runway as if it were another taxiway.
   *
   * At every field, not only where the runway is the taxiway: at eighteen
   * hubs one landing or take-off in sixteen had somebody driving across in
   * front of it. Where the taxiways go round the runway only a crossing is
   * waited for. A way that runs along a runway there for longer (Frankfurt's
   * 18, Madrid's 18L) is left as it was: holding everybody for the minutes
   * that takes stopped those fields altogether.
   */
  function holdShort(c) {
    for (const end of same ? [landing] : [landing, departing]) {
      // On it already; or just off it, on the exit it landed by, which bends
      // back towards the edge of the runway it is leaving.
      if (upon(end, c) || (c.phase === 'taxiIn' && end.pair === landing.pair && onStrip(c))) continue;
      let at = null; let first = 0;
      for (const d of [25, 50, 75]) {
        if (c.s + d > c.path.length) break;
        const p = on(c.path, c.s + d);
        if (upon(end, p)) { at = place(end, p).along; first = d; break; }
      }
      if (at === null) continue;
      // How far it then is on the runway: its width, or as far along it as
      // the way to the holding point runs where no taxiway does.
      let run = 25;
      while (run < 4000 && c.s + first + run <= c.path.length && upon(end, on(c.path, c.s + first + run))) run += 25;
      const need = 45 + run / 6;
      const along = run > (narrow ? 150 : CROSSING_M);
      if (along && !narrow) continue;
      // You, on that runway: lined up a mile away you may stand there for
      // minutes, and the field goes on behind you until you move.
      const you = playerOn === 'runway' && (narrow || (playerAt.end.pair === end.pair
        && (playerAt.speed > CROSS_YOU_SPEED || Math.abs(place(end, playerAt).along - at) < CROSS_YOU_M)));
      if (you || ((same || end === landing) && playerOn === 'final' && playerOut < need * 70)) return true;
      const busy = crafts.some((o) => {
        if (o === c) return false;
        // Along the runway to the holding point they go one at a time: a
        // queue for it would stand on the runway, and then nobody goes.
        if (narrow && along && c.phase === 'taxiOut' && (o.phase === 'hold' || (o.phase === 'taxiOut' && o.path.length - o.s < c.path.length - c.s))) return true;
        // Half a minute from the threshold, and then as long again to a crossing
        // two kilometres down the runway: without that, eighty seconds between
        // two arrivals never has a gap in it.
        if (o.phase === 'final') return (same || end === landing) && eta(o.out, o.scale) + (narrow ? 0 : Math.max(0, at) / 75) < need;
        if (o.phase === 'landing') return (same || end === landing) && (along || o.at < at + 80);
        if (!same && o.end?.pair !== end.pair) return false;
        if (o.phase === 'lineup') return true;
        return (o.phase === 'ready' || (o.phase === 'takeoff' && o.alt < 60)) && (along || place(end, o).along < at + 80);
      });
      if (busy) return true;
    }
    return false;
  }
  /** Off the runway it landed on, or not yet: an arrival waiting at its exit still has it. */
  // On a made-up apron the way in is back down the runway, however far that
  // is, and its lane is close beside it, so the runway ends nearer its own edge.
  // And where it goes back down a real runway to its way off, for as long as that is.
  const onStrip = (c) => ((c.s < CLEAR_BY_M || graph?.made) && besideRunway(c)) || c.s < (c.stand?.backM ?? 0);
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
      // Whoever has it keeps it, unless it is standing behind this one's tail
      // waiting for it to move: held short of the runway while this one
      // landed, and now the two would wait for each other.
      if (taxiing && o.claim === zone && o.phase !== c.phase && !(narrow && o.blocker === c)) return o.id;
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
    if (o.yieldTo != null || o.short || o.phase === 'hold' || o.phase === 'lineup') return true;
    return o.phase?.startsWith('taxi') ? waitingTurn(o.blocker, depth + 1) : false;
  }

  /** At the holding point, or in the queue for it. */
  function forRunway(o, depth = 0) {
    if (!o || depth > 8) return false;
    return o.phase === 'hold' || (o.phase === 'taxiOut' && forRunway(o.blocker, depth + 1));
  }

  /** Off the approach and up: on the runway's heading, or turning this far off it at once. */
  function round(c, busy, turn = 0, kind = 'goAround') {
    c.away = null; c.turn = turn; c.early = turn !== 0;
    say(kind, c, { busy }); c.around = true; enter(c, 'climb'); c.climb = 0; c.from = -c.out; c.end = landing;
    // Sent off to the side, somebody in the circuit goes elsewhere; sent
    // straight ahead it flies the next one.
    if (turn) c.circuit = false;
    c.rising = false;
    // The stand is somebody else's.
    if (c.stand) { c.stand.taken = null; c.stand = null; }
  }

  /**
   * You are on final: whoever would still be on the runway when you get
   * there, or be on top of you on the way, is turned off the approach to the
   * side it is on. They were on their way before anybody knew you were
   * coming, and one of the two has to go; a tower that let you find out at
   * four hundred feet sent every second visitor to a hub round.
   */
  function giveYouRoom() {
    // Further out than this you may only be passing, or a hundred knots
    // faster than you will be.
    if (playerOn !== 'final' || playerOut > 20000) return;
    const you = playerOut / 70;
    for (const c of crafts) {
      if (c.phase !== 'final' || c.out < 2000) continue;
      const before = you - eta(c.out, c.scale);
      if (before < between(c, AIRLINER) + 20 && before > -45) round(c, 'player', place(landing, c).right < 0 ? -90 : 90, 'breakOff');
    }
  }

  /**
   * A touch-and-go: down, and off again without leaving the runway. The
   * tower counts it as a landing and a take-off, so it is one of each that
   * the field does not have to find elsewhere: the next arrival and the next
   * departure are each put off by one.
   */
  function touchAndGo(c) {
    c.laps -= 1; c.touched = true; c.cleared = false; c.route = null; c.end = landing;
    enter(c, 'takeoff');
    say('touchAndGo', c);
    const one = gap(1);
    nextArrival = Math.max(nextArrival, clock) + one;
    nextDeparture = Math.max(nextDeparture, clock) + one;
  }

  /**
   * How long after this one is over the threshold the next may be: the gap
   * between any two arrivals, or as long as it takes this one to be off the
   * runway where that is longer. A light aircraft that lands at the beginning
   * of three kilometres of runway and leaves by the far exit is on it for
   * two minutes; one that touches and goes, for half a minute.
   */
  const behind = (o, perf, stops = !(o.circuit && o.laps > 0)) => (stops
    ? Math.max(between(o, perf), rollS(o.perf, routes?.exit?.along ?? landing.lengthM - 60) + VACATED_S)
    : TOUCH_GAP_S);

  /**
   * Somebody climbing out who is staying at the field turns into the circuit,
   * if it can be flown so as to come down in a gap: behind whoever is ahead
   * by as long as that one needs the runway, and as far ahead of whoever
   * follows; with somebody waiting to leave, room for them behind a landing
   * as well. It flies further out before it turns for that, up to two
   * minutes. Past that, or on its last time round with every stand taken, it
   * gives up the circuit and leaves like anybody else. True when it has joined.
   */
  function joinCircuit(c) {
    const leave = () => { c.circuit = false; say('leftCircuit', c); return false; };
    const p = place(landing, c);
    const { scale } = c.perf;
    const route = (extend) => circuitRoute(landing, p.along, scale, { extend, right: p.right });
    let way = route(0);
    const when = eta(way.length, scale);
    const waiting = playerWaiting || crafts.some((o) => o.phase === 'hold' || o.phase === 'taxiOut');
    const stops = c.laps <= 0;
    // You, at the hold, are given the runway when it is free and nobody is
    // within YOURS_OUT_M of it (`conflict`): so behind whoever is ahead by
    // the time that one has the runway and that much again, or a circuit full of them would keep you there all afternoon.
    const forYou = (o) => (playerWaiting ? (o.circuit && o.laps > 0 ? TOUCH_GAP_S - 30 : rollS(o.perf, routes?.exit?.along ?? landing.lengthM - 60)) + eta(YOURS_OUT_M) + 30 : 0);
    let slot = when;
    // With somebody waiting to go, you or anybody, room for them first:
    // the same gap a new arrival leaves them.
    const others = crafts.filter((o) => o !== c && o.phase === 'final').map((o) => ({
      t: eta(o.out, o.scale), before: behind(c, o.perf, stops), after: Math.max(waiting ? DEPARTURE_GAP_S + roomS : 0, forYou(o), behind(o, c.perf)),
    }));
    if (playerOn === 'final' || meeting(landing)) others.push({ t: playerOut / 70, before: apart, after: apart });
    for (const { t, before, after } of others.sort((a, b) => a.t - b.t)) if (slot > t - before && slot < t + after) slot = t + after;
    if (slot - when > MOST_EXTEND_S) return leave();
    // Half the wait on the way out and half on the downwind that lengthens.
    let extend = 0;
    for (let i = 0; i < 3 && slot > when; i += 1) {
      extend = Math.max(0, extend + ((slot - eta(way.length, scale)) * inbound(way.length, scale)) / 2);
      way = route(extend);
    }
    if (c.laps <= 0) {
      // The last one is to a full stop, and that needs somewhere to stand.
      // Its own, the one it left, if nobody has been put there since.
      const free = routes ? routes.stands.filter((s) => open(s, c.type, c)) : [];
      if (!free.length) return leave();
      c.stand = free.includes(c.home) ? c.home : pickStand(free, c.type); c.stand.taken = c;
      // A landing the field was owed anyway.
      nextArrival = Math.max(nextArrival, clock) + gap(1);
    }
    // As high as a light arrival flies its downwind.
    Object.assign(c, { route: way, ri: 1, out: way.length, end: landing, top: 460, height: c.alt, rising: true, around: false, cleared: false, early: false, turn: 0, gear: 1 });
    enter(c, 'final');
    fly(c, 0);
    return true;
  }

  function step(c, dt) {
    const t = clock - c.since;
    if (c.phase === 'final') {
      c.speed = inbound(c.out, c.scale);
      c.out -= c.speed * dt;
      // On the glide path from wherever it is, and level until it meets it.
      const { touch } = c.perf;
      const glide = Math.max(0, (c.out + touch - 30) * Math.tan(3 * DEG));
      c.alt = Math.min(c.top, glide);
      c.pitch = c.alt < glide - 1 ? 1 : 2.5;
      if (c.rising) {
        // Still on its way up from the runway, round the first two corners.
        c.height = Math.min(c.top, c.height + c.speed * Math.sin(c.perf.angle * DEG) * dt);
        c.alt = Math.min(c.height, glide);
        c.pitch = Math.min(6, c.perf.nose);
        if (c.height >= c.top) c.rising = false;
      }
      fly(c, dt);
      if (c.out < 900 && !c.cleared && !c.around) {
        // You have been given the far end and are coming: round, and off to the side at once.
        const head = playerCleared && meeting(landing, 8000);
        const busy = using(landing) ?? (playerOn === 'runway' || head ? 'player' : null);
        if (busy) {
          // Straight ahead on the runway's heading, or with you coming the
          // other way a right turn at once.
          round(c, busy, head ? 90 : 0);
          return;
        }
      }
      if (!c.cleared && within(c, CLEARED_OUT_M) && !using(landing) && playerOn !== 'runway' && !(playerCleared && meeting(landing)) && nextIn() === c) {
        c.cleared = true;
        say(c.circuit && c.laps > 0 ? 'clearedTouchAndGo' : 'clearedLand', c);
      }
      // The flare: the last twenty metres take longer than the slope says.
      if (c.out < 60) { c.alt = Math.max(0, (touch + 30) * Math.tan(3 * DEG) * (1 - clamp((60 - c.out) / (touch + 70), 0, 1)) ** 2); c.pitch = 5; }
      if (c.out < -touch) {
        c.alt = 0; c.at = -c.out;
        if (c.circuit && c.laps > 0) touchAndGo(c); else enter(c, 'landing');
      }
      return;
    }
    if (c.phase === 'landing') {
      const exit = routes?.exit?.along ?? landing.lengthM - 60;
      const left = exit - c.at;
      c.speed = rolling(c.speed, left, dt);
      c.at += c.speed * dt;
      c.pitch = Math.max(0, 4 - t * 1.6);
      Object.assign(c, offset(landing, c.at), { heading: landing.course });
      if (c.at >= exit) {
        if (!c.stand?.canArrive) {
          const free = routes?.stands.filter((s) => open(s, c.type)) ?? [];
          if (!free.length) { gone(c); return; }
          c.stand = pickStand(free, c.type);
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
      // Turning round on the runway is done on the spot, not while rolling
      // backwards. Only on a strip: at an airport every sharp exit and the end
      // of every push would crawl, and Geneva lost one landing in eight.
      // And at an airport by whoever has landed and goes back down the runway.
      if ((strip || c.s < (c.phase === 'taxiIn' ? c.stand?.backM ?? 0 : 0)) && Math.abs(wrap(here.heading - c.heading)) > 75) { want = Math.min(want, 1.2); c.speed = Math.min(c.speed, 2.5); }
      // A one-way zone ahead: claim it, or wait short of it for whoever has it.
      const next = nextZone(c);
      // Kept until the last of that zone is behind, gaps included.
      if (c.claim != null && next?.zone !== c.claim) c.claim = null;
      c.yieldTo = null;
      // Short of a runway that is somebody's: there it waits, and a one-way
      // stretch beyond the runway is not kept for it meanwhile. Whoever has
      // just landed and left by that stretch would stand waiting for it, in
      // its way.
      c.short = holdShort(c);
      if (c.short) {
        want = 0;
        if (next && next.at > c.s) c.claim = null;
      } else if (next && c.claim !== next.zone && c.s > next.at - GIVE_WAY_M - 80) {
        c.yieldTo = (c.waiting ?? 0) < GIVE_UP_S ? giveWay(c, next.zone) : null;
        if (c.yieldTo === null) c.claim = next.zone;
      }
      if (c.yieldTo !== null) {
        c.waiting = (c.waiting ?? 0) + dt;
        want = Math.min(want, Math.sqrt(2 * 0.6 * Math.max(0, next.at - GIVE_WAY_M - c.s)));
      } else if (c.speed > 2) c.waiting = 0;
      const blocked = [...crafts, ...(player ? [player] : [])].find((o) => {
        if (o === c || o.alt > 20 || o.phase === 'final') return false;
        // Still on the runway, behind the one at the holding point: that one
        // is waiting for the runway, which is to say for us. It is passed,
        // close, rather than both standing there until the field is closed.
        if (o.phase === 'hold' && c.phase === 'taxiIn' && onStrip(c)) return false;
        // Nor, with one taxiway between runway and apron, is one that has
        // left the runway held up by it, or by the queue behind it, while
        // another arrival is still on the runway: all of them would stand there.
        if (narrow && c.phase === 'taxiIn' && forRunway(o) && crafts.some((x) => x.phase === 'taxiIn' && onStrip(x))) return false;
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
        if (o.phase === 'parked' && d > (graph.made ? graph.pitch * 0.6 : 45)) return false;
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
      // Nose in: facing against the way out. Where there is no tug, on the
      // grass, an aeroplane is turned round by hand to face the way it leaves.
      const out = c.stand.out;
      const h = wrap(on(out, 3).heading + (noTug(c) ? 0 : 180));
      c.heading ??= h;
      if (noTug(c)) c.heading += clamp(wrap(h - c.heading), -9 * dt, 9 * dt);
      if (!c.lat) Object.assign(c, { lat: c.stand.spot.lat, lon: c.stand.spot.lon });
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
      c.speed = routes.back ? backSpeed(routes.lineUp, c.s, c.speed, dt, routes.crawl) : Math.min(6, c.speed + 0.7 * dt);
      c.s += c.speed * dt;
      const now = on(routes.lineUp, c.s);
      Object.assign(c, { lat: now.lat, lon: now.lon });
      // Looking less far ahead round a turn that is a wing's length across.
      c.heading += clamp(wrap(on(routes.lineUp, c.s + (routes.back ? 4 : 9)).heading - c.heading), -25 * dt, 25 * dt);
      if (c.s >= routes.lineUp.length) { c.heading = departing.course; c.at = place(departing, c).along; c.speed = 0; enter(c, 'ready'); }
      return;
    }
    if (c.phase === 'ready') {
      const other = same ? nextIn() : null;
      const clear = !crafts.some((o) => o !== c && ((['landing', 'takeoff'].includes(o.phase) && (same || o.end.pair === departing.pair) && !(o.phase === 'takeoff' && o.alt > 60))
        // Nor under somebody who has just gone around.
        || (o.phase === 'climb' && o.around && o.climb < 5000)
        // Nor behind a touch-and-go that is still straight ahead: once it
        // has turned crosswind the way out is clear.
        || (o.circuit && (o.phase === 'climb' || (o.phase === 'final' && o.rising && o.route.length - o.out < CIRCUIT_CLEAR_M)))
        // Nor into somebody still crossing further down.
        || (narrow && o.phase.startsWith('taxi') && upon(departing, o) && place(departing, o).along > c.at - 60)));
      if (clear && playerOn !== 'runway' && !meeting(departing, HEAD_ON_ROLL_M) && (t > 4 || (other && other.out < 6000))) { say('clearedTakeoff', c); enter(c, 'takeoff'); }
      return;
    }
    if (c.phase === 'takeoff') {
      // A touch-and-go has no brakes to let go of: it is rolling already.
      if (t < 5 && !c.touched) return;
      const { rotate, accel, nose } = c.perf;
      const end = c.end ?? departing;
      // Wheels down, flaps up, power on: a few seconds of runway at about the
      // speed it came down with, and only then the take-off.
      const settling = c.touched && t < TOUCH_S;
      c.speed = settling ? Math.max(rotate * 0.85, c.speed - 1.5 * dt) : Math.min(rotate * 1.16, c.speed + accel * dt);
      c.at += c.speed * dt;
      const flying = !settling && c.speed > rotate;
      c.pitch = clamp(c.pitch + (flying ? 2.6 : -3) * dt, 0, nose);
      if (flying && c.pitch > nose / 2) c.alt += c.speed * Math.sin((c.pitch - Math.min(4, nose * 0.3)) * DEG) * dt;
      Object.assign(c, offset(end, c.at), { heading: end.course });
      if (c.alt > 130) {
        c.from = c.at; c.climb = 0; enter(c, 'climb');
        if (c.touched) c.touched = false; else say('airborne', c);
      }
      return;
    }
    if (c.phase === 'climb') {
      // Staying at the field: round again from here, if there is room.
      if (c.circuit && !c.early && c.alt >= 130 && joinCircuit(c)) return;
      c.climb += c.speed * dt;
      c.speed = Math.min(c.perf.climb, c.speed + 0.9 * dt);
      c.pitch = clamp(c.pitch + 3 * dt, 0, Math.min(11, c.perf.nose));
      // "Climb to three thousand feet": kept a thousand feet under anybody
      // coming in within ten kilometres until clear of them, as a controller
      // would. Already level with them or above, it climbs on and away. Never
      // below a thousand feet, though: held at four hundred it would fly on
      // for kilometres just over the ground and never make its turn.
      let ceiling = Infinity;
      for (const o of crafts) {
        if (o.phase === 'final' && o.alt > c.alt + 150 && metres(o, c) < (o.circuit ? 5000 : 10000)) ceiling = Math.min(ceiling, Math.max(300, o.alt - 300));
        // And under anybody climbing out close by who is above, or level and
        // first: a go-around behind a light aircraft that has just left
        // catches it up, and is held under it until they are apart.
        const first = o.alt > c.alt + 1 || (o.alt > c.alt - 1 && (c.around && !o.around ? true : Boolean(c.around) === Boolean(o.around) && o.id < c.id));
        if (o !== c && o.phase === 'climb' && first && metres(o, c) < 2600) {
          ceiling = Math.min(ceiling, Math.max(300, o.alt - 160));
          // Both held at a thousand feet, it is told to slow down rather than pass.
          const bearing = Math.atan2((o.lon - c.lon) * Math.cos(c.lat * DEG), o.lat - c.lat) / DEG;
          if (c.around && Math.abs(wrap(bearing - c.heading)) < 60) c.speed = Math.min(c.speed, Math.max(o.speed, 60));
        }
      }
      if (c.alt < ceiling) c.alt = Math.min(Math.max(c.alt, ceiling), c.alt + c.speed * Math.sin(c.perf.angle * DEG) * dt);
      if (t > 6 && !c.perf.fixed) c.gear = 0;
      // Out along the runway to a thousand feet, then round to wherever it is
      // going: the destination's bearing when the route table knows it.
      const high = c.alt >= 300;
      const target = !high && !c.early ? c.end.course : Number.isFinite(c.away) ? c.away : c.end.course + (c.turn ?? 0);
      const off = wrap(target - c.heading);
      c.bank = clamp(off * 1.2, -22, 22);
      c.heading += clamp(off, -2.2 * dt, 2.2 * dt);
      c.lat += (Math.cos(c.heading * DEG) * c.speed * dt) / M;
      c.lon += (Math.sin(c.heading * DEG) * c.speed * dt) / (M * Math.cos(c.lat * DEG));
      if (c.climb > c.perf.far) gone(c);
    }
  }

  let player = null;
  /** Leaves its stand under its own power: a light aircraft, and anything on grass. */
  const noTug = (c) => Boolean(graph?.made) || piston(c.type);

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
    giveYouRoom();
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
        const perf = handling(who.type, shortest);
        // The circuit for anything that flies like a light aircraft here.
        const small = light(who.type) || perf.scale < 0.7;
        const from = Number.isFinite(who.away) ? who.away : random() * 360;
        queued = { who, small, perf, route: approachRoute(landing, from, small, perf.scale) };
      }
      const { who, small, perf, route } = queued;
      const { scale } = perf;
      const when = eta(route.length, scale);
      // With somebody waiting to go from the same runway, room for them too.
      const least = same && (playerWaiting || crafts.some((c) => c.phase === 'hold' || c.phase === 'taxiOut')) ? DEPARTURE_GAP_S + roomS : 0;
      let slot = when;
      for (const c of crafts) if (c.phase === 'final') slot = Math.max(slot, eta(c.out, c.scale) + Math.max(least, between(c, perf)));
      // Behind somebody about to take off into the circuit, too: sent in
      // now it would be beside them on the downwind, and one of the two
      // would have to go somewhere else.
      for (const c of crafts) if (c.circuit && ['lineup', 'ready', 'takeoff', 'climb'].includes(c.phase)) slot = Math.max(slot, CIRCUIT_S + between(c, perf));
      if (playerOn === 'final' || meeting(landing)) slot = Math.max(slot, playerOut / 70 + apart);
      // Not a light aircraft: its circuit begins nine kilometres out, and
      // sent further out it would be under the airliners on their final.
      const room = slot - when <= (small ? 0 : MOST_STRETCH_S)
        && !(routes?.tight && crafts.some((c) => ['push', 'taxiOut', 'hold', 'lineup', 'ready'].includes(c.phase)))
        // Nobody is sent in towards somebody coming out the same way.
        && !(opposite && crafts.some((c) => ['lineup', 'ready', 'takeoff'].includes(c.phase) || (c.phase === 'climb' && !c.around && c.climb < 8000)));
      const free = routes ? routes.stands.filter((s) => open(s, who.type)) : [];
      if (room && (!routes || free.length)) {
        const way = stretched(route, slot - when, scale);
        const c = make('final', { ...who, perf, out: way.length, route: way, end: landing, top: small ? 460 : 1220, bank: 0 });
        // The stand is known before it lands, so ground knows where it will taxi.
        if (free.length) { c.stand = pickStand(free, who.type); c.stand.taken = c; }
        c.alt = Math.min(c.top, (c.out + perf.touch - 30) * Math.tan(3 * DEG));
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
      const oneWayIn = routes.tight && crafts.some((c) => ['final', 'landing', 'taxiIn'].includes(c.phase));
      const ready = moving < most && !oneWayIn ? due.find((c) => !inTheWay(c.stand, busy)) : null;
      const coming = moving < most && due.length > 0 && !ready;
      if (ready) {
        ready.nose = ready.heading; ready.s = 0; ready.reach = pushReach(ready.stand); ready.end = departing;
        ready.turn = (random() < 0.5 ? -1 : 1) * (30 + random() * 110);
        if (training) {
          // Where circuits are flown, whoever leaves turns away from them
          // (an airliner turns towards where it is going, as it did).
          ready.turn = -CIRCUIT_SIDE * Math.abs(ready.turn);
          if (piston(ready.type) && random() < training) { ready.circuit = true; ready.home = ready.stand; ready.laps = SESSION.least + Math.floor(random() * (SESSION.most - SESSION.least + 1)); }
        }
        if (noTug(ready)) {
          ready.path = ready.stand.out; ready.stand.taken = null; ready.stand = null;
          enter(ready, 'taxiOut');
          say('taxi', ready);
        } else {
          enter(ready, 'push');
          say('push', ready);
        }
      }
      if (coming) nextDeparture = clock + 12;
      else nextDeparture = clock + gap(0.6 + random() * 0.8);
    }
    const first = holding()[0];
    if (first && !using(departing) && playerOn !== 'runway' && !playerCleared && !playerWaiting) {
      // Two minutes before the next one is over the fence: line up, roll, go.
      const next = same ? nextIn() : null;
      const inbound = Math.min(next ? eta(next.out, next.scale) : Infinity, same && playerOn === 'final' ? playerOut / 70 : Infinity);
      // And on a one-way runway not while anybody is coming in at all.
      const headOn = opposite && (playerOn === 'final' || crafts.some((c) => c.phase === 'final' || c.phase === 'landing'));
      // A backtrack first, where the way on is far down the runway: that much longer.
      if (inbound > LINE_UP_S + backS && !headOn && !meeting(departing, HEAD_ON_LINE_UP_M + backS * 70)) { first.s = 0; enter(first, 'lineup'); say('lineUp', first); }
    }
  }

  /** Where you are, for everybody else: on a runway in use, on final, or neither. */
  function see(me) {
    player = me && me.onGround ? { lat: me.lat, lon: me.lon, alt: 0, heading: me.heading, speed: me.speed ?? 0, phase: 'player' } : null;
    playerOn = null; playerOut = Infinity; playerAgainst = null; playerAt = null;
    if (!me) return;
    for (const end of same ? [landing] : [landing, departing]) {
      const p = place(end, me);
      const strip = p.along > -80 && p.along < end.lengthM + 80 && Math.abs(p.right) < end.widthM / 2 + 12;
      if (strip && (me.aglM ?? 0) < 60) { playerOn = 'runway'; playerAt = { end, lat: me.lat, lon: me.lon, speed: me.speed ?? 0 }; }
    }
    const p = place(landing, me);
    if (!me.onGround && !playerOn && p.along < 0 && p.along > -30000 && Math.abs(p.right) < 400 - p.along * 0.22
      && Math.abs(wrap(me.heading - landing.course)) < 45 && me.aglM < 300 - p.along * 0.11) {
      playerOn = 'final'; playerOut = -p.along;
    }
    if (playerOn || me.onGround || !reverse.length) return;
    // Of parallel runways the one whose centreline you are nearest to is the
    // one you are on final for; if that one is not in use, nobody meets you.
    let best = null;
    for (const end of ends) {
      const q = place(end, me);
      if (q.along < 0 && q.along > -30000 && Math.abs(q.right) < 400 - q.along * 0.22
        && Math.abs(wrap(me.heading - end.course)) < 45 && me.aglM < 300 - q.along * 0.11
        && (!best || Math.abs(q.right) < best.off)) best = { end, off: Math.abs(q.right), out: -q.along };
    }
    if (best && reverse.includes(best.end)) { playerOn = 'against'; playerOut = best.out; playerAgainst = best.end; }
  }

  /**
   * What is in the way of you landing on the far end of a runway in use, or
   * null: anybody on it, an arrival on final for it or a departure leaving
   * towards you.
   */
  function against() {
    if (playerOn !== 'against') return null;
    const { pair } = playerAgainst;
    const mine = (c) => same || c.end?.pair === pair;
    const on = crafts.find((c) => mine(c) && (['landing', 'lineup', 'ready', 'takeoff'].includes(c.phase)
      || (c.phase === 'taxiIn' && pair === landing.pair && onStrip(c))));
    if (on) return { kind: 'runway', craft: on };
    // Climbing out towards you, or going round towards you, until it has turned away.
    const leaving = crafts.find((c) => mine(c) && c.phase === 'climb' && !c.early && c.climb < 4000);
    if (leaving) return { kind: 'departure', craft: leaving };
    // An arrival is in the way if it would be on the runway when you are:
    // down less than a minute and a half before you, or not two minutes
    // after you have rolled out and left it.
    if (pair !== landing.pair && !same) return null;
    const mineAt = playerOut / 70;
    const coming = crafts.find((c) => c.phase === 'final' && eta(c.out, c.scale) > mineAt - 90 && eta(c.out, c.scale) < mineAt + 120);
    return coming ? { kind: 'final', craft: coming } : null;
  }

  function advance(seconds, most) {
    let left = seconds;
    while (left > 1e-6) {
      const h = Math.min(most, left);
      clock += h; left -= h;
      control();
      for (const c of crafts) step(c, h);
      for (let i = crafts.length - 1; i >= 0; i -= 1) if (crafts[i].dead) crafts.splice(i, 1);
    }
  }

  return {
    get crafts() { return crafts; },
    get stands() { return routes?.stands ?? []; },
    /** Points to stand on the terrain; write `h` on them before the first update. */
    get points() { return [...used]; },
    landing, departing, same,
    /** Whether a departure taxis back down the runway to its threshold before it goes. */
    backtrack: Boolean(routes?.back),
    /** The most movements an hour to ask of it, arrivals and departures together. */
    most: routes?.narrow ? MOST_BACK : same ? MOST_ON_ONE : Math.min(MOST_ON_TWO, Math.round((1.8 * 3600) / close)),
    /** What stands between somebody and the runway, for the tower to say. */
    conflict(end = departing) {
      const busy = using(end);
      if (busy) return { kind: 'runway', craft: busy };
      // The first there, which is not always the nearest: a jet overtakes a Cessna.
      const next = same || end === landing
        ? crafts.filter((c) => c.phase === 'final' && within(c, YOURS_OUT_M)).sort((a, b) => a.out - b.out)[0] : null;
      return next ? { kind: 'final', craft: next } : null;
    },
    /** How many are ahead of somebody this far out. */
    ahead: (out) => crafts.filter((c) => c.phase === 'final' && c.out < out),
    /** The tower has given you the runway: nobody else lines up. */
    hold(yes) { playerCleared = yes; },
    /** You are waiting for the runway: you are next, and nobody lines up before you. */
    wait(yes) { playerWaiting = yes; },
    /**
     * The stand you have been sent to is yours: no arrival is given it, nor
     * one so close that its wing would reach yours. `null` gives it back.
     */
    reserve(spot, span = SPAN_M) { yours = spot ? { spot, span } : null; },
    get player() { return { on: playerOn, out: playerOut, end: playerOn === 'against' ? playerAgainst : playerOn === 'final' ? landing : null }; },
    against,

    /**
     * Runs the field before anybody sees it. A field starts with everybody
     * on a stand, and the first arrival twenty-six kilometres out: looked at
     * from there, no airport in the world had anything moving for the first
     * minutes, nor a landing for the first ten. In steps of a second, which
     * is all it needs with nobody watching; call it LEAD_IN_S in all.
     */
    lead(seconds) { see(null); advance(seconds, 1); },
    /**
     * And then finds you in the middle of it. Nobody was told you were
     * there, so whoever is in your way is taken out: on the runway you are
     * on, about to land on it, or simply too near.
     */
    makeRoom(me) {
      see(me);
      const near = (c) => {
        const d = metres(me, c);
        if (me.onGround) return c.alt < 30 && d < (c.phase === 'parked' ? 55 : ROOM_GROUND_M);
        return c.alt > 1 && d < ROOM_AIR_M;
      };
      // On your runway: the landing one, the departure one, or both in one.
      const under = (end) => playerOn === 'runway' && Math.abs(place(end, me).right) < end.widthM / 2 + 12;
      const short = playerOn === 'final' && playerOut < 9000;
      const mine = (c) => {
        if (c.phase === 'final') {
          return under(landing) ? eta(c.out, c.scale) < YOURS_S
            : playerOn === 'final' && Math.abs(eta(c.out, c.scale) - playerOut / 70) < apart;
        }
        if (!['landing', 'lineup', 'ready', 'takeoff'].includes(c.phase) && !(c.phase === 'taxiIn' && onStrip(c))) return false;
        const end = c.phase === 'landing' || c.phase === 'taxiIn' ? landing : departing;
        return under(end) || (short && (same || end === landing));
      };
      for (let i = crafts.length - 1; i >= 0; i -= 1) {
        const c = crafts[i];
        // Not moved yet, it stands on its stand.
        const at = Number.isFinite(c.lat) ? c : { ...c, ...c.stand?.at, phase: c.phase, alt: 0 };
        if (near(at) || mine(c)) { gone(c); crafts.splice(i, 1); }
      }
      // On short final for the far end: whoever would meet you head on.
      if (playerOn === 'against' && playerOut < 9000) {
        for (let found = against(); found; found = against()) { gone(found.craft); crafts.splice(crafts.indexOf(found.craft), 1); }
      }
    },

    /** @param {object|null} me  { lat, lon, aglM, onGround, heading } */
    update(dt, me = null) {
      see(me);
      advance(Math.min(dt, 20), 0.25);
    },
  };
}
export { KT, FT };
