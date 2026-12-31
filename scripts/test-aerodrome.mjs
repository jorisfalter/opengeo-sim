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
const { LEAD_IN_S, approachRoute, backtrackFrom, createAerodrome, handling, homeField, inbound, offset, place, spanOf, standing, stretched } = await import('../src/fly/aerodrome.js');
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
  check('en nooit dichter dan 80 s achter elkaar over de drempel', gap >= 79, `${Math.round(gap)} s`);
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

// One taxiway, to the middle of the runway: most small airports in the
// world. Whoever leaves goes back down the runway to its threshold and turns
// round there, instead of going from the taxiway with what is left; whoever
// lands with the taxiway behind it turns round and goes back to it; and the
// runway is one aeroplane's all that time.
{
  const one = (course, stubAt, crossing = false, beside = false) => {
    const low = { ident: 'STUB', runway: '09', pair: 0, lat: 50, lon: 5, course: 90, lengthM: 2000, widthM: 45, elevFt: 0 };
    const far = offset(low, 2000);
    const end = course === 90 ? low : { ...low, runway: '27', lat: far.lat, lon: far.lon, course: 270 };
    const nodes = new Map(); const adj = new Map(); const onRunway = new Set();
    const put = (id, a, r) => { nodes.set(id, offset(low, a, r)); adj.set(id, []); return id; };
    const join = (a, b) => { const cost = metres(nodes.get(a), nodes.get(b)); adj.get(a).push({ to: b, cost }); adj.get(b).push({ to: a, cost }); };
    for (const [id, a] of [['r0', 0], ['rm', stubAt], ['r1', 2000]]) onRunway.add(put(id, a, 0));
    join('r0', 'rm'); join('rm', 'r1');
    put('h', stubAt, 85); put('a', stubAt, 200); join('rm', 'h'); join('h', 'a');
    const stands = [];
    let before = 'a';
    for (let i = 0; i < 5; i += 1) {
      put(`l${i}`, stubAt + (i + 1) * 55, 200); join(before, `l${i}`); before = `l${i}`;
      put(`s${i}`, stubAt + (i + 1) * 55, 270); join(`l${i}`, `s${i}`);
      stands.push({ id: `s${i}`, ...nodes.get(`s${i}`), ref: `S${i + 1}` });
    }
    if (crossing) {
      // And a second apron on the other side, reached across the runway and
      // then by a taxiway of its own to the threshold.
      put('x', stubAt, -85); put('y', stubAt, -200); join('rm', 'x'); join('x', 'y');
      put('z', 60, -200); put('w', 60, -85); onRunway.add(put('rw', 60, 0)); join('y', 'z'); join('z', 'w'); join('w', 'rw'); join('r0', 'rw');
    }
    if (beside) {
      // Or a taxiway from the apron to the threshold, and the only holding
      // point on the map the one half way: what Boston and Zurich look like.
      put('t', 60, 200); put('u', 60, 85); onRunway.add(put('rw', 60, 0)); join('a', 't'); join('t', 'u'); join('u', 'rw'); join('r0', 'rw');
      return { end, graph: { nodes, adj, onRunway, stands, holds: [{ id: 'h', ...nodes.get('h'), runways: ['09'] }], taxiways: 2 } };
    }
    return { end, graph: { nodes, adj, onRunway, stands, holds: crossing ? [{ id: 'w', ...nodes.get('w'), runways: ['09'] }] : [], taxiways: 2 } };
  };
  // The field of the main test, with its taxiway to each end, to compare with.
  const drawn2 = () => { const d = drawn(); return { end: d.landing, graph: d.graph }; };
  const fly = ({ end, graph }, perHour = 8, hours = 6) => {
    let k = 0;
    const said = {};
    const sim = createAerodrome({ landing: end, departures: [end], graph, perHour, random: seeded(11), name: () => ({ sign: `B${(k += 1)}`, type: k % 3 ? '738' : 'AT7' }), say: (kind) => { said[kind] = (said[kind] ?? 0) + 1; } });
    const rolls = new Map(); const lifts = new Map(); const heads = new Map(); const was = new Map();
    let two = 0; let stuck = 0; let jump = 0; let slide = 0; let swing = 0; let short = 0;
    const upon = (c) => { const q = place(end, c); return c.alt < 3 && Math.abs(q.right) < end.widthM / 2 && q.along > 0 && q.along < end.lengthM; };
    for (let t = 0; t < hours * 3600; t += 0.5) {
      sim.update(0.5);
      const on = sim.crafts.filter(upon);
      // Somebody landing or taking off, with anybody else on the runway in front of it.
      for (const c of on) {
        if (c.speed <= 20) continue;
        if (on.some((o) => o !== c && place(end, o).along > place(end, c).along - 30)) two += 1;
      }
      for (const c of sim.crafts) {
        const q = place(end, c);
        if (c.phase === 'ready' && !rolls.has(c.id)) { rolls.set(c.id, q.along); heads.set(c.id, Math.abs((((c.heading - end.course) % 360) + 540) % 360 - 180)); }
        if (c.phase === 'takeoff' && c.alt > 0.5 && !lifts.has(c.id)) lifts.set(c.id, q.along);
        const p = was.get(c.id);
        if (p && c.phase === p.phase && ['lineup', 'taxiIn'].includes(c.phase)) {
          const d = metres(p, c);
          if (d > 12) jump += 1;
          // Moving the way it points: nobody goes sideways or backwards round the turn.
          // (Lining up; an arrival turns round on the spot, as it does on a strip.)
          if (c.phase === 'lineup' && d > 1.3) { const course = Math.atan2((c.lon - p.lon) * Math.cos(c.lat * Math.PI / 180), c.lat - p.lat) * 180 / Math.PI; if (Math.abs((((course - c.heading) % 360) + 540) % 360 - 180) > 50) slide += 1; }
          if (Math.abs((((c.heading - p.heading) % 360) + 540) % 360 - 180) > 13) swing += 1;
        }
        was.set(c.id, { lat: c.lat, lon: c.lon, heading: c.heading, phase: c.phase });
        if ((c.stuck ?? 0) > 240 || (c.waiting ?? 0) > 400) stuck += 1;
        if (c.short) short += 0.5;
      }
    }
    return { sim, said, rolls: [...rolls.values()], lifts: [...lifts.values()], heads: [...heads.values()], two, stuck, jump, slide, swing, short };
  };
  const most = (list) => Math.max(-Infinity, ...list);
  // The taxiway is 1,200 m down runway 09: 800 m left from there.
  const out = fly(one(90, 1200));
  check('één taxibaan halverwege: elke start begint bij de drempel', out.sim.backtrack && out.rolls.length >= 16 && most(out.rolls) < 160, `${out.rolls.length} starts, verst ${Math.round(most(out.rolls))} m van de drempel (taxibaan op 1200 m)`);
  check('en komt los vóór het einde van de baan', most(out.lifts) < 1900, `uiterlijk op ${Math.round(most(out.lifts))} m van 2000`);
  check('neus in de startrichting na het keren', most(out.heads) < 1, `${most(out.heads).toFixed(1)}° ernaast`);
  check('terugrijden en keren zonder springen, schuiven of rukken', out.jump === 0 && out.slide === 0 && out.swing === 0, `${out.jump} sprongen, ${out.slide / 2} s zijwaarts, ${out.swing} rukken`);
  check('niemand landt of start met een ander voor zich op de baan', out.two === 0, `${out.two / 2} s`);
  check('er wordt geland en vertrokken, bijna zo vaak als gevraagd', out.said.vacated >= 18 && out.said.airborne >= 16 && out.stuck === 0, `${out.said.vacated} geland, ${out.said.airborne} vertrokken van 24 gevraagd, ${out.said.goAround ?? 0} doorstarts`);
  check('en het veld zegt dat het niet meer dan een dozijn per uur aankan', out.sim.most === 12 && fly(drawn2()).sim.most === 44, `${out.sim.most} per uur`);
  // Asked three times what it can do, it does what it can and nobody is sent round or left standing.
  const rush = fly(one(90, 1200), 36, 4);
  check('driemaal te veel gevraagd: geen doorstarts, niemand vast, en er wordt gevlogen', rush.two === 0 && rush.stuck === 0 && !(rush.said.goAround > 0) && rush.said.vacated >= 14 && rush.said.airborne >= 12, `${rush.said.vacated} geland, ${rush.said.airborne} vertrokken in vier uur, ${rush.said.goAround ?? 0} doorstarts`);
  // The same field with the wind the other way: the taxiway is 800 m from
  // that threshold, behind anybody who has landed.
  const back = fly(one(270, 1200));
  check('de taxibaan achter je bij het landen: toch wordt er geland', (back.said.vacated ?? 0) >= 18 && back.sim.stands.every((s) => s.canArrive), `${back.said.vacated ?? 0} geland van 24 gevraagd`);
  check('en vertrokken, van de drempel', (back.said.airborne ?? 0) >= 16 && most(back.rolls) < 160 && most(back.lifts) < 1900, `${back.said.airborne ?? 0} vertrokken, begin uiterlijk op ${Math.round(most(back.rolls))} m`);
  check('wie terugrijdt over de baan heeft hem alleen', back.two === 0 && back.stuck === 0, `${back.two / 2} s`);
  check('ook daar zonder springen, schuiven of rukken', back.jump === 0 && back.slide === 0 && back.swing === 0, `${back.jump} sprongen, ${back.slide / 2} s zijwaarts, ${back.swing} rukken`);
  // A way to the threshold on the far side: nobody backtracks, and the field
  // is run as it always was, at the rate it always could.
  const cross = fly(one(90, 1200, true), 16);
  check('met een taxibaan naar de drempel rijdt niemand terug over de baan', cross.rolls.length >= 30 && most(cross.rolls) < 200 && !cross.sim.crafts.some((c) => c.phase === 'lineup' && place(cross.sim.departing, c).along > 400), `${cross.rolls.length} starts`);
  check('en het veld blijft landen en vertrekken als voorheen', cross.sim.most === 44 && !cross.sim.backtrack && cross.stuck === 0 && cross.said.vacated >= 36 && cross.said.airborne >= 36, `${cross.said.vacated} geland, ${cross.said.airborne} vertrokken van 48 gevraagd`);
  // Everybody who leaves crosses the runway half way down it to get there:
  // not in front of somebody landing or taking off, at an airport either.
  check('wie de baan oversteekt wacht tot hij vrij is', cross.two === 0 && cross.short > 0, `${cross.two / 2} s met een ander voor zich op de baan, ${Math.round(cross.short)} s gewacht voor de baan`);
  // Nor in front of you. Every five minutes you line up at the threshold,
  // stand there for twenty seconds and go; the crossing is 1,200 m ahead.
  {
    const { end, graph } = one(90, 1200, true);
    let k = 0;
    const sim = createAerodrome({ landing: end, departures: [end], graph, perHour: 16, random: seeded(11), name: () => ({ sign: `Y${(k += 1)}`, type: '738' }) });
    let ahead = 0; let waited = 0; let left = 0;
    const seen = new Set(); const beside = new Set();
    for (let t = 0; t < 4 * 3600; t += 0.5) {
      const run = Math.max(0, (t % 300) - 20);
      const rolling = t % 300 < 55;
      const me = rolling ? { ...offset(end, 60 + 1.15 * run * run), aglM: 0, onGround: true, heading: end.course, speed: 2.3 * run }
        : { ...offset(end, 0, 4000), aglM: 600, onGround: false, heading: end.course, speed: 80 };
      sim.update(0.5, me);
      if (!rolling) beside.clear();
      const mine = place(end, me).along;
      for (const c of sim.crafts) {
        const q = place(end, c);
        // Driving on to it from a taxiway while you are there: whoever has
        // just landed, or was already at its edge when you appeared, is not counted.
        const taxiing = rolling && c.phase.startsWith('taxi');
        if (taxiing && Math.abs(q.right) > end.widthM / 2 + 8) beside.add(c.id);
        else if (taxiing && Math.abs(q.right) < end.widthM / 2 && q.along > mine && beside.delete(c.id)) ahead += 1;
        if (rolling && c.short) waited += 1;
        if (c.phase === 'takeoff' && !seen.has(c.id)) { seen.add(c.id); left += 1; }
      }
    }
    check('en niemand steekt over terwijl jij op de baan staat of rolt', ahead === 0 && waited > 0 && left >= 16, `${ahead} keer iemand voor je de baan op, ${waited / 2} s voor je gewacht, ${left} vertrokken in vier uur`);
  }
  // A hub is not run one aeroplane at a time because its map has the holding
  // point in an odd place: with a taxiway to the threshold nothing changes.
  const hub = fly(one(90, 1200, false, true), 16, 3);
  check('een taxibaan naar de drempel, ook met de wachtplaats halverwege: geen dozijn per uur', hub.sim.most === 44 && !hub.sim.backtrack && hub.said.airborne >= 12, `${hub.sim.most} per uur, ${hub.said.airborne} vertrokken`);
  // Nor is a parallel runway chosen that takes a backtrack while the one landed on can be taxied to.
  const main = one(90, 1200, false, true);
  const lost = { ...main.end, ...offset(main.end, -1200, 500), pair: 9, runway: '09Z' };
  const both = createAerodrome({ landing: main.end, departures: [lost, main.end], graph: main.graph, perHour: 8, random: seeded(3), name: () => ({ sign: 'P', type: '738' }) });
  check('en geen parallelle baan die alleen met terugrijden te halen is', both.departing.pair === main.end.pair && both.most === 44, `vertrek van ${both.departing.runway}`);
  // What decides it: how much runway the intersection leaves.
  const long = { lengthM: 3600 }; const short = { lengthM: 1500 };
  check('terugrijden alleen waar de kruising te weinig baan laat', !backtrackFrom(long, 1100) && backtrackFrom(long, 1700) && backtrackFrom(short, 400) && !backtrackFrom(short, 200) && !backtrackFrom(long, 150));
}

