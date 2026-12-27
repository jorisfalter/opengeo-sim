// An hour of somebody else's traffic, in a second, and what went wrong in it.
//
//   npm run test:veld                  a field drawn here, no network
//   node scripts/test-aerodrome.mjs LSGG   the real taxiways, from Overpass
//   SEED=3 node scripts/test-aerodrome.mjs EHEH   another two hours of it
//
// A real field is fetched once and kept in data/ground/ (not in git).
//
// The one promise is that a runway belongs to one aeroplane at a time. The
// rest is what a person at the window would notice: nobody drives through
// anybody, nobody jumps, nobody is stuck, and both directions keep moving.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

// ground.js keeps what Overpass said in localStorage. Node has none, so give it
// one on disk: a real field is asked for once, not on every run.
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
// And say who is asking, as the build scripts do; a bare Node fetch gets 406.
const bare = globalThis.fetch;
globalThis.fetch = (url, init = {}) => bare(url, { ...init, headers: { 'User-Agent': 'opengeo-sim/1.0', ...(init.headers ?? {}) } });
const { approachRoute, createAerodrome, inbound, offset, place, spanOf, standing, stretched } = await import('../src/fly/aerodrome.js');
const { approachEnds } = await import('../src/fly/approach.js');
const { groundAt, metres } = await import('../src/fly/ground.js');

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

// The ways in, from every degree of the compass, before anything flies them.
{
  const end = { lat: 50, lon: 5, course: 90, lengthM: 2800 };
  let worst = 0; let off = 0; const kinds = new Set();
  for (const small of [false, true]) {
    for (let from = 0; from < 360; from += 1) {
      const way = approachRoute(end, from, small);
      kinds.add(way.kind);
      for (let i = 1; i < way.pts.length; i += 1) {
        const v = inbound(way.length - way.at[i], small ? 0.62 : 1);
        worst = Math.max(worst, Math.atan((v * v * Math.abs(way.pts[i].k)) / 9.81) / (Math.PI / 180));
        // The last two kilometres are the runway's centreline.
        if (way.length - way.at[i] < 2000 && Math.abs(way.pts[i].x) > 0.5) off += 1;
      }
    }
  }
  check('elke route vraagt hooguit 30° helling', worst <= 30, `${worst.toFixed(1)}°`);
  check('elke route eindigt recht op de as', off === 0, `${off} punten ernaast`);
  check('rechtdoor, via base en via downwind', kinds.size === 3, [...kinds].join(', '));
}

// Sequenced, not held: an arrival whose way in is shorter than the gap it
// has to fit into is sent further out first, as a controller vectors it, and
// the runway lands what it was asked to. Held instead, a straight-in waited
// for a long downwind ahead of it to be nearly down, and an hour of thirty
// arrivals asked landed seventeen.
{
  const end = { lat: 50, lon: 5, course: 90, lengthM: 2800 };
  let off = 0; let moved = 0;
  for (let from = 0; from < 360; from += 10) {
    const way = approachRoute(end, from, false);
    const long = stretched(way, 150);
    // Beyond 25 km out an airliner flies at 105 m/s, so 150 s is 15.75 km.
    off = Math.max(off, Math.abs((long.length - way.length) / inbound(30000) - 150));
    const tail = long.pts.slice(1);
    if (tail.some((p, i) => p.x !== way.pts[i].x || p.y !== way.pts[i].y)) moved += 1;
    const [a, b, c] = long.pts;
    const sine = ((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)) / (Math.hypot(b.x - a.x, b.y - a.y) * Math.hypot(c.x - b.x, c.y - b.y));
    if (Math.abs(sine) > 1e-6) moved += 1;
  }
  check('een verlengde route duurt zoveel langer als gevraagd', off < 0.5, `${off.toFixed(2)} s ernaast`);
  check('en is binnen het begin dezelfde route, recht verlengd', moved === 0, `${moved} anders`);

  const dep = { ...end, ident: 'TEST', runway: '09L', pair: 1, lat: 50.01, widthM: 45, elevFt: 0 };
  const land = { ...end, ident: 'TEST', runway: '09R', pair: 0, widthM: 45, elevFt: 0 };
  let k = 0; let rate = Infinity; let gap = Infinity; let near = 0;
  for (const seed of [1, 2, 3]) {
    const sim = createAerodrome({ landing: land, departures: [dep], perHour: 60, random: seeded(seed), name: () => ({ sign: `S${(k += 1)}`, type: 'A320' }) });
    const down = new Set(); let last = -Infinity;
    for (let t = 0; t < 7200; t += 0.5) {
      sim.update(0.5);
      for (const c of sim.crafts) if (c.phase === 'landing' && !down.has(c.id)) { down.add(c.id); gap = Math.min(gap, t - last); last = t; }
      const up = sim.crafts.filter((c) => c.alt > 30);
      for (let i = 0; i < up.length; i += 1) for (let j = i + 1; j < up.length; j += 1) if (metres(up[i], up[j]) < 2400 && Math.abs(up[i].alt - up[j].alt) < 150) near += 1;
    }
    rate = Math.min(rate, down.size / 2);
  }
  check('dertig landingen per uur gevraagd, ruim vijfentwintig geland', rate >= 25, `${rate} per uur, slechtste van drie`);
  check('en nooit dichter dan 110 s achter elkaar over de drempel', gap >= 109, `${Math.round(gap)} s`);
  check('ook verlengd komt in de lucht niemand dichtbij', near === 0, `${near / 2} s`);
}

