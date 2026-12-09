// The concrete, checked against the figures rather than against itself.
//
// src/fly/paving.js turns a centreline and a width into a surface and paints
// the markings on it. None of that needs a browser, and a ribbon that is
// subtly wrong — mitred the wrong way at a bend, or half a width out — looks
// exactly like a right one in a screenshot until you stand on it.
import { readFileSync, readdirSync } from 'node:fs';
import {
  AIMING_FROM_M,
  AIMING_MIN_RUNWAY_M,
  CENTRELINE_GAP_M,
  CENTRELINE_STRIPE_M,
  LAYERS,
  THRESHOLD_FROM_M,
  THRESHOLD_LENGTH_M,
  DESIGNATOR_GAP_M,
  GLYPHS,
  KIND_SHADES,
  SURFACE_SHADES,
  TDZ_GROUPS,
  TDZ_BAR_LENGTH_M,
  TDZ_BAR_M,
  TDZ_INNER_MIN_M,
  alongLine,
  baysFor,
  dashes,
  designators,
  jointsFor,
  shadeFor,
  surfaceBase,
  designatorRun,
  paintText,
  tdzPairs,
  frameAt,
  lengthOf,
  patch,
  ribbon,
  runwayPaint,
  sortSurfaces,
  widthOf,
} from '../src/fly/paving.js';

let bad = 0;
const ok = (what, detail = '') => console.log(`  ok  ${what}${detail ? ` — ${detail}` : ''}`);
const fail = (what, detail) => {
  bad += 1;
  console.log(`  XX  ${what}${detail ? ` — ${detail}` : ''}`);
};
const check = (cond, what, detail = '') => (cond ? ok(what, detail) : fail(what, detail));

const area = (ring) => {
  let sum = 0;
  for (let i = 0; i < ring.length; i += 1) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[(i + 1) % ring.length];
    sum += x1 * y2 - x2 * y1;
  }
  return Math.abs(sum) / 2;
};

console.log('Het raamwerk');
{
  const { to, from } = frameAt(52.3314, 4.74003);
  check(Math.abs(to([52.3314, 4.74003])[0]) < 1e-9, 'de oorsprong ligt op nul');
  // A tenth of a degree of latitude is 11.132 km, everywhere.
  const north = to([52.4314, 4.74003]);
  check(Math.abs(north[1] - 11132) < 1, 'een tiende graad noord is 11,1 km', `${north[1].toFixed(0)} m`);
  // And back again, to the centimetre.
  const there = from(to([52.34, 4.75]));
  check(Math.abs(there[0] - 52.34) < 1e-7 && Math.abs(there[1] - 4.75) < 1e-7,
    'heen en terug komt op dezelfde plek uit');
}

console.log('Het lint');
{
  // A straight kilometre, forty-five metres wide, is 45,000 square metres.
  const straight = [[0, 0], [0, 1000]];
  const ring = ribbon(straight, 45);
  check(ring.length === 4, 'een rechte baan is een rechthoek', `${ring.length} punten`);
  check(Math.abs(area(ring) - 45000) < 1, 'en precies breedte maal lengte groot',
    `${Math.round(area(ring))} m²`);
  const across = ring.map((p) => p[0]);
  check(Math.abs(Math.max(...across) - 22.5) < 1e-9 && Math.abs(Math.min(...across) + 22.5) < 1e-9,
    'het beton ligt symmetrisch om de hartlijn', `${Math.max(...across)} m uit het hart`);
  // A ribbon must not cross itself at a bend — the failure that turns a
  // taxiway corner into a bow tie.
  const bend = ribbon([[0, 0], [0, 200], [200, 400]], 23);
  check(bend.length === 6, 'een bocht houdt al zijn punten', `${bend.length}`);
  check(area(bend) > 23 * 300, 'en blijft een vlak met oppervlak', `${Math.round(area(bend))} m²`);
  check(ribbon([[0, 0]], 23).length === 0, 'een los punt is geen baan');
  check(ribbon([[0, 0], [0, 0.001]], 23).length === 0, 'en twee punten op elkaar ook niet');
}

