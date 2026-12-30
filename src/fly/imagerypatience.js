// A photograph nobody answers is given up on.
//
// imageryretry.js is the server that says no: the request fails, Cesium
// draws what lies underneath and the tile is asked for again later. This is
// the server that says nothing. The request is taken and no answer comes,
// which is how a connection dies on a phone and how a national map service
// looks on a bad afternoon, and nothing put a limit on it: Cesium fetches a
// picture with a plain XMLHttpRequest, which waits for as long as the
// browser does.
//
// What that cost is more than those tiles. Cesium keeps twelve requests per
// server (scene.js) and a place is only free again when its request ends.
// Twelve tiles nobody answered were therefore the last that server was ever
// asked for: no photograph on any ground the visit came to afterwards, also
// when the server had long been answering again. Measured before this
// existed (scripts/test-imagery-hang.mjs; the numbers are in
// docs/loading.md).
//
// How it is put right:
//
// - A request that has been silent for `silentMs` is given up on: taken back
//   from Cesium's queue, so its place is free, and reported as failed. To
//   Cesium that is a tile the layer does not have, and it draws the layer
//   underneath, which is what a national photograph's 404 already means.
// - That alone is not enough: each tile would wait out its own limit, twelve
//   at a time, and a field is some hundred tiles. So the server itself can
//   be taken for down, and then everything waiting fails at once and so
//   does everything asked from then on, without the server hearing of it.
// - What takes it down is `trip` tiles that were asked after another had
//   already gone silent, and during whose whole wait the server said nothing
//   to anybody. Not the first silent tiles by themselves: a server that
//   hangs on some tiles and answers the rest fills the queue with the ones
//   it hangs on, and only when those are out of the way can it be heard
//   answering. Tiles asked under that suspicion get `doubtMs` rather than
//   `silentMs`, so a server that is really gone costs the two together.
// - While it is down the server is asked for ONE tile at a time, after 30,
//   60 and then every 120 s: in turn a tile that was turned away while it
//   was down and one that went silent, a different one each time, so that
//   one bad tile cannot stand in for the server. The first answer means it
//   is back: requests go through again, and `onBack` is told.
// - The ground that went without is imageryretry.js's business, as after
//   any other failure: a tile given up on is rejected with `silent` set on
//   the error, so that a national layer can tell it from a 404.
// - An answer is something the server said, a picture or a status. A request
//   that fails without one (no connection at all) is neither silence nor an
//   answer. And what the provider answers by itself, without asking anybody
//   — providers.js hands out a blank tile outside a layer's own ground — is
//   not the server's word either. Cesium writes the address on a request
//   the moment it takes it, so one without an address was never asked. (Not
//   told by how soon the answer is there: on a page that draws a frame a
//   second a real picture can arrive before a timer of zero runs.)
//
// No Cesium in here, so scripts/test-imagery-patience.mjs can run it in node.

/**
 * How long a tile may say nothing. Several times what a photograph of 20 to
 * 200 kB takes on a slow line with a dozen of them on the wire; the terrain
 * gets 30 s for tiles a third the size (terrainretry.js). Counted from the
 * asking, not from the last byte: Cesium's loader does not show its progress.
 */
export const SILENT_MS = 45000;
/**
 * The same for a tile asked after another has just gone silent: a third of
 * it, also where the limit is longer because the server is slower.
 */
export const DOUBT_MS = SILENT_MS / 3;
/**
 * The limit is counted in turns of this long rather than on the wall clock: a
 * page that stood still, a phone back from another app or a tablet busy
 * compiling, loses one turn and not its whole patience, so an answer that
 * came in meanwhile is read before the tile is given up on. Not shorter: each
 * turn ends a frame late, and at seconds a frame 45 turns of one second were
 * minutes.
 */
const TURN_MS = 5000;
/** How many of those take the server for down. */
export const TRIP = 4;
/** How long a server that is down is left alone before each next question. */
export const REST_MS = [30000, 60000, 120000];
// Up for this long, and the next time it is down the rests start again.
const CALM_MS = 120000;
// How many tiles that went without are remembered, of each kind, for the
// questions.
const KEPT = 8;

/** What a tile given up on is rejected with. */
const silence = () => Object.assign(new Error('the photograph server does not answer'), { silent: true });
/** Whether a failure is this module giving up, rather than the server saying no. */
export const wasSilent = (error) => error?.silent === true;

/**
 * Puts a limit on `provider.requestImage`. Returns the provider, with
 * `patience()` on it for the tests and the console: `{ down, silent, probes,
 * waiting }`, and `ownTile(image)` for imageryretry.js.
 *
 * `giveUp(request)` takes a request back from Cesium; `probeRequest()` makes
 * one for a question of our own, so that it can be given up on as well.
 * `onBack()` is called when a server that was down answers again.
 */
