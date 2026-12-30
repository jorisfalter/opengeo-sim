// Every airfield in the world you could plausibly land at, from OurAirports.
//
// Public domain (Unlicense), so unlike X-Plane's GPL apt.dat it can simply be
// shipped. 28,338 fields with at least one runway — including the thousands
// whose ends OurAirports never surveyed, laid out from the runway number and
// length — and only fetched when somebody goes looking for somewhere to fly.
import { asset, fetchData } from '../base.js';
import { bearingOfNumber } from './magvar.js';

const METERS_PER_DEGREE = 111320;
const FT = 0.3048;

/**
 * Runway ends measured off the orthophoto, for the fields where no rule can
 * reach them.
 *
 * The four corrections in `runwayLine` below all work by playing the record's
 * own numbers off against each other: a length that contradicts the ends, a
 * pair of ends that are not ends. Rozas, by Lugo, contradicts nothing. Its two
 * ends are internally perfect — 1193 m against a declared 1200, bearing 36 for
 * a runway called 04 — and both of them are in the heath, 550 m
 * west-north-west of the asphalt. The whole line is simply translated.
 *
 * Nothing in the data gives it away, and this was tested rather than assumed:
 *
 * - The airport position is 501 m to one side of the line, which is the
 *   signature of a displaced line. It is also the signature of a terminal
 *   building. At Burgos — single runway, 2100 m, 444 m to one side, the same
 *   numbers to within a tenth — the line is right and the airport point is the
 *   apron. 327 single-runway fields sit in that band and the two cases are
 *   indistinguishable from the record.
 * - A runway is flat, so a line that crosses a slope is not on one. Sampled
 *   at twenty-five stations on the Terrarium DEM, Rozas' wrong line spreads
 *   11.9 m and the real one 9.7 m, while Burgos' correct line spreads 12.2 m.
 *   Rolling Galician heath at 30 m postings is as flat as a runway. The test
 *   does work on the gross cases — El Castaño's line spreads 73.9 m against
 *   its real 16 m — but it cannot see this one.
 *
 * So the photograph settles it. All 137 Spanish fields in the index were put
 * to it: score the line the record gives, search the neighbourhood for the
 * best runway-shaped line — a band of one material flanked on both sides by
 * another, which is colour-free, because Spanish asphalt runs from Rozas'
 * pale grey through El Castaño's blue to Beas de Segura's warm sand — and
 * draw both on the photograph. The search cannot be trusted on its own: it
 * prefers a parallel taxiway to the runway beside it, because a taxiway is
 * unmarked, unworn and therefore more uniform than a runway. At Ciudad Real,
 * Bilbao, Albacete and Alicante that is exactly what it chose. So the search
 * only draws, and every one of the 137 was looked at.
 *
 * Twelve were wrong. They are all small: the big airports have been surveyed
 * by many eyes and every one of them is right, down to Getafe and Zaragoza,
 * where the photograph is blurred for being military and the line still lands
 * on the strip under the blur.
 *
 * Each line below was read off the orthophoto at zoom 18, about 1.3 m to the
 * pixel, from threshold to threshold, and checked by drawing it back over the
 * photograph with the start point marked. Lengths come out within 4% of the
 * declared length at ten of the twelve. Headings mostly agree with the runway
 * number; where they do not — Beas de Segura measures 101 for a runway called
 * 09, Benagéber 102 for one called 12 — the photograph wins, because a
 * painted number is rounded to ten degrees and sometimes to the magnetic
 * north of decades ago.
 *
 * Keyed by the runway's low-end identifier, so a field with two strips only
 * has the measured one replaced.
 */