console.log('Langs de lijn');
{
  const line = [[0, 0], [0, 600], [600, 600]];
  check(Math.abs(lengthOf(line) - 1200) < 1e-9, 'de lengte telt de benen op', `${lengthOf(line)} m`);
  const halfway = alongLine(line, 600);
  check(Math.abs(halfway.y - 600) < 1e-6 && Math.abs(halfway.x) < 1e-6,
    'halverwege is precies op de knik');
  const later = alongLine(line, 900);
  check(Math.abs(later.x - 300) < 1e-6, 'en daarna loopt hij het tweede been in',
    `x ${later.x.toFixed(0)}`);
  check(Math.abs(Math.hypot(later.dx, later.dy) - 1) < 1e-9, 'de richting is een eenheidsvector');
  check(alongLine([[0, 0]], 5) === null, 'op een lijn van een punt staat niets');
}

console.log('De verf');
{
  const spot = { x: 0, y: 0, dx: 0, dy: 1 };
  const bar = patch(spot, 30, 1.8);
  check(Math.abs(area(bar) - 54) < 1e-6, 'een streep is lengte maal breedte', `${area(bar)} m²`);
  const offset = patch(spot, 30, 1.8, 11);
  const middleOf = (ring) => ring.reduce((sum, p) => sum + p[0], 0) / ring.length;
  check(Math.abs(Math.abs(middleOf(offset)) - 11) < 1e-6,
    'en een verschoven streep ligt elf meter naast de hartlijn',
    `${middleOf(offset).toFixed(2)} m`);
  check(Math.abs(middleOf(bar)) < 1e-6, 'terwijl de niet-verschoven erop ligt');
  check(Math.abs(area(offset) - area(bar)) < 1e-6, 'verschuiven verandert de maat niet');

  const broken = dashes([[0, 0], [0, 1000]], {
    stripeM: CENTRELINE_STRIPE_M, gapM: CENTRELINE_GAP_M, widthM: 0.9,
  });
  check(broken.length === 20, 'dertig om de vijftig meter past twintig keer in een kilometer',
    `${broken.length} strepen`);
  check(broken.every((s) => Math.abs(area(s) - 27) < 1e-6), 'elke streep is even groot');
}

console.log('Een hele baan');
{
  const runway = [[0, 0], [0, 3400]];
  const marks = runwayPaint(runway, 45);
  check(marks.length > 40, 'er wordt echt geschilderd', `${marks.length} vlakken verf`);
  // Twelve threshold bars at each end is the published code for a 45 m
  // runway, and a pilot reads the width off that number.
  const low = marks.filter((m) => m.every((p) => p[1] < THRESHOLD_FROM_M + 31));
  check(low.length === 12, 'twaalf drempelstrepen voor vijfenveertig meter breed',
    `${low.length}`);
  const high = marks.filter((m) => m.every((p) => p[1] > 3400 - THRESHOLD_FROM_M - 31));
  check(high.length === 12, 'en aan de andere kant ook twaalf', `${high.length}`);
  check(marks.every((m) => m.every((p) => Math.abs(p[0]) <= 22.5 + 0.01)),
    'geen verf naast het beton',
    `verst ${Math.max(...marks.flat().map((p) => Math.abs(p[0]))).toFixed(1)} m uit het hart`);
  check(marks.every((m) => m.every((p) => p[1] >= -0.01 && p[1] <= 3400.01)),
    'en niets voor of voorbij de baan');
  // The aiming point sits four hundred metres in, which is where you look in
  // the flare; it is not painted on a runway too short to need one.
  const aiming = marks.filter((m) => {
    const y = m.reduce((sum, p) => sum + p[1], 0) / m.length;
    return Math.abs(y - (AIMING_FROM_M + 22.5)) < 1;
  });
  check(aiming.length === 2, 'twee blokken op het richtpunt', `${aiming.length}`);
  const short = runwayPaint([[0, 0], [0, 1200]], 30);
  const anyAiming = short.filter((m) => {
    const y = m.reduce((sum, p) => sum + p[1], 0) / m.length;
    return Math.abs(y - (AIMING_FROM_M + 22.5)) < 1;
  });
  check(anyAiming.length === 0, `en geen op een baan korter dan ${AIMING_MIN_RUNWAY_M} m`);
  const narrow = runwayPaint([[0, 0], [0, 2000]], 30);
  const narrowLow = narrow.filter((m) => m.every((p) => p[1] < THRESHOLD_FROM_M + 31));
  check(narrowLow.length === 8, 'acht strepen voor dertig meter breed', `${narrowLow.length}`);
  check(runwayPaint([[0, 0], [0, 50]], 30).length === 0, 'op vijftig meter beton niets');
}

