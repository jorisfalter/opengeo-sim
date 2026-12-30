#!/usr/bin/env node
// What touch-and-go circuits do to a field of light aircraft.
//
//   node scripts/measure-circuits.mjs
//
// The same field flown with and without them (aerodrome.js' `circuits`), at
// several rates and with several draws: what the tower would count in an hour
// (a touch-and-go is two movements), how often two are on the runway, how
// near two come to each other at one height, and how much of the time there
// is somebody in the air to look at.
const { createAerodrome, offset, place } = await import('../src/fly/aerodrome.js');
const { metres } = await import('../src/fly/ground.js');

function seeded(n) { let s = n; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

/** A runway, a parallel taxiway and ten small stands, as in test-traffic.mjs. */
export function drawn(lengthM = 2800) {
  const end = { ident: 'TEST', runway: '09', pair: 0, lat: 50, lon: 5, course: 90, lengthM, widthM: 30, elevFt: 0 };
  const nodes = new Map(); const adj = new Map(); const onRunway = new Set();
  const put = (id, a, r) => { nodes.set(id, offset(end, a, r)); adj.set(id, []); return id; };
  const join = (a, b) => { const cost = metres(nodes.get(a), nodes.get(b)); adj.get(a).push({ to: b, cost }); adj.get(b).push({ to: a, cost }); };
  const xs = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(f * (lengthM - 20)));
  xs.forEach((x, i) => { onRunway.add(put(`r${i}`, x, 0)); put(`h${i}`, x, 90); put(`t${i}`, x, 180); join(`r${i}`, `h${i}`); join(`h${i}`, `t${i}`); });
  for (let i = 1; i < 5; i += 1) { join(`r${i - 1}`, `r${i}`); join(`t${i - 1}`, `t${i}`); }
  put('a0', xs[2], 300); join('t2', 'a0');
  const stands = [];
  for (let i = 0; i < 10; i += 1) {
    put(`a${i + 1}`, xs[2] + (i + 1) * 60, 300); join(`a${i}`, `a${i + 1}`);
    put(`s${i}`, xs[2] + (i + 1) * 60, 370); join(`a${i + 1}`, `s${i}`);
    stands.push({ id: `s${i}`, ...nodes.get(`s${i}`), ref: `A${i + 1}`, pitch: 20 });
  }
  return { landing: end, graph: { nodes, adj, onRunway, stands, holds: [{ id: 'h0', ...nodes.get('h0'), runways: ['09'] }], taxiways: 1 } };
}

/** Hours of one field; what was counted. */
export function fly({ perHour, circuits, seed, hours = 4, jets = 0, lengthM = 2800, made = drawn(lengthM) }) {
  const random = seeded(seed * 7919 + 13); let n = 0;
  const count = { landings: 0, takeoffs: 0, touches: 0, rounds: 0, left: 0 };
  const sim = createAerodrome({
    ...made, perHour, parked: 6, circuits, random: seeded(seed), name: () => ({ sign: `N${(n += 1)}`, type: random() < jets ? 'CNJ' : 'CNA' }),
    say: (kind) => {
      if (kind === 'vacated') count.landings += 1;
      if (kind === 'airborne') count.takeoffs += 1;
      if (kind === 'touchAndGo') count.touches += 1;
      if (kind === 'goAround') count.rounds += 1;
      if (kind === 'leftCircuit') count.left += 1;
    },
  });
  let two = 0; let nearest = Infinity; let nearestCircuit = Infinity; let inSight = 0; let most = 0; let steps = 0; let jump = 0; let low = 0;
  const was = new Map();
  const { landing } = sim;
  for (let t = 0; t < hours * 3600; t += 1) {
    sim.update(1);
    steps += 1;
    const onIt = sim.crafts.filter((c) => c.alt < 3 && ['landing', 'takeoff', 'ready'].includes(c.phase));
    if (onIt.length > 1) two += 1;
    const air = sim.crafts.filter((c) => c.alt > 30);
    for (let i = 0; i < air.length; i += 1) {
      for (let j = i + 1; j < air.length; j += 1) {
        if (Math.abs(air[i].alt - air[j].alt) >= 100) continue;
        const d = metres(air[i], air[j]);
        nearest = Math.min(nearest, d);
        // And to somebody in the circuit: the rest is as it was without them.
        if (air[i].circuit || air[j].circuit) nearestCircuit = Math.min(nearestCircuit, d);
      }
    }
    // In the air within three kilometres of the runway: what you see from the apron.
    const near = air.filter((c) => { const p = place(landing, c); return Math.abs(p.right) < 3000 && p.along > -4500 && p.along < landing.lengthM + 3000; });
    if (near.length) inSight += 1;
    most = Math.max(most, sim.crafts.filter((c) => c.circuit && c.alt > 30).length);
    for (const c of sim.crafts) {
      const before = was.get(c.id);
      if (before) {
        // Somebody in the circuit, from one second to the next: no further than it flies, no step in height.
        if (c.circuit && c.alt > 1 && (metres(before, c) > c.speed * 1.3 + 3 || Math.abs(before.alt - c.alt) > 6)) jump += 1;
      }
      // Somebody in the circuit below a hundred metres anywhere but over the runway's line.
      if (c.circuit && c.phase === 'final' && c.alt < 100 && Math.abs(place(landing, c).right) > 200) low += 1;
      was.set(c.id, { lat: c.lat, lon: c.lon, alt: c.alt });
    }
  }
  const movements = count.landings + count.takeoffs + 2 * count.touches;
  return { ...count, movements: movements / hours, two, nearest, nearestCircuit, inSight: inSight / steps, most, jump, low, hours };
}

