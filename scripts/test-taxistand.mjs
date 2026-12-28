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
const { createAerodrome, lengthOf, offset, spanOf, standing } = await import('../src/fly/aerodrome.js');
const { approachEnds } = await import('../src/fly/approach.js');
const { chooseStand, dijkstra, graft, groundAt, metres, taxiStand } = await import('../src/fly/ground.js');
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

// Where a parked aeroplane stands, against what OpenStreetMap draws: a stand
// line whose far end is where the nose wheel stops, against a terminal, and
// the gate in that terminal. The aeroplane's middle used to go on the stop,
// with its nose half a fuselage further in, through the wall; or on the
// gate, inside the building.
{
  const at = { lat: -0.5, lon: -30.5, course: 0 };
  const p = (id, north, east) => ({ type: 'node', id, ...offset(at, north, east) });
  const osm = (withStands) => ({
    elements: [
      // A taxilane running east, and a stand line north off it: from 15 m to
      // 60 m, the stop at 60 m, the gate in the terminal behind it at 70 m.
      p(1, 0, -200), p(2, 0, 0), p(3, 0, 200), p(4, 15, 0), p(5, 60, 0),
      // and a runway 400 m south of it, joined at both ends of the taxilane.
      p(20, -400, -1500), p(21, -400, -200), p(22, -400, 200), p(23, -400, 1300),
      { ...p(24, -300, -200), tags: { aeroway: 'holding_position', ref: '09' } }, p(25, -300, 200),
      { type: 'way', id: 12, nodes: [20, 21, 22, 23], tags: { aeroway: 'runway', ref: '09/27' } },
      { type: 'way', id: 13, nodes: [21, 24, 1], tags: { aeroway: 'taxiway' } },
      { type: 'way', id: 14, nodes: [22, 25, 3], tags: { aeroway: 'taxiway' } },
      { ...p(6, 70, 0), tags: { aeroway: 'gate', ref: 'G7' } },
      // A gate 180 m along the pier, where nobody mapped a stand.
      ...(withStands ? [{ ...p(8, 70, 180), tags: { aeroway: 'gate', ref: 'G9' } }] : [{ ...p(7, 70, 60), tags: { aeroway: 'gate', ref: 'G8' } }]),
      { type: 'way', id: 10, nodes: [1, 2, 3], tags: { aeroway: 'taxilane' } },
      ...(withStands ? [{ type: 'way', id: 11, nodes: [4, 5], tags: { aeroway: 'parking_position', ref: 'A1' } }] : []),
    ],
  });
  const bare = globalThis.fetch;
  for (const withStands of [true, false]) {
    const text = JSON.stringify(osm(withStands));
    globalThis.fetch = async () => new Response(text, { headers: { 'content-type': 'application/json' } });
    const graph = await groundAt(at.lat + (withStands ? 0 : 0.5), at.lon);
    globalThis.fetch = bare;
    if (!withStands) {
      check('een veld met alleen gates houdt ze als plaatsen', graph.stands.length === 2 && graph.stands.every((s) => s.gate));
      continue;
    }
    const stop = offset(at, 60);
    check('een gate is geen plaats waar er parkeerplaatsen zijn', graph.stands.filter((s) => !s.gate).length === 1 && graph.gates.length === 1 && graph.gates[0].ref === 'G7', `${graph.stands.length} plaatsen, ${graph.gates.length} gates`);
    check('maar een gate zonder parkeerplaats in de buurt blijft er een', graph.stands.some((s) => s.ref === 'G9') && chooseStand(graph, { ref: 'G9' })?.stand.ref === 'G9');
    check('?gate= met de naam van de gate geeft de plaats ervoor', chooseStand(graph, { ref: 'G7' })?.stand.ref === 'A1');
    check('?gate= met de naam van de plaats zelf', chooseStand(graph, { ref: 'A1' })?.stand.ref === 'A1');
    for (const type of ['320', 'E90', 'AT7', 'SF3', 'CNA']) {
      const [c] = standing(graph.stands.filter((s) => !s.gate), { want: 1, name: () => ({ sign: 'X', type }) });
      const L = lengthOf(type);
      const back = metres(c, stop);
      const nose = offset({ ...c, course: c.heading }, L / 2);
      const past = (nose.lat - stop.lat) * 111320;
      check(`${type}: midden achter het neuswielpunt, neus net voorbij`, past > 0.05 * L && past < 0.2 * L && c.lat < stop.lat && back > 0.3 * L,
        `midden ${back.toFixed(1)} m terug, neus ${past.toFixed(1)} m voorbij het punt (romp ${L.toFixed(0)} m)`);
    }
    const sim = createAerodrome({
      landing: { ...offset(at, -400, -1500), ident: 'TEST', runway: '09', pair: 0, course: 90, lengthM: 2800, widthM: 45, elevFt: 0 },
      graph, perHour: 0, parked: 1, random: seeded(1), name: () => ({ sign: 'X', type: '320' }),
    });
    const spot = sim?.stands?.find((s) => s.ref === 'A1')?.spot;
    check('ook wie rijdt staat met zijn midden achter het punt', spot && metres(spot, stop) > 10 && spot.lat < stop.lat, spot ? `${metres(spot, stop).toFixed(1)} m` : 'geen plaats');
    const parkedOne = sim?.crafts.find((c) => c.phase === 'parked' && c.stand.ref === 'A1');
    if (parkedOne) { sim.update(0.5); check('en wie er al staat ook', metres(parkedOne, spot) < 0.5); }
  }
}

// Two stands whose aeroplanes stand tail to tail: the stops are 60 m apart,
// but set back from them two A320s would stand 29 m apart, through each other.
{
  const at = { lat: -1.5, lon: -30.5, course: 0 };
  const pair = (gap) => [
    { ...offset(at, 0), ref: 'N', heading: 0, pitch: 43, nose: true },
    { ...offset(at, gap), ref: 'S', heading: 180, pitch: 43, nose: true },
  ];
  const put = (gap) => standing(pair(gap), { want: 2, random: seeded(3), name: () => ({ sign: 'X', type: '320' }) });
  const far = put(90);
  check('staart tegen staart: geen twee toestellen door elkaar', put(60).length === 1 && far.length === 2 && metres(far[0], far[1]) > lengthOf('320'),
    `60 m: ${put(60).length}, 90 m: ${far.length}`);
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
