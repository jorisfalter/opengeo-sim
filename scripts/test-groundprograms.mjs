#!/usr/bin/env node
// The ground keeps its shader programs when the light changes.
//
//   npm run test:groundprograms                 # a second, no network, no browser
//   npm run build
//   npm run test:groundprograms -- --page       # minutes: the page, noon and then night
//   npm run test:groundprograms -- --page --dist /tmp/old-dist --list
//   npm run test:groundprograms -- --page --size 400x250   # a small window: software draws it fast,
//                                                          # so the first seconds get the frames a device gives them
//
// Cesium compiles a program for the ground per number of pictures on a tile
// and per question those pictures ask, and "is the brightness (saturation,
// gamma) anything but exactly 1" is three of the questions. The weather
// writes all three (sky.js), so a value that passes through exactly 1 throws
// every ground program away and has it made again on the main thread: once
// at every start, when the first observation is read, and again under the
// first cloud and at dusk.
//
// Without `--page` this checks the arithmetic against the Cesium that is
// installed: what `applied` hands back is never one of Cesium's defaults by
// the comparison Cesium itself makes, is not a colour anyone can tell from
// the one asked for, and reaches a layer that is added later.
//
// With `--page` it opens the built page at Chambéry at noon, lets the ground
// arrive, turns the clock to the middle of the night, and reads every
// program the browser linked: each ground program with a picture on it must
// carry all three, so that none of them differs from another only by the
// light. It prints how many ground programs were linked and what linking
// them cost; `--list` prints each one. On a build from before this, the
// programs of the first seconds carry none of the three and the test fails.
import assert from 'node:assert/strict';
import {
  Ellipsoid, Globe, ImageryLayer, ImageryLayerCollection, Math as CesiumMath, SingleTileImageryProvider, _shadersGlobeFS,
} from 'cesium';
import { readFile } from 'node:fs/promises';
import { applied, laySea, shifted, steadyGround, steadyHaze } from '../src/fly/sky.js';

let failures = 0;
const check = (name, fn) => {
  try {
    fn();
    console.log(`ok    ${name}`);
  } catch (error) {
    failures += 1;
    console.log(`FAIL  ${name}\n      ${error.message}`);
  }
};

// What GlobeSurfaceTileProvider asks of a layer before it picks a program.
const asks = (layer) => ({
  brightness: layer.brightness !== ImageryLayer.DEFAULT_BRIGHTNESS,
  saturation: layer.saturation !== ImageryLayer.DEFAULT_SATURATION,
  gamma: 1.0 / layer.gamma !== 1.0 / ImageryLayer.DEFAULT_GAMMA,
});
const all = { brightness: true, saturation: true, gamma: true };
const picture = () => new ImageryLayer(new SingleTileImageryProvider({
  url: 'data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA=', tileWidth: 1, tileHeight: 1,
}));

check('Cesium still calls 1 the value that needs no arithmetic', () => {
  assert.equal(ImageryLayer.DEFAULT_BRIGHTNESS, 1);
  assert.equal(ImageryLayer.DEFAULT_SATURATION, 1);
  assert.equal(ImageryLayer.DEFAULT_GAMMA, 1);
});

check('no light the sky can ask for is "exactly 1"', () => {
  // The gloom of sky.js: a deck overhead (0..1) and the night (0..1), and
  // the tint of airtint.js, a few hundredths either side of 1.
  const values = [1];
  for (let under = 0; under <= 1; under += 0.05) {
    for (let night = 0; night <= 1; night += 0.05) values.push((1 - under * 0.28) * (1 - 0.94 * night));
  }
  for (let v = 0.9; v <= 1.1; v += 0.001) values.push(v);
  values.push(1.15, 1.04, 1.06, 0.0600000001);
  const layer = picture();
  for (const value of values) {
    const got = applied(value);
    layer.brightness = got;
    layer.saturation = got;
    layer.gamma = got;
    assert.deepEqual(asks(layer), all, `${value} is written as ${got}`);
    // And still not 1 as the 32-bit number the shader is handed.
    assert.notEqual(Math.fround(got), 1, `${value} as a float`);
    assert.notEqual(Math.fround(1 / got), 1, `1/${value} as a float`);
    // A screen has 256 steps, or 1,024 at best: this is a thousandth of one.
    assert.ok(Math.abs(got - value) < 2e-6, `${value} became ${got}`);
    if (value !== 1) assert.equal(got, value, 'only exactly 1 is touched');
  }
});

