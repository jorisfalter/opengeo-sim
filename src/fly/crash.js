// Flying into the ground ends the flight.
//
// It did not. JSBSim's undercarriage is three springs, and a spring has no
// opinion about how hard it is hit: a PC-24 flown into the runway at 212 kt
// and 4,500 ft/min, nose fourteen degrees down, took some 20 g, bounced
// eight metres and flew on; rolled to 66° and flown in at 5,200 ft/min it
// came off the ground with its wings level and flew on. The airliners take
// 35 to 50 g the same way and do the same. (Measured in
// the headless flight model, 2026-12-26; `scripts/test-crash.mjs` flies both
// again.) Which is the first thing a new visitor finds out, usually inside a
// minute, and what it teaches is that the ground is made of rubber and that
// nothing here is worth doing carefully.
//
// So an arrival that no aeroplane survives is called what it is, the flight
// stops, and the visitor is told what the aeroplane was doing when it hit,
// what to do differently, and is one press away from the runway they began
// on. That last part matters as much as the verdict: before this the only
// way back to a runway was Start…, a sheet and a choice.
//
// The top half of this file is arithmetic and words, with no document in it,
// so the test can fly real arrivals through it without a browser.

const FT = 0.3048;
const DEG = Math.PI / 180;

// Which arrivals count. Two numbers, both generous.
//
// The undercarriage of a transport aeroplane is certified for a touchdown at
// 10 ft/s, 600 ft/min, and a firm landing by somebody new is two or three
// times that: a three-degree approach flown into the runway without a flare
// is 600–800 ft/min, a steep one 1,200. None of those is taken away from
// anybody. 2,000 ft/min is a ten-degree descent at approach speed — nobody
// arrives at that by landing badly, only by flying into the ground.
export const SINK_LIMIT = 10; // m/s the aeroplane itself was descending at
// The second number is for ground that comes up to meet a level aeroplane:
// a hillside. It is the rate at which the height above ground was closing,
// and it is higher than the first for one field's sake. Courchevel's runway
// climbs at 18.5 per cent, so an aeroplane flown level onto it at 100 kt
// closes at 9.5 m/s with no descent at all, and one on a normal glide at
// 12 — and that is how the altiport is landed here, by people who then
// stop on it. A mountainside at cruising speed closes at 40 and more.
export const CLOSE_LIMIT = 20; // m/s the ground was coming up at
// Descending fast along ground that falls away as fast is not an arrival.
const CLOSE_FLOOR = 5;
// How far back the closing rate is averaged. Long enough that one frame of
// terrain arriving in a finer tile is not a rate; short enough to be about
// the arrival and not the approach.
const WINDOW_S = 0.25;
// Wheels that leave the runway for a moment on the take-off roll and come
// back have not arrived from anywhere.
const AIRBORNE_S = 0.5;
// And an arrival is from somewhere. Terrain that arrives late can drop the
// ground from under a parked aeroplane, which then falls after it and lands
// on it hard — from three metres up, measured against the ground that left.
// A skim at five metres over ground that a finer tile then raises is the
// same story from the other side. Neither is flying into the ground, and
// nobody reaches 2,000 ft/min from a height of ten metres by flying.
const CLEAR_M = 10;
// The centre of gravity this close to the ground is the belly on it, which
// is what an arrival with the wheels up looks like to the model.
const BELLY_M = 1;
// No aeroplane closes with the ground at Mach 1. A rate like that is the
// aeroplane having been put somewhere else between two frames.
const NOT_A_RATE = 300;

/**
 * Watches for the arrival. `step(aircraft, dt)` is called once after every
 * step of the flight model with the model's own aircraft object and the
 * simulated seconds that passed; it returns null, or once, on the frame the
 * aeroplane meets the ground too hard, what it was doing just before:
 *
 *   { kind: 'sink' | 'terrain', sink, closing, kias, pitchDeg, bankDeg,
 *     stalled, flaps }
 *
 * with the two rates in m/s. `reset()` forgets the flight so far, for when
 * the aeroplane is picked up and put down somewhere else.
 */
