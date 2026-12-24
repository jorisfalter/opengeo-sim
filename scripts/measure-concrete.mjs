// Hoe sterk het beton op één veld meet: de meting van test:beton, op elk veld.
//
//   npm run build && FIELD=VIDP node scripts/measure-concrete.mjs
//   FIELD=LFPB BETON_SHOTS=/tmp/x node scripts/measure-concrete.mjs   # met foto's
//
// Start op ?start=<FIELD>, legt het gebakken beton opnieuw met de
// verleggingen uit de index erbij (zoals main.js dat doet), en vergelijkt
// twee foto's met de korrel aan en uit op het stuk baan tachtig meter voor
// de camera. Geen controle, een meetlat: hiermee is gevonden dat Delhi vijf
// keer zwakker mat dan Schiphol omdat het rubber op Schiphol vanaf het eind
// van de verharding telde en niet vanaf de verlegde drempel. Met een echte
// GPU (CHROME=<wrapper>) meet het hoger dan met swiftshader, maar de
// verhouding tussen velden is wat telt. DIST=<map> meet een andere build.
import { startChrome } from './lib/chrome.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync, writeFileSync } from 'node:fs';

const PORT = 4543;
const CDP = 9849;

const http = spawn('python3', ['-m', 'http.server', String(PORT), '--directory', process.env.DIST ?? 'dist'], { stdio: 'ignore' });
const chrome = startChrome([
  '--headless=new', `--remote-debugging-port=${CDP}`, '--no-sandbox', '--disable-gpu',
  '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--use-gl=angle',
  '--window-size=1024,640', 'about:blank',
], { stdio: 'ignore' });
const stop = () => { http.kill(); chrome.kill(); };
const bail = (error) => { console.error(String(error?.message ?? error)); stop(); process.exit(1); };
process.on('unhandledRejection', bail);
process.on('uncaughtException', bail);
process.on('exit', stop);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let targets = null;
for (let i = 0; i < 120 && !targets; i += 1) {
  try { targets = await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json(); } catch { await sleep(500); }
}
const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
await once(ws, 'open');
ws.addEventListener('message', (event) => {
  const msg = JSON.parse(event.data);
  if (msg.id && pending.has(msg.id)) { const w = pending.get(msg.id); pending.delete(msg.id); w(msg); }
});
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const n = ++id;
  const timer = setTimeout(() => { pending.delete(n); reject(new Error(`${method} zweeg`)); }, 120000);
  pending.set(n, (msg) => { clearTimeout(timer); if (msg.error) reject(new Error(msg.error.message)); else resolve(msg); });
  ws.send(JSON.stringify({ id: n, method, params }));
});
const evaluate = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? 'fout in de pagina');
  return r.result?.result?.value;
};

const fails = [];
const check = (what, got, want) => {
  const good = typeof want === 'function' ? want(got) : got === want;
  console.log(`${good ? 'ok  ' : 'FOUT'}  ${what}: ${got}`);
  if (!good) fails.push(what);
};


