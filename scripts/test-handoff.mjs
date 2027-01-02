#!/usr/bin/env node
// Liège to Charleroi with the real tower.js: you are sent to Charleroi
// Approach once, and once you have called it you stay there.
//
//   npm run test:handoff
//
// Joris, 2027-01-02, in an A380: "contact Charleroi Approach", over and over.
// The approach takes you at 65 km and its field only opens at 45, so for twenty
// kilometres the field that is open is the one you left, and pressing the
// button put you back on the radio of that.
import { readFileSync } from 'node:fs';
import { createServer } from 'vite';
import { EllipsoidTerrainProvider, EntityCollection } from 'cesium';
import { fromIndexRow } from '../src/fly/airports.js';
import { approachEnds } from '../src/fly/approach.js';
import { areaDesk } from '../src/fly/areas.js';
import { metres } from '../src/fly/ground.js';

let failed = 0;
const want = (what, ok, got = '') => { if (!ok) failed += 1; console.log(`${ok ? '  ok ' : 'FOUT '} ${what}${got ? ` — ${got}` : ''}`); };

const vite = await createServer({ configFile: false, logLevel: 'error', appType: 'custom', server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true }, ssr: { external: ['cesium'] } });
globalThis.fetch = async (url) => (String(url).startsWith('http') ? new Response('{"elements":[]}')
  : new Response(readFileSync(`public${new URL(url, 'http://x').pathname}`)));
const { createTower } = await vite.ssrLoadModule('/src/fly/tower.js');
const rows = JSON.parse(readFileSync('public/airports/index.json')).airports;
const fieldOf = (ident) => fromIndexRow(rows.find((r) => r[0] === ident));
const to = fieldOf('EBCI');
const terrainProvider = new EllipsoidTerrainProvider();
Object.defineProperty(terrainProvider, 'availability', { value: { computeMaximumLevelAtPosition: () => 0 } });

let ms = performance.now();
performance.now = () => ms;
const rest = (time) => new Promise((r) => { setTimeout(r, time); });

/** `turnBack`: after the hand-off, low down the approach of the field you left. */
async function fly(from, { turnBack = null } = {}) {
  const heard = [];
  let offer = null;
  let station = null;
  const radio = {
    offer: (text) => { offer = text; }, station: (text) => { station = text; }, status() {},
    transmit: (lines, o) => { for (const l of lines) heard.push(`${l.from === 'pilot' ? '> ' : ''}${o.station}: ${l.text}`); },
  };
  const tower = createTower({ entities: new EntityCollection(), terrainProvider }, {
    radio, traffic: { load: async () => {}, list: [], table: null }, nearest: (me) => [from, to].find((f) => metres(me, f) < 26000) ?? null,
    area: (me) => areaDesk('BE', me), report: () => ({ windKt: 8, windDeg: 240 }), qnh: () => 1013, sign: () => 'AIRBUS 380', when: () => 43200, vehicles: false,
  });
  const me = { lat: from.lat, lon: from.lon, aglM: 5, altFt: 660, onGround: true, heading: 222, speed: 0, span: 80 };
  const tick = async (dt = 1) => { ms += dt * 1000; tower.update(dt, me, { going: to }); await rest(0); };
  for (let i = 0; !tower.sim && i < 4000; i += 1) await tick(0.05);
  const total = metres(from, to);
  // On the runway and cleared to go: you are the tower's.
  const gone = tower.sim.departing;
  Object.assign(me, { lat: gone.lat, lon: gone.lon, heading: gone.course });
  await tick(); tower.call({ ...me }); await tick();
  me.onGround = false; me.aglM = 600; me.altFt = 2600; me.speed = 140; me.heading = 257;
  await tick();
  await rest(9200); // the word to departure waits nine real seconds
  let pressed = 0;
  const presses = [];
  const go = async (k) => {
    me.lat = from.lat + (to.lat - from.lat) * k; me.lon = from.lon + (to.lon - from.lon) * k;
    await tick();
    if (/^Contact/.test(offer ?? '') && ms - pressed > 6000) { pressed = ms; presses.push(`${offer} at ${Math.round(metres(me, to) / 1000)} km`); tower.call({ ...me }); await tick(0.1); }
  };
  if (turnBack) {
    for (let s = 2000; s < 16000; s += 140) await go(s / total);
    // Round, and down the approach of the runway you left from.
    const back = heard.length;
    for (let out = 14000; out > 5000; out -= 100) {
      const { lat, lon, course } = turnBack;
      const rad = (course * Math.PI) / 180;
      me.heading = course; me.aglM = out * 0.05;
      me.lat = lat - (Math.cos(rad) * out) / 111320; me.lon = lon - (Math.sin(rad) * out) / (111320 * Math.cos((lat * Math.PI) / 180));
      await tick();
      if (/^Contact/.test(offer ?? '') && ms - pressed > 6000) { pressed = ms; presses.push(offer); tower.call({ ...me }); }
    }
    return { heard: heard.slice(back), presses, station };
  }
  for (let s = 2000; s < total - 12000; s += 140) await go(s / total);
  for (let i = 0; i < 200 && !heard.some((l) => /^Charleroi.*runway 2[45]/.test(l)); i += 1) await tick(0.1);
  return { heard, presses, station };
}

const there = await fly(fieldOf('EBLG'));
console.log(there.heard.map((l) => `       ${l}`).join('\n'));
const sent = there.heard.filter((l) => !l.startsWith('>') && /contact Charleroi Approach/i.test(l));
want('sent to Charleroi Approach once', sent.length === 1, `${sent.length} times`);
want('and the button pressed once for it', there.presses.filter((p) => /Charleroi Approach/.test(p)).length === 1, there.presses.join(' | '));
want('you are on its frequency from then on', /^Charleroi/.test(there.station ?? ''), there.station);
want('which gives you Charleroi\'s runway, not Liège\'s', there.heard.some((l) => /^Charleroi.*runway 24/.test(l)) && !there.heard.some((l) => /^Liège Approach.*runway/.test(l)));
want('no area controller for the one kilometre before it', !there.presses.some((p) => /Control/.test(p)));
// Brussels is inside Charleroi Approach's 65 km altogether.
const brussels = fieldOf('EBBR');
const end = approachEnds(brussels, 1400).find((e) => e.runway === '25R');
const back = await fly(brussels, { turnBack: { lat: end.lat, lon: end.lon, course: end.course } });
console.log(back.heard.map((l) => `       ${l}`).join('\n'));
want('the tower you turned back to clears you', back.heard.some((l) => /^Brussels Tower.*cleared to land/.test(l)));
want('turned back to the field you left: one tower, no tug of war', back.heard.filter((l) => !l.startsWith('>') && /contact/i.test(l)).length <= 1, back.presses.join(' | '));
await vite.close();
console.log(failed ? `\n${failed} mislukt` : '\nalles goed');
process.exit(failed ? 1 : 0);
