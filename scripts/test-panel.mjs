// Past het ATC-scherm op een laag venster?
//
//   npm run build && node scripts/test-panel.mjs
//
// Joris meldde twee keer dat hij er niet in kon scrollen. Wat daar aan de
// hand was: de ATC-kaart is op een laptopscherm langer dan het vak waar hij
// in staat, en dat vak was één doorlopende rol. De titel schoof weg, het
// veld waar je over leest ging mee, en Close stond ergens onder de vouw. Het
// scrollde wel — maar je zag niet waar je was en kwam er niet uit.
//
// Dus staan de kop en de Close-knop nu vast en rolt alleen het midden. Deze
// controle doet dat na op precies de vensterhoogte van zijn scherm, en kijkt
// of beide in beeld staan en of het midden werkelijk beweegt van een echte
// muisbeweging. `scrollTop` met de hand zetten bewijst niets: dat lukt ook
// in een vak dat geen enkele gebeurtenis krijgt.
import { startChrome } from './lib/chrome.mjs';
import { compassText } from '../src/fly/compass.js';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

const PORT = 4538;
const CDP = 9844;
// Zo hoog is het venster van een MacBook met de tabbladen en de
// bladwijzerbalk erbij: ongeveer 500 CSS-pixels voor de pagina zelf.
const SIZE = process.env.VENSTER ?? '1000,620';
const FIELD = process.env.VELD ?? 'EHAM';
// Met DOEL=EDQE (en VELD=EDQD) ook de bestemming in de weerrij: een veld
// zonder eigen METAR dat toch te kiezen is. Vraagt het echte weer op, dus
// niet in CI.
const DOEL = process.env.DOEL ?? null;

