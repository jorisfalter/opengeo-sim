// The glide path, checked against arithmetic anyone can do on paper.
//
// A 3° slope rises 5.24% — 524 m in 10 km — and a localizer's full scale is
// 2.5°, which at 5 km is 218 m off the centreline. If the module and the
// trigonometry disagree, one of them is wrong, and it is not the trigonometry.
import {
  approachEnds, landableField, linedUp, pickEnd, deviation, papiColours, papiUnits,
  GLIDE_DEG, TCH_FT,
} from '../src/fly/approach.js';
import { readFileSync } from 'node:fs';
import { fromIndexRow, runwayLine, startFrom } from '../src/fly/airports.js';
import { fieldGrid, misplaced, onAsphalt } from '../src/fly/field.js';

const FT = 0.3048;
const DEG = Math.PI / 180;
let bad = 0;
const near = (what, got, want, tol) => {
  const ok = Math.abs(got - want) <= tol;
  if (!ok) bad += 1;
  console.log(`${ok ? '  ok ' : '  XX '} ${what}: ${got.toFixed(3)} (verwacht ${want.toFixed(3)} ±${tol})`);
};
const is = (what, got, want) => {
  const ok = String(got) === String(want);
  if (!ok) bad += 1;
  console.log(`${ok ? '  ok ' : '  XX '} ${what}: ${got} (verwacht ${want})`);
};

// A field of our own making: a 3000 m runway on exactly 090°, at sea level,
// on the equator so a degree of longitude is a degree of latitude.
const L = 3000;
const half = L / 2 / 111320;
const field = {
  ident: 'TEST', name: 'Rekenveld', lat: 0, lon: 0, elevationFt: 0, country: 'XX',
  runways: [{
    leLat: 0, leLon: -half, heLat: 0, heLon: half,
    lengthFt: L / FT, widthFt: 150 / FT, surface: 'ASP',
    leId: '09', heId: '27', leDisplacedFt: 0, heDisplacedFt: 0, measured: false,
  }],
};

console.log('De twee richtingen');
const ends = approachEnds(field);
is('aantal', ends.length, 2);
const [le, he] = ends;
is('baan 09 koers', Math.round(le.course), 90);
is('baan 27 koers', Math.round(he.course), 270);
near('drempel 09 ten westen', le.lon * 111320, -L / 2, 1);
near('drempel 27 ten oosten', he.lon * 111320, L / 2, 1);

console.log('Welke richting je nadert');
const west = { lat: 0, lon: -0.1, heading: 90 * DEG };
is('van het westen is 09', pickEnd(ends, west).runway, '09');
const east = { lat: 0, lon: 0.1, heading: 270 * DEG };
is('van het oosten is 27', pickEnd(ends, east).runway, '27');

console.log('Op het pad, 10 km uit');
const tenKm = 10000;
const onPathFt = TCH_FT + (tenKm * Math.tan(GLIDE_DEG * DEG)) / FT;
near('hoogte op 10 km', onPathFt, 50 + 524.08 / FT, 1);
const plane = { lat: 0, lon: (-L / 2 - tenKm) / 111320 };
const d = deviation(le, plane, onPathFt);
near('te gaan', d.toGo, tenKm, 1);
near('glijpad-afwijking', d.gsDeg, 0, 0.01);
near('glijpad-stippen', d.gsDots, 0, 0.02);
near('localizer-stippen', d.locDots, 0, 0.001);
is('scherp', d.live, true);

console.log('Een halve graad boven het pad');
const highFt = TCH_FT + (tenKm * Math.tan(3.5 * DEG)) / FT;
const high = deviation(le, plane, highFt);
near('afwijking', high.gsDeg, 0.5, 0.01);
near('stippen', high.gsDots, 0.5 / 0.7, 0.02);

console.log('Volle uitslag zijwaarts, 5 km uit');
const fiveKm = 5000;
const off = fiveKm * Math.tan(2.5 * DEG);
near('dat is meters', off, 218.3, 0.5);
const right = { lat: -off / 111320, lon: (-L / 2 - fiveKm) / 111320 };
const side = deviation(le, right, TCH_FT + (fiveKm * Math.tan(GLIDE_DEG * DEG)) / FT);
near('graden', side.locDeg, 2.5, 0.01);
near('stippen', side.locDots, 1, 0.01);

