# Water towers, tanks and silos, everywhere

## Why this

Round 127 drew 48 ordinary paved airfields at random, eight in each of six
regions (seed 127; N'Djamena, Diu, Surin, Aquidauana, Clinton in North
Carolina, Coulommiers, Stawell and so on), and counted in Overture's `base`
tiles (2026-12-16) what the map knows within about 7 km that the simulator
does not draw. What was left after the open pull requests (bridges, sports
pitches) and what stands already:

| What | fields that have it | drawn |
| --- | --- | --- |
| fences and walls | 34 of 48 | no: 2 m high and a few centimetres thick |
| a substation | 30 of 48 | no |
| a water tower, storage tank or silo | 26 of 48 | only those that are also a building |
| wooden poles of the local net | 23 of 48 | no (docs/pylons.md) |
| a solar farm | 16 of 48 | no |
| a pier or a breakwater | 12 of 48 | no |

The same count found the buildings in good order: in the most built-up tile
round each field Overture has 180 to 10,000 footprints for every square
kilometre mapped as residential, also in Chad, Mozambique, Madagascar and
Mauritania (1,200 to 3,900). The one exception is a strip in Bahia with 38
buildings on 0.9 km².

Of the 248 water towers, tanks and silos, 140 stand already: a mapper called
them a building as well, or a machine traced their roof from a photograph, and
the building stream raises a block there. The other 108, at 18 of the 48
fields, stood nowhere. Among them 34 of the 42 water towers: the tallest thing
in a small town in Chad, Gujarat, North Carolina or the Brie, and what a pilot
finds the town by.

## Where they come from

The tile the pylons and the car parks are read from (`pylontiles.js`: Overture
`base`, zoom 13, from OpenStreetMap, ODbL). `src/fly/tanktiles.js` reads the
classes `water_tower`, `storage_tank` and `silo` out of it, so there is no
download for them.

- One with a `building` tag is left to the building stream; one under the
  ground is left out.
- A tank or silo drawn as an outline is as wide as the outline, if the
  outline is round (62 % of the circle round it, or more); a long or square
  one is a bullet tank, a basin or a whole depot, and is left out.
- Height is the mapper's where there is one. Otherwise: a tank is a little
  higher than its radius and 19 m at most (the five measured ones in the
  sample: 5 to 16 m); sewage and slurry are a wall of 2 to 4 m with no roof; a
  silo is three times as high as wide, 40 m at most; a tank or silo mapped as
  a point is a small one (7 m across, 4 m high).
- A water tower nobody measured is 17 to 30 m, the same every visit (the
  three measured ones in the sample: 16, 17 and 22 m). A "water tower" with a
  height under 8 m is a tank on the ground.
- One thing mapped twice stands once: four points within ten metres of each
  other at N'Djamena are one tower.

**None is made up**: a town whose water tower nobody mapped has none.
`npm run test:tanks -- --live` gives, within 4.5 km:

| field | water towers | tanks | silos | tallest | widest |
| --- | --- | --- | --- | --- | --- |
| N'Djamena, Chad | 6 | 1 | 0 | 28 m | 7 m |
| Mitiga, Libya | 1 | 0 | 0 | 27 m | - |
| Diu, India | 2 | 0 | 0 | 22 m | - |
| Roshchino, Russia | 0 | 5 | 0 | 8 m | 14 m |
| Córdoba, Argentina | 1 | 0 | 0 | 26 m | - |
| Sampson County, North Carolina | 3 | 0 | 0 | 28 m | - |
| Boston Logan | 0 | 8 | 0 | 19 m | 42 m |
| Coulommiers, France | 3 | 0 | 0 | 29 m | - |
| Karlskoga, Sweden | 1 | 12 | 3 | 38 m | 34 m |
| Ponta Delgada, Azores | 1 | 11 | 0 | 18 m | 26 m |
| Stawell, Australia | 0 | 22 | 0 | 4 m | 7 m |
| Lifou, New Caledonia | 1 | 0 | 0 | 28 m | - |

## How they are drawn

Every one of them is an outline turned round its own axis (`profileOf`): a
tank is a wall and a roof that is hardly a cone, a silo a wall and a cone, and
a water tower one of two shapes, by where it stands: a ball on a stalk, as they
are welded, or a drum on a shaft that is wider at the top, as they are poured.
Ten to twenty-four sides, with the light running smoothly round them; 44 to
306 corners each. Four paints a kind (white, concrete, pale blue, cream), the
same one every visit.

`src/fly/tanks.js` makes one mesh and one draw call of a zoom-13 cell, lit by
the sun as the buildings and the control towers are, and dark at night. They
stand 2.5 m and a quarter of their radius into the ground, so that a wide one
does not hang free on a slope, on the terrain sampled under each.

## What it costs

No download. The reach is that of the pylons: 4.5 km, 3 km on a touch screen,
nothing above 3,000 m; at most 400 in a cell (150 on a touch screen), the
largest first. The twelve fields above come to 306 to 2,104 corners in all.
Most cells have none, and then nothing is made. An oil port has over a hundred
in a cell (Antwerp 127, Jurong 107); the mesh is built 3 ms a frame.

## Not done

- A tank that is also a building stays the block the building stream makes
  of it, with a flat roof and the height it guesses. Where a machine traced a
  footprint under a tank that has no `building` tag (32 of 58 outlines in the
  sample), the block stands inside the tank.
- No red lamp on a tall water tower at night, and it is not an obstacle: you
  fly through it.
- The Netherlands are left out: PDOK's 3D tiles have the water towers.
- Solar farms, fences, piers and the wooden poles are still not drawn; the
  substations stand since round 134 (docs/substations.md).

`?tanks=0` leaves all of it out. Tests: `npm run test:tanks` (offline, in
`test:veld`) and `npm run test:tanks:sky` (in a browser).
