// Is the other traffic the traffic a place really has? Counted, not looked at.
//
//   node scripts/test-traffic.mjs            (part of npm run test:veld)
//
// No network and no browser: the route table and the airport index are in
// public/airports/, and movements.js and aerodrome.js have no Cesium in them.
//
// Five fields that are nothing alike — Schiphol, Lilongwe, Denver, Haneda and
// the grass at Hoogeveen — and for each: how many movements in a day against
// what the airport reports, how the day is shaped, which types and airlines,
// from which directions, which runway the wind gives, and a day of the field
// flown to see that the simulation delivers the rate it was asked for. Then
// the sky between fields: how full it is by hour, the semicircle rule, the
// climb and descent, and how often two aeroplanes at cruise are closer than
// a controller would let them be.
import { readFileSync } from 'node:fs';

const M = await import('../src/fly/movements.js');
const { createAerodrome, handling, offset, piston, spanOf } = await import('../src/fly/aerodrome.js');
const { PROP, propScale } = await import('../src/fly/airframes.js');
const { windRunways } = await import('../src/fly/approach.js');
const { metres } = await import('../src/fly/ground.js');

let bad = 0;
const check = (what, ok, detail = '') => { if (!ok) bad += 1; console.log(`${ok ? '  ok ' : '  XX '} ${what}${detail ? ` — ${detail}` : ''}`); };
const pct = (x) => `${Math.round(x * 100)} %`;
function seeded(n) { let s = n; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

const table = JSON.parse(readFileSync('public/airports/routes.json', 'utf8'));
const raw = JSON.parse(readFileSync('public/airports/index.json', 'utf8'));
function field(ident) {
  const [id, name, lat, lon, elevationFt, country, rows] = raw.airports.find(([code]) => code === ident);
  const runways = rows.map(([leLat, leLon, heLat, heLon, lengthFt, widthFt, surface, leId, heId, leDisp, heDisp, leElev, heElev]) => (
    { leLat, leLon, heLat, heLon, lengthFt, widthFt, surface, leId, heId, leDisplacedFt: leDisp ?? 0, heDisplacedFt: heDisp ?? 0, leElevationFt: leElev, heElevationFt: heElev }));
  return { ident: id, name, lat, lon, elevationFt, country, runways };
}

// Movements a year in 2019, rounded, as the airports and their operators
// report them; Lilongwe's is an estimate from its timetable. What the fit in
// movements.js was made against.
const REAL = {
  KATL: 904e3, KORD: 920e3, KDFW: 720e3, KDEN: 631e3, KLAX: 691e3, KSEA: 438e3, EGLL: 476e3, EGKK: 285e3,
  LFPG: 498e3, EHAM: 497e3, EDDF: 514e3, EDDM: 417e3, EBBR: 235e3, LSZH: 275e3, LOWW: 266e3, LPPT: 218e3,
  LEMD: 426e3, LEBL: 344e3, RJTT: 458e3, RJAA: 264e3, WSSS: 382e3, OMDB: 373e3, VIDP: 480e3, YSSY: 330e3,
  SBGR: 290e3, FAOR: 200e3, HKJK: 95e3, HAAB: 120e3, FWKI: 9e3,
};

console.log('Movements a day, model against the airport');
{
  const logs = [];
  for (const [ident, year] of Object.entries(REAL)) {
    const got = M.fieldTraffic(table, field(ident)).daily;
    const real = year / 365;
    logs.push(Math.log(got / real));
    if (['EHAM', 'FWKI', 'KDEN', 'RJTT'].includes(ident) || Math.abs(Math.log(got / real)) > 0.4) {
      console.log(`       ${ident} ${String(Math.round(got)).padStart(5)} against ${String(Math.round(real)).padStart(5)}`);
    }
  }
  const mean = logs.reduce((a, b) => a + b, 0) / logs.length;
  const sd = Math.sqrt(logs.reduce((a, b) => a + (b - mean) ** 2, 0) / logs.length);
  const worst = Math.max(...logs.map(Math.abs));
  check(`${logs.length} airports, spread ${(sd * 100).toFixed(0)} % in log, no bias`, sd < 0.26 && Math.abs(mean) < 0.1, `mean ${mean.toFixed(3)}`);
  check('none of them off by more than a factor 1.8', worst < Math.log(1.8), `worst ${Math.exp(worst).toFixed(2)}×`);
}

const FIELDS = [
  { ident: 'EHAM', real: 1362, top: ['KLM'] },
  { ident: 'FWKI', real: 25, top: ['ETH', 'KQA', 'SAA', 'MAW', 'RWD', 'PFZ', 'LNK'] },
  { ident: 'KDEN', real: 1729, top: ['UAL', 'SWA', 'FFT', 'SKW'] },
  { ident: 'RJTT', real: 1255, top: ['JAL', 'ANA'] },
  { ident: 'EHHO', real: null, top: [] },
];

for (const spec of FIELDS) {
  const f = field(spec.ident);
  const busy = M.fieldTraffic(table, f);
  console.log(`\n${f.ident} ${f.name}`);
  const hours = Array.from({ length: 24 }, (_, h) => M.perHour(busy, h + 0.5));
  const peak = Math.max(...hours);
  console.log(`       ${Math.round(busy.daily)} a day (${Math.round(busy.airline)} airline, ${Math.round(busy.light)} light), ${busy.routes.length} routes; `
    + `an hour at 03 ${hours[3].toFixed(1)}, 09 ${hours[9].toFixed(1)}, 15 ${hours[15].toFixed(1)}, 23 ${hours[23].toFixed(1)}`);
  if (spec.real) check('a day within a factor 1.6 of the airport\'s own count', Math.abs(Math.log(busy.daily / spec.real)) < Math.log(1.6), `${Math.round(busy.daily)} against ${spec.real}`);
  else check('a grass field: no airline, a handful of light aircraft a day', busy.airline === 0 && busy.light > 0 && busy.light <= 20, `${busy.light}`);
  check('the night is quiet', hours[3] < peak * 0.06, `${hours[3].toFixed(2)} against a peak of ${peak.toFixed(1)}`);

  // How many stand on the apron: more where more lands, most at night, and
  // never more than the day brings in.
  const noon = M.onStands(busy, 12); const small = M.onStands(busy, 3);
  console.log(`       on the stands at 03 ${Math.round(small)}, 07 ${Math.round(M.onStands(busy, 7))}, 12 ${Math.round(noon)}, 22 ${Math.round(M.onStands(busy, 22))}`);
  if (spec.real) {
    check('the apron holds one to three hours of arrivals at noon', noon >= busy.airline / 2 * 0.055 && noon - M.lightOutside(busy) <= busy.airline / 2 * 0.2, `${Math.round(noon)} of ${Math.round(busy.airline / 2)} arrivals a day`);
    check('and is fullest in the night', small >= noon && small - M.lightOutside(busy) <= busy.airline / 2 * 0.25, `${Math.round(small)} against ${Math.round(noon)}`);
    let jump = 0;
    for (let h = 0; h < 24; h += 0.25) jump = Math.max(jump, Math.abs(M.onStands(busy, h + 0.25) - M.onStands(busy, h)) / noon);
    check('without a jump from one quarter of an hour to the next', jump < 0.12, pct(jump));
  } else check('a grass field has three outside the hangar', noon === 3 && small === 3);

  // Who: types and airlines, each as often as the timetable has them.
  if (busy.routes.length) {
    const kinds = {}; const airlines = {}; const sectors = new Array(8).fill(0);
    const N = 4000;
    for (let i = 0; i < N; i += 1) {
      const { route } = M.pickRoute(busy, (i + 0.5) / N);
      const kind = M.kindOf(table.equipment[route[3]]);
      kinds[kind] = (kinds[kind] ?? 0) + 1;
      const icao = table.airlines[route[0]][0];
      airlines[icao] = (airlines[icao] ?? 0) + 1;
      const other = table.airports[route[1] === busy.at ? route[2] : route[1]];
      sectors[Math.floor(M.courseDeg(f.lat, f.lon, other[1], other[2]) / 45) % 8] += 1;
    }
    const top = Object.entries(airlines).sort((a, b) => b[1] - a[1]).slice(0, 4);
    console.log(`       types ${Object.entries(kinds).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${pct(v / N)}`).join(', ')}`);
    console.log(`       airlines ${top.map(([k, v]) => `${k} ${pct(v / N)}`).join(', ')}`);
    console.log(`       from N NE E SE S SW W NW: ${sectors.map((v) => pct(v / N)).join(' ')}`);
    check('the biggest airline is the one that lives here', spec.top.includes(top[0][0]), top[0][0]);
    check('no light aircraft in an airline\'s timetable', !kinds.light);
  }
  // A registration from the country the field is in.
  const reg = M.registration(f.country, 7);
  check('a light aircraft is registered here', f.country !== 'NL' || reg.startsWith('PH-'), reg);

  // The runway the wind gives: the end with the most headwind, from all four sides.
  let right = 0;
  for (const windDeg of [0, 90, 180, 270]) {
    const ends = windRunways(f, { windDeg, windKt: 15 }, 0).filter((e) => e.usable);
    const off = Math.abs(((((ends[0].end.course - windDeg) % 360) + 540) % 360) - 180);
    if (off <= 90) right += 1;
  }
  check('the wind picks a runway into it from every side', right === 4, `${right} of 4`);

  // A day of it flown, on a drawn field, from local midnight: does the
  // simulation deliver what it was asked for, hour by hour?
  const drawnField = drawn();
  let clock = 0;
  const startUtc = (0 - f.lon / 15) * 3600; // local midnight, as the sun has it
  const rate = (ahead = 0) => Math.min(44, M.perHour(busy, M.localHour(f.lon, startUtc + clock + ahead)));
  const byHour = new Array(24).fill(0);
  let n = 0;
  const sim = createAerodrome({
    ...drawnField, perHour: rate, parked: Math.min(22, Math.round(M.onStands(busy, 0))),
    random: seeded(11), name: () => ({ sign: `T${(n += 1)}`, type: busy.routes.length ? 'A320' : 'CNA' }),
    say: (kind) => { if (kind === 'inbound' || kind === 'airborne') byHour[Math.floor(clock / 3600) % 24] += 1; },
  });
  while (clock < 86400) { sim.update(5, null); clock += 5; }
  const asked = hours.reduce((sum, v) => sum + Math.min(44, v), 0);
  const flown = byHour.reduce((a, b) => a + b, 0);
  const night = byHour.slice(0, 5).reduce((a, b) => a + b, 0);
  const askedNight = hours.slice(0, 5).reduce((sum, v) => sum + Math.min(44, v), 0);
  console.log(`       flown in a day ${flown} (asked ${Math.round(asked)}), 00-05 ${night}, by hour ${byHour.join(' ')}`);
  // The drawn field has ten stands, which caps a hub; below that it should deliver.
  if (asked < 300) check('a day flown delivers the rate', Math.abs(flown - asked) <= Math.max(6, asked * 0.25), `${flown} of ${Math.round(asked)}`);
  // Denver at midnight is not quiet in real life either; what matters is that
  // the night flown is the night asked for, and not the day.
  check('and the night flown is the night asked for', night <= askedNight * 1.5 + 3, `${night} flown, ${askedNight.toFixed(1)} asked`);
}

// --- Light aircraft beside the airlines -------------------------------------

// One airline route used to take every light aircraft away from a field.
// Against the FAA's own counts (Terminal Area Forecast, 2019, itinerant and
// local general aviation a day): every 27th airport by code of those with
// more than five airline movements a day here, so nobody chose them.
console.log('\nLight aircraft at fields that have airlines');
{
  const FAA = { KABE: 175, KBHB: 49, KCLL: 90, KEKO: 41, KGNV: 150, KILG: 107, KLGA: 13, KMSO: 63, KPHL: 40, KRSW: 20, KSPI: 45, KWRL: 6 };
  const model = Object.keys(FAA).map((ident) => M.fieldTraffic(table, field(ident)));
  const middle = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
  const [got, real] = [middle(model.map((b) => b.light)), middle(Object.values(FAA))];
  check('as many as the FAA counts, within a factor two in the middle', got > real / 2 && got < real * 2, `${Math.round(got)} a day against ${real}`);

  const teb = field('KTEB'); const busy = M.fieldTraffic(table, teb);
  const alone = M.fieldTraffic(table, { ...teb, ident: 'none' });
  check('a couple of airliners a day do not make a field quieter', busy.daily >= alone.daily, `Teterboro ${Math.round(busy.airline)} airline, ${Math.round(busy.light)} light; ${alone.daily} without a route`);
  const ams = field('EHAM'); const hub = M.fieldTraffic(table, ams);
  check('a hub stays the airlines\'', M.lightShare(hub, 14) > 0 && M.lightShare(hub, 14) < 0.08, pct(M.lightShare(hub, 14)));
  check('nobody flies one at night', M.lightShare(busy, 2) === 0 && M.lightShare(hub, 2) === 0);
  const props = (b, f) => Array.from({ length: 100 }, (_, i) => M.lightType(b, f, i / 100)).filter((t) => t === 'CNA').length;
  // Where nobody counted: what is based at the FAA's long runways, one jet in
  // ten without airlines and all of them at a hub. Every one used to be a jet
  // on a long runway without airlines, and half of them beside the first airliner.
  const long = { ident: 'none', country: 'US', runways: [{ lengthFt: 8000, surface: 'hard' }] };
  const short = { ident: 'none', country: 'US', runways: [{ lengthFt: 3000, surface: 'hard' }] };
  check('with a propeller at a small field, business jets at a hub', props(busy, teb) > 80 && props(busy, teb) <= 90 && props(hub, ams) === 0, `${props(busy, teb)} % and ${props(hub, ams)} %`);
  check('a long runway without airlines is not all business jets', props(M.fieldTraffic(table, long), long) === 90 && props(M.fieldTraffic(table, short), short) === 100);

  // Flown together, on the drawn field with a light aircraft's apron: they
  // stand on it, the runway stays one aeroplane's, and nobody is run down.
  const made = drawn();
  made.graph.stands.forEach((s, i) => { s.pitch = i < 5 ? 42 : 20; });
  const types = ['320', 'CNA', 'E90', 'CNJ'];
  const random = seeded(977); let n = 0; let two = 0; let close = 0; let wrong = 0; let down = 0; let up = 0;
  const landed = new Set();
  const sim = createAerodrome({
    ...made, perHour: 16, parked: 5, random: seeded(71993713), name: () => ({ sign: `M${(n += 1)}`, type: types[Math.floor(random() * 4)] }),
    say: (kind, c) => { if (kind === 'vacated') { down += 1; landed.add(c.type); } if (kind === 'airborne') up += 1; },
  });
  for (let t = 0; t < 6 * 3600; t += 1) {
    sim.update(1);
    if (sim.crafts.filter((c) => ['landing', 'takeoff', 'ready'].includes(c.phase) && c.alt < 3).length > 1) two += 1;
    const air = sim.crafts.filter((c) => c.alt > 30);
    for (let i = 0; i < air.length; i += 1) for (let j = i + 1; j < air.length; j += 1) if (metres(air[i], air[j]) < 2400 && Math.abs(air[i].alt - air[j].alt) < 150) close += 1;
    const free = sim.stands.some((s) => !s.taken && s.at.pitch === 20);
    for (const c of sim.crafts) if (t === 0 && free && c.phase === 'parked' && c.type.startsWith('CN') && c.stand.at.pitch !== 20) wrong += 1;
  }
  check('six hours of both on one runway: never two on it', two === 0, `${two} s, ${down} landings of ${[...landed].join(' ')}, ${up} take-offs`);
  check('both kinds land and leave', landed.size === 4 && down > 30 && up > 30);
  check('nobody close in the air', close < 90, `${close} s`);
  check('light aircraft begin on the small stands', wrong === 0, `${wrong}`);
}

// --- Light aircraft where somebody counts them ------------------------------

// public/airports/lightcounts.json (scripts/build-lightcounts.mjs): the FAA's
// own count of general aviation and air taxi at some 3,200 American airports.
console.log('\nLight aircraft where they are counted');
{
  const counts = JSON.parse(readFileSync('public/airports/lightcounts.json', 'utf8'));
  const idents = Object.keys(counts.airports);
  const known = new Map(raw.airports.map((row) => [row[0], row]));
  const strange = idents.filter((id) => {
    const [ga, taxi, jets, local] = counts.airports[id];
    return !known.has(id) || !['US', 'PR', 'VI', 'GU', 'MP', 'AS'].includes(known.get(id)[5])
      || ![ga, taxi, jets, local].every(Number.isInteger) || ga < 0 || ga > 3000 || taxi < 0 || taxi > 3000 || jets < -1 || jets > 100 || local < 0 || local > 100;
  });
  check('the counts are of fields the index has, in America, and are counts', idents.length > 3000 && strange.length === 0, `${idents.length} fields, ${strange.length} strange: ${strange.slice(0, 5).join(' ')}`);

  // What the one figure per kind of field made of them, and what is flown now.
  const with_ = (ident) => M.fieldTraffic(table, field(ident), counts.airports[ident]);
  let near = 0; let third = 0; let rule = 0; let real = 0;
  for (const ident of idents) {
    const [was, now] = [M.fieldTraffic(table, field(ident)).light, with_(ident).light];
    rule += was; real += now;
    if (was > now / 2 && was < now * 2) near += 1;
    if (was * 3 <= now) third += 1;
  }
  console.log(`       the rule alone: ${Math.round(rule)} a day at these fields against ${Math.round(real)} counted; within a factor two at ${pct(near / idents.length)}, a third or less at ${pct(third / idents.length)}`);
  check('the rule for the rest of the world is not far off in the middle', near / idents.length > 0.35 && rule / real > 0.3 && rule / real < 1.5);

  const [vny, teb, pao, lga, atl] = ['KVNY', 'KTEB', 'KPAO', 'KLGA', 'KATL'].map(with_);
  const said = (b, ident) => `${Math.round(b.light)} a day, ${pct(M.jetShare(b, field(ident)))} jets`;
  check('Van Nuys is one of the busiest fields there is, and half of it has a propeller', vny.light > 600 && M.jetShare(vny, field('KVNY')) > 0.3 && M.jetShare(vny, field('KVNY')) < 0.7, said(vny, 'KVNY'));
  check('Teterboro has its business jets, the ones for hire too', teb.light > 350 && M.jetShare(teb, field('KTEB')) > 0.7, said(teb, 'KTEB'));
  check('Palo Alto is a short runway full of Cessnas', pao.light > 300 && M.jetShare(pao, field('KPAO')) < 0.05, said(pao, 'KPAO'));
  // The FAA counts the regional airlines as air taxi; the route table flies them already.
  check('a hub\'s air taxi is its airlines and is not flown twice', lga.light < 40 && atl.light < 40 && atl.airline === M.fieldTraffic(table, field('KATL')).airline, `LaGuardia ${Math.round(lga.light)}, Atlanta ${Math.round(atl.light)}`);
  check('and what calls at a hub with nothing based there is a jet', M.lightType(atl, field('KATL'), 0.5) === 'CNJ');
  check('a field without a count is flown as it was', M.fieldTraffic(table, field('EHHO')).light === 10 && M.fieldTraffic(table, field('EHHO')).counted === false);
  // Offutt's row is all noughts: not reported, so the rule, and not a dead field.
  check('a row without a movement in it is no count', counts.airports.KOFF.slice(0, 2).join() === '0,0' && with_('KOFF').light === 40 && !with_('KOFF').counted);
  // Lake Hood's gravel has jets on its books, and none can use it.
  check('no jets off gravel or a runway too short for one', counts.airports.Z41[2] >= 0 && with_('Z41').jets > 0 && M.jetShare(with_('Z41'), field('Z41')) === 0 && M.jetShare(with_('5NK'), field('5NK')) === 0 && M.jetShare(with_('KSNA'), field('KSNA')) > 0.1);
  const peak = (b) => M.perHour(b, 11);
  check('so the tower there is asked for as many as it can fly at noon, not for one aeroplane in a quarter of an hour', peak(vny) === M.MOST_LIGHT + M.MOST_LOCAL && peak(pao) > M.MOST_LIGHT + 10 && Math.abs(peak(teb) - M.MOST_LIGHT) < 0.5 && peak(M.fieldTraffic(table, field('KVNY'))) < 6,
    `Van Nuys ${Math.round(peak(vny))} an hour against ${peak(M.fieldTraffic(table, field('KVNY'))).toFixed(1)}, Palo Alto ${Math.round(peak(pao))}, Teterboro ${Math.round(peak(teb))}`);

  // Circuits: the count says how much of a field's general aviation is local.
  const odds = (b, ident) => M.circuitOdds(b, field(ident));
  check('half of Van Nuys and most of Palo Alto never leaves the circuit; at Teterboro and Atlanta nobody flies one', vny.local > 0.4 && vny.local < 0.65 && pao.local > 0.55 && teb.local === 0 && atl.local === 0 && odds(teb, 'KTEB') === 0 && odds(atl, 'KATL') === 0,
    `local: Van Nuys ${pct(vny.local)}, Palo Alto ${pct(pao.local)}, Teterboro ${pct(teb.local)}`);
  const [hoogeveen, schiphol, groningen] = ['EHHO', 'EHAM', 'EHGG'].map((ident) => M.fieldTraffic(table, field(ident)));
  check('where nobody counted: half at a field without airlines, none at a hub', hoogeveen.local === 0.5 && schiphol.local === 0 && groningen.local > 0.4, `Hoogeveen ${pct(hoogeveen.local)}, Groningen ${pct(groningen.local)}, Schiphol ${pct(schiphol.local)}`);
  // Two to six touch-and-goes are ten movements on average against two.
  check('so one propeller in six that leaves its stand there stays in the circuit', Math.abs(odds(hoogeveen, 'EHHO') - 1 / 6) < 1e-9 && odds(schiphol, 'EHAM') === 0 && odds(pao, 'KPAO') > 0.2 && odds(pao, 'KPAO') < 0.35 && odds(vny, 'KVNY') > odds(hoogeveen, 'EHHO'),
    `Hoogeveen ${odds(hoogeveen, 'EHHO').toFixed(2)}, Palo Alto ${odds(pao, 'KPAO').toFixed(2)}, Van Nuys ${odds(vny, 'KVNY').toFixed(2)} of its propellers`);
  check('a count without that column is flown by the rule', M.fieldTraffic(table, field('KPAO'), counts.airports.KPAO.slice(0, 3)).local === 0.5);

  // Standing outside: one for every four movements a day, thirty at most.
  const grass = M.fieldTraffic(table, field('EHHO'));
  const paved = M.fieldTraffic(table, { ident: 'none', country: 'US', runways: [{ lengthFt: 3000, surface: 'hard' }] });
  check('a strip has three outside, a paved field six, Van Nuys an apron full', M.lightOutside(grass) === 3 && M.lightOutside(paved) === 6 && M.lightOutside(vny) === 30,
    `${M.lightOutside(grass)}, ${M.lightOutside(paved)}, ${M.lightOutside(vny)}`);
  const sna = with_('KSNA');
  check('beside airliners no more of them than there are small stands, or three', sna.airline > 0 && M.lightOutside(sna) === 30 && M.lightOutside(sna, 0) === 3 && M.lightOutside(sna, 12) === 12
    && Math.round(M.onStands(sna, 12) - M.onStands(sna, 12, 0)) === 27, `John Wayne: ${M.lightOutside(sna, 0)} with none, ${M.lightOutside(sna, 12)} with twelve`);

  // A field like that flown: nothing but light aircraft, as many as a field
  // is ever asked for, as many of them jets as Van Nuys has.
  const made = drawn();
  made.graph.stands.forEach((s) => { s.pitch = 20; });
  const random = seeded(4177); let n = 0; let two = 0; let nearest = Infinity; let down = 0; let up = 0;
  const sim = createAerodrome({
    ...made, perHour: M.MOST_LIGHT, parked: 8, random: seeded(90210), name: () => ({ sign: `N${(n += 1)}`, type: M.lightType(vny, field('KVNY'), random()) }),
    say: (kind) => { if (kind === 'vacated') down += 1; if (kind === 'airborne') up += 1; },
  });
  const hours = 4;
  for (let t = 0; t < hours * 3600; t += 1) {
    sim.update(1);
    if (sim.crafts.filter((c) => ['landing', 'takeoff', 'ready'].includes(c.phase) && c.alt < 3).length > 1) two += 1;
    const air = sim.crafts.filter((c) => c.alt > 30);
    for (let i = 0; i < air.length; i += 1) for (let j = i + 1; j < air.length; j += 1) if (Math.abs(air[i].alt - air[j].alt) < 100) nearest = Math.min(nearest, metres(air[i], air[j]));
  }
  // In a circuit a mile and a half long two light aircraft pass half a
  // kilometre apart and that is the circuit; three hundred metres is a fright.
  check('a busy field of light aircraft: the runway stays one aeroplane\'s, and nobody flies into anybody', two === 0 && nearest > 300, `${two} s two on it, nearest at one height ${Math.round(nearest)} m`);
  check('and something lands or leaves every few minutes', (down + up) / hours > 12, `${(down / hours).toFixed(1)} landings and ${(up / hours).toFixed(1)} take-offs an hour, asked for ${M.MOST_LIGHT} movements`);

  // The same field with its circuits (scripts/measure-circuits.mjs flies it):
  // what Van Nuys is asked for now, and a field nobody counted at its noon.
  const { fly, waits } = await import('./measure-circuits.mjs');
  const sum = (runs, key) => runs.reduce((a, r) => a + r[key], 0);
  const seeds = [1, 2, 3, 4];
  const ask = M.MOST_LIGHT + M.MOST_LOCAL;
  const without = seeds.map((seed) => fly({ perHour: ask, circuits: 0, seed, jets: 0.45 }));
  const busy = seeds.map((seed) => fly({ perHour: ask, circuits: M.circuitOdds(vny, field('KVNY')), seed, jets: 0.45 }));
  const counted = (runs) => sum(runs, 'movements') / runs.length;
  check('without circuits nobody touches and goes', sum(without, 'touches') === 0 && sum(without, 'left') === 0);
  check('with them a busy field has several in the circuit, and the tower counts a good many more movements', Math.max(...busy.map((r) => r.most)) >= 2 && sum(busy, 'touches') / 16 > 2.5 && counted(busy) > counted(without) * 1.12,
    `${counted(without).toFixed(1)} → ${counted(busy).toFixed(1)} movements an hour, ${(sum(busy, 'touches') / 16).toFixed(1)} of them touch-and-goes twice; up to ${Math.max(...busy.map((r) => r.most))} in the circuit`);
  check('the runway is still one aeroplane\'s, nobody in the circuit flies into anybody, jumps, or is low anywhere but on final', sum(busy, 'two') === 0 && Math.min(...busy.map((r) => r.nearestCircuit)) > 300 && sum(busy, 'jump') === 0 && sum(busy, 'low') === 0,
    `${sum(busy, 'two')} s two on it, nearest to one of them at its height ${Math.round(Math.min(...busy.map((r) => r.nearestCircuit)))} m, ${sum(busy, 'rounds')} sent round in 16 hours`);
  // Counted in kilometres, "on final" was three minutes of every Cessna in the
  // circuit: a median of 385 s here, and one in ten longer than twenty minutes.
  const { seconds, landedOn } = waits({ perHour: ask, circuits: 0.3, seeds: Array.from({ length: 40 }, (_, i) => i + 1), jets: 0.3 });
  check('and you at its holding point are given the runway in a few minutes, with nobody landing on you', seconds[20] < 210 && seconds[36] < 660 && landedOn === 0,
    `median ${seconds[20]} s, nine in ten within ${seconds[36]} s, longest ${seconds[39]} s; ${landedOn} landed on you`);
  // A quiet field: the same number of movements, some of them flown round and round.
  const quiet = seeds.map((seed) => fly({ perHour: 6, circuits: 1 / 6, seed, lengthM: 1000 }));
  const asBefore = seeds.map((seed) => fly({ perHour: 6, circuits: 0, seed, lengthM: 1000 }));
  check('a quiet field is no busier for it: as many movements, some of them round and round', sum(quiet, 'touches') > 0 && counted(quiet) < counted(asBefore) * 1.25 && counted(quiet) > counted(asBefore) * 0.8 && sum(quiet, 'two') === 0,
    `${counted(asBefore).toFixed(1)} → ${counted(quiet).toFixed(1)} an hour asked for 6, ${sum(quiet, 'touches')} touch-and-goes in 16 hours`);
}

// --- The sky between fields --------------------------------------------------

/** A runway, a parallel taxiway and ten stands, as in test-aerodrome.mjs. */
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

const RANGE_KM = 130;
/** What traffic.js would have in range here: every route, every flight. */
function sky(lat, lon) {
  const out = [];
  for (let i = 0; i < table.routes.length; i += 1) {
    const route = table.routes[i];
    const a = table.airports[route[1]];
    const b = table.airports[route[2]];
    const steps = Math.max(8, Math.min(64, Math.ceil(route[4] / 60)));
    let first = -1; let last = -1;
    for (let s = 0; s <= steps; s += 1) {
      const [pLat, pLon] = M.along(a[1], a[2], b[1], b[2], s / steps);
      if (M.distanceKm(lat, lon, pLat, pLon) > RANGE_KM) continue;
      if (first < 0) first = s;
      last = s;
    }
    if (first < 0) continue;
    const entry = M.routeSchedule(table, i);
    entry.window = [Math.max(entry.window[0], (first - 1) / steps), Math.min(entry.window[1], (last + 1) / steps)];
    if (entry.window[0] <= entry.window[1]) out.push(entry);
  }
  return out;
}

const DAY0 = Date.parse('2026-09-30T00:00:00Z') / 1000;
console.log('\nThe sky between fields');
for (const [name, lat, lon] of [['Schiphol', 52.31, 4.76], ['Lilongwe', -13.79, 33.78], ['Denver', 39.86, -104.67], ['Haneda', 35.55, 139.78], ['Hoogeveen', 52.73, 6.52], ['over Kassel at cruise', 51.3, 9.5]]) {
  const routes = sky(lat, lon);
  const counts = [];
  let wrongSide = 0; let level = 0; let near = 0; let steep = 0; let close = 0; let pairs = 0;
  for (let h = 0; h < 24; h += 1) {
    const now = DAY0 + (h - lon / 15) * 3600; // this local hour
    const here = [];
    for (const entry of routes) {
      for (const flight of M.flightsOn(table, entry, now)) {
        const w = M.flightState(table, flight);
        if (M.distanceKm(lat, lon, w.lat, w.lon) > RANGE_KM) continue;
        here.push({ flight, w });
        const a = table.airports[flight.route[1]]; const b = table.airports[flight.route[2]];
        if (Math.min(M.distanceKm(a[1], a[2], w.lat, w.lon), M.distanceKm(b[1], b[2], w.lat, w.lon)) < M.FIELD_KM - 1) near += 1;
        if (Math.abs(w.vsFt) > 4000) steep += 1;
        if (w.vsFt === 0) {
          level += 1;
          if ((Math.round(w.ft / 1000) % 2 === 1) !== (flight.course < 180)) wrongSide += 1;
        }
      }
    }
    counts.push(here.length);
    // Two level aeroplanes inside five miles and a thousand feet of each other.
    const cruising = here.filter((x) => x.w.vsFt === 0);
    for (let i = 0; i < cruising.length; i += 1) {
      for (let j = i + 1; j < cruising.length; j += 1) {
        pairs += 1;
        const a = cruising[i].w; const b = cruising[j].w;
        if (Math.abs(a.ft - b.ft) < 1000 && M.distanceKm(a.lat, a.lon, b.lat, b.lon) < 9.26) close += 1;
      }
    }
  }
  console.log(`  ${name}: in the air within 130 km by local hour ${counts.join(' ')}`);
  console.log(`       at cruise ${level}, on the wrong side of the semicircle ${wrongSide}; level pairs inside 5 NM and 1000 ft ${close} of ${pairs}`);
  check(`${name}: every level aeroplane on its side of the semicircle`, wrongSide === 0);
  check(`${name}: nobody drawn within ${M.FIELD_KM} km of its own field`, near === 0, `${near}`);
  check(`${name}: no climb or descent steeper than 4000 ft a minute`, steep === 0, `${steep}`);
  check(`${name}: three in the morning is quieter than three in the afternoon`, counts[3] <= counts[15] * 0.5 || counts[15] === 0, `${counts[3]} against ${counts[15]}`);
}

// The profile itself, against the rules of thumb.
{
  const ft = (fromKm, toKm) => M.profileFt(fromKm, toKm, 37000, 0, 0);
  check('10,000 ft about 35 km after take-off', Math.abs(ft(35, 1000) - 10000) < 500, `${Math.round(ft(35, 1000))}`);
  check('top of climb to FL370 inside 250 km', ft(250, 1000) === 37000, `${Math.round(ft(200, 1000))} ft at 200 km`);
  check('three degrees down: 10,000 ft about 58 km out', Math.abs(ft(1000, 58) - 10000) < 400, `${Math.round(ft(1000, 58))}`);
  const odd = M.cruiseLevel(1500, 90, 'narrowbody', 0.5); const even = M.cruiseLevel(1500, 270, 'narrowbody', 0.5);
  check('east odd, west even', (odd / 1000) % 2 === 1 && (even / 1000) % 2 === 0, `${odd} / ${even}`);
  check('a turboprop stays under FL250', [90, 270].every((c) => M.cruiseLevel(900, c, 'turboprop', 1) < 25000), `${M.cruiseLevel(900, 90, 'turboprop', 1)} / ${M.cruiseLevel(900, 270, 'turboprop', 1)}`);
}

// How fast. 250 knots below ten thousand feet, the cruise above it, and the
// trip as long as it was, so the timetable lands when it did. Every third
// route at two hours of the day, each jet's speed measured from where it is
// now and ten seconds later, the way somebody watching it would.
{
  const KT = 0.514444;
  const DAY = Date.parse('2026-09-30T00:00:00Z') / 1000;
  const low = []; const high = []; let joins = 0; let worstJoin = 0; let worstTrip = 0;
  for (let i = 0; i < table.routes.length; i += 3) {
    const entry = M.routeSchedule(table, i);
    worstTrip = Math.max(worstTrip, Math.abs(M.progressAt(entry, entry.duration) - 1),
      Math.abs(M.progressAt(entry, M.secondsAt(entry, 0.37)) - 0.37));
    if (entry.pace) {
      // No jump where the speed changes: the two sides meet.
      for (const f of [entry.pace.a, entry.pace.b]) {
        joins += 1;
        worstJoin = Math.max(worstJoin, Math.abs(M.progressAt(entry, M.secondsAt(entry, f) - 1e-6) - M.progressAt(entry, M.secondsAt(entry, f) + 1e-6)) * entry.km * 1000);
      }
    }
    if (entry.kind === 'light' || entry.kind === 'turboprop') continue;
    for (const h of [9, 15]) {
      const now = DAY + h * 3600;
      for (const flight of M.flightsOn(table, entry, now)) {
        const at = (t) => M.flightState(table, { ...flight, progress: M.progressAt(entry, t - (entry.offset + flight.n * entry.period)) });
        const a = at(now); const b = at(now + 10);
        const kt = (M.distanceKm(a.lat, a.lon, b.lat, b.lon) * 100) / KT;
        (Math.max(a.ft, b.ft) < 9900 ? low : high).push(kt);
      }
    }
  }
  const median = (x) => x.slice().sort((p, q) => p - q)[x.length >> 1] ?? 0;
  const over = low.filter((kt) => kt > 251).length;
  check('a jet below 10,000 ft flies 250 kt at most', low.length > 50 && over === 0,
    `${over} of ${low.length} faster, median ${median(low).toFixed(0)} kt (it was 362, 87% over 260)`);
  check('and above it the cruise, between 300 and 500 kt', high.length > 1000 && median(high) > 300 && Math.max(...high) < 500,
    `median ${median(high).toFixed(0)} kt, fastest ${Math.max(...high).toFixed(0)}`);
  check('the trip is as long as it was, and the clock and the distance agree', worstTrip < 1e-9, `${worstTrip}`);
  check('the speed changes without a jump in where it is', joins > 1000 && worstJoin < 0.01, `${joins} changes, at most ${worstJoin.toFixed(4)} m`);
}

// Into the ground. Two ways, measured separately.
//
// The first is Cesium's: minimumPixelSize enlarges a distant model around its
// origin, and the origin is not at the wheels, so an enlarged aeroplane sinks
// by (origin to wheels) x (enlargement - 1). But it is only enlarged while it
// is smaller than minimumPixelSize across its bounding sphere, so the sinking,
// in pixels, can never be more than (origin to wheels) x minimumPixelSize /
// (bounding diameter), however far away it is. That is computed here from the
// models and the numbers the code draws them with.
console.log('\nPropellers');
{
  // Every type in the timetable that has a propeller, by hand from the IATA
  // list. All of them were drawn as jets, and nineteen of them flew like one:
  // a Metroliner at 460 knots.
  const props = 'DH4 DH3 AT7 DH8 DHT ATR AT5 BE1 BEH AN4 AT4 SF3 L4T EM2 F50 SWM S20 YN7 D28 DH7 BEC EMB I14 BE9 A40 YN2 ATP DH1 DH2 J41 J32 J31 PL2 BNI BNT'.split(' ');
  const drawn = table.equipment.filter((t) => propScale(t));
  check('the types drawn with propellers are the ones that have them', drawn.slice().sort().join() === props.slice().sort().join(), `${drawn.length} types`);
  const fast = table.equipment.filter((t) => (propScale(t) || piston(t)) && !['turboprop', 'light'].includes(M.kindOf(t)));
  check('and none of them, nor a Cessna, flies like a jet', fast.length === 0, fast.join(' '));
  check('nor does one approach like a jet', props.every((t) => handling(t).scale < 0.9));
  const spans = { AT7: 27.1, DH4: 28.4, AT4: 24.6, DH3: 27.4, DH8: 25.9, SF3: 21.4, DHT: 19.8, BE1: 17.6, SWM: 17.4 };
  const off = Object.entries(spans).map(([t, m]) => [t, spanOf(t) / m - 1]);
  check('each within a tenth of its real span', off.every(([, e]) => Math.abs(e) < 0.1), off.map(([t, e]) => `${t} ${(100 * e).toFixed(0)} %`).join(', '));
  // How much that is, by flights a day.
  const at = table.airports.map(() => [0, 0]); let all = 0; let some = 0;
  table.routes.forEach((r, i) => {
    const n = M.routeDaily(table, i); const p = propScale(table.equipment[r[3]]) ? n : 0;
    all += n; some += p;
    for (const a of [r[1], r[2]]) { at[a][0] += n; at[a][1] += p; }
  });
  const flown = at.filter(([n]) => n); const mostly = flown.filter(([n, p]) => p > n / 2).length;
  check('one flight in nine has them, and at three airline fields in ten most do', some / all > 0.1 && mostly / flown.length > 0.28,
    `${(100 * some / all).toFixed(1)} % of flights; most at ${mostly} of ${flown.length} fields, some at ${flown.filter(([, p]) => p).length} (all were drawn as jets)`);
}

console.log('\nInto the ground');
{
  const box = (file) => {
    const b = readFileSync(file);
    const json = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString());
    const min = [Infinity, Infinity, Infinity]; const max = [-Infinity, -Infinity, -Infinity];
    const ends = json.meshes.filter((m) => m.name === 'body').flatMap((m) => m.primitives).map((p) => json.accessors[p.attributes.POSITION]);
    const length = Math.max(...ends.map((a) => a.max[2])) - Math.min(...ends.map((a) => a.min[2]));
    for (const mesh of json.meshes) for (const prim of mesh.primitives) {
      const a = json.accessors[prim.attributes.POSITION];
      for (let i = 0; i < 3; i += 1) { min[i] = Math.min(min[i], a.min[i]); max[i] = Math.max(max[i], a.max[i]); }
    }
    // What Cesium's ModelSceneGraph takes as the radius: half the diagonal of the box.
    return { length, wheels: -min[1], radius: Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2 };
  };
  const number = (file, pattern) => Number(readFileSync(file, 'utf8').match(pattern)?.[1]);
  const liner = box('public/fly/liners/0.glb');
  const linerPx = number('src/fly/tower.js', /liners\/\$\{livery\}\.glb`\),[^\n]*minimumPixelSize: ([\d.]+)/);
  const towerWheels = number('src/fly/tower.js', /const WHEELS = ([\d.]+)/);
  const groundSink = (towerWheels * linerPx) / (2 * liner.radius);
  check('the field\'s aeroplanes stand where tower.js thinks their wheels are', Math.abs(towerWheels - liner.wheels) < 0.05, `WHEELS ${towerWheels} m, model ${liner.wheels.toFixed(2)} m`);
  check('enlarged on the apron, they sink less than half a pixel', groundSink < 0.5, `at most ${groundSink.toFixed(2)} px (minimumPixelSize ${linerPx}, radius ${liner.radius.toFixed(1)} m)`);
  // The light aircraft of build-light.mjs is a model of its own, with its own wheels.
  const small = box('public/fly/light/0.glb');
  const smallWheels = number('src/fly/tower.js', /const LIGHT_WHEELS = ([\d.]+)/);
  const smallPx = number('src/fly/tower.js', /light\/[^\n]*minimumPixelSize: ([\d.]+)/);
  check('a light aircraft stands on its own wheels too', Math.abs(smallWheels - small.wheels) < 0.05, `LIGHT_WHEELS ${smallWheels} m, model ${small.wheels.toFixed(2)} m`);
  check('and sinks less than half a pixel when enlarged', (smallWheels * smallPx) / (2 * small.radius) < 0.5, `at most ${((smallWheels * smallPx) / (2 * small.radius)).toFixed(2)} px (radius ${small.radius.toFixed(1)} m)`);
  // And so is the propeller airliner of build-liners.mjs: airframes.js says how it stands.
  const prop = box('public/fly/props/0.glb');
  check('the propeller airliner is as airframes.js has it', Math.abs(PROP.wheels - prop.wheels) < 0.05 && Math.abs(PROP.radius - prop.radius) < 0.2 && Math.abs(PROP.length - prop.length) < 0.1,
    `wheels ${PROP.wheels} m, model ${prop.wheels.toFixed(2)} m; radius ${PROP.radius} m, model ${prop.radius.toFixed(1)} m; length ${PROP.length} m, model ${prop.length.toFixed(1)} m`);
  check('and sinks less than half a pixel when enlarged', (PROP.wheels * linerPx) / (2 * prop.radius) < 0.5);
  const sky = box('public/fly/airliner.glb');
  const skyPx = number('src/fly/traffic.js', /minimumPixelSize: ([\d.]+)/);
  console.log(`       in the sky between fields at most ${((sky.wheels * skyPx) / (2 * sky.radius)).toFixed(2)} px of a ${skyPx} px aeroplane, and only if it is that low`);

  // The second is ours: a cruise level is what a field at sea level climbs
  // to, and from a field in the Andes that is under the runway. Every flight
  // the sky draws, over the whole table, against the field it is nearer to.
  let under = 0; let low = 0; let worst = Infinity; let where = '';
  for (let i = 0; i < table.routes.length; i += 1) {
    const entry = M.routeSchedule(table, i);
    for (let k = 0; k < 24; k += 1) {
      for (const flight of M.flightsOn(table, entry, DAY0 + k * 3600)) {
        const w = M.flightState(table, flight);
        const near = table.airports[flight.route[flight.progress < 0.5 ? 1 : 2]];
        const above = (w.ft - near[3]) * 0.3048;
        if (above < 0) under += 1;
        if (above < 300) low += 1;
        if (above < worst) { worst = above; where = `${table.airports[flight.route[1]][0]}-${table.airports[flight.route[2]][0]}`; }
      }
    }
  }
  check('no aeroplane in the sky is drawn below the field it is nearest to', under === 0, `${under} below, ${low} within 300 m, lowest ${Math.round(worst)} m (${where})`);
  check('Juliaca to Cusco cruises above both', M.cruiseLevel(180, 300, 'narrowbody', 0, 12552 + M.FLOOR_ABOVE_FT) >= 18552);
}

