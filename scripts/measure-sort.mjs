#!/usr/bin/env node
// Wat het plafond van een kernvak weggooit, en of de sortering ernaast zit.
//
//   node scripts/measure-sort.mjs queens brooklyn
//
// Leest de Overpass-cache van een al gebakken vak, dus het kost geen enkele
// nieuwe vraag aan een publieke server; een vak zonder cache zegt het en
// wordt overgeslagen. Het bakt niets en schrijft niets.
//
// Dit bestaat omdat de voor de hand liggende verdachte het niet was. Een kern
// vraagt alles op, sorteert op volume (grondvlak x hoogte) en houdt de eerste
// MAX_BUILDINGS. De klacht daarover was dat zo'n vak volloopt met loodsen:
// platte dingen van tweeduizend vierkante meter en drie meter hoog, die je
// van acht kilometer niet ziet. Dat is waar — maar het kost bijna niets.
//
// Wat het oog van een gebouw ziet is zijn silhouet: breedte x hoogte, en de
// breedte is ongeveer de wortel van het grondvlak. Op die maat is sorteren op
// volume binnen een procent van sorteren op silhouet, en sorteren op hoogte
// eerst is er negen procent slechter aan, omdat het de brede lage dingen
// weggooit die wél een zichtbare wand zijn. De sortering is dus goed.
//
// Het plafond is de rem. Brooklyn heeft 11.674 gebouwen boven veertien meter
// in één vak en er mogen zesduizend in totaal mee, dus de band van veertien
// tot dertig meter — de massa waaraan je een stad op vijf à vijftien kilometer
// herkent — is wat eraf valt. Dit script is er om dat opnieuw te kunnen
// meten voor een vak voordat iemand aan dat plafond gaat zitten.
import { readFileSync, existsSync } from 'node:fs';

// Dezelfde tabel en dezelfde hoogteregel als de bakker. Als die daar
// verandert, verandert hier niets mee, en dan liegt dit script. Daarom staat
// het getal dat het rapporteert altijd met een datum in TODO.md.
const BY_TYPE = {
  chapel: 9, church: 16, cathedral: 30, hangar: 10, terminal: 12,
  apartments: 14, residential: 9, house: 7, detached: 7, bungalow: 5,
  hotel: 15, commercial: 9, retail: 7, industrial: 10, warehouse: 9,
  barn: 7, farm: 8, chalet: 9, garage: 3, garages: 3, shed: 3, roof: 3,
  school: 9, hospital: 18, office: 16, tower: 25,
};
const heightOf = (tags) => {
  const direct = Number.parseFloat(tags.height ?? '');
  if (Number.isFinite(direct) && direct > 1 && direct < 900) return direct;
  const levels = Number.parseFloat(tags['building:levels'] ?? '');
  if (Number.isFinite(levels) && levels > 0) return levels * 3 + 1.5;
  return BY_TYPE[tags.building] ?? BY_TYPE[tags['building:part']] ?? 8;
};

const R = 6378137;
const toRad = (deg) => (deg * Math.PI) / 180;
function footprintArea(points) {
  if (points.length < 3) return 0;
  const lat0 = toRad(points[0].lat);
  const xy = points.map((p) => [R * toRad(p.lon) * Math.cos(lat0), R * toRad(p.lat)]);
  let sum = 0;
  for (let i = 0; i < xy.length; i += 1) {
    const [x1, y1] = xy[i];
    const [x2, y2] = xy[(i + 1) % xy.length];
    sum += x1 * y2 - x2 * y1;
  }
  return Math.abs(sum) / 2;
}

const CAP = 6000;
const MIN_FOOTPRINT = 40;
// 0,88 milliradiaal per pixel: Cesium's standaard beeldhoek over 1280 x 657.
const MRAD = 0.00088;
const px = (height, km) => height / (km * 1000 * MRAD);

const ids = process.argv.slice(2).filter((a) => !a.startsWith('--'));
if (!ids.length) {
  console.error('Geef een of meer gebieden: node scripts/measure-sort.mjs queens brooklyn');
  process.exit(1);
}

let measured = 0;
for (const id of ids) {
  // Een ringcache draagt zijn drempel in de naam; welke dat is weet dit
  // script niet, dus het probeert de kernnaam en zegt het als die er niet is.
  const path = `data/scenery/${id}.overpass.json`;
  if (!existsSync(path)) {
    console.error(`${id}: geen cache op ${path} — eerst bakken, of het is een ring (die heet ${id}.v<drempel>.overpass.json)`);
    continue;
  }
  const raw = JSON.parse(readFileSync(path, 'utf8'));
  const all = raw.elements
    .filter((way) => way.type === 'way' && way.tags?.building && Array.isArray(way.geometry))
    .map((way) => {
      const points = way.geometry.filter(Boolean);
      return { area: footprintArea(points), h: heightOf(way.tags), tags: way.tags };
    })
    .filter((b) => b.area >= MIN_FOOTPRINT);
  if (!all.length) {
    console.error(`${id}: geen gebouwen in de cache`);
    continue;
  }

  const take = (score) => [...all].sort((a, b) => score(b) - score(a)).slice(0, CAP);
  const byVolume = take((b) => b.area * b.h);
  const byHeight = take((b) => b.h);
  const bySilhouette = take((b) => Math.sqrt(b.area) * b.h);
  const above = (set, metres) => set.filter((b) => b.h >= metres).length;
  const silhouette = (set) => Math.round(set.reduce((t, b) => t + Math.sqrt(b.area) * b.h, 0));

  console.log(`\n${id}: ${all.length} gebouwen boven ${MIN_FOOTPRINT} m², plafond ${CAP}`);
  const row = (name, set) => console.log(
    `  ${name.padEnd(22)} >=14 m ${String(above(set, 14)).padStart(5)}`
    + `   >=25 m ${String(above(set, 25)).padStart(4)}`
    + `   >=50 m ${String(above(set, 50)).padStart(3)}`
    + `   silhouet ${silhouette(set).toLocaleString('nl-NL').padStart(11)} m²`,
  );
  row('het hele vak', all);
  row('volume (nu)', byVolume);
  row('hoogte eerst', byHeight);
  row('silhouet', bySilhouette);
  const missed = above(all, 14) - above(byVolume, 14);
  console.log(`  het plafond laat ${missed.toLocaleString('nl-NL')} gebouwen boven 14 m liggen`
    + ` (op 8 km is 20 m ${px(20, 8).toFixed(1)} px en 8 m ${px(8, 8).toFixed(1)} px)`);
  measured += 1;
}
// Stilte is hier hetzelfde probleem als bij de survey: niets gemeten moet
// niet als "niets te melden" kunnen lezen.
if (!measured) process.exit(1);
