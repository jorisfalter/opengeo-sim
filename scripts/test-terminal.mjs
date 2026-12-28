// Do aeroplanes at somebody else's airport arrive and leave the way they do?
//
//   node scripts/test-terminal.mjs            (part of npm run test:traffic)
//
// No network and no browser: terminal.js has no Cesium in it. A day is flown
// at Paris, Heathrow, Schiphol, Atlanta and two fields with one runway, every
// aeroplane in the last 26 km stepped every five seconds, and counted:
// whether it takes over from the sky where the sky left it, whether two are
// ever on one runway or on top of each other, whether it comes down the
// centreline on three degrees and stops on the pavement, and how much of the
// timetable fits. Then the thing this is for: how many aeroplanes are near
// you at Le Bourget and London City, before and after.
import { readFileSync } from 'node:fs';

const M = await import('../src/fly/movements.js');
const T = await import('../src/fly/terminal.js');
const { place } = await import('../src/fly/aerodrome.js');
const { fromIndexRow } = await import('../src/fly/airports.js');

let bad = 0;
const check = (what, ok, detail = '') => { if (!ok) bad += 1; console.log(`${ok ? '  ok ' : '  XX '} ${what}${detail ? ` — ${detail}` : ''}`); };
const FT = 0.3048;
const KT = 0.514444;
const wrap = (deg) => ((((deg + 180) % 360) + 360) % 360) - 180;

const table = JSON.parse(readFileSync('public/airports/routes.json', 'utf8'));
const raw = JSON.parse(readFileSync('public/airports/index.json', 'utf8'));
const rows = new Map(raw.airports.map((row) => [row[0], row]));
const fieldOf = (ident) => (rows.has(ident) ? fromIndexRow(rows.get(ident)) : null);
const metres = (a, b) => M.distanceKm(a.lat, a.lon, b.lat, b.lon) * 1000;

// Every route by the fields at its two ends, once.
const touching = new Map();
table.routes.forEach((route, i) => {
  for (const end of [route[1], route[2]]) {
    const ident = table.airports[end][0];
    if (!touching.has(ident)) touching.set(ident, []);
    touching.get(ident).push(i);
  }
});

console.log('A runway at a time');
{
  const events = [{ t: 100, kind: 'L' }, { t: 190, kind: 'L' }];
  check('a landing that fits is left where it is', T.slot(events, 'L', 300, 250, 400) === 300);
  check('one too close behind is put ninety seconds back', T.slot(events, 'L', 200, 150, 400) === 280);
  check('and one that cannot be moved enough is not flown', T.slot(events, 'L', 150, 120, 270) === null);
  check('a departure goes a minute after a landing', T.slot(events, 'T', 200, 150, 400) === 250);
}

console.log('\nWhich runways');
for (const [ident, landing, departing] of [['LFPG', 2, 2], ['EGLL', 1, 1], ['EHAM', 1, 1], ['LEGE', 1, 1]]) {
  const using = T.fieldRunways(fieldOf(ident), { windDeg: 260, windKt: 12 });
  const names = (ends) => ends.map((e) => e.runway).join(' ');
  check(`${ident} in a westerly lands on ${names(using.landing)} and leaves from ${names(using.departing)}`,
    using.landing.length === landing && using.departing.length === departing
    && [...using.landing, ...using.departing].every((e) => Math.abs(wrap(e.course - 260)) < 90));
}