// The aeroplanes that only stand there. An apron drawn here: a pier of
// twelve gates 45 m apart, each drawn twice under one name as OpenStreetMap
// often has them; four wide stands 78 m apart; a row of ten 22 m apart for
// light aircraft; and one stand alone in a corner.
function apron() {
  const end = { lat: 50, lon: 5, course: 90 };
  const stands = [];
  const put = (ref, a, r, heading, pitch) => stands.push({ id: `${ref}/${stands.length}`, ...offset(end, a, r), ref, heading, pitch });
  for (let i = 0; i < 12; i += 1) { put(`D${i}`, i * 45, 0, 180, 22); put(`D${i}`, i * 45 + 22, 4, 180, 22); }
  for (let i = 0; i < 4; i += 1) put(`E${i}`, 700 + i * 78, 0, 180, 78);
  for (let i = 0; i < 10; i += 1) put(`K${i}`, i * 22, 400, 0, 22);
  put('R1', 2000, 900, 90, null);
  return stands;
}
function overlaps(list, others = []) {
  let n = 0;
  for (let i = 0; i < list.length; i += 1) {
    for (let k = i + 1; k < list.length; k += 1) if (metres(list[i], list[k]) < (list[i].span + list[k].span) / 2 + 2.9) n += 1;
    for (const o of others) if (metres(list[i], o) < (list[i].span + spanOf('320')) / 2 + 2.9) n += 1;
  }
  return n;
}
{
  const stands = apron();
  const types = ['320', '738', '77W', 'E90', '320', '333', 'CNJ', '319'];
  let k = 0;
  const name = () => ({ sign: `P${(k += 1)}`, airline: 'TST', type: types[k % types.length] });
  const all = standing(stands, { want: 100, name, random: seeded(3) });
  const row = (c) => c.stand.ref[0];
  const wide = all.filter((c) => c.span > 50); const narrow = all.filter((c) => c.span > 30 && c.span < 50);
  check('een vol platform: op elke rij staat iets', ['D', 'E', 'K'].every((r) => all.some((c) => row(c) === r)), `${all.length} toestellen op ${stands.length} getekende plaatsen`);
  check('geen twee met de vleugels door elkaar', overlaps(all) === 0, `${overlaps(all)} paren`);
  check('een widebody staat alleen op een brede plaats', wide.length > 0 && wide.every((c) => row(c) === 'E'), wide.map((c) => c.stand.ref).join(' '));
  check('een narrowbody niet tussen de lichte toestellen', narrow.length >= 10 && narrow.every((c) => row(c) !== 'K'), `${narrow.length} narrowbodies`);
  check('een dubbel getekende plaats krijgt er één', new Set(all.map((c) => c.stand.ref)).size === all.length);
  check('de plaats alleen in een hoek krijgt geen widebody', all.every((c) => c.stand.ref !== 'R1' || c.span < 50));
  check('neus naar binnen', all.every((c) => Math.abs((((c.heading - (row(c) === 'K' ? 180 : row(c) === 'R' ? 270 : 0)) % 360) + 540) % 360 - 180) < 1e-6));
  const few = standing(stands, { want: 5, name, random: seeded(3) });
  check('niet meer dan gevraagd', few.length === 5, `${few.length}`);
  const mid = offset({ lat: 50, lon: 5, course: 90 }, 470, 170);
  const far = (list) => list.reduce((sum, c) => sum + metres(c, mid), 0) / list.length;
  check('de eerste staan bij het midden van het platform', far(few) < far(all), `${Math.round(far(few))} m tegen ${Math.round(far(all))} m`);
  const used = stands.filter((s) => /^D[0369]$/.test(s.ref)).slice(0, 4);
  const beside = standing(stands, { want: 100, name, random: seeded(3), clear: used });
  check('niets binnen bereik van een plaats die het verkeer gebruikt', overlaps(beside, used) === 0 && beside.length < all.length, `${beside.length} toestellen`);
  check('zonder plaatsen of zonder vraag: niets', standing([], { want: 9, name }).length === 0 && standing(stands, { want: 0, name }).length === 0);
}

