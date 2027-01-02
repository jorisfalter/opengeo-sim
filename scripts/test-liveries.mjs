// Is the aeroplane at the holding point painted as the airline it says it is?
//
//   node scripts/test-liveries.mjs          (also run by npm run test:traffic)
//
// No network and no browser. Counted:
//
//  - how much of what flies is in its own colours: over the world, and at a
//    handful of fields that are nothing alike, weighted by how often each
//    route is flown (movements.js), which is how tower.js picks who comes;
//  - that a repainted model is the same model: same geometry byte for byte,
//    only the four paints changed, a valid binary glTF;
//  - that an aeroplane is drawn in one call for each thing that shows, hides
//    or is seen through, however many paints it wears;
//  - that the sky's traffic (traffic.js) is drawn in the same colours when
//    it is near, and a Cessna as a Cessna;
//  - that a turboprop has propellers, in the sky and at the field (tower.js),
//    which turn when it does anything but stand on its stand;
//  - that the gear and the shadow are hidden in a way Cesium hears;
//  - that the airlines the route file filed under a defunct namesake are
//    under their own name: Barcelona's first airline is Vueling.
import { resolveObjectURL } from 'node:buffer';
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';

const M = await import('../src/fly/movements.js');
const { FAR_KM, NEAR_KM, createLiveries, drawnAs, liveryOf, painted, repaint, sharedLiveries, trafficPaint } = await import('../src/fly/livery.js');
const { PROP, propScale } = await import('../src/fly/airframes.js');
const { piston } = await import('../src/fly/aerodrome.js');
const { AIRLINE_FIXES, DEFUNCT, SUCCESSORS, AIRPORT_MOVES } = await import('./build-routes.mjs');

let bad = 0;
const check = (what, ok, detail = '') => { if (!ok) bad += 1; console.log(`${ok ? '  ok ' : '  XX '} ${what}${detail ? ` — ${detail}` : ''}`); };
/** The pixels of a PNG of one row of RGB, unfiltered: what scripts/lib/craft-glb.mjs writes. */
const pngRow = (png) => {
  const bytes = Buffer.from(png);
  const at = bytes.indexOf('IDAT');
  const raw = inflateSync(bytes.subarray(at + 4, at + 4 + bytes.readUInt32BE(at - 4)));
  return Array.from({ length: (raw.length - 1) / 3 }, (_, k) => [...raw.subarray(1 + k * 3, 4 + k * 3)]);
};
const pct = (x) => `${Math.round(x * 100)} %`;

const table = JSON.parse(readFileSync('public/airports/routes.json', 'utf8'));
const codes = new Set(table.airlines.map(([icao]) => icao));

console.log('Whose colours');
{
  const strangers = painted().filter((icao) => !codes.has(icao));
  check('every airline with colours is an airline in the route table', strangers.length === 0, strangers.join(' ') || `${painted().length} airlines`);
  const hex = /^#[0-9a-f]{6}$/;
  const odd = painted().filter((icao) => {
    const l = liveryOf(icao);
    return !l || !l.paint || !l.paint2 || Object.values(l).some((c) => c !== null && !hex.test(c));
  });
  check('each has a fin and an engine colour, and nothing that is not a colour', odd.length === 0, odd.join(' '));
  check('an airline nobody wrote down has none, and neither has a light aircraft', liveryOf('XXX') === null && liveryOf('ga3') === null && liveryOf(undefined) === null);

  // The world, by flights a day.
  let all = 0; let own = 0;
  const by = new Map();
  table.routes.forEach((route, i) => {
    const daily = M.routeDaily(table, i);
    const icao = table.airlines[route[0]][0];
    all += daily;
    if (liveryOf(icao)) own += daily; else by.set(icao, (by.get(icao) ?? 0) + daily);
  });
  check('three flights in four, the world over, are in their airline\'s colours', own / all > 0.75, `${pct(own / all)} of ${Math.round(all)} a day (was none)`);
  const missing = [...by].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([icao, n]) => `${icao} ${(100 * n / all).toFixed(1)} %`);
  console.log(`       the largest still in nobody's: ${missing.join(', ')}`);

  // And at fields, by what lands there.
  const share = (ident) => {
    const busy = M.fieldTraffic(table, { ident });
    const known = busy.routes.reduce((sum, r) => sum + (liveryOf(table.airlines[r.route[0]][0]) ? r.daily : 0), 0);
    const first = new Map();
    for (const r of busy.routes) first.set(table.airlines[r.route[0]][0], (first.get(table.airlines[r.route[0]][0]) ?? 0) + r.daily);
    const [top] = [...first].sort((a, b) => b[1] - a[1]);
    return { share: busy.airline ? known / busy.airline : 0, top: top?.[0], topShare: top ? top[1] / busy.airline : 0 };
  };
  const FIELDS = { EHAM: 0.8, EGLL: 0.8, LEBL: 0.8, KDEN: 0.6, KATL: 0.8, RJTT: 0.8, SBGR: 0.8, ZBAA: 0.8, VIDP: 0.8, YSSY: 0.8, OMDB: 0.6, HKJK: 0.5, LSGG: 0.8, EIDW: 0.8 };
  const line = [];
  let short = 0;
  for (const [ident, least] of Object.entries(FIELDS)) {
    const s = share(ident);
    line.push(`${ident} ${pct(s.share)}`);
    if (s.share < least) { short += 1; console.log(`       ${ident} only ${pct(s.share)}, wanted ${pct(least)}`); }
  }
  check('at fourteen fields on six continents, most of what lands is painted', short === 0, line.join(', '));
  const klm = liveryOf('KLM'); const ezy = liveryOf('EZY'); const ryr = liveryOf('RYR');
  check('KLM is blue up to its fin, easyJet has an orange one, Ryanair a dark blue one',
    klm.skin === '#00a1de' && klm.paint === '#00a1de' && ezy.paint === '#ff6600' && ryr.paint === '#073590');
}

