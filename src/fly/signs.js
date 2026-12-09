// What a landmark looks like: the arithmetic and the tables, with no Cesium
// in them, so that a test can read them without a browser.
//
// This file exists because of the concrete. The pavement's material tables
// lived next to the Cesium code that used them, so the only way to find out
// whether a surface value had a colour was to render it and look — and two
// OpenStreetMap values fell through them for weeks without a sound, because
// nothing could ask the question cheaply. Moving the tables out made the
// question a two-line test over all fifteen baked fields, and the test found
// a third value in its first run.
//
// So the same split from the start here. landmarks.js draws; this decides
// what a thing is called and what colour its sign is, and
// scripts/test-landmarks.mjs walks every baked file through it.

// The brands worth knowing by sight, keyed on `brand:wikidata` rather than on
// the name. A name is spelled eleven ways and translated; the Wikidata id is
// the same id in every country, which is the whole reason the bake keeps it.
export const BRANDS = {
  Q38076: { colour: '#ffc72c', ink: '#d52b1e', glyph: 'M' }, // McDonald's
  Q37158: { colour: '#00704a', ink: '#ffffff', glyph: 'S' }, // Starbucks
  Q110716465: { colour: '#fbce07', ink: '#dd1d21', glyph: 'S' }, // Shell
  Q154037: { colour: '#e30613', ink: '#ffffff', glyph: 'T' }, // TotalEnergies
  Q2132028: { colour: '#009ee0', ink: '#ffffff', glyph: 'TQ' }, // TinQ
  Q124611203: { colour: '#e30613', ink: '#ffffff', glyph: 'A' }, // AVIA
  Q1653985: { colour: '#00a0e2', ink: '#ffffff', glyph: 'AH' }, // Albert Heijn
  Q151954: { colour: '#0050aa', ink: '#ffed00', glyph: 'L' }, // Lidl
  Q3202837: { colour: '#e2001a', ink: '#ffffff', glyph: 'V' }, // Vomar
  Q44294: { colour: '#003478', ink: '#ffffff', glyph: 'F' }, // Ford
  Q188326: { colour: '#e50010', ink: '#ffffff', glyph: 'H' }, // H&M
};
// Every id in there was read out of a baked file, not out of memory. That
// matters: a Wikidata id recalled wrong is not an error anywhere — the brand
// simply falls to the slate panel below and nobody ever finds out. Shell is
// Q110716465 and not the id of the company, Ford is Q44294 and not the id of
// the man; both of those were wrong on the first attempt and both failed
// silently. To add one: bake the field, read the id out of the file, then
// write it down here.
//
// Everything else still gets a sign — a slate panel with its initial. A brand
// we have no colour for is not a brand we should drop: the name on the label
// is what tells you what it is, and the panel is what makes you look.
export const PLAIN = { colour: '#4a5157', ink: '#f2f4f6', glyph: '' };

// What to call the ones that have no name of their own. A chimney is a
// landmark without being anything in particular, and "chimney" is more use in
// the corner of a windscreen than nothing at all. A kind that is not in here
// and has no name is drawn by nobody, which is what the test checks.
export const NAMELESS = {
  chimney: 'chimney',
  watertower: 'water tower',
  coolingtower: 'cooling tower',
  windmill: 'windmill',
  lighthouse: 'lighthouse',
  tower: 'tower',
  controltower: 'control tower',
  stadium: 'stadium',
};

// Every kind the baker can write. Keeping the list here rather than inferring
// it from whatever happens to be in the files is the point: a kind added to
// the baker and forgotten here fails the test instead of quietly drawing
// nothing.
export const KINDS = new Set([
  'brand', 'tower', 'watertower', 'chimney', 'coolingtower', 'windmill',
  'lighthouse', 'tank', 'church', 'stadium', 'terminal', 'controltower',
  'attraction',
]);

// How tall a pylon sign stands, how much of that is the panel, and how wide.
// Real ones are between eight and twenty metres; this is in that range and
// tall enough to clear a single-storey building, which is what a
// drive-through is.
export const PYLON_M = 15;
export const PANEL_SHARE = 0.42;
export const PANEL_W = 6;

/** The colours for one landmark's sign; PLAIN for a brand we do not know. */
export const lookFor = (brand) => BRANDS[brand] ?? PLAIN;

/**
 * What to write beside it, or null when there is nothing to say — which is
 * what the baker should already have thrown away, and what the test makes
 * sure it has.
 */
export const nameFor = (mark) => mark?.name ?? NAMELESS[mark?.kind] ?? null;

/**
 * The letter on the panel: the brand's own where we know it, otherwise the
 * first letter of the name. Not a logo and not meant to be one — it is the
 * thing you pick out of the corner of your eye and then read on the label.
 */
export const glyphFor = (mark) => {
  const look = lookFor(mark?.brand);
  if (look.glyph) return look.glyph;
  const name = nameFor(mark);
  return name ? name.slice(0, 1).toUpperCase() : '';
};
