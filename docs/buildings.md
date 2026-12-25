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

Ground: each tile samples the terrain on a lattice — 25 × 25 of the finest
terrain for a near tile, 17 × 17 at level 13 for a far one; on a touch
screen 17 × 17 and level 12 — and a building stands on the interpolated
height, with its walls carried down to the lowest corner of its lattice
square, so on a slope it is buried rather than floating. Until 2026-12-24
this was 9 × 9 and level 11 far, which in hilly towns put the ground of one
house in eight to one in five more than 4 m under the terrain; see
"Standing on the ground" below. The lattice is bounded by main-thread time:
Cesium finds a height by walking every triangle of its terrain tile, 12–23 µs
a point measured on the build server, so 25 × 25 is about 12 ms a near tile.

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
there anyway). Walls go 4 m into the ground instead of 1.5 m, which costs
nothing and hides the few metres the two DEMs still disagree by.

Measured 2026-12-24 on SwiftShader, ground minus terrain for a sample of
300 buildings within 4 km of the aeroplane (200 within 3 km for the streamed
towns after, and for Innsbruck before):

| Place | Before: median, p90 of the error, floating, sunk | After |
| --- | --- | --- |
| Los Angeles, baked, flight begun at Chambéry | +85.2 m, 85.9 m, 100 %, 0 % | −0.1 m, 2.0 m, 0.3 %, 2.3 % |
| Chambéry, baked | −0.6 m, 1.1 m, 0.7 %, 0.3 % | −0.1 m, 1.0 m, 0 %, 0 % |
| Courchevel, baked | −3.7 m, 4.7 m, 0 %, 32.0 % | +0.4 m, 1.6 m, 0 %, 0 % |
| Lagos, streamed, flat | −0.3 m, 2.2 m, 0 %, 1.0 % | 0.0 m, 0.8 m, 0 %, 0 % |
| Gap, streamed | +0.4 m, 7.1 m, 0.7 %, 12.3 % | 0.0 m, 2.2 m, 0 %, 0.5 % |
| Innsbruck, streamed | 0.0 m, 6.7 m, 0.5 %, 7.0 % | 0.0 m, 1.1 m, 0 %, 1.0 % |
| Genova, streamed, the steepest | +1.0 m, 21.5 m, 4.7 %, 21.7 % | 0.0 m, 2.9–3.6 m, 0 %, 2.5–4.5 % |

What the finer lattice costs in download: the page fetched 137 terrain
tiles over Innsbruck before and 202 after, because a far tile now asks for
level-13 terrain where it asked for level 11; most of those are tiles the
globe draws anyway once you fly towards them, and all are cached for a
month. A touch screen asks level 12 for its far ring, a quarter as many.
A lattice alone is not enough on Genova's 30 % streets: at 25 × 25 one
house in fifteen was still more than a storey deep (5.5 % and 7.5 % in two
runs; the sample depends on which tiles have landed). So a near tile also
asks the exact height under each building whose lattice square has corners
more than 8 m apart, steepest first and at most 600 a tile (150 on a touch
screen): up to about 10 ms once a tile where the ground is steep, nothing
where it is flat. Genova then measured 2.5 % and 4.5 % (median error 0.1 m),
Innsbruck 1.0 %, Gap 0.5 %. The test allows streamed tiles 6 % sunk, for
the far ring and the run-to-run spread, and baked boxes 3 %.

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

## Next

- **Heights at a distance.** The zoom-13 tile has no heights, so beyond
  1.5 km São Paulo's towers are 9 m boxes until you are close. The fix is a
  small "skyline" archive of our own — Overture's GeoParquet filtered to
  buildings above ~20 m, tiled at zoom 12 with heights — published next to
  the app. That is a server-side job, not a browser one.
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