console.log('De PAPI');
const units = papiUnits(le);
is('vier lampen', units.length, 4);
near('eerste 15 m naast de rand', (units[0].lat * 111320) - 0, 150 / 2 + 15, 0.5);
near('mikpunt 300 m voorbij de drempel', (units[0].lon * 111320) - (-L / 2), 300, 1);
const onPath = papiColours(le, plane, onPathFt);
is('op 3°: rood rood wit wit', onPath.map((u) => (u.white ? 'W' : 'R')).join(' '), 'R R W W');
const low = papiColours(le, plane, TCH_FT + (tenKm * Math.tan(2.2 * DEG)) / FT);
is('te laag: alles rood', low.map((u) => (u.white ? 'W' : 'R')).join(' '), 'R R R R');
const steep = papiColours(le, plane, TCH_FT + (tenKm * Math.tan(3.9 * DEG)) / FT);
is('te hoog: alles wit', steep.map((u) => (u.white ? 'W' : 'R')).join(' '), 'W W W W');

console.log('De drempelhoogte');
// The same field with a slope: 09 at sea level, 27 thirty metres higher, and
// a field elevation that is neither of them. A path to the low end must aim
// at the low end.
const sloped = {
  ...field,
  elevationFt: 100,
  runways: [{ ...field.runways[0], leElevationFt: 0, heElevationFt: 98, lighted: true }],
};
const [low09, high27] = approachEnds(sloped);
is('09 pakt zijn eigen drempel', low09.elevFt, 0);
is('27 pakt de zijne', high27.elevFt, 98);
is('en zegt dat het een ingemeten drempel is', low09.surveyedEnd, true);
const atLow = deviation(low09, plane, onPathFt);
near('het pad naar 09 ligt waar het lag', atLow.gsDots, 0, 0.02);
const atHigh = deviation(
  high27,
  { lat: 0, lon: (L / 2 + tenKm) / 111320 },
  98 + TCH_FT + (tenKm * Math.tan(GLIDE_DEG * DEG)) / FT,
);
near('het pad naar 27 ligt dertig meter hoger', atHigh.gsDots, 0, 0.02);
// Without the published numbers the field elevation is all there is.
const flat = { ...field, elevationFt: 100 };
const [plain] = approachEnds(flat);
is('zonder drempelhoogte: het veld', plain.elevFt, 100);
is('en dat wordt niet verzwegen', plain.surveyedEnd, false);

console.log('Verlichting');
is('onverlicht tenzij het in de index staat', plain.lighted, false);
is('verlicht als het er wel in staat', low09.lighted, true);


console.log('Andersom landen dan de baan die was uitgegeven');
// EHTW, 2026-11-30: ATC had 23 uitgegeven, op finale voor 05 stonden de
// lampen op 23 en de PAPI op vier rood. Hier: 27 uitgegeven (of in gebruik
// door de wind), en je zit 6 km uit op het pad naar 09.
const sixKm = 6000;
const onFinal09 = {
  lat: 0, lon: (-L / 2 - sixKm) / 111320, heading: 92 * DEG,
};
const final09Ft = TCH_FT + (sixKm * Math.tan(GLIDE_DEG * DEG)) / FT;
const reds = (end) => papiColours(end, onFinal09, final09Ft).filter((u) => !u.white).length;
is('de PAPI van 27 vanaf finale 09 (wat je zag): rood', reds(he), 4);
is('de PAPI van 09 vanaf finale 09: rood', reds(le), 2);
is('op finale 09 is 09 de baan', linedUp(ends, onFinal09, final09Ft)?.runway, '09');
is('en niet 27', linedUp([he], onFinal09, final09Ft), null);
// Iets scheef en iets hoog, zoals iemand die met de hand invliegt.
const sloppy = { lat: 300 / 111320, lon: (-L / 2 - 8000) / 111320, heading: 75 * DEG };
is('300 m naast de lijn, 15° scheef, 8 km: nog steeds 09', linedUp(ends, sloppy, 2200)?.runway, '09');
// Wat niet als ingevlogen mag tellen, want dan springt de baan in het circuit.
const downwind = { lat: -1500 / 111320, lon: 0, heading: 270 * DEG };
is('downwind naast het veld: niets', linedUp(ends, downwind, 1000), null);
const base = { lat: -1500 / 111320, lon: (-L / 2 - 2500) / 111320, heading: 0 };
is('op base: niets', linedUp(ends, base, 800), null);
const climbOut = { lat: 0, lon: (-L / 2 - 3000) / 111320, heading: 270 * DEG };
is('klimmend weg na de start van 27: niets', linedUp(ends, climbOut, 1200), null);
const over = { lat: 0, lon: (-L / 2 - 5000) / 111320, heading: 90 * DEG };
is('op 5000 ft over de lijn heen: niets', linedUp(ends, over, 5000), null);
const flare = { lat: 0, lon: (-L / 2 - 150) / 111320, heading: 90 * DEG };
is('in de flare: niets (de keuze blijft staan)', linedUp(ends, flare, 60), null);
is('zonder koers: niets', linedUp(ends, { lat: 0, lon: onFinal09.lon }, final09Ft), null);
// Twee evenwijdige banen 1.500 m uit elkaar: de baan waar je op uitlijnt.
const parallel = {
  ...field,
  runways: [
    field.runways[0],
    { ...field.runways[0], leLat: 1500 / 111320, heLat: 1500 / 111320, leId: '09L', heId: '27R' },
  ],
};
const pEnds = approachEnds(parallel);
const onLeft = { lat: 1500 / 111320, lon: (-L / 2 - 5000) / 111320, heading: 90 * DEG };
const leftFt = TCH_FT + (5000 * Math.tan(GLIDE_DEG * DEG)) / FT;
is('evenwijdig: de linker als je op de linker zit', linedUp(pEnds, onLeft, leftFt)?.runway, '09L');
is('en dan is 09 niet ingevlogen', linedUp([pEnds.find((e) => e.runway === '09')], onLeft, leftFt), null);

