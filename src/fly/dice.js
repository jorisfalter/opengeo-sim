// The next five fields the dice will offer, decided before you ask for one.
//
// Pressing "surprise me" used to be the beginning of a wait rather than the
// end of a decision. The die picked a field, the simulator booted into it,
// and only then did anything ask OpenStreetMap where that field's stands and
// taxiways were — a query measured at 39 and 45 seconds on a busy weekday
// afternoon, on a free shared service, with the loading line stuck on "Still
// asking — a second server has been asked as well…". That screen is what
// this module exists to remove.
//
// Nothing about that query depends on *when* it is asked. The die is random,
// so which field it lands on can be settled minutes in advance and the answer
// fetched while you are still reading the menu, or still in the cruise over
// somewhere else. So the die is rolled five deep and the queue is written
// down: the field at the head is the one your next press will hand you, and
// its ground is already on its way before you press.
//
// What this costs Overpass is the part worth being careful about, because
// ground.js is rude to a free shared service if this module is careless. The
// rules that keep it honest:
//
//   - One fetch at a time, ever. Never five.
//   - The queue is kept in localStorage, so a field fetched and not flown to
//     is still at the head of the queue tomorrow and is not fetched twice.
//     The answer itself is kept too (see the store in ground.js), so that the
//     reload the start menu does on the way back from a flight does not throw
//     away the work.
//   - A hard ceiling of three fetches per page, and in an ordinary session
//     it is one: the head while the menu is open, and one more in the cruise,
//     which is what makes a second roll instant when the first one lands you
//     somewhere you do not fancy.
//
// In the steady state that is the same one query per flight the simulator
// already made — asked early instead of late.
import { loadAirports, runwayLine, startFrom } from './airports.js';
import { isMilitary } from './military.js';
import { groundAt, groundKnown } from './ground.js';
import { EXTRA_BOXES, inQuebec, OVERSEAS_BOXES } from './outlines.js';