console.log('Wat er getekend wordt');
{
  check(widthOf({ kind: 'taxiway', width: 30 }) === 30, 'een gemeten breedte wint');
  check(widthOf({ kind: 'taxiway' }) === 23, 'en anders is een taxibaan drieentwintig meter');
  check(widthOf({ kind: 'taxilane' }) === 15, 'een taxilane vijftien');
  const sorted = sortSurfaces([
    { kind: 'runway', points: [[0, 0], [0, 1]] },
    { kind: 'apron', points: [[0, 0], [0, 1]] },
    { kind: 'wedstrijdbaan', points: [[0, 0], [0, 1]] },
    { kind: 'taxiway', points: [[0, 0]] },
  ]);
  check(sorted.length === 2, 'wat geen verharding is of geen vlak wordt overgeslagen',
    `${sorted.length} van 4`);
  check(sorted[0].kind === 'apron' && sorted[1].kind === 'runway',
    'en het platform gaat onder de baan, zoals het gebouwd is');
  check(LAYERS[LAYERS.length - 1] === 'runway', 'de baan ligt bovenop');
}

console.log('Baannummers en touchdownzone');
{
  const [a, b] = designators('18R/36L', 2);
  check(a === '36L' && b === '18R', 'het nummer hoort bij de richting waarin je landt', `${a} aan het begin van een noordwaartse lijn`);
  check(designators('27/09', 268)?.[0] === '27', 'de volgorde in de ref maakt niet uit');
  check(designators(null, 0) === null && designators('north', 0) === null, 'zonder bruikbare ref geen nummers');
  check(Object.keys(GLYPHS).length === 13, 'tien cijfers en L, C, R');
  const strokes = paintText('36', { x: 0, y: 100, dx: 0, dy: 1 });
  check(strokes.length === GLYPHS[3].length + GLYPHS[6].length, 'een streep per segment', `${strokes.length}`);
  const xs = strokes.flat().map((p) => p[0]);
  check(Math.abs(Math.min(...xs) + Math.max(...xs)) < 0.01, 'en het getal staat midden op de baan');
  const first = paintText('3', { x: 0, y: 0, dx: 0, dy: 1 });
  const left = Math.min(...paintText('36', { x: 0, y: 0, dx: 0, dy: 1 }).slice(0, first.length).flat().map((p) => p[0]));
  check(left < 0, 'de 3 staat links, gezien vanuit wie landt');
  check(tdzPairs(3000) === 6 && tdzPairs(2000) === 4 && tdzPairs(800) === 1, 'het aantal paren volgt de lengte (Annex 14)');
  const long = runwayPaint([[0, 0], [0, 3000]], 45);
  const named = runwayPaint([[0, 0], [0, 3000]], 45, '36L/18R');
  const glyphStrokes = ['3', '6', 'L', '1', '8', 'R'].reduce((n, c) => n + GLYPHS[c].length, 0);
  // One stroke per segment of the six glyphs, and one centreline dash fewer:
  // the line now starts past the number instead of through it.
  check(named.length - long.length === glyphStrokes - 1,
    'met ref komen de cijfers erbij en wijkt de hartlijn', `${named.length - long.length}`);
  // The property that fix is actually about: nothing is painted down the
  // middle of the designator. Before it, the first dash ran from 48 to 78 m
  // at 45 cm either side of the centre, straight through the 1,1 m gap
  // between the 3 and the 6 and through the middle of the L below them.
  const bandFrom = THRESHOLD_FROM_M + THRESHOLD_LENGTH_M + DESIGNATOR_GAP_M;
  const bandTo = designatorRun('36L');
  const through = named.filter((ring) => {
    const v = ring.map((q) => q[1]);
    return Math.min(...v) < bandTo && Math.max(...v) > bandFrom
      && Math.min(...ring.map((q) => Math.abs(q[0]))) < 0.5;
  });
  check(through.length === 0, 'geen hartlijnstreep door het baannummer', `${through.length}`);
  check(designatorRun('36L') > designatorRun('36'), 'met een letter reikt het nummer verder');
  check(designatorRun(null) === 0, 'zonder ref is er niets om voor te wijken');

  // A touchdown zone that fits the runway it is on. The bars are pushed
  // inward on a narrow runway, and without a floor they cross the centreline:
  // at 18 m both innermost bars came out centred on zero — two identical
  // polygons in one primitive — and at 15 m the pair was inside out.
  // Only the touchdown-zone bars are judged here, by their length. The
  // aiming point at eleven metres and the threshold bars hang over the edge
  // of an 18 m runway too, and that is older than this change: it is in
  // TODO.md as its own line rather than fixed quietly inside somebody
  // else's pull request.
  const tdzOf = (marks) => marks.filter((ring) => {
    const v = ring.map((q) => q[1]);
    const run = Math.max(...v) - Math.min(...v);
    return Math.abs(run - TDZ_BAR_LENGTH_M) < 1;
  }).map((ring) => ring.reduce((sum, q) => sum + q[0], 0) / ring.length);
  for (const widthM of [45, 30, 23, 18, 15]) {
    const middles = tdzOf(runwayPaint([[0, 0], [0, 2000]], widthM)).map(Math.abs);
    check(middles.length > 0, `${widthM} m: er staat een touchdownzone`, `${middles.length}`);
    const closest = Math.min(...middles);
    check(closest >= TDZ_INNER_MIN_M, `${widthM} m: geen balk op de hartlijn`, closest.toFixed(2));
    const widest = Math.max(...middles) + TDZ_BAR_M / 2;
    check(widest <= widthM / 2, `${widthM} m: en geen balk over de rand`, widest.toFixed(2));
  }

  // And no touchdown zone at all on a stub. OpenStreetMap cuts a runway into
  // pieces and tags every piece aeroway=runway; the 579 m and 451 m
  // fragments of Schiphol's 18R each collected twelve bars.
  const stub = runwayPaint([[0, 0], [0, 579]], 45);
  const full = runwayPaint([[0, 0], [0, 2000]], 45);
  const bars = (marks) => marks.filter((ring) => {
    const v = ring.map((q) => q[1]);
    return Math.max(...v) - Math.min(...v) > TDZ_BAR_LENGTH_M - 1
      && Math.max(...v) - Math.min(...v) < TDZ_BAR_LENGTH_M + 1;
  }).length;
  check(bars(stub) === 0, 'een stuk baan van 579 m krijgt geen touchdownzone', `${bars(stub)}`);
  check(bars(full) > 0, 'een baan van 2.000 m wel', `${bars(full)}`);
  const tdzBars = TDZ_GROUPS.reduce((n, g) => n + g.bars, 0) * 2 * 2;
  const short = runwayPaint([[0, 0], [0, 1000]], 30);
  check(long.length > short.length, 'een lange baan krijgt meer touchdownzone dan een korte', `${long.length} tegen ${short.length}`);
  check(tdzBars === 40, 'vijf groepen 3-3-2-1-1 (richtpunt op de plaats van de derde), beide kanten, beide einden');
}

