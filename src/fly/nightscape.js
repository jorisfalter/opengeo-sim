// The rest of the aerodrome after dark.
//
// `lights.js` draws the runway: two rows of white, a green bar at the
// threshold, a red one at the far end, and the approach lights out in front.
// That is the part you land on, and it is the part a published table knows
// about. Everything else an airfield shows at night is here, and it is most
// of what you actually see:
//
//   - **Taxiway edge lights**, blue, down both sides. Blue is the only
//     aerodrome colour that means one thing and one thing only: not a
//     runway. Annex 14 allows up to 60 m between them on a straight and
//     wants them closer round a bend, which is why the spacing below is
//     halved on a curve — and why a taxiway reads as a shape rather than as
//     a dotted line.
//   - **Centreline lights**, green, but only at a field big enough to have
//     them. A regional strip with eight taxiways has blue edges and nothing
//     else, and drawing green down the middle of it would be a lie that
//     happens to look expensive.
//   - **Stop bars**, red, across a holding position: the lamps that say the
//     runway begins here and you may not cross. OSM maps the holding
//     positions as nodes on the taxiway, 43,000 of them, so the bar can be
//     laid exactly where the painted line is and square to the taxiway.
//   - **Apron floodlighting**, warm and from above. An apron is not lit by
//     lamps in the ground but by masts around it throwing overlapping pools
//     thirty metres down, and from the air that is what you see: not points,
//     areas. So each mast gets a point at its head and a pool on the ground.
//   - **Terminals**, outlined warm. A terminal at night is the brightest
//     thing on the field and the only one with a shape you recognise.
//
// Where any of it is comes from OpenStreetMap through
// `scripts/build-nightscape.mjs`; which lamps are on it comes from what the
// geometry *is*, which is how aerodrome lighting is specified in the first
// place. The data files hold lines, not lamps — a taxiway edge is a line
// with a lamp every so many metres, and the line is a twentieth of the size.
import { asset } from '../base.js';
import { murkRange } from './runwaylamps.js';
import {
  Cartesian3,
  Cartographic,
  Color,
  ColorGeometryInstanceAttribute,
  DistanceDisplayCondition,
  EllipseGeometry,
  GeometryInstance,
  Material,
  NearFarScalar,
  PerInstanceColorAppearance,
  PointPrimitiveCollection,
  PolylineGeometry,
  PolylineMaterialAppearance,
  Primitive,
  sampleTerrainMostDetailed,
} from 'cesium';

const M_PER_DEG = 111320;
const DEG = Math.PI / 180;

// ICAO Annex 14, rounded to what can be seen.
const EDGE_OFFSET_M = 11; // half a taxiway: edge lights stand just off the paving
const EDGE_STEP_M = 50;
const BEND_STEP_M = 20; // closer round a corner, so the corner reads as one
const BEND_DEG = 12; // a turn of more than this counts as a bend
const CENTRE_STEP_M = 30;
const BIG_FIELD_TAXIWAYS = 80; // above this, the field has centreline lighting
const STOPBAR_HALF_M = 11;
const STOPBAR_LAMPS = 7;
const MAST_HEIGHT_M = 28;
const POOL_RADIUS_M = 95;
const TERMINAL_STEP_M = 22;
const LAMP_HEIGHT_M = 0.35;
// The ground surface the lamps stand on (see surfaceFor): probes this far
// apart at the least, no more than this many cells a side, and this much
// margin round the outermost lamp.
const SURFACE_CELL_M = 250;
const SURFACE_MAX_CELLS = 48;
const SURFACE_PAD_M = 300;
// The terrain that is drawn is not the terrain that was probed: it is a
// coarser tile, and the elevation model has a metre of noise either way.
// Measured at Barajas, a fifth of the lamps within 2.5 km stood just under
// the drawn ground and vanished. A metre up, they are a metre up, which
// from a cockpit five metres off the ground is nothing you can see.
const SURFACE_SLACK_M = 1;

