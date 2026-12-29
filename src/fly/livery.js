// Whose aeroplane it is, seen from the holding point.
//
// The field's traffic comes out of a timetable, so the aeroplane that taxis
// past is KLM at Schiphol one time in three and Ryanair at Dublin one in two
// — and until this file it was painted in one of eight schemes that belonged
// to nobody, chosen by a hash, so KLM could be orange and easyJet green. The
// radio said who it was and the paint said somebody else.
//
// An airline is recognised across an apron by very little: the colour of the
// fin, of the engines, and whether the fuselage is white. That is three or
// four colours an airline, written down below for the ones that fly most of
// the world's flights. No logos, no lettering: the colours are what three
// hundred metres of apron lets through anyway.
//
// The models are the two scripts/build-liners.mjs writes, the jet and the
// propeller airliner, and their paint is four materials: `skin` (the fuselage above the windows' belt, tailplane and
// pylons), `belly`, `paint` (fin and tail cone) and `paint2` (nacelles and
// winglets). A colour scheme is those four base colours and nothing else, so
// a new scheme is the same file with four numbers changed in its JSON chunk:
// `repaint` does that on the bytes, and the browser keeps one copy an
// airline. Nothing is added to the download: an airline not listed here is
// drawn from the eight files as before.

// fuselage, fin, engines and winglets, belly. An empty place is the plain
// aeroplane: white skin, white engines, grey belly. A white fin is written
// out, because every airline here has one colour it is known by.
const W = '#f1f2f3';
const RED = '#cf1c2c';
const NAVY = '#12295c';
const BLUE = '#1c4f9e';
const SILVER = '#c6cacf';
const PLAIN_ENGINES = '#e6e8ea';
// prettier-ignore
const AIRLINES = {
  // North America
  AAL: [SILVER, '#1f4e8f', SILVER], DAL: ['', '#0b2265', '#0b2265', '#0b2265'], UAL: ['', '#0a3a8c', '#0a3a8c'],
  SWA: ['#304cb2', '#304cb2', '#304cb2', '#d5152e'], JBU: ['', '#00205b', '#00338d'],
  ASA: ['', '#01426a', ''], NKS: ['#ffe600', '#ffe600', '#ffe600', '#ffe600'], FFT: ['', '#006643', ''],
  AAY: ['', '#02569b', '#02569b'],
  HAL: ['', '#4c2a85', ''], SCX: ['', '#00447c', ''], KAP: ['', '#0a3a82', ''], ACA: ['', '#1c1c1c', ''],
  WJA: ['', '#0c2340', ''], TSC: ['', '#0b3a82', ''], POE: ['', '#0a2240', ''],
  CAV: ['', BLUE, ''], AMX: ['', '#0b2343', '', '#0b2343'], VOI: ['', '#2a2a2a', '#a3238e'], CMP: ['', '#003a70', ''],
  // South America
  TAM: ['', '#e4002b', '#e4002b'], GLO: ['', '#ff6a13', '#ff6a13'], AZU: ['', '#003a70', '#003a70', '#003a70'],
  AVA: ['', '#da291c', ''], LAN: ['', '#1b2a6b', '', '#1b2a6b'], ARG: ['', '#6cace4', ''],
  // Europe
  RYR: ['', '#073590', '#073590'], EZY: ['', '#ff6600', '#ff6600'], DLH: ['', '#05164d', '', '#b4b8bf'],
  AFR: ['', '#002157', ''], BAW: ['', '#0c2a6b', '#0c2340', '#0c2340'], KLM: ['#00a1de', '#00a1de', W, '#dfe3e6'],
  THY: ['', '#c8102e', ''], NAX: ['', '#1c2b39', '#d81939'],
  SAS: ['#e6e4df', '#2b3087', '#d2202e'], WIF: ['', '#00a14b', '#00a14b'], TVF: ['', '#00a651', ''], TRA: ['', '#00a651', ''],
  WZZ: ['', '#c6007e', '#c6007e'],
  VLG: ['', '#ffcc00', ''], IBE: ['', '#d7192d', ''], AEA: ['', '#0066b3', '#0066b3'], VOE: ['', '#b5124a', ''],
  PGT: ['', '#f6c900', ''], AEE: ['', '#0c2c5a', ''], OAL: ['', '#0b3a82', ''], EXS: ['', '#e1001a', '#e1001a'],
  TOM: ['#8ccfee', '#8ccfee', '#8ccfee'], HLX: ['', '#70cbf4', '#70cbf4'],
  CFG: ['', '#ffb300', ''], SWR: ['', '#e2001a', ''], AUA: ['', '#e2001a', ''], TAP: ['', '#cc0c2f', ''],
  FIN: ['', W, ''], EIN: ['', '#006272', '#006272'], DAT: ['', '#00205b', ''], LOT: ['', '#11397e', ''],
  CSA: ['', '#d7182a', ''], ROT: ['', '#1b2a6b', ''], BTI: ['', '#c6d92d', '', '#c6d92d'], ICE: ['', '#003a7d', '#ffc20e'],
  LGL: ['', '#00a1de', ''], VIR: ['', '#e10a0a', '#e10a0a'], CCM: ['', '#0a50a1', ''],
  ASL: ['', '#1b2a6b', ''], CTN: ['', BLUE, ''],
  EWG: ['', '#8f174f', ''], ITY: ['', '#0b2a6b', '#0b2a6b'], DLA: ['', '#00a19a', ''], IBB: ['', '#6bbe45', ''], SXS: ['', '#0c2a52', '#0c2a52'],
  AFL: [SILVER, '#1b2a6b', '#1b2a6b', '#1b2a6b'], SBI: ['#a4d233', '#a4d233', '#a4d233', '#a4d233'],
  SVR: ['', '#1f3a93', ''], LLM: ['', '#0072bc', ''], SYL: ['', '#00a0c6', ''],
  // Africa and the Middle East
  UAE: ['', '#d71a21', ''], QTR: ['#d9d9d6', '#5c0632', '#d9d9d6'], ETD: ['#e5dcc6', '#bd8b13', '#e5dcc6'],
  SVA: ['#e9e0cc', '#1a2b5c', ''], FDB: ['', '#00639c', ''], ABY: ['', '#d7182a', '#d7182a'], KNE: ['', '#00a19a', ''],
  MSR: ['', '#00265d', '#00265d', '#00265d'], RAM: ['', '#c1272d', ''], DAH: ['', W, RED], TAR: ['', W, RED],
  ETH: ['', '#0a8a3c', ''], KQA: ['', '#c8102e', ''], SAA: ['', '#de3831', ''], ARA: ['', '#1b2a6b', ''],
  RJA: ['#45464a', '#45464a', '#45464a', '#45464a'], ELY: ['', '#0038b8', ''], MEA: ['', W, ''], GBA: ['', '#a8914e', ''],
  KAC: ['', '#0a50a1', ''], OMA: ['', '#00868f', ''], IRA: ['', W, ''], IRC: ['', BLUE, ''], PIA: ['', '#01411c', ''],
  // Asia and the Pacific
  CSN: ['', '#1b6fb5', ''], CES: ['', '#1d2f7a', ''], CCA: ['', W, '', '#9aa3ad'], CHH: ['', '#c8102e', ''],
  CSZ: ['', '#d0202e', ''], CSC: ['', '#c8102e', ''], CXA: ['', '#1d5ba8', '', '#1d5ba8'], CDG: ['', '#1c3f94', ''],
  CSH: ['', '#c8102e', ''], GCR: ['', '#c8102e', ''], CBJ: ['', '#d0202e', ''], DKH: ['', '#8a1538', ''],
  CRK: ['', '#d0202e', ''], CPA: ['', '#006564', ''], CAL: ['', '#5b6aa8', ''], EVA: ['', '#00694b', ''],
  ANA: ['', '#13448f', ''], JAL: ['', W, ''], SKY: ['', W, ''], KAL: ['#8cc6e7', '#8cc6e7', '', '#d5d8db'],
  AAR: ['', '#a39e97', ''], AIC: ['', RED, ''], IGO: ['', '#1a1f71', '#00a3e0', '#1a1f71'], SEJ: ['', '#d7182a', '#d7182a'],
  GIA: ['', '#005b7f', ''], LNI: ['', '#e31d1a', ''],
  SJY: ['', '#1c3f94', ''], AXM: ['', '#e4002b', '#e4002b'], AIQ: ['', '#e4002b', '#e4002b'], AWQ: ['', '#e4002b', '#e4002b'],
  MAS: ['', '#1a2a5c', ''], SIA: ['', '#1d2b4f', ''], TGW: ['', '#f58220', '#f58220'], THA: ['', '#4f2d7f', ''],
  NOK: ['#ffd500', '#ffd500', '#ffd500', '#ffd500'], BKP: ['', '#0a62a8', ''], HVN: ['#00607a', '#00607a', '#00607a', '#00607a'],
  VJC: ['', '#e4002b', '#e4002b'], CEB: ['', '#ffd200', '#ffd200'], PAL: ['', '#0038a8', ''], QFA: ['', '#e40000', ''],
  JST: [SILVER, SILVER, SILVER], PIC: [SILVER, SILVER, SILVER], VOZ: ['', '#e0002a', ''], RXA: ['', '#1c3f94', ''],
  ANZ: ['', '#1a1a1a', ''], ALK: ['', '#b01c2e', ''], KZR: ['', '#b3a369', ''], UZB: ['', '#0072bc', ''],
};

