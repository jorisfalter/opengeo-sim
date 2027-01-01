#!/usr/bin/env node
// Checks the sky in a real browser: three etages drawn three ways, water on
// the windscreen, and the cockpit sounds (scripts/lib/sound-check.mjs).
//
//   node scripts/sky-check.mjs
//
// What this is for. The weather arrives as cover and a base, and src/fly/sky.js
// turns the base into an etage — low, middle, high — and draws each one
// differently: cumulus billboards low down, flat wide ones in the middle, and
// for cirrus a streaked sheet and no billboards at all. All of that is
// geometry and a canvas texture, so it cannot be checked in Node: it needs a
// WebGL context, a Cesium scene, and the module's own idea of what is up
// there. So the page is loaded for real and `sky.update` is handed crafted
// observations, which is the one place a test may invent weather.
import { startChrome } from './lib/chrome.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import {
  sheetLight, nightLight, shadingOf, aboveOf, opacityOf, UNDERSIDE_DARKEN,
} from '../src/fly/sky.js';
import { pureSoundChecks, browserSoundChecks } from './lib/sound-check.mjs';

// How bright a cloud sheet is needs no browser: it is arithmetic, and the
// one thing a photograph cannot tell you is whether the rule is right or
// the numbers happened to land well. So it is checked here first, before
// Chrome is started, and the run stops if it is wrong.
{
  const pure = [];
  const want = (what, ok, saw) => {
    console.log(`  ${ok ? 'ok ' : 'XX '} ${what} — ${saw}`);
    if (!ok) pure.push(what);
  };

  // What a frame of these actually comes out at, measured at Paris on
  // 2026-12-05 with the camera pinned: the orthophoto averages this much
  // over the lower left of the frame with nothing shading it, and the
  // ceiling this much with the sheet at its undimmed white. Both of 255.
  // They are here so the bound below compares brightnesses and not two
  // multipliers of quite different things — which is what it did first, and
  // it made the admissible window for UNDERSIDE_DARKEN a sixth of its real
  // size while claiming to be about silhouettes. Found by review.
  const GROUND_SEEN = 127.1;
  const CEILING_SEEN = 201.0;
  const GROUND_UNDER_OVC = 1 - 0.28 * 0.8;

  // A low overcast: base 400 m, 600 m thick, so the sheet is drawn 210 m up.
  const OVC = { above: 0, own: 0.8, base: 400, sheet: 400 + 600 * 0.35 };
  const under = shadingOf(OVC.above, OVC.own, 0, OVC.base, OVC.sheet);
  const over = shadingOf(OVC.above, OVC.own, 2000, OVC.base, OVC.sheet);
  want('boven het dek is hij zo wit als hij gemaakt is',
    sheetLight(0, over) === 1, sheetLight(0, over).toFixed(3));
  want('eronder is hij grijzer', sheetLight(0, under) < 0.85,
    sheetLight(0, under).toFixed(3));

  // De grens die ertoe doet: overdag is een wolkenbasis lichter dan de
  // grond eronder, want die grond wordt dóór die basis verlicht en kaatst
  // er maar een deel van terug. In pixels, niet in factoren.
  const plafond = CEILING_SEEN * sheetLight(0, under);
  const grond = GROUND_SEEN * GROUND_UNDER_OVC;
  want('en overdag nog altijd lichter dan de grond die hij beschaduwt',
    plafond > grond, `${plafond.toFixed(0)} tegen ${grond.toFixed(0)} van 255`);

  want('een cirrussluier telt nauwelijks',
    sheetLight(0, shadingOf(0, 0.8 * 0.18, 0, 9000, 9800)) > 0.95,
    sheetLight(0, shadingOf(0, 0.8 * 0.18, 0, 9000, 9800)).toFixed(3));
  want('dikker dek is donkerder',
    sheetLight(0, shadingOf(0, 0.8, 0, 400, 610))
      < sheetLight(0, shadingOf(0, 0.28, 0, 400, 610)),
    `${sheetLight(0, shadingOf(0, 0.8, 0, 400, 610)).toFixed(2)} < `
      + `${sheetLight(0, shadingOf(0, 0.28, 0, 400, 610)).toFixed(2)}`);

  // Wolk boven een plaat dimt hem, wolk eronder niet. Dat gaat over wie er
  // in `above` terechtkomt, dus dat is wat hier getoetst wordt — en niet
  // sheetLight tegen zichzelf, wat de vorige versie van deze regel deed en
  // wat per definitie waar is. Gevonden bij de review.
  const laag = { band: 'low', cover: 'OVC', height: 400 };
  const hoog = { band: 'high', cover: 'OVC', height: 9000 };
  const stapel = [laag, hoog];
  want('de cirrus erboven dimt het lage dek',
    aboveOf(stapel, laag) > 0 && Math.abs(aboveOf(stapel, laag) - opacityOf(hoog)) < 1e-9,
    aboveOf(stapel, laag).toFixed(3));
  want('maar het lage dek dimt de cirrus niet',
    aboveOf(stapel, hoog) === 0, aboveOf(stapel, hoog).toFixed(3));
  want('een plaat telt zichzelf niet mee in wat erboven hangt',
    aboveOf([laag], laag) === 0 && aboveOf([hoog], hoog) === 0, '0');
  want('en de cirrus komt daardoor hoger uit dan het dek eronder',
    sheetLight(0, shadingOf(aboveOf(stapel, hoog), opacityOf(hoog), 0, 9000, 9800))
      > sheetLight(0, shadingOf(aboveOf(stapel, laag), opacityOf(laag), 0, 400, 610)),
    `${sheetLight(0, shadingOf(0, opacityOf(hoog), 0, 9000, 9800)).toFixed(3)} > `
      + `${sheetLight(0, shadingOf(aboveOf(stapel, laag), opacityOf(laag), 0, 400, 610)).toFixed(3)}`);

  // Door de laag heen is het een helling en geen trede: cirrus heeft geen
  // white-out om een sprong achter te verbergen. De helling loopt naar de
  // plaat zoals hij getekend wordt, niet naar de nominale top van de laag.
  const ramp = [0, 0.25, 0.5, 0.75, 1].map((f) =>
    sheetLight(0, shadingOf(0, 0.8, OVC.base + f * (OVC.sheet - OVC.base), OVC.base, OVC.sheet)));
  const steps = ramp.slice(1).map((v, i) => v - ramp[i]);
  want('door de laag heen loopt het op in plaats van te springen',
    steps.every((d) => d > 0 && d < 0.09) && ramp[0] < ramp[4],
    ramp.map((v) => v.toFixed(3)).join(' -> '));

  want("'s nachts is het dek het donkerste wat er is",
    sheetLight(1, under) < 0.12 && sheetLight(1, under) < nightLight(1) + 1e-9,
    sheetLight(1, under).toFixed(3));
  want('een hoogte die geen getal is betekent dek boven je, geen NaN',
    Number.isFinite(sheetLight(0, shadingOf(0, 0.8, NaN, 400, 610)))
      && sheetLight(0, shadingOf(0, 0.8, NaN, 400, 610)) === sheetLight(0, under),
    sheetLight(0, shadingOf(0, 0.8, NaN, 400, 610)).toFixed(3));
  want('nooit buiten 0 en 1', [-3, 0, 0.5, 1, 7].every(
    (n) => [-3, 0, 0.5, 1, 7].every((u) => sheetLight(n, u) >= 0 && sheetLight(n, u) <= 1)),
    `ook bij onzin erin, verduistering ${UNDERSIDE_DARKEN}`);

  // And the cockpit sounds' arithmetic: the seam, the levels, the kit.
  pureSoundChecks(want);

  if (pure.length) {
    console.log(`\n${pure.length} fout in de wolkhelderheid: ${pure.join(', ')}`);
    process.exit(1);
  }
  console.log('');
}

