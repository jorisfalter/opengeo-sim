// Weather you can see: visibility, cloud, and the gloom under a deck.
//
// The observation has carried all of this since the weather went in — cloud
// layers with their bases, visibility in metres, a flight category — and all
// of it was text in a panel. The sky was the same blue at Schiphol in 2,000 m
// of mist as it was over the Alps on a clear morning, which makes the
// instrument approach a formality and the approach lighting next door
// pointless. So:
//
// - **Visibility** is a post-processing pass over the whole frame, keyed on
//   the depth buffer. Not `scene.fog`, which only touches the globe: an
//   aeroplane, a cloud and a runway light are all in the fog too, and fog
//   that stops at the terrain looks like a bug rather than like weather.
//   The curve is Koschmieder's — contrast falls to 5% at the reported
//   visibility, which is the definition of the number.
// - **Cloud** is Cesium's own `CloudCollection`, which draws procedural
//   cumulus billboards, with a flat deck under a broken or overcast layer
//   because at eight oktas what you see from below is a ceiling and not a
//   collection of individual clouds.
// - **Gloom**, because underneath an overcast the ground is darker, and
//   that is half of what an overcast *looks* like. It is one multiply in the
//   same shader.
//
// Flying into a layer whites the world out, which is the one thing about
// cloud that matters to a pilot: inside it the visibility is a few tens of
// metres and every instrument you have just became the only thing you have.
import {
  Cartesian2,
  Cartesian3,
  CloudCollection,
  Color,
  Material,
  Rectangle,
  RectangleGeometry,
  GeometryInstance,
  MaterialAppearance,
  Primitive,
} from 'cesium';

const M = 111320;
const FT = 0.3048;

// Why the fog is Cesium's own and not a shader of ours.
//
// The first version of this was a post-processing pass: read the depth
// buffer, work out how far away every pixel is, and mix it towards the fog
// colour by Koschmieder's law. That is the right way to do it and it cannot
// be done here. Measured, with ?fogdebug on a build that rendered the depth
// straight to the screen: this scene runs a near plane at 0.1 m and a far
// plane at ten million kilometres, so a conventional window depth for ground
// three kilometres away is 0.99997 — the depth texture reads a flat 1.0
// across the whole image, and there is nothing left in a 32-bit float to
// reconstruct a distance from. Cesium draws with a logarithmic depth buffer
// for exactly that reason, and `czm_readDepth` hands a post-process stage
// the value already converted back to that unusable conventional depth.
//
// So the fog is `scene.fog`, which runs inside the globe's own shader where
// the distance is still in hand. What that costs is that the fog is on the
// terrain and not on the aeroplane, the clouds or the runway lights. What it
// buys is a fog that is correct at every distance instead of one that is
// white everywhere.
//
// The density is the honest conversion rather than a knob that was twiddled:
// Cesium's fog is 1 − exp(−(density·distance)²), and Koschmieder's law puts
// the contrast threshold at 5%, so density = sqrt(3)/visibility.
const FOG_K = 1.7320508;

// What this file calls a layer, from what a METAR calls one. Thickness is not
// reported anywhere — a METAR gives bases and nothing else — so it is assumed,
// and said out loud here rather than hidden in the drawing code.
const THICKNESS = { FEW: 250, SCT: 300, BKN: 500, OVC: 600 };
const DENSITY = { FEW: 0.10, SCT: 0.28, BKN: 0.55, OVC: 0.80 };
// How many billboards a layer gets at full density, over a 24 km circle.
const CLOUDS = 150;
const SPREAD = 24000;
// Past this the deck is drawn as a sheet instead of as individual clouds.
const SHEET_FROM = 0.5;
const DECK_KM = 90;
// How far the aeroplane may move before the clouds are laid out again.
const RELAY_M = 6000;

const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, value));

/** A repeatable scatter, so the clouds do not jump about when they are relaid. */
function scatter(seed, count) {
  const out = [];
  let state = seed >>> 0;
  const next = () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
  for (let i = 0; i < count; i += 1) {
    // Square root of a uniform gives an even density over the disc rather
    // than a crowd in the middle.
    const r = Math.sqrt(next()) * SPREAD;
    const a = next() * Math.PI * 2;
    out.push({
      x: Math.cos(a) * r,
      y: Math.sin(a) * r,
      up: (next() - 0.5) * 120,
      size: 0.6 + next() * 0.9,
      slice: 0.3 + next() * 0.4,
    });
  }
  return out;
}