console.log('\nThe same aeroplane in another paint');
{
  const base = new Uint8Array(readFileSync('public/fly/liners/0.glb'));
  const parse = (bytes) => {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const jsonLength = view.getUint32(12, true);
    return {
      magic: view.getUint32(0, true), version: view.getUint32(4, true), total: view.getUint32(8, true), jsonLength,
      jsonType: view.getUint32(16, true),
      json: JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + jsonLength))),
      rest: bytes.subarray(20 + jsonLength),
    };
  };
  const before = parse(base);
  const scheme = liveryOf('SWA');
  const out = repaint(base, scheme);
  const after = parse(out);
  check('still a binary glTF, with its length in the header', after.magic === 0x46546c67 && after.version === 2 && after.total === out.length && after.jsonType === 0x4e4f534a);
  check('the JSON chunk ends on four bytes', after.jsonLength % 4 === 0 && out.length % 4 === 0);
  // Which paint every vertex wears, and its colour, out of the bytes.
  const paints = (g) => g.json.meshes.flatMap(({ primitives }) => primitives).filter((p) => p.extras?.paints).flatMap((p) => {
    const accessor = g.json.accessors[p.attributes.COLOR_0];
    const at = g.rest.byteOffset + 8 + g.json.bufferViews[accessor.bufferView].byteOffset;
    const view = new DataView(g.rest.buffer);
    return Object.entries(p.extras.paints).map(([name, [first, count]]) => ({
      name, first, count, all: accessor.count, start: at - g.rest.byteOffset + first * 8,
      colours: Array.from({ length: count }, (_, v) => [0, 1, 2, 3].map((i) => view.getUint16(at + (first + v) * 8 + i * 2, true) / 65535)),
    }));
  });
  const [was, now] = [paints(before), paints(after)];
  const four = ['skin', 'belly', 'paint', 'paint2'];
  const ours = was.filter((p) => four.includes(p.name));
  const outside = [...before.rest.keys()].filter((i) => before.rest[i] !== after.rest[i] && !ours.some((p) => i >= p.start && i < p.start + p.count * 8));
  check('the geometry is the same bytes, and nothing but the four paints is written', after.rest.length === before.rest.length && outside.length === 0, `${after.rest.length} bytes`);
  const binType = new DataView(after.rest.buffer, after.rest.byteOffset).getUint32(4, true);
  check('and still starts a BIN chunk', binType === 0x004e4942);
  const names = was.map((p) => p.name);
  check('the model has the four paints this file changes', four.every((n) => names.includes(n)), [...new Set(names)].join(' '));
  const lin = (hex) => [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2);
  const near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 1e-5);
  /** Whether every vertex in this paint has this colour. */
  const wears = (list, name, rgb) => list.filter((p) => p.name === name).every((p) => p.colours.every((c) => near(c, [...rgb, 1])));
  const colour = (list, name) => list.find((p) => p.name === name).colours[0].slice(0, 3);
  check('Southwest: blue skin, blue fin, red belly', wears(now, 'skin', lin('#304cb2')) && wears(now, 'paint', lin('#304cb2')) && wears(now, 'belly', lin('#d5152e')));
  check('glass, metal and tyres are left alone', ['glass', 'metal', 'dark', 'tyre'].every((n) => wears(now, n, colour(was, n))));
  check('nothing else in the file is different', JSON.stringify(before.json) === JSON.stringify(after.json));
  const ryr = paints(parse(repaint(base, liveryOf('RYR'))));
  check('an empty place keeps the model\'s own white', wears(ryr, 'skin', colour(was, 'skin')) && wears(ryr, 'belly', colour(was, 'belly')));
  const vlg = paints(parse(repaint(base, liveryOf('VLG'))));
  check('engines nobody painted are white, not the base model\'s blue', colour(vlg, 'paint2').every((v) => v > 0.7) && colour(was, 'paint2')[0] < 0.1);
  check('and the model it was made from is not touched', readFileSync('public/fly/liners/0.glb').equals(base));

  // What an aeroplane costs to draw: a call for each primitive, up to ninety
  // aeroplanes an airport. One for what is solid in a node and one for what
  // is seen through, and every solid vertex in exactly one paint, with the
  // shine that belongs to it.
  const SHINE = { skin: [0.1, 0.32], belly: [0.2, 0.4], glass: [0.3, 0.12], metal: [0.85, 0.3], dark: [0.2, 0.7], tyre: [0, 0.9], paint: [0.1, 0.3], paint2: [0.1, 0.3] };
  for (const [folder, schemes, calls] of [['liners', 8, 3], ['props', 4, 5], ['light', 4, 3]]) {
    let most = 0; let loose = 0; let dull = 0;
    for (let i = 0; i < schemes; i += 1) {
      const g = parse(new Uint8Array(readFileSync(`public/fly/${folder}/${i}.glb`)));
      most = Math.max(most, g.json.meshes.reduce((n, m) => n + m.primitives.length, 0));
      const { bufferView } = g.json.images[0];
      const strip = pngRow(g.rest.subarray(8 + g.json.bufferViews[bufferView].byteOffset, 8 + g.json.bufferViews[bufferView].byteOffset + g.json.bufferViews[bufferView].byteLength));
      for (const p of g.json.meshes.flatMap((m) => m.primitives).filter((q) => g.json.materials[q.material].name === 'painted')) {
        let next = 0;
        const uv = g.json.accessors[p.attributes.TEXCOORD_0];
        const { byteOffset, byteStride } = g.json.bufferViews[uv.bufferView];
        for (const [name, [first, count]] of Object.entries(p.extras.paints)) {
          if (first !== next) loose += 1;
          next = first + count;
          for (let v = first; v < next; v += 1) {
            const [, rough, metal] = strip[Math.floor((g.rest[8 + byteOffset + v * byteStride] / 255) * strip.length)];
            if (Math.abs(metal / 255 - SHINE[name][0]) > 0.003 || Math.abs(rough / 255 - SHINE[name][1]) > 0.003) dull += 1;
          }
        }
        if (next !== g.json.accessors[p.attributes.POSITION].count) loose += 1;
      }
    }
    check(`${folder}: ${calls} draw calls an aeroplane (was ${folder === 'props' ? 12 : 10})`, most === calls, `${most}`);
    check(`${folder}: every vertex in one paint, with that paint's shine`, loose === 0 && dull === 0, `${loose} loose, ${dull} with another's`);
  }
  let threw = false;
  try { repaint(new Uint8Array(64), scheme); } catch { threw = true; }
  check('something that is not a model is refused', threw);

  // The cache in front of it: asked every frame, answers at once.
  let fetched = 0;
  const liveries = createLiveries('base.glb', {
    fetcher: async () => { fetched += 1; return { ok: true, arrayBuffer: async () => base.buffer.slice(base.byteOffset, base.byteOffset + base.byteLength) }; },
  });
  check('nobody\'s airline: no model of its own, and nothing fetched for it', liveries.url('XXX') === null && fetched === 0);
  const first = liveries.url('KLM');
  liveries.url('EZY');
  check('the first asked for is not there yet', first === undefined);
  await new Promise((r) => setTimeout(r, 20));
  const klm = liveries.url('KLM'); const again = liveries.url('KLM');
  check('a moment later it is, and stays the same one', typeof klm === 'string' && klm === again, klm?.slice(0, 12));
  const axm = liveries.url('AXM'); const aiq = liveries.url('AIQ');
  check('two airlines in one paint share one model', typeof axm === 'string' && axm === aiq);
  for (const icao of painted()) liveries.url(icao);
  check('the base model was fetched once', fetched === 1, `${liveries.count} models for ${painted().length} airlines`);
  liveries.destroy();
  const broken = sharedLiveries('gone/fly/liners/0.glb', { fetcher: async () => ({ ok: false, status: 404 }) });
  const warn = console.warn; console.warn = () => {};
  let ready = false;
  const fallback = trafficPaint((path) => `gone/${path}`, 'liners', () => { ready = true; });
  fallback('KLM', 3);
  await broken.loading;
  console.warn = warn;
  check('no base model: use the original numbered file', ready && fallback('KLM', 3) === 'gone/fly/liners/3.glb'
    && fallback('XXX', 7) === 'gone/fly/liners/7.glb');
}

