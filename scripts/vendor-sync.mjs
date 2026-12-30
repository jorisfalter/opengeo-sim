#!/usr/bin/env node
// What this repository publishes to the projects that borrow its world.
//
//   node scripts/vendor-sync.mjs ../randomlander            # what is out of date
//   node scripts/vendor-sync.mjs ../randomlander --write    # bring it up to date
//
// Why this exists, and why it lives here rather than there.
//
// randomlander draws the same world this simulator does — the same imagery and
// terrain, the same runway lights and PAPI, and since 2026-12-03 the same sky,
// weather, rain and cloud — by keeping a copy of the files in its own
// `src/vendor/opengeo/`. That copy is maintained by hand, which worked exactly
// as long as somebody remembered. The failure mode is not dramatic and it is
// the bad kind: the two drift, a fix lands in one of them, and the other goes
// on being wrong in a way nobody can see by reading either repository.
//
// The script sits in the *producer* because that is where the ownership sits.
// These modules have one writer, this one, and several readers; a consumer
// that could edit its copy and push it back would need review discipline that
// two separate sessions do not have. So the arrangement is one way: this
// repository changes them, the script carries them over, and a consumer that
// has edited its copy is told so rather than silently overwritten.
//
// It is also the thing that makes "report the bug to either of us" work.
// Anything in the list below is this repository's to fix, whichever page it
// was seen on.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, join, resolve, relative } from 'node:path';

// source in this repository -> where it goes in a consumer.
const PUBLISHED = [
  // The world: what is out of the window and how it is drawn.
  ['src/fly/providers.js', 'src/vendor/opengeo/providers.js'],
  // Which country's photographs cover a place: providers.js imports it.
  ['src/fly/outlines.js', 'src/vendor/opengeo/outlines.js'],
  ['src/fly/scene.js', 'src/vendor/opengeo/scene.js'],
  ['src/fly/terrain.js', 'src/vendor/opengeo/terrain.js'],
  // The aerodrome: where the runways are, which lights they have, the PAPI.
  ['src/fly/airports.js', 'src/vendor/opengeo/airports.js'],
  // Which way a compass points: airports.js imports it to turn a runway
  // number into a true bearing, so a consumer that takes airports.js without
  // this one does not build.
  ['src/fly/magvar.js', 'src/vendor/opengeo/magvar.js'],
  // What airports.js reads beside the index to put misplaced runways on
  // OpenStreetMap's asphalt. Without it the index loads as OurAirports has
  // it, so a consumer that lacks it is wrong quietly rather than broken.
  ['public/airports/runwayfixes.json', 'public/airports/runwayfixes.json'],
  // And to know how high a field lies whose record does not say. Optional
  // in the same way: without it those fields are at sea level, as before.
  ['public/airports/elevations.json', 'public/airports/elevations.json'],
  // And what its search reads to find a field by its town or its three
  // letters. Optional in the same way: without it the search finds idents
  // and official names, as it did before the file existed.
  ['public/airports/names.json', 'public/airports/names.json'],
  ['src/fly/approach.js', 'src/vendor/opengeo/approach.js'],
  ['src/fly/runwaylamps.js', 'src/vendor/opengeo/runwaylamps.js'],
  ['src/fly/lights.js', 'src/vendor/opengeo/lights.js'],
  ['src/fly/nightglow.js', 'src/vendor/opengeo/nightglow.js'],
  ['src/fly/papi.js', 'src/vendor/opengeo/papi.js'],
  // The sun, which decides whether it is night: sky.js imports it, so a
  // consumer that takes sky.js without this one does not build.
  ['src/fly/sun.js', 'src/vendor/opengeo/sun.js'],
  // The patch that keeps a cloud layer from stopping the render on an
  // iPhone. sky.js imports it, same rule as sun.js.
  ['src/fly/cesiumfix.js', 'src/vendor/opengeo/cesiumfix.js'],
  // The weather, and everything that follows from it.
  ['src/fly/weather.js', 'src/vendor/opengeo/weather.js'],
  // The colour of the light: sky.js imports it, same rule as sun.js.
  ['src/fly/airtint.js', 'src/vendor/opengeo/airtint.js'],
  ['src/fly/water.js', 'src/vendor/opengeo/water.js'],
  // Sky, haze and cloud in one pass, and the noise it is cut from: sky.js
  // imports the first and the first imports the second.
  ['src/fly/air.js', 'src/vendor/opengeo/air.js'],
  ['src/fly/spikes.js', 'src/vendor/opengeo/spikes.js'],
  // And that asks for the ground again when a request drops: same importer.
  ['src/fly/terrainretry.js', 'src/vendor/opengeo/terrainretry.js'],
  ['src/fly/cloudnoise.js', 'src/vendor/opengeo/cloudnoise.js'],
  ['src/fly/sky.js', 'src/vendor/opengeo/sky.js'],
  ['src/fly/rain.js', 'src/vendor/opengeo/rain.js'],
  // The eye: exposure, bloom, and the lens when one is asked for.
  ['src/fly/optics.js', 'src/vendor/opengeo/optics.js'],
  // And the aeroplane around the picture.
  ['src/fly/windows.js', 'src/vendor/opengeo/windows.js'],
  // Grain back into ground the viewing angle has stretched flat.
  ['src/fly/detail.js', 'src/vendor/opengeo/detail.js'],
  ['src/fly/volcloud.js', 'src/vendor/opengeo/volcloud.js'],
  // The concrete, drawn rather than photographed, and the arithmetic of it.
  // concrete.js travels with pavement.js for the same reason sun.js travels
  // with sky.js: pavement.js imports it, so a consumer that takes one
  // without the other has a module whose import cannot resolve. Found by
  // review, on the commit that added it.
  ['src/fly/paving.js', 'src/vendor/opengeo/paving.js'],
  ['src/fly/pavement.js', 'src/vendor/opengeo/pavement.js'],
  ['src/fly/concrete.js', 'src/vendor/opengeo/concrete.js'],
  // What is lit after dark: the aerodrome, the town and the traffic.
  ['src/fly/nightscape.js', 'src/vendor/opengeo/nightscape.js'],
  // The ground it is laid on: nightscape.js imports it, same rule as sun.js.
  ['src/fly/nightground.js', 'src/vendor/opengeo/nightground.js'],
  // nightscape.js imports nightfield.js (any field lit from its pavement),
  // same rule as concrete.js under pavement.js.
  ['src/fly/nightfield.js', 'src/vendor/opengeo/nightfield.js'],
  // The moving map, which is the same world seen from above.
  ['src/fly/minimap.js', 'src/vendor/opengeo/minimap.js'],
  // What stands on the ground. scenery.js imports trees.js, same rule as
  // sun.js under sky.js. The boxes travel as a directory for the reason the
  // baked nights do: a box that is baked here and not carried over is a city
  // that silently stays flat. They are the heaviest thing in this list —
  // 28 MB and growing by a megabyte or two a city — but nothing is fetched
  // until the aeroplane is near it, so the weight is in the repository and
  // not in the page. scenery/boxes.json is in there and is what
  // scenery.registerAll() reads.
  ['src/fly/trees.js', 'src/vendor/opengeo/trees.js'],
  // The walls of what scenery.js builds, which imports it.
  ['src/fly/facade.js', 'src/vendor/opengeo/facade.js'],
  // Where a lit window goes, shared by scenery.js and the building stream.
  ['src/fly/windowspots.js', 'src/vendor/opengeo/windowspots.js'],
  // The sloping roofs of the same houses: which and where, and the drawing.
  ['src/fly/roofs.js', 'src/vendor/opengeo/roofs.js'],
  ['src/fly/roofmesh.js', 'src/vendor/opengeo/roofmesh.js'],
  ['src/fly/scenery.js', 'src/vendor/opengeo/scenery.js'],
  ['public/scenery/', 'public/scenery/'],
  // The baked night, one file per aerodrome. A directory rather than a list:
  // fields are added by baking them, and a consumer whose nightscape.js finds
  // no file for the field it is at draws nothing and says nothing about it —
  // which is right for an aerodrome nobody has baked and wrong for one that
  // was simply never carried over. So the whole directory travels.
  ['public/fly/nightscape/', 'public/fly/nightscape/'],
  // Plumbing and the one model.
  ['src/base.js', 'src/vendor/base.js'],
  ['public/fly/airliner.glb', 'public/models/airliner.glb'],
];

