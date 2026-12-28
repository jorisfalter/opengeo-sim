// A flat platform at every aerodrome, and runways where the asphalt is.
//
// Two problems, one cause, one source for the answer.
//
// **The ground is lumpy.** What the wheels touch away from the nine surveyed
// airports is a global 30 m digital elevation model draped with a
// photograph. Over open country that is fine. Over an aerodrome it is not,
// because an aerodrome is the one piece of landscape that has been graded
// flat by machines and the model has never heard of it. Measured on the apron
// at LFRD Dinard–Saint-Malo: 17.74% of slope at its worst and a mean slope
// kink of 4.04% every five metres. The black box caught what that does — the
// ground stepping 0.57 m between two samples and the next sample reading
// 2.77 g, at five knots, on a taxiway.
//
// **The runways are sometimes not where the index says.** OurAirports is
// right about what a runway is called and how long it is, and occasionally
// wrong about where it is. LERL Ciudad Real: 4,099 m and 100.0° both exactly
// right, and the asphalt 65 m to the side of the line those numbers describe,
// measured across the Spanish orthophoto at five points. An A380 started
// there stands in the dirt beside its own runway.
//
// The source for both is OpenStreetMap's ground layout — the taxiways,
// runways and parking positions that the taxi router already fetches for the
// field you are standing on. It is drawn by people tracing the aerial
// photography, so it agrees with the picture, which is the only thing that
// matters here: what the wheels touch has to be the surface you can see.
//
// What this file does **not** do is draw anything. The nine built airports
// have a surveyed platform cut into the globe, with the pavement drawn on
// top, because their survey is better than the photograph. Here there is no
// survey and the photograph is all there is, so the platform is felt and not
// seen: the aeroplane rolls on a smoothed version of the drawn terrain, which
// differs from it by the amount of the noise that was removed — a few tens of
// centimetres — and nowhere near enough to see.
import { Cartographic, sampleTerrainMostDetailed } from 'cesium';

const M = 111320;
// How far from the pavement the platform still answers, and how far out it
// has handed back to the raw terrain. The runway corridor in strip.js uses
// the same idea with the runway's own width; here the pavement is a network
// of lines of different kinds, so each kind carries its own half-width.
const HALF = { runway: 30, taxiway: 14, stand: 26 };
const FADE = 55;
// The grid the heights live on. Twenty-five metres is finer than the terrain
// model has anything to say about — its cells are 25 to 30 m, and coarser
// than that away from a city — and it is the scale the noise lives at.
const CELL_M = 25;
// What a terrain sample round may cost. Measured: 1,200 probes at Schiphol
// come back in a little over a second, and a field with one taxiway needs
// forty. Past the ceiling the cells grow rather than the sample count, so a
// huge aerodrome is slightly coarser rather than slow.
const MAX_CELLS = 1600;
// How hard the smoothing is. Each pass is a 3×3 binomial over 25 m cells, so
// six of them is a filter about a hundred and fifty metres wide — the same
// trade strip.js makes along a runway, in two dimensions.
const PASSES = 6;

// How long the grid may hold the page before it gives it a turn.
const SLICE_MS = 6;

/**
 * Gives the page a turn, so a frame is drawn and a touch answered. A message
 * and not a timer: a timer in a tab that is not in front fires once a second.
 */
const breathe = () => new Promise((resolve) => {
  if (typeof MessageChannel === 'undefined') {
    setTimeout(resolve, 0);
    return;
  }
  const channel = new MessageChannel();
  channel.port1.onmessage = () => {
    channel.port1.close();
    resolve();
  };
  channel.port2.postMessage(0);
});

const lonScaleAt = (lat) => M * Math.cos((lat * Math.PI) / 180);

/** Distance in metres from p to the segment a→b, and where along it that is. */
function toSegment(p, a, b, lonScale) {
  const ax = (a.lon - p.lon) * lonScale;
  const ay = (a.lat - p.lat) * M;
  const bx = (b.lon - p.lon) * lonScale;
  const by = (b.lat - p.lat) * M;
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
  // Not Math.hypot: it is several times slower than the square root it guards
  // against overflowing, and these are metres across an aerodrome.
  const x = ax + dx * t;
  const y = ay + dy * t;
  return Math.sqrt(x * x + y * y);
}