const http = spawn('python3', ['-m', 'http.server', String(PORT), '--directory', 'dist'], { stdio: 'ignore' });
const chrome = startChrome([
  '--headless=new', `--remote-debugging-port=${CDP}`, '--no-sandbox', '--disable-gpu',
  '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--use-gl=angle',
  `--window-size=${SIZE}`, 'about:blank',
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
await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/fly.html?start=${FIELD}&fdm=simple${DOEL ? `&to=${DOEL}` : ''}` });
for (let i = 0; i < 120; i += 1) {
  if (await evaluate('!!window.__fly')) break;
  await sleep(500);
}
await sleep(6000);
await evaluate(`document.querySelector('[data-action="atc"]')?.click()`);
await sleep(2500);

const kaart = JSON.parse(await evaluate(`(() => {
  const open = document.querySelector('.fly-picker.is-open');
  if (!open) return JSON.stringify({ open: false });
  const sheet = open.querySelector('.fly-picker__sheet');
  const body = open.querySelector('.fly-picker__body');
  const head = open.querySelector('h2');
  const close = open.querySelector('.fly-picker__close');
  const past = (el) => {
    const r = el.getBoundingClientRect();
    if (!(r.top >= 0 && r.bottom <= window.innerHeight && r.height > 0)) return false;
    // Inside the window is not the same thing as in sight. An ancestor with
    // overflow:hidden clips what it draws and leaves the rectangle exactly
    // where it was, so the arithmetic above passes for a button nobody can
    // see or press. Ask the page what is actually painted on that spot.
    const hit = document.elementFromPoint(
      Math.round(r.left + r.width / 2),
      Math.round(r.top + r.height / 2),
    );
    return !!hit && (hit === el || el.contains(hit) || hit.contains(el));
  };
  return JSON.stringify({
    open: true,
    hoog: window.innerHeight,
    vel: sheet.getBoundingClientRect().height,
    boven: Math.round(sheet.getBoundingClientRect().top),
    onder: Math.round(sheet.getBoundingClientRect().bottom),
    kopInBeeld: past(head),
    sluitenInBeeld: past(close),
    sluitenBreed: Math.round(close.getBoundingClientRect().width),
    velBreed: Math.round(sheet.getBoundingClientRect().width),
    teRollen: body ? body.scrollHeight - body.clientHeight : -1,
  });
})()`));

check('het ATC-scherm staat open', kaart.open, true);
check('het venster is laag genoeg om iets te bewijzen', kaart.hoog, (h) => h < 560);
check('en er staat meer in dan erin past', kaart.teRollen, (n) => n > 50);
check('de kop staat in beeld', kaart.kopInBeeld, true);
check('Close staat in beeld', kaart.sluitenInBeeld, true);
// Een knop die over de volle breedte van het vel uitrekt is geen knop meer
// maar een balk; dat gebeurde toen het vel een flexdoos werd.
check('en Close is een knop, geen balk', kaart.sluitenBreed, (b) => b < kaart.velBreed / 2);
check('het vel steekt nergens buiten het venster', kaart.boven >= 0 && kaart.onder <= kaart.hoog, true);

// En dan het midden zelf, met een echte muisbeweging: een gebeurtenis die
// het scherm ook werkelijk aflegt, niet een scrollTop die met de hand is
// gezet.
await evaluate(`(() => {
  window.__body = document.querySelector('.fly-picker.is-open .fly-picker__body');
  window.__body.scrollTop = 0;
  return true;
})()`);
const punt = JSON.parse(await evaluate(`(() => {
  const r = window.__body.getBoundingClientRect();
  return JSON.stringify([Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]);
})()`));
await send('Input.synthesizeScrollGesture', {
  x: punt[0], y: punt[1], xDistance: 0, yDistance: -240, gestureSourceType: 'mouse',
});
await sleep(800);
check('en het midden rolt van een muisbeweging', await evaluate('window.__body.scrollTop'), (n) => n > 40);

// De koersen: op het glas en in de baanlijst staat wat een kompas zegt, niet
// de ware koers. Op Schiphol schelen die drie graden, met VELD=KSFO dertien.
const koers = JSON.parse(await evaluate(`(() => {
  const a = window.__fly.aircraft;
  const el = (name) => document.querySelector('.fly-glass [data-el="' + name + '"]').textContent;
  return JSON.stringify({
    waar: ((a.heading * 180 / Math.PI) % 360 + 360) % 360, lat: a.lat, lon: a.lon,
    glas: el('hdg'), soort: el('hdgRef'),
    banen: [...document.querySelectorAll('.fly-atc__runways [data-runway]')].map((b) =>
      [b.dataset.runway, b.querySelector('.fly-atc__course').textContent]),
  });
})()`));
console.log(`      ware koers ${koers.waar.toFixed(1)}, banen ${koers.banen.map((b) => b.join(' ')).join(', ')}`);
check('de koers op het glas is die van het kompas', koers.glas, compassText(koers.waar, koers));
check('en dat staat erbij', koers.soort, 'MAG');
check('de baanlijst staat op het kompas', koers.banen.length > 0 && koers.banen.every(([naam, graden]) =>
  Math.abs(((Number.parseInt(graden, 10) - Number.parseInt(naam, 10) * 10 + 540) % 360) - 180) <= 10), true);

if (DOEL) {
  // Wachten tot het weer er is; zonder rapport staat er geen weerrij.
  for (let i = 0; i < 30; i += 1) {
    if (await evaluate(`!!document.querySelector('.fly-atc__head')`)) break;
    await sleep(1000);
  }
  console.log('      weer:', await evaluate(`document.querySelector('.fly-atc__atis')?.textContent.replace(/\\s+/g, ' ').slice(0, 160)`));
  const knop = await evaluate(`document.querySelector('.fly-picker.is-open [data-field]')?.dataset.field ?? null`);
  // Het veld waar het paneel over gaat: met alleen ?to= is er nog geen
  // nadering, dus is dat het startveld — ook zonder eigen METAR.
  const titel = await evaluate(`document.querySelector('.fly-atc__field')?.textContent.split(' ')[1] ?? null`);
  check('het veld uit de titel staat in de weerrij', knop, titel);
  await evaluate(`document.querySelector('.fly-picker.is-open [data-field]')?.click()`);
  await sleep(5000);
  const kop = await evaluate(`document.querySelector('.fly-atc__head')?.textContent ?? ''`);
  check('en het weer komt dan van daar', kop, (t) => t.includes(titel));
  if (process.env.FOTO) {
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    (await import('node:fs')).writeFileSync(process.env.FOTO, Buffer.from(shot.result.data, 'base64'));
  }
  check('en de knop staat aan', await evaluate(`!!document.querySelector('.fly-picker.is-open [data-field].is-on')`), true);
}

stop();
if (fails.length) { console.error(`\n${fails.length} van de controles faalde.`); process.exit(1); }
console.log('\nAlles goed.');
process.exit(0);