const HEX = /^#[0-9a-f]{6}$/i;

/**
 * The four colours an airline is painted in, by its ICAO code, or null for
 * one nobody has written down. A `null` skin or belly is the model's own.
 */
export function liveryOf(icao) {
  const row = AIRLINES[String(icao ?? '').toUpperCase()];
  if (!row) return null;
  const [skin, paint, paint2, belly] = [0, 1, 2, 3].map((i) => (HEX.test(row[i] ?? '') ? row[i].toLowerCase() : null));
  // The base model's own engines are the dark blue of the first of the eight
  // schemes, so unpainted engines have to be said: they are white.
  return { skin, paint, paint2: paint2 ?? PLAIN_ENGINES, belly };
}

/** Every airline with colours of its own: for the test and the documentation. */
export const painted = () => Object.keys(AIRLINES);

// The same step from a screen colour to a material's base colour as
// build-liners.mjs takes, so `#0b2a66` here is the blue it is there.
const linear = (hex) => [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2);

/**
 * A copy of a binary glTF with some of its materials given another base
 * colour. `colours` is by material name; a name the file does not have, or a
 * null, changes nothing. Only the JSON chunk is rewritten: the geometry that
 * follows it is the same bytes, and since it is addressed from the start of
 * its own chunk it does not mind the JSON before it changing length.
 */
