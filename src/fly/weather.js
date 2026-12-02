// The weather that is actually out there, right now.
//
// Until this, the air was always still and always 1013. Which is a decision,
// not a default: a simulator with no wind is one where the runway you take
// never matters, the approach is always the same, and a crosswind landing —
// the one thing that makes landing a skill rather than a procedure — cannot
// happen. So the weather comes from the two services that will answer a
// browser about a point on the earth, and it goes into the flight model
// rather than only onto the glass.
//
// Two sources, in this order:
//
// 1. **METAR**, from aviationweather.gov, which is the aerodrome's own
//    observation: wind at ten metres, QNH, temperature, dew point, cloud
//    bases, visibility, as measured at the field half an hour ago at worst.
//    It sends no `Access-Control-Allow-Origin` — checked with an `Origin`
//    header, not without one, because a plain curl shows no CORS header on
//    services that do send one — so it is proxied on our own origin at
//    `/metar` with a two-minute cache.
// 2. **Open-Meteo**, which is a forecast model rather than an observation,
//    for everywhere a METAR station is not: the bbox query returns 204 over
//    an empty patch of Corsica, and that 204 is the signal to fall back. CORS
//    is open (`access-control-allow-origin: *`), no key, 600 requests a
//    minute.
//
// What it does **not** do is pretend. A model wind over a field with no
// station says so — the panel prints "model" instead of a station name — and
// the whole thing has a switch, because wind that arrives without being asked
// for changes how an aeroplane behaves and that must never be a surprise.

const METAR = '/metar';
const OPEN_METEO = 'https://api.open-meteo.com/v1/forecast';
// How wide to cast the net for a station. Half a degree of latitude is 55 km,
// which at the seven-station answer around Chambéry was already more stations
// than are useful; much wider and the nearest station is in another valley
// with another wind.
const BOX_DEG = 0.55;
// A METAR is issued twice an hour, and the proxy caches for two minutes. Ten
// minutes between asks is therefore never stale by more than one observation
// and costs six requests an hour per flight.
const FRESH_MS = 10 * 60 * 1000;
// ...unless you have gone somewhere else. Forty kilometres is about the
// distance over which the wind can honestly be called the same.
const MOVED_M = 40000;
const FETCH_MS = 12000;

const M_PER_DEG = 111320;
const KT_PER_FPS = 1 / 1.68781;
const DEG = Math.PI / 180;

const metres = (a, b) =>
  Math.hypot(
    (a.lat - b.lat) * M_PER_DEG,
    (a.lon - b.lon) * M_PER_DEG * Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180),
  );

const num = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null);

/** A pressure that may arrive in hectopascals or in inches of mercury. */
function toHpa(value) {
  const n = num(value);
  if (n === null) return null;
  if (n > 500) return n; // 1027
  if (n > 25 && n < 35) return n * 33.8639; // 30.33 inHg
  if (n > 2500 && n < 3200) return (n / 100) * 33.8639; // 3033, hundredths
  return null;
}

/**
 * Visibility as metres. The service answers `1.24`, or `"6+"`, in miles.
 *
 * The plus is the whole point of the second case: "6+" does not mean 9,656
 * metres, it means the observer stopped counting at six statute miles
 * because everything beyond it was visible. Reading it as a measurement put
 * a grey wash over a clear morning in the Alps. Forty kilometres is what a
 * day like that actually looks like.
 */
const CLEAR_M = 40000;
function toMetres(visib) {
  if (typeof visib === 'number') return Math.round(visib * 1609.34);
  if (typeof visib === 'string') {
    const plus = visib.includes('+');
    const value = parseFloat(visib.replace('+', ''));
    if (!Number.isFinite(value)) return null;
    return plus ? CLEAR_M : Math.round(value * 1609.34);
  }
  return null;
}

/**
 * One station's observation, as this file wants it.
 *
 * `windDeg` is null for a variable wind, which is a real thing a METAR says
 * (`VRB02KT`) and not a missing value: below about three knots the direction
 * is not a number, and the model below drifts it rather than inventing one.
 */
