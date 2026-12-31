# Trees, everywhere

Round 24 looked at the world from the cockpit in clear weather at eight
places outside the baked boxes (Nairobi, Rio, Lucknow, Manaus, Istanbul,
Bangkok, Cairo; 2026-12-25). Buildings stand, roads are painted and runways
are drawn at all of them. What none of them had was anything upright that
is not a wall: a forest was the photograph of a forest, which below a few
hundred metres is a flat green smear. Inside a baked box a wood has been
seven thousand trees since the first alpine village.

![North of Manaus at 60–80 m above the ground, before and after](img/trees-manaus.jpg)

## What was built

`src/fly/treetiles.js` (where the trees stand, no Cesium),
`src/fly/treeworker.js` (the same, off the main thread) and
`src/fly/treestream.js` (the Cesium side). Test: `npm run test:trees`
(offline; `-- --live` reads the tile over the Tijuca forest and over
Schiphol).

The woods come from the zoom-13 OpenFreeMap vector tile that the street
lamps and the painted roads already read (`landcover`, class `wood`:
OpenStreetMap's natural=wood and landuse=forest; and `grass`/`park`, at
three trees in ten). A jittered lattice at 42 m — the spacing of the baked
woods — is laid over the tile, a point in a wood is a tree, and the trees
come back filed by squares of an eighth of a tile (430 to 610 m). Only the
squares within reach of the aeroplane are planted, nearest first, one at a
time, through the same slices and the same sprites as the baked woods
(`plantSpots` in `trees.js`); a square that falls behind is let go. The
trees fade in over the last quarter of the reach, so a square is planted
invisible and walks into view.

| | desktop | touch screen |
| --- | --- | --- |
| reach | 1,600 m | 900 m |
| spacing | 42 m | 60 m |
| unbroken forest to the edge of reach | 7,400 trees | 1,570 trees |
| ceiling | 8,000 | 1,600 |
| cells kept | 9 | 6 |

