// A black box, for the questions that can only be answered afterwards.
//
// "kan je mijn vorige vluchten eigenlijk zien" — until this, no. Nothing was
// kept anywhere: close the tab and the flight had never happened, so a report
// like "my aeroplane jumped on a runway" could only be chased by trying to
// make it happen again, at the right field, in the right aeroplane, with
// somebody watching.
//
// This keeps thirty seconds of flight in memory at five samples a second and
// throws it away continuously. When something happens that should not — a
// bounce off a runway, a thump through the gear, the ground moving under a
// parked aeroplane — those thirty seconds are posted to the server, where
// they land in a log file. Nothing is sent while the flight is ordinary.
//
// What goes in a sample is flight state and nothing else: where the aeroplane
// is, how fast, which way up, and what the ground under it is doing. No
// identity, no account, no browser fingerprint. The session id is a random
// number made fresh on every page load, and exists only so that two bursts
// from the same flight can be read together.

const HZ = 5;
const SECONDS = 30;
const DEPTH = HZ * SECONDS;
// After a burst, hold off: a bounce is usually three bounces, and three
// copies of overlapping windows say nothing the first did not.
const COOLDOWN_MS = 20000;
// A flight that never trips anything should still leave a line, so that a
// field nobody has flown from can be told from a field nobody had trouble at.
const HEARTBEAT_MS = 120000;
const ENDPOINT = '/log';

const round = (value, places = 0) => {
  if (!Number.isFinite(value)) return null;
  const f = 10 ** places;
  return Math.round(value * f) / f;
};

/**
 * @param {object} options
 * @param {string} options.build     which build this is, so a fixed bug stays fixed
 * @param {string} options.aircraft  type id
 * @param {string} options.where     what the flight started from
 */
/** Frame times in ms: the usual one, the slow ones, the worst, and how many hitched. */
export function smoothness(frames, air = null) {
  if (!frames.length) return {};
  const sorted = [...frames].sort((a, b) => a - b);
  const at = (part) => Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * part))]);
  const usual = at(0.5);
  return {
    ms: usual, ms95: at(0.95), msMax: Math.round(sorted[sorted.length - 1]),
    hitches: sorted.filter((ms) => ms > Math.max(50, usual * 2.5)).length, frames: sorted.length, air,
  };
}

