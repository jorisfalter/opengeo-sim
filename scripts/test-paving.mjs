// The concrete, checked against the figures rather than against itself.
//
// src/fly/paving.js turns a centreline and a width into a surface and paints
// the markings on it. None of that needs a browser, and a ribbon that is
// subtly wrong — mitred the wrong way at a bend, or half a width out — looks
// exactly like a right one in a screenshot until you stand on it.
import { readFileSync, readdirSync } from 'node:fs';
import { papiUnits } from '../src/fly/approach.js';
import { runwaySurface } from './lib/runway-surface.mjs';
import {
  paintRibbons,
  ringCrossesItself,
  sideStripes,
  SIDE_STRIPE_M,
  SIDE_STRIPE_NARROW_M,
  AIMING_LENGTH_M,
  AIMING_OFFSET_M,
  PAINT_EDGE_M,
  THRESHOLD_BAR_M,
  CENTRELINE_GAP_M,
  CENTRELINE_STRIPE_M,
  LAYERS,
  THRESHOLD_FROM_M,
  GLYPHS,
  KIND_SHADES,
  SURFACE_SHADES,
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
  HOLD_DASH_M,
  HOLD_GAP_M,
  HOLD_LINE_M,
  holdBars,
  holdDistanceOf,
  holdingPositions,
  lengthOf,
  patch,
  ribbon,
  runwayPaint,
  paintLines,
  runwaysOf,
  sortSurfaces,
  STRIP_MARKER_LENGTH_M,
  STRIP_MARKER_SPACING_M,
  STRIP_MARKER_WIDTH_M,
  STRIP_FRINGE,
  STRIP_FRINGE_M,
  STRIP_MIDDLE,
  STRIP_SIDE,
  STRIP_WASHES,
  UNPAVED,
  stripBands,
  stripWash,
  stripMarkers,
  stripWidthOf,
  unpaved,
  widthOf,
} from '../src/fly/paving.js';
import {
  covered,
  createPavingSource,
  displacedEnds,
  drawnRunways,
  drawnStrips,
  pavingBox,
  pavingGrade,
  pavingPayload,
  pavingQuery,
  ringsOf,
  surfacesFromOverpass,
  withDrawnRunways,
  withoutDoubtfulRunways,
} from '../src/fly/osmpaving.js';
import { aerowaysFromTiles, clipLine, createPavingTiles } from '../src/fly/pavingtiles.js';
import { tileAt, tileToLonLat } from '../src/fly/vectortile.js';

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
  // The near edge of both blocks should be abeam the PAPI, including
  // when the landing threshold is well past the start of the pavement.
  for (const [length, start, end] of [[1200, 0, 0], [1730, 300, 100], [3400, 0, 0]]) {
    const paint = runwayPaint([[0, 0], [0, length]], 45, '36/18', [start, end]);
    for (const sign of [1, -1]) {
      const threshold = sign === 1 ? start : length - end;
      const [lamp] = papiUnits({
        lat: threshold / 111320, lon: 0, course: sign === 1 ? 0 : 180, lengthM: length, widthM: 45,
      });
      const ranges = paint.map((ring) => {
        const ys = ring.map(([, y]) => sign * (y - lamp.lat * 111320));
        return {
          from: Math.min(...ys), to: Math.max(...ys),
          left: ring.every(([x]) => x < 0), right: ring.every(([x]) => x > 0),
        };
      });
      const blocks = ranges.filter(({ from, to }) => Math.abs(from) < 0.01 && Math.abs(to - 45) < 0.01);
      check(blocks.length === 2 && blocks.some((b) => b.left) && blocks.some((b) => b.right),
        `${length} m, ${threshold}: aan elke kant één richtblok ter hoogte van de PAPI`, blocks.length);
      const bars = ranges.filter(({ from, to }) => Math.abs(to - from - TDZ_BAR_LENGTH_M) < 0.01);
      const overlap = bars.some(({ from, to }) => to > 0 && from < 45);
      check(!overlap, 'geen touchdownstrepen door de richtblokken');
      const next = bars.filter(({ from }) => Math.abs(from - 150) < 0.01);
      check(next.filter((b) => b.left).length === 2 && next.filter((b) => b.right).length === 2,
        'op 450 m twee touchdownstrepen per kant', next.length);
    }
  }
  // The pavement is long enough, but only 1,199 m remain between thresholds.
  const short = runwayPaint([[0, 0], [0, 1599]], 30, null, [0, 400]);
  const runs = short.map((ring) => ring.map(([, y]) => y));
  check(!runs.some((ys) => Math.abs(Math.max(...ys) - Math.min(...ys) - 45) < 0.01),
    'geen richtblok bij 1.199 m tussen de drempels');
  check(runs.some((ys) => Math.min(...ys) === 300 && Math.max(...ys) === 322.5),
    'zonder richtblok blijft de tweede groep op 300 m');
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
  const north = { x: 0, y: 0, dx: 0, dy: 1 };
  for (const c of Object.keys(GLYPHS)) {
    const rings = paintText(c, north);
    const ys = rings.flat().map((p) => p[1]);
    check(!rings.some(ringCrossesItself) && Math.min(...ys) === 0 && Math.max(...ys) === 18,
      `${c}: achttien meter lang, zonder zelfkruisingen`);
  }
  const seven = paintText('7', north);
  check(seven.some((ring) => ring.some(([x, y], i) => {
    const [u, v] = ring[(i + 1) % ring.length];
    return v - y >= 15 && u - x >= 2;
  })), 'de 7 loopt schuin omhoog naar rechts');
  const xs = paintText('36', north).flat().map((p) => p[0]);
  check(Math.abs(Math.min(...xs) + Math.max(...xs)) < 0.01, 'en het getal staat midden op de baan');
  const first = paintText('3', north);
  const left = Math.min(...paintText('36', north).slice(0, first.length).flat().map((p) => p[0]));
  check(left < 0, 'de 3 staat links, gezien vanuit wie landt');
  check(tdzPairs(3000) === 6 && tdzPairs(2000) === 4 && tdzPairs(800) === 1, 'het aantal paren volgt de lengte (Annex 14)');
  // Fuerteventura 01: a kilometre of asphalt before the place where landing
  // starts, which OpenStreetMap has as a piece of its own without a ref.
  {
    const id = (p) => p;
    const piece = (a, b, ref) => ({ kind: 'runway', surface: 'asphalt', width: 45, ref, points: [[0, a], [0, b]] });
    const pieces = [piece(1005, 2957, '01/19'), piece(0, 1005, null), piece(2957, 3425, null)];
    const { runways } = runwaysOf(pieces, id, { 1: 1001, 19: 460 });
    const { lines, painted } = paintLines(runways, pieces, id);
    check(lines.length === 1 && painted.size === 3, 'drie stukken baan zijn een keer geverfd');
    const marks = runwayPaint(lines[0].xy, 45, '01/19', lines[0].before);
    const bars = marks.filter((r) => r.length === 4
      && Math.abs(Math.max(...r.map((p) => p[1])) - Math.min(...r.map((p) => p[1])) - 30) < 0.1
      && Math.abs(Math.max(...r.map((p) => p[0])) - Math.min(...r.map((p) => p[0])) - 1.8) < 0.1);
    const low = Math.min(...bars.map((r) => Math.min(...r.map((p) => p[1]))));
    const high = Math.max(...bars.map((r) => Math.max(...r.map((p) => p[1]))));
    check(bars.length === 24 && Math.abs(low - 1007) < 1 && Math.abs(high - 2959) < 1,
      'zebrastrepen alleen op de echte drempels', `${bars.length} van ${low.toFixed(0)} tot ${high.toFixed(0)}`);
    const heads = marks.filter((r) => r.length === 3).map((r) => r[0][1]);
    check(heads.filter((y) => y < 1001).length > 15 && heads.every((y) => y < 1001 || y > 2965), 'en pijlen ervoor', `${heads.length}`);
    const two = [piece(0, 1000, '09/27'), { ...piece(0, 1000, '09/27'), points: [[200, 0], [200, 1000]] }];
    check(paintLines(runwaysOf(two, id).runways, two, id).lines.length === 0, 'twee banen met een naam worden niet een baan');
  }
  const named = runwayPaint([[0, 0], [0, 3000]], 45, '36L/18R');
  // From each threshold, letter at 48–66, number at 72–90. Even the
  // longer designator must leave a gap before the first centreline dash.
  for (const end of [0, 3000]) {
    const bands = named.map((ring) => {
      const along = ring.map(([, y]) => Math.abs(end - y));
      return [Math.min(...along), Math.max(...along)];
    });
    const inBand = (a, b) => bands.filter(([lo, hi]) => lo >= a && hi <= b);
    const name = end ? '18R' : '36L';
    check(inBand(48, 66).length === GLYPHS[name[2]].length
      && inBand(72, 90).length === GLYPHS[name[0]].length + GLYPHS[name[1]].length,
      `${name}: eerst de letter, dan het nummer`);
  }
  const dashesOnAxis = named.filter((ring) => ring.every(([x]) => Math.abs(x) < 0.5));
  const ys = dashesOnAxis.flat().map(([, y]) => y);
  check(Math.abs(Math.min(...ys) - 100) < 1e-6 && Math.max(...ys) <= 2900,
    'de hartlijn blijft tien meter vrij van beide baannummers');
  for (const width of [10, 12, 13, 18]) {
    const marks = runwayPaint([[0, 0], [1000, 0]], width, '09L/27R');
    for (const end of [0, 1000]) {
      const digits = marks.filter((ring) => ring.every(([x]) => {
        const distance = Math.abs(x - end);
        return distance >= 72 && distance <= 90;
      }));
      const across = digits.flat().map(([, y]) => y);
      const limit = Math.min(5.5, width / 2 - PAINT_EDGE_M);
      check(Math.abs(Math.max(...across) - limit) < 1e-6 && Math.abs(Math.min(...across) + limit) < 1e-6,
        `${width} m breed: ${end ? '27' : '09'} blijft midden tussen de randstrepen`);
    }
  }
  const tiny = (ref) => runwayPaint([[0, 0], [0, 350]], 18, ref);
  check(JSON.stringify(tiny('36/18')) === JSON.stringify(tiny(null)),
    'op een korte baan zonder geschilderde nummers wijkt de hartlijn niet');
  check(designatorRun('36L') > designatorRun('36'), 'met een letter reikt het nummer verder');
  check(designatorRun(null) === 0, 'zonder ref is er niets om voor te wijken');

  // A touchdown zone that fits the runway it is on. The bars are pushed
  // inward on a narrow runway, and without a floor they cross the centreline:
  // at 18 m both innermost bars came out centred on zero — two identical
  // polygons in one primitive — and at 15 m the pair was inside out.
  // Only the touchdown-zone bars are judged here, by their length; the rest
  // of the paint is held to the edge just below.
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

  // No paint over the edge, at any width a runway is drawn at. Before
  // PAINT_EDGE_M the aiming point stood at 11 m and reached 14, so on 15, 18
  // and 23 m it lay in the grass, and the threshold bars passed the edge of
  // a 15, 23 and 30 m runway: 8, 4, 8, 4 rings over the side at 2,000 m.
  // What may not change is how the width reads: the bar count is the code.
  // The side stripes are the one thing on the edge, and are checked below.
  const ringMiddle = (ring) => ring.reduce((sum, q) => sum + q[0], 0) / ring.length;
  for (const [widthM, count] of [[45, 12], [30, 8], [23, 6], [18, 4], [15, 4]]) {
    const marks = runwayPaint([[0, 0], [0, 2000]], widthM, '09/27', [0, 0], null);
    const far = Math.max(...marks.flat().map((q) => Math.abs(q[0])));
    check(far <= widthM / 2 - PAINT_EDGE_M + 1e-9, `${widthM} m: alle verf een meter binnen de rand`,
      `verst ${far.toFixed(2)} m van ${widthM / 2}`);
    const low = marks.filter((m) => m.every((q) => q[1] < THRESHOLD_FROM_M + 31));
    check(low.length === count, `${widthM} m: nog steeds ${count} drempelstrepen`, `${low.length}`);
    const xs = low.map(ringMiddle).sort((a, b) => a - b);
    const apart = xs.slice(1).map((x, i) => x - xs[i]);
    check(Math.min(...apart) > THRESHOLD_BAR_M, `${widthM} m: en ze raken elkaar niet`,
      `${Math.min(...apart).toFixed(2)} m hart op hart`);
    const aim = marks.filter((m) => {
      const v = m.map((q) => q[1]);
      return Math.abs(Math.max(...v) - Math.min(...v) - AIMING_LENGTH_M) < 0.01;
    });
    check(aim.length === 4, `${widthM} m: een richtpunt aan elk einde`, `${aim.length}`);
    const inner = Math.min(...aim.flat().map((q) => Math.abs(q[0])));
    check(inner >= TDZ_INNER_MIN_M - 1e-9, `${widthM} m: en dat blijft van de hartlijn af`, inner.toFixed(2));
  }
  // And the wide runway keeps its aiming point where it was.
  const wideAim = runwayPaint([[0, 0], [0, 2000]], 45).filter((m) => {
    const v = m.map((q) => q[1]);
    return Math.abs(Math.max(...v) - Math.min(...v) - AIMING_LENGTH_M) < 0.01;
  }).map(ringMiddle).map(Math.abs);
  check(wideAim.every((x) => Math.abs(x - AIMING_OFFSET_M) < 1e-9), '45 m: richtpunt nog op elf meter');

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
  const long = runwayPaint([[0, 0], [0, 3000]], 45);
  const short = runwayPaint([[0, 0], [0, 1000]], 30);
  check(long.length > short.length, 'een lange baan krijgt meer touchdownzone dan een korte', `${long.length} tegen ${short.length}`);
  check(bars(long) === 36, 'vijf groepen 3-2-2-1-1 naast het richtpunt, beide kanten, beide einden');
}