const want = process.argv[2];
const { landing, departures, graph } = want ? await real(want) : drawn();
const said = {};
let n = 0;
const field = createAerodrome({
  landing, departures, graph, perHour: 36, random: seeded(Number(process.env.SEED ?? 7)), name: () => ({ sign: `T${(n += 1)}`, type: n % 4 ? 'A320' : 'CNJ' }),
  say: (kind, craft) => { said[kind] = (said[kind] ?? 0) + 1; if (process.env.LOG) console.log(kind, craft.sign, craft.stand?.ref ?? ''); },
});
check('er staan toestellen op het platform', field.crafts.length > 2, `${field.crafts.length} op ${field.stands.length} plaatsen`);
if (want) {
  // The real field: the rest of its apron, clear of the stands in use.
  let k = 0;
  const still = standing(graph.stands, { want: 160, random: seeded(5), clear: field.stands.map((s) => s.at),
    name: () => ({ sign: `P${(k += 1)}`, airline: 'TST', type: ['320', '738', '77W', 'E90'][k % 4] }) });
  // A small field's traffic uses every other stand itself, and then nothing fits between them.
  check('de rest van het platform staat er ook', still.length > 0 || graph.stands.length < 100, `${still.length} erbij op ${graph.stands.length} getekende plaatsen`);
  check('en niemand met de vleugels door een ander', overlaps(still, field.stands.map((s) => s.at)) === 0, `${overlaps(still, field.stands.map((s) => s.at))} paren`);
}