const STAMP = 'src/vendor/opengeo/sync.json';

const [target, ...flags] = process.argv.slice(2);
if (!target) {
  console.error('gebruik: node scripts/vendor-sync.mjs <pad-naar-consument> [--write] [--force]');
  process.exit(2);
}
const write = flags.includes('--write');
const force = flags.includes('--force');
const here = resolve(process.cwd());
const there = resolve(target);
if (!existsSync(there)) {
  console.error(`niet gevonden: ${there}`);
  process.exit(2);
}

const sha = (buffer) => createHash('sha256').update(buffer).digest('hex').slice(0, 16);
const git = (...args) => execFileSync('git', args, { cwd: here, maxBuffer: 1 << 28 });
const head = git('rev-parse', '--short', 'HEAD').toString().trim();

/**
 * Which commit a consumer's copy came from, when nothing recorded it.
 *
 * The first run of this script meets files that were copied by hand, so there
 * is no stamp to read. Rather than give up and call them "unknown", it walks
 * this file's own history and finds the commit whose version matches — which
 * is both the answer and, usually, reassuring: it names the commit the README
 * over there already claims.
 */
function provenance(source, copy) {
  let log;
  try {
    log = git('log', '--format=%h', '-40', '--', source).toString().trim().split('\n');
  } catch {
    return null;
  }
  for (const commit of log) {
    if (!commit) continue;
    try {
      if (sha(git('show', `${commit}:${source}`)) === sha(copy)) return commit;
    } catch {
      /* the file did not exist in that commit */
    }
  }
  return null;
}

