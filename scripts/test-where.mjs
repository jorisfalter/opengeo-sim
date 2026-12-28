// Where you are in words, and which names get a place on the map.
//   node scripts/test-where.mjs
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { bearingFrom, cellsAround, createGazetteer } from '../src/fly/gazetteer.js';
import { placeNames } from '../src/fly/minimap.js';
import { topClearOf } from '../src/fly/wherecard.js';

const asked = [];
const fetchImpl = async (url) => {
  asked.push(url);
  return { ok: true, json: async () => JSON.parse(await readFile(new URL(`../public${url}`, import.meta.url), 'utf8')) };
};
const gazetteer = createGazetteer({ fetchImpl });
const at = async (lat, lon) => {
  await gazetteer.around(lat, lon);
  return gazetteer.describe(lat, lon);
};
const glisy = await at(49.873, 2.387);
assert.match(glisy.near, /Amiens/);
assert.match(glisy.near, /of Paris/);
assert.equal(glisy.country, 'France');
assert.equal(glisy.region, 'Hauts-de-France');
assert.equal((await at(35.55, 139.787)).country, 'Japan');
assert.equal(await at(-45, -130), null, 'the South Pacific is near nothing');
await at(-17.75, 179.9);
assert.ok(cellsAround(-17, 179.5).includes('-20_-180'), 'across the date line');
const before = asked.length;
await at(49.9, 2.4);
assert.equal(asked.length, before, 'a cell is fetched once');
assert.equal(bearingFrom({ lat: 50, lon: 4 }, 50, 5), 'E');
assert.equal(bearingFrom({ lat: 50, lon: 4 }, 49, 4), 'S');
const big = gazetteer.within(48, 1, 50, 4);
assert.equal(big[0].name, 'Paris');
assert.ok(big.every((p, i) => i === 0 || p.population <= big[i - 1].population));

const n = (x, y, kind = 'town') => ({ x, y, w: 60, h: 20, kind });
const options = { width: 560, height: 560 };
assert.equal(placeNames([n(10, 10), n(40, 15), n(200, 200)], options).length, 2, 'no two on top of each other');
assert.equal(placeNames([n(530, 10)], options).length, 0, 'none half off the map');
assert.equal(placeNames([n(10, 10)], { ...options, taken: [n(12, 12)] }).length, 0);
assert.equal(placeNames([n(10, 10), n(10, 100), n(10, 200)], { ...options, share: { town: 2 } }).length, 2);
const moved = placeNames([{ ...n(10, 10), other: [{ x: 12, y: 12 }, { x: 100, y: 10 }] }], { ...options, taken: [n(12, 12)] });
assert.equal(moved[0].x, 100, 'the next spot when the first is taken');
const fresh = createGazetteer({ fetchImpl });
fresh.around(49.9, 2.4);
await fresh.around(49.9, 2.4);
assert.ok(fresh.describe(49.9, 2.4), 'whoever asks second waits as well');
// The card that names the field keeps clear of the take-off steps. Boxes as
// measured at LFLB on a 1280 × 800 laptop before the change: the card at
// 150–233 px from x 426 to 854, the coach at 155–205 from x 16 to 493, so
// the card lay over the coach's ×.
const card = { top: 150, height: 83, left: 426, right: 854 };
const coachBox = { top: 155, bottom: 205, left: 16, right: 493 };
assert.equal(topClearOf(card, [coachBox]), 213, 'below the coach, with a gap');
assert.equal(topClearOf(card, []), 150, 'nothing in the way: where fly.css puts it');
assert.equal(topClearOf(card, [{ ...coachBox, right: 400 }]), 150, 'beside it is not over it');
assert.equal(topClearOf(card, [{ top: 300, bottom: 340, left: 0, right: 900 }]), 150, 'below it is not over it');
assert.equal(topClearOf(card, [{ top: 100, bottom: 143, left: 0, right: 900 }]), 151, 'touching the strip above');
assert.equal(topClearOf(card, [{ top: 213, bottom: 260, left: 600, right: 700 }, coachBox]), 268,
  'pushed below one, then below the next');
assert.equal(topClearOf(card, [{ ...coachBox, bottom: 600 }], { lowest: 358 }), 358, 'never into the bottom half');
assert.equal(topClearOf({ ...card, top: 400 }, [], { lowest: 358 }), 400, 'and never above its own place');
console.log('Alles goed.');
