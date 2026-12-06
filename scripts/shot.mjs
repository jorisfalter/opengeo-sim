#!/usr/bin/env node
// A photograph of the simulator, for the things only an eye can judge.
//
//   npm run build
//   node scripts/shot.mjs "fly.html?start=lflb&time=22:30" /tmp/shots/night.png
//   node scripts/shot.mjs "fly.html?start=lflb&time=now" /tmp/shots/now.png --wait 25
//
// By default it photographs dist/, served here. `--site <origin>` photographs
// a deployed copy instead, which is the only way to see anything that needs a
// key the deployed origin owns:
//
//   node scripts/shot.mjs "fly.html?tiles=google&lat=40.75&lon=-73.98" \
//     /tmp/shots/google.png --site https://opengeo.ai-tigers.com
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

// --lock is read here rather than where it is used, because the only thing
// worse than a bad argument is a bad argument found after the browser has
// been started and the shutter has waited eighteen seconds. A missing
// heading becomes NaN, the direction and up vectors are written as NaN on
// every frame — direct writes to camera.direction do not go through
// setView's own check — the culling volume degenerates, and the script
// saves a PNG and prints a brightness figure as if it were a photograph of
// somewhere. Found by review.
const lockAt = process.argv.indexOf('--lock');
const lockParts = lockAt > 0 ? (process.argv[lockAt + 1] ?? '').split(',') : null;
// Each piece has to be there as well as be a number, because Number('') is
// 0 and not NaN: "52.3,4.76,,180,-3" would otherwise pass the check with
// five finite values, pin the camera at zero metres inside the terrain, and
// save a black frame while printing "camera vast op 52.3, 4.76, 0 m".
const lock = lockParts
  && lockParts.length === 5
  && lockParts.every((piece) => piece.trim() !== '' && Number.isFinite(Number(piece)))
  ? lockParts.map(Number)
  : null;
if (lockParts && !lock) {
  console.error('--lock wil vijf getallen: lat,lon,hoogte,koers,pitch');
  process.exit(1);
}

const PORT = 4479;
const CDP = 9829;

// Which copy of the site to photograph.
//
// Normally the one in dist/, served here, because that is the copy a session
// has just built and wants to look at. But one thing cannot be photographed
// that way at all: Google's 3D tiles. Their key is restricted to the deployed
// origin, by design, so a local build is refused — and that refusal is itself
// a test (scripts/test-google.mjs), which means there is no honest way to
// have both from one place. `--site https://opengeo.ai-tigers.com` points the
// camera at the deployed copy instead, and then nothing local is served.
//
// It is the deployed copy, so what comes back is whatever was last rsynced
// there, not what is in dist/. That is the point, and it is also the trap:
// a photograph taken this way is evidence about the site, not about the
// working tree.
// The equals form is refused rather than ignored. `--site=https://...` left
// siteAt at -1, served dist/ and photographed the local build — which for
// ?tiles=google is guaranteed to be "No key for Google tiles", and the PNG
// and its brightness line look exactly like a photograph of the deployed
// site. A silent wrong answer, in the one flag whose whole purpose is to
// say which copy you are looking at. Found by review, which is also why the
// origin is printed with the result.
const equalsForm = process.argv.find((a) => a.startsWith('--site='));
if (equalsForm) {
  console.error(`--site wil de waarde los: --site ${equalsForm.slice(7)}`);
  process.exit(1);
}
const siteAt = process.argv.indexOf('--site');
const site = siteAt > 0 ? (process.argv[siteAt + 1] ?? '') : null;
if (siteAt > 0 && !/^https?:\/\/[^/]+$/.test(site)) {
  console.error('--site wil een origin zonder pad, bijvoorbeeld https://opengeo.ai-tigers.com');
  process.exit(1);
}
const origin = site ?? `http://127.0.0.1:${PORT}`;

