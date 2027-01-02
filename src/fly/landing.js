// How the landing was.
//
// Flying into the ground has a card (crash.js). A landing had nothing: the
// wheels touched, the aeroplane rolled, and whether that was a greaser or
// 900 ft/min onto the grass beside the runway was something you had to have
// felt, in a simulator where nothing can be felt. A pilot knows a landing by
// three things — how hard, how fast, and where on the runway — and all three
// are in the model on the frame the wheels touch. So they are read there and
// stood at the top of the screen for a few seconds.
//
// The top of this file is arithmetic and words, with no document in it, so
// the test can fly real landings through it without a browser.

import { components } from './weather.js';

const FT = 0.3048;
const DEG = Math.PI / 180;
const M = 111320;

// A landing is from somewhere: the same two conditions as crash.js, a little
// longer in the air, so that wheels skipping on the take-off roll and an
// aeroplane dropped onto a runway by a late terrain tile are not landings.
const AIRBORNE_S = 3;
const CLEAR_M = 10;
// The rate is the aeroplane's own rate of descent on the last frame before
// the wheels touch, plus the rate at which the ground itself was rising under
// it, and this is how far back that second part is read. The median of the
// frames in it, not the mean: one frame in which the terrain under the
// aeroplane arrived in a finer tile is a jump of metres and not a slope.
const WINDOW_S = 0.25;
// Wheels off the ground for this long, and back, is a bounce.
const BOUNCE_S = 0.25;
// The report waits until the aeroplane has stayed down this long, so that it
// can say whether it bounced. An aeroplane that is this far above where it
// touched has not bounced, it has left: a touch-and-go. And nothing waits
// longer than the last number.
const SETTLED_S = 1.5;
const AWAY_M = 15;
const GIVE_UP_S = 30;
// Nothing closes with the ground at Mach 1 (crash.js): that is the aeroplane
// having been put somewhere else between two frames.
const NOT_A_RATE = 300;

// The gear of a transport aeroplane is certified for a touchdown at 10 ft/s.
export const HARD_FPM = 600;

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

/**
 * Watches for the touchdown. `step(aircraft, dt, wind)` is called once after every
 * step of the flight model; it returns null, or once per landing — when the
 * aeroplane has stayed on its wheels for a second and a half — what the
 * first touch was:
 *
 *   { sink, kias, groundSpeed, pitchDeg, bankDeg, flaps, lat, lon, heading,
 *     wind, bounces, away }
 *
 * `sink` is the rate at which the ground came up to the wheels, in m/s: the
 * rate of descent on a level runway, and on Courchevel's 18.5 per cent what
 * the gear met rather than what the altimeter was doing. `heading` is in
 * true degrees. `wind` is the wind at the aeroplane on first contact,
 * in knots and true degrees as weather.js gives them. `away` is true
 * when the aeroplane was flying again by the time of the report, as in a
 * touch-and-go. `reset()` forgets the flight so far.
 */
