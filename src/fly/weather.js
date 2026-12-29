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
//    minute. It is asked for cloud in three bands rather than as one
//    percentage, because the band is the cloud's type: see `bandLayers`.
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
// ...but a model report that is only standing in for a station that could not
// be reached is not fresh for ten minutes, it is a gap. Found by photographing
// the same spot over JFK twice: the first frame read the real KJFK four
// kilometres away, the second read "model", and a curl against the same box
// seconds later answered with fourteen stations including KJFK. One timed-out
// request put model weather on the glass for the rest of the flight's next ten
// minutes, and the notice blamed it on there being no station nearby. A minute
// is long enough not to hammer a proxy that caches for two, and short enough
// that a blip does not become the weather.
const RETRY_MS = 60 * 1000;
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
 * What a forecast model's visibility is worth, in metres.
 *
 * A model does not see; it works a visibility out of humidity and cloud
 * water, and below five kilometres that figure is wrong more often than it
 * is right. Measured on 2026-12-26 against the METARs of a thousand
 * aerodromes at the same minute (400 anywhere outside the contiguous US, 600
 * outside Europe and North America): the model said "under 5 km" at 132 of
 * them. At 55 of those the observer was reporting ten kilometres or more, at
 * 19 less than one, and the median was 8 km. Of the 43 places the model put
 * in fog, five had fog.
 *
 * It matters because the model is the weather wherever no station is within
 * 55 km, which is where most of the world's aerodromes are: of the fields
 * with a runway long enough for a tower, half in Asia, two thirds in Africa
 * and South America and three quarters in Oceania (it moves with the hour;
 * `scripts/measure-model-visibility.mjs` counts it and repeats the
 * comparison). One visit in eight there opened on a
 * grey screen with no ground in it, and at two in five of those the real sky
 * was clear.
 *
 * So the model may say mist and may not say fog: its figure is kept from 8 km
 * up and read as 8 km below that, which is the middle of what is actually
 * out there when it says less. Fog is still drawn where somebody has seen it
 * — a station's own observation goes through `toMetres` untouched.
 */
export const MODEL_VIS_FLOOR_M = 8000;
export const modelVisibility = (visM) => (visM === null ? null : Math.max(visM, MODEL_VIS_FLOOR_M));

/**
 * The sky cover in words, for a report that has no layers to list.
 *
 * `OVX` is the one that needs it: it is not a cover but a statement that the
 * sky cannot be seen at all — fog, or snow, with a vertical visibility
 * instead of a ceiling — and it has no base, which is why nothing is drawn
 * for it and why the glass has nothing else to say. Printed raw it reads as
 * a typo for OVC.
 */
export const coverText = (cover) =>
  cover === 'OVX'
    ? 'sky obscured'
    : cover === 'SKC' || cover === 'CLR' || cover === 'CAVOK'
      ? 'clear'
      : (cover ?? '—');

/** A cover percentage as the word a METAR would use for it. */
const coverWord = (pct) =>
  pct === null ? null : pct > 87 ? 'OVC' : pct > 62 ? 'BKN' : pct > 25 ? 'SCT' : pct > 6 ? 'FEW' : 'SKC';

const clampTo = (value, lo, hi) => Math.max(lo, Math.min(hi, value));

/**
 * The base of the lowest cloud, from the thermometer.
 *
 * Espy's rule: the lifting condensation level sits about 400 feet above the
 * ground for every degree Celsius of spread between temperature and dew
 * point. It is the arithmetic a glider pilot does before launching, it is
 * good to a few hundred feet on a convective day, and it is the only honest
 * way to turn a model's "62% low cloud" into a height you can fly up to.
 * Rounded to the hundred feet a METAR would report, and never below 300:
 * below that the spread is saying fog, which is visibility's business and not
 * a cloud layer's.
 */
const espyFt = (tempC, dewC) =>
  tempC === null || dewC === null
    ? null
    : clampTo(Math.round(((tempC - dewC) * 400) / 100) * 100, 300, 8000);