console.log('Welk veld het paneel noemt');
// Four rows copied from public/airports/index.json, in the shape the loader
// gives them. Joris at fly.html?start=LFGJ, climbing out over the Doubs: the
// panel titled itself after a 220 m strip and said it had no runway, while
// its own weather block read the Dole METAR. Nearest first, as
// nearestAirports hands them over.
const row = (ident, lat, lon, [leLat, leLon, heLat, heLon, lengthFt, widthFt, surface, leId, heId]) => ({
  ident, name: ident, lat, lon, elevationFt: 0, country: 'FR',
  runways: [{ leLat, leLon, heLat, heLon, lengthFt, widthFt, surface, leId, heId, leDisplacedFt: 0, heDisplacedFt: 0 }],
});
const vigearde = row('FR-0777', 47.21167, 5.71028, [47.21106, 5.70937, 47.21214, 5.71136, 722, 30, 'other', '05', '23']);
const sermange = row('FR-0778', 47.18806, 5.6475, [47.18668, 5.64629, 47.18959, 5.64895, 1312, 164, 'other', '03', '21']);
const dole = row('LFGJ', 47.03896, 5.42759, [47.0331, 5.41534, 47.0448, 5.43919, 7318, 148, 'hard', '05', '23']);
// A real small field: 700 m of grass, ends where the length says.
const meurthe = row('FR-0323', 48.54382, 6.44191, [48.54087, 6.44029, 48.54678, 6.44354, 2297, 82, 'other', '02', '20']);
is('Vigearde heeft geen nadering', approachEnds(vigearde).length, 0);
is('Sermange ook niet', approachEnds(sermange).length, 0);
is('voorbij twee strips: Dole', landableField([vigearde, sermange, dole])?.ident, 'LFGJ');
is('alleen strips: niets', landableField([vigearde, sermange]), null);
is('een echt klein veld blijft het veld', landableField([meurthe, dole])?.ident, 'FR-0323');

console.log('Een baan die langs zijn eigen as verschoven ligt');
// LICP Palermo-Boccadifalco, as public/airports/index.json has it: the right
// length on the right bearing, and 550 m down its own axis from the asphalt.
// OSM's runway, 17/35 plus the displaced-threshold way south of it, runs from
// 38.12092, 13.31264 to 38.11003, 13.31429.
const LICP = ['LICP', 'Palermo-Boccadifalco Airport', 38.11592, 13.31337, 345, 'IT',
  [[38.116, 13.3127, 38.105, 13.314, 4016, 148, 'hard', '17', '35', 935, 738, 278, 340]]];
const osm17 = { lat: 38.12092, lon: 13.31264 };
const osm35 = { lat: 38.11003, lon: 13.31429 };
const metresTo = (p, q) => Math.hypot((p.lat - q.lat) * 111320,
  (p.lon - q.lon) * 111320 * Math.cos(p.lat * DEG));
