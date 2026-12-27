#!/usr/bin/env node
// The radio altimeter's voice, in the page: is each word really sounding, and
// does a real approach in the page's own frame loop get read its heights?
//
//   npm run build && npm run test:callouts:sky
//
// scripts/test-callouts.mjs checks the decision in Node. This is the part it
// cannot reach: that the file is fetched on the tap that switches sound on
// and not before, that every word's slot in it holds sound and ends before
// the next word begins, and that main.js hands the frame loop's heights to
// the voice — flown by the autopilot from short final into Courchevel, which
// is the steepest and roughest ground a radio altimeter will meet here.
//
// The last 130 feet are flown by the page's own loop. In software that is a
// few minutes of wall clock; on a GPU, seconds.
import { startChrome } from './lib/chrome.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { SLOT, WORDS } from '../src/fly/callouts.js';

const PORT = 4483;
const CDP = 9833;
const http = spawn('python3', ['-m', 'http.server', String(PORT), '--directory', 'dist'], { stdio: 'ignore' });
const chrome = startChrome([
    '--headless=new', `--remote-debugging-port=${CDP}`, '--no-sandbox', '--disable-gpu',
    '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--use-gl=angle',
    '--window-size=1280,800',
    // Sound is switched on without a tap.
    '--autoplay-policy=no-user-gesture-required', 'about:blank',
  ],
  { stdio: 'ignore' },
);
const stop = () => { http.kill(); chrome.kill(); };
process.on('exit', stop);

async function waitFor(url, { json = true, tries = 120 } = {}) {
  for (let i = 0; i < tries; i += 1) {
    try {
      const response = await fetch(url);
      if (!response.ok) throw Error(response.statusText);
      return json ? await response.json() : await response.text();
    } catch {
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  throw new Error(`niets op ${url}`);
}

const targets = await waitFor(`http://127.0.0.1:${CDP}/json/list`);
await waitFor(`http://127.0.0.1:${PORT}/fly.html`, { json: false });
const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
const problems = [];
await once(ws, 'open');
ws.addEventListener('message', (event) => {
  const msg = JSON.parse(event.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  if (msg.method === 'Runtime.exceptionThrown') {
    problems.push(msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text);
  }
});
const send = (method, params = {}) => new Promise((resolve) => {
  id += 1;
  pending.set(id, resolve);
  ws.send(JSON.stringify({ id, method, params }));
});
const evaluate = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? 'evaluate faalde');
  return r.result?.result?.value;
};

let failed = 0;
const want = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FOUT'} ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failed += 1;
};

await send('Runtime.enable');
await send('Page.enable');
await send('Page.navigate', {
  url: `http://127.0.0.1:${PORT}/fly.html?start=final&fdm=jsbsim&aircraft=pc24&wind=0&tower=0&coach=0&rain=0`,
});
for (let i = 0; i < 180; i += 1) {
  if (await evaluate('!!window.__fly')) break;
  await new Promise((r) => setTimeout(r, 1000));
}
if (!(await evaluate('!!window.__fly'))) {
  console.error('vlucht niet geladen');
  process.exit(1);
}

// ---- the words ------------------------------------------------------------
const heard = await evaluate(`(async () => {
  const f = window.__fly;
  const settle = (ms) => new Promise((done) => setTimeout(done, ms));
  const mp3 = () => performance.getEntriesByType('resource').filter((e) => e.name.endsWith('callouts.mp3')).length;
  f.pause(true);
  // A software renderer draws about a frame a second and every timer below
  // waits behind that frame, which is longer than a word. Nothing in the
  // sound needs the picture, so the drawing stops while it is listened to.
  const drawing = f.viewer.useDefaultRenderLoop;
  f.viewer.useDefaultRenderLoop = false;
  const out = { before: mp3(), silent: f.sound.say('fifty') };
  await Promise.race([f.sound.toggle(), settle(5000)]);
  for (let i = 0; i < 100 && f.sound.callouts.state === 'loading'; i += 1) await settle(100);
  out.state = f.sound.callouts.state;
  out.context = f.sound.state;
  out.after = mp3();
  out.unknown = f.sound.say('nonsense');
  const probe = f.sound.probe({ voice: 'callouts' });
  out.words = [];
  for (const word of ${JSON.stringify(WORDS.map(([key]) => key))}) {
    const said = f.sound.say(word);
    let peak = 0, lastLoud = 0, reads = 0;
    const began = performance.now();
    // Listen for the whole slot: loud somewhere, and quiet again before the
    // slot is over — or the next word in the file has been let through.
    while (performance.now() - began < ${SLOT * 1000 + 250}) {
      const level = probe.peak();
      const at = (performance.now() - began) / 1000;
      peak = Math.max(peak, level);
      reads += 1;
      if (level > 0.02) lastLoud = at;
      await settle(15);
    }
    out.words.push({ word, said, peak, lastLoud, reads, playing: f.sound.callouts.playing });
  }
  // One word cut short by the next.
  f.sound.say('thousand');
  await settle(200);
  f.sound.say('ten');
  await settle(700);
  out.cut = probe.peak();
  f.viewer.useDefaultRenderLoop = drawing;
  f.pause(false);
  return out;
})()`);
want('nothing is said, and nothing fetched, before sound is on', heard.before === 0 && heard.silent === false, `${heard.before} requests`);
want('the file is fetched once on the tap and decodes', heard.state === 'ready' && heard.after === 1, `${heard.state}, ${heard.after} request(s)`);
const running = heard.context === 'running';
if (!running) console.log(`     (audio context is "${heard.context}": no audio device here, so the levels below cannot be measured)`);
for (const w of heard.words) {
  want(`"${w.word}" sounds, and is over inside its slot`,
    w.said && !w.playing && (!running || (w.peak > 0.1 && w.lastLoud < SLOT - 0.2)),
    `${w.said ? '' : 'refused, '}peak ${w.peak.toFixed(2)}, last sound at ${w.lastLoud.toFixed(2)} s, ${w.reads} reads`);
}
want('a word that does not exist is refused', heard.unknown === false);
if (running) want('a word cut short by the next leaves silence after the next', heard.cut < 0.02, `peak ${heard.cut.toFixed(3)} 0.7 s after "ten"`);

