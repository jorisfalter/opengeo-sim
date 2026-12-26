// The skyline's tiles, fetched and decoded off the main thread: a city-centre
// tile is half a megabyte and up to 110 ms to decode in node on a desktop.
// skyline.js does the same work itself if a worker cannot be started.
import { createSkylineLoader } from './skylinetiles.js';
import { serveLoader } from './tileworker.js';

serveLoader(self, createSkylineLoader());
