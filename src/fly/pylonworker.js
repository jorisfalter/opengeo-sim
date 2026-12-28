// The tiles pylontiles.js reads, off the main thread: a tile of a large town
// carries every bench and traffic light in it, and that is up to 40 ms of
// decoding. pylons.js does the same work itself if a worker cannot be started.
import { createPylonLoader } from './pylontiles.js';
import { serveLoader } from './tileworker.js';

serveLoader(self, createPylonLoader());
