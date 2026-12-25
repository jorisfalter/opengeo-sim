#!/usr/bin/env node
// What people call an airfield, beside what it calls itself.
//
//   npm run build:names
//
// The index knows a field by its ICAO ident and its official name, and the
// search box could therefore only find it by those. Nobody who has just
// arrived types either. They type where they live or the three letters on
// their boarding pass, and the official name of the airport of New York is
// "John F. Kennedy International Airport": no "New York" in it, and no "JFK".
// Measured before this file existed, over the 1,166 large airports in the
// index: 51 came up first for their own IATA code, and 642 were among the
// first eight for their own city.
//
// OurAirports has all three things the index left behind — the IATA code, the
// municipality and a free-text list of other names ("Lukla" for
// Tenzing-Hillary, "Idlewild" for JFK) — and it is public domain. They go in
// a file of their own rather than into the index for two reasons. The index
// is fetched by every visitor and this is only needed by one who types; and
// rebuilding the index moves every runway OurAirports has touched since,
// which is a different change from this one. So this script reads the index
// that is already here and writes names for exactly those fields.
//
// A city is only written down when the name does not already say it
// ("London Heathrow Airport", London), which is two fields in five.
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const BASE = 'https://davidmegginson.github.io/ourairports-data';

/** CSV with quoted fields and commas inside them. */
function parseCsv(text) {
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
  const header = rows.shift();
  return rows
    .filter((r) => r.length === header.length)
    .map((r) => Object.fromEntries(header.map((name, i) => [name, r[i]])));
}

// The same folding the search does, so "already in the name" means what the
// search will mean by it.
const fold = (text) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/**
 * The other names worth carrying: Latin script, at least three letters (the
 * city codes NYC, LON and PAR are among them), and not something the name or
 * the city already says. Four at most, the first four.
 */
function otherNames(keywords, known) {
  const kept = [];
  for (const raw of keywords.split(',')) {
    const word = raw.trim();
    const folded = fold(word);
    if (word.length < 3 || word.length > 40) continue;
    if (!/^[\p{Script=Latin}\d .'’\-/&]+$/u.test(word)) continue;
    if (!/[a-z]{3}/.test(folded)) continue;
    if (known.some((text) => text.includes(folded))) continue;
    kept.push(word);
    known.push(folded);
    if (kept.length === 4) break;
  }
  return kept.join(', ');
}

async function main() {
  const indexPath = resolve('public/airports/index.json');
  const out = resolve(process.argv[2] ?? 'public/airports/names.json');
  // A file on disk instead of the network, for building twice from one copy.
  const from = process.argv[3];
  const csv = from
    ? await readFile(resolve(from), 'utf8')
    : await fetch(`${BASE}/airports.csv`).then((res) => {
        if (!res.ok) throw new Error(`airports.csv: HTTP ${res.status}`);
        return res.text();
      });
  const byIdent = new Map(parseCsv(csv).map((a) => [a.ident, a]));
  const index = JSON.parse(await readFile(indexPath, 'utf8')).airports;

  const names = [];
  let codes = 0;
  let cities = 0;
  let others = 0;
  for (const [ident, name] of index) {
    const a = byIdent.get(ident);
    if (!a) continue;
    const iata = /^[A-Z0-9]{3}$/.test(a.iata_code.trim()) ? a.iata_code.trim() : '';
    const town = a.municipality.trim();
    const foldedName = fold(name);
    // "Paris (Roissy-en-France, Val-d'Oise)" is in a name that says "Paris".
    const short = fold(town.replace(/\s*\(.*$/, ''));
    const city = town && short && !foldedName.includes(short) ? town : '';
    // Other names only where somebody is likely to have heard one: a field
    // with a code or a timetable. On a farm strip the keywords are the
    // owner's previous idents.
    const other =
      iata || a.scheduled_service === 'yes'
        ? otherNames(a.keywords, [foldedName, fold(town), ident.toLowerCase(), iata.toLowerCase()])
        : '';
    if (!iata && !city && !other) continue;
    if (iata) codes += 1;
    if (city) cities += 1;
    if (other) others += 1;
    const row = [ident, iata, city, other];
    while (!row[row.length - 1]) row.pop();
    names.push(row);
  }

  const json = JSON.stringify({
    source: 'OurAirports (ourairports.com) — publiek domein, Unlicense',
    fields: ['ident', 'iata', 'city', 'other'],
    names,
  });
  await writeFile(out, json);
  console.log(
    `${out} — ${Math.round(json.length / 1024)} kB, ${names.length} of ${index.length} fields: ` +
      `${codes} codes, ${cities} cities, ${others} with another name`,
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
