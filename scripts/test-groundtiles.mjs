// Taxi routes and stands when Overpass does not answer.
//
//   node scripts/test-groundtiles.mjs
//
// ground.js asked Overpass and nothing else. Measured on 29 December 2026,
// 3 of 8 airports got no answer (twice 12 s, once the full 50 s), and such a
// field has no aeroplane on its apron and none that taxis. Now the vector
// tiles stand in (src/fly/groundtiles.js). Checked here, without a network:
// that lines become a graph again where they meet, that a gate becomes a
// place in front of its door, and who is asked when.
import { createAerodrome } from '../src/fly/aerodrome.js';
import { dijkstra, groundAt, groundBusy, groundKnown, groundSources, metres } from '../src/fly/ground.js';
import { MOST_TILES, createGroundTiles, stitch, tileBox } from '../src/fly/groundtiles.js';
import { aerowaysFromTiles } from '../src/fly/pavingtiles.js';
import { tileAt, tileToLonLat } from '../src/fly/vectortile.js';

let bad = 0;
const check = (ok, what, got = '') => {
  if (!ok) bad += 1;
  console.log(`${ok ? 'ok  ' : 'FOUT'}  ${what}${ok || got === '' ? '' : `: ${got}`}`);
};

// A field on flat metres: x east, y north, round a point in Kenya, where a
// metre east is a metre in either coordinate.
const M = 111320;
const AT = { lat: -1.32, lon: 36.92 };
const K = Math.cos((AT.lat * Math.PI) / 180);
const at = (x, y) => ({ lat: AT.lat + y / M, lon: AT.lon + x / (M * K) });
const way = (kind, points, ref = null) => ({ type: 'way', tags: { aeroway: kind, ...(ref ? { ref } : {}) }, geometry: points.map(([x, y]) => at(x, y)) });
const gate = (x, y, ref) => ({ type: 'node', ...at(x, y), tags: { aeroway: 'gate', ref } });

// The runway west to east, a parallel taxiway 200 m north of it, two links
// between them, and a terminal north of the taxiway with three gates.
const field = () => ({
  elements: [
    way('runway', [[-1500, 0], [1500, 0]], '09/27'),
    // The parallel, with no point of its own where the links meet it: a tile
    // has simplified them away.
    way('taxiway', [[-1500, 200], [1500, 200]], 'A'),
    // A link that ends on the runway and on the parallel, each 1 m short.
    way('taxiway', [[-1400, 1], [-1400, 199]], 'B'),
    // A link that crosses both and runs on to the apron.
    way('taxiway', [[1400, -40], [1400, 330]], 'C'),
    // The same node read from two tiles, 0.8 m apart.
    way('taxiway', [[1400.6, 330.5], [1000, 330]], 'D'),
    gate(1100, 430, 'A1'),
    gate(1200, 430, 'A2'),
    gate(1300, 430, 'A3'),
    gate(-200, 3000, 'Z9'), // another field's terminal
    { type: 'relation', tags: { aeroway: 'apron' }, members: [] },
  ],
});

console.log('Lijnen worden weer een net');
const data = stitch(field());
{
  const nodes = new Map(data.elements.filter((e) => e.type === 'node').map((e) => [e.id, e]));
  const ways = data.elements.filter((e) => e.type === 'way');
  const named = (ref) => ways.find((w) => w.tags.ref === ref);
  const shared = (a, b) => named(a).nodes.filter((id) => named(b).nodes.includes(id));
  check(ways.every((w) => w.nodes.every((id) => nodes.has(id))), 'elke weg wijst naar knopen die er zijn');
  check(shared('B', 'A').length === 1 && shared('B', '09/27').length === 1, 'een taxibaan die op een andere eindigt, deelt daar een knoop', `${shared('B', 'A').length}/${shared('B', '09/27').length}`);
  check(shared('C', 'A').length === 1 && shared('C', '09/27').length === 1, 'twee lijnen die kruisen delen de knoop op het kruispunt');
  const cross = nodes.get(shared('C', 'A')[0]);
  check(metres(cross, at(1400, 200)) < 0.01, 'en die ligt op het kruispunt', metres(cross, at(1400, 200)).toFixed(3));
  check(shared('C', 'D').length === 1, 'dezelfde knoop uit twee tegels (0,8 m uit elkaar) is één knoop');
  check(named('A').nodes.length === 4, 'de doorgaande baan krijgt alleen de knopen erbij waar iets aansluit', `${named('A').nodes.length}`);
  const stands = ways.filter((w) => w.tags.aeroway === 'parking_position');
  check(stands.length === 3, 'drie gates aan het platform worden drie opstelplaatsen', `${stands.length}`);
  const a2 = stands.find((w) => w.tags.ref === 'A2');
  const [stop, lead] = a2.nodes.map((id) => nodes.get(id));
  check(Math.abs(metres(stop, at(1200, 430)) - 28) < 0.5 && metres(stop, at(1200, 330)) < 72.5, 'het neuswiel stopt 28 m voor de deur, naar de taxibaan toe', metres(stop, at(1200, 430)).toFixed(1));
  check(metres(lead, at(1200, 430)) > metres(stop, at(1200, 430)) + 15, 'en de lijn loopt van daar naar buiten');
  // A pier: a long straight taxiway in front of it without a node for 900 m,
  // and behind the building one that has a node close by.
  const pier = stitch({ elements: [
    way('taxiway', [[-900, 0], [900, 0]], 'V'),
    way('taxiway', [[-60, 260], [0, 250], [60, 260]], 'W'),
    gate(0, 100, 'P1'),
  ] });
  const spots = new Map(pier.elements.filter((e) => e.type === 'node').map((e) => [e.id, e]));
  const front = pier.elements.find((e) => e.tags?.ref === 'V').nodes.map((id) => spots.get(id));
  check(front.some((p) => metres(p, at(0, 0)) < 0.5), 'de taxibaan voor een gate krijgt daar een knoop, om naartoe te staan en over weg te rijden', `${front.length} knopen`);
  const far = data.elements.filter((e) => e.type === 'node' && e.tags?.aeroway === 'gate');
  check(far.length === 1 && far[0].tags.ref === 'Z9', 'een gate zonder taxibaan binnen 500 m blijft een punt');
  check(data.standIn === true && stitch({ elements: [] }).elements.length === 0, 'niets erin is niets eruit');
}