const drawnEnds = (line) => [-1, 1].map((sign) => ({
  lat: line.lat + (sign * line.length / 2 * line.alongN) / 111320,
  lon: line.lon + (sign * line.length / 2 * line.alongE) / (111320 * Math.cos(line.lat * DEG)),
}));
const fixes = JSON.parse(readFileSync(new URL('../public/airports/runwayfixes.json', import.meta.url), 'utf8')).fields;
const asIs = fromIndexRow(LICP);
const [wasLe, wasHe] = drawnEnds(runwayLine(asIs));
is('zonder tabel: de index zoals hij is', asIs.runways[0].fromOsm, false);
near('LICP zonder tabel: drempel 35 ligt in de huizen (m)', metresTo(wasHe, osm35), 557, 15);
const licp = fromIndexRow(LICP, fixes);
is('LICP krijgt de OSM-uiteinden', licp.runways[0].fromOsm, true);
const [licpLe, licpHe] = drawnEnds(runwayLine(licp));
near('LICP: getekende drempel 17 tot het OSM-uiteinde (m)', metresTo(licpLe, osm17), 0, 15);
near('LICP: getekende drempel 35 tot het OSM-uiteinde (m)', metresTo(licpHe, osm35), 0, 15);
const stale = fromIndexRow(['LICP', ...LICP.slice(1, 6), [[38.117, ...LICP[6][0].slice(1)]]], fixes);
is('een record dat OurAirports zelf verbeterde blijft van hen', stale.runways[0].fromOsm, false);
// Corrected by turning it: one end north, the other end south by as much.
const turned = fromIndexRow(['LICP', ...LICP.slice(1, 6),
  [[38.11615, 13.3127, 38.10485, ...LICP[6][0].slice(3)]]], fixes);
is('ook als OurAirports hem alleen draaide', turned.runways[0].fromOsm, false);
const lero = fromIndexRow(['LERO', 'Rozas Airfield', 43.11598, -7.46364, 1444, 'ES',
  [[43.1126, -7.47457, 43.1213, -7.46599, 3937, 148, 'hard', '04', '22']]], fixes);
is('een met de hand gemeten baan blijft de hand', lero.runways[0].fromOsm, false);
is('en blijft gemeten', lero.runways[0].measured, true);
// What misplaced() calls it, with checkRunways' numbers for LICP.
const found = (alongM, lengthM, offsetM = 3, ref = '17/35') => ({
  runway: { lengthFt: 4016, widthFt: 148 }, offsetM, alongM, lengthM, indexLengthM: 1225,
  awayM: Math.hypot(alongM, offsetM), ref,
});
is('550 m langs de as: along', misplaced(found(-553, 1213)), 'along');
is('40 m langs de as: niets', misplaced(found(40, 1213)), null);
is('OSM maar voor tweederde getekend: niets', misplaced(found(-200, 820)), null);
is('stopweg van 175 m: de baan mag erop schuiven', misplaced(found(120, 1400)), null);
is('maar niet eraf', misplaced(found(170, 1400)), 'along');
is('dwars ernaast gaat voor', misplaced(found(-553, 1213, 40)), 'sideways');
is('voorbij het eigen einde is het een andere strip', misplaced(found(-980, 1213)), null);
is('een grote sprong zonder baannummer in OSM: niets', misplaced(found(-553, 1213, 3, '')), null);
is('een kleine wel', misplaced(found(-250, 1213, 3, '')), 'along');

// Where it goes. Asphalt 3340 m long on the equator, east-west, with 2800 m
// published: the overrun is mapped as runway, as at RAF Mildenhall. A line
// 40 m to the north and 100 m east of the middle is put on the axis and left
// where it is along it; one 400 m east is moved only until it fits.
const eqM = 111320;
const asphalt = (eastM) => ({
  runway: { lengthFt: 2800 / FT, leLat: 40 / eqM, leLon: (eastM - 1400) / eqM, heLat: 40 / eqM, heLon: (eastM + 1400) / eqM },
  le: { lat: 0, lon: -1670 / eqM }, he: { lat: 0, lon: 1670 / eqM }, lengthM: 3340,
});
const middle = ({ le, he }) => ({ north: ((le.lat + he.lat) / 2) * eqM, east: ((le.lon + he.lon) / 2) * eqM, len: (he.lon - le.lon) * eqM });
const stays = middle(onAsphalt(asphalt(100)));
near('op de as gezet (m noord)', stays.north, 0, 0.01);
near('en langs de as niet verschoven (m oost)', stays.east, 100, 0.01);
near('met de gepubliceerde lengte (m)', stays.len, 2800, 0.01);
near('te ver: tot hij op het asfalt past (m oost)', middle(onAsphalt(asphalt(400))).east, 270, 0.01);

