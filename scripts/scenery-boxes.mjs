// De vakken zelf, en de rekenregels die erbij horen.
//
// Dit stond in build-scenery.mjs en werd een keer overgeschreven in een
// meetscript, met een opmerking erboven dat het zou gaan liegen zodra de
// bakker veranderde. Dat deed het ook: het meetscript miste owns(), telde
// dus gebouwen mee die naar het buurvak gaan, en schreef die op het conto
// van het plafond. Vierduizend van Queens' gebouwen horen bij Brooklyn, en
// 401 daarvan staan boven veertien meter. Gevonden door review.
//
// Dus staat het hier, een keer, en importeren beide het.

const MIN_FOOTPRINT = 40; // m², below this it is a shed and not worth a draw call
const MAX_BUILDINGS = 6000; // per area, largest first

// Each area is a box around somewhere the aeroplane actually gets close to the
// ground. Four kilometres across is about what you see on an approach.
//
// Two kinds of box, since 2026-12-06. A **core** is the old one: a few
// kilometres across, every building OSM has, sorted by volume, and it is the
// fabric you fly low over. A **ring** (`ring: true`) is forty kilometres
// across, asks Overpass only for the buildings that carry a height or a
// storey count, and keeps those above `floor` metres — it is the skyline on
// the horizon, which is the thing somebody landing at a strange field misses
// first. randomlander asked for it after Joris landed at Delhi and said "the
// horizon is flat, it looks like you are landing in the middle of nowhere".
//
// A ring has to ask for the tagged subset rather than for everything, and
// that is a measurement and not a preference. Over a forty-kilometre box
// around Delhi there are 413,231 buildings and 8,855 of them have a height:
// two per cent. Ask for all of them and you have a very large Overpass query
// whose top six thousand by volume are sorted, in effect, by footprint —
// because the other ninety-eight per cent all get the same guessed height —
// so you get warehouses and shopping centres where you wanted towers. The
// same box around Manhattan is 82 % tagged, which is why New York worked
// first time. `--survey` prints both numbers for a box without baking
// anything; use it before adding a field.
//
// The tagged-subset trick is wired to `ring` only, so a core in a thinly
// tagged city ranks almost entirely on guessed heights — Delhi's core is
// 2.9 % tagged, so 97 % of its six thousand are in effect sorted by
// footprint. That is blinder, but it is not the failure it was first
// written up as. Measured on four boxes with `scripts/measure-sort.mjs`:
// what an eye sees of a building is its silhouette, width × height, and
// width is about the square root of the footprint. On that measure sorting
// by volume lands within one per cent of sorting by silhouette, and sorting
// by height first is ten per cent *worse*, because it throws away the wide
// low mass that is a visible wall. The claim that a core fills up with
// sheds was retracted after that measurement; what is actually binding is
// `MAX_BUILDINGS`, and that is tracked in TODO.md.
const AREAS = {
  // Flanders. The Netherlands needs none of these: PDOK streams LoD 2.2
  // buildings for the whole country straight into the viewer.
  kiewit: { name: 'Hasselt-Kiewit', bbox: [50.92, 5.33, 50.99, 5.43] },
  genk: { name: 'Genk', bbox: [50.94, 5.46, 51.00, 5.56] },
  lommel: { name: 'Lommel en de grens', bbox: [51.19, 5.25, 51.27, 5.38] },
  courchevel: { name: 'Courchevel', bbox: [45.38, 6.58, 45.44, 6.69] },
  meribel: { name: 'Méribel', bbox: [45.38, 6.54, 45.44, 6.60] },
  megeve: { name: 'Megève', bbox: [45.80, 6.59, 45.88, 6.69] },
  moutiers: { name: 'Moûtiers en Bozel', bbox: [45.43, 6.50, 45.51, 6.60] },
  albertville: { name: 'Albertville', bbox: [45.63, 6.35, 45.70, 6.43] },
  chambery: { name: 'Chambéry en Challes', bbox: [45.54, 5.87, 45.60, 6.00] },
  // The city box stops short of the airfield, which sits further north on the
  // lake; without this one you land at Chambéry-Savoie in open country.
  bourget: { name: 'Aix-les-Bains en LFLB', bbox: [45.61, 5.85, 45.70, 5.94] },
  annecy: { name: 'Annecy', bbox: [45.89, 6.08, 45.94, 6.16] },
  geneve: { name: 'Genève', bbox: [46.20, 6.08, 46.26, 6.18] },
  annemasse: { name: 'Annemasse', bbox: [46.17, 6.21, 46.22, 6.28] },
  alpedhuez: { name: "Alpe d'Huez", bbox: [45.07, 6.05, 45.11, 6.10] },
  // The Pyrenees: Andorra's airport, the town five kilometres up the valley,
  // and the villages between them. Asked for because somebody landed there
  // and found an empty valley — which is what every field outside these
  // boxes still looks like.
  seudurgell: { name: "La Seu d'Urgell en LESU", bbox: [42.31, 1.36, 42.40, 1.52] },
  // Londen. Drie vakken in plaats van een: een vak over heel Londen zou
  // honderdduizenden gebouwen hebben en de kaart zou de grootste grondvlakken
  // houden, wat stations en winkelcentra zijn. Deze drie staan waar je
  // aankomt en waar de torens staan.
  heathrow: { name: 'Heathrow en omgeving', bbox: [51.44, -0.51, 51.50, -0.40] },
  londoncity: { name: 'City of London en Westminster', bbox: [51.49, -0.16, 51.53, -0.06] },
  docklands: { name: 'Canary Wharf en de Docklands', bbox: [51.48, -0.05, 51.52, 0.03] },
  // New York. Gevraagd omdat een landing op JFK uitkwam in een vlak land
  // zonder skyline: buiten deze vakken staat er niets, en de skyline van
  // Manhattan is nu juist het eerste wat iemand van een stad verwacht.
  // Twee vakken over Manhattan om dezelfde reden als drie over Londen, en
  // een derde om JFK, want een veld zonder gebouwen is een veld in een veld.
  // `near` overrules the viewer's default loading radius of sixteen
  // kilometres, which is as far as you can see a village. Manhattan stands
  // twenty-one kilometres from the runway at JFK.
  jfk: { name: 'JFK en Jamaica', bbox: [40.62, -73.83, 40.68, -73.74] },
  lowermanhattan: { name: 'Lower Manhattan', bbox: [40.695, -74.025, 40.735, -73.97], near: 34000 },
  midtown: { name: 'Midtown Manhattan', bbox: [40.735, -74.01, 40.79, -73.955], near: 34000 },
  // The two boxes under the approach, which is the lesson Delhi and Los
  // Angeles both taught: a horizon is made between five and fifteen
  // kilometres, and between JFK and Manhattan there was nothing at all.
  // Queens begins where the `jfk` box ends and reaches to Flushing; the
  // near edge is four kilometres out and the far corner seventeen, which is
  // exactly the band where a tower is tens of pixels tall rather than one.
  // Brooklyn is ten to twenty kilometres west and holds the only other
  // cluster of real height in the city.
  queens: { name: 'Queens: Jamaica tot Flushing', bbox: [40.68, -73.93, 40.76, -73.78], near: 28000 },
  brooklyn: { name: 'Brooklyn: Downtown tot Flatbush', bbox: [40.63, -74.02, 40.695, -73.92], near: 32000 },
  // Delhi. The first field to get the pair: a core over Indira Gandhi and
  // the approach to 11/29, and a ring over the whole of the National Capital
  // Territory.
  //
  // The floor is 14 m, which keeps 3,745 of the 8,855 tagged buildings. It
  // was 20 first, for 798, and that was measurably too few: one building
  // per two square kilometres is a scatter of towers and not a city. Note
  // what the floor is *not* for — it cannot buy a horizon. At 20 km a 50 m
  // building is three pixels tall and a 15 m one is under one, so nothing
  // in this box reaches the far side of it. The floor decides how much of a
  // city you get at five to ten kilometres, where the same buildings are
  // 6 and 3 pixels. See docs/flight-view.md for the arithmetic.
  vidp: { name: 'Indira Gandhi en Dwarka', bbox: [28.52, 77.03, 28.62, 77.16], near: 30000 },
  // Los Angeles. Two cores rather than one, which is the lesson Delhi
  // taught: what makes a horizon is density between five and fifteen
  // kilometres, so the second box sits under the final approach to 24/25
  // where an aeroplane actually is at that distance. The ring is the whole
  // basin, and at 95.2 % tagged — 1,442,056 of 1,515,376 in this box — it is
  // the first one where the floor has to be applied by Overpass rather than
  // here.
  klax: { name: 'LAX, El Segundo en Inglewood', bbox: [33.91, -118.45, 33.98, -118.36], near: 30000 },
  laxfinal: { name: 'Eindnadering 24/25', bbox: [33.91, -118.36, 33.97, -118.27], near: 30000 },
  losangeles: {
    name: 'Los Angeles op de horizon',
    bbox: [33.75, -118.55, 34.15, -118.10],
    ring: true,
    floor: 25,
    near: 55000,
    far: 75000,
  },
  delhi: {
    name: 'Delhi op de horizon',
    bbox: [28.39, 76.90, 28.75, 77.35],
    ring: true,
    floor: 14,
    near: 55000,
    far: 75000,
  },
  // San Francisco. The geometry is unlike JFK and LAX and it changes what
  // the boxes have to be. 28L/28R is 284 degrees magnetic, which with 13°E
  // of variation is a final track of about 298 true — the runway ends in
  // `public/airports/index.json` give 298 to the metre. So the aeroplane
  // comes in from east-southeast, over open water, with the Peninsula on
  // its left and the bay on its right. That is why the second core is San
  // Mateo and Foster City, off the left shoulder from five to twelve
  // kilometres out, rather than a box straight off the threshold where
  // there is nothing to put in it. Downtown is twenty kilometres away and
  // thirty to fifty degrees off the nose to the right, which is where a
  // passenger on this approach is looking. (The first version of this
  // comment had left and right the wrong way round and called downtown
  // abeam. The boxes were right and the reasoning was not, which is worse,
  // because the reasoning is what the next person moves them by. Found by
  // review.)
  //
  // The survey is the sharpest split we have measured, and it decided the
  // shape. Downtown San Francisco is 74.4 % tagged with 2,676 buildings
  // above 14 m in 23 km². The field, the Peninsula under the approach and
  // Oakland are 1.5 %, 7.8 % and 5.2 %: their heights are almost all guessed
  // from the type of building. That is not fatal — a suburb really is two
  // storeys, so the guess lands near the truth — but it does mean the sort
  // in those three is working on estimates, as in Delhi.
  //
  // There is deliberately no ring. The whole Bay Area, 2,692 km², holds
  // 1,253 buildings above 25 m: one per two square kilometres, which is the
  // scatter Delhi already taught us does not read as a city. Nearly all of
  // the region's real height is inside the downtown box, and that stands on
  // its own with `near` reaching far enough to be loaded from the field.
  ksfo: { name: 'SFO, Millbrae en South San Francisco', bbox: [37.58, -122.42, 37.66, -122.32], near: 30000 },
  sanmateo: { name: 'San Mateo en Foster City', bbox: [37.52, -122.35, 37.58, -122.23], near: 30000 },
  sanfrancisco: { name: 'Downtown San Francisco', bbox: [37.77, -122.43, 37.81, -122.37], near: 40000 },
  oakland: { name: 'Downtown Oakland', bbox: [37.78, -122.30, 37.83, -122.24], near: 45000 },
};

