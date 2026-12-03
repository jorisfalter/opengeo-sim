// The city, seen from above, at night.
//
// Below two thousand feet a town is a thousand street lamps, and
// nightscape.js puts them there one by one. Above it that stops working:
// the lamps of a whole conurbation are hundreds of thousands of points, and
// at that range each one is a hundredth of a pixel anyway. What you are
// actually looking at from ten thousand feet is not lamps. It is the glow
// they make together, and a satellite has already photographed that.
//
// NASA's Black Marble is the whole earth at night, assembled from the VIIRS
// day/night band on Suomi NPP — the instrument sensitive enough to see a
// single fishing boat. NASA serves it through GIBS as plain web-mercator
// tiles with no key and no registration, which is why this file is twenty
// lines of configuration and not a data pipeline.
//
// What it costs: the finest tile is level 8, about 600 m per pixel at the
// equator. That is a street map of nothing — from a thousand feet it is an
// orange smear over the aerodrome. So it fades in with height, and hands
// over to the real lamps on the way down. The seam between the two is the
// only part of this worth measuring, and scripts/shot.mjs is how.
//
// The imagery is dated 2016. Cities have grown since; this is a portrait of
// a night, not of tonight. At the altitude where you can see it at all, that
// is a difference nobody can point at.
import {
  Color,
  ImageryLayer,
  UrlTemplateImageryProvider,
  WebMercatorTilingScheme,
} from 'cesium';

// The WMTS resource template from the GIBS capabilities document, with the
// time dimension pinned to the composite NASA publishes as the default.
// TileRow/TileCol are top-left origin, which is what Cesium's {y}/{x} are.
const TILES = 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_Black_Marble'
  + '/default/2016-01-01/GoogleMapsCompatible_Level8/{z}/{y}/{x}.png';
const MAX_LEVEL = 8;

// The unlit background of the imagery is not black: it is the deep blue-grey
// of moonlit land, measured off a tile over Nevada at rgb(27, 25, 51). Keyed
// out, so that what is left over the aerodrome is the light and not a sheet
// of navy laid over the photograph.
const UNLIT = Color.fromCssColorString('#1b1933');
const UNLIT_TOLERANCE = 0.18;

// Where the hand-over happens, in metres above the ground. Nothing at all on
// short final, where the street lamps are doing the work and a 600 m pixel
// would be a stain; everything by three thousand feet, where the lamps have
// shrunk to nothing and the glow is all there is.
const FADE_FROM_M = 250;
const FADE_TO_M = 850;
// A quarter, and arrived at by looking. At 0.85 Las Vegas from ten thousand
// feet was a white blaze across half the windscreen; at 0.4 it was a cream
// blob lying in the valley. At 0.25 it is what it should be — a warm glow
// over the basin that says a city is there, without claiming to show it.
// That is the honest limit of a 600 m pixel seen edge-on: it ends "the
// ground is pitch black", and it does not make a city. Drawing the lights
// *as lamps*, sampled out of these tiles at build time, is the version that
// would — and is a job for a baker, not for an imagery layer.
const MAX_ALPHA = 0.25;

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

/**
 * The night-lights layer, laid over the daytime photography.
 *
 * On top of everything else, because the photograph underneath is opaque: a
 * city has to be painted over the ground, not mixed into it. By day its
 * opacity is zero and it is switched off entirely, so it costs nothing and
 * fetches nothing.
 */
export function createNightglow(viewer) {
  const layer = new ImageryLayer(
    new UrlTemplateImageryProvider({
      url: TILES,
      maximumLevel: MAX_LEVEL,
      tilingScheme: new WebMercatorTilingScheme(),
      credit: 'Night lights: NASA EOSDIS GIBS, Suomi NPP VIIRS',
    }),
    {
      colorToAlpha: UNLIT,
      colorToAlphaThreshold: UNLIT_TOLERANCE,
      // Left at its own exposure. The first attempt lifted it by half and
      // laid it on at 0.85, and Las Vegas from ten thousand feet came out as
      // a white blaze filling half the windscreen — the city centre is
      // already saturated in the source tile, so any lift at all burns it
      // out. What a city looks like from up there is mostly dark with a few
      // bright veins, and that is what the photograph already is.
      brightness: 1,
      // Contrast, not brightness, is the knob this wants. The centre of a
      // big city is already saturated in the source tile and cannot be made
      // brighter; what can be done is to push the suburbs down, so that what
      // is left reads as bright veins in a dark valley rather than as one
      // luminous blob lying on the ground.
      contrast: 1.7,
      alpha: 0,
      show: false,
    },
  );
  // sky.js dims every imagery layer towards night by turning its brightness
  // down. This one is already a night photograph: dimming it is the one way
  // to make city lights invisible at exactly the moment they are wanted.
  layer.unlit = true;
  viewer.imageryLayers.add(layer);

  let alpha = 0;
  let enabled = true;

  return {
    get enabled() {
      return enabled;
    },
    /** The opacity in use, for the checks in scripts/. */
    get alpha() {
      return Math.round(alpha * 100) / 100;
    },

    toggle() {
      enabled = !enabled;
      if (!enabled) {
        alpha = 0;
        layer.alpha = 0;
        layer.show = false;
      }
      return enabled;
    },

    /**
     * @param {number} night   0 by day, 1 after the end of civil twilight
     * @param {number} heightM metres above the ground, not above the sea
     */
    update(night, heightM) {
      if (!enabled) return;
      const up = clamp((heightM - FADE_FROM_M) / (FADE_TO_M - FADE_FROM_M), 0, 1);
      alpha = night * up * MAX_ALPHA;
      // Below a hundredth the layer is invisible and still being fetched, so
      // it goes off rather than down.
      const on = alpha > 0.01;
      layer.show = on;
      layer.alpha = on ? alpha : 0;
    },

    destroy() {
      viewer.imageryLayers.remove(layer, true);
    },
  };
}