/**
 * Every bit of pavement at the field, as segments with a half-width.
 *
 * Stands are points — OpenStreetMap maps a parking position as a node, and
 * says nothing about how big it is — so each becomes a very short segment
 * with an apron-sized half-width around it. That is what puts a flat piece of
 * ground under a parked aeroplane, which is where this whole thing started.
 */
function pavement(ground) {
  const out = [];
  for (const line of ground.lines ?? []) {
    const half = HALF[line.kind] ?? HALF.taxiway;
    for (let i = 0; i + 1 < line.points.length; i += 1) {
      out.push({ a: line.points[i], b: line.points[i + 1], half });
    }
  }
  for (const stand of ground.stands ?? []) {
    out.push({ a: stand, b: stand, half: HALF.stand });
  }
  return out;
}

/**
 * The grid a field's platform lives on: which cells are worth a terrain
 * sample, and how far each of them is from the pavement.
 *
 * Returns `{ south, west, lonScale, cell, nx, ny, wanted, away }` or null
 * when there is no pavement. `wanted` is the cells within the skirt, row by
 * row; `away[j * nx + i]` is the distance in metres from that cell to the
 * nearest pavement edge, zero on it, and only meaningful for wanted cells.
 *
 * The distances are worked out from the pavement outwards. They used to be
 * asked from the grid inwards — every cell of the box against every segment
 * of the field — and at an airport that is a very large number: Schiphol is
 * 4,602 segments in a box of 94,000 cells, counted again four times while
 * the cells grow to fit the budget, 800 million distances in all and tens of
 * seconds in which the page neither drew nor answered, two seconds after the
 * aeroplane was put on the runway. A segment only matters to the cells
 * within its own half-width and the skirt, so each segment now visits just
 * those: a hundred-odd cells instead of all of them, and the same numbers
 * out (scripts/test-approach.mjs holds the old way beside it). What is left
 * is tens of milliseconds at the largest airports, and it is done a few
 * milliseconds at a time: `pause` gives the page a turn in between, `now` is
 * the clock, and `tally`, when given, is told the longest piece and the sum.
 */
