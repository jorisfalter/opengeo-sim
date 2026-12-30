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

## Nothing drawn behind the loading screen (28 December 2026)

Cesium opens with its camera 20,000 km above the Americas, and the flight
page left it there for the whole of the loading: the start menu, the
airfield index, the runway, the flight model. Behind an opaque loading
screen the page drew the Earth from space every frame — the whole disc,
with the sea shader of `water.js` over the whole Pacific — and fetched
terrain and photographs for it. The camera was only put in the cockpit by
the first frame of the flight, so the globe did not start on the view from
there until the loading was over.

Now `main.js` turns the camera away from the Earth as soon as the scene
exists. Cesium still loads its two root tiles, which it does whatever the
camera sees (`selectTilesForRendering` in `QuadtreePrimitive`), so the
first frame of a flight has the same coarse world to fall back on as
before; nothing below them is in view, so nothing below them is fetched.
Once the line-up is known — before the stand, the flight model and the last
measurements, which take seconds — `showWorldFrom` puts the camera where
the cockpit will be, and the tiles that come down behind the loading screen
are the ones the first frame needs. The frame loop takes the camera over
from there as it always did.

`npm run measure:load` gained three things for this: `--dist <dir>` serves
another build (so a build from before a change can be measured beside the
one after it), `--menu` measures the start menu while nobody answers it, and
the report now says what was asked for before the simulator was up, terrain
tiles per level, and the coarse terrain (levels 1–6) asked for during the
loading that is nowhere near the start. Headless Chrome drawing in software
on a shared server, one run each, the build before and after back to back:

| the start menu, left open for 60 s | before | after |
|---|---|---|
| frames drawn in 20 s (`--profile 20`) | 26 (770 ms each) | 118 (170 ms each) |
| script per frame | 5.8 ms | 3.0 ms |
| longest task while the menu is up | ~1,000 ms, every frame | ~230 ms |
| JavaScript heap in use | 58–59 MB | 38 MB |
| terrain | 11 tiles, 1.20 MB (levels 0, 1, 14) | 7 tiles, 0.60 MB (levels 0, 14) |
| photographs (EOX) | 12 tiles | 4 tiles |

The level-14 tiles in both columns are the boot survey of Chambéry and
Courchevel. In software a frame takes most of a second, so in a minute the
view from space got no further than level 1. A tablet with a graphics chip
draws faster and probably got further, but that was not measured, and
neither was what its graphics chip saves on the frames themselves.

`?start=EHAM`, a first visit: before, the loading asked for the four tiles
of level 1 west of Greenwich (0.15 MB each) on one run, and on another two
of them that are nowhere near Schiphol (0.30 MB, `coarse terrain …
elsewhere` in the report); after, none. A direct start is not lighter for
it: 15.64 MB asked for before the simulator was up, and 15.79 after,
because tiles of the start now come down in that time instead. From
Chambéry (`?start=lflb`), where the loading took eleven seconds, the two
builds asked for the same 15.46 MB. The gain is at the menu. Whether the
ground is sharper when the loading screen lifts was not measured either.

`npm run test:sky` checks it twice: on the laptop, after the searches, no
terrain of levels 1 to 13 may have been fetched behind the start menu
(before: level 1 within a minute, see the table); and once the flight is up
at Chambéry, no terrain tile of levels 1 to 6 fetched so far may lie more
than 60 degrees of longitude from the start. In software the old page did not always get
past level 0 in the time these take, so a pass does not prove much on its
own; a failure does.

## A map tile that did not arrive

Houses, trees, street lamps, cars, skylines, pylons and the
ground for the windsocks are read on demand from Overture and OpenFreeMap, and
every one of those requests was made once. The first thing each layer asks for
is the list of what the service has, and a layer that does not get it takes the
service for down and rests for two minutes. So one lost packet at the start was
a town without houses, or woods without trees, for two minutes; a lost tile was
a hole for half a minute; and a request nobody ever answered kept
one of the layer's two or three places for good.

`steadyfetch.js` stands in for `fetch` in all of those readers: a connection
that fails, is cut off halfway or is silent for 30 s, and a 408 or 5xx, are
asked again after 0.4, 1.2, 3.6 and 10 s. Any other status is an answer, 429
included. When all five tries fail the layers rest as they did before, so a
service that is really down is not asked for ever.

The six built workers, asked for Kumasi (6.71 N 1.59 W) from the live services
with the very first request dropped: before, all six answered that the service
was down; now they answer with their tile after 0.5 to 2.8 s.

`npm run test:steadyfetch` drops the first request for the list, and then for
the tile, under each of the seven readers; before this all seven lost it.
Not covered: an outage of more than 15 s still ends in the two minutes' rest.

