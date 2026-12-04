#!/usr/bin/env node
// A photograph of the simulator, for the things only an eye can judge.
//
//   npm run build
//   node scripts/shot.mjs "fly.html?start=lflb&time=22:30" /tmp/shots/night.png
//   node scripts/shot.mjs "fly.html?start=lflb&time=now" /tmp/shots/now.png --wait 25
//
// The tests in this directory check numbers: a glide path, a climb rate, a
// visibility in metres. Light is not a number. Whether a field at dusk looks
// like dusk, whether the ground has gone black or merely dark, whether a
// string of lamps reads as a road — those are answered by looking, and this
// is the thing that lets a session look.
//
// It also prints the average brightness of the frame, which is the one number
// that *is* worth having: it turns "it got darker" into evidence.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { writeFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';

const [where = 'fly.html?start=lflb', out = '/tmp/shot.png'] = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? Number(process.argv[i + 1]) : fallback;
};
const settle = flag('wait', 18); // seconds of tile loading before the shutter
const width = flag('width', 1280);
const height = flag('height', 800);

const PORT = 4479;
const CDP = 9829;

const http = spawn('python3', ['-m', 'http.server', String(PORT), '--directory', 'dist'], {
  stdio: 'ignore',
});
const chrome = spawn(
  process.env.CHROME ?? 'google-chrome',
  [
    '--headless=new', `--remote-debugging-port=${CDP}`, '--no-sandbox', '--disable-gpu',
    '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--use-gl=angle',
    `--window-size=${width},${height}`, 'about:blank',
  ],
  { stdio: 'ignore' },
);
const stop = () => {
  http.kill();
  chrome.kill();
};
process.on('exit', stop);

// Chrome has to come up before anything can be asked of it, and on a cold CI
// runner that is not always inside twenty seconds. Forty was tight enough to
// fail once in five; a minute costs nothing when it is not needed.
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
ws.addEventListener('message', (event) => {
  const msg = JSON.parse(event.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  }
});
const send = (method, params = {}) =>
  new Promise((resolve) => {
    const n = ++id;
    pending.set(n, resolve);
    ws.send(JSON.stringify({ id: n, method, params }));
  });
const evaluate = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  return r.result?.result?.value;
};

