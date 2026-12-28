// The flight kept as a track, and the moments worth seeing again.
//
// Asked for by Joris on 2026-12-26 after Brussels to Charleroi: a short film
// of the main manoeuvres. No Cesium in here; scripts/test-film.mjs flies one.
// Nothing leaves the browser: the track is in memory and gone with the tab.

const DEG = Math.PI / 180;
// Ten a second near the ground, where the wheels and the flare are; four
// higher up, where a turn is drawn through them without a corner.
const LOW_M = 600;
const MOST = 120000;
// A row: t lat lon alt agl heading pitch bank speed ground throttle gear flap.
const wrap = (a) => a - Math.round(a / (2 * Math.PI)) * 2 * Math.PI;

export function createTrack() {
  let rows = [];
  let clock = 0;
  let next = 0;
  const at = (i) => rows[Math.min(rows.length - 1, Math.max(0, i))];
  return {
    get rows() { return rows; },
    get seconds() { return clock; },
    clear() { rows = []; clock = 0; next = 0; },
    /** One frame of flight, `dt` seconds of simulated time. */
    add(dt, a) {
      if (!(dt > 0)) return;
      clock += dt;
      const before = rows[rows.length - 1];
      if (before) {
        // Put down somewhere else is another flight.
        const jump = Math.hypot(a.lat - before[1], (a.lon - before[2]) * Math.cos(a.lat * DEG)) * 111320;
        if (jump > 1500 + dt * 700) { this.clear(); }
      }
      if (clock < next) return;
      next = clock + ((a.agl ?? 0) < LOW_M ? 0.1 : 0.25);
      if (rows.length >= MOST) rows.splice(0, MOST / 10);
      rows.push([clock, a.lat, a.lon, a.alt, a.agl ?? 0, a.heading, a.pitch, a.bank,
        a.groundSpeed ?? a.speed ?? 0, a.onGround ? 1 : 0, a.throttle ?? 0, a.gear === false && !a.onGround ? 0 : 1, a.flapDeg ?? 0]);
    },
    /** Where the aeroplane was at `t`, between the samples. */
    pose(t) {
      let lo = 0;
      let hi = rows.length - 1;
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (rows[m][0] <= t) lo = m; else hi = m; }
      const [z, a, b, c] = [at(lo - 1), at(lo), at(hi), at(hi + 1)];
      const f = b[0] > a[0] ? Math.min(1, Math.max(0, (t - a[0]) / (b[0] - a[0]))) : 0;
      // Through the points and not from point to point, or the aeroplane
      // changes direction ten times a second and the eye sees each of them.
      const curve = (i, turn = false) => {
        const near = (v) => (turn ? a[i] + wrap(v - a[i]) : v);
        const [p0, p1, p2, p3] = [near(z[i]), a[i], near(b[i]), near(c[i])];
        const span = b[0] - a[0] || 1;
        const m1 = ((p2 - p0) / (b[0] - z[0] || 1)) * span;
        const m2 = ((p3 - p1) / (c[0] - a[0] || 1)) * span;
        const f2 = f * f; const f3 = f2 * f;
        return (2 * f3 - 3 * f2 + 1) * p1 + (f3 - 2 * f2 + f) * m1 + (3 * f2 - 2 * f3) * p2 + (f3 - f2) * m2;
      };
      const line = (i) => a[i] + (b[i] - a[i]) * f;
      return {
        t, lat: curve(1), lon: curve(2), alt: curve(3), agl: Math.max(0, line(4)), heading: curve(5, true),
        pitch: line(6), bank: a[7] + wrap(b[7] - a[7]) * f, speed: line(8), onGround: a[9] === 1 && b[9] === 1, throttle: line(10), gear: a[11] === 1, flapDeg: line(12) || 0,
      };
    },
  };
}

/** The `seconds` in rows[from..to] where `score` adds up to the most. */
function best(rows, from, to, seconds, score) {
  let j = from;
  let sum = 0;
  let top = null;
  for (let i = from + 1; i <= to; i += 1) {
    sum += score(rows[i], rows[i - 1]);
    while (rows[i][0] - rows[j][0] > seconds) { j += 1; sum -= score(rows[j], rows[j - 1]); }
    if (rows[i][0] - rows[j][0] > seconds * 0.6 && (!top || sum > top.sum)) top = { sum, from: rows[j][0], to: rows[i][0] };
  }
  return top;
}

