// Overpass client shared by the ride and airport builders.
//
// The public instances answer 429 or 504 whenever they are busy, and
// overpass.osm.ch only carries Switzerland, so an empty result counts as a
// failure too. Responses are cached on disk: the corridors do not change from
// one build to the next, and it keeps the load off someone else's server.
import { writeFile, readFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';

const MIRRORS = [
  'https://overpass-api.de/api/interpreter',
  'https://lz4.overpass-api.de/api/interpreter',
  'https://z.overpass-api.de/api/interpreter',
];
const ATTEMPTS = 6;
const RETRY_WAIT = 15000;
const USER_AGENT = 'trainconnections-builder/0.1';

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/**
 * `allowEmpty` matters for per-country queries: a country with no railway at
 * all is a valid answer, not a failed request. Without it Burundi and Rwanda
 * look like server errors forever.
 */
export async function fetchOverpass(query, { allowEmpty = false } = {}) {
  let lastError;
  for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
    for (const endpoint of MIRRORS) {
      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'User-Agent': USER_AGENT,
          },
          body: new URLSearchParams({ data: query }),
        });
        const text = await res.text();
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = JSON.parse(text);
        if (!json.elements?.length && !allowEmpty) throw new Error('empty result');
        return json;
      } catch (error) {
        lastError = new Error(`${endpoint} -> ${error.message}`);
        console.warn(`    overpass ${endpoint}: ${error.message}`);
      }
    }
    if (attempt < ATTEMPTS - 1) {
      console.warn(`    all mirrors failed, retrying in ${RETRY_WAIT / 1000}s`);
      await sleep(RETRY_WAIT);
    }
  }
  throw lastError;
}

/**
 * The same answer again, unless a different question is being asked.
 *
 * The cache used to be keyed on the path alone and never looked at the query
 * it was holding. That is fine while the question never changes and silently
 * wrong the moment it does: move a box's corner, or raise a floor, and the
 * builder reads back the answer to the *old* question, filters it against the
 * new one, writes a plausible file and reports success. `build-scenery.mjs`
 * had already been bitten by it once — Delhi's floor went from 20 to 14 after
 * a measurement — and patched it by putting the floor in the file name, which
 * fixes that one query and no other. Found again by review when two San
 * Francisco boxes turned out to overlap and the fix was to move an edge.
 *
 * So the question is written down next to the answer and compared. A cache
 * from before this change has no `.query` beside it, and the first version of
 * this stamped it with the *current* question — which does not trust it once,
 * it certifies it for ever. The case that breaks is the one the feature is
 * for: if the first build after this change is also the build whose question
 * changed, the old answer is used, the new strip is silently missing, and the
 * stamp makes every later re-bake a legitimate-looking cache hit that
 * reproduces the same wrong file. Only `--refresh` escapes, and
 * `build-nightscape.mjs` never passes one. Found by review.
 *
 * It is stamped with a sentinel instead, which no query can equal, so an
 * unverified cache is re-fetched exactly once — and only for a box somebody
 * actually re-bakes. That is the honest price: a cached answer whose question
 * was never written down cannot be known to match, and the alternative is a
 * builder that lies cheaply.
 */
const UNVERIFIED = '<cache van voor 2026-12-06, vraag onbekend>';
export async function cachedOverpass(query, cachePath, refresh = false, options = {}) {
  const askPath = `${cachePath}.query`;
  if (!refresh) {
    try {
      const cached = JSON.parse(await readFile(cachePath, 'utf8'));
      let asked = null;
      try {
        asked = await readFile(askPath, 'utf8');
      } catch {
        // An older cache, from before the question was written down. Stamp it
        // as unverified so that this branch is taken once and once only, and
        // fall through to the mismatch below.
        await writeFile(askPath, UNVERIFIED);
        asked = UNVERIFIED;
      }
      if (asked !== query) {
        console.log(
          asked === UNVERIFIED
            ? `    cache ${cachePath} is van voor de vraagcontrole — eenmalig opnieuw ophalen`
            : `    cache ${cachePath} is het antwoord op een andere vraag — opnieuw ophalen`,
        );
      } else {
        console.log(`    cache ${cachePath} (${cached.elements.length} elements)`);
        return cached;
      }
    } catch {
      // no usable cache, fetch below
    }
  }
  const data = await fetchOverpass(query, options);
  await mkdir(dirname(cachePath), { recursive: true });
  await writeFile(cachePath, JSON.stringify(data));
  await writeFile(askPath, query);
  console.log(`    fetched and cached in ${cachePath}`);
  return data;
}
