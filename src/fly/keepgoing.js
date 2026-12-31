// One thing going wrong is not the end of the flight.
//
// Three things used to end it, each for good and none with a way on:
//
// - An exception anywhere in the frame loop. The next frame was asked for on
//   the loop's last line, so it was never asked for: the aeroplane hung in the
//   air, the controls were dead and the world behind it went on being drawn.
// - An exception while Cesium draws. Cesium stops drawing until the page is
//   reloaded and puts a stack trace over the picture.
// - The graphics context taken away, which is what a tablet or a phone does to
//   a page that was in the background, and a laptop when its driver restarts.
//   Every texture and program is gone. Cesium cannot make them again.
//
// The first two are mostly about one frame: a value that was not there yet.
// So the loop goes on with the next frame, and Cesium is started again. What
// does not pass is told to the visitor with a button that loads the page
// again with the aeroplane where it was.
//
// No Cesium and no document in here, so scripts/test-keepgoing.mjs can run it
// in node.

// How long the frame loop may fail, with the flight standing still, before it
// is called stuck. A loop that fails after the aeroplane has been moved is
// not: a flight without its map is better than no flight.
export const STUCK_MS = 4000;
// Pictures in a row that may fail before drawing is given up, and how long
// Cesium is left alone before each next one.
export const DRAW_WAITS_MS = [0, 300, 900, 2700];

/** Says each thing once: a fault that comes back every frame is one line. */
function saidOnce(report) {
  const said = new Set();
  return (what, error) => {
    const line = `${what}: ${error?.message ?? error}`;
    if (said.has(line) || said.size > 50) return;
    said.add(line);
    report(what, error);
  };
}

/**
 * The frame loop: `frame(now)` every time the browser draws, whatever the
 * last one did.
 *
 * `progress()` is a number that rises while the flight goes on, and `idle()`
 * whether it is standing still because it was asked to. `onStuck` is called
 * once, when nothing has moved for STUCK_MS of failing frames.
 */
export function createLoop({
  frame, progress, idle = () => false, onStuck,
  next = (f) => requestAnimationFrame(f), report = (...a) => console.error(...a),
}) {
  const say = saidOnce(report);
  let since = null; // when the failing began
  let reached = 0; // and how far the flight had come
  let stuck = false;
  function turn(now) {
    next(turn);
    try {
      frame(now);
      since = null;
    } catch (error) {
      say('frame', error);
      const at = progress();
      if (since === null || at !== reached || idle()) {
        since = now;
        reached = at;
      } else if (!stuck && now - since > STUCK_MS) {
        stuck = true;
        onStuck(error);
      }
    }
  }
  return { start: () => next(turn) };
}

/**
 * Drawing, started again after a failure.
 *
 * `failed(error)` when a picture could not be drawn, `drew()` when one could.
 * `check(running)`, once a frame, is for the failure Cesium does not report:
 * its loop has ended and nobody here is about to start it. `restart(done)` has
 * to set it going again and then call `done`. `onLost(kind)` is called once:
 * 'drawing' when the pictures keep failing, or the kind `lost` was told.
 */
export function createRedraw({
  restart, onLost, wait = (f, ms) => setTimeout(f, ms), report = (...a) => console.error(...a),
}) {
  const say = saidOnce(report);
  let failures = 0;
  let waiting = false;
  let over = false;
  const lost = (kind) => {
    if (over) return;
    over = true;
    onLost(kind);
  };
  const failed = (error) => {
    if (over || waiting) return;
    say('drawing', error);
    if (failures >= DRAW_WAITS_MS.length) {
      lost('drawing');
      return;
    }
    waiting = true;
    const ms = DRAW_WAITS_MS[failures];
    failures += 1;
    wait(() => { if (!over) restart(() => { waiting = false; }); }, ms);
  };
  return {
    get over() { return over; },
    // Cesium says so after a failed picture as well: that one does not count.
    drew() { if (!waiting) failures = 0; },
    check(running) { if (!running) failed(new Error('Cesium stopped drawing')); },
    lost,
    failed,
  };
}

// Loading takes a while and the aeroplane arrives without flaps, so it is
// given this much air under it, and is not put back slower than it can fly.
const LEAST_AGL_M = 300;
const START_KEYS = ['start', 'from', 'gate'];
const PLACE_KEYS = ['lat', 'lon', 'alt', 'hdg', 'speed'];

/**
 * The address that puts the aeroplane back where it was.
 *
 * `at` is where: `{ lat, lon, mslM, aglM, headingDeg, kias, leastKias,
 * onGround, field }`, with `field` the airfield it is standing on, if any.
 * Without a usable position the address is left as it is, which starts the
 * same flight again. On the ground that is also the answer while it stands at
 * the field it began at; at another one the flight begins there.
 */
export function resumeAddress(href, at) {
  const url = new URL(href);
  const q = url.searchParams;
  if (!at || ![at.lat, at.lon, at.mslM, at.headingDeg].every(Number.isFinite)) return url.toString();
  if (at.onGround) {
    if (!at.field || q.get('start')?.toLowerCase() === at.field.toLowerCase()) return url.toString();
    for (const key of [...START_KEYS, ...PLACE_KEYS]) q.delete(key);
    q.set('start', at.field);
    return url.toString();
  }
  for (const key of START_KEYS) q.delete(key);
  const lift = Number.isFinite(at.aglM) ? Math.max(0, LEAST_AGL_M - at.aglM) : 0;
  q.set('lat', at.lat.toFixed(5));
  q.set('lon', at.lon.toFixed(5));
  q.set('alt', String(Math.round(at.mslM + lift)));
  q.set('hdg', String(Math.round(((at.headingDeg % 360) + 360) % 360)));
  q.set('speed', String(Math.round(Math.max(at.kias || 0, at.leastKias || 0))));
  return url.toString();
}

/** What the card says. */
export function describeStop(kind, { flying }) {
  return {
    title: kind === 'graphics' ? 'The picture stopped' : 'The flight stopped',
    what: kind === 'graphics'
      ? 'Your device took the graphics away from this page. That happens when it is short of memory, or after the page was in the background.'
      : 'Something in the simulator went wrong and it could not go on by itself.',
    advice: flying
      ? 'The page has to load again. You will be back in the air at the same place, with the wheels up and the autopilot off.'
      : 'The page has to load again.',
    again: flying ? 'Carry on from here' : 'Load again',
  };
}
