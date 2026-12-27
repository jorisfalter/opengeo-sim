// The stand the tower sends you to after a landing: free, your size, near.
//
//   node scripts/test-taxistand.mjs          a field drawn here, no network
//   node scripts/test-taxistand.mjs EHAM     a real one, from Overpass (kept in data/ground/)
//
// The way in used to end on the stand cheapest to reach, whoever was on it.
// With a real field named this prints how often that was somebody's stand,
// and how often it is now.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

if (!globalThis.localStorage) {
  const file = 'data/ground/store.json';
  const kept = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  const save = () => { mkdirSync('data/ground', { recursive: true }); writeFileSync(file, JSON.stringify(kept)); };
  globalThis.localStorage = {
    getItem: (k) => kept[k] ?? null,
    setItem: (k, v) => { kept[k] = String(v); save(); },
    removeItem: (k) => { delete kept[k]; save(); },
  };
}
const bare = globalThis.fetch;
globalThis.fetch = (url, init = {}) => bare(url, { ...init, headers: { 'User-Agent': 'opengeo-sim/1.0', ...(init.headers ?? {}) } });
const { createAerodrome, offset, spanOf, standing } = await import('../src/fly/aerodrome.js');
const { approachEnds } = await import('../src/fly/approach.js');
const { dijkstra, graft, groundAt, metres, taxiStand } = await import('../src/fly/ground.js');
const { FLEET } = await import('../src/fly/fleet.js');
const { fieldTraffic, hash, onStands, pickRoute } = await import('../src/fly/movements.js');

