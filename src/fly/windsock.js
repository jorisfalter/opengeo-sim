// Where an airfield's windsocks stand and how they hang, without Cesium.
//
// Round 64 (2026-12-28) drew 72 paved fields at random on six continents and
// put OpenStreetMap beside what the simulator draws. Runways, taxiways,
// aprons and buildings were there; the windsock was missing at every one of
// them, and it is the one thing an aerodrome has whatever its size: Annex 14
// (5.1.1.1) asks for at least one at any aerodrome. OpenStreetMap has 11,466
// mapped. Those are baked into public/airports/windsocks.json by
// scripts/build-windsocks.mjs; a field without one gets it where the mapped
// ones stand, which is what the numbers below are: medians over the 7,719
// that stand within 500 m of a runway of the index.
import { plainLine, runwayLine } from './airports.js';

const M = 111320;
const DEG = Math.PI / 180;

/** The cloth of Annex 14 (5.1.1.3): 3.6 m long, 0.9 m across the mouth. */
export const LENGTH_M = 3.6;
export const MOUTH_M = 0.9;
export const TAIL_M = 0.3;
/** Six metres is the commonest height mapped (147 of the 323 that have one). */
export const MAST_M = 6;
/** Five bands, orange at both ends, and two straight pieces in each. */
export const BANDS = 5;
export const JOINTS = BANDS * 2 + 1;

// From this length a runway has one at each end; below it the field has one.
const BOTH_ENDS_M = 1200;
const SHORTEST_M = 200;
// A runway line this far from the field's own point is a broken row (SASQ).
const FAR_M = 5000;
const MOST = 8;

/** How far beside the centreline, and how far in from the end, by length. */
export const acrossFor = (length) => (length < 800 ? 68 : length < 1200 ? 83 : length < 1800 ? 102 : 118);
export const alongFor = (length) => Math.min(380, length * 0.24);

const widthOf = (runway) => Math.min(80, Math.max(18, (runway.widthFt ?? 0) * 0.3048));

/** The runways that can be trusted to be where the index says. */
export function trustedLines(airport) {
  const scale = M * Math.cos(airport.lat * DEG);
  const out = [];
  (airport.runways ?? []).forEach((runway, i) => {
    const line = i === 0 ? runwayLine(airport) : plainLine(airport, runway);
    if (!line || line.laidOut || !(line.length >= SHORTEST_M)) return;
    const n = (line.lat - airport.lat) * M;
    const e = (line.lon - airport.lon) * scale;
    if (!(Math.hypot(n, e) < FAR_M)) return;
    out.push({ n, e, heading: line.heading, length: line.length, width: widthOf(runway) });
  });
  return out;
}

/** How far a spot is from the edge of a runway, in metres; negative is on it. */
export function clearOf(line, n, e) {
  const [c, s] = [Math.cos(line.heading * DEG), Math.sin(line.heading * DEG)];
  const along = (n - line.n) * c + (e - line.e) * s;
  const across = Math.abs(-(n - line.n) * s + (e - line.e) * c) - line.width / 2;
  const beyond = Math.abs(along) - line.length / 2;
  return beyond > 0 && across > 0 ? Math.hypot(beyond, across) : Math.max(beyond, across);
}

/**
 * Where a windsock could stand at a field that has none mapped: one list per
 * windsock wanted, best place first.
 *
 * Best is the median of the mapped ones, on the left as you land, which is
 * where 51 to 63 % of them stand; then the right, then further along and
 * nearer the runway. None is within 30 m of another runway of the index.
 */
export function choices(airport) {
  const lines = trustedLines(airport);
  const scale = M * Math.cos(airport.lat * DEG);
  const wanted = [];
  lines.forEach((line, i) => {
    const both = line.length >= BOTH_ENDS_M;
    if (i > 0 && !both) return;
    for (const way of both ? [1, -1] : [1]) {
      const [c, s] = [Math.cos(line.heading * DEG) * way, Math.sin(line.heading * DEG) * way];
      const from = alongFor(line.length);
      const list = [];
      for (const [further, part] of [[0, 1], [0, 0.75], [120, 1], [120, 0.75], [240, 1], [240, 0.75]]) {
        for (const side of [-1, 1]) {
          const along = Math.min(from + further, line.length / 2) - line.length / 2;
          const across = side * Math.max(line.width / 2 + 35, acrossFor(line.length) * part);
          const n = line.n + along * c - across * s;
          const e = line.e + along * s + across * c;
          if (lines.some((other) => clearOf(other, n, e) < 30)) continue;
          list.push({ n, e, lat: airport.lat + n / M, lon: airport.lon + e / scale });
        }
      }
      if (list.length) wanted.push(list);
    }
  });
  return wanted;
}

/**
 * The windsocks of a field that has none mapped: `[lat, lon]` each.
 *
 * `taken(lat, lon)` says a place is in the water, on a taxiway or in a
 * building (windsockground.js); an end where every place is taken goes without.
 */
export function socksFor(airport, taken = () => false) {
  const spots = [];
  for (const list of choices(airport)) {
    if (spots.length >= MOST) break;
    const spot = list.find(({ lat, lon }) => !taken(lat, lon));
    // One serves two runways where their ends are together.
    if (spot && !spots.some((other) => Math.hypot(spot.n - other.n, spot.e - other.e) < 700)) spots.push(spot);
  }
  return spots.map(({ lat, lon }) => [lat, lon]);
}

/**
 * The wind on the cloth: knots, and the bearing it blows from. The gusts swell
 * and the direction wanders as they do in weather.js, a little quicker,
 * because cloth is lighter than an aeroplane.
 */
export function clothWind(report, seconds) {
  const steady = report?.windKt;
  if (!(steady >= 0)) return { kt: 0, from: report?.windDeg ?? 0 };
  const swell = (Math.sin(seconds / 4.1) + Math.sin(seconds / 1.7) * 0.6) / 1.6;
  const gust = Math.max(0, (report.gustKt ?? steady) - steady);
  // No direction reported is a variable wind: it swings.
  const from = (report.windDeg ?? Math.sin(seconds / 37) * 40) + swell * (gust > 0 ? 7 : 3);
  return { kt: Math.max(0, steady + gust * Math.max(0, swell) + steady * 0.06 * swell), from: (from + 360) % 360 };
}

/** The wind that holds the whole cloth out straight, three knots to a band. */
export const FULL_KT = 15;

/**
 * How the cloth hangs in so many knots, joint by joint from the mouth:
 * `out` metres downwind, `down` metres below the mouth, `side` metres of
 * flutter, `tilt` the angle below level there, and `full` how much air is in
 * it. Each band the wind can lift is level; what is left hangs from it. The
 * first piece is held open by the frame it is laced to, wind or no wind.
 */
export function hang(kt, seconds = 0) {
  const lifted = Math.min(1, kt / FULL_KT);
  const piece = LENGTH_M / (JOINTS - 1);
  const joints = [{ out: 0, down: 0, side: 0, tilt: 0, full: 1 }];
  let [out, down] = [0, 0];
  for (let i = 1; i < JOINTS; i += 1) {
    const at = (i - 0.5) / (JOINTS - 1);
    const limp = i === 1 ? 0 : Math.min(1, Math.max(0, (at - lifted) / 0.3));
    const tilt = 82 * DEG * limp;
    out += Math.cos(tilt) * piece;
    down += Math.sin(tilt) * piece;
    const wave = Math.sin(seconds * 5.5 - at * 5);
    joints.push({
      out, down, tilt,
      side: wave * at * at * 0.16 * Math.min(1, kt / 6),
      full: 1 - 0.6 * limp,
    });
  }
  return joints;
}
