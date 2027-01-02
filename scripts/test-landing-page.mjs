#!/usr/bin/env node
// How the landing was, in the page: that a touchdown puts the card up.
//
//   npm run build && node scripts/test-landing-page.mjs
//
// `scripts/test-landing.mjs` flies landings through the arithmetic in Node.
// This is the half only a browser has: that the page asks, finds the runway
// under the wheels among the fields around, and stands the card on
// the screen — at a desk and on a phone held sideways — and takes them away
// again at the next start.
//
// The aeroplane is not flown round a circuit: software rendering runs the
// simulation at a fraction of real time. It is put thirty metres over its
// own runway at approach speed with the model's own reset, lever nearly
// closed, and left to come down.
import { startChrome } from './lib/chrome.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

const PORT = 4561;
const CDP = 9867;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let bad = 0;
const yes = (what, ok, detail = '') => {
  if (!ok) bad += 1;
  console.log(`${ok ? '  ok ' : '  XX '} ${what}${detail ? `: ${detail}` : ''}`);
};

const http = spawn('python3', ['-m', 'http.server', String(PORT), '--directory', 'dist'], { stdio: 'ignore' });
const chrome = startChrome([
  '--headless=new', `--remote-debugging-port=${CDP}`, '--no-sandbox', '--disable-gpu',
  '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--use-gl=angle',
  '--window-size=1280,800', 'about:blank',
], { stdio: 'ignore' });
const stop = () => {
  http.kill();
  chrome.kill();
};
const bail = (error) => {
  console.error(String(error?.stack ?? error));
  stop();
  process.exit(1);
};
process.on('unhandledRejection', bail);
process.on('uncaughtException', bail);
process.on('exit', stop);

let targets;
for (let i = 0; i < 120 && !targets; i += 1) {
  try {
    targets = await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json();
  } catch {
    await sleep(500);
  }
}
if (!targets) bail('Chrome start niet');
const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
await once(ws, 'open');
let id = 0;
const pending = new Map();
ws.addEventListener('message', (event) => {
  const msg = JSON.parse(event.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  }
});
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const n = ++id;
    const timer = setTimeout(() => reject(new Error(`${method}: geen antwoord`)), 120000);
    pending.set(n, (value) => {
      clearTimeout(timer);
      resolve(value);
    });
    ws.send(JSON.stringify({ id: n, method, params }));
  });
const evaluate = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) {
    throw new Error(r.result.exceptionDetails.exception?.description ?? r.result.exceptionDetails.text);
  }
  return r.result?.result?.value;
};
const key = async (name, code, vk, down, text) =>
  send('Input.dispatchKeyEvent', {
    type: down ? 'keyDown' : 'keyUp', key: name, code, windowsVirtualKeyCode: vk, ...(down && text ? { text } : {}),
  });
const state = async () => JSON.parse(await evaluate(`JSON.stringify((() => {
  const a = __fly.aircraft;
  const card = document.querySelector('.fly-landing');
  const r = card.getBoundingClientRect();
  return {
    agl: a.agl, kias: a.kias, onGround: a.onGround,
    crashed: __fly.crashed?.kind ?? null,
    landing: __fly.landing,
    on: card.classList.contains('is-on'),
    text: card.innerText,
    box: { left: r.left, top: r.top, right: r.right, bottom: r.bottom },
    view: { w: innerWidth, h: innerHeight },
  };
})())`));

await send('Runtime.enable');
await send('Page.enable');