console.log('De tegels: gates komen mee als erom gevraagd wordt');
{
  // A tile encoder, just enough for the `aeroway` layer: lines and points.
  const varint = (n) => { const out = []; while (n > 127) { out.push((n % 128) | 128); n = Math.floor(n / 128); } out.push(n); return out; };
  const sub = (f, body) => [...varint(f * 8 + 2), ...varint(body.length), ...body];
  const text = (value) => [...new TextEncoder().encode(value)];
  const zig = (n) => varint(n < 0 ? -2 * n - 1 : 2 * n);
  const E = 4096;
  const encode = (features) => {
    const values = [];
    const body = [];
    for (const { kind, ref, line, point } of features) {
      const tags = [];
      for (const [k, v] of [kind, ref].entries()) {
        if (!v) continue;
        tags.push(...varint(k), ...varint(values.length));
        values.push(v);
      }
      let [x, y] = [0, 0];
      const step = ([u, v]) => { const out = [...zig(u - x), ...zig(v - y)]; [x, y] = [u, v]; return out; };
      const geometry = point ? [...varint(9), ...step(point)]
        : [...varint(9), ...step(line[0]), ...varint((line.length - 1) * 8 + 2), ...line.slice(1).flatMap(step)];
      body.push(...sub(2, [...sub(2, tags), ...varint(24), ...varint(point ? 1 : 2), ...sub(4, geometry)]));
    }
    return new Uint8Array(sub(3, [...sub(1, text('aeroway')), ...body,
      ...['class', 'ref'].flatMap((k) => sub(3, text(k))), ...values.flatMap((v) => sub(4, sub(1, text(v)))), ...varint(40), ...varint(E)]));
  };
  const tile = tileAt(45.02, 5.005, 14);
  const bytes = encode([
    { kind: 'runway', ref: '09/27', line: [[500, 2000], [3500, 2000]] },
    { kind: 'taxiway', ref: 'A', line: [[500, 2200], [3500, 2200]] },
    { kind: 'taxiway', ref: 'B', line: [[2000, 2000], [2000, 2200]] },
    { kind: 'gate', ref: '7', point: [2000, 2350] },
    { kind: 'gate', ref: '8', point: [-30, 2350] }, // in the buffer: the neighbour's
  ]);
  const tiles = [{ ...tile, bytes }];
  const plain = aerowaysFromTiles(tiles);
  check(plain.elements.every((e) => e.type !== 'node'), 'de verharding krijgt geen gates, zoals het was');
  const withGates = aerowaysFromTiles(tiles, null, { gates: true });
  const doors = withGates.elements.filter((e) => e.type === 'node');
  const [lon, lat] = tileToLonLat(tile.z, tile.x, tile.y, 2000, 2350, E);
  check(doors.length === 1 && doors[0].tags.aeroway === 'gate' && doors[0].tags.ref === '7'
    && Math.abs(doors[0].lat - lat) < 1e-9 && Math.abs(doors[0].lon - lon) < 1e-9, 'één gate, op zijn plaats en met zijn naam; die in de rand is van de buurtegel', JSON.stringify(doors.map((d) => d.tags)));
  let asked = null;
  const fromTiles = createGroundTiles({ tiles: async (box) => { asked = box; return withGates; } });
  const got = await fromTiles(lat, lon);
  check(got.elements.some((e) => e.tags?.aeroway === 'parking_position') && asked.length === 4, 'en van tegel tot antwoord in de vorm van Overpass');
  let why = null;
  await createGroundTiles({ tiles: async () => ({ elements: [way('runway', [[0, 0], [900, 0]])] }) })(lat, lon).catch((error) => { why = error; });
  check(why !== null, 'tegels zonder één taxibaan zijn geen antwoord');
}

