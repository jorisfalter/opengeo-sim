// The first take-off, one step at a time.
//
// A new visitor used to be told how to leave the ground in a single line —
// "Brake off with B, throttle up with W, rotate at 95 kt" — that stood for
// 2.2 seconds while the picture was still arriving, and then never again.
// On a phone it named two keys the phone does not have. Measured on a
// 844 × 390 touch screen: on at 6.0 s, gone at 8.2 s.
//
// So the line stays until the thing it asks for has been done, then asks for
// the next one, in the words of whatever the visitor is holding: a keyboard,
// a thumb or a gamepad. The control it names is ringed, because "tap Brake"
// is only an instruction once you have found the button.
//
// The top half of this file is arithmetic and words, with no document in it,
// so `scripts/test-coach.mjs` can walk a take-off through it on paper.

/**
 * The steps, in the order an aeroplane is taken off the ground. 'climb' asks
 * for nothing: it is the wait until there is speed enough for 'flaps'.
 */
export const STAGES = ['brake', 'power', 'rotate', 'gear', 'climb', 'flaps', 'done'];

// Enough lever to call it take-off power. Not 1: a touch slider let go a
// finger's width from the top is still a take-off, and so is a trigger.
const POWER_SET = 0.8;
// Below this the visitor has taken the power off again and needs telling.
const POWER_LOST = 0.4;
// Clear of the runway, in metres. The wheels leave before this, but a bounce
// is not a climb and "gear up" said during one is bad advice.
const AIRBORNE_M = 12;
// When the flaps may come in: at this much of the speed they may be out at, and
// this high. Asked for straight after the gear, at climb-out speed, it left the
// A380 sinking at 1,300 ft/min; never asked for, the first level flight ran
// into a red FLAP SPEED that nothing had explained. A thousand feet, as crews
// do it: a wing that loses its flaps in level flight settles a few hundred.
const FLAPS_IN = 0.8;
const FLAPS_IN_M = 300;
// Slowed down again since: no longer the moment. Well under the other number,
// so that the line does not come and go.
const FLAPS_STAY = 0.65;

/**
 * How far along the take-off roll is, 0 to 1, and 1 is the moment to lift the
 * nose. The line used to name a speed and leave the visitor to find it on the
 * glass: fourteen seconds in the PC-24 between full power and that speed, with
 * the picture to look at and a tape nobody has explained. Ten seconds late is
 * 1,127 m of runway in that aeroplane, and the shortest field the dice offer
 * it has 838 (`scripts/measure-rotate.mjs`). So the coach watches the speed
 * itself: a bar that fills, and "now" when it is full.
 *
 * An aeroplane that does not report a speed (`?fdm=simple`) gives 0, and the
 * line then stays the one it always was.
 */
export function rollProgress(now, type) {
  const part = (now.kias ?? 0) / type.rotateKias;
  return Number.isFinite(part) ? Math.max(0, Math.min(1, part)) : 0;
}

/** What is left to do once the wheels are away, from 'climb' or 'flaps'. */
function afterGear(stage, now) {
  // Wheels out again is somebody arriving, who wants the flaps where they are.
  if (now.onGround || now.gear || !now.flaps) return 'done';
  const part = now.kias / (now.flapLimit ?? Infinity);
  if (stage === 'flaps') return part < FLAPS_STAY ? 'climb' : 'flaps';
  return part >= FLAPS_IN && now.agl > FLAPS_IN_M ? 'flaps' : 'climb';
}

/**
 * Which step comes after `stage`, given what the aeroplane is doing now.
 *
 * `now` is { onGround, agl, brakes, lever, kias, gear, flaps, flapLimit },
 * the last one the speed limit of the flaps that are out. Returns the same
 * stage when nothing has changed. It only ever looks at the aeroplane and
 * never at which button was pressed, so the keyboard, the strip, the touch
 * keys and a gamepad all advance it alike — and so does a visitor who knows
 * what they are doing and skips ahead.
 */
export function nextStage(stage, now) {
  if (stage === 'done') return 'done';
  const flying = !now.onGround && (now.agl ?? 0) > AIRBORNE_M;
  if (stage === 'climb' || stage === 'flaps') return afterGear(stage, now);
  if (stage === 'gear') {
    // Back on the ground: there is nothing left to say.
    if (now.onGround) return 'done';
    return now.gear ? 'gear' : afterGear(stage, now);
  }
  if (flying) return now.gear ? 'gear' : afterGear(stage, now);
  if (now.brakes) return 'brake';
  if (stage === 'brake') return now.lever >= POWER_SET ? 'rotate' : 'power';
  if (stage === 'power') return now.lever >= POWER_SET ? 'rotate' : 'power';
  // Rotating. Power taken off again is an abandoned take-off, and the honest
  // thing to show is the step that is now missing.
  return now.lever < POWER_LOST ? 'power' : 'rotate';
}