export function createLandingWatch() {
  let frames = []; // { dt, rise } for the airborne frames inside the window
  let before = null; // the aeroplane on the last frame it was clear of the ground
  let airborne = 0;
  let peak = 0;
  let pending = null; // a first touch that is still being watched

  const forget = () => {
    frames = [];
    before = null;
    airborne = 0;
    peak = 0;
  };

  return {
    reset() {
      forget();
      pending = null;
    },
    step(a, dt, wind = null) {
      if (!(dt > 0) || !Number.isFinite(a.agl)) return null;
      const touching = Boolean(a.onGround);

      if (pending) {
        pending.since += dt;
        if (touching) {
          if (pending.off >= BOUNCE_S) pending.bounces += 1;
          pending.off = 0;
          pending.down += dt;
        } else {
          pending.off += dt;
          pending.down = 0;
        }
        const away = !touching && a.agl - pending.agl > AWAY_M;
        if (pending.down < SETTLED_S && !away && pending.since < GIVE_UP_S) return null;
        const { since, off, down, agl, ...report } = pending;
        pending = null;
        forget();
        return { ...report, away: !touching };
      }

      if (!touching) {
        if (before) {
          // What the ground did this frame: how fast the height above it
          // closed, less how fast the aeroplane came down.
          frames.push({ dt, rise: (before.agl - a.agl) / dt + (a.vs ?? 0) });
          let span = frames.reduce((sum, frame) => sum + frame.dt, 0);
          while (frames.length > 1 && span - frames[0].dt >= WINDOW_S) span -= frames.shift().dt;
        }
        airborne += dt;
        peak = Math.max(peak, a.agl);
        before = {
          agl: a.agl,
          vs: a.vs ?? 0,
          kias: a.kias ?? 0,
          groundSpeed: a.groundSpeed ?? a.speed ?? 0,
          pitch: a.pitch ?? 0,
          bank: a.bank ?? 0,
          flaps: a.flaps ?? 0,
        };
        return null;
      }

      const was = before;
      const flown = airborne;
      const height = peak - a.agl;
      const rises = frames.map((frame) => frame.rise);
      forget();
      if (!was || flown < AIRBORNE_S || height < CLEAR_M) return null;
      const closing = -was.vs + (rises.length ? median(rises) : 0);
      if (Math.abs(was.agl - a.agl) / dt > NOT_A_RATE || Math.abs(closing) > NOT_A_RATE) return null;
      pending = {
        sink: Math.max(0, closing),
        agl: a.agl,
        kias: was.kias,
        groundSpeed: was.groundSpeed,
        pitchDeg: was.pitch / DEG,
        bankDeg: was.bank / DEG,
        flaps: was.flaps,
        lat: a.lat,
        lon: a.lon,
        heading: (((a.heading ?? 0) / DEG) % 360 + 360) % 360,
        wind: wind && { windKt: wind.kt, windDeg: wind.deg },
        bounces: 0,
        since: 0,
        off: 0,
        down: 0,
      };
      return null;
    },
  };
}

const wrap = (deg) => {
  let d = deg % 360;
  if (d > 180) d -= 360;
  if (d < -180) d += 360;
  return d;
};

// How far beside a runway still counts as having meant that runway, beyond
// its own half width; how far short of the threshold; and how far off its
// direction the nose may point (a crosswind crab is ten degrees, the other
// end of the same runway is 180).
const BESIDE_M = 60;
const SHORT_M = 500;
const COURSE_DEG = 50;

/**
 * Where on which runway a point is, or null when it is on none of them.
 *
 * `ends` is what `approachEnds` returns (approach.js): every landable
 * direction at the fields around, each with its landing threshold. The
 * answer is the end whose centreline the point is nearest to:
 *
 *   { ident, runway, course, alongM, crossM, leftM, onPavement, long }
 *
 * `alongM` is past the landing threshold (negative: short of it), `crossM`
 * right of the centreline, `leftM` the runway still ahead, and `long` says
 * the touchdown zone — the first 900 m, or the first third of a shorter
 * runway — was already behind.
 */
export function whereOnRunway(ends, point) {
  let best = null;
  for (const end of ends ?? []) {
    if (Math.abs(wrap(point.heading - end.course)) > COURSE_DEG) continue;
    const north = (point.lat - end.lat) * M;
    const east = (point.lon - end.lon) * M * Math.cos(end.lat * DEG);
    const rad = end.course * DEG;
    const alongM = north * Math.cos(rad) + east * Math.sin(rad);
    const crossM = east * Math.cos(rad) - north * Math.sin(rad);
    const displaced = end.displacedM ?? 0;
    // From this threshold to the far end of the pavement.
    const available = end.lengthM - displaced;
    const half = (end.widthM ?? 30) / 2;
    if (alongM < -SHORT_M - displaced || alongM > available) continue;
    if (Math.abs(crossM) > half + BESIDE_M) continue;
    if (best && Math.abs(crossM) >= Math.abs(best.crossM)) continue;
    best = {
      ident: end.ident,
      runway: end.runway,
      course: end.course,
      alongM,
      crossM,
      leftM: available - alongM,
      onPavement: alongM >= -displaced && Math.abs(crossM) <= half,
      long: alongM > Math.min(900, available / 3),
    };
  }
  return best;
}

const metresWords = (m) => (Math.round(m / 10) * 10).toLocaleString('en-US');
const times = (n) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);

