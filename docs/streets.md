# Streets on the ground, everywhere

Round 15 looked at ordinary airports rather than showcase ones: the approach
to the main runway at eight fields on five continents, four kilometres out
and 230 m above the field, clear sky, 2026-12-25.

| Field | Buildings | Pavement | Streets visible before |
| --- | --- | --- | --- |
| SBRP Ribeirão Preto, Brazil | streamed | 1 apron, 118 stripes | none |
| HKMO Mombasa, Kenya | streamed | 53 surfaces | none |
| VOCB Coimbatore, India | streamed | 1 apron | none |
| YBTL Townsville, Australia | streamed | 126 surfaces | none |
| CYQR Regina, Canada | few (prairie) | 2 surfaces | none |
| UTSS Samarkand, Uzbekistan | streamed | 1 apron | none |
| WADL Lombok, Indonesia | streamed | 45 surfaces | none |
| DTTJ Djerba, Tunisia | few | 32 surfaces | none |

Buildings stand and runways are drawn at all eight. What all eight share is
the ground between them: Sentinel-2 at ten metres a pixel, which from that
height is a green and brown smear with boxes on it. A street is narrower
than one pixel, so no town had any, and without streets the boxes do not
read as a town.

![Coimbatore on final, before and after](img/streets-coimbatore.jpg)

## What was built

`src/fly/groundpaint.js` (what is painted, no Cesium) and
`src/fly/groundpaintlayer.js` (the imagery layer). Test: `npm run
test:groundpaint` (offline; `-- --live` reads the tile under each of the
eight fields).

The roads and railways of OpenStreetMap, from OpenFreeMap's zoom-14 vector
tiles (OpenMapTiles schema, no key, open CORS, cached by the browser for as
long as the planet build exists), are painted at their real width into
transparent 256 px pictures and laid over the Sentinel base as one more
imagery layer. Cesium drapes it on the terrain, tiles it and throws it away
with the photograph, and sky.js turns it dark at night like every other
layer. It is not geometry: no draw calls, no clamping.

- Painted: `motorway` 11.5 m (one carriageway), `primary`/`trunk` 10.5,
  `secondary` 9, `tertiary` 7.5, `minor` 6, `service` 4, `track` 3, `rail`
  3.5. Unpaved roads in an earth colour at 0.8 of the width. Not painted:
  tunnels, ferries, piers, footpaths, roads under construction.
- Levels 14 to 16. A road narrower than a pixel is one pixel wide and
  proportionally fainter, so streets fade out with distance instead of
  becoming a mesh; under a fifth of a pixel it is left out.
- The layer sits directly above the base and below every national
  photograph, which is opaque where it exists and so covers the paint. Where
  that photograph has a hole (a censored French field, a state without a
  service, a service that is down) the streets show with the Sentinel that
  shows there.
- `?roads=0` switches it off.

## What it costs

Same eight views, after. "Texture" is what the paint layer holds on the GPU
(`ImageryLayer._imageryCache`), "tiles" the vector tiles fetched and their
decoded size; on the wire they are gzipped to about half (Mombasa's tile:
14.4 kB decoded, 8.0 kB transferred). Decoding one takes 0.5–7.5 ms.

| Field | Pictures painted | Texture | Vector tiles |
| --- | --- | --- | --- |
| SBRP | 105 | 33.6 MB | 28, 0.87 MB |
| HKMO | 100 (+42 empty) | 30.1 MB | 31, 0.84 MB |
| VOCB | 94 | 29.7 MB | 33, 1.35 MB |
| YBTL | 157 | 49.6 MB | 44, 1.03 MB |
| CYQR | 40 | 11.5 MB | 18, 0.87 MB |
| UTSS | 105 | 35.0 MB | 40, 1.41 MB |
| WADL | 139 | 43.0 MB | 32, 0.96 MB |
| DTTJ | 126 (+70 empty) | 39.1 MB | 48, 0.60 MB |

For scale: the Sentinel base holds 46–71 MB in the same views and BD ORTHO
127 MB at Chambéry. A picture with nothing on it (open country, the sea) is
no picture at all: see "Empty road tiles" below.

Three things were measured on the way and changed the design:

- **Level 17 was not worth it.** On final at Ribeirão Preto the paint held
  92 MB at level 17 and 54 MB at 16, and the two photographs could not be
  told apart. Smaller tiles do not help: at 128 px Cesium asks one level
  deeper and holds 56 MB in 650 pictures.
