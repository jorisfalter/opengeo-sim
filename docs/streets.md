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
one shared pixel.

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
- A vector tile that fails leaves its pictures empty until Cesium lets go of
  them; the tile itself is asked again by the next picture over it.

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
