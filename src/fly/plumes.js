// The steam over a power station.
//
// From a cockpit, the white cloud that stands on a cooling tower is the
// landmark that is seen first and from furthest: Doel from Brussels, Bugey
// from Chambéry, a column over every coalfield in Poland, India and China. It
// also says what the air is doing, which is why pilots look at it: it leans
// with the wind, on a cold damp morning it is kilometres long and runs into
// the cloud base, and on a hot dry afternoon it is a puff over the rim.
//
// This file is the arithmetic: which towers steam today, how long the cloud
// is in this air, and the line it follows. No Cesium and no DOM, so
// scripts/test-plumes.mjs runs it in Node. plumelayer.js fetches the towers
// and hands the result to air.js, which draws it.
//
// **How long.** The air leaving a tower is saturated and some twenty degrees
// warmer than the day. Mixed with enough of the air round it, it is clear
// again; `thinnest` is the share of tower air in the mixture at which that
// happens (two straight lines of mixing against the curve of saturation, as
// for a contrail in contrails.js). The cloud is followed downwind while its
// middle is richer than that. Where it goes is Briggs' plume rise (1969, the
// "two-thirds law", in every air-pollution text): the height gained goes with
// the distance to the power 2/3, over the wind speed, up to a final rise.
// The air it climbs into is colder and damper than the air at the ground,
// which is what makes a winter plume a kilometre long. It is not taken to be
// saturated unless a cloud deck is reported there: under a deck the plume
// climbs to the base and runs along it, and is let go after `LONGEST_M`.
//
// **What is chosen and not measured**: the twenty degrees, the four metres a
// second at the mouth, the widening of 0.4 m per metre climbed, the
// factor three between the middle of a plume and its average, and how many days
// in ten a station of each kind is running. No open source says which unit
// is on today.
import { overWater } from './contrails.js';

export const PLUMES_CREDIT = 'Cooling towers and power stations © OpenStreetMap contributors (ODbL)';

const DEG = Math.PI / 180;
const M = 111320;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Narrower than this at the foot is not in the file (scripts/build-plumes.mjs). */
export const FOOT_M = 40;
/** A natural-draught tower's mouth against its foot, and its height. */
export const mouthOf = (footM) => 0.28 * footM;
export const rimOf = (footM, saidM = NaN) => (saidM >= 20 && saidM <= 220 ? saidM : clamp(1.25 * footM, 25, 200));

/** What a station runs on, and the share of days it is running. */
export const KINDS = [
  { name: 'nuclear', duty: 0.85 },
  { name: 'coal', duty: 0.6 },
  { name: 'gas', duty: 0.4 },
  { name: 'other', duty: 0.5 },
];
/** `plant:source` to an index in KINDS; "coal;gas" is the first that fits. */
export function kindOf(source) {
  const s = String(source ?? '').toLowerCase();
  if (s.includes('nuclear')) return 0;
  if (/coal|lignite|peat/.test(s)) return 1;
  if (s.includes('gas')) return 2;
  return 3;
}

export const EXCESS_C = 20; // tower air over the day's
export const EXIT_MS = 4; // how fast it leaves
export const CALM_MS = 1.5; // there is always this much air moving
export const SPREAD = 0.4; // metres wider per metre climbed
export const LEVEL_SPREAD = 0.06; // and per metre drifted once it is level
export const CORE = 3; // the middle of a plume against its average
export const TOP_M = 1500; // no higher above the rim than this
export const LONGEST_M = 6000;
export const SHORTEST_M = 15; // less than this is not a cloud
export const THINNEST_END = 0.15; // of the plume's width, where it has all but cleared
export const DAMPEST = 0.95; // clear air is no damper than this: saturated air is a cloud, and would be reported
const LAPSE = 0.0065; // degrees a metre, the standard atmosphere's
const DEW_LAPSE = 0.0018;
/** The dew point of air holding this much vapour (Magnus, turned round). */
const dewOf = (hPa) => { const l = Math.log(hPa / 6.112); return (243.12 * l) / (17.62 - l); };
export const REACH_KM = 70;

/**
 * The share of tower air in a mixture with the air round it below which the
 * mixture is clear: 0 in saturated air (it never clears), 1 where even the
 * air at the mouth shows nothing.
 */
export function thinnest(tempC, dewC, excessC = EXCESS_C) {
  if (dewC >= tempC) return 0;
  const round = overWater(dewC);
  const tower = overWater(tempC + excessC);
  // Vapour in the mixture, less what air of the mixture's temperature holds.
  const over = (share) => share * tower + (1 - share) * round - overWater(tempC + share * excessC);
  let hi = 1 - 1e-3;
  if (over(hi) <= 0) return 1;
  let lo = 0;
  for (let i = 0; i < 30; i += 1) {
    const mid = (lo + hi) / 2;
    if (over(mid) > 0) hi = mid; else lo = mid;
  }
  return hi;
}

