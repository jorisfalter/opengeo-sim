// The roads of a tile, read off the main thread; see cars.js.
import { createCarLoader } from './cartiles.js';
import { serveLoader } from './tileworker.js';

serveLoader(self, createCarLoader());
