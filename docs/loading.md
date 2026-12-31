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
first seconds still compiled a few programs for a state that does not last
(Cesium's own ground haze until `air.js` takes the sky over, and the ground
before the fog is set; see the next section), and nightfall still adds the programs of the tiles
that gain a picture, the lights of the towns (none in this run). Three of
the fourteen fewer are such first-second programs that the old run happened
to draw and the new one did not; the eleven are the light.

## The ground's programs, and the first seconds (30 December 2026)

Three more answers go into every ground program, and each of them changed
once in the first seconds of a flight. A change is every ground program in
use made again.

- **Cesium's own haze on the ground** (`showGroundAtmosphere`) was on until
  `air.js` had compiled and took the sky over, and off from then on. It is
  off from the start now, with or without `air`. Nothing is lost with it:
  on a tile with fog the shader takes the fog branch and never reaches the
  haze, and on a tile without fog the haze is mixed in by a factor that is
  zero until the camera is 3,600 km up (`lightingFadeOutDistance`). What it
  did cost, on a browser where `air` cannot run, was the scattering worked
  out per vertex on every near tile for a colour that was then multiplied
  by zero.
- **Whether the fog has a colour of its own** (`COLOR_CORRECT`): no while the
  globe's three atmosphere shifts are zero, which they are until the first
  weather is read; yes from then on, by day and by night. The brightness
  shift is now never written nearer to zero than a millionth (`shifted` in
  `sky.js`), so the answer is yes from the first frame.
- **The sea** is a material on the whole globe (`water.js`), and it was laid
  when the sky was made — after the start had been found, the runway
  measured and the flight model loaded, with the first tiles already drawn
  behind the loading screen. `main.js` lays it before the first frame
  (`laySea`), and `createSky` picks the same one up.

`npm run test:groundprograms` holds Cesium to the first point (the two
distances, and the lay-out of the shader that was read) and the page to all
three; with `-- --page` it fails if one ground program is linked with the
haze on it, without the sea, or with fog and no colour.

The same run as above, Chambéry at noon and then night, the build before and
the build after, once in a window of 1024 × 640 and once in one of 400 × 250
(which software draws several times faster, so more frames fall in the first
seconds):

| ground programs linked | before | now |
|---|---|---|
| for a state of the first seconds only, 1024 × 640 | 2 of 15 (161 ms of 2.9 s) | **0 of 14** |
| the same, 400 × 250 | 2 of 21 (154 ms of 3.6 s) | **0 of 19** |

That is less than the 44 of 63 that stood on the list for this since 25
December. Most of those went when the camera stopped looking at the Earth
behind the loading screen (above): there is now one kind of tile on the screen when
the sea arrives, and one more before `air` is ready. A device that draws
sixty frames a second and has its tiles sooner will have had more of them
than a software renderer; how many was not measured. What is certain is the
other half: none of the three can change during a flight any more, so none
of them can cost a burst of compiling later.

What is left in the list `--list` prints is not waste but variety: a program
per number of pictures on a tile (2 to 6, and 12), times fog or not, times
water or not, times inside the hole of a baked airfield or not. Each is
linked the first time a tile needs it, 35 to 430 ms apiece in software, and
they come in bursts of five to seven when the ground of the start arrives.
That is the next thing to look at; it needs fewer kinds of tile, not fewer
changes of mind.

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

## The finest ground, without its picture of the water (30 December 2026)

The terrain server sends two things in a tile: the shape of the ground, and a
picture of where the water is, which `water.js` draws the sea from. The
picture is 256 × 256 points of one byte and it is sent as it is, 65,536
bytes, unless the tile is all land or all sea. Nothing on the way compresses
it. The shape is the small part:

| a tile of level 14 | with the picture | the ground alone |
|---|---|---|
| Schiphol | 69 kB | 3.5 kB |
| Amsterdam | 75 kB | 9.7 kB |
| east of Munich | 73 kB | 7.3 kB |
| Nice | 81 kB | 15 kB |

Level 14 is the finest there is, and it is what the page asks for most: the
ground under a low aeroplane, and every height that is measured — the patch
under the wheels, the platform of the field, the feet of lamps and towers —
which never looks at the picture at all.

The picture one level up covers four of these tiles and is the same water at
half the sharpness. So `leanterrain.js` asks for level 14 without it and
hands each tile its quarter of its parent's, 128 × 128. That is one picture
for four tiles, and usually no extra request: Cesium fetches the parent on
its way down, and the look-ahead asks for level 13 ahead of the aeroplane.
A quarter that is all land or all water becomes the single byte the server
itself would have sent. A tile does not wait more than ten seconds for its
parent; without one Cesium draws the water of the nearest tile above it,
which is what it does for any tile that has none.