export async function fieldGrid(ground, { pause = breathe, now = () => performance.now(), tally = null } = {}) {
  const parts = pavement(ground);
  if (parts.length < 2) return null;

  let south = 90;
  let north = -90;
  let west = 180;
  let east = -180;
  for (const part of parts) {
    for (const point of [part.a, part.b]) {
      south = Math.min(south, point.lat);
      north = Math.max(north, point.lat);
      west = Math.min(west, point.lon);
      east = Math.max(east, point.lon);
    }
  }
  const midLat = (south + north) / 2;
  const lonScale = lonScaleAt(midLat);
  const reach = Math.max(...parts.map((part) => part.half)) + FADE;
  south -= reach / M;
  north += reach / M;
  west -= reach / lonScale;
  east += reach / lonScale;

  // The cell size grows until the grid fits the sample budget, so Schiphol
  // costs the same round of probes as a grass strip does.
  const widthM = (east - west) * lonScale;
  const heightM = (north - south) * M;
  let cell = CELL_M;
  let nx = Math.ceil(widthM / cell) + 1;
  let ny = Math.ceil(heightM / cell) + 1;
  // Only the cells near pavement are ever sampled, and at a long thin field
  // that is a small fraction of the box — so the budget is checked against a
  // count rather than against the box, by counting once at this cell size and
  // growing if it is too many.
  const spot = { lat: 0, lon: 0 };
  let since = now();
  const note = (spent) => {
    if (!tally) return;
    tally.longest = Math.max(tally.longest ?? 0, spent);
    tally.spent = (tally.spent ?? 0) + spent;
    tally.slices = (tally.slices ?? 0) + 1;
  };
  const rest = async () => {
    const spent = now() - since;
    if (spent < SLICE_MS) return;
    note(spent);
    await pause();
    since = now();
  };
  const measure = async () => {
    const away = new Float64Array(nx * ny).fill(Infinity);
    for (let k = 0; k < parts.length; k += 1) {
      const part = parts[k];
      if (k % 64 === 63) await rest();
      // The cells this segment can reach, and one more all round so that a
      // rounding at the edge of the box never leaves a cell out. A cell it
      // cannot reach is further than the skirt from it and is not asked.
      const far = part.half + FADE;
      const x0 = (Math.min(part.a.lon, part.b.lon) - west) * lonScale - far;
      const x1 = (Math.max(part.a.lon, part.b.lon) - west) * lonScale + far;
      const y0 = (Math.min(part.a.lat, part.b.lat) - south) * M - far;
      const y1 = (Math.max(part.a.lat, part.b.lat) - south) * M + far;
      const i0 = Math.max(0, Math.floor(x0 / cell) - 1);
      const i1 = Math.min(nx - 1, Math.ceil(x1 / cell) + 1);
      const j0 = Math.max(0, Math.floor(y0 / cell) - 1);
      const j1 = Math.min(ny - 1, Math.ceil(y1 / cell) + 1);
      for (let j = j0; j <= j1; j += 1) {
        spot.lat = south + (j * cell) / M;
        for (let i = i0; i <= i1; i += 1) {
          spot.lon = west + (i * cell) / lonScale;
          const d = toSegment(spot, part.a, part.b, lonScale) - part.half;
          const at = j * nx + i;
          if (d < away[at]) away[at] = d;
        }
      }
    }
    await rest();
    const wanted = [];
    for (let j = 0; j < ny; j += 1) {
      for (let i = 0; i < nx; i += 1) {
        const at = j * nx + i;
        if (away[at] < 0) away[at] = 0;
        if (away[at] <= FADE) {
          wanted.push({ i, j, lat: south + (j * cell) / M, lon: west + (i * cell) / lonScale });
        }
      }
    }
    return { away, wanted };
  };
  let grid = await measure();
  for (let guard = 1; guard < 6 && grid.wanted.length > MAX_CELLS; guard += 1) {
    cell *= 1.45;
    nx = Math.ceil(widthM / cell) + 1;
    ny = Math.ceil(heightM / cell) + 1;
    grid = await measure();
  }
  note(now() - since);
  if (!grid.wanted.length) return null;
  return { south, west, lonScale, cell, nx, ny, wanted: grid.wanted, away: grid.away };
}

/**
 * Builds the platform for one field. Costs one round of terrain samples.
 *
 * Returns `{ probe, cells, cell, residual }` or null when there is no
 * pavement to stand on. `probe(lat, lon)` answers `{ h, weight }` in exactly
 * the shape the built airports' surveys answer in, so main.js can put it in
 * the same list and nothing downstream has to know the difference.
 */
