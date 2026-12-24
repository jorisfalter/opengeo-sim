// The decoding of building tiles, off the main thread.
//
// A zoom-14 tile over Lagos is 0.9 MB on the wire and 4.3 MB of protobuf
// once unzipped, and decoding it took 170 ms in Node on a desktop CPU — on a
// tablet that is half a second of frozen picture every time the aeroplane
// crosses a tile edge. Here it costs the frame nothing. buildingstream.js
// falls back to doing the same work itself if a worker cannot be started.
import { createLoader } from './buildingtiles.js';

const loader = createLoader();
const inFlight = new Map();

self.onmessage = async ({ data }) => {
  if (data.abort != null) {
    inFlight.get(data.abort)?.abort();
    return;
  }
  const control = new AbortController();
  inFlight.set(data.id, control);
  try {
    const buildings = await loader.load(data, control.signal);
    self.postMessage({ id: data.id, buildings });
  } catch (error) {
    self.postMessage({ id: data.id, error: String(error?.message ?? error), fatal: Boolean(error?.fatal) });
  } finally {
    inFlight.delete(data.id);
  }
};
