// Loading that goes on while nobody is looking.
//
// A browser stops requestAnimationFrame in a tab you cannot see, and Cesium
// asks for its tiles while it draws. So a flight started and left for another
// tab stood still: on 2026-12-29 the page drew one picture in the first 82
// seconds, and the minute of loading began when Joris came back to it.
//
// Timers in such a tab are held to one a second and later one a minute. Those
// of a worker are not, so a worker keeps the beat. It only runs until the
// world is there: after that a hidden tab costs nothing again.

const BEAT_MS = 60;
// The tiles count as in when none has been asked for during this long. The
// town, the roads and the trees come after the ground they stand on.
export const QUIET_MS = 15000;
export const LONGEST_MS = 240000;

const SOURCE = `onmessage = () => setTimeout(() => postMessage(0), ${BEAT_MS});`;
const makeBeat = () => {
  const url = URL.createObjectURL(new Blob([SOURCE], { type: 'text/javascript' }));
  const worker = new Worker(url);
  URL.revokeObjectURL(url);
  return worker;
};

/**
 * @param o.draw    one picture, with the clock standing still
 * @param o.loaded  () => whether everything asked for so far has arrived
 */
export function keepLoading({ draw, loaded, page = document, beat = makeBeat, now = () => performance.now() }) {
  let worker = null;
  let since = 0;
  let quiet = null;
  let pictures = 0;
  const stop = () => {
    worker?.terminate();
    worker = null;
  };
  const tick = () => {
    if (!worker) return;
    if (!page.hidden) { stop(); return; }
    try {
      draw();
      pictures += 1;
    } catch (error) {
      console.warn('loading in the background', error);
      stop();
      return;
    }
    const t = now();
    if (!loaded()) quiet = null; else quiet ??= t;
    if ((quiet !== null && t - quiet > QUIET_MS) || t - since > LONGEST_MS) { stop(); return; }
    // Asked for again only now, so a slow picture never builds up a queue.
    worker.postMessage(0);
  };
  const look = () => {
    if (!page.hidden) { stop(); return; }
    if (worker) return;
    since = now();
    quiet = null;
    try { worker = beat(); } catch { return; } // no workers here: as it was
    worker.onmessage = tick;
    worker.postMessage(0);
  };
  page.addEventListener('visibilitychange', look);
  look();
  return { get running() { return worker !== null; }, get pictures() { return pictures; } };
}
