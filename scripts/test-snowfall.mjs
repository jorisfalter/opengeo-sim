#!/usr/bin/env node
// Snow in the air: the arithmetic, without a browser.
//
//   npm run test:snowfall
//
// What it looks like is a pair of eyes. What is checked here is what
// decides it, by doing in JavaScript what the shader in snowfall.js does
// from the same constants:
//   - when it snows at all: only frozen precipitation, only under the cloud;
//   - how the air goes past the camera: down on the stand, leaning with the
//     wind, from straight ahead at speed, and not at all across a jump;
//   - how many flakes are on a screen in light, ordinary and heavy snow;
//   - that there are as many in every part of the sky, not a crowd round
//     the point they come from;
//   - that a flake never appears in one step, and that the grid has no seam
//     round the axis or where it repeats;
//   - that at approach speed a flake is a line along the way it moves.
import assert from 'node:assert/strict';

import {
  FALL_MS, FLAKE_M, FULLEST, JUMP_MS, LAYERS, LEAST_PX, LEAST_RAD, LONGEST, MARGIN, ROWS,
  STREAK_FADE, STREAK_FILL, WIDEST,
  amountOf, belowTop, carry, cellOf, flakeLight, follow, isSnow, scroll, streakOf, throughAir,
} from '../src/fly/snowflakes.js';
import { FS } from '../src/fly/snowfall.js';

let bad = 0;
const check = (cond, what, detail = '') => {
  if (!cond) bad += 1;
  console.log(`  ${cond ? 'ok' : 'XX'}  ${what}${detail ? ` — ${detail}` : ''}`);
};
const KT = 0.514444;
const DEG = Math.PI / 180;

// ---- the shader, again -----------------------------------------------------
const fract = (x) => x - Math.floor(x);
const dot = (a, b) => a.reduce((sum, x, i) => sum + x * b[i], 0);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const hash1 = (p) => fract(Math.sin(dot(p, [127.1, 311.7])) * 43758.5453123);
const hash2 = (p) => [
  fract(Math.sin(dot(p, [269.5, 183.3])) * 43758.5453123),
  fract(Math.sin(dot(p, [113.5, 271.9])) * 43758.5453123),
];
const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const mod = (x, n) => ((x % n) + n) % n;

/** flake() in snowfall.js. Returns the alpha and which flake it was. */
function flake(u, at, sine, { dist, cells }, scrolled, seed, least) {
  const wide = (2 * Math.PI) / cells;
  const drawnOut = Math.min(u.streak / dist, LONGEST);
  const long = wide + drawnOut;
  const cell = [at[0] / wide, at[1] / long - scrolled];
  const raw = cell.map(Math.floor);
  const f = cell.map((x, i) => x - raw[i]);
  const middle = (raw[1] + 0.5 + scrolled) * long;
  const sineThere = 2 / (Math.exp(middle) + Math.exp(-middle));
  const id = [mod(raw[0], cells) + seed, mod(raw[1], ROWS) + seed];
  const filled = Math.min(FULLEST, u.amount * (long / wide) ** STREAK_FILL) * sineThere * sineThere;
  const here = (filled - hash1(id)) / (0.1 * filled + 1e-5);
  if (here <= 0) return { a: 0, id: null };
  const r = (FLAKE_M * (0.6 + 0.6 * hash1(id.map((x) => x + 7.3)))) / dist;
  const drawn = Math.min(Math.max(r, least / sine), WIDEST * wide);
  const faint = Math.min(1, (drawn * sine) / least);
  const h = hash2(id);
  const room = wide * (1 - 2 * MARGIN);
  const dx = (f[0] - MARGIN) * wide - h[0] * room;
  const dy = Math.max(Math.abs(f[1] * long - (MARGIN * wide + 0.5 * drawnOut + h[1] * room)) - 0.5 * drawnOut, 0);
  const a = smoothstep(drawn, drawn * 0.3, Math.hypot(dx, dy))
    * Math.sqrt(Math.min(1, r / drawn)) * faint * faint * Math.min(1, here)
    * (1 + drawnOut / (2 * drawn)) ** -STREAK_FADE;
  return { a, id: `${seed}:${id.join(',')}` };
}

/** main() in snowfall.js, for one direction: every layer's flake there. */
function pixel(u, dir, least) {
  const cosine = Math.min(0.9999, Math.max(-0.9999, dot(dir, u.along)));
  const sine = Math.sqrt(1 - cosine * cosine);
  const at = [Math.atan2(dot(dir, u.other), dot(dir, u.side)), 0.5 * Math.log((1 - cosine) / (1 + cosine))];
  return LAYERS.map((layer, i) => flake(u, at, sine, layer, u.phase[i], 17 * i + 3, least));
}