export function limitImagery(provider, {
  silentMs = SILENT_MS,
  doubtMs = silentMs / 3,
  trip = TRIP,
  restMs = REST_MS,
  later = (fn, ms) => setTimeout(fn, ms),
  never = (timer) => clearTimeout(timer),
  giveUp = (request) => request?.cancel?.(),
  probeRequest = () => undefined,
  onBack = null,
} = {}) {
  const ask = provider.requestImage.bind(provider);
  const waiting = new Set(); // requests on the wire, each `{ fail }`
  // Tiles that went without, the newest last: the ones nobody answered, and
  // the ones turned away while the server was down. The first are known to
  // be the server's to answer and may be the very tiles it hangs on; the
  // second were never put to it, and may be blank tiles of our own.
  const stuck = [];
  const turnedAway = [];
  const ownTiles = new WeakSet(); // pictures the provider made without asking
  let down = false;
  let heard = 0; // answers from the server, ever
  let inRow = 0; // silent tiles since the last of those
  let against = 0; // and the ones among them that count against the server
  let silent = 0; // silent tiles, ever
  let probes = 0;
  let rests = 0;
  let probing = false;

  const forget = (list, x, y, level) => {
    const at = list.findIndex((t) => t.x === x && t.y === y && t.level === level);
    if (at >= 0) list.splice(at, 1);
  };
  const keep = (list, x, y, level) => {
    forget(list, x, y, level);
    if (list.length >= KEPT) list.shift();
    list.push({ x, y, level });
  };

  function back() {
    heard += 1;
    inRow = 0;
    against = 0;
    if (!down) return;
    down = false;
    later(() => { if (!down) rests = 0; }, CALM_MS);
    onBack?.();
  }

  function rest() {
    later(probe, restMs[Math.min(rests, restMs.length - 1)]);
    rests += 1;
  }

  function wentSilent(counts) {
    silent += 1;
    inRow += 1;
    if (counts) against += 1;
    if (down || against < trip) return;
    down = true;
    // The others were asked in the same seconds and would each wait out
    // their own limit; the ground under them need not.
    for (const each of [...waiting]) each.fail();
    rest();
  }

  /** One request to the server, with the limit on it. */
  function limited(x, y, level, theirs, ours = false) {
    // A caller without a request (imageryretry.js's own question) gets one,
    // or there would be nothing to take back.
    const request = theirs ?? probeRequest();
    const asked = ask(x, y, level, request);
    // Undefined is Cesium's "too many on the wire, ask again".
    if (!asked || typeof asked.then !== 'function') return asked;
    // Read now: a request's address is written before `ask` returns.
    const addressed = request?.url !== undefined;
    return new Promise((resolve, reject) => {
      let open = true;
      const own = request !== undefined && !addressed;
      const doubted = inRow > 0 && !ours;
      const heardThen = heard;
      const entry = {
        fail() {
          if (!open) return;
          open = false;
          never(timer);
          waiting.delete(entry);
          // A question of our own is about a tile that is kept already.
          if (!ours) keep(stuck, x, y, level);
          giveUp(request);
          reject(silence());
        },
      };
      let left = doubted ? doubtMs : silentMs;
      let timer;
      const turn = () => {
        if (!open) return;
        if (left > 0) {
          const ms = Math.min(TURN_MS, left);
          left -= ms;
          timer = later(turn, ms);
          return;
        }
        entry.fail();
        if (!ours) wentSilent(doubted && heard === heardThen);
      };
      turn();
      waiting.add(entry);
      const settle = (spoke, hand, value) => {
        if (!open) return;
        open = false;
        never(timer);
        waiting.delete(entry);
        if (spoke && !own) back();
        else if (own && value && typeof value === 'object') ownTiles.add(value);
        // Answered without the server: no use asking for this one again.
        if (ours && own) forget(turnedAway, x, y, level);
        hand(value);
      };
      asked.then(
        (image) => settle(image !== undefined, resolve, image),
        // A status is the server speaking; a failure without one is the
        // connection, and says nothing about the server either way.
        (error) => settle(Number.isFinite(error?.statusCode), reject, error),
      );
    });
  }

  // The server is down: one tile, to hear whether it still is. In turn one
  // that was turned away and one that went silent, the newest first and
  // round the ones that are kept.
  function probe() {
    if (!down || probing) return;
    probing = true;
    const list = probes % 2 === 0 && turnedAway.length ? turnedAway : stuck;
    const { x, y, level } = list[list.length - 1 - (Math.floor(probes / 2) % list.length)];
    probes += 1;
    let asked;
    try {
      asked = limited(x, y, level, undefined, true);
    } catch (error) {
      asked = Promise.reject(error);
    }
    Promise.resolve(asked).then(() => {}, () => {}).then(() => {
      probing = false;
      // `back()` has run by now if the server spoke.
      if (down) rest();
    });
  }

  provider.requestImage = (x, y, level, request) => {
    if (down) {
      keep(turnedAway, x, y, level);
      return Promise.reject(silence());
    }
    return limited(x, y, level, request);
  };
  /** Whether a picture came from the provider itself: no word of the server's. */
  provider.ownTile = (image) => ownTiles.has(image);
  provider.patience = () => ({ down, silent, probes, waiting: waiting.size });
  return provider;
}
