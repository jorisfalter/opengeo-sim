// The trees of a tile, scattered off the main thread: a zoom-13 tile of
// forest is fourteen thousand points each tested against the tile's woods,
// tens of milliseconds on a desktop and a dropped second on a tablet.
// treestream.js does the same work itself if a worker cannot be started.
import { createTreeLoader } from './treetiles.js';
import { serveLoader } from './tileworker.js';

serveLoader(self, createTreeLoader());
