#!/usr/bin/env node
// One thing going wrong is not the end of the flight: the rules, in Node.
//
//   node scripts/test-keepgoing.mjs
//
// scripts/test-keepgoing-page.mjs does the same to a flight in a browser.
import {
  DRAW_WAITS_MS, STUCK_MS, createLoop, createRedraw, describeStop, resumeAddress,
} from '../src/fly/keepgoing.js';

let bad = 0;
const is = (what, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) bad += 1;
  console.log(`${ok ? 'ok  ' : 'FOUT'}  ${what}: ${JSON.stringify(got)}${ok ? '' : ` (verwacht ${JSON.stringify(want)})`}`);
};

console.log('De lus');
/** Runs `seconds` of a loop at 50 a second; `frame(n, state)` may throw. */
function run(seconds, frame, { idle } = {}) {
  let queued = null;
  const state = { frames: 0, steps: 0, stuck: 0, lines: 0 };
  createLoop({
    frame: () => { state.frames += 1; frame(state.frames, state); },
    progress: () => state.steps,
    idle,
    onStuck: () => { state.stuck += 1; },
    next: (f) => { if (queued) throw new Error('two frames asked for'); queued = f; },
    report: () => { state.lines += 1; },
  }).start();
  for (let i = 0; i < seconds * 50; i += 1) {
    const f = queued;
    queued = null;
    f?.(i * 20);
  }
  return state;
}
const oops = () => { throw new Error('oops'); };
is('nothing wrong', run(10, (n, s) => { s.steps += 1; }), { frames: 500, steps: 500, stuck: 0, lines: 0 });
is('one bad frame costs one frame', run(10, (n, s) => { if (n === 100) oops(); s.steps += 1; }), { frames: 500, steps: 499, stuck: 0, lines: 1 });
is('bad after the aeroplane moved: flies on, said once', run(10, (n, s) => { s.steps += 1; oops(); }), { frames: 500, steps: 500, stuck: 0, lines: 1 });
is('bad before it moved: stuck, told once', run(10, oops), { frames: 500, steps: 0, stuck: 1, lines: 1 });
is(`and not within ${STUCK_MS} ms`, run(STUCK_MS / 1000, oops).stuck, 0);
is('two short spells are not one long one', run(7, (n, s) => { if (n % 170) oops(); s.steps += 1; }).stuck, 0);
is('standing still because it is paused is not stuck', run(10, oops, { idle: () => true }).stuck, 0);

console.log('\nHet beeld');
function drawing() {
  const waits = [];
  let due = null;
  const state = { restarts: 0, lost: [], waits };
  state.redraw = createRedraw({
    restart: (done) => { state.restarts += 1; done(); },
    onLost: (kind) => state.lost.push(kind),
    wait: (f, ms) => { waits.push(ms); due = f; },
    report: () => {},
  });
  // One picture. Cesium says it has drawn one also when that went wrong.
  state.picture = (ok) => {
    if (!ok) state.redraw.failed(new Error('x'));
    state.redraw.drew();
    due?.();
    due = null;
  };
  return state;
}
const once = drawing();
for (let i = 0; i < 20; i += 1) { once.picture(false); once.picture(true); }
is('a failure now and then: drawn again each time, at once', [once.restarts, once.lost, Math.max(...once.waits)], [20, [], 0]);
const never = drawing();
for (let i = 0; i < 20; i += 1) never.picture(false);
is('never again a picture: a few tries, then told once', [never.waits, never.lost], [DRAW_WAITS_MS, ['drawing']]);
const silent = drawing();
for (let i = 0; i < 20; i += 1) silent.redraw.check(true);
is('running: left alone', silent.restarts, 0);
silent.redraw.check(false);
silent.picture(true); // the wait is over
is('stopped without a word: started again', silent.restarts, 1);
const busy = createRedraw({ restart: () => {}, onLost: () => { bad += 1; }, wait: (f) => f(), report: () => {} });
for (let i = 0; i < 20; i += 1) busy.check(false);
is('while a restart is under way: not counted again', busy.over, false);
const gone = drawing();
gone.redraw.lost('graphics');
gone.redraw.lost('graphics');
gone.redraw.failed(new Error('x'));
is('context gone: told once, nothing restarted', [gone.restarts, gone.lost], [0, ['graphics']]);

console.log('\nTerug naar waar je was');
const HREF = 'https://example.org/fly.html?start=EHAM&from=stand&gate=B12&aircraft=a320&time=22:00';
const air = {
  lat: 52.1234567, lon: -179.9, mslM: 1800.4, aglM: 1500, headingDeg: -90, kias: 231.6, leastKias: 207, onGround: false,
};
const query = (at, href = HREF) => Object.fromEntries(new URL(resumeAddress(href, at)).searchParams);
is('in the air: the place, and the rest of the link kept', query(air), {
  aircraft: 'a320', time: '22:00', lat: '52.12346', lon: '-179.90000', alt: '1800', hdg: '270', speed: '232',
});
const low = query({ ...air, aglM: 60, kias: 135 });
is('on short final: higher, and fast enough without flaps', [low.alt, low.speed], ['2040', '207']);
is('no position: the same link', resumeAddress(HREF, null), HREF);
is('a position that is not a number: the same link', resumeAddress(HREF, { ...air, lat: NaN }), HREF);
is('still at the gate it began at: the same link', resumeAddress(HREF, { ...air, onGround: true, field: 'EHAM' }), HREF);
is('landed somewhere else: on that field', query({ ...air, onGround: true, field: 'EGLL' }), { aircraft: 'a320', time: '22:00', start: 'EGLL' });
is('landed after such a link: no longer in the air', query({ ...air, onGround: true, field: 'EGLL' }, resumeAddress(HREF, air)), { aircraft: 'a320', time: '22:00', start: 'EGLL' });
is('the card promises the air only to who was in it', [true, false].map((flying) => /in the air/.test(describeStop('graphics', { flying }).advice)), [true, false]);

console.log(bad ? `\n${bad} fout` : '\nAlles goed');
process.exit(bad ? 1 : 0);
