// A road tile read off the main thread: fetched and decoded in a worker, for
// the two layers that paint roads on the ground (roaddrape.js from
// roadtiles.js, groundpaintlayer.js from groundpaint.js).
//
// Both decoded their tiles where the frames are drawn. A zoom-13 tile over a
// city takes 5 to 12 ms on a desktop and a view over a city is thirty of
// them, the zoom-14 ones for the streets as many again: each a frame that is
// late, on a tablet several, all through the minute a town comes into view.
// The lamps, the cars, the buildings and the trees already read the same
// tiles in workers (tileworker.js); this is the same for the paint.
// Measured in docs/streets.md, "Road tiles off the main thread".
//
// What crosses from the worker is not the decoded tile as it is used — a few
// thousand lines, each its own small array, which the page would have to
// rebuild one by one out of the message — but three long arrays per tile
// and a short list of styles. `unpack` cuts them back into lines as views,
// without copying a point.
import { strokesOf } from './groundpaint.js';
import { decodeRoads } from './roadtiles.js';
import { promptFetch } from './steadyfetch.js';
import { readTile } from './vectortile.js';

/** Groups of lines as three arrays; `field` is what a line calls its points. */
function packGroups(groups, field) {
  let lines = 0;
  let numbers = 0;
  for (const group of groups) {
    lines += group.lines.length;
    for (const line of group.lines) numbers += line[field].length;
  }
  const points = new Float32Array(numbers);
  const ends = new Uint32Array(lines);
  const boxes = new Float64Array(lines * 4);
  let at = 0;
  let n = 0;
  const styles = groups.map(({ lines: own, ...style }) => {
    for (const line of own) {
      points.set(line[field], at);
      at += line[field].length;
      ends[n] = at;
      boxes.set(line.box, n * 4);
      n += 1;
    }
    return { ...style, count: own.length };
  });
  return { styles, points, ends, boxes };
}

function unpackGroups({ styles, points, ends, boxes }, field) {
  let n = 0;
  let at = 0;
  return styles.map(({ count, ...style }) => {
    const lines = new Array(count);
    for (let i = 0; i < count; i += 1, n += 1) {
      lines[i] = {
        [field]: points.subarray(at, ends[n]),
        box: [boxes[n * 4], boxes[n * 4 + 1], boxes[n * 4 + 2], boxes[n * 4 + 3]],
      };
      at = ends[n];
    }
    return { ...style, lines };
  });
}

// The two kinds of tile, by the layer that asks: how its bytes are decoded,
// and how the result is packed for the message and unpacked after it.
const KINDS = {
  drape: {
    decode: decodeRoads,
    pack: ({ extent, lines, groups }) => ({ extent, lines, ...packGroups(groups, 'xy') }),
    unpack: ({ extent, lines, ...packed }) => ({ extent, lines, groups: unpackGroups(packed, 'xy') }),
  },
  paint: {
    decode: strokesOf,
    pack: (groups) => packGroups(groups, 'points'),
    unpack: (packed) => unpackGroups(packed, 'points'),
  },
};

/** A decoded tile of `kind` as it is sent, and back as it is used. */
export const packRoads = (kind, decoded) => KINDS[kind].pack(decoded);
export const unpackRoads = (kind, packed) => KINDS[kind].unpack(packed);

/**
 * What the worker runs (roadworker.js), and what this thread runs in its
 * place when a worker cannot be had: `load({url, kind})` answers as
 * `readTile` does, with the decoded tile packed.
 */
export function createRoadReader({ fetchImpl = promptFetch } = {}) {
  return {
    load({ url, kind }) {
      const { decode, pack } = KINDS[kind];
      return readTile(fetchImpl, url, (bytes) => pack(decode(bytes)));
    },
  };
}

/**
 * A `read` for createRoadSource or createStrokeSource that asks `loader`
 * (see roadloader.js) and unpacks the answer.
 */
export function readVia(loader, kind) {
  const ask = (url) => loader().load({ url, kind });
  return (url) => ask(url)
    // The worker's script did not load: tileworker.js has by now switched to
    // this thread, so the same question asked once more is answered here.
    // Without it the first tiles of the flight would count as a service that
    // is down, and the roads would wait a minute.
    .catch((error) => {
      if (error?.message !== 'tile worker failed') throw error;
      return ask(url);
    })
    .then((got) => (got.decoded ? { ...got, decoded: unpackRoads(kind, got.decoded) } : got));
}