/**
 * Three short lines, plus the nose alignment in a crosswind.
 *
 * `spot` is `whereOnRunway`'s answer or null; `vref` the approach speed for
 * the flap that was set, in knots, or null when the type has none. With no
 * runway found the middle line is empty rather than "not on a runway": the
 * index cannot place every strip it knows of, and a card that says so over
 * the asphalt you are rolling on would be the card being wrong, not you.
 */
export function describeLanding(report, spot, vref) {
  const fpm = Math.max(10, Math.round((report.sink / FT) * 60 / 10) * 10);
  const grade = fpm < 120 ? 'Soft' : fpm < 300 ? 'Good' : fpm < HARD_FPM ? 'Firm' : 'Hard';
  const title = `${grade} ${report.away ? 'touch-and-go' : 'landing'} · ${fpm.toLocaleString('en-US')} ft/min`;

  let where = '';
  if (spot) {
    const along = Math.round(spot.alongM / 10) * 10;
    const across = Math.round(Math.abs(spot.crossM));
    const side = across < 2 ? 'on the centreline' : `${across} m ${spot.crossM < 0 ? 'left' : 'right'} of the centreline`;
    const lengthwise =
      along < 0
        ? `${metresWords(-along)} m short of the threshold`
        : along === 0
          ? 'on the threshold'
          : `${metresWords(along)} m past the threshold`;
    where = spot.onPavement
      ? `Runway ${spot.runway} · ${lengthwise}${spot.long ? ' (long)' : ''}, ${side}`
      : `Beside runway ${spot.runway} · ${lengthwise}, ${side}`;
  }

  // Both angles are true. A nose straight down the runway can still be
  // drifting sideways, so name the reference rather than calling this crab.
  let wind = '';
  if (spot && report.wind) {
    const { cross, side } = components(report.wind, spot.course);
    // At 30° off, 6 kt gives 2.9999999999999996 kt across.
    if (cross >= 3 - 1e-9) {
      const off = wrap(report.heading - spot.course);
      const angle = Math.round(Math.abs(off));
      const nose = angle ? `${angle}° ${off < 0 ? 'left' : 'right'} of runway heading` : 'on runway heading';
      wind = `${Math.round(cross)} kt crosswind from the ${side} · nose ${nose}`;
    }
  }

  const parts = [];
  const kias = Math.round(report.kias);
  const over = Number.isFinite(vref) && vref > 0 ? Math.round(report.kias - vref) : null;
  parts.push(
    over === null || Math.abs(over) < 5
      ? `${kias} kt`
      : `${kias} kt, ${Math.abs(over)} ${over > 0 ? 'above' : 'below'} approach speed`,
  );
  if (report.bounces > 0) parts.push(`bounced ${times(report.bounces)}`);
  if (spot?.onPavement && !report.away) parts.push(`${metresWords(Math.max(0, spot.leftM))} m of runway left`);
  if (fpm >= HARD_FPM) parts.push(`the gear is built for ${HARD_FPM}`);
  return { title, where, how: parts.join(' · '), wind };
}

// ---------------------------------------------------------------- the page

const SHOWN_MS = 12000;

/**
 * The card that says so: the one that names the field after a start
 * (wherecard.js), in the same place and the same clothes, because the two are
 * never wanted at once. A click sends it away.
 */
export function createLandingCard(root) {
  root.className = 'fly-where fly-landing';
  root.setAttribute('role', 'status');
  const line = (name) => {
    const node = document.createElement('span');
    node.className = `fly-where__${name}`;
    root.append(node);
    return node;
  };
  const title = line('title');
  const where = line('near');
  const how = line('land');
  const wind = line('land');
  let timer = null;
  const hide = () => {
    clearTimeout(timer);
    root.classList.remove('is-on');
  };
  root.addEventListener('click', hide);

  return {
    show(text) {
      title.textContent = text.title;
      where.textContent = text.where;
      how.textContent = text.how;
      wind.textContent = text.wind;
      root.classList.add('is-on');
      clearTimeout(timer);
      timer = setTimeout(hide, SHOWN_MS);
    },
    hide,
    get shown() {
      if (!root.classList.contains('is-on')) return null;
      const lines = [title.textContent, where.textContent, how.textContent];
      if (wind.textContent) lines.push(wind.textContent);
      return lines.join(' | ');
    },
  };
}