// The material of a surface, and the three numbers it turns into.
//
// This is the check that was missing when `concrete:plates` went in. Delhi
// tags ninety-five of its surfaces that way and two more `concrete:tiles`,
// and a table keyed on the bare word missed all three at once: the colour
// fell back to the grey for an unknown runway, which is darker than asphalt;
// the joints to half strength; the bay spacing to asphalt's, which has no
// cross joints, so the slab grid vanished. A concrete runway came out almost
// uniformly dark, and the only thing that caught it was somebody looking at
// Delhi on another machine.
//
// So this does not test the four known values. It walks every surface value
// in every baked field and insists that none of them falls through.
{
  check(surfaceBase('concrete:plates') === 'concrete', 'concrete:plates is een soort beton');
  check(surfaceBase('CONCRETE:Plates') === 'concrete', 'en hoofdletters doen niets');
  // Le Bourget, alle drie de banen, in het Nederlands met een puntkomma.
  check(surfaceBase('asfalt;beton') === 'asphalt', 'asfalt;beton is asfalt');
  check(surfaceBase('asphalt;concrete') === 'asphalt', 'en de eerste waarde wint');
  check(surfaceBase(undefined) === '', 'een ontbrekende waarde is geen soort van iets');
  check(surfaceBase('') === '', 'en een lege ook niet');

  const plates = { surface: 'concrete:plates', kind: 'runway' };
  const cast = { surface: 'concrete', kind: 'runway' };
  check(shadeFor(plates) === shadeFor(cast), 'platen hebben de kleur van beton',
    `${shadeFor(plates)} tegen ${shadeFor(cast)}`);
  check(jointsFor(plates) === jointsFor(cast), 'en dezelfde naadsterkte',
    `${jointsFor(plates)} tegen ${jointsFor(cast)}`);
  check(baysFor(plates)[1] > 0, 'en dwarsnaden, want anders is er geen raster',
    `${baysFor(plates)[1]} m`);
  check(baysFor({ surface: 'asphalt', kind: 'runway' })[0] === 0,
    'terwijl asfalt die juist niet heeft');

  // An unknown material still falls back, and by what the thing is.
  const bare = { surface: 'woodchips', kind: 'runway' };
  check(shadeFor(bare) === KIND_SHADES.runway, 'een onbekend materiaal valt terug op de soort',
    shadeFor(bare));
  check(shadeFor({ kind: 'apron' }) === KIND_SHADES.apron, 'en een ontbrekend materiaal ook');
  check(shadeFor({}) === '#45464a', 'en zonder soort op de laatste terugval');

  // Every value in the baked data, which is where the next surprise will be.
  const fields = readdirSync('public/fly/paving').filter((f) => f.endsWith('.json'));
  check(fields.length > 10, `er staan ${fields.length} gebakken velden om te controleren`);
  const seen = new Map();
  for (const file of fields) {
    const data = JSON.parse(readFileSync(`public/fly/paving/${file}`, 'utf8'));
    const walk = (node) => {
      if (Array.isArray(node)) { for (const one of node) walk(one); return; }
      if (!node || typeof node !== 'object') return;
      if (typeof node.surface === 'string') {
        seen.set(node.surface, (seen.get(node.surface) ?? 0) + 1);
      }
      for (const value of Object.values(node)) walk(value);
    };
    walk(data);
  }
  check(seen.size > 0, `en ${seen.size} verschillende materialen erin`,
    [...seen.keys()].sort().join(' '));
  const lost = [...seen.keys()].filter((value) => !(surfaceBase(value) in SURFACE_SHADES));
  check(lost.length === 0, 'elk materiaal in de gebakken velden heeft een kleur',
    lost.length ? lost.join(' ') : 'alle');
  const noBay = [...seen.keys()].filter((value) => {
    const bays = baysFor({ surface: value, kind: 'runway' });
    return surfaceBase(value) === 'concrete' && !(bays[0] > 0 && bays[1] > 0);
  });
  check(noBay.length === 0, 'en elk soort beton een raster in twee richtingen',
    noBay.length ? noBay.join(' ') : 'alle');
}

console.log(bad === 0 ? '\nAlles klopt.' : `\n${bad} keer niet goed.`);
process.exit(bad === 0 ? 0 : 1);