The roads painted on the ground are deliberately not asked again: Cesium
does not draw a piece of ground while one of its pictures is on its way, so
waiting 15 s for a road would take the ground with it. A road tile fails at
once and `imageryretry.js` lays it later (`docs/streets.md`). The test holds
them to one request. What they do share with the rest is a limit on silence,
8 s instead of 30 (`promptFetch`): without one, a request nobody answered was
a road tile that neither came nor failed, for as long as the page stayed open.

## The ground's programs, and the light (30 December 2026)

Cesium writes the shader for a piece of ground from what its pictures ask
for: how many there are, whether there is water, fog, and whether any of them
has a brightness, a saturation or a gamma that is not exactly 1. Each answer
is a different program, and a program is compiled and linked on the main
thread the first time something is drawn with it; nothing else is drawn
while that happens.

`sky.js` writes all three to every photograph. The brightness is 1 by clear
day and less under a deck or after sunset; the saturation and gamma are the
colour of the daylight, and 1 at night. So the light passed through "exactly
1" at the three moments a visitor is looking hardest: when the first weather
is read a few seconds into a flight, when the first cloud comes overhead, and
at dusk. Each time every ground program in use was made again, all in the
same second.

Now nothing is ever written as exactly 1: a millionth under it (`applied` in
`sky.js`) is the same colour on any screen and the same answer all day.
`steadyGround`, called from `scene.js` before the first frame, says it for
every picture there is and for each national photograph that is added later,
so the programs compiled behind the loading screen are the ones the flight
keeps.