// Where the aerial photography is centimetres a pixel instead of Sentinel-2's
// ten metres. A random field inside one of these is worth flying from; a
// random field in the middle of Kazakhstan is a grey smear with a runway
// drawn on it, so the two are offered as separate dice.
//
// A rectangle alone was not enough, and the reason is that none of these
// countries is a rectangle.
//
// Austria's box runs to 17.2 E so that Vienna fits in it, which puts Maribor,
// Zagreb, Bratislava and a slice of Hungary inside it too. France's runs to
// 9.6 E so that Corsica fits, which swallows Piedmont, Liguria and the Val
// d'Aosta. Both were in this list as covered, and the sharp die duly handed
// out Slovenian and Italian fields with nothing underneath them but
// Sentinel-2. The index carries an ISO country code on every field, so the
// test is now the box AND the country: inside the rectangle, and in a country
// whose own service draws it.
//
// `not` is for the two German city states. Germany is thirteen state services
// and Hamburg and Bremen run none of them, so those three fields are named
// out rather than boxed out — a box around Hamburg also catches Uetersen and
// Ahrenlohe, which are in Schleswig-Holstein and photographed.
const boxOf = ([south, west, north, east]) => [west, south, east, north];
const COVERED = [
  { name: 'France', countries: ['FR'], box: [-5.2, 41.3, 9.6, 51.1] },
  { name: 'Switzerland', countries: ['CH'], box: [5.9, 45.8, 10.6, 47.9] },
  { name: 'Austria', countries: ['AT'], box: [9.4, 46.3, 17.2, 49.1] },
  { name: 'the Netherlands', countries: ['NL'], box: [3.3, 50.7, 7.3, 53.6] },
  { name: 'Flanders', countries: ['BE'], box: [2.5, 50.6, 5.95, 51.55] },
  // Germany was wired in long before this list was, and like Spain and
  // Portugal before it, the list was never told: thirteen state services at
  // 20 cm that the sharp die could not land on.
  { name: 'Germany', countries: ['DE'], box: [5.8, 47.2, 15.1, 55.1], not: ['EDDH', 'EDHI', 'EDDW'] },
  // Italy, since 30 November: the national 50 cm covers the whole country,
  // and Tuscany and South Tyrol are finer still.
  { name: 'Italy', countries: ['IT'], box: [6.6, 35.3, 18.8, 47.2] },
  // Spain and Portugal were wired in on 24 November and this list was not
  // told either, so for four days the sharp die could not land on either of
  // them — 25 cm over two countries that the simulator was already drawing.
  { name: 'Spain', countries: ['ES'], box: [-7.0, 36.1, 3.4, 43.6] },
  { name: 'Galicia', countries: ['ES'], box: [-9.2, 41.8, -6.8, 43.8] },
  { name: 'the Balearics', countries: ['ES'], box: [1.1, 38.6, 4.4, 40.1] },
  { name: 'the Canaries', countries: ['ES'], box: [-18.2, 27.6, -13.4, 29.5] },
  { name: 'Portugal', countries: ['PT'], box: [-9.5, 37.0, -6.2, 42.1] },
  // Since 26 December. Not the United States: NAIP is wired in, but on that
  // day its server took 20 to 45 seconds a tile or gave up, and a die that
  // promises sharp ground has to be able to deliver it.
  { name: 'Wallonia', countries: ['BE'], box: boxOf(EXTRA_BOXES.wallonia) },
  { name: 'Czechia', countries: ['CZ'], box: boxOf(EXTRA_BOXES.czechia) },
  { name: 'Poland', countries: ['PL'], box: boxOf(EXTRA_BOXES.poland) },
  { name: 'Estonia', countries: ['EE'], box: boxOf(EXTRA_BOXES.estonia) },
  { name: 'Slovenia', countries: ['SI'], box: boxOf(EXTRA_BOXES.slovenia) },
  { name: 'Japan', countries: ['JP'], box: boxOf(EXTRA_BOXES.japan), not: ['JP-0472', 'RJ04'] },
  // France overseas, and the Dutch half of Saint Martin on the same sheet.
  ...Object.entries(OVERSEAS_BOXES).map(([name, box]) => ({
    name, countries: ['BL', 'MF', 'SX', 'GP', 'MQ', 'GF', 'RE', 'YT', 'PM'], box: boxOf(box),
  })),
  // Built over since the index was made: two in Quebec, and two in Japan
  // above. Charlo is over the water in New Brunswick.
  { name: 'Quebec', countries: ['CA'], box: boxOf(EXTRA_BOXES.quebec), inside: inQuebec, not: ['CSU3', 'CSY3', 'CYCL'] },
];

// The dice ask for something the aeroplane can plainly use: hard, and since
// 2026-12-27 grass and gravel too for the PC-24, on the sharp die (`usable`). OurAirports spells its surfaces freely — ASP, ASPH,
// asphalt, CON, concrete, PEM — but `npm run build:airports` has already
// sorted that out (scripts/lib/runway-surface.mjs) and writes one of hard,
// soft, other, water or snow. Matching the raw spellings here found nothing
// at all: 28,338 fields, no candidates, and a die that silently refused to
// roll. Until 2026-12-25 the sorting itself missed CON, so Munich,
// Düsseldorf, Los Angeles and Zürich, concrete all, were never rolled.
//
// How long the runway has to be is the aeroplane's business, not this file's:
// 850 metres for the PC-24, three thousand for the A380, both in
// fleet.js. Counted over the index on 2026-12-25, after the censored fields
// and the air bases are taken out: 9,485 hard fields in the world are long
// enough for the PC-24 and 1,186 for the A380, 462 and 72 of them inside the
// sharp photography. Roll the dice with the big one selected and the pool
// shrinks by a factor of eight, which is exactly what should happen.
//
// Those counts are a rebuild of the index away from being wrong. They are
// here to give a reader the shape of the thing, not to be relied on.
const HARD = 'hard';

