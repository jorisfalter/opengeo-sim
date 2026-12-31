// The approach lighting, checked against the published figures.
//
// src/fly/runwaylamps.js decides where every lamp of a runway goes and when
// the strobes among them fire. None of that needs a browser, and none of it
// is visible in a screenshot in a way that would catch an error: a crossbar
// at 200 m instead of 300 looks exactly like a crossbar. So it is checked
// here, against the numbers in the annex rather than against itself.
//
// The one thing this cannot check is whether the rabbit *reads* as a ball of
// light running in. That is scripts/shot.mjs and a pair of eyes.
import {
  runwayLamps,
  runwaySystem,
  flasherLit,
  lampGlow,
  murkOf,
  murkRange,
  APPROACH_RUN,
  APPROACH_STEP,
  CROSSBAR_AT,
  EDGE_STEP,
  FLASH_FROM,
  FLASH_PERIOD_MS,
  FLASH_SWEEP_MS,
  HALO_CLEAR_M,
  DAY_APPROACH_ALPHA,
  LAMP_RANGE_M,
  STEADY,
  APPROACH_MIN_LENGTH,
  hasApproachLights,
} from '../src/fly/runwaylamps.js';
import { routesFrom } from '../src/fly/movements.js';
import { readFileSync } from 'node:fs';

let bad = 0;
const ok = (what, detail = '') => console.log(`  ok  ${what}${detail ? ` — ${detail}` : ''}`);
const fail = (what, detail) => {
  bad += 1;
  console.log(`  XX  ${what}${detail ? ` — ${detail}` : ''}`);
};
const check = (cond, what, detail = '') => (cond ? ok(what, detail) : fail(what, detail));

// A big runway, a small one, and one with the threshold moved in — which is
// the case that catches a layout written as if `along` started at the
// pavement rather than at the place you are allowed to touch down.
const BIG = { lengthM: 3600, widthM: 45 };
const SMALL = { lengthM: 1100, widthM: 23 };
const DISPLACED = { lengthM: 3000, widthM: 45, displacedM: 400 };

console.log('De baan zelf');
{
  const lamps = runwayLamps(BIG);
  // The bars also lie across the runway, so an edge is a lamp off the
  // centreline that is not part of one.
  const edges = lamps.filter((l) => Math.abs(l.across) > 1 && l.along >= 0
    && (l.colour === 'white' || l.colour === 'amber'));
  const left = edges.filter((l) => l.across < 0).map((l) => l.along).sort((a, b) => a - b);
  const gaps = left.slice(1).map((v, i) => v - left[i]);
  check(gaps.every((gap) => gap <= EDGE_STEP + 0.5),
    'randlichten staan niet verder dan 60 m uit elkaar', `grootste gat ${Math.max(...gaps)} m`);
  check(edges.filter((l) => l.across > 0).length === left.length,
    'even veel links als rechts', `${left.length} per kant`);
  check(edges.every((l) => Math.abs(Math.abs(l.across) - BIG.widthM / 2) < 0.01),
    'ze staan op de rand van het beton', `${BIG.widthM / 2} m uit het hart`);

  // Amber over the last 600 m, and nowhere else.
  const amber = lamps.filter((l) => l.colour === 'amber');
  check(amber.length > 0 && amber.every((l) => l.along >= BIG.lengthM - 600 - 0.5),
    'de laatste 600 m is amber', `${amber.length} lampen`);
  check(runwayLamps(SMALL).every((l) => l.colour !== 'amber'),
    'een korte baan krijgt geen waarschuwing', `${SMALL.lengthM} m`);

  const green = lamps.filter((l) => l.colour === 'green');
  const red = lamps.filter((l) => l.colour === 'red');
  check(green.length === 16 && green.every((l) => Math.abs(l.along) < 0.01),
    'de drempelbalk is groen, staat op de drempel en heeft om de 3 m een lamp', `${green.length} lampen`);
  check(red.length === 7 && red.every((l) => Math.abs(l.along - BIG.lengthM) < 0.01),
    'de eindbalk is rood en staat op het eind', `${red.length} lampen`);
}

