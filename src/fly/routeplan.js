/**
 * A route between two airfields along radio beacons, and whether the
 * aeroplane can fly it: how much runway it needs at each end and how much
 * fuel on the way.
 *
 * The route is believable, not official. Airways are not published as free
 * and complete data for Europe, so what this does is what an airway does:
 * go from beacon to beacon with as little detour as there is to be had.
 *
 * The numbers come from performance.json, measured by flying each model in
 * public/fdm (scripts/measure-performance.mjs). They hold for this simulator
 * and for nothing else.
 */
import { bearingBetween, distanceBetween } from './plan.js';

const FT = 0.3048;
const KT = 0.514444;
const DEG = Math.PI / 180;

// ---- the way ---------------------------------------------------------------

const LEG_MIN = 25000; // a beacon nearer than this to the last one is no leg
const LEG_MAX = 260000; // about as far as a VOR is received up high
const CLEAR_OF_FIELD = 15000; // no beacon on top of either airfield
const STRAY = 1.12; // no route more than this times the straight line
// What a corner costs, in metres per degree: a route with a kink is worse
// than one a little longer without.
const TURN_COST = 120;
// And what a leg costs, so that a shorter list of beacons wins a tie.
const LEG_COST = 1500;
// A leg longer than this costs half its excess again. Without it the way from
// Genk to Melun was one beacon in 337 km, which is a straight line.
const LEG_FAIR = 120000;
const legCost = (metres) => metres + LEG_COST + Math.max(0, metres - LEG_FAIR) * 0.5;

const turn = (a, b, c) => {
  const d = Math.abs(bearingBetween(b, c) - bearingBetween(a, b)) % (2 * Math.PI);
  return (d > Math.PI ? 2 * Math.PI - d : d) / DEG;
};

/**
 * The beacons to fly over, in order, none when it is too short for one.
 *
 * @param {{lat, lon}} from
 * @param {{lat, lon}} to
 * @param {{ident, name, lat, lon, mhz}[]} beacons
 */
export function routeAlong(from, to, beacons) {
  const direct = distanceBetween(from, to);
  if (direct < 2 * CLEAR_OF_FIELD) return [];
  // Only what lies in the ellipse the longest allowed route would fill.
  const near = [];
  for (const b of beacons) {
    const out = distanceBetween(from, b);
    if (out < CLEAR_OF_FIELD || out > direct * STRAY) continue;
    const back = distanceBetween(b, to);
    if (back < CLEAR_OF_FIELD || out + back > direct * STRAY) continue;
    near.push({ b, out, back });
  }
  near.sort((x, y) => (x.out - x.back) - (y.out - y.back));
  // The best way to each beacon, taken in order of how far along they are.
  const best = near.map(({ b, out }) => ({ cost: out <= LEG_MAX ? legCost(out) : Infinity, flown: out, prev: null, b }));
  for (let i = 0; i < near.length; i += 1) {
    for (let j = 0; j < i; j += 1) {
      if (best[j].cost === Infinity) continue;
      const leg = distanceBetween(near[j].b, near[i].b);
      if (leg < LEG_MIN || leg > LEG_MAX) continue;
      const bend = turn(best[j].prev?.b ?? from, near[j].b, near[i].b);
      if (bend > 70) continue;
      const cost = best[j].cost + legCost(leg) + bend * TURN_COST;
      if (cost < best[i].cost) best[i] = { cost, flown: best[j].flown + leg, prev: best[j], b: near[i].b };
    }
  }
  let end = null;
  let least = Infinity;
  near.forEach(({ back }, i) => {
    const node = best[i];
    if (node.cost === Infinity || back > LEG_MAX || node.flown + back > direct * STRAY) return;
    const bend = turn(node.prev?.b ?? from, node.b, to);
    if (bend > 70) return;
    const cost = node.cost + legCost(back) + bend * TURN_COST;
    if (cost < least) { least = cost; end = node; }
  });
  const out = [];
  for (let node = end; node; node = node.prev) out.unshift(node.b);
  return out;
}

export function routeLength(points) {
  let sum = 0;
  for (let i = 1; i < points.length; i += 1) sum += distanceBetween(points[i - 1], points[i]);
  return sum;
}