// Some countries do not photograph their air bases. France pixelates them —
// BD ORTHO replaces the whole field with a mosaic of flat blocks twenty
// metres across, and taking off from one is like taking off from a
// spreadsheet. Spain smears them instead, into a field of pure gradient with
// no runway marking left in it. Either way the dice should not hand you
// that.
//
// Which fields those are was measured rather than guessed from the name, on
// two numbers off three zoom-18 tiles along each runway: the share of
// horizontally adjacent pixels that differ by 2 or less — the inside of a
// block is flat, photographed ground never is — and the share of all the
// horizontal gradient that falls in the busiest 12% of columns, because a
// mosaic puts everything on its block boundaries. All 168 French fields with
// a thousand metres of hard runway were put through it and the two groups do
// not touch: the censored ones score 0.879 to 0.955 flat and 0.388 to 0.761
// on the grid, the photographed ones at most 0.867 and 0.272. Every one of
// the seventeen was then looked at on a contact sheet.
//
// The name would have been close but not right. It would have picked up
// Toulouse-Francazal and Rochefort, which still say "BA 101" and "BA 721" and
// are photographed like anywhere else, and it would have missed Chaumont,
// Cuers and Toulon-Hyères, which do not say so and are blocks.
//
// The same test was run on Switzerland, Austria, South Tyrol, the
// Netherlands, Flanders and the German states whose DOP the simulator flies
// over. Nothing there is censored at all: Kleine Brogel, Koksijde,
// Meiringen, Ramstein, Büchel and Neuburg are all ordinary photographs.
//
// Spain does it too, and it took a third number to see that. PNOA does not
// lay blocks over an air base, it smears it — and a smear has no block
// boundaries, so `grid` is blind to it and `flat` alone would convict half
// the country's runways. What a smear does destroy is detail, so the third
// number is the mean absolute horizontal gradient over the tile, and it
// separates the two groups by more than it separates anything else:
// the eight smeared fields run 0.03 to 0.39, the next Spanish field up is
// Seville at 0.91, and the rest of the country is 1.2 to 6. Every one of the
// eight was looked at, and not one of them has a runway marking visible.
// Portugal, measured the same way through DGT, censors nothing: its lowest
// is Tancos air base at 1.18, which is an ordinary photograph of an ordinary
// airfield. Italy has not been measured — its 50 cm mosaic of 2012 is coarse
// enough that the test would be answering a different question.
// scripts/photo-check.py is the measurement.
const CENSORED = new Set([
  'LFBC', 'LFBG', 'LFBM', 'LFJA', 'LFMI', 'LFOA', 'LFOE', 'LFOJ', 'LFPV',
  'LFQE', 'LFQP', 'LFRL', 'LFSI', 'LFSX', 'LFTF', 'LFTH', 'LFXA',
  // Found by running the same measurement over all 407 French fields with a
  // runway instead of only the ones the dice could offer. These seven came
  // back with the same signature and the tile over the runway shows the
  // same mosaic: Lorient and Solenzara sit lowest, at 0.31 grid, and the
  // photograph confirms both.
  'LFKS', 'LFMO', 'LFPC', 'LFRH', 'LFRJ', 'LFSO', 'LFYR',
  // Spain, smeared rather than blocked. Zaragoza, Getafe, Albacete and
  // Torrejón are the flattest ground in the country at 0.03 to 0.07 detail;
  // Alcantarilla only turned up once the net was widened past the kilometre
  // of hard runway the dice can offer. Three of them — Zaragoza, Albacete
  // and San Javier — take airline traffic, which does not help: the
  // photograph is the photograph.
  'LEZG', 'LEGT', 'LEAB', 'LETO', 'LERI', 'LELC', 'LEGA', 'LEMO',
  // Poland, 26 December: coarsened to about three metres a pixel, over the
  // air bases and over the airports that share a fence with one — Warsaw,
  // Kraków, Wrocław and Rzeszów among them. 0.13 to 0.79 detail with 0.29 or
  // more on the grid; the photographed ones were looked at one by one.
  'PL-0273', 'EPMM', 'EPKS', 'EPRZ', 'EPLK', 'EPDE', 'EPMB', 'EPRA', 'EPPW', 'EPCE', 'EPOK',
  'EPMI', 'EPSN', 'EPPR', 'EPKK', 'EPTM', 'EPBC', 'EPWR', 'EPWA', 'EPSY', 'EPLY',
  // Wallonia's four air bases, in blocks of two metres. Czechia: none.
  'EBCV', 'EBSU', 'EBFS', 'EBBE',
]);