console.log('Hoeveel tegels');
for (const lat of [0, 52, 64, 78]) {
  const [s, w, n, e] = tileBox(lat, 5);
  const a = tileAt(n, w, 14);
  const b = tileAt(s, e, 14);
  const count = (b.x - a.x + 1) * (b.y - a.y + 1);
  const halfM = ((n - s) / 2) * M;
  check(count <= MOST_TILES && halfM >= 1200, `op ${lat}° breedte: ${count} tegels, ${Math.round(halfM)} m rondom`);
}

console.log('Wie er gevraagd wordt, en wanneer');
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const overpassAnswer = () => {
  // What Overpass itself gives for the same field: shared nodes, and a
  // mapped parking position the tiles do not have.
  const fromLines = stitch(field());
  const first = fromLines.elements.find((e) => e.type === 'node');
  return { elements: [...fromLines.elements, { type: 'node', id: 90001, ...at(900, 400), tags: { aeroway: 'parking_position', ref: 'R1' } }, { ...first, id: 90002 }] };
};
{
  let tilesAsked = 0;
  let overpassAsked = 0;
  const tiles = async () => { tilesAsked += 1; return stitch(field()); };
  const reset = (more) => { tilesAsked = 0; overpassAsked = 0; groundSources({ tiles, waitMs: 40, againMs: 300000, now: () => Date.now(), ...more }); };
  const down = async () => { overpassAsked += 1; throw new Error('HTTP 504'); };

  // Overpass says no.
  reset({ overpass: down });
  const stood = await groundAt(AT.lat, AT.lon);
  check(stood.standIn === true && stood.taxiways === 4 && stood.stands.length === 4, 'Overpass weigert: het veld komt uit de tegels', `${stood.taxiways} taxibanen, ${stood.stands.length} plaatsen`);
  check(stood.stands.filter((s) => s.nose && Number.isFinite(s.heading)).length === 3, 'drie plaatsen met een neuswielstop en een richting');
  check(Math.abs(stood.stands.find((s) => s.ref === 'A2').heading - 180) < 1, 'de weg naar buiten wijst naar de taxibaan (zuid)', `${stood.stands.find((s) => s.ref === 'A2').heading}`);
  // A route from the runway to a stand exists: the far west end of the
  // runway to the node D ends on, by B, A and C.
  const idAt = (p) => [...stood.nodes].sort((a, b) => metres(a[1], p) - metres(b[1], p))[0][0];
  const { cost } = dijkstra(stood, idAt(at(-1500, 0)));
  const reach = cost.get(idAt(at(1000, 330)));
  check(Number.isFinite(reach) && reach > 3000 && reach < 4000, 'van de baan naar het platform is een route over de taxibanen', `${Math.round(reach ?? NaN)} m`);
  check(!groundKnown(AT.lat, AT.lon) && !groundBusy(AT.lat, AT.lon), 'een plaatsvervanger telt niet als "bekend", en er hangt niets meer');
  await groundAt(AT.lat, AT.lon);
  await groundAt(AT.lat + 0.004, AT.lon);
  check(overpassAsked === 1 && tilesAsked === 1, 'wie daarna vraagt krijgt hem meteen: Overpass niet nog eens, de tegels ook niet', `${overpassAsked}/${tilesAsked}`);

  // Five minutes later Overpass is asked again.
  let clock = Date.now();
  reset({ overpass: down, now: () => clock });
  await groundAt(AT.lat, AT.lon);
  clock += 200000;
  await groundAt(AT.lat, AT.lon);
  check(overpassAsked === 1, 'binnen vijf minuten wordt Overpass niet opnieuw gevraagd', `${overpassAsked}`);
  clock += 101000;
  await groundAt(AT.lat, AT.lon);
  check(overpassAsked === 2, 'na vijf minuten wel', `${overpassAsked}`);

  // Overpass answers at once: no tile is fetched.
  reset({ overpass: async () => { overpassAsked += 1; return overpassAnswer(); } });
  const real = await groundAt(AT.lat, AT.lon);
  await wait(80);
  check(!real.standIn && real.stands.some((s) => s.ref === 'R1') && tilesAsked === 0, 'Overpass antwoordt meteen: zijn antwoord, en geen tegel gevraagd', `${tilesAsked}`);
  check(groundKnown(AT.lat, AT.lon), 'en dat is bekend');

  // Overpass is slow: the tiles after a while, Overpass's own answer later.
  let release = null;
  reset({ overpass: () => { overpassAsked += 1; return new Promise((done) => { release = () => done(overpassAnswer()); }); } });
  const t0 = Date.now();
  const first = await groundAt(AT.lat, AT.lon);
  const took = Date.now() - t0;
  check(first.standIn === true && took >= 35 && took < 1000, 'Overpass is traag: na de wachttijd de tegels', `${took} ms`);
  check(groundBusy(AT.lat, AT.lon), 'en Overpass mag afmaken');
  release();
  await wait(10);
  const second = await groundAt(AT.lat, AT.lon);
  check(!second.standIn && second.stands.some((s) => s.ref === 'R1') && overpassAsked === 1 && !groundBusy(AT.lat, AT.lon), 'wie daarna vraagt krijgt het antwoord van Overpass');

  // The same pier through ground.js: which way the aeroplane faces.
  reset({ overpass: down, tiles: async () => stitch({ elements: [
    way('taxiway', [[-900, 0], [900, 0]], 'V'), way('taxiway', [[-60, 160], [0, 150], [60, 160]], 'W'), gate(0, 70, 'P1'),
  ] }) });
  const [p1] = (await groundAt(AT.lat, AT.lon)).stands;
  check(Math.abs(p1.heading - 180) < 1, 'aan een pier wijst de weg naar buiten naar de taxibaan ervoor, niet naar die erachter', `${p1.heading}`);

  // A gate 35 m from the line onto its stand: still clear of the door, and nose in.
  reset({ overpass: down, tiles: async () => stitch({ elements: [way('taxiway', [[-900, 0], [900, 0]], 'V'), gate(0, 35, 'P2')] }) });
  const [p2] = (await groundAt(AT.lat, AT.lon)).stands;
  check(metres(p2, at(0, 35)) > 27 && Math.abs(p2.heading - 180) < 1, 'dicht op de taxibaan blijft de neus ook uit de deur', `${metres(p2, at(0, 35)).toFixed(1)} m, ${p2.heading}`);

  // Neither answers.
  reset({ overpass: down, tiles: async () => { tilesAsked += 1; throw new Error('offline'); } });
  let why = null;
  await groundAt(AT.lat, AT.lon).catch((error) => { why = error; });
  check(why?.message === 'HTTP 504' && !groundBusy(AT.lat, AT.lon), 'geen van beide: de fout van Overpass, zoals het was', why?.message);

  // The dice fetch ahead and want Overpass or nothing.
  reset({ overpass: down });
  why = null;
  await groundAt(AT.lat, AT.lon, { standIn: false }).catch((error) => { why = error; });
  check(why?.message === 'HTTP 504' && tilesAsked === 0, 'vooruit ophalen (dobbelsteen) vraagt geen tegels', `${tilesAsked}`);
}

