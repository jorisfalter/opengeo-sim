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
| `airports/routes.json` | 1.06 MB | 0.32 MB |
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

## The ground under a large field (28 December 2026)

Any flight that begins on the ground asks OpenStreetMap for the field's
taxiways a second or two after the aeroplane is standing there, and
`field.js` lays a smoothed platform under them: a grid of heights, and beside
it a grid of distances to the nearest pavement. That second grid was worked
out by asking every cell of the field's bounding box for its distance to
every segment of taxiway — and then, because a large airport does not fit the
budget of 1,600 terrain samples at 25 m cells, asking again at 36, 53, 76 and
110 m.

At a strip that is nothing. At an airport it is the largest single piece of
work the page ever did. Counted on cached OpenStreetMap layouts, timed in Node
(the same V8 as a Chrome tab) on a busy server:

| field | segments | before, one piece | now, in all | now, longest piece |
|---|---|---|---|---|
| Frankfurt | 8,369 | 133 s | 75 ms | 6 ms |
| Schiphol | 4,602 | 64–98 s | 39–47 ms | 6 ms |
| Heathrow | 4,212 | 47 s | 31 ms | 6 ms |
| Zürich | 6,221 | 31 s | 37 ms | 6 ms |
| Geneva | 1,382 | 3.8 s | 7 ms | 6 ms |
| Aachen-Merzbrück | 287 | 0.10–0.17 s | 1 ms | 1 ms |

Schiphol is 94,000 cells of 25 m against 4,602 segments, and then four more
rounds: about 800 million distances. That server had a dozen other jobs
running, so a visitor's laptop will have been several times quicker than the
column says and a tablet not much; the ratio is what the table is for.

For that long the page drew
nothing and answered nothing, with the aeroplane on the runway and the
engines running. `npm run measure:load -- "fly.html?start=EHAM"` could not be
finished against it: the page did not answer the question the script asks
after forty seconds.

A segment of taxiway only matters to the cells within its own half-width
plus the 55 m skirt. So the grid is now filled from the pavement outwards:
each segment visits the hundred-odd cells around it and leaves its distance
where it is the smallest so far (`fieldGrid` in `field.js`). The cells, their
order and their distances are the same as before — `npm run test:approach`
keeps the old way beside the new one and compares them on three invented
aerodromes — and what is left is done six milliseconds at a time, with the
page given a turn in between, the way the airfield index is.

## The first thing on the screen (28 December 2026)

`vite-plugin-cesium` writes the engine as a plain script into the head of
every page, and a browser draws nothing until such a script has arrived and
run. So the front page — two links, 4 kB — was blank until 1.8 MB had come
down and 6 MB of script had run, for an engine it never uses, and the flight
page was blank just as long with its "Loading flight…" waiting behind it.

`scripts/lib/engine-tag.mjs` now puts the engine where it belongs at the end
of the build: deferred on a page with a program (it still runs before that
program), and on the front page only fetched, at low priority, so that the
click on a simulator finds it in the browser's cache. The build stops if the
plugin ever writes its tag differently. The visitor counter is `async`: as a
`defer` it stood in the same queue as the program, which would have waited for
a counter that did not answer.

`npm run test:firstpaint` holds the engine back at the server and looks
whether the page has been drawn; `-- --measure` prints the first paint on a
10 Mbit/s line and a processor slowed four times. What it does not change:
the start menu is part of the program and still comes after the engine.

| first paint, three runs each | before | now |
|---|---|---|
| front page | 6.0, 6.9, 7.8 s | **0.26, 0.26, 0.28 s** |
| `fly.html` | 2.7, 2.8, 6.4 s | **0.32, 0.32, 0.36 s** |

Headless Chrome drawing in software on a busy server, so the seconds of the
"before" column are rough; the engine being in it or not is what differs.

## Still on the list

- **The start menu before the engine**: it needs none of Cesium itself, but it
  is in the same bundle. As an entry of its own it could be answered while
  the engine is still coming down.
- **The engine**: `Cesium.js` is 1.79 MB compressed and no world is drawn
  before it. A build with only the modules this page uses is a decision about the
  build, not a change inside it.
- **The star field** (0.87 MB, already compressed) on a daytime flight.
- **`routes.json`** (0.33 MB compressed) is fetched whole for the one field
  you are at; per-field or per-region files would make it tens of kilobytes.
- **`approximateTerrainHeights.json`** (0.10 MB compressed) is Cesium's own,
  fetched for anything clamped to the ground.
- **The index itself** is still every field on earth for a flight that will
  see forty of them. Tiles by position would make a start a few tens of
  kilobytes, but every reader of the index (`nearestAirports`,
  `searchAirports`, the dice, the traffic's destinations) is synchronous and
  assumes the world is in memory; that is a redesign and not a packing.