check('every layer asks the same from the start, and so does one added later', () => {
  const layers = new ImageryLayerCollection();
  const first = picture();
  const national = picture();
  national.brightness = 1.04;
  national.saturation = 1.06;
  layers.add(first);
  layers.add(national);
  assert.deepEqual(asks(first), { brightness: false, saturation: false, gamma: false }, 'what Cesium does by itself');
  steadyGround(layers);
  assert.deepEqual(asks(first), all);
  assert.deepEqual(asks(national), all);
  assert.equal(national.brightness, 1.04, 'a value that was chosen is kept');
  assert.equal(national.saturation, 1.06);
  const late = picture();
  layers.add(late);
  assert.deepEqual(asks(late), all, 'a photograph that arrives during the flight');
  // Asked twice, it listens once.
  steadyGround(layers);
  assert.equal(layers.layerAdded.numberOfListeners, 1);
});

// ---- the haze, its colour and the sea --------------------------------------
//
// Three more answers every ground program is made from, which used to change
// in the first seconds of a flight: Cesium's haze on the ground went off when
// `air` took the sky over, the haze got a colour when the first weather was
// read, and the sea was laid on the globe with the sky, after the first tiles
// had been drawn. Each was every ground program made again.

// The highest anyone flies here, and a long way past it.
const HIGHEST_M = 100_000;

