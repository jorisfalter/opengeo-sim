#!/usr/bin/env node
// Wat het plafond van een kernvak weggooit, en of de sortering ernaast zit.
//
//   node scripts/measure-sort.mjs queens brooklyn
//
// Leest de Overpass-cache van een al gebakken vak, dus het kost geen enkele
// nieuwe vraag aan een publieke server; een vak zonder cache zegt het en
// wordt overgeslagen. Het bakt niets en schrijft niets.
//
// Het deelt zijn rekenregels met de bakker via scenery-boxes.mjs, en dat is
// niet netheid maar noodzaak: de eerste versie schreef ze over, miste
// daardoor owns(), en telde gebouwen mee die naar het buurvak gaan. Voor
// Queens waren dat er 4.250 van de 179.234, en 401 van de 4.391 boven
// veertien meter — allemaal wel degelijk gebakken, alleen in brooklyn.json.
// Die stonden dus op het conto van het plafond terwijl ze er niets mee te
// maken hadden. Gevonden door review.
//
// Want de voor de hand liggende verdachte was het niet. Een kern vraagt alles
// op, sorteert op volume (grondvlak x hoogte) en houdt de eerste
// MAX_BUILDINGS. De klacht daarover was dat zo'n vak volloopt met loodsen:
// platte dingen van tweeduizend vierkante meter en drie meter hoog, die je
// van acht kilometer niet ziet. Dat is waar - maar het kost bijna niets.
//
// Wat het oog van een gebouw ziet is zijn silhouet: breedte x hoogte, en de
// breedte is ongeveer de wortel van het grondvlak. Op die maat is sorteren op
// volume binnen een procent van sorteren op silhouet, en sorteren op hoogte
// eerst is er negen procent slechter aan, omdat het de brede lage dingen
// weggooit die wel een zichtbare wand zijn. De sortering is dus goed.
//
// Het plafond is de rem. Dit script is er om dat opnieuw te kunnen meten voor
// een vak voordat iemand aan dat plafond gaat zitten.
import { readFileSync, existsSync } from 'node:fs';
import {
  MIN_FOOTPRINT, MAX_BUILDINGS, AREAS, footprintArea, centroid, heightOf, owns,
} from './scenery-boxes.mjs';

// 0,88 milliradiaal per pixel: Cesium's standaard beeldhoek over 1280 x 657.
const MRAD = 0.00088;
const px = (height, km) => height / (km * 1000 * MRAD);
const nl = (n) => n.toLocaleString('nl-NL');

const ids = process.argv.slice(2).filter((a) => !a.startsWith('--'));
if (!ids.length) {
  console.error('Geef een of meer gebieden: node scripts/measure-sort.mjs queens brooklyn');
  process.exit(1);
}

let measured = 0;
for (const id of ids) {
  if (!AREAS[id]) {
    console.error(`${id}: geen vak met die naam. Kies uit: ${Object.keys(AREAS).join(', ')}`);
    continue;
  }
  // Een ringcache draagt zijn drempel in de naam; welke dat is staat in AREAS.
  // (Sinds 2026-12-06 bewaart cachedOverpass de vraag naast het antwoord, dus
  // de naam is niet meer het enige wat een verplaatste grens tegenhoudt. Hier
  // wordt alleen gelezen, dus dit pad moet die naam wel blijven volgen.)
  const area = AREAS[id];
  const path = area.ring
    ? `data/scenery/${id}.v${area.floor ?? 14}.overpass.json`
    : `data/scenery/${id}.overpass.json`;
  if (!existsSync(path)) {
    console.error(`${id}: geen cache op ${path} — eerst bakken`);
    continue;
  }
  const raw = JSON.parse(readFileSync(path, 'utf8'));
  // Precies de keten uit build-scenery.mjs, in dezelfde volgorde: geometrie,
  // minimaal grondvlak, eigenaarschap, en voor een ring ook de drempel. Wat
  // hier overblijft is wat de bakker te sorteren krijgt, en niets anders.
  const floor = area.floor ?? 14;
  const all = raw.elements
    .filter((way) => way.type === 'way' && way.tags?.building && way.geometry?.length > 3)
    .map((way) => {
      const points = way.geometry.filter(Boolean);
      return { points, area: footprintArea(points), h: heightOf(way.tags), tags: way.tags };
    })
    .filter((b) => b.area >= MIN_FOOTPRINT)
    .filter((b) => owns(id, centroid(b.points)))
    .filter((b) => !area.ring || b.h >= floor);
  if (!all.length) {
    console.error(`${id}: geen gebouwen in de cache na filteren`);
    continue;
  }

  const take = (score) => [...all].sort((a, b) => score(b) - score(a)).slice(0, MAX_BUILDINGS);
  const byVolume = take((b) => b.area * b.h);
  const byHeight = take((b) => b.h);
  const bySilhouette = take((b) => Math.sqrt(b.area) * b.h);
  const above = (set, metres) => set.filter((b) => b.h >= metres).length;
  const silhouette = (set) => Math.round(set.reduce((t, b) => t + Math.sqrt(b.area) * b.h, 0));

  console.log(`\n${id}: ${nl(all.length)} eigen gebouwen boven ${MIN_FOOTPRINT} m², plafond ${nl(MAX_BUILDINGS)}`);
  const row = (name, set) => console.log(
    `  ${name.padEnd(22)} >=14 m ${nl(above(set, 14)).padStart(6)}`
    + `   >=25 m ${nl(above(set, 25)).padStart(5)}`
    + `   >=50 m ${nl(above(set, 50)).padStart(4)}`
    + `   silhouet ${nl(silhouette(set)).padStart(11)} m²`,
  );
  row('het hele vak', all);
  row('volume (nu)', byVolume);
  row('hoogte eerst', byHeight);
  row('silhouet', bySilhouette);
  const missed = above(all, 14) - above(byVolume, 14);
  console.log(`  het plafond laat ${nl(missed)} gebouwen boven 14 m liggen`
    + ` (op 8 km is 20 m ${px(20, 8).toFixed(1)} px en 8 m ${px(8, 8).toFixed(1)} px)`);
  measured += 1;
}
// Stilte is hier hetzelfde probleem als bij de survey: niets gemeten moet
// niet als "niets te melden" kunnen lezen.
if (!measured) process.exit(1);