const FIELD = process.env.FIELD ?? 'EHAM';
await send('Page.enable');
await send('Runtime.enable');
await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/fly.html?start=${FIELD}&air=0&tower=0&fdm=simple&wind=0&grain=0` });
for (let i = 0; i < 120; i += 1) { if (await evaluate('!!window.__fly?.pavement')) break; await sleep(500); }
const state = async () => JSON.parse(await evaluate('JSON.stringify(window.__fly.pavement.state)'));
let laid = await state();
for (let i = 0; i < 60 && !laid.surfaces; i += 1) { await sleep(1000); laid = await state(); }
console.log(FIELD, JSON.stringify(laid));
await evaluate('window.__fly.pavement.update = () => {}');
// The page hands pavement.set the index's displacements as well; so does this.
const { displacedEnds } = await import('../src/fly/osmpaving.js');
const row = JSON.parse(readFileSync('public/airports/index.json', 'utf8')).airports.find((a) => a[0] === FIELD);
const displaced = displacedEnds({ runways: row[6].map((r) => ({ leId: r[7], heId: r[8], leDisplacedFt: r[9] ?? 0, heDisplacedFt: r[10] ?? 0 })) });
const lay = async (icao) => {
  await evaluate(`(async () => { const data = await (await fetch('/fly/paving/${icao}.json')).json(); data.displaced = ${JSON.stringify(displaced)}; window.__fly.pavement.set(data); return true; })()`);
  await sleep(1500); return state();
};
const settle = async () => {
  const t0 = Date.now();
  for (let i = 0; i < 80; i += 1) {
    if (await evaluate('window.__fly.viewer.scene.globe.tilesLoaded')) break;
    await sleep(500);
  }
  for (let i = 0; i < 5; i += 1) {
    await evaluate('window.__fly.viewer.scene.requestRender()');
    await sleep(200);
  }
  console.log('settled in', Date.now() - t0, 'ms');
};

// Faalt deze controle, dan is de eerste vraag wat er in beeld staat.
// BETON_SHOTS=<map> legt de foto's neer om ernaar te kijken.
const shots = process.env.BETON_SHOTS ?? '';

// Een foto, bewaard in de pagina zelf. Daar wordt hij ook vergeleken: het
// beeld hoeft dan niet als tekst heen en weer.
const keep = async (key) => {
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  if (shots) {
    const file = `${shots}/${process.env.TAG ?? ''}${FIELD}-${key}.png`;
    writeFileSync(file, Buffer.from(shot.result.data, 'base64'));
    console.log(`      foto: ${file}`);
  }
  await evaluate(`(() => {
    window.__beton = window.__beton ?? {};
    window.__beton[${JSON.stringify(key)}] = ${JSON.stringify(shot.result.data)};
    return true;
  })()`);
};

// Twee foto's naast elkaar leggen op het stuk baan voor het vliegtuig.
//
// Niet de spreiding binnen één foto: die wordt bepaald door de belijning,
// die veel harder is dan welke korrel ook (spreiding 44, waarvan de korrel
// er twee is). Het verschil tussen twee foto's heeft daar geen last van —
// alles wat niet verandert valt weg. Wat overblijft is wat de shader anders
// tekende, en niets anders.
const compare = async (a, b) => JSON.parse(await evaluate(`(async () => {
  const sheet = async (key) => {
    const image = new Image();
    image.src = 'data:image/png;base64,' + window.__beton[key];
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    canvas.getContext('2d').drawImage(image, 0, 0);
    return { canvas, image };
  };
  const one = await sheet(${JSON.stringify(a)});
  const two = await sheet(${JSON.stringify(b)});

  // Waar ligt het asfalt op het scherm? Vraag het de scene: de beeldregel
  // waar de straal door het midden de grond raakt op tachtig meter. Dat is
  // baan, hoe hoog de camera staat en hoe groot het venster is — een vaste
  // breuk van het schermformaat was dat niet.
  const scene = window.__fly.viewer.scene;
  const cam = scene.camera;
  const glass = scene.canvas;
  const metres = (y) => {
    const ray = cam.getPickRay({ x: glass.clientWidth / 2, y });
    const hit = ray ? scene.globe.pick(ray, scene) : null;
    if (!hit) return null;
    const dx = hit.x - cam.position.x;
    const dy = hit.y - cam.position.y;
    const dz = hit.z - cam.position.z;
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  };
  // Omlaag kijken is dichterbij, dus de afstand daalt met y.
  let far = glass.clientHeight * 0.5;
  let near = glass.clientHeight - 2;
  for (let i = 0; i < 20; i += 1) {
    const mid = (far + near) / 2;
    const d = metres(mid);
    if (d === null || d > 80) far = mid;
    else near = mid;
  }
  const y = (far + near) / 2;
  const dist = metres(y);

  const box = glass.getBoundingClientRect();
  const image = one.image;
  const k = image.width / window.innerWidth;
  const w = Math.max(8, Math.round(Math.min(260, glass.clientWidth * 0.5) * k));
  const h = Math.max(4, Math.round(44 * k));
  const x0 = Math.max(0, Math.min(image.width - w,
    Math.round((box.left + glass.clientWidth / 2) * k - w / 2)));
  const y0 = Math.max(0, Math.min(image.height - h, Math.round((box.top + y) * k - h / 2)));
  const left = one.canvas.getContext('2d').getImageData(x0, y0, w, h).data;
  const right = two.canvas.getContext('2d').getImageData(x0, y0, w, h).data;
  const grey = (d, i) => 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];

  let sum = 0;
  let apart = 0;
  let worst = 0;
  let light = 0;
  let n = 0;
  for (let i = 0; i < left.length; i += 4) {
    const gap = Math.abs(grey(left, i) - grey(right, i));
    sum += gap;
    worst = Math.max(worst, gap);
    if (gap > 2) apart += 1;
    light += grey(left, i);
    n += 1;
  }
  return JSON.stringify({
    verschil: sum / n,
    deel: apart / n,
    grootste: worst,
    helder: light / n,
    meter: dist,
  });
})()`));

const report = (what, shot) => {
  console.log(`      ${what}: gemiddeld ${shot.verschil.toFixed(2)}, `
    + `${(shot.deel * 100).toFixed(0)}% van de pixels anders, grootste ${shot.grootste.toFixed(0)}`);
};

// De glasvloer weg: die staat met groene cijfers over de baan heen en heeft
// met beton niets te maken.
await evaluate("document.querySelector('#hud').style.display = 'none'");
await evaluate('window.__fly.pavement.quality(1)');
await lay('EHAM');
await settle();
await keep('korrel-1');
// Dezelfde instelling nog een keer: wat twee foto's zonder enige verandering
// al van elkaar verschillen. Daar moet het echte verschil overheen.
await settle();
await keep('korrel-2');
await evaluate('window.__fly.pavement.quality(0)');
await lay('EHAM');
await settle();
await keep('vlak');


await evaluate("document.querySelector('#hud').style.display = 'none'");
await evaluate('window.__fly.pavement.quality(1)');
await lay(FIELD); await settle(); await keep('korrel-1');
await settle(); await keep('korrel-2');
await evaluate('window.__fly.pavement.quality(0)');
await lay(FIELD); await settle(); await keep('vlak');
const rust = await compare('korrel-1', 'korrel-2');
const echt = await compare('korrel-1', 'vlak');
console.log(FIELD, 'echt', JSON.stringify(echt), 'rust', JSON.stringify(rust));
const cam = JSON.parse(await evaluate(`(() => { const c = window.__fly.viewer.scene.camera; const g = c.positionCartographic; return JSON.stringify({lat: g.latitude*180/Math.PI, lon: g.longitude*180/Math.PI, h: g.height, heading: c.heading*180/Math.PI, pitch: c.pitch*180/Math.PI}); })()`).catch(() => 'null'));
console.log(FIELD, 'camera', JSON.stringify(cam));
stop(); process.exit(0);
