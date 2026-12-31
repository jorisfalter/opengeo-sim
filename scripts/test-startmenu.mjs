#!/usr/bin/env node
// The start menu from the keyboard, in the page.
//
//   npm run build && npm run test:startmenu
//
// The first thing a visitor at a desk does with "Or any town or airfield" is
// type. Measured before this test existed: the focus was on <body> when the
// menu opened, so the letters went nowhere until the box had been clicked;
// arrow-down in the box did nothing, so the second row could only be had
// with the mouse; Return took the first row and nothing on the screen said
// so; and the sheet was not a dialog to a screen reader, with the chosen
// aeroplane told by colour alone.
//
// Real key presses through the browser's own input path, no clicks. Then the
// same menu on a phone, where the box must NOT take the focus — that raises
// the keyboard over half the menu.
//
// And the time of day: four buttons that have to fit without pushing the
// search box off any screen, and that have to reach the sun of the flight.
import { startChrome } from './lib/chrome.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

const PORT = 4631;
const CDP = 9899;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let bad = 0;
const yes = (what, ok, detail = '') => {
  if (!ok) bad += 1;
  console.log(`${ok ? '  ok ' : '  XX '} ${what}${detail === '' ? '' : `: ${detail}`}`);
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
if (!targets) bail('Chrome did not start');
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
    const timer = setTimeout(() => reject(new Error(`${method}: no answer`)), 120000);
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
const VK = { ArrowDown: 40, ArrowUp: 38, Enter: 13, Escape: 27, Tab: 9 };
const press = async (name, modifiers = 0) => {
  const base = { key: name, code: name, windowsVirtualKeyCode: VK[name], modifiers };
  await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...base });
  // Return only submits a form on the character event, as from a real key.
  if (name === 'Enter') await send('Input.dispatchKeyEvent', { type: 'char', ...base, text: '\r' });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
};
const type = async (text) => {
  for (const letter of text) {
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: letter, text: letter });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: letter });
  }
};
const state = async () => JSON.parse(await evaluate(`JSON.stringify((() => {
  const menu = document.querySelector('.fly-start');
  if (!menu) return { gone: true, start: new URLSearchParams(location.search).get('start') };
  const input = menu.querySelector('[data-el="find"] input');
  const sheet = menu.querySelector('.fly-picker__sheet');
  const list = menu.querySelector('[data-el="hits"]');
  const rows = [...list.querySelectorAll('button')];
  const on = rows.filter((row) => row.classList.contains('is-active'));
  const at = document.activeElement;
  const box = on[0]?.getBoundingClientRect();
  const frame = list.getBoundingClientRect();
  return {
    focus: at === input ? 'box' : at === sheet ? 'sheet' : menu.contains(at) ? 'menu' : at?.tagName ?? null,
    typed: input.value,
    caret: input.selectionStart,
    rows: rows.map((row) => row.dataset.ident),
    marked: on.map((row) => row.dataset.ident),
    selected: rows.filter((row) => row.getAttribute('aria-selected') === 'true').map((row) => row.dataset.ident),
    points: document.getElementById(input.getAttribute('aria-activedescendant') ?? '-')?.dataset.ident ?? null,
    expanded: input.getAttribute('aria-expanded'),
    inList: box ? box.top >= frame.top - 1 && box.bottom <= frame.bottom + 1 : null,
    onScreen: box ? box.top >= 0 && box.bottom <= innerHeight : null,
    lit: on[0] ? getComputedStyle(on[0]).borderTopColor !== getComputedStyle(rows.find((r) => r !== on[0]) ?? on[0]).borderTopColor : null,
    dialog: sheet.getAttribute('role'),
    labelled: document.getElementById(sheet.getAttribute('aria-labelledby') ?? '-')?.textContent ?? null,
    pressed: [...menu.querySelectorAll('[data-aircraft], [data-from], [data-light]')].map((b) => [b.classList.contains('is-on'), b.getAttribute('aria-pressed')]),
    names: performance.getEntriesByType('resource').some((entry) => entry.name.endsWith('names.json')),
    said: menu.querySelector('[data-el="nohit"]').textContent,
    top: Math.round(sheet.scrollTop + menu.scrollTop),
  };
})())`));
const until = async (done, tries = 80) => {
  let got = null;
  for (let i = 0; i < tries; i += 1) {
    got = await state();
    if (done(got)) break;
    await sleep(250);
  }
  return got;
};
const open = async (query = '') => {
  await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/fly.html${query}` });
  let up = false;
  for (let i = 0; i < 120 && !up; i += 1) {
    await sleep(250);
    up = await evaluate(`!!document.querySelector('.fly-start [data-el="find"] input')`).catch(() => false);
  }
  if (!up) bail('the menu did not appear');
};

await send('Runtime.enable');
await send('Page.enable');
await send('Network.enable');
// The menu rolls its dice as it opens; a test has no business asking a public
// server for a surprise field it will never fly to.
await send('Network.setBlockedURLs', { urls: ['*overpass*'] });

console.log('\nAt a desk, 1280 × 800, keys only');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
await open();
const opened = await state();
yes('the search box has the focus when the menu opens', opened.focus === 'box', opened.focus);
yes('the menu opens at its heading, not scrolled to the box', opened.top === 0, `${opened.top} px`);
yes('the sheet is a dialog with its heading as its name',
  opened.dialog === 'dialog' && /begin/.test(opened.labelled ?? ''), `${opened.dialog} "${opened.labelled}"`);
yes('the chosen aeroplane, start position and time of day are said, not only coloured',
  opened.pressed.length >= 8 && opened.pressed.every(([on, said]) => said === String(on)) &&
    opened.pressed.filter(([on]) => on).length === 3,
  JSON.stringify(opened.pressed.map(([, said]) => said)));
yes('the names file is not asked for by the focus alone', !opened.names);

await type('paris');
// The first search waits for the index of 28,000 airfields, 4 MB that the
// software-rendered engine is parsing alongside: 25 s and more on a busy
// machine. sky-check gives it 30; this gives it 90.
const found = await until((s) => s.rows.length >= 3 && s.names, 360);
yes('"paris", typed without a click, arrives in the box', found.typed === 'paris', `"${found.typed}"`);
yes('a list comes up', found.rows.length >= 3, found.rows.join(' '));
yes('the first row is the marked one', found.marked.length === 1 && found.marked[0] === found.rows[0], found.marked.join(' '));
yes('and looks different from the others', found.lit === true);
yes('and is what the box points a screen reader at',
  found.points === found.rows[0] && found.selected.join() === found.marked.join() && found.expanded === 'true',
  `${found.points} ${found.expanded}`);
// The towns file can still land and redraw the list; let it, so the rows
// are the final ones before they are walked.
await sleep(3000);
const settled = await state();

await press('ArrowDown');
await press('ArrowDown');
const third = await state();
yes('two arrows down mark the third row', third.marked.join() === settled.rows[2] && third.points === settled.rows[2],
  `${third.marked.join()} of ${settled.rows.join(' ')}`);
yes('the word and the caret stay as they were', third.typed === 'paris' && third.caret === 5, `"${third.typed}" @${third.caret}`);
yes('the focus is still in the box', third.focus === 'box', third.focus);
for (let i = 0; i < 12; i += 1) await press('ArrowDown');
const bottom = await state();
yes('the arrows stop at the last row, which is scrolled into its list',
  bottom.marked.join() === settled.rows.at(-1) && bottom.inList === true && bottom.onScreen === true,
  `${bottom.marked.join()}, in list ${bottom.inList}, on screen ${bottom.onScreen}`);
for (let i = 0; i < 12; i += 1) await press('ArrowUp');
const top = await state();
yes('and at the first on the way back', top.marked.join() === settled.rows[0] && top.inList === true, top.marked.join());

await press('Escape');
const cleared = await until((s) => !s.rows.length, 8);
yes('Escape empties the box and the list', cleared.typed === '' && !cleared.rows.length && cleared.expanded === 'false' && cleared.points === null,
  `"${cleared.typed}" ${cleared.rows.length} rows`);

let outside = 0;
for (let i = 0; i < 30; i += 1) {
  await press('Tab');
  if (!['box', 'menu'].includes((await state()).focus)) outside += 1;
}
for (let i = 0; i < 30; i += 1) {
  await press('Tab', 8);
  if (!['box', 'menu'].includes((await state()).focus)) outside += 1;
}
yes('sixty Tabs, forward and back, never leave the menu', outside === 0, `${outside} outside`);

await evaluate(`document.querySelector('.fly-start [data-el="find"] input').focus()`);
await type('paris');
const again = await until((s) => s.rows.length >= 3 && s.names);
await sleep(3000);
const before = await state();
await press('ArrowDown');
await type(' ');
await press('Escape');
await type('paris');
await until((s) => s.rows.length >= 3);
await sleep(1500);
const fresh = await state();
yes('a new word starts at the top again', fresh.marked.join() === fresh.rows[0], `${fresh.marked.join()} of ${fresh.rows.join(' ')}`);
await press('ArrowDown');
const second = (await state()).marked.join();
await press('Enter');
const flown = await until((s) => s.gone, 40);
yes('arrow down and Return start at the second row, not the first',
  flown.gone === true && flown.start === before.rows[1] && second === before.rows[1] && again.rows.length >= 3,
  `start=${flown.start}, rows ${before.rows.slice(0, 3).join(' ')}`);

console.log('\n"Near me" at a desk, in Utrecht');
await send('Browser.setPermission', {
  permission: { name: 'geolocation' }, setting: 'granted', origin: `http://127.0.0.1:${PORT}`,
});
await send('Emulation.setGeolocationOverride', { latitude: 52.09, longitude: 5.12, accuracy: 100 });
await open();
await type('paris');
await until((s) => s.rows.length >= 3, 360);
await evaluate(`document.querySelector('.fly-start [data-el="near"]').focus()`);
yes('no row says Enter while a button has the focus', (await state()).lit === false);
await press('Enter');
const close = await until((s) => /Airfields near you/.test(s.said), 360);
yes('the focus goes back to the box, where Return takes the lit row',
  close.focus === 'box' && close.lit === true && close.marked[0] === close.rows[0], `${close.focus}, ${close.rows.join(' ')}`);