// ---- an approach, in the page's own loop ---------------------------------
const flown = await evaluate(`(async () => {
  const f = window.__fly;
  const FT = 0.3048;
  const settle = (ms) => new Promise((done) => setTimeout(done, ms));
  const sounded = [];
  const say = f.sound.say.bind(f.sound);
  f.sound.say = (word) => { const ok = say(word); sounded.push({ word, ok }); return ok; };
  const wheels = () => ((f.aircraft.agl ?? 0) - f.type.parkedCg) / FT;
  // Down to the last 130 feet with the model stepped directly, the way
  // scripts/fly-check.mjs does it: a software renderer flies at a thirtieth
  // of real time and the approach would take an hour. The part that is under
  // test — the page's own loop handing heights to the voice — is the rest.
  f.pause(true);
  let t = 0;
  while (t < 600 && !(wheels() < 130 && f.aircraft.gear) && !f.aircraft.onGround) {
    const a = f.aircraft;
    const nav = f.sim.routeAutopilot(f.navState);
    if (nav.config) {
      if (nav.config.gear !== a.gear) f.sim.setGear(nav.config.gear);
      if (nav.config.flaps !== a.flaps) f.sim.setFlaps(nav.config.flaps);
    }
    f.terrainService.update({ lat: a.lat, lon: a.lon, agl: a.agl ?? 1000, speed: a.speed ?? 0, heading: a.heading ?? 0 });
    f.sim.step(nav, 1 / 30, f.groundHeight(a.lat, a.lon));
    t += 1 / 30;
    if (Math.round(t * 30) % 300 === 0) await settle(0);
  }
  const from = wheels();
  f.setAutopilot('route');
  f.pause(false);
  let frames = 0;
  const count = () => { frames += 1; requestAnimationFrame(count); };
  requestAnimationFrame(count);
  const began = performance.now();
  let down = null;
  while (performance.now() - began < 900000) {
    await settle(100);
    if (f.aircraft.onGround && down === null) down = performance.now();
    if (down !== null && performance.now() - down > 4000) break;
  }
  const seconds = (performance.now() - began) / 1000;
  return { from, down: down !== null, seconds, fps: frames / seconds, said: f.callouts.said, sounded,
    vs: f.aircraft.vs / FT * 60 };
})()`);
const said = flown.said.map((x) => x.word);
console.log(`     from ${Math.round(flown.from)} ft at the wheels, ${flown.seconds.toFixed(0)} s, ${flown.fps.toFixed(1)} frames a second`);
console.log(`     ${flown.said.map((x) => `${x.word}@${x.ft}`).join(' ')}`);
want('the autopilot put it on the runway', flown.down);
const last = ['fifty', 'forty', 'thirty', 'twenty', 'ten'];
const tail = said.filter((w) => last.includes(w));
const heights = { fifty: 50, forty: 40, thirty: 30, twenty: 20, ten: 10 };
// A slow renderer skips a height it crossed between two frames, as it should
// (measured in software at 0.6 frames a second: "forty" at 38 ft and "twenty"
// at 15 ft, and nothing else); with frames to spare all five are said.
want('fifty to ten are said on the way down, in order, none twice',
  tail.length >= (flown.fps > 10 ? 5 : 1) && new Set(tail).size === tail.length
    && tail.every((w, i) => i === 0 || last.indexOf(w) > last.indexOf(tail[i - 1])), tail.join(' '));
const late = Math.max(0, ...flown.said.filter((x) => heights[x.word]).map((x) => heights[x.word] - x.ft));
want('each within three feet of its height', flown.fps <= 10 || late <= 3, `${late} ft at most`);
want('every word the approach asked for reached the speaker',
  flown.sounded.length === flown.said.length && flown.sounded.every((x) => x.ok), `${flown.sounded.filter((x) => x.ok).length} of ${flown.said.length}`);
want('no errors in the page', problems.length === 0, problems[0]?.split('\n')[0] ?? '');

console.log(failed ? `\n${failed} mislukt` : '\nalles goed');
ws.close();
stop();
process.exit(failed ? 1 : 0);
