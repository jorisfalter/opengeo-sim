// The street lamps of a tile, laid off the main thread: a zoom-13 tile over
// Tokyo takes 56 ms to decode and walk in node on a desktop, which on a
// tablet is a dropped second of frames every time a cell comes into reach.
// streetlights.js does the same work itself if a worker cannot be started.
import { createStreetLoader } from './streettiles.js';
import { serveLoader } from './tileworker.js';

serveLoader(self, createStreetLoader());