const stampPath = join(there, STAMP);
const stamp = existsSync(stampPath) ? JSON.parse(readFileSync(stampPath, 'utf8')) : { files: {} };

/**
 * A directory entry stands for every file in it.
 *
 * Written with a trailing slash in the list above. Expanded here rather than
 * at the point of use so that everything below — the comparison, the stamp,
 * the "locally edited" guard — goes on working one file at a time.
 */
const expand = (entries) => entries.flatMap(([source, dest]) => {
  if (!source.endsWith('/')) return [[source, dest]];
  const from = join(here, source);
  if (!existsSync(from)) return [];
  return readdirSync(from)
    .filter((name) => !name.startsWith('.'))
    .sort()
    .map((name) => [`${source}${name}`, `${dest}${name}`]);
});

const rows = [];
for (const [source, dest] of expand(PUBLISHED)) {
  const mine = readFileSync(join(here, source));
  const theirPath = join(there, dest);
  const theirs = existsSync(theirPath) ? readFileSync(theirPath) : null;
  const recorded = stamp.files?.[dest] ?? null;
  let state;
  let note = '';
  if (theirs === null) {
    state = 'ontbreekt';
  } else if (sha(theirs) === sha(mine)) {
    state = 'bij';
  } else if (recorded && recorded !== sha(theirs)) {
    // The stamp says what was handed over; this is not it.
    state = 'lokaal gewijzigd';
  } else if (recorded) {
    state = 'verouderd';
  } else {
    // No stamp: ask the history where this copy came from.
    const from = provenance(source, theirs);
    state = from ? 'verouderd' : 'lokaal gewijzigd';
    note = from ? `uit ${from}` : 'herkomst onbekend';
  }
  rows.push({ source, dest, state, note, mine });
}

// A published module whose import is not published does not build over there.
// The comments in the list say so five times; this looks. outlines.js was
// missing until randomlander reported it on 2026-12-28.
const listed = new Set(PUBLISHED.map(([source]) => source));
const missing = [];
for (const source of listed) {
  if (!source.endsWith('.js')) continue;
  const text = readFileSync(join(here, source), 'utf8');
  for (const [, wanted] of text.matchAll(/(?:from|import)\s*\(?\s*['"](\.[^'"]+\.js)['"]/g)) {
    const path = relative(here, resolve(here, dirname(source), wanted));
    if (!listed.has(path)) missing.push(`${source} importeert ${path}, en dat staat niet in PUBLISHED`);
  }
}
if (missing.length) {
  console.error(missing.join('\n'));
  process.exit(2);
}

const width = Math.max(...rows.map((r) => r.dest.length));
for (const row of rows) {
  console.log(`${row.dest.padEnd(width)}  ${row.state}${row.note ? ` (${row.note})` : ''}`);
}

const behind = rows.filter((r) => r.state === 'verouderd' || r.state === 'ontbreekt');
const edited = rows.filter((r) => r.state === 'lokaal gewijzigd');
console.log(
  `\n${rows.length - behind.length - edited.length} bij, ${behind.length} verouderd, ` +
    `${edited.length} lokaal gewijzigd · hier is ${head}`,
);

// The corrections in runwayfixes.json carry a fingerprint of the index they
// were measured against, and one that does not match is dropped in silence:
// new corrections over an old index lose about 12,000 runways.
if (rows.some((r) => r.source === 'public/airports/runwayfixes.json' && r.state !== 'bij')) {
  console.log('\nLet op: runwayfixes.json hoort bij public/airports/index.json van dezelfde commit. Neem die mee,');
  console.log('of bouw opnieuw wat je eruit maakt (randomlander: scripts/build-fields.mjs).');
}

if (!write) {
  if (behind.length) console.log('`--write` kopieert de verouderde bestanden.');
  if (edited.length) {
    console.log('Lokaal gewijzigde bestanden worden nooit overschreven zonder `--force`.');
    console.log('Als die wijziging hier hoort, stuur hem naar opengeo-sim in plaats van hem daar te houden.');
  }
  process.exit(behind.length || edited.length ? 1 : 0);
}

const doing = force ? [...behind, ...edited] : behind;
for (const row of doing) {
  const path = join(there, row.dest);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, row.mine);
  stamp.files[row.dest] = sha(row.mine);
  console.log(`geschreven: ${row.dest}`);
}
for (const row of rows) {
  // Record what is in place now, so that the next run can tell an out-of-date
  // copy from one somebody has edited.
  if (row.state === 'bij') stamp.files[row.dest] = sha(row.mine);
}
stamp.from = 'opengeo-sim (github jorisfalter/opengeo-sim, MIT)';
stamp.commit = head;
stamp.at = new Date().toISOString().slice(0, 10);
writeFileSync(stampPath, `${JSON.stringify(stamp, null, 2)}\n`);
console.log(`\nstempel bijgewerkt: ${STAMP} op ${head}`);
if (edited.length && !force) {
  console.log(`${edited.length} lokaal gewijzigd en overgeslagen.`);
  process.exit(1);
}