// Generic paint must reproduce even the last vertex of each numbered file.
for (const [folder, count] of [['liners', 8], ['props', 4], ['light', 4]]) {
  const asset = (path) => `public/${path}`;
  const base = asset(`fly/${folder}/0.glb`);
  let requests = 0;
  const painter = sharedLiveries(base, { fetcher: async (url) => {
    requests += 1;
    return new Response(readFileSync(url));
  } });
  let refreshes = 0;
  const tower = trafficPaint(asset, folder, () => { refreshes += 1; });
  const sky = trafficPaint(asset, folder);
  const airline = folder === 'light' ? 'KLM' : 'XXX';
  const indices = Array.from({ length: count }, (_, i) => i);
  const pending = indices.every((i) => tower(airline, i) === undefined);
  await painter.loading;
  let same = 0;
  for (const i of indices) {
    const url = tower(airline, i);
    const blob = resolveObjectURL(url);
    const original = readFileSync(asset(`fly/${folder}/${i}.glb`));
    if (blob && sky(airline, i) === url && original.equals(new Uint8Array(await blob.arrayBuffer()))) same += 1;
  }
  check(`${folder}: one download, identical models shared by tower and sky`, pending && refreshes === 1 && requests === 1 && same === count,
    `${requests} request, ${same}/${count} byte for byte`);
}

