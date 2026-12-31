# Church towers, domes and minarets, everywhere

## Why this

Round 148 drew 48 ordinary paved airfields at random, eight in each of six
regions (seed 148: Foumban, Livingstone, Kabul, Yakushima, Cahors, Bern,
Marshfield in Wisconsin, Erechim, Port Vila and so on), and read what the map
knows within about 5 km. What the simulator lacked, by how many of the fields
have it (2026-12-31):

| What | fields that have it | drawn before |
| --- | --- | --- |
| a place of worship | 41 of 48 | as a block like any other building |
| a cemetery | 35 | only on the photograph |
| a substation | 32 | no (being made in another change) |
| wooden poles | 23 | no |
| a quarry | 23 | only on the photograph |
| a stadium | 15 | as a block |

A church tower or a minaret is what a pilot finds a village by, and what a
picture of a European, Latin American or Muslim town has in the middle.

## Where they come from

No download: the zoom-14 OpenFreeMap tile the skyline reads its tall buildings
from (`docs/skyline.md`) has a `place_of_worship` point with its religion for
each of them. `src/fly/steepletiles.js` looks up the building the point lies
in. At Bern, Burlington, Kabul and Montauban 57 of 68 points lie in one; the
others get nothing. Only tiles wholly inside a baked box are
now read by the skyline and were not: the boxes have the church as a block too.
The whole plan of 36 tiles is 1.3 MB on the wire at Chambéry and at Heathrow,
and the street paint reads the near ones of them anyway.

The ground under them is asked for at terrain level 13, as for the water towers:
up to a few small terrain tiles for each tile that has any, which the ground
close by asks for as well.

## What stands on it is a guess

The map says it is a church and how large, not what its tower is like. That is
worked out, **from general knowledge and not a survey**, as the roofs are:

- **What kind, and how many have one** (`STYLES`): a square tower with a
  pointed spire north of the Alps (88 %), a square one with a low tiled roof
  round the Mediterranean, an onion or a round dome in the Orthodox countries,
  a slim white steeple in North America (50 %) and Australia (35 %), a belfry
  or a pair in Latin America. Mosques have a dome and one, two or four
  minarets by their size (90 %, but 12 % in western Europe).
- **How high**: by the footprint. A church of 300 m² in France gets some
  30 m. A height in the map that is far above any roof is taken for the
  spire's, in Europe.
- **Where**: at the west end, because altars are to the east.
- **Not** on a hall known by its name to have none (Kingdom Hall, Ministries,
  Assembly), on less than 45 m², or on a building outside Europe that is too
  tall to be a church.
- Hindu, Buddhist, Shinto, Sikh and Jewish places are left as they are (1 % of
  the points in the sample), and so are those without a religion (4 %).

The same church has the same tower every visit.

## The church under it

Every church without a height was a flat-topped block of 16 m, a village
chapel and a parish church alike. The 538 churches that have a height, in 22
cities, say 8, 11, 12, 14 and 15 m in the middle from under 200 m² to over
1,500, so `naveHeight` goes by the size. A church now gets a sloping roof up to
26 m wide and 1,600 m² (a house up to 17 m and 650 m²). One in Europe that had
its spire's height was a block that high; it is a church with a spire that high.

## How they are drawn

`src/fly/steeples.js` makes one mesh and one draw call a tile, in the paint
and light of the water towers (`tanks.js`), on the terrain sampled under each.
They come and go with the skyline: 8 km, 5 km on a touch screen, at most 80 in
a tile. A building the map has in three dimensions (a cathedral) is drawn from
those parts by the skyline, and gets this tower only close by, where the
building stream has it as a block.

`npm run test:steeples -- --live`, a desktop plan round each field:

| field | towers | of what kind | highest | triangles |
| --- | --- | --- | --- | --- |
| DAOB Abdelhafid Boussouf Bou Chekif Airport | 2 | mosque | 55 m | 1000 (500 in a tile) |
| LFCC Cahors Lalbenque airport | 6 | spire | 37 m | 120 (20 in a tile) |
| LPBG Bragança Airport | 14 | campanile | 27 m | 280 (40 in a tile) |
| WAWB Betoambari Airport | 30 | mosque | 32 m | 9296 (2844 in a tile) |
| SSER Erechim Airport | 5 | belfry | 19 m | 120 (40 in a tile) |
| KFCH Fresno Chandler Executive Airport | 28 | steeple | 36 m | 776 (140 in a tile) |
| FLLI Harry Mwanga Nkumbula International Airport | 12 | belfry | 28 m | 360 (140 in a tile) |
| YAMB RAAF Base Amberley | 5 | steeple | 36 m | 140 (56 in a tile) |
| KBTV Patrick Leahy Burlington International Airport | 17 | steeple | 48 m | 476 (56 in a tile) |
| OAKB Kabul International Airport | 81 | mosque | 62 m | 26332 (6292 in a tile) |
| LSZB Bern Airport | 29 | spire | 84 m | 580 (140 in a tile) |
| LIRQ Florence Airport, Peretola | 139 | campanile | 65 m | 2780 (740 in a tile) |

A tower is some 20 triangles, a mosque some 300. Reading them takes the
worker about as long as reading a city's buildings, 40 ms in Node.

## Not done

- Not on a map of which church really has a tower: some will have one that
  has none, and the reverse.
- No floodlight on them at night, no bells, and they are not an obstacle.
- The Netherlands are left out: PDOK's 3D tiles have the real towers.
- Inside a baked box the church keeps the height it was baked with.
- Not measured on a tablet.

`?steeples=0` leaves the towers out. Tests: `npm run test:steeples` (offline,
in `test:veld`) and `npm run test:steeples:sky` (in a browser).