export function createSky(viewer) {
  const scene = viewer.scene;
  const clouds = scene.primitives.add(new CloudCollection({ noiseDetail: 16 }));
  // What the scene looked like before the weather touched it, so that
  // switching the sky off puts back exactly that and not an approximation
  // of it.
  const clear = {
    density: scene.fog.density,
    minimumBrightness: scene.fog.minimumBrightness,
    saturation: scene.skyAtmosphere.saturationShift,
    brightness: scene.skyAtmosphere.brightnessShift,
    globeSaturation: scene.globe.atmosphereSaturationShift,
    globeBrightness: scene.globe.atmosphereBrightnessShift,
  };
  const setGloom = (value) => {
    for (let i = 0; i < viewer.imageryLayers.length; i += 1) {
      viewer.imageryLayers.get(i).brightness = value;
    }
  };

  let decks = [];
  let laidAt = null;
  let shape = '';
  let enabled = true;
  let state = { visibility: 60000, ceilingFt: null, inCloud: false, layers: 0 };

  const dropDecks = () => {
    for (const deck of decks) scene.primitives.remove(deck);
    decks = [];
  };

  /** A flat sheet at `height`, big enough to be a ceiling rather than a lid. */
  function sheet(centre, height, alpha) {
    const halfLat = (DECK_KM * 1000) / 2 / M;
    const halfLon = halfLat / Math.cos(centre.lat * (Math.PI / 180));
    const geometry = new RectangleGeometry({
      rectangle: Rectangle.fromDegrees(
        centre.lon - halfLon,
        centre.lat - halfLat,
        centre.lon + halfLon,
        centre.lat + halfLat,
      ),
      height,
      vertexFormat: MaterialAppearance.MaterialSupport.TEXTURED.vertexFormat,
    });
    const primitive = new Primitive({
      geometryInstances: new GeometryInstance({ geometry }),
      appearance: new MaterialAppearance({
        material: Material.fromType('Color', {
          color: new Color(0.94, 0.95, 0.97, alpha),
        }),
        translucent: true,
        // Seen from both sides: from underneath it is the ceiling, from on
        // top it is the floor you are flying over.
        faceForward: false,
        closed: false,
      }),
      asynchronous: false,
    });
    return scene.primitives.add(primitive);
  }

  /**
   * Lays the cloud out around a point. Called when the layers change or when
   * the aeroplane has moved far enough that the edge of the scatter would
   * otherwise come into view.
   */
  function lay(centre, layers) {
    clouds.removeAll();
    dropDecks();
    laidAt = centre;
    const scale = Math.cos(centre.lat * (Math.PI / 180));
    layers.forEach((layer, index) => {
      const density = DENSITY[layer.cover] ?? 0.2;
      if (density >= SHEET_FROM) {
        decks.push(sheet(centre, layer.height + THICKNESS[layer.cover] * 0.35, density * 0.95));
      }
      // A layer that has a sheet needs only a handful of billboards for
      // texture along its edge; a hundred and fifty of them behind an
      // opaque ceiling is three hundred quads nobody can see.
      const count = density >= SHEET_FROM ? 50 : Math.round(CLOUDS * (density / SHEET_FROM));
      for (const spot of scatter(0x9e37 + index * 977, count)) {
        clouds.add({
          position: Cartesian3.fromDegrees(
            centre.lon + spot.x / (M * scale),
            centre.lat + spot.y / M,
            layer.height + spot.up,
          ),
          scale: new Cartesian2(1800 * spot.size, 900 * spot.size),
          maximumSize: new Cartesian3(900 * spot.size, 420 * spot.size, 900 * spot.size),
          slice: spot.slice,
          brightness: 1.0,
        });
      }
    });
  }

  return {
    get enabled() {
      return enabled;
    },
    /** What the sky is doing, for the glass and for the checks in scripts/. */
    get state() {
      return state;
    },

    toggle(on) {
      enabled = on ?? !enabled;
      if (!enabled) {
        clouds.removeAll();
        dropDecks();
        shape = '';
        laidAt = null;
        scene.fog.density = clear.density;
        scene.fog.minimumBrightness = clear.minimumBrightness;
        scene.skyAtmosphere.saturationShift = clear.saturation;
        scene.skyAtmosphere.brightnessShift = clear.brightness;
        scene.globe.atmosphereSaturationShift = clear.globeSaturation;
        scene.globe.atmosphereBrightnessShift = clear.globeBrightness;
        setGloom(1);
      }
      return enabled;
    },

    /**
     * @param {object|null} report   the observation, or null for clear air
     * @param {object} aircraft
     * @param {(ft: number) => number} heightOf  feet above the field to metres
     *                                           above the ellipsoid
     */
    update(report, aircraft, heightOf) {
      if (!enabled) return;
      const layers = (report?.cloudsFt ?? [])
        .filter((layer) => THICKNESS[layer.cover] && layer.baseFt > 0)
        .slice(0, 3)
        .map((layer) => ({
          cover: layer.cover,
          baseFt: layer.baseFt,
          height: heightOf(layer.baseFt),
        }));
      // A model report has a cover word and no base, which is honest about
      // what it knows: a cloud cover percentage is not a ceiling. It gets a
      // deck at a plausible height and the panel says where the number came
      // from.
      if (!layers.length && report?.cover && THICKNESS[report.cover]) {
        layers.push({ cover: report.cover, baseFt: 4000, height: heightOf(4000), guessed: true });
      }

      const here = { lat: aircraft.lat, lon: aircraft.lon };
      const want = layers.map((layer) => `${layer.cover}${Math.round(layer.baseFt)}`).join(',');
      const moved =
        !laidAt ||
        Math.hypot((laidAt.lat - here.lat) * M, (laidAt.lon - here.lon) * M * Math.cos(here.lat * (Math.PI / 180))) >
          RELAY_M;
      if (want !== shape || moved) {
        shape = want;
        lay(here, layers);
      }

      // Inside a layer, or under one.
      let inCloud = false;
      let under = 0;
      let ceilingFt = null;
      for (const layer of layers) {
        const top = layer.height + THICKNESS[layer.cover];
        if (aircraft.alt > layer.height - 30 && aircraft.alt < top) inCloud = true;
        if (aircraft.alt < layer.height) {
          under = Math.max(under, DENSITY[layer.cover] ?? 0);
          if ((DENSITY[layer.cover] ?? 0) >= SHEET_FROM && ceilingFt === null) ceilingFt = layer.baseFt;
        }
      }

      // Visibility. The reported figure is the one on the ground; above the
      // haze layer the air is usually clearer, so it is relaxed with height —
      // except inside cloud, where it is sixty metres whatever the ground
      // says.
      // "6 miles or more" is turned into forty kilometres where it is
      // parsed, in weather.js, because that is where it is known to be a
      // floor rather than a measurement. Everything here is a number.
      const raw = report?.visM ?? null;
      const reported = raw;
      const agl = (aircraft.agl ?? 1000) / 1;
      const lift = clamp(1 + agl / 900, 1, 6);
      const base = reported === null ? 40000 : clamp(reported * lift, 60, 60000);
      const visibility = inCloud ? 60 : base;
      const mist = clamp(1 - visibility / 14000, 0, 1);
      scene.fog.density = clamp(FOG_K / visibility, 2e-5, 0.03);
      // How dark the fog may get, for a globe that is lit. This one is not —
      // `enableLighting` is off in scene.js — so this never reaches the
      // shader; it is kept so that turning the sun on later does not also
      // turn the fog to night. The line that does the work on an unlit globe
      // is the pair of atmosphere shifts below.
      scene.fog.minimumBrightness = 0.7;
      // The sky loses its blue before it loses its brightness, which is what
      // a misty day looks like from the ground up.
      scene.skyAtmosphere.saturationShift = -0.95 * (inCloud ? 1 : mist);
      scene.skyAtmosphere.brightnessShift = 0.45 * (inCloud ? 1 : mist);
      // And the same two numbers again, on the globe, because that is where
      // the fog's own colour comes from.
      //
      // This is the one line that makes fog look like fog. Cesium does not
      // have a fog colour you can set: inside the globe's shader the fog is
      // painted in `groundAtmosphereColor`, the Rayleigh and Mie scattering
      // worked out for where the camera is. Five hundred metres above a field
      // that colour is a dark, saturated blue — correct for an atmosphere
      // seen from inside it, and nothing at all like mist. So at `density
      // = sqrt(3)/60`, which is what being inside a cloud comes to, the
      // terrain was replaced not by a white-out but by a navy-out: a black
      // landscape with the cloud billboards still white on top of it, which
      // is what was reported from a flight out of Périgueux.
      //
      // `scene.fog.minimumBrightness` is the knob that looks like it should
      // fix this, and it is the reason it went unnoticed for so long. It only
      // does anything in the branch guarded by `ENABLE_VERTEX_LIGHTING` or
      // `ENABLE_DAYNIGHT_SHADING`, and this globe is drawn unlit — so the 0.7
      // set above has never once been read. The shifts below are read, by the
      // same `czm_applyHSBShift` the sky atmosphere uses: take the blue out,
      // put the light in, and the fog is the colour fog is.
      scene.globe.atmosphereSaturationShift = -1 * (inCloud ? 1 : mist);
      scene.globe.atmosphereBrightnessShift = 0.75 * (inCloud ? 1 : mist);
      // Under an overcast the ground loses about a quarter of its light, and
      // the only lamp in this scene that can be turned down is the imagery
      // itself: the globe is drawn unlit, so there is no sun to dim.
      setGloom(inCloud ? 1.15 : 1 - under * 0.28);

      state = {
        visibility: Math.round(visibility),
        reportedM: raw,
        ceilingFt,
        inCloud,
        layers: layers.length,
        clouds: clouds.length,
      };
    },

    destroy() {
      scene.primitives.remove(clouds);
      dropDecks();
      setGloom(1);
    },
  };
}