export function repaint(glb, colours) {
  const bytes = glb instanceof Uint8Array ? glb : new Uint8Array(glb);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.byteLength < 20 || view.getUint32(0, true) !== 0x46546c67 || view.getUint32(16, true) !== 0x4e4f534a) {
    throw new Error('not a binary glTF');
  }
  const jsonLength = view.getUint32(12, true);
  const gltf = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + jsonLength)));
  for (const material of gltf.materials ?? []) {
    const hex = colours?.[material.name];
    if (!hex) continue;
    const pbr = (material.pbrMetallicRoughness ??= {});
    pbr.baseColorFactor = [...linear(hex), pbr.baseColorFactor?.[3] ?? 1];
  }
  let json = new TextEncoder().encode(JSON.stringify(gltf));
  // A chunk is a multiple of four bytes long, and JSON is padded with spaces.
  const padded = new Uint8Array(Math.ceil(json.length / 4) * 4).fill(0x20);
  padded.set(json);
  json = padded;
  const rest = bytes.subarray(20 + jsonLength);
  const out = new Uint8Array(20 + json.length + rest.length);
  out.set(bytes.subarray(0, 20));
  out.set(json, 20);
  out.set(rest, 20 + json.length);
  const head = new DataView(out.buffer);
  head.setUint32(8, out.length, true);
  head.setUint32(12, json.length, true);
  return out;
}

