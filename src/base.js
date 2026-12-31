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
 * How long try number `attempt` may be silent: 10, 20, 40 and then 60 s.
 *
 * Longer each time, because giving up on a request that was only slow costs
 * it its place in the queue; a line that slow gets there on a later try.
 */
export const silenceMs = (attempt) => Math.min(60000, 10000 * 2 ** (attempt - 1));

/**
 * One try, read to its end, given up on after `ms` without a single byte.
 *
 * Counted from the last byte and not from the start: a megabyte on a slow
 * line takes long and is not stuck. And counted in ten ticks and not in one
 * timer, because a page that was busy or asleep for all of it did not hear
 * the bytes that came in meanwhile: such a pause is one tick.
 */
async function askOnce(url, fetchImpl, ms, as) {
  const control = new AbortController();
  let quiet = 0;
  let timer;
  const silence = new Promise((_, reject) => {
    timer = setInterval(() => {
      quiet += 1;
      if (quiet < 10) return;
      clearInterval(timer);
      reject(new Error('no answer'));
      control.abort();
    }, ms / 10);
  });
  const heard = async (promise) => {
    const value = await Promise.race([promise, silence]);
    quiet = 0;
    return value;
  };
  try {
    const response = await heard(fetchImpl(url, { signal: control.signal }));
    if (!response.ok) {
      const error = new Error(`HTTP ${response.status}`);
      error.final = ![408, 429].includes(response.status) && response.status < 500;
      throw error;
    }
    if (!response.body) return await heard(response[as]());
    const reader = response.body.getReader();
    const chunks = [];
    for (;;) {
      const { done, value } = await heard(reader.read());
      if (done) break;
      chunks.push(value);
    }
    return await new Response(new Blob(chunks))[as]();
  } finally {
    clearInterval(timer);
  }
}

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
 * a request that nobody answers, which is how a connection dies on a phone
 * and which left the loading screen up for as long as you cared to look at it,
 * and a server that says "not now" (408, 429, 5xx) are tried again, three
 * more times: over about five seconds when it fails, and over two minutes when
 * it is silent. Anything else is an answer and not a
 * failure: a 404, and a body that arrived whole and is not JSON, which is
 * what a host that serves its front page for every missing file sends. A
 * fork without the file is told so at once and is not asked three more times.
 */
export async function fetchData(url, {
  tries = 4, fetchImpl = (...a) => fetch(...a), wait = pause, as = 'json', silent = silenceMs,
} = {}) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await askOnce(url, fetchImpl, silent(attempt), as);
    } catch (error) {
      // `answered` tells the caller which of the two it was: the server said
      // no (asking again later gets the same no), or nothing came through
      // (worth another go once the connection is back).
      const answered = Boolean(error?.final) || error instanceof SyntaxError;
      if (answered || attempt >= tries) {
        if (error && typeof error === 'object') error.answered = answered;
        throw error;
      }
      await wait(retryDelayMs(attempt));
    }
  }
}