const PORT = 4471;
const CDP = 9823;

const http = spawn('python3', ['-m', 'http.server', String(PORT), '--directory', 'dist'], {
  stdio: 'ignore',
});
const chrome = startChrome([
    '--headless=new', `--remote-debugging-port=${CDP}`, '--no-sandbox', '--disable-gpu',
    '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--use-gl=angle',
    '--window-size=1280,800',
    // The sound check switches sound on without a tap; see sound-check.mjs.
    '--autoplay-policy=no-user-gesture-required', 'about:blank',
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
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  }
  if (msg.method === 'Runtime.exceptionThrown') {
    problems.push(msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text);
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
  if (r.result?.exceptionDetails) {
    throw new Error(r.result.exceptionDetails.exception?.description ?? 'evaluate faalde');
  }
  return r.result?.result?.value;
};

await send('Runtime.enable');
await send('Page.enable');
// Start dry even if live rain would have left drops on the glass before setRain(0).
// The browser remembers 250 downloads and then stops counting. A field full of
// map tiles is past that before the sound check begins, which then read "0
// mp3" with all eight loaded, and would have passed "none before" blind.
await send('Page.addScriptToEvaluateOnNewDocument', { source: 'performance.setResourceTimingBufferSize(20000)' });

// The start menu, first, because it is the first thing a visitor sees: on a
// laptop and on a phone, is it in the middle, and are its three ways in — a
// region, the dice, a name — inside the part of the sheet you can see
// without scrolling? Measured before the fix: the sheet's left edge at 24 px
// of 1280, and on a 390 × 844 phone the search box starting at 849 px down
// a 726 px sheet. Overpass is blocked while this runs: the menu rolls the
// dice as it opens, and a test has no business asking a public server for
// a surprise field it is about to navigate away from.
await send('Network.enable');
await send('Network.setBlockedURLs', { urls: ['*overpass*'] });
// And on a phone held sideways, which is how the simulator asks to be held
// and so how the menu is met on the way back from a flight. In one column
// the screen showed the sheet down to 363 px there, with the dice ending at
// 393 and the search box at 472.
const menuLayout = [];
for (const [name, width, height, mobile] of [
  ['laptop', 1280, 800, false], ['phone', 390, 844, true], ['phone op zijn kant', 844, 390, true],
]) {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
  await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/fly.html` });
  let seen = null;
  for (let i = 0; i < 40 && !seen; i += 1) {
    await new Promise((r) => setTimeout(r, 500));
    seen = await evaluate(`(() => {
      const sheet = document.querySelector('.fly-start .fly-picker__sheet');
      if (!sheet || !document.querySelector('.fly-start [data-el="find"] input')) return null;
      const box = sheet.getBoundingClientRect();
      const visible = Math.min(box.bottom, innerHeight);
      const bottom = (sel) => document.querySelector('.fly-start ' + sel).getBoundingClientRect().bottom;
      return {
        left: Math.round(box.left), right: Math.round(innerWidth - box.right),
        visible: Math.round(visible),
        regions: Math.round(bottom('[data-el="regions"]')),
        dice: Math.round(bottom('.fly-start__dice')),
        find: Math.round(bottom('[data-el="find"] input')),
      };
    })()`);
  }
  // While the menu is up and nothing has been chosen, the flight model should
  // already be on its way: it is the one large file every flight needs, and
  // asked for only after the choice it was three requests in a row between
  // the click and the aeroplane. Asked once per run, on the first screen.
  let engine = null;
  if (seen && !menuLayout.length) {
    for (let i = 0; i < 40 && !engine; i += 1) {
      engine = await evaluate(`performance.getEntriesByType('resource')
        .some((entry) => entry.name.endsWith('jsbsim_wasm.wasm') && entry.responseEnd > 0)`);
      if (!engine) await new Promise((r) => setTimeout(r, 500));
    }
  }
  // And the third way in, used the way a visitor uses it: by the town and by
  // the three letters, neither of which is in "John F. Kennedy International
  // Airport". Once, on the laptop; the search does not depend on the screen.
  let search = null;
  if (seen && name === 'laptop') {
    const type = async (text, want = 'KJFK') => {
      await evaluate(`(() => {
        const input = document.querySelector('.fly-start [data-el="find"] input');
        input.focus();
        input.value = ${JSON.stringify(text)};
        input.dispatchEvent(new Event('input', { bubbles: true }));
      })()`);
      let got = null;
      for (let i = 0; i < 60; i += 1) {
        await new Promise((r) => setTimeout(r, 500));
        got = await evaluate(`(() => {
          const menu = document.querySelector('.fly-start');
          const hit = menu.querySelector('[data-el="hits"] button');
          return {
            ident: hit?.dataset.ident ?? null,
            line: hit?.textContent ?? '',
            nohit: menu.querySelector('[data-el="nohit"]').textContent,
          };
        })()`);
        if (got.ident === want || got.nohit) break;
      }
      return got;
    };
    // And a town no airport is named for: before towns.js "bekasi" found
    // nothing, now it finds the fields around it.
    search = {
      town: await type('new york'), code: await type('jfk'), near: await type('bekasi', 'WIHH'),
      none: await type('qqzzxx'),
    };
  }
  // "Near me", on the upright phone, where a keyboard would cover half the
  // menu: refused first, then with the browser standing in Utrecht.
  let nearMe = null;
  if (seen && name === 'phone') {
    const origin = `http://127.0.0.1:${PORT}`;
    const press = async (setting, done) => {
      await send('Browser.setPermission', { permission: { name: 'geolocation' }, setting, origin });
      await evaluate(`document.querySelector('.fly-start [data-el="near"]').click()`);
      let got = null;
      for (let i = 0; i < 60; i += 1) {
        await new Promise((r) => setTimeout(r, 500));
        got = await evaluate(`(() => {
          const menu = document.querySelector('.fly-start');
          const near = menu.querySelector('[data-el="near"]').getBoundingClientRect();
          const input = menu.querySelector('[data-el="find"] input').getBoundingClientRect();
          return {
            rows: [...menu.querySelectorAll('[data-el="hits"] button')].map((b) => [b.dataset.ident, b.textContent]),
            said: menu.querySelector('[data-el="nohit"]').textContent,
            beside: near.left >= input.right && Math.abs(near.bottom - input.bottom) <= 2 && near.right <= innerWidth,
          };
        })()`);
        if (done(got)) break;
      }
      return got;
    };
    await send('Emulation.setGeolocationOverride', { latitude: 52.09, longitude: 5.12, accuracy: 100 });
    nearMe = {
      refused: await press('denied', (got) => got.said.includes('did not share')),
      allowed: await press('granted', (got) => got.rows.length > 0),
    };
    await send('Emulation.clearGeolocationOverride');
  }
  // Behind the menu nothing of the world is seen, so nothing below Cesium's
  // two root tiles should be fetched: no terrain of levels 1 to 13 (14 is
  // the boot survey of Chambéry and Courchevel). It was: the page drew the
  // Earth from space over the Americas the whole time the menu was open.
  // Read on the laptop, after the searches, when the menu has been up for
  // a while.
  const under = seen && search ? await evaluate(`performance.getEntriesByType('resource')
    .map((entry) => /\\/(\\d+)\\/\\d+\\/\\d+\\.terrain/.exec(entry.name)?.[1])
    .filter((z) => z !== undefined && Number(z) >= 1 && Number(z) <= 13)`) : null;
  menuLayout.push({ name, width, height, seen, engine, search, under, nearMe });
}