const http = site
  ? null
  : spawn('python3', ['-m', 'http.server', String(PORT), '--directory', 'dist'], {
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
  http?.kill();
  chrome.kill();
};
// A deadline that fires rejects somewhere deep in the script, and without
// this the process would print an unhandled rejection and leave a browser
// and a web server running behind it.
const bail = (error) => {
  console.error(String(error?.message ?? error));
  stop();
  process.exit(1);
};
// Both, because a rejection awaited at the top level of a module is an
// uncaught exception rather than an unhandled rejection, and only one of
// the two handlers would then run.
process.on('unhandledRejection', bail);
process.on('uncaughtException', bail);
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
    // A reply whose deadline has already passed has no one waiting for it.
    const waiting = pending.get(msg.id);
    if (!waiting) return;
    pending.delete(msg.id);
    waiting(msg);
  }
});
// Every request to the browser is given a deadline.
//
// Without one, a browser that has gone away takes the script with it: the
// reply never arrives, the promise never settles, and node sits there with
// no photograph and no reason given. Measured here once, with a run that
// waited eighteen minutes while no Chrome process existed at all — which is
// also what would happen to anyone pointing --lock at a build whose render
// loop has stopped, which is the very failure this flag was added to
// photograph.
// Generous, because one of these calls is the --lock block, which may spend
// twenty seconds waiting for frames, a minute waiting for the aeroplane to
// come to rest and twenty-five more for the tiles. The deadline is here to
// catch a browser that has gone away, not to hurry one that is working.
const DEADLINE_MS = 300000;
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const n = ++id;
    const timer = setTimeout(() => {
      pending.delete(n);
      reject(new Error(`${method} gaf geen antwoord binnen ${DEADLINE_MS / 1000} s`
        + ' — de browser is waarschijnlijk weg of hangt'));
    }, DEADLINE_MS);
    pending.set(n, (value) => {
      clearTimeout(timer);
      resolve(value);
    });
    ws.send(JSON.stringify({ id: n, method, params }));
  });
const evaluate = async (expression, { strict = false } = {}) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  // An expression that throws inside the page comes back with a value of
  // undefined and no complaint, which for a question is a shrug and for an
  // instruction is a lie. --lock is an instruction: if it throws, the camera
  // is not locked, and the script would otherwise carry on and save a
  // photograph whose whole purpose was that it could be compared with
  // another one. Found by review.
  if (strict && r?.exceptionDetails) {
    const what = r.exceptionDetails.exception?.description
      ?? r.exceptionDetails.text ?? 'onbekende fout';
    console.error(`mislukt in de pagina: ${what}`);
    stop();
    process.exit(1);
  }
  return r.result?.result?.value;
};

await send('Runtime.enable');
await send('Page.enable');
await send('Page.navigate', { url: `${origin}/${where}` });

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

