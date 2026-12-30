// The photograph on the ground, asked for again when it did not arrive.
//
// Cesium asks an imagery provider for a tile once. If that request fails the
// tile is marked failed, the ground there is drawn from whichever ancestor
// did arrive — or from nothing — and nothing asks again for as long as that
// piece of ground stays loaded. For a national photograph that is the right
// behaviour: a 404 there means "not our country" and the layer underneath
// shows through. For the global layer underneath everything it is not. Every
// tile of it exists, so a failure is the connection or the server, and the
// one request is all the ground ever gets.
//
// Measured before this existed (scripts/test-imagery.mjs, Nairobi, the
// Sentinel-2 server unreachable for the first 20 s of the visit): 90 tiles
// failed, and 45 s after the connection was back all 90 were still failed —
// a runway on bare dark globe for as long as you stayed. The same thing
// happens in the air to every tile first asked for inside a tunnel or a wifi
// hand-over: a square of blurred ground that never sharpens.
//
// How it is put right:
//
// - A failure is still a failure to Cesium. Holding the tile back instead
//   was tried first and is worse: a piece of ground with a layer that is
//   neither loaded nor failed is not drawn at all, so an outage at the start
//   took the runway away with the photograph.
// - While tiles are owed, the server is asked for ONE of them at a time,
//   after 1, 2, 4, 8, 15 and then every 30 s, for as long as it takes. A
//   dropped connection fails in milliseconds; asking for every tile again
//   for as long as it lasts would be thousands of requests a minute at a
//   server that is already in trouble.
// - The first answer — to that probe, or to any ordinary request — means the
//   server is back, and the layer is reloaded: the hook Cesium gives a
//   provider whose pictures have changed. It lays new tiles under the old
//   and swaps them when they have arrived, so nothing blinks, and since
//   these tiles are cacheable for a week the ones that did arrive come out
//   of the browser's cache. Only what failed goes to the server.
// - A tile that fails again while others arrive is that tile's own fault.
//   After `strikes` of those it is no longer a reason to reload.
// - Reloads are spaced out (0.4, 5, 15, 30, 60 s) while failures keep
//   coming, so a connection that drops one request in ten cannot turn this
//   into a loop.
//
// No Cesium in here, so scripts/test-imagery-retry.mjs can run it in node.

export const PROBE_MS = [1000, 2000, 4000, 8000, 15000, 30000];
export const RELOAD_MS = [400, 5000, 15000, 30000, 60000];
// This long after a reload, the next one is a first one again.
const CALM_MS = 120000;
// How many tiles the strike count is remembered for.
const BOOK = 4096;

/**
 * Watch `provider.requestImage` and reload the layer once the server answers
 * again after tiles failed. Returns the provider, with `retried()` (probes
 * sent), `reloads()` and `owed()` (failed tiles not yet made good) on it for
 * the tests, and `answered()` to say the server has been heard.
 *
 * `cancelled(request)` says whether Cesium withdrew the request itself; that
 * is not a failure and Cesium asks again on its own. `owes(error)` says
 * whether a failure is one to make good: on a national photograph a 404 is
 * "not our country" and only a tile nobody answered (imagerypatience.js) is
 * owed. `own(image)` says whether the provider made a picture itself, without
 * asking: that tile is settled, but it does not mean the server is up.
 */