- **Under a national photograph it is drawn and never seen.** At Chambéry
  the first version held 72 MB of streets under BD ORTHO. Inside the
  rectangle of any layer above it the paint now stops at level 15 (Cesium
  draws a refused tile from its parent and holds nothing for it): 32 MB at
  Chambéry, and the streets are still there, softer, in the parts of a
  rectangle that have no photograph (Kent, Wallonia, Toronto, Tijuana).
- **And at the fields this simulator starts at, nothing at all.** Three
  boxes drawn well inside France and the lower forty-eight states
  (`PHOTOGRAPHED`) are skipped outright: Chambéry holds 0 MB of paint and
  209 MB of imagery in all, exactly what it held before, and the frame's
  brightness is 143.2 with and without. The boxes are conservative on
  purpose and the test names the towns just outside them.

## Empty road tiles

Round 26 looked at speed, and measured what a frame is made of at Chambéry
(`node scripts/measure-start.mjs "fly.html?start=lflb" --steady --profile`,
on the rented GPU, 2026-12-25): of 10.9 ms on the main thread, 6.9 ms is
Cesium drawing, and 5.2 ms of that is `ShaderProgram._setUniforms` — handing
each ground tile its numbers. A ground tile is given a dozen arrays per frame
with one entry per imagery texture on it, and a sampler for each.

So the question was how many textures a tile carries, and the answer at
Chambéry was 5.4 (858 on 160 tiles), where the eye sees two: Sentinel-2 and
BD ORTHO over it. The rest were this layer and the road drape of
`roaddrape.js`. Both lie under the photograph there, both knew it, and both
answered every tile with a transparent picture of one pixel. One pixel is
nothing to hold, but it is still a texture on the tile: 395 of the 858.

A tile with nothing on it is now refused instead. Cesium then looks for a
parent picture to stretch (`TileImagery.processStateMachine`), finds the
parents refused as well, and draws the tile without the layer. Every parent
is asked once, none over the network.

Chambéry on the runway, forty seconds after the start, same camera:

| | before | after |
| --- | --- | --- |
| imagery textures on the drawn ground tiles | 732–869 | 387–393 |
| per ground tile | 5.2–5.4 | 2.8 |
| texture binds per frame | 1,381 | 1,042 |
| numbers uploaded as uniforms per frame | 21,462 | 15,543 |
| ground shader programs compiled during the start | 49, 53, 63 | 36, 39 |
| main thread in `Context.draw`, per frame | 6.9 ms | 6.0 ms |

The last row is from a sampling profile of eight seconds each and is the
soft one; the counts above it are the same on every run. Frames per second
did not move on a desktop GPU (50–55 before and after; the machine is
shared and one build measured alone gives 41 and 50 ms under a four-times
slowed main thread, so no claim is made from timings). What a tablet gains
from sampling three textures per pixel of ground instead of five is not
measured: no device.

Where there are roads nothing changes, and that is most tiles around a town:
Coimbatore holds 653 textures before and 632 after, because an empty tile
under a painted one is drawn from the painted one — the same pixels as
before, from the parent's picture. Open country, the sea, and every country
with its own photograph are where the slots come back.

`npm run test:emptytiles` checks it against the installed Cesium's
own `ImageryLayer` and `TileImagery`, without a browser: no picture under a
photograph, in open country and below the coarsest level; each parent asked
once; a picture where there is a road; an empty tile under a painted one
drawn from its parent; nothing written to the console.

Not done, found on the way:

- Both layers paint the same OpenStreetMap roads from the same service at
  two zooms (14 here, 11–13 in `roadtiles.js`), one on top of the other.
  Outside the photographed countries a tile therefore carries two road
  textures, the vector tiles are fetched and decoded twice (in a worker
  since round 61, see below), and both are painted on the main thread. Which
  of the two stays is a decision about how the ground looks.
- 44 of the 63 ground shader programs of a start are compiled for a state
  the scene leaves within fifteen seconds (no water material yet, camera
  under the terrain, Cesium's own ground atmosphere before `air.js` takes
  the sky over): 2.6 of 3.3 s of compiling on the main thread.

## Road tiles off the main thread

Round 61 looked at speed again, at what a town coming into view costs the
thread that draws the frames (2026-12-28). Both road layers fetched their
vector tiles there and decoded them there: a view over a city is 20 to 40
zoom-13 tiles for the drape and as many zoom-14 ones for the paint, and each
is decoded in one piece between two frames.

