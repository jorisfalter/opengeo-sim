// Where the photographs added on 2026-12-26 lie. No Cesium in here, so that the
// dice, the roads and the tests can ask the same question as the globe.

/** The boxes of those layers, [south, west, north, east] in degrees. */
export const EXTRA_BOXES = {
  wallonia: [49.48, 2.83, 50.82, 6.42],
  czechia: [48.54, 12.08, 51.07, 18.88],
  poland: [48.99, 14.1, 54.86, 24.17],
  estonia: [57.5, 21.7, 59.75, 28.25],
  japan: [24.0, 122.9, 45.6, 146.0],
  slovenia: [45.42, 13.37, 46.88, 16.61],
  quebec: [45.0, -79.55, 50.6, -57.1],
};

/**
 * France outside Europe, from the same IGN service: Saint-Barthélemy with both
 * halves of Saint Martin, Guadeloupe, Martinique, French Guiana, Réunion,
 * Mayotte, and Saint-Pierre and Miquelon. [south, west, north, east].
 */
export const OVERSEAS_BOXES = {
  saintBarth: [17.85, -63.2, 18.16, -62.75],
  guadeloupe: [15.8, -61.85, 16.55, -60.98],
  martinique: [14.36, -61.26, 14.92, -60.78],
  guiana: [2.1, -54.6, 5.85, -51.6],
  reunion: [-21.42, 55.18, -20.85, 55.87],
  mayotte: [-13.03, 45.0, -12.6, 45.32],
  saintPierre: [46.7, -56.45, 47.15, -56.1],
};

/**
 * Where USGS's tile cache of US photography is asked for (providers.js,
 * `usCachedLayers`), [south, west, north, east]. The lower forty-eight's box
 * is NAIP's and takes in strips of Canada, Mexico and the Bahamas, where the
 * cache answers black or nothing and is keyed out; roadtiles.js lists those
 * strips in UNCOVERED. Hawaii and Puerto Rico hold no other country's ground.
 * Not Alaska, where the cache is 10 m SPOT; not the Virgin Islands, whose
 * British half sits in the same square of sea.
 */
export const US_CACHE_BOXES = {
  lower48: [24.4, -125, 49.4, -66.9],
  hawaii: [18.8, -160.6, 22.4, -154.7],
  puertoRico: [17.85, -67.98, 18.55, -65.2],
};

// Southern Quebec, coarsely, [lat, lon]: down the Ottawa river, along the
// 45th parallel, up the borders with Maine and New Brunswick, round Gaspé
// and along the north shore. Kept a little inside where it matters.
const QUEBEC = [
  [50.6, -79.5], [47.6, -79.5], [46.9, -79.1], [46.33, -78.7], [46.2, -77.7], [45.95, -76.85],
  [45.6, -76.7], [45.53, -76.1], [45.44, -75.75], [45.6, -75.0], [45.64, -74.45], [45.25, -74.45],
  [45.0, -74.6], [45.0, -71.5], [45.25, -71.35], [45.3, -70.9], [45.75, -70.4], [46.4, -70.06],
  [46.7, -70.0], [47.45, -69.22], [47.2, -68.9], [47.95, -68.3], [48.0, -67.4], [47.95, -66.4],
  [48.05, -65.4], [47.95, -64.6], [48.7, -64.0], [49.3, -61.6], [50.1, -61.5], [50.2, -57.1], [50.6, -57.1],
];

/** Ray casting; the outline is small enough to walk on every tile. */
export function inQuebec(lat, lon) {
  let inside = false;
  for (let i = 0, j = QUEBEC.length - 1; i < QUEBEC.length; j = i, i += 1) {
    const [ai, oi] = QUEBEC[i];
    const [aj, oj] = QUEBEC[j];
    if ((ai > lat) !== (aj > lat) && lon < ((oj - oi) * (lat - ai)) / (aj - ai) + oi) inside = !inside;
  }
  return inside;
}