export async function buildField(terrain, ground) {
  const grid = await fieldGrid(ground);
  if (!grid) return null;
  const { south, west, lonScale, cell, nx, ny, wanted, away } = grid;

  const probes = wanted.map((spot) => Cartographic.fromDegrees(spot.lon, spot.lat));
  await sampleTerrainMostDetailed(terrain, probes);

  // Two grids: the height, and the distance to the pavement. The second is
  // what makes the lookup cheap — the distance to a few thousand segments is
  // not a thing to work out sixty times a second, so it is worked out once
  // here and interpolated like the height.
  const size = nx * ny;
  const raw = new Float32Array(size);
  const dist = new Float32Array(size).fill(NaN);
  const known = new Uint8Array(size);
  for (let k = 0; k < wanted.length; k += 1) {
    const { i, j } = wanted[k];
    const h = probes[k].height;
    if (!Number.isFinite(h) || h < -500 || h > 9000) continue;
    const at = j * nx + i;
    raw[at] = h;
    dist[at] = away[at];
    known[at] = 1;
  }

  // The noise out, the shape kept — in two dimensions this time. Only known
  // cells take part, so the edge of the sampled patch does not drag the
  // heights towards zero.
  let height = raw;
  for (let pass = 0; pass < PASSES; pass += 1) {
    const next = new Float32Array(size);
    for (let j = 0; j < ny; j += 1) {
      for (let i = 0; i < nx; i += 1) {
        const at = j * nx + i;
        if (!known[at]) continue;
        let sum = 0;
        let total = 0;
        for (let dj = -1; dj <= 1; dj += 1) {
          for (let di = -1; di <= 1; di += 1) {
            const x = i + di;
            const y = j + dj;
            if (x < 0 || y < 0 || x >= nx || y >= ny) continue;
            const other = y * nx + x;
            if (!known[other]) continue;
            const weight = (di === 0 ? 2 : 1) * (dj === 0 ? 2 : 1);
            sum += height[other] * weight;
            total += weight;
          }
        }
        next[at] = total > 0 ? sum / total : height[at];
      }
    }
    height = next;
  }

  // How far the platform ended up from the drawn terrain. This is the honest
  // measure of the whole idea: it is the noise that was taken out, and if it
  // were large the aeroplane would be visibly floating or sunk.
  let sum = 0;
  let worst = 0;
  let counted = 0;
  for (let at = 0; at < size; at += 1) {
    if (!known[at] || dist[at] > 0) continue;
    const delta = Math.abs(height[at] - raw[at]);
    sum += delta * delta;
    worst = Math.max(worst, delta);
    counted += 1;
  }

  const sample = (grid, i, j) => {
    const at = j * nx + i;
    return known[at] ? grid[at] : NaN;
  };

  /** Bilinear over the four cells around a point, over whichever are known. */
  const lookup = (grid, fx, fy) => {
    const i = Math.floor(fx);
    const j = Math.floor(fy);
    const tx = fx - i;
    const ty = fy - j;
    let sumv = 0;
    let total = 0;
    for (const [di, dj, w] of [
      [0, 0, (1 - tx) * (1 - ty)],
      [1, 0, tx * (1 - ty)],
      [0, 1, (1 - tx) * ty],
      [1, 1, tx * ty],
    ]) {
      if (w <= 0) continue;
      const x = i + di;
      const y = j + dj;
      if (x < 0 || y < 0 || x >= nx || y >= ny) continue;
      const value = sample(grid, x, y);
      if (!Number.isFinite(value)) continue;
      sumv += value * w;
      total += w;
    }
    return total > 0 ? sumv / total : NaN;
  };

  const probe = (lat, lon) => {
    const fx = ((lon - west) * lonScale) / cell;
    const fy = ((lat - south) * M) / cell;
    if (fx < 0 || fy < 0 || fx > nx - 1 || fy > ny - 1) return null;
    const h = lookup(height, fx, fy);
    if (!Number.isFinite(h)) return null;
    const away = lookup(dist, fx, fy);
    if (!Number.isFinite(away) || away > FADE) return null;
    // One on the pavement, fading to nothing at the edge of the skirt, so
    // taxiing off onto the grass is a slope and not a step.
    return { h, weight: away <= 0 ? 1 : 1 - away / FADE };
  };

  return {
    probe,
    cell,
    cells: wanted.length,
    // Root mean square and worst case, in metres, over the pavement itself.
    residual: counted ? Math.sqrt(sum / counted) : 0,
    worst,
  };
}

const bearingOf = (from, to) => {
  const east = (to.lon - from.lon) * Math.cos((from.lat * Math.PI) / 180);
  return ((Math.atan2(east, to.lat - from.lat) * 180) / Math.PI + 360) % 360;
};

const spanOf = (a, b) =>
  Math.hypot((b.lat - a.lat) * M, (b.lon - a.lon) * lonScaleAt((a.lat + b.lat) / 2));

const wrap180 = (deg) => {
  let d = deg % 360;
  if (d > 180) d -= 360;
  if (d < -180) d += 360;
  return d;
};

/**
 * The runway axes OpenStreetMap has, as one line each.
 *
 * A runway is rarely one way in OSM. It gets split where a taxiway crosses
 * it, mapped in halves by two different people, or carried on in a second
 * way that nobody gave a `ref` to — and the first version of this function
 * grouped the ways by their `ref`, which failed at the one field it was
 * written for. LERL Ciudad Real came back as "10/28, 3,000 m" and, listed
 * separately, "no ref, 996 m, bearing 282.8°": two pieces of the same 4,100 m
 * runway, pointing the same way, three metres apart, that the index's own
 * length would have matched if they had been added together.
 *
 * So the grouping is geometric and the `ref` is ignored: two ways belong to
 * the same runway when they point along the same axis — within fifteen
 * degrees, either way round — and when one's middle lies within forty metres
 * of the other's centreline. Each group is then reduced to the two points
 * furthest apart in it, which is the axis whether it arrived as one way or as
 * five.
 */