/**
 * The shots of the film, in order. Each has a camera: `side` stands on the
 * ground and pans, `with` flies along at an angle and a distance.
 *
 * @returns {{kind: string, title: string, from: number, to: number, rate: number, camera: object}[]}
 */
export function highlights(rows) {
  if (rows.length < 20) return [];
  const shots = [];
  const start = rows[0][0];
  const end = rows[rows.length - 1][0];
  // Off and on the ground for real: a bounce is neither.
  let off = null;
  let on = null;
  let high = false;
  let lastOff = null;
  for (let i = 1; i < rows.length; i += 1) {
    if (rows[i - 1][9] && !rows[i][9]) lastOff = i;
    if (rows[i][4] > 30 && !rows[i][9]) { if (!high && off === null && lastOff !== null) off = lastOff; high = true; }
    if (high && rows[i][9]) { on = i; high = false; }
  }
  // Still flying after the last touchdown: that one was a touch and go, and
  // still the last landing there is.
  const add = (kind, title, from, to, camera, rate = 1) => {
    const a = Math.max(start, from);
    const b = Math.min(end, to);
    if (b - a >= 2.5) shots.push({ kind, title, from: a, to: b, rate, camera });
  };
  const turning = (a, b) => (a[8] > 1 && a[8] < 18 ? Math.abs(wrap(a[5] - b[5])) + 0.002 : 0);
  const rolled = (a, b) => rows.length && a > b;

  if (off !== null && rolled(off, 5)) {
    const out = best(rows, 0, off, 12, turning);
    if (out && out.sum > 0.15 && out.to < rows[off][0] - 10) add('taxi', 'Taxi out', out.from, out.to, { how: 'with', from: 35, to: 75, away: 2.2, up: 0.35 }, 1.5);
  }
  if (off !== null) add('takeoff', 'Take-off', rows[off][0] - 6, rows[off][0] + 8, { how: 'side', at: rows[off][0] + 1, side: 75, up: 2.5 });
  const [first, last] = [off ?? 0, on ?? rows.length - 1];
  if (rows[last][0] - rows[first][0] > 60) {
    const clear = (r) => r[0] > rows[first][0] + 20 && r[0] < rows[last][0] - 50 && r[4] > 60;
    const bank = best(rows, first, last, 9, (r) => (clear(r) ? Math.max(0, Math.abs(r[7]) - 12 * DEG) : 0));
    if (bank && bank.sum > 1) {
      const middle = rows.find((r) => r[0] >= (bank.from + bank.to) / 2);
      add('turn', 'Turning', bank.from, bank.to, { how: 'with', from: middle[7] > 0 ? 150 : -150, to: middle[7] > 0 ? 95 : -95, away: 3.2, up: 0.5 });
    } else {
      let top = first;
      for (let i = first; i <= last; i += 1) if (clear(rows[i]) && rows[i][3] > rows[top][3]) top = i;
      if (top !== first) add('cruise', 'On the way', rows[top][0] - 4, rows[top][0] + 4, { how: 'with', from: 60, to: 105, away: 3, up: 0.25 });
    }
  }
  if (on !== null) {
    const T = rows[on][0];
    add('final', 'On final', T - 38, T - 30, { how: 'with', from: 172, to: 150, away: 3.4, up: 0.8 });
    add('landing', 'Landing', T - 8, T + 7, { how: 'side', at: T + 0.6, side: 65, up: 2.5 });
    const rest = best(rows, on, rows.length - 1, 12, (a, b) => (a[0] > T + 12 ? turning(a, b) : 0));
    if (rest && rest.sum > 0.15) add('taxi-in', 'Taxi in', rest.from, rest.to, { how: 'with', from: -40, to: -80, away: 2.2, up: 0.35 }, 1.5);
  }
  return shots;
}

/** Is there a film in it: a take-off or a landing, not a taxi round the apron. */
export const worthSeeing = (shots) => shots.some((s) => s.kind === 'takeoff' || s.kind === 'landing');