// Then the flight itself on that sideways phone: are the numbers you fly by
// on the screen, and not under a button? They were not. A rule for narrow
// windows stood after the touch rules in fly.css and overrode them on every
// phone up to 860 px wide, so the glass was 513 px tall on a 390 px screen:
// the speed under Brake, the altitude under Sound, the heading tape below
// the bottom edge. Touch has to be emulated for this, because the touch
// layout hangs on `pointer: coarse`, not on the width.
await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/fly.html?start=lflb&rain=0&air=0&tower=0&coach=0` });
let phoneGlass = null;
for (let i = 0; i < 240 && !phoneGlass; i += 1) {
  await new Promise((r) => setTimeout(r, 500));
  phoneGlass = await evaluate(`(() => {
    const glass = document.querySelector('.fly-glass');
    const keys = [...document.querySelectorAll('.fly-touch button, .fly-touch__throttle')]
      .filter((key) => key.getClientRects().length);
    if (!glass || !glass.getBoundingClientRect().height || keys.length < 4) return null;
    const box = (node) => node.getBoundingClientRect();
    const under = (node) => {
      const a = box(node);
      return keys.filter((key) => {
        const b = box(key);
        return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      }).map((key) => key.textContent.trim() || key.className);
    };
    const [ias, alt, hdg] = ['ias', 'alt', 'hdg'].map((name) => glass.querySelector('[data-el="' + name + '"]'));
    return {
      coarse: matchMedia('(pointer: coarse)').matches,
      top: Math.round(box(glass).top), bottom: Math.round(box(glass).bottom), screen: innerHeight,
      ias: under(ias), alt: under(alt),
      hdgBottom: Math.round(box(hdg).bottom),
      digits: Math.round(box(ias).height),
    };
  })()`);
}
// And the tower's button, on that same phone. The right half of a touch
// screen is the thumb stick, and the radio lay under it: a tap on "Request
// take-off" began a drag on the stick instead, and a phone has no Y key, so
// nobody holding one ever spoke to the tower. Asked of the page the way a
// finger asks: what is on top where the button is drawn? The tower is off in
// this run, so the radio is switched on and handed the offer by hand.
let phoneRadio = null;
for (let i = 0; i < 120 && phoneGlass && !phoneRadio; i += 1) {
  phoneRadio = await evaluate(`(() => {
    const radio = window.__fly?.radio;
    if (!radio) return null;
    radio.toggle(true);
    radio.offer('Request take-off');
    radio.station('Chambery Tower');
    const seen = (node) => {
      const box = node.getBoundingClientRect();
      const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      return {
        hit: top === node || node.contains(top),
        under: top ? String(top.className?.baseVal ?? top.className) || top.tagName : 'nothing',
        height: Math.round(box.height),
        onScreen: box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight,
      };
    };
    const call = document.querySelector('.fly-radio__call');
    const answer = {
      call: seen(call),
      tune: seen(document.querySelector('.fly-radio__tune')),
      key: [...call.querySelectorAll('kbd')].some((key) => key.getClientRects().length),
      // The log is not a button: a thumb put down on it must still fly.
      log: (() => {
        const box = document.querySelector('.fly-radio').getBoundingClientRect();
        const top = document.elementFromPoint(box.left + 6, box.top + 2);
        return top ? String(top.className?.baseVal ?? top.className) : 'nothing';
      })(),
    };
    radio.offer(null);
    radio.station(null);
    radio.toggle(false);
    return answer;
  })()`);
  if (!phoneRadio) await new Promise((r) => setTimeout(r, 500));
}
// And the row of buttons along the bottom, on the narrowest phones people
// hold sideways. It was six buttons of 108 px or more from x = 96 whatever
// the screen: 96 to 794 px or more, so on an iPhone SE (667 px) Tilt and Sound were
// past the edge and on 740–780 px Sound was. Same page, smaller screen, with
// the widest labels the buttons ever carry.
const phoneKeys = [];
for (const [width, height] of phoneGlass ? [[667, 375], [568, 320]] : []) {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true });
  await new Promise((r) => setTimeout(r, 400));
  phoneKeys.push({ width, ...await evaluate(`(() => {
    const keys = [...document.querySelectorAll('.fly-touch__keys button')];
    const labels = { touchBrake: 'Brake off', touchGear: 'Gear DOWN', touchFlaps: 'Flaps 15', touchAp: 'AP off', tiltButton: 'Tilt ✗', touchSound: 'Sound off' };
    for (const key of keys) if (labels[key.dataset.el]) key.textContent = labels[key.dataset.el];
    const lost = keys.filter((key) => {
      const box = key.getBoundingClientRect();
      const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      return box.left < 0 || box.right > innerWidth || box.height < 44 || key.scrollWidth > key.clientWidth + 1 ||
        !(top === key || key.contains(top));
    }).map((key) => key.textContent.trim());
    // Give the top row its tightest fit, with the volume slider visible.
    // A second row sits under the stick. The brake warning also takes
    // taps, so check the lower edge of each button as well as its centre.
    const bar = document.querySelector('.fly-hud__modes');
    const volume = bar.querySelector('[data-volume]');
    volume.hidden = false;
    bar.querySelector('[data-action="sound"]').textContent = 'Sound on';
    bar.querySelector('[data-action="traffic"]').textContent = 'Traffic off';
    document.querySelector('.fly-glass').classList.add('has-warning');
    const modes = [...bar.querySelectorAll('button')];
    const missed = [...modes, volume].filter((key) => {
      const b = key.getBoundingClientRect();
      return b.width < 44 || b.height < 44 || b.left < 0 || b.right > innerWidth ||
        b.top !== volume.getBoundingClientRect().top || key.scrollWidth > key.clientWidth + 1 ||
        [b.top + b.height / 2, b.bottom - 2].some(y => document.elementFromPoint(b.left + b.width / 2, y) !== key);
    }).map((key) => key === volume ? 'Volume' : key.textContent);
    return { count: keys.length, lost, modes: modes.length, missed };
  })()`) });
}
await send('Emulation.setTouchEmulationEnabled', { enabled: false });
await send('Emulation.clearDeviceMetricsOverride');
await send('Network.setBlockedURLs', { urls: [] });

await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/fly.html?start=lflb&fdm=jsbsim&rain=0&air=0&tower=0` });

