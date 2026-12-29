// The open map tiles, asked for again when a request drops.
//
// Everything outside the baked towns — houses, trees, street lamps, cars,
// skylines, pylons — is read on demand from
// two services that are not ours, and every request to them was made once.
// What one dropped request did:
//
// - The list of what a service has (Overture's releases, OpenFreeMap's
//   TileJSON), the first thing each layer asks for: the layer took the whole
//   service for down and stopped asking for two minutes. A town without
//   houses, or a country without trees, from one lost packet.
// - A tile: a square kilometre or more without its houses or trees for half
//   a minute.
// - A request nobody answers, which is how a connection dies on a phone,
//   never ended at all. Each layer has two or three on the wire at a time,
//   so a few of those and it asked for nothing more.
//
// Not for the roads painted on the ground: Cesium does not draw a piece of
// ground while one of its pictures is still on its way, so a road tile has to
// fail at once. imageryretry.js asks for those again. They get `promptFetch`
// below: one try, and no more than PROMPT_SILENT_MS of silence.
//
// base.js does this for our own files, terrainretry.js for the ground and
// imageryretry.js for the photograph. This one is a drop-in for `fetch`, so
// the readers need not know: they still decide what a 404 means, and still
// stop asking for a while when a service really is down.
//
// No DOM and no Cesium: it runs in the workers, and in Node for
// scripts/test-steadyfetch.mjs.

/** How long to wait before each next try: five tries, over 15 seconds. */
export const WAITS_MS = [400, 1200, 3600, 10000];

// Counted from the last byte that came in, not from the start: a megabyte of
// Lagos on a slow line takes long and is not stuck. As in terrainretry.js.
export const SILENT_MS = 30000;

const aborted = () => new DOMException('aborted', 'AbortError');

/** A pause that ends early, with an AbortError, when the asker gives up. */
function pause(ms, signal) {
  return new Promise((resolve, reject) => {
    const stop = () => { clearTimeout(timer); reject(aborted()); };
    const timer = setTimeout(() => { signal?.removeEventListener('abort', stop); resolve(); }, ms);
    signal?.addEventListener('abort', stop, { once: true });
  });
}

/** One try, body included, so that an answer cut off halfway counts as none. */
async function once(fetchImpl, url, init, silentMs) {
  const outer = init?.signal;
  const control = new AbortController();
  const giveUp = () => control.abort();
  outer?.addEventListener('abort', giveUp, { once: true });
  let timer;
  const heard = () => {
    clearTimeout(timer);
    timer = setTimeout(giveUp, silentMs);
  };
  try {
    heard();
    const response = await fetchImpl(url, { ...init, signal: control.signal });
    const chunks = [];
    if (response.body) {
      const reader = response.body.getReader();
      for (;;) {
        heard();
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
      }
    }
    // 204 and the like may not be given a body, not even an empty one.
    const { status, statusText } = response;
    const type = response.headers.get('content-type');
    return new Response(chunks.length ? new Blob(chunks) : null, {
      status, statusText, headers: type ? { 'content-type': type } : {},
    });
  } finally {
    clearTimeout(timer);
    outer?.removeEventListener('abort', giveUp);
  }
}

/**
 * `fetch`, asked again when the connection fails, falls silent or is cut off
 * halfway, and when the server says it cannot answer now (408, 5xx). Any
 * other status is an answer and is handed back as it is — 429 too: whoever
 * says "too many" should not be asked again within the second, and the
 * layers wait half a minute or more by themselves. After the last try the last
 * answer or error is the caller's.
 *
 * The answer comes back read to its end, with its status and content type.
 */
export function createSteadyFetch({
  fetchImpl = (...a) => fetch(...a), waits = WAITS_MS, silentMs = SILENT_MS, wait = pause,
} = {}) {
  return async (url, init) => {
    const signal = init?.signal;
    for (let attempt = 0; ; attempt += 1) {
      if (signal?.aborted) throw aborted();
      const last = attempt >= waits.length;
      try {
        const response = await once(fetchImpl, url, init, silentMs);
        if (last || (response.status !== 408 && response.status < 500)) return response;
      } catch (error) {
        if (signal?.aborted) throw aborted();
        // Our own limit, not the asker's: say what happened.
        if (last) throw error?.name === 'AbortError' ? new Error('no answer') : error;
      }
      await wait(waits[attempt], signal);
    }
  };
}

/** The one the tile readers use. */
export const steadyFetch = createSteadyFetch();

// How long a painted road may be silent. Short, because its picture on the
// ground waits as long; long enough for a phone on a slow line, where the
// first byte of a tile that does come takes a second or three. Counted from
// the last byte, like SILENT_MS.
export const PROMPT_SILENT_MS = 8000;

/**
 * `fetch` for the roads painted on the ground: asked once, so a failure is
 * known at once, and given up on ("no answer") after PROMPT_SILENT_MS of
 * silence.
 *
 * Plain `fetch` has no such limit, and a request nobody answers is how a
 * connection dies on a phone. Such a tile neither came nor failed, so nothing
 * asked for it again; six of them were all the places roaddrape.js has, and
 * the TileJSON unanswered was every road tile of the visit, also after the
 * connection was back. A request given up on is a failure like any other,
 * and imageryretry.js lays the roads when the service answers again.
 */
export const promptFetch = createSteadyFetch({ waits: [], silentMs: PROMPT_SILENT_MS });