const MEASURED = {
  // Rozas, by Lugo: 1202 m of pavement against a declared 1200, 45-48 m wide
  // against a declared 45, bearing 35.1, midpoint 2 m from the published
  // airport position.
  LERO: { '04': [43.11158, -7.46785, 43.1204, -7.45936] },
  // El Castaño: the record's line shares the south-east threshold and then
  // runs off into the hills on a bearing 106 degrees out.
  LECT: { '14': [39.0183, -4.39363, 39.0089, -4.38065] },
  LEBE: { '09': [38.27304, -2.96105, 38.27058, -2.9453] },
  LETI: { '05': [40.24441, -4.79332, 40.25094, -4.78563] },
  LEMR: { '10': [43.43082, -5.83332, 43.43048, -5.82028] },
  LEOC: { '11': [39.93803, -3.50751, 39.93658, -3.4935] },
  LERE: { '12': [39.47606, -1.03987, 39.47327, -1.02976] },
  LECD: { '07': [42.38488, 1.85663, 42.3889, 1.86936] },
  LECF: { '13': [41.74647, 1.55392, 41.7428, 1.56184] },
  // Garray parks you on the apron among the parked aeroplanes; the strip is
  // 135 m north of it.
  LEGY: { '09': [41.82124, -2.47831, 41.82119, -2.47449] },
  'ES-0219': { '06': [40.02471, -4.0714, 40.02666, -4.06702] },
  'ES-0088': { '12': [39.73586, -1.14414, 39.73416, -1.13335] },
  // Air Marugán's strip is marked and unmistakable, and it runs 112, not the
  // 170 its number claims; the record's line crosses it at 58 degrees. Its
  // declared 668 m is also half as long again as the 470 m of pavement, so
  // the start lands short of the threshold on the grass, lined up with it.
  'ES-0069': { '17': [40.91079, -4.372, 40.90924, -4.3668] },
  // Portugal, measured on DGT's 25 cm aerial mosaic the same way.
  LPAV: { '17': [40.66326, -8.7436, 40.65339, -8.74036] },
  LPCO: { '16': [40.16292, -8.47358, 40.15553, -8.46865] },
  // Espinho's line lies in the grass east of the strip; the threshold bars
  // and the 35 are on the pavement the measured line runs down.
  LPIN: { '17': [40.97717, -8.64576, 40.97317, -8.64493] },
  // Ponte de Sor is the one field measured on the 2023 satellite layer
  // instead: in the 2018 aerial photography the runway is still a building
  // site, and a strip of bare earth has no centreline to measure to.
  LPSO: { '03': [39.20592, -8.0612, 39.22021, -8.0526] },
  LPVL: { '16': [41.28599, -8.5217, 41.2716, -8.51236] },
  LPVR: { '02': [41.27031, -7.72277, 41.27721, -7.71968] },
  LP77: { '15': [39.40494, -8.29323, 39.39747, -8.28453] },
  // France, off IGN's BD ORTHO. Carpentras' line is 254 m southwest of its
  // asphalt, in the vineyards, and 295 m of it lies on anything paved at all
  // against the 1051 m the runway actually runs. The ends here are the
  // centreline fitted through the two painted edge stripes at 58 stations —
  // median width 18.7 m against a declared 20 — so the line sits within two
  // metres of the middle over the whole kilometre.
  LFNH: { '13': [44.03096, 5.07944, 44.02464, 5.08921] },
  // Ajaccio's line is a good line in the wrong lane: fitted to the edge
  // stripes it sits 47 m to one side, which on a 45 m runway is the shoulder.
  // Measured over 54 of 61 stations, median width 43.8 m against a declared
  // 45, both ends on the threshold bars beside the painted 02 and 20.
  LFKJ: { '02': [41.91219, 8.79515, 41.9294, 8.80586] },
  // Corte, in the mountains of Corsica, and the same case as Carpentras: a
  // line whose own numbers agree perfectly — 938 m against a declared 940,
  // bearing 126 for a runway called 12 — lying 345 m northeast of the
  // asphalt, in the maquis on the valley side. Starting there put the
  // windscreen inside a hill. Scored 0.22 against the found line's 0.95.
  // These two are the threshold bars, found as the bright spikes in the
  // brightness along the strip: 720 m apart on bearing 126.4, with the
  // pavement running on past both for the turn pads.
  LFKT: { '12': [42.2934, 9.18692, 42.28956, 9.19396] },
  // Ten more off the same photograph, after a sweep of every French field
  // with a runway. Each of these was found by the strip search, measured
  // along its own pavement with the walk that stops where the surface stops,
  // and then looked at threshold by threshold at 20 cm a pixel: the start
  // ring has to sit on the piano keys, not beside them. Fields where the
  // search had locked onto a road, a taxiway or the parallel grass runway
  // were thrown out again rather than written down half right.
  LFCC: { '13': [44.35616, 1.46848, 44.34786, 1.48333] },
  LFCW: { '10': [44.40011, 0.75315, 44.39801, 0.76589] },
  LFDA: { '12': [43.70918, -0.25075, 43.70544, -0.23945] },
  LFGK: { '08': [47.99395, 3.38745, 47.99574, 3.40134] },
  // Pontivy. OurAirports called this one 10 until November 2026 and now
  // calls it 09; the asphalt did not move, the magnetic variation did.
  LFED: { '09': [48.05699, -2.92646, 48.05628, -2.91144] },
  LFAV: { '11': [50.32924, 3.4473, 50.32374, 3.46974] },
  LFCS: { '03': [44.69572, -0.60035, 44.70181, -0.59499] },
  LFYG: { '08L': [50.1402, 3.25688, 50.14257, 3.26895] },
  LFEQ: { '11': [47.48211, -3.10524, 47.47975, -3.09555] },
  // Besançon La Vèze, the one the edge test called loudest: 2% of the
  // published line finds stripes against 49% of this one. The start ring
  // lands on the displaced threshold bar of 05, with the stopway arrows
  // running on behind it.
  LFQM: { '05': [47.20465, 6.07916, 47.21205, 6.09414] },
  // Vichy-Charmeil, found by the same reading of the centreline as
  // Saint-Inglevert below, and the only other French field that failed it: the
  // line runs 9.9 m right of the middle of a forty-five-metre runway, which
  // puts the start ring on the right-hand third of the piano keys at both
  // ends. The stripes say it twice over — two edges exactly 45.1 m apart,
  // which is the published width to a tenth, with the dashed centreline
  // halfway between them.
  LFLV: { '01': [46.15993, 3.4016, 46.1795, 3.40562] },
  // Saint-Inglevert, and a different kind of error from all of the above: the
  // line is the right length, on the right bearing, and on the pavement — just
  // not in the middle of it. It runs along the north-west edge of a strip
  // forty metres wide, which is where Joris found himself parked. Read off the
  // centreline dashes, which are the one thing on a runway that is in the
  // middle of it by definition: the published line sits 16.3 m to their left
  // over all 603 m, and the start ring now lands between the piano keys of 03
  // instead of beside them.
  LFIS: { '03': [50.88019, 1.73381, 50.88488, 1.7381] },
  // Arcachon-La Teste has two runways in the record, 1346 m of asphalt and
  // 1284 m of grass, and neither published line is on the asphalt: 07L runs
  // 267 m off it and out past the threshold into the houses by the roundabout.
  // The pavement is one strip, found by the search and then fitted station by
  // station across its own width — 18.9 m wide against a declared 23, with the
  // declared length centred on it and the turn pads running on past both ends.
  // The grass runway is left exactly as the record has it; a secondary runway
  // is drawn where the data says or it is not drawn.
  LFCH: { '07L': [44.59435, -1.12062, 44.59798, -1.10442] },
  // Figeac has 701 m of asphalt where the record declares 900. Centring the
  // declared length on the pavement put the start 136 m short of the
  // threshold, in the scrub, so the line is anchored on the 11 threshold
  // instead and the surplus falls off the far end.
  LFCF: { '11': [44.67368, 1.78259, 44.671, 1.79331] },
};

/**
 * The measurement for one runway end, found by its number.
 *
 * Not simply `MEASURED[ident][leId]`, because a runway's number is a magnetic
 * heading rounded to ten degrees and magnetic north moves: OurAirports
 * renamed Pontivy's runway 10 into 09 between two builds of the index, and a
 * key that no longer matches is a measurement that silently stops being
 * applied. One step of drift is still the same strip, as long as the suffix
 * agrees — 08L and 09L are one runway renumbered, 08L and 08R are two
 * runways — and as long as only one candidate matches.
 */
function measuredFor(ident, leId) {
  const ends = MEASURED[ident];
  if (!ends) return null;
  if (ends[leId]) return ends[leId];
  const read = (id) => /^\s*(\d{1,2})\s*([LRC]?)/.exec(id ?? '');
  const want = read(leId);
  if (!want) return null;
  const near = Object.keys(ends).filter((key) => {
    const have = read(key);
    if (!have || have[2] !== want[2]) return false;
    const step = Math.abs((((Number(have[1]) - Number(want[1])) % 36) + 36) % 36);
    return Math.min(step, 36 - step) <= 1;
  });
  return near.length === 1 ? ends[near[0]] : null;
}