// A stretch of river is not a runway. OurAirports lists the lane a floatplane
// uses as a runway of the field beside it, and at 43 fields it is the longest
// one, so the start was put on it: Felts Field, by Spokane, began on "3W".
console.log('\nWaterbanen');
const rows = JSON.parse(readFileSync(new URL('../public/airports/index.json', import.meta.url), 'utf8')).airports;
const wet = (row) => row[6].filter((r) => r[6] === 'water').length;
const ksffRow = rows.find((row) => row[0] === 'KSFF');
const ksff = fromIndexRow(ksffRow, fixes);
is('KSFF heeft in de index een waterbaan, en die is de langste', ksffRow[6][0][6], 'water');
is('KSFF: de eerste baan ligt op het land', ksff.runways[0].surface, 'hard');
is('KSFF: er blijft er geen over', ksff.runways.filter((r) => r.surface === 'water').length, 0);
is('KSFF: de andere banen zijn er nog', ksff.runways.length, ksffRow[6].length - wet(ksffRow));
// The start: on 4L/22R, 1372 m of asphalt. Its line is the test of "on it".
const ksffStart = startFrom(ksff);
const ksffLine = runwayLine(ksff);
const offLine = (p) => {
  const n = (p.lat - ksffLine.lat) * 111320;
  const e = (p.lon - ksffLine.lon) * 111320 * Math.cos(p.lat * DEG);
  return { across: Math.abs(e * ksffLine.alongN - n * ksffLine.alongE), along: Math.abs(n * ksffLine.alongN + e * ksffLine.alongE) };
};
near('KSFF: de start staat op de as van die baan (m)', offLine(ksffStart).across, 0, 1);
is('en tussen haar drempels', offLine(ksffStart).along < ksffLine.length / 2, true);
is('KSFF: geen nadering op het water', approachEnds(ksff).filter((e) => e.surface === 'water').length, 0);
is('KSFF: wel op het land', approachEnds(ksff).length > 0, true);
// The whole index: no field offers a water lane any more, and none was lost.
const all = rows.map((row) => fromIndexRow(row, fixes));
const withWater = rows.filter((row) => wet(row) > 0);
is('de index heeft velden met een waterbaan (anders test dit niets)', withWater.length > 40, true);
is('velden die nog op het water beginnen', all.filter((a) => a.runways[0].surface === 'water').length, 0);
is('naderingen op het water, wereldwijd', all.reduce((n, a) => n + approachEnds(a, 0).filter((e) => e.surface === 'water').length, 0), 0);
is('velden zonder baan', all.filter((a) => !a.runways.length).length, 0);
is('geen landbaan weggegooid', all.reduce((n, a) => n + a.runways.length, 0), rows.reduce((n, row) => n + row[6].length - wet(row), 0));
// A field of nothing but water keeps it: better a lake than no field.
const lake = fromIndexRow(['LAKE', 'Alleen water', 47, -122, 10, 'US',
  [[47, -122, 47.01, -122, 3650, 200, 'water', '18W', '36W']]]);
is('een veld met alleen water houdt zijn baan', lake.runways.length, 1);

