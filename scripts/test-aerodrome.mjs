// An hour of somebody else's traffic, in a second, and what went wrong in it.
//
//   npm run test:veld                  a field drawn here, no network
//   node scripts/test-aerodrome.mjs LSGG   the real taxiways, from Overpass
//
// The one promise is that a runway belongs to one aeroplane at a time. The
// rest is what a person at the window would notice: nobody drives through
// anybody, nobody jumps, nobody is stuck, and both directions keep moving.
import { readFileSync } from 'node:fs';
import { createAerodrome, offset, place } from '../src/fly/aerodrome.js';
import { approachEnds } from '../src/fly/approach.js';
import { groundAt, metres } from '../src/fly/ground.js';

let bad = 0;
const check = (what, ok, detail = '') => { if (!ok) bad += 1; console.log(`${ok ? '  ok ' : '  XX '} ${what}${detail ? ` — ${detail}` : ''}`); };
function seeded(n) { let s = n; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

/** A runway, a parallel taxiway, four links and ten stands. */
function drawn() {
  const end = { ident: 'TEST', runway: '09', pair: 0, lat: 50, lon: 5, course: 90, lengthM: 2800, widthM: 45, elevFt: 0 };
  const nodes = new Map(); const adj = new Map(); const onRunway = new Set();
  const put = (id, a, r) => { nodes.set(id, offset(end, a, r)); adj.set(id, []); return id; };
  const join = (a, b) => { const cost = metres(nodes.get(a), nodes.get(b)); adj.get(a).push({ to: b, cost }); adj.get(b).push({ to: a, cost }); };
  const xs = [0, 700, 1400, 2100, 2780];
  xs.forEach((x, i) => { onRunway.add(put(`r${i}`, x, 0)); put(`h${i}`, x, 90); put(`t${i}`, x, 180); join(`r${i}`, `h${i}`); join(`h${i}`, `t${i}`); });
  for (let i = 1; i < 5; i += 1) { join(`r${i - 1}`, `r${i}`); join(`t${i - 1}`, `t${i}`); }
  put('a0', 1400, 300); join('t2', 'a0');
  const stands = [];
  for (let i = 0; i < 10; i += 1) {
    put(`a${i + 1}`, 1400 + (i + 1) * 60, 300); join(`a${i}`, `a${i + 1}`);
    put(`s${i}`, 1400 + (i + 1) * 60, 370); join(`a${i + 1}`, `s${i}`);
    stands.push({ id: `s${i}`, ...nodes.get(`s${i}`), ref: `A${i + 1}` });
  }
  return { landing: end, graph: { nodes, adj, onRunway, stands, holds: [{ id: 'h0', ...nodes.get('h0'), runways: ['09'] }], taxiways: 1 } };
}
async function real(ident) {
  const raw = JSON.parse(readFileSync('public/airports/index.json', 'utf8'));
  const [id, name, lat, lon, elevationFt, country, rows] = raw.airports.find(([code]) => code === ident);
  const runways = rows.map(([leLat, leLon, heLat, heLon, lengthFt, widthFt, surface, leId, heId, leDisp, heDisp]) => (
    { leLat, leLon, heLat, heLon, lengthFt, widthFt, surface, leId, heId, leDisplacedFt: leDisp ?? 0, heDisplacedFt: heDisp ?? 0 }));
  const field = { ident: id, name, lat, lon, elevationFt, country, runways };
  const graph = await groundAt(field.lat, field.lon);
  const ends = approachEnds(field, 1500);
  const alike = ends.filter((e) => e.pair !== ends[0].pair && Math.abs(e.course - ends[0].course) < 12);
  return { landing: ends[0], departures: [...alike, ends[0], ...ends.slice(1)], graph };
}

const want = process.argv[2];
const { landing, departures, graph } = want ? await real(want) : drawn();
const said = {};
let n = 0;
const field = createAerodrome({
  landing, departures, graph, perHour: 36, random: seeded(7), name: () => ({ sign: `T${(n += 1)}` }),
  say: (kind, craft) => { said[kind] = (said[kind] ?? 0) + 1; if (process.env.LOG) console.log(kind, craft.sign, craft.stand?.ref ?? ''); },
});
check('er staan toestellen op het platform', field.crafts.length > 2, `${field.crafts.length} op ${field.stands.length} plaatsen`);

let two = 0; let touch = 0; let jump = 0; let worst = 0; let stuck = 0;
const last = new Map();
for (let t = 0; t < 7200; t += 0.5) {
  field.update(0.5);
  const down = field.crafts.filter((c) => c.alt < 3 && Math.abs(place(landing, c).right) < 20
    && place(landing, c).along > -20 && place(landing, c).along < landing.lengthM && c.phase !== 'climb' && !c.phase.startsWith('taxi'));
  if (down.length > 1) two += 1;
  for (const c of field.crafts) {
    const was = last.get(c.id);
    if (was) { const d = metres(was, c); if (d > 80) { jump += 1; worst = Math.max(worst, d); } }
    last.set(c.id, { lat: c.lat, lon: c.lon });
    if ((c.stuck ?? 0) > 240) stuck += 1;
    if (!Number.isFinite(c.lat + c.lon + c.alt + c.heading)) { check('elk toestel heeft een plaats', false, `${c.phase}`); process.exit(1); }
  }
  const moving = field.crafts.filter((c) => c.phase.startsWith('taxi') && c.speed > 1);
  for (let i = 0; i < moving.length; i += 1) for (let k = i + 1; k < moving.length; k += 1) if (metres(moving[i], moving[k]) < 18) touch += 1;
}
console.log('  ', JSON.stringify(said));
check('nooit twee op de baan', two === 0, `${two / 2} s`);
check('niemand rijdt door een ander heen', touch < 40, `${touch / 2} s`);
check('niemand verspringt', jump === 0, `${jump} keer, tot ${Math.round(worst)} m`);
check('niemand staat eeuwig vast', stuck === 0, `${stuck / 2} s`);
check('er wordt geland', (said.clearedLand ?? 0) > 15, `${said.clearedLand} in twee uur`);
check('en vertrokken', (said.clearedTakeoff ?? 0) > 10, `${said.clearedTakeoff} in twee uur`);

// You, parked on the runway: whoever is coming goes around.
const before = said.goAround ?? 0;
const me = { ...offset(landing, 500), aglM: 0, onGround: true, heading: landing.course };
for (let t = 0; t < 900; t += 0.5) field.update(0.5, me);
check('sta jij op de baan, dan maakt een lander een doorstart', (said.goAround ?? 0) > before, `${(said.goAround ?? 0) - before} keer`);
console.log(bad ? `${bad} fout` : 'Alles goed.');
process.exit(bad ? 1 : 0);
