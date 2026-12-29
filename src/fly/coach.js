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

/** The steps, in the order an aeroplane is taken off the ground. */
export const STAGES = ['brake', 'power', 'rotate', 'gear', 'done'];

// Enough lever to call it take-off power. Not 1: a touch slider let go a
// finger's width from the top is still a take-off, and so is a trigger.
const POWER_SET = 0.8;
// Below this the visitor has taken the power off again and needs telling.
const POWER_LOST = 0.4;
// Clear of the runway, in metres. The wheels leave before this, but a bounce
// is not a climb and "gear up" said during one is bad advice.
const AIRBORNE_M = 12;

/**
 * Which step comes after `stage`, given what the aeroplane is doing now.
 *
 * `now` is { onGround, agl, brakes, lever, kias, gear }. Returns the same
 * stage when nothing has changed. It only ever looks at the aeroplane and
 * never at which button was pressed, so the keyboard, the strip, the touch
 * keys and a gamepad all advance it alike — and so does a visitor who knows
 * what they are doing and skips ahead.
 */
export function nextStage(stage, now) {
  if (stage === 'done') return 'done';
  const flying = !now.onGround && (now.agl ?? 0) > AIRBORNE_M;
  if (stage === 'gear') {
    // Raised, or back on the ground: either way there is nothing left to say.
    if (!now.gear || now.onGround) return 'done';
    return 'gear';
  }
  if (flying) return now.gear ? 'gear' : 'done';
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
 * control is not a button (the arrow keys, a thumb on the glass).
 */
export function lineFor(stage, device, type) {
  const vr = `${type.rotateKias} kt`;
  const lines = {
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
    done: {
      keys: ['You are flying. Arrows steer, W and S set the power, P is the autopilot.', null],
      mouse: ['You are flying. The mouse steers, W and S set the power, Esc frees the pointer.', null],
      touch: ['You are flying. Drag on the right half to steer; AP flies it for you.', null],
      gamepad: ['You are flying. Left stick steers, triggers set the power.', null],
    },
  };
  const [text, target] = lines[stage][device];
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
    '<button type="button" class="fly-coach__close" aria-label="Hide the take-off steps" title="Hide the take-off steps">×</button>';
  // After the strip when there is one, so the line sits under the controls it
  // talks about; the strip is in the document on a phone too, only hidden.
  const strip = root.querySelector('.fly-hud__strip');
  if (strip) strip.after(box);
  else (root.querySelector('.fly-hud') ?? root).append(box);
  const step = box.querySelector('[data-el="coachStep"]');
  const text = box.querySelector('[data-el="coachText"]');

  let stage = 'brake';
  let shown = '';
  let closed = false;
  let timer = null;

  const ring = (target) => {
    for (const node of root.querySelectorAll('.is-coached')) node.classList.remove('is-coached');
    if (!target) return;
    for (const node of root.querySelectorAll(`[data-action="${target}"]`)) {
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
      const line = lineFor(stage, device, type);
      const key = `${stage}|${device}`;
      if (key === shown) return;
      shown = key;
      const at = STAGES.indexOf(stage);
      step.textContent = stage === 'done' ? '✓' : `${at + 1}/${STAGES.length - 1}`;
      text.textContent = line.text;
      box.classList.toggle('is-done', stage === 'done');
      ring(line.target);
      if (stage === 'done' && was !== 'done') {
        remember();
        timer = setTimeout(close, DONE_MS);
      }
    },
  };
  return coach;
}