// Who they are painted as is its own file, and part of the same question.
{
  const { spawnSync } = await import('node:child_process');
  console.log('\nscripts/test-liveries.mjs');
  const run = spawnSync(process.execPath, ['scripts/test-liveries.mjs'], { stdio: 'inherit' });
  if (run.status !== 0) bad += 1;
}

// And the last 26 km at every other airport, flown for a day.
{
  const { spawnSync } = await import('node:child_process');
  console.log('\nscripts/test-terminal.mjs');
  const run = spawnSync(process.execPath, ['scripts/test-terminal.mjs'], { stdio: 'inherit' });
  if (run.status !== 0) bad += 1;
}

// --- Which routes pass a place: the quick way against the old one ----------
// traffic.js asks it of every route each time you have moved 15 km. The old
// way is kept here as it stood in traffic.js: a midpoint per route, a
// latitude test, a haversine, then up to 65 great-circle points a route.
console.log('\nWhich routes pass a place');
{
  const RANGE_KM = 130;
  const oldWindow = (from, to, km, lat, lon) => {
    const steps = Math.max(8, Math.min(64, Math.ceil(km / 60)));
    let first = -1;
    let last = -1;
    for (let i = 0; i <= steps; i += 1) {
      const [pLat, pLon] = M.along(from[1], from[2], to[1], to[2], i / steps);
      if (M.distanceKm(lat, lon, pLat, pLon) > RANGE_KM) continue;
      if (first < 0) first = i;
      last = i;
    }
    return first < 0 ? null : [(first - 1) / steps, (last + 1) / steps];
  };
  let at = performance.now();
  const mid = table.routes.map((route) => {
    const from = table.airports[route[1]];
    const to = table.airports[route[2]];
    return M.along(from[1], from[2], to[1], to[2], 0.5);
  });
  const midMs = performance.now() - at;
  const oldScan = (lat, lon) => {
    const out = [];
    for (let i = 0; i < table.routes.length; i += 1) {
      const route = table.routes[i];
      const reach = route[4] / 2 + RANGE_KM;
      if (Math.abs(mid[i][0] - lat) * 111 > reach) continue;
      if (M.distanceKm(lat, lon, mid[i][0], mid[i][1]) > reach) continue;
      const window = oldWindow(table.airports[route[1]], table.airports[route[2]], route[4], lat, lon);
      if (window) out.push([i, ...window]);
    }
    return out;
  };
  const newScan = (lat, lon) => {
    const eye = M.lookout(lat, lon, RANGE_KM);
    const out = [];
    for (let i = 0; i < table.routes.length; i += 1) {
      const window = M.routeWindow(table, i, eye);
      if (window) out.push([i, ...window]);
    }
    return out;
  };
  // Hubs, a quiet island, the poles, the date line, mid-ocean, and sixty
  // places wherever the dice fall.
  const random = seeded(117);
  const places = [
    ['Schiphol', 52.31, 4.76], ['Chambéry', 45.64, 5.88], ['New York', 40.64, -73.78], ['Hong Kong', 22.31, 113.91],
    ['Queenstown', -45.02, 168.74], ['Fiji, on the date line', -17.76, 179.99], ['North Pole', 89.9, 0], ['South Pole', -90, 0],
    ['mid-Atlantic', 45, -35], ['on the equator at Greenwich', 0, 0],
    ...Array.from({ length: 60 }, (_, i) => [`place ${i}`, Math.asin(2 * random() - 1) * 180 / Math.PI, 360 * random() - 180]),
    // And at the fields themselves, where a route begins exactly here.
    ...Array.from({ length: 30 }, () => table.airports[Math.floor(random() * table.airports.length)]).map((a) => [a[0], a[1], a[2]]),
  ];
  M.routeWindow(table, 0, M.lookout(0, 0, RANGE_KM)); // the fields as points, once per table
  let oldMs = 0;
  let newMs = 0;
  let passing = 0;
  const differ = [];
  const shown = [];
  for (const [name, lat, lon] of places) {
    at = performance.now();
    const was = oldScan(lat, lon);
    const between = performance.now();
    const is = newScan(lat, lon);
    const after = performance.now();
    oldMs += between - at;
    newMs += after - between;
    passing += was.length;
    if (shown.length < 5) shown.push(`${name} ${was.length} routes, ${(between - at).toFixed(0)} → ${(after - between).toFixed(1)} ms`);
    const same = was.length === is.length
      && was.every((row, i) => row[0] === is[i][0] && Math.abs(row[1] - is[i][1]) < 1e-12 && Math.abs(row[2] - is[i][2]) < 1e-12);
    if (!same) differ.push(name);
  }
  console.log(`  ${shown.join('; ')}`);
  check(`the same routes and the same stretch of each, at ${places.length} places round the world`, differ.length === 0,
    differ.length ? `differs at ${differ.slice(0, 5).join(', ')}` : `${passing} routes in range, all told`);
  check('some of those places are busy and some are empty', passing > 10000 && places.some(([, lat, lon]) => oldScan(lat, lon).length === 0));
  // A ratio, not milliseconds: this runs on whatever machine is free. It is
  // five to six; two leaves room for a busy one and still catches the old way.
  check('at least twice as quick as the old way', newMs * 2 < oldMs,
    `${oldMs.toFixed(0)} → ${newMs.toFixed(0)} ms for all of them, and no ${midMs.toFixed(0)} ms of midpoints when the table arrives`);
  // The table is not written on: traffic.js hands the same one to tower.js.
  check('nothing is added to the route table', !('mid' in table) && !('points' in table), Object.keys(table).join(' '));
}

console.log(bad ? `\n${bad} wrong` : '\nall good');
process.exit(bad ? 1 : 0);
