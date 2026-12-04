// Air bases, which the dice should not hand you.
//
// Reported by Joris after a roll put him on the stand at Cervia: "ik sta nu
// weer op een militaire basis". Weer — again. Over the whole pool the die
// rolls from, 422 of 8,857 fields are air bases, so one roll in twenty-one
// lands on one, and a few rolls in an evening makes that a regular event.
//
// Three separate reasons to take them out, and only the first is obvious:
//
//   - **There is nothing there to fly to.** An air base has no terminal, no
//     stands, no airline traffic and almost no taxiway detail in OSM, so
//     ground.js, nightscape.js and traffic.js all come back nearly empty.
//     The field is a runway on grass. That is the whole of the flight.
//   - **It is usually the worst photograph in the country.** dice.js already
//     carries a measured list of 32 French and Spanish fields whose imagery
//     is pixelated or smeared, and every single one of them is an air base.
//     Italy has never been measured — its 2012 mosaic at 50 cm is too coarse
//     for the test to answer the right question — and the field Joris landed
//     on is Italian. Taking the air bases out covers the unmeasured country
//     without pretending to have measured it.
//   - **It is a public toy.** Dropping a stranger on the apron at Aviano or
//     Volkel is not something to do by accident.
//
// This is deliberately *only* the dice. ?start=LIPC still works, the search
// still finds Cervia, and the map still draws it. What changes is that the
// simulator no longer chooses one for you.
//
// Why the name, when dice.js argues at length that the name is the wrong
// instrument. That argument is about a different question. For "is this
// photograph censored" the name is a proxy and measurement beat it — it
// would have convicted Francazal and Rochefort, which are photographed like
// anywhere else. For "is this a military field" the name is not a proxy: a
// field called Cervia Air Base is an air base because that is what it is
// called. Checked by hand over the 109 West European hits, every one is
// genuinely military, and the only names the first draft got wrong were
// caught by the two rules below.

// The words, which are words and so are matched whatever their case.
const WORDS = new RegExp(
  [
    'air ?base', 'air force base', 'military', 'army', 'naval', 'navy',
    'marine corps', 'fliegerhorst', 'vliegbasis', 'flygflottilj',
    // Italian, Spanish, Portuguese and French all name a base the same way.
    'base a[eé]r(ea|ienne)', 'aeroporto militare',
    // Polish: lotnisko wojskowe, in whichever case the ending takes.
    'wojskow',
  ].map((word) => `\\b${word}\\b`).join('|'),
  'i',
);

// The abbreviations, which are abbreviations and so are matched only in the
// case they are written in. This is not fussiness: JavaScript's \b is ASCII,
// so an accented letter counts as a word boundary, and a case-insensitive
// \bNAS\b therefore matches the "nas" in Aménas and in Girėnas. Both are
// ordinary civil airfields and the first draft threw both of them out.
const SHORT = /\b(AFB|RAF|RNAS|NAS|NAF|MCAS|JASDF|JMSDF)\b/;

/**
 * Does this field's name say it is a military one?
 *
 * Pure, so scripts/test-military.mjs can run it over the whole index.
 */
export function looksMilitary(name) {
  if (typeof name !== 'string' || !name) return false;
  return WORDS.test(name) || SHORT.test(name);
}

// Fields whose name says air base and which are nonetheless a civil airport
// with scheduled airline service — a terminal on one side of the runway and
// fighters on the other. Every one of them was found rather than thought of:
// these are the 20 fields in the pool that match the name test and that
// OurAirports marks scheduled_service=yes. Karup is the reason the list
// exists at all; Nagoya, Komatsu, Misawa and Subic Bay are the reason it is
// not three entries long.
//
// The scheduled-service flag is not in the index — it is one bit on 29,000
// fields and this is the only thing that would read it — so the answer is
// written down here instead, from the measurement.
const JOINT = new Set([
  'EGYP', 'EKKA', 'FAHT', 'FHAW', 'KDOV', 'KGRK', 'LYPG', 'MMIT',
  'NG-0004', 'OEKK', 'PKWA', 'RJNA', 'RJNK', 'RJOH', 'RJOS', 'RJSM', 'RPLB',
  'WALR', 'WIBB', 'YBOK',
]);

/** Is this a military field the dice should keep to itself? */
export function isMilitary(ident, name) {
  if (JOINT.has(ident)) return false;
  return looksMilitary(name);
}

export const JOINT_USE = JOINT;