let bad = 0;
const check = (what, ok, detail = '') => { if (!ok) bad += 1; console.log(`${ok ? '  ok ' : '  XX '} ${what}${detail ? ` — ${detail}` : ''}`); };
function seeded(n) { let s = n; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
const wingClear = (stand, occupied, span) => occupied.every((o) => metres(o, stand) >= (o.span + span) / 2);

/**
 * A runway, a parallel taxiway, and two aprons off it: a pier of ten stands
 * 45 m apart, and 700 m further back a row of six for light aircraft, 22 m
 * apart. `far` moves the small apron that much further still.
 */
function drawn({ far = 0 } = {}) {
  const end = { ident: 'TEST', runway: '09', pair: 0, lat: 50, lon: 5, course: 90, lengthM: 2800, widthM: 45, elevFt: 0 };
  const nodes = new Map(); const adj = new Map(); const onRunway = new Set();
  const put = (id, a, r) => { nodes.set(id, offset(end, a, r)); adj.set(id, []); return id; };
  const join = (a, b) => { const cost = metres(nodes.get(a), nodes.get(b)); adj.get(a).push({ to: b, cost }); adj.get(b).push({ to: a, cost }); };
  const xs = [0, 700, 1400, 2100, 2780];
  xs.forEach((x, i) => { onRunway.add(put(`r${i}`, x, 0)); put(`h${i}`, x, 90); put(`t${i}`, x, 180); join(`r${i}`, `h${i}`); join(`h${i}`, `t${i}`); });
  for (let i = 1; i < 5; i += 1) { join(`r${i - 1}`, `r${i}`); join(`t${i - 1}`, `t${i}`); }
  const stands = [];
  const row = (name, from, count, pitch, at, depth) => {
    put(`${name}0`, at, 300); join(from, `${name}0`);
    for (let i = 0; i < count; i += 1) {
      put(`${name}${i + 1}`, at - (i + 1) * pitch, 300); join(`${name}${i}`, `${name}${i + 1}`);
      put(`${name}s${i}`, at - (i + 1) * pitch, 300 + depth); join(`${name}${i + 1}`, `${name}s${i}`);
      stands.push({ id: `${name}s${i}`, ...nodes.get(`${name}s${i}`), ref: `${name.toUpperCase()}${i + 1}`, heading: 180, pitch });
    }
  };
  row('a', 't3', 10, 45, 2100, 70);
  put('link', 1400 - far, 180); join('t2', 'link');
  row('g', 'link', 6, 22, 1400 - far, 40);
  return { landing: end, graph: { nodes, adj, onRunway, stands, holds: [{ id: 'h0', ...nodes.get('h0'), runways: ['09'] }], taxiways: 1 } };
}

/** dijkstra from an aeroplane stopped on the runway this far down it, as taxi.js starts one. */
function costFrom(graph, landing, alongM) {
  const here = offset(landing, alongM);
  const start = graft(graph, here);
  const id = 'start';
  graph.nodes.set(id, start.point);
  const h = (landing.course * Math.PI) / 180;
  graph.adj.set(id, [start.from, start.to].map((to) => {
    const t = graph.nodes.get(to);
    const forward = (t.lat - start.point.lat) * Math.cos(h) + (t.lon - start.point.lon) * Math.cos((here.lat * Math.PI) / 180) * Math.sin(h) > 0;
    return { to, cost: metres(start.point, t) + (forward ? 0 : 1200) };
  }));
  const { cost } = dijkstra(graph, id);
  graph.adj.delete(id); graph.nodes.delete(id);
  return cost;
}

const A320 = { pitch: FLEET.a320.standPitchM, span: FLEET.a320.spanM };
const PC24 = { pitch: FLEET.pc24.standPitchM, span: FLEET.pc24.spanM };
const A380 = { pitch: FLEET.a380.standPitchM, span: FLEET.a380.spanM };

{
  check('elk toestel in de vloot kent zijn spanwijdte', Object.values(FLEET).every((t) => t.spanM > 10 && t.standPitchM > 10),
    Object.entries(FLEET).map(([k, t]) => `${k} ${t.spanM}`).join(', '));
  const { landing, graph } = drawn();
  const cost = costFrom(graph, landing, 1900);
  const by = (ref) => graph.stands.find((s) => s.ref === ref);
  const at = (ref, span = 35.2) => ({ lat: by(ref).lat, lon: by(ref).lon, span });

  const old = taxiStand(graph, cost);
  check('zonder iets te weten: de dichtstbijzijnde plaats, zoals vroeger', old.target.ref === 'A1' && !old.full, old.target.ref);
  const empty = taxiStand(graph, cost, { ...A320, occupied: [] });
  check('een leeg platform: de A320 op de dichtstbijzijnde van de pier', empty.target.ref === 'A1', empty.target.ref);
  const one = taxiStand(graph, cost, { ...A320, occupied: [at('A1')] });
  check('staat daar iemand, dan de volgende vrije', one.target.ref === 'A2' && !one.full, one.target.ref);
  const wide = taxiStand(graph, cost, { ...A320, occupied: [at('A1'), at('A3', 64)] });
  check('niet naast een widebody waar de vleugels elkaar raken', wide.target.ref === 'A5', wide.target.ref);
  const small = taxiStand(graph, cost, { ...PC24, occupied: [] });
  check('de PC-24 rijdt naar het kleine platform, niet naar de pier', small.target.ref.startsWith('G'), `${small.target.ref}, ${Math.round(small.total)} m`);
  const big = taxiStand(graph, cost, { ...A380, occupied: [] });
  check('de A380 krijgt de breedste plaats die er is, niet het kleine platform', big.target.ref.startsWith('A'), big.target.ref);
  const pier = graph.stands.filter((s) => s.ref.startsWith('A')).map((s) => at(s.ref));
  const pushed = taxiStand(graph, cost, { ...A320, occupied: pier });
  check('de pier vol: dan maar het kleine platform, vrij is vrij', pushed.target.ref.startsWith('G') && !pushed.full, pushed.target.ref);
  const all = taxiStand(graph, cost, { ...A320, occupied: graph.stands.map((s) => at(s.ref)) });
  check('alles bezet: de dichtstbijzijnde, en dat wordt gezegd', all.target.ref === 'A1' && all.full === true, all.target.ref);
  check('geen plaatsen: niets', taxiStand({ ...graph, stands: [] }, cost, A320) === null);
  const lone = { ...graph, stands: graph.stands.map((s) => ({ ...s, pitch: null })) };
  check('een veld zonder gemeten plaatsen: nog steeds de dichtstbijzijnde vrije',
    taxiStand(lone, cost, { ...A320, occupied: [at('A1')] }).target.ref === 'A2');

  // The small apron six kilometres further: nobody taxis that far for a snug stand.
  const away = drawn({ far: 6000 });
  const gone = taxiStand(away.graph, costFrom(away.graph, away.landing, 1900), { ...PC24, occupied: [] });
  check('ligt het kleine platform zes kilometer verder, dan toch de pier', gone.target.ref.startsWith('A'), gone.target.ref);
}

// With the field's own traffic on the apron, and the stand kept afterwards.
{
  let ended = 0; let oldEnded = 0; let runs = 0; let given = 0; let arrivals = 0;
  for (let seed = 1; seed <= 20; seed += 1) {
    const { landing, graph } = drawn();
    const random = seeded(seed);
    let n = 0;
    const name = () => { n += 1; return { sign: `T${n}`, airline: 'x', type: n % 5 === 0 ? '77W' : '320' }; };
    const sim = createAerodrome({ landing, graph, perHour: 30, parked: 6, random, name });
    const still = standing(graph.stands, { want: 6, name, random, clear: sim.stands.map((s) => s.at) });
    const occupied = () => [
      ...sim.crafts.filter((c) => c.stand).map((c) => ({ lat: c.stand.at.lat, lon: c.stand.at.lon, span: spanOf(c.type) })),
      ...still.map((c) => ({ lat: c.lat, lon: c.lon, span: c.span })),
    ];
    const cost = costFrom(graph, landing, 1900);
    const before = occupied();
    const was = taxiStand(graph, cost);
    const now = taxiStand(graph, cost, { ...A320, occupied: before });
    runs += 1;
    if (!wingClear(was.target, before, A320.span)) oldEnded += 1;
    if (!now.full && !wingClear(now.target, before, A320.span)) ended += 1;
    // Two hours of everybody else, with that stand yours and you on it.
    sim.reserve(now.target, A320.span);
    const me = { lat: now.target.lat, lon: now.target.lon, aglM: 0, onGround: true, heading: 0, speed: 0 };
    for (let t = 0; t < 7200; t += 0.5) {
      sim.update(0.5, me);
      for (const c of sim.crafts) {
        if (!c.stand || c.counted) continue;
        if (c.phase === 'taxiIn') { c.counted = true; arrivals += 1; if (metres(c.stand.at, now.target) < (spanOf(c.type) + A320.span) / 2) given += 1; }
      }
    }
  }
  check('de oude keuze eindigde op of tegen een bezette plaats', oldEnded > 0, `${oldEnded} van ${runs} landingen`);
  check('de nieuwe nooit', ended === 0, `${ended} van ${runs}`);
  check('en in twee uur krijgt geen aankomer jouw plaats of die ernaast', given === 0 && arrivals > 100, `${given} van ${arrivals} aankomers`);
}

// A real field, when one is named: the count before and after.
for (const ident of process.argv.slice(2)) {
  const raw = JSON.parse(readFileSync('public/airports/index.json', 'utf8'));
  const table = JSON.parse(readFileSync('public/airports/routes.json', 'utf8'));
  const [id, , lat, lon, elevationFt, country, rows] = raw.airports.find(([code]) => code === ident);
  const runways = rows.map(([leLat, leLon, heLat, heLon, lengthFt, widthFt, surface, leId, heId, leDisp, heDisp]) => (
    { leLat, leLon, heLat, heLon, lengthFt, widthFt, surface, leId, heId, leDisplacedFt: leDisp ?? 0, heDisplacedFt: heDisp ?? 0 }));
  const field = { ident: id, lat, lon, elevationFt, country, runways };
  const graph = await groundAt(lat, lon);
  const ends = approachEnds(field, 1400);
  const busy = fieldTraffic(table, field);
  for (const hour of [12, 3]) {
    const there = Math.round(onStands(busy, hour));
    const count = { runs: 0, old: 0 };
    const types = { pc24: PC24, a320: A320, a380: A380 };
    const now = Object.fromEntries(Object.keys(types).map((k) => [k, { hit: 0, full: 0, further: 0, pitch: [] }]));
    for (let seed = 1; seed <= 20; seed += 1) {
      const random = seeded(seed);
      const landing = ends[Math.floor(random() * ends.length)];
      let k = seed * 1000;
      const name = () => {
        k += 1;
        const picked = busy.routes.length ? pickRoute(busy, hash('pick', ident, k)) : null;
        return picked ? { sign: `X${k}`, airline: 'x', type: String(table.equipment[picked.route[3]] ?? '') } : { sign: `G${k}`, airline: 'ga', type: 'CNA' };
      };
      const alike = ends.filter((e) => e.pair !== landing.pair && Math.abs(e.course - landing.course) < 12);
      const sim = createAerodrome({ landing, departures: [...alike, landing], graph, perHour: 30, parked: Math.min(22, there), random, name });
      const still = sim.stands.length ? standing(graph.stands, { want: Math.min(160, there - sim.crafts.length), name, random, clear: sim.stands.map((s) => s.at) }) : [];
      const occupied = [
        ...sim.crafts.filter((c) => c.stand).map((c) => ({ lat: c.stand.at.lat, lon: c.stand.at.lon, span: spanOf(c.type) })),
        ...still.map((c) => ({ lat: c.lat, lon: c.lon, span: c.span })),
      ];
      if (!graft(graph, offset(landing, Math.min(landing.lengthM - 300, 1900)))) continue;
      const cost = costFrom(graph, landing, Math.min(landing.lengthM - 300, 1900));
      const was = taxiStand(graph, cost);
      if (!was) continue;
      count.runs += 1;
      if (!wingClear(was.target, occupied, A320.span)) count.old += 1;
      for (const [key, type] of Object.entries(types)) {
        const got = taxiStand(graph, cost, { ...type, occupied });
        if (got.full) now[key].full += 1;
        else if (!wingClear(got.target, occupied, type.span)) now[key].hit += 1;
        now[key].further += got.total - was.total;
        now[key].pitch.push(got.target.pitch);
      }
    }
    const median = (list) => { const known = list.filter((p) => p != null).sort((a, b) => a - b); return known.length ? Math.round(known[Math.floor(known.length / 2)]) : '?'; };
    console.log(`${ident} ${String(hour).padStart(2, '0')}:00  ${graph.stands.length} plaatsen, ${there} toestellen: de oude weg naar binnen eindigde ${count.old} van ${count.runs} keer op of tegen een bezette plaats`);
    for (const [key, r] of Object.entries(now)) {
      console.log(`   ${key}: nu ${r.hit} keer${r.full ? `, ${r.full} keer alles vol` : ''}; ${Math.round(r.further / Math.max(1, count.runs))} m verder rijden, plaats van ${median(r.pitch)} m (vraagt ${types[key].pitch})`);
      check(`${ident} ${key}: nooit op of tegen een bezette plaats`, r.hit === 0);
    }
  }
}

console.log(bad ? `${bad} mis.` : 'Alles goed.');
process.exit(bad ? 1 : 0);