/**
 * Where OpenStreetMap's asphalt is, for an index runway whose line is not on
 * it: public/airports/runwayfixes.json, baked for the whole index by
 * `scripts/build-runway-fixes.mjs`.
 *
 * The hand measurements above were the photograph read field by field; this
 * is the same correction for every field OSM has traced, so that the map, the
 * drawn runway of a field you fly past and the approach to it are on the
 * asphalt without anybody having to land there first. LICP is the one that
 * was seen: the whole line 550 m down its own axis.
 *
 * A row is `[fingerprint, dN, dE, dN, dE]`: how many metres north and east
 * each end moves, and a fingerprint of the ends it was measured against. It
 * only applies while the index still carries those ends, so when OurAirports
 * corrects a record the row stops applying instead of moving it a second time.
 */
export const endsPrint = (...ends) =>
  // Each coordinate to a tenth of a millidegree, mixed in turn rather than
  // added up: a sum stays the same when a record is corrected by turning it,
  // one end one way and the other end the other. Found by review.
  ends.reduce((hash, value) => (Math.imul(hash, 0x01000193) ^ Math.round(value * 1e4)) | 0, 0x811c9dc5 | 0);

function osmEndsFor(fixes, ident, leId, leLat, leLon, heLat, heLon) {
  const row = fixes?.[ident]?.[leId ?? ''];
  if (!row || row[0] !== endsPrint(leLat, leLon, heLat, heLon)) return null;
  const scale = METERS_PER_DEGREE * Math.cos((leLat * Math.PI) / 180);
  return [
    leLat + row[1] / METERS_PER_DEGREE, leLon + row[2] / scale,
    heLat + row[3] / METERS_PER_DEGREE, heLon + row[4] / scale,
  ];
}

/**
 * A field's runways without its water lanes.
 *
 * OurAirports lists the stretch of river or lake a floatplane uses as a
 * runway of the airfield beside it, and a water lane is long: at 43 fields
 * it is the longest "runway" there is, so it came first, and first is where
 * the start is put. Spokane's Felts Field began on "3W", Wausau Downtown on
 * "12W", St. Augustine on "17W" — 3,658 m of it, beside 2,439 m of asphalt —
 * and the tower offered a glide path to the same lanes and sent the other
 * traffic down them. 65 fields and 79 lanes in the index of 2026-12-27,
 * every one of them with a runway on land as well.
 * Nothing in the fleet floats, so to every reader of the index a water lane
 * is not a runway. A field of nothing but water keeps what it has: there are
 * none today, and an airfield that vanished from the search would be the
 * worse surprise.
 */
const onLand = (runways) => {
  const dry = runways.filter((runway) => runway[6] !== 'water');
  return dry.length ? dry : runways;
};

/**
 * A runway that is not at its airfield.
 *
 * Every other check on a runway's ends plays them off against its published
 * length (`runwayLine`, rule 0). A row whose two ends are a runway of the
 * right length, in the wrong place, passes all of them, and the aeroplane
 * was started there: Gudai Darri, a mine in the Pilbara, on the sea south of
 * Taiwan, 5,010 km away, because its runway's latitude has lost its minus
 * sign; Four Seasons, New York, 82 km east, a degree out in longitude; Hidden
 * River, Virginia, 34 km north; Laboulaye, Argentina, 1,348 km north on the
 * runway of another field. The menu, the map and the name all said the
 * airfield; only the aeroplane was elsewhere.
 *
 * Below `FAR_M` the farthest a runway's middle lies from its field's point
 * is 8.2 km (a ranch strip in Louisiana) and then 6.6 km; Schiphol's
 * Polderbaan is 5.5. Past it, in the index of 2026-12-27, there are only
 * these four and Halley, every one of them wrong, and the field point is
 * what the visitor chose. (And Amravati, whose one bad end already had rule
 * 0 lay it out.) The two typing mistakes that explain whole rows — a lost
 * sign, a wrong whole degree — are undone where that puts the middle within
 * `MENDED_M` of the field point:
 * then two independent numbers agree, and the surveyed heading and length are
 * worth keeping. Anything else is given no ends at all, so that `runwayLine`
 * lays the runway out around the field point on its number, as it does for
 * every runway OurAirports never surveyed, and the approach and the map leave
 * it alone. `npm run test:approach` ("Ver van het veld") holds the index to
 * it.
 */
const FAR_M = 10000;
const MENDED_M = 1500;

const fieldDistance = (lat, lon, [a, b, c, d]) =>
  Math.hypot(((a + c) / 2 - lat) * METERS_PER_DEGREE,
    ((b + d) / 2 - lon) * METERS_PER_DEGREE * Math.cos((lat * Math.PI) / 180));

/** The ends if they are at the field, or nothing. */
const nearField = (lat, lon, ends) => (fieldDistance(lat, lon, ends) <= FAR_M ? ends : null);

function placed(lat, lon, ends) {
  // Missing ends are rule 0's business already.
  if (!ends.every(Number.isFinite) || nearField(lat, lon, ends)) return ends;
  const [a, b, c, d] = ends;
  const midLat = (a + c) / 2;
  const midLon = (b + d) / 2;
  const dLat = Math.round(lat - midLat);
  const dLon = Math.round(lon - midLon);
  const tries = [
    [-a, b, -c, d],
    [a, -b, c, -d],
    [a + dLat, b, c + dLat, d],
    [a, b + dLon, c, d + dLon],
  ];
  const mended = tries
    .map((t) => [fieldDistance(lat, lon, t), t])
    .filter(([m]) => m <= MENDED_M)
    .sort((x, y) => x[0] - y[0])[0];
  return mended ? mended[1] : [lat, lon, lat, lon];
}

/**
 * One row of public/airports/index.json, as every reader of the index sees
 * it. `fixes` is the `fields` table of runwayfixes.json, or nothing.
 */
export function fromIndexRow([ident, name, lat, lon, elevationFt, country, runways], fixes = null) {
  return {
    ident,
    name,
    lat,
    lon,
    elevationFt,
    country,
    runways: onLand(runways).map(
      ([
        leLat, leLon, heLat, heLon, lengthFt, widthFt, surface, leId, heId,
        leDisp, heDisp, leElev, heElev, lighted,
      ]) => {
        // The index is a faithful copy of OurAirports; the handful of
        // rows measured off an orthophoto by hand, and the rows OSM's
        // asphalt puts somewhere else, are corrected here, on the way in,
        // so that every reader of it sees the same runway. The hand wins.
        const measured = measuredFor(ident, leId);
        // OSM's ends are only taken at the field: at Laboulaye they were
        // matched to the record's ends, which are another field's.
        const osm = measured ? null : osmEndsFor(fixes, ident, leId, leLat, leLon, heLat, heLon);
        const fromOsm = osm && nearField(lat, lon, osm);
        const [a, b, c, d] = measured ?? fromOsm ?? placed(lat, lon, [leLat, leLon, heLat, heLon]);
        return {
          leLat: a, leLon: b, heLat: c, heLon: d,
          // OSM's ends are traced over the photograph and are trusted
          // like a measurement: no slide towards the airport point.
          measured: Boolean(measured ?? fromOsm),
          fromOsm: Boolean(fromOsm),
          lengthFt, widthFt, surface, leId, heId,
          leDisplacedFt: leDisp ?? 0,
          heDisplacedFt: heDisp ?? 0,
          // Null rather than the field elevation when OurAirports does
          // not have them, so that a reader can tell "the threshold is
          // at 1961 ft" from "nobody surveyed this threshold" instead of
          // being handed a plausible number for both.
          leElevationFt: Number.isFinite(leElev) ? leElev : null,
          heElevationFt: Number.isFinite(heElev) ? heElev : null,
          lighted: lighted === 1,
        };
      },
    ),
  };
}

