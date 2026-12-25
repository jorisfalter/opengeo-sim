// The decoding of building tiles, off the main thread.
//
// A zoom-14 tile over Lagos is 0.9 MB on the wire and 4.3 MB of protobuf
// once unzipped, and decoding it took 170 ms in Node on a desktop CPU — on a
// tablet that is half a second of frozen picture every time the aeroplane
// crosses a tile edge. Here it costs the frame nothing. buildingstream.js
// falls back to doing the same work itself if a worker cannot be started.
import { createLoader } from './buildingtiles.js';
import { serveLoader } from './tileworker.js';

serveLoader(self, createLoader());