export function osmRunways(ground) {
  const ways = [];
  for (const line of ground.lines ?? []) {
    if (line.kind !== 'runway' || line.points.length < 2) continue;
    const a = line.points[0];
    const b = line.points[line.points.length - 1];
    if (spanOf(a, b) < 40) continue;
    ways.push({
      refs: line.ref ? [line.ref] : [],
      points: [...line.points],
      a,
      b,
      bearing: bearingOf(a, b),
      mid: { lat: (a.lat + b.lat) / 2, lon: (a.lon + b.lon) / 2 },
    });
  }

  // How far `point` is from the infinite line through `way`, across it.
  const across = (way, point) => {
    const rad = (way.bearing * Math.PI) / 180;
    const dn = (point.lat - way.mid.lat) * M;
    const de = (point.lon - way.mid.lon) * lonScaleAt(point.lat);
    return Math.abs(-dn * Math.sin(rad) + de * Math.cos(rad));
  };
  const sameAxis = (one, other) => {
    const off = Math.abs(wrap180(one.bearing - other.bearing));
    const skew = off > 90 ? 180 - off : off;
    if (skew > 15) return false;
    return across(one, other.mid) < 40 && across(other, one.mid) < 40;
  };

  const groups = [];
  for (const way of ways) {
    const found = groups.find((group) => group.some((member) => sameAxis(member, way)));
    if (found) found.push(way);
    else groups.push([way]);
  }

  const out = [];
  for (const group of groups) {
    const points = group.flatMap((way) => way.points);
    let best = null;
    for (let i = 0; i < points.length; i += 1) {
      for (let j = i + 1; j < points.length; j += 1) {
        const span = spanOf(points[i], points[j]);
        if (!best || span > best.span) best = { span, a: points[i], b: points[j] };
      }
    }
    if (!best || best.span < 300) continue;
    const refs = [...new Set(group.flatMap((way) => way.refs))];
    out.push({
      ref: refs.join('/') || '',
      ways: group.length,
      a: best.a,
      b: best.b,
      lengthM: best.span,
      bearing: bearingOf(best.a, best.b),
      lat: (best.a.lat + best.b.lat) / 2,
      lon: (best.a.lon + best.b.lon) / 2,
    });
  }
  return out;
}

/**
 * The runway designators in a name, as numbers and sides: "09L/27R" and
 * "RWY 09L" give 9 L and 27 R. Only words that are a designator count, so a
 * ref such as "2700m" says nothing rather than something wrong.
 */
export function designators(text) {
  return String(text ?? '').toUpperCase().split(/[\s/;,-]+/)
    .map((word) => /^(\d{1,2})([LRC]?)$/.exec(word))
    .filter((hit) => hit && Number(hit[1]) >= 1 && Number(hit[1]) <= 36)
    .map(([, n, side]) => ({ n: Number(n), side }));
}

/**
 * Whether an OSM `ref` can be this runway's name. A runway number is a
 * magnetic heading in tens of degrees, so a step or two of difference is the
 * same strip renumbered as the pole moved, or an OSM ref that has not caught
 * up with it; a different side is a different strip — 09L is not 09R,
 * however close and parallel. Both ends are compared, so OSM's "27R" finds
 * the index's "09L/27R". Without a designator on either side there is
 * nothing to disagree about.
 */
function sameNumber(runway, ref) {
  const ours = designators(`${runway.leId ?? ''} ${runway.heId ?? ''}`);
  const theirs = designators(ref);
  if (!ours.length || !theirs.length) return true;
  return ours.some((a) => theirs.some((b) => {
    const step = Math.abs(a.n - b.n) % 36;
    return Math.min(step, 36 - step) <= 2 && (!a.side || !b.side || a.side === b.side);
  }));
}