/**
 * The index as it travels: public/airports/index.pack.json, written from
 * index.json by `scripts/pack-airports.mjs` before every build.
 *
 * index.json is 4.3 MB, 1.5 MB compressed, and it was the second largest
 * thing a first visit downloads after the engine itself — asked for as soon
 * as the start menu rolls its dice, so in the same seconds as the engine. It
 * was also one `JSON.parse` and one loop over 29,460 fields: a third of a
 * second in which the page did nothing else, on a server's processor, and a
 * tablet's is slower than that.
 *
 * The packed file says the same thing in two thirds of the bytes (0.98 MB
 * compressed), by writing it the way a compressor likes:
 *
 * - a column per line instead of a row per field, so idents sit beside
 *   idents and lengths beside lengths;
 * - coordinates as whole hundred-thousandths of a degree, and a runway's
 *   ends as their distance from the airfield rather than as two more
 *   positions on earth (`-283` instead of `52.30577`);
 * - the high end's number left out where it is the low end's turned round,
 *   which is 99 runways in 100;
 * - threshold elevations as their difference from the field's.
 *
 * Nothing is rounded: the packer unpacks its own output and refuses to write
 * a file that does not give back index.json value for value.
 *
 * And because each line is its own small piece of JSON, reading it can stop
 * between lines and between fields. `packRows` hands out a `null` wherever
 * that is a good idea and a row — in exactly the shape index.json has —
 * everywhere else; whoever is iterating decides whether to take the pause.
 */
const PACK_HEAD = '{"pack":1\n';
const E5 = 1e5;
// An end the index does not have stays missing.
const end = (field, offset) => (offset === null ? null : (field + offset) / E5);

/** "18R" gives "36L": the other end of the same strip, if it is named by the book. */
export function otherEnd(id) {
  const m = /^(\d{1,2})([LRC]?)$/.exec(id);
  if (!m) return null;
  const number = ((Number(m[1]) + 17) % 36) + 1;
  return String(number).padStart(2, '0') + { L: 'R', R: 'L', C: 'C', '': '' }[m[2]];
}

export const isPack = (text) => typeof text === 'string' && text.startsWith(PACK_HEAD);

