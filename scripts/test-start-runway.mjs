// Welke baan een vlucht op begint.
//
//   node scripts/test-start-runway.mjs
//
// Until now `startFrom` took the end OurAirports lists first, which is always
// the lower-numbered one. That is not a neutral default: a runway called 18
// points 180° and a runway called 36 points 000°, so every flight in this
// simulator began on a heading between 010° and 180°, and whenever the wind
// was out of the northern half it began downwind. At Schiphol it put you on
// 18R — the Polderbaan's landing direction, which is never used for
// departures — and Joris, who flies out of there, noticed.
//
// The wind rule itself was already in the file: the ATC panel has sorted the
// ends by headwind for months. Only the start was not asking. So what is
// checked here is that it asks, that it asks the same question, and that
// nothing happens when there is no answer.
import { startFrom } from '../src/fly/airports.js';
import { departureEnd, windRunways } from '../src/fly/approach.js';
import { findPlace, placeFor } from '../src/fly/places.js';
import { readFile } from 'node:fs/promises';

const FT = 0.3048;
let bad = 0;
const is = (what, got, want) => {
  const ok = String(got) === String(want);
  if (!ok) bad += 1;
  console.log(`${ok ? 'ok  ' : 'FOUT'}  ${what}: ${got}${ok ? '' : ` (verwacht ${want})`}`);
};
const near = (what, got, want, tol) => {
  const ok = Math.abs(got - want) <= tol;
  if (!ok) bad += 1;
  console.log(`${ok ? 'ok  ' : 'FOUT'}  ${what}: ${got.toFixed(1)}${ok ? '' : ` (verwacht ${want} ±${tol})`}`);
};
const wind = (deg, kt) => ({ source: 'metar', windDeg: deg, windKt: kt, gustKt: null });

// A 3000 m runway on exactly 090°, on the equator, so a metre east is a metre
// east in either coordinate.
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

console.log('Eén baan, twee richtingen');
const west = startFrom(field, departureEnd(field, wind(90, 12)));
is('wind uit het oosten: baan', west.runwayId, '09');
near('en de koers', west.heading, 90, 0.5);
near('en hij staat aan de westkant (m)', west.lon * 111320, -L / 2 + 90, 1);

const east = startFrom(field, departureEnd(field, wind(270, 12)));
is('wind uit het westen: baan', east.runwayId, '27');
near('en de koers', east.heading, 270, 0.5);
near('en hij staat aan de oostkant (m)', east.lon * 111320, L / 2 - 90, 1);

// Een tegenwindcomponent van een halve knoop is geen reden om een veld om te
// draaien; onder de vier knopen zegt het weer niets en blijft alles zoals het
// was. Dat is dezelfde plek als vroeger, en die controle is de regressietest.
console.log('\nGeen wind, geen mening');
const oldWay = startFrom(field);
for (const [what, report] of [
  ['windstil (2 kt)', wind(270, 2)],
  ['variabel (VRB)', wind(null, 8)],
  ['geen waarneming', null],
]) {
  const place = startFrom(field, departureEnd(field, report));
  is(`${what}: baan`, place.runwayId, oldWay.runwayId);
  near(`${what}: zelfde plek (m)`, place.lon * 111320, oldWay.lon * 111320, 0.001);
}

// Een verlegde drempel van 400 m op 900 m baan: de oude formule trok hem van
// het midden af en zette het vliegtuig achter de drempel. Hij hoort er nooit
// achter te staan.
console.log('\nEen baan die bijna helemaal verlegd is');
const shortL = 900;
const shortHalf = shortL / 2 / 111320;
const stub = {
  ident: 'STUB', name: 'Verlegd', lat: 0, lon: 0, elevationFt: 0, country: 'XX',
  runways: [{
    leLat: 0, leLon: -shortHalf, heLat: 0, heLon: shortHalf,
    lengthFt: shortL / FT, widthFt: 100 / FT, surface: 'ASP',
    leId: '09', heId: '27', leDisplacedFt: 400 / FT, heDisplacedFt: 0, measured: false,
  }],
};
const threshold = -shortL / 2 + 400;
// Beide wegen: met wind (via fromEnd) en zonder (de oude tak, waar elke
// windstille start langs gaat). Die tweede zette het vliegtuig veertig meter
// achter de verf, en de test hierboven keek er niet naar. Gevonden door review.
for (const [what, place] of [
  ['met wind', startFrom(stub, departureEnd(stub, wind(90, 12)))],
  ['windstil', startFrom(stub)],
]) {
  is(`${what}: baan`, place.runwayId, '09');
  // Voorbij de drempel en hoogstens de inzet verder — eenzijdig, want een
  // tolerantie om nul heen noemt veertig meter achter de verf ook goed.
  const past = place.lon * 111320 - threshold;
  is(`${what}: voor de drempel langs (${past.toFixed(1)} m voorbij)`, past >= -0.001 && past <= 91, 'true');
}