Which request carries the picture depends on the level and on nothing else,
because the server does not say `Vary: Accept`: a browser's cache and the
tile cupboard of `public/sw.js` answer by address alone. A tile of level 14
that a returning visitor still has with its own picture keeps it.

`npm run test:leanterrain:sky` flies low over Amsterdam, where every
tile has canals in it, in headless Chrome, and reads what was asked and what
the globe holds; `-- --full` is the same page with `?water=full`, the old
way. One run each, back to back:

| low over Amsterdam, first 70 s | before | now |
|---|---|---|
| level 14, 96 tiles | 7.24 MB, 75 kB each | **1.01 MB, 10.5 kB each** |
| coarser levels, 67–68 tiles | 5.72 MB | 5.81 MB |
| all terrain | 12.95 MB | **6.82 MB** |
| water mask on a level-14 tile the globe holds | 256 × 256, its own | 128 × 128, of its parent |

And `npm run measure:load -- "fly.html?start=EHAM"`, a first visit standing
on the runway, 40 s. Software drawing on a shared server, so the number of
tiles differs from run to run; two runs each:

| `?start=EHAM` | before | now |
|---|---|---|
| terrain | 7.74 MB in 148 tiles, 5.11 MB in 124 | **4.25 MB in 158, 3.44 MB in 121** |
| everything received | 26.00 MB, 23.24 MB | 22.45 MB, 21.68 MB |