export function* packRows(text) {
  if (!isPack(text)) throw new SyntaxError('not a packed airfield index');
  const pack = {};
  for (const line of text.split('\n')) {
    // `{"pack":1`, then `,"key":value` per column, then `}` on its own.
    const body = line.replace(/^[{,]/, '');
    if (!body || body === '}') continue;
    Object.assign(pack, JSON.parse(`{${body}}`));
    yield null;
  }
  const idents = pack.i.split('|');
  const names = pack.n.split('|');
  const countries = pack.c.split('|');
  const leIds = pack.d.split('|');
  yield null;
  // The high ends that are not the low end turned round: [runway, id, ...].
  const heIds = new Map();
  for (let i = 0; i < pack.h.length; i += 2) heIds.set(pack.h[i], pack.h[i + 1]);
  const { a, o, e, k, p, q, r, s, l, w, f, x, surfaces } = pack;
  if ([names, countries, a, o, e, k].some((column) => column.length !== idents.length)
    || [p, q, r, s, l, w, f, x].some((column) => column.length !== leIds.length)) {
    throw new SyntaxError('packed airfield index: columns of unequal length');
  }
  let j = 0;
  for (let i = 0; i < idents.length; i += 1) {
    const runways = [];
    for (let n = 0; n < k[i]; n += 1, j += 1) {
      const extras = x[j].slice();
      if (extras.length > 2 && extras[2] !== null) extras[2] += e[i];
      if (extras.length > 3 && extras[3] !== null) extras[3] += e[i];
      runways.push([
        end(a[i], p[j]), end(o[i], q[j]), end(a[i], r[j]), end(o[i], s[j]),
        l[j], w[j], surfaces[f[j]], leIds[j], heIds.has(j) ? heIds.get(j) : otherEnd(leIds[j]),
        ...extras,
      ]);
    }
    yield [idents[i], names[i], a[i] / E5, o[i] / E5, e[i], countries[i], runways];
  }
}

// How long the index may hold the page before it lets a frame through. The
// whole of it is some 0.3 s of work; in pieces this size nobody sees it.
const SLICE_MS = 6;

/**
 * Gives the page a turn: a frame can be drawn and a touch answered before
 * the next piece of work. A message rather than a timer, because a timer in
 * a tab that is not in front fires once a second and the index would then
 * take a minute to arrive there.
 */
const breathe = () => new Promise((resolve) => {
  if (typeof MessageChannel === 'undefined') {
    setTimeout(resolve, 0);
    return;
  }
  const channel = new MessageChannel();
  channel.port1.onmessage = () => {
    channel.port1.close();
    resolve();
  };
  channel.port2.postMessage(0);
});

/** Rows into fields, a few milliseconds at a time. `rows` may hold nulls: see `packRows`. */
async function inSlices(rows, fixes, pause, now) {
  const out = [];
  let since = now();
  for (const row of rows) {
    if (row) out.push(fromIndexRow(row, fixes));
    if (now() - since >= SLICE_MS) {
      await pause();
      since = now();
    }
  }
  return out;
}

let loading = null;
let index = null;

export function loadAirports({
  at = asset, fetchImpl, wait, pause = breathe, now = () => performance.now(),
} = {}) {
  if (index) return Promise.resolve(index);
  if (loading) return loading;
  // The corrections are asked for alongside the index and are not needed for
  // it: a copy of the site without the file, or a request that fails, gets
  // the index exactly as OurAirports has it, which is what it always got.
  const fixing = fetchData(at('airports/runwayfixes.json'), { fetchImpl, wait })
    .then((data) => data?.fields ?? null)
    .catch(() => null);
  // The packed index first. A copy of the site that does not have it — a
  // project that borrows this module with only index.json beside it, a
  // checkout nobody ran the packer in — is told so by a 404 or handed its
  // front page instead, and reads index.json as it always did. A server that
  // cannot be reached is a different matter and is not asked a second time
  // for a larger file: that failure is the caller's, as before.
  const packed = fetchData(at('airports/index.pack.json'), { fetchImpl, wait, as: 'text' }).then(
    (text) => (isPack(text) ? text : null),
    (error) => {
      if (/^HTTP 4(?!08|29)\d\d$/.test(error?.message ?? '')) return null;
      throw error;
    },
  );
  const whole = () => fetchData(at('airports/index.json'), { fetchImpl, wait }).then((data) => data.airports);
  const mine = Promise.all([packed, fixing]).then(async ([text, fixes]) => {
    let fields = null;
    if (text) {
      // A packed file that arrived and cannot be read (cut short by a proxy
      // that still said 200, written by a newer packer) is not the end of
      // the flight while the plain one is there.
      fields = await inSlices(packRows(text), fixes, pause, now).catch((error) => {
        console.warn('airports: packed index unreadable, reading index.json', error);
        return null;
      });
    }
    fields ??= await inSlices(await whole(), fixes, pause, now);
    index = fields;
    return index;
  });
  loading = mine;
  // A failure is not kept. This promise used to be, for the life of the page:
  // one dropped request and every later search, jump and map redraw was
  // handed the same rejection, so there was no airfield anywhere on earth
  // until a reload. Whoever asks next now asks the server again.
  mine.catch(() => {
    if (loading === mine) loading = null;
  });
  return loading;
}

export const airportsReady = () => index !== null;

// What people call a field beside what it calls itself: the three letters on
// a boarding pass, the town it serves, the name it had before it was renamed
// after somebody. The index has none of them — the airport of New York is
// "John F. Kennedy International Airport" there, with no "New York" and no
// "JFK" in it — so they come from a file of their own
// (scripts/build-airport-names.mjs), and only when somebody starts typing:
// it is 200 kB that a visitor who rolls the dice never needs.
//
// Like the runway corrections it is optional. Without it, or before it has
// arrived, the search finds what it always found.
let naming = null;
let byIata = new Map();

const setNames = (rows) => {
  const byIdent = new Map(rows.map((row) => [row[0], row]));
  byIata = new Map();
  for (const airport of index) {
    const row = byIdent.get(airport.ident);
    if (!row) continue;
    const [, iata, city, other] = row;
    if (iata) {
      airport.iata = iata;
      // Two fields can claim one code in OurAirports; the index is sorted by
      // ident and the first one keeps it, so the answer does not depend on
      // the order anything arrived in.
      if (!byIata.has(iata.toLowerCase())) byIata.set(iata.toLowerCase(), airport);
    }
    if (city) airport.city = city;
    if (other) airport.other = other;
  }
  texts = null;
};

/**
 * The index with the names on it. Resolves with the same list `loadAirports`
 * does, and rejects only when the index itself cannot be had.
 */
export function loadAirportNames() {
  naming =
    naming ??
    loadAirports().then((list) =>
      fetch(asset('airports/names.json'))
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (Array.isArray(data?.names)) setNames(data.names);
          return list;
        })
        .catch(() => {
          // A connection that dropped is asked again at the next keystroke.
          // A copy of the site without the file answered, with a 404, and
          // is not asked twice.
          naming = null;
          return list;
        }),
    );
  // Nor is a failed index remembered.
  naming.catch(() => {
    naming = null;
  });
  return naming;
}

/**
 * For tests and tools that have the two files in hand and no page to fetch
 * them into: the rows of index.json, and optionally those of names.json.
 */
export function useAirports(rows, names = null, fixes = null) {
  index = rows.map((row) => fromIndexRow(row, fixes));
  byIata = new Map();
  if (names) setNames(names);
  return index;
}

// Accents do not count: "liege" finds Liège, "zurich" Zürich, "malaga"
// Málaga. Nobody types the accent into a search box, and the index spells
// the names the way the country does. Neither does punctuation: "o'hare",
// "ohare"-with-a-space and "paris orly" all mean what the index writes as
// "O'Hare" and "Paris-Orly", so everything that is not a letter or a digit
// is one space.
const fold = (text) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

// Everything a field can be found by, folded once: " name | city | other",
// in a list beside the index rather than in a map keyed by the field — a
// keystroke reads all 29,460 of them, and 29,460 map lookups were most of
// what a keystroke cost. The space at either end makes "is this a whole
// word" and "does a word start with this" plain substring tests, for
// " query " and " query".
let texts = null;
let textsOf = null;
const searchTexts = () => {
  if (textsOf !== index || !texts) {
    texts = index.map((airport) => {
      let text = ` ${fold(airport.name)}`;
      if (airport.city) text += ` | ${fold(airport.city)}`;
      if (airport.other) text += ` | ${fold(airport.other)}`;
      return `${text} `;
    });
    textsOf = index;
  }
  return texts;
};