Two changes, neither of which alters a pixel:

- `vectortile.js` read every layer of a tile — keys, values, a list of the
  features — and only then asked whether the layer was wanted. A tile carries
  the whole map, so most of the time for the roads of a dense zoom-14 tile
  went on its buildings and its place names. The name is now read first and
  an unwanted layer is stepped over. This is also the decoder the workers of
  the buildings, lamps, cars, trees and skyline use, so they finish sooner.
- The tiles of both road layers are fetched and decoded in one shared worker
  (`roadread.js`, `roadloader.js`, `roadworker.js`), the way the lamps and
  the cars already were. The decoded roads cross as three long arrays per
  tile and are cut back into lines as views. Where a worker cannot be had,
  or its script does not load, the same code runs in the page as before.

Twelve real tiles, the zoom-13 and the zoom-14 one over the middle of six
cities, 150 decodes each, processor time per tile in Node (the same V8 as
Chrome; `process.cpuUsage`, because the machine is shared and wall time was
noise). "In the page" is what is left there: taking the message apart and
cutting the lines.

| Tile | Size | Decode before | Decode now (worker) | In the page now |
| --- | --- | --- | --- | --- |
| Coimbatore z13 | 114 kB | 7.0 ms | 5.2 ms | 1.5 ms |
| Coimbatore z14 | 183 kB | 2.3 ms | 1.9 ms | 1.1 ms |
| Istanbul z13 | 125 kB | 5.1 ms | 5.0 ms | 1.9 ms |
| Istanbul z14 | 697 kB | 13.3 ms | 1.4 ms | 0.7 ms |
| Lagos z13 | 142 kB | 4.5 ms | 4.8 ms | 2.9 ms |
| Lagos z14 | 170 kB | 1.3 ms | 0.9 ms | 0.8 ms |
| Nairobi z13 | 136 kB | 5.6 ms | 6.2 ms | 4.0 ms |
| Nairobi z14 | 280 kB | 4.7 ms | 2.0 ms | 1.3 ms |
| São Paulo z13 | 235 kB | 9.2 ms | 9.8 ms | 4.3 ms |
| São Paulo z14 | 608 kB | 7.5 ms | 3.4 ms | 1.6 ms |
| Tokyo z13 | 292 kB | 11.5 ms | 9.8 ms | 4.9 ms |
| Tokyo z14 | 747 kB | 13.9 ms | 2.9 ms | 1.0 ms |
| all twelve | | **85.9 ms** | 53.3 ms | **26.1 ms** |

So the page's own thread does 30 % of what it did for these tiles, and the
work as a whole is 62 % of what it was. The figures are averages of a warm
loop and include the garbage collector's threads, which flatters nobody: the
first decode of a tile in a fresh page is several times the average (20 to
90 ms measured for single cold runs, before), and that one is what a visitor
got. The best of forty runs for the part left in the page is 0.3 to 0.9 ms
per zoom-13 tile. On a tablet all of it is some three or four times slower.

The decoder gives the same output as before for all twelve tiles and every
layer the simulator reads (compared by hash, lines and polygons).

Not measured: frames in a browser. The painting itself, one to three
milliseconds a canvas, is still in the page (`__fly.roads.state.paintMs`).
`npm run test:roads` checks that an unwanted layer is not read, that a tile
comes back from the message as it went in, that a source read through the
worker gives the same roads, counts and drawing as one read in the page, that
a service that is down is still asked three times and then left alone, and
that a worker whose script did not load costs no tile. `-- --live` prints
both figures per tile.

## After a dropped request

Cesium asks for a picture once. A street tile that failed left its pictures
empty for as long as that ground stayed loaded, and when it was the TileJSON
that failed (one small request, before the first tile) that was every street
in sight. Both layers now hand their vector tiles to `imageryretry.js`, which
already did this for the photograph: one failed tile is asked for again after
1, 2, 4, 8, 15 and then every 30 s, and the first answer from the service
lays the layer anew (`onBack` in `roadtiles.js` and `groundpaint.js`).
`npm run test:roads` has the rules on a clock turned by hand;
`npm run test:roads:sky` blocks the service in the real page until tiles of
both layers have failed, and looks at the ground a minute after it is back.

Nairobi (HKJK), a minute after the outage, both layers together:

| | before | after |
|---|---|---|
| pictures of streets on the ground | 0 | 46 |
| pictures given up on, though the service has them | 46 | 0 |

## Sports pitches