for (let i = 0; i < 120; i += 1) {
  if (await evaluate('!!window.__fly')) break;
  await new Promise((r) => setTimeout(r, 1000));
}
if (!(await evaluate('!!window.__fly'))) {
  console.error('vlucht niet geladen:', await evaluate("document.querySelector('#loading')?.textContent"));
  process.exit(1);
}
console.log('geladen:', await evaluate('window.__fly.type.name'));
// A first start puts up two things at once: the card that names the field
// (wherecard.js) and the first take-off step (coach.js). The card lay over
// the step: on this laptop over the coach's × and the end of its line, on a
// phone over the line itself. Asked the way a pointer asks: what is on top
// where the × and the words are drawn, while both are up?
let firstScreen = null;
for (let i = 0; i < 60 && !firstScreen; i += 1) {
  firstScreen = await evaluate(`(() => {
    const card = document.querySelector('.fly-where:not(.fly-landing)');
    const coach = document.querySelector('.fly-coach');
    if (!card?.classList.contains('is-on') || !coach?.getClientRects().length) return null;
    const a = card.getBoundingClientRect();
    const b = coach.getBoundingClientRect();
    const onTop = (node) => {
      const box = node.getBoundingClientRect();
      const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      return top === node || node.contains(top);
    };
    return {
      overlap: Math.round(Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
        Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top))),
      close: onTop(coach.querySelector('.fly-coach__close')),
      words: onTop(coach.querySelector('.fly-coach__text')),
      card: Math.round(a.top) + '–' + Math.round(a.bottom),
      coach: Math.round(b.top) + '–' + Math.round(b.bottom),
    };
  })()`);
  if (!firstScreen) await new Promise((r) => setTimeout(r, 500));
}
// And the glass on that first screen. The line that says how the aeroplane is
// set ("gear · flaps 1 · ground · brake") ran through the wind readout beside
// it, on every start and every landing roll. Measured as drawn, with the
// longest each text gets, written and read in one go so that no frame comes
// between: does any of them lie over another, or over the heading tape?
const glassText = (await evaluate(`(() => {
  const glass = document.querySelector('.fly-glass');
  const longest = {
    config: 'clean · flaps FULL', state: 'ground · brake · spoilers', wind: '347/12G25',
    law: 'assisted', gload: '-1.0 g', input: 'keyboard', trim: 'trim -100', hdg: '347',
  };
  const boxes = Object.entries(longest).map(([name, value]) => {
    const node = glass?.querySelector('[data-el="' + name + '"]');
    if (!node) return { name, box: null };
    const was = node.textContent;
    node.textContent = value;
    const box = node.getBoundingClientRect();
    node.textContent = was;
    return { name, box };
  });
  const tape = glass?.querySelector('[data-el="hdgTape"]')?.closest('g[clip-path]')?.previousElementSibling;
  boxes.push({ name: 'tape', box: tape?.getBoundingClientRect() ?? null });
  const missing = boxes.filter((entry) => !entry.box || !entry.box.width).map((entry) => entry.name);
  const over = [];
  for (const [i, a] of boxes.entries()) {
    for (const b of boxes.slice(i + 1)) {
      if (!a.box || !b.box) continue;
      const w = Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left);
      const h = Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top);
      if (w > 0 && h > 0) over.push(a.name + ' × ' + b.name + ' ' + Math.round(w) + '×' + Math.round(h) + ' px');
    }
  }
  const state = glass?.querySelector('[data-el="state"]');
  return { missing, over, now: (glass?.querySelector('[data-el="config"]')?.textContent ?? '') + ' / ' + (state?.textContent ?? '') };
})()`)) ?? { missing: ['het glas'], over: [], now: '' };
// What the early request must not become is a second one: the engine and the
// aeroplane asked for when the page opens are the ones the flight uses.
const fetched = await evaluate(`(() => {
  const names = performance.getEntriesByType('resource').map((entry) => entry.name);
  const count = (tail) => names.filter((name) => name.split('?')[0].endsWith(tail)).length;
  return { wasm: count('jsbsim_wasm.wasm'), loader: count('jsbsim_wasm.mjs'), model: count('pc24/pc24.xml') };
})()`);
// The coarse terrain that came down while the page loaded. Cesium's camera
// starts in space over the Americas, and as long as the globe drew that view
// behind the loading screen it fetched terrain and photographs for it, for
// a flight in Savoie: tiles of level 1 over the Pacific and the Atlantic,
// and their descendants. So no tile of levels 1 to 6 may lie more than 60
// degrees of longitude from the start. Not "on or next to the start's own
// tile": a cockpit looking south from Chambéry, just over the edge at 45 N,
// rightly asks for tiles two further on, down to the equator.
// A software renderer draws a frame a second or so, so the first of the
// start's own tiles may still be on the way when the flight begins.
const coarseTiles = () => evaluate(`(() => {
  const at = { lat: window.__fly.aircraft.lat, lon: window.__fly.aircraft.lon };
  const all = [];
  const far = [];
  for (const entry of performance.getEntriesByType('resource')) {
    const m = /\\/(\\d+)\\/(\\d+)\\/(\\d+)\\.terrain/.exec(entry.name);
    if (!m) continue;
    const [z, x, y] = m.slice(1).map(Number);
    if (z < 1 || z > 6) continue;
    all.push(z + '/' + x + '/' + y);
    const size = 180 / 2 ** z;
    const middle = -180 + (x + 0.5) * size;
    const apart = Math.abs(((middle - at.lon + 540) % 360) - 180) - size / 2;
    if (apart > 60) far.push(z + '/' + x + '/' + y);
  }
  return { all: all.length, far };
})()`);
let coarse = await coarseTiles();
for (let i = 0; i < 60 && coarse.all === 0; i += 1) {
  await new Promise((r) => setTimeout(r, 1000));
  coarse = await coarseTiles();
}