/** Which vocabulary to speak: what is in the visitor's hands. */
export function deviceOf({ touch, source }) {
  if (source === 'gamepad') return 'gamepad';
  // Tilt and a thumb are both a phone; a keyboard on a tablet is a keyboard.
  if (touch) return 'touch';
  if (source === 'mouse') return 'mouse';
  return 'keys';
}

/**
 * What to say for a stage: { text, target }.
 *
 * `target` is the `data-action` of the control to ring, or null when the
 * control is not a button (the arrow keys, a thumb on the glass). `now` is
 * true once the speed to lift the nose at is there (see `rollProgress`), and
 * only changes what 'rotate' says.
 */
export function lineFor(stage, device, type, now = false) {
  const vr = `${type.rotateKias} kt`;
  const lines = {
    now: {
      keys: [`${vr} — now: hold ↓ to lift the nose.`, null],
      mouse: [`${vr} — now: pull the mouse towards you to lift the nose.`, null],
      touch: [`${vr} — now: drag a thumb downwards on the right half of the screen.`, null],
      gamepad: [`${vr} — now: pull the left stick back to lift the nose.`, null],
    },
    brake: {
      keys: ['Release the parking brake: press B, or click Brake ON.', 'brakes'],
      // The pointer is gone while the mouse is the stick: nothing to click with.
      mouse: ['Release the parking brake: press B.', 'brakes'],
      touch: ['Release the parking brake: tap Brake ON.', 'brakes'],
      gamepad: ['Release the parking brake: press A.', 'brakes'],
    },
    power: {
      keys: ['Full power: hold W until the lever reads 100%.', 'thr-up'],
      mouse: ['Full power: hold W until the lever reads 100%.', 'thr-up'],
      touch: ['Full power: slide the throttle on the left to the top.', 'thr-up'],
      gamepad: ['Full power: hold the right trigger.', 'thr-up'],
    },
    rotate: {
      keys: [`Keep straight with Q and E. At ${vr}, hold ↓ to lift the nose.`, null],
      mouse: [`Keep straight with Q and E. At ${vr}, pull the mouse towards you to lift the nose.`, null],
      touch: [`At ${vr}, drag a thumb downwards on the right half of the screen to lift the nose.`, null],
      gamepad: [`At ${vr}, pull the left stick back to lift the nose.`, null],
    },
    gear: {
      keys: ['Climbing. Press G to raise the gear.', 'gear'],
      mouse: ['Climbing. Press G to raise the gear.', 'gear'],
      touch: ['Climbing. Tap Gear DOWN to raise the gear.', 'gear'],
      gamepad: ['Climbing. Press B to raise the gear.', 'gear'],
    },
    flaps: {
      keys: ['Fast enough: press F until the button reads Flaps 0. Hold ↓ if you start to sink.', 'flaps'],
      mouse: ['Fast enough: press F until the button reads Flaps 0. Pull back if you start to sink.', 'flaps'],
      touch: ['Fast enough: tap Flaps until it reads Flaps 0. Drag down if you start to sink.', 'flaps'],
      gamepad: ['Fast enough: press X until the button reads Flaps 0. Pull back if you start to sink.', 'flaps'],
    },
    done: {
      keys: ['You are flying. Arrows steer, W and S set the power, P is the autopilot.', null],
      mouse: ['You are flying. The mouse steers, W and S set the power, Esc frees the pointer.', null],
      touch: ['You are flying. Drag on the right half to steer; AP flies it for you.', null],
      gamepad: ['You are flying. Left stick steers, triggers set the power.', null],
    },
  };
  // Nothing to do until there is speed for the flaps: the same words as at the
  // end, because the visitor is flying.
  const which = stage === 'climb' ? 'done' : stage === 'rotate' && now ? 'now' : stage;
  const [text, target] = lines[which][device];
  return { text, target };
}

// ---------------------------------------------------------------- the page

const SEEN_KEY = 'fly.coached';
// How long the last line stands before the coach takes itself away.
const DONE_MS = 7000;

/** True when this browser has already been walked through a take-off. */
export function coachSeen() {
  try {
    return localStorage.getItem(SEEN_KEY) === '1';
  } catch {
    // Storage blocked: a private window. Coach every time rather than never.
    return false;
  }
}

/**
 * Puts the coach in the HUD. `root` is #hud, so everything that hides the
 * HUD to photograph the world hides this with it.
 *
 * Returns { update(now), stage, close() }. `update` is called every frame
 * and touches the document only when the line changes.
 */
