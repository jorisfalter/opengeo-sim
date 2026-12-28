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
import { startChrome } from './lib/chrome.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { writeFileSync } from 'node:fs';

const PORT = 4533;
const CDP = 9839;

const http = spawn('python3', ['-m', 'http.server', String(PORT), '--directory', 'dist'], { stdio: 'ignore' });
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

await send('Page.enable');
await send('Runtime.enable');
// `snow=0`: this test measures pixels, and the photograph round the
// concrete must not depend on whether it snowed at Schiphol last night.
await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/fly.html?start=EHAM&air=0&tower=0&fdm=simple&wind=0&grain=0&snow=0` });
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
//
// Hoeveel die handvol is, is geteld over de veertien gebakken velden: EHAM
// maakt er zelf zeventien, en daarna kost het duurste nieuwe veld er zeven
// (EDDF na EBBR). Samen zijn het er dertig in plaats van de honderdveertig
// van een materiaal per oppervlak per veld. Delhi staat hieronder omdat het
// het geval is dat de grens haalt: beton in platen en in tegels, twee
// soorten die geen ander gebakken veld heeft. Review wees erop dat de oude
// grens van vier alleen Palermo beschreef.
const BOUND = 8;
const first = laid.shaders;
const palermo = await lay('LICJ');
check('Palermo heeft ook verharding', palermo.surfaces, (n) => n > 0);
check('en het is een ander veld', palermo.icao, 'LICJ');
check('een nieuw soort oppervlak mag een shader kosten', palermo.shaders - first, (n) => n >= 0 && n <= BOUND);

const again = await lay('LICJ');
check('hetzelfde veld nog eens kost er geen', again.shaders - palermo.shaders, 0);

// Delhi: het veld met de meeste eigen soorten verharding van de veertien.
const delhi = await lay('VIDP');
check('Delhi heeft ook verharding', delhi.surfaces, (n) => n > 0);
check(`en zelfs het duurste veld blijft onder de ${BOUND}`, delhi.shaders - again.shaders,
  (n) => n >= 0 && n <= BOUND);
const delhiWeer = await lay('VIDP');
check('en nog eens kost er geen', delhiWeer.shaders - delhi.shaders, 0);

// Fiumicino tekent zijn banen twee keer: een hartlijn met een ref, en een
// vlak eroverheen. Grondprimitieven worden gestencild en de laatste die een
// pixel schrijft houdt hem, dus als het kale vlak na het lint komt, verdwijnt
// alles wat het lint wist -- de voegen, het rubber, het vuil langs de rand.
// Dat was zo op vijf van de zes banen van Schiphol en op alle drie van
// Fiumicino, en geen enkele controle zag het: de vlekken bleven staan.
// Gevonden door review. Vandaar deze: binnen hetzelfde soort gaan de banen
// als laatste.
const rome = await lay('LIRF');
check('Fiumicino heeft verharding', rome.surfaces, (n) => n > 0);
const laatsteVlak = rome.slots.findLastIndex((slot) => slot.startsWith('material:runway:'));
const eersteLint = rome.slots.findIndex((slot) => slot.startsWith('runway:'));
check(`de baan zelf wordt na het kale vlak getekend (vlak ${laatsteVlak}, lint ${eersteLint})`,
  eersteLint > laatsteVlak, true);

const back = await lay('EHAM');
check('en terug naar Schiphol ook niet', back.shaders - rome.shaders, 0);
const schiphol = back.slots;
check('en ook op Schiphol gaan de banen als laatste',
  schiphol.findIndex((slot) => slot.startsWith('runway:'))
    > schiphol.findLastIndex((slot) => slot.startsWith('material:runway:')), true);
check('en daar ligt weer beton', back.surfaces, (n) => n > 0);

check('de kwaliteitsknop gaat dicht', await evaluate('window.__fly.pavement.quality(0)'), 0);
await sleep(1500);

// De goedkope stand moet echt goedkoop zijn. Eerst was quality(0) een uniform
// op hetzelfde materiaal: de korrel ging uit, maar het programma per soort
// oppervlak bleef, en de dieptebuffer werd nog steeds gelezen. Dus
// randomlander zette hem op 1 voor elk niveau. Nu tekent nought de vlakke
// kleur per instantie, die van de verf, en vraagt het geen materiaal meer --
// ook niet voor soorten oppervlak die de pool nog nooit zag. Dus: de rest
// van de gebakken velden, plat gelegd, en de pool mag niet groeien. Met de
// oude nought groeide hij hier met zes programma's en richtte hij 105 materialen.
const plat = await state();
check('plat: Schiphol is meteen opnieuw gelegd, met beton', plat.layers, (n) => n > 2);
check('plat: en zonder een enkel materiaal', plat.slots.length, 0);
let gericht = 0;
for (const icao of ['EBBR', 'EDDF', 'EDLE', 'EGLL', 'KJFK', 'KLAX', 'KSFO', 'LFPB', 'LFPG', 'LICP', 'LOWI', 'LSZH']) {
  gericht += (await lay(icao)).slots.length;
}
const rest = await state();
check('plat: de laatste ligt er', rest.surfaces, (n) => n > 0);
check('plat: twaalf velden erbij kosten geen shader', rest.shaders - plat.shaders, 0);
check('plat: en richten geen materiaal', gericht, 0);
await lay('EHAM');
check('en weer open', await evaluate('window.__fly.pavement.quality(1)'), 1);
await sleep(1500);
const vol = await state();
check('open: de materialen zijn terug', vol.slots.length, (n) => n > 0);

// Alleen de verf, voor een veld met een scherpe luchtfoto. Twee lagen blijven
// over -- de gele lijnen en het wit -- en geen enkel vlak beton.
check('de platen gaan uit', await evaluate('window.__fly.pavement.slabs(false)'), false);
await sleep(1500);
const verf = await state();
check('verf: alleen de twee verflagen', verf.layers, 2);
check('verf: met evenveel verf als met beton', verf.paint, vol.paint);
check('verf: en niets te richten', verf.slots.length, 0);
check('verf: en de stand blijft bij een volgend veld', (await lay('LICJ')).layers, 2);
await lay('EHAM');
check('de platen gaan weer aan', await evaluate('window.__fly.pavement.slabs(true)'), true);
await sleep(1500);
check('en dan ligt alles er weer', (await state()).layers, vol.layers);

// En dan het enige dat werkelijk meet of er korrel op het beton ligt: kijken.
//
// Alles hierboven leest getallen uit JavaScript terug, en die blijven precies
// hetzelfde als de shader niet compileert — dan stopt Cesium met tekenen en
// zegt "rendering has stopped" in een paneel, zonder dat set() een fout
// gooit. Dat is deze maand één keer gebeurd, aan het woord 'patch', dat in
// GLSL ES gereserveerd is. Dus: een foto van de baan, en de spreiding van de
// pixels erin, met de korrel aan en uit. Gevonden door review.
//
// De eerste versie van deze meting nam een vast stuk van het scherm (34% in,
// 62% omlaag) en noemde dat "de baan". Dat was het niet: daar stond gras
// onder de drempel, met de groene cijfers van de glasvloer eroverheen. De
// spreiding die hij mat was die van de HUD-tekst, en het verschil dat de
// controle groen maakte kwam doordat de eerste foto werd genomen terwijl de
// tegels nog binnenkwamen. Op de CI-runner, die trager is, was dat verschil
// er niet — vandaar dat hij daar faalde en hier niet. Nu:
//
//   - de glasvloer gaat uit, zodat er geen letter in de meting staat;
//   - de filmkorrel van detail.js gaat uit (?grain=0), want die ligt over de
//     hele grond en overstemt wat we hier willen zien;
//   - en het stuk beeld wordt aan de scene gevraagd in plaats van aan het
//     schermformaat: de beeldregel waar de straal door het midden de grond
//     raakt op tachtig meter. Dat is asfalt, hoe het venster ook staat.
//
// Dat laatste is ook meteen de controle dat we niet nog eens naast de baan
// kijken: beton in de ochtendzon is licht, gras is dat niet.
const settle = async () => {
  for (let i = 0; i < 80; i += 1) {
    if (await evaluate('window.__fly.viewer.scene.globe.tilesLoaded')) break;
    await sleep(500);
  }
  for (let i = 0; i < 5; i += 1) {
    await evaluate('window.__fly.viewer.scene.requestRender()');
    await sleep(200);
  }
};

// Faalt deze controle, dan is de eerste vraag wat er in beeld staat.
// BETON_SHOTS=<map> legt de foto's neer om ernaar te kijken.
const shots = process.env.BETON_SHOTS ?? '';

// Een foto, bewaard in de pagina zelf. Daar wordt hij ook vergeleken: het
// beeld hoeft dan niet als tekst heen en weer.
const keep = async (key) => {
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  if (shots) {
    const file = `${shots}/beton-${key}.png`;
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

await evaluate('window.__fly.pavement.quality(1)');
await evaluate('window.__fly.pavement.slabs(false)');
await settle();
await keep('verf');
await evaluate('window.__fly.pavement.slabs(true)');

const rust = await compare('korrel-1', 'korrel-2');
const echt = await compare('korrel-1', 'vlak');
const foto = await compare('korrel-1', 'verf');
check('er staat nog een beeld (geen foutpaneel)', await evaluate("!document.querySelector('.cesium-widget-errorPanel')"), true);
check(`en er is baan gemeten, op ${rust.meter === null ? '?' : Math.round(rust.meter)} m`,
  rust.meter, (d) => d !== null && d > 40 && d < 200);
check(`het beton verandert als de korrel uitgaat (${echt.verschil.toFixed(2)}), `
  + `en blijft stil als er niets verandert (${rust.verschil.toFixed(2)})`,
  echt.verschil > rust.verschil + 0.5 && echt.deel > 0.2, true);
check(`zonder platen staat er iets anders dan beton (${foto.verschil.toFixed(2)})`,
  foto.verschil > rust.verschil + 0.5 && foto.deel > 0.2, true);
report('korrel tegen vlak', echt);
report('korrel tegen alleen verf', foto);
report('korrel tegen zichzelf', rust);

// Het licht op het beton.
//
// De luchtfoto wordt 's nachts en onder een wolkendek teruggedraaid
// (sky.js, setGloom), en het getekende beton en de verf deden dat niet:
// elke getekende baan stond 's nachts wit in een zwart landschap, LFLB en
// KJAC voorop. De pagina geeft elke frame sky.gloom door; hier krijgt die
// lus in plaats daarvan een opgelegd licht, 0,06 voor de nacht, zodat het
// overdag gemeten kan worden: de foto eromheen blijft licht, en alleen wat
// wij tekenen mag donker worden. De lus zelf blijft lopen, want die haalt
// een laag in die nog aan het laden was toen het licht veranderde — de
// eerste versie van deze test zette hem stil en zag dat dus niet gebeuren.
await evaluate(`(() => {
  const p = window.__fly.pavement;
  const echt = p.light.bind(p);
  window.__lichtWil = 1;
  window.__licht = (value) => { window.__lichtWil = value; return echt(value); };
  p.light = () => echt(window.__lichtWil);
  for (const field of Object.values(window.__fly.fields)) {
    field.__licht = field.light;
    field.light = () => field.__licht(window.__lichtWil);
  }
  return true;
})()`);
const nacht = 0.06;
for (const [stand, zet] of [['korrel', 1], ['vlak', 0]]) {
  await evaluate(`window.__fly.pavement.quality(${zet})`);
  await evaluate('window.__licht(1)');
  await lay('EHAM');
  await settle();
  await keep(`dag-${stand}`);
  check(`${stand}: het licht gaat op ${nacht}`, await evaluate(`window.__licht(${nacht})`), nacht);
  await settle();
  await keep(`nacht-${stand}`);
  const donker = await compare(`nacht-${stand}`, `dag-${stand}`);
  const licht = await compare(`dag-${stand}`, `nacht-${stand}`);
  // Niet precies 0,06: de luchtfotoschijn, de mist en de randen van het
  // stuk dat gemeten wordt zitten er ook in. Wel ver onder de helft.
  check(`${stand}: de baan wordt donker (${licht.helder.toFixed(0)} -> ${donker.helder.toFixed(0)})`,
    donker.helder < licht.helder * 0.25 && licht.helder > 60, true);
  // En terug: een veld dat in het donker gelegd is, moet bij dag weer licht
  // zijn — dat is de kleur die elke instantie onthoudt.
  await lay('EHAM');
  await evaluate('window.__licht(1)');
  await settle();
  await keep(`terug-${stand}`);
  const terug = await compare(`terug-${stand}`, `nacht-${stand}`);
  check(`${stand}: in het donker gelegd en weer licht (${terug.helder.toFixed(0)})`,
    Math.abs(terug.helder - licht.helder) < 8, true);
}
await evaluate('window.__fly.pavement.quality(1)');

// De ingemeten velden (airport.js) staan los van pavement.js: hun eigen
// platen in een kleur per instantie, en een strook met eigen verf in de
// shader. Allemaal in JavaScript na te lezen, op LFLB.
const veld = JSON.parse(await evaluate(`(() => {
  const field = window.__fly.fields.lflb;
  field.__licht(${nacht});
  const plaat = field.pavement.get(field.pavement.length - 1);
  const voor = Array.from(plaat.getGeometryInstanceAttributes('slab').color);
  const strook = field.paint.get(0).appearance.material.uniforms.light;
  field.__licht(1);
  const na = Array.from(plaat.getGeometryInstanceAttributes('slab').color);
  return JSON.stringify({ voor, na, strook, terug: field.paint.get(0).appearance.material.uniforms.light });
})()`));
check(`LFLB: de plaat gaat mee (${veld.na.slice(0, 3)} -> ${veld.voor.slice(0, 3)})`,
  veld.voor[0] <= Math.ceil(veld.na[0] * nacht) && veld.na[0] > 100 && veld.voor[3] === veld.na[3], true);
check('LFLB: de strook en zijn verf ook', veld.strook, nacht);
check('LFLB: en weer terug', veld.terug, 1);

stop();
if (fails.length) { console.error(`\n${fails.length} van de controles faalde.`); process.exit(1); }
console.log('\nAlles goed.');
process.exit(0);