console.log('En er rijdt weer iets');
{
  groundSources({ overpass: async () => { throw new Error('HTTP 504'); }, tiles: async () => stitch(field()), waitMs: 40 });
  const graph = await groundAt(AT.lat, AT.lon);
  const end = (low) => ({
    ident: 'TEST', name: 'Test', runway: low ? '09' : '27', pair: 0, low, slopePct: null,
    ...at(low ? -1500 : 1500, 0), course: low ? 90 : 270, elevFt: 0, lengthM: 3000, widthM: 45, displacedM: 0,
  });
  let n = 0;
  const made = createAerodrome({
    landing: end(true), departures: [end(true)], graph, perHour: 30, parked: 3,
    // Every stand is taken to begin with: a fixed draw, so the test is the same twice.
    random: () => 0.25,
    name: () => ({ sign: `T${n += 1}`, airline: 'x', type: '320' }), ends: [end(true), end(false)],
  });
  check(made.stands.length >= 2, 'het vliegveld heeft plaatsen waar toestellen heen en vandaan kunnen', `${made.stands.length}`);
  check(made.stands.filter((s) => s.canArrive).length >= 2, 'en een lander komt er vanaf de baan', `${made.stands.filter((s) => s.canArrive).length}`);
  check(made.crafts.length >= 2, 'er staat meteen iemand', `${made.crafts.length}`);
  const none = createAerodrome({ landing: end(true), departures: [end(true)], graph: null, perHour: 30, parked: 3, name: () => ({ sign: 'X', airline: 'x', type: '320' }), ends: [] });
  check(none.stands.length === 0 && none.crafts.length === 0, 'zonder antwoord was dat niemand (zoals het was)');
}

console.log(bad ? `\n${bad} FOUT` : '\nalles goed');
process.exit(bad ? 1 : 0);
