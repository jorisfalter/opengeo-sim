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

/** Visibility as metres. The service answers `1.24`, or `"6+"`, in miles. */
function toMetres(visib) {
  if (typeof visib === 'number') return Math.round(visib * 1609.34);
  if (typeof visib === 'string') {
    const plus = visib.includes('+');
    const value = parseFloat(visib.replace('+', ''));
    if (!Number.isFinite(value)) return null;
    return Math.round(value * 1609.34 * (plus ? 1.04 : 1));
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

async function askMetar(lat, lon) {
  const box = [lat - BOX_DEG, lon - BOX_DEG * 1.4, lat + BOX_DEG, lon + BOX_DEG * 1.4]
    .map((value) => value.toFixed(3))
    .join(',');
  const { signal, done } = timeout(FETCH_MS);
  try {
    const response = await fetch(`${METAR}?bbox=${box}&format=json`, { signal });
    // 204 is the service saying there is no station in this box, which is not
    // an error — it is the reason the second source exists.
    if (response.status === 204) return null;
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const text = await response.text();
    if (!text.trim()) return null;
    const rows = JSON.parse(text);
    if (!Array.isArray(rows) || !rows.length) return null;
    const here = { lat, lon };
    const usable = rows
      .map((row) => fromMetar(row, here))
      .filter((report) => report && report.lat !== null && report.distanceM !== null)
      // Freshest first within the same station, nearest first across them.
      .sort((a, b) => a.distanceM - b.distanceM);
    return usable[0] ?? null;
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
  let fetchedAt = -Infinity;
  let busy = false;
  let failed = null;

  const stale = (lat, lon) =>
    !report ||
    Date.now() - fetchedAt > FRESH_MS ||
    (at && metres(at, { lat, lon }) > MOVED_M);

  async function refresh(lat, lon, { force = false } = {}) {
    if (busy || (!force && !stale(lat, lon))) return report;
    busy = true;
    try {
      let next = null;
      try {
        next = await askMetar(lat, lon);
      } catch (error) {
        failed = `METAR: ${error.message}`;
      }
      if (!next) {
        try {
          next = await askModel(lat, lon);
        } catch (error) {
          failed = `${failed ? `${failed}; ` : ''}model: ${error.message}`;
        }
      }
      if (next) {
        report = next;
        at = { lat, lon };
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

  return {
    get report() {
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
    vector(aglM, seconds, { gusts = true } = {}) {
      if (!report || report.windKt === null) return { north: 0, east: 0, down: 0, kt: 0, deg: null };
      const layer = Math.min(1, Math.max(0.45, (Math.max(aglM, 0.5) / 10) ** 0.143));
      const gust = report.gustKt && report.gustKt > report.windKt ? report.gustKt - report.windKt : 0;
      const wobble = gusts ? swell(seconds) : 0;
      const kt = Math.max(0, (report.windKt + gust * Math.max(0, wobble)) * layer);
      // A variable wind has no direction to report, so it is given one that
      // wanders: 40 degrees of swing over a couple of minutes.
      const deg =
        report.windDeg === null
          ? (Math.sin(seconds / 37) * 40 + 360) % 360
          : (report.windDeg + wobble * (gust > 0 ? 6 : 2) + 360) % 360;
      const rad = deg * DEG;
      return { north: -Math.cos(rad) * kt, east: -Math.sin(rad) * kt, down: 0, kt, deg };
    },

    /** Knots to feet a second, for the flight model. */
    KT_PER_FPS,
  };
}
