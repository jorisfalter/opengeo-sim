// Where a take-off begins and ends, at real airports with their real taxiways.
//
//   node scripts/measure-backtrack.mjs ENSB NZQN GCGM      four hours each way
//   RATE=20 node scripts/measure-backtrack.mjs EKVG        asked for more
//
// For both directions of the longest runway: where the roll starts, where the
// wheels leave the ground against the length of the runway, how many landed
// and left, how many were sent round, how long anybody stood at the holding
// point, and for how many seconds somebody was landing or taking off with
// another aeroplane on the runway.
//
// A field is asked of Overpass once and kept in data/ground/ (not in git), as
// test-aerodrome.mjs does. docs/flight-view.md has the numbers this printed.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const file = 'data/ground/store.json';
const kept = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
const save = () => { mkdirSync('data/ground', { recursive: true }); writeFileSync(file, JSON.stringify(kept)); };
globalThis.localStorage = {
  getItem: (k) => kept[k] ?? null,
  setItem: (k, v) => { kept[k] = String(v); save(); },
  removeItem: (k) => { delete kept[k]; save(); },
};
const bare = globalThis.fetch;
globalThis.fetch = (url, init = {}) => bare(url, { ...init, headers: { 'User-Agent': 'opengeo-sim/1.0', ...(init.headers ?? {}) } });
const { createAerodrome, place } = await import('../src/fly/aerodrome.js');
const { approachEnds } = await import('../src/fly/approach.js');
const { groundAt } = await import('../src/fly/ground.js');

const index = JSON.parse(readFileSync('public/airports/index.json', 'utf8'));
const rate = Number(process.env.RATE ?? 8);
const hours = Number(process.env.HOURS ?? 4);
function seeded(n) { let s = n; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
const middle = (list) => (list.length ? [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)] : NaN);

for (const ident of process.argv.slice(2)) {
  const row = index.airports.find(([code]) => code === ident);
  if (!row) { console.log(`${ident}: not in the index`); continue; }
  const [id, name, lat, lon, elevationFt, country, rows] = row;
  const runways = rows.map(([leLat, leLon, heLat, heLon, lengthFt, widthFt, surface, leId, heId, leDisp, heDisp]) => (
    { leLat, leLon, heLat, heLon, lengthFt, widthFt, surface, leId, heId, leDisplacedFt: leDisp ?? 0, heDisplacedFt: heDisp ?? 0 }));
  let graph;
  try { graph = await groundAt(lat, lon); } catch (error) { console.log(`${ident}: ${error.message}`); continue; }
  const ends = approachEnds({ ident: id, name, lat, lon, elevationFt, country, runways }, 800);
  for (const landing of ends.slice(0, 2)) {
    const alike = ends.filter((e) => e.pair !== landing.pair && Math.abs(e.course - landing.course) < 12);
    let n = 0;
    const sim = createAerodrome({
      landing, departures: [...alike, landing], graph, apron: { side: 1, airline: true }, perHour: rate, random: seeded(7),
      name: () => ({ sign: `T${(n += 1)}`, type: process.env.TYPE ?? '738' }),
    });
    const end = sim.departing;
    const rolls = new Map(); const lifts = new Map(); const down = new Set(); const round = new Set(); const held = new Map();
    let shared = 0; let longest = 0;
    const upon = (c) => [sim.landing, end].some((e) => { const q = place(e, c); return c.alt < 3 && Math.abs(q.right) < e.widthM / 2 && q.along > 0 && q.along < e.lengthM; });
    for (let t = 0; t < hours * 3600; t += 0.5) {
      sim.update(0.5);
      const on = sim.crafts.filter(upon);
      if (on.length > 1 && on.some((c) => c.speed > 20)) shared += 0.5;
      for (const c of sim.crafts) {
        if (c.phase === 'ready' && !rolls.has(c.id)) rolls.set(c.id, place(end, c).along);
        if (c.phase === 'takeoff' && c.alt > 1 && !lifts.has(c.id)) lifts.set(c.id, place(end, c).along);
        if (c.phase === 'landing') down.add(c.id);
        if (c.around) round.add(c.id);
        if (c.phase === 'hold') { if (!held.has(c.id)) held.set(c.id, t); longest = Math.max(longest, t - held.get(c.id)); } else held.delete(c.id);
      }
    }
    const lift = Math.max(-Infinity, ...lifts.values());
    console.log(`${ident} ${String(name).slice(0, 22).padEnd(22)} ${String(end.runway).padEnd(3)} ${String(Math.round(end.lengthM)).padStart(4)} m`
      + `  roll from ${String(Math.round(middle([...rolls.values()]))).padStart(4)} m, off the ground by ${String(Math.round(lift)).padStart(4)} m${lift > end.lengthM ? ' (PAST THE END)' : ''}`
      + `  ${down.size} landed, ${lifts.size} left, ${round.size} sent round, longest hold ${Math.round(longest)} s, runway shared ${shared} s`
      + `  ${sim.backtrack ? 'backtrack' : ''}${sim.most < 44 ? ` most ${sim.most}/h` : ''}${sim.stands.length ? '' : ' NOBODY ON THE GROUND'}`);
  }
}