for (const device of ['keys', 'touch']) {
  console.log(device === 'keys' ? '\nAan een bureau' : '\nEen telefoon op zijn kant, 844 × 390');
  if (device === 'touch') {
    // Exercise the extra line with a light easterly across 18/36.
    await send('Page.addScriptToEvaluateOnNewDocument', { source: `
      const originalFetch = window.fetch;
      window.fetch = (url, options) => String(url).includes('/metar?')
        ? Promise.resolve(Response.json([{ icaoId: 'LFLB', lat: 45.64, lon: 5.88, elev: 234, wdir: 90, wspd: 5 }]))
        : originalFetch(url, options);
    ` });
    await send('Emulation.setDeviceMetricsOverride', { width: 844, height: 390, deviceScaleFactor: 1, mobile: true });
    await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  }
  // Keep the hands-off centreline check independent of today's weather.
  const wind = device === 'touch' ? 1 : 0;
  await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/fly.html?start=lflb&coach=0&traffic=0&bare&vol=0&wind=${wind}` });
  let loaded = false;
  for (let i = 0; i < 300 && !loaded; i += 1) {
    await sleep(500);
    loaded = await evaluate('!!window.__fly').catch(() => false);
  }
  if (!loaded) bail('de pagina laadde niet');
  // Only the DOM card is measured. Keep the flight loop, stop drawing the world.
  await evaluate('__fly.draw(false)');
  await sleep(2000);
  const home = await state();
  yes('parked on the runway, no card and no landing', home.onGround && !home.on && home.landing === null);

  await evaluate(`(() => {
    const a = __fly.aircraft;
    const ground = __fly.groundHeight(a.lat, a.lon);
    __fly.sim.teleport({
      lat: a.lat, lon: a.lon, alt: ground + 30, groundHeight: ground, heading: a.heading * 180 / Math.PI,
      speed: 112, onGround: false, gear: true, flaps: 2, throttle: 0.15,
    });
    __fly.controls.setThrottle(0.15);
  })()`);
  let down = null;
  for (let i = 0; i < 500 && !down; i += 1) {
    await sleep(500);
    const now = await state();
    if (now.landing || now.crashed) down = now;
  }
  yes('left to come down from 30 m, it lands and the landing is reported',
    Boolean(down?.landing) && !down.crashed, down ? `crashed: ${down.crashed}` : 'nothing in 250 s');
  if (!down?.landing) continue;
  const said = down.text.replace(/\s+/g, ' ');
  const { landing } = down;
  yes('the card is up and says the rate, the runway and the speed',
    down.on && /(Soft|Good|Firm|Hard) landing · [\d,]+ ft\/min/.test(said) && /Runway \d\d[LRC]? · /.test(said)
      && said.includes(`${Math.round(landing.kias)} kt`) && /m of runway left/.test(said), said);
  yes('the rate on it is the one the watch measured',
    said.includes(`${Math.max(10, Math.round(landing.sink / 0.3048 * 6) * 10).toLocaleString('en-US')} ft/min`),
    `${(landing.sink / 0.3048 * 60).toFixed(0)} ft/min`);
  yes('on Chambéry\'s runway, on the pavement, within 5 m of the centreline',
    landing.spot?.ident === 'LFLB' && landing.spot.onPavement && Math.abs(landing.spot.crossM) < 5,
    landing.spot ? `${landing.spot.ident} ${landing.spot.runway}, ${landing.spot.alongM.toFixed(0)} m along, ${landing.spot.crossM.toFixed(1)} m across` : 'no runway');
  if (device === 'touch') {
    const side = landing.spot?.runway === '18' ? 'left' : 'right';
    yes('easterly crosswind and nose alignment on the phone',
      said.includes(`4 kt crosswind from the ${side} · nose `) && said.includes('runway heading'), said);
  } else {
    yes('no crosswind line with wind off', !said.includes('crosswind'));
  }
  yes('the whole card is on the screen',
    down.box.left >= 0 && down.box.top >= 0 && down.box.right <= down.view.w && down.box.bottom <= down.view.h,
    `${Math.round(down.box.left)},${Math.round(down.box.top)} – ${Math.round(down.box.right)},${Math.round(down.box.bottom)} of ${down.view.w}×${down.view.h}`);

  // A click sends it away.
  await evaluate(`document.querySelector('.fly-landing').click()`);
  yes('a click sends it away', !(await state()).on);
}

console.log(bad ? `\n${bad} mislukt` : '\nAlles goed');
stop();
process.exit(bad ? 1 : 0);