// How far each kind of lamp carries.
//
// Not one number, because these are not one kind of light. A taxiway edge
// lamp is a few watts behind a blue filter, which is the dimmest thing on an
// aerodrome by design — blue is what you give the parts you must not land on.
// Drawn out to twenty kilometres they stop being lamps: ten thousand of them
// at that range compress into a solid blue stripe along the horizon, which is
// what the first build looked like from the Schiphol threshold. A floodlight
// mast and a terminal, on the other hand, are exactly what you *do* see from
// twenty miles out, and they are the reason an airfield is visible at all
// before anything else about it is.
const LAMP_RANGE_M = 9000;
const CAR_RANGE_M = 11000;
const STREET_HEIGHT_M = 8; // a column of light on a pole, not a dot on the road
const CAR_HEIGHT_M = 0.8;
// One car per so many metres of road, and how fast it goes. Night traffic,
// not the rush hour: a motorway at eleven at night is busy and moving, a
// B-road has something on it every half kilometre.
const TRAFFIC = {
  motorway: { every: 320, speed: 33 },
  trunk: { every: 500, speed: 25 },
  primary: { every: 700, speed: 17 },
  secondary: { every: 1100, speed: 14 },
};
const EDGE_RANGE_M = 7000;
const STOP_RANGE_M = 9000;
const MAST_RANGE_M = 26000;
const POOL_RANGE_M = 30000;

const BLUE = Color.fromCssColorString('#3f7bff');
const GREEN = Color.fromCssColorString('#2bff7a');
const RED = Color.fromCssColorString('#ff2b16');
const WARM = Color.fromCssColorString('#ffd9a0');
const POOL = Color.fromCssColorString('#ffcf8c');
// Sodium is going and LED is coming, so a town at night is two colours now.
// Warm for the old lamps, which is still most of them away from the city.
const OBSTACLE = Color.fromCssColorString('#ff2a1c');
const OBSTACLE_RANGE_M = 40000;
// Annex 14 again: below a hundred metres a steady low-intensity red is
// enough; above it the light flashes, twenty to sixty times a minute. Thirty
// is the middle of that, and a flash is short — it is a warning, not a lamp.
const FLASH_ABOVE_M = 100;
const FLASH_PERIOD_S = 2;
const FLASH_ON_S = 0.45;

/**
 * The handful of things that are worth recognising from the air.
 *
 * There is no open library of landmark models and there is not going to be
 * one, so this is not a way to draw a building: it is a way to draw the
 * *light* a famous thing makes, which is the only part of it you can see at
 * night anyway. The Luxor's beam is the clearest case there is — forty-two
 * xenon lamps pointing straight up, visible from a long way out of Las Vegas
 * and the first thing anybody names about that skyline — and it is a line.
 *
 * Hand-placed and deliberately short. A list like this earns its place only
 * while every entry is something a pilot would actually call out.
 */
const BEACONS = {
  KLAS: [{
    name: 'Luxor Sky Beam',
    lat: 36.09555, lon: -115.17625,
    topM: 4000,
    colour: '#e8f0ff',
    width: 14,
  }],
};

const STREET = Color.fromCssColorString('#ffb765');
const HEADLIGHT = Color.fromCssColorString('#fdfbf2');
const TAILLIGHT = Color.fromCssColorString('#ff3a22');

const metresPerLon = (lat) => M_PER_DEG * Math.cos(lat * DEG);
const distanceM = (a, b, lat0) =>
  Math.hypot((b[1] - a[1]) * metresPerLon(lat0), (b[0] - a[0]) * M_PER_DEG);

/** Walk a polyline and call back every `step` metres, with the local bearing. */
function along(line, step, lat0, visit) {
  let carry = 0;
  for (let i = 0; i < line.length - 1; i += 1) {
    const a = line[i];
    const b = line[i + 1];
    const length = distanceM(a, b, lat0);
    if (length < 0.01) continue;
    const dLat = (b[0] - a[0]) / length;
    const dLon = (b[1] - a[1]) / length;
    const bearing = Math.atan2((b[1] - a[1]) * metresPerLon(lat0), (b[0] - a[0]) * M_PER_DEG);
    for (let s = carry; s < length; s += step) {
      visit(a[0] + dLat * s, a[1] + dLon * s, bearing);
    }
    carry = (carry - length) % step;
    if (carry < 0) carry += step;
  }
  // A line always gets a lamp at its far end: that is where it meets the next
  // one, and a gap at every junction is the one thing an eye does notice.
  const last = line[line.length - 1];
  const prev = line[line.length - 2] ?? last;
  visit(last[0], last[1], Math.atan2((last[1] - prev[1]) * metresPerLon(lat0),
    (last[0] - prev[0]) * M_PER_DEG));
}