export function createRecorder({ build = '', aircraft = '', where = '' } = {}) {
  // crypto.randomUUID is not on every browser this has to run on; the id only
  // has to be unlikely to collide with another tab of the same person.
  const session = Math.random().toString(36).slice(2, 10);
  const ring = [];
  let at = 0;
  let last = 0;
  let sentAt = -Infinity;
  const frames = [];
  let beatAt = 0;
  let prevGround = null;
  let prevAgl = null;
  let armed = false;
  let sends = 0;

  const post = (body) => {
    // A burst that fires as the tab closes still has to get out, which is
    // what sendBeacon is for; fetch with keepalive is the fallback for
    // browsers that refuse a beacon with a JSON type.
    const text = JSON.stringify(body);
    try {
      if (navigator.sendBeacon?.(ENDPOINT, new Blob([text], { type: 'application/json' }))) return;
    } catch {
      /* fall through */
    }
    fetch(ENDPOINT, { method: 'POST', body: text, keepalive: true, headers: { 'Content-Type': 'application/json' } }).catch(
      () => {},
    );
  };

  const window30 = () => {
    // The ring in order, oldest first.
    const out = [];
    for (let i = 0; i < ring.length; i += 1) out.push(ring[(at + i) % ring.length]);
    return out;
  };

  const flush = (why, extra = {}) => {
    const now = performance.now();
    if (now - sentAt < COOLDOWN_MS) return;
    sentAt = now;
    sends += 1;
    post({
      v: 1,
      session,
      build,
      aircraft,
      where,
      why,
      at: new Date().toISOString(),
      // Column names, so a line in the log can be read without this file.
      cols: ['t', 'lat', 'lon', 'altFt', 'aglFt', 'kias', 'vsFpm', 'pitch', 'bank', 'hdg', 'g', 'thr', 'gnd'],
      rows: window30(),
      ...extra,
    });
  };

  return {
    get sends() {
      return sends;
    },

    /** Say what the flight is, once, so the bursts have something to hang on. */
    begin(extra = {}) {
      post({ v: 1, session, build, aircraft, where, why: 'start', at: new Date().toISOString(), ...extra });
      armed = true;
    },

    /**
     * One frame. Cheap enough to call every frame: it only keeps a sample
     * five times a second and only looks for trouble when it does.
     *
     * @param {object} a       the aeroplane
     * @param {object} context altFt/aglFt as the glass reads them, plus ground
     */
    update(a, { altFt = 0, aglFt = 0, groundM = null, throttle = 0, paused = false, frameMs = 0, air = null, pixels = null } = {}) {
      if (!armed || paused) return;
      // How smooth it was, for the heartbeat: "it judders" is a question
      // about the machine it happened on, and no server here has that one.
      if (frameMs > 0 && frames.length < 20000) frames.push(frameMs);
      const now = performance.now();
      if (now - last < 1000 / HZ) return;
      const dt = (now - last) / 1000;
      last = now;

      const row = [
        round(now / 1000, 1),
        round(a.lat, 6),
        round(a.lon, 6),
        round(altFt),
        round(aglFt, 1),
        round(a.kias, 1),
        round(a.vs ? a.vs * 196.85 : 0),
        round((a.pitch ?? 0) * 57.2958, 1),
        round((a.bank ?? 0) * 57.2958, 1),
        round(((a.heading ?? 0) * 57.2958 + 360) % 360),
        round(a.gLoad, 2),
        round(throttle, 2),
        round(groundM, 2),
      ];
      if (ring.length < DEPTH) ring.push(row);
      else {
        ring[at] = row;
        at = (at + 1) % DEPTH;
      }

      // --- what counts as trouble ------------------------------------------
      //
      // All three of these are about the ground, because the ground is where
      // this simulator's bugs have been: a runway that is not where the index
      // says, terrain that is lumpy under a taxiway, a landing that bounces
      // off a mesh edge.
      const low = aglFt < 30;
      if (low && prevAgl !== null && dt > 0) {
        // An aeroplane that gains height on the ground without the speed to
        // fly. Three metres a second of climb below forty knots is not a
        // take-off; it is the ground pushing.
        const climbFps = ((aglFt - prevAgl) / dt) * 1;
        if (climbFps > 10 && (a.kias ?? 0) < 45) {
          flush('jump', { detail: `+${round(climbFps)} ft/s agl at ${round(a.kias)} kt` });
        }
      }
      // A thump through the gear. 2.5 g on the wheels is a heavy landing;
      // anything past that at taxi speed is the terrain.
      if (low && (a.gLoad ?? 1) > 2.5) {
        flush('thump', { detail: `${round(a.gLoad, 2)} g at ${round(aglFt, 1)} ft agl, ${round(a.kias)} kt` });
      }
      // The ground itself moving under a slow aeroplane. The terrain mesh is
      // 30 m worldwide, so a step here is the mesh and not the aerodrome.
      if (groundM !== null && prevGround !== null && (a.kias ?? 0) < 60) {
        const step = Math.abs(groundM - prevGround);
        if (step > 1.2) flush('terrain-step', { detail: `${round(step, 2)} m in ${round(dt, 2)} s at ${round(a.kias)} kt` });
      }
      prevAgl = aglFt;
      prevGround = groundM;

      if (now - beatAt > HEARTBEAT_MS) {
        beatAt = now;
        post({
          v: 1,
          session,
          build,
          aircraft,
          where,
          why: 'mark',
          at: new Date().toISOString(),
          lat: round(a.lat, 4),
          lon: round(a.lon, 4),
          altFt: round(altFt),
          kias: round(a.kias),
          ...smoothness(frames, air),
          pixels: round(pixels, 2),
        });
        frames.length = 0;
      }
    },

    /** Something worth a burst that this module cannot see for itself. */
    note(why, detail) {
      flush(why, detail === undefined ? {} : { detail });
    },
  };
}