/**
 * Checks the index's runway against the asphalt, and says where it is wrong.
 *
 * It matches on direction, not on name: an OSM `ref` is "10/28" or "10" or
 * missing altogether, while the bearing of a runway is the one thing both
 * sources agree about to within a degree. A match is a line within fifteen
 * degrees of the same axis, no more than 25% different in length, whose
 * centre is within a kilometre.
 *
 * Returns one entry per runway it could check, with `offsetM` — how far the
 * index's centreline lies from OSM's, measured across the runway. At LERL
 * that number is 65 m; at a field where the index is right it is a few.
 *
 * `otherBearing(runway)` may name a second direction the runway could as
 * well lie on, or null. That is for a runway the index laid out from its
 * number alone (scripts/build-runway-fixes.mjs): the number is read as a
 * magnetic heading, and where whoever wrote it down meant a true one the
 * asphalt is the compass's error away from the line, which is more than
 * fifteen degrees in Brazil, southern Africa, New Zealand and the far north.
 */
export function checkRunways(airport, ground, { otherBearing = null } = {}) {
  const lines = osmRunways(ground);
  if (!lines.length) return [];
  const out = [];
  for (const runway of airport.runways ?? []) {
    if (!Number.isFinite(runway.leLat) || !Number.isFinite(runway.heLat)) continue;
    const le = { lat: runway.leLat, lon: runway.leLon };
    const he = { lat: runway.heLat, lon: runway.heLon };
    const centre = { lat: (le.lat + he.lat) / 2, lon: (le.lon + he.lon) / 2 };
    const bearing = bearingOf(le, he);
    const length = spanOf(le, he);
    const other = otherBearing?.(runway) ?? null;
    let match = null;
    for (const line of lines) {
      if (!sameNumber(runway, line.ref)) continue;
      const off = Math.abs(wrap180(line.bearing - bearing));
      const flipped = off > 90;
      const skew = flipped ? 180 - off : off;
      const otherOff = other === null ? 90 : Math.abs(wrap180(line.bearing - other));
      if (skew > 15 && Math.min(otherOff, 180 - otherOff) > 15) continue;
      if (length > 0 && Math.abs(line.lengthM - length) / length > 0.25) continue;
      const away = spanOf(line, centre);
      if (away > 1000) continue;
      if (!match || away < match.away) {
        match = {
          away,
          line,
          // OSM's own ends, turned so that `a` is the index's low end.
          a: flipped ? line.b : line.a,
          b: flipped ? line.a : line.b,
        };
      }
    }
    if (!match) continue;
    // How far the index's runway is from the asphalt, measured ACROSS the
    // runway at its two thresholds and the worse of the two taken.
    //
    // The first version of this measured the distance from the index's centre
    // to OSM's centreline, and at the one field it was written for that
    // number is 0.1 m. LERL Ciudad Real's centre is exactly right and its
    // *bearing* is 2.7 degrees out — 100.0° against the asphalt's 102.7° —
    // which over two kilometres of half-length puts each threshold 96 m to
    // the side, in opposite directions. The aeroplane starts at a threshold,
    // not at the centre, which is why an A380 was standing in the dirt at a
    // field whose centreline offset was a tenth of a metre.
    const rad = (match.line.bearing * Math.PI) / 180;
    const sideways = (point) => {
      const dn = (point.lat - match.line.lat) * M;
      const de = (point.lon - match.line.lon) * lonScaleAt(point.lat);
      return Math.abs(-dn * Math.sin(rad) + de * Math.cos(rad));
    };
    const offsetM = Math.max(sideways(le), sideways(he));
    const centreM = sideways(centre);
    // And how far the index's middle is from the asphalt's middle ALONG it,
    // signed, positive in the direction OSM's line runs. Across is what LERL
    // showed; along is LICP Palermo-Boccadifalco, where the line is the right
    // length on the right bearing, a few metres to the side and 550 m down
    // the axis, so that its 35 threshold is in the houses.
    const alongM =
      (centre.lat - match.line.lat) * M * Math.cos(rad) +
      (centre.lon - match.line.lon) * lonScaleAt(centre.lat) * Math.sin(rad);
    out.push({
      runway,
      ref: match.line.ref,
      offsetM,
      centreM,
      alongM,
      // The angle between the two lines, as the smaller of the two
      // readings: a line and the same line the other way round are not 180
      // degrees apart, they are zero.
      skewDeg: ((wrap180(match.line.bearing - bearing) + 270) % 180) - 90,
      line: match.line,
      awayM: match.away,
      lengthM: match.line.lengthM,
      bearing: match.line.bearing,
      le: match.a,
      he: match.b,
      indexLengthM: length,
      indexBearing: bearing,
    });
  }
  // One asphalt, one runway. Where OSM has traced one of two parallel strips
  // and not the other, both index runways find the traced one, and the
  // untraced one would be moved on top of it. The nearer keeps it.
  return out.filter((row) => !out.some((other) => other !== row && other.line === row.line
    && (other.awayM < row.awayM || (other.awayM === row.awayM && out.indexOf(other) < out.indexOf(row)))));
}

