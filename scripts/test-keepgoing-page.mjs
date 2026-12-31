#!/usr/bin/env node
// One thing goes wrong during a flight, in the page: does the flight go on?
//
//   npm run build && node scripts/test-keepgoing-page.mjs [--dir dist]
//
// `scripts/test-keepgoing.mjs` holds the rules to account in Node. This is
// the half only a browser has, on one flight in the air:
//
// 1. one exception in the frame loop: the aeroplane flies on;
// 2. one exception while Cesium draws: the picture comes back;
// 3. the graphics context is lost, as a tablet does to a page that was in
//    the background: the card says so, and its button puts the aeroplane back
//    in the air where it was;
// 4. drawing fails for good: a few tries, and the card.
//
// About a minute in software. Everything outside this machine is refused:
// none of this is about the scenery, and it makes the frames quick.
import { startChrome } from './lib/chrome.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

const dirAt = process.argv.indexOf('--dir');
const DIR = dirAt > 0 ? process.argv[dirAt + 1] : 'dist';
const PORT = 4551;
const CDP = 9857;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let bad = 0;
const yes = (what, ok, detail = '') => {
  if (!ok) bad += 1;
  console.log(`${ok ? '  ok ' : '  XX '} ${what}${detail ? `: ${detail}` : ''}`);
};

const http = spawn('python3', ['-m', 'http.server', String(PORT), '--directory', DIR], { stdio: 'ignore' });
const chrome = startChrome([
  '--headless=new', `--remote-debugging-port=${CDP}`, '--no-sandbox', '--disable-gpu',
  '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--use-gl=angle',
  '--window-size=640,400', 'about:blank',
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
    await sleep(250);
  }
}
if (!targets) bail('Chrome start niet');
const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
await once(ws, 'open');
let id = 0;
const pending = new Map();
ws.addEventListener('message', (event) => {
  const msg = JSON.parse(event.data);
  pending.get(msg.id)?.(msg);
  pending.delete(msg.id);
});
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const n = ++id;
    const timer = setTimeout(() => reject(new Error(`${method}: geen antwoord`)), 60000);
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
/** Polls until it is true, or gives up and says so. */
const until = async (expression, seconds) => {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(250)) {
    if (await evaluate(expression).catch(() => false)) return true;
  }
  return false;
};
const flying = (seconds) => until('!!window.__fly && document.querySelector("#loading").classList.contains("is-hidden")', seconds);
const where = async () => JSON.parse(await evaluate(
  '(({ lat, lon, alt, agl, heading, kias, onGround }) => JSON.stringify({ lat, lon, alt, agl, heading, kias, onGround }))(__fly.aircraft)'));
const metres = (a, b) => Math.hypot((a.lat - b.lat) * 111320, (a.lon - b.lon) * 111320 * Math.cos((a.lat * Math.PI) / 180));
/** Has the aeroplane moved within this many seconds? */
const moves = async (seconds) => {
  const from = await where();
  for (const end = Date.now() + seconds * 1000; Date.now() < end;) {
    await sleep(500);
    if (metres(from, await where()) > 20) return true;
  }
  return false;
};

await send('Runtime.enable');
await send('Page.enable');
await send('Network.enable');
// The ground has to come, or there is no flight; the rest does not.
await send('Network.setBlockedURLs', { urls: ['*/wmts*', '*tiles.maps.eox.at*', '*arcgis*', '*overturemaps*', '*openfreemap*', '*overpass*', '*open-meteo*', '*analytics*'] });

await send('Page.navigate', {
  url: `http://127.0.0.1:${PORT}/fly.html?lat=45.75&lon=5.75&alt=2500&hdg=90&speed=220&coach=0&traffic=0&air=0&sw=0&vol=0`,
});
if (!(await flying(120))) bail('de pagina laadde niet');
yes('in the air and flying', (await moves(15)) && !(await where()).onGround);

console.log('\nOne exception in the frame loop');
await evaluate(`(() => {
  const update = __fly.traffic.update;
  __fly.traffic.update = (...a) => { __fly.traffic.update = update; window.__threw = true; throw new Error('test: one bad frame'); };
})()`);
yes('it was thrown', await until('window.__threw === true', 15));
yes('the aeroplane flies on', await moves(15));

console.log('\nOne exception while drawing');
await evaluate(`(() => {
  window.__drawn = 0;
  __fly.scene.postRender.addEventListener(() => { window.__drawn += 1; });
  let gone = false;
  const bomb = { update() { if (window.__bang) return; window.__bang = true; throw new Error('test: one bad picture'); }, isDestroyed: () => gone, destroy() { gone = true; } };
  __fly.scene.primitives.add(bomb);
})()`);
yes('it was thrown', await until('window.__bang === true', 15));
await evaluate('window.__drawn = 0');
yes('the picture comes back', await until('window.__drawn > 3', 15));
yes('and nothing covers it', await evaluate('!document.querySelector(".cesium-widget-errorPanel") && !document.querySelector(".fly-crash.is-open")'));

console.log('\nDrawing switched off on purpose');
await evaluate('__fly.draw(false)');
await sleep(1500);
await evaluate('window.__drawn = 0');
await sleep(3000);
yes('it stays off', (await evaluate('window.__drawn')) === 0);
await evaluate('__fly.draw(true)');
yes('and comes back when asked', await until('window.__drawn > 3', 15));

console.log('\nThe graphics context is lost');
await evaluate('__fly.scene.canvas.getContext("webgl2").getExtension("WEBGL_lose_context").loseContext()');
yes('a card says so', await until('!!document.querySelector(".fly-crash.is-open")', 15),
  await evaluate('document.querySelector(".fly-crash.is-open .fly-picker__sheet")?.innerText.replace(/\\s+/g, " ") ?? document.querySelector(".cesium-widget-errorPanel")?.innerText.slice(0, 160) ?? "nothing on the screen"'));
if (await evaluate('!!document.querySelector(".fly-crash.is-open")')) {
  yes('the aeroplane waits', !(await moves(3)));
  const left = await where();
  await evaluate('window.__old = true');
  await sleep(800); // a card nobody can have read yet takes no press
  await evaluate('document.querySelector(".fly-crash.is-open [data-crash=again]").click()');
  yes('its button loads the flight again', (await until('!window.__old', 30)) && (await flying(120)));
  const back = await where();
  yes('in the air, where it was', !back.onGround && metres(left, back) < 3000 && Math.abs(back.alt - left.alt) < 200,
    `${Math.round(metres(left, back))} m away, ${Math.round(back.alt - left.alt)} m higher, ${Math.round(back.kias)} kt (was ${Math.round(left.kias)})`);
  yes('and it flies', await moves(15));

  console.log('\nDrawing fails for good');
  await evaluate(`__fly.scene.primitives.add({ update() { throw new Error('test: never a picture'); }, isDestroyed: () => false, destroy() {} })`);
  yes('a card says so', await until('/flight stopped/i.test(document.querySelector(".fly-crash.is-open")?.innerText ?? "")', 30));
}

console.log(bad ? `\n${bad} mislukt` : '\nAlles goed');
stop();
process.exit(bad ? 1 : 0);
