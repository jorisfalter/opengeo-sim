// Road tiles for the paint on the ground, fetched and decoded off the main
// thread; see roadread.js. The layers do the same work themselves if a
// worker cannot be started.
import { createRoadReader } from './roadread.js';
import { serveLoader } from './tileworker.js';

serveLoader(self, createRoadReader());