// `--lock lat,lon,alt,hdg,pitch` pins the camera to an absolute place.
//
// Without it two photographs of "the same" view are not comparable, and that
// is not a small effect: measured at Schiphol, two frames taken from the
// same URL with nothing switched on differed in 94% of the ground pixels,
// because the aeroplane settles onto the terrain differently every run. Any
// before-and-after measured on top of that noise says nothing at all.
//
// The position is worked out here from latitude, longitude and height rather
// than snapshotted from wherever the aeroplane happened to be, so that two
// runs of two different builds put the eye in the same place to the metre.
// It is written into the camera on every preRender, which is after the
// simulator's own camera work, so the flight model can go on running
// underneath it.
//
// Idea from randomlander, who built the same thing to photograph runway
// numbers. Their version waits on a frame count; this one waits on a clock,
// because software rendering manages about a frame a second and six hundred
// frames is ten minutes.
if (lock) {
  const [lat, lon, alt, hdg, pitch] = lock;
  const answer = await evaluate(`(async () => JSON.stringify(await (async () => {
    const d2r = Math.PI / 180;
    const a = 6378137, f = 1 / 298.257223563, e2 = f * (2 - f);
    const la = ${lat} * d2r, lo = ${lon} * d2r;
    const N = a / Math.sqrt(1 - e2 * Math.sin(la) ** 2);
    const P = {
      x: (N + ${alt}) * Math.cos(la) * Math.cos(lo),
      y: (N + ${alt}) * Math.cos(la) * Math.sin(lo),
      z: (N * (1 - e2) + ${alt}) * Math.sin(la),
    };
    const east = { x: -Math.sin(lo), y: Math.cos(lo), z: 0 };
    const north = { x: -Math.sin(la) * Math.cos(lo), y: -Math.sin(la) * Math.sin(lo), z: Math.cos(la) };
    const up = { x: Math.cos(la) * Math.cos(lo), y: Math.cos(la) * Math.sin(lo), z: Math.sin(la) };
    const mix = (ke, kn, ku) => ({
      x: ke * east.x + kn * north.x + ku * up.x,
      y: ke * east.y + kn * north.y + ku * up.y,
      z: ke * east.z + kn * north.z + ku * up.z,
    });
    const ch = Math.cos(${hdg} * d2r), sh = Math.sin(${hdg} * d2r);
    const cp = Math.cos(${pitch} * d2r), sp = Math.sin(${pitch} * d2r);
    const D = mix(sh * cp, ch * cp, sp);
    const U = mix(-sh * sp, -ch * sp, cp);
    const put = (v, w) => { v.x = w.x; v.y = w.y; v.z = w.z; };
    const scene = window.__fly.viewer.scene;
    const cam = scene.camera;
    let frames = 0;
    scene.preRender.addEventListener(() => {
      frames += 1;
      put(cam.position, P);
      put(cam.direction, D);
      put(cam.up, U);
      put(cam.right, {
        x: D.y * U.z - D.z * U.y, y: D.z * U.x - D.x * U.z, z: D.x * U.y - D.y * U.x,
      });
    });
    // The camera has to have actually moved before tilesLoaded means
    // anything. Asked straight away it answers about the view the aeroplane
    // was giving a moment ago, which is usually settled — so the loop breaks
    // on the first poll, the photograph is taken over half-loaded terrain,
    // and the line printed says the tiles were ready. Found by review.
    // Bounded, like every other wait in this script. If the render loop has
    // stopped — which is exactly what the bug this flag was used to measure
    // does to Cesium — an unbounded wait here never returns, the page
    // promise never settles, and Runtime.evaluate with awaitPromise has no
    // timeout: the harness hangs with no photograph and no reason given,
    // instead of reporting the thing it was pointed at. Found by review.
    const movedBy = Date.now() + 20000;
    while (frames < 3 && Date.now() < movedBy) await new Promise((r) => setTimeout(r, 100));
    if (frames < 3) return { tegels: 'geen beelden', beelden: frames, gestopt: true };

    // And wait for the aeroplane to stop moving, which is not the same thing
    // as locking the camera and is the harder half.
    //
    // The lock writes the camera on every preRender, so the picture is of a
    // fixed place — two frames with nothing switched on differ in 0.06% of
    // the ground pixels, which is as still as this gets. But the simulator
    // sets the camera again from the aeroplane in its own animation frame,
    // and an aeroplane parked in mid air is falling: measured here at about
    // a metre every four hundred milliseconds. Anything in the frame that
    // is computed from the camera *between* renders, or from a frustum whose
    // near and far planes are fitted to the scene each frame, therefore
    // still moves while the picture does not. That was enough to make the
    // same measurement come out at 8% one afternoon and 70% the next, which
    // is to say it was not a measurement.
    //
    // So: hold until the aeroplane's own camera has stopped, to the
    // centimetre, three samples running.
    const still = (a, b) => Math.abs(a.x - b.x) < 0.01
      && Math.abs(a.y - b.y) < 0.01 && Math.abs(a.z - b.z) < 0.01;
    const restBy = Date.now() + 60000;
    let was = { x: 0, y: 0, z: 0 };
    let calm = 0;
    while (calm < 3 && Date.now() < restBy) {
      await new Promise((r) => setTimeout(r, 400));
      const now = cam.positionWC;
      const here = { x: now.x, y: now.y, z: now.z };
      calm = still(here, was) ? calm + 1 : 0;
      was = here;
    }
    const settled = calm >= 3;

    // Then wait for the globe to stop fetching. Twice in a row, and the two
    // have to be two different frames: tilesLoaded is recomputed per render,
    // software rendering manages about a frame a second, and polling every
    // 250 ms would otherwise read the same frame twice and call that
    // agreement.
    const until = Date.now() + 25000;
    let steady = 0;
    let seenAt = -1;
    while (Date.now() < until && steady < 2) {
      if (frames !== seenAt) {
        seenAt = frames;
        steady = scene.globe.tilesLoaded ? steady + 1 : 0;
      }
      await new Promise((r) => setTimeout(r, 250));
    }
    await new Promise((r) => setTimeout(r, 3000));
    return {
      tegels: steady >= 2 ? 'klaar' : 'nog bezig',
      vliegtuig: settled ? 'stil' : 'BEWEEGT NOG',
      beelden: frames,
      x: Math.round(cam.position.x),
    };
  })()))()`, { strict: true });
  if (answer === undefined || String(answer).includes('gestopt')) {
    console.error(`--lock kreeg de camera niet vast: ${answer}`);
    stop();
    process.exit(1);
  }
  console.log(`  camera vast op ${lat}, ${lon}, ${alt} m, koers ${hdg}°  ·  ${answer}`);
}

// `--eval "<expression>"` asks the page a question and prints the answer, for
// the times when the photograph shows nothing and you need to know why.
const askAt = process.argv.indexOf('--eval');
if (askAt > 0) {
  console.log(await evaluate(`(async () => JSON.stringify(await (async () => { ${process.argv[askAt + 1]} })()))()`));
}

