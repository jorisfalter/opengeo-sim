#!/usr/bin/env node
// What happens to `?tiles=google` when there is no key.
//
//   node scripts/test-google.mjs
//
// Google's photogrammetry is the one thing in this simulator that is metered
// and the one thing that cannot be tested where it matters: the key is
// restricted to the deployed origin, so a local build asking for the tiles is
// refused — which is exactly the case this checks. Every fork, every Pages
// build and every laptop is in it permanently, and the rule the whole
// keys.json design rests on is that a missing key costs you a feature and
// never the simulator.
//
// So: load the page with the flag on and no keys.json in the build, and
// insist that the world is still there. The globe visible, our scenery
// registered, a line on screen that says why. A photograph could not tell
// "the city failed to load" from "the city was never registered"; these
// numbers can.
//
// The half this cannot reach is the tiles themselves rendering, which only
// the deployed site can answer. That one is flown by hand and written down
// in docs/flight-view.md.
import { startChrome } from './lib/chrome.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';

const PORT = 4521;
const CDP = 9831;

// The test is only meaningful if the build really has no key in it. It never
// should — the deploy excludes the file and the repository must not contain
// one — so finding it here is a finding and not a reason to carry on.
if (existsSync('dist/keys.json')) {
  console.error('dist/keys.json bestaat: deze test meet dan niets. Weghalen.');
  process.exit(1);
}

const http = spawn('python3', ['-m', 'http.server', String(PORT), '--directory', 'dist'], {
  stdio: 'ignore',
});
const chrome = startChrome([
    '--headless=new', `--remote-debugging-port=${CDP}`, '--no-sandbox', '--disable-gpu',
    '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--use-gl=angle',
    '--window-size=1280,800', 'about:blank',
  ],
  { stdio: 'ignore' },
);
const stop = () => {
  http.kill();
  chrome.kill();
};
const bail = (error) => {
  console.error(String(error?.message ?? error));
  stop();
  process.exit(1);
};
process.on('unhandledRejection', bail);
process.on('uncaughtException', bail);
process.on('exit', stop);

async function waitFor(url, tries = 120) {
  for (let i = 0; i < tries; i += 1) {
    try {
      return await (await fetch(url)).json();
    } catch {
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  throw new Error(`niets op ${url}`);
}

const targets = await waitFor(`http://127.0.0.1:${CDP}/json/list`);
const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
await once(ws, 'open');
// Everything the page says to the console, kept from the first frame.
//
// Both halves of the message are checked, because they fail separately. The
// console copy is the one a fork developer finds minutes later; the panel
// copy is the one a person actually reads, and it went missing twice before
// it worked. This collector is for the first; the watcher further down is
// for the second.
const logged = [];
ws.addEventListener('message', (event) => {
  const msg = JSON.parse(event.data);
  if (msg.method === 'Runtime.consoleAPICalled') {
    logged.push((msg.params.args ?? []).map((a) => a.value ?? a.description ?? '').join(' '));
    return;
  }
  if (msg.id && pending.has(msg.id)) {
    const waiting = pending.get(msg.id);
    pending.delete(msg.id);
    waiting(msg);
  }
});
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const n = ++id;
    const timer = setTimeout(() => {
      pending.delete(n);
      reject(new Error(`${method} gaf geen antwoord binnen 120 s`));
    }, 120000);
    pending.set(n, (msg) => {
      clearTimeout(timer);
      // A refusal is a reply, and resolving on it let a failed viewport
      // override pass for a successful one: the phone row was then a second
      // measurement at 1280, and the test asserted the same thing twice
      // while reporting it as two widths. Found by review.
      if (msg.error) reject(new Error(`${method}: ${msg.error.message ?? 'geweigerd'}`));
      else resolve(msg);
    });
    ws.send(JSON.stringify({ id: n, method, params }));
  });
const evaluate = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) {
    throw new Error(r.result.exceptionDetails.exception?.description ?? 'fout in de pagina');
  }
  return r.result?.result?.value;
};

// Over Manhattan, where there is something to miss: three baked boxes and the
// highest buildings in the simulator. Start in the air so no runway, taxi or
// flight model has to come up first.
const url = `http://127.0.0.1:${PORT}/fly.html`
  + '?tiles=google&lat=40.75&lon=-73.98&alt=1800&fdm=simple';
await send('Page.enable');
await send('Runtime.enable');
await send('Page.navigate', { url });

for (let i = 0; i < 120; i += 1) {
  if (await evaluate('!!window.__fly')) break;
  await new Promise((r) => setTimeout(r, 500));
}
if (!(await evaluate('!!window.__fly'))) {
  console.error('niet geladen:', await evaluate("document.querySelector('#loading')?.textContent"));
  stop();
  process.exit(1);
}