/** A day at one field, flown. */
function day(ident, wind, hours) {
  const here = fieldOf(ident);
  const terminal = T.createTerminal({ fieldOf, report: () => wind });
  const entries = touching.get(ident).map((i) => M.routeSchedule(table, i)).filter((e) => e.km >= T.MIN_ROUTE_KM);
  const midnight = Date.UTC(2026, 5, 15) / 1000 - (here.lon / 15) * 3600;
  const seen = new Map();
  const lastAt = new Map();
  const out = {
    twice: 0,
    asked: { a: 0, d: 0 }, flown: { a: 0, d: 0 }, byHour: new Array(24).fill(0), close: new Set(), mile: new Set(), shared: 0, worstClose: Infinity,
    offLine: 0, offGlide: 0, offRunway: 0, fast: 0, steep: 0, most: 0, pace: [], steps: 0,
  };
  // What the timetable asks for in those hours, to set what is flown against.
  for (const entry of entries) {
    const arriving = table.airports[entry.route[2]][0] === ident;
    const shift = M.secondsAt(entry, arriving ? 1 - T.TERMINAL_KM / entry.km : T.TERMINAL_KM / entry.km);
    const from = midnight + hours[0] * 3600; const to = midnight + hours[1] * 3600;
    for (let n = Math.ceil((from - shift - entry.offset) / entry.period); entry.offset + n * entry.period + shift < to; n += 1) {
      if (M.flown(table, entry, n)) out.asked[arriving ? 'a' : 'd'] += 1;
    }
  }
  for (let now = midnight + hours[0] * 3600 - 1800; now < midnight + hours[1] * 3600; now += 5) {
    const counted = now >= midnight + hours[0] * 3600;
    // As the page does, every twenty seconds.
    if (Math.round(now - midnight) % 20 === 0) terminal.tidy(now);
    const up = [];
    for (const entry of entries) {
      const arriving = table.airports[entry.route[2]][0] === ident;
      for (const record of terminal.flightsOn(table, entry, now, { from: !arriving, to: arriving })) {
        const state = terminal.state(record, now);
        if (!state) continue;
        up.push({ record, state });
        // Once it is off the runway or in the sky's hands it does not come back.
        if (lastAt.has(record.key) && now - lastAt.get(record.key) > 5.5) out.twice += 1;
        lastAt.set(record.key, now);
        if (!seen.has(record.key)) {
          seen.set(record.key, record);
          if (counted) { out.flown[record.arrival ? 'a' : 'd'] += 1; out.pace.push(record.k); }
        }
      }
    }
    if (!counted) continue;
    out.steps += 1;
    out.most = Math.max(out.most, up.length);
    if (Math.round((now - midnight) % 3600) === 1800) out.byHour[Math.floor((now - midnight) / 3600)] = up.length;
    for (const { record, state } of up) {
      const at = place(state.end, state);
      if (Math.abs(state.bank) > 30.01) out.steep += 1;
      if (record.arrival && state.out !== null) {
        // On the centreline and on the glide path for the last eight kilometres.
        if (state.out < 8000) {
          if (Math.abs(at.right) > 15) out.offLine += 1;
          if (Math.abs(state.agl - (state.out + 290) * Math.tan(3 * Math.PI / 180)) > 8) out.offGlide += 1;
        }
        // Two hundred and fifty knots at most once it is in among the others.
        if (state.out < 12000 && state.speed > 250 * KT) out.fast += 1;
      }
      if (state.ground && (at.along < -1 || at.along > state.end.lengthM || Math.abs(at.right) > 5)) out.offRunway += 1;
    }
    for (let i = 0; i < up.length; i += 1) {
      for (let j = i + 1; j < up.length; j += 1) {
        const a = up[i].state; const b = up[j].state;
        // Two on one runway: anybody rolling while somebody else is on it or over it.
        // (One lined up and waiting behind a landing that is still rolling out is how it is done.)
        if (a.end.pair === b.end.pair && a.along !== null && b.along !== null && (a.ground || b.ground) && a.agl < 30 && b.agl < 30
          && a.speed > 1 && b.speed > 1) out.shared += 1;
        if (a.ground || b.ground) continue;
        const d = metres(a, b);
        if (Math.abs(a.agl - b.agl) < 250) out.worstClose = Math.min(out.worstClose, d);
        // Inside a mile at the same height is closer than a controller allows;
        // inside 600 m and 150 m of height is two aeroplanes drawn as one.
        if (d < 1852 && Math.abs(a.agl - b.agl) < 250) out.mile.add(`${up[i].record.key} ${up[j].record.key}`);
        if (d < 600 && Math.abs(a.agl - b.agl) < 150) {
          out.close.add(`${up[i].record.key} ${up[j].record.key}`);
          if (process.env.WHO) {
            const w = (x) => `${x.record.arrival ? 'A' : 'D'}${x.state.end.runway}@${Math.round(x.state.agl)}m k${x.record.k.toFixed(2)} ${x.record.arrival ? Math.round(x.state.out) : ''}`;
            console.log('   close', Math.round(d), w(up[i]), '|', w(up[j]));
          }
        }
      }
    }
  }
  out.records = [...seen.values()];
  out.terminal = terminal;
  return out;
}

