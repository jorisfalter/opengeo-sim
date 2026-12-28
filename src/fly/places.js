// Somewhere to start. The two Alpine airports are built from survey data, so
// they are the only places with a runway to sit on; everywhere else begins in
// the air, which the global terrain and imagery support anywhere on earth.
//
// `msl` is metres above sea level and is lifted onto the ellipsoid at load.
export const PLACES = [
  {
    id: 'lflb',
    group: 'Savoie and the Alps',
    name: 'Chambéry-Savoie',
    note: 'on runway 36, engines running — the classic departure',
    airport: 'lflb',
    onGround: true,
    speed: 0,
    gear: true,
    flaps: 1,
  },
  {
    id: 'lflj',
    group: 'Savoie and the Alps',
    also: 'Altiports',
    name: 'Courchevel Altiport',
    note: 'top of the slope, nose downhill — the way you leave there',
    airport: 'lflj',
    end: 'high',
    onGround: true,
    speed: 0,
    gear: true,
    flaps: 1,
  },
  {
    id: 'lsgg',
    group: 'Savoie and the Alps',
    name: 'Genève Aéroport',
    note: '3,582 m of asphalt — room to spare, and the big brother in the valley',
    airport: 'lsgg',
    onGround: true,
    speed: 0,
    gear: true,
    flaps: 1,
  },
  {
    id: 'lfli',
    group: 'Savoie and the Alps',
    name: 'Annemasse',
    note: '900 m under Geneva’s approach path',
    airport: 'lfli',
    onGround: true,
    speed: 0,
    gear: true,
    flaps: 1,
  },
  {
    id: 'lflp',
    group: 'Savoie and the Alps',
    name: 'Annecy-Meythet',
    note: 'at the head of the lake, mountains on three sides',
    airport: 'lflp',
    onGround: true,
    speed: 0,
    gear: true,
    flaps: 1,
  },
  {
    id: 'lfhm',
    group: 'Savoie and the Alps',
    also: 'Altiports',
    name: 'Megève Altiport',
    note: 'the other mountain slope: 543 m at 7.5% — nose downhill',
    airport: 'lfhm',
    end: 'high',
    onGround: true,
    speed: 0,
    gear: true,
    flaps: 1,
  },
  {
    id: 'lfkx',
    group: 'Savoie and the Alps',
    also: 'Altiports',
    name: 'Méribel Altiport',
    note: '407 m at 6.6% — the valley next to Courchevel, and shorter',
    airport: 'lfkx',
    end: 'high',
    onGround: true,
    speed: 0,
    gear: true,
    flaps: 1,
  },
  {
    id: 'lfhu',
    group: 'Savoie and the Alps',
    also: 'Altiports',
    name: "Alpe d'Huez Altiport",
    note: '445 m at 10.3%, above the hairpins',
    airport: 'lfhu',
    end: 'high',
    onGround: true,
    speed: 0,
    gear: true,
    flaps: 1,
  },
  {
    id: 'lfle',
    group: 'Savoie and the Alps',
    name: 'Chambéry-Challes-les-Eaux',
    note: '987 m and flat — landing here involves no slope at all',
    airport: 'lfle',
    onGround: true,
    speed: 0,
    gear: true,
    flaps: 1,
  },
  {
    id: 'final',
    group: 'Savoie and the Alps',
    name: 'Short final, Courchevel',
    note: '4 km out at 2,400 m — the approach that matters',
    lat: 45.4325,
    lon: 6.6805,
    msl: 2400,
    heading: 223,
    speed: 130,
    throttle: 0.35,
    gear: true,
    flaps: 2,
    route: 5,
  },
  {
    id: 'tarentaise',
    group: 'Savoie and the Alps',
    name: 'Tarentaise, above Moûtiers',
    note: 'cruise height in the valley, the route to Courchevel ahead',
    lat: 45.6,
    lon: 6.2,
    msl: 3000,
    heading: 118,
    speed: 250,
    throttle: 0.6,
    route: 3,
  },
  {
    id: 'montblanc',
    group: 'Savoie and the Alps',
    name: 'Mont Blanc',
    note: 'at 5,200 m past the highest peak in the Alps',
    lat: 45.78,
    lon: 6.75,
    msl: 5200,
    heading: 240,
    speed: 280,
    throttle: 0.7,
  },
  {
    id: 'matterhorn',
    group: 'Savoie and the Alps',
    name: 'Matterhorn, Zermatt',
    note: 'Switzerland, and proof that the terrain is worldwide',
    lat: 45.95,
    lon: 7.72,
    msl: 4600,
    heading: 200,
    speed: 260,
    throttle: 0.65,
  },
  // The eastern Alps, from the same index — no survey of our own, so the
  // wheels go on the terrain at the surveyed spot and heading. What makes
  // these worth flying is the imagery underneath: SWISSIMAGE at 10 cm,
  // South Tyrol's own orthophoto at 20 cm, basemap.at at 30 cm.
  {
    id: 'lsgs',
    group: 'Switzerland and the Tyrol',
    name: 'Sion',
    note: '2,000 m along the Rhône, four-thousanders on both sides',
    icao: 'LSGS',
  },
  {
    id: 'lszs',
    group: 'Switzerland and the Tyrol',
    name: 'Samedan, Engadin',
    note: 'Europe’s highest airport: 1,707 m up, and 1,800 m of asphalt',
    icao: 'LSZS',
  },
  {
    id: 'lowi',
    group: 'Switzerland and the Tyrol',
    name: 'Innsbruck',
    note: '2,000 m between the Nordkette and the Patscherkofel',
    icao: 'LOWI',
  },
  {
    id: 'lipb',
    group: 'Switzerland and the Tyrol',
    name: 'Bolzano',
    note: '1,740 m where three valleys meet, 20 cm imagery underfoot',
    icao: 'LIPB',
  },
  {
    id: 'limw',
    group: 'Switzerland and the Tyrol',
    name: 'Aosta',
    note: '1,246 m under Mont Blanc’s Italian side',
    icao: 'LIMW',
  },
  {
    id: 'amsterdam',
    group: 'The Low Countries',
    name: 'Amsterdam',
    note: 'low over the city — PDOK has every building here in 3D',
    lat: 52.37,
    lon: 4.80,
    msl: 450,
    heading: 100,
    speed: 180,
    throttle: 0.4,
  },
  // Real fields along the corridor, looked up in the OurAirports index when
  // you pick them — no survey of our own, so you stand on the terrain at the
  // right spot and heading.
  {
    id: 'ehhv',
    group: 'The Low Countries',
    name: 'Hilversum',
    note: 'grass strips in het Gooi, fifteen minutes from Amsterdam',
    icao: 'EHHV',
  },
  {
    id: 'eheh',
    group: 'The Low Countries',
    name: 'Eindhoven',
    note: 'halfway down the corridor, 3,000 m of asphalt',
    icao: 'EHEH',
  },
  {
    id: 'kiewit',
    group: 'The Low Countries',
    name: 'Hasselt-Kiewit',
    note: 'the Flemish end of the corridor',
    icao: 'EBZH',
  },
  {
    id: 'eham',
    group: 'The Low Countries',
    name: 'Schiphol',
    note: 'six runways, and every building around them in 3D',
    icao: 'EHAM',
  },
  {
    id: 'ebaw',
    group: 'Flanders and Brabant',
    name: 'Antwerp Deurne',
    note: '1510 m in the middle of the city',
    icao: 'EBAW',
  },
  {
    id: 'ebbr',
    group: 'Flanders and Brabant',
    name: 'Brussels Zaventem',
    note: '3638 m, the big one — mind the airliners',
    icao: 'EBBR',
  },
  {
    id: 'ebgb',
    group: 'Flanders and Brabant',
    name: 'Grimbergen',
    note: 'grass north of Brussels, 614 m',
    icao: 'EBGB',
  },
  {
    id: 'ebbt',
    group: 'Flanders and Brabant',
    name: 'Brasschaat',
    note: 'military grass strip above Antwerp',
    icao: 'EBBT',
  },
  {
    id: 'ebzr',
    group: 'Flanders and Brabant',
    name: 'Oostmalle',
    note: 'between Antwerp and Turnhout',
    icao: 'EBZR',
  },
  {
    id: 'ebwe',
    group: 'Flanders and Brabant',
    name: 'Weelde',
    note: 'old air base at Turnhout, 2980 m of it',
    icao: 'EBWE',
  },
  {
    id: 'ebzw',
    group: 'Flanders and Brabant',
    name: 'Genk-Zwartberg',
    note: '799 m of asphalt in the Limburg woods',
    icao: 'EBZW',
  },
  {
    id: 'ebbl',
    group: 'Flanders and Brabant',
    name: 'Kleine Brogel',
    note: '3096 m fighter base in the Kempen',
    icao: 'EBBL',
  },
  {
    id: 'ebsl',
    group: 'Flanders and Brabant',
    name: 'Zutendaal',
    note: 'reserve base east of Genk',
    icao: 'EBSL',
  },
  {
    id: 'ebst',
    group: 'Flanders and Brabant',
    name: 'Sint-Truiden',
    note: 'Brustem, 1096 m between the orchards',
    icao: 'EBST',
  },
  {
    id: 'ebdt',
    group: 'Flanders and Brabant',
    name: 'Schaffen',
    note: 'the grass at Diest, 750 m',
    icao: 'EBDT',
  },
  {
    id: 'eble',
    group: 'Flanders and Brabant',
    name: 'Leopoldsburg',
    note: 'Beverlo, 600 m hard',
    icao: 'EBLE',
  },
  {
    id: 'ebkh',
    group: 'Flanders and Brabant',
    name: 'Balen-Keiheuvel',
    note: 'gliders and light aircraft, 690 m',
    icao: 'EBKH',
  },
  {
    id: 'ebtn',
    group: 'Flanders and Brabant',
    name: 'Goetsenhoven',
    note: 'Tienen, 780 m in the Hageland',
    icao: 'EBTN',
  },
  {
    id: 'grandcanyon',
    group: 'Further afield',
    name: 'Grand Canyon',
    note: 'low pass over the Colorado, 1,800 m',
    lat: 36.1,
    lon: -112.1,
    msl: 1800,
    heading: 80,
    speed: 240,
    throttle: 0.55,
  },
  {
    id: 'fuji',
    group: 'Further afield',
    name: 'Fuji',
    note: 'Japan — there are no regional borders in the data',
    lat: 35.28,
    lon: 138.73,
    msl: 4200,
    heading: 330,
    speed: 260,
    throttle: 0.65,
  },
  // The rest of the world's altiports, from the index rather than from a
  // survey. Four of them are in Savoie above and carry `also: 'Altiports'`;
  // these are the ones that are nowhere near it. What they do *not* have is a
  // measured slope: outside the built fields the aeroplane stands on the
  // terrain mesh at the right place and heading, and at an altiport the slope
  // is the whole point. Lukla's 11.7% is not there. Treat them as the right
  // strip in the right valley, not as the real approach.
  {
    id: 'lfje',
    group: 'Altiports',
    name: 'La Motte-Chalancon',
    note: '534 m of unpaved Drôme at 882 m — the one nobody has heard of',
    icao: 'LFJE',
  },
  {
    id: 'lfip',
    group: 'Altiports',
    name: 'Peyresourde-Balestas',
    note: '470 m at 1,584 m in the Pyrenees — the highest in France',
    icao: 'LFIP',
  },
  {
    id: 'vnlk',
    group: 'Altiports',
    name: 'Lukla, Tenzing-Hillary',
    note: '527 m at 2,861 m, the way into Everest — but flat here, see the docs',
    icao: 'VNLK',
  },
  {
    id: 'ntmp',
    group: 'Altiports',
    name: 'Ua Pou, Marquesas',
    note: '830 m between the basalt spires, 3,000 km from anywhere',
    icao: 'NTMP',
  },
  // The first American field with a survey of its own: heights from USGS
  // lidar, imagery from NAIP. A private strip along a ridge in the Blue Ridge,
  // with the ground falling away at both ends.
  {
    id: '2nc0',
    group: 'United States',
    also: 'Altiports',
    name: 'Mountain Air, North Carolina',
    note: '850 m along a ridge at 1,350 m, the golf course beside it',
    airport: '2nc0',
    end: 'high',
    onGround: true,
    speed: 0,
    gear: true,
    flaps: 1,
  },
  {
    id: 'ktex',
    group: 'United States',
    also: 'Altiports',
    name: 'Telluride, Colorado',
    note: '2,040 m on a mesa at 2,760 m, the canyon falling away below',
    airport: 'ktex',
    onGround: true,
    speed: 0,
    gear: true,
    flaps: 1,
  },
  {
    id: 'kavx',
    group: 'United States',
    name: 'Catalina, Airport in the Sky',
    note: 'a levelled hilltop above the Pacific, a crest in the middle of the runway',
    airport: 'kavx',
    onGround: true,
    speed: 0,
    gear: true,
    flaps: 1,
  },
  {
    id: 'ksez',
    group: 'United States',
    name: 'Sedona, Arizona',
    note: 'a mesa among the red rocks, a drop at both ends',
    airport: 'ksez',
    onGround: true,
    speed: 0,
    gear: true,
    flaps: 1,
  },
  {
    id: '3u2',
    group: 'United States',
    also: 'Altiports',
    name: 'Johnson Creek, Idaho',
    note: 'grass at the bottom of a narrow valley, the classic backcountry strip',
    airport: '3u2',
    onGround: true,
    speed: 0,
    gear: true,
    flaps: 1,
  },
  {
    id: 'u60',
    group: 'United States',
    also: 'Altiports',
    name: 'Big Creek, Idaho',
    note: 'further into the Frank Church wilderness, grass between the ridges',
    airport: 'u60',
    onGround: true,
    speed: 0,
    gear: true,
    flaps: 1,
  },
  {
    id: 'kjac',
    group: 'United States',
    name: 'Jackson Hole, Wyoming',
    note: 'inside Grand Teton National Park, the range straight ahead',
    airport: 'kjac',
    onGround: true,
    speed: 0,
    gear: true,
    flaps: 1,
  },
];

