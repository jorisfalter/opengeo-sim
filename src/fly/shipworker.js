// The ships of a tile, read off the main thread; see ships.js.
import { createShipLoader } from './shiptracks.js';
import { serveLoader } from './tileworker.js';

serveLoader(self, createShipLoader());