// The line on screen, watched for rather than sampled once.
//
// The panel has a single notice element which fades after 2.2 s and is
// overwritten by whatever happens next, and start-up has two things to say:
// "you are flying" and then the state of Google's tiles. Both earlier
// versions of this feature failed here and neither failure was visible from
// the console — the first put the line up behind the loading screen, the
// second had it overwritten by the flying line a moment later. So this
// watches the element for ten seconds and keeps every distinct thing it
// said.
const loadingGone = await evaluate(
  "!!document.querySelector('#loading')?.classList.contains('is-hidden')",
);
const seen = [];
for (let i = 0; i < 40; i += 1) {
  const now = (await evaluate(
    "document.querySelector('.fly-hud__notice')?.textContent ?? ''",
  )).trim();
  if (now && now !== seen[seen.length - 1]) seen.push(now);
  if (seen.some((line) => /key for google tiles/i.test(line))) break;
  await new Promise((r) => setTimeout(r, 250));
}
const onScreen = seen.find((line) => /key for google tiles/i.test(line)) ?? '';

// The boxes are fetched and built as the aeroplane comes near them, which is
// a network call and a batch of geometry, so give it time.
let state = null;
for (let i = 0; i < 60; i += 1) {
  state = await evaluate('JSON.stringify(window.__fly.scenery.state())');
  if (JSON.parse(state).built > 0) break;
  await new Promise((r) => setTimeout(r, 1000));
}

const globe = await evaluate('window.__fly.viewer.scene.globe.show');
// Google's credit is a condition of drawing their tiles, and this is the
// case where they are *not* drawn: the credit must not claim otherwise, and
// the short credit must still name the sources that really are on screen.
const credited = await evaluate(
  "!!window.__fly.viewer.cesiumWidget.creditContainer.classList.contains('is-shown')",
);
const shortCredit = await evaluate(
  "document.querySelector('[data-el=\"shortCredit\"]')?.textContent ?? ''",
);
// And that it is a line and not a badge. The credit was given a span of its
// own so it could be changed, and a rule written for the circled-i caught it
// too: the whole credit squeezed into a fourteen-pixel circle, on every load.
// A text check passes right through that, so this measures the box.
const creditBox = await evaluate(`(() => {
  const el = document.querySelector('[data-el="shortCredit"]');
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { w: Math.round(r.width), h: Math.round(r.height),
    radius: getComputedStyle(el).borderRadius, overflow: el.scrollWidth - Math.round(r.width) };
})()`);
const said = logged.find((line) => /key for google tiles|google tiles did not load/i.test(line));
const scenery = JSON.parse(state ?? '{}');

console.log(`  globe zichtbaar: ${globe}`);
console.log(`  laadscherm weg: ${loadingGone}`);
console.log(`  Google-credit zichtbaar: ${credited}`);
console.log(`  korte credit: ${shortCredit.trim()}`);
console.log(`  credit als vakje: ${creditBox ? `${creditBox.w}x${creditBox.h} px, radius ${creditBox.radius}, ${creditBox.overflow} px eroverheen` : '(niet gevonden)'}`);
console.log(`  scenery: ${scenery.registered} geregistreerd, ${scenery.built} gebouwd, ${scenery.failed} mislukt`);
console.log(`  melding in de console: ${said ?? '(geen)'}`);
console.log(`  meldingen op het scherm: ${seen.map((l) => `"${l}"`).join(' -> ') || '(geen)'}`);