console.log('\nIn the sky between fields');
{
  // Weighted by time in the air, which is how often one is there to be met:
  // flights a day times the length of the route.
  let all = 0; let own = 0; let small = 0;
  table.routes.forEach((route, i) => {
    const w = M.routeDaily(table, i) * route[4];
    all += w;
    const type = table.equipment[route[3]];
    if (piston(type)) small += w;
    else if (liveryOf(table.airlines[route[0]][0])) own += w;
  });
  console.log(`       of the time aloft: ${pct(own / all)} in its airline's colours when near (was 0: one model, a colour from a hash), ${(100 * small / all).toFixed(2)} % a light aircraft in its own model (was a small airliner)`);
  check('most of what is met in the sky wears its own colours up close', own / all > 0.6, pct(own / all));
  check('a light aircraft is a light aircraft, near or far', ['liner', 'sky', null].every((now) => drawnAs({ light: true, paint: 'blob:light', now, km: 3 }) === 'light' && drawnAs({ light: true, paint: 'blob:light', now, km: 80 }) === 'light'));
  check('a light aircraft waiting for paint starts as a speck', drawnAs({ light: true, km: 2, paint: undefined }) === 'sky');
  check('far off an airliner is the speck', drawnAs({ km: 40, paint: 'blob:klm' }) === 'sky' && drawnAs({ now: 'liner', km: FAR_KM + 0.1, paint: 'blob:klm' }) === 'sky');
  check('near, the field\'s airliner, painted or in one of the eight', drawnAs({ now: 'sky', km: NEAR_KM - 0.1, paint: 'blob:klm' }) === 'liner' && drawnAs({ km: 2, paint: null }) === 'liner');
  check('a propeller airliner is one near, and the speck far off', drawnAs({ prop: true, km: 2, paint: null }) === 'prop'
    && drawnAs({ prop: true, now: 'prop', km: (NEAR_KM + FAR_KM) / 2, paint: 'blob:klm' }) === 'prop' && drawnAs({ prop: true, now: 'prop', km: 40, paint: null }) === 'sky');
  check('between the two distances it stays what it was', drawnAs({ now: 'sky', km: (NEAR_KM + FAR_KM) / 2, paint: 'blob:klm' }) === 'sky'
    && drawnAs({ now: 'liner', km: (NEAR_KM + FAR_KM) / 2, paint: 'blob:klm' }) === 'liner');
  check('while its paint is mixed it stays as it is, and a new one is the speck meanwhile', drawnAs({ now: 'sky', km: 3, paint: undefined }) === null
    && drawnAs({ km: 3, paint: undefined }) === 'sky');
  // The field's and the sky's share one set of models: KLM is one blob, loaded once.
  let fetched = 0;
  const fetcher = async () => { fetched += 1; return { ok: false, status: 404 }; };
  const a = sharedLiveries('shared.glb', { fetcher }); const b = sharedLiveries('shared.glb', { fetcher });
  const warn = console.warn; console.warn = () => {};
  a.url('KLM'); b.url('KLM'); b.destroy();
  await new Promise((r) => setTimeout(r, 20));
  console.warn = warn;
  check('the tower and the sky ask one set of liveries, fetched once', a === b && fetched === 1, `${fetched} fetch`);
}