await send('Runtime.enable');
await send('Page.enable');
await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/${where}` });

for (let i = 0; i < 120; i += 1) {
  if (await evaluate('!!window.__fly')) break;
  await new Promise((r) => setTimeout(r, 1000));
}
if (!(await evaluate('!!window.__fly'))) {
  console.error('niet geladen:', await evaluate("document.querySelector('#loading')?.textContent"));
  process.exit(1);
}

// Tiles arrive over the network and the sky settles over a few frames, so the
// shutter waits. Without this the photograph is of a grey globe.
await new Promise((r) => setTimeout(r, settle * 1000));

// At night there is a second thing to wait for. The ground lighting cannot be
// laid until the terrain under the field has arrived, because it has to stand
// on something, and on a slow field that is another half minute. Waiting for
// it rather than guessing at it is the difference between a photograph of an
// aerodrome and a photograph of the dark.
for (let i = 0; i < 60; i += 1) {
  const ready = await evaluate(`(() => {
    const night = window.__fly?.sky?.state?.night ?? 0;
    if (night <= 0.04) return true;
    return (window.__fly?.nightscape?.state?.ground ?? null) !== null;
  })()`);
  if (ready) break;
  await new Promise((r) => setTimeout(r, 1000));
}
// And one more pass, so the frame taken is not the first one with lamps on it.
await new Promise((r) => setTimeout(r, 1500));

// `--eval "<expression>"` asks the page a question and prints the answer, for
// the times when the photograph shows nothing and you need to know why.
const askAt = process.argv.indexOf('--eval');
if (askAt > 0) {
  console.log(await evaluate(`(async () => JSON.stringify(await (async () => { ${process.argv[askAt + 1]} })()))()`));
}

const sky = await evaluate('JSON.stringify(window.__fly.sky?.state ?? {})');
const field = await evaluate('JSON.stringify(window.__fly.nightscape?.state ?? {})');
const paving = await evaluate('JSON.stringify(window.__fly.pavement?.state ?? {})');
// The runway's own lamps, the strobes among them that are alight in this
// very frame, and how much of NASA's night photograph is showing.
const runway = await evaluate(`JSON.stringify({
  lamps: window.__fly.lights?.count ?? 0,
  runway: window.__fly.lights?.runway ?? null,
  flashing: window.__fly.lights?.flashing ?? 0,
  halo: window.__fly.lights?.halo ?? 0,
  burn: window.__fly.lights?.glow ?? 0,
  glow: window.__fly.nightglow?.alpha ?? 0,
  exposure: window.__fly.optics?.exposure ?? 0,
  film: window.__fly.optics?.film ?? 0,
  grain: window.__fly.detail?.amount ?? 0,
})`);
const shot = await send('Page.captureScreenshot', { format: 'png' });
const png = Buffer.from(shot.result.data, 'base64');
await mkdir(dirname(out), { recursive: true });
await writeFile(out, png);

// Mean luminance of the frame, read back out of a canvas in the page itself
// rather than decoded here: the browser already has a PNG decoder and this
// script should not grow one.
const lit = await evaluate(`(async () => {
  const image = new Image();
  image.src = 'data:image/png;base64,${shot.result.data}';
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = Math.round(160 * image.height / image.width);
  const context = canvas.getContext('2d');
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  let sum = 0;
  let r = 0;
  let g = 0;
  let b = 0;
  for (let i = 0; i < data.length; i += 4) {
    sum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
    r += data[i];
    g += data[i + 1];
    b += data[i + 2];
  }
  const n = data.length / 4;
  const round = (v) => Math.round(v * 10) / 10;
  // Red against blue is the one number that says whether a picture is warm
  // or cold, and it is what the colour temperature below has to move.
  return JSON.stringify({
    lit: round(sum / n),
    r: round(r / n),
    g: round(g / n),
    b: round(b / n),
    warm: Math.round((r / b) * 1000) / 1000,
  });
})()`);

const state = JSON.parse(sky || '{}');
console.log(`${out}  ${Math.round(png.length / 1024)} kB`);
const tone = JSON.parse(lit || '{}');
console.log(`  helderheid ${tone.lit} van 255  ·  rood/blauw ${tone.warm}`
  + (state.sunDeg === undefined ? '' : `  ·  zon ${state.sunDeg}°, nacht ${state.night?.toFixed?.(2)}`)
  + (state.warmth === undefined ? '' : `  ·  warmte ${state.warmth}, vocht ${state.damp}`));
const lamps = JSON.parse(runway || '{}');
if (lamps.runway) {
  console.log(`  baan ${lamps.runway}: ${lamps.lamps} lampen op ${lamps.burn} kracht, `
    + `${lamps.flashing} flitsers aan, halo ${lamps.halo}`);
} else {
  console.log('  baan: geen aanvlieglichten in beeld');
}
console.log(`  stadsgloed ${lamps.glow}  ·  belichting ${lamps.exposure}`
  + (lamps.film ? `, film ${lamps.film}` : '')
  + (lamps.grain ? `, korrel ${lamps.grain}` : ''));
const laid = JSON.parse(paving || '{}');
if (laid.icao) {
  console.log(`  verharding ${laid.icao}: ${laid.surfaces} vlakken, ${laid.paint} strepen`);
}
const ground = JSON.parse(field || '{}');
if (ground.icao) {
  console.log(`  veldzicht ${ground.visibility} m, lampen tot ${ground.reach} m`);
  console.log(`  veld ${ground.icao} op ${Math.round(ground.ground)} m: `
    + `${ground.edge} rand, ${ground.centre} hart, ${ground.stop} stopbalk, `
    + `${ground.flood} mast, ${ground.terminal} terminal, `
    + `${ground.lamp} lantaarn, ${ground.car} auto, `
    + `${ground.obstacle} obstakel, ${ground.beacon} baken`);
} else {
  console.log(`  veld: niets geladen (${field})`);
}
process.exit(0);
