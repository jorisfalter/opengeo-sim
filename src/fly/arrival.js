// The way in: from wherever you are to a point on the extended centreline,
// and down that to the runway.
//
// A plan used to end in a line straight at the middle of the field, which is
// how nobody arrives anywhere. Asked for by Joris on 2026-12-26, on the way
// from Brussels to Charleroi's runway 24 with the line pointing at it from
// the north. Real approaches have named fixes for this; there is no free
// worldwide list of those, so these are the same places worked out from the
// runway: a fix to join at nine miles, the final fix at five, where a three
// degree path is at 1,600 ft, and when you come from the wrong side a base
// and a downwind to get round to it.
//
// No Cesium in here; scripts/test-arrival.mjs flies it from every direction.

const M = 111320;
const DEG = Math.PI / 180;
const FT = 0.3048;
const NM = 1852;

/** Metres right of the runway's line and along it from the threshold. */
export function seenFrom(end, p) {
  const c = end.course * DEG;
  const n = (p.lat - end.lat) * M;
  const e = (((p.lon - end.lon + 540) % 360) - 180) * M * Math.cos(end.lat * DEG);
  return { x: e * Math.cos(c) - n * Math.sin(c), y: n * Math.cos(c) + e * Math.sin(c) };
}

function spot(end, x, y) {
  const c = end.course * DEG;
  return {
    lat: end.lat + (Math.cos(c) * y - Math.sin(c) * x) / M,
    lon: end.lon + (Math.sin(c) * y + Math.cos(c) * x) / (M * Math.cos(end.lat * DEG)),
  };
}

// A short strip is flown to by something slow, and from closer in.
const sizeOf = (end) => (end.lengthM < 1200 ? 0.5 : 1);
/** How far out along the centreline the join is, in metres. */
export const joinDistance = (end) => 9 * NM * sizeOf(end);

/** The fixes between `from` and the threshold of `end`, in order. */
export function arrivalFixes(end, from) {
  const size = sizeOf(end);
  const final = 5 * NM * size;
  const join = joinDistance(end);
  const side = 3.5 * NM * size;
  const at = seenFrom(end, from);
  const fix = (name, x, y) => ({
    name: `${name} ${end.runway}`,
    ...spot(end, x, y),
    // Where three degrees is, or level with the join when further back.
    ft: Math.round((end.elevFt + (Math.min(-y, join) * Math.tan(3 * DEG)) / FT) / 100) * 100,
    via: true,
  });
  const FINAL = fix('FINAL', 0, -final);
  const JOIN = fix('JOIN', 0, -join);
  // How far you would have to turn at a fix to go down the centreline.
  const turnAt = (y) => Math.abs(Math.atan2(-at.x, y - at.y)) / DEG;
  if (at.y < -final - 2 * NM * size && turnAt(-final) < 35) {
    return at.y < -join - NM ? [JOIN, FINAL] : [FINAL];
  }
  if (turnAt(-join) < 100) return [JOIN, FINAL];
  const s = at.x >= 0 ? 1 : -1;
  const out = [fix('BASE', s * side, -join), JOIN, FINAL];
  // Over the top of the field is no way to a base leg.
  if (at.y > -final && Math.abs(at.x) < side * 0.7) out.unshift(fix('DOWNWIND', s * side, 0));
  return out;
}

/**
 * Inside the join and near the extended centreline: `own` is where the
 * aeroplane is as `seenFrom` has it. The cone widens with the distance out,
 * about eight degrees, plus 300 m.
 */
const inCone = (end, own) => own.y < 0 && own.y > -joinDistance(end)
  && Math.abs(own.x) <= 300 + 0.15 * -own.y;

/**
 * In there and pointing down it. Thirty degrees of heading leaves room for
 * a crosswind's crab but not for a base leg.
 */
function established(end, aircraft, own) {
  if (!inCone(end, own) || !Number.isFinite(aircraft.heading)) return false;
  const off = aircraft.heading - end.course * DEG;
  return Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) < 30 * DEG;
}

