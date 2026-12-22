import assert from 'node:assert/strict';
import { fetchOverpass } from './overpass.mjs';
import { backoff, MIRRORS } from '../src/fly/overpass.js';

const calls = [];
const start = Date.now();
const query = '[out:json];node(1);out ids;';
const original = globalThis.fetch;
try {
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options, time: Date.now() - start });
    if (calls.length === 1) return new Response(null, { status: 502 });
    if (calls.length === 2) return new Response('<html>runtime error</html>');
    return Response.json({ elements: [{ id: 1 }] });
  };
  assert.deepEqual(await fetchOverpass(query), { elements: [{ id: 1 }] });
  assert.deepEqual(calls.map(c => c.url), MIRRORS.slice(0, 3));
  for (const [i, { options, time }] of calls.entries()) {
    assert.equal(options.headers['User-Agent'], 'opengeo-sim/1.0');
    assert.equal(options.body.get('data'), query);
    if (i) assert.ok(time - calls[i - 1].time >= backoff(i) - 5);
  }
  console.log('502 → HTML → JSON op', calls.map(c => c.time), 'ms');
} finally {
  globalThis.fetch = original;
}