// Everything below hands sky.update an observation and an aeroplane and reads
// back what it made of them. `heightOf` is the page's own conversion, one
// line, repeated here because main.js keeps it in a closure.
const run = await evaluate(`(() => {
  const f = window.__fly;
  const FT = 0.3048;
  const here = { lat: f.aircraft.lat, lon: f.aircraft.lon };
  const report = (clouds, extra = {}) => ({
    source: 'metar', station: 'TEST', elevM: 235, visM: 40000,
    tempC: 12, dewC: 4, cover: clouds[0]?.cover ?? 'SKC', cloudsFt: clouds,
    precipMmH: 0, frozen: false, wx: '', ...extra,
  });
  // Feet above the station to metres above the ellipsoid, as main.js does it.
  const heightOf = (ft) => 235 + ft * FT + f.datum;
  const at = (altFt, aglFt = altFt) => ({
    lat: here.lat, lon: here.lon, alt: heightOf(altFt), agl: aglFt * FT,
  });
  const look = (clouds, where, extra) => {
    f.sky.update(report(clouds, extra), where, heightOf);
    const s = f.sky.state;
    return {
      fill: f.viewer.scene.globe.material?.uniforms.diffuseFill,
      bands: s.bands, decks: s.decks, clouds: s.clouds, volume: s.volume,
      inCloud: s.inCloud, veil: s.veil, visibility: s.visibility, ceilingFt: s.ceilingFt,
    };
  };

  const out = {};
  // One day, three decks: scud at 1,200 ft, altostratus at 12,000, cirrus at
  // 28,000. Seen from 500 ft, which is under all three.
  out.clear = look([], at(500));
  out.overcast = look([{ cover: "OVC", baseFt: 2400 }], at(500));
  out.threeDecks = look(
    [{ cover: 'SCT', baseFt: 1200 }, { cover: 'BKN', baseFt: 12000 }, { cover: 'OVC', baseFt: 28000 }],
    at(500),
  );
  // Inside the low layer: water, so the white-out.
  out.inLow = look([{ cover: 'OVC', baseFt: 1200 }], at(1400));
  out.inLowFog = { density: f.viewer.scene.fog.density, visual: f.viewer.scene.fog.visualDensityScalar };
  // Inside the cirrus: ice, so milky and not blind.
  out.inCirrus = look([{ cover: 'OVC', baseFt: 28000 }], at(29000));
  // Two oktas of cirrus is still a veil, and must still get a sheet.
  out.fewCirrus = look([{ cover: 'FEW', baseFt: 29000 }], at(5000));
  // Two oktas of cumulus is not a sheet; it is billboards.
  out.fewCumulus = look([{ cover: 'FEW', baseFt: 2500 }], at(1000));
  // A field at 6,000 ft: a layer 2,000 ft above it is still low cloud, with
  // the lumps and the white-out of low cloud, whatever the altimeter says.
  out.highField = look(
    [{ cover: 'BKN', baseFt: 2000 }, { cover: 'SCT', baseFt: 25000 }],
    at(500),
    { elevM: 1830 },
  );
  // And a model report, which carries its own band: at La Paz the middle
  // band starts below the aerodrome, so its base is clamped to 4,000 ft and
  // the height alone would call it low cloud.
  out.modelBands = look(
    [{ cover: 'BKN', baseFt: 4000, band: 'mid' }, { cover: 'SCT', baseFt: 10000, band: 'high' }],
    at(500),
    { source: 'model', station: null, elevM: 4061 },
  );
  // Four hundred metres of fog, from inside it and from above it. Fog is
  // shallow: at fifty feet you are in it and at fifteen hundred you are over
  // it, looking at blue sky and a white sheet below.
  out.inFog = look([], at(50, 50), { visM: 400, cover: 'OVX' });
  const fog = f.viewer.scene.fog;
  out.fog = {
    heightScalar: fog.heightScalar, heightFalloff: fog.heightFalloff,
    density: fog.density, visual: fog.visualDensityScalar,
  };
  out.overFog = look([], at(1500, 1500), { visM: 400, cover: 'OVX' });
  // Haze is deeper, so the same height is still inside it.
  out.inHaze = look([], at(1500, 1500), { visM: 7000, cover: 'SKC' });
  // Far above everything: nothing to fly through, so no box.
  out.wayAbove = look([{ cover: 'BKN', baseFt: 1200 }], at(35000));
  // And the real observation the page fetched for itself, whatever it is.
  const live = f.weather.report;
  out.live = live
    ? {
        source: live.source,
        station: live.station,
        layers: live.cloudsFt.map((l) => l.cover + ' ' + l.baseFt + ' ft'),
        precipMmH: live.precipMmH ?? null,
        wx: live.wx ?? '',
      }
    : null;
  return out;
})()`);

// And the glass. The ramp is in seconds of wall clock rather than in frames,
// so this has to actually wait rather than call `set` in a tight loop — and
// it may not assert a particular intensity at a particular moment: the ramp
// advances once a frame with the step clamped to half a second, and a
// headless browser on a busy machine manages about one frame a second. What
// is checked is that it comes on, rises, and goes away again.
const rain = await evaluate(`(async () => {
  const f = window.__fly;
  const settle = (ms) => new Promise((r) => setTimeout(r, ms));
  const out = {};
  f.setRain(0);
  f.rain.toggle(true); // ?rain=0 also disables the stage until re-enabled.
  await settle(2500);
  out.dry = f.rain.state;
  f.setRain(6);
  await settle(6000);
  out.wet = { ...f.rain.state, kias: Math.round(f.aircraft.kias ?? 0) };
  f.setRain(0);
  await settle(6000);
  out.drying = f.rain.state;
  f.setRain(null);
  return out;
})()`);

// The stars. Cesium's star map is 0.87 MB in six files, and this flight
// starts on the default morning: by now it has drawn frames for a quarter of
// a minute and should not have asked for one of them. Then the clock goes to
// midnight, and they have to come — all six, and the sky has to say so.
const stars = await evaluate(`(async () => {
  const f = window.__fly;
  const settle = (ms) => new Promise((r) => setTimeout(r, ms));
  const files = () => performance.getEntriesByType('resource')
    .filter((entry) => entry.name.includes('/SkyBox/') && entry.responseEnd > 0).length;
  const clock = f.viewer.clock;
  const morning = clock.currentTime.clone();
  const out = { day: { files: files(), said: f.sky.state?.stars, sunDeg: f.sky.state?.sunDeg } };
  clock.currentTime = window.Cesium.JulianDate.fromIso8601('2026-09-27T23:00:00Z');
  for (let i = 0; i < 80 && !(files() >= 6 && f.sky.state?.stars); i += 1) await settle(500);
  out.night = { files: files(), said: f.sky.state?.stars, sunDeg: f.sky.state?.sunDeg };
  clock.currentTime = morning;
  return out;
})()`);