/**
 * Whether this tower steams on this day. The same answer for everybody, a
 * different one tomorrow.
 * @param {number[]} row  [lat, lon, mouth, rim, kind]
 * @param {number} day    days since 1970
 */
export function running([lat, lon, , , kind], day) {
  let h = Math.imul(Math.round(lat * 1e4), 374761393) ^ Math.imul(Math.round(lon * 1e4), 668265263) ^ Math.imul(day | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 16), 2246822519);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296 < (KINDS[kind] ?? KINDS[3]).duty;
}

/**
 * The towers of one row of the file, the one its steam starts from first.
 * @returns {{lat: number, lon: number, foot: number, rim: number}[]}  `foot` a radius
 */
export function towersOf([lat, lon, , rim, , foot, ...others]) {
  const out = [{ lat, lon, foot, rim }];
  for (let i = 0; i + 3 < others.length; i += 4) {
    const [east, north] = [others[i], others[i + 1]];
    out.push({ lat: lat + north / M, lon: lon + east / (M * Math.cos(lat * DEG)), foot: others[i + 2], rim: others[i + 3] });
  }
  return out;
}

/**
 * The outline of a natural-draught tower, [radius, height, shade] from the
 * ground up as tanktiles.js turns them: a hyperbola with its waist at four
 * fifths, and a dark mouth a little below the rim. The foot goes on into the
 * ground, which is known to within some metres.
 */
export function towerProfile({ foot, rim }) {
  const waist = 0.54 * foot;
  const at = 0.8 * rim;
  const bend = at / Math.sqrt((foot / waist) ** 2 - 1);
  const radius = (z) => waist * Math.hypot(1, (z - at) / bend);
  const out = [[foot, -15, 1]];
  for (let i = 0; i <= 10; i += 1) out.push([radius((i / 10) * rim), (i / 10) * rim, 1]);
  out.push([radius(rim) * 0.97, rim, 0.9], [radius(rim) * 0.95, rim * 0.95, 0.5], [0, rim * 0.95, 0.4]);
  return out;
}

/**
 * The cloud over one tower in this air.
 *
 * @param {{mouthM: number, rimM: number, startM?: number}} tower
 *   `mouthM` of all the towers under it together, `startM` of the one it starts from
 * @param {object} air
 * @param {number} air.tempC       at the ground
 * @param {number|null} [air.dewC] five degrees under the temperature if nobody says
 * @param {number} [air.windMs]    at ten metres
 * @param {number|null} [air.ceilingM]  base of the lowest broken or closed deck, above the ground
 * @returns {null | {lengthM: number, riseM: number, widestM: number, cloud: boolean, points: {x: number, z: number, r: number, a: number}[]}}
 *   `points` run from the mouth: metres downwind, metres above the rim, the
 *   radius there and how solid it is. `cloud` says it reached air that keeps it.
 */
