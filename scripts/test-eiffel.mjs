// The Eiffel Tower measured against its published dimensions.
//
//   npm run test:eiffel
import { HEIGHT_M, buildEiffel, lightsAt, outline } from '../src/fly/eiffel.js';

let bad = 0;
const check = (what, ok, saw = '') => { if (!ok) bad += 1; console.log(`${ok ? '  ok ' : '  XX '} ${what}${saw ? ` — ${saw}` : ''}`); };
const mesh = buildEiffel();
const n = mesh.kind.length;
const at = (i) => [0, 1, 2].map((k) => mesh.axis[i * 3 + k] + mesh.off[i * 3 + k]);
let top = -Infinity;
let foot = 0;
let middle = 0; // iron in the open middle under the first floor
for (let i = 0; i < n; i += 1) {
  const [x, y, z] = at(i);
  top = Math.max(top, z);
  if (mesh.kind[i] === 0 && z < 6) foot = Math.max(foot, Math.abs(x), Math.abs(y));
  if (Math.abs(x) < 18 && Math.abs(y) < 18 && z < 50) middle += 1;
}
check('330 m hoog', Math.abs(top - HEIGHT_M) < 0.5, `${top.toFixed(1)} m`);
check('125 m breed aan de voet', Math.abs(foot * 2 - 125) < 3, `${(foot * 2).toFixed(1)} m`);
check('je kunt eronder staan', middle === 0);
let narrows = true;
for (let z = 1; z <= 276; z += 1) if (outline(z).half >= outline(z - 1).half) narrows = false;
check('hij wordt naar boven toe steeds smaller', narrows);
check('alle getallen zijn getallen', [mesh.axis, mesh.off, mesh.normal].every((a) => a.length === n * 3 && a.every(Number.isFinite)));
check('de driehoeken wijzen naar bestaande punten', mesh.index.every((i) => i >= 0 && i < n));
check('klein genoeg voor een tablet', mesh.index.length / 3 < 60000, `${mesh.beams} balken, ${mesh.index.length / 3} driehoeken`);

const lit = (iso, night = 1) => lightsAt(new Date(iso), night);
check('overdag brandt hij niet', lit('2026-12-25T12:00:00Z', 0).glow === 0);
check('om negen uur schittert hij, om half tien brandt hij alleen',
  lit('2026-12-25T20:02:00Z').sparkle === 1 && lit('2026-12-25T20:30:00Z').sparkle === 0 && lit('2026-12-25T20:30:00Z').glow === 1);
check('na kwart voor twaalf is hij uit', lit('2026-12-25T22:50:00Z').glow === 0 && lit('2026-12-26T02:00:00Z').glow === 0);
check('zomertijd telt mee', lit('2026-07-10T21:40:00Z').glow === 1 && lit('2026-07-10T21:50:00Z').glow === 0);
console.log(bad ? `${bad} fout` : 'Alles goed.');
process.exit(bad ? 1 : 0);
