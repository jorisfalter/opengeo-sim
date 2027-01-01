// Flight view: a light jet you fly yourself, over streamed open geodata.
// See docs/flight-view.md.
//
// The flying is JSBSim — FlightGear's flight dynamics engine, as WebAssembly,
// at 120 Hz — on an aircraft model written for this project. You have the
// controls from the first frame; the autopilot is a button, not the default.
import { asset, fetchData } from '../base.js';
import {
  Cartesian3,
  Cartographic,
  JulianDate,
  Math as CesiumMath,
  Matrix4,
  RequestState,
  Transforms,
  sampleTerrain,
  sampleTerrainMostDetailed,
} from 'cesium';
import { createScene } from './scene.js';
import { retryImagery } from './imageryretry.js';
import {
  DEFAULT_TIME,
  askZone,
  cloudsFromParam,
  fieldInstant,
  LIGHTS,
  lightInstant,
  parseClock,
} from './pilotparams.js';
import { addAirport, clipEdges, clipGlobeTo, runwayGround } from './airport.js';
import { addAircraft, bodyFrame, createStance } from './aircraft.js';
import { autopilot as simpleAutopilot, createAircraft, step as simpleStep } from './flight.js';
import { apSeed, autopilot as routeAutopilot, createFdm, holdAutopilot, warmFdm } from './jsbsim.js';
import { createTerrainService } from './terrain.js';
import { persist } from './terrainretry.js';
import { createControls, groundSteer } from './controls.js';
import { createPanel } from './panel.js';
import { createMinimap } from './minimap.js';
import { createGazetteer } from './gazetteer.js';
import { createWhereCard } from './wherecard.js';
import { createRecorder } from './recorder.js';
import { createTaxi } from './taxi.js';
import { askOverpass, chooseStand, groundAt, groundBusy, groundKnown, groundShelf } from './ground.js';
import {
  createPavingSource, displacedEnds, drawnRunways, idbShelf, withDrawnRunways,
} from './osmpaving.js';
import { createLookahead } from './lookahead.js';
import { COVERED_LEVEL, MAX_LEVEL, PAINT_CREDIT } from './groundpaint.js';
import { createGroundPaint } from './groundpaintlayer.js';
import { createDescent, topOfDescent } from './descent.js';
import { areaDesk } from './areas.js';
import { createPlan, distanceBetween } from './plan.js';
import { keepLoading } from './background.js';
import { createPlanMap } from './planmap.js';
import { createArrival } from './arrival.js';
import { createScenery } from './scenery.js';
import { createBuildingStream } from './buildingstream.js';
import { createSkyline } from './skyline.js';
import { SKYLINE_CREDIT } from './skylinetiles.js';
import { createRoadDrape } from './roaddrape.js';
import { ROADS_CREDIT } from './roadtiles.js';
import { createTreeStream } from './treestream.js';
import { createPylons, pylonSource } from './pylons.js';
import { PYLONS_CREDIT } from './pylontiles.js';
import { clearways } from './treetiles.js';
import { CANOPY_CREDIT } from './canopy.js';
import { BUILDINGS_CREDIT, runwayStrips } from './buildingtiles.js';
import { buildField, checkRunways, fixRunways, osmRunways } from './field.js';
import { buildStrip } from './strip.js';
import { createAloft, createEase } from './aloft.js';
import { createBumps } from './bumps.js';
import { byCompass, compassText, createCompass } from './compass.js';
import { components, coverText, createWeather, observationNear, windText } from './weather.js';
import { createTraffic } from './traffic.js';
import { routesFrom } from './movements.js';
import { createRadio } from './radio.js';
import { createTower } from './tower.js';
import { homeField } from './aerodrome.js';
import { createSound, kitFor, voiceLoudness } from './sound.js';
import { createCallouts } from './callouts.js';
import { createTakeoff, takeoffSpeeds } from './takeoff.js';
import {
  approachEnds, departureEnd, deviation, landableField, linedUp, pickEnd, windRunways,
  MIN_LENGTH_M, RANGE_M, STEEP_PCT,
} from './approach.js';
import { createPapi } from './papi.js';
import { createLights } from './lights.js';
import { createCraftLights } from './craftlights.js';
import { ownCraft } from './craftlamps.js';
import { MOST, MOST_TOUCH, trailAir } from './contrails.js';
import { createWindsocks } from './windsocks.js';
import { createControlTowers } from './controltowers.js';
import { createNightscape } from './nightscape.js';
import { createStreetLights } from './streetlights.js';
import { createCars } from './cars.js';
import { createParkedCars } from './parkedcars.js';
import { createTanks } from './tanks.js';
import { createShips } from './ships.js';
import { SHIPS_CREDIT } from './shiptracks.js';
import { createFilm } from './film.js';
import { STREETS_CREDIT } from './streettiles.js';
import { createNightglow } from './nightglow.js';
import { createCityLights } from './citylights.js';
import { createSky, cloudName, laySea } from './sky.js';
import { readyNoise } from './cloudnoise.js';
import { createSnow, SNOW_CREDIT } from './snow.js';
import { createRain } from './rain.js';
import { createSnowfall } from './snowfall.js';
import { createOptics, shakeAt } from './optics.js';
import { createPavement } from './pavement.js';
import { createPavingTiles } from './pavingtiles.js';
import { createLandmarks } from './landmarks.js';
import { createMonuments } from './monuments.js';
import { createWindows } from './windows.js';
import { createDetail } from './detail.js';
import { createLandingLight } from './landinglight.js';
import { axisENU as landingAxis, switchedOn as landingLamp } from './landingbeam.js';
import { NO_DECK_TOP_M, isSnow } from './snowflakes.js';
import { GROUPS, PLACES, findPlace, groupsOf, placeFor } from './places.js';
import { coachSeen, createCoach, deviceOf, lineFor } from './coach.js';
import { createCrashCard, createImpactWatch, describeCrash } from './crash.js';
import { createLoop, createRedraw, describeStop, resumeAddress } from './keepgoing.js';
import { createLandingCard, createLandingWatch, describeLanding, whereOnRunway } from './landing.js';
import { askWhereToStart } from './start.js';
import { FLEET, typeFor, vrefFor } from './fleet.js';
import {
  airportsReady,
  cityOf,
  loadAirportNames,
  loadAirports,
  nearestAirports,
  runwayMark,
  searchAirports,
  softUnder,
  startFrom,
} from './airports.js';
import { ATTRIBUTION, googleTiles } from './providers.js';
import { loadKeys } from './keys.js';
import './fly.css';

const SUN_TIME = DEFAULT_TIME;

/**
 * What the clock is set to, and therefore where the sun is.
 *
 * A late September morning by default: low enough to throw shadows down the
 * valleys, high enough to fly in. The start menu offers the evening and
 * the night beside it. It is that morning wherever the flight starts: the
 * start moves the clock to where the sun stands the same over its own
 * longitude (`lightInstant`), and so does a jump.
 *
 *   ?time=sunset                 the sun just above the field's horizon
 *   ?time=night                  the same evening, after dark
 *   ?time=now                    the real moment, wherever you are
 *   ?time=22:30                  that time today on the field's own clock
 *   ?time=22:30Z                 that time today in UTC
 *   ?time=2026-06-21T20:10:00Z   a particular instant
 *
 * A clock time needs to know where the field is, which is not known until the
 * start has been resolved, so here it gives the UTC reading and the start
 * moves the clock once it knows the zone (see `fieldClock` in main).
 */
function clockFrom(value) {
  // `sunset` and `night` wait for the field as well (see `light` in main).
  if (!value || value === 'default' || LIGHTS.includes(value)) return SUN_TIME;
  if (value === 'now') return new Date().toISOString();
  const clock = parseClock(value);
  if (clock) return new Date(fieldInstant({ ...clock, utc: true })).toISOString();
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? SUN_TIME : new Date(parsed).toISOString();
}
// Time acceleration. Cruise is the boring part of any flight, so it goes up to
// eight; close to the ground it is held back, because contact forces and the
// gear want small steps and a crash at eight times speed is not a landing.
//
// Eight is the top because that is where the simulation still holds together.
// At sixteen the autopilot's outer loops, which run once a frame, cover two
// seconds of flight per pass and lose a hundred knots before they catch it.
const RATES = [0.25, 0.5, 1, 2, 4, 8];
const LOW_RATE_CAP = 4;
const LOW_ALTITUDE = 300; // metres above ground
// How much of the night photograph is left under the lamps of distant towns.
// At full strength (a quarter opacity) the middle of a city is a grey sheet
// with the lamps lost on it; measured over Buenos Aires, docs/citylights.md.
const GLOW_UNDER_LAMPS = 0.45;
const KT = 0.514444;
// Below this, in knots over the ground, a thrust reverser is stowed: it has
// stopped being worth anything and started ingesting the runway.
const REVERSE_STOW_KT = 25;
const FT = 0.3048;
const DEG = Math.PI / 180;
const METERS_PER_DEGREE = 111320;
// What the glass says while the autopilot lands it: the three modes an Airbus
// annunciates between the minimums and a taxiing pace. descent.js.
const AUTOLAND = { land: 'LAND', flare: 'FLARE', rollout: 'ROLL OUT' };

// The valley route, for the autopilot's route mode and for anyone who wants to
// watch it flown rather than fly it. Altitudes are metres above sea level.
const ROUTE = [
  { name: 'Chambéry', lat: 45.632, lon: 5.905, msl: 1400, speed: 200 },
  { name: 'Montmélian', lat: 45.505, lon: 6.055, msl: 2600, speed: 250, gear: false, flaps: 0 },
  { name: 'Albertville', lat: 45.664, lon: 6.392, msl: 3000, speed: 260 },
  { name: 'Moûtiers', lat: 45.484, lon: 6.533, msl: 2900, speed: 230 },
  { name: 'Bozel', lat: 45.443, lon: 6.648, msl: 2450, speed: 170, radius: 700, gear: true, flaps: 1 },
  { name: 'Final 22', lat: 45.4186, lon: 6.664, msl: 2180, speed: 135, radius: 500, gear: true, flaps: 1 },
  { name: 'Courchevel', lat: 45.3992, lon: 6.6373, msl: 1960, speed: 115, radius: 200, gear: true, flaps: 2, land: true, glide: 0.105 },
];

const params = new URLSearchParams(window.location.search);
// Whether the wind is in this flight at all. Read here rather than beside the
// rest of the weather switches two thousand lines down, because the start
// needs it before the aeroplane is placed: `?wind=0` says that nothing about
// how this aeroplane flies may change without being asked, and re-aiming it
// onto a different runway on the strength of an observation is exactly that.
// Found by review, which also noticed it was spending four seconds of the
// loading screen on a fetch the flight had declared it did not want.
const windWanted = params.get('wind') !== '0';

// Tiles are kept between visits by a worker that only ever touches the tile
// services — see public/sw.js for why it keeps its hands off our own files.
if ('serviceWorker' in navigator && window.isSecureContext && params.get('sw') !== '0') {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(asset('sw.js')).catch(() => {
      // No worker is a slower simulator, not a broken one.
    });
  });
}
// Google's photogrammetry instead of our own world. Off unless asked for,
// because it is metered: one page load is one root-tileset request, and the
// project's daily allowance is shared with the other site on this key.
const googleMode = params.get('tiles') === 'google';
// True only once Google's tileset is actually in the scene, which is not the
// same thing as having asked for it: every way it can fail leaves this false
// and our own world standing. Read by the ground-height fallback and by the
// frame loop, both of which run before and after the block that sets it.
let googleWorld = false;

// The key, asked for here rather than where it is used.
//
// Measured on the deployed site, which is the only place it can be measured:
// asking for keys.json down in main() put a 59-byte file on our own origin
// behind everything the viewer had already queued — terrain, twelve
// orthophotos, the flight model's WebAssembly, three cities of baked
// buildings. The empty answer took 8997 ms against a three-second deadline,
// so a site with a perfectly good key quietly flew on our own world. Asked
// for here, before the viewer exists and before it has queued anything, the
// same answer arrives at 1064 ms.
//
// Only the key. The tileset is *not* started here, although it would be
// faster: creating it is a root tileset request, which is the unit Google
// bills and the unit the daily cap counts. main() waits on the start menu
// long before it reaches the Google block, so starting the tileset here
// would spend one of the day's fifty on somebody who opened the page and
// closed it again without choosing a flight. Found by review. The tileset
// goes to a different host anyway, so it never had this queue's problem.
const keysReady = googleMode ? loadKeys().catch(() => ({})) : null;
const useJsbsim = (params.get('fdm') ?? 'jsbsim') !== 'simple';
// The same reasoning as the key above, for the two large files of our own that
// a flight waits for. Both used to be asked for at the point start-up needed
// them, which is late and one after the other: the flight model after the
// scene and the survey, the world index after that when the start is an
// ident. Neither depends on anything in between, so they are asked for here
// and are on their way while the scene is being built.
//
// The flight model always: with the menu up it is ready by the time a field
// has been picked. The aeroplane is the one the URL names, or the menu's
// default; if the menu changes it, createFdm fetches the right files as it
// always did and these few kilobytes were the cost of guessing.
//
// The index only when this start needs it before the aeroplane can be
// placed. A megabyte that is not on the critical path should not
// compete with what is: from Chambéry it is still fetched last, once you are
// flying, and with the menu up the dice ask for it themselves.
if (useJsbsim) warmFdm(typeFor(params.get('aircraft')));
// And what the clouds are cut from, by a worker. Until it is there the sky is
// Cesium's, without clouds; asked for only when the cockpit was about to
// appear, that lasted for the first seconds of every flight.
if (params.get('sky') !== '0' && params.get('air') !== '0') {
  readyNoise(9, { makeWorker: () => new Worker(new URL('./noiseworker.js', import.meta.url), { type: 'module' }) });
}
{
  const byIdent = Boolean(placeFor(params.get('start'))?.icao);
  if (byIdent && !(params.has('lat') && params.has('lon'))) loadAirports().catch(() => {});
}
const loading = document.querySelector('#loading');
// The menu goes up first and reports the loading underneath itself, so the two
// run at once: by the time the regions have been read the aeroplane is ready
// to be put somewhere. A URL that already names a start gets no menu.
const startMenu = askWhereToStart(params);
// The queue of surprise fields, reachable while the menu is still up — which
// is before window.__fly exists, and exactly when scripts/dice-check.mjs
// wants to watch it fill.
window.__dice = startMenu.dice;
const status = (text) => {
  loading.textContent = text;
  startMenu.status(text);
};
const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, value));

// The aerodrome OpenStreetMap knows about, for the map to draw: runways,
// taxiways and stands. Filled by the stand chooser when the flight begins on
// a parking position, and by the taxi router every time it plots a route.
//
// Here rather than inside main() because the stand is chosen in the first
// seconds of start-up and the map is updated in the last line of every frame,
// and a `let` between the two would be read before it is declared.
let fieldGround = null;

