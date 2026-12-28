# What a visit costs

Bytes over the wire, time on the main thread, memory. The numbers, and the
tool that prints them.

```sh
npm run build
npm run measure:load -- "fly.html?start=EHAM"               # a first visit, 40 s
npm run measure:load -- "fly.html?start=LFLB" --wait 60 --cpu 4
npm run measure:load -- "fly.html?start=EHAM" --profile 20  # script time per frame
```

`scripts/measure-load.mjs` opens the page in a fresh profile — a first visit,
nothing cached, the tile cupboard of `public/sw.js` kept out of the way — and
prints what was received per kind of thing, per host and per file, when the
simulator was up, how long the main thread was blocked, and the heap.
`--cpu 4` slows the processor four times; `--profile 20` samples the main
thread and says where the script time of a frame goes.

Two things it cannot say. `dist/` is served uncompressed, so our own files are
counted at full size: the `gzip` figure beside each is what travels from a
real server. And on a machine without a graphics card the drawing is done in
software, so "simulator up after" and the blocked time are those of the
software renderer and of whatever else that machine is doing; they are only
worth comparing between two runs made one after the other. The bytes are
exact either way.

## A first visit to Schiphol (26 December 2026)

`fly.html?start=EHAM`, forty seconds, our own files:

| | size | compressed |
|---|---|---|
| `cesium/Cesium.js` | 6.08 MB | 1.79 MB |
| `airports/index.json` | 4.30 MB | 1.50 MB |
| `fdm/wasm/jsbsim_wasm.wasm` | 1.59 MB | 0.49 MB |
| `airports/routes.json` | 1.14 MB | 0.33 MB |
| the star field, six faces | 0.87 MB | 0.87 MB |
| `assets/fly-*.js` | 0.51 MB | 0.20 MB |
| `airports/runwayfixes.json` | 0.43 MB | 0.17 MB |
| `cesium/Assets/approximateTerrainHeights.json` | 0.30 MB | 0.10 MB |

The airfield index was the second largest thing on the list, a quarter of
everything of ours a first visit downloads, and it is not a background
download: the start menu rolls its dice from it, a start by ident cannot place
the aeroplane without it, and the search box has nothing to show until it is
there. So it comes down in the same seconds as the engine.

It was also one `JSON.parse` of 4.3 MB followed by one loop that turns 29,460
rows into fields. Timed in Node, which is the same V8 a Chrome tab runs:
**323–374 ms in one piece**, during which a page draws nothing and answers no
touch. From Chambéry that piece lands "once you are flying", which is to say
as a frozen frame in the first minute of the flight.

## The index, packed

`scripts/pack-airports.mjs` writes `public/airports/index.pack.json` from
`index.json` before every build and every `npm run dev`, and
`src/fly/airports.js` asks for that one first. `index.json` is untouched: the
scripts and the tests read it, and it is what a copy of the site without the
packed file falls back to.

Same rows, written the way a compressor likes them:

- a column per line instead of a row per field;
- coordinates as whole hundred-thousandths of a degree, a runway's ends as
  offsets from its field (`-283` instead of `52.30577`);
- the high end's number left out where it is the low end's turned round
  (34,454 runways of 34,829);
- threshold elevations as differences from the field's.

| | `index.json` | `index.pack.json` |
|---|---|---|
| on disk | 4.30 MB | 2.94 MB |
| gzip | 1.50 MB | **0.98 MB** |
| brotli | 1.20 MB | 0.83 MB |
| longest piece of work on the main thread | 323–374 ms | **≤ 18 ms** |
| the whole of it, start to finish | 323–374 ms | 450–520 ms |

Nothing is rounded. The packer unpacks its own output and stops the build if
one value of one row comes back different; that is how the row with half a
runway end (BR-2809: a latitude and no longitude) was found before it was
shipped as a zero.

Chunking the file — a few hundred fields per line, each line complete in
itself — was tried first and compresses worse, 1.09–1.16 MB, because a column
that restarts every 512 fields never gets long enough for the compressor to
learn it. One column per line keeps the whole-file figure and still gives
twenty places to stop while parsing; the rows after that are built until six
milliseconds have gone and then the page gets a turn. The turn is a
`MessageChannel` message and not a timer, because a timer in a tab that is
not in front fires once a second.

The last line of the table is the price: the same work now shares the thread
with the frames it used to hold up, so the index is there a little later and
nothing stops while it arrives.

The 18 ms is the one column that is a list of lists; the rest are 6 to 15.
What it does not fix: `runwayfixes.json` is still one parse of 0.43 MB, 20–35
ms in Node. It was not part of the long piece before and it is not now.

`npm run test:data` packs the real index and checks that every row comes
back, that it is at most 70 % of the plain one compressed, that the loader
never holds the thread longer than its slice, and that a site without the
packed file, with a front page in its place, or with half of it, still gets
all 29,460 fields from `index.json` — while a server that cannot be reached
is not then asked for the larger file as well.

## Still on the list

- **The engine**: `Cesium.js` is 1.79 MB compressed and nothing draws before
  it. A build with only the modules this page uses is a decision about the
  build, not a change inside it.
- **The star field** (0.87 MB, already compressed) on a daytime flight.
- **`routes.json`** (0.33 MB compressed) is fetched whole for the one field
  you are at; per-field or per-region files would make it tens of kilobytes.
- **`approximateTerrainHeights.json`** (0.10 MB compressed) is Cesium's own,
  fetched for anything clamped to the ground.
- **The ground under a large field** (`field.js`): every point of the grid is
  measured against every taxiway segment in one piece. In the profile of a
  start at Schiphol it was the largest thing of ours after the shaders, some
  0.4 s in the software renderer; not yet measured on a real device.
- **The index itself** is still every field on earth for a flight that will
  see forty of them. Tiles by position would make a start a few tens of
  kilobytes, but every reader of the index (`nearestAirports`,
  `searchAirports`, the dice, the traffic's destinations) is synchronous and
  assumes the world is in memory; that is a redesign and not a packing.