What it costs is the sharpness of the shoreline right under the aeroplane:
a point of the picture is ten metres there instead of five (north to south;
six instead of three across, at Amsterdam's latitude). `node
scripts/test-leanterrain.mjs --live` lays the parent's quarter, enlarged the
way a graphics chip does it, over the tile's own picture at seven places: the
two differ in 0.2 % of the points at Nice, Munich and the Lac du Bourget, 1 %
at Schiphol and 2.7–3.5 % in the canals of Amsterdam and Venice, all of it on
the edge of water. The photograph underneath is not touched. What was not
done is look at it: the judgement of the picture is Joris's, with
`?water=full` to lay the old one beside it — in a private window of its own,
because a tile already in the browser's cache comes back the way it was
first asked for.

The memory follows: a level-14 tile keeps 16 kB of water on the graphics
card instead of 64 kB, or nothing. `measure:load` now prints the masks on the
ground in memory per level.

What is left is in the second row: every coarser tile still brings its 64 kB.
The same trick one level further (12 from 11, 10 from 9) would take half of
that as well, for the same halving of the shoreline further out.

## An apron full of aeroplanes (31 December 2026)

Every aeroplane of the field's traffic was drawn one paint at a time: fuselage,
belly, fin, glass, metal, engines, fan, struts, tyres, shadow. Ten draw calls
for a jet and twelve for a turboprop, and a busy airport shows up to thirty
aeroplanes that move and sixty that stand (twelve and twelve on a touch
screen). Each of those calls is a command that Cesium updates, sorts and hands
to the graphics driver in every frame, on the main thread.

`scripts/lib/craft-glb.mjs`, which now writes the models for `build:liners`
and `build-light.mjs`, puts everything solid in a node into one primitive.
The base colour is in the vertices and the shine (metallic, roughness) in a
strip of eight pixels, so the shader is given the numbers it had from the
materials. The gear, the shadow and the propellers are still nodes of their
own, because they are shown and hidden. It also writes each corner once: the
grids the shapes are made of wrote it up to four times.

| | before | now |
|---|---|---|
| draw calls, a jet or a light aircraft | 10 | **3** |
| draw calls, a turboprop | 12 | **5** |
| a jet's file, and what each airline in sight holds | 312 kB | **187 kB** |
| the same, compressed | 76 kB | 60 kB |
| a turboprop's file | 235 kB | 148 kB |
| a light aircraft's file | 81 kB | 53 kB |

`npm run measure:apron -- --against <the old models>` puts rows of them on a
bare globe the way `tower.js` does and times whole frames on the main thread.
Headless Chrome on a busy shared server, medians; three runs, because the time
depends on what else that server does:

| | draw calls | main thread, a frame |
|---|---|---|
| 20 aeroplanes, before | 200 | 9.1, 10.4, 15.0 ms |
| 20 aeroplanes, now | **76** | **6.3, 7.9, 8.3 ms** |
| 80 aeroplanes, before | 812 | 22.4, 29.1, 29.9 ms |
| 80 aeroplanes, now | **268** | **11.9, 15.9, 20.1 ms** |

A third to nearly a half less with 80 of them, in every run. What a tablet
gains was not measured; its processor is slower and it shows 24 at most.

The picture is the same one. All 70,216 triangles of the sixteen files have
the corners, normals, colours and paint they had, and the same script takes
each kind from five sides in both sets: of 187,035 pixels of aeroplane not one
is more than 2 of 255 different. It takes the old set twice as well, which
must differ by nothing, and waits until each picture stands still: on a page
just opened the light is still being worked out, and a first version that did
not wait saw a difference that was the page's and not the models'.

`node scripts/test-liveries.mjs` (in `test:veld`) holds the files to those
calls and every vertex to the shine of its paint.

## The sky, from the first moments (31 December 2026)

The sky, the haze and the clouds are drawn by `air.js`, and it cuts its clouds
from a cube of noise, 64 × 64 × 64, that the page makes itself
(`cloudnoise.js`). Until that cube is there the sky is Cesium's own, with no
such clouds. The page began to make it when the sky was made: the last thing
before the cockpit appears. From there it went a slice at a time, at least
9 ms, and then a turn for the rest. Once the flight runs, that comes down to
about one slice a frame, 64 of them, in exactly the seconds when houses,
trees and traffic want the thread as well.

Two changes, and the cube is the same one to the byte:

- **It is made by a worker** (`noiseworker.js`), which `main.js` starts as the
  page opens, beside the flight model. The worker is 2.8 kB. If it cannot
  start, breaks, or says nothing for ten seconds, the page makes the cube
  itself in pieces, as before.
- **A quarter to a third of the arithmetic.** Every voxel looked up its 27
  neighbouring cells three times over and worked out all three distances to
  each. Voxels in one cell share those neighbours, and a row of them shares
  the distance in two of the three directions.

| | before | now |
|---|---|---|
| making the cube, in Node on a busy server | 1,060–1,080 ms | 300–380 ms |
| of that on the page's own thread | all of it | **0** |
| the cube is on the graphics card, after the cockpit appears | 14.4, 14.6 s | **0.0 s** |
| our own sky takes over from Cesium's, after the cockpit appears | 14.6, 14.9 s | **1.3 s** |
| the cockpit appears, medians of three | 5.6 s | 4.9 s |

The last three rows are `?start=EHAM` in headless Chrome on a line of
20 Mbit/s, window 400 × 250, with the drawing calls left out and the renderer's
name hidden, because in software the page makes the cube in one go. That
machine still managed only about three frames a second, and the old way
waited for frames: the seconds in the "before" column are long for that
reason, and a device that draws thirty a second will have waited a few seconds
and not fourteen. How many on a tablet was not measured. What is left of the
1.3 s is the shader being compiled. The cockpit itself is not claimed to come
sooner: the runs overlap (4.9–6.3 s and 4.8–6.1 s).

`npm run test:lucht` holds the cube to the checksum of the old one, runs the
worker file, and takes the worker away in three ways.

## Still on the list

- **The ground under a start**: the wind, the spot, the patch round it and the
  heights along the runways are asked for one after another, and the last
  three need nothing from each other. Tried, asked for together: at Denver
  and Hong Kong the wait after the wind went from 0.25–0.55 s to 0.1 s, and
  once from 2.3 s when the terrain server had nothing ready.

- **The start menu before the engine**: it needs none of Cesium itself, but it
  is in the same bundle. As an entry of its own it could be answered while
  the engine is still coming down.
- **The engine**: `Cesium.js` is 1.79 MB compressed and no world is drawn
  before it. A build with only the modules this page uses is a decision about the
  build, not a change inside it.
- **The star field** (0.87 MB, already compressed) on a daytime flight.
- **`routes.json`** (0.33 MB compressed) is fetched whole for the one field
  you are at; per-field or per-region files would make it tens of kilobytes.
- **The terrain's water mask, below the finest level.** Level 14 no longer
  brings it (above); every coarser tile with both land and water in it still
  does, 64 kB a tile and 5.8 MB in the first minute over Amsterdam. Every
  other level could borrow its parent's the same way.
- **`approximateTerrainHeights.json`** (0.10 MB compressed) is Cesium's own,
  fetched for anything clamped to the ground.
- **The index itself** is still every field on earth for a flight that will
  see forty of them. Tiles by position would make a start a few tens of
  kilobytes, but every reader of the index (`nearestAirports`,
  `searchAirports`, the dice, the traffic's destinations) is synchronous and
  assumes the world is in memory; that is a redesign and not a packing.