export function retryImagery(provider, {
  later = (fn, ms) => setTimeout(fn, ms),
  now = () => Date.now(),
  cancelled = () => false,
  owes = () => true,
  own = () => false,
  reload = () => provider._reload?.(),
  probeMs = PROBE_MS,
  reloadMs = RELOAD_MS,
  strikes = 3,
} = {}) {
  const ask = provider.requestImage.bind(provider);
  const book = new Map(); // "level/x/y" -> { x, y, level, seen, struck, probes }
  const owed = new Set(); // keys that failed since the last reload
  let answers = 0; // every tile that ever arrived; "the server is up" is this moving
  let probes = 0;
  let reloads = 0;
  let step = 0;
  let timer = false;
  let probing = false;
  let reloadDue = false;
  let reloadStep = 0;
  let lastReload = -Infinity;

  function failed(x, y, level) {
    const key = `${level}/${x}/${y}`;
    let page = book.get(key);
    if (page) {
      // Somebody else got an answer since this tile last failed, and this
      // tile still did not: a strike against the tile, not the server.
      if (answers > page.seen) page.struck += 1;
      book.delete(key); // and back in at the end: the newest is last
    } else {
      page = { key, x, y, level, struck: 0, probes: 0 };
      if (book.size >= BOOK) book.delete(book.keys().next().value);
    }
    page.seen = answers;
    book.set(key, page);
    if (page.struck < strikes) {
      owed.add(key);
      schedule();
    }
  }

  function arrived(key) {
    answers += 1;
    owed.delete(key);
    if (owed.size) up();
  }

  // The server answered while tiles are owed.
  function up() {
    step = 0;
    if (reloadDue) return;
    reloadDue = true;
    if (now() - lastReload > CALM_MS) reloadStep = 0;
    later(() => {
      reloadDue = false;
      if (!owed.size) return;
      // Everything is asked for again by the reload; what fails again comes
      // back in through `failed`, what nobody wants any more is forgotten.
      owed.clear();
      reloads += 1;
      reloadStep += 1;
      lastReload = now();
      reload();
    }, reloadMs[Math.min(reloadStep, reloadMs.length - 1)]);
  }

  // Nothing is known to answer: one owed tile is asked for, the one asked
  // least often so far and of those the newest, so that a single bad tile
  // cannot stand in for the server.
  function probe() {
    timer = false;
    if (probing || reloadDue || !owed.size) return;
    let page = null;
    for (const key of owed) {
      const each = book.get(key);
      if (!each) owed.delete(key); // its page fell out of a full book
      else if (!page || each.probes <= page.probes) page = each;
    }
    if (!page) return;
    page.probes += 1;
    probes += 1;
    probing = true;
    let asked;
    try {
      // No Request object: the throttle is for Cesium's own queue.
      asked = Promise.resolve(ask(page.x, page.y, page.level));
    } catch (error) {
      asked = Promise.reject(error);
    }
    asked.then(
      (image) => {
        if (!own(image)) return image !== undefined;
        owed.delete(page.key);
        return false;
      },
      (error) => {
        // The server spoke, and what it said is not a failure to make good:
        // a 404 on a national photograph. This tile is settled.
        if (!Number.isFinite(error?.statusCode) || owes(error)) return false;
        owed.delete(page.key);
        return true;
      },
    ).then((ok) => {
      probing = false;
      if (ok) {
        // The picture itself is not used: Cesium has this tile down as
        // failed. It is in the browser's cache now, and the reload reads it.
        answers += 1;
        if (owed.size) up();
      } else {
        step += 1;
        schedule();
      }
    });
  }

  function schedule() {
    if (timer || probing || reloadDue || !owed.size) return;
    timer = true;
    later(probe, probeMs[Math.min(step, probeMs.length - 1)]);
  }

  provider.requestImage = (x, y, level, request) => {
    const asked = ask(x, y, level, request);
    if (!asked) return asked;
    return asked.then(
      (image) => {
        if (image === undefined) failed(x, y, level);
        else if (own(image)) owed.delete(`${level}/${x}/${y}`);
        else arrived(`${level}/${x}/${y}`);
        return image;
      },
      (error) => {
        if (!cancelled(request) && owes(error)) failed(x, y, level);
        throw error;
      },
    );
  };
  // For whoever hears the server answer before this does: imagerypatience.js
  // asks a server it took for down, and need not wait for the next probe here.
  provider.answered = () => {
    answers += 1;
    if (owed.size) up();
  };
  provider.retried = () => probes;
  provider.reloads = () => reloads;
  provider.owed = () => owed.size;
  return provider;
}