check("Cesium's haze on the ground draws nothing below 3,600 km, so nothing is lost with it", () => {
  const globe = new Globe(Ellipsoid.WGS84);
  assert.equal(globe.showGroundAtmosphere, true, 'what Cesium does by itself');
  const farthest = Ellipsoid.WGS84.maximumRadius + HIGHEST_M;
  // Without fog on a tile the haze is mixed in by `fade`, which is zero
  // until the camera is this far from the middle of the earth...
  assert.ok(globe.lightingFadeOutDistance > farthest + 3_000_000, `fade begins at ${globe.lightingFadeOutDistance} m`);
  assert.ok(globe.lightingFadeInDistance > globe.lightingFadeOutDistance);
  // ...and it is worked out per pixel only from this far.
  assert.ok(globe.nightFadeOutDistance > farthest + 3_000_000);
  // The shader as it is installed: with fog on a tile the haze is the other
  // branch, and without it the last word is the mix by `fade`.
  const fs = _shadersGlobeFS;
  assert.match(fs, /float fade = clamp\(\(cameraDist - fadeOutDist\) \/ \(fadeInDist - fadeOutDist\), 0\.0, 1\.0\);/);
  const haze = fs.slice(fs.indexOf('#if defined(GROUND_ATMOSPHERE) || defined(FOG)', fs.indexOf('void main()')));
  const fog = haze.indexOf('#ifdef FOG');
  const other = haze.indexOf('#else', haze.indexOf('czm_fog(', fog));
  const end = haze.indexOf('finalColor.rgb = mix(finalColor.rgb, finalAtmosphereColor.rgb, fade);', other);
  assert.ok(fog > 0 && other > fog && end > other, 'GlobeFS.glsl is no longer laid out as it was read');
  // Nothing else in the fragment shader is switched by it but that block and
  // the working out of `fade` itself.
  const uses = fs.split('\n').filter((line) => /^\s*#.*\bGROUND_ATMOSPHERE\b/.test(line)).map((line) => line.trim());
  assert.deepEqual(uses.sort(), [
    '#if defined(ENABLE_DAYNIGHT_SHADING) || defined(GROUND_ATMOSPHERE)',
    '#if defined(ENABLE_DAYNIGHT_SHADING) || defined(GROUND_ATMOSPHERE)',
    '#if defined(FOG) || defined(GROUND_ATMOSPHERE) || defined(UNDERGROUND_COLOR) || defined(TRANSLUCENT)',
    '#if defined(GROUND_ATMOSPHERE) || defined(FOG)',
    '#if defined(GROUND_ATMOSPHERE) || defined(FOG)',
    '#if defined(GROUND_ATMOSPHERE) || defined(FOG) && defined(DYNAMIC_ATMOSPHERE_LIGHTING) && (defined(ENABLE_VERTEX_LIGHTING) || defined(ENABLE_DAYNIGHT_SHADING))',
    '#ifdef GROUND_ATMOSPHERE',
  ].sort());
});

// What GlobeSurfaceTileProvider asks before it gives the haze a colour.
const coloured = (globe) => !(
  CesiumMath.equalsEpsilon(globe.atmosphereHueShift, 0.0, CesiumMath.EPSILON7)
  && CesiumMath.equalsEpsilon(globe.atmosphereSaturationShift, 0.0, CesiumMath.EPSILON7)
  && CesiumMath.equalsEpsilon(globe.atmosphereBrightnessShift, 0.0, CesiumMath.EPSILON7)
);

check('the haze is off and has a colour from the start, whatever the weather writes', () => {
  const globe = new Globe(Ellipsoid.WGS84);
  assert.equal(coloured(globe), false, 'what Cesium does by itself');
  steadyHaze(globe);
  assert.equal(globe.showGroundAtmosphere, false);
  assert.equal(coloured(globe), true);
  for (let v = -1; v <= 1; v += 0.001) {
    const got = shifted(v);
    globe.atmosphereBrightnessShift = got;
    assert.equal(coloured(globe), true, `${v} is written as ${got}`);
    assert.notEqual(Math.fround(got), 0);
    // A screen has 256 steps: this is a few thousandths of one at most.
    assert.ok(Math.abs(got - v) <= 2e-6, `${v} became ${got}`);
  }
  for (const v of [0, -0, 1e-9, -1e-9, 5e-7]) {
    globe.atmosphereBrightnessShift = shifted(v);
    assert.equal(coloured(globe), true, `${v}`);
  }
  assert.equal(shifted(0.31), 0.31, 'a shift that is one is kept');
  assert.equal(shifted(-0.9), -0.9);
  // A globe somebody has already given a shift keeps it.
  globe.atmosphereBrightnessShift = -0.4;
  steadyHaze(globe);
  assert.equal(globe.atmosphereBrightnessShift, -0.4);
});

check('the sea is on the globe before the sky is made, and it is the one the sky uses', () => {
  // Cesium's Material asks whether a uniform is a picture; Node has none.
  for (const name of ['HTMLCanvasElement', 'HTMLImageElement', 'HTMLVideoElement', 'ImageBitmap', 'OffscreenCanvas']) {
    globalThis[name] ??= class {};
  }
  const viewer = { scene: { globe: { material: undefined }, frameState: { frameNumber: 0 } }, camera: {} };
  const { sea, original } = laySea(viewer);
  assert.equal(original, undefined);
  assert.ok(sea.material, 'a material');
  assert.equal(viewer.scene.globe.material, sea.material);
  assert.equal(laySea(viewer).sea, sea, 'asked twice, made once');
  // Taken off (the sky switched off) and asked again: back on, the same one.
  viewer.scene.globe.material = undefined;
  assert.equal(laySea(viewer).sea, sea);
  assert.equal(viewer.scene.globe.material, sea.material);
  // A globe with a material of its own keeps it.
  const own = { scene: { globe: { material: { mine: true } }, frameState: { frameNumber: 0 } }, camera: {} };
  assert.deepEqual(laySea(own).original, { mine: true });
  assert.deepEqual(own.scene.globe.material, { mine: true });
});

const source = async (name) => readFile(new URL(`../src/fly/${name}`, import.meta.url), 'utf8');
const [skySource, sceneSource, mainSource] = await Promise.all(['sky.js', 'scene.js', 'main.js'].map(source));

check('nobody turns the haze on the ground back on, or writes its shifts bare', () => {
  for (const [name, text] of [['sky.js', skySource], ['scene.js', sceneSource], ['main.js', mainSource]]) {
    const writes = text.split('\n').filter((line) => /showGroundAtmosphere\s*=/.test(line) && !/^\s*(\/\/|\*)/.test(line));
    for (const line of writes) assert.match(line, /=\s*false;/, `${name}: ${line.trim()}`);
  }
  // The one place the brightness shift is worked out from the weather.
  const written = skySource.match(/scene\.globe\.atmosphereBrightnessShift = [^\n]*/g) ?? [];
  assert.ok(written.length >= 2, 'sky.js no longer writes the shift where this test looks');
  for (const line of written) assert.match(line, /= (shifted\(|clear\.globeBrightness;)/, line);
});

check('the page lays the sea and steadies the haze before its first frame', () => {
  // scene.js makes the viewer and returns without waiting for anything
  // after it, so what main.js does right after it comes before any frame.
  const made = sceneSource.indexOf('new Viewer(');
  assert.ok(made > 0);
  assert.equal(/\bawait\b/.test(sceneSource.slice(made).replace(/\/\/[^\n]*/g, '')), false, 'scene.js waits after making the viewer');
  assert.match(sceneSource.slice(made), /steadyHaze\(scene\.globe\);/);
  const got = mainSource.indexOf('await createScene(');
  const laid = mainSource.indexOf('laySea(viewer);', got);
  assert.ok(got > 0 && laid > got);
  const between = mainSource.slice(mainSource.indexOf(';', mainSource.indexOf('});', got)), laid).replace(/\/\/[^\n]*/g, '');
  assert.equal(/\bawait\b/.test(between), false, 'main.js waits for something between the scene and the sea');
});

if (process.argv.includes('--page')) await page();

if (failures) {
  console.log(`\n${failures} failed`);
  process.exit(1);
}
console.log('\nall passed');
process.exit(0);

async function page() {
  const { startChrome } = await import('./lib/chrome.mjs');
  const { spawn } = await import('node:child_process');
  const { once } = await import('node:events');
  const option = (name, fallback) => {
    const i = process.argv.indexOf(`--${name}`);
    return i > 0 ? process.argv[i + 1] : fallback;
  };
  const dist = option('dist', 'dist');
  const settle = Number(option('wait', 45));
  const PORT = 4553;
  const CDP = 9859;
  const origin = `http://127.0.0.1:${PORT}`;
  const http = spawn('python3', ['-m', 'http.server', String(PORT), '--directory', dist], { stdio: 'ignore' });
  const chrome = startChrome([
    '--headless=new', `--remote-debugging-port=${CDP}`, '--no-sandbox', '--disable-gpu',
    '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--use-gl=angle',
    `--window-size=${option('size', '1024x640').replace('x', ',')}`, 'about:blank',
  ], { stdio: 'ignore' });
  const stop = () => { http.kill(); chrome.kill(); };
  process.on('exit', stop);
  const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));
  try {
    let targets = null;
    for (let i = 0; i < 120 && !targets; i += 1) {
      try { targets = await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json(); } catch { await sleep(0.5); }
    }
    if (!targets) throw new Error('no browser');
    const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
    await once(ws, 'open');
    let id = 0;
    const pending = new Map();
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
    });
    const send = (method, params = {}) => new Promise((resolve) => {
      id += 1;
      pending.set(id, resolve);
      ws.send(JSON.stringify({ id, method, params }));
    });
    const evaluate = async (expression) =>
      (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.result?.value;
    await send('Runtime.enable');
    await send('Page.enable');
    // Every program the page links: its fragment shader's switches, when,
    // and how long the link held the main thread (as measure-start.mjs).
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `(() => {
        window.__programs = [];
        for (const C of [window.WebGL2RenderingContext, window.WebGLRenderingContext]) {
          if (!C) continue;
          const P = C.prototype;
          const src = new WeakMap(); const of = new WeakMap(); const born = new WeakMap();
          const { shaderSource, attachShader, linkProgram, getProgramParameter } = P;
          P.shaderSource = function (sh, text) { src.set(sh, text); return shaderSource.call(this, sh, text); };
          P.attachShader = function (pr, sh) { (of.get(pr) ?? of.set(pr, []).get(pr)).push(src.get(sh) ?? ''); return attachShader.call(this, pr, sh); };
          P.linkProgram = function (pr) { born.set(pr, performance.now()); return linkProgram.call(this, pr); };
          P.getProgramParameter = function (pr, what) {
            const out = getProgramParameter.call(this, pr, what);
            if (what === this.LINK_STATUS && born.has(pr)) {
              const fs = (of.get(pr) ?? [])[1] ?? '';
              const units = /#define TEXTURE_UNITS (\\d+)/.exec(fs);
              if (units) {
                window.__programs.push({ at: Math.round(born.get(pr)), ms: +(performance.now() - born.get(pr)).toFixed(1),
                  units: Number(units[1]),
                  defines: fs.split('\\n').filter((l) => l.startsWith('#define ') && !/czm_|OES|GL_|TEXTURE_UNITS|LOG_DEPTH/.test(l)).map((l) => l.slice(8).trim()) });
              }
              born.delete(pr);
            }
            return out;
          };
        }
      })();`,
    });
    // A fixed noon and a fixed sky, so two runs see the same light.
    await send('Page.navigate', { url: `${origin}/fly.html?start=lflb&time=12:00&cloud=FEW200&coach=0&traffic=0` });
    let ready = false;
    for (let i = 0; i < 1200 && !ready; i += 1) {
      ready = await evaluate('!!window.__fly');
      if (!ready) await sleep(0.5);
    }
    if (!ready) throw new Error(`the page did not start: ${await evaluate("document.querySelector('#loading')?.textContent")}`);
    // The ground of the field itself has to be drawn, not just the globe's
    // two root tiles: a slow machine can take a minute over that.
    const near = `(() => { const t = window.__fly.viewer.scene.globe._surface._tilesToRender ?? []; return t.reduce((m, x) => Math.max(m, x.level), 0); })()`;
    for (let i = 0; i < 600 && !((await evaluate(near)) >= 12); i += 1) await sleep(0.5);
    await sleep(settle);
    const noonLevel = await evaluate(near);
    const flipAt = await evaluate(`(() => {
      const clock = window.__fly.viewer.clock;
      clock.currentTime = Cesium.JulianDate.addHours(clock.currentTime, 12, new Cesium.JulianDate());
      return Math.round(performance.now());
    })()`);
    await sleep(settle);
    const state = JSON.parse(await evaluate(`JSON.stringify({
      gloom: window.__fly.sky.gloom, night: window.__fly.sky.state?.night ?? null,
      layers: (() => { const c = window.__fly.viewer.imageryLayers; const out = [];
        for (let i = 0; i < c.length; i += 1) { const l = c.get(i); out.push([l.brightness, l.saturation, l.gamma]); } return out; })(),
    })`));
    const programs = JSON.parse(await evaluate('JSON.stringify(window.__programs)'));
    const pictured = programs.filter((p) => p.units > 0);
    const wants = ['APPLY_BRIGHTNESS', 'APPLY_SATURATION', 'APPLY_GAMMA'];
    const light = (p) => wants.filter((w) => p.defines.includes(w)).join('+') || 'none';
    const ms = (list) => Math.round(list.reduce((s, p) => s + p.ms, 0));
    // Two programs that differ in nothing but the light are one program made twice.
    const rest = (p) => `${p.units} ${p.defines.filter((d) => !wants.includes(d)).join(' ')}`;
    const kinds = new Map();
    for (const p of pictured) kinds.set(rest(p), (kinds.get(rest(p)) ?? new Set()).add(light(p)));
    const again = [...kinds.values()].reduce((n, lights) => n + lights.size - 1, 0);
    console.log(`\n  ${dist}: ground programs with a picture on them: ${pictured.length}, ${ms(pictured)} ms of linking`);
    console.log(`  before the clock was turned: ${pictured.filter((p) => p.at < flipAt).length}; after: ${pictured.filter((p) => p.at >= flipAt).length}`);
    console.log(`  made a second or third time for the light alone: ${again}`);
    console.log(`  by light: ${JSON.stringify(pictured.reduce((o, p) => ({ ...o, [light(p)]: (o[light(p)] ?? 0) + 1 }), {}))}`);
    console.log(`  finest ground at noon: level ${noonLevel}; at the end gloom ${state.gloom?.toFixed?.(3)}, night ${state.night}`);
    // The haze, its colour and the sea: all ground programs, the bare ones too.
    const has = (p, define) => p.defines.includes(define);
    const hazy = programs.filter((p) => has(p, 'GROUND_ATMOSPHERE'));
    const dry = programs.filter((p) => !has(p, 'APPLY_MATERIAL'));
    const halfColoured = programs.filter((p) => has(p, 'FOG') !== has(p, 'COLOR_CORRECT'));
    const passing = new Set([...hazy, ...dry, ...halfColoured]);
    console.log(`  all ground programs: ${programs.length}, ${ms(programs)} ms of linking`);
    console.log(`  of those for a state of the first seconds only: ${passing.size}, ${ms([...passing])} ms`
      + ` (Cesium's haze ${hazy.length}, no sea yet ${dry.length}, fog without its colour ${halfColoured.length})`);
    if (process.argv.includes('--list')) {
      for (const p of programs) console.log(`   ${String(p.at).padStart(7)} ms ${String(p.ms).padStart(6)}  ${p.units} pictures  ${p.defines.join(' ')}`);
    }
    check('the page drew the ground of the field', () => {
      assert.ok(noonLevel >= 12, `finest tile drawn was level ${noonLevel}`);
      assert.ok(pictured.length > 0, 'no ground program was seen');
    });
    check('it became night', () => {
      assert.ok(state.gloom < 0.5, `gloom ${state.gloom}`);
    });
    check('no photograph is at exactly 1, by day or by night', () => {
      const plain = state.layers.filter(([b, s, g]) => b === 1 || s === 1 || g === 1);
      assert.equal(plain.length, 0, `${plain.length} of ${state.layers.length} layers`);
    });
    check('every ground program carries brightness, saturation and gamma', () => {
      const without = pictured.filter((p) => light(p) !== wants.join('+'));
      assert.equal(without.length, 0,
        `${without.length} of ${pictured.length} do not, e.g. at ${without[0]?.at} ms with ${without[0] && light(without[0])}`);
    });
    check('no ground program was made again for the light alone', () => {
      assert.equal(again, 0);
    });
    check("no ground program was made with Cesium's own haze on it", () => {
      assert.equal(hazy.length, 0, `${hazy.length} of ${programs.length}, the first at ${hazy[0]?.at} ms`);
    });
    check('no ground program was made before the sea was laid', () => {
      assert.equal(dry.length, 0, `${dry.length} of ${programs.length}, the last at ${dry.at(-1)?.at} ms`);
    });
    check('fog on the ground has its colour from the first program on', () => {
      assert.equal(halfColoured.length, 0, `${halfColoured.length} of ${programs.length}, the last at ${halfColoured.at(-1)?.at} ms`);
    });
  } catch (error) {
    failures += 1;
    console.log(`FAIL  the page\n      ${error.message}`);
  } finally {
    stop();
  }
}