const fails = [];
const check = (name, ok, saw) => {
  console.log(`${ok ? 'goed' : 'FOUT'}  ${name}${saw === undefined ? '' : ` — ${saw}`}`);
  if (!ok) fails.push(name);
};

check('het vluchtmodel wordt één keer opgehaald', fetched.wasm === 1 && fetched.loader === 1 && fetched.model === 1,
  `wasm ${fetched.wasm}×, lader ${fetched.loader}×, pc24.xml ${fetched.model}×`);
check('tijdens het laden geen terrein van de andere kant van de wereld', coarse.all > 0 && coarse.far.length === 0,
  `${coarse.all} tegels van niveau 1–6, ${coarse.far.length} ver weg${coarse.far.length ? `: ${coarse.far.slice(0, 6).join(', ')}` : ''}`);
check('overdag wordt de sterrenhemel niet opgehaald', stars.day.files === 0 && stars.day.said === false,
  `${stars.day.files} bestanden, zon ${stars.day.sunDeg}°`);
check('en om middernacht wel, alle zes vlakken', stars.night.files === 6 && stars.night.said === true,
  `${stars.night.files} bestanden, zon ${stars.night.sunDeg}°`);
check('op het glas ligt geen regel over een andere', glassText.missing.length === 0 && glassText.over.length === 0,
  `nu "${glassText.now}"${glassText.missing.length ? `, niet gevonden: ${glassText.missing.join(', ')}` : ''}` +
  `${glassText.over.length ? `, over elkaar: ${glassText.over.join('; ')}` : ''}`);
if (!firstScreen) {
  check('de veldkaart en de eerste startstap staan samen op het scherm', false, 'niet allebei gezien');
} else {
  check('de veldkaart ligt niet over de eerste startstap', firstScreen.overlap === 0 && firstScreen.close && firstScreen.words,
    `kaart ${firstScreen.card} px, stap ${firstScreen.coach} px, ${firstScreen.overlap} px² over elkaar` +
    `${firstScreen.close ? '' : ', × bedekt'}${firstScreen.words ? '' : ', tekst bedekt'}`);
}
for (const { name, width, height, seen, engine, search, under, nearMe } of menuLayout) {
  const where = `${name} ${width}×${height}`;
  if (!seen) {
    check(`startmenu op ${where} verschijnt`, false, 'geen menu');
    continue;
  }
  if (engine !== null) {
    check('het vluchtmodel is al binnen terwijl het menu nog openstaat', engine === true);
  }
  check(`startmenu op ${where} staat in het midden`, Math.abs(seen.left - seen.right) <= 2,
    `links ${seen.left} px, rechts ${seen.right} px`);
  check(`startmenu op ${where}: regio's, dobbelstenen en zoekveld zonder scrollen`,
    Math.max(seen.regions, seen.dice, seen.find) <= seen.visible,
    `zoekveld tot ${seen.find} px, zichtbaar tot ${seen.visible} px`);
  if (search) {
    check('zoekveld: "new york" vindt JFK en zegt waarom',
      search.town.ident === 'KJFK' && search.town.line.includes('New York'), search.town.line);
    check('zoekveld: "jfk" vindt JFK', search.code.ident === 'KJFK', search.code.line);
    check('zoekveld: "bekasi" vindt de velden rond de stad en zegt hoe ver',
      search.near.ident === 'WIHH' && /\d+ km W of Bekasi, West Java, Indonesia/.test(search.near.line), search.near.line || search.near.nohit);
    check('zoekveld: niets gevonden wordt gezegd',
      search.none.ident === null && search.none.nohit.includes('qqzzxx'), search.none.nohit);
  }
  if (nearMe) {
    check('"Near me" staat naast het zoekveld', nearMe.refused.beside);
    check('"Near me" geweigerd: zegt het, en wat dan wel',
      nearMe.refused.rows.length === 0 && /did not share your location.*name of your town/.test(nearMe.refused.said), nearMe.refused.said);
    check('"Near me" in Utrecht biedt Schiphol aan, met de afstand',
      nearMe.allowed.rows.some(([ident, line]) => ident === 'EHAM' && /\d+ km [NESW]+ of you/.test(line)),
      nearMe.allowed.rows.map(([ident]) => ident).join(' ') || nearMe.allowed.said);
  }
  if (under) {
    check('achter het startmenu geen terrein onder de twee wortels', under.length === 0,
      under.length ? `niveaus ${under.join(', ')}` : 'alleen niveau 0 en de meting op 14');
  }
}

if (!phoneGlass) {
  check('de instrumenten op een telefoon op zijn kant verschijnen', false, 'geen glas of geen aanraakknoppen');
} else {
  const g = phoneGlass;
  check('de telefoon op zijn kant krijgt de aanraakbediening', g.coarse === true);
  check('de instrumenten passen op een telefoon op zijn kant', g.top >= 0 && g.bottom <= g.screen,
    `glas van ${g.top} tot ${g.bottom} px op een scherm van ${g.screen} px`);
  check('snelheid en hoogte staan daar niet onder een knop', !g.ias.length && !g.alt.length,
    `snelheid onder [${g.ias.join(', ')}], hoogte onder [${g.alt.join(', ')}]`);
  check('de koers staat daar op het scherm', g.hdgBottom <= g.screen, `tot ${g.hdgBottom} px`);
  check('de cijfers zijn daar nog te lezen', g.digits >= 11, `${g.digits} px hoog`);
  const r = phoneRadio;
  if (!r) check('de knop van de toren verschijnt op een telefoon', false, 'geen radio in __fly');
  else {
    check('de toren is op een telefoon aan te tikken: de knop ligt boven de duimstick',
      r.call.hit && r.call.onScreen, r.call.hit ? `${r.call.height} px hoog` : `eronder: ${r.call.under}`);
    check('die knop is groot genoeg voor een vinger en noemt geen toets', r.call.height >= 44 && !r.key,
      `${r.call.height} px hoog${r.key ? ', met de toets Y erop' : ''}`);
    check('een andere toren kiezen kan daar ook', r.tune.hit && r.tune.height >= 40,
      r.tune.hit ? `${r.tune.height} px hoog` : `eronder: ${r.tune.under}`);
    check('het radiolog zelf vangt geen duim: daaronder ligt nog de stick', r.log.includes('fly-touch__stick'), r.log);
  }
  for (const k of phoneKeys) {
    check(`op een telefoon van ${k.width} px passen de volumeschuif en negen tikbare knoppen van minstens 44 × 44 px op één rij`,
      k.modes === 9 && !k.missed.length, k.missed.length ? `niet: ${k.missed.join(', ')}` : `${k.modes} knoppen`);
    check(`op een telefoon van ${k.width} px op zijn kant zijn alle zes knoppen onderin te tikken`,
      k.count === 6 && !k.lost.length, k.lost.length ? `niet: ${k.lost.join(', ')}` : `${k.count} knoppen`);
  }
}

