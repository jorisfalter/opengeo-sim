# A skyline, everywhere

Round 31 looked at what the world is like from the cockpit compared with
what a photograph from a cockpit shows. The largest difference outside the
baked towns was the one thing a city is recognised by: its towers.

`buildingstream.js` knows a building's height only within 1.5 km of the
aeroplane (Overture's zoom-14 tiles). From there to 6.5 km it draws the
larger footprints of the zoom-13 tile, which has no heights in it, so every
one is a 9 m box. At 140 kt that is twenty seconds: São Paulo was a flat
grey carpet on the whole approach, and then the towers shot up around the
aeroplane. In a photograph taken from six kilometres out the towers are the
picture.

## Where the heights come from

`docs/buildings.md` proposed baking an archive of our own (Overture's
GeoParquet filtered to tall buildings). It turned out not to be needed.
Measured 2026-12-25, the tile over the centre of ten cities:

| | Overture zoom 11, 12, 13 | OpenFreeMap zoom 13 | OpenFreeMap zoom 14 |
| --- | --- | --- | --- |
| Features with a height | 0–2 of 500–8,700 | none (one merged shape) | all of them |

and in the OpenFreeMap zoom-14 tile, buildings of 25 m and more: São Paulo
210 features, Hong Kong 298, Singapore 508, Toronto 427, Dubai 252 (to
828 m), Nairobi 155, Frankfurt 130, Istanbul 26, Lagos 21. These are the
tiles `groundpaint.js` already paints the streets from, so near the
aeroplane they are in the browser's cache before the skyline asks.

It is OpenStreetMap's height (`height`, else `building:levels`), which is
also what Overture's own heights are; Google's and Microsoft's traced
footprints have none. A tower nobody has mapped is still a 9 m box.

## What is drawn

`src/fly/skylinetiles.js` (which tiles, what is kept from one; no Cesium),
`src/fly/skyline.js` (Cesium), `src/fly/skylineworker.js` (decoding off the
main thread). Test: `npm run test:skyline` (offline; `-- --live` reads a
whole plan round five cities and prints the table below).

- Zoom-14 tiles within 8 km, nearest first, at most 36 (touch screen: 5 km,
  16).
- From each, the buildings of 20 m and more (six storeys: above every box
  the far ring draws), sorted by their volume above 9 m, at most 300 (120).
- A building mapped in parts comes as its outline marked `hide_3d` plus the
  parts, each with the height it starts at. The outline is dropped and the
  parts drawn, so a tower on a podium is a tower on a podium.
- Same walls as every other building (`facade.js`), same lit windows after
  dark (`windowspots.js`, at most 600 a tile, 200 on a touch screen, none
  in the lowest 9 m, which are the far ring's).
- **Never twice.** Where the building stream shows a zoom-13 cell at full
  detail, the four skyline tiles in it are hidden in the same frame
  (`buildings.shown(cell)`), and they come back when the cell goes back to
  boxes. Under a tower in the far ring the stream still draws its 9 m box,
  from the same footprint; the tower encloses it.
- Not inside a baked box or the Netherlands (the same `scenery.owned` rule
  as the stream; a tile wholly inside is not fetched), not above 4,500 m
  AGL, not in Google mode. `?skyline=0` switches it off; `?buildings=0`
  switches it off with the stream.

## What it costs

`npm run test:skyline -- --live`, 2026-12-25: a desktop plan round each
centre, every tile read once.

| Place | Tiles | On the wire | 20 m and more | Drawn | Slowest decode (node) |
| --- | --- | --- | --- | --- | --- |
| São Paulo | 36 | 9.2 MB | 18,511 | 7,888 | 189 ms |
| Hong Kong | 36 | 4.9 MB | 11,118 | 4,987 | 59 ms |
| Nairobi | 36 | 4.0 MB | 1,530 | 1,530 | 59 ms |
| Dubai | 36 | 2.2 MB | 1,589 | 1,531 | 24 ms |
| Gap (Hautes-Alpes) | 36 | 0.9 MB | 69 | 69 | 9 ms |

The bytes are the whole tile (roads, land use, names); only its building
layer is decoded. São Paulo is the worst case found: the far ring of the
building stream costs about as much there (0.38 MB a cell). A touch screen
asks for 16 tiles, under half of this. Decoding is in a worker.

In the page, software rendering, `fly.html?start=SBMT` (Campo de Marte, São
Paulo, standing on the runway, 70 s after loading): 4,988 towers standing
in 31 tiles and 481 held back in the one cell the building stream has at
full detail, nothing failed and nothing still loading; the stream itself
16,400 buildings in 16 tiles, with and without the skyline. JS heap 143 MB
against 118 MB with `?skyline=0`. Photographed from above the field looking
south (`--lock -23.512,-46.640,1050,195,-5`): before, one cluster of towers
under the aeroplane and a flat carpet beyond; after, towers to the haze.

Not photographed on a GPU (the round had none), at night, or in flight
across the 1.5 km hand-over.

## Known limits

- OSM's heights are what there is. São Paulo has two footprints tagged
  512 m and 502 m at 23.539° S 46.703° W; the building stream draws the
  same two at the same height when you are near them.
- Overture reads `building:levels` as 3 m a storey plus 1.5, OpenMapTiles as
  3.66 m. A tower that has only its storeys tagged is a fifth taller at a
  distance than when the stream takes it over at 1.5 km.
- Towers stop at 8 km (the nearest 36 tiles; at 50° N that is nearer 6 km,
  because the tiles are smaller). From further out a city is still flat.
- A tile that fails is asked again after 30 s; if the tile set itself
  cannot be found the skyline waits two minutes, and says so only in the
  console: the city is then as it was before.
- Not measured on a real tablet.
