// The ground, asked for again when it did not arrive.
//
// All the terrain comes from one server that is not ours, and every request
// to it was made exactly once. What one dropped request did:
//
// - layer.json, the list of what the server has: no flight at all. "Could
//   not load the flight", until the page was reloaded by hand.
// - The tile under the start, which is asked for twice: when both failed, an
//   aeroplane at the last height the page knew, which is another field's.
// - A tile of the globe: Cesium writes it off for as long as that piece of
//   ground stays loaded, and draws the coarser tile stretched, under
//   buildings and trees that stand at the real height. If it was one of the
//   two root tiles, half the world was not drawn.
//
// base.js does the same for our own files and imageryretry.js for the
// photograph. This is not imageryretry.js again, because Cesium treats the
// two differently: a photograph that fails must be reported as failed or the
// ground under it is not drawn, whereas a piece of terrain that is still
// under way is what every slow connection has, and Cesium draws the coarser
// ground until it comes.
//
// No Cesium in here, so scripts/test-terrain-retry.mjs can run it in node.

/** How long to wait before the next try, after this many failures. */
export const RETRY_MS = [400, 1200, 3600, 10000, 20000, 30000];
export const waitAfter = (failures) => RETRY_MS[Math.min(failures, RETRY_MS.length) - 1];

// A request nobody answers is the usual way a connection dies on a phone,
// and nothing else here puts a limit on it. Several times what a tile of
// 10 to 70 kB takes on a slow line.
export const SILENT_MS = 30000;
// How often a caller that is waiting for a height is kept waiting before it
// is told there is none: some five seconds.
const SAMPLE_TRIES = 4;
// A tile that fails this often while others do arrive is broken itself.
const STRIKES = 5;
// How many failing tiles are remembered.
const BOOK = 4096;

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The server said no, rather than not now: asking again gets the same no. */
const refused = (error) => {
  const code = error?.statusCode;
  return Number.isFinite(code) && code < 500 && code !== 408 && code !== 429;
};

/** `promise`, or a rejection once nothing has been heard for `ms`; 0 waits for ever. */
function answered(promise, ms) {
  if (!ms) return promise;
  let timer;
  const silence = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('the terrain server does not answer')), ms);
  });
  return Promise.race([promise, silence]).finally(() => clearTimeout(timer));
}

/**
 * Ask until it works. `onWait(failures)` is called before each pause, for a
 * line on the loading screen. After `tries` it is the caller's problem.
 */
export async function persist(ask, {
  tries = 4, onWait, wait = pause, silentMs = SILENT_MS,
} = {}) {
  for (let failures = 1; ; failures += 1) {
    try {
      return await answered(ask(), silentMs);
    } catch (error) {
      if (failures >= tries) throw error;
      onWait?.(failures);
      await wait(waitAfter(failures));
    }
  }
}

/**
 * Makes a terrain provider ask again. Returns the same provider.
 *
 * Two kinds of asker, told apart by whether they bring a Request:
 *
 * - The globe does. Its tile is handed back after the pause marked as
 *   cancelled, which to Cesium means "not now": it asks again by itself if
 *   that ground is still in view, and forgets it if it is not. So this goes
 *   on for as long as an outage lasts, at two requests a minute per tile in
 *   view, and costs nothing for ground that has been left behind.
 * - sampleTerrain does not: somebody is waiting for a height. That is asked
 *   again a few times here and then refused, as before.
 *
 * `cancelledState` is Cesium's RequestState.CANCELLED.
 */
export function retryTerrain(provider, { cancelledState, wait = pause, silentMs = SILENT_MS } = {}) {
  const ask = provider.requestTileGeometry.bind(provider);
  const book = new Map(); // "level/x/y" -> { failures, struck, seen }
  let arrivals = 0;

  async function forGlobe(first, key, request) {
    try {
      // Twice as patient as with one height: a view is a hundred tiles.
      const data = await answered(first, silentMs * 2);
      arrivals += 1;
      book.delete(key);
      return data;
    } catch (error) {
      if (request.state === cancelledState || refused(error)) throw error;
      const page = book.get(key) ?? { failures: 0, struck: 0, seen: arrivals };
      page.failures += 1;
      if (arrivals > page.seen) page.struck += 1;
      page.seen = arrivals;
      book.delete(key); // and back in at the end: the oldest goes first
      book.set(key, page);
      if (book.size > BOOK) book.delete(book.keys().next().value);
      if (page.struck >= STRIKES) throw error;
      // One that never answered still holds a place in Cesium's queue.
      request.cancel?.();
      await wait(waitAfter(page.failures));
      request.state = cancelledState;
      throw error;
    }
  }

  async function forSample(first, x, y, level) {
    let asked = first;
    for (let failures = 1; ; failures += 1) {
      try {
        const data = await answered(asked, silentMs);
        arrivals += 1;
        return data;
      } catch (error) {
        if (failures >= SAMPLE_TRIES || refused(error)) throw error;
        await wait(waitAfter(failures));
        asked = ask(x, y, level);
        if (!asked) throw error;
      }
    }
  }

  provider.requestTileGeometry = (x, y, level, request) => {
    const first = ask(x, y, level, request);
    // Nothing back is Cesium's scheduler being full; it comes round again.
    if (!first) return first;
    return request ? forGlobe(first, `${level}/${x}/${y}`, request) : forSample(first, x, y, level);
  };
  return provider;
}