// Schiphol, met de wind van de ochtend waarop dit gemeld werd: 22009KT.
console.log('\nSchiphol, 22009KT');
const index = JSON.parse(await readFile(new URL('../public/airports/index.json', import.meta.url), 'utf8'));
const row = index.airports.find((r) => r[0] === 'EHAM');
const eham = {
  ident: row[0], name: row[1], lat: row[2], lon: row[3], elevationFt: row[4], country: row[5],
  runways: row[6].map(([leLat, leLon, heLat, heLon, lengthFt, widthFt, surface, leId, heId, leDisp, heDisp, leElev, heElev, lighted]) => ({
    leLat, leLon, heLat, heLon, lengthFt, widthFt, surface, leId, heId,
    leDisplacedFt: leDisp ?? 0, heDisplacedFt: heDisp ?? 0,
    leElevationFt: Number.isFinite(leElev) ? leElev : null,
    heElevationFt: Number.isFinite(heElev) ? heElev : null,
    lighted: lighted === 1, measured: false,
  })),
};
const schiphol = wind(220, 9);
const rows = windRunways(eham, schiphol, 0);
console.log(`    ${rows.slice(0, 4).map((r) => `${r.end.runway} ${r.head.toFixed(1)} kt`).join(' · ')}`);
const pc24 = startFrom(eham, departureEnd(eham, schiphol, 3280 * FT));
const a380 = startFrom(eham, departureEnd(eham, schiphol, 9800 * FT));
is('PC-24 krijgt de Oostbaan', pc24.runwayId, '22');
is('A380 krijgt de Kaagbaan', a380.runwayId, '24');
is('en geen van beide staat op 18R', [pc24.runwayId, a380.runwayId].includes('18R'), 'false');
near('A380-koers', a380.heading, 238, 2);
// Zonder wind is het weer de baan die de index eerst noemt, zoals altijd.
is('zonder waarneming: de eerste baan uit de index', startFrom(eham, departureEnd(eham, null)).runwayId, '18R');

// En eerst moet de start het veld kennen dat het menu aanbiedt. Het menu geeft
// een code door, en een code die de start niet herkent is Chambéry. Dat waren
// er 4.417 van de 29.460: alles wat OurAirports zelf nummerde (DE-0062).
console.log('\nElk veld uit de index is een start');
const lost = index.airports.map((r) => r[0]).filter((ident) => placeFor(ident)?.icao !== ident);
is(`velden die in Chambéry zouden beginnen${lost.length ? ` (${lost.slice(0, 3).join(', ')})` : ''}`, lost.length, 0);
is('een genummerd veld, met kleine letters uit een link', placeFor('de-0062')?.icao, 'de-0062');
is('een plek uit de lijst blijft die plek', placeFor('lflb') === findPlace('lflb') && Boolean(placeFor('lflb')), 'true');
is('en onzin is geen plek', [null, undefined, '', 'x', 'nowhere at all', '../x'].every((text) => placeFor(text) === null), 'true');