export function createImpactWatch() {
  let frames = []; // { dt, drop } for the airborne frames inside the window
  let before = null; // the aeroplane on the last frame it was clear of the ground
  let airborne = 0;
  let peak = 0; // the highest it has been above the ground since it left it

  const reset = () => {
    frames = [];
    before = null;
    airborne = 0;
    peak = 0;
  };

  return {
    reset,
    step(a, dt) {
      if (!(dt > 0) || !Number.isFinite(a.agl)) return null;
      const touching = a.onGround || a.agl < BELLY_M;
      if (!touching) {
        if (before) {
          frames.push({ dt, drop: before.agl - a.agl });
          let span = frames.reduce((sum, frame) => sum + frame.dt, 0);
          while (frames.length > 1 && span - frames[0].dt >= WINDOW_S) span -= frames.shift().dt;
        }
        airborne += dt;
        peak = Math.max(peak, a.agl);
        before = {
          agl: a.agl,
          vs: a.vs ?? 0,
          kias: a.kias ?? 0,
          pitch: a.pitch ?? 0,
          bank: a.bank ?? 0,
          stalled: Boolean(a.stall) || a.guard === 'alpha',
          flaps: a.flaps ?? 0,
        };
        return null;
      }
      const was = before;
      const flown = airborne;
      const height = peak - a.agl;
      const span = frames.reduce((sum, frame) => sum + frame.dt, 0);
      const closing = span > 0 ? frames.reduce((sum, frame) => sum + frame.drop, 0) / span : 0;
      reset();
      if (!was || flown < AIRBORNE_S || height < CLEAR_M) return null;
      // The frame of the contact itself is not in the average — by then the
      // springs are already pushing back — but it is where being put down
      // somewhere else shows.
      if (Math.abs(was.agl - a.agl) / dt > NOT_A_RATE || Math.abs(closing) > NOT_A_RATE) return null;
      const sink = -was.vs;
      // Rising ground when the ground did most of the closing; otherwise the
      // aeroplane flew down into it.
      const kind =
        closing >= CLOSE_LIMIT && closing >= 2 * sink
          ? 'terrain'
          : sink >= SINK_LIMIT && closing >= CLOSE_FLOOR
            ? 'sink'
            : closing >= CLOSE_LIMIT
              ? 'terrain'
              : null;
      if (!kind) return null;
      return {
        kind,
        sink,
        closing,
        kias: was.kias,
        pitchDeg: was.pitch / DEG,
        bankDeg: was.bank / DEG,
        stalled: was.stalled,
        flaps: was.flaps,
      };
    },
  };
}

const fpm = (ms) => (Math.round((ms / FT) * 60 / 100) * 100).toLocaleString('en-US');

/**
 * What to say about it: { title, what, advice }.
 *
 * `device` is 'keys', 'mouse', 'touch' or 'gamepad' — the same vocabularies the
 * take-off steps speak (coach.js), because "hold ↓" is no use to a thumb.
 * `vref` is the approach speed for the flap that was set, in knots.
 */
export function describeCrash(verdict, device, vref) {
  const nose = Math.round(verdict.pitchDeg);
  const bank = Math.round(Math.abs(verdict.bankDeg));
  const attitude =
    (nose <= -3 ? `nose ${-nose}° down` : nose >= 3 ? `nose ${nose}° up` : 'nose level') +
    (bank >= 20 ? `, banked ${bank}°` : '');
  const speed = `${Math.round(verdict.kias)} kt`;
  const pull = {
    keys: 'hold ↓',
    mouse: 'pull the mouse towards you',
    touch: 'drag a thumb downwards on the right half of the screen',
    gamepad: 'pull the left stick back',
  }[device];
  const power = {
    keys: 'hold W',
    mouse: 'hold W',
    touch: 'slide the throttle on the left upwards',
    gamepad: 'hold the right trigger',
  }[device];

  if (verdict.kind === 'terrain') {
    return {
      title: 'You flew into rising ground',
      what: `It came up at ${fpm(verdict.closing)} ft/min while you were doing ${speed}, ${attitude}.`,
      advice:
        'The ground was climbing faster than the aeroplane. Climb before you reach the hills, ' +
        `not at them — full power (${power}) and the nose up — or turn back down the valley.`,
    };
  }
  const what =
    `You met it descending at ${fpm(verdict.sink)} ft/min: ${speed}, ${attitude}. ` +
    'A landing is under 600.';
  if (verdict.stalled) {
    return {
      title: 'You hit the ground',
      what,
      advice:
        `The wing had nothing left to give: at ${speed} it was at its limit, and pulling harder ` +
        `only sinks faster. Keep about ${Math.round(vref)} kt on the way down with power (${power}).`,
    };
  }
  if (nose <= -3) {
    return {
      title: 'You hit the ground',
      what,
      advice:
        `Lift the nose sooner: ${pull} until the horizon is back in the middle of the glass. ` +
        'Let go and the aeroplane holds the attitude you gave it.',
    };
  }
  return {
    title: 'You hit the ground',
    what,
    advice:
      `Too steep for the last part. Add power (${power}) to slow the descent, and ` +
      'put the nose a little above the horizon for the last few seconds.',
  };
}