await press('ArrowDown');
await press('Enter');
const nearby = await until((s) => s.gone, 40);
yes('arrow down and Return start at the second field near you', nearby.gone === true && nearby.start === close.rows[1],
  `start=${nearby.start}`);

console.log('\nOn a phone, 390 × 844');
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
await open();
const phone = await state();
yes('the focus is in the dialog but not in the box (no keyboard over the menu)', phone.focus === 'sheet', phone.focus);
yes('and the menu is not scrolled', phone.top === 0, `${phone.top} px`);
await evaluate(`(() => {
  const input = document.querySelector('.fly-start [data-el="find"] input');
  input.focus();
  input.value = 'paris';
  input.dispatchEvent(new Event('input', { bubbles: true }));
})()`);
const thumb = await until((s) => s.rows.length > 1);
yes('a search there marks no row as if it were chosen', thumb.rows.length > 1 && thumb.lit === false, `${thumb.rows.length} rows`);

console.log('\nToo short for the aeroplane');
const pick = (type) => evaluate(`document.querySelector('.fly-start [data-aircraft="${type}"]').click()`);
const placeRow = (place) => evaluate(`document.querySelector('.fly-start [data-place="${place}"]').innerText`);
await pick('a380');
await evaluate(`document.querySelector('.fly-start [data-region="Savoie and the Alps"]').click()`);
const courchevel = await placeRow('lflj');
yes('the A380 is told Courchevel is too short', /Too short for the A380/.test(courchevel), courchevel.split('\n').at(-1));
yes('and nothing is said of Geneva', !/Too short/.test(await placeRow('lsgg')));
const sideways = await evaluate(`(() => {
  const sheet = document.querySelector('.fly-start .fly-picker__sheet');
  return sheet.scrollWidth - sheet.clientWidth;
})()`);
yes('the line fits the width of a phone', sideways <= 0, `${sideways} px over`);
const shortHits = () => evaluate(`document.querySelectorAll('.fly-start [data-ident] .fly-start__short').length`);
await evaluate(`(() => {
  const input = document.querySelector('.fly-start [data-el="find"] input');
  input.value = 'LFLJ';
  input.dispatchEvent(new Event('input', { bubbles: true }));
})()`);
await until((s) => s.rows.join() === 'LFLJ');
yes('a searched field says it too', (await shortHits()) === 1);
await pick('pc24');
yes('for the PC-24 both rows fall silent: it leaves there downhill',
  !/Too short/.test(await placeRow('lflj')) && (await shortHits()) === 0);
