// The vehicles round a parked airliner, against the airliner itself.
//
//   npm run test:apron
//
// apron.js puts a loader, a baggage train, a fuel truck, a power unit, a
// caterer and a tug within a hand's breadth of an aeroplane, by formula, for
// every size it is drawn at. Here the boxes they are made of are laid
// against the triangles of public/fly/liners and props: at rest, at work, on
// the way there and back, and while the aeroplane is pushed. And an hour of a
// field is flown, for the order it all happens in.
import { readFileSync } from 'node:fs';
import { PREP_S, createAerodrome, offset, place } from '../src/fly/aerodrome.js';
import { metres } from '../src/fly/ground.js';
import { SHAPES, TRAIN_FROM, along, createApron, homes, measures, onGlobe, standSize, still, ways } from '../src/fly/apron.js';

const DEG = Math.PI / 180;
let bad = 0;
const check = (what, ok, detail = '') => { if (!ok) bad += 1; console.log(`${ok ? '  ok ' : '  XX '} ${what}${detail ? ` — ${detail}` : ''}`); };
function seeded(n) { let s = n; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

/** The triangles of a model, in the frame of a stand: right, ahead, up from the ground. */
function triangles(file) {
  const b = readFileSync(file);
  const size = b.readUInt32LE(12);
  const json = JSON.parse(b.subarray(20, 20 + size));
  const bin = b.subarray(20 + size + 8);
  const read = (k) => {
    const a = json.accessors[k]; const v = json.bufferViews[a.bufferView];
    const at = (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
    const n = a.count * (a.type === 'VEC3' ? 3 : 1);
    return Array.from({ length: n }, (_, i) => (a.componentType === 5126 ? bin.readFloatLE(at + i * 4) : a.componentType === 5125 ? bin.readUInt32LE(at + i * 4) : bin.readUInt16LE(at + i * 2)));
  };
  const out = [];
  let low = Infinity;
  for (const node of json.nodes) {
    if (['shade', 'spin'].includes(node.name)) continue;
    for (const p of json.meshes[node.mesh].primitives) {
      const v = read(p.attributes.POSITION); const idx = read(p.indices);
      for (let i = 1; i < v.length; i += 3) low = Math.min(low, v[i]);
      for (let i = 0; i < idx.length; i += 3) out.push([0, 1, 2].map((k) => { const j = idx[i + k] * 3; return [v[j], -v[j + 2], v[j + 1]]; }));
    }
  }
  return out.map((t) => t.map(([x, y, z]) => [x, y, z - low]));
}
const MODELS = { jet: triangles('public/fly/liners/0.glb'), prop: triangles('public/fly/props/0.glb') };

/** Whether a triangle touches a box of these half sizes round the origin. */
function touches(t, half) {
  const e = [0, 1, 2].map((i) => t[(i + 1) % 3].map((v, k) => v - t[i][k]));
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const units = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (const axis of [...units, cross(e[0], e[1]), ...e.flatMap((v) => units.map((u) => cross(u, v)))]) {
    const p = t.map((v) => v[0] * axis[0] + v[1] * axis[1] + v[2] * axis[2]);
    const r = half.reduce((sum, h, k) => sum + h * Math.abs(axis[k]), 0);
    if (Math.min(...p) > r || Math.max(...p) < -r) return false;
  }
  return true;
}
/** A model at one size as numbers in a row: a triangle's middle and reach, then its corners. */
const sized = new Map();
function solid(model, size) {
  const key = `${model === MODELS.jet}${size}`;
  if (!sized.has(key)) {
    sized.set(key, model.map((t) => {
      const v = t.map((p) => p.map((x) => x * size));
      const mid = [0, 1, 2].map((k) => (Math.min(...v.map((p) => p[k])) + Math.max(...v.map((p) => p[k]))) / 2);
      return { v, mid, r: Math.max(...v.map((p) => Math.hypot(p[0] - mid[0], p[1] - mid[1], p[2] - mid[2]))) };
    }));
  }
  return sized.get(key);
}
/** The first box of a vehicle that is in the aeroplane, moved `back` metres off its stand. */
function hits(v, model, size, back = 0) {
  const [s, c] = [Math.sin(v.heading * DEG), Math.cos(v.heading * DEG)];
  const turned = SHAPES[v.kind](v.paint ?? 0, v);
  const reach = Math.max(...turned.map((b) => Math.hypot(b.x, b.y) + Math.hypot(b.w, b.l) / 2));
  const top = Math.max(...turned.map((b) => b.z + b.h + Math.abs(Math.sin(b.pitch * DEG)) * b.l));
  for (const { v: corners, mid, r } of solid(model, size)) {
    // Too far off or too high for any of it: nearly every triangle.
    if (mid[2] - r > top || (mid[0] - v.x) ** 2 + (mid[1] - back - v.y) ** 2 > (reach + r) ** 2) continue;
    const into = ([x, y, z]) => { const [dx, dy] = [x - v.x, y - back - v.y]; return [dx * c - dy * s, dx * s + dy * c, z]; };
    const m = into(mid);
    let local = null;
    for (const b of turned) {
      const far = Math.hypot(b.w, b.l, b.h * 2) / 2 + r;
      if ((m[0] - b.x) ** 2 + (m[1] - b.y) ** 2 + (m[2] - b.z) ** 2 > (far + b.h) ** 2) continue;
      local ??= corners.map(into);
      const [ps, pc] = [Math.sin(b.pitch * DEG), Math.cos(b.pitch * DEG)];
      const q = local.map(([x, y, z]) => { const [dy, dz] = [y - b.y, z - b.z]; return [x - b.x, dy * pc + dz * ps, dz * pc - dy * ps - b.h / 2]; });
      if (touches(q, [b.w / 2, b.l / 2, b.h / 2])) return b;
    }
  }
  return null;
}

const TYPES = { E90: 'jet', 320: 'jet', 738: 'jet', '77W': 'jet', AT7: 'prop', AT4: 'prop', SF3: 'prop' };
check('a Cessna, a business jet and a Beech have none of it', [measures('CNA'), measures('CNJ'), measures('BE1')].every((m) => m === null));

const inAeroplane = []; const inEachOther = []; const pushedInto = []; let looked = 0; let tight = 0;
for (const [type, kind] of Object.entries(TYPES)) {
  const m = measures(type); const model = MODELS[kind];
  for (const size of [0.8, 1, 1.55].filter((s) => s >= m.stand)) {
    const w = ways(m, size); const h = homes(size);
    const note = (v, where, back = 0) => { looked += 1; const b = hits(v, model, m.size, back); if (b) (back ? pushedInto : inAeroplane).push(`${type}/${size} ${v.kind} ${where}`); };
    const run = (line, from, more, count = 1) => {
      for (let s = from; s <= line.length + 1e-6; s += Math.max(0.5, (line.length - from) / 40)) for (let k = 0; k < count; k += 1) note({ ...along(line, Math.min(s, line.length) - k * 3.5), ...more, kind: more.kind ?? (k ? 'cart' : 'tractor') }, `at ${Math.round(s)} m`);
    };
    run(w.loader, 0, { kind: 'loader', sill: m.sill });
    if (w.fuel) run(w.fuel, 0, { kind: 'fuel' });
    run(w.train.out, TRAIN_FROM, {}, 3);
    run(w.train.back, TRAIN_FROM, {}, 3);
    note({ x: h.power[0], y: h.power[1], heading: 0, kind: 'power' }, 'waiting');
    const tugKind = m.prop ? 'bartug' : 'tug'; const big = size > 1.2 ? 1.3 : 1;
    for (let s = 0; s <= w.tug.length; s += 0.5) { const p = along(w.tug, s); note({ ...p, heading: p.heading + 180, kind: tugKind, big }, 'driving up'); }
    // Pushed: everything home, and it goes back past them.
    const home = [{ ...along(w.loader, 0), kind: 'loader', sill: m.sill }, { x: h.fuel, y: h.y, heading: 180, kind: 'fuel' }, { x: h.power[0], y: h.power[1], heading: 0, kind: 'power' },
      ...[0, 1, 2].map((k) => ({ ...along(w.train.out, TRAIN_FROM - k * 3.5), kind: k ? 'cart' : 'tractor' }))];
    for (let back = 1; back < 60; back += 1.5) for (const v of home) note(v, `with it ${back} m back`, back);
    // Two vehicles in one place: at home, and at work, by their outlines.
    const lane = (list, where) => {
      const flat = list.flatMap((v) => SHAPES[v.kind](0, v).map((b) => { const [s, c] = [Math.sin(v.heading * DEG), Math.cos(v.heading * DEG)]; return { v, x: v.x + c * b.x + s * b.y, y: v.y - s * b.x + c * b.y, ex: (Math.abs(c) * b.w + Math.abs(s) * b.l) / 2, ey: (Math.abs(s) * b.w + Math.abs(c) * b.l) / 2, s: Math.abs(s * c) }; }));
      for (const a of flat) for (const b of flat) if (a.v !== b.v && !(a.v.kind === 'cart' || b.v.kind === 'cart') && a.s < 0.02 && b.s < 0.02 && Math.abs(a.x - b.x) < a.ex + b.ex && Math.abs(a.y - b.y) < a.ey + b.ey) inEachOther.push(`${type}/${size} ${a.v.kind}-${b.v.kind} ${where}`);
    };
    lane(home, 'home');
    lane([{ ...along(w.loader, w.loader.length), kind: 'loader', sill: m.sill }, ...(w.fuel ? [{ ...along(w.fuel, w.fuel.length), kind: 'fuel' }] : []), ...[0, 1, 2].map((k) => ({ ...along(w.train.out, w.train.out.length - k * 3.5), kind: k ? 'cart' : 'tractor' }))], 'at work');
    // The belt really ends at the hold.
    const front = along(w.loader, w.loader.length).x - 3;
    tight = Math.max(tight, front - m.hull);
    // And nothing outside the room the stand has.
    const widest = Math.max(...w.train.back.line.map(([x]) => x)) + 0.8;
    if (widest > ({ 0.8: 31, 1: 38, 1.55: 62 })[size] / 2) bad += 1, console.log('  XX  outside its stand', type, size, widest);
  }
}
check('no vehicle is in the aeroplane, at rest, at work or on the way', !inAeroplane.length, `${looked} places looked at; ${[...new Set(inAeroplane)].slice(0, 12).join('; ')}`);
check('nor does a push go through the ones that wait', !pushedInto.length, [...new Set(pushedInto)].slice(0, 8).join('; '));
check('nor two vehicles in one place', !inEachOther.length, [...new Set(inEachOther)].slice(0, 12).join('; '));
check('the belt ends at the hold', tight < 0.1, `${tight.toFixed(2)} m`);

{
  const all = []; const wrong = [];
  for (let i = 0; i < 400; i += 1) {
    const type = Object.keys(TYPES)[i % 7]; const m = measures(type);
    const set = still({ type, sign: `X${i}` }, 0.75); all.push(set);
    if (i < 140) for (const v of set) if (hits(v, MODELS[TYPES[type]], m.size)) wrong.push(`${type} ${v.kind}`);
  }
  check('nor round the ones that only stand there', !wrong.length, [...new Set(wrong)].join('; '));
  const n = (kind) => all.filter((s) => s.some((v) => v.kind === kind)).length;
  check('some have fuel, some a caterer, all a loader', n('loader') === 400 && n('fuel') > 60 && n('fuel') < 300 && n('caterer') > 30 && n('caterer') < 200, `${n('fuel')} fuel, ${n('caterer')} caterers of 400`);
}

// An hour and a half of a field: ten stands at 60 m along a taxilane.
{
  const end = { ident: 'TEST', runway: '09', pair: 0, lat: 50, lon: 5, course: 90, lengthM: 2800, widthM: 45, elevFt: 0 };
  const nodes = new Map(); const adj = new Map(); const onRunway = new Set();
  const put = (id, a, r) => { nodes.set(id, offset(end, a, r)); adj.set(id, []); return id; };
  const join = (a, b) => { const cost = metres(nodes.get(a), nodes.get(b)); adj.get(a).push({ to: b, cost }); adj.get(b).push({ to: a, cost }); };
  [0, 700, 1400, 2100, 2780].forEach((x, i) => { onRunway.add(put(`r${i}`, x, 0)); put(`h${i}`, x, 90); put(`t${i}`, x, 180); join(`r${i}`, `h${i}`); join(`h${i}`, `t${i}`); if (i) { join(`r${i - 1}`, `r${i}`); join(`t${i - 1}`, `t${i}`); } });
  put('a0', 1400, 300); join('t2', 'a0');
  const stands = [];
  for (let i = 0; i < 10; i += 1) {
    put(`a${i + 1}`, 1400 + (i + 1) * 60, 300); join(`a${i}`, `a${i + 1}`); put(`s${i}`, 1400 + (i + 1) * 60, 390); join(`a${i + 1}`, `s${i}`);
    stands.push({ id: `s${i}`, ...nodes.get(`s${i}`), ref: `A${i + 1}`, pitch: 60, heading: 0, nose: true, lane: 90 });
  }
  const graph = { nodes, adj, onRunway, stands, holds: [{ id: 'h0', ...nodes.get('h0'), runways: ['09'] }], taxiways: 1 };
  const seen = { pushes: 0, early: 0, loose: 0, jump: 0, worked: 0, parkedS: 0, through: 0, homeward: 0 };
  for (const seed of [1, 2, 3]) {
    let k = 0; const types = ['320', '738', 'E90', 'AT7'];
    const sim = createAerodrome({ landing: end, departures: [end], graph, perHour: 24, random: seeded(seed), name: () => ({ sign: `T${(k += 1)}`, type: types[k % 4], airline: 'TST' }) });
    sim.lead(1500);
    const apron = createApron(sim.stands);
    const was = new Map(); const moving = new Set();
    for (let t = 0; t < 3600; t += 0.5) {
      sim.update(0.5); apron.update(0.5);
      for (const one of apron.stands) {
        const c = one.craft;
        const list = apron.vehicles(one);
        const tug = list.find((v) => /tug/.test(v.kind));
        const last = was.get(one);
        if (last && last.kind === tug.kind && metres(last, tug) > 4) seen.jump += 1;
        was.set(one, tug);
        if (c?.phase === 'parked') { seen.parkedS += 0.5; if (one.u.loader.s === one.w.loader.length) seen.worked += 0.5; }
        if (c?.phase === 'push' && c.s > 0) {
          if (!moving.has(c)) { moving.add(c); seen.pushes += 1; if (['loader', 'fuel'].some((n) => one.u[n].s > 0) || one.u.train.s > 0 || one.u.train.home) seen.early += 1; if (one.u.tug.s < one.w.tug.length) seen.loose += 1; }
        }
        if (one.home) {
          seen.homeward += 0.5;
          // On its way home, not through the one it has pushed.
          for (const craft of sim.crafts) if (craft.alt < 5 && craft !== c && measures(craft.type) && one.back.s > 8) {
            const m = measures(craft.type); const p = place({ lat: craft.lat, lon: craft.lon, course: craft.heading }, tug);
            if (Math.abs(p.right) < 3 * m.size && Math.abs(p.along) < m.length / 2) seen.through += 0.5;
          }
        }
      }
    }
    // A pause, and eight times the speed.
    apron.update(0); apron.update(4);
  }
  console.log('  ', JSON.stringify(seen));
  check('there are pushes to look at', seen.pushes >= 20, `${seen.pushes}`);
  check(`everybody is out of the way after the ${PREP_S} s the push waits`, seen.early === 0, `${seen.early} not`);
  check('and the tug is on the nose wheel', seen.loose === 0, `${seen.loose} not`);
  check('a parked aeroplane is worked on', seen.worked > seen.parkedS * 0.75, `${Math.round((100 * seen.worked) / seen.parkedS)} % of the time`);
  check('no tug jumps', seen.jump === 0, `${seen.jump}`);
  check('nor drives home through an aeroplane', seen.through === 0, `${seen.through} s of ${seen.homeward}`);
}
// The frame the boxes are put in: a truck 10 m right of a nose pointing east is south of it.
{
  const p = onGlobe({ origin: { lat: 50, lon: 5, course: 90, h: 7 }, slope: [0.01, 0] }, { x: 10, y: 0, heading: 180 });
  check('right is right, and the slope goes with it', p.lat < 50 && Math.abs(p.lon - 5) < 1e-9 && Math.abs(p.h - 7.1) < 1e-9 && p.heading === 270);
  check('a stand for light aircraft has nothing', standSize(22) === 0 && standSize(43) === 1 && standSize(null) === 1);
}
console.log(bad ? `${bad} fout` : 'Alles goed.');
process.exit(bad ? 1 : 0);