/**
 * The models, one an airline, made in the browser as they are asked for.
 *
 * `url(icao)` answers at once and never waits: a string when that airline's
 * model is ready, `null` when the airline has no colours of its own (or the
 * base model could not be had), and `undefined` while it is being made —
 * ask again next frame. The base model is fetched once, the first time any
 * airline is asked for.
 */
export function createLiveries(baseUrl, { fetcher = (u) => fetch(u) } = {}) {
  const made = new Map(); // scheme -> url | null
  let base = null; // Uint8Array, once loaded
  let loading = null;
  let failed = false;
  function load() {
    loading ??= Promise.resolve()
      .then(() => fetcher(baseUrl))
      .then((res) => (res.ok ? res.arrayBuffer() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then((buffer) => { base = new Uint8Array(buffer); })
      .catch((error) => { failed = true; console.warn('kleurstelling', error); });
  }
  return {
    url(icao) {
      const scheme = liveryOf(icao);
      if (!scheme || failed) return null;
      // Two airlines in the same paint share a model.
      const key = [scheme.skin, scheme.paint, scheme.paint2, scheme.belly].join();
      if (made.has(key)) return made.get(key);
      if (!base) { load(); return failed ? null : undefined; }
      let url = null;
      try {
        url = URL.createObjectURL(new Blob([repaint(base, scheme)], { type: 'model/gltf-binary' }));
      } catch (error) {
        console.warn('kleurstelling', error);
      }
      made.set(key, url);
      return url;
    },
    /** How many models have been made: for the test. */
    get count() { return made.size; },
    destroy() {
      for (const url of made.values()) if (url) URL.revokeObjectURL(url);
      made.clear();
    },
  };
}

const shared = new Map(); // base url -> liveries

/**
 * The one set of models for this base model on this page. The field's
 * traffic (tower.js) and the sky's (traffic.js) both paint KLM, and two sets
 * would be two blobs of the same bytes, which Cesium would load and keep on
 * the graphics card twice. It lives as long as the page: `destroy` here
 * forgets nothing, because the other one may still be drawing with it.
 */
export function sharedLiveries(baseUrl, options) {
  let liveries = shared.get(baseUrl);
  if (!liveries) {
    const made = createLiveries(baseUrl, options);
    liveries = { url: (icao) => made.url(icao), get count() { return made.count; }, destroy() {} };
    shared.set(baseUrl, liveries);
  }
  return liveries;
}

// The sky's traffic (traffic.js) is drawn in these models only when it is
// this near: within NEAR_KM, and kept until it is FAR_KM away, so that one
// flying along the line does not change model every half second.
export const NEAR_KM = 10;
export const FAR_KM = 12;

/**
 * Which it is drawn as: 'light', 'liner' (or 'prop', for the ones with
 * propellers), 'sky', or null for "as it is", while its airline's paint is still being mixed (`paint` is then
 * undefined, as `url` answers; null is an airline with no colours of its own). `now` is what it is drawn as already.
 */
export function drawnAs({ light, prop = false, now = null, km, paint }) {
  // No default for `paint`: undefined is an answer here ("not yet"), and a
  // default would turn it into null ("none") and draw the wrong one first.
  if (light) return 'light';
  const near = now === 'liner' || now === 'prop' ? km < FAR_KM : km < NEAR_KM;
  if (!near) return 'sky';
  if (paint === undefined) return now ? null : 'sky';
  return prop ? 'prop' : 'liner';
}
