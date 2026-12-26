// The way in to a runway, flown from every direction.
//   node scripts/test-arrival.mjs
import assert from 'node:assert/strict';
import { arrivalFixes, createArrival, seenFrom } from '../src/fly/arrival.js';
import { createPlan } from '../src/fly/plan.js';

const DEG = Math.PI / 180;
// Charleroi's 24, from Joris' flight.
const end = { ident: 'EBCI', runway: '24', lat: 50.4686, lon: 4.4748, course: 243, elevFt: 614, lengthM: 2550 };
const names = (from) => arrivalFixes(end, from).map((f) => f.name.split(' ')[0]);
assert.deepEqual(names({ lat: 50.6, lon: 4.9 }), ['JOIN', 'FINAL'], 'straight in from the north-east');
assert.ok(names({ lat: 50.40, lon: 4.2 }).includes('BASE'), 'round from the far side');
const [, final] = arrivalFixes(end, { lat: 50.6, lon: 4.9 });
assert.ok(Math.abs(seenFrom(end, final).x) < 1 && Math.abs(seenFrom(end, final).y + 9260) < 1);
assert.ok(final.ft >= 2000 && final.ft <= 2300, `final at ${final.ft} ft`);

let worst = 0;
for (const far of [15000, 45000]) {
  for (let from = 0; from < 360; from += 15) {
    const a = {
      lat: end.lat + (Math.cos(from * DEG) * far) / 111320,
      lon: end.lon + (Math.sin(from * DEG) * far) / (111320 * Math.cos(end.lat * DEG)),
      heading: (from + 180) * DEG, speed: 95, alt: 900, onGround: false,
    };
    const plan = createPlan();
    plan.add({ name: 'EBCI Charleroi', lat: 50.4592, lon: 4.4538 });
    plan.arm(a);
    const arrival = createArrival();
    let inside = null;
    for (let t = 0; t < 2400 && !inside; t += 1) {
      plan.approach(arrival.update(end, a), end);
      const g = plan.guide(a);
      assert.ok(g, `from ${from}: the plan ran out in the air`);
      // Twenty-five degrees of bank and no more.
      let turn = g.heading - a.heading;
      turn = Math.atan2(Math.sin(turn), Math.cos(turn));
      const most = (9.81 * Math.tan(25 * DEG)) / a.speed;
      a.heading += Math.max(-most, Math.min(most, turn));
      a.lat += (Math.cos(a.heading) * a.speed) / 111320;
      a.lon += (Math.sin(a.heading) * a.speed) / (111320 * Math.cos(a.lat * DEG));
      const p = seenFrom(end, a);
      if (!arrival.ahead.length && p.y > -4000 && p.y < 0) inside = p;
    }
    assert.ok(inside, `from ${from} at ${far} m it never got there`);
    const off = Math.abs(Math.atan2(Math.sin(a.heading - end.course * DEG), Math.cos(a.heading - end.course * DEG))) / DEG;
    assert.ok(off < 12, `from ${from}: ${off.toFixed(0)} degrees off the runway`);
    worst = Math.max(worst, Math.abs(inside.x));
  }
}
assert.ok(worst < 400, `${Math.round(worst)} m beside the centreline two miles out`);

const plan = createPlan();
plan.add({ name: 'EBNM Namur', lat: 50.488, lon: 4.769 });
plan.add({ name: 'EBCI Charleroi', lat: 50.4592, lon: 4.4538 });
plan.approach(arrivalFixes(end, plan.points[0]), end);
assert.equal(plan.points.length, 2, 'the plan sheet keeps only what was planned');
assert.equal(plan.line[0].name, 'EBNM Namur');
assert.equal(plan.line[plan.line.length - 1].name, 'EBCI Charleroi');
assert.ok(plan.line.length > 3);
assert.equal(plan.preview({ lat: 50.9, lon: 4.5 }).last.name, 'EBCI Charleroi');
console.log(`Alles goed. Hoogstens ${Math.round(worst)} m naast de hartlijn.`);