const d = run.threeDecks;
check("diffuus licht alleen onder een dek", run.clear.fill === 0 && run.overcast.fill === 0.16 && run.inLow.fill === 0,
  [run.clear.fill, run.overcast.fill, run.inLow.fill].join(" → "));
check(
  'drie dekken, drie etages',
  JSON.stringify(d.bands) === JSON.stringify(['low', 'mid', 'high']),
  `banden ${d.bands.join(', ')}, ${d.decks} dekken, ${d.clouds} billboards`,
);
check('het middelste en hoge dek zijn platen', d.decks >= 2, `${d.decks} platen`);
check('onder alles: plafond op 12.000 ft', d.ceilingFt === 12000, `${d.ceilingFt} ft`);

check('de volumewolk staat in de laag waar je bij bent',
  run.threeDecks.volume.on && run.threeDecks.volume.band === 'low' && run.threeDecks.volume.baseFt === 1200,
  `band ${run.threeDecks.volume.band}, basis ${run.threeDecks.volume.baseFt} ft`);
// Het gat in de billboards is echt maar klein: de doos is 3 km in de ronde
// en de billboards liggen over 24 km, dus het scheelt er een stuk of twee van
// de honderd. Dat is geen assertie waard — het zou een test zijn die niet kan
// falen — maar het aantal wordt wel afgedrukt.
console.log(`      billboards met de doos erin: ${run.threeDecks.clouds}`);
check('cirrus krijgt geen doos',
  !run.inCirrus.volume.on, `volume ${run.inCirrus.volume.on}`);
check('ver boven alles geen doos',
  !run.wayAbove.volume.on, `volume ${run.wayAbove.volume.on}`);

check('in de mist: het gemelde zicht', run.inFog.visibility < 600,
  `${run.inFog.visibility} m op 50 ft`);
// Contrast remaining along the horizon, using GlobeFS's four-argument czm_fog.
const { density, visual, heightScalar, heightFalloff } = run.fog;
const x = density * run.inFog.visibility;
const transmission = Math.exp(-visual * (1 + visual) * x * (1 + x));
check('op de zichtgrens blijft 5% contrast over, ook op een bergveld',
  heightScalar === 1 && heightFalloff === 0 && Math.abs(transmission - 0.05) < 0.002,
  (transmission * 100).toFixed(2) + '%');
check('boven de mist: blauwe lucht', run.overFog.visibility > 30000,
  `${run.overFog.visibility} m op 1.500 ft`);
check('nevel is dieper dan mist', run.inHaze.visibility < 25000,
  `${run.inHaze.visibility} m op 1.500 ft bij 7 km gemeld`);

check('in waterwolk: zicht 60 m', run.inLow.inCloud && run.inLow.visibility === 60,
  `inCloud ${run.inLow.inCloud}, zicht ${run.inLow.visibility} m`);
{
  // Blind, but with the ground still there for when you drop out of it.
  const { density: d, visual: v } = run.inLowFog;
  const at60 = Math.exp(-v * (1 + v) * d * 60 * (1 + d * 60));
  check('in waterwolk blijft de grond geladen, achter het wit', 6 / d >= 10000 && Math.abs(at60 - 0.05) < 0.002,
    `tot ${Math.round(6 / d)} m, ${(at60 * 100).toFixed(1)}% contrast op 60 m`);
}
check('in cirrus: melkig, niet blind',
  !run.inCirrus.inCloud && run.inCirrus.veil && run.inCirrus.visibility === 14000,
  `inCloud ${run.inCirrus.inCloud}, veil ${run.inCirrus.veil}, zicht ${run.inCirrus.visibility} m`);
check('FEW cirrus krijgt toch een plaat',
  run.fewCirrus.decks === 1 && run.fewCirrus.clouds === 0,
  `${run.fewCirrus.decks} plaat, ${run.fewCirrus.clouds} billboards`);
check('FEW cumulus krijgt billboards en geen plaat',
  run.fewCumulus.decks === 0 && run.fewCumulus.clouds > 10,
  `${run.fewCumulus.decks} platen, ${run.fewCumulus.clouds} billboards`);
check('etage gemeten vanaf het veld, niet vanaf zeeniveau',
  JSON.stringify(run.highField.bands) === JSON.stringify(['low', 'high']),
  `veld op 6.000 ft: ${run.highField.bands.join(', ')}`);
check('een modelrapport draagt zijn eigen band',
  JSON.stringify(run.modelBands.bands) === JSON.stringify(['mid', 'high']),
  `La Paz: ${run.modelBands.bands.join(', ')}`);

check('droog glas: de stage staat uit', !rain.dry.on, `intensiteit ${rain.dry.intensity}`);
check('regen zet de stage aan en loopt op',
  rain.wet.on && rain.wet.intensity > rain.dry.intensity && rain.wet.intensity > 0.05,
  `intensiteit ${rain.wet.intensity} na 6 s`);
// Parked, this one cannot fail, so it says so rather than printing "goed"
// for a tautology: the drag is only worth checking once there is an airflow.
if (rain.wet.kias > 5) {
  check('de snelheid trekt de druppels weg',
    Math.abs(rain.wet.drag - (0.3 + rain.wet.kias * 0.009)) < 0.03,
    `drag ${rain.wet.drag} bij ${rain.wet.kias} kt`);
} else {
  console.log(`n.v.t. de snelheid trekt de druppels weg — stilstaand, drag ${rain.wet.drag}`);
}
check('het droogt weer op', rain.drying.intensity < rain.wet.intensity,
  `${rain.wet.intensity} -> ${rain.drying.intensity}`);

// The cockpit sounds, last: they make their own AudioContexts and leave the
// page's own sound off, so nothing above heard them.
await browserSoundChecks(evaluate, check);