Nothing above 2,500 m. Nothing inside a baked box that plants its own wood.
Nothing in water or in a building (the tile's `water` and `building`
layers: a park's pond, a river drawn through a forest), and nothing within
8 to 20 m of the centreline of a road or a railway, by its class; paths and
forest tracks are under the canopy and stay there.
Nothing within 60 m of a runway centreline (or half the width plus 45 m)
and 300 m off its ends, for every runway in the index including grass and
gravel: a bush strip is often one clearing inside one forest polygon.
After dark a tree is as dark as the walls of the building stream.
`?trees=0` gives back the photograph alone; `__fly.trees.state()` says what
stands.

## Measured

Tiles, in node (decode and scatter, one zoom-13 tile):

| Place | Tile | Trees | Time |
| --- | --- | --- | --- |
| Tijuca forest, Rio | 102 kB | 6,256 | 162 ms |
| Karen, Nairobi | 40 kB | 4,229 | 42 ms |
| north of Manaus | 29 kB | 4,788 | 29 ms |
| Chambéry | 46 kB | 1,281 | 45 ms |
| Sea-Tac | 48 kB | 636 | 21 ms |
| Schiphol | 59 kB | 4 | 8 ms |
| Kinshasa (wetland, no wood mapped) | 10 kB | 0 | 0 ms |

Water, buildings and roads take 5 % of the trees at Rio (6,581 → 6,256) and
0.3 % north of Manaus. The first version tested every lattice point against
every edge of every wood and took 644 ms for the Tijuca tile; edges and
shapes are now sorted into the lattice rows they cross, and a tile with no
wood in it is answered without decoding its buildings.

In the page (rented GPU, 1280 × 800, 34 s after loading, clear sky):

| Place | Trees standing | Squares | Mapped in the cells fetched |
| --- | --- | --- | --- |
| Manaus, 60–80 m above the forest edge | 1,048 | 21 | 9,565 in 4 tiles |
| HKNW Nairobi Wilson on the runway | 42 | 4 | 2,447 in 4 tiles |
| Manaus, the same at night (before the water and road rule) | 1,196 | 25 | 9,632 in 4 tiles |
| EDDF on runway 07C (before the water and road rule) | 503 | 18 | 8,828 in 4 tiles |
| LFLB on the runway (baked boxes) | 0 | 0 | 942 in 4 tiles |
| Rio, 500 m above Botafogo (first build, reach 2,000 m) | 2,705 | 55 | 10,064 in 5 tiles |

The longest single slice of planting was 12 to 86 ms: the first tree on a
terrain tile nobody has asked about yet takes that long by itself, as
trees.js says of the baked woods.

## Trees where nobody mapped a wood (round 57, 2026-12-28)

The map is not where the trees are. `node scripts/tree-survey.mjs` draws
seven ordinary fields per continent at random (a hard runway of 1,000 m or
more, no air bases, fixed seed), takes the zoom-13 tile each lies in and
counts, on the stream's own lattice and through its own code, the trees
planted against the lattice points ESA WorldCover 2021 calls tree cover:

| seed 2026, 42 fields | planted from the map | real (WorldCover) | share |
| --- | --- | --- | --- |
| Africa | 448 | 2,654 | 17 % |
| Asia | 5,561 | 30,297 | 18 % |
| South America | 6,396 | 20,716 | 31 % |
| North America | 25 | 12,946 | 0 % |
| Europe | 6,649 | 11,400 | 58 % |
| Oceania | 1,741 | 9,438 | 18 % |
| all | 20,820 | 87,451 | 24 % |

Of the 24 fields with a tenth of their tile under trees, 12 had under a
tenth of those trees planted, most of them none: Naha (Indonesia) 0 of
11,921, Fazenda Buriti (Brazil) 0 of 5,778, Booneville (Mississippi) 0 of
3,678, San Antonio 18 of 3,666. It is not an African or Asian problem: the
United States outside its national forests is as bare as anywhere.

So the measured canopy is laid under the map (`src/fly/canopy.js`): Potapov
et al. 2021, canopy height in 2020 from GEDI lidar and Landsat, 30 m, the
whole earth, CC BY 4.0, served by Global Forest Watch as PNG tiles with open
CORS and no key. One zoom-12 picture covers four cells of trees. A lattice
point is a tree when the map says wood *or* the picture says canopy of 7 m
or more; water, buildings, roads, runways and baked boxes are kept clear
exactly as before, and a measured tree is drawn as tall as it was measured
(7 m → the shortest sprite, 30 m → the tallest). The airport's own paving
in the map tile (`aeroway`: aprons, taxiways, runways) is kept clear as
well: round 60 random fields the picture's 30 m pixels stood 13 trees on
taxiways and 2 on aprons, where the map alone had 1; now none.

| | map → with canopy | of the real trees | wooded fields left bare | added trees WorldCover agrees with |
| --- | --- | --- | --- | --- |
| seed 2026 | 20,820 → 58,110 | 24 % → 66 % | 12 → 0 of 24 | 94 % |
| seed 7 | 16,409 → 42,570 | 20 % → 53 % | 16 → 5 of 24 | 97 % |

Why seven metres and not the five the tiles also come in: of the trees a
5 m canopy adds, WorldCover sees trees under 59 % of those measured at 5 m,
71 % at 6 m, 85 % at 8 m and 96–100 % from 14 m. The low readings are where
lidar on a steep slope takes scrub for canopy — El Hierro (GCHI) came out
144 → 2,108 trees with 10 % agreement at 5 m, and is 144 → 638 at 26 % now,
still the worst field in the sample. The tiles' opaque pixels without a
shade were no better (78 %, 11 % on El Hierro) and are not believed.

Cost: one picture of 263 kB per zoom-12 tile (they are served unpacked),
one to four round an aeroplane, kept by the browser for a year; scattering
a tile with it took 300 ms at most in Node, in the worker. If the picture
does not come, the mapped woods are planted as before; it never fails a
tile. `?canopy=0` is the map alone; `__fly.trees.state().canopy` says which.

In the page (software rendering, K8M1 Booneville on the runway, 40 s): 4
cells, 12,181 trees in them (the map alone: 0), 1,152 standing, longest
slice 30 ms, none on the runway.

## Trees mapped one by one (round 155, 2026-12-31)

A street's planes, the poplars along a canal and the lime in the middle of a
village square were nobody's. They are not woods, so the map tile has no
forest there; a row of trees is one crown wide, under what a 30 m canopy
pixel has to average to say 7 m; and OpenFreeMap's tiles leave OSM's
`natural=tree` and `natural=tree_row` out altogether.

Measured on 48 paved fields drawn at random, eight a region (seed 155,
the draw of `test-buildings.mjs`), in the zoom-13 tile each lies in, through
the stream's own code (woodSpots with the canopy, then mergeMapped);
`npm run test:mappedtrees -- --live`:

| | before | after |
| --- | --- | --- |
| fields with mapped trees in that tile | 17 of 47 (5,275 trees) | |
| fields with tree rows in it | 12 (10.3 km) | |
| mapped trees with no tree standing within 21 m | 5,195 (98 %) | 19 |
| metres of tree row with no tree within 21 m | 10.3 km | 0 |
| trees in the 47 tiles | 76,980 | 81,659 |

Recife has 3,456 mapped trees in its airport's tile (bare 3,397 → 16),
Cambridge 617 and 1.7 km of rows, Arusha 510, Rostock-Laage 148 and 1.6 km;
Marsa Alam's 120 palms, Trapani's 94 and Malta's 100 stood where nothing
stood before. The wider ring is the same: in the 3 × 3 tiles round each
field, 21,707 mapped trees at 27 of the 47 and 761 rows at 20.

**Where from.** Overture's `base` archive has them, from OSM, in the
zoom-13 tile `pylontiles.js` already reads for the pylons, the car parks and
the tanks: no extra download. `src/fly/mappedtrees.js` reads them in the
pylon worker (`readMappedTrees`): every `tree` point in the tile, a tree
every 11 m along every `tree_row`, none in the tile's buffer, and no two
closer than 10 m (a city's inventory has a plane every 6 m; Paris has
20,000 in one tile, 8,160 after this). Kind from `leaf_type`, height from
`height` where the map has them; otherwise the latitude decides the kind,
as for the woods, and the height is in the lower half of the sprites'
(10 to 14.5 m broadleaf), because a street tree is no forest giant. Hedges
are left out.

**Into the squares.** `mergeMapped`, on the main thread, one square at a
time: not in a baked box or a runway's clearway; a lattice tree within half
a spacing of a mapped one goes (it was the canopy's guess at the same tree);
and a square never holds more than it would as unbroken forest, the mapped
trees thinned evenly past that, so a boulevard keeps its length. So the
budget the reach was set for (7,400 at most on a desktop, 1,570 on a touch
screen) holds in a city of street trees too: a square of central Paris is
93 trees on a desktop, 46 on a touch screen. The woods are not kept waiting
for the pylons' tile more than 8 s; a cell whose tile comes later goes
without its street trees, and one whose tile fails plants its woods as
before.

Cost, in Node: reading the trees out of a tile already decoded for the
pylons is 6 ms at Cambridge, 54 at Recife and 170 for a tile of central
Paris (the pylons, car parks and tanks of that tile take 620), in the
worker; the merge 2 to 5 ms. Not measured on a tablet.

`?treerows=0` leaves them out; `__fly.trees.state().single` says how many of
the trees in the cells are the map's.

## What it does not do

- A tropical forest is a closed canopy at 30 m and this is a tree every
  42 m: it reads as trees standing in a forest photograph, which is what
  the baked woods read as too.
- A leafy suburb and a hedgerow country get the trees the canopy picture
  has (30 m a pixel, 7 m and taller) and the ones somebody mapped one by
  one; an unmapped street tree, a hedge or a young orchard is still
  nobody's.
- The buildings kept clear are the map tile's (OpenStreetMap), and the
  buildings that stand are Overture's, which has more of them: a measured
  tree can stand in a house the map does not have.
- The canopy is of 2020: a wood felled since stands, one grown since does
  not. Savanna under 7 m gets nothing.
- From 500 m and above the trees change little: they are for the last
  minutes of an approach and the first of a departure.