/** A fix on the centreline that is still between `own` and the runway. */
function onCentrelineAhead(end, fix, own) {
  const its = seenFrom(end, fix);
  return Math.abs(its.x) < 1 && its.y > own.y;
}

/**
 * Follows the fixes for an aeroplane that may or may not be flown by the
 * autopilot. `update` returns the ones still ahead.
 */
export function createArrival({ onNotice, onPlot } = {}) {
  let fixes = [];
  let at = 0;
  let key = null;
  let closest = Infinity;
  let from = null; // where it was plotted from
  // Whether it has been out of that cone since then. Plotted from inside it,
  // the way round by base is the point: too close or too high to land, so
  // round and in again, and that is not to be cut short. Pointing elsewhere
  // is not enough: the turn onto the way round can itself pass through the
  // runway's heading.
  let strayed = false;
  const plot = (end, aircraft) => {
    from = { lat: aircraft.lat, lon: aircraft.lon };
    strayed = false; // `update` sees to it, once it is flying
    fixes = arrivalFixes(end, aircraft);
    at = 0;
    closest = Infinity;
    onPlot?.(fixes);
  };
  const metresTo = (a, p) => {
    const e = (((p.lon - a.lon + 540) % 360) - 180) * Math.cos(a.lat * DEG);
    return Math.hypot((p.lat - a.lat) * M, e * M);
  };

  return {
    get ahead() { return fixes.slice(at); },
    /** Where the fixes were plotted from, for the line to the first of them. */
    get from() { return from; },
    clear() { fixes = []; at = 0; key = null; },
    update(end, aircraft) {
      if (!end) {
        if (key) this.clear();
        return fixes;
      }
      // Another runway, or still parked and moved: start again.
      const now = `${end.ident}/${end.runway}`;
      if (now !== key || (aircraft.onGround && metresTo(aircraft, from) > 2000)) {
        key = now;
        plot(end, aircraft);
      }
      if (aircraft.onGround) return this.ahead;
      if (at >= fixes.length) {
        // Round again after a missed one: back over the field and climbing.
        if (seenFrom(end, aircraft).y > end.lengthM + 3 * NM) plot(end, aircraft);
        return this.ahead;
      }
      const advance = (to) => {
        at = to;
        closest = Infinity;
        const then = fixes[at];
        onNotice?.(then
          ? `Next: ${then.name}, ${then.ft} ft`
          : `On final, runway ${end.runway}`);
      };
      const own = seenFrom(end, aircraft);
      // Lined up inside the join by a way of your own — a tight circuit, a
      // visual base, a turn in short — is on final, and whatever was still
      // to come of the downwind and the base is behind you. Until 2026-12-28
      // the line, and NAV if you pressed it, kept going back for a downwind
      // fix six kilometres to the side (Joris, GCRR to GCFV's 01).
      if (!inCone(end, own)) strayed = true;
      else if (strayed && established(end, aircraft, own)) {
        let to = at;
        while (to < fixes.length && !onCentrelineAhead(end, fixes[to], own)) to += 1;
        if (to > at) advance(to);
        if (at >= fixes.length) return this.ahead;
      }
      const speed = Math.max(40, aircraft.speed ?? 100);
      const next = fixes[at];
      const away = metresTo(aircraft, next);
      closest = Math.min(closest, away);
      const its = seenFrom(end, next);
      const reach = Math.max(900, Math.min(5000, (0.9 * speed * speed) / (9.81 * Math.tan(25 * DEG))));
      // On the centreline and past it is past it, however it was got to.
      const passed = Math.abs(its.x) < 1 && Math.abs(own.x) < 2500 && own.y > its.y;
      if (away < reach || passed) {
        advance(at + 1);
      } else if (away > closest + 7000) {
        // You went another way. Then so does the line.
        plot(end, aircraft);
      }
      return this.ahead;
    },
  };
}