function fromMetar(row, where) {
  const windKt = num(row.wspd);
  if (windKt === null) return null;
  const dir = typeof row.wdir === 'number' ? row.wdir : null;
  return {
    source: 'metar',
    station: String(row.icaoId ?? '').toUpperCase(),
    name: String(row.name ?? '').replace(/,\s*[A-Z]{2},\s*[A-Z]{2}$/, ''),
    lat: num(row.lat),
    lon: num(row.lon),
    elevM: num(row.elev),
    distanceM: row.lat !== undefined && where ? metres({ lat: row.lat, lon: row.lon }, where) : null,
    obsAt: row.reportTime ? Date.parse(row.reportTime) : null,
    windDeg: dir === null ? null : ((dir % 360) + 360) % 360,
    windKt,
    gustKt: num(row.wgst),
    qnhHpa: toHpa(row.altim),
    tempC: num(row.temp),
    dewC: num(row.dewp),
    visM: toMetres(row.visib),
    cover: row.cover ?? null,
    cloudsFt: Array.isArray(row.clouds)
      ? row.clouds
          .filter((layer) => num(layer.base) !== null)
          .map((layer) => ({ cover: layer.cover ?? '', baseFt: layer.base }))
      : [],
    fltCat: row.fltCat ?? null,
    raw: row.rawOb ?? '',
  };
}

function fromModel(data, where) {
  const current = data?.current;
  if (!current) return null;
  const windKt = num(current.wind_speed_10m);
  if (windKt === null) return null;
  const cover = num(current.cloud_cover);
  return {
    source: 'model',
    station: null,
    name: 'forecast model',
    lat: num(data.latitude),
    lon: num(data.longitude),
    elevM: num(data.elevation),
    distanceM: 0,
    obsAt: current.time ? Date.parse(`${current.time}:00Z`) : Date.now(),
    windDeg: num(current.wind_direction_10m),
    windKt,
    gustKt: num(current.wind_gusts_10m),
    qnhHpa: toHpa(current.pressure_msl),
    tempC: num(current.temperature_2m),
    dewC: num(current.dew_point_2m),
    visM: num(current.visibility),
    // A percentage is not a cloud layer, and inventing a base from one would
    // be making things up. The cover word is honest; the height is left out.
    cover: cover === null ? null : cover > 87 ? 'OVC' : cover > 62 ? 'BKN' : cover > 25 ? 'SCT' : cover > 6 ? 'FEW' : 'SKC',
    cloudsFt: [],
    fltCat: null,
    raw: '',
    where,
  };
}

const timeout = (ms) => {
  const control = new AbortController();
  const timer = setTimeout(() => control.abort(), ms);
  return { signal: control.signal, done: () => clearTimeout(timer) };
};

/**
 * Every station in a box, nearest the aeroplane first.
 *
 * The box is drawn round `centre` and the distances are measured from `from`,
 * and those are two different places whenever the pilot has pinned the
 * weather to a particular aerodrome: the query has to go where that station
 * is, and the panel has to say how far away from *you* it is.
 *
 * All of them are kept rather than only the nearest, because the nearest is
 * not always the one you want. Lined up at Nice with Cannes twenty-five
 * kilometres down the coast, both are in the box, and which of the two is
 * the aerodrome you are actually flying at is a question this file cannot
 * answer — so it hands both up and lets the panel ask.
 */
async function askMetar(centre, from = centre) {
  const box = [
    centre.lat - BOX_DEG,
    centre.lon - BOX_DEG * 1.4,
    centre.lat + BOX_DEG,
    centre.lon + BOX_DEG * 1.4,
  ]
    .map((value) => value.toFixed(3))
    .join(',');
  const { signal, done } = timeout(FETCH_MS);
  try {
    const response = await fetch(`${METAR}?bbox=${box}&format=json`, { signal });
    // 204 is the service saying there is no station in this box, which is not
    // an error — it is the reason the second source exists.
    if (response.status === 204) return [];
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const text = await response.text();
    if (!text.trim()) return [];
    const rows = JSON.parse(text);
    if (!Array.isArray(rows) || !rows.length) return [];
    return rows
      .map((row) => fromMetar(row, from))
      .filter((report) => report && report.lat !== null && report.distanceM !== null)
      // Freshest first within the same station, nearest first across them.
      .sort((a, b) => a.distanceM - b.distanceM);
  } finally {
    done();
  }
}