// ---- the aeroplane -----------------------------------------------------------

/** A value off a table of [x, y, ...], straight lines between and flat outside. */
function read(table, x, column = 1) {
  const rows = table.filter((row) => row[column] !== null);
  if (!rows.length) return null;
  if (x <= rows[0][0]) return rows[0][column];
  for (let i = 1; i < rows.length; i += 1) {
    if (x > rows[i][0]) continue;
    const [a, b] = [rows[i - 1], rows[i]];
    return a[column] + ((x - a[0]) / (b[0] - a[0])) * (b[column] - a[column]);
  }
  return rows[rows.length - 1][column];
}

/** The air's density against sea level on a standard day. */
export const sigmaAt = (altM, tempC = null) => {
  const isa = 288.15 - 0.0065 * altM;
  const pressure = (isa / 288.15) ** 5.2559;
  return pressure * (288.15 / (tempC === null ? isa : tempC + 273.15));
};

// Certification adds fifteen per cent to the take-off flown; and a landing is
// planned into sixty per cent of the runway only by airlines, so here a
// quarter is added, which is what a private pilot is advised to keep.
export const TAKEOFF_MARGIN = 1.15;
export const LANDING_MARGIN = 1.25;

/**
 * Metres of runway wanted, margin included.
 *
 * @param {'takeoff'|'landing'} what
 * @param {{kg: number, elevM?: number, tempC?: number|null, soft?: boolean, headKt?: number, refKt: number}} o
 *   `headKt` is the wind down the runway, against you positive.
 */
export function runwayNeeded(perf, what, { kg, elevM = 0, tempC = null, soft = false, headKt = 0, refKt }) {
  const landing = what === 'landing';
  const base = landing ? Math.max(...perf.landing.map((row) => row[1] ?? 0)) : read(perf.takeoff, kg);
  if (!base) return null;
  const thin = (1 / sigmaAt(elevM, tempC)) ** (perf.thin[landing ? 1 : 0] || 1);
  // Half of a headwind is counted and one and a half times a tailwind, which
  // is how the books are written: the wind you were promised may not be there.
  const wind = headKt > 0 ? headKt * 0.5 : headKt * 1.5;
  const blown = Math.max(0.5, (1 - wind / refKt)) ** 2;
  return base * thin * blown * (soft ? perf.soft[landing ? 1 : 0] ?? 1.2 : 1) * (landing ? LANDING_MARGIN : TAKEOFF_MARGIN);
}

/** The most fuel to take off with from `metres` of runway, in kilograms; null when not even empty tanks do. */
export function mostFuelFor(perf, metres, o) {
  const needs = (fuel) => runwayNeeded(perf, 'takeoff', { ...o, kg: perf.zeroFuelKg + fuel });
  if (needs(perf.tankKg) <= metres) return perf.tankKg;
  if (needs(0) > metres) return null;
  let [low, high] = [0, perf.tankKg];
  for (let i = 0; i < 24; i += 1) {
    const mid = (low + high) / 2;
    if (needs(mid) <= metres) low = mid; else high = mid;
  }
  return low;
}

const SLOPE = Math.tan(3 * DEG);
const STEP_M = 1000 * FT;

/** The height to cruise at: as high as leaves a third of the way level. */
export function cruiseFor(perf, metres, ceilingM = Infinity) {
  const top = Math.min(ceilingM, perf.climb[perf.climb.length - 1][0]);
  for (let alt = Math.floor(top / STEP_M) * STEP_M; alt > 3 * STEP_M; alt -= STEP_M) {
    if (read(perf.climb, alt, 1) + alt / SLOPE <= metres * 0.67) return alt;
  }
  return 3 * STEP_M;
}

/**
 * Fuel and time from brakes off to the wheels on.
 *
 * Reserve: a tenth more on the way, and forty-five minutes at the slowest
 * rate the cruise table has.
 */
