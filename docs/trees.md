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

## What it does not do

- A tropical forest is a closed canopy at 30 m and this is a tree every
  42 m: it reads as trees standing in a forest photograph, which is what
  the baked woods read as too.
- Only mapped woods. A leafy suburb (Nairobi's Karen is 38 % `garden` in the
  tile) and a hedgerow country have trees nobody mapped as a wood.
- From 500 m and above the trees change little: they are for the last
  minutes of an approach and the first of a departure.