/** How sharply a polyline turns at each vertex, in degrees. */
function bendsIn(line, lat0) {
  const out = new Array(line.length).fill(0);
  for (let i = 1; i < line.length - 1; i += 1) {
    const before = Math.atan2((line[i][1] - line[i - 1][1]) * metresPerLon(lat0),
      (line[i][0] - line[i - 1][0]) * M_PER_DEG);
    const after = Math.atan2((line[i + 1][1] - line[i][1]) * metresPerLon(lat0),
      (line[i + 1][0] - line[i][0]) * M_PER_DEG);
    let turn = ((after - before) / DEG + 540) % 360 - 180;
    out[i] = Math.abs(turn);
  }
  return out;
}

export function createNightscape(viewer, terrain) {
  const points = viewer.scene.primitives.add(new PointPrimitiveCollection());
  // The things that move get their own collection: the fixed lamps are
  // written once and the cars are written every frame, and mixing them would
  // mean re-finding the moving ones in a list of ten thousand.
  const movers = viewer.scene.primitives.add(new PointPrimitiveCollection());
  let cars = [];
  let lastAt = null;
  let tries = 0;
  let retryAt = 0;
  let flashers = []; // indices into `points` of the lights that flash
  let beams = [];
  let clock = 0;
  let pools = null;
  let icao = null;
  let loading = null;
  let ground = null;
  let enabled = true;
  let lit = 0; // the night factor these lamps were last drawn for
  let murked = -1; // the visibility these ranges were last cut to
  let centre = null; // where the field is, for the one distance test below
  const shades = []; // each lamp's colour at full night, parallel to `points`
  const reaches = []; // and how far each one carries in clear air
  const noCounts = () => ({
    edge: 0, centre: 0, stop: 0, flood: 0, terminal: 0,
    lamp: 0, car: 0, obstacle: 0, beacon: 0,
  });
  let counts = noCounts();

  const dropPools = () => {
    if (pools) {
      viewer.scene.primitives.remove(pools);
      pools = null;
    }
  };

  const clear = () => {
    points.removeAll();
    movers.removeAll();
    cars = [];
    flashers = [];
    for (const beam of beams) viewer.scene.primitives.remove(beam);
    beams = [];
    shades.length = 0;
    reaches.length = 0;
    murked = -1;
    centre = null;
    dropPools();
    icao = null;
    ground = null;
    counts = noCounts();
  };

  /**
   * The height of the ground under the field, as a gently curved surface.
   *
   * Not one height for the whole field. That was the first idea — an
   * aerodrome is flat, very nearly by definition — and it holds for
   * Schiphol, but not for Madrid: Barajas runs from 1876 ft at the 32R
   * threshold to 1998 ft at the top of 18R, thirty-seven metres, and with
   * one median height the taxiway lamps at the low end stood twenty metres
   * up in the air, a blue and green galaxy above the runway you had just
   * rolled out on. Nor one probe per lamp, which is the other way to get it
   * wrong: four thousand terrain requests, and a taxiway that undulates
   * because the 30 m elevation model does. In between: a grid of probes a
   * few hundred metres apart over everything this file draws, and every lamp
   * read off it by bilinear interpolation. That follows a slope of a few
   * metres per kilometre, and it is too coarse to follow the noise.
   */
  async function surfaceFor(data, lat, lon) {
    // The grid has to cover everything this file draws, town and all. The
    // one number reported afterwards is about the aerodrome alone, and it is
    // measured at the aerodrome's own points rather than over a box round
    // them: a box round Madrid's two crossing pairs is nine kilometres
    // across and its corners fall in the Jarama valley, which reads 152 m
    // for a field that moves 37; a box round Chambéry or Annecy reaches into
    // a massif and reads five hundred. Found by review.
    const all = { south: lat, north: lat, west: lon, east: lon };
    const widen = ([y, x]) => {
      if (y < all.south) all.south = y;
      if (y > all.north) all.north = y;
      if (x < all.west) all.west = x;
      if (x > all.east) all.east = x;
    };
    const onField = [];
    const aerodrome = (point) => { widen(point); onField.push(point); };
    for (const line of data.taxiways ?? []) line.forEach(aerodrome);
    for (const ring of data.terminals ?? []) ring.forEach(aerodrome);
    (data.holds ?? []).forEach(aerodrome);
    (data.floods ?? []).forEach(aerodrome);
    for (const road of data.roads ?? []) road.line.forEach(widen);
    (data.lamps ?? []).forEach(widen);
    (data.obstructions ?? []).forEach(widen);
    // The beacons as well. There is one today and it happens to stand inside
    // Las Vegas' box, but a landmark is placed by hand and the next one may
    // be a few hundred metres beyond the mapped ground; it would then be
    // given the height of the edge of the box, and the foot of a four
    // kilometre beam would float or bury. Found by review.
    for (const beacon of BEACONS[data.icao] ?? []) widen([beacon.lat, beacon.lon]);
    const pad = SURFACE_PAD_M / M_PER_DEG;
    const south = all.south - pad;
    const north = all.north + pad;
    const west = all.west - pad / Math.cos(lat * DEG);
    const east = all.east + pad / Math.cos(lat * DEG);
    const spanN = (north - south) * M_PER_DEG;
    const spanE = (east - west) * metresPerLon(lat);
    const cell = Math.max(SURFACE_CELL_M, spanN / SURFACE_MAX_CELLS, spanE / SURFACE_MAX_CELLS);
    const rows = Math.max(1, Math.ceil(spanN / cell));
    const cols = Math.max(1, Math.ceil(spanE / cell));
    const probes = [];
    for (let r = 0; r <= rows; r += 1) {
      for (let c = 0; c <= cols; c += 1) {
        probes.push(Cartographic.fromDegrees(
          west + ((east - west) * c) / cols,
          south + ((north - south) * r) / rows));
      }
    }
    try {
      await sampleTerrainMostDetailed(terrain, probes);
    } catch {
      return null;
    }
    const found = probes.map((p) => p.height).filter(Number.isFinite).sort((a, b) => a - b);
    if (found.length < probes.length / 2) return null;
    const median = found[Math.floor(found.length / 2)];
    const h = probes.map((p) => (Number.isFinite(p.height) ? p.height : median));
    // `rows` and `cols` are at least one and `r0`, `c0` are clamped into
    // [0, rows-1] and [0, cols-1], so `r0 + 1` and `c0 + 1` are always inside
    // the grid: the second clamp and the Math.max in the lookup were dead.
    // `k` is lifted out because `drive` asks for a height per car per frame,
    // which at Las Vegas is 1,395 closures sixty times a second for nothing.
    const k = (r, c) => h[r * (cols + 1) + c];
    const raw = (y, x) => {
      const fr = Math.min(rows, Math.max(0, ((y - south) / (north - south)) * rows));
      const fc = Math.min(cols, Math.max(0, ((x - west) / (east - west)) * cols));
      const r0 = Math.min(rows - 1, Math.floor(fr));
      const c0 = Math.min(cols - 1, Math.floor(fc));
      const ty = fr - r0;
      const tx = fc - c0;
      const lower = k(r0, c0) + (k(r0, c0 + 1) - k(r0, c0)) * tx;
      const upper = k(r0 + 1, c0) + (k(r0 + 1, c0 + 1) - k(r0 + 1, c0)) * tx;
      return lower + (upper - lower) * ty;
    };
    // How much the ground moves under the aerodrome: the surface read at
    // every taxiway vertex, hold, flood and terminal corner, once.
    let low = Infinity;
    let high = -Infinity;
    for (const [y, x] of onField) {
      const v = raw(y, x);
      if (v < low) low = v;
      if (v > high) high = v;
    }
    const at = (y, x) => raw(y, x) + SURFACE_SLACK_M;
    // The slack is for the drawn position, not for the telemetry: reported
    // with it, the field's height reads a metre above what the terrain
    // actually said, and that number is what the checks in scripts/ print.
    // Found by review.
    at.centre = raw(lat, lon);
    at.probes = probes.length;
    at.range = onField.length ? high - low : 0;
    return at;
  }

  function lay(data, base) {
    // `base(lat, lon)` is the ground there, metres above the ellipsoid.
    const lat0 = data.lat;
    const add = (lat, lon, colour, size, height = LAMP_HEIGHT_M, range = EDGE_RANGE_M) => {
      shades.push(colour);
      reaches.push(range);
      points.add({
        position: Cartesian3.fromDegrees(lon, lat, base(lat, lon) + height),
        color: colour,
        pixelSize: size,
        outlineWidth: 0,
        distanceDisplayCondition: new DistanceDisplayCondition(0, range),
        // A lamp is a lamp at any range: it does not grow as you approach it,
        // it only gets closer to the next one. But very close up a four-pixel
        // dot on the ground beside you is too small to be a light fitting, so
        // it is allowed to double inside two hundred metres.
        scaleByDistance: new NearFarScalar(200, 2, 4000, 1),
      });
    };

    const big = data.taxiways.length >= BIG_FIELD_TAXIWAYS;
    for (const line of data.taxiways) {
      const bends = bendsIn(line, lat0);
      const sharp = bends.some((turn) => turn > BEND_DEG);
      const step = sharp ? BEND_STEP_M : EDGE_STEP_M;
      along(line, step, lat0, (lat, lon, bearing) => {
        // Square to the taxiway, one each side. `bearing` is measured from
        // north and turns through east, so a right-hand offset is north
        // -sin and east +cos of it.
        const offLat = (-Math.sin(bearing) * EDGE_OFFSET_M) / M_PER_DEG;
        const offLon = (Math.cos(bearing) * EDGE_OFFSET_M) / metresPerLon(lat0);
        add(lat + offLat, lon + offLon, BLUE, 4);
        add(lat - offLat, lon - offLon, BLUE, 4);
        counts.edge += 2;
      });
      if (big) {
        along(line, CENTRE_STEP_M, lat0, (lat, lon) => {
          add(lat, lon, GREEN, 3);
          counts.centre += 1;
        });
      }
    }

    for (const [lat, lon, bearingDeg] of data.holds) {
      // Square to the taxiway: the bar lies across it.
      const across = (bearingDeg + 90) * DEG;
      for (let i = 0; i < STOPBAR_LAMPS; i += 1) {
        const t = (i / (STOPBAR_LAMPS - 1) - 0.5) * 2 * STOPBAR_HALF_M;
        add(lat + (Math.cos(across) * t) / M_PER_DEG,
          lon + (Math.sin(across) * t) / metresPerLon(lat0), RED, 4, LAMP_HEIGHT_M, STOP_RANGE_M);
        counts.stop += 1;
      }
    }

    for (const [lat, lon] of data.floods) {
      // The head of the mast, which is a bright point seen from anywhere, and
      // bigger than a taxiway lamp because it is a floodlight.
      add(lat, lon, WARM, 7, MAST_HEIGHT_M, MAST_RANGE_M);
      counts.flood += 1;
    }

    for (const ring of data.terminals) {
      along(ring, TERMINAL_STEP_M, lat0, (lat, lon) => {
        add(lat, lon, WARM, 4, 6, MAST_RANGE_M);
        counts.terminal += 1;
      });
    }

    // The town. Street lamps as mapped, not as guessed from the roads: OSM
    // has nearly seven million of them, and the pattern of which streets are
    // lit and which are not is the real one. That pattern is what makes a
    // town read as a town from three thousand feet, and the dark between the
    // villages read as fields.
    // Whatever is tall enough to hit, with the light that says so. These are
    // the ones you see standing clear of a town, and the only lamps here that
    // are not about the aerodrome at all.
    for (const [lat, lon, height] of data.obstructions ?? []) {
      shades.push(OBSTACLE);
      reaches.push(OBSTACLE_RANGE_M);
      const index = points.length;
      points.add({
        position: Cartesian3.fromDegrees(lon, lat, base(lat, lon) + height),
        color: OBSTACLE,
        pixelSize: 5,
        outlineWidth: 0,
        distanceDisplayCondition: new DistanceDisplayCondition(0, OBSTACLE_RANGE_M),
        scaleByDistance: new NearFarScalar(500, 2, 9000, 1),
      });
      if (height >= FLASH_ABOVE_M) flashers.push(index);
      counts.obstacle += 1;
    }

    // And the one or two things worth recognising, where there are any.
    for (const beacon of BEACONS[data.icao] ?? []) {
      const foot = base(beacon.lat, beacon.lon);
      const beam = viewer.scene.primitives.add(new Primitive({
        geometryInstances: new GeometryInstance({
          geometry: new PolylineGeometry({
            positions: [
              Cartesian3.fromDegrees(beacon.lon, beacon.lat, foot),
              Cartesian3.fromDegrees(beacon.lon, beacon.lat, foot + beacon.topM),
            ],
            width: beacon.width,
            vertexFormat: PolylineMaterialAppearance.VERTEX_FORMAT,
          }),
        }),
        appearance: new PolylineMaterialAppearance({
          material: Material.fromType('PolylineGlow', {
            color: Color.fromCssColorString(beacon.colour).withAlpha(0.55),
            glowPower: 0.32,
            taperPower: 0.5,
          }),
        }),
        asynchronous: false,
      }));
      beams.push(beam);
      counts.beacon += 1;
    }

    for (const [lat, lon] of data.lamps ?? []) {
      add(lat, lon, STREET, 3, STREET_HEIGHT_M, LAMP_RANGE_M);
      counts.lamp += 1;
    }

    // And the traffic on the roads that still have any at this hour. A car is
    // placed every so many metres and then simply driven along the polyline;
    // nothing about it is clever, and it does not need to be, because what
    // you recognise from the air is not a car. It is two rivers of light
    // running in opposite directions, one white and one red.
    for (const road of data.roads ?? []) {
      const rate = TRAFFIC[road.kind];
      if (!rate) continue;
      const line = road.line;
      const steps = [0];
      for (let i = 0; i < line.length - 1; i += 1) {
        steps.push(steps[i] + distanceM(line[i], line[i + 1], lat0));
      }
      const length = steps[steps.length - 1];
      if (length < 60) continue;
      const many = Math.max(1, Math.round(length / rate.every));
      for (let i = 0; i < many; i += 1) {
        cars.push({
          line,
          steps,
          length,
          // Spread along the road, then nudged so that two roads do not fall
          // into step with each other.
          at: ((i + Math.random()) / many) * length,
          dir: i % 2 === 0 ? 1 : -1,
          speed: rate.speed * (0.82 + Math.random() * 0.36),
          index: movers.length,
        });
        movers.add({
          position: Cartesian3.fromDegrees(line[0][1], line[0][0], base(line[0][0], line[0][1]) + CAR_HEIGHT_M),
          color: HEADLIGHT,
          pixelSize: 3,
          outlineWidth: 0,
          distanceDisplayCondition: new DistanceDisplayCondition(0, CAR_RANGE_M),
          scaleByDistance: new NearFarScalar(300, 2.2, 6000, 1),
        });
        counts.car += 1;
      }
    }

    // The pools of light the masts throw. Points cannot do this: what you see
    // over an apron from the air is lit ground, an area, not the lamp.
    if (data.floods.length) {
      const instances = data.floods.map(([lat, lon]) => new GeometryInstance({
        geometry: new EllipseGeometry({
          center: Cartesian3.fromDegrees(lon, lat, base(lat, lon) + 0.2),
          semiMajorAxis: POOL_RADIUS_M,
          semiMinorAxis: POOL_RADIUS_M,
          vertexFormat: PerInstanceColorAppearance.VERTEX_FORMAT,
        }),
        attributes: {
          color: ColorGeometryInstanceAttribute.fromColor(POOL.withAlpha(0.1)),
        },
      }));
      pools = viewer.scene.primitives.add(new Primitive({
        geometryInstances: instances,
        appearance: new PerInstanceColorAppearance({ translucent: true, flat: true }),
        asynchronous: true,
      }));
    }
  }

  async function install(wanted, lat, lon) {
    icao = wanted;
    let data;
    try {
      const response = await fetch(asset(`fly/nightscape/${wanted}.json`));
      if (!response.ok) throw new Error(String(response.status));
      data = await response.json();
    } catch {
      // Most of the world's aerodromes have no file, and that is not a
      // failure: it is a field nobody has asked for yet. The runway lights
      // are drawn from the index either way.
      return;
    }
    if (icao !== wanted) return;
    const base = await surfaceFor(data, data.lat ?? lat, data.lon ?? lon);
    if (icao !== wanted) return;
    if (base === null) {
      // No terrain under the field yet. Try again, but not on the next frame:
      // a probe is a network call, and sixty a second at a field whose tiles
      // are slow is rude to the service and no faster.
      icao = null;
      tries += 1;
      retryAt = performance.now() + Math.min(8000, 1200 * tries);
      return;
    }
    tries = 0;
    ground = base;
    points.removeAll();
    movers.removeAll();
    cars = [];
    flashers = [];
    for (const beam of beams) viewer.scene.primitives.remove(beam);
    beams = [];
    shades.length = 0;
    reaches.length = 0;
    dropPools();
    centre = { lat: data.lat ?? lat, lon: data.lon ?? lon };
    lay(data, base);
    apply();
    // Freshly laid lamps carry their clear-air ranges, so the weather has to
    // be asked for again even if it has not moved a metre.
    murked = -1;
  }

  /**
   * Drive the traffic, and decide which way round each car's lights are.
   *
   * A car shows you white or red depending on where you are, not on where it
   * is going: headlights forward, tail lights back. So the colour is a dot
   * product — the car's heading against the line from the car to the eye —
   * and it is the whole trick. Fly down one side of a motorway and it is a
   * white river; cross it and the far carriageway turns red. Nothing else in
   * this file is as cheap for as much.
   */
  function drive(dt) {
    clock += dt;
    // The flashing obstacle lights, which are a warning and not a lamp: a
    // short flash twice every two seconds rather than a slow pulse.
    if (flashers.length) {
      const on = (clock % FLASH_PERIOD_S) < FLASH_ON_S;
      const alpha = on ? Math.min(1, lit * 1.3) : 0;
      for (const index of flashers) {
        const point = points.get(index);
        if (point) point.color = OBSTACLE.withAlpha(alpha);
      }
    }
    if (!cars.length || !movers.show) return;
    const eye = viewer.camera.positionCartographic;
    const eyeLat = (eye.latitude * 180) / Math.PI;
    const eyeLon = (eye.longitude * 180) / Math.PI;
    const alpha = Math.min(1, lit * 1.3);
    for (const car of cars) {
      car.at += car.dir * car.speed * dt;
      // Off the end and back on at the other: a road is a loop of traffic,
      // which is wrong about any one car and right about all of them.
      if (car.at >= car.length) car.at -= car.length;
      if (car.at < 0) car.at += car.length;
      let i = car.seg ?? 0;
      while (i < car.steps.length - 2 && car.steps[i + 1] < car.at) i += 1;
      while (i > 0 && car.steps[i] > car.at) i -= 1;
      car.seg = i;
      const a = car.line[i];
      const b = car.line[i + 1] ?? a;
      const span = car.steps[i + 1] - car.steps[i] || 1;
      const t = Math.min(1, Math.max(0, (car.at - car.steps[i]) / span));
      const lat = a[0] + (b[0] - a[0]) * t;
      const lon = a[1] + (b[1] - a[1]) * t;
      const point = movers.get(car.index);
      point.position = Cartesian3.fromDegrees(lon, lat, ground(lat, lon) + CAR_HEIGHT_M);
      const mx = metresPerLon(lat);
      const headNorth = (b[0] - a[0]) * car.dir;
      const headEast = (b[1] - a[1]) * mx * car.dir;
      const toEyeNorth = eyeLat - lat;
      const toEyeEast = (eyeLon - lon) * mx;
      const coming = headNorth * toEyeNorth * M_PER_DEG + headEast * toEyeEast > 0;
      if (car.coming !== coming || car.alpha !== alpha) {
        car.coming = coming;
        car.alpha = alpha;
        point.color = (coming ? HEADLIGHT : TAILLIGHT).withAlpha(alpha);
      }
    }
  }

  /**
   * Lamps are off by day and come up through dusk with everything else.
   *
   * A Cesium point collection has no opacity of its own, so the fade is a
   * pass over the colours. The colour each lamp started with is kept in
   * `shades` rather than read back off the primitive, because reading it back
   * would read the faded one and dusk would get darker every frame.
   */
  function apply() {
    const on = enabled && lit > 0.04;
    points.show = on;
    movers.show = on;
    if (pools) pools.show = on;
    if (!on) return;
    const alpha = Math.min(1, lit * 1.3);
    for (let i = 0; i < points.length && i < shades.length; i += 1) {
      points.get(i).color = shades[i].withAlpha(alpha);
    }
    for (const beam of beams) beam.show = on;
  }

  /**
   * And the weather, which this did not read at all until now.
   *
   * Reported from randomlander on final at Schiphol in 2.4 km of mist: the
   * runway lamps were murked away as they should be, and the apron five
   * kilometres beyond was still at full blaze. The apron was visible and the
   * runway was not, which is the wrong way round and worse than either lamp
   * being wrong on its own, because what you read off a lit field at night
   * is which part of it is nearest.
   *
   * Each lamp keeps its own clear-air range — a blue taxiway edge light and
   * a floodlight mast are not the same light and never carry the same
   * distance — and the murk cuts into that range from the outside. The
   * cutting is `murkRange`, shared with lights.js so that the runway and the
   * rest of the field cannot disagree about the weather they are in.
   *
   * There may be twelve thousand lamps here, so this runs on a change of
   * four hundred metres of visibility and not on a change: in steady weather
   * it runs once per field, and even in moving weather a few times a minute.
   * The `DistanceDisplayCondition` and `NearFarScalar` objects are shared
   * between all the lamps of one design range, of which there are six —
   * Cesium clones what it is given into the primitive, so handing the same
   * object to ten thousand points is ten thousand clones of two numbers and
   * not ten thousand objects.
   */
  function murkify(visibilityM) {
    // `murked` starts below zero and is put back there whenever the lamps
    // are laid again, because freshly laid lamps carry their clear-air
    // ranges. The first call after that has to do the work however close the
    // number happens to be: this read -1 as a visibility of one metre and
    // skipped the pass for being within four hundred metres of it, which is
    // how a field in sixty metres of cloud stayed lit to the horizon.
    if (murked >= 0 && Math.abs(visibilityM - murked) < 400) return;
    murked = visibilityM;
    const cache = new Map();
    const cut = (design) => {
      let made = cache.get(design);
      if (!made) {
        const far = murkRange(design, visibilityM);
        made = {
          see: new DistanceDisplayCondition(0, far),
          // Fading over the last third rather than vanishing at a line, for
          // the reason lights.js does it: a hard edge tells the eye exactly
          // where the simulation stops.
          fade: new NearFarScalar(far * 0.66, 1, far, 0),
        };
        cache.set(design, made);
      }
      return made;
    };
    for (let i = 0; i < points.length && i < reaches.length; i += 1) {
      const point = points.get(i);
      const made = cut(reaches[i]);
      point.distanceDisplayCondition = made.see;
      point.translucencyByDistance = made.fade;
    }
    const car = cut(CAR_RANGE_M);
    for (let i = 0; i < movers.length; i += 1) {
      const point = movers.get(i);
      point.distanceDisplayCondition = car.see;
      point.translucencyByDistance = car.fade;
    }
  }

  /**
   * The apron pools, which are one primitive and cannot be told about
   * distance per instance, so they are told about it as a whole.
   *
   * They all lie on the same field, so one test against the field's own
   * position is as good as thirty: either you are near enough to the
   * aerodrome to see lit ground on it or you are not.
   */
  function showPools(away) {
    if (!pools) return;
    const on = enabled && lit > 0.04;
    const far = murked < 0 ? POOL_RANGE_M : murkRange(POOL_RANGE_M, murked);
    pools.show = on && (away === null || away <= far);
  }

  return {
    get state() {
      return {
        icao, ground: ground?.centre ?? null, slope: ground?.range ?? null, probes: ground?.probes ?? 0,
        night: lit, tries,
        // What the weather is doing to the ranges, for the checks in
        // scripts/ — the apron blazing through fog was invisible to every
        // number this module reported until it reported this one.
        visibility: murked,
        reach: murked < 0 ? null : Math.round(murkRange(MAST_RANGE_M, murked)),
        ...counts,
      };
    },

    toggle(on) {
      enabled = on ?? !enabled;
      apply();
      return enabled;
    },

    /**
     * @param {string|null} wanted  the ICAO of the field you are at
     * @param {number} lat
     * @param {number} lon
     * @param {number} night  0 by day, 1 after civil twilight
     * @param {number} [visibilityM]  `sky.state.visibility`. Left out, the
     *                 field is drawn in clear air, which is what it did
     *                 before it was told about the weather at all.
     */
    update(wanted, lat, lon, night, visibilityM = 60000) {
      const changed = Math.abs(night - lit) > 0.02;
      lit = night;
      // Measured, not assumed: a frame is 16 ms on a desktop and 50 on a
      // phone, and traffic that moves per frame rather than per second drives
      // at three times the speed on the fast one.
      const now = performance.now();
      const dt = lastAt === null ? 0 : Math.min(0.25, (now - lastAt) / 1000);
      lastAt = now;
      if (ground !== null) drive(dt);
      if (!wanted) {
        if (icao) clear();
        return;
      }
      // Nothing is fetched or built by day. A field you fly over at noon
      // costs one comparison.
      if (night <= 0.04) {
        if (icao) apply();
        return;
      }
      if (wanted !== icao && !loading && performance.now() >= retryAt) {
        loading = install(wanted, lat, lon).finally(() => {
          loading = null;
        });
      } else if (changed) {
        apply();
      }
      murkify(visibilityM);
      showPools(centre === null ? null : Math.hypot(
        (lat - centre.lat) * M_PER_DEG,
        (lon - centre.lon) * M_PER_DEG * Math.cos(lat * DEG),
      ));
    },

    destroy() {
      clear();
      viewer.scene.primitives.remove(points);
      viewer.scene.primitives.remove(movers);
    },

    /** The hand-placed landmarks this module knows, for the documentation. */
    get beacons() {
      return Object.fromEntries(
        Object.entries(BEACONS).map(([field, list]) => [field, list.map((b) => b.name)]),
      );
    },
  };
}