const R = 6378137;
const toRad = (deg) => (deg * Math.PI) / 180;

/** Footprint area in square metres, by the shoelace formula in a local plane. */
function footprintArea(points) {
  const lat0 = points[0].lat;
  const mLon = (Math.PI / 180) * R * Math.cos(toRad(lat0));
  const mLat = (Math.PI / 180) * R;
  let sum = 0;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    sum += a.lon * mLon * (b.lat * mLat) - b.lon * mLon * (a.lat * mLat);
  }
  return Math.abs(sum) / 2;
}

const centroid = (points) => ({
  lat: points.reduce((s, p) => s + p.lat, 0) / points.length,
  lon: points.reduce((s, p) => s + p.lon, 0) / points.length,
});

/**
 * How tall. OSM gives a height often enough in towns and almost never in
 * villages, so there is a ladder of fallbacks ending in a guess by type —
 * which is still better than making every building the same box.
 */
const BY_TYPE = {
  chapel: 9, church: 16, cathedral: 30, hangar: 10, terminal: 12,
  apartments: 14, residential: 9, house: 7, detached: 7, bungalow: 5,
  hotel: 15, commercial: 9, retail: 7, industrial: 10, warehouse: 9,
  barn: 7, farm: 8, chalet: 9, garage: 3, garages: 3, shed: 3, roof: 3,
  school: 9, hospital: 18, office: 16, tower: 25,
};