export const findPlace = (id) => PLACES.find((place) => place.id === id);

/**
 * Could this be the code of a field in the world index? Three or four letters
 * and digits (`EHAM`, `06C`), or the number OurAirports gives a field that
 * has no code of its own: `DE-0062`, `AR-0415`, `US-10053`.
 *
 * That second kind is 4,417 of the 29,460, and until 2026-12-28 it was not
 * asked for here. The search box and the dice offered those fields like any
 * other, and choosing one put you at Chambéry without a word.
 * `scripts/test-start-runway.mjs` holds this against every code in the index.
 */
const isIdent = (text) => /^(?:[a-z0-9]{3,4}|[a-z]{1,2}-[a-z0-9]{3,5})$/i.test(text ?? '');

/**
 * The place a start is asked for by: one of the curated ones, or any field in
 * the world index by its code — which is what makes ?start=EHAM work from a
 * link, and what the search box and the dice in the menu hand back. Null for
 * anything else.
 */
export const placeFor = (wanted) =>
  findPlace(wanted) ??
  (isIdent(wanted)
    ? { id: wanted.toLowerCase(), name: wanted.toUpperCase(), note: 'from the world index', icao: wanted }
    : null);

/**
 * The groups a place belongs to. Most belong to one; an altiport in Savoie
 * belongs to its valley and to the altiports both, and asking people to find
 * Courchevel in only one of those two lists is asking them to guess which.
 */
export const groupsOf = (place) =>
  place.also ? [place.group ?? 'Elsewhere', place.also] : [place.group ?? 'Elsewhere'];

/** Every group, in the order the places first mention them. */
export const GROUPS = [...new Set(PLACES.flatMap(groupsOf))];
