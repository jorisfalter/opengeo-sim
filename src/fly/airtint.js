// What the air does to the colour of everything in it.
//
// Reported by Joris after a morning's flying: Rome at one degree, clear and
// early, and the picture felt neutral — while Brussels in freezing fog read
// as Brussels in freezing fog at a glance. Mist works and cold does not.
//
// That is a real gap and not a small one. Half of what tells a person what
// kind of day they are looking at is colour, before they have read a single
// shape: a cold clear morning is blue and hard-edged, a warm humid afternoon
// is golden and soft, and nothing in this simulator knew the difference
// because nothing in it had ever been told the temperature.
//
// Three candidate effects were offered and two are turned down here, which
// is worth writing down so they are not proposed again:
//
//   - **Frost on the grass** cannot be done honestly. The ground is an
//     orthophoto and nothing in this program knows which pixel is grass and
//     which is a ploughed field or a car park, so a frost tint is a tint on
//     all of Lazio.
//   - **Sun flare** is a thing that happens to a lens, not to the weather.
//     It belongs in optics.js behind ?film= if it belongs anywhere.
//   - **Colour temperature** is the one that is real. It is also the one
//     with a measurable answer: the ratio of red to blue in the frame.
//
// The physics, kept honest. On a cold clear day the air is dry, there is
// little water vapour and little aerosol, Rayleigh scattering dominates, and
// what reaches you from the sky is strongly blue while the distances stay
// sharp. Warm humid air carries far more and larger particles, Mie
// scattering takes over, which is nearly wavelength-independent — so the sky
// pales towards white, the distance goes milky, and the direct sun reddens.
// Dew point is the measurement that separates the two, because the spread
// between temperature and dew point *is* how far the air is from saturated.
//
// And a low sun is warm whatever the weather: the light has come through
// enough atmosphere that most of the blue has been scattered out of it. That
// is why the golden hour is golden, and it does not care what the
// thermometer says.
//
// Nothing here rotates a hue. Shifting the hue of an orthophoto is how you
// get purple grass; the levers are saturation, gamma, and the colour of the
// atmosphere itself, which is where the effect actually lives.

const clamp01 = (value) => Math.min(1, Math.max(0, value));
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

// Below this it is a cold day whatever else is true; above it, a warm one.
export const COLD_C = 2;
export const WARM_C = 24;
// The spread between temperature and dew point at which the air counts as
// dry. Twelve degrees is a clear winter morning; two is fog forming.
export const DRY_SPREAD_C = 12;
// The sun elevation below which the light is on its way to golden.
export const LOW_SUN_DEG = 12;

/**
 * How warm the light is, and what that does to the picture.
 *
 * Pure arithmetic on the observation, so it can be checked in Node.
 *
 * @param {{tempC?: number|null, dewC?: number|null, sunDeg?: number,
 *          night?: number, visibilityM?: number}|null} air
 */
export function tintOf(air) {
  const flat = {
    warmth: 0, damp: 0, saturation: 1, gamma: 1, skySaturation: 0, skyHue: 0, skyBrightness: 0,
  };
  if (!air) return flat;
  const night = clamp01(air.night ?? 0);
  // After dark there is no sunlight to have a colour. What is left is lamps,
  // and lights.js and nightscape.js already say what colour those are.
  if (night >= 1) return flat;

  const tempC = Number.isFinite(air.tempC) ? air.tempC : null;
  const dewC = Number.isFinite(air.dewC) ? air.dewC : null;
  if (tempC === null) return flat;

  // Warm from the thermometer, and warmer still from a low sun.
  const heat = clamp01((tempC - COLD_C) / (WARM_C - COLD_C));
  const sunDeg = Number.isFinite(air.sunDeg) ? air.sunDeg : 45;
  const low = clamp01((LOW_SUN_DEG - sunDeg) / LOW_SUN_DEG);
  const warmth = clamp01(Math.max(heat, low * 0.85));

  // Damp from the spread. Without a dew point, read it off the visibility
  // instead: what makes the air hard to see through is the same water.
  const damp = dewC === null
    ? clamp01(1 - (air.visibilityM ?? 40000) / 30000)
    : clamp01(1 - (tempC - dewC) / DRY_SPREAD_C);

  // Day is the amount of all this that applies at all: it fades out through
  // dusk rather than switching off at it.
  const day = 1 - night;

  return {
    warmth,
    damp,
    // Cold dry air is clean and a touch austere; warm damp air is not.
    // Small numbers: this is a shift in how a picture feels, and anything
    // big enough to notice as an effect is too big.
    // Measured and then halved. The first setting moved the ground from
    // olive to dark green between a cold morning and a warm afternoon,
    // which does not read as a different day: it reads as a different
    // country. What changes with the weather is the light, and most of that
    // belongs in the sky below — the ground only has to agree with it.
    saturation: 1 + day * (0.05 * warmth - 0.045 * (1 - warmth) * (1 - damp)),
    gamma: 1 + day * (0.03 * (1 - warmth) - 0.025 * damp),
    // The sky is where most of it lives. Dry cold air is a deep saturated
    // blue; humid warm air is pale and milky, which is Mie scattering
    // carrying every wavelength equally.
    skySaturation: clamp(day * (0.35 * (1 - damp) * (1 - warmth) - 0.45 * damp), -1, 1),
    skyBrightness: clamp(day * (0.16 * damp - 0.07 * (1 - damp) * (1 - warmth)), -1, 1),
    // And a hue shift that only ever touches the atmosphere, never the
    // ground: a hair towards blue when it is cold and dry, a hair the other
    // way when the sun is low.
    skyHue: clamp(day * (0.03 * (1 - warmth) * (1 - damp) - 0.05 * warmth), -0.2, 0.2),
  };
}

/** Whether two tints differ enough to be worth writing to every layer. */
export function tintMoved(a, b) {
  if (!a || !b) return true;
  return Math.abs(a.saturation - b.saturation) > 0.004
    || Math.abs(a.gamma - b.gamma) > 0.004
    || Math.abs(a.skySaturation - b.skySaturation) > 0.01
    || Math.abs(a.skyBrightness - b.skyBrightness) > 0.01
    || Math.abs(a.skyHue - b.skyHue) > 0.004;
}