export function tripNeeds(perf, metres, altM) {
  const share = Math.min(1, altM / perf.climb[0][0]);
  const up = [1, 2, 3].map((column) => read(perf.climb, altM, column) * share);
  const down = altM / SLOPE;
  const level = Math.max(0, metres - up[0] - down);
  const kgKm = read(perf.cruise, altM, 1);
  const speed = read(perf.cruise, altM, 2);
  // Coming down burns about a third of what level flight does.
  const seconds = up[2] + level / speed + Math.min(down, metres) / (speed * 0.75);
  const hourly = Math.min(...perf.cruise.map(([, kg, ms]) => (kg / 1000) * ms * 3600));
  // Five minutes of it for the engines before the climb: taxi and take-off.
  const trip = hourly / 12 + up[1] + (level / 1000) * kgKm + (Math.min(down, metres) / 1000) * kgKm * 0.35;
  const reserve = trip * 0.1 + hourly * 0.75;
  // Rounded up to what a tanker is asked for.
  const step = perf.tankKg > 20000 ? 500 : perf.tankKg > 5000 ? 100 : 25;
  return { trip, reserve, block: Math.ceil((trip + reserve) / step) * step, seconds };
}

/**
 * The answer to "may I go, and with how much": one line per question.
 *
 * @param o.from, o.to  `{ ident, metres, elevM, soft, headKt, tempC }` of the
 *   runway used at each end; `to` may be null for a flight with no field.
 * @returns {{ go: 'yes'|'tight'|'no', lines: {ok, text}[], fuel, most, ... }}
 */
export function dispatch(perf, type, { from, to, metres, altM, fuel = null }) {
  const needs = tripNeeds(perf, metres, altM);
  const vr = type.rotateKias;
  const vref = type.vref[type.vref.length - 1];
  const most = mostFuelFor(perf, from.metres, { ...from, refKt: vr });
  const enough = Math.min(needs.block, perf.tankKg);
  const load = fuel ?? (most === null ? enough : Math.min(enough, most));
  const takeoff = runwayNeeded(perf, 'takeoff', { ...from, kg: perf.zeroFuelKg + load, refKt: vr });
  const landing = to ? runwayNeeded(perf, 'landing', { ...to, kg: perf.zeroFuelKg + Math.max(0, load - needs.trip), refKt: vref }) : 0;
  const lines = [];
  const say = (state, text) => lines.push({ state, text });
  const m = (x) => `${(Math.ceil(x / 10) * 10).toLocaleString('en-GB')} m`;
  const kg = (x) => `${Math.round(x).toLocaleString('en-GB')} kg`;
  const judge = (needed, there, margin) => (needed <= there ? 'yes' : needed / margin <= there ? 'tight' : 'no');

  const up = judge(takeoff, from.metres, TAKEOFF_MARGIN);
  say(up, `Take-off from ${from.ident} ${from.runway ?? ''}: needs ${m(takeoff)}, there is ${m(from.metres)}`.replace(/\s+:/, ':'));
  if (to) {
    const down = judge(landing, to.metres, LANDING_MARGIN);
    say(down, `Landing at ${to.ident} ${to.runway ?? ''}: needs ${m(landing)}, there is ${m(to.metres)}`.replace(/\s+:/, ':'));
  }
  if (needs.block > perf.tankKg) {
    say(needs.trip > perf.tankKg ? 'no' : 'tight', `The way there takes ${kg(needs.trip)} and the tanks hold ${kg(perf.tankKg)}: land on the way to refuel`);
  } else if (load < needs.trip) say('no', `${kg(load)} on board does not get you there: ${kg(needs.trip)} is burned on the way`);
  else if (load < needs.trip + needs.reserve - 1) say('tight', `${kg(load)} gets you there with less than the reserve; ${kg(needs.block)} has it all`);
  else say('yes', `${kg(load)} on board: ${kg(needs.trip)} for the way, ${kg(load - needs.trip)} left on arrival`);
  if (most === null) say('no', `This runway is too short for the ${type.name}, even without fuel`);
  else if (most < perf.tankKg) say(most < needs.block ? 'tight' : 'yes', `Most fuel this runway allows: ${kg(Math.floor(most / 25) * 25)} of ${kg(perf.tankKg)}`);
  const go = lines.some((l) => l.state === 'no') ? 'no' : lines.some((l) => l.state === 'tight') ? 'tight' : 'yes';
  return { go, lines, fuel: load, most, takeoff, landing, ...needs };
}

export const knots = (ms) => ms / KT;