console.log('\nGear up, shadow off');
{
  // The gear and the shadow are nodes, shown or hidden by their scale. Cesium
  // copies the TranslationRotationScale an entity is made with, so changing
  // that object afterwards does nothing: every aeroplane climbed away with its
  // wheels down and its ground shadow under it. It has to go through the
  // entity's property, which is what tower.js and traffic.js now do.
  const { Cartesian3, Entity, JulianDate, TranslationRotationScale } = await import('cesium');
  const node = new TranslationRotationScale();
  const entity = new Entity({ model: { uri: 'x.glb', nodeTransformations: { gear: node } } });
  const now = JulianDate.now();
  node.scale = new Cartesian3(0.001, 0.001, 0.001);
  const ignored = entity.model.nodeTransformations.getValue(now).gear.scale.x === 1;
  entity.model.nodeTransformations.gear.scale = new Cartesian3(0.001, 0.001, 0.001);
  const heard = entity.model.nodeTransformations.getValue(now).gear.scale.x === 0.001;
  check('Cesium does not see the node object change, and does see its property set', ignored && heard);
  const tower = readFileSync('src/fly/tower.js', 'utf8');
  const sky = readFileSync('src/fly/traffic.js', 'utf8');
  check('tower.js tells the entity, for the gear and for the shadow',
    /nodeTransformations\.gear\.scale =/.test(tower) && /nodeTransformations\.shade\.scale =/.test(tower));
  check('and so does traffic.js', /nodeTransformations\[name\]\.scale =/.test(sky) && !/\b(gear|shade)(Node)?\.scale = /.test(sky));
}