async function main() {
  status('Loading airfields…');
  // Everything the builder has produced. Two of them are mountain strips and
  // the rest are the valley fields you would actually divert to.
  // Then the American ones, surveyed from USGS lidar instead of IGN.
  const AIRPORT_IDS = [
    'lflb', 'lflj', 'lsgg', 'lfli', 'lflp', 'lfhm', 'lfkx', 'lfhu', 'lfle',
    '2nc0', 'ktex', 'kavx', 'ksez', '3u2', 'u60', 'kjac',
  ];
  const loaded = Object.fromEntries(
    await Promise.all(
      AIRPORT_IDS.map(async (id) => [id, await fetchData(asset(`fly/${id}.json`))]),
    ),
  );
  const [lflb, lflj] = [loaded.lflb, loaded.lflj];

  status('Connecting terrain and aerial imagery…');
  // Without the ground there is nothing to stand on, so a start waits for the
  // terrain server, some four minutes, and says so. In flight nobody waits:
  // one round, and whoever asked comes back later. See terrainretry.js.
  const GROUND_TRIES = 12;
  let starting = true;
  const groundIsLate = () => status('The terrain server is not answering. Trying again…');
  let sceneTime = clockFrom(params.get('time'));
  const { viewer, scene, terrain } = await createScene(document.querySelector('#scene'), {
    time: sceneTime,
    persistence: { tries: GROUND_TRIES, onWait: groundIsLate },
    showDrawErrors: false,
  });
  // A picture that fails is followed by the next one, and a flight that
  // really cannot go on says so and offers the way back (keepgoing.js).
  // `flightNow` is where the aeroplane is, once there is one.
  let flightNow = () => null;
  let onStopped = () => {};
  const stopFlight = (kind) => {
    viewer.useDefaultRenderLoop = false;
    try {
      onStopped();
    } catch (error) {
      console.error('stop', error); // the card comes whatever else fails
    }
    const place = flightNow();
    const at = place && {
      ...place,
      leastKias: vrefFor(type, 0) + 20,
      field: place.onGround ? nearestAirports(place.lat, place.lon, 1, 5)[0]?.ident : undefined,
    };
    const text = describeStop(kind, { flying: Boolean(at) && !at.onGround });
    const card = createCrashCard({
      name: 'stopped',
      onAgain: () => {
        card.busy('Loading…');
        const to = resumeAddress(window.location.href, at);
        // The same address again is not a visit to it in every browser.
        if (to === window.location.href) window.location.reload();
        else window.location.replace(to);
      },
      onMenu: () => backToStart(),
    });
    card.show(text);
  };
  // Off while scripts/ measure the sound: then nothing is wrong with a loop
  // that has ended, and it is not started again.
  let drawingWanted = true;
  const redraw = createRedraw({
    // Two frames on: Cesium's loop looks once more whether it is still wanted
    // and then ends. Set going before that, there would be two of them.
    restart: (done) => requestAnimationFrame(() => requestAnimationFrame(() => {
      if (!redraw.over && drawingWanted) viewer.useDefaultRenderLoop = true;
      done();
    })),
    onLost: stopFlight,
  });
  scene.renderError.addEventListener((_, error) => redraw.failed(error));
  scene.postRender.addEventListener(() => redraw.drew());
  scene.canvas.addEventListener('webglcontextlost', () => redraw.lost('graphics'));
  // The sea is a material on the whole globe, and a globe that gets one
  // makes every ground program again. So it is laid now, before the first
  // frame, and not seconds later with the sky, when the tiles of the start
  // have been drawn behind the loading screen. Here and not in scene.js: a
  // page that takes that file and no sky would get a sea nobody lights.
  // `?sky=0` has no sea at all, so it gets none to take away again.
  if (params.get('sky') !== '0') laySea(viewer);
  // No world until there is a place to see it from. Cesium starts with its
  // camera in space over the Americas and draws that every frame, behind a
  // loading screen that is opaque, for as long as the loading lasts; and it
  // fetches terrain and photographs for it, for a flight that may begin in
  // Amsterdam. So until the start is known the camera looks out into space,
  // away from the earth. Cesium still loads its two root tiles, which it
  // does whatever the camera sees (QuadtreePrimitive selectTilesForRendering),
  // so the first frame has a coarse world under it as before; nothing below
  // them is visible, so nothing below them is asked for. `showWorldFrom`
  // then puts the camera where the flight begins, and the tiles fetched
  // behind the loading screen are the ones the first frame needs.
  {
    const away = Cartesian3.fromDegrees(0, 0, 20000000);
    viewer.camera.setView({
      destination: away,
      orientation: { direction: Cartesian3.normalize(away, new Cartesian3()), up: Cartesian3.UNIT_Z },
    });
  }
  // The global photograph under everything is asked for again when a tile of
  // it does not arrive; Cesium on its own asks once and leaves the ground
  // bare or blurred. Done here, before the first frame is drawn, rather than
  // in providers.js: that file is copied by randomlander, and this needs
  // nothing from it. Only this layer — on the national ones a failed tile is
  // how "not our country" is said. See imageryretry.js.
  retryImagery(viewer.imageryLayers.get(0).imageryProvider, {
    cancelled: (request) => request?.state === RequestState.CANCELLED,
  });

  /** Fills in the heights of `points`, or throws when not one of them came. */
  const sampleGround = (points) => persist(async () => {
    await sampleTerrainMostDetailed(terrain, points);
    if (!points.some((point) => Number.isFinite(point.height))) {
      throw new Error('the terrain server is not answering, try again in a few minutes');
    }
  }, { tries: starting ? GROUND_TRIES : 1, onWait: groundIsLate, silentMs: 0 });

  // IGN heights are above sea level, the terrain renders above the ellipsoid.
  // The difference is the geoid undulation, measured here rather than assumed:
  // the median gap along the flat runway at Chambéry, where a 30 m DEM is
  // accurate. It comes out at 49.5 m, the EGM2008 value for Savoie, and it is
  // what every height in this file is shifted by.
  // Each airfield is placed against the terrain it will actually be drawn on,
  // not against an absolute datum.
  //
  // The surveyed heights are above sea level and the terrain renders above the
  // ellipsoid, so a geoid offset is needed in any case — about +49.5 m here.
  // But measuring it once at Chambéry and using it everywhere was wrong, and
  // Courchevel showed why: the survey put its runway seventeen metres below
  // the streamed terrain around it, so cutting the globe away over the strip
  // left the aeroplane at the bottom of a seventeen-metre trench, looking at
  // black sky, bouncing off the walls on the take-off roll.
  //
  // Seventeen metres is not a geoid error. It is a 30 m DEM smoothing away a
  // shelf cut into a mountain. So the offset is measured per airfield, along
  // its own runway, and absorbs both: the geoid, and the DEM's own opinion of
  // the ground there. The absolute altitude is then a little off at Courchevel
  // and the *slope* — the whole reason that airfield is interesting — is
  // exactly as surveyed. That is the right way round.
  const measureDatum = async (airport) => {
    const centre = airport.runways[0].centre;
    const step = Math.max(1, Math.floor(centre.length / 12));
    const picks = centre.filter((_, i) => i % step === 0);
    const probes = picks.map((point) => Cartographic.fromDegrees(point.lon, point.lat));
    // The ridge at Mountain Air needs a separate height on either side.
    // Ask in the same tile batch as the datum, without biasing its median.
    const banks = airport.id === '2nc0' ? clipEdges(centre) : [];
    const edges = banks.flat().map(p => Cartographic.fromDegrees(p.lon, p.lat));
    await sampleGround([...probes, ...edges]);
    if (edges.length && edges.every(p => Number.isFinite(p.height))) {
      banks.flat().forEach((p, i) => { p.h = edges[i].height; });
      airport.runways[0].banks = banks;
    }
    const deltas = probes
      .map((probe, i) => probe.height - picks[i].h)
      .filter(Number.isFinite)
      .sort((a, b) => a - b);
    return deltas.length ? deltas[Math.floor(deltas.length / 2)] : 0;
  };
  // Measured when a field is first wanted, not all sixteen at boot. Every
  // survey asks for the most detailed terrain along its runway, and measured
  // on 2026-12-25 that was 40 terrain tiles and 3.0 MB before the start menu
  // had anything to say — Chambéry, Geneva, Jackson Hole and Catalina for a
  // visitor about to take off from Schiphol, on a tablet's connection. Now
  // Chambéry and Courchevel are measured at boot, because the default route
  // and the altimeter's fallback are theirs; the fields near the start before
  // the flight begins; and the rest once the aeroplane comes within
  // SURVEY_KM of them, which at any speed this simulator flies is minutes
  // before their runway is in sight. The tiles it fetches then are the same
  // ones the globe is about to draw.
  const datums = {};
  // Chambéry's is the one used for altitudes away from an airfield, because it
  // is flat enough for a 30 m DEM to be honest there.
  // The altimeter reads height above sea level, and the terrain is delivered
  // as height above the ellipsoid; the difference is the geoid, which is 50 m
  // in Savoie and 44 in Antwerp. It follows the field you are at whenever the
  // field's own elevation is known, so the altimeter reads what the plate
  // says rather than what Chambery says.
  // Set once Chambéry has been surveyed, below, before anything reads it.
  let datum = 0;
  /**
   * The datum from a field's published elevation and the ground measured
   * under it. That difference is the geoid, and the geoid is never outside
   * -107 m (south of India) to +86 m (New Guinea). A measurement that says
   * otherwise is the terrain not being there yet — the feed answering with
   * the last ground it had, which at boot is another field entirely — and
   * believing it moves the altimeter by hundreds of feet for the whole
   * flight. Seen leaving KSNA for Catalina: 60 ft on the tape at 1256 ft
   * above the water. So a bad one is not used, and the field is measured
   * again every frame until the terrain answers with something possible.
   */
  let datumWanted = null;
  const GEOID_MIN = -110;
  const GEOID_MAX = 90;
  function setDatum(place, ground) {
    const measured = ground - place.elevationFt * FT;
    if (measured >= GEOID_MIN && measured <= GEOID_MAX) {
      datum = measured;
      datumWanted = null;
      return;
    }
    datumWanted = { lat: place.lat, lon: place.lon, elevationFt: place.elevationFt };
  }
  function retryDatum() {
    if (!datumWanted) return;
    const ground = terrainService.heightAt(datumWanted.lat, datumWanted.lon, false);
    if (Number.isFinite(ground)) setDatum(datumWanted, ground);
  }

  /**
   * A runway is a designed surface, so its profile has to be smooth. The
   * survey is sampled every ten metres and its node-to-node slope wanders by
   * up to five per cent; a five per cent kink taken at fifty metres a second
   * is an instantaneous 2.6 m/s kick, which is why the aeroplane bounced
   * nineteen times on the way down Courchevel. A binomial filter over five
   * points — fifty metres — takes the kinks out and leaves the 12.65% mean
   * slope and the 19.6% steepest section exactly where they were.
   */
  const smoothProfile = (points) => {
    if (points.length < 5) return points;
    const h = points.map((point) => point.h);
    const weights = [1, 4, 6, 4, 1];
    const out = h.map((_, i) => {
      let sum = 0;
      let total = 0;
      for (let k = -2; k <= 2; k += 1) {
        const j = i + k;
        if (j < 0 || j >= h.length) continue;
        const w = weights[k + 2];
        sum += h[j] * w;
        total += w;
      }
      return sum / total;
    });
    // The ends are where the aeroplane meets the terrain, so they stay put.
    out[0] = h[0];
    out[out.length - 1] = h[h.length - 1];
    return points.map((point, i) => ({ ...point, h: out[i] }));
  };

  const lift = (airport, offset) => ({
    ...airport,
    runways: airport.runways.map((runway) => ({
      ...runway,
      centre: smoothProfile(runway.centre).map((point) => ({ ...point, h: point.h + offset })),
    })),
    surfaces: airport.surfaces.map((surface) => ({
      ...surface,
      points: surface.points.map((point) => ({ ...point, h: point.h + offset })),
    })),
  });
  // Filled field by field by surveyField below; only what is in here is drawn
  // and flown on. `loaded` is the list of baked fields, built or not yet.
  const airports = {};
  const built = {};
  const runwayProbes = [];
  // The built airports' surveys, plus a paper runway for whichever field in
  // the index the aeroplane is near; see strip.js. Rebuilt into one array
  // rather than spread on every call, because this is read every frame.
  // The built airports' surveys, then the aerodrome platform for whichever
  // field the aeroplane is at, then the paper runway strip. First answer
  // wins, so the order is the order of how much each one knows: a survey, a
  // whole aerodrome smoothed from OpenStreetMap's pavement, a single runway
  // corridor smoothed along its centreline.
  let probes = runwayProbes;
  let strip = null;
  let stripWanted = null;
  let platform = null;
  let platformFrom = null;
  // Which field's runways have been checked against OpenStreetMap, so the
  // check happens once a field rather than once a frame.
  let runwaysChecked = null;
  // Which field the OpenStreetMap layout has been asked for, and how many
  // times asking has failed.
  let groundWanted = null;
  let groundTries = 0;
  // Which field `fieldGround` belongs to. It used to belong to nothing: once
  // one aerodrome's layout had loaded it stayed, so landing at the next field
  // flattened a platform from the last one and marked the new field's
  // runways as checked against the old field's asphalt. Found by review.
  let fieldGroundFor = null;
  const nearIdent = () =>
    airportsReady() ? nearestAirports(aircraft.lat, aircraft.lon, 1, 25)[0]?.ident ?? null : null;
  const rebuildProbes = () => {
    probes = [...runwayProbes, platform?.probe, strip?.probe].filter(Boolean);
  };

  // ---- the baked fields, surveyed when they are wanted ---------------------
  const SURVEY_KM = 80;
  const surveys = {};
  const surveyFailed = {};
  const middleOf = (id) => {
    const centre = loaded[id].runways[0].centre;
    return centre[Math.floor(centre.length / 2)];
  };
  /** Measures one baked field against the terrain, then draws it. Once. */
  function surveyField(id) {
    surveys[id] ??= (async () => {
      datums[id] = await measureDatum(loaded[id]);
      airports[id] = lift(loaded[id], datums[id]);
      built[id] = { id, ...addAirport(viewer, airports[id]) };
      // Google's photogrammetry has its own pavement; see where it is enabled.
      if (googleWorld) {
        built[id].pavement.show = false;
        built[id].paint.show = false;
      }
      runwayProbes.push(runwayGround(airports[id]));
      rebuildProbes();
      return built[id];
    })().catch((error) => {
      // Asked again on a later pass rather than never, but not every frame.
      delete surveys[id];
      surveyFailed[id] = performance.now();
      throw error;
    });
    return surveys[id];
  }
  /** Every baked field within SURVEY_KM of a point, all in flight at once. */
  function surveyNear(lat, lon) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return Promise.resolve([]);
    const now = performance.now();
    return Promise.all(
      AIRPORT_IDS.filter((id) => {
        const at = middleOf(id);
        const km = Math.hypot(
          (at.lat - lat) * METERS_PER_DEGREE,
          (at.lon - lon) * METERS_PER_DEGREE * Math.cos(lat * DEG),
        ) / 1000;
        if (km >= SURVEY_KM) return false;
        return Boolean(surveys[id]) || now - (surveyFailed[id] ?? -Infinity) > 30000;
      }).map(surveyField),
    );
  }
  // How often the frame loop looks; an aeroplane covers a kilometre at most.
  let surveyLookedAt = -Infinity;

  status('Surveying the airfields against the terrain…');
  await Promise.all(['lflb', 'lflj'].map(surveyField));
  datum = datums.lflb;
  /**
   * Lays a flat strip over the nearest field. Cheap to ask for often: it does
   * nothing unless the field has changed, and one terrain sample when it has.
   */
  async function wantStrip(lat, lon) {
    if (!airportsReady()) return;
    const near = nearestAirports(lat, lon, 1, 5)[0];
    if (!near || near.ident === strip?.ident || near.ident === stripWanted) return;
    stripWanted = near.ident;
    try {
      const probe = await buildStrip(terrain, near);
      if (probe && stripWanted === near.ident) {
        strip = { ident: near.ident, probe };
        rebuildProbes();
      }
    } catch (error) {
      console.warn('baan', error);
    } finally {
      if (stripWanted === near.ident) stripWanted = null;
    }
  }

  // Only one airport's hole may be in the globe at a time; see clipGlobeTo.
  // Whichever is within fifteen kilometres gets it, and otherwise none does.
  const updateClipping = (lat, lon) => {
    let nearest = null;
    let best = 15000;
    for (const airport of Object.values(built)) {
      const d = Math.hypot(
        (airport.centre.lat - lat) * METERS_PER_DEGREE,
        (airport.centre.lon - lon) * METERS_PER_DEGREE * Math.cos(lat * DEG),
      );
      if (d < best) {
        best = d;
        nearest = airport;
      }
    }
    clipGlobeTo(viewer, nearest);
  };

  // Ground under the aircraft, anywhere. The airport survey wins where it has
  // something to say; elsewhere a patch of terrain that follows the aeroplane.
  // The globe is the last resort rather than the first: it only knows tiles it
  // has drawn and answers for the rest with whatever is nearest, which on one
  // approach was a 2600 m peak half a valley away.
  const terrainService = createTerrainService(terrain, {
    onError: (error) => console.warn('terrein', error),
  });
  let lastGround = airports.lflb.runways[0].centre[0].h;
  // Close to the ground the terrain patch is read conservatively; see
  // terrain.js for why interpolating there puts you inside a hillside.
  let lowFlying = false;
  const groundHeight = (lat, lon) => {
    const sampled = terrainService.heightAt(lat, lon, lowFlying);
    for (const probe of probes) {
      const survey = probe(lat, lon);
      if (!survey) continue;
      // On the pavement the survey wins outright; across the skirt it hands
      // over to the terrain, so taxiing off the edge is a slope and not a step.
      lastGround =
        survey.weight >= 1 || sampled === null
          ? survey.h
          : survey.h * survey.weight + sampled * (1 - survey.weight);
      return lastGround;
    }
    if (sampled !== null) {
      lastGround = sampled;
      return lastGround;
    }
    // A gap in the patch. Repeating the last height would fly the aeroplane
    // onto a surface that is not there, which is worse than a coarse answer.
    const drawn = scene.globe.getHeight(Cartographic.fromDegrees(lon, lat));
    if (Number.isFinite(drawn) && drawn > -400 && drawn < 9000) lastGround = drawn;
    else if (googleWorld && !blindWarned) {
      // With Google's tiles on, the globe is hidden and stops updating its
      // surface, so this last resort has quietly gone away: a gap in the
      // patch now repeats the last height, which is the very thing the line
      // above exists to prevent. Once, loudly, rather than every frame.
      // Found by review.
      blindWarned = true;
      console.warn(
        'No terrain height here and the globe is hidden by ?tiles=google: '
        + 'the aeroplane is flying on the last height it had.',
      );
      panel.notice('No ground height here — flying on the last one');
    }
    return lastGround;
  };

  // Said once, by groundHeight above, and only in Google mode.
  let blindWarned = false;
  const threshold = airports.lflj.runways[0].centre[0];
  const route = ROUTE.map((leg) =>
    leg.land
      ? { ...leg, lat: threshold.lat, lon: threshold.lon, alt: threshold.h, heading: airports.lflj.runways[0].heading }
      : { ...leg, alt: leg.msl + datum },
  );

  // ---- which aeroplane ----------------------------------------------------
  // The URL may already say; otherwise the menu writes its answer into these
  // same params before anything below is read, because every function that
  // uses the type is called after the menu has been answered.
  let type = typeFor(params.get('aircraft'));
  // The point-mass model in flight.js is the PC-24's and only the PC-24's, so
  // ?fdm=simple flies that whatever was asked for. Better one line here than
  // an A380 that weighs eight tonnes.
  if (!useJsbsim) type = FLEET.pc24;

  // ---- where to begin -----------------------------------------------------
  // Ground to the point the flight model is positioned by, wheels down: the
  // height of the centre of gravity over the runway when it is parked, which
  // is 1.6 m on the PC-24 and 5.6 m on an aeroplane with two-storey wheels.
  const bearingTo = (from, to) => {
    const east = (to.lon - from.lon) * Math.cos(from.lat * DEG);
    return ((Math.atan2(east, to.lat - from.lat) / DEG) + 360) % 360;
  };

  function resolvePlace(place) {
    if (place.airport) {
      const runway = airports[place.airport].runways[0];
      const centre = runway.centre;
      // Which end to line up on. At Courchevel this is the whole difference
      // between a departure and a very short one: you take off downhill, on
      // 04 from the top, and land uphill on 22. The data starts at the low
      // end, so a naive "first point, stored heading" points you up the slope.
      const start = place.end === 'high' ? centre.length - 3 : 2;
      const towards = place.end === 'high' ? centre.length - 6 : 5;
      const point = centre[Math.max(0, Math.min(centre.length - 1, start))];
      const aim = centre[Math.max(0, Math.min(centre.length - 1, towards))];
      const east = (aim.lon - point.lon) * Math.cos(point.lat * DEG);
      const heading = ((Math.atan2(east, aim.lat - point.lat) / DEG) + 360) % 360;
      return { ...place, lat: point.lat, lon: point.lon, alt: point.h + type.parkedCg, heading };
    }
    return { ...place, alt: place.msl + datum, heading: place.heading ?? bearingTo(place, route[6]) };
  }

  /**
   * Airfields from OurAirports have an elevation above sea level and no
   * survey, so their height comes from the terrain the viewer will actually
   * draw — measured at the spot, the same trick used for the built airports.
   */
  async function resolveWorldPlace(place) {
    const probe = [Cartographic.fromDegrees(place.lon, place.lat)];
    await sampleGround(probe);
    const ground = probe[0].height;
    return { ...place, alt: ground + type.parkedCg, groundHeight: ground };
  }

  /**
   * Puts the camera roughly where the cockpit will be, so that the globe
   * loads from there. The frame loop takes the camera over once the flight
   * begins; until then this only decides which tiles come down first, so a
   * height from the field's published elevation is near enough.
   */
  function showWorldFrom(place) {
    if (Number.isFinite(place?.lat) && Number.isFinite(place?.lon)) {
      const height = Number.isFinite(place.alt) ? place.alt
        : Number.isFinite(place.elevationFt) ? place.elevationFt * FT + datum
          : Number.isFinite(place.msl) ? place.msl + datum : 0;
      viewer.camera.setView({
        destination: Cartesian3.fromDegrees(place.lon, place.lat, height + 3),
        orientation: { heading: CesiumMath.toRadians(place.heading ?? 0), pitch: CesiumMath.toRadians(-2), roll: 0 },
      });
    }
  }

  /**
   * Puts a field start on the surface the flight model will actually feel.
   *
   * The same patch of grass gets measured twice. The place is resolved against
   * the terrain at its exact spot, while the model is fed from the patch that
   * follows the aeroplane — sampled every fifty metres, and read as the
   * highest of the four corners around it whenever the ground is close. Over
   * the ten Flemish fields the two differ by 0 to 0.27 m, the patch reading
   * high, so the model's own floor moved under a parked aeroplane; and which
   * way it moved depended on whether the patch had arrived yet, because the
   * feed falls back to the last ground it knew.
   *
   * So the patch is filled first, here, and then gets the last word: whatever
   * it says is the ground is the ground, and the wheels are put on it. The
   * built airports are not in this — their feed is the runway survey, the same
   * source `resolvePlace` lines them up with.
   */
  async function placeOnFeed(place) {
    if (!place.onGround || !place.terrainStart) return place;
    status('Measuring the ground…');
    const primed = await terrainService.prime(place.lat, place.lon, true);
    await wantStrip(place.lat, place.lon);
    // Read it the way the first frame will: low, conservatively, and through
    // the whole feed rather than the terrain patch alone — the field may have
    // a flat strip over it by now, and that is what the wheels will touch.
    lowFlying = true;
    if (primed === null) {
      // The patch did not come. The feed would answer with the last ground it
      // knew, which is another field's; the height measured at the spot is
      // this one's, and stands until the patch arrives.
      lastGround = place.groundHeight;
      return place;
    }
    const feed = groundHeight(place.lat, place.lon);
    if (!Number.isFinite(feed)) return place;
    return { ...place, groundHeight: feed, alt: feed + type.parkedCg };
  }

  // A place can also come straight out of the URL, which is the whole point of
  // a simulator whose scenery is the world rather than a built area.
  const fromUrl =
    params.has('lat') && params.has('lon')
      ? {
          id: 'url',
          name: `${Number(params.get('lat')).toFixed(3)}, ${Number(params.get('lon')).toFixed(3)}`,
          lat: Number(params.get('lat')),
          lon: Number(params.get('lon')),
          msl: Number(params.get('alt') ?? 3000),
          heading: Number(params.get('hdg') ?? 0),
          speed: Number(params.get('speed') ?? 250),
          throttle: 0.6,
        }
      : null;
  // Whatever the menu was answered with, if it was shown at all. It has had
  // the whole load to be answered in, and it writes its answer into the URL,
  // so a reload lands where you chose instead of back at the menu.
  const picked = await startMenu.chosen;
  // The menu may have changed the aeroplane as well as the place.
  if (useJsbsim) type = typeFor(params.get('aircraft'));
  // And the time of day, which until now was only what the link said.
  sceneTime = clockFrom(params.get('time'));
  // The light that follows the field, here and on a jump, or null when a
  // clock or an instant was asked for. A link that names no time is morning.
  const light = LIGHTS.includes(params.get('time'))
    ? params.get('time')
    : sceneTime === SUN_TIME ? 'morning' : null;
  const wanted = picked ?? params.get('start');
  let startPlace =
    fromUrl ??
    placeFor(wanted) ??
    findPlace('lflb');

  // A start place may name an airfield rather than hold a position. The menu
  // knew how to look one up; booting straight into one did not, so
  // ?start=kiewit built a place with no coordinates at all — latitude NaN,
  // altitude NaN, and an aeroplane dropped into a sky it had never been put
  // in, with the loading screen still up because nothing could finish.
  // The middle of the field, which is not where the aeroplane is: at
  // Schiphol the threshold of the Polderbaan is five kilometres from the
  // terminal. Everything that asks OpenStreetMap about this airfield asks
  // around this point, so one fetch covers the stands and the runways and
  // the second question is answered out of the cache.
  let fieldCentre = null;
  if (startPlace.icao) {
    status('Finding the airfield…');
    await loadAirports();
    const found = searchAirports(startPlace.icao, 1)[0];
    // Which way round the field is being used. A real flight does not begin
    // on the runway that happens to be first in the database; it begins on
    // the one the wind has chosen, and at a field with six runways that is
    // rarely the same one. The observation is the field's own station where
    // there is one, and the whole thing is allowed to fail: no wind, no
    // opinion, and the start is the one this simulator always had.
    const startWind = found && windWanted ? await observationNear(found.lat, found.lon) : null;
    const end = found ? departureEnd(found, startWind, (type.minRunwayFt ?? 0) * FT) : null;
    const lined = found && startFrom(found, end);
    if (lined) {
      startPlace = { ...lined, name: startPlace.name, note: startPlace.note };
      fieldCentre = { lat: found.lat, lon: found.lon };
    } else startPlace = findPlace('lflb');
  }

  // The baked fields round the start, before anything is resolved against
  // them: a curated place names its field and has no position of its own.
  {
    const at = Number.isFinite(startPlace.lat)
      ? startPlace
      : startPlace.airport ? middleOf(startPlace.airport) : null;
    if (at) {
      status('Surveying the airfield against the terrain…');
      await surveyNear(at.lat, at.lon);
    }
  }

  // ---- on the runway, or at a stand ---------------------------------------
  // Where the Taxi button sends you back to once you are out on the apron.
  // It is taken here, before the start may be moved onto a stand, because
  // after that the aeroplane is no longer standing on the runway it is going
  // to use and nothing else in the file knows where that runway was.
  //
  // A hand-built field is a place that names a runway rather than a position
  // — Chambéry has no latitude in places.js, it has `airport: 'lflb'` — so it
  // is resolved here first. That costs nothing: resolvePlace reads the survey
  // and does no work twice.
  const lineUp = Number.isFinite(startPlace.lat)
    ? startPlace
    : startPlace.airport
      ? resolvePlace(startPlace)
      : null;
  // The world can start loading now: the stand, the flight model and the
  // last measurements below take seconds, and this is where the aeroplane
  // will be, give or take an apron.
  if (lineUp) showWorldFrom(lineUp);
  let departure =
    startPlace.onGround && lineUp
      ? { lat: lineUp.lat, lon: lineUp.lon, ref: startPlace.runwayId ?? '' }
      : null;

  /**
   * Puts the aeroplane on a parking position instead of on the runway.
   *
   * `?from=stand` asks for the fitting one, `?gate=B12` for that one by name.
   * The stands are OpenStreetMap's, fetched by ground.js — the same fetch and
   * the same cache the Taxi button uses a minute later, which is the point of
   * that module existing.
   *
   * It fails softly and on purpose. Overpass is a free shared service that is
   * sometimes busy, and plenty of fields have no stands mapped at all; in
   * either case the flight starts on the runway, which is where it would have
   * started anyway, and the notice says why.
   */
  let standedAt = null;
  if ((params.get('from') === 'stand' || params.has('gate')) && startPlace.onGround && lineUp) {
    status('Looking for a stand…');
    try {
      const centre = fieldCentre ?? lineUp;
      const ground = await groundAt(centre.lat, centre.lon, { onNotice: status });
      fieldGround = ground;
      fieldGroundFor = airportsReady() ? nearestAirports(centre.lat, centre.lon, 1, 25)[0]?.ident ?? null : null;
      groundWanted = fieldGroundFor;
      const gate = params.get('gate');
      const picked = chooseStand(ground, { pitch: type.standPitchM, ref: gate });
      if (!picked) {
        standedAt = { trouble: gate ? `No stand called ${gate} here` : 'No stands mapped here' };
      } else {
        startPlace = {
          ...startPlace,
          lat: picked.stand.lat,
          lon: picked.stand.lon,
          heading: picked.stand.heading ?? lineUp.heading,
          // A stand is off the survey even at a field that has one, so its
          // height comes from the terrain like any other patch of ground —
          // which is what `terrainStart` means. Leaving `airport` set would
          // put the aeroplane back on the runway centreline a moment later,
          // because that is resolvePlace's whole job.
          airport: undefined,
          terrainStart: true,
          // Clean and still at the gate, the way an aeroplane waits.
          flaps: 0,
          onStand: true,
        };
        standedAt = picked;
      }
    } catch (error) {
      standedAt = { trouble: error.message };
    }
  }

  // `?time=22:30` is half past ten at the field. Its zone is asked for as
  // soon as there is a position, alongside the flight model's start, and the
  // clock is moved once — before anything that keeps time reads it.
  const fieldClock = parseClock(params.get('time'));
  const zoneAnswer =
    fieldClock && !fieldClock.utc && lineUp ? askZone(lineUp.lat, lineUp.lon) : null;
  status('Starting the flight model…');
  const resolved = startPlace.terrainStart ? await resolveWorldPlace(startPlace) : resolvePlace(startPlace);
  showWorldFrom(resolved);
  const start = await placeOnFeed(resolved);
  terrainService.update({ lat: start.lat, lon: start.lon, agl: start.onGround ? 0 : 1500 });
  // Keep a height that was measured at the spot. The feed below falls back to
  // the last ground it knew, which at boot is the Alpine runway this file
  // starts over — and handing JSBSim that for a field in Limburg puts the
  // aeroplane two hundred metres above its own wheels. goTo has always used
  // ??; this line did not, which is the whole difference between picking
  // Kiewit from the menu and starting there.
  start.groundHeight = start.groundHeight ?? groundHeight(start.lat, start.lon);
  if (fieldClock && !fieldClock.utc) {
    const zone = await (zoneAnswer ?? askZone(start.lat, start.lon));
    sceneTime = new Date(fieldInstant(fieldClock, { zone, lon: start.lon })).toISOString();
  } else if (light) {
    // The morning, sunset or night of this field and not of Chambéry, or
    // half the world's airfields open their morning in the dark.
    sceneTime = new Date(lightInstant(light, start.lat, start.lon)).toISOString();
  }
  viewer.clock.currentTime = JulianDate.fromIso8601(sceneTime);
  if (start.elevationFt !== undefined && Number.isFinite(start.groundHeight)) {
    setDatum(start, start.groundHeight);
  } else if (Number.isFinite(datums[startPlace.airport])) {
    // A surveyed field carries its own datum, measured along its own runway.
    // Chambéry's is 49.5 m, the Savoie geoid; in North Carolina the geoid is
    // about -32, so starting at Mountain Air on Chambéry's read 4130 ft on a
    // runway that is 4387 at its low end.
    datum = datums[startPlace.airport];
  }

  let sim;
  if (useJsbsim) {
    const fdm = await createFdm(start, { onStatus: status, type });
    sim = {
      name: 'JSBSim',
      aircraft: fdm.aircraft,
      step: (input, dt, ground) => fdm.step(input, dt, ground),
      routeAutopilot: (state, dt) => routeAutopilot(fdm, route, state, dt),
      holdAutopilot: (target, dt) => holdAutopilot(fdm, target, dt),
      setGear: (down) => fdm.setGear(down),
      setFlaps: (notch) => fdm.setFlaps(notch),
      setBrakes: (on) => fdm.setBrakes(on),
      setSoft: (soft) => fdm.setSoft(soft),
      setSpeedbrake: (on) => fdm.setSpeedbrake(on),
      get speedbrake() {
        return fdm.speedbrake;
      },
      teleport: (place) => fdm.reset(place),
      loadFuel: (kg) => fdm.loadFuel(kg),
      get: (prop) => fdm.get(prop),
      // Writing a property by hand is for the measuring scripts in scripts/
      // and for the console; nothing in the page uses it.
      set: (prop, value) => fdm.set(prop, value),
      setWind: (vector) => fdm.setWind(vector),
      setAir: (air) => fdm.setAir(air),
      setStandardAir: () => fdm.setStandardAir(),
    };
  } else {
    const aircraft = createAircraft(start);
    sim = {
      name: 'point-mass',
      aircraft,
      step: (input, dt, ground) => {
        aircraft.throttle = input.throttle;
        aircraft.reverse = input.throttle < 0 ? 1 : 0;
        simpleStep(aircraft, input, dt, ground);
        // The point-mass model has no atmosphere, so the glass is given the
        // true airspeed as indicated. Below ten thousand feet the two are
        // close; above it the number is optimistic and says so in the docs.
        aircraft.kias = aircraft.speed / KT;
        aircraft.agl = ground === null ? undefined : aircraft.alt - ground;
        return aircraft;
      },
      routeAutopilot: (state) => simpleAutopilot(aircraft, route, state),
      holdAutopilot: () => ({ pitch: 0, roll: 0, throttle: aircraft.throttle }),
      setGear: (down) => {
        aircraft.gear = down;
      },
      setFlaps: (notch) => {
        aircraft.flaps = notch;
      },
      setBrakes: (on) => {
        aircraft.brakes = on;
      },
      setSoft: () => {},
      setSpeedbrake: () => {},
      speedbrake: false,
      teleport: (place) => Object.assign(aircraft, createAircraft(place)),
      loadFuel: () => null, // it has no tanks
      get: () => NaN,
    };
  }
  const aircraft = sim.aircraft;

  // ---- the glass ----------------------------------------------------------
  const panel = createPanel(document.querySelector('#hud'), {
    title: type.title,
    attribution: `${ATTRIBUTION} · ${BUILDINGS_CREDIT} · ${STREETS_CREDIT} · ${ROADS_CREDIT} · ${SNOW_CREDIT} · ${CANOPY_CREDIT}`,
    // The speeds the airframe says no at, so the glass can say it first.
    limits: {
      vle: type.vle,
      vlo: type.vlo,
      vfe: type.vfe,
      vmo: type.vmo,
      mmo: type.mmo,
      apCeiling: type.apCeiling,
      apVmo: type.apVmo,
    },
  });

  // Where to go once you are down: a route off the runway and onto a stand,
  // from OpenStreetMap's own ground layout. See src/fly/taxi.js.
  const taxi = createTaxi(viewer, { onNotice: (message) => panel.notice(message) });
  // The runway this flight was going to start from, which is where the Taxi
  // button takes you when you are standing anywhere else.
  taxi.setRunway(departure);

  // ---- the weather --------------------------------------------------------
  //
  // Live wind, pressure and temperature, fetched for wherever the aeroplane
  // is; see weather.js for the two services and why there are two. Three
  // pieces of state live here:
  //
  // - `windOn`  — whether the wind is in the flight model. On by default,
  //               because a simulator where the runway you choose does not
  //               matter is the poorer one, and announced in a notice the
  //               moment the first observation lands so that nothing has
  //               changed about how the aeroplane flies without being said.
  //               `?wind=0`, or W in the ATC panel, turns it off.
  // - `baroHpa` — what the pilot has set on the altimeter subscale. It
  //               follows the local QNH unless deliberately set to standard,
  //               so by default the altitude on the glass is the altitude
  //               above the sea, exactly as it was before this existed.
  // - `airAt`   — the last report pressure and temperature were handed to
  //               JSBSim for, so that goes in once per observation rather
  //               than sixty times a second.
  //
  // The numbers a pilot reads are by the compass, the rest of this file is in
  // true ones: compass.js. A wind is turned at the last moment before it is
  // shown, because what is worked out with it is worked out in true.
  const compass = createCompass();
  compass.moved(aircraft.lat, aircraft.lon);
  const magnetic = (report) => byCompass(report, aircraft.lat, aircraft.lon);
  const weather = createWeather({
    onNotice: (message) => panel.notice(message),
    say: (report) => windText(magnetic(report)),
  });
  // The wind above the boundary layer, from the forecast model: see aloft.js.
  // `windNow` is the wind the flight model was last given, for the glass.
  const aloft = createAloft();
  const ease = createEase();
  // Thermals and the inside of a cloud: see bumps.js.
  const bumps = createBumps();
  let whiteGround = 0;
  let windNow = null;
  let windOn = windWanted;
  let baroStd = false;
  let airAt = null;
  let weatherClock = 9;
  // Standard atmosphere written down once rather than assumed: the subscale
  // reads this when it is set to STD, and 27.3 feet per hectopascal is the
  // altimeter's own gearing near sea level (1013.25 hPa over 29.92 inHg).
  const STD_HPA = 1013.25;
  const FT_PER_HPA = 27.3;

  /** The QNH the altimeter is set to, and what the field is actually at. */
  const qnhNow = () => weather.report?.qnhHpa ?? null;
  const baroNow = () => (baroStd ? STD_HPA : (qnhNow() ?? STD_HPA));
  /**
   * The altitude on the glass.
   *
   * An altimeter does not measure height; it measures pressure and is told
   * what the pressure at sea level is. Set it right and it reads your height
   * above the sea. Set it to 1013 with a QNH of 1025 and it reads 322 feet
   * low — which is the real effect, and the reason a transition altitude
   * exists. The approach and the PAPI are given the *true* altitude, because
   * a glide path is geometry and does not care what anyone has set.
   */
  const indicatedFt = (trueFt) => {
    const qnh = qnhNow();
    if (!windOn || qnh === null || !baroStd) return trueFt;
    return trueFt - (qnh - STD_HPA) * FT_PER_HPA;
  };

  /**
   * Keeps the weather fresh and keeps the flight model in step with it.
   *
   * The wind is written every frame because it is not one number: it has a
   * boundary layer, so it changes as the aeroplane climbs off the runway, and
   * it has gusts, so it changes with the clock. Pressure and temperature are
   * written once per observation.
   */
  function updateWeather(dt, seconds) {
    weatherClock += dt;
    const asking = weatherClock > 5;
    if (asking) {
      weatherClock = 0;
      weather.refresh(aircraft.lat, aircraft.lon, { prefer: atcFieldNow()?.ident });
    }
    if (!useJsbsim) return;
    const report = weather.report;
    if (!windOn || !report) {
      windNow = null;
      if (airAt !== 'off') {
        airAt = 'off';
        sim.setStandardAir?.();
      }
      // Switched off at cruise, a jet stream goes as it came: see createEase.
      sim.setWind?.(ease.apply(null, dt, aircraft.onGround) ?? {});
      return;
    }
    if (airAt !== report) {
      airAt = report;
      sim.setAir?.({
        qnhHpa: report.qnhHpa,
        tempC: report.tempC,
        elevM: report.elevM ?? (Number.isFinite(lastGround) ? lastGround : 0),
      });
      offerWindRunway();
    }
    // Only asked for once there is a wind to put it on top of and a flight
    // model to feel it; it answers from what it has for half an hour.
    if (asking) aloft.refresh(aircraft.lat, aircraft.lon);
    const wind = weather.vector(aircraft.agl ?? 300, seconds, { dt, aloft: aloft.at(aircraft.alt - datum) });
    windNow = ease.apply(wind, dt, aircraft.onGround);
    // The bumps go to the aeroplane and not to the glass, which shows the wind.
    const rough = aircraft.onGround ? null : bumps.step({
      dt,
      aglM: aircraft.agl ?? 300,
      groundM: aircraft.alt - (aircraft.agl ?? 300),
      mslM: aircraft.alt - datum,
      speedMs: aircraft.speed ?? 0,
      report: reportSeen(),
      sunDeg: sky.state?.sunDeg ?? 0,
      // Only a cloud you can see: with the sky off there is none.
      inCloud: sky.enabled && sky.state?.inCloud === true,
      snow: whiteGround,
    });
    sim.setWind?.(rough
      ? { north: windNow.north + rough.north, east: windNow.east + rough.east, down: windNow.down + rough.down }
      : windNow);
  }

  /**
   * The wind for the glass. On the ground it is the observation, gust and
   * all, because that is the wind the tower reads out and the runway was
   * chosen by. In the air it is the wind where the aeroplane is, which a
   * thousand feet up is already another one and at cruise has nothing to do
   * with any windsock — to the nearest five degrees, so it does not flicker.
   */
  const windIsStations = () => !windNow || windNow.deg === null || aircraft.onGround || !((aircraft.agl ?? 0) > 15);
  const windShown = () => {
    if (!windOn) return null;
    if (windIsStations()) return magnetic(weather.report);
    return { windDeg: (Math.round((windNow.deg - compass.variation + 360) / 5) * 5) % 360 || 360, windKt: windNow.kt, gustKt: null };
  };

  /**
   * The runway the wind wants, offered once, on the ground, before you go.
   *
   * This is the one thing a departure needed that it did not have: the taxi
   * route has always gone to "the runway", and "the runway" was whichever one
   * the index happens to list first. With a real wind that is sometimes the
   * wrong one by twenty knots. So when the first observation lands and the
   * aeroplane is still sitting still, the into-wind end becomes the taxi
   * target and the notice says so — it is offered rather than imposed,
   * because the ATC panel can pick any of them and a choice already made is
   * never overridden.
   */
  function offerWindRunway() {
    if (atcChoice || !aircraft.onGround || (aircraft.kias ?? 0) > 30) return;
    if (!airportsReady() || taxi.active) return;
    const field = nearestAirports(aircraft.lat, aircraft.lon, 1, 25)[0];
    if (!field) return;
    // The same function the start used, rather than this one's own pick.
    // They disagreed in exactly the case the slope rule exists for: at a
    // steep field long enough for the type — Nkhotakota at -2.3%, Lilongwe's
    // neighbour at +2.8% — the start lined up downhill and three seconds
    // later this offered the uphill end, retargeted Taxi and moved the glide
    // path. A simulator arguing with itself, which is the thing the whole
    // change set out to stop. Found by review.
    const shortest = (type.minRunwayFt ?? 0) * FT;
    const report = windOn ? weather.report : null;
    // With the approach module's own floor, because this pick becomes
    // `atcChoice` and the glide path then looks it up in `approachEnds`,
    // which applies that floor: without it the panel could say "the PAPI aims
    // at runway X" while the PAPI aimed somewhere else entirely. 584 fields
    // in the index can produce such an end in a 12 kt wind. Found by review.
    //
    // And where the new rule abstains — a field whose main runway has no
    // usable end coordinates — this falls back to the pick it used before,
    // rather than falling silent. At ten fields in the index, OPSD and UTAM
    // among them, going quiet would have taken away a working offer and left
    // Taxi pointing at the index's first runway in a 20 kt wind. Also found
    // by review.
    const end =
      departureEnd(field, report, shortest, MIN_LENGTH_M)
      ?? atcRunways(field).find((row) => row.usable)?.end;
    if (!end) return;
    const { head, cross, side } = components(report, end.course);
    const downhill = end.slopePct !== null && end.slopePct <= -STEEP_PCT;
    if (head < 1 && !downhill) return;
    // Nothing to say if the aeroplane is already standing on it.
    const already = departure?.ref && departure.ref === end.runway;
    useRunway(field, end, { say: false });
    const why = downhill
      ? `runs downhill at ${Math.abs(end.slopePct).toFixed(1)}%`
      : `${Math.round(head)} kt headwind`;
    panel.notice(
      already
        ? `Runway ${end.runway} is the one to use — ${why}. K for ATC.`
        : `Runway ${end.runway} is the one to use (${why})` +
          `${cross >= 0.5 ? `, ${Math.round(cross)} kt cross from the ${side}` : ''}` +
          ' — Taxi (X) now takes you there. K for ATC.',
    );
  }

  /**
   * What became of the request to start at a stand, as one line.
   *
   * It is said in the opening notice rather than in one of its own, and that
   * is not tidiness: the opening notice arrives a few milliseconds later and
   * overwrites whatever was there, so a separate line was shown and wiped
   * inside the same frame. One notice, one message.
   */
  const standLine = () => {
    if (!standedAt) return null;
    if (standedAt.trouble) return `${standedAt.trouble} — you are on the runway instead.`;
    const where = standedAt.stand.ref ? `stand ${standedAt.stand.ref}` : 'a stand';
    const how = {
      named: '',
      fits: '',
      tight: ' (the roomiest here — OpenStreetMap does not say how big these stands are)',
      unknown: ' (no telling how big it is — OpenStreetMap has only the point)',
    }[standedAt.fit];
    const to = departure?.ref ? `runway ${departure.ref}` : 'the runway';
    // A touch screen has no X and no Taxi button, and until the thumb could
    // steer on the ground (groundSteer in controls.js) it had no way to
    // leave the stand either. Say what it does have.
    if (window.matchMedia('(pointer: coarse)').matches) {
      return `Parked at ${where}${how}. Brake off, a little power, and steer to ${to} with a thumb on the right half.`;
    }
    return `Parked at ${where}${how}. Taxi (X) routes you to ${to}.`;
  };

  /**
   * What the Taxi button says about itself.
   *
   * It used to say "Taxi" in all four states: before you asked, while
   * OpenStreetMap was being asked — which takes seconds, over a connection
   * nobody can see — once a route was drawn, and after you had parked on it.
   * A button that looks identical whether or not it heard you is a button you
   * press twice, and the second press cancelled the route the first one had
   * just asked for. Four labels, one class, read off the module rather than
   * remembered here so they cannot drift from what it is doing.
   */
  let taxiShown = null;
  /**
   * The runway at the field you are at, for its lamps. The lights only ever
   * followed the runway you were flying *to*, so at night the field you took
   * off from was dark: the runway black, the apron lamps beside it, and the
   * only thing on the glass to steer by the lights next to the runway rather
   * than on it. Measured at KSNA with KAVX as the destination: 58 km away,
   * past the lamps' range, so nothing at all was lit. Kept once picked, so a
   * turn in the circuit does not swap 02 for 20 and relay every lamp.
   */
  let home = null;
  const within = (spot, metresAway) =>
    Math.hypot(
      (spot.lat - aircraft.lat) * 111320,
      (spot.lon - aircraft.lon) * 111320 * Math.cos(aircraft.lat * DEG),
    ) < metresAway;
  const homeRunway = () => {
    if ((aircraft.agl ?? 1e9) > 3000 * FT || !airportsReady()) return null;
    const field = nearestAirports(aircraft.lat, aircraft.lon, 1, 8)[0] ?? null;
    if (!field) return null;
    if (home?.ident !== field.ident) {
      home = { ident: field.ident, end: pickEnd(approachEnds(field), aircraft) };
    }
    return home.end;
  };
  // A flight in progress, and when its wheels last came down. See the frame loop.
  let flown = false;
  let landedAt = null;
  /**
   * Asks, and repaints the button at once rather than waiting for the next
   * frame. `request` sets its own busy flag before it awaits anything, so by
   * the time this returns there is already something true to show.
   */
  const askTaxi = () => {
    const asked = taxi.request(aircraft, standFor());
    markTaxi();
    asked?.finally?.(() => {
      markTaxi();
      // A route to follow is a reason to look at the field rather than at the
      // country, so the map comes in to where the lines can be told apart.
      // Only on a route that was actually found, and only on the ground.
      if (taxi.active && (aircraft.agl ?? 0) < 30) minimap.zoomTo(17, { enlarge: true });
    });
  };
  const markTaxi = () => {
    const done = taxi.kind === 'runway' ? 'holding' : 'parked';
    const now = taxi.busy ? 'busy' : taxi.parked ? done : taxi.active ? 'on' : 'off';
    if (now === taxiShown) return;
    taxiShown = now;
    const label = {
      busy: 'Taxi…',
      parked: 'Parked',
      holding: 'Holding',
      on: 'Taxi on',
      off: 'Taxi',
    };
    for (const button of document.querySelectorAll('[data-action="taxi"]')) {
      button.classList.toggle('is-on', now !== 'off' && now !== 'busy');
      button.classList.toggle('is-busy', now === 'busy');
      button.textContent = label[now];
      button.title =
        now === 'busy'
          ? 'Asking OpenStreetMap for the taxiways at this field…'
          : now === 'off'
            ? 'Route to a stand, or from a stand to the runway (X) — needs taxiways in OpenStreetMap'
            : 'Clear the taxi route (X)';
    }
  };

  // Keep Cesium's credit box clear of our own credit line.
  //
  // It is only ever visible with Google's tiles on, but the measuring runs
  // always: the box is positioned from a CSS variable, and a variable that
  // is only written in one mode is a variable that is wrong in the test, in
  // the console and the first time somebody reuses the class. The foot is
  // not a fixed height — at 390 px our own credit wraps, and it grows again
  // when the legend opens — so this follows it rather than guessing.
  {
    const foot = document.querySelector('.fly-hud__foot');
    const credits = viewer.cesiumWidget.creditContainer;
    if (foot && credits) {
      const place = () => {
        // From the foot's top edge and not from its height: the foot does
        // not sit against the bottom of the window — the panel it lives in
        // has padding under it — so height alone left the box six pixels
        // low and still overlapping. Measured.
        const top = foot.getBoundingClientRect().top;
        // Clamped, because this number is applied with !important and what
        // it positions is a licence condition. A foot that has slid below a
        // short viewport gives a negative offset and puts the credit under
        // the bottom edge; a foot measuring 0 x 0 — which is what a
        // ResizeObserver reports the moment something is hidden — gives the
        // whole window height and parks it above the top. Either way the
        // attribution this exercise is about disappears, where the fixed
        // value it replaced was at least always on the screen. Found by
        // review.
        const wanted = Math.round(window.innerHeight - top) + 8;
        const clear = Math.min(Math.max(wanted, 8), Math.round(window.innerHeight * 0.6));
        credits.style.setProperty('--fly-credits-bottom', `${clear}px`);
      };
      place();
      new ResizeObserver(place).observe(foot);
    }
  }

  // Said once the loading screen is out of the way. A notice put up during
  // start-up is invisible: the panel keeps it for 2.2 s and the loading
  // screen stays up for as long as the flight model takes to come alive.
  let startupNotice = null;
  const scenery = createScenery(viewer, { datum });
  const sound = createSound({
    onNotice: (message) => panel.notice(message),
    voice: type.voice,
    // Which of the recorded cockpit sounds this aeroplane has: no reversers
    // in the PC-24, no flaps in the Concorde. See kitFor in sound.js.
    kit: kitFor(type),
  });
  // The volume, beside the button and only while there is sound. It lets go of
  // the keyboard once moved: a slider with the focus eats the arrow keys, and
  // those fly the aeroplane.
  const volumeSlider = document.querySelector('[data-volume]');
  if (volumeSlider) {
    volumeSlider.value = sound.volume;
    volumeSlider.addEventListener('input', () => { sound.volume = volumeSlider.value; });
    volumeSlider.addEventListener('change', () => volumeSlider.blur());
    volumeSlider.addEventListener('pointerup', () => volumeSlider.blur());
  }
  // The radio altimeter's voice on the way down: "five hundred … fifty,
  // forty, thirty, twenty, ten". Which word when is callouts.js; it is
  // followed whether or not the sound is on, so that switching sound on at
  // three hundred feet does not start with a height from a minute ago.
  const callouts = createCallouts({ kit: type.callouts });
  // "Eighty knots, V one, rotate, positive rate": takeoff.js. The runway is the
  // one the aeroplane is standing on, looked up once a second while it does.
  const takeoff = createTakeoff({ kit: type.callouts });
  let takeoffPlan = { at: -Infinity, speeds: null };
  const planTakeoff = () => {
    if (Math.abs(flightClock - takeoffPlan.at) < 1) return takeoffPlan.speeds;
    const here = { lat: aircraft.lat, lon: aircraft.lon, heading: ((aircraft.heading / DEG) % 360 + 360) % 360 };
    const near = airportsReady() ? nearestAirports(here.lat, here.lon, 4, 12) : [];
    const spot = whereOnRunway(near.flatMap((field) => approachEnds(field, 0)), here);
    const speeds = spot?.onPavement
      ? takeoffSpeeds(type, {
          leftM: spot.leftM,
          headKt: windOn && windNow?.kt ? windNow.kt * Math.cos(windNow.deg * DEG - aircraft.heading) : 0,
          sigma: aircraft.sigma ?? 1,
          fuel: aircraft.fuelCapacityKg ? aircraft.fuelKg / aircraft.fuelCapacityKg : 0.5,
          soft: softUnder(near[0], here.lat, here.lon),
        })
      : null;
    takeoffPlan = { at: flightClock, speeds };
    return speeds;
  };
  // Buildings and villages, loaded as the aeroplane comes near them. The
  // boxes are whatever scripts/build-scenery.mjs has published in
  // scenery/boxes.json, so baking a city is all it takes to fly over it;
  // a box without a file simply never loads and nothing breaks.
  //
  // Google mode is the exception: its photogrammetry already contains every
  // building, so ours would stand inside it. Not switched off for good,
  // though — the block further down registers them after all if Google's
  // tiles turn out not to arrive.
  // The buildings everywhere else: streamed from Overture around the
  // aeroplane (buildingstream.js), kept out of every box above. It waits for
  // the box list, or the first tiles would draw a second copy of a baked
  // town. `?buildings=0` switches it off.
  let boxesRegistered;
  const boxesReady = new Promise((resolve) => { boxesRegistered = resolve; });
  if (!googleMode) scenery.registerAll().finally(boxesRegistered);
  // The few buildings people know by their outline: the Eiffel Tower. The
  // stream leaves its place to them, or a grey block would stand in it.
  const monuments = createMonuments(viewer);
  if (params.get('monuments') === '0') monuments.toggle(false);
  // Where the baked world or a monument has the buildings: the stream and
  // the skyline (below) both leave those places alone.
  const ownedByScenery = () => {
    const baked = scenery.owned();
    return { ...baked, boxes: [...baked.boxes, ...monuments.boxes] };
  };
  const buildings = createBuildingStream(viewer, {
    owned: ownedByScenery,
    // The runways near a tile, so that a runway marking traced as a roof is
    // not stood on the runway (see TRACED in buildingtiles.js). Every runway
    // within 15 km of the tile's middle: a zoom-13 tile is under 5 km across
    // and the longest runways are 5 km, measured from the airport's point.
    runways: ([south, west, north, east]) => (airportsReady()
      ? runwayStrips(nearestAirports((south + north) / 2, (west + east) / 2, 40, 15), [south, west, north, east])
      : []),
    // And not before the index is there, or the first tiles under the start
    // would be built before anyone knew where its runway was.
    ready: Promise.all([boxesReady, loadAirports().catch(() => null)]),
    onStatus: (message) => panel.notice(message),
  });
  if (params.get('buildings') === '0') buildings.toggle(false);
  // And the skyline (skyline.js): beyond the 1.5 km in which the stream
  // knows a building's height, the tall ones at theirs, from the tiles the
  // streets are painted from. Hidden cell by cell where the stream has the
  // full detail standing. `?skyline=0` switches off this alone.
  const skyline = createSkyline(viewer, {
    owned: ownedByScenery,
    near: (cell) => buildings.shown(cell) === 'near',
    ready: boxesReady,
  });
  if (params.get('buildings') === '0' || params.get('skyline') === '0') skyline.toggle(false);

  // And the woods everywhere the baked boxes do not plant their own
  // (treestream.js): trees from OpenStreetMap's forests and parks, and
  // wherever the canopy was measured from orbit (canopy.js; `?canopy=0` is
  // the map alone), standing on the ground within reach of the aeroplane
  // (1.6 km on a desktop). A box keeps its
  // own wood; the two rings round Los Angeles and Delhi are towers only and
  // forty kilometres across, so they are not boxes for this purpose — under
  // a third of a degree is a box that was baked with its woods. `?trees=0`
  // gives back the photograph alone. The monuments' patches count as boxes
  // too, or the Champ de Mars plants a tree between the Eiffel Tower's legs.
  const trees = createTreeStream(viewer, {
    owned: () => ownedByScenery().boxes.filter(([s, w, n, e]) => n - s < 0.3 && e - w < 0.3),
    runways: ([south, west, north, east]) => (airportsReady()
      ? clearways(nearestAirports((south + north) / 2, (west + east) / 2, 40, 15), [south, west, north, east])
      : []),
    ready: Promise.all([boxesReady, loadAirports().catch(() => null)]),
    onStatus: (message) => panel.notice(message),
    canopy: params.get('canopy') !== '0',
    // The street trees and tree rows mapped one by one, out of the tile the
    // pylons read (`things`, below; asked for only after the boxes are in).
    // `?treerows=0` leaves them out.
    mapped: params.get('treerows') === '0' ? null : (request, signal) => things.load(request, signal),
  });
  if (params.get('trees') === '0') trees.toggle(false);

  // And the high-voltage lines, the wind turbines and the radio masts, which
  // nothing else here draws (pylons.js). They wait for the boxes only so that
  // the towns go first. `?pylons=0` leaves them out.
  const things = pylonSource(); // one worker and one download for these, the tanks and the car parks
  const pylons = createPylons(viewer, { ready: boxesReady, loader: things });
  if (params.get('pylons') === '0') pylons.toggle(false);
  // The water towers, tanks and silos of the same tile (tanks.js). `?tanks=0`.
  const tanks = createTanks(viewer, { ready: boxesReady, loader: things });
  if (params.get('tanks') === '0') tanks.toggle(false);

  // The roads everywhere the photograph is too coarse to show them
  // (roaddrape.js): painted from OpenStreetMap onto a layer directly above
  // the Sentinel-2 base, so every national orthophoto still covers it.
  // Google's photogrammetry is its own ground and hides the globe, so it
  // gets none. `?roads=0` leaves it out — out of the globe altogether and
  // not merely hidden, because a hidden layer is still asked for its tiles.
  const roads = createRoadDrape(viewer, { coarse: window.matchMedia('(pointer: coarse)').matches });
  if (!googleMode && params.get('roads') !== '0') viewer.imageryLayers.add(roads.layer, 1);

  const mapRoot = document.createElement('div');
  mapRoot.className = 'fly-map';
  document.body.append(mapRoot);
  // On a phone the screen is the scarce thing and the map covers the altitude
  // tape, so it starts closed there and opens with the Map button.
  const smallScreen = window.matchMedia('(pointer: coarse)').matches;
  // Other people's aeroplanes. The clock they fly on starts at the real time
  // of day, so everyone's sky agrees, and then runs at whatever rate the
  // simulator's own time is running at — speed time up and the traffic speeds
  // up with it rather than hanging in the air.
  const traffic = createTraffic(viewer, {
    onNotice: (message) => panel.notice(message),
    max: smallScreen ? 14 : 40,
    enabled: params.get('traffic') === '1',
    // The last 26 km at every other airport: its runways from the index, the
    // wind from the weather here, and the tower's own field left to the tower.
    fieldOf: (ident, lat, lon) => (airportsReady() ? nearestAirports(lat, lon, 6, 4).find((f) => f.ident === ident) ?? null : undefined),
    report: () => (windOn ? weather.report : null),
    own: () => tower.field?.ident ?? null,
    // The lines they leave across the sky, traffic on or off. `?contrails=0`
    // leaves the high sky empty, as does a sky without air.js to draw them.
    trails: params.get('contrails') === '0' || params.get('air') === '0' ? 0 : smallScreen ? MOST_TOUCH : MOST,
  });
  // How cold and damp it is up there, for those lines: made anew only when
  // the forecast is.
  let trailLives = null;
  let trailsFor;
  const trailLivesNow = () => {
    const profile = windOn ? aloft.profile : null;
    if (!trailLives || profile !== trailsFor) {
      trailsFor = profile;
      trailLives = trailAir(profile);
    }
    return trailLives;
  };
  // The aeroplanes at the field itself, and the controller they and you are
  // talking to. On unless `?tower=0`: this is not scenery three miles off but
  // the thing in front of you at the holding point.
  const CALLSIGNS = { pc24: 'PILATUS 24', a320: 'AIRBUS 320', a380: 'AIRBUS 380 HEAVY', concorde: 'CONCORDE 001' };
  const radio = createRadio(document.querySelector('#hud'), {
    // Everybody with the voice of where they come from: accents.js.
    accents: params.get('accents') !== '0',
    audible: () => sound.enabled && sound.volume > 0,
    volume: () => voiceLoudness(sound.volume),
    onTalk: (yes) => sound.duck(yes),
    onCall: () => callTower(),
    onTune: () => changeTower(),
  });
  // The destination's own wind once it is known, or the runway it gives you
  // forty kilometres out is the one for the field behind you.
  const reportAt = (at) => (windOn ? (at && at.ident === dest.field?.ident && dest.report) || weather.report : null);
  // The sky over a field as it is drawn, `?cloud=` and `?vis=` included and
  // whether or not the wind is switched on: what a pilot there looks out at
  // before deciding to fly (vfr.js).
  const skyAt = (at) => {
    const real = cloudForced.length ? reportSeen() : (at && at.ident === dest.field?.ident && dest.report) || weather.report;
    return visForced !== null ? { ...real, visM: visForced } : real;
  };
  const tower = createTower(viewer, {
    radio,
    traffic,
    nearest: (me) => (airportsReady() ? homeField(nearestAirports(me.lat, me.lon, 12, 26), me) : null),
    // The towers in reach, nearest first, for the button that changes them.
    around: (me) => (airportsReady()
      ? nearestAirports(me.lat, me.lon, 40, 60).filter((f) => (f.runways ?? []).some((r) => r.lengthFt > 4600)).slice(0, 6) : []),
    // Who has you between fields: the country is that of the nearest one.
    area: (me) => areaDesk(airportsReady() ? nearestAirports(me.lat, me.lon, 1, 250)[0]?.country : null, me),
    report: reportAt,
    sky: skyAt,
    qnh: () => (qnhNow() ? Math.round(qnhNow()) : null),
    sign: () => CALLSIGNS[type.id] ?? type.name.toUpperCase(),
    when: () => trafficClock,
    // Tugs and trucks on the aprons: apron.js. `?apron=0` leaves them out.
    vehicles: params.get('apron') !== '0',
    night: () => sky.state?.night ?? 0,
    minRunwayM: 0,
    max: smallScreen ? 12 : 30,
  });
  if (params.get('tower') === '0') { tower.toggle(false); radio.toggle(false); }
  const towerMe = () => ({
    lat: aircraft.lat, lon: aircraft.lon, aglM: aircraft.agl ?? 0, onGround: Boolean(aircraft.onGround),
    altFt: (aircraft.alt - datum) / FT,
    heading: (aircraft.heading ?? 0) / DEG, speed: aircraft.groundSpeed ?? (aircraft.kias ?? 0) * 0.514,
    span: type.spanM,
  });
  // What a way in to a stand has to know: how big this aeroplane is, and who
  // is on the apron already. askTaxi above uses it, and is not called before this line has run.
  const standFor = () => ({ pitch: type.standPitchM, span: type.spanM, occupied: () => tower.occupied() });
  function callTower() {
    if (tower.call(towerMe()) === 'taxi' && !taxi.active && !taxi.busy) askTaxi();
  }
  function changeTower() {
    const next = tower.tune(towerMe());
    panel.notice(next ? `Radio: ${next.ident} ${next.name}` : aircraft.onGround
      ? 'On the ground the radio stays with the field you are on' : 'No other tower in reach');
  }
  // The clock the other traffic keeps, in seconds: the time of day the sky is
  // lit for, so that the field is quiet when the scene is night and busy when
  // it is ten in the morning, and the same for everybody who opens the same
  // time. It runs on with the simulation.
  let trafficClock = Date.parse(sceneTime) / 1000;
  // Seconds of simulated flight. The gusts are a function of it, so it has to
  // be the simulated clock and not the wall clock: at four times speed the
  // wind should gust four times as often, because everything else does.
  let flightClock = 0;
  // The next surprise field, got ready while you are busy somewhere else.
  //
  // The queue itself is dice.js's; this is only the heartbeat that lets it
  // fetch ahead during the cruise, which is the whole point — the field the
  // dice will hand you after this flight is fetched *during* this flight,
  // and the menu you come back to has it in hand.
  //
  // Deliberately late and deliberately slow. Nothing happens for the first
  // ninety seconds, or on the ground, or below fifteen hundred feet, because
  // start-up and the climb out are when the terrain and the imagery want the
  // network most; after that it is one field at a time, two in all, and no
  // more than one try every twenty seconds.
  //
  // Both of those are read off the wall clock and not off `flightClock`,
  // which is the simulated one. The reason is what the delay is for: it is
  // about the network and the page, not about the flight, so eight times
  // speed should not make it ask eight times as often.
  const dice = startMenu.dice;
  let diceAt = 0;
  const feedDice = () => {
    const now = performance.now();
    if (now < 90000 || now - diceAt < 20000) return;
    if (aircraft.onGround || (aircraft.agl ?? 0) < 1500 * FT) return;
    diceAt = now;
    dice.plan(type).then(() => dice.warm(2));
  };
  // Only fetch the route table if the traffic is actually on. Switching it on
  // with T fetches it then, which costs a second once and nothing ever again.
  if (traffic.enabled) traffic.load();

  // Four lamps beside the threshold of wherever you are going. They are the
  // whole of the glide path that exists outside the cockpit, and they are
  // switched on from the start: a PAPI is part of the aerodrome, not an
  // assistance setting.
  const papi = createPapi(viewer, terrain);
  // The lights on and in front of the runway. Fed the same end the PAPI is
  // fed, except on the ground, where there is no approach to fly and the
  // runway you are about to use is the one you asked ATC for — which is when
  // a lit runway is worth most, because in fog you cannot see where it is.
  // Centreline and touchdown lights go by how many airlines come: from the
  // route table, once the tower or the T key has fetched it.
  let routeCounts = null;
  const lights = createLights(viewer, terrain, {
    routesAt: (ident) => {
      if (!traffic.table) return null;
      routeCounts ??= routesFrom(traffic.table);
      return routeCounts.get(ident) ?? 0;
    },
  });
  // And the lamps the other aeroplanes carry: red, green and white, a beacon
  // and strobes. After dark they are all there is to see of one.
  // `?craftlights=0` leaves them off.
  const craftLights = createCraftLights(viewer);
  if (params.get('craftlights') === '0') craftLights.toggle(false);
  // The windsocks, at every field near you, in the wind the tower reports
  // there (windsock.js has where they stand). `?windsocks=0` leaves them out.
  const windsocks = createWindsocks(viewer, terrain);
  if (params.get('windsocks') === '0') windsocks.toggle(false);
  // And the control tower, at every field that has one (controltower.js).
  // `?towers=0` leaves them out.
  const controlTowers = createControlTowers(viewer, terrain);
  if (params.get('towers') === '0') controlTowers.toggle(false);
  // And the rest of the field after dark: blue taxiways, red stop bars, the
  // floodlit apron, the terminal. Nothing is fetched or built by day.
  // `?field=0` keeps the aerodrome dark.
  //
  // A field with no baked file is lit from the taxiways and aprons the
  // concrete below already asks OpenStreetMap for: the same question, asked
  // once for both, and only as low as the concrete would ask it.
  // `?paving=baked` asks nothing new for either.
  const nightscape = createNightscape(viewer, terrain, {
    fallback: (airport) => pavingSource.get(airport, {
      network: params.get('paving') !== 'baked' && lowEnough(),
    }),
  });
  if (params.get('field') === '0') nightscape.toggle(false);
  // And the streets of any town, after dark and below three thousand
  // metres: lamps along the roads OpenFreeMap's tiles put in built-up land,
  // around the aeroplane, except where a baked field has its own mapped
  // ones. `?streets=0` keeps them dark.
  const streets = createStreetLights(viewer, {
    owned: () => nightscape.owned(),
    onStatus: (message) => panel.notice(message),
  });
  if (params.get('streets') === '0') streets.toggle(false);
  // Cars on the same roads, day and night, and trains on the railways.
  // `?cars=0` leaves both out, `?trains=0` the trains.
  const cars = createCars(viewer, { onStatus: (message) => panel.notice(message), trains: params.get('trains') !== '0' });
  if (params.get('cars') === '0') cars.toggle(false);
  // And the ones that stand still: car parks with their asphalt, where no
  // sharp photograph shows them already (parkedcars.js). `?parked=0`.
  const parked = createParkedCars(viewer, { ready: boxesReady, loader: things, photographed: roads.photographed });
  if (params.get('parked') === '0') parked.toggle(false);
  // Ships on the lanes and ferries on their lines. `?ships=0` leaves them out.
  const ships = createShips(viewer);
  if (params.get('ships') === '0') ships.toggle(false);
  // And the towns beyond the field, which are too many lamps to place one by
  // one: NASA's night photograph of the earth, fading in as you climb away
  // from the lamps that are placed one by one. `?glow=0` turns it off.
  const nightglow = createNightglow(viewer);
  if (params.get('glow') === '0') nightglow.toggle();
  // And the same photograph read as numbers: lamps stood where the light
  // came from, in every town in sight, out to eighty kilometres. This is
  // what makes a city at night a city. `?citylights=0` leaves the glow alone.
  // Not on the runways: a big airfield is saturated white in that
  // photograph, and a lamp scattered there could stand on the centreline.
  // Every field within reach, small ones too (a few hundred at most).
  const citylights = createCityLights(viewer, {
    runways: (lat, lon, reachM) => {
      if (!airportsReady()) return null;
      const dLat = reachM / 111320;
      const dLon = reachM / (111320 * Math.max(0.1, Math.cos((lat * Math.PI) / 180)));
      return clearways(nearestAirports(lat, lon, 2000, reachM / 1000),
        [lat - dLat, lon - dLon, lat + dLat, lon + dLon]);
    },
  });
  if (params.get('citylights') === '0') citylights.toggle(false);
  // Cloud, visibility and the gloom under a deck, all from the same
  // observation the wind comes from. `?sky=0` keeps the clear blue day this
  // simulator had before it.
  const sky = createSky(viewer);
  if (params.get('sky') === '0') sky.toggle(false);
  // The ray-marched box inside the nearest layer. `?vol=0` leaves the
  // billboards to do all of it, which is what to reach for if a machine
  // cannot keep up: it is forty samples a pixel over whatever the box covers.
  if (params.get('vol') === '0') sky.volume.toggle(false);
  // `?cloud=SCT2500,OVC28000` puts those layers in the sky whatever the
  // observation says, which is the only way to look at a cloud on a clear
  // day and the way scripts/sky-check.mjs gets a deterministic one. Bases
  // above the field: three digits as a METAR writes them (`OVC013` is 1,300
  // ft), four or more as plain feet (`SCT2500`).
  const cloudForced = cloudsFromParam(params.get('cloud'));
  // Your own landing light on the ground after dark, from the cockpit.
  // Before the water on the glass and the optics, so that the ground is lit
  // before the windscreen and the eye see it. `?landinglight=0` turns it off.
  const landingLight = createLandingLight(viewer, { enabled: params.get('landinglight') !== '0' });
  /** The weather with the clouds that are drawn, which `?cloud=` may have set. */
  const reportSeen = () => (cloudForced.length
    ? { ...weather.report, cloudsFt: cloudForced, cover: cloudForced[0].cover }
    : weather.report);
  // Snow in the air, when that is what the observation says is falling
  // (snowfall.js). Made before the rain, so the drops on the glass are in
  // front of it. `?snowfall=2` is two millimetres an hour of it anywhere,
  // `?snowfall=0` none.
  const snowfall = createSnowfall(viewer);
  // Water on the windscreen, from the same observation. `?rain=4` puts four
  // millimetres an hour on the glass whatever the weather says, which is the
  // only way to look at it on a dry day; `?rain=0` is the dry windscreen this
  // simulator had before it.
  const rain = createRain(viewer);
  // The eye in front of all of it. `?film=0.8` adds the camera as well:
  // grain, colour fringing, a deeper vignette — the artefacts of a lens,
  // which a pilot does not see and a video does. `?optics=0` turns the whole
  // thing off and gives back the picture as it was rendered.
  const optics = createOptics(viewer, Number(params.get('film')) || 0, params.get('hdr') === '1');
  // The concrete, drawn rather than photographed. `?paving=0` gives back the
  // orthophoto, which at eye height is the smear this exists to replace.
  //
  // Every other field gets its concrete the same way, fetched: the baked
  // file when there is one, else OpenStreetMap's answer to the same
  // question (kept in the browser for a month), or the same map's vector
  // tiles when that server is busy, and until that arrives, or
  // where OpenStreetMap has none, the index's paved runways drawn on their
  // published line. `?paving=baked` is the old behaviour: baked files only.
  const pavingSource = createPavingSource({
    baked: async (icao) => {
      const response = await fetch(asset(`fly/paving/${icao}.json`));
      return response.ok ? response.json() : null;
    },
    ask: (query) => askOverpass(query),
    tiles: createPavingTiles(),
    shelf: idbShelf(),
  });
  // Low enough for the concrete to matter. Higher up the drawn runway is
  // plenty, and a cross-country at eight thousand feet passes a field every
  // few minutes: asking Overpass about each would spend the page's budget on
  // fields nobody lands at. The field ahead is warmed separately.
  const lowEnough = () => aircraft.onGround || (aircraft.agl ?? 0) < 1500;
  const pavingFrom = async (icao, show, airport) => {
    if (!airport) throw new Error('no field');
    // The displacements go along, because pavement.js counts the rubber
    // from the threshold and OpenStreetMap does not say where that is.
    const displaced = displacedEnds(airport);
    // Under a national photograph, which shows a grass strip as it is, the
    // strip is not drawn over it (pavement.js, "the strip itself"): the same
    // rule that keeps the drawn roads and parked cars off such a photograph.
    const sharp = roads.photographed(airport.lat, airport.lon);
    const draw = (data) => {
      buildings.pave(icao, data.surfaces);
      show({ ...data, displaced, sharp, surfaces: withDrawnRunways(data.surfaces, airport) });
    };
    // What costs nobody anything first: the baked file, or the shelf. Only
    // once both are known to be empty is the index's runway drawn — at a
    // baked field a drawn runway shown for a second and then replaced costs
    // a rebuild and a handful of shaders at the moment of arrival, which
    // test:beton counts.
    const near = await pavingSource.get(airport, { network: false }).catch(() => null);
    if (near) {
      draw(near);
      return;
    }
    const drawn = withDrawnRunways([], airport);
    if (drawn.length) show({ icao, displaced, sharp, surfaces: drawn, from: 'index' });
    // Then wait until the aeroplane is low enough to ask, for as long as
    // this is still the field being drawn.
    while (!lowEnough()) {
      await new Promise((done) => setTimeout(done, 5000));
      if (pavement.state.icao !== icao) return;
    }
    // Overpass's answer, and the vector tiles' while it is slow or when it
    // does not come at all.
    await pavingSource.follow(airport, (data) => {
      if (data.surfaces.length || !drawn.length) draw(data);
    });
  };
  const pavement = createPavement(viewer, {
    source: params.get('paving') === 'baked' ? null : pavingFrom,
  });
  if (params.get('paving') === '0') pavement.toggle(false);
  // `?paving=plain` keeps the concrete and takes the grain off it, which is
  // the setting for a device that cannot afford the shader: flat colour, no
  // pavement material at all. randomlander asked for a quality hook; this is
  // the URL end of it, and `__fly.pavement.quality(0..1)` is the other.
  if (params.get('paving') === 'plain') pavement.quality(0);
  // `?paving=paint` draws only the markings, straight onto the photograph,
  // for where the photograph is sharp enough to be the concrete. The other
  // end is `__fly.pavement.slabs(false)`.
  if (params.get('paving') === 'paint') pavement.slabs(false);
  // The signs on the ground: what a place is called, and the pylon sign of a
  // branded one. No geometry — over the Netherlands PDOK already streams the
  // real building and everywhere else scenery.js has a box there; what was
  // missing is which building it is. `?landmarks=0` takes them away again.
  const landmarks = createLandmarks(viewer);
  if (params.get('landmarks') === '0') landmarks.toggle(false);

  // ---- Google's photorealistic 3D tiles, when asked for -------------------
  //
  // This sits here, after the lamps and the concrete are built, because
  // switching Google's world on means switching ours off and ours is not one
  // object. The first version of this hid the globe and stopped there, which
  // left our surveyed runway, its threshold bars, its PAPI, the night
  // lighting of the field and the drawn concrete standing on top of Google's
  // photogrammetric runway: z-fighting by day and floating lamps by night.
  // Found by review.
  //
  // The flight model does not notice any of it. Ground height comes from
  // `sampleTerrainMostDetailed` on the terrain *provider*, which keeps
  // answering with the globe hidden, so the aeroplane still flies on our DEM
  // while you look at Google's city — two surfaces agreeing to within
  // whatever a 30 m DEM and photogrammetry disagree by. Fine for looking at
  // an approach, not yet a thing to land on; see TODO.md.
  //
  // Every way this can fail — no key on a fork, a refused key, a spent
  // quota, a network that answers nothing at all — ends in the same place:
  // our own world, untouched, with a line saying why. Nothing of ours is put
  // away until Google's tileset is in the scene.
  if (googleMode) {
    // A deadline, because the failure that has no answer of its own is the
    // one that does not fail: a request that is accepted and then never
    // answered — a captive portal, a half-open connection — would hold the
    // whole of main() and leave the loading screen up for as long as
    // Chrome's own timeout. Found by review.
    //
    // Two deadlines and not one, because the two failures are different
    // things to say. A single deadline over both could time out on
    // keys.json and still report "Google tiles did not load", which tells a
    // fork developer the site has a good key and Google refused it when in
    // fact there is no key at all. Also found by review.
    const withDeadline = (promise, ms, what) => Promise.race([
      promise,
      new Promise((_, reject) => {
        setTimeout(() => reject(new Error(`${what} answered nothing in ${ms} ms`)), ms);
      }),
    ]);

    let tileset = null;
    let key = null;
    try {
      // Running since the page was parsed, so this is nearly always an await
      // on something already finished. Ten seconds is a backstop and not a
      // judgement: the cost of one that is too short is a working key
      // quietly ignored, which is what three seconds did.
      key = (await withDeadline(keysReady, 10000, 'keys.json')).googleTiles ?? null;
    } catch (error) {
      console.warn('keys.json not read', error);
    }
    if (key) {
      // If the deadline wins and the tileset turns up afterwards, it is a
      // tileset nobody is going to draw and it would go on fetching: it gets
      // thrown away rather than left running.
      let abandoned = false;
      const creating = googleTiles(key);
      creating.then((late) => { if (abandoned) late?.destroy?.(); }).catch(() => {});
      try {
        tileset = await withDeadline(creating, 20000, 'Google tiles');
      } catch (error) {
        abandoned = true;
        // The reason belongs in the console; on screen it is one line,
        // because to a pilot a refused key, a spent quota and a network that
        // is not there are the same thing.
        console.warn('Google tiles not loaded', error);
      }
    }

    if (tileset) {
      scene.primitives.add(tileset);
      // Hidden, not removed: see above, the terrain still has work to do.
      scene.globe.show = false;
      googleWorld = true;
      // And everything of ours that is drawn at ground level, because the
      // photogrammetry already has all of it. `toggle()` on the lamps flips
      // rather than sets and hands back the state it arrived at, so this
      // insists on off instead of assuming they started on.
      for (const field of Object.values(built)) {
        field.pavement.show = false;
        field.paint.show = false;
      }
      pavement.toggle(false);
      // De borden staan op de Cesium-grond en niet op Googles fotogrammetrie,
      // dus ze zweven of zakken erin. Gevonden door review.
      landmarks.toggle(false);
      monuments.toggle(false);
      windsocks.toggle(false);
      controlTowers.toggle(false);
      skyline.toggle(false);
      pylons.toggle(false);
      tanks.toggle(false);
      parked.toggle(false);
      ships.toggle(false);
      nightscape.toggle(false);
      for (const lamps of [lights, papi]) {
        if (lamps.toggle() !== false) lamps.toggle();
      }
      // Attribution is a condition of using these tiles, and it has to be
      // on the picture. Cesium puts it in its own credit container, which
      // this project hides outright — so `showCreditsOnScreen: true` was
      // writing Google's credit into a box with `display: none`. Found by
      // photographing the deployed site and reading the bottom line, which
      // still said IGN and swisstopo over a city drawn by neither.
      viewer.cesiumWidget.creditContainer.classList.add('is-shown');
      // And the short credit stops naming the orthophotos that are no longer
      // drawn. The full list behind the button stays: the terrain under the
      // aeroplane is still ours, and so is everything the flag does not
      // switch off.
      //
      // EOX stays on it, because the moving map in the corner is still
      // drawing Sentinel-2 cloudless, and that is CC BY — dropping it here
      // would be the same silent attribution loss this credit was fixed for,
      // only pointing the other way. Found by review.
      panel.credit('© Google · © EOX Sentinel-2 cloudless CC BY 4.0');
      startupNotice = 'Google photorealistic 3D tiles · © Google';
    } else {
      startupNotice = key
        ? 'Google tiles did not load — flying on our own world'
        : 'No key for Google tiles — flying on our own world';
      // And in the console as well. On screen this goes into the panel's
      // notice queue and is read once, seconds from now; the console keeps
      // it for the fork developer who comes looking minutes later and wants
      // to know why the flag did nothing.
      console.warn(startupNotice);
      // Skipped where the other boxes are registered, so this is the first
      // call and not a second one.
      scenery.registerAll().finally(boxesRegistered);
    }
  }
  // Streets and railways painted onto the 10 m satellite ground, everywhere
  // no national photograph covers it (groundpaint.js). `?roads=0` gives back
  // the bare photograph.
  const groundpaint = createGroundPaint(viewer, {
    enabled: params.get('roads') !== '0',
    onStatus: (message) => panel.notice(message),
    finest: window.matchMedia('(pointer: coarse)').matches ? COVERED_LEVEL : MAX_LEVEL,
  });
  panel.attribute(PAINT_CREDIT);
  panel.attribute(SKYLINE_CREDIT);
  panel.attribute(PYLONS_CREDIT);
  panel.attribute(SHIPS_CREDIT);
  // The aeroplane around the picture, which comes with ?film= because
  // hud.js is deliberately not a panel. `?frame=1` asks for it on its own.
  // Grain back into ground the viewing angle has stretched flat. `?grain=0`
  // off, `?grain=0.6` for more than the default.
  const detail = createDetail(viewer, params.has('grain') ? Number(params.get('grain')) : 0.3);
  const windows = createWindows(document.querySelector('#hud'), {
    on: params.get('frame') === '1'
      || (params.get('frame') !== '0' && Number(params.get('film')) > 0),
  });
  if (params.get('optics') === '0') optics.toggle(false);
  // `?vis=1500` for a runway in mist. The halo round a lamp and the range it
  // carries both come off this figure, and waiting for a real aerodrome to
  // report fog is not a way to check them.
  const visForced = params.has('vis') ? Number(params.get('vis')) : null;
  // `?temp=1&dew=-6` forces the thermometer, which is the only way to see a
  // cold clear morning in July without waiting six months for one.
  const tempForced = params.has('temp') ? Number(params.get('temp')) : null;
  const dewForced = params.has('dew') ? Number(params.get('dew')) : null;
  // The colour of the light is the one judgement about how a picture should
  // look rather than a measurement, so it has its own switch.
  if (params.get('tint') === '0') sky.tint(false);
  // Snow lying on the ground today, from the weather model (snow.js).
  // `?snow=0` is bare ground whatever the model says, and `?snow=20` is
  // twenty centimetres anywhere, which is how to see Nairobi under snow.
  // Google's own tiles are not imagery layers and cannot be whitened.
  const snowForced = params.has('snow') ? Number(params.get('snow')) : null;
  // `?snowline=1200` puts the snow line at 1,200 m above the sea whatever the
  // model says, which is how to see the Alps in winter in July.
  const snowLineForced = params.has('snowline') ? Number(params.get('snowline')) : null;
  const snow = createSnow({
    enabled: !googleMode && snowForced !== 0,
    depthM: Number.isFinite(snowForced) && snowForced > 0 ? snowForced / 100 : null,
    lineM: Number.isFinite(snowLineForced) ? snowLineForced : null,
  });
  let rainForced = params.has('rain') ? Number(params.get('rain')) : null;
  if (rainForced === 0) rain.toggle(false);
  let snowfallForced = params.has('snowfall') ? Number(params.get('snowfall')) : null;
  if (!Number.isFinite(snowfallForced)) snowfallForced = null;
  if (snowfallForced === 0) snowfall.toggle(false);
  // A cloud base is feet above the station that reported it; this view works
  // in metres above the ellipsoid, and `datum` is the difference between the
  // two for wherever we are.
  const cloudHeight = (ft) => (weather.report?.elevM ?? 0) + ft * FT + datum;

  const gazetteer = createGazetteer({ base: `${import.meta.env.BASE_URL}places/` });
  const whereCard = createWhereCard(document.body.appendChild(document.createElement('div')), { gazetteer });
  // How the landing was (landing.js), in the same place on the screen: a
  // start or a jump takes it away, a touchdown puts it up.
  const landingCard = createLandingCard(document.body.appendChild(document.createElement('div')));
  const landing = createLandingWatch();
  // At a field the field's own name; anywhere else what the start is called.
  const sayWhere = async ({ lat, lon, onGround }, name) => {
    landingCard.hide();
    await loadAirports().catch(() => null);
    const field = airportsReady() ? nearestAirports(lat, lon, 1, 5)[0] : null;
    whereCard.show({ lat, lon, name: field && onGround ? `${field.name} · ${field.ident}` : name });
  };
  const minimap = createMinimap(mapRoot, {
    townsIn: (...view) => gazetteer.within(...view),
    whereIs: (lat, lon) => {
      gazetteer.around(lat, lon);
      return gazetteer.describe(lat, lon)?.near.split(' · ')[0];
    },
    // Every field in the index that is under the map, so the moving map shows
    // somewhere to land wherever you are and not only around the Alps.
    // Plus twelve kilometres, because a field is *found* by its reference
    // point and *drawn* by its runways, and at a large airport those are
    // nowhere near each other. Schiphol's reference point sits by the
    // terminal, six kilometres from the north end of the Polderbaan — so
    // standing on 18R, zoomed in far enough to see it, the map searched three
    // kilometres around the aeroplane, found no field, and drew nothing at
    // all. The aerodrome you were parked on was the one it could not see.
    fieldsNear: (lat, lon, radiusKm, minLength) =>
      (airportsReady() ? nearestAirports(lat, lon, 60, radiusKm + 12) : [])
        .map(runwayMark)
        .filter(Boolean)
        // Too short to draw at this scale and it is left out — except the
        // nearest, because the field you are standing on is always worth a
        // line, and at a wide zoom a 1,100 m strip is under the threshold.
        .filter((mark, i) => i === 0 || mark.length >= minLength)
        .slice(0, 16),
    places: PLACES.filter((place) => place.lat !== undefined),
    // From the files rather than from what is built, so the map shows every
    // baked field from the start; only the heights wait for the survey.
    airports: AIRPORT_IDS.map((id) => ({
      id,
      name: loaded[id].name ?? id.toUpperCase(),
      icao: (loaded[id].icao ?? id).toUpperCase(),
      lat: middleOf(id).lat,
      lon: middleOf(id).lon,
      heading: loaded[id].runways[0].heading,
      length: loaded[id].runways[0].length,
    })),
    onTarget: (field) => targetFromMap(field),
    onNotice: (message) => panel.notice(message),
  });
  if (smallScreen) minimap.toggle(false);

  // ---- flight plan --------------------------------------------------------
  const planSheet = document.createElement('div');
  planSheet.className = 'fly-picker fly-plan';
  planSheet.innerHTML = `
    <div class="fly-picker__sheet">
      <h2>Flight plan</h2>
      <button type="button" class="fly-plan__route" data-action="plan-map">Plan a route on the map →
        <span>Beacons, runway length and fuel, worked out for the ${type.name}</span></button>
      <ul class="fly-plan__legs" data-el="legs"></ul>
      <p class="fly-plan__down" data-el="down" hidden></p>
      <form data-el="planfind">
        <label>Add an airfield:
          <input name="q" placeholder="ICAO or name, e.g. LFLJ or Courchevel" autocomplete="off">
        </label>
      </form>
      <ul class="fly-picker__hits" data-el="planhits"></ul>
      <details class="fly-picker__more">
        <summary>How a plan is built and flown</summary>
        <p>
          <strong>Direct</strong> throws the plan away and leaves this field as
          the only waypoint; the first button adds it to the end of the plan.
          Tapping a runway on the map does the same, and so does
          <code>?to=EDDF</code> in the address. Neither of them starts flying
          it — that is <strong>Fly it</strong> below, <kbd>P</kbd>, or NAV on
          the autopilot panel. The line to the next waypoint is drawn from the
          aeroplane on the map, cyan while you are flying it yourself and amber
          once the autopilot has it.
        </p>
        <p>
          Heights are feet above sea level, as on the altimeter, and you can type over them. The
          autopilot turns early, cuts back onto the line if you drift, and hands
          the aeroplane back to the height hold at the last waypoint.
        </p>
        <p>
          When the plan ends at an airfield the autopilot also flies it
          <em>down</em>: it starts the descent in time, slows to 250 knots and
          then to the approach speed, and follows the three degrees to the
          runway in use. Flaps and gear are yours on the way, and at 200 ft it
          lets go: the landing is flown by hand. The A320 and the A380 land
          themselves, as the real ones can: with the gear down and flaps 3 or
          full the autopilot stays on, flares, and brakes on the centreline
          until it is at a taxiing pace.
        </p>
      </details>
      <div class="fly-plan__actions">
        <button type="button" data-action="plan-here">Add where I am</button>
        <button type="button" data-action="plan-clear">Clear</button>
        <button type="button" data-action="plan-fly">Fly it</button>
      </div>
      <button class="fly-picker__close" data-action="plan-close">Close</button>
    </div>`;
  document.body.append(planSheet);
  const planEl = (name) => planSheet.querySelector(`[data-el="${name}"]`);

  function renderPlan() {
    const legs = planEl('legs');
    if (!plan.points.length) {
      planEl('down').hidden = true;
      legs.innerHTML = '<li class="fly-plan__empty">No waypoints yet.</li>';
      return;
    }
    const top = dest.end && plan.points.at(-1).alt !== null
      ? topOfDescent(type, { end: dest.end, datum, alt: Math.max(plan.points.at(-1).alt, aircraft.onGround ? 0 : aircraft.alt), toGo: 0, groundSpeed: Math.max(200, aircraft.groundSpeed ?? 0) }) : null;
    planEl('down').hidden = !top;
    if (top) planEl('down').textContent = `Start down ${Math.round(top.needs / 1000)} km (${Math.round(top.needs / 1852)} NM) before ${dest.ident}. NAV does it by itself.`;
    // The distances are legs from where the aeroplane is now, which is the
    // number you want when you are deciding whether to go: how far to the
    // first one, and then how far that one is from the one before it.
    let from = aircraft;
    legs.innerHTML = plan.points
      .map((point, i) => {
        const km = distanceBetween(from, point) / 1000;
        from = point;
        return `
        <li${i === plan.index && autoMode === 'nav' ? ' class="is-active"' : ''}>
          <span class="fly-plan__n">${i + 1}</span>
          <strong>${point.name}</strong>
          <span class="fly-plan__km">${km < 10 ? km.toFixed(1) : Math.round(km)} km</span>
          <input class="fly-plan__alt" data-alt="${i}" inputmode="numeric"
                 value="${point.alt === null ? '' : Math.round((point.alt - datum) / FT / 10) * 10}" placeholder="keep" title="Height over this point, in feet"><small>ft</small>
          <button type="button" data-drop="${i}" title="Remove">×</button>
        </li>`;
      })
      .join('');
  }

  // A height that makes sense without being asked: whatever you are flying at
  // now, or a couple of thousand metres over the field if you are on it.
  const defaultAlt = (point) => {
    const field = (point.elevationFt ?? 0) * FT;
    return Math.round(Math.max(aircraft.alt ?? 0, field + 2000) / 50) * 50;
  };

  function addToPlan(point, note) {
    plan.add({ ...point, alt: point.alt ?? defaultAlt(point) });
    renderPlan();
    if (note !== null) panel.notice(note ?? `${point.name} added — ${plan.points.length} waypoints`);
  }

  /**
   * A field tapped on the map. The first one is where you are going; tap more
   * and they are the way you want to get there, in the order you tapped them.
   * It does not engage the autopilot — a tap that starts flying the aeroplane
   * for you is not a tap anybody meant — but the line appears at once, which
   * is the whole point of being able to point at a field.
   */
  function targetFromMap(field) {
    const known = airportsReady() ? searchAirports(field.icao, 1)[0] : null;
    addToPlan(
      {
        name: `${field.icao} ${field.name ?? ''}`.trim(),
        lat: field.lat,
        lon: field.lon,
        elevationFt: known?.elevationFt,
      },
      plan.points.length === 0
        ? `${field.icao} — ${Math.round(distanceBetween(aircraft, field) / 1000)} km · P to fly it`
        : `${field.icao} added — ${plan.points.length + 1} waypoints`,
    );
  }

  /**
   * Clears the plan and puts one field in it — and does not start flying
   * there.
   *
   * It used to arm the autopilot, on the reading of "direct to" that a flight
   * management computer uses. That is the wrong reading here: this button
   * sits in a sheet for building a plan, next to the one that appends to it,
   * and a button in that sheet that quietly takes the aeroplane off you is a
   * button you press once and never again. Making a plan and flying it are
   * two decisions, and the second one is `P`, NAV, or **Fly it**.
   */
  function directTo(field) {
    plan.clear();
    addToPlan(
      {
        name: `${field.ident} ${field.name}`.trim(),
        lat: field.lat,
        lon: field.lon,
        elevationFt: field.elevationFt,
      },
      `${field.ident} — ${Math.round(distanceBetween(aircraft, field) / 1000)} km · P to fly it`,
    );
    renderPlan();
  }

  // The route planner. What it hands back becomes the plan above, and the
  // fuel goes in the tanks: only of an aeroplane that stands still, because
  // that is where the tanker is.
  const planMap = createPlanMap({
    type,
    // Where the plan goes now, for a map opened with nowhere to go.
    going: () => plan.points.at(-1)?.name.split(' ')[0] ?? null,
    onList: () => showPlan(true),
    here: () => aircraft,
    weather: () => windOn,
    onNotice: (message) => panel.notice(message),
    onUse: async ({ from, to, points, altM, fuelKg, move, go }) => {
      if (move) {
        await goTo({ icao: from.ident });
        if (!aircraft.onGround || distanceBetween(aircraft, from) > 10000) return; // goTo said why
      }
      plan.clear();
      const alt = Math.round((altM + datum) / 10) * 10;
      for (const p of points) plan.add({ name: p.ident, lat: p.lat, lon: p.lon, alt });
      plan.add({ name: `${to.ident} ${to.name}`.trim(), lat: to.lat, lon: to.lon, alt });
      const still = aircraft.onGround && (aircraft.groundSpeed ?? 0) < 1;
      const loaded = fuelKg !== null && still ? sim.loadFuel(fuelKg) : null;
      renderPlan();
      minimap.refreshFields();
      panel.notice(`To ${to.ident}${points.length ? ` by ${points.map((p) => p.ident).join(', ')}` : ''}`
        + (loaded === null ? '' : ` · ${Math.round(loaded)} kg of fuel`)
        + (go === 'no' ? ' · against the advice' : '') + ' · P to fly it');
    },
  });

  // **Plan** and R open the map. The list behind it is for the plan point by
  // point: until 2026-12-29 it was the other way round, and Joris looked for
  // *From* and *To* on the list.
  const togglePlan = () => {
    if (planSheet.classList.contains('is-open')) showPlan(false);
    else if (planMap.open) planMap.show(false);
    // Under way the question is what you are flying, and not what else you could.
    else if (!aircraft.onGround && plan.points.length) showPlan(true);
    else planMap.show(true);
  };
  const showPlan = (open) => {
    planSheet.classList.toggle('is-open', open);
    if (!open) return;
    renderPlan();
    // Straight into the search field, because that is what the sheet is for.
    // Not on a phone: there the keyboard would come up over the plan you
    // opened the sheet to look at.
    if (!smallScreen) planSheet.querySelector('[data-el="planfind"] input')?.focus();
  };

  planSheet.addEventListener('click', (event) => {
    const action = event.target.closest('button')?.dataset ?? {};
    if (action.drop !== undefined) {
      plan.remove(Number(action.drop));
      renderPlan();
      return;
    }
    switch (action.action) {
      case 'plan-close':
        showPlan(false);
        break;
      case 'plan-map':
        showPlan(false);
        planMap.show(true);
        break;
      case 'plan-clear':
        plan.clear();
        renderPlan();
        break;
      case 'plan-here':
        addToPlan({
          name: `${aircraft.lat.toFixed(3)}, ${aircraft.lon.toFixed(3)}`,
          lat: aircraft.lat,
          lon: aircraft.lon,
          alt: Math.round(aircraft.alt),
        });
        break;
      case 'plan-fly':
        showPlan(false);
        armPlan();
        renderPlan();
        break;
      default:
        break;
    }
  });

  planSheet.addEventListener('change', (event) => {
    const i = event.target.dataset?.alt;
    if (i === undefined) return;
    const value = Number(event.target.value);
    // Feet above the sea, as on the glass; the plan keeps its own metres.
    plan.points[Number(i)].alt = Number.isFinite(value) && event.target.value !== '' ? value * FT + datum : null;
  });

  planSheet.querySelector('[data-el="planfind"]').addEventListener('submit', (e) => e.preventDefault());
  planSheet.querySelector('[data-el="planfind"] input').addEventListener('input', async (event) => {
    const query = event.target.value.trim();
    const hits = planEl('planhits');
    if (query.length < 2) {
      hits.innerHTML = '';
      return;
    }
    await loadAirportNames().catch(() => null);
    hits.innerHTML = searchAirports(query, 6)
      .map(
        (field) =>
          `<li><button type="button" data-add="${field.ident}"><strong>${field.ident}</strong> ${field.name}</button>` +
          `<button type="button" class="fly-plan__direct" data-direct="${field.ident}" title="Throw the plan away and make this the only waypoint">Direct</button></li>`,
      )
      .join('');
  });
  planEl('planhits').addEventListener('click', async (event) => {
    const { add, direct } = event.target.closest('button')?.dataset ?? {};
    const field = searchAirports(add ?? direct ?? '', 1)[0];
    if (!field) return;
    if (direct) {
      directTo(field);
      showPlan(false);
    } else {
      addToPlan({ name: `${field.ident} ${field.name}`.trim(), lat: field.lat, lon: field.lon, elevationFt: field.elevationFt });
    }
    planSheet.querySelector('[data-el="planfind"] input').value = '';
    planEl('planhits').innerHTML = '';
  });

  // ---- the aerodrome under the wheels -------------------------------------
  //
  // Everything in this block is one answer to two measurements: the apron at
  // LFRD with 17.74% of slope in a 30 m terrain model that has never heard of
  // an aerodrome, and the runway at LERL lying 65 m from where the index puts
  // it. Both are fixed from OpenStreetMap's ground layout, which is traced
  // over the same aerial photography the simulator is drawing. See field.js.
  //
  // It runs on its own. The layout used to be fetched only when you pressed
  // Taxi or asked to start at a stand; now any flight that begins on the
  // ground asks for it in the background, a second or two after the aeroplane
  // is standing there, because the platform and the runway check are worth
  // more than the one Overpass query they cost — and because the map draws
  // the aerodrome from the same answer. `groundWanted` is declared with the
  // rest of the ground state far above, because the stand start runs before
  // this point in the file and a `let` read before its declaration is a
  // ReferenceError that takes the whole page down.

  /** Smooths the ground over the whole aerodrome, once per field layout. */
  async function wantPlatform(ground) {
    if (!ground || ground === platformFrom) return;
    platformFrom = ground;
    try {
      const built = await buildField(terrain, ground);
      if (!built || platformFrom !== ground) return;
      platform = built;
      rebuildProbes();
      // The residual is the point of the whole thing: it is the noise that
      // was taken out, and therefore also how far the platform now sits from
      // the drawn photograph. Tens of centimetres is invisible and is what
      // the gear was tripping over; metres would mean the aeroplane floating.
      console.info(
        `platform: ${built.cells} cells of ${built.cell.toFixed(0)} m, ` +
          `residual ${built.residual.toFixed(2)} m rms, worst ${built.worst.toFixed(2)} m`,
      );
    } catch (error) {
      console.warn('platform', error);
    }
  }

  /**
   * Checks the index's runways against the asphalt, and moves them onto it.
   *
   * Everything downstream reads the index objects themselves, so correcting
   * them here corrects the glide path, the map, the taxi target and the start
   * position at once. What cannot be corrected afterwards is where the
   * aeroplane was *put*: if it is still standing still on a runway that has
   * just moved, it is put down again on the corrected one, because the
   * alternative is an A380 parked in the dirt beside its own runway with no
   * way to tell why.
   */
  function checkFieldRunways(ground) {
    // Not against a stand-in from the tiles (groundtiles.js): it is read
    // from a smaller box, and a runway cut off at the edge of that box would
    // be taken for one that lies somewhere else.
    if (!airportsReady() || ground.standIn) return;
    const field = nearestAirports(aircraft.lat, aircraft.lon, 1, 25)[0];
    if (!field || field.ident === runwaysChecked || field.ident !== fieldGroundFor) return;
    runwaysChecked = field.ident;
    const moved = fixRunways(field, ground);
    if (!moved.length) return;
    // Anything that cached the old geometry has to let go of it — including
    // the runway in use, which was chosen from coordinates that have just
    // changed. It is offered again from the corrected ones.
    appField = null;
    appEnds = [];
    strip = null;
    stripWanted = null;
    rebuildProbes();
    minimap.refreshFields();
    // The lamps are keyed on the runway's name and the name has not changed,
    // so they have to be told that the runway has: otherwise the PAPI and a
    // hundred runway lights stay where the index used to think the asphalt
    // was. Reported at Twente, where they lay across the grass beside it.
    papi.forget();
    lights.forget();
    home = null;
    if (atcChoice?.ident === field.ident) atcChoice = null;
    const worst = moved.reduce((a, b) => (b.offsetM > a.offsetM ? b : a));
    const say = (row) =>
      row.why === 'short'
        ? `runway ${row.ref} is ${Math.round(row.lengthM - row.wasM)} m longer than the index says`
        : `runway ${row.ref} is ${Math.round(row.offsetM)} m from where the index put it`;
    // Standing still means standing still, not "indicating nothing": with a
    // wind blowing, a parked aeroplane reads its own airspeed. Ground speed
    // is the question being asked here.
    const stillThere =
      aircraft.onGround && Math.abs(sim.get('velocities/vg-fps') || 0) < 3 && !taxi.active;
    console.info(
      `runways at ${field.ident}: ${moved
        .map((row) =>
          row.why === 'short'
            ? `${row.ref} ${row.wasM.toFixed(0)} m -> ${row.lengthM.toFixed(0)} m`
            : `${row.ref} ${row.offsetM.toFixed(0)} m ${row.why === 'along' ? 'along' : 'sideways'}`,
        )
        .join(', ')} — ${stillThere ? 'moving the aeroplane onto it' : 'left where it is'}`,
    );
    // The runway in use is re-offered first, so that its notice is the one
    // that gets overwritten rather than this one.
    offerWindRunway();
    panel.notice(
      `${field.ident}: ${say(worst)} — OpenStreetMap's asphalt is now the runway` +
        `${stillThere ? ', and you are on it' : ''}.`,
    );
    if (!stillThere) return;
    // The into-wind end again, not the index's first one — this runs straight
    // after the notice that says which runway the wind favours, and putting
    // the aeroplane back on the other one in the same breath is a simulator
    // arguing with itself.
    const place = startFrom(
      field,
      departureEnd(field, windOn ? weather.report : null, (type.minRunwayFt ?? 0) * FT),
    );
    if (!place) return;
    // The same path a jump takes, so the terrain, the datum and the flight
    // model all move together.
    goTo({ ...place, name: `${field.ident} · ${field.name}`, from: 'runway' });
  }

  // ---- ATC: the weather, and a runway to use ------------------------------
  //
  // There is no air traffic control in this simulator and there is not going
  // to be one: nobody else is flying, so there is nothing to separate you
  // from. What a real ATIS and a real clearance *do* carry, though, is two
  // pieces of information a pilot cannot work out from the window — what the
  // weather is doing, and which runway is in use — and both of those are
  // real here now that the weather is.
  //
  // So this is an ATIS followed by a runway issue, in that order, on a key.
  // The runways are listed with the headwind and crosswind each one would
  // give you *in the wind that is actually blowing*, best first, which is the
  // entire content of the decision. Choosing one makes it the glide path and
  // the PAPI target, and on the ground it becomes where Taxi takes you.
  //
  // Why K. Every letter in ATC, ATIS, tower, clearance, weather, wind, METAR
  // and runway is already a control — A and D look left and right, W and S
  // are the throttle, R is the plan, T is traffic, M is the control law — so
  // the key is the one that was free and the panel says so in its own title.
  const atcSheet = document.createElement('div');
  atcSheet.className = 'fly-picker fly-atc';
  atcSheet.innerHTML = `
    <div class="fly-picker__sheet fly-picker__sheet--split">
      <h2>ATC <span class="fly-atc__field" data-el="atcField"></span></h2>
      <div class="fly-picker__body">
      <ul class="fly-atc__runways" data-el="atcRunways"></ul>
      <p class="fly-atc__note" data-el="atcNote"></p>
      <div class="fly-atc__atis" data-el="atcAtis"></div>
      <div class="fly-atc__actions">
        <button type="button" data-action="atc-wind" data-el="atcWind">Wind: on</button>
        <button type="button" data-action="atc-sky" data-el="atcSky">Sky: on</button>
        <button type="button" data-action="atc-baro" data-el="atcBaro">Altimeter: QNH</button>
        <button type="button" data-action="atc-refresh">Refresh</button>
        <button type="button" data-action="atc-any" data-el="atcAny">No preference</button>
      </div>
      <details class="fly-picker__more">
        <summary>How the weather gets here, and what the buttons do</summary>
        <p>
          The wind, the pressure and the temperature are the real ones, for
          where the aeroplane is: an aerodrome's own METAR observation where
          there is a station within about fifty kilometres, and a forecast model
          where there is not — which it says, because a model over an empty
          valley is not an observation and should not look like one. The wind
          has a boundary layer, so it is weaker at wheel height than at a
          hundred feet, and gusts between the steady wind and the gust figure.
          Above about three thousand feet over the ground it is the forecast
          model's wind for that height — the jet stream included — and the
          figure beside the compass is the wind where the aeroplane is.
          Under the sun the air is bumpy up to the base of the clouds, more so
          inside them, and smooth above and over the sea.
          Where more than one aerodrome is reporting, <strong>Weather from</strong>
          lists them and the weather comes from whichever one you press — the
          title at the top of this panel is the field whose runways are listed
          below, which is a different thing and is not always the same place.
        </p>
        <p>
          Directions are by the compass, as in any cockpit, so a runway's
          course is close to its number and a wind can be read against it. The
          map has true north up. In the far north and in Antarctica a compass
          is no use, and there the figures are true and the glass says TRU.
        </p>
        <p>
          <strong>Wind: off</strong> gives you the still air this simulator used
          to have, for practising something else. <strong>Altimeter</strong>
          switches the subscale between the local QNH — on which the tape reads
          height above the sea — and standard 1013, on which it reads pressure
          altitude and sits a few hundred feet out on purpose. The glide path
          and the PAPI always use the true height, because geometry does not
          care what the subscale says.
        </p>
      </details>
      </div>
      <button class="fly-picker__close" data-action="atc-close">Close</button>
    </div>`;
  document.body.append(atcSheet);
  const atcEl = (name) => atcSheet.querySelector(`[data-el="${name}"]`);
  // The runway you asked for, by field and name, so that it survives the
  // approach code rebuilding its list of ends and does not follow you to the
  // next aerodrome.
  let atcChoice = null;
  // Where the plan ends and which way they are landing there; see updateDest.
  const dest = { ident: null, field: null, report: null, asked: 0, end: null, head: 0, told: null };

  /**
   * The field the panel is about: the one being approached, or the nearest.
   * In the air, the nearest one you could land on: the panel and the weather
   * it asks for (`prefer` below) should be about a runway, not about a strip
   * the list beneath the title would have to call empty. On the wheels it is
   * simply where you are, strip or not. Only when there is nothing landable
   * within forty kilometres does the plain nearest come back, as before.
   *
   * The approached field is not cleared at touchdown, and in the air it is
   * now the nearest *landable* field — so after landing on a 400 m strip it
   * would still be the airport ten kilometres away. On the wheels it only
   * counts while you are on or beside one of its runways.
   */
  const besideRunway = (field, m = 1000) => {
    const scale = METERS_PER_DEGREE * Math.cos(aircraft.lat * DEG);
    return (field.runways ?? []).some((r) => {
      const ax = (r.leLon - aircraft.lon) * scale, ay = (r.leLat - aircraft.lat) * METERS_PER_DEGREE;
      const bx = (r.heLon - aircraft.lon) * scale, by = (r.heLat - aircraft.lat) * METERS_PER_DEGREE;
      const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
      if (!Number.isFinite(len2)) return false;
      const t = len2 > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
      return Math.hypot(ax + t * dx, ay + t * dy) < m;
    });
  };
  const atcFieldNow = () => {
    if (appField && (!aircraft.onGround || besideRunway(appField))) return appField;
    if (!aircraft.onGround && dest.field) return dest.field;
    if (!airportsReady()) return null;
    const near = nearestAirports(aircraft.lat, aircraft.lon, 12, 40);
    return (aircraft.onGround ? null : landableField(near)) ?? near[0] ?? null;
  };

  /**
   * Every landable direction at a field, with what the wind is doing to it.
   *
   * Sorted by headwind, which is the whole of runway selection in the absence
   * of anybody else to get in the way: most headwind first, and a tailwind is
   * marked as one because a tailwind take-off is a decision rather than an
   * accident. Crosswind is shown next to the aeroplane's own limit, measured
   * from the fleet rather than quoted at 15 knots for a PC-24 and an A380
   * alike.
   */
  // Long enough for this aeroplane. `minRunwayFt` is the figure the start
  // menu's dice already uses per type, so an A380 is not issued the 700 m
  // grass strip at Chambery and a PC-24 is told which ones are short.
  //
  // The sort itself lives in approach.js now, because the start asks the same
  // question before the aeroplane is placed, and two copies of a rule about
  // which runway is in use is one copy too many.
  function atcRunways(field) {
    const report = field?.ident === dest.field?.ident && dest.report ? dest.report : weather.report;
    return windRunways(field, windOn ? report : null, (type.minRunwayFt ?? 0) * FT);
  }

  /** Up and down, from the wind over the ground and from bumps.js together. */
  const roughKt = () => Math.hypot(weather.turbulenceKt * 0.65, aircraft.onGround ? 0 : bumps.kt);

  /**
   * The wind where the aeroplane is, under the station's own in the panel:
   * in the air the two are different winds and the panel is where they can
   * stand next to each other. Nothing on the ground, where they are one.
   */
  function windHereRow() {
    const shown = windIsStations() ? null : windShown();
    if (!shown) return '';
    const where = `${(Math.round((aircraft.alt - datum) / FT / 100) * 100).toLocaleString('en')} ft`;
    return `<div><dt>Wind here</dt><dd>${windText(shown)} at ${where}${
      aloft.profile ? '' : ' — no forecast for this height yet'
    }</dd></div>`;
  }

  function renderAtc() {
    const field = atcFieldNow();
    atcEl('atcField').textContent = field ? `· ${field.ident} ${field.name}` : '· no field nearby';
    const report = weather.report;
    const atis = atcEl('atcAtis');
    if (!report) {
      atis.innerHTML = `<p class="fly-atc__empty">${
        weather.busy ? 'Asking for the weather…' : weather.failure ?? 'No weather yet.'
      }</p>`;
    } else {
      const age = report.obsAt ? Math.round((Date.now() - report.obsAt) / 60000) : null;
      // Each layer with the etage it is in, where that is worth saying. A
      // low deck is the default case and needs no word; "OVC 28,200 ft
      // cirrus" is the line that explains why the sky has gone white and the
      // ground has not gone dark.
      const clouds = report.cloudsFt.length
        ? report.cloudsFt
            .map((layer) => {
              const name = cloudName(layer);
              return `${layer.cover} ${layer.baseFt} ft${name ? ` ${name}` : ''}`;
            })
            .join(', ')
        : coverText(report.cover);
      const vis =
        report.visM === null
          ? '—'
          : report.visM >= 9000
            ? '10 km+'
            : report.visM >= 1000
              ? `${(report.visM / 1000).toFixed(1)} km`
              : `${report.visM} m`;
      // Which aerodrome the observation came from, and the others it could
      // have come from.
      //
      // This row exists because the line above it was read as the panel
      // naming the wrong airport. It is not: the title says which field the
      // runways belong to and this says which station the weather is from,
      // and on a coast with two aerodromes twenty-five kilometres apart those
      // are different sentences that look like the same one. Now they are a
      // row of buttons, so the question "why is it saying Cannes" has an
      // answer you can press.
      //
      // The field the panel is about goes on the row too when the stations
      // round the aeroplane do not include it — Joris, at Bayreuth with
      // Burg Feuerstein as the destination, saw three stations and not the
      // one place he was going. A strip without a METAR gets the model for
      // that spot; one with a METAR outside the box gets its own.
      const own = field && !weather.nearby.some((row) => row.station === field.ident)
        ? `<button type="button" data-field="${field.ident}" class="${
            report.place === field.ident ? 'is-on' : ''
          }">${field.ident}<span>${
            report.place === field.ident
              ? 'model'
              : appField?.ident === field.ident
                ? 'destination'
                : 'this field'
          }</span></button>`
        : '';
      const stations =
        weather.nearby.length > 1 || weather.pinned || own
          ? `<p class="fly-atc__from">Weather from${own}${weather.nearby
              .map(
                (row) =>
                  `<button type="button" data-station="${row.station}" class="${
                    row.station === report.station ? 'is-on' : ''
                  }">${row.station}<span>${
                    row.distanceM < 2000 ? 'here' : `${Math.round(row.distanceM / 1000)} km`
                  }</span></button>`,
              )
              .join('')}${
              weather.pinned
                ? '<button type="button" data-station="auto">nearest</button>'
                : ''
            }</p>`
          : '';
      atis.innerHTML = `
        <p class="fly-atc__head">${
          report.source === 'metar'
            ? `${report.station} — ${report.name}${
                report.distanceM > 2000 ? `, ${Math.round(report.distanceM / 1000)} km away` : ''
              }`
            : report.place
              ? `Forecast model for ${report.place} — it has no weather station of its own`
              : 'Forecast model — no reporting station within 50 km'
        }${age === null ? '' : `, ${age < 1 ? 'just now' : `${age} min old`}`}</p>
        ${stations}
        <dl>
          <div><dt>Wind</dt><dd>${windText(magnetic(report))}</dd></div>
          ${windHereRow()}
          <div><dt>QNH</dt><dd>${report.qnhHpa === null ? '—' : `${Math.round(report.qnhHpa)} hPa`}</dd></div>
          <div><dt>Temp</dt><dd>${report.tempC === null ? '—' : `${Math.round(report.tempC)} °C`}${
            report.dewC === null ? '' : ` / dew ${Math.round(report.dewC)} °C`
          }</dd></div>
          <div><dt>Visibility</dt><dd>${vis}</dd></div>
          <div><dt>Cloud</dt><dd>${clouds}</dd></div>
          ${
            report.precipMmH
              ? `<div><dt>${report.frozen ? 'Snow' : 'Rain'}</dt><dd>${report.precipMmH} mm/h${
                  report.wx ? ` — ${report.wx}` : ''
                }</dd></div>`
              : ''
          }
        </dl>
        ${report.raw ? `<code class="fly-atc__raw">${report.raw}</code>` : ''}
        <p class="fly-atc__now">${[
          sky.enabled
            ? `seeing ${
                sky.state.visibility >= 20000
                  ? 'the far side of the valley'
                  : `${(sky.state.visibility / 1000).toFixed(1)} km`
              }`
            : 'sky off',
          sky.state.inCloud ? 'in cloud' : sky.state.ceilingFt ? `ceiling ${sky.state.ceilingFt} ft` : null,
          snowfall.state.on ? 'snow in the air' : null,
          rain.state.on ? 'water on the glass' : null,
          windOn && roughKt() > 0.4
            ? `${roughKt() > 2.6 ? 'moderate' : 'light'} turbulence`
            : null,
        ]
          .filter(Boolean)
          .join(' · ')}</p>`;
    }

    const list = atcEl('atcRunways');
    if (!field) {
      list.innerHTML = '<li class="fly-atc__empty">No aerodrome within forty kilometres.</li>';
    } else {
      const rows = atcRunways(field);
      const limit = type.crosswindKt ?? 30;
      list.innerHTML = rows.length
        ? rows
            .map(({ end, head, cross, side, variable, usable }, i) => {
              const chosen = atcChoice?.ident === field.ident && atcChoice?.runway === end.runway;
              const short = !usable;
              const wind = !windOn || !weather.report
                ? 'no wind'
                : variable
                  ? 'variable wind'
                  : `${head >= 0 ? `${Math.round(head)} kt head` : `${Math.round(-head)} kt TAIL`}` +
                    `${cross < 0.5 ? '' : ` · ${Math.round(cross)} kt cross from the ${side}`}`;
              return `
        <li class="${chosen ? 'is-chosen' : ''}${head < -3 ? ' is-tail' : ''}${
          cross > limit ? ' is-over' : ''
        }${short ? ' is-short' : ''}">
          <button type="button" data-runway="${end.runway}" data-ident="${field.ident}">
            <strong>${end.runway}</strong>
            <span class="fly-atc__course">${compassText(end.course, end)}°</span>
            <span class="fly-atc__len">${Math.round(end.lengthM)} m${end.lighted ? ' · lit' : ''}</span>
            <span class="fly-atc__wind">${wind}</span>
            ${i === 0 && head > -3 && usable ? '<span class="fly-atc__best">best</span>' : ''}
            ${short ? `<span class="fly-atc__short">short for a ${type.name}</span>` : ''}
            ${cross > limit ? `<span class="fly-atc__over">over ${limit} kt</span>` : ''}
            ${chosen ? '<span class="fly-atc__in-use">in use</span>' : ''}
          </button>
        </li>`;
            })
            .join('')
        : '<li class="fly-atc__empty">This field has no runway the index can place well enough to ' +
          'hang an approach on — see docs/flight-view.md.</li>';
    }

    atcEl('atcNote').textContent = atcChoice
      ? `Runway ${atcChoice.runway} at ${atcChoice.ident} is in use: the glide path and the PAPI aim at it, ` +
        'and on the ground Taxi takes you there.'
      : 'No runway chosen — the glide path picks whichever end you are lined up with, and Taxi uses the ' +
        'one the field was started from.';
    atcEl('atcSky').textContent = `Sky: ${sky.enabled ? 'on' : 'off'}`;
    atcEl('atcSky').classList.toggle('is-on', sky.enabled);
    atcEl('atcWind').textContent = `Wind: ${windOn ? 'on' : 'off'}`;
    atcEl('atcWind').classList.toggle('is-on', windOn);
    atcEl('atcBaro').textContent = `Altimeter: ${baroStd ? 'STD 1013' : 'QNH'}`;
    atcEl('atcBaro').classList.toggle('is-on', baroStd);
    atcEl('atcAny').hidden = !atcChoice;
  }

  const showAtc = (open) => {
    atcSheet.classList.toggle('is-open', open);
    if (!open) return;
    renderAtc();
    // Opening the panel is a reason to ask again: a METAR half an hour old is
    // what you get for free, and the one thing worse than no weather is
    // weather from before the front came through.
    weather.refresh(aircraft.lat, aircraft.lon, { prefer: atcFieldNow()?.ident }).then(renderAtc);
  };

  /**
   * Makes a runway the one in use.
   *
   * On the ground this also moves the taxi target, which is the whole of
   * "departures need nothing new": the route to the runway is already built
   * by taxi.js, it only ever pointed at the runway the index listed first.
   */
  function useRunway(field, end, { say = true } = {}) {
    atcChoice = {
      ident: field.ident,
      runway: end.runway,
      lat: end.lat,
      lon: end.lon,
      course: end.course,
      // The whole end, because the lights need its length, its width, its
      // displaced threshold and whether it is lit at all.
      end,
    };
    taxi.setRunway({ lat: end.lat, lon: end.lon, ref: end.runway });
    departure = { lat: end.lat, lon: end.lon, ref: end.runway };
    const { head, cross, side } = components(windOn ? weather.report : null, end.course);
    if (say) {
      panel.notice(
        `Runway ${end.runway} at ${field.ident}` +
          (weather.report && windOn
            ? ` — ${head >= 0 ? `${Math.round(head)} kt headwind` : `${Math.round(-head)} kt TAILWIND`}` +
              (cross < 0.5 ? '' : `, ${Math.round(cross)} kt cross from the ${side}`)
            : ''),
      );
    }
    renderAtc();
  }

  atcSheet.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    const { action, runway, ident, station } = button.dataset;
    if (button.dataset.field) {
      const field = atcFieldNow();
      if (field?.ident === button.dataset.field) {
        weather.useField(field, { lat: aircraft.lat, lon: aircraft.lon }).then((picked) => {
          if (picked) {
            panel.notice(
              `Weather for ${field.ident} — ${picked.source === 'metar' ? picked.station : 'forecast model'}, ${windText(magnetic(picked))}`,
            );
          }
          renderAtc();
        });
      }
      return;
    }
    if (station) {
      if (station === 'auto') {
        weather.auto();
        weather
          .refresh(aircraft.lat, aircraft.lon, { force: true, prefer: atcFieldNow()?.ident })
          .then(renderAtc);
        panel.notice('Weather from the nearest station again');
      } else {
        const picked = weather.use(station);
        if (picked) panel.notice(`Weather from ${picked.station} — ${windText(magnetic(picked))}`);
      }
      renderAtc();
      return;
    }
    if (runway && ident) {
      const field = searchAirports(ident, 1)[0];
      const end = field ? approachEnds(field).find((e) => e.runway === runway) : null;
      if (field && end) useRunway(field, end);
      return;
    }
    switch (action) {
      case 'atc-close':
        showAtc(false);
        break;
      case 'atc-sky':
        sky.toggle();
        panel.notice(
          sky.enabled
            ? 'Sky on — cloud and visibility from the observation'
            : 'Sky off — clear air, whatever the weather is doing',
        );
        renderAtc();
        break;
      case 'atc-wind':
        windOn = !windOn;
        // Written straight away rather than waited for: the next frame would
        // do it, but a switch that takes a frame to act feels like one that
        // did not hear you.
        if (!windOn) sim.setStandardAir?.();
        airAt = null;
        panel.notice(
          windOn
            ? 'Wind on — the weather is in the flight model'
            : 'Wind off — still air, standard pressure',
        );
        renderAtc();
        break;
      case 'atc-baro':
        baroStd = !baroStd;
        panel.notice(
          baroStd
            ? `Altimeter set to standard 1013 — the tape now reads pressure altitude${
                qnhNow() ? `, ${Math.round((qnhNow() - STD_HPA) * FT_PER_HPA)} ft out at this QNH` : ''
              }`
            : `Altimeter set to QNH ${qnhNow() ? Math.round(qnhNow()) : '—'} — height above the sea`,
        );
        renderAtc();
        break;
      case 'atc-refresh':
        weather
          .refresh(aircraft.lat, aircraft.lon, { force: true, prefer: atcFieldNow()?.ident })
          .then(renderAtc);
        renderAtc();
        break;
      case 'atc-any':
        atcChoice = null;
        panel.notice('No runway in use — the approach picks whichever end you are lined up with');
        renderAtc();
        break;
      default:
        break;
    }
  });

  const picker = document.createElement('div');
  picker.className = 'fly-picker';
  picker.innerHTML = `
    <div class="fly-picker__sheet">
      <h2>Jump somewhere else</h2>
      <p class="fly-start__lead">The aeroplane is picked up and put down where you say, still
        flying, with the fuel and the flight plan it had. To choose an aeroplane again, or to
        start from a stand, go back to the start menu.</p>
      <button class="fly-picker__restart" data-action="restart">Back to the start menu</button>
      ${GROUPS
        .map(
          (group) => `
        <h3 class="fly-picker__group">${group}</h3>
        <ul>${PLACES.filter((place) => groupsOf(place).includes(group))
          .map(
            (place) =>
              `<li><button data-place="${place.id}"><strong>${place.name}</strong><span>${place.note}</span></button></li>`,
          )
          .join('')}</ul>`,
        )
        .join('')}
      <form data-el="find">
        <label>Any airfield on earth:
          <input name="q" placeholder="ICAO or name, e.g. LSZS or Samedan" autocomplete="off">
        </label>
      </form>
      <ul class="fly-picker__hits" data-el="hits"></ul>
      <form data-el="coords">
        <label>Or anywhere else: <input name="lat" placeholder="latitude" inputmode="decimal"></label>
        <label><input name="lon" placeholder="longitude" inputmode="decimal"></label>
        <label><input name="alt" placeholder="m above sea level" inputmode="decimal" value="3000"></label>
        <button type="submit">Go there</button>
      </form>
      <p>The terrain and the satellite imagery are worldwide; only the two Alpine fields have a surveyed runway to stand on.</p>
      <button class="fly-picker__close" data-action="close">Close</button>
    </div>`;
  document.body.append(picker);
  const showPicker = (show) => picker.classList.toggle('is-open', show);

  // Back to the sheet the flight began on — aeroplane, runway or stand, the
  // regions, the dice and the search box.
  //
  // It reloads rather than re-opening a hidden menu, and that is not
  // laziness: the aeroplane is chosen before the flight model is built, the
  // field before the terrain is asked for, and the stand before the ground
  // layer is fetched. Rebuilding all of that in place would be a second,
  // less-tested way of starting the simulator. The menu reads `aircraft` and
  // `from` out of the URL, so both come back selected the way you left them.
  function backToStart() {
    const url = new URL(window.location.href);
    for (const key of ['start', 'lat', 'lon', 'alt', 'hdg', 'speed', 'bare', 'gate']) url.searchParams.delete(key);
    window.location.href = url.toString();
  }

  async function goTo(place) {
    // A place can name an airfield instead of a position; the index knows
    // where its runways are and which way they lie.
    if (place.icao) {
      // Without the index this says "not found" below, instead of throwing
      // where nobody is listening; the next jump asks the server again.
      await loadAirports().catch(() => null);
      const found = searchAirports(place.icao, 1)[0];
      // Same question as the start asks, and asked of the right place. The
      // weather module's own report is the observation for where the
      // aeroplane is *now*, which is the wrong field: jumping from Chambéry
      // to Schiphol would pick Schiphol's runway out of Chambéry's wind, and
      // the ATC panel would contradict it a few seconds later. Found by
      // review. So the destination is asked about itself.
      // `found` first. searchAirports can come back empty, which is what the
      // notice below is for, and reading its latitude to ask about the
      // weather turned that notice into a TypeError in a click handler.
      // Found by review. The switch read here is the live one and not the URL
      // value: a pilot who turns the wind off mid-flight has turned it off
      // for the jump as well.
      const report = found && windOn ? await observationNear(found.lat, found.lon) : null;
      const lined =
        found && startFrom(found, departureEnd(found, report, (type.minRunwayFt ?? 0) * FT));
      if (!lined) {
        panel.notice(`${place.icao} not found`);
        return;
      }
      await goTo({ ...lined, name: place.name ?? lined.name, note: place.note ?? lined.note });
      return;
    }
    // A jump can land at a baked field that nobody has surveyed yet.
    {
      const at = Number.isFinite(place.lat) ? place : place.airport ? middleOf(place.airport) : null;
      if (at) await surveyNear(at.lat, at.lon).catch((error) => console.warn('veld', error));
    }
    let resolved;
    try {
      resolved = await placeOnFeed(
        place.terrainStart ? await resolveWorldPlace(place) : resolvePlace(place),
      );
    } catch (error) {
      // No ground there to be put on: stay in this flight.
      console.warn('terrein', error);
      panel.notice('No ground height there right now. Try again in a minute');
      return;
    }
    terrainService.update({ lat: resolved.lat, lon: resolved.lon, agl: resolved.onGround ? 0 : 1500 });
    resolved.groundHeight = resolved.groundHeight ?? groundHeight(resolved.lat, resolved.lon);
    if (resolved.elevationFt !== undefined && Number.isFinite(resolved.groundHeight)) {
      setDatum(resolved, resolved.groundHeight);
    } else if (Number.isFinite(datums[place.airport])) {
      datum = datums[place.airport];
    }
    lastGround = resolved.groundHeight;
    sim.teleport(resolved);
    aloft.moved(resolved.lat, resolved.lon);
    ease.reset();
    // Where "try again" goes back to, and a flight that starts here: being
    // put down on a runway is not an arrival from the height you were at.
    lastPlace = place;
    impact.reset();
    landing.reset();
    takeoff.reset();
    if (light) {
      // The light comes along: a morning jump from Chambéry to Telluride
      // is eight hours of sun, and it would arrive at two at night. Start
      // both the sky and traffic at the chosen light of the new field.
      const now = lightInstant(light, resolved.lat, resolved.lon);
      viewer.clock.currentTime = JulianDate.fromDate(new Date(now));
      trafficClock = now / 1000;
    }
    // The map's breadcrumbs do not survive being somewhere else.
    minimap.clear();
    controls.setThrottle(resolved.throttle ?? 0);
    controls.setTrim(0);
    navState.leg = resolved.route ?? 0;
    autoMode = 'off';
    apArm.hdg = false;
    apArm.alt = false;
    apArm.spd = false;
    showAp();
    sayWhere(resolved, place.name);
    showPicker(false);
  }

  // ---- state --------------------------------------------------------------
  const navState = { leg: start.route ?? 0 };
  let view = params.get('view') ?? 'cockpit';
  let autoMode = 'off'; // off | hold | nav | route
  let navLeg = null;
  // The speed the autopilot holds instead of the selected one, when the
  // selected one is under what the aeroplane can fly as it is configured.
  let apMinKias = null;
  const plan = createPlan({ onNotice: (message) => panel.notice(message) });
  const arrivalOn = params.get('arrival') !== '0';
  const arrival = createArrival({
    onNotice: (message) => panel.notice(message),
    // Three degrees is a height above the runway, and in the Alps there can
    // be a mountain at it: then a thousand feet above that is the number.
    onPlot: (fixes) => {
      const spots = fixes.map((fix) => Cartographic.fromDegrees(fix.lon, fix.lat));
      sampleTerrain(terrain, 11, spots).then(() => {
        fixes.forEach((fix, i) => {
          const least = (spots[i].height - datum) / FT + 1000;
          if (Number.isFinite(least) && least > fix.ft) fix.ft = Math.ceil(least / 100) * 100;
        });
      }).catch(() => {});
    },
  });
  // The way down from the cruise to the runway the plan ends at.
  const descent = createDescent(type, { onNotice: (message) => panel.notice(message) });
  // Whether the speedbrake that is out is the autopilot's own, and putting
  // it away again when the autopilot is no longer the one flying down.
  let autoBrake = false;
  function stowAutoBrake() {
    if (!autoBrake) return;
    autoBrake = false;
    if (sim.speedbrake) sim.setSpeedbrake(false);
  }
  /**
   * The highest ground under the aeroplane and for forty seconds ahead of
   * it, as far as the terrain patch reaches: the descent keeps clear of it.
   */
  function groundAhead() {
    const under = aircraft.alt - (aircraft.agl ?? NaN);
    let most = Number.isFinite(under) ? under : null;
    const speed = aircraft.groundSpeed ?? aircraft.speed ?? 0;
    const heading = aircraft.heading ?? 0;
    const east = METERS_PER_DEGREE * Math.max(0.2, Math.cos(aircraft.lat * DEG));
    for (const seconds of [10, 20, 30, 40]) {
      const height = terrainService.heightAt(
        aircraft.lat + (Math.cos(heading) * speed * seconds) / METERS_PER_DEGREE,
        aircraft.lon + (Math.sin(heading) * speed * seconds) / east,
        true,
      );
      if (Number.isFinite(height) && (most === null || height > most)) most = height;
    }
    return most;
  }
  // The glass has room for an identifier, not for "LFLJ Courchevel Altiport".
  const shortName = (name) =>
    /^[A-Z0-9]{3,4}\b/.test(name) ? name.split(' ')[0] : name.slice(0, 14);
  const clock = (seconds) => {
    if (!Number.isFinite(seconds)) return '--:--';
    const whole = Math.max(0, Math.round(seconds));
    return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
  };
  // What the autopilot is being asked for, and which of the three it is
  // actually flying. A row that is not armed is not a number it ignores: it
  // is an axis it leaves alone — wings level, or the height you have.
  const apSel = { hdg: 0, alt: 3000, spd: 220 };
  // What the two boxes will take. Both used to be literals here, and both
  // were the light jet's: a Concorde could not be given FL500 or 510 knots,
  // which is the only altitude and the only speed it cruises at.
  const clampAlt = (ft) => Math.min(type.apCeiling ?? 45000, Math.max(0, ft));
  const clampSpd = (kt) => Math.min(type.apVmo ?? 400, Math.max(60, kt));
  const apArm = { hdg: false, alt: false, spd: false };
  let apSeeded = false;
  let rateIndex = RATES.indexOf(1);
  let paused = redraw.over; // the picture can be gone before the flight began
  let brakes = start.onGround;
  let softAt = 0; // when the ground under the wheels was last looked up
  let standInAt = 0; // when a stand-in for the field's layout was last checked for the real one
  // Flying into the ground ends the flight (crash.js). `crashed` is what the
  // aeroplane was doing when it did, or null; `lastPlace` is where it was
  // last put down, which is where "try again" puts it back.
  const impact = createImpactWatch();
  let crashed = null;
  // The last landing as it was reported, for scripts/.
  let lastLanding = null;
  let lastPlace = startPlace;
  const crashCard = createCrashCard({
    onAgain: async () => {
      crashCard.busy();
      try {
        await goTo(lastPlace);
      } catch (error) {
        // The in-place way back needs the terrain service to answer. The URL
        // names the same start, so the page can always get there.
        console.warn('opnieuw', error);
        window.location.reload();
        return;
      }
      // Back on the runway is a new flight: parked on the brake as every
      // start is, and not a landing the tower should hand a taxi route for.
      impact.reset();
      landing.reset();
      takeoff.reset();
      flown = false;
      landedAt = null;
      if (aircraft.onGround) {
        brakes = true;
        sim.setBrakes(true);
      }
      crashed = null;
      paused = false;
      crashCard.hide();
    },
    onMenu: () => backToStart(),
  });
  // The take-off steps for a first visit, or null. Made once the aeroplane is
  // on the runway, at the bottom of main().
  let coach = null;
  // Whether the reversers were out last frame, so that coming out and going
  // back in are each said once.
  let reversing = false;
  let climbNoted = false;
  // Rudder from the on-screen buttons, held rather than clicked.
  let buttonYaw = 0;
  let last = performance.now();

  // How far above the aeroplane the top-down camera sits. Declared here and
  // not down with the other camera scratch values, because `setView` is
  // called while the simulator is still starting — with ?view=top it is
  // called before that point in the file is reached, and a `let` read before
  // its declaration is a ReferenceError that takes the whole page with it.
  let topHeight = 200;

  const setView = (mode) => {
    const entering = mode === 'top';
    view = mode;
    panel.setView(mode);
    model.setVisible(mode !== 'cockpit');
    scene.screenSpaceCameraController.enableInputs = mode === 'free';
    if (entering) {
      // Low over an apron, high over a landscape: the height you want on the
      // ground and the height you want at ten thousand feet are not the same
      // number, so entering the view picks one and the wheel does the rest.
      topHeight = aircraft.agl !== undefined && aircraft.agl < 30 ? 160 : 900;
      panel.notice('Top down — scroll to zoom out and in');
    }
  };
  // The black box. It records nothing to anybody until something odd
  // happens on the ground, and then posts the thirty seconds around it.
  const recorder = createRecorder({
    build: typeof __BUILD__ === 'string' ? __BUILD__ : '',
    aircraft: type.id,
    where: params.get('start') ?? `${aircraft.lat.toFixed(3)},${aircraft.lon.toFixed(3)}`,
  });
  recorder.begin({ from: params.get('from') ?? 'runway', gate: params.get('gate') ?? '' });

  const model = addAircraft(viewer, type.shape, {
    asset,
    // Under an overcast nothing throws a shadow; sky.gloom is 1 in the sun.
    sunlight: () => clamp((sky.gloom - 0.6) / 0.3, 0, 1),
  });
  const stance = createStance(
    (lat, lon) => (googleWorld ? undefined : scene.globe.getHeight(Cartographic.fromDegrees(lon, lat))),
    groundHeight,
  );
  /** Where to draw the aeroplane: its height, moved onto the drawn ground. */
  const drawnPlace = (dt) => {
    const keep = lastGround; // groundHeight remembers its last answer
    stance.update(aircraft, (aircraft.agl ?? 1e9) - type.parkedCg, model.legs, dt);
    lastGround = keep;
    return Cartesian3.fromDegrees(aircraft.lon, aircraft.lat, aircraft.alt + stance.lift);
  };

  // The wheel moves the top-down camera and nothing else. Cesium's own
  // camera controller is switched off outside Free look, so without this the
  // wheel does nothing at all in this view — and a top-down view you cannot
  // zoom is a photograph.
  viewer.canvas.addEventListener(
    'wheel',
    (event) => {
      if (view !== 'top') return;
      event.preventDefault();
      // Multiplicative, so one notch of the wheel is the same proportion of
      // the height whether you are at sixty metres or at six thousand.
      topHeight = clamp(topHeight * Math.exp(event.deltaY * 0.0015), 60, 12000);
    },
    { passive: false },
  );

  // One way in and out of the parking brake, so the key and the button cannot
  // disagree and both say what they did. A toggle that confirms nothing gets
  // pressed twice by anyone who is not sure it worked.
  const setBrakes = (on) => {
    brakes = on;
    sim.setBrakes(on);
    panel.notice(on ? 'Parking brake on' : 'Parking brake off');
  };

  const setRate = (index) => {
    rateIndex = Math.max(0, Math.min(RATES.length - 1, index));
    const wanted = RATES[rateIndex];
    const low = aircraft.onGround || (aircraft.agl ?? 1e9) < LOW_ALTITUDE;
    panel.notice(
      low && wanted > LOW_RATE_CAP
        ? `${wanted}× requested — near the ground ${LOW_RATE_CAP}× is the limit`
        : `${wanted}× time`,
    );
  };

  const lookahead = createLookahead(viewer, { enabled: params.get('ahead') !== '0' });

  // How much detail is worth asking for.
  //
  // The tile count grows with the square of this number, so it is the biggest
  // single lever on how fast the landscape fills in. On the ground and in the
  // circuit you are looking at the texture of the runway, so it stays sharp;
  // at cruise you are looking at a valley from eight kilometres and the extra
  // detail is bytes nobody sees. The step is gradual so tiles are not thrown
  // away and re-fetched while you climb through it.
  const detailFor = (a) => {
    const agl = a.agl ?? 0;
    const t = Math.min(1, Math.max(0, (agl - 600) / 4400));
    scene.globe.maximumScreenSpaceError = 1.5 + t * 1.5;
  };

  const vref = () => vrefFor(type, aircraft.flaps);

  const controls = createControls(viewer.canvas, {
    onNotice: (message) => panel.notice(message),
    // In Free look a drag moves the camera, and a sheet, the crash card or the
    // film has buttons that want a pointer. Nor while the autopilot has the
    // stick: a stray click in the cruise would hide the pointer, and the next
    // move of the mouse would switch it out.
    mouseFlies: () => view !== 'free'
      && (autoMode === 'off' || (autoMode === 'hold' && !apArm.hdg && !apArm.alt))
      && !document.querySelector('.fly-picker.is-open, body.is-film'),
    onAction: (code) => {
      switch (code) {
        case 'KeyG':
          sim.setGear(!aircraft.gear);
          panel.notice(aircraft.gear ? 'Gear up' : 'Gear down');
          break;
        case 'KeyF':
          sim.setFlaps((aircraft.flaps + 1) % type.flapDeg.length);
          break;
        case 'KeyB':
          setBrakes(!brakes);
          break;
        case 'KeyV':
          if (type.speedbrake === false) {
            // Not a silent no-op: a key that does nothing teaches you that
            // the simulator is broken rather than that the aeroplane is
            // different.
            panel.notice('No speedbrake on a Concorde — brakes and the four buckets');
          } else sim.setSpeedbrake(!sim.speedbrake);
          break;
        case 'KeyC':
          setView(
            view === 'cockpit' ? 'chase' : view === 'chase' ? 'top' : view === 'top' ? 'free' : 'cockpit',
          );
          break;
        case 'KeyP':
          cycleAutopilot();
          // The mouse stays where it was left, and off centre that is a hand
          // on the stick: the autopilot would drop out in the same frame.
          if (autoMode !== 'off') controls.releaseYoke(null);
          break;
        case 'Space':
          // A flight that ended in the ground does not resume from there.
          if (crashed || redraw.over) break;
          paused = !paused;
          panel.notice(paused ? 'Paused' : 'Running');
          break;
        case 'BracketLeft':
        case 'BracketRight':
          break;
        case 'Digit1':
          setRate(rateIndex - 1);
          break;
        case 'Digit2':
          setRate(rateIndex + 1);
          break;
        case 'KeyL':
          showPicker(!picker.classList.contains('is-open'));
          break;
        case 'KeyR':
          togglePlan();
          break;
        case 'KeyN':
          minimap.toggle();
          break;
        case 'KeyJ':
          sound.toggle();
          break;
        case 'KeyY':
          if (event.shiftKey) changeTower();
          else callTower();
          break;
        case 'KeyT':
          traffic.toggle();
          break;
        case 'KeyX':
          askTaxi();
          break;
        case 'KeyK':
          showAtc(!atcSheet.classList.contains('is-open'));
          break;
        case 'KeyI':
          appOn = !appOn;
          if (!appOn) papi.update(null, aircraft, 0);
          panel.notice(appOn ? 'Glide path on — PAPI and GP' : 'Glide path off');
          break;
        default:
          break;
      }
    },
  });

  // ---- the approach -------------------------------------------------------
  //
  // Which runway you are arriving at, and where you are relative to its glide
  // path. There is no ILS in this: see approach.js for why there cannot be
  // one, and why three degrees to a surveyed threshold is nevertheless the
  // real thing rather than a line drawn to help.
  let appField = null;
  let appEnds = [];
  let appClock = 9;
  let appOn = params.get('gp') !== '0';
  // The last answer, kept only so that a check in scripts/ can ask the
  // running simulator what it thinks it is approaching.
  let appState = null;
  // The end you were lined up on last frame, so that only becoming lined up
  // moves the runway in use, not being lined up when you ask ATC for another.
  let linedBefore = null;

  /**
   * The field the approach belongs to: where you are going if that is close
   * enough to be approaching, and otherwise whatever you are flying over.
   * The second case is the circuit — take off, turn downwind, and the field
   * behind you is the one you are coming back to without having planned it.
   */
  function approachField(target) {
    const name = target?.last?.name;
    const ident = name ? String(name).trim().split(/\s+/)[0].toUpperCase() : null;
    if (ident && target?.last) {
      const away = distanceBetween(aircraft, target.last);
      if (away < RANGE_M) {
        const found = searchAirports(ident, 1)[0];
        if (found && found.ident.toUpperCase() === ident) return found;
      }
    }
    // The nearest field with a runway to approach, not the nearest field: a
    // 220 m strip between you and the airport you just left has no glide path
    // to offer and used to take the panel's title anyway. See landableField.
    return landableField(nearestAirports(aircraft.lat, aircraft.lon, 12, 15));
  }

  /**
   * The runway in use at the field the plan ends at, known from the moment
   * the plan exists rather than from 46 km out. Joris asked for it: with a
   * plan you know where you are going, so the controller there can tell you
   * which way they are landing long before the lamps are in reach. Asked of
   * the destination's own weather, not the wind where the aeroplane is.
   */

  /**
   * Ask for the concrete of the field ahead before you get there, so that it
   * is on the shelf when pavement.update wants it. The destination when
   * there is a plan, else the nearest field within forty kilometres that
   * lies ahead of the nose. Once every five seconds, airborne, and never
   * while another question is out: see createPavingSource.warm.
   */
  let warmedAt = 0;
  function warmPaving(here) {
    const now = performance.now();
    if (now - warmedAt < 5000 || aircraft.onGround || !airportsReady()) return;
    warmedAt = now;
    if (params.get('paving') === 'baked' || !pavement.enabled) return;
    const heading = (((aircraft.heading ?? 0) / DEG) % 360 + 360) % 360;
    const ahead = (field) => {
      const east = (field.lon - aircraft.lon) * Math.cos((aircraft.lat * Math.PI) / 180);
      const bearing = ((Math.atan2(east, field.lat - aircraft.lat) * 180) / Math.PI + 360) % 360;
      const off = Math.abs(((bearing - heading + 540) % 360) - 180);
      return off < 40;
    };
    // `drawnRunways`, the paved ones only: a grass field's markers come
    // from the index and are no reason to warm it, so it does not stand in
    // front of the paved field behind it, nor cost an Overpass question.
    const fit = (field) => field && field !== here && !loaded[field.ident.toLowerCase()]
      && drawnRunways(field).length > 0;
    // The field ahead only once you are coming down to fields: at cruise a
    // new one comes into the cone every few minutes, and warming each would
    // spend the page's budget on fields overflown before the one landed at.
    const low = (aircraft.agl ?? 0) < 3000;
    const next = (fit(dest.field) ? dest.field : null)
      ?? (low ? nearestAirports(aircraft.lat, aircraft.lon, 12, 40).find((field) => fit(field) && ahead(field)) : null);
    if (next) pavingSource.warm(next);
  }

  function destIdent(target) {
    const name = target?.last?.name;
    return name ? String(name).trim().split(/\s+/)[0].toUpperCase() : null;
  }

  /** How far to go and when to go down, for the controller, the plan and the hands. */
  let toldDown = null;
  function wayDown(target) {
    if (aircraft.onGround || !target || !dest.end) { if (aircraft.onGround) toldDown = null; return null; }
    // By hand nobody ticks the waypoints off, so then it is the way straight there.
    const toGo = autoMode === 'nav' ? target.remaining : distanceBetween(aircraft, dest.end) * 1.05;
    const top = topOfDescent(type, {
      end: dest.end, datum, alt: aircraft.alt, toGo, groundSpeed: Math.max(60, aircraft.groundSpeed ?? aircraft.speed ?? 120),
    });
    const planAlt = plan.points.at(-1)?.alt ?? null;
    if (autoMode !== 'nav' && toldDown !== dest.ident && top.todIn < 0 && toGo > 25000 && (aircraft.alt - datum) / FT > top.joinFt + 3000) {
      toldDown = dest.ident;
      panel.notice(`Time to go down for ${dest.ident}: about ${Math.round(top.fpm / 100) * 100} ft a minute`);
    }
    return { ...top, toGo, end: dest.end, planFt: planAlt === null ? null : (planAlt - datum) / FT };
  }

  function updateDest(target) {
    const ident = airportsReady() ? destIdent(target) : null;
    if (ident !== dest.ident) {
      const found = ident ? searchAirports(ident, 1)[0] : null;
      Object.assign(dest, {
        ident,
        field: found && found.ident.toUpperCase() === ident ? found : null,
        report: null, asked: 0, end: null, head: 0, told: null,
      });
    }
    if (!dest.field) return;
    const now = Date.now();
    if (windOn && now - dest.asked > 10 * 60000) {
      dest.asked = now;
      const ident = dest.ident;
      observationNear(dest.field.lat, dest.field.lon).then((report) => {
        if (dest.ident !== ident) return;
        if (report) dest.report = report;
        // No answer: again in a minute, and not in ten.
        else dest.asked = Date.now() - 9 * 60000;
      });
    }
    const chosen = atcChoice?.ident === dest.field.ident ? atcChoice : null;
    // One runway in use, for the plan and for the tower: the tower's as soon as
    // it has one, and the same report until then. Not changed any more close in.
    const least = (type.minRunwayFt ?? 0) * FT;
    const theirs = tower.enabled && tower.field?.ident === dest.field.ident ? tower.sim?.landing : null;
    const away = distanceBetween(aircraft, dest.field);
    const report = windOn ? dest.report ?? (away < 80000 ? weather.report : null) : null;
    const best = theirs && theirs.lengthM >= least ? { end: theirs, ...components(report, theirs.course) } : windRunways(dest.field, report, least)[0];
    const keep = !chosen && dest.end && !aircraft.onGround && away < 12000;
    if (!keep) dest.end = chosen?.end ?? best?.end ?? null;
    dest.head = chosen ? Infinity : best?.head ?? 0;
    // Said once you are on your way, and again if the wind turns it round.
    if (dest.end && dest.head >= 1 && !aircraft.onGround && dest.told !== dest.end.runway) {
      dest.told = dest.end.runway;
      const wind = dest.report ? ` · ${windText(byCompass(dest.report, dest.field.lat, dest.field.lon))}` : '';
      panel.notice(`${dest.field.ident}: runway ${dest.end.runway} in use${wind}`);
    }
  }

  function updateApproach(dt, target, altFt) {
    if (!appOn || !airportsReady()) return null;
    // On the wheels there is no approach to fly. Without this the glass picks
    // the nearest threshold ahead of you while you are lined up waiting to go
    // — at Siegerland a glider strip three hundred metres down the field —
    // and shows a deviation from a path nobody is on.
    if (aircraft.onGround) {
      appState = null;
      return null;
    }
    // Seventeen thousand fields are scanned to find the nearest one, which is
    // not a thing to do sixty times a second for an answer that changes every
    // few kilometres.
    appClock += dt;
    if (appClock > 1.5) {
      appClock = 0;
      const field = approachField(target);
      if (field?.ident !== appField?.ident) {
        appField = field ?? null;
        appEnds = appField ? approachEnds(appField) : [];
      }
    }
    if (!appEnds.length) return null;
    // A runway you asked ATC for is the runway, even when the geometry would
    // have picked the other end: that is what asking for one means. It only
    // applies at the field it was asked at, so it does not follow you.
    const asked =
      atcChoice && appField && atcChoice.ident === appField.ident
        ? appEnds.find((candidate) => candidate.runway === atcChoice.runway)
        : null;
    // Then the runway in use at the destination, when the wind says which:
    // that is the end the lamps and the glide path should be on from the
    // first moment they appear, not whichever end the aeroplane happens to
    // be pointing at. In a calm there is no runway in use and geometry
    // decides, as before.
    const active =
      !asked && dest.end && appField?.ident === dest.field?.ident && dest.head >= 1
        ? appEnds.find((candidate) => candidate.runway === dest.end.runway)
        : null;
    // Unless you are plainly landing on another one. Lined up on the far end
    // of the runway that was handed out — after a circuit, or straight in
    // against a light wind — the lamps and the PAPI stayed on the end behind
    // you. Then the end you are on final for becomes the one in use, the way
    // a pilot would ask for it, and stays so through the flare and the
    // roll-out, when nothing is lined up any more. A runway asked of ATC
    // gives way only on turning final: ask for 23 while already on final for
    // 05 and 23 is what you get, or the button would seem to do nothing. The
    // wind's runway gives way at once, since the weather can arrive after
    // you have turned final.
    let end = asked ?? active;
    const lined = linedUp(appEnds, aircraft, altFt);
    const turnedFinal = lined && lined !== linedBefore;
    linedBefore = lined;
    if (end && lined && (turnedFinal || !asked) && lined !== end && !linedUp([end], aircraft, altFt)) {
      useRunway(appField, lined, { say: false });
      if (dest.field?.ident === appField.ident) dest.told = lined.runway;
      panel.notice(`Lined up for runway ${lined.runway} — that is now the runway in use at ${appField.ident}`);
      end = lined;
    }
    end = end ?? pickEnd(appEnds, aircraft);
    if (!end) return null;
    appState = { end, ...deviation(end, aircraft, altFt) };
    return appState;
  }

  /**
   * The three numbers, in the units the flight model wants them in. An unarmed
   * axis is handed over as null and `free` says what null means here: that
   * axis is yours. It used to mean "whatever the aeroplane is doing", which
   * sounds like the same thing and is not — arming the speed alone also
   * levelled the wings and pinned the height, so the one row you armed took
   * the other two away from you.
   */
  const apTarget = () => ({
    heading: apArm.hdg ? (((((apSel.hdg + compass.variation) % 360) + 360) % 360) * DEG) : null,
    alt: apArm.alt ? apSel.alt * FT + datum : null,
    speed: apArm.spd ? apSel.spd : null,
    free: true,
  });

  /** Fills the panel with what you are doing now. */
  function seedAp(force = false) {
    if (apSeeded && !force) return;
    apSeeded = true;
    const now = apSeed(aircraft, type, datum, compass.variation);
    apSel.hdg = now.hdg;
    apSel.alt = clampAlt(now.altFt);
    apSel.spd = clampSpd(now.spd);
  }

  /** Writes the state onto the panel; `open` also shows or hides it. */
  function showAp(open = null) {
    const node = document.querySelector('[data-el="apPanel"]');
    if (!node) return;
    if (open !== null) node.hidden = !open;
    const set = (name, value) => {
      const el = document.querySelector(`[data-el="${name}"]`);
      if (el && document.activeElement !== el) el.value = String(value);
    };
    set('apHdg', apSel.hdg);
    set('apAlt', apSel.alt);
    set('apSpd', apSel.spd);
    for (const [name, on] of [
      ['apArmHdg', apArm.hdg && autoMode === 'hold'],
      ['apArmAlt', apArm.alt && autoMode === 'hold'],
      ['apArmSpd', apArm.spd && autoMode === 'hold'],
      ['apNav', autoMode === 'nav'],
    ]) {
      document.querySelector(`[data-el="${name}"]`)?.classList.toggle('is-on', on);
    }
    for (const button of document.querySelectorAll('[data-action="ap"]')) {
      button.classList.toggle('is-on', autoMode !== 'off');
    }
  }

  /** Arms or disarms one of the three rows, switching the autopilot on with it. */
  function armAp(field) {
    seedAp();
    apArm[field] = !(apArm[field] && autoMode === 'hold');
    autoMode = 'hold';
    if (!apArm.hdg && !apArm.alt && !apArm.spd) autoMode = 'off';
    showAp(true);
    panel.notice(
      autoMode === 'off'
        ? 'Autopilot off — you are flying'
        : `Autopilot: ${[
            apArm.hdg ? `heading ${apSel.hdg}°` : null,
            apArm.alt ? `${apSel.alt} ft` : null,
            apArm.spd ? `${apSel.spd} kt` : null,
          ].filter(Boolean).join(' · ')}`,
    );
  }

  // Off, then hold what you have, then your own plan if you made one, then
  // the scripted valley run, then off again.
  function cycleAutopilot() {
    if (autoMode === 'off') {
      autoMode = 'hold';
      seedAp(true);
      apArm.hdg = true;
      apArm.alt = true;
      apArm.spd = true;
      showAp(true);
      panel.notice(`Autopilot: ${apSel.hdg}° · ${apSel.alt} ft · ${apSel.spd} kt`);
    } else if (autoMode === 'hold' && plan.points.length) {
      armPlan();
    } else if (autoMode !== 'route') {
      autoMode = 'route';
      panel.notice('Autopilot: scripted route to Courchevel');
    } else {
      autoMode = 'off';
      panel.notice('Autopilot off — you are flying');
    }
  }

  function armPlan() {
    if (!plan.points.length) {
      panel.notice('No waypoints yet — open Plan');
      return;
    }
    const first = plan.arm(aircraft);
    autoMode = 'nav';
    showAp();
    panel.notice(`Flight plan armed — ${first.name}`);
  }

  // ?to=EDDF, or ?to=EDDF,EDDL for the way round — a link that hands somebody
  // a flight rather than a place to stand. The index is fetched on demand, so
  // this waits for it rather than holding up the first frame.
  const destinations = (params.get('to') ?? '').trim();
  if (destinations) {
    loadAirports().then(() => {
      for (const ident of destinations.split(',').map((part) => part.trim()).filter(Boolean)) {
        const field = searchAirports(ident, 1)[0];
        if (field) {
          addToPlan(
            {
              name: `${field.ident} ${field.name}`.trim(),
              lat: field.lat,
              lon: field.lon,
              elevationFt: field.elevationFt,
            },
            null,
          );
        }
      }
      renderPlan();
      minimap.refreshFields();
      if (plan.points.length) {
        const last = plan.points[plan.points.length - 1];
        panel.notice(`To ${last.name} — ${Math.round(distanceBetween(aircraft, last) / 1000)} km · P to fly it`);
      }
    });
  }

  setView(view);
  controls.setThrottle(start.throttle ?? 0);
  sim.setBrakes(brakes);
  panel.setBrakeRelease(() => setBrakes(false));

  // The world round the aeroplane, in two halves because the loop does the
  // first only while the clock runs. The film draws both.
  const dressTowns = (delta) => {
    if (!params.has('bare') && !googleWorld) {
      scenery.update(aircraft.lat, aircraft.lon, sky.state?.night ?? 0);
      buildings.update(aircraft.lat, aircraft.lon, sky.state?.night ?? 0, aircraft.agl ?? 0);
      monuments.update(aircraft.lat, aircraft.lon, sky.state?.night ?? 0, sky.state?.ceilingFt ? 0.8 : 0);
      skyline.update(aircraft.lat, aircraft.lon, sky.state?.night ?? 0, aircraft.agl ?? 0);
      trees.update(aircraft.lat, aircraft.lon, aircraft.agl ?? 0, sky.state?.night ?? 0);
      pylons.update(aircraft, {
        night: sky.state?.night ?? 0,
        wind: reportAt(aircraft),
        sky: sky.air?.enabled ? sky.air.light.sky : null,
        visibility: sky.enabled ? sky.state?.visibility ?? 60000 : 60000,
        seconds: flightClock,
      });
      tanks.update(aircraft, { night: sky.state?.night ?? 0, light: sky.gloom ?? 1 });
      cars.update(aircraft.lat, aircraft.lon, delta, {
        night: sky.state?.night ?? 0, agl: aircraft.agl ?? 0, hour: trafficClock / 3600 + aircraft.lon / 15,
      });
      parked.update(aircraft.lat, aircraft.lon, {
        night: sky.state?.night ?? 0, light: sky.gloom ?? 1, agl: aircraft.agl ?? 0, hour: trafficClock / 3600 + aircraft.lon / 15,
      });
      ships.update(aircraft.lat, aircraft.lon, delta, {
        night: sky.state?.night ?? 0, visibility: sky.enabled ? sky.state?.visibility ?? 60000 : 60000,
      });
      streets.update(aircraft.lat, aircraft.lon, sky.state?.night ?? 0, aircraft.agl ?? 0,
        sky.enabled ? sky.state?.visibility ?? 60000 : 60000);
      // Beyond the streets, the towns: 0.9 so the two overlap by a street
      // or two rather than leave a dark ring between them.
      citylights.update(aircraft.lat, aircraft.lon, sky.state?.night ?? 0, aircraft.agl ?? 0,
        sky.enabled ? sky.state?.visibility ?? 60000 : 60000, streets.cover(aircraft.agl ?? 0) * 0.9);
    }
  };
  const dressField = () => {
    // The city glow is a question of height above the ground and nothing
    // else: at circuit height the street lamps have it, and by three
    // thousand feet they are too small to see and this is all there is.
    // Under the lamps of citylights.js it is turned down to less than half:
    // the lamps are the city now, and the photograph only fills between them.
    nightglow.update((sky.state?.night ?? 0) * (citylights.lit ? GLOW_UNDER_LAMPS : 1),
      Math.max(0, aircraft.agl ?? 0));
    // The field you are at, which is not the runway you are flying to: taxi
    // lighting is worth seeing from the circuit as well as from the approach.
    const atField = airportsReady()
      ? nearestAirports(aircraft.lat, aircraft.lon, 1, 12)[0] ?? null : null;
    // A surveyed field has its own slabs; paving laid over them shows through
    // in patches wherever the two disagree by a centimetre.
    const atPaved = atField && !loaded[atField.ident.toLowerCase()] ? atField : null;
    pavement.update(atPaved?.ident ?? null, atPaved);
    warmPaving(atPaved);
    landmarks.update(atField?.ident ?? null);
    windsocks.update(aircraft, {
      report: reportAt, seconds: flightClock, night: sky.state?.night ?? 0, light: sky.gloom,
    });
    controlTowers.update(aircraft, { night: sky.state?.night ?? 0, light: sky.gloom });
    // The concrete's grain is measured from the camera, so it has to be told
    // where the camera is before the frame is drawn, every frame.
    pavement.aim();
    // And the light on it, which is the light the photograph around it gets:
    // drawn concrete in its own colour is white at midnight otherwise.
    pavement.light(sky.gloom);
    for (const field of Object.values(built)) field.light(sky.gloom);
    nightscape.update(
      atField?.ident ?? null,
      aircraft.lat,
      aircraft.lon,
      sky.state?.night ?? 0,
      // sky.update() returns at once while the sky is switched off, so its
      // state keeps whatever weather was last drawn. The scene is clear air
      // by then, and the lamps have to be told the same thing, or `?sky=0`
      // in fog leaves the field murked away under a perfectly clear sky.
      sky.enabled ? sky.state?.visibility ?? 60000 : 60000,
      atField,
    );
    // The snow under the aeroplane, before the sky writes this frame's
    // light to the photographs it lies on.
    const white = snow.update(aircraft.lat, aircraft.lon);
    whiteGround = white.cover;
    sky.snow(white);
    // The sky has its own switch. Turning the *wind* off is about what the
    // aeroplane feels, not about what the weather is doing: the cloud and
    // the visibility stay where the observation put them.
    const reported = reportSeen();
    sky.update(
      !reported ? reported : {
        ...reported,
        ...(visForced === null ? {} : { visM: visForced }),
        ...(tempForced === null ? {} : { tempC: tempForced }),
        ...(dewForced === null ? {} : { dewC: dewForced }),
      },
      aircraft,
      cloudHeight,
      datum,
    );
    // And the eye, which only now knows what it is looking at. After sky
    // and before the glass: the exposure follows the weather, and the water
    // on the windscreen is in front of the eye, not behind it.
    optics.update(sky.state ?? null);
  };

  // The flight kept, and shown again when it is over: film.js. While it runs
  // the aeroplane is where it was, and what it really is waits in `held`.
  let held = null;
  let stoodFor = 0;
  let filmDue = false;
  const POSED = ['lat', 'lon', 'alt', 'agl', 'heading', 'pitch', 'bank', 'speed', 'groundSpeed', 'onGround', 'throttle', 'kias', 'gear'];
  const film = createFilm(viewer, {
    // The chase camera is set back by the size of the aeroplane; so are these.
    span: type.chase.back * 0.274,
    where: (lat, lon) => (airportsReady() ? nearestAirports(lat, lon, 1, 12)[0]?.name ?? '' : ''),
    onStart: () => {
      held = { paused, view, pose: Object.fromEntries(POSED.map((k) => [k, aircraft[k]])) };
      paused = true;
      model.setVisible(true);
      scene.screenSpaceCameraController.enableInputs = false;
    },
    onEnd: () => {
      Object.assign(aircraft, held.pose);
      paused = held.paused;
      setView(held.view);
      held = null;
    },
  });
  // The lamps on the aeroplanes: the others', and from outside your own,
  // which the film of a flight shows too.
  let othersLit = [];
  function lightUp(position) {
    const mine = ownCraft(type.shape, aircraft, {
      outside: view !== 'cockpit' || film.playing,
      at: position,
      onRunway: tower.onRunway,
      landing: landingLamp(aircraft) > 0,
    });
    craftLights.update(mine ? othersLit.concat(mine) : othersLit, sky.state ?? null);
  }
  function filmFrame(dt, wall) {
    const pose = film.step(dt, wall);
    if (!pose) return;
    Object.assign(aircraft, pose, { groundSpeed: pose.speed, kias: pose.speed / KT });
    updateClipping(aircraft.lat, aircraft.lon);
    dressTowns(film.dark ? 0 : dt);
    detailFor(aircraft);
    if (aircraft.agl < 1500 && !googleWorld) wantStrip(aircraft.lat, aircraft.lon);
    model.setGear(aircraft.gear !== false);
    const place = drawnPlace(wall);
    model.update(place, aircraft.heading, aircraft.pitch, aircraft.bank,
      { ...pose, groundSpeed: pose.speed, legGround: stance.legs });
    lightUp(place);
    film.look(pose);
    dressField();
    sound.update(aircraft, {});
  }

  // ---- the loop -----------------------------------------------------------
  let hiddenLoad = null;
  // How often the flight model has stepped, and where the aeroplane last was:
  // a position that is no longer a number is no place to come back to.
  let steps = 0;
  let lastAt = null;
  flightNow = () => {
    const a = aircraft;
    if ([a.lat, a.lon, a.alt, a.heading].every(Number.isFinite)) {
      lastAt = {
        lat: a.lat, lon: a.lon, mslM: a.alt - datum, aglM: a.agl,
        headingDeg: a.heading / DEG, kias: a.kias, onGround: Boolean(a.onGround),
      };
    }
    return lastAt;
  };
  onStopped = () => {
    film.stop(); // while it plays, the page shows nothing else
    paused = true;
  };
  // `unseen`: drawn in a hidden tab, only to fetch the world (background.js).
  // The clock stands still, nothing makes a sound, and the next picture is not
  // this one's to ask for.
  function frame(now, unseen = false) {
    // Two clocks. The simulation step is clamped, so one slow frame cannot
    // launch the aeroplane across a valley; the controls run on the real
    // elapsed time, so the throttle lever takes two seconds to travel whether
    // the machine is managing sixty frames a second or six.
    const wall = unseen ? 0 : Math.max(0, Math.min(0.5, (now - last) / 1000));
    const real = Math.min(0.1, wall);
    last = now;
    if (film.playing && !unseen) {
      filmFrame(real, wall);
      return;
    }
    // The rate you asked for, and the rate you get: near the ground it is held
    // back, and the glass shows whichever is in force rather than whichever
    // was requested.
    const low = aircraft.onGround || (aircraft.agl ?? 1e9) < LOW_ALTITUDE;
    const rate = low ? Math.min(LOW_RATE_CAP, RATES[rateIndex]) : RATES[rateIndex];
    const delta = paused ? 0 : real * rate;

    // May the lever go below idle this frame?
    //
    // On the wheels, above walking pace, in an aeroplane with reversers. The
    // question is asked every frame rather than answered by a switch, so that
    // leaving the ground or slowing to a taxi brings the lever back to idle
    // by itself — which is the stowing, and is why there is no key to forget
    // to press. Below about twenty-five knots a reverser is doing nothing but
    // throwing whatever is on the runway into its own engine, which is the
    // real reason real ones are stowed there too.
    controls.setReverseFloor(
      (type.reverserEngines?.length ?? 0) > 0 &&
        aircraft.onGround &&
        (aircraft.groundSpeed ?? aircraft.speed ?? 0) > REVERSE_STOW_KT * KT
        ? -1
        : 0,
    );
    const axes = controls.sample(wall);
    // The pedals: Q and E, the strip's buttons, and — on the ground, for a
    // thumb, which has neither — the stick's own sideways travel as a tiller.
    // Not for a tilted phone: one held in two hands is never quite level, and
    // on a take-off roll that would be a pedal nobody meant. The thumb works
    // with tilt on as well, and takes over from it while it is down.
    const tiller =
      aircraft.onGround && controls.stick
        ? groundSteer(axes.roll, axes.pitch, (aircraft.groundSpeed ?? 0) / KT)
        : 0;
    const pedals = clamp(axes.yaw + buttonYaw + tiller, -1, 1);
    const swung = compass.moved(aircraft.lat, aircraft.lon);
    if (swung) {
      // Over the line where headings go over to true north: the autopilot
      // keeps the way it was flying and the number in the box follows.
      apSel.hdg = (Math.round(apSel.hdg + swung) + 720) % 360;
      showAp();
    }
    if (delta > 0) {
      // Taking the controls switches the autopilot out, the way it would —
      // but only the controls it was holding. With the speed armed on its own
      // the stick is yours already, and pulling on it should not switch off
      // the one row you did arm.
      const nudge = controls.tiltLive && !controls.stick ? 0.45 : 0.2;
      const takenBack =
        autoMode !== 'hold'
          ? Math.abs(axes.pitch) > nudge || Math.abs(axes.roll) > nudge
          : (apArm.alt && Math.abs(axes.pitch) > nudge) || (apArm.hdg && Math.abs(axes.roll) > nudge);
      if (autoMode !== 'off' && takenBack) {
        autoMode = 'off';
        apArm.hdg = false;
        apArm.alt = false;
        apArm.spd = false;
        showAp();
        panel.notice('Autopilot off — you are flying');
      }

      let input;
      if (autoMode !== 'nav') {
        // Switched off on the way down: the next time starts from where the
        // aeroplane is then, not from the height this one had got to.
        stowAutoBrake();
        descent.reset();
      }
      if (autoMode === 'route') {
        input = sim.routeAutopilot(navState, delta);
        if (input.config) {
          if (input.config.gear !== aircraft.gear && (input.config.gear || !aircraft.onGround)) {
            sim.setGear(input.config.gear);
          }
          if (input.config.flaps !== aircraft.flaps) sim.setFlaps(input.config.flaps);
        }
      } else if (autoMode === 'nav') {
        // A plan that ends at a runway is flown down to it:
        // descent.js. Anything else is flown at the plan's own heights.
        // From the first leg on, and not from the last: by way of a beacon fifty
        // kilometres out the top of descent is long behind by then (Zwartberg to
        // Melun, 2026-12-29).
        const landing = arrivalOn && dest.end ? dest.end : null;
        // An autoland that has begun is final until it is over: on the
        // wheels the way in is done with, and the roll-out is not.
        const final = Boolean(landing) && (plan.final || descent.landing);
        const leg = final ? null : plan.guide(aircraft);
        const down = landing && (final || leg)
          ? descent.step({
              aircraft, end: landing, datum, final, dt: delta,
              toGo: leg?.remaining ?? 0,
              planAlt: leg?.alt ?? aircraft.alt,
              fix: arrival.ahead[0] ?? null,
              ground: groundAhead(),
            })
          : null;
        if (!down) descent.reset();
        // Its own speedbrake only: one the pilot pulled stays the pilot's.
        if (down?.brake && !down.done && !autoBrake && !sim.speedbrake && type.speedbrake !== false) {
          sim.setSpeedbrake(true);
          autoBrake = true;
        } else if (autoBrake && !(down?.brake && !down.done)) stowAutoBrake();
        if (down?.done === 'landed') {
          // The autoland is over: at a taxiing pace on the centreline, the
          // brakes on. From here it is an aeroplane on the ground.
          navLeg = null;
          // Not the plan's: on the wheels that may have gone to another end.
          const landedOn = descent.runway ?? landing.runway;
          descent.reset();
          autoMode = 'off';
          apArm.hdg = false;
          apArm.alt = false;
          apArm.spd = false;
          showAp();
          panel.notice(`Autoland complete on runway ${landedOn} — autopilot off, brakes on (B lets them go)`);
          input = { law: axes.law, handDt: wall, pitch: axes.pitch, roll: axes.roll, yaw: pedals, trim: axes.trim, throttle: 0 };
        } else if (down?.done) {
          // Two hundred feet: the landing is flown by hand. Or it is not
          // going to be one from here, and then it is held level rather
          // than let go of.
          navLeg = null;
          descent.reset();
          const made = down.done === 'minimums';
          autoMode = made ? 'off' : 'hold';
          if (!made) seedAp(true);
          apArm.hdg = !made;
          apArm.alt = !made;
          apArm.spd = !made;
          showAp();
          panel.notice(made
            ? `Minimums — autopilot off. Runway ${landing.runway} is yours: close the throttle and flare`
            : `Not on the approach to runway ${landing.runway} — autopilot holding ${apSel.alt} ft, go around`);
          input = made
            ? { law: axes.law, handDt: wall, pitch: axes.pitch, roll: axes.roll, yaw: pedals, trim: axes.trim, throttle: axes.throttle }
            : sim.holdAutopilot(apTarget(), delta);
        } else if (down) {
          input = sim.holdAutopilot({
            heading: down.heading ?? leg.heading, alt: down.alt, vs: down.vs, sink: down.sink, speed: down.speed,
            idle: down.idle, flare: down.flare,
          }, delta);
          // An autoland on the wheels: the pedals keep the centreline and
          // the brakes stop it. A foot on a pedal is the pilot's all the same.
          if (down.yaw != null) input.yaw = Math.abs(pedals) > 0.05 ? pedals : down.yaw;
          if (down.stop && !brakes) {
            brakes = true;
            sim.setBrakes(true);
          }
          // The speed it is flying, which under the floor for this flap is the floor.
          navLeg = { alt: down.alt, speed: input.minKias ?? down.speed, mode: AUTOLAND[down.phase] ?? null };
        } else if (leg) {
          navLeg = leg;
          input = sim.holdAutopilot({ heading: leg.heading, alt: leg.alt }, delta);
        } else {
          // The plan ran out. Hold what you have rather than letting go of an
          // aeroplane somebody thought was being flown.
          navLeg = null;
          autoMode = 'hold';
          seedAp(true);
          apArm.hdg = true;
          apArm.alt = true;
          apArm.spd = true;
          showAp();
          input = sim.holdAutopilot(apTarget(), delta);
        }
      } else if (autoMode === 'hold') {
        // A half-armed autopilot flies half the aeroplane, and the hands fly
        // the rest — so the stick, the trim and the lever go in alongside it
        // and the flight model takes whichever of each pair is not null.
        const auto = sim.holdAutopilot(apTarget(), delta);
        apMinKias = auto.minKias ?? null;
        input = {
          law: axes.law,
          handDt: wall,
          pitch: axes.pitch,
          roll: axes.roll,
          yaw: pedals,
          trim: axes.trim,
          attitude: auto.attitude,
          throttle: auto.throttle ?? axes.throttle,
          handThrottle: auto.throttle == null,
        };
      } else if (controls.tiltLive && !controls.stick) {
        // Twenty degrees of phone is twenty degrees of aeroplane. The model
        // takes an attitude directly — the same door the autopilot uses.
        input = {
          attitude: {
            pitch: clamp(axes.pitch * 18, -14, 18) * DEG,
            bank: clamp(axes.roll * 40, -45, 45) * DEG,
          },
          yaw: pedals,
          throttle: axes.throttle,
        };
      } else {
        input = {
          law: axes.law,
          handDt: wall,
          pitch: axes.pitch,
          roll: axes.roll,
          yaw: pedals,
          trim: axes.trim,
          throttle: axes.throttle,
        };
      }
      if (autoMode !== 'off') controls.setThrottle(input.throttle);
      // With tilt, "touching the controls" has to mean a real deflection or
      // the autopilot would drop out from hand tremor alone.

      // Not on the wheels: the highest of four samples is one height for a
      // whole cell of tens of metres and then a step to the next, and rolling
      // over that off the drawn pavement is a staircase.
      lowFlying = (aircraft.agl ?? 1e9) < 150 && !aircraft.onGround;
      updateClipping(aircraft.lat, aircraft.lon);
      if (performance.now() - surveyLookedAt > 2000) {
        surveyLookedAt = performance.now();
        surveyNear(aircraft.lat, aircraft.lon).catch((error) => console.warn('veld', error));
      }
      // Cesium's automatic clock would keep running on pause. Give the
      // sun the same simulated seconds as the aircraft and traffic.
      viewer.clock.currentTime = JulianDate.addSeconds(viewer.clock.currentTime, delta, new JulianDate());
      dressTowns(delta);
      detailFor(aircraft);
      lookahead.update(aircraft);
      // Below five thousand feet there is a field worth having a runway at.
      // Not in Google mode: this lays a runway and its markings on our DEM
      // for whichever field is below, and the photogrammetry has that field
      // already.
      if ((aircraft.agl ?? 1e9) < 1500 && !googleWorld) wantStrip(aircraft.lat, aircraft.lon);
      terrainService.update({
        lat: aircraft.lat,
        lon: aircraft.lon,
        agl: aircraft.agl ?? 1000,
        // At four times speed the ground goes by four times as fast, so the
        // patch has to be four times as far ahead. Feeding the raw airspeed
        // here is how you fly off the edge of your own terrain.
        speed: (aircraft.speed ?? 0) * rate,
        heading: aircraft.heading ?? 0,
      });
      flightClock += delta;
      updateWeather(delta, flightClock);
      feedDice();
      sim.step(input, delta, groundHeight(aircraft.lat, aircraft.lon));
      steps += 1;
      flightNow();
      // The point-mass model keeps no height above ground and has its own
      // idea of a hard landing; this is about the real one.
      const hit = useJsbsim && !crashed ? impact.step(aircraft, delta) : null;
      if (hit) {
        crashed = hit;
        paused = true;
        crashCard.show(
          describeCrash(hit, deviceOf({ touch: smallScreen, source: axes.source }), vrefFor(type, hit.flaps)),
          lastPlace?.name,
        );
      }
      // And a landing that was one gets told how it was: how hard, how fast
      // and where on which runway, once the aeroplane has stayed down.
      const touch = useJsbsim && !crashed ? landing.step(aircraft, delta, windNow) : null;
      if (touch) {
        const ends = airportsReady()
          ? nearestAirports(touch.lat, touch.lon, 4, 12).flatMap((field) => approachEnds(field, 0))
          : [];
        const vref = vrefFor(type, touch.flaps);
        lastLanding = { ...touch, spot: whereOnRunway(ends, touch), vref };
        // The two cards stand in one place; the field's name has had its turn.
        whereCard.hide();
        landingCard.show(describeLanding(touch, lastLanding.spot, vref));
      }
      // Say it out loud. The buckets take a second and a quarter to travel and
      // the deceleration arrives with them, so without a word on the glass the
      // first second of reverse feels like nothing happening.
      const out = (aircraft.reverse ?? 0) > 0.5;
      if (out !== reversing) {
        reversing = out;
        const fitted = type.reverserEngines?.length ?? 0;
        panel.notice(
          out
            ? `Reverse thrust${fitted < type.engines ? ` — ${fitted} of ${type.engines} engines` : ''}`
            : 'Reversers stowed',
        );
      }
      // A delta climbs on speed, not on attitude. Hold the nose up on a
      // Concorde and it sits at 190 knots and FL320 with the engines at full
      // power and no more height in it — correctly, and with nothing on the
      // glass to say why. One line, once, on the way up.
      if (type.climbNote && !climbNoted && !aircraft.onGround && (aircraft.alt - datum) / FT > 10000) {
        climbNoted = true;
        panel.notice(type.climbNote);
      }
    }

    // The camera that rides behind the aeroplane.
  //
  // It used to sit seventy metres due north-of-track and look five degrees
  // down, which is right only in level flight: climb away and the aeroplane
  // rises out of the top of the frame, bank and it swings out of the side.
  // The fix is to stop thinking in latitude and longitude. The offset is
  // taken in the aeroplane's own frame — so far back, so far up, from the
  // tail — and the camera aims at a point ahead of the nose rather than at
  // the aeroplane, which is what lets you see where you are going.
  //
  // It follows an attitude of its own: most of the pitch and a third of the
  // bank. A camera welded to the airframe makes the world roll instead of the
  // aeroplane, and that is how you lose your bearings and your lunch.
  const CHASE = type.chase;
  let chaseEye = null;
  const scratch = new Cartesian3();
  const chaseFrame = new Matrix4();
  const topFrame = new Matrix4();
  const seatFrame = new Matrix4();

  function chaseCamera(position, a, dt) {
    const frame = bodyFrame(position, a.heading, a.pitch * 0.65, a.bank * 0.3, chaseFrame);
    // x is right, y is forward and z is up in this frame — which is why the
    // aeroplane mesh had to be rotated into it as well.
    const wanted = Matrix4.multiplyByPoint(frame, new Cartesian3(0, -CHASE.back, CHASE.up), new Cartesian3());
    const aim = Matrix4.multiplyByPoint(frame, new Cartesian3(0, CHASE.ahead, 0), new Cartesian3());
    // A camera that snaps to its ideal point transmits every twitch of the
    // gear and every gust. This one catches up over about a third of a second,
    // which reads as a camera being flown rather than bolted on.
    const lag = 1 - Math.exp(-CHASE.follow * dt);
    chaseEye = chaseEye
      ? Cartesian3.lerp(chaseEye, wanted, lag, new Cartesian3())
      : Cartesian3.clone(wanted);
    // Teleports, and the first frame after one, must not be flown to.
    if (Cartesian3.distance(chaseEye, wanted) > 4000) chaseEye = Cartesian3.clone(wanted);
    const direction = Cartesian3.normalize(
      Cartesian3.subtract(aim, chaseEye, new Cartesian3()),
      new Cartesian3(),
    );
    const up = Cartesian3.normalize(
      Matrix4.multiplyByPointAsVector(frame, Cartesian3.UNIT_Z, scratch),
      new Cartesian3(),
    );
    viewer.camera.setView({ destination: chaseEye, orientation: { direction, up } });
  }

  // Straight down on yourself, with the nose up the screen.
  //
  // This is the real scene from above — the photography, the taxiways, the
  // aeroplane where it actually is — and not the corner map, which is a
  // hundred and sixty pixels wide and was never going to answer "which of
  // these stands am I on". North is deliberately not up: taxi instructions
  // are left and right, so the aeroplane points up and the field turns
  // around it.
  function topCamera(position, a) {
    // Pitch and bank are dropped on purpose. Looking down at an aeroplane
    // that is rolling should not roll the aerodrome.
    const frame = bodyFrame(position, a.heading, 0, 0, topFrame);
    const eye = Matrix4.multiplyByPoint(frame, new Cartesian3(0, 0, topHeight), new Cartesian3());
    const direction = Cartesian3.normalize(
      Matrix4.multiplyByPointAsVector(frame, new Cartesian3(0, 0, -1), new Cartesian3()),
      new Cartesian3(),
    );
    const up = Cartesian3.normalize(
      Matrix4.multiplyByPointAsVector(frame, new Cartesian3(0, 1, 0), new Cartesian3()),
      new Cartesian3(),
    );
    viewer.camera.setView({ destination: eye, orientation: { direction, up } });
  }

  // ---- camera -----------------------------------------------------------
    const position = drawnPlace(real);
    model.setGear(aircraft.gear !== false || Boolean(aircraft.onGround));
    model.update(position, aircraft.heading, aircraft.pitch, aircraft.bank, Object.assign(aircraft, { legGround: stance.legs }));
    if (view === 'cockpit') {
      // The eye sits where the pilot's head is, not where the centre of
      // gravity is, and the offset is taken in the aeroplane's own frame so
      // that it stays there through a bank and a flare. On the PC-24 that is
      // 1.1 m straight up and the distinction hardly shows; on the A380 the
      // flight deck is 28 m ahead of the centre of gravity, which is why the
      // nose wheel on that aeroplane goes somewhere other than where you are
      // looking.
      const seat = bodyFrame(position, aircraft.heading, aircraft.pitch, aircraft.bank, seatFrame);
      // Which way the head is facing, inside that frame — x right, y forward,
      // z up, the same frame the aeroplane mesh is drawn in. Turning the head
      // here rather than adding to the heading is the difference that shows
      // in a bank: looking left in a thirty-degree turn should look along the
      // wing, at the ground you are turning over, and not at the horizon the
      // local vertical would give you.
      const look = controls.state.look;
      const tilt = CesiumMath.toRadians(1.5) + look.pitch;
      const cy = Math.cos(look.yaw);
      const sy = Math.sin(look.yaw);
      const ct = Math.cos(tilt);
      const st = Math.sin(tilt);
      // An aeroplane is never quite still, and a camera that is tells the
      // viewer at once that nothing here is real. Centimetres, in the
      // aeroplane's own frame, from the concrete under the nose wheel or
      // from the air the aircraft is in.
      const shake = shakeAt(
        performance.now() / 1000,
        aircraft,
        sky.state?.inCloud === true,
      );
      viewer.camera.setView({
        destination: Matrix4.multiplyByPoint(
          seat,
          new Cartesian3(
            shake.right,
            type.eye.forward + shake.forward,
            type.eye.up + shake.up,
          ),
          new Cartesian3(),
        ),
        orientation: {
          direction: Cartesian3.normalize(
            Matrix4.multiplyByPointAsVector(seat, new Cartesian3(sy * ct, cy * ct, st), new Cartesian3()),
            new Cartesian3(),
          ),
          up: Cartesian3.normalize(
            Matrix4.multiplyByPointAsVector(seat, new Cartesian3(-sy * st, -cy * st, ct), new Cartesian3()),
            new Cartesian3(),
          ),
        },
      });
    } else if (view === 'chase') {
      chaseCamera(position, aircraft, real);
    } else if (view === 'top') {
      topCamera(position, aircraft);
    }
    // Your landing light on the ground ahead, after dark. From the cockpit
    // only: see landinglight.js for why not from outside.
    landingLight.update({
      position,
      heading: aircraft.heading,
      pitch: aircraft.pitch,
      bank: aircraft.bank,
      lamp: view === 'cockpit' ? landingLamp(aircraft) : 0,
      night: sky.state?.night ?? 0,
      gloom: sky.gloom,
    });

    const ground = groundHeight(aircraft.lat, aircraft.lon);
    // Where you are going, whether or not anything is flying you there. The
    // preview does not sequence the plan, so this is safe to ask every frame
    // with the autopilot switched off.
    const taxiState = taxi.update(aircraft);
    // Kept rather than read each frame, because the router drops its graph
    // when the route is cleared and the map should not lose the aerodrome
    // the moment you arrive at the stand.
    if (taxi.ground && taxi.ground !== fieldGround) {
      fieldGround = taxi.ground;
      fieldGroundFor = nearIdent();
    }
    // On the ground, the aerodrome's own layout: a flat platform to roll on,
    // a check that the runway is where the index says, and the lines the map
    // draws. Asked for once per field, in the background, and failing softly
    // — Overpass is a free shared service and plenty of fields have nothing
    // mapped, in which case this is exactly the simulator of ten minutes ago.
    if (now - softAt > 500 && airportsReady() && (aircraft.agl ?? 1e9) < 100) {
      softAt = now;
      const field = nearestAirports(aircraft.lat, aircraft.lon, 1, 5)[0];
      sim.setSoft(softUnder(field, aircraft.lat, aircraft.lon));
    }
    if (aircraft.onGround && (aircraft.agl ?? 1e9) < 50) {
      const here = nearIdent();
      if (fieldGround && here && here !== fieldGroundFor) {
        fieldGround = null;
        fieldGroundFor = null;
        groundWanted = null;
        groundTries = 0;
      }
      if (fieldGround) {
        wantPlatform(fieldGround);
        checkFieldRunways(fieldGround);
        // A stand-in is what the tiles had while Overpass was slow. When
        // Overpass's own answer has come in after all, that is the field —
        // unless a taxi route is drawn on the stand-in: that keeps its ground.
        if (fieldGround.standIn && fieldGround !== taxi.ground && now - standInAt > 5000 && airportsReady()) {
          standInAt = now;
          const near = nearestAirports(aircraft.lat, aircraft.lon, 1, 25)[0];
          if (near && near.ident === fieldGroundFor && groundKnown(near.lat, near.lon)) {
            groundAt(near.lat, near.lon).then((ground) => {
              if (fieldGroundFor === near.ident && fieldGround?.standIn && !ground.standIn) fieldGround = ground;
            }).catch(() => {});
          }
        }
      } else if (airportsReady() && !paused) {
        const near = nearestAirports(aircraft.lat, aircraft.lon, 1, 25)[0];
        if (near && near.ident !== groundWanted && !groundBusy(near.lat, near.lon)) {
          groundWanted = near.ident;
          const asked = near.ident;
          groundAt(near.lat, near.lon)
            .then((ground) => {
              // An answer for a field we have since left is not this field's.
              if (groundWanted !== asked) return;
              fieldGround = ground;
              fieldGroundFor = asked;
            })
            .catch(() => {
              // Said nowhere: this is a background convenience, and a notice
              // about Overpass being busy is not what anybody wants while
              // they are lining up to take off. But it is worth one more try
              // a minute and a half later — measured at LERL on a busy
              // afternoon, the first ask timed out at the module's fifty
              // seconds and the second came back in four.
              if (groundTries < 2) {
                groundTries += 1;
                setTimeout(() => {
                  if (!fieldGround) groundWanted = null;
                }, 90000);
              }
            });
        }
      }
    }
    // After a landing the tower gives you the way in, as a real one would:
    // nobody lands and then has to ask for the route to a stand. "Landed"
    // is a flight of more than a hundred feet followed by two seconds on
    // the wheels, so a bounce does not count and neither does the takeoff
    // roll. Once per landing; the Taxi button still clears or re-asks it.
    if (!aircraft.onGround) {
      landedAt = null;
      if ((aircraft.agl ?? 0) > 100 * FT) {
        // Airborne, any route is over: the one to the runway that brought
        // you here, finished or not, and a stand route after a touch-and-go.
        // A departure route left in place used to count as "active" for the
        // whole flight and stopped the tower giving the way in after landing.
        // Found by review.
        if (!flown && taxi.active) taxi.clear();
        flown = true;
      }
    } else if (flown && !paused) {
      landedAt ??= performance.now();
      if (performance.now() - landedAt > 2000) {
        flown = false;
        if (!taxi.active && !taxi.busy) {
          const asked = taxi.request(aircraft, { tower: true, ...standFor() });
          markTaxi();
          asked?.finally?.(markTaxi);
        }
      }
    }
    markTaxi();
    // The stand the route ends on is yours until you leave it or fly again.
    tower.reserve(taxi.kind === 'stand' ? taxi.target : null, type.spanM);
    const target = plan.points.length ? plan.preview(aircraft) : null;
    const targetKm = target ? target.distance / 1000 : 0;
    // The approach, and the lamps that show it out of the window. Both work
    // off the same arithmetic and the same altitude the glass is reading, so
    // the needle and the lights cannot disagree.
    retryDatum();
    const altFtMsl = (aircraft.alt - datum) / FT;
    updateDest(target);
    // Once the runway there is known, the line goes round to its centreline
    // and not to the middle of the field.
    const before = plan.points[plan.points.length - 2];
    const landed = aircraft.onGround && dest.end && distanceBetween(aircraft, dest.end) < 8000;
    if (arrivalOn && target && dest.end && !landed) {
      // With other waypoints first, it is from the last of those.
      const early = plan.index < plan.points.length - 1;
      plan.approach(arrival.update(dest.end, early ? { ...before, onGround: true } : aircraft), dest.end, arrival.from);
    }
    else if (target) {
      arrival.clear();
      plan.approach();
    }
    const app = updateApproach(real, target, altFtMsl);
    papi.update(appOn ? app?.end ?? null : null, aircraft, altFtMsl);
    lights.update(
      // The destination's runway only once it is within the lamps' reach;
      // until then the one you are flying over is the one worth lighting.
      (app?.end && within(app.end, RANGE_M) ? app.end : null) ??
        (aircraft.onGround ? atcChoice?.end ?? null : null) ??
        homeRunway(),
      aircraft,
      sky.state ?? null,
    );
    dressField();
    windows.update(view === 'cockpit', controls.state.look);
    // And the glass. Inside cloud there is no rain and the windscreen is wet
    // anyway, which is why `inCloud` goes in as well as the rate.
    rain.set(
      rainForced ?? weather.report?.precipMmH ?? 0,
      aircraft.kias ?? 0,
      sky.state.inCloud,
    );
    // And what is in front of the glass. Forced by hand it falls from a
    // clear sky too; otherwise only under the cloud it comes out of, and
    // with the sky switched off there is no weather to see at all.
    snowfall.set({
      mmH: snowfallForced ?? (sky.enabled && rainForced === null ? weather.report?.precipMmH ?? 0 : 0),
      frozen: snowfallForced !== null || isSnow(weather.report),
      altM: aircraft.alt,
      topM: snowfallForced !== null ? null : sky.state.precipTopM ?? cloudHeight(NO_DECK_TOP_M / FT),
      wind: windOn && weather.report?.windKt ? { dir: weather.report.windDeg ?? 0, kt: weather.report.windKt } : null,
      night: sky.state.night ?? 0,
      lamp: view === 'cockpit' ? landingLamp(aircraft) : 0,
      beam: landingAxis(aircraft.heading, aircraft.pitch, aircraft.bank),
      paused,
    });
    coach?.update({
      onGround: aircraft.onGround,
      agl: aircraft.agl ?? aircraft.alt - ground,
      brakes,
      lever: axes.throttle,
      kias: aircraft.kias,
      gear: aircraft.gear,
      flaps: aircraft.flaps,
      flapLimit: type.vfe?.[aircraft.flaps],
      source: axes.source,
    });
    // The glass reads what the subscale is set to; everything that is
    // geometry — the glide path, the PAPI, the black box — reads the truth.
    panel.update(aircraft, {
      altFt: indicatedFt(altFtMsl),
      aglFt: aircraft.agl !== undefined ? aircraft.agl / FT : (aircraft.alt - ground) / FT,
      trim: axes.trim,
      law: axes.law,
      // Where the hand left the lever, which is not what the engines are
      // getting whenever the overspeed limit is between the two.
      lever: axes.throttle,
      input: axes.yoke ? 'mouse' : axes.source,
      brakes,
      // How far the buckets are out, so the lever can be drawn the other way
      // round while they are. See panel.js.
      reverse: aircraft.reverse ?? 0,
      speedbrake: sim.speedbrake,
      vref: vref(),
      takeoff: takeoff.speeds,
      // The wind, as a windsock would show it, and the pressure the altimeter
      // is set to. Both are blank when the weather is switched off, which is
      // the honest reading: there is then no wind rather than no information.
      wind: windShown(),
      variation: compass.variation,
      trueNorth: compass.trueNorth,
      qnh: windOn ? qnhNow() : null,
      baroStd,
      tilting: controls.tilting,
      pitchInverted: controls.pitchInverted,
      tiltStatus: controls.tiltStatus,
      tiltDiagnosis: controls.tiltDiagnosis,
      tiltLive: controls.tiltLive,
      stick: controls.stick,
      lookDeg: view === 'cockpit' ? controls.lookDeg : 0,
      taxi: taxiState?.text ?? '',
      sound: sound.enabled,
      traffic: traffic.enabled,
      trafficCount: traffic.list.length,
      rate,
      rateWanted: RATES[rateIndex],
      // The destination line says where you are going; the autopilot line
      // says what, if anything, is flying you there. They used to be the same
      // line, which meant that switching the autopilot off also switched off
      // the only readout of the thing you had asked for.
      dest: target
        ? `${autoMode === 'nav' ? 'NAV' : 'DIRECT'} ${target.ft ? `${dest.ident} ${target.name} · ${target.ft} ft` : shortName(target.name)} · ` +
          `${targetKm < 10 ? targetKm.toFixed(1) : Math.round(targetKm)} km · ` +
          `${compassText(target.bearing, aircraft)}° · ` +
          // Standing on the apron there is no time to arrive: the plan's
          // forty-metre-a-second floor would otherwise promise an hour and
          // eighteen minutes to Dusseldorf to an aeroplane that is parked.
          `${clock((aircraft.speed ?? 0) > 20 ? target.seconds : NaN)}` +
          (dest.end && dest.head >= 1 ? ` · RWY ${dest.end.runway}` : '')
        : '',
      destBearing: target ? target.bearing : null,
      destArmed: autoMode === 'nav',
      approach: app
        ? {
            runway: app.end.runway,
            course: app.end.course,
            toGo: app.toGo,
            gsDots: app.gsDots,
            locDots: app.locDots,
            aboveFt: altFtMsl - app.targetFt,
            live: app.live,
          }
        : null,
      ap:
        autoMode === 'nav' && navLeg
          ? navLeg.mode
            ? `AUTOLAND · ${navLeg.mode}`
            : `NAV · ${Math.round((navLeg.alt - datum) / FT / 100) * 100} ft${navLeg.speed ? ` · ${Math.round(navLeg.speed)} kt` : ''}`
          : autoMode === 'route'
          ? `AUTOPILOT · ${route[navState.leg]?.name ?? ''}`
          : autoMode === 'hold'
            ? `AUTOPILOT · ${[
                apArm.hdg ? `${apSel.hdg}°` : 'WINGS LEVEL',
                apArm.alt ? `${apSel.alt} ft` : 'ALT HOLD',
                apArm.spd ? (apMinKias ? `MIN ${Math.round(apMinKias)} kt` : `${apSel.spd} kt`) : null,
              ].filter(Boolean).join(' · ')}`
            : paused
              ? 'PAUSED'
              : '',
    });
    // Rain on the glass is heard from the same rate the glass is wetted by.
    if (!unseen) sound.update(aircraft, {
      rainMmH: rainForced ?? weather.report?.precipMmH ?? 0,
      frozen: rainForced === null && Boolean(weather.report?.frozen),
    });
    if (delta > 0) film.track.add(delta, aircraft);
    // Standing still after a landing: the flight can be seen again.
    if (aircraft.onGround && (aircraft.groundSpeed ?? 0) < 1.5) {
      if (filmDue && (stoodFor += real) > 4) { filmDue = false; film.ready(); }
    } else {
      stoodFor = 0;
      if (!aircraft.onGround && (aircraft.agl ?? 0) > 60) { filmDue = true; film.dismiss(); }
    }
    // Wheels to ground, as a radio altimeter reads it: `agl` is the centre of
    // gravity's, which in an A380 is nineteen feet higher.
    const called = paused ? null : callouts.step({
      wheelFt: ((aircraft.agl !== undefined ? aircraft.agl : aircraft.alt - ground) - type.parkedCg) / FT,
      onGround: Boolean(aircraft.onGround),
      gearDown: aircraft.gear !== false, // undefined is down, as for the model
      // What the engines are being asked for, not where the pilot's lever was
      // left: on the autopilot's flare the first is idle and the second is not.
      throttle: aircraft.throttle ?? axes.throttle ?? 0,
      seconds: flightClock,
    });
    const rolled = paused ? null : takeoff.step({
      kias: aircraft.kias,
      wheelFt: ((aircraft.agl !== undefined ? aircraft.agl : aircraft.alt - ground) - type.parkedCg) / FT,
      vs: aircraft.vs,
      onGround: Boolean(aircraft.onGround),
      throttle: axes.throttle ?? 0,
      seconds: flightClock,
      plan: planTakeoff,
    });
    if ((called || rolled) && !unseen) sound.say(called ?? rolled);
    trafficClock += delta;
    traffic.update(aircraft, trafficClock, trailLivesNow());
    sky.air?.trails(traffic.trails);
    tower.update(delta, towerMe(), {
      going: dest.field,
      atHold: taxi.parked && taxi.kind === 'runway',
      way: wayDown(target),
    });
    othersLit = tower.lit.length ? tower.lit.concat(traffic.lit) : traffic.lit;
    lightUp(position);
    // Your own plan wins the map whenever you have one; the scripted valley
    // route only shows while it is the thing being flown.
    if (!unseen) recorder.update(aircraft, {
      altFt: altFtMsl,
      aglFt: aircraft.agl !== undefined ? aircraft.agl / FT : (aircraft.alt - ground) / FT,
      groundM: Number.isFinite(ground) ? ground : null,
      throttle: axes.throttle,
      paused,
      frameMs: wall * 1000,
      air: sky.air?.state?.level ?? null,
    });
    minimap.update(aircraft, {
      traffic: tower.enabled ? [...tower.list, ...traffic.list] : traffic.list,
      route: plan.points.length ? plan.line : autoMode === 'route' ? route : [],
      // The active waypoint is the one the line is drawn to, which is a
      // question the autopilot does not have to be switched on to answer.
      leg: plan.points.length ? plan.index : autoMode === 'route' ? navState.leg : null,
      armed: plan.points.length ? autoMode === 'nav' : autoMode === 'route',
      // The aerodrome under the aeroplane, and the route across it. Both come
      // from the taxi router, which has already fetched and parsed them — the
      // map draws what is in memory and asks nobody for anything.
      ground: fieldGround,
      taxi: taxiState?.points ?? null,
    });
  }
  // Asks for the next frame itself, also when this one went wrong.
  const loop = createLoop({
    frame: (now) => {
      if (drawingWanted) redraw.check(viewer.useDefaultRenderLoop);
      frame(now);
    },
    progress: () => steps,
    idle: () => paused || film.playing,
    onStuck: () => redraw.lost('loop'),
  });

  // ---- buttons ------------------------------------------------------------
  // Steering is held, not clicked, so the rudder buttons work on press and
  // release rather than on click — including when the pointer slides off them.
  const hud = document.querySelector('#hud');
  for (const [action, value] of [['yaw-left', -1], ['yaw-right', 1]]) {
    const button = hud.querySelector(`[data-action="${action}"]`);
    const press = (on) => {
      buttonYaw = on ? value : 0;
      button.classList.toggle('is-on', on);
    };
    button.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      button.setPointerCapture?.(event.pointerId);
      press(true);
    });
    for (const type of ['pointerup', 'pointercancel', 'pointerleave']) {
      button.addEventListener(type, () => press(false));
    }
  }

  // Looking left and right is a step rather than a hold: one click, another
  // forty-five degrees, and the head stays there until you click it back.
  // There are two pairs of these buttons — one in the desktop strip, one in
  // the touch keys — and both show where the head is parked.
  const markLook = () => {
    const parked = controls.lookParkDeg;
    for (const [other, dir] of [['look-left', -1], ['look-right', 1]]) {
      for (const node of hud.querySelectorAll(`[data-action="${other}"]`)) {
        node.classList.toggle('is-on', parked !== 0 && Math.sign(parked) === dir);
      }
    }
  };
  for (const [action, x] of [['look-left', -1], ['look-right', 1]]) {
    for (const button of hud.querySelectorAll(`[data-action="${action}"]`)) {
      button.addEventListener('pointerdown', (event) => {
        event.preventDefault();
        controls.stepLook(x);
        markLook();
      });
    }
  }

  // Typing a number is the whole point of having the panel, so the fields are
  // read on every keystroke rather than on blur: set 8000 and the aeroplane
  // starts climbing while you are still looking at the box.
  for (const [name, field] of [['apHdg', 'hdg'], ['apAlt', 'alt'], ['apSpd', 'spd']]) {
    const input = document.querySelector(`[data-el="${name}"]`);
    if (!input) continue;
    input.addEventListener('input', () => {
      const value = Number(input.value);
      if (!Number.isFinite(value)) return;
      apSeeded = true;
      if (field === 'hdg') apSel.hdg = (((Math.round(value) % 360) + 360) % 360);
      if (field === 'alt') apSel.alt = clampAlt(Math.round(value));
      if (field === 'spd') apSel.spd = clampSpd(Math.round(value));
    });
    // Enter hands the keyboard back to the aeroplane.
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') input.blur();
    });
  }

  controls.attachStick(document.querySelector('[data-el="stickArea"]'));

  // Both throttles are sliders: drag anywhere on them to set the lever.
  for (const name of ['leverTrack', 'touchThrottle']) {
    const track = document.querySelector(`[data-el="${name}"]`);
    if (!track) continue;
    const set = (event) => {
      const box = track.getBoundingClientRect();
      controls.setThrottle(1 - (event.clientY - box.top) / box.height);
    };
    track.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      track.setPointerCapture?.(event.pointerId);
      set(event);
    });
    track.addEventListener('pointermove', (event) => {
      if (event.buttons) set(event);
    });
  }

  // The old single-slider wiring, kept for the desktop strip.
  document.querySelector('#hud').addEventListener('click', (event) => {
    const button = event.target.closest('button');
    // A clicked button keeps the focus, and a focused button swallows the
    // space bar: click Brake with the mouse and the next space toggles the
    // brake instead of pausing. That is the browser being right about buttons
    // and wrong about this cockpit, so the focus is handed back.
    if (button && event.detail > 0) button.blur();
    const { view: mode, action } = button?.dataset ?? {};
    if (mode) setView(mode);
    switch (action) {
      case 'where':
        backToStart();
        break;
      case 'restart':
        backToStart();
        break;
      case 'legend': {
        const sheet = document.querySelector('[data-el="legend"]');
        const key = document.querySelector('[data-el="legendButton"]');
        sheet.hidden = !sheet.hidden;
        key.setAttribute('aria-expanded', String(!sheet.hidden));
        break;
      }
      case 'atc':
        showAtc(!atcSheet.classList.contains('is-open'));
        break;
      case 'taxi':
        askTaxi();
        break;
      case 'plan':
        togglePlan();
        break;
      case 'thr-up':
        controls.nudgeThrottle(0.1);
        break;
      case 'thr-down':
        controls.nudgeThrottle(-0.1);
        break;
      case 'thr-set':
        break;
      case 'brakes':
      case 'release-brakes':
        setBrakes(action === 'brakes' ? !brakes : false);
        break;
      case 'gear':
        sim.setGear(!aircraft.gear);
        break;
      case 'flaps':
        sim.setFlaps((aircraft.flaps + 1) % type.flapDeg.length);
        break;
      case 'ap': {
        // The button opens the panel; the panel is the autopilot. P still
        // cycles, for the hand that is already on the keyboard.
        const node = document.querySelector('[data-el="apPanel"]');
        seedAp();
        showAp(node.hidden);
        break;
      }
      case 'ap-arm':
        armAp(event.target.closest('button').dataset.field);
        break;
      case 'ap-step': {
        const { field, step } = event.target.closest('button').dataset;
        seedAp();
        const by = Number(step);
        if (field === 'hdg') apSel.hdg = (((apSel.hdg + by) % 360) + 360) % 360;
        if (field === 'alt') apSel.alt = clampAlt(apSel.alt + by);
        if (field === 'spd') apSel.spd = clampSpd(apSel.spd + by);
        showAp(true);
        break;
      }
      case 'ap-nav':
        if (autoMode === 'nav') {
          autoMode = 'off';
          panel.notice('Autopilot off — you are flying');
        } else armPlan();
        showAp(true);
        break;
      case 'ap-off':
        autoMode = 'off';
        apArm.hdg = false;
        apArm.alt = false;
        apArm.spd = false;
        showAp(true);
        panel.notice('Autopilot off — you are flying');
        break;
      case 'rate-down':
        setRate(rateIndex - 1);
        break;
      case 'rate-up':
        setRate(rateIndex + 1);
        break;
      case 'map':
        minimap.toggle();
        break;
      case 'traffic':
        traffic.toggle();
        break;
      case 'sound':
        sound.toggle();
        break;
      case 'tilt':
        if (controls.tilting) controls.disableTilt();
        else controls.enableTilt();
        break;
      case 'centre':
        controls.centreTilt();
        break;
      case 'invert':
        controls.toggleInvertPitch();
        break;
      default:
        break;
    }
  });
  picker.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.action === 'close') showPicker(false);
    if (button.dataset.action === 'restart') backToStart();
    if (button.dataset.place) goTo(findPlace(button.dataset.place));
  });
  // Searching the world index. It is only fetched the first time somebody
  // types, so a session that never looks never pays for it.
  const hits = picker.querySelector('[data-el="hits"]');
  const findInput = picker.querySelector('[data-el="find"] input');
  let worldHits = [];
  const renderHits = () => {
    hits.innerHTML = worldHits
      .map(
        (airport, i) =>
          `<li><button data-hit="${i}"><strong>${airport.ident} · ${airport.name}</strong>` +
          `<span>${[airport.iata, cityOf(airport)].filter(Boolean).map((text) => `${text} · `).join('')}` +
          `${Math.round(airport.runways[0].lengthFt * 0.3048)} m ${airport.runways[0].surface}` +
          ` · ${airport.country} · ${airport.elevationFt} ft</span></button></li>`,
      )
      .join('');
  };
  findInput.addEventListener('input', async () => {
    const query = findInput.value;
    if (query.trim().length < 2) {
      worldHits = [];
      renderHits();
      return;
    }
    // With the towns and three-letter codes: "New York", "JFK". The answer
    // is for what the box holds when it lands, not for what was asked.
    await loadAirportNames().catch(() => null);
    worldHits = findInput.value.trim().length < 2 ? [] : searchAirports(findInput.value);
    renderHits();
  });
  picker.querySelector('[data-el="find"]').addEventListener('submit', (event) => event.preventDefault());
  hits.addEventListener('click', (event) => {
    const i = event.target.closest('button')?.dataset.hit;
    if (i === undefined) return;
    // Through the same door as everything else, so that a field found in the
    // search box is lined up by the wind and by the slope like one typed into
    // the URL. It used to call startFrom itself, which meant searching for
    // Lukla and flying there put you on 06, uphill into the mountain. Found
    // by review.
    const field = worldHits[Number(i)];
    if (field) goTo({ icao: field.ident });
  });

  picker.querySelector('[data-el="coords"]').addEventListener('submit', (event) => {
    event.preventDefault();
    const data = new FormData(event.target);
    const lat = Number(data.get('lat'));
    const lon = Number(data.get('lon'));
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
    goTo({
      id: 'custom',
      name: `${lat.toFixed(3)}, ${lon.toFixed(3)}`,
      lat,
      lon,
      msl: Number(data.get('alt')) || 3000,
      heading: 0,
      speed: 250,
      throttle: 0.6,
    });
  });

  // Exposed for scripts/fly-check.mjs and for anyone poking at it from the
  // console; see docs/flight-view.md.
  window.__places = PLACES;
  window.__fly = {
    viewer,
    own: model,
    /** Where the plan ends and the runway in use there, for scripts/. */
    get destination() {
      return { ident: dest.ident, runway: dest.end?.runway ?? null, head: dest.head, report: Boolean(dest.report), field: dest.field };
    },
    controls,
    panel,
    scenery,
    roads,
    snow,
    // For scripts/shot.mjs. A photograph of the weather is worth nothing
    // unless it says which weather: a local `dist/` has no `/metar` proxy on
    // its origin, so the observation quietly fails there and the Open-Meteo
    // model answers instead. Same spot over Paris, the same minute: live,
    // one low layer with its base at 1,400 ft, which is LFPG's BKN014; local,
    // two layers, no ceiling and a model visibility of 13,920 m. Nothing on
    // the glass or in the console distinguished the two pictures.
    weather,
    taxi,
    tower,
    craftLights,
    landingLight,
    windsocks,
    controlTowers,
    radio,
    recorder,
    papi,
    lights,
    nightscape,
    streets,
    cars,
    parked,
    ships,
    film,
    trees,
    pylons,
    tanks,
    nightglow,
    citylights,
    sky,
    rain,
    // The sound, and the factory behind it so scripts/lib/sound-check.mjs
    // can make its own instance and feed it states without the frame loop.
    sound,
    createSound,
    callouts,
    takeoff,
    optics,
    groundpaint,
    pavement,
    pavingSource,
    // The surveyed fields, for the checks in scripts/: `light`, and the
    // primitives it turns down.
    fields: built,
    landmarks,
    monuments,
    windows,
    detail,
    /**
     * Put water on the glass by hand: `__fly.setRain(6)` for six millimetres
     * an hour, `__fly.setRain(null)` to give it back to the observation. The
     * same knob `?rain=` turns from the URL, and the way scripts/sky-check.mjs
     * drives it — going round the frame loop instead would mean two things
     * setting the same intensity sixty times a second, which is a fight the
     * test loses.
     */
    setRain: (mmH) => {
      rainForced = mmH === null || mmH === undefined ? null : Number(mmH);
      return rainForced;
    },
    /** The same for snow in the air: `__fly.setSnowfall(2)`, `null` to give it back. */
    setSnowfall: (mmH) => {
      snowfallForced = mmH === null || mmH === undefined ? null : Number(mmH);
      snowfall.toggle(snowfallForced !== 0);
      return snowfallForced;
    },
    snowfall,
    minimap,
    weather,
    // The queue of surprise fields, and what is on the shelf for them.
    dice,
    shelf: groundShelf,
    get platform() {
      return platform;
    },
    get fieldGround() {
      return fieldGround;
    },
    // What field.js makes of the runway here, for scripts/ and the console.
    runwayCheck: () => {
      const field = airportsReady() ? nearestAirports(aircraft.lat, aircraft.lon, 1, 25)[0] : null;
      if (!field || !fieldGround) return null;
      return {
        ident: field.ident,
        osm: osmRunways(fieldGround),
        checked: checkRunways(field, fieldGround).map((row) => ({
          ref: row.ref,
          leId: row.runway.leId,
          offsetM: row.offsetM,
          lengthM: row.lengthM,
          indexLengthM: row.indexLengthM,
          bearing: row.bearing,
          indexBearing: row.indexBearing,
        })),
      };
    },
    atc: {
      show: showAtc,
      render: renderAtc,
      runways: () => (atcFieldNow() ? atcRunways(atcFieldNow()) : []),
      field: atcFieldNow,
      get choice() {
        return atcChoice;
      },
      use: (runway) => {
        const field = atcFieldNow();
        const end = field ? approachEnds(field).find((e) => e.runway === runway) : null;
        if (field && end) useRunway(field, end);
        return Boolean(end);
      },
      get windOn() {
        return windOn;
      },
      setWind: (on) => {
        windOn = on;
        if (!on) sim.setStandardAir?.();
        airAt = null;
      },
      setBaroStd: (on) => {
        baroStd = on;
      },
      indicatedFt,
    },
    approach: () => appState,
    lookahead,
    plan,
    planMap,
    get hiddenLoad() { return hiddenLoad; },
    armPlan,
    scene,
    sim,
    type,
    aircraft,
    route,
    navState,
    get datum() { return datum; },
    airports,
    groundHeight,
    terrainService,
    scenery,
    buildings,
    skyline,
    sound,
    traffic,
    goTo,
    places: PLACES,
    pause: (value) => {
      paused = value;
    },
    // Stops the drawing and starts it again: for scripts/. Set on the viewer
    // itself, it would be taken for a failure and undone.
    draw: (on) => {
      drawingWanted = on;
      viewer.useDefaultRenderLoop = on;
    },
    // The last landing and the card that says how it was: for scripts/.
    get landing() {
      return lastLanding && { ...lastLanding, card: landingCard.shown };
    },
    // How the flight ended, if it ended in the ground: for scripts/.
    get crashed() {
      return crashed;
    },
    setAutopilot: (mode) => {
      autoMode = mode;
    },
    // What the autopilot is doing, for the headless checks in scripts/ and
    // for anyone wondering from the console which rows are armed.
    autopilot: () => ({ mode: autoMode, armed: { ...apArm }, selected: { ...apSel } }),
  };
  loading.classList.add('is-hidden');
  sayWhere({ lat: aircraft.lat, lon: aircraft.lon, onGround: start.onGround }, startPlace.name);
  // Starting on a stand means the first question is where on the apron you
  // are, so the map opens at apron scale with the aerodrome drawn on it
  // rather than at the scale of a country.
  if (standedAt && !standedAt.trouble) minimap.zoomTo(17, { enlarge: true });
  // Say, once, that nobody else is flying this — and on a runway, to somebody
  // who has not done it here before, say it a step at a time and keep each
  // step up until it is done (coach.js). `?coach=1` asks for that again,
  // `?coach=0` never shows it; a start at a stand has the taxi route to
  // explain first and keeps its own line.
  const wantCoach = params.get('coach') === '1' || (params.get('coach') !== '0' && !coachSeen());
  if (start.onGround && !standedAt && wantCoach) {
    coach = createCoach(document.querySelector('#hud'), type, { touch: smallScreen });
  } else {
    panel.notice(
      standLine() ??
        (start.onGround
          ? lineFor('brake', smallScreen ? 'touch' : 'keys', type).text.replace(/\.$/, '') +
            `, then full power and rotate at ${type.rotateKias} kt.`
          : lineFor('done', smallScreen ? 'touch' : 'keys', type).text),
    );
  }
  // And then, in its turn, whatever start-up has to say about Google's
  // tiles. After rather than before: the panel has one notice element, and
  // put up any earlier this line was first covered by the loading screen and
  // then overwritten by the line above without ever having been read. Which
  // is a thing `scripts/test-google.mjs` now insists on, because it was wrong
  // twice before it was right. The delay clears the panel's own 2.2 s.
  if (startupNotice) setTimeout(() => panel.notice(startupNotice), 2400);
  console.info(
    `${sim.name} · start "${startPlace.id}" · offsets ` +
      Object.entries(datums).map(([id, d]) => `${id} ${d.toFixed(1)}`).join(' ') +
      ' m · ' +
      `Courchevel ${airports.lflj.runways[0].length} m @ ${airports.lflj.runways[0].slope}%`,
  );
  // The world index in the background, for the map rather than for the search
  // box. It used to be fetched only when somebody searched or when the start
  // place named an ICAO — so taking off from Chambéry or Geneva, which are
  // built fields and name no ICAO, left `airportsReady()` false and the
  // moving map drew no airfields at all, anywhere. Half a megabyte, after the
  // aeroplane is already flying, and the map is told to look again once it
  // lands.
  // And again if it does not come: a flight that has started outlives a bad
  // minute on the line, and without the index there is no field on the map,
  // no tower and nowhere to search for. Half a minute, then a minute, then
  // every two, for as long as the page is open.
  const fetchWorld = (retryMs) => loadAirports()
    .then(() => minimap.refreshFields())
    .catch((error) => {
      console.warn('velden', error);
      setTimeout(() => fetchWorld(Math.min(retryMs * 2, 120000)), retryMs);
    });
  fetchWorld(30000);
  starting = false;
  loop.start();
  hiddenLoad = keepLoading({
    draw: () => {
      if (film.playing || redraw.over) return;
      viewer.resize();
      viewer.render();
      frame(performance.now(), true);
    },
    loaded: () => scene.globe.tilesLoaded,
  });
}

main().catch((error) => {
  console.error(error);
  // Take the menu down first, or the failure is reported on a screen nobody
  // can see: the sheet sits over the loading line that carries the message.
  startMenu.dismiss();
  status(`Could not load the flight: ${error.message}`);
  loading.classList.add('is-error');
});
