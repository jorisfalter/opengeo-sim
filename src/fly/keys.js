// Browser keys for the one or two services that are not free.
//
// The file this reads is not in the repository and never will be: it is
// placed on the server by hand and the deploy's rsync is told to leave it
// alone. So every other copy of this site — a fork, a Pages build, a
// developer's laptop — fetches it, gets a 404, and flies on. That is the
// whole design. A missing key must cost you a feature, never the simulator.
//
// What reaches the browser is readable by anyone who opens the page. There is
// no way around that and no point pretending otherwise: a key for a metered
// service is protected by its referrer restriction and its daily quota, not
// by being hard to find. Ours is restricted to this origin and capped.
import { asset } from '../base.js';

let pending = null;

/**
 * The keys, as an object. Resolves to `{}` when there is no file, the file is
 * not JSON, or the network is down — never rejects, so a caller can write
 * `(await loadKeys()).googleTiles` and get `undefined` on a plain checkout.
 *
 * Fetched once per page: the result is remembered, including the empty one,
 * because a site without the file should not ask for it again on every call.
 */
export function loadKeys() {
  if (pending) return pending;
  pending = fetch(asset('keys.json'))
    .then((res) => (res.ok ? res.json() : {}))
    .then((json) => (json && typeof json === 'object' ? json : {}))
    .catch(() => ({}));
  return pending;
}