/**
 * You at the holding point of that field, once for every seed: the seconds
 * until the runway is yours, in order, and how often somebody then landed on
 * it while you lined up and rolled.
 */
export function waits({ perHour, circuits, seeds, jets = 0, lengthM = 2800 }) {
  const seconds = []; let landedOn = 0;
  for (const seed of seeds) {
    const random = seeded(seed * 7919 + 13); let n = 0; let wait = 0;
    const sim = createAerodrome({ ...drawn(lengthM), perHour, parked: 6, circuits, random: seeded(seed), name: () => ({ sign: `N${(n += 1)}`, type: random() < jets ? 'CNJ' : 'CNA' }) });
    sim.lead(1500 + seed * 37);
    const you = (along, right, speed) => ({ ...offset(sim.landing, along, right), aglM: 0, onGround: true, heading: 90, speed });
    sim.wait(true);
    for (; wait < 1500 && sim.conflict(); wait += 1) sim.update(1, you(0, 90, 0));
    seconds.push(wait);
    sim.wait(false); sim.hold(true);
    // Twenty seconds to the runway, ten to line up, and half a minute of rolling.
    for (let t = 0; t < 60; t += 1) {
      sim.update(1, t < 20 ? you(0, 90, 3) : you(Math.min(lengthM, 1.2 * Math.max(0, t - 30) ** 2), 0, t < 30 ? 3 : 30));
      if (t >= 20 && sim.crafts.some((c) => c.phase === 'landing')) { landedOn += 1; break; }
    }
  }
  return { seconds: seconds.sort((a, b) => a - b), landedOn };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const row = (label, runs) => {
    const sum = (key) => runs.reduce((a, r) => a + r[key], 0);
    const hours = sum('hours');
    console.log(`${label.padEnd(44)} ${(sum('movements') / runs.length).toFixed(1).padStart(5)} counted/h  (${(sum('landings') / hours).toFixed(1)} land, ${(sum('takeoffs') / hours).toFixed(1)} leave, ${(sum('touches') / hours).toFixed(1)} touch-and-go)  in sight ${Math.round((100 * sum('inSight')) / runs.length)} %  most in circuit ${Math.max(...runs.map((r) => r.most))}  two on runway ${sum('two')} s  nearest ${Math.round(Math.min(...runs.map((r) => r.nearest)))} m (to the circuit ${Math.round(Math.min(...runs.map((r) => r.nearestCircuit)))} m)  go-arounds ${sum('rounds')}  gave up ${sum('left')}  jumps ${sum('jump')}  low ${sum('low')}`);
  };
  const seeds = Array.from({ length: 8 }, (_, i) => i + 1);
  for (const [name, lengthM, jets] of [['long runway, 3 in 10 jets', 2800, 0.3], ['1,000 m of asphalt, propellers', 1000, 0]]) {
    console.log(`\n${name}`);
    for (const perHour of [3, 12, 24, 36, 48]) {
      for (const circuits of [0, 1 / 6, 0.45]) {
        row(`  asked ${String(perHour).padStart(2)}/h, circuits ${circuits.toFixed(2)}`, seeds.map((seed) => fly({ perHour, circuits, seed, jets, lengthM })));
      }
    }
  }
}