/** The sky's own word for where a flight is at this progress. */
function sky(record, progress) {
  const { entry, n } = record;
  const floorFt = Math.max(table.airports[entry.route[1]][3], table.airports[entry.route[2]][3]) + M.FLOOR_ABOVE_FT;
  const top = M.cruiseLevel(entry.km, entry.course, entry.kind, M.hash('l', entry.index, n), floorFt);
  return M.flightState(table, { ...entry, n, progress, top });
}

const WEST = { windDeg: 260, windKt: 12 };
// A whole day at Paris and at the small ones; the busy half of one at the others.
for (const [ident, wind, least, hours = [0, 24]] of [['LFPG', WEST, 0.8], ['EGLL', WEST, 0.65, [6, 14]], ['EHAM', { windDeg: 190, windKt: 12 }, 0.65, [6, 14]],
  ['KATL', WEST, 0.65, [8, 14]], ['LEGE', WEST, 0.85], ['FWKI', { windDeg: 140, windKt: 8 }, 0.9]]) {
  const began = Date.now();
  const d = day(ident, wind, hours);
  const took = Date.now() - began;
  console.log(`\n${ident} ${fieldOf(ident).name}`);
  const share = (k) => (d.asked[k] ? d.flown[k] / d.asked[k] : 1);
  console.log(`       in the last 26 km at half past each hour: ${d.byHour.join(' ')}; most at once ${d.most}`);
  const pace = d.pace.slice().sort((a, b) => a - b);
  console.log(`       pace against the book: slowest ${pace[pace.length - 1]?.toFixed(2)}, median ${pace[pace.length >> 1]?.toFixed(2)}, fastest ${pace[0]?.toFixed(2)}`);
  check('most of the timetable is flown to the runway', share('a') >= least && share('d') >= least,
    `arrivals ${d.flown.a} of ${d.asked.a}, departures ${d.flown.d} of ${d.asked.d}`);
  check('nobody is on a runway somebody else is on', d.shared === 0, `${d.shared} steps`);
  check('and nobody lands or leaves twice', d.twice === 0, `${d.twice}`);
  // Not none: two flights the timetable sends the same way in the same minute
  // are side by side in the sky before they get here, and a departure climbs
  // through the height the arrivals are level at.
  const flights = d.flown.a + d.flown.d;
  check('two aeroplanes drawn as one: fewer than one pair in a hundred flights', d.close.size <= Math.max(1, flights * 0.01),
    `${d.close.size} pairs within 600 m in ${flights} flights; ${d.mile.size} within a mile; nearest ever ${(d.worstClose / 1000).toFixed(2)} km`);
  check('down the centreline on three degrees for the last 8 km', d.offLine === 0 && d.offGlide === 0, `${d.offLine} off the line, ${d.offGlide} off the path`);
  check('on the pavement while on the ground', d.offRunway === 0, `${d.offRunway}`);
  check('250 kt at most inside 12 km, 30° of bank at most', d.fast === 0 && d.steep === 0, `${d.fast} fast, ${d.steep} steep`);

  // The joins: where the sky lets go and where it takes over.
  let gap = 0; let turn = 0; let step = 0; let jump = 0; let speed = 0;
  const widen = (was, v) => Math.max(was, Math.abs(v));
  for (const record of d.records) {
    const gone = T.TERMINAL_KM / record.entry.km;
    const there = sky(record, record.arrival ? 1 - gone : gone);
    const at = record.arrival ? record.t0 : record.t1 - 0.01;
    const here = d.terminal.state(record, at);
    const next = d.terminal.state(record, at + (record.arrival ? 1 : -1));
    gap = widen(gap, metres(here, there));
    turn = widen(turn, wrap(here.heading - there.heading / (Math.PI / 180)));
    jump = widen(jump, here.end.elevFt * FT + here.agl - there.alt);
    const skySpeed = M.speedAt(record.entry, record.arrival ? 1 - gone : gone);
    step = widen(step, metres(here, next) - skySpeed);
    speed = widen(speed, here.speed - skySpeed);
  }
  check('the sky and the field agree where the aeroplane is when it changes hands', gap < 30 && jump < 3 && turn < 2 && speed < 4 && step < 4,
    `at most ${gap.toFixed(1)} m apart, ${jump.toFixed(1)} m in height, ${turn.toFixed(2)}° in heading, ${speed.toFixed(1)} m/s in speed`);
  // Followed second by second: no jumps, no pivots.
  let hop = 0; let swing = 0; let drop = 0;
  for (const record of d.records.filter((_, i) => i % 7 === 0)) {
    let was = null;
    const from = record.arrival ? record.t0 : record.t0 - 20;
    for (let t = from; t < record.until; t += 1) {
      const s = d.terminal.state(record, t);
      if (!s) { was = null; continue; }
      if (was) {
        const moved = metres(s, was);
        hop = Math.max(hop, moved - Math.max(s.speed, was.speed), Math.min(s.speed, was.speed) - moved);
        swing = widen(swing, wrap(s.heading - was.heading));
        drop = widen(drop, s.agl - was.agl);
      }
      was = s;
    }
  }
  check('followed second by second it never jumps, pivots or falls', hop < 3 && swing < 8 && drop < 20,
    `at most ${hop.toFixed(1)} m beyond its speed, ${swing.toFixed(1)}° and ${drop.toFixed(1)} m of height in a second`);
  check('a day of it costs nothing', took / d.steps < 2, `${(took / d.steps).toFixed(2)} ms a census`);
}