// Banen die maar één kant op gebruikt worden, zoals Joris opmerkte. Er zijn
// er twee soorten en maar één ervan staat in de data: een baan met verval
// wordt bergaf verlaten en bergop beland, in elke wind, omdat het alternatief
// niet vliegen is. Courchevel is 537 m op gemiddeld 12% met een klif onderaan.
console.log('\nBanen met verval');
const fromIndex = (ident) => {
  const r = index.airports.find((a) => a[0] === ident);
  return {
    ident: r[0], name: r[1], lat: r[2], lon: r[3], elevationFt: r[4], country: r[5],
    runways: r[6].map(([leLat, leLon, heLat, heLon, lengthFt, widthFt, surface, leId, heId, leDisp, heDisp, leElev, heElev, lighted]) => ({
      leLat, leLon, heLat, heLon, lengthFt, widthFt, surface, leId, heId,
      leDisplacedFt: leDisp ?? 0, heDisplacedFt: heDisp ?? 0,
      leElevationFt: Number.isFinite(leElev) ? leElev : null,
      heElevationFt: Number.isFinite(heElev) ? heElev : null,
      lighted: lighted === 1, measured: false,
    })),
  };
};
// Courchevel: de drempel van 04 ligt op 6583 ft, die van 22 op 6371 ft, dus
// 04 is bergaf. Onze eigen opmeting van het veld (public/fly/lflj.json, IGN
// RGE ALTI) zegt hetzelfde: laag punt 1943 m, hoog punt 2006 m, koers van
// laag naar hoog 223,9°.
const lflj = fromIndex('LFLJ');
for (const [what, report] of [
  ['windstil', wind(null, 0)],
  ['wind recht op 22', wind(220, 15)],
  ['wind recht op 04', wind(40, 15)],
  ['geen waarneming', null],
]) {
  is(`Courchevel, ${what}: vertrek bergaf op 04`, startFrom(lflj, departureEnd(lflj, report)).runwayId, '04');
}
// Lukla ligt andersom: 06 op 9134 ft, 24 op 9334 ft, dus bergaf is 24.
const vnlk = fromIndex('VNLK');
is('Lukla, windstil: vertrek bergaf op 24', startFrom(vnlk, departureEnd(vnlk, wind(null, 0))).runwayId, '24');
is('Lukla, wind recht op 06: nog steeds 24', startFrom(vnlk, departureEnd(vnlk, wind(60, 18))).runwayId, '24');

// En een vlak veld mag hier niets van merken: EHAM heeft beide
// drempelhoogtes, dus het verval is berekend en het is nul.
is('EHAM blijft op de wind beslissen', startFrom(eham, departureEnd(eham, schiphol, 9800 * FT)).runwayId, '24');

// ---------------------------------------------------------------------------
// En dan de bedrading, want alles hierboven kan kloppen terwijl main.js het
// nooit vraagt. Dit is dezelfde fout als de eerste versie van
// test-scenery-race.mjs: een controle die niet kan falen. Dus een echte
// pagina, met een /metar die een vaste waarneming teruggeeft, en de vraag of
// het vliegtuig op de baan staat die daarbij hoort.
import { startChrome } from './lib/chrome.mjs';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { once } from 'node:events';
import { extname, join, normalize } from 'node:path';

const PORT = 4527;
const CDP = 9837;
const DIST = new URL('../dist/', import.meta.url).pathname;
// EHAM 071125Z 22009KT: de waarneming van de ochtend waarop dit gemeld werd,
// vastgezet, want een test die de echte wind leest verandert van antwoord
// zodra de wind draait.
const OBSERVATION = [{
  icaoId: 'EHAM', reportTime: new Date().toISOString(), temp: 7, dewp: 6,
  wdir: 220, wspd: 9, visib: 4.35, altim: 1040, wxString: '-DZ',
  rawOb: 'METAR EHAM 071125Z 22009KT 7000 -DZ FEW003 BKN004 BKN010 07/06 Q1040',
  lat: 52.315, lon: 4.79, elev: -2, name: 'Amsterdam/Schiphol Arpt, NH, NL',
  cover: 'BKN', clouds: [{ cover: 'BKN', base: 400 }],
}];
const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.wasm': 'application/wasm', '.glb': 'model/gltf-binary',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml',
};
let metarAsked = 0;
const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/metar') {
    metarAsked += 1;
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(OBSERVATION));
    return;
  }
  const path = join(DIST, normalize(url.pathname === '/' ? '/index.html' : url.pathname));
  if (!path.startsWith(DIST)) { res.writeHead(403).end(); return; }
  try {
    if ((await stat(path)).isDirectory()) throw new Error('dir');
    res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' });
    createReadStream(path).pipe(res);
  } catch {
    res.writeHead(404).end('nee');
  }
});
server.listen(PORT);
await once(server, 'listening');