const sky = await evaluate('JSON.stringify(window.__fly.sky?.state ?? {})');
// Which weather this is a photograph of: a station's observation, or a model.
const report = await evaluate(`JSON.stringify((() => {
  const r = window.__fly.weather?.report ?? null;
  if (!r) return null;
  return {
    trouble: window.__fly.weather?.metarTrouble ?? null,
    source: r.source, station: r.station ?? null, name: r.name ?? null,
    distanceM: r.distanceM ?? null,
    windDeg: r.windDeg, windKt: r.windKt, qnhHpa: r.qnhHpa,
    tempC: r.tempC, dewC: r.dewC, visM: r.visM,
    clouds: (r.cloudsFt ?? []).map((l) => l.cover + String(Math.round(l.baseFt / 100)).padStart(3, '0')),
  };
})())`);
// How many city boxes are actually standing in this frame. Without it, a
// photograph of a flat horizon over Brooklyn looks exactly like a photograph
// of a bake that never loaded, and the whole point of these boxes is the
// difference between those two pictures. `state()` counts what registered,
// what built, and what gave up.
const city = await evaluate("JSON.stringify(window.__fly.scenery?.state?.() ?? null)");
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
  // Asked for, and actually painting. They differ when the globe's depth is
  // not there, and a measurement of a frame with no grain in it that says
  // "korrel 0.3" is worse than no measurement.
  grainDrawing: window.__fly.detail?.drawing ?? false,
})`);
const shot = await send('Page.captureScreenshot', { format: 'png' });
// Asked again, after the shutter. captureScreenshot renders a fresh frame,
// so the reading taken before it is about a different picture than the one
// on disk — and this flag exists precisely so that a measurement cannot be
// of a frame with no grain in it. Found by review. Both answers are kept:
// if they disagree, the photograph was taken across a change and neither
// is worth quoting.
const drawingAfter = await evaluate('window.__fly.detail?.drawing ?? false');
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
// The origin is part of the result and not a detail: a photograph of the
// deployed site and one of dist/ are the same picture of two different
// things, and only this line tells them apart.
console.log(`${out}  ${Math.round(png.length / 1024)} kB  ·  ${origin}`);
const tone = JSON.parse(lit || '{}');
console.log(`  helderheid ${tone.lit} van 255  ·  rood/blauw ${tone.warm}`
  + (state.sunDeg === undefined ? '' : `  ·  zon ${state.sunDeg}°, nacht ${state.night?.toFixed?.(2)}`)
  + (state.warmth === undefined ? '' : `  ·  warmte ${state.warmth}, vocht ${state.damp}`));
/** What to say about grain that was asked for but may not have been drawn. */
const grainNote = (before, after) => {
  if (before && after) return '';
  if (!before && !after) return ' (TEKENT NIET)';
  return ' (TEKENDE MAAR HALF, opname over een wisseling heen)';
};

const lamps = JSON.parse(runway || '{}');
if (lamps.runway) {
  console.log(`  baan ${lamps.runway}: ${lamps.lamps} lampen op ${lamps.burn} kracht, `
    + `${lamps.flashing} flitsers aan, halo ${lamps.halo}`);
} else {
  console.log('  baan: geen aanvlieglichten in beeld');
}
console.log(`  stadsgloed ${lamps.glow}  ·  belichting ${lamps.exposure}`
  + (lamps.film ? `, film ${lamps.film}` : '')
  + (lamps.grain
    ? `, korrel ${lamps.grain}${grainNote(lamps.grainDrawing, drawingAfter)}`
    : ''));
const laid = JSON.parse(paving || '{}');
if (laid.icao) {
  console.log(`  verharding ${laid.icao}: ${laid.surfaces} vlakken, ${laid.paint} strepen`);
}
const observed = JSON.parse(report || 'null');
if (observed) {
  const where = observed.source === 'metar'
    ? `${observed.station}${observed.distanceM === null ? '' : ` op ${Math.round(observed.distanceM / 1000)} km`}`
    : observed.trouble
      // The request was made and did not come back. On a deployed origin that
      // is a blip; on a local dist/ it is the missing /metar proxy, every time.
      ? `model, want de waarneming kwam er niet door (${observed.trouble})`
      : 'model, want er is geen station in de buurt';
  const wind = observed.windDeg === null ? `VRB${observed.windKt}` : `${observed.windDeg}/${observed.windKt}`;
  console.log(`  weer ${where}: ${observed.clouds.join(' ') || 'geen lagen'}`
    + `, wind ${wind} kt, ${observed.tempC}/${observed.dewC} \u00b0C`
    + `, Q${observed.qnhHpa === null ? '?' : Math.round(observed.qnhHpa)}`
    + `, zicht ${observed.visM === null ? '?' : Math.round(observed.visM)} m`);
} else {
  console.log('  weer: geen rapport (uit, of nog niet binnen)');
}
const standing = JSON.parse(city || 'null');
if (standing) {
  const trouble = standing.failed ? `, ${standing.failed} MISLUKT` : '';
  console.log(`  stadsvakken: ${standing.built} van ${standing.registered} geladen${trouble}`
    + `, ${standing.buildings} gebouwen`
    + (standing.dutch ? ' + PDOK 3D-gebouwen (heel NL)' : ''));
} else {
  console.log('  stadsvakken: scenery niet aangemeld');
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