// The middle and high bands get the middle of their own etage rather than a
// base, because a band is all the model is telling us: Open-Meteo's middle
// band is 3 to 8 km and its high band starts at 8. Both are heights above the
// sea turned into feet above the station below, so that cirrus over Innsbruck
// is not put 29,000 ft above a field that is already at 1,900.
const MID_MSL_FT = 14000;
const HIGH_MSL_FT = 29000;

/**
 * Cloud as three layers, from the model's three band percentages.
 *
 * This is the thing a single `cloud_cover` could never say. The bands are
 * fixed by height — low below 3 km, middle 3 to 8, high above 8 — which is
 * the same division the WMO uses for the etages, so cover in the high band is
 * cirrus and cover in the low band is stratus or cumulus. In GFS, DWD, KNMI
 * and ECMWF these are the model's own fields rather than a split of the
 * total; a model that only has a total (MET Nordic) returns nothing here and
 * falls back to the total, as before.
 *
 * What is invented and what is not: the low base is measured, from the spread
 * (see `espyFt`). The other two are the middle of their band, which is a
 * statement about the band. The percentages are all measured. Nothing here
 * claims a thickness.
 */
function bandLayers(current, elevM, tempC, dewC) {
  const elevFt = (elevM ?? 0) / 0.3048;
  const low = num(current.cloud_cover_low);
  const mid = num(current.cloud_cover_mid);
  const high = num(current.cloud_cover_high);
  if (low === null && mid === null && high === null) return [];
  const out = [];
  // The band travels with the layer, because the band is what was asked for.
  // Working it back out of the height would go wrong over a plateau: at La
  // Paz, 13,300 ft up, the middle band starts below the aerodrome and the
  // base has to be clamped, and a clamped height no longer says which band it
  // came from.
  const add = (band, pct, baseFt) => {
    const cover = coverWord(pct);
    if (!cover || cover === 'SKC' || !(baseFt > 0)) return;
    out.push({ cover, baseFt: Math.round(baseFt / 100) * 100, pct: Math.round(pct), band });
  };
  add('low', low, espyFt(tempC, dewC) ?? 3500);
  add('mid', mid, Math.max(4000, MID_MSL_FT - elevFt));
  add('high', high, Math.max(10000, HIGH_MSL_FT - elevFt));
  return out;
}

// How hard it falls, in millimetres an hour, per hour-long METAR code. These
// are the middles of the usual ranges rather than measurements: a METAR says
// what is falling and how hard in one of three steps, never a rate.
const PRECIP_MMH = { DZ: 0.3, RA: 2.5, SN: 1.2, SG: 0.8, IC: 0.2, PL: 2, GR: 12, GS: 5, UP: 1 };
const FROZEN = new Set(['SN', 'SG', 'IC', 'PL', 'GR', 'GS']);

/**
 * What is falling, from a METAR's present-weather group.
 *
 * `-RA` is light rain, `+SHRA` a heavy shower, `VCSH` a shower somewhere else
 * — and that last one matters, because something in the vicinity is not
 * landing on your windscreen. The intensity steps are the standard ones: a
 * minus is about a third of moderate, a plus three or four times it.
 */
function fromWx(wx) {
  const text = String(wx ?? '').toUpperCase();
  if (!text.trim()) return { mmH: 0, frozen: false, wx: '' };
  let mmH = 0;
  let frozen = false;
  for (const group of text.split(/\s+/)) {
    // In the vicinity: reported, not happening here.
    if (group.startsWith('VC')) continue;
    const light = group.includes('-');
    const heavy = group.includes('+');
    const bare = group.replace(/[-+]/g, '');
    for (const code of Object.keys(PRECIP_MMH)) {
      if (!bare.includes(code)) continue;
      const rate = PRECIP_MMH[code] * (heavy ? 3.5 : light ? 0.35 : 1);
      // A shower is heavier than the same code in steady rain.
      mmH = Math.max(mmH, bare.includes('SH') ? rate * 1.4 : rate);
      if (FROZEN.has(code)) frozen = true;
    }
  }
  return { mmH: Math.round(mmH * 10) / 10, frozen, wx: text.trim() };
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
  const precip = fromWx(row.wxString);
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
    // What is falling, for the windscreen. A station says this and a model
    // only has a rate, so both end up as millimetres an hour.
    precipMmH: precip.mmH,
    frozen: precip.frozen,
    wx: precip.wx,
    raw: row.rawOb ?? '',
  };
}