// A runway of the right length in the wrong place passes every check that
// plays its ends off against its length; the aeroplane was started on it, up
// to 5,010 km from the field the menu named (fromIndexRow, `placed`).
console.log('\nVer van het veld');
const metresFrom = (a, lat, lon) => Math.hypot((lat - a.lat) * 111320, (lon - a.lon) * 111320 * Math.cos(a.lat * DEG));
const startOf = (ident) => {
  const a = all.find((x) => x.ident === ident);
  return { a, line: runwayLine(a), start: startFrom(a) };
};
// A lost minus sign, and a whole degree: undone, the surveyed line kept.
for (const [ident, heading] of [['YKDD', 116], ['19NY', 163]]) {
  const { a, line, start } = startOf(ident);
  is(`${ident}: de baan ligt weer bij het veld, zoals ingemeten`, metresFrom(a, line.lat, line.lon) < 300 && !line.laidOut, true);
  near(`${ident}: op haar ingemeten koers (°)`, line.heading, heading, 1);
  is(`${ident}: de start staat bij het veld`, metresFrom(a, start.lat, start.lon) < 2000, true);
}
// The others: no ends, so laid out around the field point on the number.
for (const ident of ['SASQ', '89VA', 'EGAH']) {
  const { a, line, start } = startOf(ident);
  is(`${ident}: uitgelegd rond het veldpunt`, line.laidOut && metresFrom(a, line.lat, line.lon) < 1, true);
  is(`${ident}: de start staat bij het veld`, metresFrom(a, start.lat, start.lon) < 2000, true);
  is(`${ident}: geen nadering op een baan elders`, approachEnds(a, 0).every((e) => metresFrom(a, e.lat, e.lon) < 10000), true);
}
// The whole index.
const farStarts = all.filter((a) => {
  const s = startFrom(a);
  return s && metresFrom(a, s.lat, s.lon) > 10000;
});
is('velden waar de start meer dan 10 km van het veld staat', farStarts.map((a) => a.ident).join(' '), '');
is('Schiphol, baan op 5,5 km van het veldpunt, blijft ingemeten', runwayLine(all.find((x) => x.ident === 'EHAM')).laidOut, false);
// Nothing else moved: every other runway that is not taken from OSM or the
// hand still has the index's own ends.
const moved = all.filter((a, i) => a.runways.some((r, k) => {
  const raw = rows[i][6].filter((x) => x[6] !== 'water' || rows[i][6].every((y) => y[6] === 'water'))[k];
  return !r.measured && (r.leLat !== raw[0] || r.leLon !== raw[1] || r.heLat !== raw[2] || r.heLon !== raw[3]);
}));
// Amravati's one bad end already made rule 0 lay it out; now it has no ends
// either, rather than a line 75 km long.
is('velden met een verplaatste baan', moved.map((a) => a.ident).sort().join(' '), '19NY 89VA EGAH IN-0065 SASQ YKDD');

