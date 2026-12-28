// The one worker both road layers read their tiles in; see roadread.js.
import { createRoadReader, readVia } from './roadread.js';
import { startLoader } from './tileworker.js';

let shared = null;
const loader = () => (shared ??= startLoader(
  () => new Worker(new URL('./roadworker.js', import.meta.url), { type: 'module' }),
  createRoadReader,
));

/**
 * A `read` for a road source that fetches and decodes in the worker, started
 * when the first tile is asked for. `kind` is 'drape' (roadtiles.js) or
 * 'paint' (groundpaint.js).
 */
export const offThread = (kind) => readVia(loader, kind);
