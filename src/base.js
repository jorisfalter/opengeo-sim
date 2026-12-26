/**
 * Where this copy of the site is served from.
 *
 * Vite fills BASE_URL with "/" by default, and with whatever `--base` says
 * when the site is built for a subdirectory — which is exactly what GitHub
 * Pages hands a fork: `yourname.github.io/opengeo-sim/`. Every runtime fetch
 * of data, scenery or the flight model goes through here, so somebody else's
 * deployment works without editing a single path.
 *
 *     npm run build -- --base=/opengeo-sim/
 */
export const asset = (path) => `${import.meta.env.BASE_URL}${path.replace(/^\/+/, '')}`;

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** How long to wait before try number `attempt + 1`: 0.4 s, 1.2 s, 3.6 s. */
export const retryDelayMs = (attempt) => 400 * 3 ** (attempt - 1);

/**
 * One of this site's own data files, asked for again when the request drops.
 *
 * The airfield index, the surveyed fields and the route table are single
 * requests the whole flight hangs on, and each was made exactly once. On a
 * tablet whose connection hiccups, or in the second a new build is being
 * copied onto the server, one of them comes back reset, as a 502 or cut off
 * halfway — and the page answered with "Could not load the flight: Failed to
 * fetch", or flew on with no airfield anywhere on earth until it was
 * reloaded. Measured by resetting exactly one request in a real browser.
 *
 * So: a connection that fails — before the answer or halfway through it —
 * and a server that says "not now" (408, 429, 5xx) are tried again, three
 * more times, over about five seconds. Anything else is an answer and not a
 * failure: a 404, and a body that arrived whole and is not JSON, which is
 * what a host that serves its front page for every missing file sends. A
 * fork without the file is told so at once and is not asked three more times.
 */
export async function fetchData(url, { tries = 4, fetchImpl = (...a) => fetch(...a), wait = pause, as = 'json' } = {}) {
  for (let attempt = 1; ; attempt += 1) {
    let final = false;
    try {
      const response = await fetchImpl(url);
      if (!response.ok) {
        final = ![408, 429].includes(response.status) && response.status < 500;
        throw new Error(`HTTP ${response.status}`);
      }
      return await response[as]();
    } catch (error) {
      // `answered` tells the caller which of the two it was: the server said
      // no (asking again later gets the same no), or nothing came through
      // (worth another go once the connection is back).
      const answered = final || error instanceof SyntaxError;
      if (answered || attempt >= tries) {
        if (error && typeof error === 'object') error.answered = answered;
        throw error;
      }
      await wait(retryDelayMs(attempt));
    }
  }
}