console.log('Voor de drempel');
{
  const lamps = runwayLamps(BIG);
  const centre = lamps
    .filter((l) => l.along < 0 && Math.abs(l.across) < 0.01 && l.flash === undefined)
    .map((l) => -l.along)
    .sort((a, b) => a - b);
  check(centre.length === APPROACH_RUN / APPROACH_STEP,
    'de hartlijn loopt 900 m door', `${centre.length} lampen, tot ${Math.max(...centre)} m`);
  check(centre.every((at, i) => Math.abs(at - (i + 1) * APPROACH_STEP) < 0.01),
    'elke 30 m een lamp');

  const across = (at) => lamps.filter((l) => Math.abs(l.along - at) < 0.01 && l.flash === undefined)
    .map((l) => l.across).sort((a, b) => a - b);
  const bar = across(-CROSSBAR_AT);
  check(bar[0] === -15 && bar.at(-1) === 15 && bar.every((v, i) => i === 0 || (v > bar[i - 1] && v - bar[i - 1] <= 2.7)),
    'er is een dichte dwarsbalk van 30 m op 300 m', `${bar.length} lampen`);
  check(String(across(-600)) === '-2,-1,0,1,2', 'elke andere plek is een balkje van vijf', across(-600).join(' '));
  check(lamps.filter((l) => l.fine).every((l) => !l.approach && l.flash === undefined),
    'wat dicht op elkaar staat heeft geen dagstand');
  check(!lamps.some((l) => l.along < 0 && l.colour === 'red'), 'geen rode rijen zonder landingszone erachter');
}

console.log('De lampen in de baan van een groot veld');
{
  const HUB = 200;
  const lamps = runwayLamps(BIG, HUB);
  const middle = lamps.filter((l) => l.fine && l.across === 0 && l.along > 0);
  check(middle.every((l, i) => l.along === (i + 1) * 15) && BIG.lengthM - middle.at(-1).along === 15,
    'om de 15 m een lamp op het hart, over de hele baan', `${middle.length} lampen`);
  const colours = (from, to) => middle.filter((l) => BIG.lengthM - l.along <= from && BIG.lengthM - l.along > to).map((l) => l.colour);
  check(colours(Infinity, 900).every((c) => c === 'white'), 'wit tot 900 m voor het eind');
  const mixed = colours(900, 300);
  check(mixed.length === 40 && mixed.every((c, i) => i === 0 || c !== mixed[i - 1]), 'dan om en om rood en wit');
  check(colours(300, 0).every((c) => c === 'red'), 'en de laatste 300 m rood');

  const zone = lamps.filter((l) => l.fine && l.along > 0 && l.across !== 0);
  check(zone.length === 30 * 6 && zone.every((l) => l.colour === 'white' && l.along <= 900 && l.along % 30 === 0),
    'de landingszone is 900 m, om de 30 m twee balkjes van drie', `${zone.length} lampen`);
  check(Math.min(...zone.map((l) => Math.abs(l.across))) === 9, 'met 18 m ertussen');
  const rows = lamps.filter((l) => l.along < 0 && l.colour === 'red');
  check(rows.length === 9 * 6 && Math.min(...rows.map((l) => l.along)) === -270
    && String([...new Set(rows.map((l) => Math.abs(l.across)))].sort()) === String([...new Set(zone.map((l) => Math.abs(l.across)))].sort()),
    'rode rijen over de laatste 270 m, in lijn met de landingszone', `${rows.length} lampen`);
  const fine = lamps.filter((l) => l.fine);
  const others = new Set(lamps.filter((l) => !l.fine).map((l) => `${l.along}/${l.across}`));
  check(new Set(fine.map((l) => `${l.along}/${l.across}`)).size === fine.length && !fine.some((l) => others.has(`${l.along}/${l.across}`)),
    'geen van die lampen staat op een andere', `${fine.length} van de ${lamps.length}`);

  // The threshold moved in: the end is that much nearer, and so is the red.
  const moved = runwayLamps(DISPLACED, HUB).filter((l) => l.fine && l.across === 0 && l.along > 0);
  check(moved.at(-1).along < 2600 && moved.every((l) => l.along < 2300 || l.colour === 'red')
    && moved.filter((l) => l.along < 1700).every((l) => l.colour === 'white'),
    'bij een verplaatste drempel telt het rood vanaf het echte eind');

  const has = (runway, routes) => Object.entries(runwaySystem(runway, routes)).filter(([, yes]) => yes).map(([name]) => name).join(' ');
  check(has(BIG, null) === 'approach' && has(BIG) === 'approach' && has(BIG, 9) === 'approach',
    'zonder lijndiensten, of zolang niemand het weet, blijft het erbuiten');
  check(has({ ...BIG, lengthM: 2500 }, HUB) === 'approach centreline', 'een baan van 2500 m krijgt alleen de middenlijn');
  check(has({ ...BIG, surface: 'soft' }, HUB) === '' && has(SMALL, HUB) === '', 'gras en korte banen niets');

  const table = JSON.parse(readFileSync(new URL('../public/airports/routes.json', import.meta.url)));
  const routes = routesFrom(table);
  check([...routes.values()].reduce((a, b) => a + b, 0) === table.routes.length, 'elke route vertrekt ergens', `${routes.size} velden`);
  for (const [ident, want] of [['EHAM', 'approach centreline touchdown'], ['KJFK', 'approach centreline touchdown'],
    ['LFLB', 'approach'], ['LFQM', '']]) {
    const lengthM = { EHAM: 3500, KJFK: 3682, LFLB: 2020, LFQM: 1400 }[ident];
    check(has({ lengthM, widthM: 45 }, routes.get(ident) ?? 0) === want, `${ident}: ${want || 'alleen randen en balken'}`, `${routes.get(ident) ?? 0} routes`);
  }
}