// A screen of 1280 x 720, 60° across, and a camera that looks along `look`.
const W = 1280;
const H = 720;
const TAN_X = Math.tan(30 * DEG);
const TAN_Y = TAN_X * (H / W);
const LEAST = Math.max(LEAST_PX * (2 * TAN_Y) / H, LEAST_RAD);
const camera = (headingDeg, pitchDeg = 0) => {
  const h = headingDeg * DEG, p = pitchDeg * DEG;
  const ahead = [Math.sin(h) * Math.cos(p), Math.cos(h) * Math.cos(p), Math.sin(p)];
  const right = [Math.cos(h), -Math.sin(h), 0];
  return { ahead, right, up: cross(right, ahead) };
};
const rayAt = (cam, x, y) => {
  const ex = ((x + 0.5) / W * 2 - 1) * TAN_X;
  const ey = (1 - (y + 0.5) / H * 2) * TAN_Y;
  const n = Math.hypot(ex, ey, 1);
  return [0, 1, 2].map((i) => (cam.right[i] * ex + cam.up[i] * ey + cam.ahead[i]) / n);
};
const uniforms = (mmH, air, phase = [3.3, 71.9, 20.2, 101.7]) => {
  const speed = Math.hypot(...air);
  const along = air.map((x) => x / speed);
  const side = carry(along, [1, 0, 0]);
  return { amount: amountOf(mmH), along, side, other: cross(along, side), streak: streakOf(speed), phase };
};

/** What one frame holds: the share of the screen that is flake, and how many. */
function frame(u, cam, step = 1) {
  let cover = 0;
  let n = 0;
  const seen = new Set();
  for (let y = 0; y < H; y += step) {
    for (let x = 0; x < W; x += step) {
      let clear = 1;
      for (const hit of pixel(u, rayAt(cam, x, y), LEAST)) {
        if (hit.a > 0.03) seen.add(hit.id);
        clear *= 1 - hit.a * 0.9;
      }
      cover += 1 - clear;
      n += 1;
    }
  }
  return { cover: cover / n, flakes: seen.size };
}

console.log('Wanneer het sneeuwt');
check(amountOf(0) === 0 && amountOf(null) === 0 && amountOf(-1) === 0, 'niets valt: niets in de lucht');
check(Math.abs(amountOf(1.2) - 0.16) < 1e-9, 'SN in een METAR (1,2 mm/u)', `${amountOf(1.2)} van de cellen`);
check(amountOf(0.4) < amountOf(1.2) && amountOf(1.2) < amountOf(4), 'meer sneeuw, meer vlokken', [0.4, 1.2, 4].map((m) => amountOf(m).toFixed(3)).join(' < '));
check(amountOf(50) === 0.4, 'en een plafond', `${amountOf(50)}`);
check(belowTop(500, 2000) === 1 && belowTop(2100, 2000) === 0, 'onder de wolk wel, erboven niet');
{
  const mid = belowTop(1850, 2000);
  check(mid > 0 && mid < 1, 'in de laatste 300 m loopt het af', mid.toFixed(2));
}
check(belowTop(9000, null) === 1 && belowTop(9000, undefined) === 1, 'geen top bekend: niet weggelaten');
check(flakeLight(0) > 0.85 && flakeLight(1) < 0.15 && flakeLight(1) > 0, 'overdag wit, in het donker grijs', `${flakeLight(0).toFixed(2)} / ${flakeLight(1).toFixed(2)}`);

check(isSnow({ frozen: true, wx: '-SN' }) && isSnow({ frozen: true, wx: '' }) && isSnow({ frozen: true, wx: 'SHSNGS' }), 'sneeuw is sneeuw, ook uit het weermodel (zonder code)');
check(!isSnow({ frozen: true, wx: '+TSRAGR' }) && !isSnow({ frozen: true, wx: 'SHGS' }) && !isSnow({ frozen: false, wx: 'RA' }) && !isSnow(null), 'hagel en regen niet');

