#!/usr/bin/env node
// Who flies where, so the sky has something in it.
//
//   npm run build:routes
//
// Real airlines on real city pairs, from the OpenFlights route database. That
// database is published under the Open Database License — the same licence as
// the OpenStreetMap data this project already carries — which asks for
// attribution and for derived databases to stay open. This file is such a
// derived database and says so in its own header.
//
// It is also not current: OpenFlights' network data was last curated around
// 2014. For ambient traffic that is the right trade. The airlines are real,
// the city pairs were really flown, and nobody is navigating by it.
//
// Airport positions come from OurAirports, which is where the simulator's own
// airfield index comes from, so a route's ends are fields you can land at.
import { writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const OURAIRPORTS = 'https://davidmegginson.github.io/ourairports-data';
const OPENFLIGHTS = 'https://raw.githubusercontent.com/jpatokal/openflights/master/data';
// Below this a "route" is usually a data artefact rather than a flight.
const MIN_KM = 40;

// Airlines the route file points at the wrong row of the airline file for.
//
// A route names its airline by a two-letter code and a row number, and for
// these the row is a defunct airline that once had the same two letters: every
// Vueling flight is Formosa Airlines, every Gol flight City Connexion, every
// Tianjin Airlines flight Air Foyle. The routes themselves are right — Formosa
// Airlines does not fly Málaga to Barcelona in an A320 — so the row is
// replaced, by the code it was filed under: the ICAO code it should have had,
// the word spoken on the radio, and the name. Only ones the routes leave no
// doubt about; scripts/test-liveries.mjs checks they are still in the table.
export const AIRLINE_FIXES = {
  UPA: ['GCR', 'BO HAI', 'Tianjin Airlines'],
  CIX: ['GLO', 'GOL', 'Gol Linhas Aéreas'],
  FOS: ['VLG', 'VUELING', 'Vueling'],
  JAS: ['CBJ', 'CAPITAL JET', 'Beijing Capital Airlines'],
  PDC: ['OKA', 'OKAYJET', 'Okay Airways'],
  CGP: ['LKE', 'LUCKY AIR', 'Lucky Air'],
  WSS: ['ARA', 'ARIK AIR', 'Arik Air'],
  KSY: ['KNA', 'KUNMING AIR', 'Kunming Airlines'],
  AUH: ['CAV', 'CALM AIR', 'Calm Air'],
  BUU: ['FPY', 'AFRICOMPANY', "Compagnie Africaine d'Aviation"],
  YCC: ['LLM', 'YAMAL', 'Yamal Airlines'],
  EEA: ['UEA', 'UNITED EAGLE', 'Chengdu Airlines'],
  VEX: ['TBA', 'TIBET', 'Tibet Airlines'],
  RAC: ['VJC', 'VIETJET', 'VietJet Air'],
  BUB: ['MON', 'MONARCH', 'Monarch Airlines'],
  CDP: ['SKP', 'SKYTRANS', 'Skytrans Airlines'],
  IWD: ['TPC', 'AIRCAL', 'Air Calédonie'],
  ACP: ['WRF', 'WRIGHT FLYER', 'Wright Air Service'],
  ICL: ['NRR', 'NATUREAIR', 'Nature Air'],
  BGD: ['IRB', 'AIRTOUR', 'Iran Airtour'],
  VC9: ['ROI', 'AVIOR', 'Avior Airlines'],
  ASZ: ['BOV', 'BOLIVIANA', 'Boliviana de Aviación'],
  WEB: ['LAL', 'LAB AIR', 'Air Labrador'],
  ATM: ['FXX', 'FELIX', 'Felix Airways'],
  SWD: ['AEK', 'AEROCON', 'Aerocon'],
  ARF: ['GUN', 'HOOT', 'Grant Aviation'],
};

// Airlines that are no longer flying, with the routes they had.
//
// The route database stopped in 2014, and since then US Airways became
// American, Germanwings became Eurowings, Alitalia became ITA, Air Berlin and
// Niki were bought up, and Jet Airways, Monarch, Flybe and Thomas Cook stopped.
// Until this table a third of Charlotte, Rome and Düsseldorf was flown by
// airlines that no longer exist, and one flight in eleven in the world. An
// airline that was merged into another (or renamed), or whose business
// another bought, flies its routes under that other's name and colours: the
// routes went with it. One that simply stopped is not flown at all: who took
// its slots differs from route to route and is not in any open data. The
// dates are when it stopped flying under its own name, checked against
// Wikidata's "dissolved" (P576) for every airline in the route file
// (`node scripts/test-liveries.mjs` keeps the table and the file in step).
//
// The value is the ICAO code of the airline that flies its routes now, or
// null when nobody does. A code that is not in the airline file is in
// SUCCESSORS below.
export const DEFUNCT = {
  // merged or renamed
  USA: 'AAL', // US Airways into American, 2015
  TRS: 'SWA', // AirTran into Southwest, 2014
  VRD: 'ASA', // Virgin America into Alaska, 2018
  GWI: 'EWG', // Germanwings into Eurowings, 2020
  AZA: 'ITY', // Alitalia, succeeded by ITA Airways, 2021
  ADH: 'ITY', // Air One, folded into Alitalia, 2014
  HDA: 'CPA', // Dragonair (Cathay Dragon) into Cathay Pacific, 2020
  SLK: 'SIA', // SilkAir into Singapore Airlines, 2021
  FAB: 'MPE', // First Air merged with Canadian North, 2019-2021
  TIB: 'AZU', // TRIP into Azul, 2014
  RLA: 'AFR', // Airlinair into HOP!, which flies as Air France, 2013
  JAA: 'JAL', // Japan Asia Airways into Japan Airlines, 2008
  ANK: 'ANA', // Air Nippon into All Nippon Airways, 2012
  // stopped, and bought: the network went with the aeroplanes
  BER: 'EWG', // Air Berlin, 2017; Lufthansa took LGW and most of the fleet into Eurowings
  NLY: 'RYR', // Niki, 2017; bought as Laudamotion, now Lauda flying for Ryanair
  // stopped
  JAI: null, // Jet Airways, 2019
  GOW: null, // Go First, 2023
  ONE: null, // Avianca Brasil (Oceanair), 2019
  TSO: null, // Transaero, 2015
  MON: null, // Monarch, 2017
  BEE: null, // Flybe, 2020 (and its second start, 2023)
  TCX: null, // Thomas Cook Airlines, 2019
  AUI: null, // Ukraine International, 2022
  ISS: null, // Meridiana, later Air Italy, 2020
  AEY: null, // Air Italy, 2020
  TNA: null, // TransAsia, 2016
  GMI: null, // Germania, 2019
  SQH: null, // SeaPort, 2016
  TAE: null, // TAME, 2020
  TAO: null, // Aeromar, 2023
  NTJ: null, // NextJet, 2018
  ARD: null, // Aerocondor, 2009
  LAL: null, // Air Labrador, 2017
  OHY: null, // Onur Air, 2021
  JAB: null, // Air Bagan, 2015
  NAK: null, // Arik Niger, 2010
  AAF: null, // Aigle Azur, 2019
  FLT: null, // Flightline, 2008
  NMB: null, // Air Namibia, 2021
  MXI: null, // MexicanaLink, 2010
  GAO: null, // Golden Air, 2012
  ELO: null, // EuroLOT, 2015
  WAU: null, // Wizz Air Ukraine, 2015
  ITK: null, // Interlink, 2010
  ADR: null, // Adria Airways, 2019
  MWA: null, // Midwest Airlines (Egypt), 2012
  CAW: null, // Comair (South Africa), 2022
  TCF: null, // Shuttle America, 2017
  MGX: null, // Montenegro Airlines, 2020
  SIH: null, // Skynet Airlines, 2004
  FHE: null, // Hello, 2012
  BTV: null, // Batavia Air, 2013
  ISK: null, // InterSky, 2015
  LIL: null, // flyLAL, 2009
  GAI: null, // Moskovia, 2014
  NTW: null, // Nationwide (South Africa), 2008
  ELL: null, // Estonian Air, 2015
  VLO: null, // Varig Logística, 2012
  HCW: null, // Star1, 2010
  VKH: null, // Viking Hellas, 2011
  NAS: null, // Nasair, 2014
  PEC: null, // Pacific East Asia Cargo, 2010
  MXL: null, // Maxair, 2005
  TNM: null, // Tiara Air, 2016
  BHP: null, // Belair, 2017
  GTA: null, // City Airways, 2016
  OOM: null, // Zoom Airlines, 2008
  RFJ: null, // Royal Falcon, 2016
  BMI: null, // bmibaby, 2012
  LTU: null, // Air Lituanica, 2015
  NDC: null, // FlyNordic, 2008
  VLU: null, // Valuair, 2005
  SSV: null, // Skyservice, 2010
  UGX: null, // East African Airlines, 2007
  AWA: null, // Asia Wings, 2012
  LBC: null, // Albanian Airlines, 2011
  HER: null, // Hex'Air, 2016
  AEL: null, // Air Europe (Italy), 2008
  SIB: null, // Sibaviatrans, 2008
  BBO: null, // Flybaboo, 2011
};

// Successors the 2014 airline file does not have: [icao, iata, callsign, name].
export const SUCCESSORS = {
  ITY: ['ITY', 'AZ', 'ITARROW', 'ITA Airways'],
};

// Airports whose code the routes still use and the world no longer does.
//
// Most of these find themselves: OurAirports keeps a renamed airport's old
// code in its keywords (Chişinău KIV, now RMO; Astana TSE, now NQZ; Bishkek
// FRU; Basel–Mulhouse MLH), and `movedAirports` reads them there. What is left
// is a city whose airport closed and whose flights moved to a new one, which
// nothing in the file says: Berlin's Tegel and Schönefeld, both in BER since
// 2020 — without this line the capital of Germany had no airliners at all.
export const AIRPORT_MOVES = {
  TXL: 'BER', // Berlin Tegel, closed 2020
  SXF: 'BER', // Berlin Schönefeld, its terminal now BER's, 2020
  REP: 'SAI', // Siem Reap, to the new Siem Reap–Angkor, 2023
  MJV: 'RMU', // Murcia San Javier, to Región de Murcia, 2019
  TIP: 'MJI', // Tripoli International, closed 2014; Mitiga is the city's airport
};

/**
 * Old IATA code -> the open airport that has it in its keywords, where exactly
 * one airport with scheduled service claims it. An airport without scheduled
 * service is not counted: Rygge keeps RYG in its keywords and has had no
 * airline since 2016.
 */
export function movedAirports(rows, open) {
  const claims = new Map();
  for (const a of rows) {
    if (!open(a) || a.scheduled_service !== 'yes' || !a.iata_code) continue;
    for (const word of (a.keywords ?? '').split(/[\s,;]+/)) {
      if (!/^[A-Z]{3}$/.test(word) || word === a.iata_code) continue;
      if (!claims.has(word)) claims.set(word, new Set());
      claims.get(word).add(a.iata_code);
    }
  }
  const moved = new Map();
  for (const [old, now] of claims) if (now.size === 1) moved.set(old, [...now][0]);
  return moved;
}

/** CSV with quoted fields and commas inside them. */
function parseCsv(text, hasHeader = true) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (c !== '\r') field += c;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  if (!hasHeader) return rows;
  const header = rows.shift();
  return rows
    .filter((r) => r.length === header.length)
    .map((r) => Object.fromEntries(header.map((name, i) => [name, r[i]])));
}