/** Is this field a mosaic of blocks rather than a photograph? */
export const isCensored = (ident) => CENSORED.has(ident);

const inBox = (airport, [west, south, east, north]) =>
  airport.lon >= west && airport.lon <= east && airport.lat >= south && airport.lat <= north;

/** Is this field inside photography a service of its own country draws? */
export const isCovered = (airport) =>
  COVERED.some(
    (region) =>
      region.countries.includes(airport.country) &&
      inBox(airport, region.box) &&
      !region.not?.includes(airport.ident) &&
      (!region.inside || region.inside(airport.lat, airport.lon)),
  );

/** Can the dice offer this field at all, with this much runway wanted? */
function usable(airport, covered, { minRunwayFt = 0, unpaved = false }) {
  const runway = airport?.runways?.[0];
  if (!runway || !(runway.lengthFt >= minRunwayFt)) return false;
  // Grass and gravel for the aeroplane that is built for it, and only on the
  // sharp die: a strip that is nothing but a mown field cannot be seen at all
  // on ten-metre satellite ground, and the world's are mostly farm strips.
  if (runway.surface !== HARD && !(unpaved && covered && runway.surface === 'soft')) return false;
  // Both dice, not just the sharp one: the world die lands in France often
  // enough, and a blurred field is no better for being a surprise.
  if (CENSORED.has(airport.ident)) return false;
  // And no air bases. The reasons are in military.js; the short one is that
  // an air base has no terminal, no stands and no traffic, so there is
  // nothing at the end of the flight. 425 of the 8,857 fields with a
  // kilometre of hard runway are one, which is why it kept happening.
  if (isMilitary(airport.ident, airport.name)) return false;
  if (covered && !isCovered(airport)) return false;
  // Only offer what the simulator can actually line up on.
  if (!startFrom(airport)) return false;
  if (runway.surface === HARD) return true;
  // Nothing draws a grass strip but the photograph, so its line has to be
  // right. Laid over the photographs of 38 of them, the fields with a real
  // ICAO code were, and of the ones OurAirports numbered itself (FR-0349)
  // some lay in the next meadow.
  return !airport.ident.includes('-') && !runwayLine(airport)?.laidOut;
}

/**
 * Which field, by country first.
 *
 * Drawn from one hat, a third of the sharp fields are in France and one in a
 * hundred in Flanders, and that is what you got. So the country is drawn
 * first, each weighing the square root of its fields: small countries come up
 * often, without a week of flying being the same six airfields.
 */
export function drawEvenly(fields, random = Math.random) {
  const byCountry = new Map();
  fields.forEach((field, i) => {
    if (!byCountry.has(field.country)) byCountry.set(field.country, []);
    byCountry.get(field.country).push(i);
  });
  const groups = [...byCountry.values()];
  let left = random() * groups.reduce((sum, g) => sum + Math.sqrt(g.length), 0);
  const group = groups.find((g) => { left -= Math.sqrt(g.length); return left < 0; }) ?? groups[groups.length - 1];
  return group[Math.min(group.length - 1, Math.floor(random() * group.length))];
}

// How many fields to keep in hand. Five is the number asked for and a good
// one: it is more rolls than anybody makes in a sitting, and it costs nothing
// to keep, because only the first of them is ever fetched.
const DEPTH = 5;
// Fields the dice has already handed out, refused for a while so that a
// week of flying is not the same four airfields. Dropped the moment it would
// leave too little to choose from — the A380 inside the sharp photography has
// 41 fields in the whole world, and a memory longer than the pool would make
// the die stop rolling.
const RECENT = 40;
const QUEUE_KEY = 'fly.dice';

const read = () => {
  try {
    const kept = JSON.parse(localStorage.getItem(QUEUE_KEY) ?? 'null');
    if (!kept || typeof kept !== 'object') return null;
    return kept;
  } catch {
    return null;
  }
};