console.log('\nThe sky itself, flown past Charles de Gaulle');
{
  // traffic.js as the page runs it, on Cesium's own entities. An entity whose
  // file changes while the first is still loading leaves both in the scene,
  // one of them standing still for ever, so none may ever change file.
  const { createServer } = await import('vite');
  const { Cartesian3, EntityCollection, JulianDate } = await import('cesium');
  const vite = await createServer({ configFile: false, logLevel: 'error', appType: 'custom', server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true }, ssr: { external: ['cesium'] } });
  const realFetch = globalThis.fetch;
  const realRandom = Math.random;
  globalThis.fetch = async (url) => new Response(readFileSync(`public${new URL(url, 'http://x').pathname}`));
  try {
    const { createTraffic } = await vite.ssrLoadModule('/src/fly/traffic.js');
    const entities = new EntityCollection();
    const traffic = createTraffic({ entities }, { enabled: true });
    await traffic.load();
    const time = JulianDate.now();
    const files = new Map(); const seen = { liner: 0, prop: 0, sky: 0, light: 0 };
    let changed = 0; let wrong = 0; let most = 0; let painted_ = 0; let gear = 0;
    const real = performance.now; let ms = real.call(performance);
    performance.now = () => ms;
    try {
      // Sixty kilometres either side of the field, at FL200, in twenty minutes.
      for (let i = 0; i <= 1200; i += 1) {
        ms += 600;
        traffic.update({ lat: 49 + (i - 600) * 0.0009, lon: 2.55, alt: 6000 }, 36000 + i);
        if (i % 50 === 0) await new Promise((r) => setTimeout(r, 5)); // the paint arrives
        for (const e of entities.values) {
          const uri = String(e.model.uri.getValue(time).url ?? e.model.uri.getValue(time));
          if (files.has(e.id) && files.get(e.id) !== uri) changed += 1;
          files.set(e.id, uri);
        }
        const visible = entities.values.filter((e) => e.show);
        most = Math.max(most, entities.values.length);
        if (visible.length !== traffic.lit.length) wrong += 1;
        for (const d of traffic.drawn) { if (d.model) seen[d.model] += 1; if (d.uri?.startsWith('blob:')) painted_ += 1; }
        gear += visible.filter((e) => e.model.nodeTransformations.getValue(time).gear.scale.x === 1).length;
      }
      check('airliners near, specks far, some in their own paint', seen.liner > 0 && seen.sky > 0 && painted_ > 0, `${JSON.stringify(seen)}, ${painted_} painted`);
      // And beside a turboprop on its way, three kilometres off, for two minutes.
      let beside = null; let clock = 36000;
      for (let i = 0; i < table.routes.length && !beside; i += 1) {
        const type = table.equipment[table.routes[i][3]];
        if (!/^(AT7|DH4)$/.test(type)) continue;
        beside = M.flightsOn(table, M.routeSchedule(table, i), clock).find((f) => f.progress > 0.3 && f.progress < 0.6);
      }
      let props = 0; let blades = 0; let far = 0;
      for (let i = 0; i <= 120; i += 1, clock += 1) {
        ms += 600;
        const at = M.flightState(table, { ...beside, progress: M.progressAt(beside, clock - (beside.offset + beside.n * beside.period)) });
        traffic.update({ lat: at.lat + 0.027, lon: at.lon, alt: at.alt }, clock);
        if (i % 20 === 0) await new Promise((r) => setTimeout(r, 5));
        const it = traffic.drawn.find((d) => d.id === `s${beside.index}/${beside.n}`);
        if (it?.model === 'prop') props += 1; else far += 1;
        blades += entities.values.filter((e) => e.show && e.model.nodeTransformations.getValue(time).still.scale.x === 1).length;
      }
      check('a turboprop beside you has propellers, and in the air they turn', props > 110 && blades === 0, `${props} of ${props + far} frames, ${blades} blades standing still`);
      check('no entity ever changes its file', changed === 0, `${files.size} entities, ${changed} changes`);
      check('as many visible as there are aeroplanes, every frame', wrong === 0, `${wrong} frames wrong`);
      check('and none pile up', most <= 80, `${most} at most, for 40 drawn`);
      check('wheels up in the cruise', gear === 0, `${gear} with them down`);
      traffic.toggle(false);
      check('switched off, nothing is left in the sky', entities.values.every((e) => !e.show));

      // Switched off with trails to draw (contrails.js): only what is high up
      // is flown. The clock here moves 0.1 ms each time it is read, so what it
      // moves in one update is how long that frame was allowed to search.
      const { trailAir, HIGH_FT } = await vite.ssrLoadModule('/src/fly/contrails.js');
      const lives = trailAir(null);
      const high = new EntityCollection();
      const quiet = createTraffic({ entities: high }, { trails: 16 });
      await quiet.load();
      performance.now = () => { ms += 0.1; return ms; };
      const noon = Date.UTC(2026, 11, 28, 11) / 1000;
      let longest = 0; let trails = 0; let planes = 0; let low = 0; let map = 0;
      for (let i = 0; i < 1500; i += 1) {
        ms += 16;
        const before = ms;
        quiet.update({ lat: 45.64, lon: 5.88, alt: 300 }, noon + i / 60, lives);
        longest = Math.max(longest, ms - before);
        trails = Math.max(trails, quiet.trails.length);
        planes = Math.max(planes, quiet.lit.length);
        low += quiet.lit.filter((p) => p.alt < HIGH_FT * 0.3048 - 100).length;
        map += quiet.list.length;
      }
      check('looking for routes never takes more than a few ms of a frame, the first included', longest < 6, `${longest.toFixed(1)} ms at most`);
      check('traffic off: only the high ones, with their trails, and not on the map', trails > 0 && trails <= 16 && planes <= 16 && low === 0 && map === 0, `${planes} aeroplanes, ${trails} trails, ${low} low, ${map} on the map`);
      quiet.toggle(true); quiet.toggle(false);
      check('on and off again: none left behind, and no trail without its aeroplane', high.values.every((e) => !e.show) && quiet.trails.length === 0);
    } finally { performance.now = real; }

    // And the field: tower.js at one where every other flight is a turboprop,
    // on flat ground, with a map that has a runway and nothing else.
    console.log('\nThe field itself');
    const { createTower } = await vite.ssrLoadModule('/src/fly/tower.js');
    const { EllipsoidTerrainProvider } = await import('cesium');
    const file = globalThis.fetch;
    // Lose the first frequency request without even an HTTP error. The
    // movement counts stay unavailable, so the field must use its defaults.
    let frequencies = 0; let counts = 0; let aborted = 0;
    globalThis.fetch = async (url, o) => {
      if (String(url).startsWith('http')) return new Response('{"elements":[]}');
      if (url.endsWith('/frequencies.json') && ++frequencies === 1) {
        return new Promise((resolve, reject) => {
          o?.signal?.addEventListener('abort', () => { aborted += 1; reject(o.signal.reason); });
        });
      }
      if (url.endsWith('/lightcounts.json')) { counts += 1; return new Response(null, { status: 503 }); }
      return file(url, o);
    };
    const terrainProvider = new EllipsoidTerrainProvider();
    Object.defineProperty(terrainProvider, 'availability', { value: { computeMaximumLevelAtPosition: () => 0 } });
    const bodo = { ident: 'ENBO', name: 'Bodo', country: 'NO', lat: 67.2692, lon: 14.3653, elevFt: 0,
      runways: [{ surface: 'hard', lengthFt: 11138, widthFt: 148, leId: '07', leLat: 67.2646, leLon: 14.3296, heId: '25', heLat: 67.2738, heLon: 14.4042 }] };
    const field = new EntityCollection();
    let offer;
    const radio = { offer(text) { offer = text; }, station() {}, status() {}, transmit() {} };
    // A repeatable mix of parked props, moving props and jets at the tower.
    let draw = 0;
    Math.random = () => M.hash('ENBO', draw++);
    const courses = new Set(M.fieldTraffic(table, bodo).routes.map(({ away }) => away));
    const assigned = new Set();
    const tower = createTower({ entities: field, terrainProvider }, {
      radio, traffic, nearest: () => bodo, report: () => ({ windKt: 0, windDeg: 70 }), qnh: () => 1013, sign: () => 'TEST', when: () => 36000,
    });
    const me = { lat: 67.29, lon: 14.37, aglM: 900, onGround: false, altFt: 3000, heading: 70, speed: 80, span: 17 };
    const until = Date.now() + 40000;
    while (!tower.sim && Date.now() < until) { tower.update(0, me); await new Promise((r) => setTimeout(r, 50)); }
    check('the field opens after silence and without movement counts', Boolean(tower.sim)
      && aborted === 1 && frequencies === 2 && counts === 2,
      `${aborted} aborted, ${frequencies} frequency requests, ${counts} count requests, ${tower.sim?.crafts.length ?? 0} aircraft`);
    let blades = 0; let discs = 0; let jets = 0; let odd = 0; let size = 0;
    for (let i = 0; tower.sim && i < 1800; i += 1) {
      tower.update(1, me);
      if (i % 60 === 0) await new Promise((r) => setTimeout(r, 5)); // the paint arrives
      if (i % 10) continue;
      const crafts = new Map(tower.sim.crafts.map((c) => [c.id, c]));
      for (const c of crafts.values()) {
        // A go-around clears the route bearing until the aircraft leaves.
        if (!c.airline.startsWith('ga') && c.away !== null) assigned.add(c.away);
      }
      for (const l of tower.lit) {
        const c = crafts.get(l.id);
        const at = Cartesian3.fromDegrees(l.lon, l.lat, l.alt);
        const { model } = field.values.find((e) => Cartesian3.equalsEpsilon(e.position.getValue(time), at, 0, 1e-3));
        const { still, spin } = model.nodeTransformations.getValue(time);
        if (!propScale(c.type)) { jets += 1; if (spin) odd += 1; continue; }
        const parked = c.phase === 'parked';
        if ((still.scale.x === 1) !== parked || (spin.scale.x === 1) === parked) odd += 1;
        if (parked) blades += 1; else discs += 1;
        if (model.scale.getValue(time) !== propScale(c.type) || c.wheels !== PROP.wheels * propScale(c.type)) size += 1;
      }
    }
    check('the tower gives airliners their local route bearings', assigned.size > 1
      && [...assigned].every((course) => Number.isFinite(course) && courses.has(course)), `${assigned.size} directions`);
    check('a turboprop has blades on its stand and a disc once it moves, a jet neither', blades > 0 && discs > 0 && jets > 0 && odd === 0, `${blades} with blades, ${discs} with a disc, ${jets} jets, ${odd} wrong, looked at every ten seconds for half an hour`);
    check('and stands on its own wheels, at its own size', size === 0);
    tower.update(0, me, { going: bodo });
    const approach = JSON.parse(readFileSync('public/airports/frequencies.json', 'utf8')).airports.ENBO[2];
    check('the landing button uses the approach frequency from the retry', approach && offer?.includes(` ${approach} `), offer);
    tower.toggle(false);
  } finally { Math.random = realRandom; globalThis.fetch = realFetch; await vite.close(); }
}

