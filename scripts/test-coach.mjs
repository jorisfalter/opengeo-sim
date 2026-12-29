// The first take-off, walked through on paper.
//
//   node scripts/test-coach.mjs      seconds, no network, no browser
//
// `src/fly/coach.js` tells a new visitor what to do next and keeps saying it
// until it is done. What is checked here is the part with no document in it:
// that a take-off moves through the steps in order, that the ways a first
// take-off actually goes wrong (the brake put back on, the power taken off,
// a bounce) lead back to the step that is missing, and that nobody holding a
// phone is told to press a key.
import { createCoach, STAGES, deviceOf, lineFor, nextStage } from '../src/fly/coach.js';
import { FLEET } from '../src/fly/fleet.js';

let bad = 0;
const is = (what, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) bad += 1;
  console.log(`${ok ? '  ok ' : '  XX '} ${what}: ${JSON.stringify(got)}${ok ? '' : ` (verwacht ${JSON.stringify(want)})`}`);
};
const yes = (what, ok, detail = '') => {
  if (!ok) bad += 1;
  console.log(`${ok ? '  ok ' : '  XX '} ${what}${detail ? `: ${detail}` : ''}`);
};

const parked = { onGround: true, agl: 0, brakes: true, lever: 0, kias: 0, gear: true };
const walk = (from, frames) => frames.reduce((stage, now) => nextStage(stage, { ...parked, ...now }), from);

console.log('Een gewone start');
is('op de rem', walk('brake', [{}]), 'brake');
is('rem los', walk('brake', [{ brakes: false }]), 'power');
is('half gas is geen startvermogen', walk('power', [{ brakes: false, lever: 0.5 }]), 'power');
is('vol gas', walk('power', [{ brakes: false, lever: 1 }]), 'rotate');
is('rollen op 60 kt', walk('rotate', [{ brakes: false, lever: 1, kias: 60 }]), 'rotate');
is('los van de baan', walk('rotate', [{ brakes: false, lever: 1, kias: 110, onGround: false, agl: 30 }]), 'gear');
is('wielen in', walk('gear', [{ brakes: false, lever: 1, onGround: false, agl: 80, gear: false }]), 'done');
is('klaar blijft klaar', walk('done', [{}]), 'done');

const up = { brakes: false, lever: 1, onGround: false, gear: false, flaps: 1, flapLimit: 200 };
is('wielen in, kleppen nog uit: eerst snelheid', walk('gear', [{ ...up, agl: 80, kias: 110 }]), 'climb');
is('snel genoeg maar nog laag', walk('climb', [{ ...up, agl: 80, kias: 165 }]), 'climb');
is('snel en hoog genoeg', walk('climb', [{ ...up, agl: 400, kias: 165 }]), 'flaps');
is('daarna weer langzaam', walk('flaps', [{ ...up, agl: 400, kias: 120 }]), 'climb');
is('wielen weer uit is een nadering', walk('climb', [{ ...up, gear: true, agl: 400, kias: 165 }]), 'done');
is('F loopt eerst door de grotere standen', walk('flaps', [{ ...up, agl: 400, kias: 130, flaps: 2, flapLimit: 175 }]), 'flaps');
is('kleppen in', walk('flaps', [{ ...up, agl: 400, kias: 165, flaps: 0, flapLimit: null }]), 'done');
is('zelf al de kleppen ingehaald', walk('climb', [{ ...up, agl: 80, kias: 130, flaps: 0 }]), 'done');
is('weer geland met de kleppen uit', walk('climb', [{ ...up, onGround: true, agl: 0 }]), 'done');

console.log('Wat er bij een eerste start misgaat');
is('rem er weer op tijdens het rollen', walk('rotate', [{ brakes: true, lever: 1, kias: 40 }]), 'brake');
is('gas eraf tijdens het rollen', walk('rotate', [{ brakes: false, lever: 0.2, kias: 40 }]), 'power');
is('een beetje gas terug is geen afgebroken start', walk('rotate', [{ brakes: false, lever: 0.6 }]), 'rotate');
is('een stuiter van 3 m is nog geen klim', walk('rotate', [{ brakes: false, lever: 1, onGround: false, agl: 3 }]), 'rotate');
is('rem los met het gas al open', walk('brake', [{ brakes: false, lever: 1 }]), 'rotate');
is('alles overgeslagen, al in de lucht', walk('brake', [{ brakes: false, lever: 1, onGround: false, agl: 50 }]), 'gear');
is('in de lucht met de wielen al in', walk('rotate', [{ brakes: false, lever: 1, onGround: false, agl: 50, gear: false }]), 'done');
is('weer geland met de wielen uit', walk('gear', [{ brakes: false, lever: 0, onGround: true, agl: 0 }]), 'done');