const num = (value) => {
  const n = Number.parseFloat(value);
  return Number.isFinite(n) ? n : null;
};
const round = (value, places) => Number(value.toFixed(places));
// OpenFlights writes an absent value as the two characters \N.
const text = (value) => (value && value !== '\\N' ? value.trim() : '');

const get = async (url) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.text();
};

const km = (a, b) => {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLon = ((b.lon - a.lon) * Math.PI) / 180;
  const la = (a.lat * Math.PI) / 180;
  const lb = (b.lat * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(la) * Math.cos(lb) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
};

async function main() {
  const out = resolve(process.argv[2] ?? 'public/airports/routes.json');
  console.log('1/4 Ophalen');
  const [airportsCsv, routesDat, airlinesDat] = await Promise.all([
    get(`${OURAIRPORTS}/airports.csv`),
    get(`${OPENFLIGHTS}/routes.dat`),
    get(`${OPENFLIGHTS}/airlines.dat`),
  ]);

  console.log('2/4 Vliegvelden op IATA');
  const byIata = new Map();
  const airportRows = parseCsv(airportsCsv);
  // Heliports and seaplane bases are in the route data too; an airliner on
  // one of them is a sight nobody needs.
  const open = (a) => ['small_airport', 'medium_airport', 'large_airport'].includes(a.type);
  for (const a of airportRows) {
    const iata = a.iata_code?.trim();
    const lat = num(a.latitude_deg);
    const lon = num(a.longitude_deg);
    if (!iata || iata.length !== 3 || lat === null || lon === null) continue;
    if (!open(a)) continue;
    byIata.set(iata, {
      ident: a.ident,
      lat: round(lat, 4),
      lon: round(lon, 4),
      elevationFt: Math.round(num(a.elevation_ft) ?? 0),
    });
  }
  // A code nobody has any more, for the airport that took its flights.
  const moves = movedAirports(airportRows, open);
  for (const [old, now] of Object.entries(AIRPORT_MOVES)) moves.set(old, now);
  let movedAt = 0;
  for (const [old, now] of moves) {
    if (byIata.has(old) || !byIata.has(now)) continue;
    byIata.set(old, byIata.get(now));
    movedAt += 1;
  }
  console.log(`    ${movedAt} oude codes naar hun vliegveld van nu`);

  console.log('3/4 Maatschappijen en routes');
  // id -> airline. The callsign is the word spoken on the radio, which is what
  // an air traffic controller will want later; the ICAO code is what goes in
  // front of the flight number.
  const airlineById = new Map();
  for (const row of parseCsv(airlinesDat, false)) {
    const [id, name, , iata, icao, callsign, country, active] = row;
    if (!id || active !== 'Y') continue;
    const code = text(icao);
    if (code.length !== 3) continue;
    const fix = AIRLINE_FIXES[code];
    airlineById.set(text(id), {
      iata: text(iata),
      icao: fix ? fix[0] : code,
      name: fix ? fix[2] : text(name),
      callsign: fix ? fix[1] : text(callsign) || text(name),
      country: text(country),
    });
  }

  // The airline that flies a route today, or null when nobody does.
  const byIcao = new Map();
  for (const airline of airlineById.values()) if (!byIcao.has(airline.icao)) byIcao.set(airline.icao, airline);
  const today = (airline) => {
    if (!(airline.icao in DEFUNCT)) return airline;
    const now = DEFUNCT[airline.icao];
    if (now === null) return null;
    if (SUCCESSORS[now]) {
      const [icao, iata, callsign, name] = SUCCESSORS[now];
      return { icao, iata, callsign, name };
    }
    const found = byIcao.get(now);
    if (!found) throw new Error(`DEFUNCT: ${airline.icao} -> ${now}, which is in neither the airline file nor SUCCESSORS`);
    return found;
  };

  const airlines = [];
  const airlineIndex = new Map();
  const airports = [];
  const airportIndex = new Map();
  const equipment = [];
  const equipmentIndex = new Map();
  const intern = (list, index, key, value) => {
    if (index.has(key)) return index.get(key);
    const at = list.length;
    list.push(value);
    index.set(key, at);
    return at;
  };

  const seen = new Set();
  const routes = [];
  for (const row of parseCsv(routesDat, false)) {
    const [, airlineId, srcIata, , dstIata, , codeshare, , equip] = row;
    if (codeshare === 'Y') continue;
    const filed = airlineById.get(airlineId);
    const from = byIata.get(srcIata);
    const to = byIata.get(dstIata);
    if (!filed || !from || !to || from.ident === to.ident) continue;
    // Keyed on the codes as filed, so that two routes that are one airline's
    // now (US Airways' and American's Charlotte–Philadelphia, Tegel's and
    // Schönefeld's Berlin–Palma) both stay: their flights add up.
    const key = `${filed.icao}|${srcIata}|${dstIata}`;
    if (seen.has(key)) continue;
    const distance = km(from, to);
    if (distance < MIN_KM) continue;
    seen.add(key);
    const airline = today(filed);
    if (!airline) continue;
    // The equipment column is a space-separated list of IATA type codes, most
    // common first; one type per route is plenty for something you see from
    // three miles away.
    const type = (equip ?? '').trim().split(/\s+/)[0] || '';
    routes.push([
      intern(airlines, airlineIndex, airline.icao, [airline.icao, airline.iata, airline.callsign, airline.name]),
      intern(airports, airportIndex, from.ident, [from.ident, from.lat, from.lon, from.elevationFt]),
      intern(airports, airportIndex, to.ident, [to.ident, to.lat, to.lon, to.elevationFt]),
      intern(equipment, equipmentIndex, type, type),
      Math.round(distance),
    ]);
  }

  console.log('4/4 Schrijven');
  const payload = {
    source:
      'OpenFlights (openflights.org) route and airline data — Open Database License (ODbL), ' +
      'airport positions from OurAirports (public domain). Derived database, same licence.',
    airlineFields: ['icao', 'iata', 'callsign', 'name'],
    airportFields: ['ident', 'lat', 'lon', 'elevationFt'],
    routeFields: ['airline', 'from', 'to', 'equipment', 'km'],
    airlines,
    airports,
    equipment,
    routes,
  };
  await mkdir(dirname(out), { recursive: true });
  const json = JSON.stringify(payload);
  await writeFile(out, json);
  console.log(
    `    ${out} — ${Math.round(json.length / 1024)} kB, ${routes.length} routes, ` +
      `${airlines.length} maatschappijen, ${airports.length} vliegvelden`,
  );
}

// Only when run, not when the test imports the table above.
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