console.log('Het konijn');
{
  const flash = runwayLamps(BIG).filter((l) => l.flash !== undefined);
  const orders = flash.map((l) => l.flash).sort((a, b) => a - b);
  check(flash.length === (APPROACH_RUN - FLASH_FROM) / 30 + 1,
    'de flitsers staan over de buitenste 600 m', `${flash.length} stuks`);
  check(orders.every((o, i) => o === i), 'ze zijn op volgorde genummerd');
  const first = flash.find((l) => l.flash === 0);
  const last = flash.find((l) => l.flash === flash.length - 1);
  check(first.along < last.along,
    'nummer 0 staat het verst weg, dus de golf loopt naar binnen',
    `${-first.along} m naar ${-last.along} m`);
  check(flash.every((l) => Math.abs(l.across) < 0.01), 'ze staan op het hart');

  // Over one period every lamp fires exactly once, and the sweep is over
  // long before the next one starts — otherwise two balls are in the air.
  const total = flash.length;
  const fired = new Set();
  let busiest = 0;
  let quiet = 0;
  for (let t = 0; t < FLASH_PERIOD_MS; t += 1) {
    let lit = 0;
    for (let i = 0; i < total; i += 1) {
      if (flasherLit(t, i, total)) {
        fired.add(i);
        lit += 1;
      }
    }
    busiest = Math.max(busiest, lit);
    if (lit === 0) quiet += 1;
  }
  check(fired.size === total, 'elke flitser komt elke periode aan de beurt',
    `${fired.size} van ${total}`);
  check(busiest >= 2 && busiest <= 9,
    'het is een bal licht, geen lamp en ook niet de hele balk',
    `hoogstens ${busiest} tegelijk aan`);
  check(quiet > FLASH_PERIOD_MS / 3,
    'en daarna is het stil tot de volgende keer', `${quiet} ms van de ${FLASH_PERIOD_MS} donker`);
  check(flasherLit(7, 3, total) === flasherLit(7 + FLASH_PERIOD_MS, 3, total),
    'twee keer per seconde, en elke keer hetzelfde');
  check(!flasherLit(FLASH_SWEEP_MS + 100, total - 1, total),
    'de golf is op voordat de periode om is');
}