// --- What it is for ---------------------------------------------------------

console.log('\nNear you, at ten in the morning');
for (const [ident, more] of [['LFPB', 2], ['EGLC', 1.3], ['KTEB', 1.3]]) {
  const me = fieldOf(ident);
  const terminal = T.createTerminal({ fieldOf, report: () => WEST });
  const now = Date.UTC(2026, 5, 15, 10) / 1000 - (me.lon / 15) * 3600;
  const count = { before: 0, after: 0, low: 0, ground: 0 };
  let nearest = Infinity;
  const near = (p) => M.distanceKm(me.lat, me.lon, p.lat, p.lon) < 40;
  // The routes that come near, once; then the runways' books warmed, as half
  // an hour of flying would have.
  const routes = [];
  for (let i = 0; i < table.routes.length; i += 1) {
    const route = table.routes[i];
    const a = table.airports[route[1]]; const b = table.airports[route[2]];
    const nearA = M.distanceKm(me.lat, me.lon, a[1], a[2]) < 130; const nearB = M.distanceKm(me.lat, me.lon, b[1], b[2]) < 130;
    const mid = M.along(a[1], a[2], b[1], b[2], 0.5);
    if (!nearA && !nearB && M.distanceKm(me.lat, me.lon, mid[0], mid[1]) > route[4] / 2 + 130) continue;
    routes.push({ i, ends: { from: nearA && a[0] !== ident, to: nearB && b[0] !== ident } });
  }
  for (let t = now - 1800; t <= now; t += 30) {
    for (const { i, ends } of routes) {
      if (t < now && !ends.from && !ends.to) continue;
      const entry = M.routeSchedule(table, i);
      const found = terminal.flightsOn(table, entry, t, ends);
      if (t < now) continue;
      for (const record of found) {
        const s = terminal.state(record, t);
        if (!s || !near(s)) continue;
        count.after += 1;
        if (s.agl < 900) count.low += 1;
        if (s.ground) count.ground += 1;
        nearest = Math.min(nearest, M.distanceKm(me.lat, me.lon, s.lat, s.lon));
      }
      for (const flight of M.flightsOn(table, entry, t)) if (near(M.flightState(table, flight))) count.before += 1;
      if (entry.km >= T.MIN_ROUTE_KM) entry.window = [T.TERMINAL_KM / entry.km, 1 - T.TERMINAL_KM / entry.km];
      for (const flight of M.flightsOn(table, entry, t)) if (near(M.flightState(table, flight))) count.after += 1;
    }
  }
  check(`${ident}: more aeroplanes within 40 km than the sky alone had`, count.after >= count.before * more,
    `${count.before} → ${count.after}, ${count.low} of them below 3,000 ft, ${count.ground} on a runway, the nearest new one ${nearest.toFixed(0)} km away`);
}

console.log(bad ? `\n${bad} FAILED` : '\nall good');
process.exit(bad ? 1 : 0);