function fromModel(data, where) {
  const current = data?.current;
  if (!current) return null;
  const windKt = num(current.wind_speed_10m);
  if (windKt === null) return null;
  const cover = num(current.cloud_cover);
  const tempC = num(current.temperature_2m);
  const dewC = num(current.dew_point_2m);
  const layers = bandLayers(current, num(data.elevation), tempC, dewC);
  // `precipitation` is the millimetres in the hour up to now, which for a
  // current value is near enough a rate; snowfall arrives in centimetres.
  const rain = num(current.precipitation) ?? 0;
  const snow = num(current.snowfall) ?? 0;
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
    tempC,
    dewC,
    visM: modelVisibility(num(current.visibility)),
    cover: coverWord(cover),
    // Three bands, each with the base its own etage gives it. A model that
    // has only a total cover returns nothing here and the sky falls back to
    // one deck at a plausible height, which is what this used to do for every
    // model report: honest, and the same grey cumulus every time.
    cloudsFt: layers,
    fltCat: null,
    precipMmH: snow > 0 ? Math.max(rain, snow * 7) : rain,
    frozen: snow > 0,
    wx: '',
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
    'temperature_2m,dew_point_2m,cloud_cover,cloud_cover_low,cloud_cover_mid,' +
    'cloud_cover_high,visibility,precipitation,snowfall&wind_speed_unit=kn';
  const { signal, done } = timeout(FETCH_MS);
  try {
    const response = await fetch(OPEN_METEO + query, { signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return fromModel(await response.json(), { lat, lon });
  } finally {
    done();
  }
}

/**
 * How much of the wind at a height above the ground is the free air's, 0–1.
 *
 * Under 200 m it is all the station's: that is the air a windsock and a
 * landing are in, and a model's wind must never be what moves the aeroplane
 * over the threshold of a field that has an observation. By 1,000 m the
 * ground has let go. Smooth in between, so a climb goes through no step.
 */
export const FREE_FROM_M = 200;
export const FREE_FULL_M = 1000;
export function freeShare(aglM) {
  const t = Math.min(1, Math.max(0, (aglM - FREE_FROM_M) / (FREE_FULL_M - FREE_FROM_M)));
  return t * t * (3 - 2 * t);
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
 * One observation near a point, for a caller that has no weather module yet.
 *
 * The start needs the wind before the aeroplane is placed — which runway it
 * is on depends on it — and that is a hundred lines and a loading screen
 * before `createWeather` exists. So this asks the same question of the same
 * service and returns the nearest station's report, or null for every way it
 * can go wrong: no station in the box, the service down, the request timed
 * out. Null is a usable answer; it means line up the way the index lists the
 * runways, which is what the simulator did before there was any wind at all.
 *
 * It costs nothing twice: `/metar` is proxied with a two-minute cache, so the
 * module's own first fetch a moment later is served out of it.
 *
 * And it is on a short clock of its own. `FETCH_MS` is twelve seconds, which
 * is the right patience for a weather module that has a whole flight to get
 * an answer in; it is the wrong patience for a loading screen. Four seconds
 * is longer than this request has ever taken and short enough that a service
 * having a bad afternoon costs the start nothing but its old behaviour. The
 * request itself is left to finish into the proxy's cache.
 */
export async function observationNear(lat, lon, ms = 4000) {
  let timer = null;
  try {
    const waited = new Promise((resolve) => {
      timer = setTimeout(() => resolve(null), ms);
    });
    const rows = await Promise.race([askMetar({ lat, lon }), waited]);
    return rows?.[0] ?? null;
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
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
export function createWeather({ onNotice, say = windText } = {}) {
  let report = null;
  let at = null; // where that report was fetched for
  let nearby = []; // every station the last query found, nearest first
  // The station the pilot asked for, if any. Pinning one moves the query to
  // it as well as the choice, so that it keeps being found after you have
  // flown out of the box the aeroplane's own position would draw.
  let pinned = null;
  let fetchedAt = -Infinity;
  // When the last attempt was made, as opposed to when one last succeeded.
  // The difference is the whole of the bug below: `fetchedAt` only moves when
  // a report is adopted, so with both sources down nothing moves at all.
  let triedAt = -Infinity;
  let busy = false;
  let failed = null;
  // Why there is no station in the report: the request failed (a string), or
  // the service genuinely answered that the box is empty (null). The two look
  // identical on the glass and must not be treated the same.
  let metarTrouble = null;

  const stale = (lat, lon) => {
    if (!report) return true;
    // Nothing is asked more often than once a minute, whatever the reason.
    // Every clause below is anchored on `fetchedAt`, which moves only when a
    // report is *adopted*, and there are two ways for nothing to be adopted:
    // both sources failing, and a pinned station that has gone quiet (a pin
    // deliberately refuses to put a model under the station's name). In both
    // cases the clause that fired stays true, and the caller is a five-second
    // tick — 24 requests to each source per minute, for ever, plus a notice
    // on the glass each time. Measured in review, on a harness with the real
    // tick: 48 requests per two minutes of flight. The pinned half of that
    // was there before any of this; anchoring on the attempt fixes both.
    if (Date.now() - triedAt < RETRY_MS) return false;
    return (
      Date.now() - fetchedAt > FRESH_MS ||
      // A model report that is only here because the station could not be
      // reached gets asked again a minute later, not ten.
      (report.source !== 'metar' && metarTrouble && Date.now() - fetchedAt > RETRY_MS) ||
      // Moving matters only while the weather is following the aeroplane. With
      // a station pinned, the aeroplane flying away from it is the point, not a
      // reason to go and ask again every five seconds.
      (!pinned && at && metres(at, { lat, lon }) > MOVED_M)
    );
  };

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
      // An aerodrome with no station of its own, pinned from the panel: the
      // model for that spot, asked again on the same clock as a station.
      if (pinned?.model) {
        try {
          next = await askModel(pinned.lat, pinned.lon);
          if (next) next.place = pinned.station;
        } catch (error) {
          failed = `model: ${error.message}`;
        }
        if (next) {
          report = next;
          at = centre;
          fetchedAt = Date.now();
          failed = null;
        }
        return report;
      }
      try {
        const rows = await askMetar(centre, { lat, lon });
        // An empty answer is the service saying the box holds no station,
        // which is a fact about the place and keeps for ten minutes. A throw
        // is a fact about the network and keeps for one.
        metarTrouble = null;
        if (rows.length) {
          nearby = rows;
          next = choose(rows, prefer);
        }
      } catch (error) {
        failed = `METAR: ${error.message}`;
        // Both the retry clause and the notice test this for truthiness, so a
        // throw with an empty message would quietly restore the exact bug
        // this commit is about: fresh for ten minutes under "no station
        // nearby". Nothing throws blank today; this is a lock, not a patch.
        metarTrouble = error.message || 'request failed';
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
            ? `Weather: ${next.station} ${say(next)}, Q${Math.round(next.qnhHpa ?? 0)}`
            : metarTrouble
              ? `Weather: no observation through (${metarTrouble}) — forecast model for now, ${say(next)}`
              : `Weather: no station nearby — forecast model, ${say(next)}`,
        );
      } else if (failed) {
        onNotice?.(`No weather: ${failed}`);
      }
      return report;
    } finally {
      busy = false;
      triedAt = Date.now();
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
  // How much of the wind is the forecast's wind at height (aloft.js) rather
  // than the station's carried upwards: none up to FREE_FROM_M above the
  // ground, all of it from FREE_FULL_M. It follows the height with a lag,
  // because the height is the one above the ground under the aeroplane and a
  // ridge passing two hundred metres below would otherwise swap fifty knots
  // of free air for the valley's eight and back within a second.
  // The lag is for ground that moves under an aeroplane that is flying, and
  // for nothing else: on the runway there is no free air whatever happened a
  // second ago, and a height that changes by more than FREE_JUMP_M between
  // two frames is the aeroplane having been put somewhere else.
  let free = 0;
  let freeAgl = null;
  let hadAloft = false;
  const FREE_TAU = 10; // seconds
  const FREE_GROUND_M = 30;
  const FREE_JUMP_M = 200;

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
    /**
     * Take the weather for an aerodrome, whether or not it reports any.
     *
     * The stations in the panel are the ones round the aeroplane, and the
     * field you are flying to is often not one of them: a grass strip has no
     * METAR, and one a hundred kilometres ahead is outside the box. So this
     * asks round the field itself. Its own observation if it has one; if not,
     * the forecast model for exactly that spot, labelled as a model and with
     * the field's name on it, because "no station within 50 km" would be the
     * wrong sentence about a place with three of them nearby.
     */
    async useField(field, from) {
      if (!field) return report;
      const ident = String(field.ident).toUpperCase();
      let rows = [];
      try {
        rows = await askMetar({ lat: field.lat, lon: field.lon }, from ?? field);
      } catch {
        rows = [];
      }
      const own = rows.find((row) => row.station === ident);
      if (own) {
        if (!nearby.some((row) => row.station === ident)) {
          nearby = [...nearby, own].sort((a, b) => a.distanceM - b.distanceM);
        }
        pinned = { station: ident, lat: own.lat, lon: own.lon };
        report = own;
        at = { lat: own.lat, lon: own.lon };
        fetchedAt = Date.now();
        return report;
      }
      try {
        const model = await askModel(field.lat, field.lon);
        if (!model) return report;
        model.place = ident;
        pinned = { station: ident, lat: field.lat, lon: field.lon, model: true };
        report = model;
        at = { lat: field.lat, lon: field.lon };
        fetchedAt = Date.now();
        failed = null;
      } catch (error) {
        failed = `model: ${error.message}`;
      }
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
    /**
     * Why this is not a station's observation: a message when the request for
     * one failed, null when the service answered that there is no station in
     * the box. `failure` cannot say it, because adopting the model clears it.
     */
    get metarTrouble() {
      return report && report.source !== 'metar' ? metarTrouble : null;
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
     *
     * `kt` and `deg` are the steady wind at that height, gusts in and bumps
     * out: what a wind readout in the aeroplane shows.
     */
    vector(aglM, seconds, { gusts = true, turbulence = true, dt = 0, aloft = null } = {}) {
      if (!report || report.windKt === null) {
        turbKt = 0;
        free = 0;
        freeAgl = null;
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
      let kt = Math.max(0, (report.windKt + gust * Math.max(0, wobble)) * layer);
      // A variable wind has no direction to report, so it is given one that
      // wanders: 40 degrees of swing over a couple of minutes.
      let deg =
        report.windDeg === null
          ? (Math.sin(seconds / 37) * 40 + 360) % 360
          : (report.windDeg + veer + wobble * (gust > 0 ? 6 : 2) + 360) % 360;
      const rad = deg * DEG;
      let north = -Math.cos(rad) * kt;
      let east = -Math.sin(rad) * kt;
      // Above the boundary layer the station has nothing more to say, and the
      // caller may know what the forecast has there (`aloft`: the velocity of
      // the air at this height, north and east in knots). The two are mixed
      // as velocities, so the station's gusts fade out with its wind. Without
      // `aloft` nothing here changes anything.
      const wanted = aloft ? freeShare(aglM) : 0;
      // The first answer is a step as well; aloft.js's createEase lets it in.
      const moved = !hadAloft || freeAgl === null || Math.abs(aglM - freeAgl) > FREE_JUMP_M;
      freeAgl = aglM;
      hadAloft = Boolean(aloft);
      free =
        dt > 0 && !moved && aglM > FREE_GROUND_M
          ? free + (wanted - free) * (1 - Math.exp(-dt / FREE_TAU))
          : wanted;
      if (aloft && free > 0) {
        north += (aloft.north - north) * free;
        east += (aloft.east - east) * free;
        kt = Math.hypot(north, east);
        if (kt > 0.01) deg = (Math.atan2(-east, -north) / DEG + 360) % 360;
      }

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
        north: north + gustN,
        east: east + gustE,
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