export function plumeShape({ mouthM, rimM, startM = mouthM }, { tempC, dewC = null, windMs = 0, ceilingM = null }) {
  if (!Number.isFinite(tempC) || !(mouthM > 0)) return null;
  const dew = Number.isFinite(dewC) ? Math.min(dewC, tempC) : tempC - 5;
  // The wind at the height of the plume is more than at the mast (air.js
  // moves its clouds by the same factor).
  const wind = Math.max(CALM_MS, (windMs || 0) * 1.3);
  const flux = 9.81 * EXIT_MS * mouthM ** 2 * (EXCESS_C / (tempC + 273.15 + EXCESS_C));
  const lift = (1.6 * Math.cbrt(flux)) / wind;
  const riseEnds = 3.5 * (flux >= 55 ? 34 * flux ** 0.4 : 14 * flux ** 0.625);
  const lid = Math.min(TOP_M, Number.isFinite(ceilingM) ? Math.max(0, ceilingM - rimM) : TOP_M);
  // Where it stops climbing: at its final rise, or under the lid.
  const level = Math.min(riseEnds, (lid / lift) ** 1.5);
  const at = (x) => {
    const z = lift * Math.min(x, level) ** (2 / 3);
    return { x, z, r: mouthM + SPREAD * z + LEVEL_SPREAD * Math.max(0, x - level) };
  };
  const inDeck = (z) => lid < TOP_M && z >= lid - 1;
  // How thin the air there lets it get: colder, and its dew point falls more
  // slowly, so it is damper. At the base of a reported deck it is saturated.
  const needAt = (z) => {
    if (inDeck(z)) return 0;
    const t = tempC - LAPSE * (rimM + z);
    return thinnest(t, Math.min(dew - DEW_LAPSE * (rimM + z), dewOf(DAMPEST * overWater(t))));
  };
  let length = 0;
  for (let x = 0; x <= LONGEST_M; x += 10) {
    const { z, r } = at(x);
    const need = needAt(z);
    // Air in which even the mouth shows nothing; or thinned past showing.
    if (need >= 1 || Math.min(1, CORE * (mouthM / r) ** 2) < need) break;
    length = x;
  }
  if (length < SHORTEST_M) return null;
  // What is seen is the part still rich enough, and that shrinks from the
  // edge inwards: richness falls off from the middle as a bell, so the
  // cloud is as wide as the plume while its middle is e times richer than
  // it need be, and comes to a point where the middle clears.
  const seen = (x) => {
    const { z, r } = at(x);
    const need = needAt(z);
    const spare = need > 0 ? Math.log((CORE * (mouthM / r) ** 2) / need) : 1;
    return { x, z, r: r * Math.max(THINNEST_END, Math.sqrt(Math.min(1, Math.max(0, spare)))) };
  };
  const rising = Math.min(length, level);
  // Straight pieces that keep to the curve: short where it bends most, and
  // one more where the cloud rounds off.
  const stops = [0, rising * 0.1, rising * 0.45, rising * 0.8, rising, length].filter((x, i, all) => i === 0 || x > all[i - 1] * 1.05 + 1);
  const points = stops.map((x, i) => ({ ...seen(x), a: i === stops.length - 1 ? 0 : 1 }));
  points[0].r = Math.min(points[0].r, startM);
  return { lengthM: length, riseM: at(length).z, widestM: 2 * Math.max(...points.map((p) => p.r)), cloud: inDeck(at(length).z), points };
}

/**
 * That cloud in the world, as the straight pieces air.js draws.
 *
 * @param {{lat: number, lon: number, groundM: number, rimM: number}} tower  `groundM` above the ellipsoid
 * @param {{x: number, z: number, r: number, a: number}[]} points  plumeShape's
 * @param {number} towardsDeg  where the wind blows to
 * @param {number} [weight]    0 to 1, for one that is only just in reach
 */
export function piecesOf(tower, points, towardsDeg, weight = 1) {
  const north = Math.cos(towardsDeg * DEG);
  const east = Math.sin(towardsDeg * DEG);
  const place = ({ x, z, r, a }) => ({
    lat: tower.lat + (x * north) / M,
    lon: tower.lon + (x * east) / (M * Math.cos(tower.lat * DEG)),
    alt: tower.groundM + tower.rimM + z,
    r,
    a: a * weight,
  });
  const out = [];
  for (let i = 1; i < points.length; i += 1) out.push({ from: place(points[i - 1]), to: place(points[i]) });
  return out;
}

/**
 * The towers to draw from here: running today, in reach, nearest first.
 *
 * @param {number[][]} rows  the file's
 * @param {number} lat
 * @param {number} lon
 * @param {object} [o]
 * @param {number} [o.most]     how many
 * @param {number} [o.day]      days since 1970
 * @param {boolean} [o.all]     every tower, running or not
 * @param {number} [o.reachKm]
 * @returns {{index: number, km: number, weight: number}[]}
 */
export function nearest(rows, lat, lon, { most = 4, day = 0, all = false, reachKm = REACH_KM } = {}) {
  const scale = Math.cos(lat * DEG);
  const found = [];
  for (const [index, row] of rows.entries()) {
    const north = (row[0] - lat) * 111.32;
    if (Math.abs(north) > reachKm) continue;
    let turn = Math.abs(row[1] - lon);
    if (turn > 180) turn = 360 - turn;
    const km = Math.hypot(north, turn * 111.32 * scale);
    if (km > reachKm || !(all || running(row, day))) continue;
    found.push({ index, km, weight: clamp((reachKm - km) / (0.15 * reachKm), 0, 1) });
  }
  return found.sort((a, b) => a.km - b.km).slice(0, most);
}

/** Where the wind blows to. Still air has no direction, so each tower keeps one of its own. */
export const towards = (windDeg, row) => (Number.isFinite(windDeg) ? (windDeg + 180) % 360
  : (((Math.round(row[0] * 1e4) * 31 + Math.round(row[1] * 1e4) * 17) % 360) + 360) % 360);
