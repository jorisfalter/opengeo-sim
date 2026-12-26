// Fixed steps for the flight model, uneven frames for the screen.
//
// The model takes steps of a hundred-and-twentieth of a second. A frame is
// rarely a whole number of those, and the difference used to be rounded away:
// at thirty-odd frames a second, each a little longer or shorter than the
// last, an aeroplane rolling at a steady eight metres a second was drawn
// going seven one frame and nine the next, and that is a taxiway that
// judders. Reported by Joris at Brussels, 2026-12-26.
//
// So the time left over is owed to the next frame, and the aeroplane is drawn
// on by that part of a step, along the way it was moving. With nothing owed
// the numbers are the model's own.

const POSE = ['lat', 'lon', 'alt', 'agl', 'heading', 'pitch', 'bank'];
const copy = (from, into = {}) => {
  for (const key of POSE) into[key] = from[key];
  return into;
};

export function createPace(step, most) {
  let owed = 0;
  let before = null; // the model's pose one step ago
  let exact = null; // and now, without what is drawn ahead

  return {
    get owed() { return owed; },
    /** `once` takes one step and updates `a`; it returns false when it cannot. */
    run(a, dt, once) {
      // Back to the model's own numbers before anything reckons with them.
      if (exact) copy(exact, a);
      owed = Math.min(owed + dt, most * step);
      const steps = Math.floor(owed / step + 1e-6);
      owed = Math.max(0, owed - steps * step);
      for (let i = 0; i < steps; i += 1) {
        before = copy(a, before ?? {});
        if (!once()) break;
      }
      exact = copy(a, exact ?? {});
      const part = owed / step;
      if (!(part > 1e-3) || !before) return;
      for (const key of POSE) {
        let change = exact[key] - before[key];
        if (key === 'heading') change = Math.atan2(Math.sin(change), Math.cos(change));
        a[key] = exact[key] + change * part;
      }
    },
    /** After being put somewhere: no time owed and no motion to carry on. */
    settle() {
      owed = 0;
      before = null;
      exact = null;
    },
  };
}
