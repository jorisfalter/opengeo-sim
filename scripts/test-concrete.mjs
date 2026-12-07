// Het beton, en de shaders die het kost.
//
//   npm run build && node scripts/test-concrete.mjs
//
// Twee beweringen staan hier op het spel, en de tweede is de belangrijkste.
//
//   1. Er wordt verharding getekend, en met detail erop.
//   2. Een tweede vliegveld kost geen nieuwe shader.
//
// Die tweede is waarom concrete.js een pool heeft. Cesium geeft elk Material
// eigen uniformnamen, dus elk materiaal is een eigen shaderbron en dus een
// eigen programma — en een programma wordt blokkerend gelinkt op de
// hoofddraad, de eerste keer dat het getekend wordt. Een materiaal per
// oppervlak per veld zet er zes tot tien bij op het moment dat je ergens
// aankomt, en dat is precies het moment waarop Joris het beeld ziet
// bevriezen. Deze controle faalt zodra iemand die pool weghaalt.
import { spawn } from 'node:child_process';
import { once } from 'node:events';

const PORT = 4533;
const CDP = 9839;

const http = spawn('python3', ['-m', 'http.server', String(PORT), '--directory', 'dist'], { stdio: 'ignore' });
const chrome = spawn(process.env.CHROME ?? 'google-chrome', [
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

await send('Page.enable');
await send('Runtime.enable');
await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/fly.html?start=EHAM&fdm=simple&wind=0` });
for (let i = 0; i < 120; i += 1) {
  if (await evaluate('!!window.__fly?.pavement')) break;
  await sleep(500);
}
const state = async () => JSON.parse(await evaluate('JSON.stringify(window.__fly.pavement.state)'));
let laid = await state();
for (let i = 0; i < 60 && !laid.surfaces; i += 1) { await sleep(1000); laid = await state(); }

check('Schiphol heeft verharding', laid.surfaces, (n) => n > 0);
check('en verf', laid.paint, (n) => n > 0);
check('en het detail staat aan', laid.detail, 1);
check('en er zijn shaders voor gemaakt', laid.shaders, (n) => n > 0);

// Een tweede veld uit dezelfde pool.
//
// De pagina legt zelf elke frame opnieuw het veld waar het vliegtuig staat,
// dus die lus moet eerst stil: anders haalt hij Schiphol meteen terug en
// meet deze controle niets. Dat gebeurde bij de eerste versie van deze test,
// die vrolijk "ander veld: EHAM" afdrukte.
await evaluate('window.__fly.pavement.update = () => {}');

const lay = async (icao) => {
  await evaluate(`(async () => {
    const data = await (await fetch('/fly/paving/${icao}.json')).json();
    window.__fly.pavement.set(data);
    return true;
  })()`);
  await sleep(1500);
  return state();
};

// Wat hier bewezen moet worden is niet "een tweede veld kost nul shaders" —
// dat is niet waar en hoeft ook niet waar te zijn: Palermo heeft stopways
// waar Schiphol er geen heeft, en zo'n soort oppervlak krijgt terecht één
// programma. De pool is er omdat het aantal begrensd is door het aantal
// sóórten oppervlak en niet door het aantal velden. Dus: een nieuw veld mag
// een handvol kosten, en datzelfde veld nog eens, en Schiphol daarna, kosten
// er nul. Zonder pool is elke regel hieronder een stuk of tien.
const first = laid.shaders;
const palermo = await lay('LICJ');
check('Palermo heeft ook verharding', palermo.surfaces, (n) => n > 0);
check('en het is een ander veld', palermo.icao, 'LICJ');
check('een nieuw soort oppervlak mag een shader kosten', palermo.shaders - first, (n) => n >= 0 && n <= 4);

const again = await lay('LICJ');
check('hetzelfde veld nog eens kost er geen', again.shaders - palermo.shaders, 0);
const back = await lay('EHAM');
check('en terug naar Schiphol ook niet', back.shaders - again.shaders, 0);
check('en daar ligt weer beton', back.surfaces, (n) => n > 0);

check('de kwaliteitsknop gaat dicht', await evaluate('window.__fly.pavement.quality(0)'), 0);
check('en weer open', await evaluate('window.__fly.pavement.quality(1)'), 1);

// En dan het enige dat werkelijk meet of er korrel op het beton ligt: kijken.
//
// Alles hierboven leest getallen uit JavaScript terug, en die blijven precies
// hetzelfde als de shader niet compileert — dan stopt Cesium met tekenen en
// zegt "rendering has stopped" in een paneel, zonder dat set() een fout
// gooit. Dat is deze maand één keer gebeurd, aan het woord 'patch', dat in
// GLSL ES gereserveerd is. Dus: een foto van de baan, en de spreiding van de
// pixels erin, met de korrel aan en uit. Gevonden door review.
const spread = async () => {
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  return Number(await evaluate(`(async () => {
    const image = new Image();
    image.src = 'data:image/png;base64,${shot.result.data}';
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    canvas.getContext('2d').drawImage(image, 0, 0);
    // Het stuk baan recht voor het vliegtuig, ruim binnen de randen.
    const x = Math.round(image.width * 0.34);
    const y = Math.round(image.height * 0.62);
    const w = Math.round(image.width * 0.30);
    const h = Math.round(image.height * 0.12);
    const { data } = canvas.getContext('2d').getImageData(x, y, w, h);
    let sum = 0;
    let sq = 0;
    let n = 0;
    for (let i = 0; i < data.length; i += 4) {
      const v = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
      sum += v; sq += v * v; n += 1;
    }
    const mean = sum / n;
    return Math.sqrt(Math.max(0, sq / n - mean * mean));
  })()`));
};

await evaluate('window.__fly.pavement.quality(1)');
await lay('EHAM');
await sleep(2500);
const grainy = await spread();
await evaluate('window.__fly.pavement.quality(0)');
await lay('EHAM');
await sleep(2500);
const flat = await spread();
check('er staat nog een beeld (geen foutpaneel)', await evaluate("!document.querySelector('.cesium-widget-errorPanel')"), true);
check(`spreiding op de baan met korrel (${grainy.toFixed(2)}) hoger dan zonder (${flat.toFixed(2)})`,
  grainy > flat + 0.4, true);

stop();
if (fails.length) { console.error(`\n${fails.length} van de controles faalde.`); process.exit(1); }
console.log('\nAlles goed.');
process.exit(0);
