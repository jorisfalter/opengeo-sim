// Whether the aeroplane chosen in the start menu can leave from a field.
//
// The menu offered every hand-picked field to every aeroplane. Most of them
// are short: an A380 could be put on Courchevel's 537 m, and the first a
// visitor heard of it was the end of the runway going by.
//
// This is a statement about a runway, not a rule: the field can still be
// chosen. It is not `minRunwayFt` either. That one has the climb to screen
// height and a margin in it, because the dice should only offer fields that
// go well; "too short" is only said where the wheels are still down at the end.
//
// Arithmetic and words only, so scripts/test-dice.mjs can hold it on paper.
const FT = 0.3048;

// The air gets thinner: measured in the flight model at 1,000 and 2,000 m, the
// run grows by 15 to 23% per 1,000 m, depending on the aeroplane.
const PER_KM = 0.2;
// Grass and gravel roll heavier: 544 m against 506 for the PC-24.
const SOFT = 1.08;

/** The runway a take-off uses up, in metres, from where `startFrom` puts it. */
export function runwayNeeded(type, { lengthM, elevationFt = 0, soft = false }) {
  const km = Math.max(0, ((elevationFt ?? 0) * FT) / 1000);
  // `startFrom` does not stand on the very end of the strip.
  const inset = Math.min(90, Math.max(30, lengthM * 0.05));
  return type.liftOffM * (1 + PER_KM * km) * (soft ? SOFT : 1) + inset;
}

const called = (type) => (type.id === 'concorde' ? type.label : `the ${type.label}`);

/**
 * What is wrong with this field for this aeroplane, in words for a visitor,
 * or '' when nothing is, or when the index does not know enough to say so.
 *
 * `downhill` is a start at the top of a sloping altiport. The slope is what
 * gets the light jet off there and the figures here are for level ground, so
 * nothing is said of an aeroplane that is built for such strips.
 */
export function runwayTrouble(type, field, { downhill = false } = {}) {
  if (downhill && type.unpaved) return '';
  const strips = (field?.runways ?? []).filter((r) => r.lengthFt > 0 && (r.surface === 'hard' || r.surface === 'soft'));
  if (!strips.length) return '';
  const firm = strips.filter((r) => type.unpaved || r.surface === 'hard');
  if (!firm.length) return `Grass or gravel: ${called(type)} needs a paved runway`;
  let least = Infinity;
  for (const r of firm) {
    const lengthM = r.lengthFt * FT;
    const need = runwayNeeded(type, { lengthM, elevationFt: field.elevationFt, soft: r.surface === 'soft' });
    if (lengthM >= need) return '';
    least = Math.min(least, need);
  }
  const metres = (Math.ceil(least / 50) * 50).toLocaleString('en-US');
  return `Too short for ${called(type)}: it needs about ${metres} m here`;
}
