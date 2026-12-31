// Cesium scene for the flight view: global terrain, satellite base, French
// orthophoto on top, and the atmosphere turned up because at 3000 m over the
// Alps the haze is half of what you see.
import { Ion, JulianDate, PostProcessStage, RequestScheduler, Viewer } from 'cesium';
import {
  austrianLayer,
  canaryLayer,
  portugueseLayer,
  baseLayer,
  dutchAerialLayer,
  flemishLayer,
  germanLayers,
  orthoLayer,
  overseasLayers,
  italianLayer,
  southTyrolLayer,
  tuscanLayer,
  spanishLayer,
  swissLayer,
  usCachedLayers,
  usLayer,
  czechLayer,
  slovenianLayer,
  estonianLayer,
  japaneseLayer,
  polishLayer,
  quebecLayer,
  wallonianLayer,
  terrainProvider,
} from './providers.js';
import { holdStars, steadyGround, steadyHaze } from './sky.js';

Ion.defaultAccessToken = '';

// A sharpening pass, clamped to its own neighbourhood.
//
// Not what makes the world sharp — that is the drawing buffer, set in
// createScene below. This is the thing you reach for once the buffer is
// right and the nearest twenty metres are still magnifying a 20 cm
// photograph two and a half times: it cannot put back detail that was
// never in the data, only make the edges that are there read harder.
//
// The clamp is what separates it from a plain unsharp mask. An unsharp mask
// is free to push a pixel past anything around it, and that bright rim it
// leaves along every edge is the halo that makes sharpened pictures look
// sharpened. Holding the result inside the range of the four neighbours lets
// it steepen an edge and never overshoot one — the same trick AMD's RCAS
// uses. A flat sky has lo == hi == c, so it comes out untouched.
const SHARPEN = `
uniform sampler2D colorTexture;
uniform float amount;
in vec2 v_textureCoordinates;
void main() {
  vec2 px = 1.0 / czm_viewport.zw;
  vec3 c = texture(colorTexture, v_textureCoordinates).rgb;
  vec3 n = texture(colorTexture, v_textureCoordinates + vec2(0.0, px.y)).rgb;
  vec3 s = texture(colorTexture, v_textureCoordinates - vec2(0.0, px.y)).rgb;
  vec3 e = texture(colorTexture, v_textureCoordinates + vec2(px.x, 0.0)).rgb;
  vec3 w = texture(colorTexture, v_textureCoordinates - vec2(px.x, 0.0)).rgb;
  vec3 lo = min(min(n, s), min(e, w));
  vec3 hi = max(max(n, s), max(e, w));
  vec3 sharp = c + (c - (n + s + e + w) * 0.25) * amount;
  out_FragColor = vec4(clamp(sharp, min(lo, c), max(hi, c)), 1.0);
}
`;



