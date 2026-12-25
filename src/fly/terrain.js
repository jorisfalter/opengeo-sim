// Ground height under the aircraft, anywhere in the world.
//
// The flight model needs a terrain height every frame, synchronously, and
// Cesium offers nothing that does that well. `Globe.getHeight` only knows
// tiles the camera has already drawn, so it is empty ahead of you and wrong
// behind you, and `sampleTerrainMostDetailed` is a network call.
//
// So this keeps a grid of sampled heights that follows the aircraft: resampled
// asynchronously as it moves, read synchronously with bilinear interpolation.
// The grid's span follows the height above ground — a hundred metres of
// resolution matters on short final and not at all in the cruise — so flying
// low asks for a small, fine patch and flying high for a large, coarse one.
import { Cartographic, sampleTerrainMostDetailed } from 'cesium';

const METERS_PER_DEGREE = 111320;
const SIDE = 33; // grid is SIDE × SIDE samples, 1089 points a request

/**
 * Height in metres above the ellipsoid at a point in a patch, or null when
 * the patch has nothing to say there.
 *
 * `conservative` returns the highest of the four surrounding samples instead
 * of interpolating between them. The patch is sampled every few tens of
 * metres and the rendered terrain is finer than that, so in a steep valley
 * the interpolated value can sit well below the hillside you can see — and
 * the aeroplane then flies into it and ends up inside the ground, looking at
 * the black underside of the world. Biasing upward close to the ground trades
 * a slightly early touchdown on rough terrain for not being swallowed by it.
 */
function readFrom(grid, lat, lon, conservative) {
  if (!grid) return null;
  const x = (lon - grid.lon0) / grid.dLon;
  const y = (lat - grid.lat0) / grid.dLat;
  if (x < 0 || y < 0 || x > SIDE - 1 || y > SIDE - 1) return null;
  const col = Math.min(SIDE - 2, Math.floor(x));
  const row = Math.min(SIDE - 2, Math.floor(y));
  const fx = x - col;
  const fy = y - row;
  const at = (r, c) => grid.heights[r * SIDE + c];
  const a = at(row, col);
  const b = at(row, col + 1);
  const c = at(row + 1, col);
  const d = at(row + 1, col + 1);
  if (Number.isNaN(a) || Number.isNaN(b) || Number.isNaN(c) || Number.isNaN(d)) {
    // On the edge of a hole, take the nearest sample that is real.
    for (const value of [a, b, c, d]) if (!Number.isNaN(value)) return value;
    return null;
  }
  if (conservative) return Math.max(a, b, c, d);
  return a * (1 - fx) * (1 - fy) + b * fx * (1 - fy) + c * (1 - fx) * fy + d * fx * fy;
}

/**
 * How long to leave the terrain server alone after a run of failed patches.
 *
 * Half a second after the first, doubling to half a minute. The frame loop
 * asks sixty times a second, and a request that fails does so in milliseconds
 * when the connection is down, so without a pause a dropout is a request per
 * frame; with a limit on the number of tries instead — which is what this
 * was, five of them — a dropout of a tenth of a second ended ground sampling
 * for the rest of the flight. See `scripts/test-terrain.mjs`.
 */
export const retryAfterMs = (failures) => Math.min(30000, 500 * 2 ** (Math.max(1, failures) - 1));

/**
 * How long a patch may take before another one is asked for beside it.
 *
 * The other thing a dropped connection does is nothing: a request that was
 * under way when the signal went is neither answered nor refused, and nothing
 * here puts a time limit on it. While it hung, no other patch was asked for.
 * Half a minute is several times what a patch takes on a slow line, and one
 * that does arrive late is still used if nothing newer has.
 */
export const STALL_MS = 30000;