console.log('Zicht');
{
  const clear = murkOf(HALO_CLEAR_M + 5000, 1);
  const mist = murkOf(1500, 1);
  const day = murkOf(1500, 0);
  check(clear.halo === 0, 'in heldere lucht is een lamp een lamp', `halo ${clear.halo}`);
  check(mist.halo > 0.2, 'in mist krijgt hij een glans', `halo ${mist.halo.toFixed(2)}`);
  check(day.halo < mist.halo, 'overdag minder dan s nachts',
    `${day.halo.toFixed(2)} tegen ${mist.halo.toFixed(2)}`);
  check(mist.reach > 1500 && mist.reach < 3000,
    'een lamp draagt verder dan het gemelde zicht, maar niet veel verder',
    `${Math.round(mist.reach)} m bij 1500 m zicht`);
  check(murkOf(50, 1).reach >= 900,
    'en in de dikste mist blijft er iets te zien', `${murkOf(50, 1).reach} m`);
  const steps = [400, 1000, 2000, 5000, 9000].map((v) => murkOf(v, 1).halo);
  check(steps.every((v, i) => i === 0 || v < steps[i - 1]),
    'dikkere lucht is altijd meer glans dan dunnere');
}

console.log('Overdag');
{
  // What was reported: Fiumicino and Zürich at nine in the morning, clear,
  // with the runway lit like hell while the rest of the field was correctly
  // dark. A lamp in sunlight is not a lamp you can see.
  const noon = lampGlow(9999, 0);
  const night = lampGlow(9999, 1);
  const dusk = lampGlow(9999, 0.5);
  const fogday = lampGlow(400, 0);
  check(noon.runway === 0, 'bij helder weer overdag staan de baanlichten uit',
    `alpha ${noon.runway}`);
  check(noon.approach > 0 && noon.approach <= 0.25,
    'de naderingslichten houden hun dagstand', `alpha ${noon.approach}`);
  check(noon.approach === DAY_APPROACH_ALPHA, 'en die is precies de dagstand');
  check(noon.flash === 0, 'het konijn loopt niet in de zon');
  check(noon.size < 1, 'en een lamp is overdag ook kleiner', `maal ${noon.size}`);
  check(night.runway === 1 && night.approach === 1 && night.size === 1,
    's nachts verandert er niets aan wat er al was');
  check(night.flash > 0.9, 'en het konijn loopt op volle kracht', `alpha ${night.flash.toFixed(2)}`);
  check(dusk.runway > 0.5, 'in de schemering zijn ze al over de helft',
    `alpha ${dusk.runway.toFixed(2)} bij nacht 0,5`);
  check(dusk.runway < night.runway, 'maar nog niet zo ver als s nachts');
  check(fogday.runway > 0.9,
    'in dikke mist branden ze ook op klaarlichte dag — daar zijn ze voor',
    `alpha ${fogday.runway.toFixed(2)} bij 400 m zicht`);
  check(fogday.flash > 0.9, 'en het konijn ook');
  check(STEADY.runway === 1 && STEADY.approach === 1 && STEADY.flash === 0,
    'zonder weer branden de lampen rustig en flitst er niets');
  check(lampGlow(5000, 0).runway > 0.3 && lampGlow(5000, 0).runway < 0.7,
    'bij 5 km waas overdag komen ze halverwege op',
    `alpha ${lampGlow(5000, 0).runway.toFixed(2)}`);
  const rising = [9999, 8000, 6000, 4000, 2000, 800].map((v) => lampGlow(v, 0).runway);
  check(rising.every((v, i) => i === 0 || v > rising[i - 1]),
    'minder zicht is altijd meer lamp, nooit minder');
  const dawn = [0, 0.2, 0.4, 0.6, 0.8, 1].map((n) => lampGlow(9999, n).runway);
  check(dawn.every((v, i) => i === 0 || v > dawn[i - 1]),
    'en donkerder is altijd meer lamp');
}