console.log('In de woorden van wat je vasthoudt');
is('toetsenbord', deviceOf({ touch: false, source: 'keyboard' }), 'keys');
is('duim op een telefoon', deviceOf({ touch: true, source: 'thumb' }), 'touch');
is('kantelen op een telefoon', deviceOf({ touch: true, source: 'tilt' }), 'touch');
is('muis als stuur', deviceOf({ touch: false, source: 'mouse' }), 'mouse');
is('een tik op een telefoon is geen muis', deviceOf({ touch: true, source: 'mouse' }), 'touch');
is('gamepad wint', deviceOf({ touch: true, source: 'gamepad' }), 'gamepad');

const KEY = /\b(press|hold) [A-Z↓]\b|\b[QEWSGBPF] (and|or|is)\b/;
for (const type of Object.values(FLEET)) {
  for (const stage of STAGES) {
    const touch = lineFor(stage, 'touch', type).text;
    yes(`${type.label} ${stage}: geen toets op een aanraakscherm`, !KEY.test(touch), KEY.test(touch) ? touch : '');
    for (const device of ['keys', 'mouse', 'touch', 'gamepad']) {
      const { text, target } = lineFor(stage, device, type);
      if (text.length > 96) yes(`${type.label} ${stage} ${device}: past op twee regels`, false, `${text.length} tekens`);
      if (!['brakes', 'thr-up', 'gear', 'flaps', null].includes(target)) yes(`${stage}: bekend doel`, false, String(target));
    }
  }
  const rotate = lineFor('rotate', 'keys', type).text;
  yes(`${type.label}: roteren op ${type.rotateKias} kt staat in de regel`, rotate.includes(`${type.rotateKias} kt`));
}
yes('de sleutelproef herkent een toets', KEY.test(lineFor('brake', 'keys', FLEET[Object.keys(FLEET)[0]]).text));

console.log('De regel op het scherm');
{
  // Just enough of a page to see whether the line is there.
  const element = () => ({
    hidden: false, gone: false, textContent: '', parts: {},
    classList: { toggle() {}, add() {}, remove() {} },
    setAttribute() {}, addEventListener() {}, append() {},
    remove() { this.gone = true; },
    querySelector(name) { return (this.parts[name] ??= element()); },
  });
  const real = { document: globalThis.document, setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout };
  let wait = null;
  globalThis.setTimeout = (run) => { wait = run; return 1; };
  globalThis.clearTimeout = () => { wait = null; };
  const start = (type) => {
    const box = element();
    globalThis.document = { createElement: () => box };
    const coach = createCoach({ querySelector: () => null, querySelectorAll: () => [], append() {} }, type);
    return { box, coach, step: () => box.querySelector('[data-el="coachStep"]').textContent };
  };
  const { pc24, concorde } = FLEET;
  const climb = { ...up, agl: 80, kias: 110, source: 'keyboard' };

  let on = start(pc24);
  on.coach.update({ ...climb, gear: true });
  is('wielen in is stap 4 van 5', on.step(), '4/5');
  on.coach.update(climb);
  wait();
  yes('daarna gaat de regel opzij', on.box.hidden && !on.box.gone);
  on.coach.update({ ...climb, agl: 400, kias: 165 });
  yes('en komt terug voor de kleppen', !on.box.hidden && on.step() === '5/5', on.step());
  on.coach.update({ ...climb, agl: 400, kias: 165, flaps: 0 });
  yes('kleppen in: nog even "You are flying"', !on.box.hidden && !on.box.gone && on.step() === '✓');
  wait();
  yes('en dan weg', on.box.gone);

  on = start(pc24);
  on.coach.update(climb);
  wait();
  on.coach.update({ ...climb, gear: true });
  yes('wielen uit voor de landing: stil weg', on.box.hidden && on.box.gone);

  on = start(concorde);
  on.coach.update({ ...climb, gear: true, flaps: 0 });
  is('Concorde heeft geen kleppen: vier stappen', on.step(), '4/4');
  Object.assign(globalThis, real);
}

if (bad) {
  console.error(`\n${bad} fout`);
  process.exit(1);
}
console.log('\nAlles goed.');
