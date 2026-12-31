// Which of the other aeroplanes have propellers, and how big they are.
//
// Every airliner used to be drawn as the one twin-jet, an ATR as a jet at four
// fifths and a Metroliner at full size, and three files each had a list of
// their own of what a turboprop is: one knew a Jetstream, another did not, so
// it flew 460 knots at FL330. One flight in nine is a turboprop, and at three
// airline fields in ten (the Norwegian coast, the Hebrides, the islands of
// Greece and Indonesia) they are most of what comes. This is the one list.
//
// No Cesium, so movements.js and aerodrome.js can be tested without it.

/** public/fly/props/, at scale 1: what scripts/build-liners.mjs makes. */
export const PROP = Object.freeze({ span: 27.04, length: 27.2, wheels: 2.15, radius: 22.3, schemes: 4 });

// IATA type codes, by span against that model's 27 m. One shape for them all:
// a Saab or a Beech has its wing low, and is still far nearer to this than to a jet.
const SCALES = [
  [/^(AT7|ATR|DH4|DH7|F50|ATP|A40|I14|AN|YN7)/, 1], // ATR 72, Dash 8-400, Fokker 50, Antonov 24
  [/^(AT|DH[1238]|S20)/, 0.93], // ATR 42, Dash 8-100 to -300, Saab 2000
  [/^(SF3|EM2|D38|SH|DH|L4T|CS2)/, 0.76], // Saab 340, Brasilia, Dornier 328, Twin Otter, Let 410
  [/^(BE|J[1-4]|JS|SWM|SW[2-4]|D28|YN2|EMB|BN|PL2)/, 0.62], // Beech 1900, Jetstream, Metroliner, Islander
];

/** How big the propeller airliner is drawn for this type, or 0 for one without propellers (or with its own model: Cessna, Piper). */
export function propScale(type) {
  const t = String(type ?? '');
  return SCALES.find(([codes]) => codes.test(t))?.[1] ?? 0;
}

/** The scales that show and hide a node of a model: hidden is a millimetre, inside the fuselage. */
export const SHOWN = Object.freeze({ x: 1, y: 1, z: 1 });
export const HIDDEN = Object.freeze({ x: 0.001, y: 0.001, z: 0.001 });

/**
 * Heading, pitch and roll of an aeroplane, turned into the three angles
 * Cesium's `HeadingPitchRoll` has to be given to draw one of our models that
 * way; written on `into`, all in radians.
 *
 * The models have their nose at -Z, and Cesium takes a glTF's front to be +Z
 * and lays that along the x axis, which at heading 0 points east. So the nose
 * came out a quarter turn left of the heading: every other aeroplane, on the
 * ground and in the air, went sideways. A quarter turn more puts it right,
 * and since the nose is then at the far end of the axis that pitch lifts and
 * roll turns about, both of those the other way round.
 */
export function noseFirst(heading, pitch = 0, roll = 0, into = {}) {
  into.heading = heading + Math.PI / 2;
  into.pitch = -pitch;
  into.roll = -roll;
  return into;
}