// One runway, landed on and left, whose only way off is at its far end: an
// arrival has it for two minutes. The gap a departure was given behind an
// arrival was two hundred seconds wherever it was, which leaves it its 120 s
// only where the arrival is off in 80; at Zürich's 14 it is off in 83, and
// three left in an hour. The gap is now what the arrivals were seen to take,
// and so is the least between two of them.
{
  const L = 3500;
  const end = { ident: 'FAR', runway: '09', pair: 0, lat: 50, lon: 5, course: 90, lengthM: L, widthM: 45, elevFt: 0 };
  const nodes = new Map(); const adj = new Map(); const onRunway = new Set();
  const put = (id, a, r) => { nodes.set(id, offset(end, a, r)); adj.set(id, []); return id; };
  const join = (a, b) => { const cost = metres(nodes.get(a), nodes.get(b)); adj.get(a).push({ to: b, cost }); adj.get(b).push({ to: a, cost }); };
  [0, L - 20].forEach((x, i) => { onRunway.add(put(`r${i}`, x, 0)); put(`h${i}`, x, 90); put(`t${i}`, x, 180); join(`r${i}`, `h${i}`); join(`h${i}`, `t${i}`); });
  join('r0', 'r1'); put('tm', L / 2, 180); join('t0', 'tm'); join('tm', 't1'); put('a0', L / 2, 300); join('tm', 'a0');
  const stands = [];
  for (let i = 0; i < 20; i += 1) {
    put(`a${i + 1}`, L / 2 + (i + 1) * 60, 300); join(`a${i}`, `a${i + 1}`);
    put(`s${i}`, L / 2 + (i + 1) * 60, 370); join(`a${i + 1}`, `s${i}`);
    stands.push({ id: `s${i}`, ...nodes.get(`s${i}`), ref: `F${i + 1}` });
  }
  // In at one end of the stands and out at the other, so that the runway is what
  // holds the departures up and not the apron.
  join('a20', 't1');
  const graph = { nodes, adj, onRunway, stands, holds: [{ id: 'h0', ...nodes.get('h0'), runways: ['09'] }], taxiways: 1 };
  const upon = (c) => { const q = place(end, c); return c.alt < 3 && Math.abs(q.right) < end.widthM / 2 && q.along > 0 && q.along < end.lengthM; };
  let landed = 0; let left = 0; let round = 0; let two = 0;
  for (const seed of [1, 2, 3, 11]) {
    let k = 0;
    const sim = createAerodrome({ landing: end, departures: [end], graph, perHour: 60, random: seeded(seed), name: () => ({ sign: `F${(k += 1)}`, type: '738' }),
      say: (kind) => { if (kind === 'vacated') landed += 1; if (kind === 'airborne') left += 1; if (kind === 'goAround') round += 1; } });
    for (let t = 0; t < 2 * 3600; t += 0.5) {
      sim.update(0.5);
      const on = sim.crafts.filter(upon);
      for (const c of on) if (c.speed > 20 && on.some((o) => o !== c && place(end, o).along > place(end, c).along - 30)) two += 1;
    }
  }
  // Before: 109 landed, 60 left, 1 sent round in these eight hours.
  check('de afrit aan het eind van de baan: er wordt toch vertrokken', left >= 80 && landed >= 95, `${landed} geland, ${left} vertrokken in acht uur, 60 per uur gevraagd`);
  check('en niemand meer doorgestuurd, niemand voor een ander op de baan', round <= 2 && two === 0, `${round} doorstarts, ${two / 2} s`);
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

// What you find when you arrive. A field used to begin with everybody on a
// stand and the first arrival twenty-six kilometres out, so nothing landed
// for the first ten minutes at any airport in the world. Now it has been
// running for a while; and nobody it finds is in your way.
{
  const middle = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
  const begin = (seed, lead, me = null) => {
    let k = 0;
    const made = createAerodrome({ landing, departures, graph, perHour: 36, random: seeded(seed), name: () => ({ sign: `L${(k += 1)}`, type: k % 4 ? 'A320' : 'CNJ' }) });
    const from = performance.now();
    let longest = 0;
    for (let t = 0; t < lead; t += 1) { const a = performance.now(); made.lead(1); longest = Math.max(longest, performance.now() - a); }
    const ms = performance.now() - from;
    if (me) made.makeRoom(me);
    return { made, ms, longest };
  };
  const spots = {
    'op de startbaan': { ...offset((departures ?? [landing])[0], 60), aglM: 0, onGround: true, heading: landing.course, speed: 0 },
    'op de landingsbaan': { ...offset(landing, 60), aglM: 0, onGround: true, heading: landing.course, speed: 0 },
    'op 6 km final': { ...offset(landing, -6000), aglM: 320, onGround: false, heading: landing.course, speed: 70 },
    'op 25 km in de lucht': { ...offset(landing, 9000, 23000), aglM: 900, onGround: false, heading: 270, speed: 120 },
  };
  const busy = { zonder: [], met: [] }; const wait = { zonder: [], met: [] };
  let ms = 0; let longest = 0; let tooNear = 0; let onYours = 0; let two = 0; let air = 0; let jumps = 0; let lost = 0;
  for (const seed of [1, 2, 3, 4, 5, 6, 7].map((n) => n * 71993713)) {
    for (const [key, lead] of [['zonder', 0], ['met', LEAD_IN_S]]) {
      const { made, ms: took, longest: slice } = begin(seed, lead);
      if (lead) { ms = Math.max(ms, took); longest = Math.max(longest, slice); }
      made.update(0.5);
      busy[key].push(made.crafts.filter((c) => c.phase !== 'parked').length);
      let first = 1200;
      const was = new Map();
      for (let t = 0; t < 1200; t += 0.5) {
        made.update(0.5);
        if (first === 1200 && made.crafts.some((c) => c.phase === 'landing')) first = t;
        if (!lead) { if (first < 1200) break; continue; }
        const rolling = made.crafts.filter((c) => ['landing', 'takeoff', 'ready'].includes(c.phase) && c.alt < 3 && (made.same || c.phase === 'landing'));
        if (rolling.length > 1) two += 1;
        const up = made.crafts.filter((c) => c.alt > 30);
        for (let i = 0; i < up.length; i += 1) for (let j = i + 1; j < up.length; j += 1) if (metres(up[i], up[j]) < 2400 && Math.abs(up[i].alt - up[j].alt) < 150) air += 1;
        for (const c of made.crafts) {
          if (was.has(c.id) && metres(was.get(c.id), c) > 80) jumps += 1;
          if (!Number.isFinite(c.lat + c.lon + c.alt + c.heading)) lost += 1;
          was.set(c.id, { lat: c.lat, lon: c.lon });
        }
      }
      wait[key].push(first);
    }
    for (const me of Object.values(spots)) {
      const { made } = begin(seed, LEAD_IN_S, me);
      const alone = made.crafts.length;
      made.update(0.5, me);
      for (const c of made.crafts) {
        const d = metres(me, c);
        if (me.onGround ? c.alt < 30 && d < 50 : c.alt > 1 && d < 3800) tooNear += 1;
      }
      const { on } = made.player;
      // On your runway for the next minute: nobody lands on it, nobody lines up.
      for (let t = 0; on === 'runway' && t < 60; t += 0.5) {
        made.update(0.5, me);
        const mine = Math.abs(place(landing, me).right) < 30 ? landing : made.departing;
        if (made.crafts.some((c) => ['landing', 'lineup', 'ready', 'takeoff'].includes(c.phase) && Math.abs(place(mine, c).right) < 30 && c.alt < 30)) onYours += 1;
      }
      if (!alone) lost += 1;
    }
  }
  console.log(`   een aanloop van ${LEAD_IN_S / 60} min kost ${Math.round(ms)} ms, langste stukje ${longest.toFixed(1)} ms`);
  check('bij aankomst beweegt er al van alles', middle(busy.zonder) === 0 && middle(busy.met) >= 4 && Math.min(...busy.met) >= 2, `${middle(busy.met)} toestellen (minst ${Math.min(...busy.met)}), was ${middle(busy.zonder)}`);
  check('de eerste landing laat geen vier minuten op zich wachten', middle(wait.met) < 240, `${Math.round(middle(wait.met))} s, was ${Math.round(middle(wait.zonder))} s`);
  check('na de aanloop nooit twee op de baan', two === 0, `${two / 2} s`);
  check('en in de lucht niemand dichtbij', air < 60, `${air / 2} s`);
  check('en niemand verspringt of raakt zoek', jumps === 0 && lost === 0, `${jumps}, ${lost}`);
  check('niemand staat of vliegt waar jij bent', tooNear === 0, `${tooNear} keer`);
  check('en niemand is op jouw baan', onYours === 0, `${onYours / 2} s`);
}

// You, parked on the runway: whoever is coming goes around.
const before = said.goAround ?? 0;
const me = { ...offset(landing, 500), aglM: 0, onGround: true, heading: landing.course };
for (let t = 0; t < 1500; t += 0.5) field.update(0.5, me);
check('sta jij op de baan, dan maakt een lander een doorstart', (said.goAround ?? 0) > before, `${(said.goAround ?? 0) - before} keer`);

// --- The small fields --------------------------------------------------------
// Most of the world's airfields are a runway and nothing else on the map. What
// flies there is light, and has to look it; and it needs somewhere to stand.
const KT = 0.514444;
console.log('\nWat een toestel op deze baan doet');
for (const [type, runway] of [['320', 3000], ['AT7', 3000], ['CNJ', 3000], ['CNA', 3000], ['CNA', 600], ['DHT', 527]]) {
  const p = handling(type, runway);
  console.log(`   ${type} op ${runway} m: over de drempel ${Math.round((inbound(0, p.scale)) / KT)} kt, wielen neer op ${Math.round(p.touch)} m, los bij ${Math.round(p.rotate / KT)} kt na ${Math.round((p.rotate ** 2) / (2 * p.accel))} m, klimt met ${Math.round(p.climb / KT)} kt`);
}
{
  const a = handling('320', 3000); const c = handling('CNA', 3000);
  check('een verkeersvliegtuig vliegt op een lange baan wat het altijd vloog', a.scale === 1 && a.rotate === 74 && a.climb === 125 && a.touch === 330);
  check('een Cessna komt los onder de 65 kt en binnen 400 m', c.rotate / KT < 65 && (c.rotate ** 2) / (2 * c.accel) < 400, `${Math.round(c.rotate / KT)} kt`);
  check('en klimt weg onder de 90 kt', c.climb / KT < 90, `${Math.round(c.climb / KT)} kt`);
}

/** Hours of a strip with nothing mapped but its runway, and what was seen. */
function strip(label, { landing, departing = landing, type, perHour, hours = 6, seed = 7, airline = false }) {
  const heard = {}; let k = 0;
  const made = createAerodrome({
    landing, departures: [departing], graph: { taxiways: 0 }, apron: { side: 1, airline }, perHour, parked: 3, random: seeded(seed),
    name: () => ({ sign: `S${(k += 1)}`, type }), say: (kind) => { heard[kind] = (heard[kind] ?? 0) + 1; },
  });
  const L = landing.lengthM;
  const standing = made.crafts.filter((c) => c.phase === 'parked').length;
  const seen = new Map(); const liftoff = []; const rolled = [];
  let two = 0; let jump = 0; let stuck = 0; let fast = 0; let vanished = 0; let onGrass = 0; let headOn = 0; let slide = 0; let top = 0;
  for (let t = 0; t < hours * 3600; t += 0.5) {
    made.update(0.5);
    const down = made.crafts.filter((c) => c.alt < 3 && Math.abs(place(landing, c).right) < landing.widthM / 2
      && place(landing, c).along > 0 && place(landing, c).along < L && c.phase !== 'climb');
    if (down.length > 1) two += 1;
    const alive = new Set();
    for (const c of made.crafts) {
      alive.add(c.id);
      const was = seen.get(c.id);
      const here = place(landing, c);
      if (was && metres(was, c) > 60) jump += 1;
      if ((c.stuck ?? 0) > 240 || (c.waiting ?? 0) > 400) stuck += 1;
      top = Math.max(top, c.speed);
      if (c.alt < 300 && c.speed > c.perf.climb + 0.5 && c.phase !== 'final') fast += 1;
      // Parked beside the runway, never on it.
      if (c.phase === 'parked' && Math.abs(here.right) < landing.widthM / 2 + 25) onGrass += 1;
      // Where the wheels left the ground, as a share of the runway.
      if (c.phase === 'takeoff' && c.alt > 0.5 && !(was?.alt > 0.5)) liftoff.push(place(made.departing, c).along / L);
      if (c.phase === 'landing') rolled.push(here.along / L);
      // Rolling one way while pointing the other, at more than a walking pace.
      if (c.phase.startsWith('taxi') && was && c.speed > 3) {
        const way = Math.atan2((c.lon - was.lon) * Math.cos(c.lat * Math.PI / 180), c.lat - was.lat) * 180 / Math.PI;
        if (metres(was, c) > 0.5 && Math.abs(((way - c.heading + 540) % 360) - 180) > 100) slide += 1;
      }
      seen.set(c.id, { lat: c.lat, lon: c.lon, alt: c.alt, phase: c.phase, far: c.phase === 'climb' ? c.climb : 0 });
    }
    // Gone is for the horizon: nobody disappears off the ground or close by.
    for (const [id, was] of seen) if (!alive.has(id)) { if (was.phase !== 'climb' || was.far < 9000) vanished += 1; seen.delete(id); }
    // One coming in and one going out towards it, on the same runway.
    if (made.crafts.some((c) => c.phase === 'final' && c.out < 5000)
      && made.crafts.some((c) => c.phase === 'takeoff' || (c.phase === 'climb' && !c.around && c.climb < 3000))
      && Math.abs(((landing.course - made.departing.course + 540) % 360) - 180) > 90) headOn += 1;
  }
  console.log(`\n${label}: ${made.stands.length} plaatsen naast de baan, ${standing} bezet; ${JSON.stringify(heard)}`);
  check('er staan toestellen naast de baan', standing > 0 && onGrass === 0, `${standing}, ${onGrass / 2} s te dicht op de baan`);
  // Half the movements are landings; a field that locks up delivers a handful.
  const asked = (perHour * hours) / 2;
  check('er wordt geland en vertrokken, zo vaak als gevraagd', (heard.vacated ?? 0) > asked * 0.7 && (heard.airborne ?? 0) > asked * 0.7, `${heard.vacated} geland, ${heard.airborne} vertrokken, ${asked} gevraagd in ${hours} uur`);
  check('nooit twee op de baan', two === 0, `${two / 2} s`);
  check('niemand maakt een doorstart', !heard.goAround, `${heard.goAround ?? 0}`);
  check('niemand verspringt of verdwijnt van de grond', jump === 0 && vanished === 0, `${jump} sprongen, ${vanished} verdwenen`);
  check('niemand staat eeuwig vast', stuck === 0, `${stuck / 2} s`);
  check('een landing eindigt op de baan', Math.max(...rolled) < 1, `tot ${pct(Math.max(...rolled))} van de baan`);
  check('de wielen zijn los voor 85 % van de baan', Math.max(...liftoff) < 0.85, `na ${pct(Math.min(...liftoff))} tot ${pct(Math.max(...liftoff))}`);
  check('niemand vliegt sneller dan zijn soort', fast === 0, `${fast / 2} s; snelste ${Math.round(top / KT)} kt`);
  check('niemand rolt achteruit', slide < 6, `${slide / 2} s`);
  if (made.departing !== landing) check('niemand stijgt op tegen een lander in', headOn === 0, `${headOn / 2} s`);
  return made;
}
const pct = (x) => `${Math.round(x * 100)} %`;
{
  const grass = { ident: 'GRAS', runway: '09', pair: 0, lat: 52, lon: 6, course: 90, lengthM: 600, widthM: 30, elevFt: 0 };
  strip('Gras, 600 m, lichte toestellen', { landing: grass, type: 'CNA', perHour: 12 });
  strip('Gras, 600 m, een ander uur', { landing: grass, type: 'CNA', perHour: 12, seed: 3 });
  const paved = { ...grass, lengthM: 1200, widthM: 23 };
  strip('Asfalt, 1200 m, druk', { landing: paved, type: 'CNA', perHour: 24, seed: 2 });
  // Lukla: 527 m, up the hill to land and down it to leave.
  const up = { ident: 'BERG', runway: '06', pair: 0, lat: 27.7, lon: 86.7, course: 60, lengthM: 527, widthM: 30, elevFt: 9100 };
  const downhill = { ...up, runway: '24', ...offset(up, up.lengthM), course: 240 };
  const made = strip('Bergveld, 527 m, eenrichting', { landing: up, departing: downhill, type: 'DHT', perHour: 10, airline: true });
  check('landen bergop, vertrekken bergaf', made.landing === up && made.departing === downhill);

  // No apron is made up where the map has taxiways, or where nobody asked.
  const none = createAerodrome({ landing: grass, graph: { taxiways: 0 }, perHour: 12, name: () => ({ sign: 'X', type: 'CNA' }) });
  check('zonder de vraag geen verzonnen platform', none.stands.length === 0);
}
{
  const field = (ident, lat, ft, surface = 'soft') => ({ ident, lat, lon: 6, runways: [{ lengthFt: ft, surface }] });
  const me = { lat: 52, lon: 6 };
  const pick = (...near) => homeField(near, me)?.ident ?? null;
  check('een grasveld alleen is het veld', pick(field('GRAS', 52.01, 2000)) === 'GRAS');
  check('een strook van 300 m niet, en water niet', pick(field('KORT', 52.01, 1000), field('WATR', 52.02, 5000, 'water')) === null);
  check('naast een luchthaven blijft de toren van de luchthaven', pick(field('GRAS', 52.04, 2000), field('GROOT', 52.08, 9000, 'hard')) === 'GROOT');
  check('maar sta je op het grasveld, dan is het het grasveld', pick(field('GRAS', 52.001, 2000), field('GROOT', 52.08, 9000, 'hard')) === 'GRAS');
  check('ook als die luchthaven twintig kilometer verder ligt', pick(field('GRAS', 52.04, 2000), field('GROOT', 52.2, 9000, 'hard')) === 'GROOT');
}

// You, on final for the far end of the runway everybody uses: nose to nose
// with whoever lands on it and leaves from it. Before, the field saw nobody
// on final, so it lined departures up and landed arrivals into you. Now it
// knows that end: no departure lines up towards you, and the tower (tower.js)
// gives you the runway when `against()` finds nobody in the way, and sends
// you round when it does. Given it, nobody is in the way.
{
  const { landing: land, graph: g } = drawn();
  const rev = { ...land, runway: '27', low: true, ...offset(land, land.lengthM), course: 270 };
  let k = 0;
  const fly = (perHour) => {
    let meets = 0; let busy = 0; let seen = 0; let given = 0; let runs = 0;
    for (let seed = 1; seed <= 20; seed += 1) {
      const sim = createAerodrome({ landing: land, graph: g, perHour, random: seeded(seed), ends: [land, rev],
        name: () => ({ sign: `R${(k += 1)}`, type: 'A320' }) });
      for (let t = 0; t < 600 + seed * 37; t += 0.5) sim.update(0.5);
      runs += 1;
      // Twenty kilometres out on a three-degree path at 135 kt, then down the runway.
      let along = -20000; let againstSeen = false; let cleared = false; let speed = 70;
      for (let t = 0; t < 600 && speed > 8; t += 0.5) {
        along += speed * 0.5;
        const alt = Math.max(0, -along * Math.tan(3 * Math.PI / 180) + 15);
        if (alt === 0) speed -= 1.5;
        const me = { ...offset(rev, along), aglM: alt, onGround: alt === 0, heading: rev.course, speed };
        sim.update(0.5, me);
        if (sim.player.on === 'against') againstSeen = true;
        // The tower's question, nine kilometres out. Sent round is the end of it.
        if (!cleared && sim.player.on === 'against' && -along < 9000) {
          if (sim.against()) break;
          cleared = true; sim.hold(true);
        }
        if (!cleared) continue;
        for (const c of sim.crafts) if (c.alt > 30 && metres(c, me) < 2400 && Math.abs(c.alt - alt) < 150) meets += 0.5;
        if (alt < 30 && sim.crafts.some((c) => ['landing', 'lineup', 'ready', 'takeoff'].includes(c.phase)
          || (c.phase === 'final' && c.out < 1500))) busy += 0.5;
      }
      if (againstSeen) seen += 1;
      if (cleared) given += 1;
    }
    return { meets, busy, seen, given, runs };
  };
  // Busy, an arrival every three minutes or so: the far end is nearly always
  // refused, as a real tower would.
  for (const [perHour, what, least] of [[6, 'stil veld', 12], [36, 'druk veld', 0]]) {
    const r = fly(perHour);
    check(`${what}: wie de andere kant op aanvliegt, wordt gezien`, r.seen === r.runs, `${r.seen} van ${r.runs}`);
    check(`${what}: krijgt de baan ${least ? 'meestal' : 'soms'}`, r.given >= least, `${r.given} van ${r.runs}, de andere keren een doorstart`);
    check(`${what}: dan komt niemand hem in de lucht tegemoet`, r.meets === 0, `${r.meets} s binnen 2,4 km en 150 m`);
    check(`${what}: en is de baan vrij als hij neerkomt`, r.busy === 0, `${r.busy} s iemand op of vlak voor de baan onder 30 m`);
  }

  // A parallel runway nobody uses: on final for that one you meet nobody, and
  // the tower must not clear you for the one beside it.
  const beside = { ...rev, runway: '27R', pair: 1, ...offset(rev, 0, 900) };
  const at = (end, out) => ({ ...offset(end, -out), aglM: out * 0.0524 + 15, onGround: false, heading: end.course, speed: 70 });
  const two = createAerodrome({ landing: land, graph: g, perHour: 36, random: seeded(3), ends: [land, rev, beside], name: () => ({ sign: `R${(k += 1)}`, type: 'A320' }) });
  two.update(0.5, at(beside, 8000));
  const wrong = two.player.on;
  two.update(0.5, at(rev, 8000));
  check('op finale voor een parallelle baan die niet in gebruik is: niet verward met die ernaast', wrong === null && two.player.end === rev, `${wrong}, ${two.player.end?.runway}`);

  // Begun on short final for the far end: a field that is already busy makes room there too.
  let blocked = 0; let before = 0;
  for (let seed = 1; seed <= 20; seed += 1) {
    const sim = createAerodrome({ landing: land, graph: g, perHour: 36, random: seeded(seed), ends: [land, rev], name: () => ({ sign: `R${(k += 1)}`, type: 'A320' }) });
    sim.lead(900);
    sim.update(0.01, at(rev, 6000));
    if (sim.against()) before += 1;
    sim.makeRoom(at(rev, 6000));
    if (sim.against()) blocked += 1;
  }
  check('begonnen op korte finale voor de andere kant: niemand komt je tegemoet', before > 0 && blocked === 0, `${before} van 20 keer iemand in de weg, daarna ${blocked}`);
}

// A hub: one runway to land on, another to leave from, and an airliner every
// eighty seconds. The way off the landing runway first runs beside it, as a
// fast exit does, and the gap has to know that or everybody is sent round.
{
  const dep = { ident: 'HUB', runway: '09L', pair: 0, low: true, lat: 50, lon: 5, course: 90, lengthM: 3400, widthM: 45, elevFt: 0 };
  const land = { ...dep, ...offset(dep, 0, 1500), runway: '09R', pair: 1 };
  const hub = (beside) => {
    const nodes = new Map(); const adj = new Map(); const onRunway = new Set(); const stands = [];
    const put = (id, a, r) => { nodes.set(id, offset(dep, a, r)); adj.set(id, []); return id; };
    const join = (a, b) => { const cost = metres(nodes.get(a), nodes.get(b)); adj.get(a).push({ to: b, cost }); adj.get(b).push({ to: a, cost }); };
    onRunway.add(put('r0', 0, 0)); put('hold', 0, 90); put('o0', 0, 400); join('r0', 'hold'); join('hold', 'o0');
    onRunway.add(put('q', 1600, 1500)); put('e1', 1600 + beside, 1455); put('e2', 1600 + beside + 60, 1300); put('x', 3000, 1300); put('i8', 3000, 1100);
    join('q', 'e1'); join('e1', 'e2'); join('e2', 'x'); join('x', 'i8');
    // In along one side of the apron, out along the other, and eight lanes
    // with stands between them: nobody meets anybody.
    for (let lane = 7; lane >= 0; lane -= 1) { put(`i${lane}`, 350 + lane * 300, 1100); join(`i${lane + 1}`, `i${lane}`); }
    for (let lane = 0; lane < 8; lane += 1) {
      const x = 350 + lane * 300;
      put(`o${lane + 1}`, x, 400); join(`o${lane}`, `o${lane + 1}`);
      let was = `i${lane}`;
      for (let i = 0; i < 6; i += 1) {
        const a = put(`a${lane}.${i}`, x, 1020 - i * 100); join(was, a); was = a;
        const st = put(`s${lane}.${i}`, x + (i % 2 ? 75 : -75), 1020 - i * 100); join(a, st);
        stands.push({ id: st, ...nodes.get(st), ref: `B${lane * 6 + i + 1}` });
      }
      join(was, `o${lane + 1}`);
    }
    return { nodes, adj, onRunway, stands, holds: [{ id: 'hold', ...nodes.get('hold'), runways: ['09L'] }], taxiways: 1 };
  };
  let k = 0;
  const open = (beside, seed) => {
    const count = {}; let counting = false;
    // Asked for what the field says it can take, as tower.js does.
    let sim = null;
    sim = createAerodrome({
      landing: land, departures: [dep], graph: hub(beside), perHour: () => Math.min(sim?.most ?? 44, 74), random: seeded(seed * 71993713),
      name: () => ({ sign: `H${(k += 1)}`, type: '320', away: (k * 47) % 360 }), say: (kind) => { if (counting) count[kind] = (count[kind] ?? 0) + 1; },
    });
    for (let t = 0; t < LEAD_IN_S; t += 1) sim.lead(1);
    counting = true;
    return { sim, count };
  };
  for (const [beside, what] of [[60, 'korte afrit'], [300, 'snelle afrit langs de baan']]) {
    let landed = Infinity; let left = Infinity; let round = 0; let two = 0; let gap = Infinity; let air = 0;
    for (const seed of [1, 2]) {
      const { sim, count } = open(beside, seed);
      const down = new Map();
      for (let t = 0; t < 3600; t += 0.5) {
        sim.update(0.5);
        for (const c of sim.crafts) if (c.phase === 'landing' && !down.has(c.id)) { const before = [...down.values()].pop(); if (before !== undefined) gap = Math.min(gap, t - before); down.set(c.id, t); }
        if (sim.crafts.filter((c) => c.phase === 'landing').length > 1) two += 1;
        const up = sim.crafts.filter((c) => c.alt > 30);
        for (let i = 0; i < up.length; i += 1) for (let j = i + 1; j < up.length; j += 1) if (metres(up[i], up[j]) < 2400 && Math.abs(up[i].alt - up[j].alt) < 150) air += 1;
      }
      landed = Math.min(landed, down.size); left = Math.min(left, count.airborne ?? 0); round += count.goAround ?? 0;
    }
    console.log(`   ${what}: ${landed} geland, ${left} vertrokken in een uur, minstens ${gap} s uit elkaar`);
    check(`${what}: een hub landt er 28 of meer per uur (was 22)`, landed >= 28, `${landed}`);
    check(`${what}: twee lijntoestellen zitten dichter op elkaar dan 110 s`, gap < 100, `${gap} s`);
    check(`${what}: en er vertrekken er 26 of meer`, left >= 26, `${left}`);
    check(`${what}: niemand maakt een doorstart, nooit twee op de baan`, round === 0 && two === 0, `${round}, ${two / 2} s`);
    check(`${what}: in de lucht komt niemand dichtbij`, air < 60, `${air / 2} s`);
  }
  // And you among them: ten approaches, and ten waits at the hold.
  const { sim, count } = open(300, 3);
  let round = 0; let longest = 0; let close = 0;
  for (let i = 0; i < 10; i += 1) {
    for (let out = 18000; out > 0; out -= 70) {
      const you = { ...offset(land, -out), aglM: out * 0.0524, onGround: false, heading: 90, speed: 70 };
      sim.update(1, you);
      if (out < 1300 && sim.conflict(land)?.kind === 'runway') { round += 1; break; }
      if (out < 15000 && sim.crafts.some((c) => c.alt > 30 && metres(c, you) < 1000 && Math.abs(c.alt - you.aglM) < 150)) close += 1;
    }
    for (let t = 0; t < 120; t += 1) sim.update(1);
    let wait = 0;
    for (; wait < 900 && sim.conflict(dep); wait += 1) { sim.wait?.(true); sim.update(1); }
    sim.wait?.(false);
    longest = Math.max(longest, wait);
    for (let t = 0; t < 120; t += 1) sim.update(1);
  }
  check('jij op finale op een druk veld: de baan is vrij als je er bent', round === 0, `${round} van 10 weggestuurd`);
  check('omdat wie in de weg zat eerder wegdraait', (count.breakOff ?? 0) > 0 && (count.breakOff ?? 0) <= 30, `${count.breakOff} in tien naderingen`);
  check('en niemand vliegt vlak langs je', close === 0, `${close} s binnen 1 km en 150 m`);
  check('aan de wachtplaats ben jij de volgende', longest <= 150, `hoogstens ${longest} s`);
}

console.log(bad ? `${bad} fout` : 'Alles goed.');
process.exit(bad ? 1 : 0);