console.log('Hoe ver een lamp draagt');
{
  // The other half of the same report: the runway murked away at Schiphol in
  // 2.4 km while the apron five kilometres beyond it was at full blaze.
  const EDGE = 7000;
  const MAST = 26000;
  check(murkRange(MAST, 40000) === MAST, 'in heldere lucht houdt een lamp zijn eigen bereik',
    `${murkRange(MAST, 40000)} m`);
  check(murkRange(MAST, 60000) === MAST, 'en als er geen weer gemeld is ook');
  // The first version cut at 9999 "because that is the METAR code for ten
  // kilometres or more". weather.js has already turned that into forty
  // kilometres before anything here sees it, so all the threshold did was
  // put a step in the middle of ordinary haze.
  const around = [9500, 9900, 9999, 10000, 10100, 10500].map((v) => murkRange(MAST, v));
  const steps = around.slice(1).map((v, i) => Math.abs(v - around[i]));
  check(Math.max(...steps) < 900,
    'en er zit geen drempel in: vijftig meter klimmen mag de masten niet laten opspringen',
    `grootste sprong ${Math.round(Math.max(...steps))} m`);
  const mist = murkRange(MAST, 2400);
  check(mist < 5000, 'in 2,4 km mist staat het platform niet meer op vijf kilometer aan',
    `${Math.round(mist)} m`);
  check(murkRange(EDGE, 2400) === mist,
    'baan en platform worden met hetzelfde zicht afgesneden');
  check(murkRange(EDGE, 8000) === EDGE,
    'maar een taxibaanlamp houdt zijn eigen bereik zolang de lucht het toelaat',
    `${murkRange(EDGE, 8000)} m`);
  // The whole point of one function: in murk thick enough to matter, the
  // runway and the apron are cut to the same distance.
  check(murkRange(LAMP_RANGE_M, 2400) === murkRange(MAST, 2400),
    'de baan en het platform worden in mist op precies dezelfde afstand afgesneden',
    `${Math.round(murkRange(LAMP_RANGE_M, 2400))} m`);
  check(murkRange(MAST, 8000) < MAST && murkRange(MAST, 8000) > 10000,
    'en een mast draagt in lichte waas nog ver, maar niet zesentwintig kilometer',
    `${Math.round(murkRange(MAST, 8000))} m`);
  const cuts = [9000, 6000, 3000, 1000, 300].map((v) => murkRange(MAST, v));
  check(cuts.every((v, i) => i === 0 || v < cuts[i - 1]),
    'dikkere lucht snijdt altijd dieper');
  check(murkRange(MAST, 100) >= 900, 'en in de dikste mist blijft het dichtbij zichtbaar',
    `${murkRange(MAST, 100)} m`);
}

console.log('Welke banen iets voor de drempel hebben');
{
  // Every lit runway used to get 900 m of approach lights and the rabbit,
  // so a club strip shone like Frankfurt. The figures in runwaylamps.js are
  // the FAA's record of what is installed; here only that the rule holds.
  const front = (runway) => runwayLamps(runway).filter((l) => l.approach);
  check(front(SMALL).length === 0, 'een korte baan krijgt geen naderingslichten',
    `${SMALL.lengthM} m`);
  check(runwayLamps(SMALL).every((l) => l.flash === undefined), 'en geen konijn');
  check(front(BIG).length > 0 && hasApproachLights(BIG), 'een lange baan wel',
    `${front(BIG).length} lampen`);
  check(hasApproachLights({ lengthM: APPROACH_MIN_LENGTH, widthM: 45 })
    && !hasApproachLights({ lengthM: APPROACH_MIN_LENGTH - 1, widthM: 45 }),
    `de grens ligt op ${APPROACH_MIN_LENGTH} m`);
  check(hasApproachLights({ lengthM: 5905 * 0.3048, widthM: 45 }),
    'een baan van 1800 m die als 5905 voet in de index staat telt mee', 'LSZS Samedan');
  check(front({ ...BIG, surface: 'soft' }).length === 0,
    'een lange grasbaan krijgt ze niet', '3600 m, soft');
  check(front({ ...BIG, surface: 'hard' }).length === front(BIG).length
    && front({ ...BIG, surface: 'other' }).length === front(BIG).length,
    'verhard of onbekend is als zonder oppervlak');
  // What stays on a short runway is what `lighted` promises: the edges and
  // both bars.
  const small = runwayLamps(SMALL);
  check(small.filter((l) => l.colour === 'green').length === 7
    && small.filter((l) => l.colour === 'red').length === 7
    && small.filter((l) => l.colour === 'white').length >= 2 * Math.floor(SMALL.lengthM / EDGE_STEP),
    'de randen en de twee balken blijven', `${small.length} lampen`);
  // A short runway with its threshold moved in keeps its edge lights in
  // front of the threshold, and they are runway lamps, not approach lamps.
  const moved = runwayLamps({ ...SMALL, displacedM: 200 });
  check(moved.some((l) => l.along < 0) && moved.every((l) => !l.approach),
    'een verplaatste drempel op een korte baan houdt zijn randlichten ervoor');

  // And over the real index: how many lit runways keep a system.
  const index = JSON.parse(readFileSync(new URL('../public/airports/index.json', import.meta.url)));
  let lit = 0;
  let kept = 0;
  const of = (ident) => index.airports.find((row) => row[0] === ident)?.[6][0];
  const asApproach = (row) => ({ lengthM: row[4] * 0.3048, widthM: row[5] * 0.3048, surface: row[6] });
  for (const field of index.airports) {
    for (const row of field[6]) {
      if (row[13] !== 1) continue;
      lit += 1;
      if (hasApproachLights(asApproach(row))) kept += 1;
    }
  }
  check(kept > 3000 && kept < lit * 0.5,
    'van de verlichte banen houdt minder dan de helft naderingslichten',
    `${kept} van ${lit}`);
  for (const ident of ['EHAM', 'EBBR', 'LFLB', 'GCFV', 'LSZS']) {
    check(hasApproachLights(asApproach(of(ident))), `${ident} houdt ze`,
      `${Math.round(of(ident)[4] * 0.3048)} m`);
  }
  for (const ident of ['LFQM', 'EDLE', 'KPHT']) {
    check(!hasApproachLights(asApproach(of(ident))), `${ident} niet meer`,
      `${Math.round(of(ident)[4] * 0.3048)} m`);
  }
}