console.log('Zijstrepen');
{
  // A white line down each edge of the pavement, outer edge on the edge,
  // 0.9 m wide from 30 m up and 0.45 m below (Annex 14, 5.2.7), the whole
  // length; and everything else stays a metre in, so they never touch.
  const across = (ring) => ring.map((q) => q[0]);
  const along = (ring) => ring.map((q) => q[1]);
  for (const [widthM, stripeM] of [[60, SIDE_STRIPE_M], [45, SIDE_STRIPE_M], [30, SIDE_STRIPE_M],
    [23, SIDE_STRIPE_NARROW_M], [18, SIDE_STRIPE_NARROW_M], [15, SIDE_STRIPE_NARROW_M]]) {
    const sides = sideStripes([[0, 0], [0, 2000]], widthM);
    check(sides.length === 2, `${widthM} m: twee zijstrepen`, `${sides.length}`);
    const outer = sides.map((r) => Math.max(...across(r).map(Math.abs)));
    const inner = sides.map((r) => Math.min(...across(r).map(Math.abs)));
    check(outer.every((x) => Math.abs(x - widthM / 2) < 1e-9), `${widthM} m: buitenkant op de rand`,
      outer.map((x) => x.toFixed(2)).join(', '));
    check(inner.every((x) => Math.abs(x - (widthM / 2 - stripeM)) < 1e-9), `${widthM} m: ${stripeM} m breed`,
      inner.map((x) => (widthM / 2 - x).toFixed(2)).join(', '));
    check(sides.every((r) => Math.min(...along(r)) <= 1e-9 && Math.max(...along(r)) >= 2000 - 1e-9),
      `${widthM} m: van eind tot eind`);
    check(across(sides[0]).every((x) => x < 0) !== across(sides[1]).every((x) => x < 0),
      `${widthM} m: één aan elke kant`);
    const all = runwayPaint([[0, 0], [0, 2000]], widthM, '09/27');
    const rest = runwayPaint([[0, 0], [0, 2000]], widthM, '09/27', [0, 0], null);
    check(all.length === rest.length + 2, `${widthM} m: runwayPaint schildert ze erbij`, `${all.length} tegen ${rest.length}`);
    const restFar = Math.max(...rest.flat().map((q) => Math.abs(q[0])));
    check(restFar < Math.min(...inner), `${widthM} m: de rest raakt ze niet`,
      `${restFar.toFixed(2)} tegen ${Math.min(...inner).toFixed(2)}`);
  }
  check(sideStripes([[0, 0], [0, 80]], 30).length === 0, 'op tachtig meter niets');

  // A displaced threshold: the stripes go the whole length, once.
  const displaced = runwayPaint([[0, 0], [0, 2500]], 45, '09/27', [300, 0]);
  const long = displaced.filter((r) => Math.max(...along(r)) - Math.min(...along(r)) > 2000);
  check(long.length === 2, 'verlegde drempel: twee zijstrepen, niet vier', `${long.length}`);
  check(long.every((r) => Math.min(...along(r)) <= 1e-9 && Math.max(...along(r)) >= 2500 - 1e-9),
    'en ook langs het stuk voor de drempel');

  // A crossing: the shorter runway's stripes stop at the longer one's
  // pavement, the longer one's run on through.
  const main = { xy: [[-1500, 0], [1500, 0]], width: 45 };
  const cross = sideStripes([[0, -1000], [0, 1000]], 30, [main]);
  check(cross.length === 4, 'een kruisende baan: elke zijstreep in twee stukken', `${cross.length}`);
  check(cross.every((r) => along(r).every((y) => Math.abs(y) >= 22.5 - 1.5)),
    'en geen stuk op de andere baan',
    `dichtst ${Math.min(...cross.flatMap(along).map(Math.abs)).toFixed(1)} m van het hart`);
  check(cross.every((r) => along(r).some((y) => Math.abs(y) <= 22.5 + 1.5)),
    'maar ze lopen er tot vlak voor door');
  check(sideStripes(main.xy, 45).length === 2, 'de lange baan houdt ze heel');
  // The same runway twice (a ref'd centreline and a piece of it): the
  // shorter one is covered by the longer and gets none of its own.
  check(sideStripes([[-500, 0], [500, 0]], 45, [main]).length === 0,
    'een stuk dat onder een langere baan ligt krijgt geen tweede paar');
  // An outline mapped as a line (SASQ 18/36) has no edges to stripe.
  check(sideStripes([[381, -136], [374, -1339], [351, -1339], [358, -136], [381, -136]], 23).length === 0,
    'een omtrek die als lijn gemapt is krijgt geen zijstrepen');
  check(sideStripes([[0, 0], [0, 1000], [5, 990], [5, 2000]], 45).every((r) => !ringCrossesItself(r)),
    'een lijn die terugslaat geeft geen vlak dat zichzelf kruist');
  // A bend: the stripe follows the ribbon's own edge.
  const bent = [[0, 0], [0, 1000], [30, 2000]];
  const [left] = sideStripes(bent, 45);
  const edge = ribbon(bent, 45);
  check(left.slice(0, 3).every((p, i) => Math.hypot(p[0] - edge[i][0], p[1] - edge[i][1]) < 1e-9),
    'om een knik ligt de streep op de rand van het lint');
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

console.log('Waar de drempels liggen, en dus het rubber');
{
  // Delhi mat vijf keer zwakker dan Schiphol op dezelfde plek op de baan
  // (TODO, 2026-12-08). Het verschil was het rubber: dat telde vanaf het
  // eind van de ref'de stukken, en OSM tekent een verlegde drempel soms ín
  // dat stuk (Schiphol 18R, 270 m) en soms als een eigen stuk zonder ref
  // (Delhi 11R, 645 m; Le Bourget 07, 300 m). Op Schiphol lag het rubber dus
  // 270 m te vroeg, precies onder de startplek, en op Delhi niet.
  // Gemeten met scripts/measure-concrete.mjs op een GPU, korrel aan tegen
  // uit op 80 m voor de camera: Schiphol 29,0 → 6,3, Delhi 4,6 → 4,6,
  // Le Bourget 4,5 → 4,5, ruis onder 0,02.
  const index = JSON.parse(readFileSync('public/airports/index.json', 'utf8'));
  const airportOf = (icao) => {
    const row = index.airports.find((a) => a[0] === icao);
    return {
      ident: icao,
      runways: row[6].map((r) => ({ leId: r[7], heId: r[8], lengthFt: r[4], leDisplacedFt: r[9] ?? 0, heDisplacedFt: r[10] ?? 0 })),
    };
  };
  const look = (icao) => {
    const data = JSON.parse(readFileSync(`public/fly/paving/${icao}.json`, 'utf8'));
    const surfaces = sortSurfaces(data.surfaces);
    const { to } = frameAt(...surfaces[0].points[0]);
    const airport = airportOf(icao);
    return {
      surfaces,
      airport,
      plain: runwaysOf(surfaces, to, null),
      shown: runwaysOf(surfaces, to, displacedEnds(airport)),
    };
  };
  const near = (a, b, m) => Math.abs(a - b) <= m;
  const r = (x) => Math.round(x);

  const eham = look('EHAM');
  check(eham.airport && displacedEnds(eham.airport)['18R'] === 270, 'de index kent Schipholds 18R: 270 m verlegd');
  {
    const rw = eham.shown.runways.get('18R/36L');
    const half = rw.axis.lengthM / 2;
    // 18R/36L loopt in OSM van zuid naar noord: 36L aan het begin, 18R aan het eind.
    check(near(rw.thresholds[1], half - 270, 1) && near(rw.thresholds[0], -half, 1),
      'Schiphol 18R: drempel 270 m binnen het eind van de ref, 36L op het eind',
      `${r(rw.thresholds[0])} .. ${r(rw.thresholds[1])} van ±${r(half)}`);
  }
  {
    const rw = eham.shown.runways.get('18L/36R');
    check(near(rw.ends.hi - rw.ends.lo, 3400, 15), 'Schiphol 18L/36R: ref plus los stuk is de gepubliceerde lengte',
      `${r(rw.ends.hi - rw.ends.lo)} m, ref alleen ${r(rw.axis.lengthM)}`);
  }

  const vidp = look('VIDP');
  {
    const rw = vidp.shown.runways.get('11R/29L');
    const half = rw.axis.lengthM / 2;
    check(near(rw.ends.hi - rw.ends.lo, 4430, 15), 'Delhi 11R/29L: ref plus losse stukken is 4.430 m',
      `${r(rw.ends.hi - rw.ends.lo)} m, ref alleen ${r(rw.axis.lengthM)}`);
    // 29L aan het begin (oost), 11R aan het eind (west).
    check(near(rw.thresholds[1], half, 15), 'Delhi 11R: de 645 m verlegd zijn het losse stuk, de drempel blijft waar de ref begint',
      `${r(rw.thresholds[1])} tegen ${r(half)}`);
    check(near(rw.thresholds[0], rw.ends.lo + 650, 1) && rw.thresholds[0] < -half - 700,
      'Delhi 29L: de drempel ligt 650 m binnen de verharding, en 800 m vóór het begin van de ref',
      `${r(rw.thresholds[0])} tegen ref ${r(-half)}`);
    const joined = [...vidp.shown.runwayOf].filter(([, ref]) => ref === '11R/29L').map(([s]) => s.surface);
    check(joined.length === 2 && joined.every((s) => s === 'asphalt'),
      'en de twee losse asfaltstukken horen bij de baan, het plaatbeton niet', joined.join(' '));
  }

  const lfpb = look('LFPB');
  {
    const rw = lfpb.shown.runways.get('07/25');
    const half = rw.axis.lengthM / 2;
    check(near(rw.ends.hi - rw.ends.lo, 3000, 15), 'Le Bourget 07/25: ref plus losse stukken is 3.000 m',
      `${r(rw.ends.hi - rw.ends.lo)} m, ref alleen ${r(rw.axis.lengthM)}`);
    check(near(rw.thresholds[0], -half, 15) && near(rw.thresholds[1], half, 15),
      'Le Bourget 07 en 25: de 300 en 900 m verlegd zijn de losse stukken, de drempels blijven op de ref',
      `${r(rw.thresholds[0])} .. ${r(rw.thresholds[1])} van ±${r(half)}`);
    check(lfpb.shown.runwayOf.size === 0, 'en die losse stukken zijn ander materiaal (paved), dus blijven apart');
  }

  // Zonder verlegging (randomlander's payload) is het wat het altijd was:
  // de uiteinden van de ref, op elk gebakken veld.
  let moved = 0;
  let runwaysSeen = 0;
  let lengthOk = 0;
  for (const file of readdirSync('public/fly/paving').filter((f) => f.endsWith('.json'))) {
    const icao = file.replace('.json', '');
    const one = look(icao);
    for (const [, rw] of one.plain.runways) {
      runwaysSeen += 1;
      const half = rw.axis.lengthM / 2;
      if (!near(rw.thresholds[0], -half, 0.01) || !near(rw.thresholds[1], half, 0.01)) moved += 1;
    }
    for (const [ref, rw] of one.shown.runways) {
      const ends = ref.split('/');
      const row = one.airport.runways.find((x) => ends.includes(x.leId) || ends.includes(x.heId));
      if (row && near(rw.ends.hi - rw.ends.lo, row.lengthFt * 0.3048, 0.02 * row.lengthFt * 0.3048)) lengthOk += 1;
      check(rw.thresholds[1] - rw.thresholds[0] > 0, `${icao} ${ref}: de drempels liggen in de goede volgorde`,
        `${r(rw.thresholds[0])} .. ${r(rw.thresholds[1])}`);
    }
  }
  check(moved === 0, `zonder verlegging liggen de drempels op de uiteinden, ${runwaysSeen} banen`, `${moved} anders`);
  check(lengthOk >= runwaysSeen * 0.85, 'en de verharding van een baan is de gepubliceerde lengte, op 2 %',
    `${lengthOk} van ${runwaysSeen}`);
}

console.log('Elk veld, op aanvraag');
{
  // A made-up field at 45 N 5 E: one paved runway 09/27 of 2,000 m and 45 m,
  // a grass strip beside it, and a short `other` strip that may be sand.
  const M = 111320;
  const lat0 = 45;
  const lon0 = 5;
  const ew = M * Math.cos((lat0 * Math.PI) / 180);
  const at = (east, north) => [lat0 + north / M, lon0 + east / ew];
  const end = (east, north) => { const [la, lo] = at(east, north); return { la, lo }; };
  const runway = (from, to, extra) => ({
    leLat: from.la, leLon: from.lo, heLat: to.la, heLon: to.lo,
    leDisplacedFt: 0, heDisplacedFt: 0, ...extra,
  });
  const field = {
    ident: 'ZZZZ', name: 'Proefveld', lat: lat0, lon: lon0,
    runways: [
      runway(end(-1000, 0), end(1000, 0), { lengthFt: 2000 / 0.3048, widthFt: 148, surface: 'hard', leId: '09', heId: '27' }),
      runway(end(-400, 300), end(400, 300), { lengthFt: 800 / 0.3048, widthFt: 0, surface: 'soft', leId: '09G', heId: '27G' }),
      runway(end(0, -500), end(0, 400), { lengthFt: 900 / 0.3048, widthFt: 0, surface: 'other', leId: '18', heId: '36' }),
    ],
  };

  const drawn = drawnRunways(field);
  check(drawn.length === 1, 'alleen de verharde baan wordt uit de index getekend', `${drawn.length}`);
  const [rw] = drawn;
  const { to } = frameAt(lat0, lon0);
  const [a, b] = rw.points.map(to);
  check(Math.abs(Math.hypot(b[0] - a[0], b[1] - a[1]) - 2000) < 1, 'op zijn gepubliceerde lengte',
    `${Math.hypot(b[0] - a[0], b[1] - a[1]).toFixed(1)} m`);
  check(Math.abs(a[1]) < 0.5 && Math.abs(b[1]) < 0.5, 'op de lijn van de index');
  check(rw.width === 45 && rw.ref === '09/27' && rw.kind === 'runway' && rw.drawn === true,
    'met de gepubliceerde breedte en de nummers', `${rw.width} m, ${rw.ref}`);
  check(runwayPaint(rw.points.map(to), rw.width, rw.ref).length > 20, 'en er komt verf op');
  const long = { ...field, runways: [runway(end(0, -762), end(0, 762), { lengthFt: 5000, widthFt: 0, surface: 'other', leId: '18', heId: '36' })] };
  check(drawnRunways(long).length === 1, 'een lange `other` (geen of een onbekend oppervlak) telt als verhard');
  const lost = { ...field, runways: [{ ...field.runways[0], heLat: field.runways[0].leLat, heLon: field.runways[0].leLon }] };
  check(drawnRunways(lost).length === 0, 'een baan die alleen uit zijn nummer is uitgezet wordt niet getekend');
  const elsewhere = { ...field, lat: lat0 - 12 };
  check(drawnRunways(elsewhere).length === 0, 'een baan ver van het veld is van een ander veld (SASQ)');

  // OpenStreetMap's answer, in the shape Overpass gives it.
  const geom = (...pts) => pts.map(([east, north]) => { const [la, lo] = at(east, north); return { lat: la, lon: lo }; });
  const answer = { elements: [
    { type: 'way', id: 1, tags: { aeroway: 'runway', ref: '09/27', surface: 'asphalt' }, geometry: geom([-1010, 4], [0, 4], [1010, 4]) },
    { type: 'way', id: 2, tags: { aeroway: 'taxiway', ref: 'A' }, geometry: geom([-900, 0], [-900, 150], [900, 150]) },
    { type: 'relation', id: 3, tags: { aeroway: 'apron' }, members: [
      { role: 'outer', geometry: geom([-200, 150], [200, 150], [200, 300], [-200, 300], [-200, 150]) },
      { role: 'inner', geometry: geom([-50, 200], [50, 200], [50, 250], [-50, 200]) },
    ] },
    { type: 'way', id: 4, tags: { building: 'yes' }, geometry: geom([0, 0], [1, 1]) },
  ] };
  const osm = surfacesFromOverpass(answer, field);
  check(osm.length === 3, 'drie vlakken uit het antwoord, het gebouw niet', `${osm.length}`);
  const osmRunway = osm.find((x) => x.kind === 'runway');
  check(osmRunway?.width === 45 && !osmRunway.area, 'de baan krijgt de breedte uit de index', `${osmRunway?.width}`);
  const apron = osm.find((x) => x.kind === 'apron');
  check(apron?.area && apron.holes?.length === 1 && apron.id === 'r3', 'het platform is een vlak met een gat');
  check(covered(rw, osm), 'de getekende baan ligt onder die van OpenStreetMap');

  // A platform as OpenStreetMap usually has the large ones: a relation whose
  // outline is several ways, in any order and direction, and often several
  // outlines. Only the first member used to be read.
  const hectares = (surface) => {
    const { to } = frameAt(...surface.points[0]);
    const area = (ring) => Math.abs(ring.map(to).reduce((sum, [x, y], i, xy) => {
      const [u, v] = xy[(i + 1) % xy.length];
      return sum + x * v - u * y;
    }, 0)) / 2e4;
    return area(surface.points) - (surface.holes ?? []).reduce((sum, hole) => sum + area(hole), 0);
  };
  const parts = surfacesFromOverpass({ elements: [
    { type: 'relation', id: 7, tags: { aeroway: 'apron', surface: 'concrete' }, members: [
      // West part, 400 x 200 m, in three ways: one of them backwards, and
      // the middle one listed last.
      { role: 'outer', geometry: geom([-500, 200], [-100, 200], [-100, 400]) },
      { role: 'outer', geometry: geom([-500, 200], [-500, 400]) },
      // East part, 300 x 200 m, one closed way.
      { role: 'outer', geometry: geom([100, 200], [400, 200], [400, 400], [100, 400], [100, 200]) },
      // A hole in the east part, in two ways, and one in the west.
      { role: 'inner', geometry: geom([200, 250], [300, 250], [300, 350]) },
      { role: 'inner', geometry: geom([300, 350], [200, 350], [200, 250]) },
      // ... whose first corner is a node of the edge itself.
      { role: 'inner', geometry: geom([-500, 300], [-300, 250], [-300, 350], [-500, 300]) },
      { role: 'outer', geometry: geom([-500, 400], [-100, 400]) },
      { type: 'node', role: 'label', lat: lat0, lon: 0 },
    ] },
  ] }, field);
  check(parts.length === 2 && parts.every((x) => x.area && x.closed && x.kind === 'apron' && x.surface === 'concrete'),
    'een platform in twee delen is twee gesloten vlakken', `${parts.length}`);
  check(parts[0]?.id === 'r7' && parts[1]?.id === 'r7.2', 'met elk een eigen naam', parts.map((x) => x.id).join());
  const sizes = parts.map(hectares).sort((x, y) => x - y);
  check(Math.abs(sizes[0] - 5) < 0.05 && Math.abs(sizes[1] - 7) < 0.05,
    'de omtrek uit losse stukken is de hele omtrek, elk gat ligt in zijn eigen deel (7 en 5 ha)',
    sizes.map((x) => x.toFixed(2)).join());
  check(parts.every((x) => x.holes?.length === 1) && parts[1]?.holes?.[0].length === 5,
    'een gat uit twee stukken is een gat, en een gat dat de rand raakt hoort bij zijn deel');
  const rings = ringsOf([
    { role: 'outer', geometry: geom([0, 0], [10, 0]) },
    { role: 'outer', geometry: geom([50, 50], [60, 50], [60, 60]) },
    { role: 'outer', geometry: geom([0, 10], [0, 0]) },
    { role: 'outer', geometry: geom([10, 0], [10, 10], [0, 10]) },
    { role: 'inner', geometry: geom([1, 1], [2, 2]) },
  ], 'outer');
  check(rings.length === 2 && rings[0].length === 5 && rings[1].length === 3,
    'gesloten ringen eerst, een stuk dat nergens aansluit erna', rings.map((r) => r.length).join());
  const torn = surfacesFromOverpass({ elements: [
    { type: 'relation', id: 8, tags: { aeroway: 'apron' }, members: [
      { role: 'outer', geometry: geom([0, 0], [100, 0], [100, 100], [0, 100], [0, 0]) },
      { role: 'outer', geometry: geom([300, 0], [400, 0], [400, 100]) },
    ] },
    { type: 'relation', id: 9, tags: { aeroway: 'apron' }, members: [
      { role: 'outer', geometry: geom([0, 500], [100, 500], [100, 600], [0, 600]) },
    ] },
    { type: 'relation', id: 10, tags: { aeroway: 'apron' }, members: [{ type: 'node', role: 'label' }] },
  ] }, field);
  check(torn.length === 2 && torn[0].id === 'r8' && torn[0].closed && torn[1].id === 'r9' && torn[1].points.length === 4,
    'een stuk dat niet sluit vervalt naast een deel dat wel sluit; sluit er niets, dan blijft het ene stuk',
    torn.map((x) => `${x.id}:${x.points.length}`).join());
  const added = withDrawnRunways(osm, field).filter((x) => x.drawn);
  check(added.length === 1 && added[0].ref === '09G/27G' && unpaved(added[0]),
    'en wordt dan niet nog eens getekend; alleen de grasbaan die OpenStreetMap mist komt erbij',
    added.map((x) => x.ref).join());
  check(pavingGrade(withDrawnRunways(osm, field)) === 'full', 'een veld met baan en taxibanen is af');
  check(pavingGrade(withDrawnRunways([], field)) === 'drawn', 'zonder OpenStreetMap is het de getekende baan');
  check(pavingGrade([]) === 'none', 'en zonder baan niets');

  // Covered by lying along it, by name, and not by crossing it.
  const along = (dx, dy, ref = null, deg = 0) => {
    const r = (deg * Math.PI) / 180;
    const p = (s) => [dx + s * Math.cos(r), dy + s * Math.sin(r)];
    return { kind: 'runway', ref, width: 45, area: false, points: [p(-1000), p(1000)].map(([e, n]) => at(e, n)) };
  };
  check(covered(rw, [along(0, 30)]), 'een baan 30 m opzij zonder nummer is dezelfde baan');
  check(!covered(rw, [along(0, 250)]), 'een parallelle baan op 250 m is een andere');
  check(!covered(rw, [along(0, 0, null, 90)]), 'een kruisende baan is een andere');
  check(covered(rw, [along(550, 0, '9/27')]), 'een baan met hetzelfde nummer is hem, ook 550 m verderop (LICP)');
  check(withDrawnRunways([along(0, 0, null, 90)], field).filter((x) => !unpaved(x)).length === 2, 'dus naast een kruisende baan komt de getekende erbij');

  const box = pavingBox(field);
  check(box[0] < lat0 - 0.013 && box[2] > lat0 + 0.013, 'het vak loopt anderhalve kilometer voorbij de banen');
  const far = { ...field, runways: [...field.runways, runway(end(0, 0), { la: 10, lo: 80 }, { lengthFt: 1, surface: 'soft' })] };
  check(pavingBox(far)[2] - pavingBox(far)[0] < 0.1, 'een baan met een eind op een ander continent maakt het vak niet zo groot');
  check(/\(\s*way\["aeroway"/.test(pavingQuery(box)) && pavingQuery(box, 60).includes('[timeout:60]'),
    'de vraag is die van de bakker');

  // The source: baked first, then the shelf, then the network, one at a time.
  let clock = 0;
  const asked = [];
  const kept = new Map();
  const shelf = {
    get: async (k) => kept.get(k) ?? null,
    put: async (k, v) => { kept.set(k, v); },
  };
  let release;
  const source = createPavingSource({
    baked: async (icao) => (icao === 'BAKE' ? { icao, surfaces: [osmRunway] } : null),
    ask: (query) => { asked.push(query); return new Promise((done) => { release = () => done(answer); }); },
    shelf,
    now: () => clock,
  });
  const bake = await source.get({ ...field, ident: 'BAKE' });
  check(bake.from === 'baked' && asked.length === 0, 'een gebakken veld vraagt Overpass niets');
  const first = source.get(field);
  const second = { ...field, ident: 'YYYY' };
  await new Promise((done) => setTimeout(done, 0));
  check(!source.warm(second), 'zolang er een vraag uitstaat haalt warm niets op');
  check(asked.length === 1, 'een vraag tegelijk', `${asked.length}`);
  release();
  const got = await first;
  check(got.from === 'network' && got.surfaces.length === 3 && got.icao === 'ZZZZ', 'het antwoord heeft de vorm van een gebakken bestand');
  await new Promise((done) => setTimeout(done, 0));
  check(kept.get('ZZZZ')?.data?.surfaces?.length === 3, 'en staat op de plank');
  const fresh = createPavingSource({ baked: async () => null, ask: () => { throw new Error('mag niet'); }, shelf, now: () => clock });
  check((await fresh.get(field)).from === 'shelf', 'een volgende bladzijde haalt het van de plank');
  clock += 31 * 24 * 3600 * 1000;
  const stale = createPavingSource({ baked: async () => null, ask: async () => answer, shelf, now: () => clock });
  check((await stale.get(field)).from === 'network', 'na een maand wordt het opnieuw gevraagd');
  // An answer shelved while only the first part of a relation was read is
  // asked again; one of ways alone was read the same then and stays.
  const old = (surfaces) => ({ at: clock, data: pavingPayload('ZZZZ', surfaces, box) });
  const reread = async (record) => {
    kept.set('ZZZZ', record);
    const from = createPavingSource({ baked: async () => null, ask: async () => answer, shelf, now: () => clock });
    return (await from.get(field)).from;
  };
  check(await reread(old(osm)) === 'network', 'een antwoord van voor de hele platforms, met een relatie erin, wordt opnieuw gevraagd');
  await new Promise((done) => setTimeout(done, 0));
  check(kept.get('ZZZZ')?.reading === 2 && await reread(kept.get('ZZZZ')) === 'shelf', 'en staat daarna goed op de plank');
  check(await reread(old(osm.filter((x) => x.id !== 'r3'))) === 'shelf', 'een oud antwoord met alleen lijnen blijft liggen');
  const broke = createPavingSource({ baked: async () => null, ask: async () => { throw new Error('502'); }, now: () => clock });
  await broke.get(second).catch(() => {});
  let again = 'nee';
  await broke.get(second).catch((error) => { again = error.message; });
  check(again === 'asked recently', 'een mislukte vraag wordt niet meteen herhaald', again);
  clock += 5 * 60000;
  await broke.get(second).catch(() => {});
  clock += 5 * 60000;
  let third = 'nee';
  await broke.get(second).catch((error) => { third = error.message; });
  check(third === 'asked recently', 'en na twee mislukkingen deze bladzijde niet meer', third);
  // A prefetch leaves the last few questions of the page for the field you are at.
  const spend = createPavingSource({ baked: async () => null, ask: async () => answer });
  let warmed = 0;
  for (let i = 0; i < 30; i += 1) {
    if (spend.warm({ ...field, ident: `W${i}` })) warmed += 1;
    await new Promise((done) => setTimeout(done, 0));
  }
  const here = await spend.get({ ...field, ident: 'HERE' }).catch(() => null);
  check(warmed === 20 && here?.from === 'network', 'vooruit ophalen laat vier vragen over voor het veld waar je bent', `${warmed}`);
  let calls = 0;
  const shy = createPavingSource({ baked: async () => null, ask: async () => { calls += 1; return answer; } });
  let why = null;
  await shy.get(field, { network: false }).catch((error) => { why = error; });
  check(why?.deferred && calls === 0, 'zonder netwerk wordt er niets gevraagd, en het is uitgesteld');
  check((await shy.get(field)).from === 'network' && calls === 1, 'en daarna mag het gewoon');
  const grass = { ...field, ident: 'GRAS', runways: [field.runways[1]] };
  const polite = createPavingSource({ baked: async () => null, ask: () => { throw new Error('mag niet'); } });
  check((await polite.get(grass)).from === 'skipped', 'een grasveldje is geen vraag aan Overpass waard');
}

console.log('Overpass antwoordt niet: dezelfde lijnen uit de vectortegels');
{
  // A tile encoder, just enough for the `aeroway` layer.
  const varint = (n) => { const out = []; while (n > 127) { out.push((n % 128) | 128); n = Math.floor(n / 128); } out.push(n); return out; };
  const sub = (field, body) => [...varint(field * 8 + 2), ...varint(body.length), ...body];
  const text = (value) => [...new TextEncoder().encode(value)];
  const zig = (n) => varint(n < 0 ? -2 * n - 1 : 2 * n);
  const E = 4096;
  const encode = (features) => {
    const keys = ['class', 'ref'];
    const values = [];
    const body = [];
    for (const { kind, ref, line, ring } of features) {
      const tags = [];
      for (const [k, v] of [kind, ref].entries()) {
        if (!v) continue;
        tags.push(...varint(k), ...varint(values.length));
        values.push(v);
      }
      const points = line ?? ring;
      let [x, y] = [0, 0];
      const step = ([u, v]) => { const out = [...zig(u - x), ...zig(v - y)]; [x, y] = [u, v]; return out; };
      const geometry = [...varint(9), ...step(points[0]), ...varint((points.length - 1) * 8 + 2), ...points.slice(1).flatMap(step), ...(ring ? varint(15) : [])];
      body.push(...sub(2, [...sub(2, tags), ...varint(24), ...varint(line ? 2 : 3), ...sub(4, geometry)]));
    }
    return new Uint8Array(sub(3, [...sub(1, text('aeroway')), ...body,
      ...keys.flatMap((k) => sub(3, text(k))), ...values.flatMap((v) => sub(4, sub(1, text(v)))), ...varint(40), ...varint(E)]));
  };

  const cut = clipLine([[-100, 50], [50, 50], [50, 4200], [60, 4200], [60, 4000]], 4096);
  check(cut.length === 2 && cut[0][0][0] === 0 && cut[0].at(-1)[1] === 4096 && cut[1][0][1] === 4096,
    'een lijn wordt precies op de rand van de tegel geknipt', JSON.stringify(cut));

  // Two tiles side by side with one airport over the edge between them. The
  // runway's halves miss each other by three units, as rounding makes them.
  const z = 14;
  const left = tileAt(45.02, 5.005, z);
  const right = { ...left, x: left.x + 1 };
  const box = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
  const tiles = [
    { ...left, bytes: encode([
      { kind: 'runway', ref: '09/27', line: [[3000, 2000], [4160, 2000]] },
      { kind: 'runway', line: [[3000, 1000], [3600, 1000]] }, // the gliders' grass, no name
      { kind: 'taxiway', ref: 'A', line: [[3000, 2300], [4160, 2300]] },
      { kind: 'apron', ring: box(3300, 2400, 860, 300) },
      { kind: 'taxiway', ring: box(3100, 2900, 700, 700) }, // a loop round 300 m of grass
      { kind: 'taxiway', ring: box(3000, 2280, 900, 40) }, // the asphalt of A, as an outline
      { kind: 'aerodrome', ring: box(2000, 500, 2160, 3500) },
    ]) },
    { ...right, bytes: encode([
      { kind: 'runway', ref: '09/27', line: [[-64, 2003], [1500, 2003]] },
      { kind: 'taxiway', ref: 'A', line: [[-64, 2300], [1500, 2300]] },
      { kind: 'apron', ring: box(-64, 2400, 300, 300) },
      { kind: 'taxiway', line: [[4000, 100], [4050, 100]] }, // another field's
    ]) },
  ];
  const place = (tile, u, v) => { const [lon, lat] = tileToLonLat(tile.z, tile.x, tile.y, u, v, E); return [lat, lon]; };
  const [w, e, mid] = [place(left, 3000, 2000), place(right, 1500, 2003), place(right, 0, 2000)];
  const airport = {
    ident: 'TEGL', lat: mid[0], lon: mid[1],
    runways: [{ leLat: w[0], leLon: w[1], heLat: e[0], heLon: e[1], leId: '09', heId: '27', widthFt: 148, lengthFt: 5080, surface: 'hard' }],
  };
  const around = [mid[0] - 0.02, w[1] - 0.001, mid[0] + 0.02, e[1] + 0.001];
  const raw = surfacesFromOverpass(aerowaysFromTiles(tiles, around), airport);
  const runways = raw.filter((x) => x.kind === 'runway' && x.ref);
  const { to } = frameAt(...mid);
  const long = (x) => x.points.map(to).reduce((sum, p, i, all) => sum + (i ? Math.hypot(p[0] - all[i - 1][0], p[1] - all[i - 1][1]) : 0), 0);
  const [a, b] = [w, e].map(to);
  const want = Math.hypot(a[0] - b[0], a[1] - b[1]);
  check(runways.length === 1 && Math.abs(long(runways[0]) - want) < 5 && runways[0].width === 45,
    'een baan over twee tegels is weer een baan, met de breedte uit de index', `${runways.map((x) => long(x).toFixed(0))} m van ${want.toFixed(0)}`);
  const taxi = raw.filter((x) => x.kind === 'taxiway');
  check(taxi.filter((x) => x.ref === 'A').length === 1, 'een taxibaan ook, en die van een ander veld telt niet mee', `${taxi.length}`);
  check(taxi.filter((x) => x.area).length === 1 && taxi.filter((x) => !x.area && !x.ref).length === 1,
    'een lus om gras blijft een lijn, de omtrek van het asfalt is een vlak');
  const aprons = raw.filter((x) => x.kind === 'apron');
  const edge = place(right, 0, 0)[1];
  check(aprons.length === 2 && aprons.every((x) => x.area && x.points.some((p) => Math.abs(p[1] - edge) < 2e-7)),
    'een platform over de rand is twee vlakken die elkaar raken');
  const sure = withoutDoubtfulRunways(raw, airport);
  check(raw.length - sure.length === 1 && sure.filter((x) => x.kind === 'runway').length === 1,
    'een baan zonder naam naast de andere wordt geen beton: de tegel zegt niet of het gras is');

  const [hard] = airport.runways;
  const alsoGrass = { ...airport, runways: [{ ...hard, leId: '10', heId: '28' }, { ...hard, leId: '01', heId: '19', surface: 'soft' }] };
  check(withoutDoubtfulRunways(raw, alsoGrass).every((x) => x.kind !== 'runway'),
    'een naam die de index niet kent is op een veld met ook gras geen beton');

  // And the source, with Overpass away.
  const json = { tiles: ['https://t/{z}/{x}/{y}'] };
  let calls = 0;
  const fetchImpl = async (url) => {
    calls += 1;
    if (!url.includes('//t/')) return Response.json(json);
    const hit = tiles.find((t) => url.endsWith(`/${t.z}/${t.x}/${t.y}`));
    return hit ? new Response(hit.bytes) : new Response(null, { status: 404 });
  };
  const down = async () => { throw new Error('504'); };
  const kept = new Map();
  const shelf = { get: async (k) => kept.get(k) ?? null, put: async (k, v) => { kept.set(k, v); } };
  const source = createPavingSource({ baked: async () => null, ask: down, tiles: createPavingTiles({ fetchImpl }), shelf });
  const got = await source.get(airport).catch(() => null);
  check(got?.from === 'tiles' && pavingGrade(withDrawnRunways(got.surfaces, airport)) === 'full',
    'zonder Overpass heeft het veld zijn taxibanen en platform');
  const asked = calls;
  await source.get(airport);
  check(calls === asked && kept.size === 0, 'een keer gevraagd, en niet op de plank: morgen mag Overpass weer');

  const strip = { ...airport, ident: 'GRAS', runways: [{ ...hard, surface: 'soft' }] };
  const none = await source.get(strip).then(() => 'getekend', (error) => error.message);
  check(none === '504' && calls === asked, 'een veld met alleen gras of grind krijgt geen asfalt uit de tegels', none);

  // Slow, not down: the tiles in the meantime, then the real answer.
  const follow = async (ask, tileAnswer, wait) => {
    const seen = [];
    const from = createPavingSource({ baked: async () => null, ask, tiles: tileAnswer });
    await from.follow(airport, (data) => seen.push(data.from), wait).catch((error) => seen.push(error.message));
    return seen.join(' ');
  };
  const good = async () => aerowaysFromTiles(tiles, around);
  const slowly = (then) => () => new Promise((done, no) => { setTimeout(() => then(done, no), 60); });
  const ways = { elements: [{ type: 'way', id: 1, tags: { aeroway: 'taxiway' }, geometry: [{ lat: w[0], lon: w[1] }, { lat: e[0], lon: e[1] }] }] };
  const cases = [
    ['vlot antwoord: de tegels blijven weg', async () => ways, 20, good, 'network'],
    ['traag antwoord: eerst de tegels, dan Overpass', slowly((done) => done(ways)), 20, good, 'tiles network'],
    ['traag en dan mis: de tegels, een keer', slowly((done, no) => no(new Error('504'))), 20, good, 'tiles'],
    ['meteen mis: de tegels, zonder te wachten', down, 5000, good, 'tiles'],
    ['allebei mis: de fout van Overpass', down, 20, down, '504'],
    ['niets in de tegels: idem', down, 20, async () => ({ elements: [] }), '504'],
  ];
  for (const [what, ask, wait, answer, expected] of cases) {
    const seen = await follow(ask, answer, wait);
    check(seen === expected, what, seen);
  }
}

console.log('Gras en grind: bakens, geen beton en geen verf');
{
  for (const word of ['grass', 'Grass', 'grass:mown', 'gravel', 'fine_gravel', 'dirt', 'earth', 'ground', 'sand', 'unpaved', 'compacted', 'grass;asphalt']) {
    if (!unpaved({ surface: word })) fail(`${word} is onverhard`);
  }
  for (const word of ['asphalt', 'concrete', 'concrete:plates', 'paved', 'asfalt;beton', 'asphalt;grass', null, undefined, '']) {
    if (unpaved({ surface: word })) fail(`${word} is verhard of onbekend, en blijft een plaat`);
  }
  ok('de woorden van OpenStreetMap voor gras, grind en aarde zijn onverhard; asfalt, beton en onbekend niet');

  // A strip of 800 m by 30 m, west to east.
  const line = [[0, 0], [800, 0]];
  const marks = stripMarkers(line, 30);
  const box = (ring) => ({
    x0: Math.min(...ring.map((p) => p[0])), x1: Math.max(...ring.map((p) => p[0])),
    y0: Math.min(...ring.map((p) => p[1])), y1: Math.max(...ring.map((p) => p[1])),
  });
  const boxes = marks.map(box);
  const near = (a, b) => Math.abs(a - b) < 1e-6;
  check(marks.every((ring) => near(area(ring), STRIP_MARKER_LENGTH_M * STRIP_MARKER_WIDTH_M)),
    'elk baken is 6 m bij 2 m: twee keer het minimum van Annex 14, 5.5.3', `${marks.length} bakens`);
  check(boxes.every((b) => Math.max(Math.abs(b.y0), Math.abs(b.y1)) > 15 - 1e-6),
    'geen baken ligt helemaal op de strook');
  check(boxes.every((b) => b.y0 >= 15 - 1e-6 || b.y1 <= -15 + 1e-6 || b.x1 <= 1e-6 || b.x0 >= 800 - 1e-6),
    'en geen baken steekt de strook in: de rand van het gras is de binnenkant van het baken');
  const sides = boxes.filter((b) => near(b.x1 - b.x0, STRIP_MARKER_LENGTH_M) && b.x0 > STRIP_MARKER_LENGTH_M && b.x1 < 800 - STRIP_MARKER_LENGTH_M);
  const left = sides.filter((b) => b.y0 > 0).map((b) => (b.x0 + b.x1) / 2).sort((p, q) => p - q);
  const steps = left.slice(1).map((x, i) => x - left[i]);
  check(sides.length === left.length * 2 && left.length >= 12,
    'aan beide kanten evenveel', `${left.length} per kant`);
  check(steps.every((d) => near(d, steps[0])) && steps[0] <= STRIP_MARKER_SPACING_M && steps[0] > STRIP_MARKER_SPACING_M / 2
    && near(left[0], steps[0]) && near(800 - left[left.length - 1], steps[0]),
    'op gelijke afstand, niet verder uit elkaar dan 60 m, ook tot de hoeken', `${steps[0].toFixed(1)} m`);
  // The four corners: an arm along the side and an arm across the end, meeting outside the corner.
  const corners = boxes.filter((b) => !sides.includes(b));
  check(corners.length === 8, 'vier hoeken, elk een L van twee armen', `${corners.length}`);
  const across = corners.filter((b) => near(b.y1 - b.y0, STRIP_MARKER_LENGTH_M));
  check(across.length === 4 && across.every((b) => (b.x1 <= 1e-6 && near(b.x0, -STRIP_MARKER_WIDTH_M)) || (b.x0 >= 800 - 1e-6 && near(b.x1, 800 + STRIP_MARKER_WIDTH_M))),
    'de dwarsarm ligt voor het eind, niet op de strook');
  check(across.every((b) => near(Math.max(Math.abs(b.y0), Math.abs(b.y1)), 15 + STRIP_MARKER_WIDTH_M)),
    'en loopt van de buitenhoek een bakenlengte naar binnen');
  check(stripMarkers([[0, 0], [60, 0]], 30).length === 0 && stripMarkers(line, 0).length === 0,
    'een stukje van 60 m of een strook zonder breedte krijgt niets');
  // Along a bend the markers follow the line, as paint does.
  const bent = stripMarkers([[0, 0], [400, 0], [400, 400]], 20);
  check(bent.length === stripMarkers([[0, 0], [800, 0]], 20).length, 'een geknikte lijn krijgt er evenveel');
  check(stripWidthOf({ kind: 'runway', width: 18 }) === 18 && stripWidthOf({ kind: 'runway', width: null }) === 25,
    'een grasbaan zonder breedte is 25 m, niet de 45 m van een onbekende verharde baan');

  // The strip itself: a wash over the photograph, five rings side by side.
  {
    const bands = stripBands(line, 30);
    const spans = bands.map(({ part, ring }) => ({ part, ...box(ring) }));
    check(bands.map((b) => b.part).join() === 'fringe,side,middle,side,fringe',
      'de strook zelf: rafelrand, zijkant, midden, zijkant, rafelrand');
    check(spans.every((b) => near(b.x0, 0) && near(b.x1, 800)), 'elk deel loopt van eind tot eind');
    check(spans.every((b, i) => i === 0 || near(b.y1, spans[i - 1].y0)),
      'de delen liggen naast elkaar: geen overlap en geen kier');
    const middle = spans[2];
    check(near(middle.y1 - middle.y0, 30 * STRIP_MIDDLE) && near(middle.y0 + middle.y1, 0),
      'het midden is het gesleten spoor, op de hartlijn', `${(middle.y1 - middle.y0).toFixed(0)} m`);
    check(near(spans[1].y1, 15) && near(spans[3].y0, -15) && near(spans[0].y1, 15 + STRIP_FRINGE_M) && near(spans[4].y0, -15 - STRIP_FRINGE_M),
      'de zijkanten eindigen op de rand van de strook, de rafelrand 3 m erbuiten');
    check(near(bands.reduce((sum, b) => sum + area(b.ring), 0), 800 * (30 + 2 * STRIP_FRINGE_M)),
      'samen precies de strook plus de rand', `${bands.reduce((sum, b) => sum + area(b.ring), 0).toFixed(0)} m²`);
    check(stripBands([[0, 0], [60, 0]], 30).length === 0 && stripBands(line, 0).length === 0,
      'een stukje van 60 m of een strook zonder breedte krijgt er geen, net als de bakens');
    const bentBands = stripBands([[0, 0], [400, 0], [400, 0], [400, 400]], 20);
    check(bentBands.length === 5 && bentBands.every((b) => b.ring.length === 6 && !ringCrossesItself(b.ring)),
      'een geknikte lijn (met een dubbel punt) geeft vijf delen die zichzelf niet kruisen');
    const key = (word) => stripWash({ surface: word })?.key ?? null;
    check(key('grass') === 'grass' && key('grass:mown') === 'grass' && key('Turf') === 'grass'
      && key('dirt') === 'earth' && key('ground') === 'earth' && key('gravel') === 'gravel' && key('compacted') === 'gravel'
      && key('sand') === 'sand' && key('unpaved') === 'unknown',
      'gras, aarde, grind en zand elk hun eigen tint; `unpaved` (de index) een tussentint');
    check(key('asphalt') === null && key(null) === null && key('snow') === null && key('ice') === null,
      'asfalt, onbekend, sneeuw en ijs krijgen geen tint');
    for (const word of UNPAVED) {
      if (word !== 'snow' && word !== 'ice' && !stripWash({ surface: word })) fail(`${word} is onverhard maar heeft geen tint`);
    }
    check(Object.values(STRIP_WASHES).every((w) => /^#[0-9a-f]{6}$/.test(w.colour) && w.strength > 0.2 && w.strength <= 0.6)
      && STRIP_FRINGE < STRIP_SIDE && STRIP_SIDE < 1,
      'elke tint is een dunne laag (de grond schijnt erdoor), het midden het sterkst');
  }

  // The index: a grass field has its strip drawn as markers, on its line.
  const M = 111320;
  const ew = M * Math.cos((45 * Math.PI) / 180);
  const club = {
    ident: 'GRAS', name: 'Grasveld', lat: 45, lon: 5,
    runways: [{
      leLat: 45, leLon: 5 - 350 / ew, heLat: 45, heLon: 5 + 350 / ew,
      lengthFt: 700 / 0.3048, widthFt: 98, surface: 'soft', leId: '09', heId: '27',
    }],
  };
  const strips = drawnStrips(club);
  check(drawnRunways(club).length === 0, 'een grasbaan uit de index wordt geen betonplaat');
  check(strips.length === 1 && unpaved(strips[0]) && strips[0].drawn && strips[0].width === 30 && strips[0].ref === '09/27',
    'maar wel een strook met bakens, op de gepubliceerde breedte', `${strips[0]?.width} m`);
  const all = withDrawnRunways([], club);
  check(all.length === 1 && pavingGrade(all) === 'none', 'die als verharding niet meetelt: het veld blijft `none`');
  check(drawnStrips({ ...club, runways: [{ ...club.runways[0], surface: 'water' }] }).length === 0
    && drawnStrips({ ...club, runways: [{ ...club.runways[0], surface: 'other' }] }).length === 0,
    'water en een onbekend oppervlak krijgen geen bakens');
  const lostStrip = { ...club, runways: [{ ...club.runways[0], heLat: 45, heLon: club.runways[0].leLon }] };
  check(drawnStrips(lostStrip).length === 0, 'en een grasbaan die alleen uit zijn nummer is uitgezet ook niet');
  // The same ends typed in twice, once as asphalt and once as grass: one slab, no markers on it.
  const twice = { ...club, runways: [{ ...club.runways[0], surface: 'hard', leId: '09R', heId: '27L' }, { ...club.runways[0], leId: '09L', heId: '27R' }] };
  check(withDrawnRunways([], twice).length === 1 && !unpaved(withDrawnRunways([], twice)[0]),
    'een grasbaan die de index boven op zijn eigen asfalt legt krijgt geen bakens');
  const beside = { ...twice, runways: [twice.runways[0], { ...twice.runways[1], leLat: 45 + 70 / M, heLat: 45 + 70 / M }] };
  check(withDrawnRunways([], beside).filter(unpaved).length === 1, 'en een grasbaan 70 m ernaast wel');
  // OpenStreetMap's own grass runway covers the index's, and keeps its surface.
  const g = (east, north) => ({ lat: 45 + north / M, lon: 5 + east / ew });
  const osmGrass = surfacesFromOverpass({ elements: [
    { type: 'way', id: 9, tags: { aeroway: 'runway', ref: '09/27', surface: 'grass' }, geometry: [g(-350, 5), g(350, 5)] },
  ] }, club);
  check(osmGrass.length === 1 && unpaved(osmGrass[0]) && withDrawnRunways(osmGrass, club).length === 1,
    'heeft OpenStreetMap de grasbaan, dan komt die van de index er niet naast');

  const bare = surfacesFromOverpass({ elements: [
    { type: 'way', id: 10, tags: { aeroway: 'runway', ref: '09/27' }, geometry: [g(-350, 5), g(350, 5)] },
    { type: 'way', id: 11, tags: { aeroway: 'runway', ref: '18/36' }, geometry: [g(0, -300), g(0, 300)] },
    { type: 'way', id: 12, tags: { aeroway: 'runway', ref: '09/27', surface: 'asphalt' }, geometry: [g(-350, 5), g(350, 5)] },
  ] }, club);
  check(unpaved(bare[0]) && !unpaved(bare[1]) && !unpaved(bare[2]),
    'een OSM-baan zonder oppervlak is gras als de index dat van die baan zegt; een andere baan en een getagde niet');

  const both = surfacesFromOverpass({ elements: [
    { type: 'way', id: 13, tags: { aeroway: 'runway', ref: '09/27' }, geometry: [g(-350, 5), g(350, 5)] },
  ] }, { ...club, runways: [club.runways[0], { ...club.runways[0], surface: 'hard' }] });
  check(!unpaved(both[0]), 'en niet als de index onder dat nummer ook een verharde baan heeft');

  // Every baked field: what is laid and painted, counted the way pavement.js walks it.
  let slabs = 0;
  let strips2 = 0;
  let painted = 0;
  let skipped = 0;
  for (const file of readdirSync('public/fly/paving').filter((f) => f.endsWith('.json'))) {
    const data = JSON.parse(readFileSync(`public/fly/paving/${file}`, 'utf8'));
    const sorted = sortSurfaces(data.surfaces);
    const { to } = frameAt(...sorted[0].points[0]);
    for (const s of sorted) {
      if (!unpaved(s)) { slabs += 1; continue; }
      if (s.kind === 'runway' && !s.area) {
        strips2 += 1;
        if (!stripMarkers(s.points.map(to), stripWidthOf(s)).length) skipped += 1;
        painted += runwayPaint(s.points.map(to), widthOf(s), s.ref).length;
      }
    }
  }
  check(strips2 >= 6 && slabs > 5000, 'in de gebakken velden liggen grasbanen (Essen/Mülheim, Innsbruck, Zürich) tussen het beton',
    `${strips2} grasbanen, ${slabs} verharde vlakken; ${painted} strepen verf die er niet meer op komen, ${skipped} te kort voor bakens`);
}

console.log('Baanoppervlak uit OurAirports');
{
  // The spellings that matter, each with the most runways behind it in the
  // 2026-12-25 file: CON alone is 3,606 runways, GRS 2,622, GRE 1,491.
  const cases = [
    ['ASP', 'hard'], ['CON', 'hard'], ['CONC', 'hard'], ['Concrete', 'hard'], ['ASPH-G', 'hard'],
    ['CON/GRS', 'hard'], ['ASPH-TURF', 'hard'], ['PEM', 'hard'], ['COP', 'hard'], ['Asfalt', 'hard'],
    ['Tarmac', 'hard'], ['Bitumen', 'hard'], ['paved', 'hard'], ['MAC', 'hard'],
    ['TURF', 'soft'], ['GRS', 'soft'], ['GRE', 'soft'], ['GRVL', 'soft'], ['GRVL-G', 'soft'], ['GVL', 'soft'],
    ['Grass', 'soft'], ['Gras', 'soft'], ['Earth', 'soft'], ['Piçarra', 'soft'], ['Clay', 'soft'],
    ['unpaved', 'soft'], ['Unsealed', 'soft'], ['TURF/ASP', 'soft'], ['Hard Gravel', 'soft'],
    ['WATER', 'water'], ['WAT', 'water'], ['SNO', 'snow'], ['Blue Ice', 'snow'],
    ['', 'other'], ['UNK', 'other'], ['X', 'other'], ['C', 'other'], ['MATS', 'other'], ['ROOF-TOP', 'other'],
  ];
  const wrong = cases.filter(([raw, want]) => runwaySurface(raw) !== want)
    .map(([raw, want]) => `${raw || '(leeg)'}: ${runwaySurface(raw)}, niet ${want}`);
  check(wrong.length === 0, `${cases.length} spellingen van OurAirports op de goede plek`, wrong.join('; '));
  check(runwaySurface(null) === 'other' && runwaySurface(undefined) === 'other', 'en geen oppervlak is `other`');

  // And the index that is shipped was sorted with it: concrete fields are hard.
  const index = JSON.parse(readFileSync(new URL('../public/airports/index.json', import.meta.url), 'utf8'));
  const SURF = index.runwayFields.indexOf('surface');
  const byId = new Map(index.airports.map((a) => [a[0], a]));
  const first = (id) => byId.get(id)?.[6]?.[0]?.[SURF];
  const want = { EDDM: 'hard', EDDL: 'hard', KLAX: 'hard', LSZH: 'hard', EDDF: 'hard', '04V': 'soft' };
  const off = Object.entries(want).filter(([id, s]) => first(id) !== s).map(([id]) => `${id} ${first(id)}`);
  check(off.length === 0, 'München, Düsseldorf, LAX, Zürich, Frankfurt hard; Saguache (grind, 7.745 ft) zacht', off.join(', '));
  let long = 0;
  let unknown = 0;
  for (const a of index.airports) {
    for (const r of a[6]) {
      if (r[4] < 8000) continue;
      long += 1;
      if (r[SURF] === 'other') unknown += 1;
    }
  }
  // 1,000 of 3,379 before CON was read as concrete; 100 after.
  check(unknown <= long * 0.05, 'van de banen van 8.000 ft en langer is hooguit 5 % `other`', `${unknown} van ${long}`);
}

console.log('\nEen taxilijn die op zichzelf terugkomt (VTBS C6, gevonden door randomlander)');
{
  const c6 = [
    [0, 0], [-0.8, -11.41], [0.66, -22.72], [3.27, -32], [8.2, -40.13], [13.13, -45.93], [18.93, -51.73],
    [27.05, -56.37], [34.64, -60.26], [17.77, -60.15], [6.46, -62.76], [0.08, -66.24], [-8.63, -72.63],
    [-14.72, -78.42], [-19.36, -85.96], [-24.36, -97.12],
  ];
  check(ringCrossesItself(ribbon(c6, 0.5)), 'als een omtrek kruist hij zichzelf');
  const rings = paintRibbons(c6, 0.5);
  check(rings.length === 29 && rings.every((ring) => !ringCrossesItself(ring)), 'in stukken niet meer', `${rings.length} stukken`);
  check(paintRibbons([[0, 0], [20, 0], [40, 4]], 0.5).length === 1, 'een gewone lijn blijft een stuk');
}

console.log('\nDe wachtpositie voor de baan: vier gele lijnen over elke taxibaan die erop komt');
{
  // In metres straight away: `to` is the identity, x east, y north.
  const flat = (p) => p;
  const runway = (ref, points, width = 45, surface = 'asphalt') => ({ kind: 'runway', ref, width, surface, area: false, points });
  const taxi = (points, extra = {}) => ({ kind: 'taxiway', ref: null, width: 23, surface: 'asphalt', area: false, points, ...extra });
  const holdsOf = (surfaces) => {
    const sorted = sortSurfaces(surfaces);
    const { runways } = runwaysOf(sorted.filter((s) => !unpaved(s)), flat, null);
    return holdingPositions(runways, sorted, flat);
  };
  const north = runway('18/36', [[0, -1500], [0, 1500]]);
  check(holdDistanceOf(45) === 90 && holdDistanceOf(30) === 75 && holdDistanceOf(23) === 60 && holdDistanceOf(18) === 40,
    'op 90, 75, 60 en 40 m van de hartlijn, naar de breedte van de baan (Annex 14, tabel 3-2)');
  check(holdDistanceOf(0) === 90 && holdDistanceOf(200) === 115, 'zonder breedte als een baan van 45 m, en nooit op de baan zelf');

  const one = holdsOf([north, taxi([[400, 200], [0, 200]])]);
  check(one.length === 1 && Math.abs(one[0].x - 90) < 1e-6 && Math.abs(one[0].y - 200) < 1e-6,
    'een taxibaan haaks op de baan: één wachtpositie, 90 m van de hartlijn', JSON.stringify(one.map((h) => [h.x, h.y])));
  check(one[0]?.dx < -0.99, 'en de richting wijst naar de baan');
  const across = holdsOf([north, taxi([[-400, -300], [400, -300]])]);
  check(across.length === 2 && across.map((h) => Math.round(h.x)).sort((a, b) => a - b).join() === '-90,90',
    'een taxibaan over de baan heen: aan elke kant een', across.map((h) => Math.round(h.x)).join(', '));
  const reversed = holdsOf([north, taxi([[0, 200], [400, 200]])]);
  check(reversed.length === 1 && reversed[0].dx < -0.99, 'ook als de lijn van de baan af getekend is');
  const narrow = holdsOf([runway('09/27', [[-600, 0], [600, 0]], 18), taxi([[0, -200], [0, 0]], { width: 10 })]);
  check(narrow.length === 1 && Math.abs(narrow[0].y + 40) < 1e-6, 'bij een baan van 18 m op 40 m', narrow.map((h) => h.y.toFixed(1)).join());
  // A taxiway that stops between the line and the runway: the way on to it is a way of its own.
  check(holdsOf([north, taxi([[300, 0], [60, 0]]), taxi([[60, 0], [0, 0]])]).length === 1,
    'een taxibaan in twee stukken, gedeeld binnen de lijn: één wachtpositie');
  check(holdsOf([north, taxi([[300, 0], [90, 0]]), taxi([[90, 0], [0, 0]])]).length === 1,
    'en gedeeld precies óp de lijn ook maar één');

  // Running alongside: a parallel taxiway at 85-95 m that wanders across the line.
  const wander = [];
  for (let y = -1400; y <= 1400; y += 50) wander.push([90 + 5 * Math.sin(y / 60), y]);
  check(holdsOf([north, taxi(wander)]).length === 0, 'een parallelle taxibaan die rond de lijn slingert: niets');
  // In across the line and out again without coming near the runway.
  check(holdsOf([north, taxi([[300, 0], [70, 100], [300, 200]])]).length === 0,
    'een taxibaan die binnen de lijn komt en weer weggaat zonder de baan te raken: niets');
  // Past the end of the runway the taxiway goes round it, not on to it.
  check(holdsOf([north, taxi([[300, 1700], [0, 1700]])]).length === 0, 'voorbij het einde van de baan: niets');
  check(holdsOf([north, taxi([[400, 200], [0, 200]], { surface: 'grass' })]).length === 0, 'een taxibaan van gras: niets');
  check(holdsOf([runway('18/36', [[0, -1500], [0, 1500]], 45, 'grass'), taxi([[400, 200], [0, 200]])]).length === 0,
    'bij een grasbaan: niets (die heeft geen geel)');
  check(holdsOf([north, taxi([[400, 200], [0, 200]], { kind: 'taxilane' })]).length === 0,
    'een rijstrook over het platform is geen weg op de baan: niets');
  // Two runways crossing: a taxiway along the second one, on to the first,
  // would get its lines on the second's asphalt.
  const crossing = runway('09/27', [[-1500, 0], [1500, 0]]);
  const onOther = holdsOf([north, crossing, taxi([[400, 5], [0, 5]])]);
  check(onOther.every((h) => Math.abs(h.y) > 25), 'niet op de verharding van een andere baan',
    onOther.map((h) => `${h.ref} ${h.x.toFixed(0)},${h.y.toFixed(0)}`).join('; '));
  // One entry mapped twice, five metres apart: one set of lines.
  check(holdsOf([north, taxi([[400, 200], [0, 200]]), taxi([[400, 205], [0, 205]])]).length === 1,
    'een taxibaan die twee keer gemapt is: één set lijnen');
  check(holdsOf([north, taxi([[400, 200], [0, 200]]), taxi([[400, 260], [0, 260]])]).length === 2,
    'twee taxibanen 60 m uit elkaar: twee');
  // Many small fields: the parallel taxiway nearer than the table's distance
  // (Scottsdale 76 m, San Carlos 42 m). The lines go between it and the runway.
  const beside = taxi([[70, -1400], [70, 1400]], { width: 15 });
  const small = holdsOf([north, beside, taxi([[70, 200], [0, 200]]), taxi([[300, 600], [70, 600]])]);
  check(small.length === 1 && Math.abs(small[0].x - 59) < 1e-6 && Math.abs(small[0].y - 200) < 1e-6,
    'een parallelle taxibaan op 70 m: de lijn ligt ertussen (59 m), en niet op de weg van het platform ernaartoe',
    JSON.stringify(small.map((h) => [h.x, h.y])));
  const through = holdsOf([north, beside, taxi([[300, 200], [0, 200]])]);
  check(through.length === 1 && Math.abs(through[0].x - 59) < 1e-6, 'ook als de weg van het platform in één stuk doorloopt',
    JSON.stringify(through.map((h) => [h.x, h.y])));
  const otherSide = holdsOf([north, beside, taxi([[-400, 200], [0, 200]])]);
  check(otherSide.length === 1 && Math.abs(otherSide[0].x + 90) < 1e-6, 'aan de andere kant van de baan blijft het 90 m');

  // The lines themselves.
  const at = { x: 90, y: 200, dx: -1, dy: 0 };
  const rings = holdBars(at, 23);
  const xs = (ring) => ring.map((p) => p[0]);
  const ys = (ring) => ring.map((p) => p[1]);
  const lines = new Map();
  for (const ring of rings) {
    const x = Math.round(((Math.min(...xs(ring)) + Math.max(...xs(ring))) / 2) * 100) / 100;
    if (!lines.has(x)) lines.set(x, []);
    lines.get(x).push(ring);
  }
  const order = [...lines.keys()].sort((a, b) => b - a); // the waiting side first: furthest from the runway
  check(order.length === 4, 'vier lijnen', order.join(', '));
  const step = HOLD_LINE_M + HOLD_GAP_M;
  check(order.every((x, i) => Math.abs(x - (90 + 1.5 * step - i * step)) < 1e-6), 'om de 0,6 m, het midden op de positie');
  const spanOf = (group) => Math.max(...group.flatMap(ys)) - Math.min(...group.flatMap(ys));
  check(lines.get(order[0]).length === 1 && lines.get(order[1]).length === 1
    && Math.abs(spanOf(lines.get(order[0])) - 22) < 1e-6,
    'de twee aan de wachtkant doorgetrokken, van rand tot rand min een halve meter');
  const dashed = lines.get(order[3]);
  check(lines.get(order[2]).length === dashed.length && dashed.length >= 9
    && dashed.every((ring) => Math.abs(spanOf([ring]) - HOLD_DASH_M) < 1e-6)
    && spanOf(dashed) <= 22 + 1e-6,
    'de twee aan de baankant gestreept, binnen de taxibaan', `${dashed.length} streepjes per lijn`);
  check(rings.every((ring) => Math.abs(Math.max(...xs(ring)) - Math.min(...xs(ring)) - HOLD_LINE_M) < 1e-6), 'elke lijn 0,3 m breed');

  // And at the baked fields: a holding position at every runway, never one
  // on a runway's own asphalt.
  const tally = [];
  let none = [];
  let onAsphalt = 0;
  for (const file of readdirSync('public/fly/paving').filter((f) => f.endsWith('.json'))) {
    const data = JSON.parse(readFileSync(`public/fly/paving/${file}`, 'utf8'));
    const surfaces = sortSurfaces(data.surfaces);
    const { to } = frameAt(...surfaces[0].points[0]);
    const { runways } = runwaysOf(surfaces.filter((s) => !unpaved(s)), to, null);
    const holds = holdingPositions(runways, surfaces, to);
    tally.push(`${data.icao} ${holds.length}`);
    none = none.concat([...runways.keys()].filter((ref) => !holds.some((h) => h.ref === ref)).map((ref) => `${data.icao} ${ref}`));
    for (const [ref, { axis, ends }] of runways) {
      const [ux, uy] = axis.unit;
      const half = Math.max(...surfaces.filter((s) => s.kind === 'runway' && !s.area && s.ref === ref).map(widthOf)) / 2;
      for (const h of holds) {
        for (const [x, y] of holdBars(h, h.width).flat()) {
          const rx = x - axis.centre[0];
          const ry = y - axis.centre[1];
          const along = rx * ux + ry * uy;
          if (along > ends.lo && along < ends.hi && Math.abs(-rx * uy + ry * ux) < half) onAsphalt += 1;
        }
      }
    }
  }
  check(none.length === 0, 'op de gebakken velden heeft elke verharde baan een wachtpositie', none.join(', ') || tally.join(', '));
  check(onAsphalt === 0, 'en geen enkele lijn ligt op de baan zelf', `${onAsphalt} hoeken`);
}

console.log(bad === 0 ? '\nAlles klopt.' : `\n${bad} keer niet goed.`);
process.exit(bad === 0 ? 0 : 1);