// ---------------------------------------------------------------- the page

// How long the card stands before a press counts.
const READ_MS = 700;

/**
 * The card that says so. Made once, hidden until `show`.
 *
 * `show({ title, what, advice }, placeName)` puts it up with the first
 * button focused, so Return flies again; `onAgain` and `onMenu` are the two
 * ways on. There is no close button and Escape does nothing, on purpose:
 * the flight behind the card is over and both ways on lead somewhere.
 *
 * keepgoing.js uses the same card for a flight the page had to stop. `name`
 * keeps the two apart, and `text.again` is what its first button says.
 */
export function createCrashCard({ onAgain, onMenu, name = 'crash' }) {
  const card = document.createElement('div');
  card.className = 'fly-picker fly-crash';
  // An alert dialog: a screen reader is told at once, with the heading as its
  // name and the two paragraphs as what it says.
  card.setAttribute('role', 'alertdialog');
  card.setAttribute('aria-modal', 'true');
  card.setAttribute('aria-labelledby', `fly-${name}-title`);
  card.setAttribute('aria-describedby', `fly-${name}-what fly-${name}-advice`);
  card.innerHTML = `
    <div class="fly-picker__sheet fly-crash__sheet">
      <h2 id="fly-${name}-title"></h2>
      <p class="fly-crash__what" id="fly-${name}-what"></p>
      <p class="fly-crash__advice" id="fly-${name}-advice"></p>
      <div class="fly-crash__go">
        <button type="button" class="fly-crash__again" data-crash="again"></button>
        <button type="button" data-crash="menu">Choose another field</button>
      </div>
    </div>`;
  document.body.append(card);
  const again = card.querySelector('[data-crash="again"]');
  const menu = card.querySelector('[data-crash="menu"]');
  let shownAt = 0;

  card.addEventListener('click', (event) => {
    const button = event.target.closest('[data-crash]');
    if (!button || button.disabled) return;
    // The card takes the focus the moment it appears, and a focused button
    // is pressed by the space bar and by Return. A key that was already on
    // its way down — space is the pause key — must not answer a card nobody
    // has read yet.
    if (performance.now() - shownAt < READ_MS) return;
    if (button.dataset.crash === 'again') onAgain();
    else onMenu();
  });
  // Two buttons and nothing else to land on: Tab goes round them rather than
  // out into a flight deck that is no longer flying.
  card.addEventListener('keydown', (event) => {
    if (event.key !== 'Tab') return;
    event.preventDefault();
    (document.activeElement === again ? menu : again).focus();
  });

  return {
    get open() {
      return card.classList.contains('is-open');
    },
    show(text, placeName) {
      card.querySelector('h2').textContent = text.title;
      card.querySelector('.fly-crash__what').textContent = text.what;
      card.querySelector('.fly-crash__advice').textContent = text.advice;
      again.textContent = text.again ?? (placeName ? `Try again from ${placeName}` : 'Try again');
      again.disabled = false;
      menu.disabled = false;
      card.classList.add('is-open');
      shownAt = performance.now();
      again.focus();
    },
    /** While the aeroplane is being put back: one press is enough. */
    busy(label = 'Putting you back…') {
      again.textContent = label;
      again.disabled = true;
      menu.disabled = true;
    },
    hide() {
      card.classList.remove('is-open');
    },
  };
}