async function askModel(lat, lon) {
  const query =
    `?latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}` +
    '&current=wind_speed_10m,wind_direction_10m,wind_gusts_10m,pressure_msl,' +
    'temperature_2m,dew_point_2m,cloud_cover,visibility&wind_speed_unit=kn';
  const { signal, done } = timeout(FETCH_MS);
  try {
    const response = await fetch(OPEN_METEO + query, { signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return fromModel(await response.json(), { lat, lon });
  } finally {
    done();
  }
}

/** ISA temperature at a height, in Celsius. */
export const isaC = (altM) => 15 - 0.0065 * altM;

/**
 * Where the wind is relative to a runway.
 *
 * Head is positive into the nose, cross is positive from the right, both in
 * knots. This is the whole content of an ATC runway choice and of half of
 * what makes a landing hard, and it is four lines of trigonometry.
 */
export function components(report, courseDeg) {
  if (!report || report.windKt === null) return { head: 0, cross: 0, side: '' };
  const kt = report.windKt;
  if (report.windDeg === null) return { head: 0, cross: 0, side: '', variable: true };
  const off = (report.windDeg - courseDeg) * DEG;
  const cross = -kt * Math.sin(off);
  return {
    head: kt * Math.cos(off),
    cross: Math.abs(cross),
    // Which cheek the wind is on, which is the thing a pilot says out loud.
    side: Math.abs(cross) < 0.5 ? '' : cross > 0 ? 'left' : 'right',
  };
}

/** `17008KT`, or `VRB02KT`, or `calm`. */
export function windText(report) {
  if (!report) return 'no wind information';
  if (report.windKt < 1) return 'calm';
  const dir = report.windDeg === null ? 'variable' : `${String(Math.round(report.windDeg)).padStart(3, '0')}°`;
  const gust = report.gustKt && report.gustKt > report.windKt + 1 ? ` gusting ${Math.round(report.gustKt)}` : '';
  return `${dir} ${Math.round(report.windKt)} kt${gust}`;
}

/**
 * The weather, kept fresh, with a wind model hanging off it.
 *
 * The wind model is three things on top of the one number the observation
 * gives, and each of them is there because its absence was wrong:
 *
 * - **A boundary layer.** A METAR wind is measured at ten metres. Applied
 *   whole to a parked aeroplane it is blowing at wheel height, where in
 *   reality the ground has taken most of it; the usual power law with an
 *   exponent of 0.143 over open country gives 72% of it at a metre, which is
 *   what a windsock at the threshold is telling you.
 * - **Gusts.** `wgst` is the highest of the last ten minutes, not a second
 *   wind. Two sine waves at incommensurable periods walk the speed between
 *   the steady value and the gust, and swing the direction a few degrees with
 *   it, which is what makes holding a centreline work rather than aim.
 * - **An off-switch**, and the switch is off until asked. Nothing about how
 *   the aeroplane flies may change without the pilot having said so.
 */
export function createWeather({ onNotice } = {}) {
  let report = null;
  let at = null; // where that report was fetched for
  let nearby = []; // every station the last query found, nearest first
  // The station the pilot asked for, if any. Pinning one moves the query to
  // it as well as the choice, so that it keeps being found after you have
  // flown out of the box the aeroplane's own position would draw.
  let pinned = null;
  let fetchedAt = -Infinity;
  let busy = false;
  let failed = null;

  const stale = (lat, lon) =>
    !report ||
    Date.now() - fetchedAt > FRESH_MS ||
    // Moving matters only while the weather is following the aeroplane. With
    // a station pinned, the aeroplane flying away from it is the point, not a
    // reason to go and ask again every five seconds.
    (!pinned && at && metres(at, { lat, lon }) > MOVED_M);

  /**
   * Which of the stations in the box this report should come from.
   *
   * A pin wins; then the aerodrome the panel is about, which is the fix for
   * the thing that looked like a bug — on the ground at Nice with Cannes
   * nearer to where the fetch happened, the ATIS was Cannes'. An aerodrome
   * with its own observation should be read from its own observation. Failing
   * both, the nearest, which is what it always did.
   */
  const choose = (rows, prefer) => {
    const wanted = (pinned?.station ?? prefer ?? '').toUpperCase();
    return (wanted && rows.find((row) => row.station === wanted)) || rows[0] || null;
  };

  async function refresh(lat, lon, { force = false, prefer = null } = {}) {
    if (busy || (!force && !stale(lat, lon))) return report;
    busy = true;
    const centre = pinned ? { lat: pinned.lat, lon: pinned.lon } : { lat, lon };
    try {
      let next = null;
      try {
        const rows = await askMetar(centre, { lat, lon });
        if (rows.length) {
          nearby = rows;
          next = choose(rows, prefer);
        }
      } catch (error) {
        failed = `METAR: ${error.message}`;
      }
      // A pinned station that has gone quiet is not a reason to put a forecast
      // model on the glass under its name.
      if (!next && !pinned) {
        nearby = [];
        try {
          next = await askModel(lat, lon);
        } catch (error) {
          failed = `${failed ? `${failed}; ` : ''}model: ${error.message}`;
        }
      }
      if (next) {
        report = next;
        at = centre;
        fetchedAt = Date.now();
        failed = null;
        onNotice?.(
          next.source === 'metar'
            ? `Weather: ${next.station} ${windText(next)}, Q${Math.round(next.qnhHpa ?? 0)}`
            : `Weather: no station nearby — forecast model, ${windText(next)}`,
        );
      } else if (failed) {
        onNotice?.(`No weather: ${failed}`);
      }
      return report;
    } finally {
      busy = false;
    }
  }

  // Gust shape. Two periods that do not divide into each other, so the sum
  // never repeats on any timescale a flight notices.
  const swell = (t) => (Math.sin(t / 7.3) + Math.sin(t / 3.1) * 0.6) / 1.6;

  // Turbulence, as three first-order filtered random walks — one per axis.
  //
  // White noise added to the wind every frame is not turbulence; it is a
  // rattle, and at sixty frames a second an aeroplane simply averages it
  // away. Real turbulence has a timescale: an eddy a hundred metres across
  // goes past a light aircraft in a couple of seconds, and that is what you
  // feel. So each axis is a value that decays towards zero with a time
  // constant and is kicked by noise at every step, which gives a spectrum
  // with the energy in the right place and costs three multiplies.
  const bump = { u: 0, v: 0, w: 0 };
  const TURB_TAU = 2.6; // seconds for an eddy to pass
  let turbKt = 0;

  /**
   * How rough it is, in knots of root-mean-square gust.
   *
   * Mechanical turbulence over the ground goes with the wind speed, and the
   * difference between the steady wind and the gust figure is the
   * observation's own statement about how ragged that wind is. Both fade out
   * with height: above about five thousand feet the air a METAR describes is
   * no longer the air you are in.
   */
  const roughness = (aglM) => {
    if (!report || report.windKt === null) return 0;
    const spread = report.gustKt && report.gustKt > report.windKt ? report.gustKt - report.windKt : 0;
    const ground = Math.max(0, 1 - Math.max(0, aglM - 150) / 1500);
    return (0.09 * report.windKt + 0.25 * spread) * ground;
  };

  return {
    get report() {
      return report;
    },
    /** Every station the last query found, nearest the aeroplane first. */
    get nearby() {
      return nearby;
    },
    /** The station the pilot pinned, or null while it follows the aeroplane. */
    get pinned() {
      return pinned?.station ?? null;
    },
    /**
     * Take the weather from one station and keep taking it from there.
     *
     * Only a station the last query actually returned, so this cannot invent
     * an aerodrome; and the swap is immediate, because the observation is
     * already in hand and making the pilot wait for a round trip to see the
     * answer to a button they pressed is how a control stops feeling like one.
     */
    use(icao) {
      const found = nearby.find((row) => row.station === String(icao).toUpperCase());
      if (!found) return report;
      pinned = { station: found.station, lat: found.lat, lon: found.lon };
      report = found;
      at = { lat: found.lat, lon: found.lon };
      fetchedAt = Date.now();
      return report;
    },
    /** Back to whichever station the aeroplane is nearest. */
    auto() {
      pinned = null;
      fetchedAt = -Infinity;
      return report;
    },
    get failure() {
      return failed;
    },
    get busy() {
      return busy;
    },
    refresh,

    /**
     * The wind at a height, in knots, as north/east/down.
     *
     * Sign convention: a wind *from* 360 moves the air *towards* 180, so the
     * north component of its velocity is negative. Getting this backwards
     * gives an aeroplane that takes off downwind and lands long, and it looks
     * entirely plausible on the glass.
     */
    vector(aglM, seconds, { gusts = true, turbulence = true, dt = 0 } = {}) {
      if (!report || report.windKt === null) {
        turbKt = 0;
        return { north: 0, east: 0, down: 0, kt: 0, deg: null, turbKt: 0 };
      }
      // The profile through the boundary layer. The reported wind is at ten
      // metres; the power law with an exponent of 0.143 is the standard one
      // for open country, and it is let run up to the gradient height — six
      // hundred metres — where the ground has stopped mattering and the wind
      // is about 1.8 times what the windsock shows. Coming down final through
      // that is a real shear and the aeroplane will need the thrust for it.
      const height = Math.max(aglM, 0.5);
      const layer = Math.min((Math.min(height, 600) / 10) ** 0.143, 1.9);
      // And it veers with height, clockwise, for the same reason it does in
      // the northern hemisphere: friction backs the surface wind out of the
      // gradient wind by about twenty degrees over land.
      const veer = 20 * Math.min(1, height / 600);
      const gust = report.gustKt && report.gustKt > report.windKt ? report.gustKt - report.windKt : 0;
      const wobble = gusts ? swell(seconds) : 0;
      const kt = Math.max(0, (report.windKt + gust * Math.max(0, wobble)) * layer);
      // A variable wind has no direction to report, so it is given one that
      // wanders: 40 degrees of swing over a couple of minutes.
      const deg =
        report.windDeg === null
          ? (Math.sin(seconds / 37) * 40 + 360) % 360
          : (report.windDeg + veer + wobble * (gust > 0 ? 6 : 2) + 360) % 360;
      const rad = deg * DEG;

      // The bumps, on top of the wind rather than instead of it.
      let gustN = 0;
      let gustE = 0;
      let gustD = 0;
      // How rough it is is a fact about the weather, not about who asked:
      // reporting zero because this particular call wanted the steady wind
      // made the glass say "smooth" for as long as a measuring script was
      // running.
      turbKt = roughness(aglM);
      const sigma = turbulence ? turbKt : 0;
      if (sigma > 0.01 && dt > 0) {
        const decay = Math.exp(-Math.min(dt, 0.5) / TURB_TAU);
        const kick = Math.sqrt(1 - decay * decay);
        // Three uniforms added together is near enough a normal; the sum
        // minus 1.5 has a standard deviation of exactly 0.5, so doubling it
        // makes this unit variance — which is what lets `sigma` below be
        // read as knots rms rather than as a dial. Measured before the
        // scaling was fixed: the module claimed 0.99 kt rms and the flight
        // model saw 0.35.
        const noise = () => (Math.random() + Math.random() + Math.random() - 1.5) * 2;
        bump.u = bump.u * decay + noise() * kick;
        bump.v = bump.v * decay + noise() * kick;
        bump.w = bump.w * decay + noise() * kick;
        gustN = bump.u * sigma;
        gustE = bump.v * sigma;
        // The vertical component is about two thirds of the horizontal in
        // the real spectrum near the ground, and it is the one you feel.
        gustD = bump.w * sigma * 0.65;
      }

      return {
        north: -Math.cos(rad) * kt + gustN,
        east: -Math.sin(rad) * kt + gustE,
        down: gustD,
        kt,
        deg,
        turbKt: sigma,
      };
    },

    /** How rough it is right now, in knots rms, for the glass. */
    get turbulenceKt() {
      return turbKt;
    },

    /** Knots to feet a second, for the flight model. */
    KT_PER_FPS,
  };
}