/** The town to print beside a hit: "Paris", not "Paris (Roissy-en-France…)". */
export const cityOf = (airport) => (airport.city ?? '').replace(/\s*\(.*$/, '');

/**
 * Why this field answered the query, when its ident and name do not show it:
 * the other name that matched ("Idlewild", "Lukla"), or nothing.
 */
export function matchedAlias(airport, query) {
  const q = withoutFiller(fold(query));
  if (!q || !airport.other) return '';
  if (fold(airport.name).includes(q) || fold(airport.city ?? '').includes(q)) return '';
  return airport.other.split(', ').find((word) => fold(word).includes(q)) ?? '';
}

/**
 * Ident first, then the three-letter code, then name, town and other names;
 * short queries only match the codes.
 */
export function searchAirports(query, limit = 12) {
  if (!index) return [];
  // An ident is compared as it was typed, hyphen and all: "FR-0123" is an
  // ident, and folded it would be two words. Every ident in the index is
  // upper case, so the query is raised once rather than 29,460 idents
  // lowered.
  //
  // "schiphol airport" and "jfk airport" are searched as "schiphol" and
  // "jfk": see `withoutFiller`.
  const typed = fold(query);
  const q = withoutFiller(typed);
  const code = (q === typed ? query : query.split(/\s+/).filter((word) => !FILLER.has(fold(word))).join(' '))
    .trim()
    .toUpperCase();
  if (!code) return [];
  const exact = [];
  const byIdent = [];
  for (const airport of index) {
    const { ident } = airport;
    if (ident === code) exact.push(airport);
    else if (ident.startsWith(code)) byIdent.push(airport);
    if (exact.length + byIdent.length >= limit) break;
  }
  // Idents alone filled the answer, which is every lookup of a field by its
  // ident — dozens of them while the page loads — and those never read a
  // name, or wait for 29,460 of them to be folded.
  //
  // The three letters on the boarding pass go above idents that merely begin
  // with them, and below the field whose ident they exactly are: everything
  // that looks a field up by its ident asks for the first hit.
  const coded = byIata.get(q);
  const head = new Set([...exact, ...(coded ? [coded] : []), ...byIdent]);
  if (head.size >= limit) return [...head].slice(0, limit);
  const byName = [];
  const named = q.length >= 3 ? searchTexts() : [];
  for (let i = 0; i < named.length; i += 1) {
    if (named[i].includes(q) && !head.has(index[i])) byName.push(i);
  }
  // By name, the whole word that was typed before a word that starts with it
  // and that before a word that merely contains it — "rome" is Rome before
  // it is Monsignor Romero or Jerome — and within each the longest runway
  // first: "liege" means Liège Airport before a gravel strip in Canada that
  // happens to share the word.
  const longest = (airport) => Math.max(0, ...airport.runways.map((r) => r.lengthFt ?? 0));
  const loose = (text) => (text.includes(` ${q} `) ? 0 : text.includes(` ${q}`) ? 1 : 2);
  const ranked = byName
    .map((i) => ({ airport: index[i], loose: loose(named[i]), length: longest(index[i]) }))
    .sort((a, b) => a.loose - b.loose || b.length - a.length)
    .map((hit) => hit.airport);
  const found = [...head, ...ranked];
  // Four rows show without scrolling. With those filled by fields that have
  // the query in one piece, the words apart would add a row nobody asked for
  // at the price of reading every name again.
  if (found.length >= Math.min(limit, 4)) return found.slice(0, limit);
  return [...found, ...searchByWords(q, new Set(found), limit - found.length)];
}

// Words that say "an airport" and nothing about which one. People type them
// all the same — "schiphol airport", "jfk airport", "flughafen zürich" — and
// until this they had to be in the field's name, next to the other words: its
// code plus "airport" found 0 of 308 large airports. A field that is called
// an airfield, an air base or an altiport is still what was asked for.
const FILLER = new Set(
  'airport airfield aerodrome aeroport aeropuerto aeroporto flughafen flugplatz luchthaven vliegveld'.split(' '),
);
const GRAMMAR = new Set('de of di da do du la le el am'.split(' '));

/**
 * What is left of a folded query once the words for "airport" are out of it;
 * the query itself when that is all it says, or when it has none.
 */
export function withoutFiller(q) {
  if (!q.includes(' ')) return q;
  const words = q.split(' ');
  const kept = words.filter((word) => !FILLER.has(word));
  return kept.length && kept.length < words.length ? kept.join(' ') : q;
}

/**
 * The fields that carry every word of the query, wherever each word stands.
 *
 * The whole query had to be in the name, the town or the other names in one
 * piece, so "amsterdam schiphol" found nothing (it is "Amsterdam Airport
 * Schiphol") and neither did "paris cdg" (the code is in no name). Measured
 * over every third large airport: its town plus its code 13 of 308, its town
 * plus the word of its name 9 of 270.
 *
 * A word counts when a word of the field begins with it, or when it is the
 * field's ident or three-letter code; "de" and "of" (`GRAMMAR`) need not be there. Only
 * for a query of several words — one word is what `searchAirports` already
 * did — and behind everything that had the query in one piece: nothing that
 * was found before moves.
 */
function searchByWords(q, skip, limit) {
  if (!q.includes(' ')) return [];
  // The longest word first: it is the one fewest fields have.
  const words = q.split(' ').sort((a, b) => b.length - a.length);
  const starts = words.map((word) => ` ${word}`);
  const wholes = words.map((word) => ` ${word} `);
  const codes = words.map((word) => word.toUpperCase());
  const initials = words.map((word) => (word.length === 2 ? ` ${word[0]} ${word[1]} ` : ` ${word}`));
  const texts = searchTexts();
  const hits = [];
  for (let i = 0; i < texts.length; i += 1) {
    const text = texts[i];
    const airport = index[i];
    let coded = 0;
    let all = true;
    for (let w = 0; w < words.length; w += 1) {
      if (text.includes(starts[w])) continue;
      if (airport.ident === codes[w] || airport.iata === codes[w]) coded += 1;
      // "aéroport de chambéry", "aeroporto di linate": grammar beside a longer
      // word may be missing. Not any two letters: "paris tx" and "portland or"
      // say which one, and got Charles de Gaulle and Maine. And "or tambo" is
      // written "O.R. Tambo".
      else if (!(GRAMMAR.has(words[w]) && words[0].length > 2) && !text.includes(initials[w])) {
        all = false;
        break;
      }
    }
    if (!all || skip.has(airport)) continue;
    let whole = 0;
    for (const word of wholes) if (text.includes(word)) whole += 1;
    hits.push({ airport, coded, whole });
  }
  // A code that was typed first, then the most whole words, then — as by
  // name — the longest runway.
  const longest = (airport) => Math.max(0, ...airport.runways.map((r) => r.lengthFt ?? 0));
  return hits
    .sort((a, b) => b.coded - a.coded || b.whole - a.whole || longest(b.airport) - longest(a.airport))
    .slice(0, limit)
    .map((hit) => hit.airport);
}

/**
 * What every airfield can be found by, one folded text each: for whoever
 * wants to know which words exist at all (`respell` in towns.js).
 */
export const airportTexts = () => (index ? searchTexts() : []);

// The last answer per question, reused while the aeroplane has moved less
// than thirty metres. Several parts of the frame loop each ask "which field
// am I at" every frame, and each question walks every airfield on earth.
const nearestMemo = new Map();

export function nearestAirports(lat, lon, count = 8, withinKm = 60) {
  if (!index) return [];
  const key = `${count}/${withinKm}`;
  const memo = nearestMemo.get(key);
  if (memo && memo.index === index && Math.abs(memo.lat - lat) * METERS_PER_DEGREE < 30
    && Math.abs(memo.lon - lon) * METERS_PER_DEGREE * Math.cos((lat * Math.PI) / 180) < 30) {
    return memo.result.slice();
  }
  const result = nearestUncached(lat, lon, count, withinKm);
  nearestMemo.set(key, { lat, lon, index, result });
  return result.slice();
}

function nearestUncached(lat, lon, count, withinKm) {
  const scale = Math.cos((lat * Math.PI) / 180);
  const limit = (withinKm * 1000) ** 2;
  const out = [];
  for (const airport of index) {
    const dLat = (airport.lat - lat) * METERS_PER_DEGREE;
    const dLon = (airport.lon - lon) * METERS_PER_DEGREE * scale;
    const d2 = dLat * dLat + dLon * dLon;
    if (d2 < limit) out.push({ airport, d2 });
  }
  out.sort((a, b) => a.d2 - b.d2);
  return out.slice(0, count).map((entry) => entry.airport);
}

/**
 * The longest runway, straightened out: where its middle is, which way it
 * points, and how long it is. Everything that needs to know where a field
 * lies — the map tick and the place you start from — takes it from here, so
 * that the two can never disagree.
 *
 * OurAirports is a crowd-sourced index, and its two end coordinates are the
 * weakest thing in it. Three corrections, in order of how sure they are:
 *
 * 1. **The length is the declared one.** `length_ft` is the published runway
 *    length; the distance between the two end coordinates is whatever the
 *    person who plotted them managed. They disagree by more than forty metres
 *    on one surveyed single-runway field in six. The published number wins,
 *    and the line is trimmed to it about its own middle.
 *
 * 2. **A line that cannot measure itself cannot place itself either.** When
 *    those two lengths disagree by more than forty metres the end coordinates
 *    are demonstrably wrong, and the only other evidence about where the
 *    field is sits in the airport record. If that point is between ten and a
 *    hundred and fifty metres to one side of the line, the line is slid
 *    sideways onto it. Outside that band it is left alone: at ten metres
 *    there is nothing to win, and past a hundred and fifty the airport point
 *    is the terminal building and not the runway at all.
 *
 *    This is Aix-les-Milles, where the pilot who reported standing in the
 *    grass was standing in the grass. Measured against the IGN orthophoto,
 *    OurAirports' line for LFMA runs fifty-seven metres east of the pavement
 *    and ninety-seven metres long; the airport point is sixty metres west of
 *    that line, which is to say on the centreline, within the accuracy of
 *    the measurement. Two independent errors do not agree like that.
 *
 * 3. **The displaced threshold is published data we were throwing away.**
 *    Nearly one runway in eleven has one, and at LFMA it is fifty metres.
 */
export function runwayLine(airport) {
  const runway = airport.runways[0];
  if (!runway) return null;
  const scale = Math.cos((airport.lat * Math.PI) / 180);
  const north = (runway.heLat - runway.leLat) * METERS_PER_DEGREE;
  const east = (runway.heLon - runway.leLon) * METERS_PER_DEGREE * scale;
  const span = Math.hypot(north, east);
  const length = runway.lengthFt * FT;
  const off = Math.abs(span - length);

  // 0. A hundred and fifty rows in the index have two ends that are not two
  //    ends of anything: the same point twice, or two points eight thousand
  //    kilometres apart. Those are not a runway that needs correcting, they
  //    are a runway that has to be put back by hand — around the airport
  //    position, on the heading its number gives, which is what the build
  //    step already does for the thousands of fields whose ends were never
  //    surveyed at all. The number is a magnetic heading, so the compass's
  //    error at the field goes into it here as it does there (magvar.js).
  if (!runway.measured && (!(span > 1) || off > Math.max(150, length * 0.35))) {
    const bearing = bearingOfNumber(runway.leId, airport.lat, airport.lon, airport.country);
    if (bearing === null) return null;
    const radians = (bearing * Math.PI) / 180;
    return {
      icao: airport.ident,
      name: airport.name,
      lat: airport.lat,
      lon: airport.lon,
      heading: ((bearing % 360) + 360) % 360,
      length,
      alongN: Math.cos(radians),
      alongE: Math.sin(radians),
      runway,
      suspect: true,
      moved: 0,
      laidOut: true,
    };
  }

  // Along the runway, and across it.
  const alongN = north / span;
  const alongE = east / span;
  const acrossN = -alongE;
  const acrossE = alongN;

  let lat = (runway.leLat + runway.heLat) / 2;
  let lon = (runway.leLon + runway.heLon) / 2;
  // A measured line is not corrected towards anything. The two rules below
  // exist to rescue a line whose own numbers betray it; these ends were read
  // off the photograph, and at Garray and Air Marugán the airport position
  // they would slide towards is the apron.
  const suspect = !runway.measured && off > 40;
  let moved = 0;
  // Only a line that is too LONG is slid. A line shorter than the declared
  // length is the signature of a runway that was extended after its ends
  // were plotted, and those ends are usually right: at Liège 22L the index
  // is 400 m short and lies on OpenStreetMap's centreline to within a few
  // metres, and sliding it onto the airport point — the terminal, 114 m to
  // the side — started people on the grass beside the runway. Of the 352
  // slides in the index, 214 were of this kind.
  if (suspect && span > length) {
    const offset =
      (airport.lon - lon) * METERS_PER_DEGREE * scale * acrossE +
      (airport.lat - lat) * METERS_PER_DEGREE * acrossN;
    if (Math.abs(offset) > 10 && Math.abs(offset) < 150) {
      lat += (offset * acrossN) / METERS_PER_DEGREE;
      lon += (offset * acrossE) / (METERS_PER_DEGREE * scale);
      moved = offset;
    }
  }

  return {
    icao: airport.ident,
    name: airport.name,
    lat,
    lon,
    heading: ((Math.atan2(east, north) * 180) / Math.PI + 360) % 360,
    length,
    alongN,
    alongE,
    runway,
    suspect,
    moved,
    laidOut: false,
  };
}

/**
 * The plain geometry of one runway — midpoint, heading, length — with none of
 * the corrections `runwayLine` applies.
 *
 * Those corrections exist to put the *aeroplane* somewhere sensible, and two
 * of the three only make sense for the runway a field is named after. Sliding
 * a centreline towards the published airport reference point is right when
 * the field is one strip and the reference point is on it; at a two-runway
 * field the reference point sits between them, on neither. Laying a runway
 * out around that point on the heading in its number is right when the
 * alternative is a start position on another continent; as a line on a map it
 * would draw a second runway straight through the terminal.
 *
 * So a secondary runway is drawn where the data says or it is not drawn.
 */
export function plainLine(airport, runway) {
  const scale = Math.cos((airport.lat * Math.PI) / 180);
  const north = (runway.heLat - runway.leLat) * METERS_PER_DEGREE;
  const east = (runway.heLon - runway.leLon) * METERS_PER_DEGREE * scale;
  const span = Math.hypot(north, east);
  const length = runway.lengthFt * FT;
  if (!(span > 1) || Math.abs(span - length) > Math.max(150, length * 0.35)) return null;
  return {
    lat: (runway.leLat + runway.heLat) / 2,
    lon: (runway.leLon + runway.heLon) / 2,
    heading: ((Math.atan2(east, north) * 180) / Math.PI + 360) % 360,
    length,
  };
}

/**
 * Where a field lies, for drawing it. The map wants the same line the start
 * is put on, so it asks for it rather than working it out twice.
 *
 * `strips` is every runway the field has, the start's first. A large field is
 * a layout rather than a line — Marseille has two parallel strips, Schiphol
 * has four at three angles — and a map that draws one of them is telling you
 * something false about where you could put down. The index has carried all
 * of them all along; only this function was throwing them away.
 */
export function runwayMark(airport) {
  const line = runwayLine(airport);
  if (!line) return null;
  const { icao, name, lat, lon, heading, length } = line;
  const strips = [{ lat, lon, heading, length }];
  for (const runway of airport.runways.slice(1)) {
    const extra = plainLine(airport, runway);
    if (extra) strips.push(extra);
  }
  return { icao, name, lat, lon, heading, length, strips };
}

/**
 * Whether the wheels are on grass or gravel here: what the strip under them
 * is made of, and beside every strip what the field is — a field with nothing
 * paved has a grass apron too, and one with asphalt has taxiways of it.
 */
export function softUnder(airport, lat, lon) {
  const runways = airport?.runways ?? [];
  if (!runways.some((r) => r.surface === 'soft')) return false;
  const k = Math.cos((lat * Math.PI) / 180) * METERS_PER_DEGREE;
  for (const [i, runway] of runways.entries()) {
    const line = i === 0 ? runwayLine(airport) : plainLine(airport, runway);
    if (!line) continue;
    const rad = (line.heading * Math.PI) / 180;
    const north = (lat - line.lat) * METERS_PER_DEGREE;
    const east = (lon - line.lon) * k;
    const along = north * Math.cos(rad) + east * Math.sin(rad);
    const across = east * Math.cos(rad) - north * Math.sin(rad);
    const half = Math.max(30, (runway.widthFt ?? 0) * 0.3048) / 2 + 5;
    if (Math.abs(along) < line.length / 2 + 60 && Math.abs(across) < half) return runway.surface === 'soft';
  }
  return runways.every((r) => r.surface === 'soft');
}

/**
 * The same place, lined up on an end somebody else chose.
 *
 * `approach.js` already works out which end a field is using, from the wind
 * and from how long the aeroplane needs — it is what the ATC panel reads out
 * and what the Taxi button steers to. Until now the *start* ignored it and
 * took the end OurAirports happens to list first, which is the lower-numbered
 * one: every flight in this simulator began on a heading between 010° and
 * 180°, and half of them therefore began downwind. At Schiphol that meant
 * lining up on 18R, which is the Polderbaan's landing direction and is never
 * used for departures.
 *
 * The end carries its own threshold — displacement already taken off — so
 * there is no second opinion about where the pavement starts; this only walks
 * forward from it, by the same inset the lower end has always used.
 */
function fromEnd(airport, end) {
  const length = end.lengthM;
  const inset = Math.min(90, Math.max(30, length * 0.05));
  // Keep at least a tenth of the runway behind the middle, so that a long
  // displacement cannot put the aeroplane past it — and never behind the
  // threshold, which is what an unclamped subtraction would do at a field
  // with 400 m of displacement on a 900 m strip.
  const forward = Math.max(0, Math.min(inset, length * 0.4 - end.displacedM));
  const radians = (end.course * Math.PI) / 180;
  const scale = Math.cos((airport.lat * Math.PI) / 180);
  return {
    id: `oa-${airport.ident}`,
    name: `${airport.ident} · ${airport.name}`,
    note: `${Math.round(length)} m${end.surface ? ` ${end.surface}` : ''} · runway ${end.runway}`,
    lat: end.lat + (forward * Math.cos(radians)) / METERS_PER_DEGREE,
    lon: end.lon + (forward * Math.sin(radians)) / (METERS_PER_DEGREE * scale),
    heading: end.course,
    runwayId: end.runway === '?' ? '' : end.runway,
    elevationFt: airport.elevationFt,
    terrainStart: true,
    onGround: true,
    speed: 0,
    gear: true,
    flaps: 1,
  };
}

/**
 * A place to start, lined up on the longest runway. The altitude is left to
 * the caller to take from the terrain: OurAirports gives an elevation above
 * sea level and this viewer works above the ellipsoid, and the difference
 * between the two is a different number in every part of the world.
 *
 * Measured back from the middle of the strip rather than forward from an end
 * coordinate, because the middle is the part of the line worth trusting: an
 * error at either end moves it by half as much, and an error at both ends
 * that is the same size moves it not at all.
 */
export function startFrom(airport, end = null) {
  if (end) return fromEnd(airport, end);
  const line = runwayLine(airport);
  if (!line) return null;
  const { runway, length, alongN, alongE } = line;
  // Far enough in to be past the piano keys and on the strip, never so far
  // that a short field has no runway left in front of it.
  const inset = Math.min(90, Math.max(30, length * 0.05));
  const displaced = (runway.leDisplacedFt ?? 0) * FT;
  // Never behind the threshold. The lower bound keeps at least a tenth of the
  // runway behind the aeroplane's middle; on a 900 m strip with 400 m of
  // displacement that lower bound wins and puts the aeroplane forty metres
  // the wrong side of the paint. `fromEnd` below has always clamped it; this
  // branch, which is where every calm start still goes, did not. Found by
  // review.
  const back = Math.min(
    length / 2 - displaced,
    Math.max(length * 0.1, length / 2 - displaced - inset),
  );
  const scale = Math.cos((airport.lat * Math.PI) / 180);
  return {
    id: `oa-${airport.ident}`,
    name: `${airport.ident} · ${airport.name}`,
    note: `${Math.round(length)} m ${runway.surface} · runway ${runway.leId || '?'}`,
    lat: line.lat - (back * alongN) / METERS_PER_DEGREE,
    lon: line.lon - (back * alongE) / (METERS_PER_DEGREE * scale),
    heading: line.heading,
    // Which runway this is, by name, for the glass and for the taxi route
    // back to it when the flight starts at a stand instead.
    runwayId: runway.leId || '',
    elevationFt: airport.elevationFt,
    terrainStart: true,
    onGround: true,
    speed: 0,
    gear: true,
    flaps: 1,
  };
}