/**
 * The upcoming surprise fields, and the one fetch that is allowed to be in
 * the air for them.
 *
 * One of these per page; start.js makes it and main.js keeps feeding it while
 * you fly.
 */
export function createDice() {
  const queues = { covered: [], world: [] };
  let recent = [];
  let index = null;
  let byIdent = new Map();
  const pools = new Map();
  let wanted = {};
  // Which die the next press is likely to be. The sharp one by default,
  // because it is the first button and the one worth pressing; moving the
  // pointer onto the other one says otherwise in time to matter.
  let prefer = 'covered';
  let fetching = null;
  // What has been asked for already, and when. Not a plain set, because a
  // field whose fetch failed has to be allowed a second chance: measured at
  // LERL on a busy afternoon, the first ask ran into ground.js's fifty-second
  // deadline and the second came back in four. Two tries two minutes apart,
  // and then this module leaves that field alone — the simulator will ask
  // again by itself if you actually fly there.
  const asked = new Map();
  const TRIES = 2;
  const AGAIN = 120000;
  // And a ceiling on the whole page, so that no sequence of hovering,
  // re-rolling and changing aeroplane can turn this into a crawler. Three
  // fields you have not chosen, ever, and in an ordinary session it is one.
  const BUDGET = 3;
  let issued = 0;

  const kept = read();
  if (kept) {
    for (const die of ['covered', 'world']) {
      if (Array.isArray(kept[die])) queues[die] = kept[die].filter((id) => typeof id === 'string');
    }
    if (Array.isArray(kept.recent)) recent = kept.recent.filter((id) => typeof id === 'string');
  }

  // Written down only when it has actually changed: the cruise asks for a
  // plan every twenty seconds of flight and nearly every one of those is a
  // queue that is already full.
  let written = null;
  const save = () => {
    const text = JSON.stringify({ covered: queues.covered, world: queues.world, recent });
    if (text === written) return;
    written = text;
    try {
      localStorage.setItem(QUEUE_KEY, text);
    } catch {
      // A queue that cannot be written down still works for this page.
    }
  };

  const poolFor = (covered) => {
    const key = `${covered}|${wanted.minRunwayFt}|${Boolean(wanted.unpaved)}`;
    if (!pools.has(key)) {
      pools.set(key, (index ?? []).filter((airport) => usable(airport, covered, wanted)));
    }
    return pools.get(key);
  };

  const field = (ident) => byIdent.get(ident) ?? null;

  /** Fills a queue back up to five, refusing repeats and the other die's. */
  const refill = (die) => {
    const covered = die === 'covered';
    const pool = poolFor(covered);
    if (!pool.length) {
      queues[die] = [];
      return;
    }
    const taken = new Set([...queues.covered, ...queues.world]);
    // The memory of what has already been offered is a luxury, not a rule:
    // with the A380 and the sharp die there are 41 fields in the world, and
    // refusing the last forty of them would leave one.
    const shy = pool.length > RECENT * 2 ? new Set(recent) : new Set();
    const free = pool.filter((airport) => !taken.has(airport.ident) && !shy.has(airport.ident));
    const choose = free.length ? free : pool.filter((airport) => !taken.has(airport.ident));
    while (queues[die].length < DEPTH && choose.length) {
      const at = covered ? drawEvenly(choose) : Math.floor(Math.random() * choose.length);
      const picked = choose.splice(at, 1)[0];
      queues[die].push(picked.ident);
    }
  };

  /**
   * The one fetch.
   *
   * `warm(1)` while the menu is open asks for exactly the field you are
   * about to be given; `warm(2)` in the cruise adds the one behind it, so
   * that a roll you do not like is followed by one that is ready.
   */
  const warm = (depth = 1) => {
    if (!index || fetching || issued >= BUDGET) return;
    const order = prefer === 'covered' ? ['covered', 'world'] : ['world', 'covered'];
    // The die you are likely to press first, and both of its first two
    // fields before the other die's — because the roll after a roll you did
    // not like is nearly always the same button again.
    const targets = order.flatMap((die) => queues[die]);
    // `depth` is how many of these are meant to be in hand, counted from the
    // front — not how many to fetch. Written the other way round, the two
    // second heartbeat under the menu would fetch the head, find it ready,
    // move on to the next one and walk the whole queue.
    let have = 0;
    for (const ident of targets) {
      if (have >= depth) return;
      const airport = field(ident);
      if (!airport) continue;
      if (groundKnown(airport.lat, airport.lon)) {
        have += 1;
        continue;
      }
      const before = asked.get(ident);
      // A field Overpass will not answer about does not get to block the one
      // behind it: skip past it without counting it as in hand, and the next
      // field down is got ready instead.
      if (before && (before.tries >= TRIES || Date.now() - before.at < AGAIN)) continue;
      asked.set(ident, { tries: (before?.tries ?? 0) + 1, at: Date.now() });
      issued += 1;
      fetching = ident;
      // Overpass's answer or none: a field nobody has chosen yet is not
      // worth forty tiles, and only Overpass's answer is kept for the next page.
      groundAt(airport.lat, airport.lon, { standIn: false })
        .catch(() => {
          // Out of tries. Put it at the back of its own queue rather than
          // leaving it at the front: what the next press hands you should be
          // a field that is ready, and this one plainly is not.
          if ((asked.get(ident)?.tries ?? 0) < TRIES) return;
          const die = queues.covered.includes(ident) ? 'covered' : 'world';
          const at = queues[die].indexOf(ident);
          if (at < 0) return;
          queues[die].splice(at, 1);
          queues[die].push(ident);
          save();
        })
        .finally(() => {
          fetching = null;
        });
      return;
    }
  };

  return {
    /**
     * Rolls the dice ahead, for this aeroplane: `minRunwayFt` and `unpaved`
     * from fleet.js.
     *
     * Safe to call again at any time: a queue that is still valid is kept as
     * it is, so changing from the PC-24 to the A380 drops the fields that are
     * now too short and leaves the rest, and changing back does not throw
     * away a field that has already been fetched.
     */
    async plan(type = {}) {
      if (!index) index = await loadAirports().catch(() => null);
      if (!index) return null;
      if (!byIdent.size) for (const airport of index) byIdent.set(airport.ident, airport);
      // Always, not only when the aeroplane changed: what came out of
      // localStorage was rolled by an older page, possibly for a different
      // aeroplane and possibly against an index that has since been rebuilt.
      wanted = type;
      for (const die of ['covered', 'world']) {
        queues[die] = queues[die].filter((ident) => usable(field(ident), die === 'covered', wanted));
      }
      refill('covered');
      refill('world');
      save();
      warm(1);
      return this.queue();
    },

    /** The pointer is on this die, so warm that one instead. */
    lean(die) {
      if (die !== 'covered' && die !== 'world') return;
      if (prefer === die) return;
      prefer = die;
      warm(1);
    },

    /**
     * The field this die hands you now. The queue moves up, is written down
     * before the simulator does anything else, and the field behind is warmed
     * — so a roll you do not like is followed by one that is ready.
     */
    take(die) {
      const ident = queues[die]?.[0];
      const airport = ident ? field(ident) : null;
      if (!airport) return null;
      prefer = die;
      queues[die].shift();
      recent.unshift(ident);
      recent = recent.slice(0, RECENT);
      refill(die);
      save();
      warm(1);
      return airport;
    },

    /** Keep fetching ahead while there is time — called from the cruise. */
    warm,

    /** Is the field this die would hand you ready to be flown to at once? */
    ready(die = prefer) {
      const ident = queues[die]?.[0];
      const airport = ident ? field(ident) : null;
      return Boolean(airport && groundKnown(airport.lat, airport.lon));
    },

    /** The upcoming idents, for the console, the checks and nothing else. */
    queue(die) {
      if (die) return [...queues[die]];
      return { covered: [...queues.covered], world: [...queues.world], prefer, fetching };
    },
  };
}