console.log('Hoe de lucht langs de camera gaat');
{
  const still = throughAir([0, 0, 0], null);
  assert.deepEqual(still, [0, 0, FALL_MS]);
  check(true, 'stilstaand, windstil: de vlokken komen recht van boven', `${FALL_MS} m/s`);
  check(streakOf(Math.hypot(...still)) === 0, 'en zijn dan vlokken, geen strepen');
  // Wind from the west blows the flakes east: the camera goes west through them.
  const west = throughAir([0, 0, 0], { dir: 270, kt: 10 });
  check(west[0] < -5 && Math.abs(west[1]) < 1e-9, 'westenwind van 10 kt: ze drijven naar het oosten', `camera ${west[0].toFixed(1)} m/s door de lucht`);
  const fast = throughAir([0, 140 * KT, -3.5], { dir: 270, kt: 15 });
  const speed = Math.hypot(...fast);
  const off = Math.atan2(fast[0], fast[1]) / DEG;
  check(Math.abs(off + 6.1) < 0.5, 'op 140 kt met 15 kt dwarswind komen ze 6° van opzij', `${off.toFixed(1)}°`);
  check(Math.abs(streakOf(speed) - 1.81) < 0.05, 'en zijn het strepen', `${streakOf(speed).toFixed(2)} m per beeld`);
  check(streakOf(5) > 0 && streakOf(5) < 5 * 0.025, 'taxiënd begint het', `${(streakOf(5) * 100).toFixed(1)} cm bij 5 m/s`);
}
{
  const vel = [0, 0, 0];
  for (let i = 0; i < 300; i += 1) follow(vel, [0, 70 / 60, 0], 1 / 60);
  check(Math.abs(vel[1] - 70) < 0.1, 'de snelheid van de camera volgt uit waar hij was', `${vel[1].toFixed(2)} m/s na 5 s`);
  follow(vel, [0, 50000, 0], 1 / 60);
  check(Math.abs(vel[1] - 70) < 0.1, 'een sprong naar een ander veld is geen snelheid', `${JUMP_MS} m/s is de grens`);
  follow(vel, [NaN, 0, 0], 1 / 60);
  follow(vel, [0, 30, 0], 2);
  follow(vel, [0, 0, 0], 0);
  const settled = [0, 0, 0];
  // A camera that bobs a centimetre up and down ten times a second.
  let swing = 0;
  for (let i = 0; i < 600; i += 1) {
    follow(settled, [0, 0, 0.01 * (Math.sin((i + 1) * 2 * Math.PI / 6) - Math.sin(i * 2 * Math.PI / 6))], 1 / 60);
    swing = Math.max(swing, Math.abs(settled[2]));
  }
  check(swing < 0.15 * FALL_MS, 'een toestel dat op zijn wielen deint laat de sneeuw niet zwaaien', `hoogstens ${swing.toFixed(3)} m/s tegen ${FALL_MS} m/s val`);
  check(Math.abs(vel[1] - 70) < 0.1, 'een beeld van twee seconden of een pauze ook niet');
}
{
  // On the stand a flake of the nearest layer crosses the view quickly and
  // one of the furthest slowly: speed over distance, in radians a second.
  const phase = scroll([0, 0, 0, 0], FALL_MS, 0, 1);
  const rate = LAYERS.map((layer, i) => (phase[i] * cellOf(layer, 0).long) / DEG);
  check(Math.abs(rate[3] - (FALL_MS / 1.2) / DEG) < 0.01 && Math.abs(rate[0] - (FALL_MS / 10) / DEG) < 0.01,
    'dichtbij vallen ze snel door het beeld, ver weg langzaam', `${rate[3].toFixed(0)}°/s op 1,2 m, ${rate[0].toFixed(1)}°/s op 10 m`);
  const far = scroll([ROWS - 0.01, 0, 0, 0], 70, streakOf(70), 1);
  check(far.every((x) => x >= 0 && x < ROWS), 'en de stand van het rooster blijft binnen één herhaling', `${ROWS} cellen`);
}
{
  // The axis swings from straight up (on the stand) to straight ahead (in
  // flight) and on to due east: the direction beside it never jumps.
  const side = [1, 0, 0];
  let worst = 0;
  let square = 0;
  for (let i = 0; i <= 400; i += 1) {
    const t = i / 400;
    const raw = t < 0.5 ? [0, Math.sin(t * Math.PI), Math.cos(t * Math.PI)] : [Math.sin((t - 0.5) * Math.PI), Math.cos((t - 0.5) * Math.PI), 0];
    const before = [...side];
    carry(raw, side);
    worst = Math.max(worst, Math.hypot(...side.map((x, k) => x - before[k])));
    square = Math.max(square, Math.abs(dot(side, raw)), Math.abs(Math.hypot(...side) - 1));
  }
  check(worst < 0.02 && square < 1e-9, 'de as draait van omhoog naar vooruit naar het oosten zonder dat het beeld verspringt', `grootste stap ${worst.toFixed(4)}`);
  assert.ok(Math.hypot(...carry([1, 0, 0], [1, 0, 0])) > 0.999);
}