export async function createScene(container, { time, persistence, showDrawErrors = true }) {
  const terrain = await terrainProvider(persistence);
  const viewer = new Viewer(container, {
    // ?pixels=1 keeps the drawing buffer so a test can read the rendered
    // image back. It costs a copy every frame, so it is off unless asked for.
    contextOptions: new URLSearchParams(location.search).has('pixels')
      ? { webgl: { preserveDrawingBuffer: true } }
      : undefined,
    terrainProvider: terrain,
    baseLayer: baseLayer(),
    animation: false,
    timeline: false,
    geocoder: false,
    homeButton: false,
    sceneModePicker: false,
    baseLayerPicker: false,
    navigationHelpButton: false,
    fullscreenButton: false,
    infoBox: false,
    selectionIndicator: false,
    shouldAnimate: false,
    // Cesium's own panel, a stack trace over the picture, unless the page
    // deals with a failed picture itself (keepgoing.js).
    showRenderLoopErrors: showDrawErrors,
    // There is no flat map in here, and without this every corner of a roof is
    // projected onto one as well: 66 ms against 17 for 1,500 roofs in Node,
    // and 24 bytes more a corner. Measured in docs/buildings.md.
    scene3DOnly: true,
  });

  const { scene } = viewer;
  const params = new URLSearchParams(location.search);
  const phone = window.matchMedia('(pointer: coarse)').matches;

  // ---- how many pixels the world is drawn with ----------------------------
  //
  // Cesium draws at CSS pixels by default and lets the browser blow the canvas
  // up to the screen's own. On a retina display that is a quarter of the
  // pixels, stretched: measured here on a 2x screen, an 800x457 canvas had an
  // 800x457 drawing buffer behind it and was shown at 1600x914. The head-up
  // display is text and stays crisp through all of that; the world is a
  // texture and turns to mush. That is the whole of "it looks pixelated once
  // you have landed" — the orthophoto is 20 cm, and from eye height on a
  // runway one screen pixel covers 15 cm of ground at fifteen metres ahead,
  // so there is nothing wrong with the photograph.
  //
  // So the world is drawn on the screen's own pixels, and the four times the
  // fragments is paid for twice over:
  //   - MSAA drops from four samples to two. At twice the linear resolution
  //     every edge is already half as long; four on top of that is paying for
  //     the same thing again.
  //   - FXAA goes off. It is a blur that guesses where the edges were, and at
  //     full resolution it costs more sharpness than it buys.
  //
  // A phone keeps what it had. Its ratio is three, its fill rate is a tenth of
  // a laptop's, and nine times the fragments is a slideshow. ?res=1 forces the
  // old behaviour and ?res=2 the new one, which is how the two were compared.
  const asked = Number(params.get('res'));
  const ratio = asked > 0 ? asked : phone ? 1 : Math.min(window.devicePixelRatio || 1, 2);
  if (ratio > 1) {
    viewer.useBrowserRecommendedResolution = false;
    viewer.resolutionScale = ratio / (window.devicePixelRatio || 1);
  }
  // Order is coarse to fine, because the one on top wins where two overlap:
  // basemap.at's 30 cm first, then South Tyrol's 20 cm over the Brenner
  // ridge, then SWISSIMAGE's 10 cm over the Engadin and Val Müstair.
  // Spain goes under France for the same reason the Netherlands goes under
  // Germany: IGN's rectangle reaches to 9.7 E so Corsica fits in it, which
  // puts Catalonia and Navarre inside it too, and PNOA's box holds the
  // Pyrenees and a corner of Languedoc. Each layer wins over its own country
  // — IGN answers its canned white over Spain, which keys out, and Spanish
  // tiles that stray into France are covered by French photography.
  viewer.imageryLayers.add(spanishLayer());
  viewer.imageryLayers.add(canaryLayer());
  // Portugal above Spain, so that on the Minho — where PNOA photographs both
  // banks — the Portuguese side is drawn from Portugal's own 25 cm mosaic.
  viewer.imageryLayers.add(portugueseLayer());
  // Italy goes under France for the same reason Spain does: IGN's rectangle
  // runs to 9.7 E so that Corsica fits in it, which puts Piedmont, Liguria
  // and the Val d'Aosta inside it too — and over them IGN answers its canned
  // white, which keys out and lets the Italian photography through. Tuscany's
  // 20 cm goes straight on top of the national 50 cm.
  viewer.imageryLayers.add(italianLayer());
  viewer.imageryLayers.add(tuscanLayer());
  viewer.imageryLayers.add(orthoLayer());
  for (const layer of overseasLayers()) viewer.imageryLayers.add(layer);
  // The Low Countries go on before Germany, and resolution is not what
  // decides it. PDOK is 8 cm against North Rhine-Westphalia's 10, so by the
  // coarse-to-fine rule it belongs on top — but its mosaic does not stop at
  // the border. It reaches several kilometres into Germany and then ends on a
  // curved edge, and over Weeze that edge runs diagonally across the
  // aerodrome: the western half of the runway in a flat Dutch winter image,
  // the eastern half in NRW's summer one, with a seam between them. What
  // PDOK serves beyond its own coverage is the same canned white sheet as
  // ever, which keys out — the damage is done where it does have pixels and
  // they are not the country you are flying over.
  //
  // Below Germany is safe because the German services are polite about it:
  // asked for ground in Gennep, Nijmegen, Venlo or Enschede, North
  // Rhine-Westphalia and Lower Saxony each answer the same 667-byte sheet of
  // pure 255,255,255 that the no-data key already removes. So over the
  // Netherlands PDOK still shows, and over Germany the German state wins.
  // Wallonia over IGN and under the Dutch and the Flemish, white outside.
  viewer.imageryLayers.add(wallonianLayer());
  viewer.imageryLayers.add(dutchAerialLayer());
  viewer.imageryLayers.add(flemishLayer());
  // Germany is thirteen services rather than one, and they go on before the
  // Alpine layers because Bavaria's bounding box runs into Austria's and
  // Baden-Württemberg's into Switzerland's, where the finer imagery wins.
  for (const layer of germanLayers()) viewer.imageryLayers.add(layer);
  viewer.imageryLayers.add(austrianLayer());
  viewer.imageryLayers.add(southTyrolLayer());
  viewer.imageryLayers.add(swissLayer());
  // These answer nothing at all outside their own ground, so they can lie on
  // top of the neighbours whose boxes they share.
  viewer.imageryLayers.add(czechLayer());
  // White past its border, which is keyed out: over Italy's and Austria's boxes.
  viewer.imageryLayers.add(slovenianLayer());
  viewer.imageryLayers.add(polishLayer());
  viewer.imageryLayers.add(estonianLayer());
  viewer.imageryLayers.add(japaneseLayer());
  // Quebec under NAIP: along the 45th parallel the American photograph wins.
  viewer.imageryLayers.add(quebecLayer());
  // USGS's tile cache first, NAIP's slow exports over it for the last two
  // levels: a photograph of the US in a second, sharpened when NAIP arrives.
  for (const layer of usCachedLayers()) viewer.imageryLayers.add(layer);
  viewer.imageryLayers.add(usLayer());
  // Every photograph, and each that comes later, asks the ground's shader the
  // same questions from the first frame on, so the programs compiled behind
  // the loading screen are the ones the flight keeps (see sky.js).
  steadyGround(viewer.imageryLayers);
  // Cesium limits itself to six requests per host, which is an HTTP/1 rule.
  // Every service we use speaks HTTP/2, where a dozen streams share a single
  // connection — so the tiles arrive in half the wall-clock time at no extra
  // cost to the server. Twelve rather than thirty: these are public services.
  RequestScheduler.maximumRequestsPerServer = 12;
  scene.globe.depthTestAgainstTerrain = true;
  scene.globe.enableLighting = false;
  // Off, and said once, here, so that the ground's programs are made once:
  // below 3,600 km it draws nothing (see `steadyHaze` in sky.js).
  steadyHaze(scene.globe);
  // Detail is set per frame in main.js: sharp near the ground, relaxed at
  // height, because the tile count grows with the square of this number and
  // nobody can see 20 cm orthophotography from eight kilometres up.
  scene.globe.maximumScreenSpaceError = 1.5;
  // A cockpit sees many levels at once, from the nose to the horizon.
  // At Cesium's default of 20, a whole subtree can lose its place in
  // the load queue while its coarse parent is fetched instead. Keep
  // nearby children queued without raising the per-host request cap.
  scene.globe.loadingDescendantLimit = 48;
  // Flying a circuit should not re-download the field you just took off from.
  // A tile is a few hundred kB at most; a thousand of them is a fair trade on
  // a desktop, a quarter of that on a phone.
  scene.globe.tileCacheSize = phone ? 250 : 1000;
  scene.fog.enabled = true;
  scene.fog.density = 0.00012;
  // Distance is where the tile budget goes. Cesium already relaxes detail into
  // the fog; doubling the factor relaxes it further, and in a cockpit at speed
  // the far field is a blur of haze anyway.
  scene.fog.screenSpaceErrorFactor = 4;
  scene.skyAtmosphere.show = true;
  // No stars until it is getting dark: Cesium fetches its star map on the
  // first frame, and a flight that starts in the morning never sees it.
  // Here, before that frame; sky.js knows where the sun is and lets them out.
  holdStars(scene);
  scene.screenSpaceCameraController.enableCollisionDetection = false;
  scene.msaaSamples = ratio > 1 ? 2 : 4;
  scene.postProcessStages.fxaa.enabled = ratio <= 1;
  // Off by default: it is a judgement about how a picture should look, and
  // that is the pilot's to make on their own screen. ?sharpen=0.6 is a good
  // place to start, 0 is what you get without it.
  const sharpen = Math.min(Number(params.get('sharpen')) || 0, 2);
  if (sharpen > 0) {
    scene.postProcessStages.add(
      new PostProcessStage({ name: 'fly_sharpen', uniforms: { amount: sharpen }, fragmentShader: SHARPEN }),
    );
  }
  viewer.clock.currentTime = JulianDate.fromIso8601(time);
  viewer.cesiumWidget.creditContainer.classList.add('fly-credits');
  viewer.camera.frustum.fov = (75 * Math.PI) / 180;

  return { viewer, scene, terrain };
}