function heightOf(tags) {
  const direct = Number.parseFloat(tags.height ?? '');
  // The ceiling is against nonsense tags, not against tall buildings. At 400
  // it threw away exactly the ones a skyline is made of: One World Trade is
  // tagged 541, the Empire State 443, and both then fell back to a guess from
  // the storey count, which is a hundred metres short. One building on earth
  // stands above 900 m and it is not finished.
  if (Number.isFinite(direct) && direct > 1 && direct < 900) return direct;
  const levels = Number.parseFloat(tags['building:levels'] ?? '');
  if (Number.isFinite(levels) && levels > 0) return levels * 3 + 1.5;
  return BY_TYPE[tags.building] ?? BY_TYPE[tags['building:part']] ?? 8;
}

/** Area of a bbox in square degrees, which is all that is needed to rank. */
const span = ([south, west, north, east]) => (north - south) * (east - west);

/**
 * Whether this box is the one that should bake the building at `point`.
 *
 * Overpass returns every way that *touches* a box, so a building on the line
 * between two boxes arrives in both and is drawn twice as two coplanar
 * extrusions, lit twice. A centroid test with half-open north and east edges
 * fixed that for boxes that merely touch — Lower Manhattan and Midtown
 * shared 35 — but it does nothing for a box *inside* another one, which is
 * exactly what a ring and the core it surrounds are: 172 buildings were
 * baked into both Delhi files, byte for byte, and both load at once over the
 * airport. Found by review.
 *
 * So the rule is the smallest box that contains the centroid, which settles
 * touching and nesting with one test. Boxes baked before this (the alpine
 * ones, which overlap in pairs) keep what they have until they are baked
 * again; nothing about them changes until then.
 */
function owns(id, point) {
  const inside = ([south, west, north, east]) =>
    point.lat >= south && point.lat < north && point.lon >= west && point.lon < east;
  if (!inside(AREAS[id].bbox)) return false;
  for (const [other, area] of Object.entries(AREAS)) {
    if (other === id || !inside(area.bbox)) continue;
    if (span(area.bbox) < span(AREAS[id].bbox)) return false;
  }
  return true;
}

export { MIN_FOOTPRINT, MAX_BUILDINGS, AREAS, R, toRad, footprintArea, centroid, BY_TYPE, heightOf, span, owns };