console.log('\nFiled under a namesake');
{
  const left = Object.keys(AIRLINE_FIXES).filter((icao) => codes.has(icao));
  check('none of the wrong rows is left in the table', left.length === 0, left.join(' '));
  const absent = Object.values(AIRLINE_FIXES).filter(([icao]) => !codes.has(icao) && !(icao in DEFUNCT)).map(([icao]) => icao);
  check('and every right one is in it, unless it has stopped flying since', absent.length === 0, absent.join(' ') || `${Object.keys(AIRLINE_FIXES).length} airlines`);
  const fixed = new Set(Object.values(AIRLINE_FIXES).map(([icao]) => icao));
  let all = 0; let moved = 0;
  table.routes.forEach((route, i) => {
    const daily = M.routeDaily(table, i);
    all += daily;
    if (fixed.has(table.airlines[route[0]][0])) moved += daily;
  });
  console.log(`       ${pct(moved / all)} of the world's flights (${Math.round(moved)} a day) had another airline's name`);
  const top = (ident) => {
    const busy = M.fieldTraffic(table, { ident });
    const by = new Map();
    for (const r of busy.routes) by.set(r.route[0], (by.get(r.route[0]) ?? 0) + r.daily);
    const [[index, n]] = [...by].sort((a, b) => b[1] - a[1]);
    return { row: table.airlines[index], share: n / busy.airline };
  };
  const bcn = top('LEBL'); const cgh = top('SBSP');
  check('Barcelona\'s first airline is Vueling, called "Vueling"', bcn.row[0] === 'VLG' && bcn.row[2] === 'VUELING', `${bcn.row[3]}, ${pct(bcn.share)}`);
  check('São Paulo Congonhas has Gol in the lead or TAM', ['GLO', 'TAM'].includes(cgh.row[0]), `${cgh.row[3]}, ${pct(cgh.share)}`);
  const signs = table.airlines.filter(([, , callsign]) => !callsign);
  check('every airline has a word for the radio', signs.length === 0);
}