console.log('Verplaatste drempel');
{
  const lamps = runwayLamps(DISPLACED);
  const edges = lamps.filter((l) => Math.abs(l.across) > 1 && l.along >= -DISPLACED.displacedM
    && (l.colour === 'white' || l.colour === 'amber'));
  check(Math.min(...edges.map((l) => l.along)) <= -DISPLACED.displacedM + 0.5,
    'het beton begint achter de drempel', `${Math.min(...edges.map((l) => l.along))} m`);
  const centre = lamps.filter((l) => l.along < 0 && Math.abs(l.across) < 0.01);
  check(centre.length > 0, 'en de aanvlieglichten staan er nog steeds voor');
  check(lamps.filter((l) => l.colour === 'green').every((l) => Math.abs(l.along) < 0.01),
    'de groene balk staat op de drempel en niet op het beton');
  // The case that caught a real one: with the threshold moved in, the
  // pavement also starts at a negative `along`, so "in front of the
  // threshold" is not the same question as "part of the approach system".
  // The edge rows stand at half the width out; the crossbar lamps also lie
  // off the centreline, but only fifteen metres of it.
  const kant = DISPLACED.widthM / 2 - 1;
  const voor = lamps.filter((l) => l.along < 0 && Math.abs(l.across) > kant
    && (l.colour === 'white' || l.colour === 'amber'));
  check(voor.length > 0, 'er staan baanlichten voor de drempel', `${voor.length} stuks`);
  check(voor.every((l) => !l.approach),
    'en die horen niet bij het aanvlieglichtsysteem, dus ze gaan overdag wel uit');
  check(lamps.filter((l) => l.approach).every((l) => l.along <= -APPROACH_STEP + 0.01),
    'alles wat wel bij de nadering hoort staat ook echt voor het beton');
}