// Does `is-shown` actually show anything?
//
// This runs without a key and therefore without a Google credit to look at,
// which is the whole difficulty: the first version of that CSS showed the
// container and left Cesium's `.cesium-widget-credits` inside it at
// `display: none`, so the box rendered 768 x 6 px with nothing in it, and a
// check that looked for the class passed. So the test sets the class itself
// and measures what comes out.
const measureCredits = `(() => {
  const c = window.__fly.viewer.cesiumWidget.creditContainer;
  const had = c.classList.contains('is-shown');
  c.classList.add('is-shown');
  const inner = c.querySelector('.cesium-widget-credits');
  const box = inner ? inner.getBoundingClientRect() : null;
  const shown = inner ? getComputedStyle(inner).display : 'geen';
  // Where it lands, as well as whether it is there. Cesium writes its own
  // position onto the style attribute from JavaScript, so a stylesheet rule
  // without !important is a rule that does nothing — which is what the first
  // version was, and the two credit lines overlapped by twelve pixels.
  const ours = document.querySelector('.fly-hud__foot');
  const o = ours ? ours.getBoundingClientRect() : null;
  const r = c.getBoundingClientRect();
  if (!had) c.classList.remove('is-shown');
  return JSON.stringify({
    display: shown,
    h: box ? Math.round(box.height) : 0,
    overlap: o ? Math.round(Math.min(r.bottom, o.bottom) - Math.max(r.top, o.top)) : null,
    onder: Math.round(window.innerHeight - r.bottom),
    breed: window.innerWidth,
    // So the phone row can be made to prove that it is one.
    grof: !!window.matchMedia('(pointer: coarse)').matches,
  });
})()`;
const inner = JSON.parse(await evaluate(measureCredits));
// And again at phone width, because the credit sits a fixed distance from
// the bottom and the foot it has to clear is not a fixed height: narrow
// enough and our own credit line wraps. A rule measured only at 1280 would
// be a rule that holds only at 1280.
await send('Emulation.setDeviceMetricsOverride', {
  width: 390, height: 844, deviceScaleFactor: 1, mobile: true,
});
// And a touch screen, which is the part that was missing. Every phone rule
// in fly.css is inside `@media (pointer: coarse)`, and in Chromium that
// feature comes from touch emulation, not from `mobile: true` — so the
// first version measured a desktop layout in a narrow window, with the
// desktop's 16 px padding and without the touch control panel that shares
// the column with the foot. Both numbers it printed were
// `16 + footHeight + 8`, which is what gave it away. Found by review.
await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
await send('Emulation.setEmitTouchEventsForMouse', { enabled: true, configuration: 'mobile' });
await new Promise((r) => setTimeout(r, 900));
const phone = JSON.parse(await evaluate(measureCredits));
await send('Emulation.setEmitTouchEventsForMouse', { enabled: false });
await send('Emulation.setTouchEmulationEnabled', { enabled: false });
await send('Emulation.clearDeviceMetricsOverride');

const place = (m) => `${m.breed} px breed${m.grof ? ', grove aanwijzer' : ''}:`
  + ` ${m.h} px hoog, ${m.onder} px boven de onderrand, overlap ${m.overlap} px`;
console.log(`  creditvak met is-shown: ${inner.display}, ${place(inner)}`);
console.log(`  creditvak op telefoon:  ${phone.display}, ${place(phone)}`);

const problems = [];
if (globe !== true) problems.push('de globe staat uit terwijl er geen tegels zijn: lege wereld');
if (!(scenery.registered > 0)) problems.push('geen enkel scenery-vak geregistreerd');
if (!(scenery.built > 0)) problems.push('geen enkel scenery-vak gebouwd boven Manhattan');
if (!said) problems.push('niets in de console over de ontbrekende sleutel');
if (!loadingGone) problems.push('het laadscherm stond er nog toen __fly bestond');
if (credited) problems.push('Google krijgt een naamsvermelding terwijl hun tegels er niet zijn');
if (inner.display === 'none' || inner.display === 'geen') {
  problems.push(`is-shown toont het creditvak niet: display ${inner.display}`);
}
if (phone.breed > 420 || !phone.grof) {
  problems.push(`de telefoonmeting is er geen: ${phone.breed} px breed,`
    + ` aanwijzer ${phone.grof ? 'grof' : 'fijn'}`);
}
for (const m of [inner, phone]) {
  if (m.overlap === null) problems.push(`onze eigen creditregel ontbreekt op ${m.breed} px`);
  else if (m.overlap > 0) {
    problems.push(`de twee creditregels overlappen ${m.overlap} px op ${m.breed} px breed`);
  }
  if (m.onder < 0) problems.push(`het creditvak valt ${-m.onder} px buiten het scherm op ${m.breed} px`);
}
if (!/IGN/.test(shortCredit)) {
  problems.push(`de korte credit noemt onze eigen bronnen niet (stond er: "${shortCredit.trim()}")`);
}
if (!creditBox) problems.push('de korte credit staat niet in het scherm');
else if (creditBox.w < 100 || creditBox.overflow > 2) {
  problems.push(`de korte credit is geen regel maar een vakje van ${creditBox.w}x${creditBox.h} px`
    + ` met ${creditBox.overflow} px tekst eroverheen`);
}
if (!onScreen) {
  problems.push('de melding over de ontbrekende sleutel is nooit op het scherm gekomen');
}

if (problems.length) {
  console.error('\nFOUT:');
  for (const p of problems) console.error(`  - ${p}`);
  stop();
  process.exit(1);
}
console.log('\nZonder sleutel blijft de eigen wereld staan.');
stop();
process.exit(0);