await evaluate(`document.querySelector('.fly-start [data-region="Savoie and the Alps"]').click()`);

console.log('\nThe time of day');
for (const [name, width, height] of [
  ['laptop', 1280, 800], ['phone', 390, 844], ['small phone', 360, 640], ['phone on its side', 844, 390],
]) {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 1000 });
  await sleep(300);
  const fit = JSON.parse(await evaluate(`JSON.stringify((() => {
    const box = (sel) => document.querySelector('.fly-start ' + sel).getBoundingClientRect();
    const input = document.querySelector('.fly-start [data-el="find"] input');
    // As the menu opens: nothing typed, nothing found.
    input.value = '';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    document.activeElement?.blur();
    document.querySelector('.fly-start .fly-picker__sheet').scrollTop = 0;
    const row = document.querySelector('.fly-start [data-el="light"]');
    const buttons = [...row.querySelectorAll('button')];
    const bottom = () => Math.round(box('[data-el="find"] input').bottom);
    const after = bottom();
    row.style.display = 'none';
    const before = bottom();
    row.style.display = '';
    return {
      rows: new Set(buttons.map((b) => Math.round(b.getBoundingClientRect().top))).size,
      cut: buttons.filter((b) => b.scrollWidth > b.clientWidth).length,
      tall: Math.round(buttons[0].getBoundingClientRect().height),
      before, after,
      screen: Math.round(Math.min(box('.fly-picker__sheet').bottom, innerHeight)),
    };
  })())`));
  yes(`${name}: four in one row, none cut off, the search box still on the first screen`,
    fit.rows === 1 && fit.cut === 0 && fit.after <= fit.screen,
    `search box ends at ${fit.before} -> ${fit.after} of ${fit.screen} px, buttons ${fit.tall} px`);
}
const pressLight = (light) => evaluate(`document.querySelector('.fly-start [data-light="${light}"]').click()`);
const lit = () => evaluate(`document.querySelector('.fly-start [data-light][aria-pressed="true"]')?.dataset.light ?? null`);
const start = () => evaluate(`(() => {
  document.querySelector('.fly-start [data-region]').click();
  document.querySelector('.fly-start [data-place="lflb"]').click();
  return new URLSearchParams(location.search).get('time');
})()`);
await send('Emulation.setTouchEmulationEnabled', { enabled: false });
await send('Emulation.setDeviceMetricsOverride', { width: 640, height: 400, deviceScaleFactor: 1, mobile: false });
await open('?time=22:30');
yes('a clock time in the link lights no button', (await lit()) === null, String(await lit()));
yes('and is kept when none is pressed', (await start()) === '22:30');
await open('?time=night');
yes('coming back from a night flight, Night is still on', (await lit()) === 'night');
await pressLight('morning');
yes('Morning leaves the link plain', (await start()) === null);
await open('?sw=0&coach=0');
await pressLight('sunset');
yes('Sunset goes into the link', (await start()) === 'sunset');
let sun = null;
for (let i = 0; i < 480 && sun === null; i += 1) {
  await sleep(500);
  sun = await evaluate(`window.__fly?.sky?.state?.sunDeg ?? null`).catch(() => null);
}
yes('and the flight starts with the sun just above the horizon', sun !== null && sun > 0.5 && sun < 2.5, `${sun}°`);

stop();
console.log(bad ? `\n${bad} wrong` : '\nAll good');
process.exit(bad ? 1 : 0);