let maxWait = 0; let two = 0; let close = 0; let touch = 0; let over = 0; let steep = 0; let climbs = 0; let skew = 0; let swing = 0;
const joins = {}; const turned = new Set(); const low = new Map(); const kinds = new Map(); let jump = 0; let worst = 0; let stuck = 0;
const last = new Map();
for (let t = 0; t < 7200; t += 0.5) {
  field.update(0.5);
  const down = field.crafts.filter((c) => c.alt < 3 && Math.abs(place(landing, c).right) < 20
    && place(landing, c).along > -20 && place(landing, c).along < landing.lengthM && c.phase !== 'climb' && !c.phase.startsWith('taxi'));
  if (down.length > 1) two += 1;
  for (const c of field.crafts) {
    const was = last.get(c.id);
    if (was) { const d = metres(was, c); if (d > 80) { jump += 1; worst = Math.max(worst, d); } }
    last.set(c.id, { lat: c.lat, lon: c.lon, alt: c.alt, heading: c.heading });
    if ((c.stuck ?? 0) > 240 || (c.waiting ?? 0) > 400) stuck += 1; maxWait = Math.max(maxWait, c.waiting ?? 0);
    // The way in: banked like an aeroplane, never climbing, lined up at the end.
    if (c.phase === 'final' && c.route) {
      if (!kinds.has(c.id)) { kinds.set(c.id, c.route.kind); joins[c.route.kind] = (joins[c.route.kind] ?? 0) + 1; }
      if (Math.abs(c.bank) > 30) steep += 1;
      if (was?.alt !== undefined && c.alt > was.alt + 0.01) climbs += 1;
      // As fast as thirty degrees of bank turns it at this speed, and no faster.
      const most = ((9.81 * Math.tan(30 * Math.PI / 180)) / Math.max(30, c.speed)) * (180 / Math.PI) * 0.5 + 0.2;
      if (was?.heading !== undefined && Math.abs(((c.heading - was.heading + 540) % 360) - 180) > most) swing += 1;
      if (c.out < 2000 && c.out > 0 && (Math.abs(((c.heading - landing.course + 540) % 360) - 180) > 1 || Math.abs(place(landing, c).right) > 5)) skew += 1;
    }
    // The way out: up through a thousand feet without hanging about, and
    // round to somewhere else once it is up.
    if (c.phase === 'climb' && !c.around && c.alt < 300) low.set(c.id, (low.get(c.id) ?? 0) + 0.5);
    if (c.phase === 'climb' && !c.around && Math.abs(((c.heading - c.end.course + 540) % 360) - 180) > 20) turned.add(c.id);
    if (!Number.isFinite(c.lat + c.lon + c.alt + c.heading)) { check('elk toestel heeft een plaats', false, `${c.phase}`); process.exit(1); }
  }
  // In the air: two closer than a mile and a half and five hundred feet.
  const flying = field.crafts.filter((c) => c.alt > 30);
  for (let i = 0; i < flying.length; i += 1) for (let k = i + 1; k < flying.length; k += 1) {
    if (metres(flying[i], flying[k]) < 2400 && Math.abs(flying[i].alt - flying[k].alt) < 150) close += 1;
  }
  const moving = field.crafts.filter((c) => c.phase.startsWith('taxi') && c.speed > 1);
  for (let i = 0; i < moving.length; i += 1) for (let k = i + 1; k < moving.length; k += 1) if (metres(moving[i], moving[k]) < 18) touch += 1;
  // And nobody drives over one that is standing still on the taxiway: the
  // third in a queue for the runway used to, once it had waited ninety seconds.
  for (const a of moving) {
    if (field.crafts.some((b) => b !== a && b.speed <= 1 && ['taxiIn', 'taxiOut', 'push', 'hold'].includes(b.phase) && metres(a, b) < 18)) over += 1;
  }
}
console.log('  ', JSON.stringify(said));
check('nooit twee op de baan', two === 0, `${two / 2} s`);
check('niemand rijdt door een ander heen', touch < 20, `${touch / 2} s`);
check('niemand rijdt over een stilstaande heen', over < 40, `${over / 2} s`);
check('in de lucht komt niemand dichtbij', close < 60, `${close / 2} s binnen 2,4 km en 150 m`);
console.log('   langste wachttijd', Math.round(maxWait), 's');
console.log('   aanvliegen:', JSON.stringify(joins), `— ${turned.size} vertrekkers draaiden weg van de baan`);
check('de aanvliegroutes komen van alle kanten', Object.keys(joins).length === 3, JSON.stringify(joins));
check('een lander helt niet verder dan 30°', steep === 0, `${steep / 2} s`);
check('een lander klimt nooit', climbs === 0, `${climbs / 2} s`);
check('een lander draait niet sneller dan 30° helling toelaat', swing === 0, `${swing / 2} s`);
check('de laatste 2 km op de as van de baan', skew === 0, `${skew / 2} s`);
check('een vertrekker blijft niet laag hangen', Math.max(0, ...low.values()) < 30, `tot ${Math.max(0, ...low.values())} s onder 1000 ft`);
check('vertrekkers draaien naar hun bestemming', turned.size > (said.airborne ?? 0) / 2, `${turned.size} van ${said.airborne}`);
check('niemand verspringt', jump === 0, `${jump} keer, tot ${Math.round(worst)} m`);
check('niemand staat eeuwig vast', stuck === 0, `${stuck / 2} s`);
check('er wordt geland', (said.clearedLand ?? 0) > 15, `${said.clearedLand} in twee uur`);
check('en vertrokken', (said.clearedTakeoff ?? 0) > 10, `${said.clearedTakeoff} in twee uur`);

// You, parked on the runway: whoever is coming goes around.
const before = said.goAround ?? 0;
const me = { ...offset(landing, 500), aglM: 0, onGround: true, heading: landing.course };
for (let t = 0; t < 1500; t += 0.5) field.update(0.5, me);
check('sta jij op de baan, dan maakt een lander een doorstart', (said.goAround ?? 0) > before, `${(said.goAround ?? 0) - before} keer`);
console.log(bad ? `${bad} fout` : 'Alles goed.');
process.exit(bad ? 1 : 0);