// Exercise the real point collections, with simulated terrain and no WebGL.
{
  const { createLights, nearbyRunways } = await import('../src/fly/lights.js');
  const { useAirports } = await import('../src/fly/airports.js');
  const { approachEnds } = await import('../src/fly/approach.js');
  const row = (lon, lit = 1) =>
    [49.995, lon, 50.005, lon, 3600, 100, 'hard', '18', '36', 0, 0, 0, 0, lit];
  const [field] = useAirports([
    ['TEST', 'Parallel', 50, 5, 0, 'BE', [row(5), row(5.005), row(5.01, 0)]],
    ['NEXT', 'Neighbour', 50, 5.2, 0, 'BE', [row(5.2)]],
  ]);
  const [, active] = approachEnds(field);
  const others = nearbyRunways(field, active, 28000);
  check(others.length === 2 && others[0].pair === 1 && others[1].ident === 'NEXT',
    'andere baan en buurveld, zonder tegenrichting en onverlichte baan');

  const collections = new Set();
  const { Cartographic } = await import('cesium');
  let reads = 0, ground;
  const globe = { show: true, getHeight(place) {
    reads++;
    return ground === undefined ? undefined : ground + 10000 * (place.latitude - 50 * Math.PI / 180);
  } };
  const viewer = { scene: { globe, primitives: {
    add(p) { collections.add(p); return p; },
    remove(p) { collections.delete(p); p.destroy(); },
  } } };
  let samples = 0, fail = false;
  const lights = createLights(viewer, {}, {
    sample: async (_, probes) => {
      samples += probes.length;
      if (fail) throw new Error('terrein ontbreekt');
      for (const probe of probes) probe.height = 10;
    },
  });
  const [edges] = collections;
  const night = { night: 1, visibility: 60000 };
  lights.update(null, field, { ...night, night: 0 }, 0);
  check(reads === 0 && samples === 0, 'geen extra terrein overdag');
  lights.update(active, field, night, 1);
  await new Promise(resolve => setImmediate(resolve));
  check(reads > 0 && reads <= 8 && !edges.get(0).show, 'begrensd per beeld, geen lampen zonder grond');
  ground = 10;
  for (let t = 20; t <= 4000; t += 20) lights.update(active, field, night, t);
  const perStrip = 2 * (1 + Math.floor(3600 * 0.3048 / EDGE_STEP));
  check(samples === 3 && edges.length === 2 * perStrip && lights.flashing === 0 && lights.count > 0,
    'twee witte rijen per extra baan, alleen de gekozen baan vraagt terrein op');
  const onGround = point => {
    const place = Cartographic.fromCartesian(point.position);
    return point.show && point.color.alpha === 1 && Math.abs(place.height - globe.getHeight(place) - 0.35) < 0.001;
  };
  check(Array.from({ length: edges.length }, (_, i) => edges.get(i)).every(onGround),
    'elke lamp volgt de helling zodra de grond geladen is');
  lights.update(active, field, { ...night, visibility: 1000 }, 4001);
  check(edges.length === perStrip, 'in mist verdwijnt het buurveld');
  lights.update(null, field, night, 4002);
  check(edges.length === 3 * perStrip && onGround(edges.get(0)),
    'ook zonder nadering branden alle drie de banen');
  lights.update(null, field, { ...night, night: 0 }, 4004);
  check(edges.length === 0, 'bij daglicht gaan de rijen uit');
  lights.update(null, field, night, 4005);
  lights.forget();
  check(edges.length === 0, 'oude lampen weg na een baancorrectie');
  useAirports(Array.from({ length: 15 }, (_, i) =>
    ['F' + i, 'Field', 50, 5 + i / 100, 0, 'BE', [row(5 + i / 100)]]));
  lights.update(null, field, night, 4006);
  check(samples === 3 && edges.length === 12 * perStrip, 'hoogstens twaalf extra banen');
  globe.show = false;
  lights.update(null, field, night, 4007);
  check(edges.length === 0, 'geen extra lampen op een verborgen aardbol');
  globe.show = true;
  fail = true;
  lights.update(active, field, night, 4008);
  await new Promise(resolve => setImmediate(resolve));
  check(lights.count === 0 && lights.runway === null && edges.length > 0,
    'geen naderingslichten op zeeniveau na een mislukte terreinmeting');
  lights.toggle();
  check(edges.length === 0, 'de lichtschakelaar geldt ook voor de extra banen');
  lights.destroy();
  check(collections.size === 0, 'beide lichtverzamelingen opgeruimd');
}

console.log(bad === 0 ? '\nAlles klopt.' : `\n${bad} keer niet goed.`);
process.exit(bad === 0 ? 0 : 1);