Round 113 (2026-12-29) drew 48 paved airfields at random, eight in each of
six regions, and counted what the map knows within about 6 km that is not
drawn. Sports pitches were at 30 of the 48 (823 of them; car parks at 31 and
bridges at 35 were the other common ones), and on the Sentinel ground a
football field is ten pixels by six of the green next to it.

The zoom-14 tile the streets are painted from already has them, in `landuse`
with class `pitch`: an outline and nothing else, not the sport and not the
surface. `src/fly/pitches.js` paints what the outline itself says, under the
roads, in the same picture:

| outline | painted as |
| --- | --- |
| a rectangle 85–125 m by 42–95 m | grass, mowing stripes of 5.5 m, outline, halfway line |
| the same, 58 m wide or more | and the centre circle and both penalty areas |
| a rectangle up to 1,400 m² | a court: made surface, outline, the line across the middle |
| a larger rectangle that is no field | grass, outline, halfway line |
| anything else, or cut by the tile's edge | a faint patch of grass |
| under 120 m² | nothing |

The fills are see-through (0.32 to 0.72), so a dirt pitch keeps the colour
the satellite saw. Lines are 1.1 m wide in the arithmetic and so one faint
pixel at level 16; at level 14 only the patch is left. No tree is planted on
a pitch any more (`treetiles.js`), which a park often has in it.

Under lying snow (half cover and up, `snow.js`) the pitches are left out: the
layer is not whitened with the photographs, because a street is ploughed, and
a green field in a white town is wrong. The pictures are then made anew once.

`npm run test:pitches -- --live`, the nine tiles round each field:

| field | pitches | full fields | with circle and boxes | small fields | courts | patch only |
| --- | --- | --- | --- | --- | --- | --- |
| Düsseldorf | 42 | 0 | 0 | 1 | 31 | 10 |
| Arcachon, France | 27 | 2 | 2 | 3 | 15 | 7 |
| San Felipe, Chile | 15 | 1 | 1 | 0 | 10 | 4 |
| Kisarazu, Japan | 12 | 0 | 0 | 1 | 8 | 3 |
| Chimoré, Bolivia | 21 | 3 | 3 | 3 | 11 | 4 |
| Nowra, Australia | 5 | 1 | 1 | 0 | 1 | 3 |
| Zomin, Uzbekistan | 6 | 3 | 3 | 1 | 2 | 0 |
| Hong Kong | 14 | 0 | 0 | 2 | 12 | 0 |
| Mombasa | 2 | 2 | 2 | 0 | 0 | 0 |
| Ribeirão Preto | 14 | 6 | 3 | 2 | 6 | 0 |
| Duluth | 1 | 0 | 0 | 0 | 1 | 0 |
| Selebi-Phikwe, Botswana | 0 | 0 | 0 | 0 | 0 | 0 |

Reading them costs 1 to 10 ms for nine tiles, in the worker, and no request:
it is the tile the streets come from. Under a national photograph the paint
is hidden like the streets are: there the photograph has its own pitches.

What it does not know: the sport (an American football field gets a halfway
line, a clay court is not red, a beach volleyball court is not sand), and
running tracks, which the tile has as class `track` (6 of 231 outlines
measured) and which are not painted.

## Known limits

- OSM's roads are where the paint is; where OSM has no streets (much of
  rural Africa and Asia) there are still none.
- One grey for asphalt everywhere. At 0.85 opacity the ground tone comes
  through, but a road in the Sahara and one in Siberia are closer in colour
  than they are in life.
- Dual carriageways mapped as one line are one carriageway wide.
- The far ground (terrain tiles coarser than level 12, more than a few
  kilometres off at approach height) carries no paint, so from cruise
  nothing changes.
- A 404 is read as the sea. OpenFreeMap's tile path carries the build date
  and is read once per page; a tab left open until that build is retired
  would stop getting streets until it is reloaded.

## Next

- The same tiles carry `landcover` (wood, grass, farmland, sand), `water`,
  `waterway` and `landuse`. Rivers and woodland edges painted the same way
  would sharpen the countryside, where there are few roads (Regina in the
  table above is the example: almost nothing to paint).
- Trees standing on the `wood` polygons, outside the baked boxes.
- A lane line on roads of `secondary` and up would need level 18.

## On a phone

A coarse pointer stops the paint at level 15 rather than 16 (`finest` in
`groundpaintlayer.js`): a quarter of the texture, on the device that has the
least of it to spare. Not yet measured on a real tablet.