console.log('Wat er op het scherm staat (1280 x 720, 60° breed, stilstaand, kijkend naar de horizon)');
const rest = [0, 0, FALL_MS];
const level = camera(0);
const light = frame(uniforms(0.4, rest), level);
const ordinary = frame(uniforms(1.2, rest), level);
const heavy = frame(uniforms(5, rest), level);
const pct = (x) => `${(x * 100).toFixed(2)} %`;
console.log(`      licht ${light.flakes} vlokken (${pct(light.cover)} van het beeld), gewoon ${ordinary.flakes} (${pct(ordinary.cover)}), zwaar ${heavy.flakes} (${pct(heavy.cover)})`);
check(ordinary.flakes > 200 && ordinary.flakes < 500, 'gewone sneeuw: een paar honderd vlokken', `${ordinary.flakes}`);
check(ordinary.cover > 0.002, 'die samen te zien zijn', `${pct(ordinary.cover)} is ${Math.round(ordinary.cover * W * H)} beeldpunten, ${(ordinary.cover * W * H / ordinary.flakes).toFixed(0)} per vlok`);
check(light.flakes < ordinary.flakes && ordinary.flakes < heavy.flakes, 'licht < gewoon < zwaar');
check(heavy.cover < 0.03, 'ook zware sneeuw bedekt het beeld niet', pct(heavy.cover));
check(frame(uniforms(0, rest), level).flakes === 0, 'en zonder sneeuw staat er niets');
{
  // Looking up at where they come from, and 45° up: as many as level.
  const up45 = frame(uniforms(1.2, rest), camera(0, 45), 2);
  const up80 = frame(uniforms(1.2, rest), camera(0, 80), 2);
  const flat = frame(uniforms(1.2, rest), level, 2);
  console.log(`      kijkend naar de horizon ${flat.flakes}, 45° omhoog ${up45.flakes}, 80° omhoog ${up80.flakes}`);
  check(up45.flakes > 0.5 * flat.flakes && up45.flakes < 2 * flat.flakes, 'overal aan de hemel ongeveer evenveel', `${up45.flakes} tegen ${flat.flakes}`);
  check(up80.flakes < 2 * flat.flakes, 'en geen drom rond het punt waar ze vandaan komen', `${up80.flakes} tegen ${flat.flakes}`);
}

console.log('Geen naden, geen sprongen');
{
  const u = uniforms(5, rest);
  // Round the axis: the same direction called phi and phi - 2 pi.
  let lit = 0;
  let torn = 0;
  for (let i = 0; i < 40000; i += 1) {
    const y = -2 + (i / 40000) * 4;
    const phi = Math.PI - (i % 200) * 0.0005;
    const a = flake(u, [phi, y], 1 / Math.cosh(y), LAYERS[3], 5.5, 3, LEAST);
    const b = flake(u, [phi - 2 * Math.PI, y], 1 / Math.cosh(y), LAYERS[3], 5.5, 3, LEAST);
    if (a.a > 0.2) lit += 1;
    if (Math.abs(a.a - b.a) > 1e-6) torn += 1;
  }
  check(lit > 0 && torn === 0, 'rond de as sluit het rooster', `${lit} punten met een vlok bij de naad, ${torn} verschillen`);
  // And one repeat further on the picture is the same.
  let worst = 0;
  const cam = camera(20, 5);
  const again = { ...u, phase: u.phase.map((x) => x + ROWS) };
  for (let i = 0; i < 20000; i += 1) {
    const dir = rayAt(cam, (i * 7919) % W, (i * 104729) % H);
    const a = pixel(u, dir, LEAST);
    const b = pixel(again, dir, LEAST);
    a.forEach((hit, k) => { worst = Math.max(worst, Math.abs(hit.a - b[k].a)); });
  }
  check(worst < 1e-6, 'één herhaling verder staat hetzelfde beeld', `grootste verschil ${worst.toExponential(1)}`);
}
{
  // Let it snow past fixed directions in small steps: a flake that arrives
  // or leaves in one step would be a flicker in the picture.
  let jump = 0;
  let seen = 0;
  const cam = camera(0, 20);
  const steps = 3000;
  for (let ray = 0; ray < 120; ray += 1) {
    const dir = rayAt(cam, (ray * 211) % W, (ray * 137) % H);
    let before = null;
    for (let s = 0; s < steps; s += 1) {
      // A thousandth of a cell a step.
      const u = uniforms(5, rest, [0, 1, 2, 3].map((k) => 7.7 + k * 13 + s * 0.001));
      const hits = pixel(u, dir, LEAST * (ray % 2 ? 3 : 1));
      const a = hits[ray % 4].a;
      if (before !== null) jump = Math.max(jump, Math.abs(a - before));
      if (a > 0.5) seen += 1;
      before = a;
    }
  }
  check(seen > 0, 'er komen vlokken door de straal', `${seen} stappen met een vlok`);
  check(jump < 0.08, 'en geen komt of gaat in één stap', `grootste stap ${jump.toFixed(3)} per duizendste cel`);
}