/**
 * Why the index's runway is in the wrong place according to one row of
 * `checkRunways`, or null when it is not: 'sideways', 'along' or 'short'.
 *
 * The same test decides what `fixRunways` moves at the field you are at and
 * what `scripts/build-runway-fixes.mjs` bakes for every field in the index,
 * so a field that was baked and one that is checked live agree about it.
 */
export function misplaced(found, { limit = 25, longer = 0.15 } = {}) {
  const declaredM = (found.runway.lengthFt ?? 0) * 0.3048;
  // A line that does not overlap the asphalt it matched is not a runway in
  // the wrong place, it is probably another strip: SCLM's index runway is
  // 725 m long and the OSM runway it found starts beyond its far end, 973 m
  // down the same axis. LICP's is 550 m out on 1,224 m and Rozas' 550 m on
  // 1,200 and Corte's 345 m on 940, so three quarters of the runway's length
  // still takes in every displaced line that has been seen.
  if (found.awayM > 0.75 * Math.max(declaredM, found.lengthM)) return null;
  // And a move of more than three hundred metres is only made on OSM's word
  // when OSM also says which runway it is: `checkRunways` has already turned
  // down a line whose number is another runway's, but a line without a
  // number cannot disagree, and a field's strip and an unnamed farm strip
  // three hundred metres along have the same shape.
  if (found.awayM > 300 && !designators(found.ref).length) return null;
  // Three ways for the index to be wrong about a runway, and they need
  // different tests; the third, along, is further down.
  //
  // Sideways is the one LERL showed: the line is the right length and
  // points the right way and is not over the asphalt.
  //
  // *Short* is the one Twente showed, and it hides from the first test
  // completely — EHTW's index runway is collinear with the asphalt to
  // within 0.66 m and 550 m shorter than it, so both its thresholds sit a
  // quarter of a kilometre inside the paved surface. Everything that hangs
  // off a threshold then hangs in the wrong place: the glide path aims
  // 275 m down the runway, and the approach lights, which belong in front
  // of the threshold, are painted along the first third of the asphalt.
  // That is what "de lichten liggen helemaal fout" looked like from the
  // cockpit.
  //
  // Only when OpenStreetMap's is the LONGER one. A traced way that is
  // shorter than the published length is usually a way that was not traced
  // all the way, and OurAirports' figure is a published declared distance;
  // it is only overruled where there is visibly more asphalt than it
  // accounts for.
  const stretch = (found.lengthM - found.indexLengthM) / Math.max(1, found.indexLengthM);
  // Off the asphalt is what matters, and that depends on how wide the
  // asphalt is. Twenty-five metres is nothing on a 60 m runway and the
  // grass on a 30 m one: Spa's index line is 20 m to the side of a 30 m
  // runway, which put the aeroplane's wheels in the verge.
  const halfWidth = ((found.runway.widthFt ?? 0) * 0.3048) / 2;
  const tolerance = halfWidth > 0 ? Math.min(limit, Math.max(6, halfWidth - 4)) : limit;
  const sideways = found.offsetM >= tolerance;
  const short = stretch >= longer;
  if (sideways) return 'sideways';
  // *Along* is LICP's: right length, right bearing, on the centreline, and
  // the whole line slid down its own axis, so one threshold is in the houses
  // and a stretch of real runway has no line on it at all. Neither test above
  // can see it. It is only believed when OSM's asphalt is nearly as long as
  // the published runway (nine tenths), because a way that was traced over two thirds of
  // the strip has its middle somewhere else for a reason that is OSM's and
  // not the index's. Pavement longer than the published length — a stopway,
  // a turn pad — lets the published runway sit anywhere on it, so that slack
  // is allowed for on top of the sixty metres.
  const along = declaredM > 0 && found.lengthM >= declaredM * 0.9
    && Math.abs(found.alongM ?? 0) >= 60 + Math.max(0, found.lengthM - declaredM) / 2;
  if (along) return 'along';
  return short ? 'short' : null;
}