`npm run test:groundprograms -- --page` opens Chambéry at noon, lets the
ground arrive, turns the clock twelve hours on and reads every program the
browser linked. Headless Chrome drawing in software on a busy shared server,
so the milliseconds are those of a software renderer (a graphics chip links
faster; a tablet's not by much); the counts are exact:

| ground programs linked | before | now |
|---|---|---|
| in all | 28 | **14** |
| of those, at the moment it became night | 11, in one burst of 2.7 s | **0** |
| made a second time for the light alone | 11 | 0 |
| time spent linking them | 6.4 s | 3.2 s |

What it costs: by clear day the ground's shader now does the one
multiplication it used to skip, and at night the two for the colour, per
picture and per pixel. That is what every overcast day and every daylight
hour already paid.

What it does not fix is in the same list the test prints with `--list`: the
first seconds still compile a few programs for a state that does not last
(Cesium's own ground haze until `air.js` takes the sky over, and the ground
before the fog is set), and nightfall still adds the programs of the tiles
that gain a picture, the lights of the towns (none in this run). Three of
the fourteen fewer are such first-second programs that the old run happened
to draw and the new one did not; the eleven are the light.

## A photograph nobody answered (29 December 2026)

The photograph on the ground was the one thing left that had no limit on
silence. `imageryretry.js` asks again for a tile that *failed*; a request
that is taken and never answered neither comes nor fails, and Cesium fetches
a picture with a plain XMLHttpRequest that waits as long as the browser does.
It keeps twelve requests per server, and a place is free again only when its
request ends. So twelve silent tiles were the last that server was asked for.

`npm run test:beeld:hang` opens Nairobi, where the only photograph is the
global one, leaves every request for it unanswered, and lets the server
answer again (new requests only) once the page has given up on it, or after
two minutes. In software, a frame a second:

| | before | now |
| --- | --- | --- |
| requests still out after the silence | 12, for ever | 0 |
| pieces of ground waiting for a picture | 36 | 0 |
| what is drawn meanwhile | no ground: the runway hangs in the haze | bare ground under the runway |
| requests after the server answers again | 0 in 245 s | 82 |
| pieces with the photograph on them | 0 after 245 s | 215 after 150 s |

`imagerypatience.js` gives a tile 45 s. One that is still silent then is
taken back from Cesium's queue and reported as failed, which is what
`imageryretry.js` already knows how to make good. Each tile waiting out its
own 45 s, twelve at a time, would still be minutes for a field, so the server
itself can be taken for down: four tiles that were asked after another had
gone silent (those get 15 s) and during whose wait the server said nothing to
anybody. Then everything waiting fails at once, everything asked later fails
without the server hearing of it, and the server gets one question after 30,
60 and then every 120 s until it answers. In the page above it was down
65 s
after loading, having been asked for 17 tiles.

Not the first twelve by themselves, because a server that hangs on some
tiles and answers the rest fills the queue with the ones it hangs on; with
one tile in five never answered, `npm run test:beeld` has the other four
fifths on the ground and the server never taken for down.

The national photographs get the same limit, and NAIP three times as much:
its tiles are mosaicked to order and take up to 51 s. A national tile that
was given up on is asked for again when its server answers; any other
failure there still means "not our country" and is left alone.

Whether the provider made a picture itself is read from the request: Cesium
writes the address on it the moment it takes it. It was first told by whether
the picture was there before a timer of zero, and at a frame a second PDOK's
own answers beat that timer: the server had been back for 205 s and was still
taken for down.

The limit is counted in turns of five seconds that the page really had, not
on the wall clock. A phone back from another app, or a page busy for half a
minute, would otherwise give up on tiles whose answers were waiting to be
read.

Two things pass for an answer on a national layer and are not one. Below its
floor and outside its outline the provider hands out a blank tile by itself;
that neither lays the layer again nor counts against the tiles still owed.
And a silent tile that turns out to be a 404 when it is asked for again is
settled, where it would have been asked for every 30 s for the whole visit.

`-- --national` does the same to PDOK at Groningen: down after 14 requests,
and 205 s after it answered again its photograph was on 79 pieces of ground,
with the finer tiles still arriving (software).

Not covered: the corner map draws its own tiles and has no limit.

## Which routes pass you (29 December 2026)

The other aeroplanes in the sky, and the condensation trails that are drawn
with the traffic off, come from the route table: 47,099 routes between 2,681
fields. Each time you have flown fifteen kilometres `traffic.js` asks all of
them whether the line from A to B comes within 130 km, and along which
stretch. `npm run measure:load -- "fly.html?start=EHAM" --wait 70 --profile
20` put that question at the top of the page's own script time: 590 of the
3,777 ms of script in those twenty seconds were two functions, the
great-circle interpolation and the haversine.

It was asked in latitudes and longitudes. A midpoint for every route when the
table arrived, in one piece; then, for each route whose midpoint was near
enough, up to 65 points along it, each an interpolation and a distance, some
twenty sines, cosines and arctangents a point.

On the unit sphere it is arithmetic (`lookout` and `routeWindow` in
`movements.js`). A field is a point, worked out once per table. "Within
range" is a dot product against the cosine of the range. A point a fraction f
along the arc is sin((1-f)d)·A + sin(fd)·B over sin d, so its distance to you
is two sines, with A·P and B·P worked out once per route. And most routes
never get that far: one that passes is within half its length plus the range
of its own middle, which is two square roots and no midpoint to keep.

Timed in Node (the same V8 as a Chrome tab) on a busy server, the old way
beside the new one, the same routes and the same stretch of each:

| where | routes in range | before | now |
|---|---|---|---|
| Schiphol | 1,720 | 190–280 ms | 19–47 ms |
| Chambéry | 1,784 | 165–240 ms | 17–22 ms |
| New York | 1,662 | 90–130 ms | 11–16 ms |
| Hong Kong | 1,507 | 67–145 ms | 10 ms |
| Queenstown | 11 | 5–9 ms | 3–5 ms |
| when the table arrives, in one piece | | 36–107 ms | 0 |

The scan was already cut into pieces of 3 ms a frame, or 15 % of a slow one,
so it never froze the page; it made every frame that much longer until it was
done, which over Europe on a tablet three or four times slower than this
server is several seconds out of every minute or two at jet speed. It is now
done in a tenth of the frames. The midpoints were not cut up: that was one
long task shortly after the start, a few tenths of a second on a tablet.

In the same profile afterwards neither function is among the first ten; the
frames of a software renderer on a shared server are too uneven to put a
per-frame figure beside the 590 ms.

`npm run test:traffic` (part of `test:veld`) keeps the old way beside the new
one at a hundred places: hubs, both poles, the date line, mid-ocean, sixty
places wherever the dice fall and thirty of the table's own fields. Every
route and both ends of every stretch must be the same, and the new way at
least twice as quick (it is five to six times, all places together).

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
- **The terrain's water mask.** Re:Earth sends a 256 × 256 water mask with
  every tile that has both land and water in it, and sends it uncompressed:
  64 kB more a tile (one at Chambéry is 70 kB, and 3 kB gzipped). Measured along the column of tiles over
  Schiphol, levels 0–14, it is 1.48 MB with the mask and 0.49 MB without;
  over Chambéry 1.88 against 0.90. The sea shader needs the mask, so
  dropping it is not free; leaving it off the levels a cockpit never draws
  (0–2 from anywhere below 18 km, by a rough reckoning with Cesium's own
  screen-space error and the smallest screens) is, but those are only a
  handful of tiles a visit.
- **`approximateTerrainHeights.json`** (0.10 MB compressed) is Cesium's own,
  fetched for anything clamped to the ground.
- **The index itself** is still every field on earth for a flight that will
  see forty of them. Tiles by position would make a start a few tens of
  kilobytes, but every reader of the index (`nearestAirports`,
  `searchAirports`, the dice, the traffic's destinations) is synchronous and
  assumes the world is in memory; that is a redesign and not a packing.