console.log('Op 140 kt, recht vooruit kijkend');
{
  const air = throughAir([0, 140 * KT, 0], null);
  const u = uniforms(1.2, air);
  const ahead = frame(u, level, 2);
  console.log(`      ${ahead.flakes} strepen, ${pct(ahead.cover)} van het beeld`);
  check(ahead.flakes > 40 && ahead.flakes < 600, 'er staan strepen', `${ahead.flakes}`);
  check(ahead.cover < 0.05, 'die het beeld niet dichtsmeren', pct(ahead.cover));
  // How far one reaches along the way it moves (outwards from the point it
  // comes from, which is the middle of the screen plus the fall) and across
  // that: the run of lit samples each way through a lit pixel.
  const reach = { along: [], across: [] };
  // Where on the screen they come from.
  const vy = H / 2 - (air[2] / air[1]) / TAN_Y * (H / 2);
  for (let i = 0; i < 200000 && reach.along.length < 40; i += 1) {
    const x0 = (i * 7919) % W;
    const y0 = (i * 104729) % H;
    const at = (x, y) => pixel(u, rayAt(level, x, y), LEAST)[2];
    const start = at(x0, y0);
    if (start.a < 0.08) continue;
    const run = (dx, dy) => {
      let n = 1;
      for (const sign of [1, -1]) {
        for (let k = 1; k < 600; k += 1) {
          const hit = at(x0 + sign * dx * k, y0 + sign * dy * k);
          if (hit.id !== start.id || hit.a < 0.03) break;
          n += 1;
        }
      }
      return n;
    };
    const dx = x0 - W / 2;
    const dy = y0 - vy;
    const n = Math.hypot(dx, dy);
    if (n < 150) continue;
    reach.along.push(run(dx / n, dy / n));
    reach.across.push(run(-dy / n, dx / n));
  }
  const mean = (list) => list.reduce((a, b) => a + b, 0) / Math.max(1, list.length);
  check(reach.along.length >= 20, 'op 2,5 m afstand gemeten', `${reach.along.length} strepen`);
  check(mean(reach.along) > 8 * mean(reach.across) && mean(reach.along) < W / 4, 'lang in de richting waarin ze gaan, weg van het punt waar ze vandaan komen', `${mean(reach.along).toFixed(0)} px lang, ${mean(reach.across).toFixed(1)} px breed`);
}

console.log('De shader rekent met dezelfde getallen');
for (const [name, value] of Object.entries({ FLAKE_M, LEAST_PX, LEAST_RAD, WIDEST, MARGIN, LONGEST, STREAK_FADE, STREAK_FILL, FULLEST })) {
  check(FS.includes(`const float ${name} = ${value};`), `${name} = ${value}`);
}
check(FS.includes(`const float ROWS = ${ROWS}.0;`), `ROWS = ${ROWS}`);
const glsl = (x) => (Number.isInteger(x) ? `${x}.0` : String(x));
check(LAYERS.length === 4 && LAYERS.every(({ dist, cells }, i) => FS.includes(`flake(at, sine, ${glsl(dist)}, ${glsl(cells)}, phase.${'xyzw'[i]},`)), `vier lagen: ${LAYERS.map((layer) => layer.dist).join(', ')} m`);
check(LAYERS.every(({ cells }) => Number.isInteger(cells)), 'een heel aantal cellen rond de as');
check(MARGIN >= WIDEST && MARGIN < 0.5, 'een vlok blijft heel binnen zijn cel', `${MARGIN} >= ${WIDEST}`);
check(LAYERS.every((layer) => (FLAKE_M * 1.2) / layer.dist <= WIDEST * cellOf(layer, 0).wide), 'de grootste vlok past in elke laag');

if (bad) {
  console.error(`\n${bad} mislukt`);
  process.exit(1);
}
console.log('\nHet sneeuwt zoals het hoort.');