export function createTerrainService(
  terrain,
  { onError, sample = sampleTerrainMostDetailed, now = () => performance.now() } = {},
) {
  let grid = null; // { lat0, lon0, dLat, dLon, span, heights: Float64Array }
  let pending = false;
  let failures = 0;
  let retryAt = 0;
  // Requests are numbered so that an answer can tell whether it is still the
  // one being waited for, and whether the patch it carries is newer than the
  // one in use.
  let asked = 0; // number of the last request
  let askedAt = 0;
  let gridFrom = 0; // number of the request `grid` came from
  let givenUp = 0; // requests up to this number were counted as failed already
  const failed = (id) => {
    // Already counted when it stalled, or overtaken by a patch that did arrive.
    if (id <= givenUp || id <= gridFrom) return;
    failures += 1;
    retryAt = now() + retryAfterMs(failures);
  };

  // How much ground to cover. Height sets the resolution it is worth having —
  // a hundred metres matters on final and not at all in the cruise — and speed
  // sets how much is needed, because a patch has to outlast the time it takes
  // to sample the next one. Getting the second term wrong is how the aeroplane
  // flew off the edge of its own terrain and landed on the last height it had.
  // The cap is high because of time acceleration: at sixteen times speed the
  // aeroplane covers two kilometres of ground a second, and a forty kilometre
  // patch is gone before the next one has been fetched. Up there the samples
  // are kilometres apart and that is fine — nothing is about to touch it.
  const spanFor = (agl, speed) =>
    Math.min(120000, Math.max(1600, Math.abs(agl) * 4 + Math.abs(speed) * 30 + 1600));

  async function resample(lat, lon, span) {
    asked += 1;
    const id = asked;
    askedAt = now();
    pending = true;
    const halfLat = span / 2 / METERS_PER_DEGREE;
    const halfLon = halfLat / Math.max(0.2, Math.cos((lat * Math.PI) / 180));
    const lat0 = lat - halfLat;
    const lon0 = lon - halfLon;
    const dLat = (halfLat * 2) / (SIDE - 1);
    const dLon = (halfLon * 2) / (SIDE - 1);

    const points = [];
    for (let row = 0; row < SIDE; row += 1) {
      for (let col = 0; col < SIDE; col += 1) {
        points.push(Cartographic.fromDegrees(lon0 + col * dLon, lat0 + row * dLat));
      }
    }
    try {
      await sample(terrain, points);
      const heights = new Float64Array(points.length);
      let usable = 0;
      for (let i = 0; i < points.length; i += 1) {
        const height = points[i].height;
        // A hole in the terrain reads as undefined or as a wild value; both
        // would be fed to the landing gear, so neither is allowed through.
        heights[i] = Number.isFinite(height) && height > -500 && height < 9000 ? height : NaN;
        if (!Number.isNaN(heights[i])) usable += 1;
      }
      if (usable > points.length * 0.5) {
        const fresh = { lat0, lon0, dLat, dLon, span, heights };
        // An answer that was overtaken — by a later request, or by a start
        // somewhere else — does not replace what overtook it.
        if (id > gridFrom) {
          grid = fresh;
          gridFrom = id;
          failures = 0;
        }
        return fresh;
      }
      // Cesium does not reject when a tile cannot be fetched, it leaves the
      // points on it without a height. So this, and not the catch below, is
      // where a connection that dropped ends up.
      failed(id);
    } catch (error) {
      failed(id);
      onError?.(error);
    } finally {
      if (id === asked) pending = false;
    }
    return null;
  }

  return {
    /**
     * Called every frame. Decides whether the patch still covers where the
     * aircraft is going and, if not, starts a new one — centred ahead of the
     * aircraft, because that is where it will need the ground next.
     */
    update({ lat, lon, agl, speed = 0, heading = 0 }) {
      // A patch that failed is asked for again, later, and for wherever the
      // aeroplane is by then. Never given up on: until one arrives the ground
      // under the aeroplane is the globe's coarse guess, or in Google mode
      // the last height it had.
      if (pending && now() - askedAt > STALL_MS) {
        pending = false;
        failed(asked);
        givenUp = asked;
      }
      if (pending || (failures > 0 && now() < retryAt)) return;
      const want = spanFor(agl, speed);
      // Lead the aircraft, but never so far that it sits on the edge of its
      // own patch: a fifth of the span, no more.
      const lead = Math.min(want * 0.2, speed * 12);
      const aheadLat = lat + (Math.cos(heading) * lead) / METERS_PER_DEGREE;
      const aheadLon =
        lon +
        (Math.sin(heading) * lead) /
          (METERS_PER_DEGREE * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));

      if (!grid) {
        resample(aheadLat, aheadLon, want);
        return;
      }
      // Resample when the aircraft nears the edge of the patch, or when the
      // resolution no longer suits the height it is flying at.
      const centreLat = grid.lat0 + ((SIDE - 1) * grid.dLat) / 2;
      const centreLon = grid.lon0 + ((SIDE - 1) * grid.dLon) / 2;
      const offLat = Math.abs(lat - centreLat) / ((SIDE - 1) * grid.dLat);
      const offLon = Math.abs(lon - centreLon) / ((SIDE - 1) * grid.dLon);
      const wrongSize = want < grid.span * 0.45 || want > grid.span * 2.2;
      if (offLat > 0.22 || offLon > 0.22 || wrongSize) resample(aheadLat, aheadLon, want);
    },

    /** Height under a point from the current patch; see `readFrom`. */
    heightAt(lat, lon, conservative = false) {
      return readFrom(grid, lat, lon, conservative);
    },

    /**
     * Fills the patch at one spot, waits for it, and answers for that spot.
     *
     * The frame loop's `update` fires a resample and returns, which is right
     * in flight and wrong at a standing start: the first frame then reads the
     * ground from whatever the service knew before, and the flight model is
     * handed a surface that is not the one the aeroplane was placed on.
     *
     * The patch is centred on the point and sampled at half the span a
     * stationary aeroplane asks for — as fine as it can be without `update`
     * discarding it on the first frame, which keeps a patch down to 0.45 of
     * what it wants. Twenty-five metres between samples instead of fifty, so
     * the conservative read close to the ground sits nearer the spot the
     * aeroplane is actually on.
     */
    async prime(lat, lon, conservative = true) {
      failures = 0;
      retryAt = 0;
      // Read back out of the patch this built, not out of whatever `grid`
      // holds by then: the frame loop may have asked again in the meantime,
      // and the newest request to be answered is the one `grid` keeps.
      const fresh = await resample(lat, lon, spanFor(0, 0) / 2);
      return readFrom(fresh, lat, lon, conservative);
    },

    get ready() {
      return grid !== null;
    },

    /** Failed patches in a row; zero as soon as one arrives. */
    get failures() {
      return failures;
    },
  };
}
