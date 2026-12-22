// Towers out of the sea, mountains left standing. No network.
import assert from 'node:assert/strict';
import { SPIKES, flatten, withoutSpikes } from '../src/fly/spikes.js';

const box = { south: 41.309, north: 41.396, west: 9.053, east: 9.141 };
const q = (lat, lon, h) => [
  Math.round(((lon - box.west) / (box.east - box.west)) * 32767),
  Math.round(((lat - box.south) / (box.north - box.south)) * 32767),
  Math.round((h / 755) * 32767),
];
const tile = () => {
  const points = [q(41.391, 9.1241, 755), q(41.35, 9.1, 48), q(41.3955, 9.1238, 90)];
  return new Uint16Array([0, 1, 2].flatMap((c) => points.map((p) => p[c])));
};
const metres = (t, i) => (t[6 + i] / 32767) * 755;

const t = tile();
assert.equal(flatten(t, 0, 755, box), 1);
assert.ok(Math.abs(metres(t, 0) - 48) < 0.1, 'de toren ligt op zee');
assert.ok(Math.abs(metres(t, 2) - 90) < 0.1, 'de kust ernaast blijft staan');
assert.equal(flatten(t, 0, 755, box), 0, 'twee keer is niet erger');
assert.equal(flatten(tile(), 0, 755, { south: 45.9, north: 46, west: 7.6, east: 7.7 }), 0, 'de Alpen blijven staan');

const data = { _quantizedVertices: tile(), _minimumHeight: 0, _maximumHeight: 755 };
const rad = Math.PI / 180;
const provider = withoutSpikes({
  tilingScheme: { tileXYToRectangle: () => Object.fromEntries(Object.entries(box).map(([k, v]) => [k, v * rad])) },
  requestTileGeometry(x) { return x ? Promise.resolve(data) : undefined; },
});
assert.equal(provider.requestTileGeometry(0, 0, 11), undefined, 'uitgesteld blijft uitgesteld');
await provider.requestTileGeometry(1, 0, 11);
assert.ok(Math.abs(metres(data._quantizedVertices, 0) - 48) < 0.1);
assert.ok(SPIKES.every((s) => s.radiusM < 500));
console.log('Alles goed.');
