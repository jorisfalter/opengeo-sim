// Where a building's lit windows are, without Cesium, so the baked towns
// (scenery.js), the streamed buildings (buildingstream.js) and a test in
// node all place them by one rule.
//
// What a town looks like from a cockpit at a thousand feet is not buildings;
// it is a carpet of small warm points at a density that says how many people
// live there. So the windows are points rather than geometry, and there are
// roughly as many of them as there are dwellings: one for a house, ten for a
// block of flats, from the height the data already knows.
//
// Which windows are lit is decided by a hash of where the building is, not by
// Math.random, for a reason that matters more than it sounds: an area is
// unloaded when you fly away from it and rebuilt when you come back, and with
// a random draw the town would be differently lit every time you turned
// round. A hash gives the same town twice.

export const FLOOR_M = 3.2;
// How much of a town is awake. A quarter of the windows is what a photograph
// of a suburb at ten in the evening looks like; all of them is an office
// block at four in the afternoon, which is the mistake to avoid.
export const LIT_SHARE = 0.26;
// How many window colours there are; `tone` below is an index into them.
export const WINDOW_TONES = 5;
const METERS_PER_DEGREE = 111320;

/** A stable 0..1 from three integers, so the same window is the same window. */
function hashed(a, b, c) {
  let h = (Math.round(a * 1e5) * 374761393 + Math.round(b * 1e5) * 668265263 + c * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * Every lit window of one building, as `visit(lat, lon, height, tone)`.
 *
 * Walked round the footprint rather than placed on a face, because a footprint
 * is already a ring of wall and walking it gives windows on every side in the
 * right proportion: a long frontage gets more than a gable end, which is what
 * a building looks like.
 *
 * @param {number[][]} ring  [[lat, lon], ...], closed or not
 * @param {number} height    metres of wall
 * @param {number} base      the height of the ground floor, metres
 */
export function windowSpots(ring, height, base, visit) {
  const floors = Math.max(1, Math.floor(height / FLOOR_M));
  // One window every eight metres of frontage, per floor, and then a quarter
  // of them are on.
  let seen = 0;
  for (let i = 0; i < ring.length - 1; i += 1) {
    const [lat1, lon1] = ring[i];
    const [lat2, lon2] = ring[i + 1];
    const span = Math.hypot(
      (lat2 - lat1) * METERS_PER_DEGREE,
      (lon2 - lon1) * METERS_PER_DEGREE * Math.cos((lat1 * Math.PI) / 180),
    );
    const many = Math.floor(span / 8);
    for (let w = 0; w < many; w += 1) {
      for (let floor = 0; floor < floors; floor += 1) {
        seen += 1;
        if (hashed(lat1, lon1, seen) > LIT_SHARE) continue;
        const t = (w + 0.5) / many;
        visit(
          lat1 + (lat2 - lat1) * t,
          lon1 + (lon2 - lon1) * t,
          base + (floor + 0.55) * FLOOR_M,
          seen % WINDOW_TONES,
        );
      }
    }
  }
}