/**
 * Where a misplaced runway goes: onto OSM's axis, and down it no further than
 * it has to.
 *
 * Not simply OSM's two ends. OSM's runway is the asphalt, and the asphalt is
 * often longer than the published runway — RAF Mildenhall's is 600 m longer,
 * with the overrun mapped as runway — and taking its ends would centre the
 * published length on the asphalt and slide the runway 115 m down it at a
 * field whose only fault is a bearing. So the index's middle is projected
 * onto OSM's line, which fixes across and bearing, and is moved along only as
 * far as it takes to put the published length on the asphalt. Where the
 * asphalt is shorter than the published length the middle is the asphalt's,
 * which is LICP: 1,213 m of OSM for 1,224 m published.
 *
 * Returns the two ends, the index's low end first, the published length
 * apart.
 */
export function onAsphalt(found) {
  const a = found.le;
  const b = found.he;
  const total = found.lengthM;
  const declared = (found.runway.lengthFt ?? 0) * 0.3048;
  if (!(declared > 0) || !(total > 0)) return { le: a, he: b };
  const scale = lonScaleAt(a.lat);
  const ux = ((b.lon - a.lon) * scale) / total;
  const uy = ((b.lat - a.lat) * M) / total;
  const mid = {
    lat: (found.runway.leLat + found.runway.heLat) / 2,
    lon: (found.runway.leLon + found.runway.heLon) / 2,
  };
  const at = (mid.lon - a.lon) * scale * ux + (mid.lat - a.lat) * M * uy;
  const half = declared / 2;
  const centre = total >= declared ? Math.min(total - half, Math.max(half, at)) : total / 2;
  const point = (s) => ({ lat: a.lat + (s * uy) / M, lon: a.lon + (s * ux) / scale });
  return { le: point(centre - half), he: point(centre + half) };
}

/**
 * Moves the index's runways onto the asphalt, in place.
 *
 * Only when `misplaced` says so — more than `limit` metres across the
 * runway, sixty along it, or visibly short — because OSM is traced by hand and a few metres of disagreement is
 * not evidence of anything. The identifiers, the length, the surface, the
 * lighting and the threshold elevations stay OurAirports' — they are
 * published data and OSM does not have them. Only the coordinates change.
 *
 * Returns what it moved, so the page can say so rather than quietly shifting
 * a runway under somebody.
 */
export function fixRunways(airport, ground, { limit = 25, longer = 0.15 } = {}) {
  const moved = [];
  for (const found of checkRunways(airport, ground)) {
    const why = misplaced(found, { limit, longer });
    if (!why) continue;
    const { runway } = found;
    // The length first, because it decides where the ends go: a runway that
    // turned out short is the whole of OSM's asphalt. It has to come with the
    // ends, because runwayLine() lays the strip out from the published length
    // around their middle, so moving the ends without it would move nothing.
    if (found.lengthM >= found.indexLengthM * (1 + longer)) runway.lengthFt = found.lengthM / 0.3048;
    const { le, he } = onAsphalt(found);
    runway.leLat = le.lat;
    runway.leLon = le.lon;
    runway.heLat = he.lat;
    runway.heLon = he.lon;
    // `measured` is what airports.js uses to decide whether the two end
    // coordinates can be trusted against the published length; they can now,
    // because they are the drawn asphalt.
    runway.measured = true;
    runway.fromOsm = true;
    // Everything else stays OurAirports' — the identifiers, the surface, the
    // lighting, the displaced thresholds and the threshold elevations are
    // published facts that OpenStreetMap does not have.
    moved.push({
      ref: runway.leId || found.ref || '?',
      // How far from where the index put it: across, or for a line slid
      // down its own axis, along.
      offsetM: why === 'along' ? Math.abs(found.alongM) : found.offsetM,
      lengthM: found.lengthM,
      wasM: found.indexLengthM,
      why,
    });
  }
  return moved;
}
