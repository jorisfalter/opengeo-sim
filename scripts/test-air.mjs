// The clouds weighed against the report, and the sun against the clock.
//
//   npm run test:lucht
//
// A METAR says how much of the sky is covered in eighths, and that is a
// promise the noise has to keep: SCT that covers three quarters of the sky
// is a wrong observation however good it looks. So columns are dropped
// through each kind of layer and the ones that hit cloud are counted.
import { createHash } from 'node:crypto';
import { cloudNoise, sample } from '../src/fly/cloudnoise.js';
import { KINDS, effort, nextLevel, densityAt, edgeOf, sunlight, topAt } from '../src/fly/air.js';

let bad = 0;
const check = (what, ok, saw = '') => { if (!ok) bad += 1; console.log(`${ok ? '  ok ' : '  XX '} ${what}${saw ? ` — ${saw}` : ''}`); };

const making = cloudNoise();
let step = making.next();
while (!step.done) step = making.next();
const { data, sorted } = step.value;

// The clouds were tuned by eye on this very texture, so a quicker way to make
// it has to make the same one: every byte of it, as it was on 31 December 2026.
const print = (noise) => createHash('sha1').update(noise.data).update(noise.sorted).digest('hex');
check('de ruis is byte voor byte dezelfde', print(step.value) === '720f403420089bb9ba751953a80ec62ebd85d87e');
// Made once however many ask; in turns of a few milliseconds when there is no
// worker to make it, or one that breaks or never answers. A fresh module for
// each, because it keeps what it made.
const fresh = async (n) => (await import(`../src/fly/cloudnoise.js?${n}`)).readyNoise;
const page = {
  'zonder worker': undefined,
  'met een worker die niet start': () => { throw new Error('no workers here'); },
  'met een worker die stukgaat': () => { const w = { terminate() {} }; setTimeout(() => w.onerror({}), 1); return w; },
  'met een worker die zwijgt': () => ({ terminate() {} }),
};
for (const [what, makeWorker] of Object.entries(page)) {
  const ready = await fresh(what);
  let turns = 0;
  const others = setInterval(() => { turns += 1; }, 1);
  const [one, two] = await Promise.all([ready(1, { makeWorker, patienceMs: 20 }), ready(1)]);
  clearInterval(others);
  check(`${what}: in stukken, en maar één keer`, one === two && turns > 10 && print(one) === print(step.value), `${turns} beurten voor een ander`);
}
{
  // The real worker file, with the page's end of the wire played by this script.
  const ready = await fresh('worker');
  let ended = 0;
  const got = await ready(9, {
    makeWorker: () => {
      const w = { terminate() { ended += 1; } };
      globalThis.self = { postMessage: (data) => w.onmessage({ data }) };
      import('../src/fly/noiseworker.js');
      return w;
    },
  });
  delete globalThis.self;
  check('met een worker: dezelfde ruis, en de worker gaat weg', print(got) === print(step.value) && ended === 1);
}

const OKTAS = { FEW: [0.06, 0.30], SCT: [0.30, 0.56], BKN: [0.58, 0.90], OVC: [0.97, 1] };
for (const [band, covers] of Object.entries(KINDS)) {
  for (const [cover, kind] of Object.entries(covers)) {
    const layer = { ...kind, base: 1000, edge: edgeOf(kind, sorted) };
    let hit = 0;
    let n = 0;
    for (let x = 0; x < 192000; x += 3100) for (let y = 0; y < 192000; y += 3700) {
      n += 1;
      let depth = 0;
      for (let h = 0.04; h < 1; h += 0.06) depth += densityAt(data, layer, x, y, 1000 + h * kind.depthM) * kind.sigma * kind.depthM * 0.06;
      // Seen from below, a column is cloud once it takes half the light.
      if (depth > 0.7) hit += 1;
    }
    const [lo, hi] = OKTAS[cover];
    check(`${band} ${cover} dekt wat het zegt`, hit / n >= lo && hit / n <= hi, `${((hit / n) * 8).toFixed(1)} achtsten`);
  }
}

// Seen from above a closed deck is only its top, so the top has to have hills
// and creases in it, a kilometre or two apart.
const tops = [];
let steep = 0;
for (let x = 0; x < 96000; x += 1700) for (let y = 0; y < 96000; y += 1900) {
  const at = (px) => topAt(data, px, y, sample(data, px / 48000, y / 48000, 0.31) - 0.5, 1) * KINDS.low.OVC.depthM;
  tops.push(at(x));
  if (Math.abs(at(x + 1200) - at(x)) > 40) steep += 1;
}
tops.sort((a, b) => a - b);
const relief = tops[Math.floor(tops.length * 0.95)] - tops[Math.floor(tops.length * 0.05)];
check('de bovenkant van een dicht dek heeft reliëf', relief > 100 && relief < 400, `${Math.round(relief)} m`);
check('en dat zie je binnen een kilometer of wat', steep / tops.length > 0.4, `${Math.round((steep / tops.length) * 100)}%`);

// A slow machine has to be out of the slideshow in a few steps, and a fast
// one has to stay where it is.
check('licht is veel lichter dan vol', effort(0).pixels * 5 < effort(1).pixels && effort(0).steps * 2 < effort(1).steps);
let level = 1; let turns = 0;
while (level > 0 && turns < 20) { level = nextLevel(level, 90); turns += 1; }
check('11 beelden per seconde: in drie stappen op zijn lichtst', turns === 3, `${turns}`);
check('30 beelden per seconde: niets veranderen', nextLevel(0.5, 30) === 0.5);
check('nooit boven het plafond', nextLevel(0.4, 10, 0.4) === 0.4);

const noon = sunlight(60);
const low = sunlight(3);
check('de middagzon is bijna wit', noon[2] / noon[0] > 0.68, noon.map((v) => v.toFixed(2)).join(' '));
check('de lage zon is rood', low[0] > low[1] * 1.4 && low[1] > low[2] * 1.8, low.map((v) => v.toFixed(3)).join(' '));
check('na zonsondergang is er geen zon meer', Math.max(...sunlight(-3)) === 0);
check('maar op tien kilometer nog wel', Math.max(...sunlight(-2, 10000)) > 0);
console.log(bad ? `${bad} fout` : 'Alles goed.');
process.exit(bad ? 1 : 0);