// The grid under a field's platform (fieldGrid in field.js). It is worked out
// from the pavement outwards; here is the way it used to be done, every cell
// of the box against every segment, and the two have to agree: the same
// cells, in the same order, at the same distance from the pavement.
{
  const HALF = { runway: 30, taxiway: 14, stand: 26 };
  const FADE = 55;
  const theOldWay = (ground) => {
    const parts = [];
    for (const line of ground.lines) {
      for (let i = 0; i + 1 < line.points.length; i += 1) parts.push({ a: line.points[i], b: line.points[i + 1], half: HALF[line.kind] });
    }
    for (const stand of ground.stands) parts.push({ a: stand, b: stand, half: HALF.stand });
    let south = 90; let north = -90; let west = 180; let east = -180;
    for (const part of parts) {
      for (const point of [part.a, part.b]) {
        south = Math.min(south, point.lat); north = Math.max(north, point.lat);
        west = Math.min(west, point.lon); east = Math.max(east, point.lon);
      }
    }
    const lonScale = eqM * Math.cos((((south + north) / 2) * Math.PI) / 180);
    const reach = Math.max(...parts.map((part) => part.half)) + FADE;
    south -= reach / eqM; north += reach / eqM; west -= reach / lonScale; east += reach / lonScale;
    const widthM = (east - west) * lonScale;
    const heightM = (north - south) * eqM;
    let cell = 25;
    let nx = Math.ceil(widthM / cell) + 1;
    let ny = Math.ceil(heightM / cell) + 1;
    let asked = 0;
    const nearest = (lat, lon) => {
      let best = Infinity;
      for (const { a, b, half } of parts) {
        asked += 1;
        const ax = (a.lon - lon) * lonScale; const ay = (a.lat - lat) * eqM;
        const dx = (b.lon - lon) * lonScale - ax; const dy = (b.lat - lat) * eqM - ay;
        const len2 = dx * dx + dy * dy;
        const t = len2 > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
        const d = Math.hypot(ax + dx * t, ay + dy * t) - half;
        if (d < best) best = d;
        if (best <= 0) return 0;
      }
      return Math.max(0, best);
    };
    let wanted = [];
    for (let guard = 0; guard < 6; guard += 1) {
      wanted = [];
      for (let j = 0; j < ny; j += 1) {
        for (let i = 0; i < nx; i += 1) {
          const away = nearest(south + (j * cell) / eqM, west + (i * cell) / lonScale);
          if (away <= FADE) wanted.push({ i, j, away });
        }
      }
      if (wanted.length <= 1600) break;
      cell *= 1.45;
      nx = Math.ceil(widthM / cell) + 1;
      ny = Math.ceil(heightM / cell) + 1;
    }
    return { cell, nx, ny, wanted, segments: parts.length, asked };
  };

  // An aerodrome from a seed: runways, taxiways that wander, stands in rows.
  let seed = 20261228;
  const rnd = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const aerodrome = (lat0, lon0, spanM, taxiways, stands) => {
    const k = eqM * Math.cos((lat0 * Math.PI) / 180);
    const at = (x, y) => ({ lat: lat0 + y / eqM, lon: lon0 + x / k });
    const lines = [
      { kind: 'runway', points: [at(-spanM / 2, 0), at(spanM / 2, 0)] },
      { kind: 'runway', points: [at(-spanM / 3, -spanM / 3), at(spanM / 4, spanM / 3)] },
    ];
    for (let n = 0; n < taxiways; n += 1) {
      let x = (rnd() - 0.5) * spanM;
      let y = (rnd() - 0.5) * spanM * 0.8;
      const points = [at(x, y)];
      const steps = 3 + Math.floor(rnd() * 8);
      for (let step = 0; step < steps; step += 1) {
        x += (rnd() - 0.5) * 160;
        y += (rnd() - 0.5) * 160;
        points.push(at(x, y));
      }
      lines.push({ kind: 'taxiway', points });
    }
    return { lines, stands: Array.from({ length: stands }, (_, n) => at(-400 + (n % 20) * 45, 250 + Math.floor(n / 20) * 70)) };
  };

  const compare = async (name, ground, grows) => {
    const began = performance.now();
    const old = theOldWay(ground);
    const oldMs = performance.now() - began;
    const clock = { t: 0, pauses: 0 };
    const tally = {};
    const started = performance.now();
    // A clock that jumps 4 ms each time it is read: every second look at it is
    // a slice used up, so the grid has to hand the page a turn again and again.
    const grid = await fieldGrid(ground, {
      now: () => { clock.t += 4; return clock.t; },
      pause: async () => { clock.pauses += 1; },
      tally,
    });
    const newMs = performance.now() - started;
    is(`${name}: zelfde rooster`, `${grid.nx}x${grid.ny} van ${grid.cell.toFixed(2)} m`, `${old.nx}x${old.ny} van ${old.cell.toFixed(2)} m`);
    is(`${name}: rooster ${grows ? 'gegroeid tot het in het budget past' : 'op 25 m gebleven'}`, grid.cell > 25, grows);
    const cells = (wanted, nx) => wanted.map((w) => w.j * nx + w.i).join(',');
    is(`${name}: zelfde ${old.wanted.length} cellen in dezelfde volgorde`, cells(grid.wanted, grid.nx) === cells(old.wanted, old.nx), true);
    let worst = 0;
    for (const w of old.wanted) worst = Math.max(worst, Math.abs(grid.away[w.j * grid.nx + w.i] - w.away));
    near(`${name}: grootste verschil in afstand tot de verharding over ${old.wanted.length} cellen (m)`, worst, 0, 1e-6);
    is(`${name}: de pagina krijgt tussendoor de beurt (${clock.pauses}x)`, clock.pauses > 0 && tally.slices === clock.pauses + 1, true);
    console.log(`       ${old.segments} segmenten: oud ${old.asked.toLocaleString('en')} afstanden in ${oldMs.toFixed(0)} ms, nu ${newMs.toFixed(1)} ms`);
    // Only where there is something to win: at a small field both are a few
    // milliseconds and the difference is the noise of the machine.
    if (grows) is(`${name}: minstens vijf keer zo snel als vanaf het rooster`, newMs * 5 < oldMs, true);
  };
  await compare('klein veld', aerodrome(45.6, 5.9, 1500, 12, 20), false);
  await compare('groot veld', aerodrome(52.3, 4.76, 3600, 140, 120), true);
  await compare('veld op het zuidelijk halfrond', aerodrome(-33.9, 151.2, 2600, 60, 40), true);
  is('zonder verharding geen rooster', await fieldGrid({ lines: [], stands: [] }), null);
}

console.log(bad === 0 ? '\nAlles klopt.' : `\n${bad} fout(en).`);
process.exit(bad === 0 ? 0 : 1);
