// Air bases, which the dice should not hand you.
//
// Reported by Joris after a roll put him on the stand at Cervia: "ik sta nu
// weer op een militaire basis". Weer — again. Over the whole pool the die
// rolls from, 425 of 8,857 fields are an air base, so one roll in twenty-one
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
// called.
//
// Which is not the same as saying it was easy. Three drafts, and every one
// of the three was wrong in a way only the whole index could show:
//
//   1. A first pass over Western Europe looked clean, and the world outside
//      it names its bases differently: CFB Cold Lake, RAAF Base Pearce,
//      Grissom Air Reserve Base, Selfridge Air National Guard Base, every
//      Air Force Station in India, Butts AAF, Joint Base Andrews. 44 more
//      fields in the pool, all of them exactly the complaint.
//   2. The abbreviations cannot be matched case-insensitively. JavaScript's
//      \b is ASCII, so an accented letter counts as a word boundary, and a
//      case-insensitive \bNAS\b therefore matches the last three letters of
//      Aménas and of Girėnas. Both are ordinary civil airfields.
//   3. And widening the net caught Darwin and Townsville, which are
//      international airports that happen to share their concrete with the
//      RAAF. That is the opposite of the complaint: there is a terminal, and
//      stands, and airline traffic. The answer is in the name — these fields
//      are named twice, once for each half.

// The words, which are words and so are matched whatever their case.
const WORDS = new RegExp(
  [
    'air ?base', 'air force base', 'air reserve base', 'air national guard base',
    'air force station', 'air force auxiliary', 'air station', 'joint base',
    'military', 'army', 'naval', 'navy', 'marine corps',
    'fliegerhorst', 'vliegbasis', 'flygflottilj',
    // Italian, Spanish, Portuguese and French all name a base the same way.
    'base a[eé]r(ea|ienne)', 'aeroporto militare',
    // Polish: lotnisko wojskowe, wojskowa, wojskowy. The stem needs the \\w*,
    // because a \\b straight after it demands a non-word character next and
    // so can never match the ending it was written for. Nothing in the index
    // is Polish-named today, so only this comment would have noticed.
    'wojskow\\w*',
  ].map((word) => `\\b${word}\\b`).join('|'),
  'i',
);

// The abbreviations, which are abbreviations and so are matched only in the
// case they are written in. This is not fussiness: JavaScript's \b is ASCII,
// so an accented letter counts as a word boundary, and a case-insensitive
// \bNAS\b therefore matches the "nas" in Aménas and in Girėnas. Both are
// ordinary civil airfields and the first draft threw both of them out.
const SHORT = /\b(AFB|RAF|RNAS|NAS|NAF|MCAS|JASDF|JMSDF|CFB|RAAF|AAF|USAF|RNZAF|SAAF)\b/;

/**
 * Does this field's name say it is a military one?
 *
 * Pure, so scripts/test-military.mjs can run it over the whole index.
 */
export function looksMilitary(name) {
  if (typeof name !== 'string' || !name) return false;
  return WORDS.test(name) || SHORT.test(name);
}

// What a civil half of a shared field is called. Deliberately not
// "international" or "regional" on their own: Berenice International Airport
// is the civil half of an air base and King Khaled Military City Airport is
// not a civil anything, and the word that separates them is this one.
const CIVIL = /\b(airport|airfield|aerodrome|flygplats|lufthavn)\b/i;

/**
 * Is there a civil airport in this name as well as a base?
 *
 * OurAirports names a shared field twice, once for each half, with a slash
 * or an ampersand between them: "Darwin International Airport / RAAF
 * Darwin", "Elizabeth City Regional Airport & Coast Guard Air Station". So
 * the question is not whether the name contains the word airport — "Gila
 * Bend Air Force Auxiliary Airport" does, and it is an air base — but
 * whether one of its halves is an airport and says nothing military.
 *
 * 35 fields in the pool are saved by this, and every one of them was read:
 * Darwin, Townsville, Comox, Nagoya, Komatsu, Misawa, Subic Bay, Podgorica,
 * Grosseto, Karup. All of them have the terminal and the stands and the
 * airline traffic whose absence is the first reason in the header.
 */
export function hasCivilAirport(name) {
  if (typeof name !== 'string') return false;
  return name.split(/[/&]/).some((part) => CIVIL.test(part) && !looksMilitary(part));
}

// The five fields that are named only for their military half and are
// nonetheless flown to by an airline. Found rather than thought of: these
// are what is left when the whole pool is crossed against OurAirports'
// scheduled_service flag and the fifteen that the civil-half rule above
// already keeps are taken out. Ascension and Kwajalein are air bridges to
// places with no other way in; Dover sells tickets from a civil terminal on
// the base; Oakey and King Khaled Military City are the flag's own call and
// are left to it.
//
// That flag is not in the index — it is one bit on 29,000 fields and this
// is the only thing that would read it — so the answer is written down here
// instead, from the measurement.
const JOINT = new Set(['FHAW', 'KDOV', 'OEKK', 'PKWA', 'YBOK']);

/** Is this a military field the dice should keep to itself? */
export function isMilitary(ident, name) {
  if (JOINT.has(ident)) return false;
  if (!looksMilitary(name)) return false;
  return !hasCivilAirport(name);
}

export const JOINT_USE = JOINT;