console.log('\nThe airlines of today');
{
  // The route file is from 2014; build-routes.mjs flies a merged airline's
  // routes under its successor and drops an airline that stopped.
  const gone = Object.keys(DEFUNCT).filter((icao) => codes.has(icao));
  check('no airline that has stopped flying is left in the table', gone.length === 0, gone.join(' ') || `${Object.keys(DEFUNCT).length} airlines`);
  const heirs = [...new Set(Object.values(DEFUNCT).filter(Boolean))];
  const orphans = heirs.filter((icao) => !codes.has(icao));
  check('every successor flies', orphans.length === 0, orphans.join(' ') || heirs.join(' '));
  const ita = table.airlines.find(([icao]) => icao === SUCCESSORS.ITY[0]);
  check('ITA Airways is called what it is called on the radio', ita?.[2] === 'ITARROW' && ita?.[1] === 'AZ', ita?.join(' '));
  check('a successor of its own is not also a stopped airline', Object.keys(SUCCESSORS).every((icao) => !(icao in DEFUNCT)));
  check('every airport move goes to a code, not to itself', Object.entries(AIRPORT_MOVES).every(([a, b]) => /^[A-Z]{3}$/.test(b) && a !== b));

  const top = (ident) => {
    const busy = M.fieldTraffic(table, { ident });
    const by = new Map();
    for (const r of busy.routes) by.set(table.airlines[r.route[0]][0], (by.get(table.airlines[r.route[0]][0]) ?? 0) + r.daily);
    const [first] = [...by].sort((a, b) => b[1] - a[1]);
    return { daily: busy.airline, icao: first?.[0], share: first ? first[1] / busy.airline : 0 };
  };
  const clt = top('KCLT'); const fco = top('LIRF'); const dus = top('EDDL'); const ber = top('EDDB');
  check('Charlotte is American\'s hub, not US Airways\'', clt.icao === 'AAL' && clt.share > 0.8, `AAL ${pct(clt.share)}`);
  check('Rome Fiumicino\'s first airline is ITA Airways', fco.icao === 'ITY', `${fco.icao} ${pct(fco.share)}`);
  check('Düsseldorf\'s is Eurowings', dus.icao === 'EWG', `${dus.icao} ${pct(dus.share)}`);
  check('Berlin Brandenburg has airliners (Tegel and Schönefeld moved there)', ber.daily > 300, `${Math.round(ber.daily)} a day`);
  const moved = ['LUKK', 'UACC', 'KPBI'].map((ident) => [ident, M.fieldTraffic(table, { ident }).airline]);
  check('airports with a new code keep their flights (Chişinău, Astana, Palm Beach)', moved.every(([, n]) => n > 50), moved.map(([i, n]) => `${i} ${Math.round(n)}`).join(', '));
}

console.log(bad ? `\n${bad} wrong` : '\nall good');
process.exit(bad ? 1 : 0);
