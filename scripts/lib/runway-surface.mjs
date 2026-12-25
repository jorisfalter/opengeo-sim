// OurAirports' runway surface, folded into what a pilot cares about and a
// renderer can colour: hard, soft, snow, water or other.
//
// The field is free text. The FAA's three-letter codes (CON, GRS, GRE, GRVL,
// WAT, MAC, COP) sit next to English, Portuguese, Italian and Dutch words,
// mixes like ASPH-TURF or CON/GRS, and condition suffixes (-G good, -F fair,
// -P poor). Measured on the 2026-12-25 file, 47,000 open runways: the first
// version of this matched words only and left 12,678 runways in `other`,
// among them 3,606 that say CON — concrete, the way Frankfurt, Munich,
// Vancouver and Los Angeles are spelled — and 4,400 grass and gravel strips
// spelled GRS, GRE and GRVL. Everything downstream reads `other` as "don't
// know": the dice would not offer a concrete-only field, a concrete field
// without routes got grass-strip traffic, and a long grass strip was drawn
// as a grey slab of concrete.
//
// The order matters. "unpaved" contains "paved" and "unsealed" contains
// "sealed", so the not-paved words go first. A mix (ASPH-TURF, TURF/ASP,
// CON/GRS) is taken by the material it names first.
// Codes that say nothing for sure — C, S, B, L, X, N, UNK, MATS, metal,
// wood, rooftops — stay `other`.

const UNPAVED = /unpaved|unsealed|^soft\b/;
const HARD = /asp|asf|ashp|conc|^con\b|bit|pem|tar|paved|sealed|^cop\b|^mac|^hard$/;
const SOFT =
  /gras|turf|torf|sod\b|gvl|grav|grv|^grs\b|^gre\b|^gra?\b|^g\b|dirt|soil|sand|^san\b|earth|clay|^cla\b|silt|loam|ground|^ter\b|^lat\b|coral|^cor\b|rock|stone|caliche|calcrete|pi[cç]|saibro|erba|treated|trtd|cinder/;
const SNOW = /snow|^sno\b|ice\b/;
const WATER = /water|^wat\b/;

/** One of hard, soft, snow, water or other, from OurAirports' surface text. */
export function runwaySurface(raw) {
  const s = String(raw ?? '').trim().toLowerCase();
  if (UNPAVED.test(s)) return 'soft';
  // A mix is what it starts with, so look at the first material alone first.
  const first = s.split(/[-/,(]|\s+or\s+/)[0].trim();
  for (const text of [first, s]) {
    if (HARD.test(text)) return 'hard';
    if (WATER.test(text)) return 'water';
    if (SOFT.test(text)) return 'soft';
    if (SNOW.test(text)) return 'snow';
  }
  return 'other';
}