const chrome = startChrome([
  '--headless=new', `--remote-debugging-port=${CDP}`, '--no-sandbox', '--disable-gpu',
  '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--use-gl=angle',
  '--window-size=1024,640', 'about:blank',
], { stdio: 'ignore' });
const stop = () => { chrome.kill(); server.close(); };
process.on('exit', stop);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let socket = null;
try {
  let targets = null;
  for (let i = 0; i < 120 && !targets; i += 1) {
    try { targets = await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json(); }
    catch { await sleep(500); }
  }
  socket = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
  let id = 0;
  const pending = new Map();
  await once(socket, 'open');
  socket.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) { const w = pending.get(msg.id); pending.delete(msg.id); w(msg); }
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const n = ++id;
    const timer = setTimeout(() => { pending.delete(n); reject(new Error(`${method} zweeg`)); }, 120000);
    pending.set(n, (msg) => { clearTimeout(timer); if (msg.error) reject(new Error(msg.error.message)); else resolve(msg); });
    socket.send(JSON.stringify({ id: n, method, params }));
  });
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    return r.result?.result?.value;
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/fly.html?start=EHAM&fdm=simple` });
  let up = false;
  for (let i = 0; i < 120 && !up; i += 1) {
    up = await evaluate('!!window.__fly?.viewer');
    if (!up) await sleep(500);
  }

  console.log('\nEen echte start op EHAM, met 22009KT uit de proxy');
  is('de pagina kwam op', up, 'true');
  is('en hij heeft het weer gevraagd', metarAsked > 0, 'true');
  const where = JSON.parse(await evaluate(`JSON.stringify((() => {
    const c = window.__fly.viewer.camera;
    const p = window.Cesium?.Cartographic?.fromCartesian?.(c.positionWC) ?? null;
    return {
      heading: (c.heading * 180 / Math.PI + 360) % 360,
      lat: p ? p.latitude * 180 / Math.PI : null,
      lon: p ? p.longitude * 180 / Math.PI : null,
    };
  })())`));
  // De Oostbaan ligt op 221°, de Polderbaan op 183°. Dat zijn 38 graden
  // verschil: geen enkele meetonzekerheid haalt die twee door elkaar.
  near('de koers van het vliegtuig', where.heading, 221, 6);
  if (Math.abs(where.heading - 183) < 6) { bad += 1; console.log('FOUT  hij staat alsnog op 18R'); }

  // En met de wind uitgezet verandert er niets aan het vliegtuig, ook niet de
  // baan waar het op staat. `?wind=0` zegt dat niets aan het vliegen mag
  // veranderen zonder dat de piloot erom vroeg, en het op een andere baan
  // zetten op gezag van een waarneming is precies dat. Gevonden door review.
  // De vorige pagina eerst onherkenbaar maken. Page.navigate keert terug
  // zodra het navigeren begint, niet als het klaar is, dus de lus hieronder
  // kan nog even het óude document ondervragen — en die stond op 221°, wat
  // deze controle op de verkeerde pagina zou laten slagen of falen. De eerste
  // navigatie had dit probleem niet omdat die van about:blank vertrok.
  // Gevonden door review.
  await evaluate('delete window.__fly');
  await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/fly.html?start=EHAM&fdm=simple&wind=0` });
  let again = false;
  for (let i = 0; i < 120 && !again; i += 1) {
    again = await evaluate('!!window.__fly?.viewer');
    if (!again) await sleep(500);
  }
  const still = Number(await evaluate('(window.__fly.viewer.camera.heading * 180 / Math.PI + 360) % 360'));
  // Alleen de koers, niet het aantal verzoeken: de weermodule zelf haalt met
  // ?wind=0 nog steeds een waarneming op, en dat hoort ook — de schakelaar
  // gaat over wat het vliegtuig voelt, niet over wat het ATC-paneel weet.
  near('met ?wind=0 staat hij op de Polderbaan zoals vroeger', still, 183, 6);
} catch (error) {
  bad += 1;
  console.log(`FOUT  de paginacontrole liep vast: ${error.message}`);
}
stop();

console.log(bad ? `\n${bad} van de controles faalde.` : '\nAlles goed.');
process.exit(bad ? 1 : 0);
