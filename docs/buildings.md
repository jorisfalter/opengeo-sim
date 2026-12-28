# Buildings everywhere

Until 2026-12-24 a town had buildings only where somebody had baked a box
(`scripts/build-scenery.mjs`, 1.5–2 MB per town, 33 boxes) or where PDOK
streams the Netherlands. Everywhere else the ground was flat. Baking does not
scale — thirty fields is tens of megabytes, the world is not a number — so
outside the boxes the buildings are now streamed on demand from an open
global archive, tiled around the aeroplane.

Code: `src/fly/vectortile.js` (PMTiles and vector-tile readers),
`src/fly/buildingtiles.js` (which tiles, what is in one),
`src/fly/buildingworker.js` (decoding off the main thread),
`src/fly/roofcolour.js` (each roof's colour, from the photograph under it),
`src/fly/buildingstream.js` (Cesium). Tests: `npm run test:buildings`
(offline, add `-- --live` for the real archive) and
`npm run test:buildings:sky` (the page, six cities, needs network).

## What was compared

Measured 2026-12-24: the same 3 × 3 block of zoom-14 tiles (about 7 km
across) at each place, from both tile services, plus one Overpass request
for reference. "Bytes" is what crosses the wire.

| Place | Overture buildings | OSM (OpenFreeMap) |
| --- | --- | --- |
| Lagos | 131,716 footprints, 8.1 MB | 98,775, 1.0 MB |
| Nairobi | 84,101, 5.5 MB | 57,382, 1.4 MB |
| outskirts of Kumasi | **21,499**, 1.3 MB | **2,081**, 0.07 MB |
| São Paulo | 111,204, 8.6 MB | 105,973, 3.0 MB |
| Tokyo | 69,410, 5.1 MB | 69,077, 3.9 MB |
| Reykjavík | 7,384, 0.56 MB | 7,378, 0.52 MB |
| Gap (Hautes-Alpes) | 14,845, 1.1 MB | 13,831, 0.50 MB |

Heights are the same in both, because both take them from OSM: 93 % of São
Paulo carries one, 13 % of Tokyo, 0–2 % of Lagos, Nairobi and Kumasi. Where
there is none, both are guessing.

- **Overture Maps buildings**, one PMTiles archive
  (`tiles.overturemaps.org/<release>/buildings.pmtiles`, 181 GB, zoom 0–14),
  range requests, `Access-Control-Allow-Origin: *`, ODbL. It merges OSM with
  Google Open Buildings and Microsoft's machine-traced footprints, which is
  why it has 33–47 % more in Lagos and Nairobi and ten times more around
  Kumasi, where OSM has hardly been mapped. It costs 2–8× the bytes of
  OpenFreeMap in a city, mostly per-building identifiers and source strings
  that we throw away. Only the last two monthly releases stay online (older
  ones answer 410), so the archive is found from the STAC release list at
  start-up, never written down.
- **OpenFreeMap** (OpenMapTiles schema), zoom-14 vector tiles, CORS open, no
  key, OSM only. Compact and fast (40–100 ms a tile), but the tile carries
  every layer — roads, landuse, names — and the buildings are only what OSM
  has, which in most of Africa and much of Asia and South America is a
  fraction.
- **Overpass** per area, which is what the bake uses. Not an option in the
  browser. Asked once for the buildings of the one zoom-14 tile over Lagos
  (2.4 km square): overpass-api.de answered 502 in 0.3 s, the
  private.coffee mirror 504 after 58 s, and it would have been megabytes of
  JSON from a shared public server if it had answered. A few users would
  hit its rate limits; a bake can wait for it, a flight cannot.

So Overture, because the point is *everywhere*, and everywhere is where OSM
is thinnest. The bytes are bounded by the caps below rather than avoided.

## How it is drawn

A zoom-13 tile is a *cell*. Within 1.5 km of the aeroplane a cell is drawn
from its four zoom-14 children: every footprint with its height, cut to the
2,000 largest by volume per tile (the bake's rule). Out to 6.5 km a cell is
drawn from its own zoom-13 tile, which Overture thins to the larger
footprints and strips of heights: about a tenth of the bytes, and the massing
a town has at five to ten kilometres. A cell swaps level only when the whole
of the new level is built, and hides the old one in the same frame, so a
building never stands twice; footprints that cross a tile edge are cut on
the edge, so the halves meet without overlapping.

Bounds, desktop / touch screen: 40 / 24 cells, 2,000 / 800 buildings per near
tile, 700 / 250 per far tile, 6.5 / 4.5 km reach. Three requests in flight,
nearest first, aborted when no longer wanted; a failed tile is asked again
after 30 s; if no archive answers at all the stream stops and says so once.
Each tile is one `Primitive`, so one draw call. Decoding (170 ms for the
densest Lagos tile in Node) is in a worker.

Baked boxes keep priority: no streamed building has its centroid inside a
registered box (unless that box failed to load), nor inside the Netherlands
while PDOK streams it. The Netherlands is a coarse outline drawn a kilometre
or two outside the border, not the NETHERLANDS rectangle, which holds
Brussels and Cologne.

Ground: each tile samples the terrain on a 9 × 9 lattice and a building
stands on the interpolated height, with its walls carried down to the lowest
corner of its lattice square, so on a slope it is buried rather than
floating.

## Standing on the ground

`npm run test:footing` asks the most detailed terrain under a sample of the
buildings standing near the aeroplane and compares it with the ground each
was given and the bottom of its walls. A building whose wall bottom is more
than 0.5 m over the terrain floats; one whose ground is more than 4 m under
it is sunk. Floating has to stay under 3 % per place; sunk under 3 % for a
baked box and 6 % for streamed tiles.

Baked boxes used to be lifted by one number for the whole world, the datum
of the field the flight started at. Start at Chambéry (+49.5 m) and every
building in Los Angeles (geoid about −35 m) stood 85 m in the air; the same
happened after any jump in the menu, and in randomlander after every
landing. Each box now measures its own offset when it loads: the median of
terrain minus baked ground at nine buildings spread over the box (up to
nine terrain tiles, cached for a month, mostly the ones the globe draws
there anyway). If the terrain does not answer within 8 s the box is built
on the start datum, as before. Walls go 4 m into the ground instead of
1.5 m, which hides the few metres the two DEMs still disagree by.

Measured by the author on 2026-12-24 (SwiftShader), ground minus terrain,
median and p90, floating, sunk:

| Place | Before | After |
| --- | --- | --- |
| Los Angeles, flight begun at Chambéry | +85.2 m, 85.9 m, 100 %, 0 % | −0.1 m, 2.0 m, 0.3 %, 2.3 % |
| Chambéry | −0.6 m, 1.1 m, 0.7 %, 0.3 % | −0.1 m, 1.0 m, 0 %, 0 % |
| Courchevel | −3.7 m, 4.7 m, 0 %, 32.0 % | +0.4 m, 1.6 m, 0 %, 0 % |

Rerun at review (2026-12-27, after the rebase on #122): Los Angeles −0.1 m,
1.4 m, 0 %, 0 %; Chambéry −0.1 m, 1.0 m, 0 %, 0.5 %; Courchevel +0.4 m,
1.7 m, 1.5 %, 0 %.

Streamed tiles keep the lattice above, with each building measured on its
own where a square falls more than 8 m (#121). Measured at review
(2026-12-27): Lagos p90 1.8 m, 0 % floating, 1.0 % sunk; Gap p90 0.3 m, 0 %,
0 %; Genova, the steepest, p90 0.1 m, 0 %, 0 %.

## Not on the taxiway

Overture fills in what OpenStreetMap lacks with outlines traced by machine from
photographs (`@geometry_source` Google or Microsoft), and those see buildings in
parked aeroplanes, jet bridges and markings. On the pavement of an airfield:
Fuerteventura 45, Lanzarote 13, Johannesburg 193, Bangkok 161, Palma and Faro
none (2026-12-28). Once a field's pavement is known, a traced outline on a
runway or taxiway is taken away, and on an apron when it is smaller than
1,500 m². An outline somebody drew by hand stays. `npm run test:buildings`.

## Numbers in the browser

`npm run test:buildings:sky`, 2026-12-24, headless Chrome on SwiftShader on a
shared, busy server, flying at 160 kt about 500 m up. "Up" is the moment
the cell underneath stood at full detail and nothing was in flight.

| Place | Buildings standing | Tiles | Up after |
| --- | --- | --- | --- |
| Lagos | 12,000 | 6 | 20 s |
| Nairobi | 16,000 | 8 | 24 s |
| São Paulo | 24,700 | 13 | 26 s |
| Tokyo | 15,530 | 11 | 28 s |
| Reykjavík | 3,220–4,190 | 4–7 | 15–23 s |
| Gap | 11,443 | 16 | 28 s |

Left to settle, Lagos reached 29,663 buildings in 22 tiles (4 near cells
and 9 far ones) with no failures. The JS heap on a fresh page with the
stream up was 88 MB at Gap and 71 MB at Reykjavík; figures taken after
several navigations in one tab include the previous pages and say nothing.
Over Brooklyn the baked box is built, 10,154 streamed buildings stand
around it and none inside it; with `?buildings=0` nothing is fetched.

## Roofs in the colour of the place

Round 29 (2026-12-25) looked at ordinary fields again — Kumasi, Chiang Mai,
Córdoba (Argentina) on final, three kilometres out and 250 m up — and what
they shared this time was the buildings themselves. Every streamed building
took one of ten greys chosen for an Alpine town (`PALETTE` in `facade.js`),
and the roof shader then greyed that by half again. So Kumasi, whose roofs
are rusted sheet, and Chiang Mai, whose roofs are red tile and blue steel,
were the same concrete town, standing on a photograph that shows the
difference.

The photograph is where the colour is read from. `src/fly/roofcolour.js`:
when a building tile has been decoded, the tile of the Sentinel-2 base with
the same z/x/y is fetched (in the worker, with the buildings), and each
building takes the colour under its own middle, averaged over its own size.
Ten metres a pixel is about a pixel a house. Three corrections, each for
something seen in a photograph of the result:

- **Green is not believed.** A house under trees reads as trees, and at
  Indore and Rockhampton almost every sample leaned olive. A sample is pulled
  toward the mean of the tile's roofs that are not green (large roofs
  counting most), and what green is left is taken out, a little past neutral (held exactly at the line, Chiang Mai was khaki).
- **Lifted 12 % and 15 % more saturated**, because a pixel is the roof mixed
  with the yard. At the first try (22 % and 30 %) Kumasi was butter yellow.
- **Each building a few per cent lighter or darker** by its position, so a
  terrace sharing one pixel is not one slab.

The roof is drawn in that colour; the walls are a light render with 30 % of
the roof in it, since nobody photographed the walls. A read colour is told
from a palette one by its alpha (0.5), which the opaque appearance does not
otherwise use, so the baked boxes — palette, alpha 1 — are drawn exactly as
before. `?roofs=0` gives every building the palette again.

Measured on the real tiles (the zoom-14 tile over the centre of each town,
2,000 largest buildings; the palette's mean is 152, 146, 136 everywhere):

| Town | Mean roof, RGB | Saturation | Photograph |
| --- | --- | --- | --- |
| Kumasi | 146, 128, 94 | 0.36 | 12.6 kB |
| Mombasa | 136, 129, 110 | 0.21 | 13.7 kB |
| Chiang Mai | 143, 135, 109 | 0.24 | 14.9 kB |
| Indore | 134, 128, 105 | 0.21 | 14.6 kB |
| Córdoba (AR) | 182, 172, 142 | 0.23 | 19.1 kB |
| Cusco | 163, 130, 92 | 0.45 | 17.5 kB |
| Belgrade | 133, 124, 97 | 0.28 | 10.9 kB |
| Rockhampton | 208, 202, 180 | 0.14 | 19.3 kB |
| Guadalajara | 188, 162, 131 | 0.32 | 19.8 kB |
| Regina | 135, 125, 93 | 0.32 | 11.8 kB |
| Samarkand | 165, 146, 113 | 0.32 | 15.5 kB |
| Reykjavík | 96, 90, 77 | 0.21 | 9.0 kB |

What it costs: one JPEG of 9–26 kB per building tile that has buildings on
it (none for the sea, a field, or a tile inside a baked box), against the
70 kB–0.9 MB of the building tile itself; it is the URL the globe draws, so
near the aeroplane it is usually in the browser's cache already. No extra
geometry, texture or draw call: the colour was already a per-building
attribute. A photograph that does not arrive within 8 s, or a browser
without `OffscreenCanvas`, leaves that tile in the palette.

Limits:

- A zoom-13 (far) tile is read from the zoom-13 photograph, 19 m a pixel,
  so a building can shift tone a little when its cell swaps to full detail
  at 1.5 km.
- Under a national orthophoto the colour still comes from Sentinel-2, not
  from the photograph on the ground there. It is the same roof, so it
  matches in hue, less so in brightness.
- The baked boxes and PDOK's Netherlands keep their own colours.
- The layer read is `s2cloudless-2020`, the one the globe draws. EOX
  publishes the 2018-and-later editions under CC BY-NC-SA 4.0, not CC BY 4.0
  as `ATTRIBUTION.md` and the on-screen credit say (only 2016 and 2017 are
  CC BY). That predates this and is Joris's to settle; if the base layer
  changes, `photoUrl` in `roofcolour.js` must change with it, and
  `npm run test:buildings` fails until it does.

## Sloping roofs

Until 2026-12-28 every building outside the Netherlands was its footprint
pulled straight up: a flat top on every house on earth, baked towns included.
`src/fly/roofs.js` works out a roof from the footprint (in the tile worker for
the stream), `src/fly/roofmesh.js` draws them. `?slopes=0` takes them off.

- **What is a house.** 3.5 to 17 m wide across the ridge, at most 650 m² and
  15 m tall, not a garage, hangar or office. Not one the tile's edge runs
  through, and only in the near ring (zoom 14): the far ring keeps its boxes.
- **Which shape.** `roof_shape` where Overture has it (from OSM; most tiles
  have none). Otherwise a gable along the longer side, and four slopes for
  two in five of the plain rectangles. A footprint that fills less than 80 %
  of its rectangle is cut into two wings, or stays flat if that does not
  work out. Over 90 % the roof is the rectangle itself.
- **How high.** The ridge is at the height the building had, so nothing grew;
  the walls came down to the eaves, and the lit windows with them.
- **Where.** A table of regions (`REGIONS`) says what share of houses slopes:
  92 % by default, 7 % in North Africa and Arabia, 10 % in Mexico and northern
  India, and so on. **This is general knowledge, not a survey**; no open map
  of it was found. The pitch is 22 degrees round the Mediterranean, 36 north
  of the Alps and 25 elsewhere, give or take an eighth.
- **Colour.** The roof read off the photograph if there is one; in the baked
  boxes, clay, slate or shingle by the dice.

One zoom-14 tile a town (`npm run test:roofs -- --live`):

| | buildings | slope | triangles each |
|---|---|---|---|
| Munich | 686 | 519 (76 %) | 9.9 |
| Chambéry | 2,000 | 1,547 (77 %) | 12.5 |
| London | 2,000 | 1,589 (79 %) | 11.6 |
| Denver | 2,000 | 1,457 (73 %) | 17.6 |
| Tokyo | 2,000 | 1,392 (70 %) | 17.2 |
| Kumasi | 2,000 | 871 (44 %) | 13.8 |
| Cairo | 2,000 | 112 (6 %) | 9.7 |

What it costs. The roofs are one more draw call per 400 houses. Cesium takes
them in on the main thread, 400 a tick. It also used to prepare every corner
for a flat map the simulator does not have; `scene3DOnly` in `scene.js` stops
that, for the walls as well. For 1,500 Denver roofs in Node that step went
from 66 to 17 ms of processor time, on a busy machine. Not measured on a
tablet.

## Next

- ~~**Heights at a distance.**~~ Done 2026-12-25, without an archive of our
  own: the tall buildings come from OpenFreeMap's zoom-14 tiles, which carry
  heights and which the street paint already downloads. See
  `docs/skyline.md`.
- ~~**Windows at night.**~~ Done 2026-12-24: streamed buildings carry the
  baked towns' lit windows (`src/fly/windowspots.js`), at most 1,800 per near
  tile and 500 per far one (500 / 120 on a touch screen), made only after
  dark. See "Night everywhere" in `docs/flight-view.md`.
- **Inside a baked box.** A box keeps only its 6,000 largest buildings, and
  the stream leaves it alone, so inside a box the small houses are still
  missing. Filling a box from the stream needs matching footprints between
  the two sources.
- **randomlander.** The modules are not in `scripts/vendor-sync.mjs` yet;
  offer them once this has flown for a while.