export function createCoach(root, type, { touch = false } = {}) {
  const box = document.createElement('div');
  box.className = 'fly-coach';
  // A status region, politely: a screen reader says each new step once, when
  // it has finished what it was saying.
  box.setAttribute('role', 'status');
  box.setAttribute('aria-live', 'polite');
  box.innerHTML =
    '<b class="fly-coach__step" data-el="coachStep"></b>' +
    '<span class="fly-coach__text" data-el="coachText"></span>' +
    // The roll towards rotation speed. A picture of the same thing the line
    // says, so nothing for a screen reader, which would hear every knot.
    '<i class="fly-coach__bar" data-el="coachBar" aria-hidden="true" hidden></i>' +
    '<button type="button" class="fly-coach__close" aria-label="Hide the take-off steps" title="Hide the take-off steps">×</button>';
  // After the strip when there is one, so the line sits under the controls it
  // talks about; the strip is in the document on a phone too, only hidden.
  const strip = root.querySelector('.fly-hud__strip');
  if (strip) strip.after(box);
  else (root.querySelector('.fly-hud') ?? root).append(box);
  const step = box.querySelector('[data-el="coachStep"]');
  const text = box.querySelector('[data-el="coachText"]');
  const bar = box.querySelector('[data-el="coachBar"]');

  // The ones that ask for something, which is what is counted out. Concorde
  // has no flaps, and so one fewer.
  const steps = STAGES.filter(
    (name) => name !== 'climb' && name !== 'done' && (name !== 'flaps' || type.flapDeg.length > 1),
  );

  let stage = 'brake';
  let shown = '';
  // The speed to lift the nose at has been reached on this roll. Kept until
  // the roll is over one way or the other: an airspeed that wavers round the
  // number must not make the line say "now" and take it back.
  let rotateNow = false;
  let barAt = null;
  let closed = false;
  let timer = null;

  const ring = (target) => {
    for (const node of root.querySelectorAll('.is-coached')) node.classList.remove('is-coached');
    if (!target) return;
    // On a touch screen the line for the power says to slide the throttle,
    // and the slider is not a button with an action: it is found by name, and
    // ringed instead of the small + above it.
    const what = touch && target === 'thr-up' ? '[data-el="touchThrottle"]' : `[data-action="${target}"]`;
    for (const node of root.querySelectorAll(what)) {
      node.classList.add('is-coached');
    }
  };
  const remember = () => {
    try {
      localStorage.setItem(SEEN_KEY, '1');
    } catch {
      // Nothing to remember it in; the next visit is coached again.
    }
  };
  const close = () => {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    ring(null);
    box.remove();
  };
  box.querySelector('button').addEventListener('click', () => {
    // Sent away by hand is as good as finished: do not come back.
    remember();
    close();
  });

  const coach = {
    get stage() {
      return closed ? null : stage;
    },
    close,
    update(now) {
      if (closed) return;
      const was = stage;
      stage = nextStage(stage, now);
      const device = deviceOf({ touch, source: now.source });
      // How far the roll has got, in whole hundredths: the bar is redrawn a
      // hundred times in a take-off, not sixty times a second.
      const rolling = stage === 'rotate';
      const part = rolling ? Math.round(rollProgress(now, type) * 100) : -1;
      rotateNow = rolling && (rotateNow || part >= 100);
      if (part !== barAt) {
        barAt = part;
        bar.hidden = !rolling;
        if (rolling) bar.style.setProperty('--fly-coach-roll', `${rotateNow ? 100 : part}%`);
      }
      const line = lineFor(stage, device, type, rotateNow);
      const key = `${stage}|${device}|${rotateNow}`;
      if (key === shown) return;
      shown = key;
      const at = steps.indexOf(stage);
      step.textContent = at < 0 ? '✓' : `${at + 1}/${steps.length}`;
      text.textContent = line.text;
      box.classList.toggle('is-done', at < 0);
      box.classList.toggle('is-now', rotateNow);
      ring(line.target);
      if (stage === was) return;
      // Stepped aside, and then nothing left to ask: gone without a word. The
      // wheels coming down for a landing is no moment for "You are flying".
      if (stage === 'done' && box.hidden) return close();
      box.hidden = false;
      clearTimeout(timer);
      if (at >= 0) return;
      // Airborne with the wheels up is a take-off done, for the next visit.
      // Waiting for speed the line only steps aside; at the end it goes.
      remember();
      timer = setTimeout(stage === 'done' ? close : () => { box.hidden = true; }, DONE_MS);
    },
  };
  return coach;
}
