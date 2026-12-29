// Who is on a runway in front of somebody landing on it or taking off from it,
// at real airports with their real taxiways.
//
//   node scripts/measure-crossings.mjs EHAM EGLL KATL        an hour on every runway end
//   SEED=3 HOURS=2 RATE=40 node scripts/measure-crossings.mjs LSGG
//   RUNWAY=27R V=1 node scripts/measure-crossings.mjs EGLL   one end, every case
//   OFFLINE=1 node scripts/measure-crossings.mjs ...         only what is on the shelf
//
// For every end of every runway as the one landed on, with the parallel ones
// to leave from: how many landed and left, how many were sent round, how long
// anybody stood short of a runway, and how often somebody taxiing was on a
// runway ahead of an aeroplane landing or taking off faster than 20 m/s.
//
// A field is asked of Overpass once and kept in data/crossings/ (not in git)
// for good. The shelf of ground.js holds two megabytes, which is three hubs:
// a second run would ask for the others again, and an answer that came from
// another mirror, or from the vector tiles while Overpass was busy, is another
// airport. Before and after have to be the same one. A field that got the
// stand-in is not kept, and says so.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const dir = 'data/crossings';
const list = `${dir}/keys.json`;
const keys = existsSync(list) ? JSON.parse(readFileSync(list, 'utf8')) : [];
const fileOf = (key) => `${dir}/${key.replace(/[^-0-9.,]/g, '_')}.json`;
const STORE = 'fly.ground:';
globalThis.localStorage = {
  getItem: (k) => (k === 'fly.ground.index' ? JSON.stringify(keys.map((key) => ({ k: key, at: Date.now(), n: 1 })))
    : k.startsWith(STORE) && keys.includes(k.slice(STORE.length)) ? readFileSync(fileOf(k.slice(STORE.length)), 'utf8') : null),
  setItem: (k, v) => {
    if (!k.startsWith(STORE)) return;
    const key = k.slice(STORE.length);
    mkdirSync(dir, { recursive: true });
    writeFileSync(fileOf(key), v);
    if (!keys.includes(key)) { keys.push(key); writeFileSync(list, JSON.stringify(keys)); }
  },
  removeItem: () => {},
};
const bare = globalThis.fetch;
globalThis.fetch = process.env.OFFLINE
  ? async () => { throw new Error('offline'); }
  : (url, init = {}) => bare(url, { ...init, headers: { 'User-Agent': 'opengeo-sim/1.0', ...(init.headers ?? {}) } });
const { createAerodrome, place } = await import('../src/fly/aerodrome.js');
const { approachEnds } = await import('../src/fly/approach.js');
const { groundAt } = await import('../src/fly/ground.js');

const index = JSON.parse(readFileSync('public/airports/index.json', 'utf8'));
const rate = Number(process.env.RATE ?? 40);
const hours = Number(process.env.HOURS ?? 1);
const seed = Number(process.env.SEED ?? 7);
function seeded(n) { let s = n; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

const total = { ends: 0, landed: 0, left: 0, round: 0, cases: 0, seconds: 0, short: 0 };
for (const ident of process.argv.slice(2)) {
  const row = index.airports.find(([code]) => code === ident);
  if (!row) { console.log(`${ident}: not in the index`); continue; }
  const [id, name, lat, lon, elevationFt, country, rows] = row;
  const runways = rows.map(([leLat, leLon, heLat, heLon, lengthFt, widthFt, surface, leId, heId, leDisp, heDisp]) => (
    { leLat, leLon, heLat, heLon, lengthFt, widthFt, surface, leId, heId, leDisplacedFt: leDisp ?? 0, heDisplacedFt: heDisp ?? 0 }));
  let graph;
  try { graph = await groundAt(lat, lon); } catch (error) { console.log(`${ident}: ${error.message}`); continue; }
  if (graph?.standIn) console.log(`${ident}: Overpass did not answer, this is the stand-in from the tiles and it is not kept`);
  const ends = approachEnds({ ident: id, name, lat, lon, elevationFt, country, runways }, 800);
  for (const landing of ends.filter((e) => !process.env.RUNWAY || e.runway === process.env.RUNWAY)) {
    const alike = ends.filter((e) => e.pair !== landing.pair && Math.abs(e.course - landing.course) < 12);
    let n = 0;
    const sim = createAerodrome({
      landing, departures: [...alike, landing], graph, apron: { side: 1, airline: true }, perHour: rate, random: seeded(seed), ends,
      name: () => ({ sign: `T${(n += 1)}`, type: process.env.TYPE ?? '738' }),
    });
    const inUse = [...new Set([sim.landing, sim.departing])];
    const upon = (end, c) => { const q = place(end, c); return c.alt < 3 && Math.abs(q.right) < end.widthM / 2 + 5 && q.along > -30 && q.along < end.lengthM + 30; };
    const cases = new Map(); const down = new Set(); const left = new Set(); const round = new Set();
    let seconds = 0; let short = 0;
    for (let t = 0; t < hours * 3600; t += 0.5) {
      sim.update(0.5);
      for (const c of sim.crafts) {
        if (c.phase === 'landing') down.add(c.id);
        if (c.phase === 'takeoff') left.add(c.id);
        if (c.around) round.add(c.id);
        if (c.short) short += 0.5;
      }
      for (const end of inUse) {
        const on = sim.crafts.filter((c) => upon(end, c));
        for (const fast of on) {
          if (fast.speed <= 20 || !['landing', 'takeoff'].includes(fast.phase)) continue;
          for (const other of on) {
            // Ahead of it: whoever lines up behind a departure is where it should be.
            const gap = place(end, other).along - place(end, fast).along;
            if (other === fast || gap < -30) continue;
            const key = `${fast.id}:${other.id}`;
            if (!cases.has(key)) cases.set(key, { t, runway: end.runway, fast: fast.phase, other: other.phase, gap, speed: fast.speed, seconds: 0 });
            const one = cases.get(key);
            one.seconds += 0.5; one.gap = Math.min(one.gap, gap); seconds += 0.5;
          }
        }
      }
    }
    const kinds = {};
    for (const one of cases.values()) {
      kinds[`${one.other} before a ${one.fast}`] = (kinds[`${one.other} before a ${one.fast}`] ?? 0) + 1;
      if (process.env.V) console.log(`    ${Math.round(one.t)} s  runway ${one.runway}: ${one.other} ${Math.round(one.gap)} m ahead of a ${one.fast} at ${Math.round(one.speed)} m/s, for ${one.seconds} s`);
    }
    console.log(`${ident} lands ${String(sim.landing.runway).padEnd(3)} leaves ${String(sim.departing.runway).padEnd(3)}`
      + `  ${String(down.size).padStart(2)} landed, ${String(left.size).padStart(2)} left, ${round.size} sent round, ${String(Math.round(short)).padStart(4)} s held short`
      + `  in front of somebody: ${cases.size} times, ${seconds} s${cases.size ? ` ${JSON.stringify(kinds)}` : ''}`);
    total.ends += 1; total.landed += down.size; total.left += left.size; total.round += round.size;
    total.cases += cases.size; total.seconds += seconds; total.short += short;
  }
}
console.log(`\n${total.ends} runway ends, ${hours} h each at ${rate} movements an hour: ${total.landed} landed, ${total.left} left, ${total.round} sent round, `
  + `${Math.round(total.short)} s held short; somebody taxiing in front of a landing or a take-off ${total.cases} times (${total.seconds} s), `
  + `one in ${total.cases ? Math.round((total.landed + total.left) / total.cases) : '∞'}`);
