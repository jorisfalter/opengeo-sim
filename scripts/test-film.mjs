// A flight of ten minutes, and the film that comes out of it.
import assert from 'node:assert/strict';
import { createTrack, highlights, worthSeeing } from '../src/fly/highlights.js';

const DEG = Math.PI / 180;
const track = createTrack();
const a = { lat: 50.9, lon: 4.48, alt: 60, agl: 0, heading: 0, pitch: 0, bank: 0, groundSpeed: 0, onGround: true, throttle: 0 };
let clock = 0;
const fly = (seconds, change) => {
  for (let i = 0; i < seconds * 30; i += 1) {
    change(1 / 30);
    a.lat += (Math.cos(a.heading) * a.groundSpeed) / 30 / 111320;
    a.lon += (Math.sin(a.heading) * a.groundSpeed) / 30 / 111320 / Math.cos(a.lat * DEG);
    a.alt = 60 + a.agl;
    clock += 1 / 30;
    track.add(1 / 30, a);
  }
};
fly(20, () => {});
assert.ok(!worthSeeing(highlights(track.rows)), 'standing still is no film');
fly(20, () => { a.groundSpeed = 8; });
fly(10, (dt) => { a.heading += 9 * DEG * dt; });
const taxiTurn = clock - 5;
fly(40, () => {});
fly(25, (dt) => { a.groundSpeed += 2.6 * dt; });
a.onGround = false;
const off = clock;
fly(60, (dt) => { a.agl += 8 * dt; a.pitch = 8 * DEG; });
fly(60, () => { a.pitch = 0; });
fly(20, (dt) => { a.bank = 30 * DEG; a.heading += 4 * DEG * dt; });
const turn = clock - 10;
fly(60, () => { a.bank = 0; });
fly(96, (dt) => { a.agl = Math.max(0, a.agl - 5 * dt); });
a.agl = 0; a.onGround = true;
const down = clock;
// A bounce, which is not another landing.
fly(1, () => { a.agl = 0.4; a.onGround = false; });
a.agl = 0; a.onGround = true;
fly(25, (dt) => { a.groundSpeed = Math.max(6, a.groundSpeed - 3 * dt); });
fly(10, (dt) => { a.heading -= 9 * DEG * dt; });
fly(15, () => { a.groundSpeed = 0; });

const shots = highlights(track.rows);
const by = Object.fromEntries(shots.map((s) => [s.kind, s]));
assert.deepEqual(shots.map((s) => s.kind), ['taxi', 'takeoff', 'turn', 'final', 'landing', 'taxi-in']);
const holds = (s, t) => assert.ok(s.from < t && s.to > t, `${s.kind} ${s.from.toFixed(0)}-${s.to.toFixed(0)} misses ${t.toFixed(0)}`);
holds(by.taxi, taxiTurn); holds(by.takeoff, off); assert.ok(by.turn.from >= turn - 11 && by.turn.to <= turn + 11); holds(by.landing, down);
const length = shots.reduce((sum, s) => sum + (s.to - s.from) / s.rate, 0);
assert.ok(length > 40 && length < 80, `${length.toFixed(0)} s of film`);
assert.ok(worthSeeing(shots));

// Smooth between the samples: no step in speed from frame to frame.
let worst = 0;
let before = null;
for (let t = by.takeoff.from; t < by.takeoff.to; t += 1 / 60) {
  const [p, q] = [track.pose(t), track.pose(t + 1 / 60)];
  const v = Math.hypot((q.lat - p.lat) * 111320, (q.lon - p.lon) * 111320 * Math.cos(p.lat * DEG)) * 60;
  if (before) worst = Math.max(worst, Math.abs(v - before));
  before = v;
}
assert.ok(worst < 1, `${worst.toFixed(2)} m/s between two frames`);
// Heading through north the short way.
const north = createTrack();
north.add(0.1, { ...a, heading: 359 * DEG }); north.add(0.3, { ...a, heading: 1 * DEG });
assert.ok(Math.abs(Math.sin(north.pose(0.25).heading)) < 0.03);
// Put down at another field: a new flight.
track.add(0.1, { ...a, lat: 40 });
assert.equal(track.rows.length, 1);
console.log('Alles goed.', shots.map((s) => `${s.kind} ${(s.to - s.from).toFixed(0)}s`).join(', '));