// The baked fields are surveyed when they are wanted, not all at boot: the
// sixteen together were 40 terrain tiles and 3 MB before the start menu.
// Started at Chambéry, the Alpine ones are built and the American ones are
// not; jumping to Telluride builds Telluride before the aeroplane is put on
// it, and puts it on the surveyed runway rather than beside it. Last, because
// it moves the aeroplane to another continent.
{
  const before = await evaluate('Object.keys(window.__fly.airports)');
  check('bij Chambéry gebouwd: Chambéry en Courchevel, niets in Amerika',
    before.includes('lflb') && before.includes('lflj')
      && !['2nc0', 'ktex', 'kavx', 'ksez', '3u2', 'u60', 'kjac'].some((id) => before.includes(id)),
    before.join(' '));
  const jump = await evaluate(`(async () => {
    const f = window.__fly;
    await f.goTo(f.places.find((p) => p.id === 'ktex'));
    await new Promise((r) => setTimeout(r, 3000));
    const runway = f.airports.ktex?.runways[0].centre;
    const a = f.aircraft;
    // How far the aeroplane stands from the nearest surveyed centreline point.
    const off = runway ? Math.min(...runway.map((p) => Math.hypot(
      (p.lat - a.lat) * 111320, (p.lon - a.lon) * 111320 * Math.cos(a.lat * Math.PI / 180)))) : null;
    return { built: Object.keys(f.airports), off, datum: f.datum };
  })()`);
  check('na de sprong naar Telluride is Telluride gemeten en gebouwd',
    jump.built.includes('ktex') && Number.isFinite(jump.off) && jump.off < 30
      && jump.datum >= -110 && jump.datum <= 90,
    `${jump.built.join(' ')}; ${jump.off?.toFixed(1)} m van de baanas, datum ${jump.datum?.toFixed(1)} m`);
}

// The same clouds with the marched air on, which is what everybody flies
// with and what nothing above does. Ten metres under a closed deck used to
// count as inside it, and inside it Cesium was told sixty metres: every tile
// past 200 m was dropped while the air, rightly, drew clear sky. A flight
// over Villacoublay on 25 December saw houses floating in a hole. Paused as
// well, because a paused flight whose traffic had not moved yet put a NaN in
// front of the renderer and stopped it.
await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/fly.html?start=lflb&fdm=jsbsim&rain=0` });
await new Promise((r) => setTimeout(r, 3000));
for (let i = 0; i < 180; i += 1) {
  if (await evaluate('!!window.__fly?.sky?.state?.air')) break;
  await new Promise((r) => setTimeout(r, 1000));
}
const deck = await evaluate(`(() => {
  const f = window.__fly;
  if (!f?.sky?.state?.air) return null;
  f.pause(true);
  const heightOf = (ft) => 235 + ft * 0.3048 + f.datum;
  const report = {
    source: 'metar', station: 'TEST', elevM: 235, visM: 40000, tempC: 9, dewC: 9,
    cover: 'OVC', cloudsFt: [{ cover: 'OVC', baseFt: 1000 }], precipMmH: 0, frozen: false, wx: '',
  };
  const look = (ft) => {
    const at = { lat: f.aircraft.lat, lon: f.aircraft.lon, alt: heightOf(ft), agl: ft * 0.3048 };
    // Twice: the first lays the deck, the second is asked about it.
    f.sky.update(report, at, heightOf);
    f.sky.update(report, at, heightOf);
    // Where Cesium's exp(-(d * density)^2) stops being a number above zero.
    return { inCloud: f.sky.state.inCloud, keepsM: Math.round(6 / f.scene.fog.density) };
  };
  const seen = { under: look(967), within: look(1600), above: look(3300) };
  // Five kilometres in drizzle under a deck at 300 ft: the murk belongs to
  // the deck and ends with it. It used to reach 1,500 m, well over the top.
  Object.assign(report, { visM: 5000, cloudsFt: [{ cover: 'OVC', baseFt: 300 }] });
  look(4000);
  return { seen, murkM: f.sky.state.murkM, aloftM: f.sky.state.visibility, stars: f.scene.skyBox?.show ?? false };
})()`);
check('de lucht wordt getekend', deck !== null);
if (deck) {
  const { seen: at, murkM, aloftM, stars } = deck;
  check('de nevel houdt op bij het dek', murkM <= 100 && aloftM >= 40000, `${murkM} m diep, erboven ${aloftM} m zicht`);
  check('overdag geen sterren', !stars);
  check('tien meter onder een gesloten dek is niet in de wolk', !at.under.inCloud);
  check('erin wel, en erboven niet', at.within.inCloud && !at.above.inCloud);
  for (const [where, seen] of Object.entries(at)) {
    check(`de grond blijft liggen (${where})`, seen.keepsM >= 10000, `tot ${seen.keepsM} m`);
  }
}

// A click on the picture makes the mouse the stick, an arrow key takes it
// back. With a real click, because the way this broke only exists in a
// browser: Cesium cancels the pointerdown and no mousedown ever follows.
const spot = await evaluate(`(() => {
  for (let y = 80; y < innerHeight; y += 20) {
    for (let x = 80; x < innerWidth; x += 20) {
      if (document.elementFromPoint(x, y) === window.__fly?.scene.canvas) return { x, y };
    }
  }
  return null;
})()`);
check('er is beeld om op te klikken', spot !== null);
if (spot) {
  const locked = async (want) => {
    for (let i = 0; i < 20; i += 1) {
      if ((await evaluate('document.pointerLockElement === window.__fly.scene.canvas')) === want) return true;
      await new Promise((r) => setTimeout(r, 500));
    }
    return false;
  };
  await send('Page.bringToFront');
  const click = { ...spot, button: 'left', clickCount: 1 };
  const press = async () => {
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...click });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...click });
  };
  await evaluate("window.__fly.setAutopilot('nav')");
  await press();
  await new Promise((r) => setTimeout(r, 2000));
  check('met de autopiloot aan pakt een klik de aanwijzer niet', await locked(false));
  await evaluate("window.__fly.setAutopilot('off')");
  await press();
  check('een klik op het beeld geeft de muis het stuur', await locked(true));
  const arrow = { key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 };
  await send('Input.dispatchKeyEvent', { type: 'keyDown', ...arrow });
  check('een pijltje neemt het terug', await locked(false));
  await send('Input.dispatchKeyEvent', { type: 'keyUp', ...arrow });
}

if (run.live) {
  console.log(
    `live: ${run.live.source}${run.live.station ? ` ${run.live.station}` : ''} — ` +
      `${run.live.layers.length ? run.live.layers.join(', ') : 'geen lagen'}` +
      `${run.live.precipMmH ? `, ${run.live.precipMmH} mm/u` : ''}${run.live.wx ? ` (${run.live.wx})` : ''}`,
  );
}

if (problems.length) {
  console.log(`\nfouten in de console:\n  ${problems.join('\n  ')}`);
  fails.push('console');
}
console.log(fails.length ? `\n${fails.length} fout: ${fails.join(', ')}` : '\nAlles goed.');
process.exit(fails.length ? 1 : 0);
