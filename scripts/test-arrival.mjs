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
// Lined up by your own way, inside the join: the downwind and the base that
// were still to come are behind you, for the line and for NAV. Joris,
// 2026-12-28, GCRR to GCFV's 01: plotted from north of the field, a tight
// circuit by hand, and on short final the line still pointed back to
// "DOWNWIND 01" six kilometres to the side.
{
  const gcfv = { ident: 'GCFV', runway: '01', lat: 28.4365, lon: -13.8697, course: 2, elevFt: 85, lengthM: 3400 };
  const at = (x, y) => {
    const c = gcfv.course * DEG;
    return {
      lat: gcfv.lat + (Math.cos(c) * y - Math.sin(c) * x) / 111320,
      lon: gcfv.lon + (Math.sin(c) * y + Math.cos(c) * x) / (111320 * Math.cos(gcfv.lat * DEG)),
    };
  };
  const fly = (path, { from = at(500, 20000), stop } = {}) => {
    const said = [];
    const arrival = createArrival({ onNotice: (m) => said.push(m) });
    const plan = createPlan();
    plan.add({ name: 'GCFV Fuerteventura', lat: gcfv.lat + 0.015, lon: gcfv.lon });
    const a = { ...from, heading: 182 * DEG, speed: 60, onGround: false };
    plan.arm(a);
    plan.approach(arrival.update(gcfv, a), gcfv, arrival.from);
    const first = arrival.ahead.map((f) => f.name.split(' ')[0]);
    for (const [x, y, h] of path) {
      Object.assign(a, at(x, y), { heading: h * DEG });
      plan.approach(arrival.update(gcfv, a), gcfv, arrival.from);
      if (stop?.(x, y)) break;
    }
    return { first, arrival, plan, a, said };
  };
  const leg = (out, [x0, y0], [x1, y1], h) => {
    const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 100);
    for (let i = 1; i <= n; i++) out.push([x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n, h]);
    return out;
  };
  const circuit = (finalY) => {
    const path = leg([], [500, 20000], [2000, 18000], 160);
    leg(path, [2000, 18000], [2000, finalY], 182);
    leg(path, [2000, finalY], [0, finalY], 272);
    return leg(path, [0, finalY], [0, -400], 2);
  };

  // A tight circuit, turned in at three kilometres.
  let r = fly(circuit(-3000));
  assert.deepEqual(r.first, ['DOWNWIND', 'BASE', 'JOIN', 'FINAL'], 'plotted from over the top');
  assert.equal(r.arrival.ahead.length, 0, `short final, still ahead: ${r.arrival.ahead.map((f) => f.name)}`);
  assert.ok(r.said.includes('On final, runway 01'), r.said.join(' | '));
  // NAV, pressed now, flies down the runway and not off to a downwind.
  let g = r.plan.guide({ ...r.a, ...at(0, -2500) });
  let off = Math.abs(Math.atan2(Math.sin(g.heading - 2 * DEG), Math.cos(g.heading - 2 * DEG))) / DEG;
  assert.ok(off < 5, `NAV on short final turns ${off.toFixed(0)} degrees off the runway`);

  // Turned in at twelve kilometres, outside FINAL: that one is still to come,
  // and the leg to it lies down the centreline, not across from the north.
  r = fly(circuit(-12000), { stop: (x, y) => x === 0 && y > -11000 });
  assert.deepEqual(r.arrival.ahead.map((f) => f.name.split(' ')[0]), ['FINAL']);
  g = r.plan.guide({ ...r.a, ...at(400, -11000) });
  off = Math.atan2(Math.sin(g.heading - 2 * DEG), Math.cos(g.heading - 2 * DEG)) / DEG;
  assert.ok(off < 0 && off > -20, `400 m right of the centreline NAV steers ${off.toFixed(0)} degrees`);

  // Not on final: on the downwind, abeam, and on a base leg across the
  // centreline nothing is skipped.
  r = fly(leg(leg([], [500, 20000], [2000, 18000], 160), [2000, 18000], [2000, -2000], 182));
  assert.equal(r.arrival.ahead[0].name, 'DOWNWIND 01', 'downwind, the other way');
  r = fly(leg([], [6500, -12000], [-3000, -12000], 272), { from: at(6500, -12000) });
  assert.ok(r.arrival.ahead.length >= 2, `a base leg across the centreline: ${r.arrival.ahead.map((f) => f.name)}`);
  // Drawn ahead of time from a waypoint that is on final itself, which is
  // how main.js does it while other waypoints come first: the way round by
  // base is meant there as well, and lined up at that waypoint keeps it.
  {
    const arrival = createArrival();
    arrival.update(gcfv, { ...at(0, -8000), onGround: true });
    const inbound = { ...at(0, -7900), heading: 2 * DEG, speed: 100, onGround: false };
    assert.equal(arrival.update(gcfv, inbound).length, 4, 'a last waypoint on final');
  }
  // Nor is it cut short when it is drawn on final while pointing across it,
  // and NAV's own turn onto the way round passes the runway's heading.
  for (const [y, h] of [[-5000, -80], [-9000, -60], [-12000, -50]]) {
    const start = { ...at(0, y), heading: (h + 2) * DEG, speed: 75, onGround: false };
    const arrival = createArrival();
    const plan = createPlan();
    plan.add({ name: 'GCFV Fuerteventura', lat: gcfv.lat + 0.015, lon: gcfv.lon });
    plan.arm(start);
    plan.approach(arrival.update(gcfv, start), gcfv, arrival.from);
    const a = { ...start };
    const most = (9.81 * Math.tan(25 * DEG)) / a.speed / 2;
    let furthest = y;
    for (let t = 0; t < 1200 && arrival.ahead.length; t += 0.5) {
      const want = plan.guide(a).heading - a.heading;
      a.heading += Math.max(-most, Math.min(most, Math.atan2(Math.sin(want), Math.cos(want))));
      const s = seenFrom(gcfv, a);
      const off = a.heading - 2 * DEG;
      Object.assign(a, at(s.x + Math.sin(off) * a.speed / 2, s.y + Math.cos(off) * a.speed / 2));
      furthest = Math.min(furthest, seenFrom(gcfv, a).y);
      plan.approach(arrival.update(gcfv, a), gcfv, arrival.from);
    }
    assert.equal(arrival.ahead.length, 0, `from ${y} m, heading ${h}: round and in`);
    assert.ok(furthest < -13000, `from ${y} m, heading ${h}: the way round was cut at ${Math.round(furthest)} m`);
  }
  // Far off to the side but pointing the right way is not final either.
  r = fly(leg([], [3000, -9000], [3000, -2000], 2), { from: at(3000, -14000) });
  assert.ok(r.arrival.ahead.length >= 1, 'three kilometres beside the centreline');
}

console.log(`Alles goed. Hoogstens ${Math.round(worst)} m naast de hartlijn.`);
