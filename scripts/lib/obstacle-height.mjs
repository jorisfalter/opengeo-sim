// How tall a mast, tower or chimney is, when OSM may not say.
//
// Of the 2,802 masts, towers and chimneys within four kilometres of the 45
// cached fields, 410 carry a `height`. The rest used to be dropped, so a field
// with nothing tagged had no obstruction lights at all. Now a structure
// without a height gets one from the next best thing OSM does say, and the
// answer says that it is an estimate:
//
//   1. `height`, or `building:height`: measured, as tagged.
//   2. `building:levels`: three metres a storey plus a metre and a half for the
//      roof, the rule `scenery-boxes.mjs` uses for every building.
//   3. A typical height for the kind of structure. Each number is the median
//      of the structures of that kind that *are* tagged, in the same 45 fields
//      (counted 2026-12-24 from the cached Overpass answers):
//        lighting mast or tower      30 m   (n = 87; every one is 30)
//        communication mast          25 m   (n = 205)
//        communication tower         27 m   (n = 46)
//        radar                       25 m   (n = 9)
//      and for kinds too rarely tagged to have a median, the low end of what
//      the kind is, so that a guess errs towards no lamp rather than towards a
//      red light hanging in the air above something short.
//
// The asymmetry is deliberate. An estimate that is too low costs a lamp that
// was missing anyway; one that is too high puts a light where there is
// nothing. So no default here reaches the 45 m at which `build-nightscape`
// lights an obstacle: a floodlight mast or a phone mast of unknown height is,
// by the numbers above, a 25-30 m structure, and a 25-30 m structure carries
// no obstruction light under the 45 m rule. What the defaults buy is that
// every structure has a height and a provenance; what turns unknown heights
// into lamps is the storey count, which is evidence and not a guess.

const STOREY_M = 3;
const ROOF_M = 1.5;

// By `tower:type`, for masts and towers alike: OSM uses the same values on
// both, and a mast and a tower of the same purpose come out within two metres.
const BY_PURPOSE = {
  lighting: 30,
  communication: 25,
  radar: 25,
  bell_tower: 20,
  aircraft_control: 20,
  observation: 15,
  cooling: 20,
  diving: 5,
  siren: 10,
};

const BY_KIND = {
  mast: 25,
  tower: 25, // also the `tower` entry of BY_TYPE in scenery-boxes.mjs
  chimney: 10, // the seven tagged ones are 1-11 m: houses, not power stations
};

function parse(raw) {
  if (raw === undefined || raw === null) return null;
  const text = String(raw);
  const value = Number.parseFloat(text.replace(',', '.'));
  if (!Number.isFinite(value) || value <= 0) return null;
  // A height in feet is written with a quote in OSM, rarely but it happens.
  return /'|ft/.test(text) ? value * 0.3048 : value;
}

/**
 * The height of a man_made=mast|tower|chimney, in metres, and whether it is an
 * estimate. `null` only for something that is not one of those three.
 */
export function obstacleHeight(tags = {}) {
  const kind = tags.man_made;
  if (!Object.hasOwn(BY_KIND, kind ?? '')) return null;
  const measured = parse(tags.height) ?? parse(tags['building:height']);
  if (measured !== null) return { height: measured, estimated: false };
  const levels = Number.parseFloat(tags['building:levels'] ?? '');
  if (Number.isFinite(levels) && levels > 0) {
    return { height: levels * STOREY_M + ROOF_M, estimated: true };
  }
  const purpose = tags['tower:type'] ?? tags['mast:type'];
  const typical = Object.hasOwn(BY_PURPOSE, purpose ?? '') ? BY_PURPOSE[purpose] : BY_KIND[kind];
  return { height: typical, estimated: true };
}
