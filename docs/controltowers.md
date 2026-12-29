# Control towers

Round 99 drew 48 paved airports at random, eight in each of six regions
(runway of 4,500 ft or more), and put the open map beside what the simulator
draws (2026-12-28, within 3.5 km; one field came up twice):

| What | fields | drawn |
| --- | --- | --- |
| taxiways | 46 of 48 | yes |
| aprons | 45 | yes |
| car parks | 41 | no |
| high-voltage lines | 35 | yes |
| a road or rail bridge over 60 m | 30 | flat on the ground |
| **a tower frequency** | **22** | **no tower anywhere** |
| a water tower | 16 | no |
| a bridge over 200 m | 15 | flat on the ground |
| storage tanks | 13 | no |
| a ferry line | 7 | no |

The control tower is the building an airport is known by, it is in view from
the runway for the whole of a taxi and a circuit, and the big airports people
start at all have one. At best there was a nine-metre box on its footprint.

## Where they stand

`public/airports/controltowers.json` (70 kB, 30 kB compressed, fetched once,
when a field is near) lists 3,611 fields:

- 1,749 with the tower where OpenStreetMap has it, 1,895 towers. Of the 2,368
  elements the question gives, 349 have no runway of our index within 2 km,
  13 lie on a runway and 111 are a second drawing of the same tower.
- 1,862 with a tower frequency (OurAirports) and no tower on the map. Those
  get one from a rule while you fly: behind the middle of the largest apron as
  seen from the runway, 30 to 85 m off it, at least 130 m from any runway and
  not on a road, taxiway, building or water. The street map tile that says so
  is the one the lamps and trees already read.

**The rule's place is a guess.** Tried on 80 fields whose tower is mapped, it
found a place at 79, on the right side of the runway at 64 (81 %), with a median
of 527 m to the real one. Of 80 fields without a mapped tower 69 got a place;
the other 11 have no apron on the map, or no room beside it, and stay without.
Mapping the tower in OpenStreetMap and running `npm run build:controltowers`
puts it right.

## How high

338 mapped towers have a height. Medians by the field's longest runway: 15 m
under 1,200 m, 21 m to 1,800, 29 m to 2,400, 30 m to 3,000, 60 m above. A tower
without a height gets those, less the cab; above 3,000 m two thirds, because
it is the hubs that are measured there.

A tower mapped as a building is also drawn as a box of its full height by the
building stream, so its cab goes on top of that box: up to five metres too
high, and visible, rather than right and buried in the box.

## How they are drawn

An octagonal shaft, a flare, a gallery, a cab of glass leaning outward and a
roof: 264 corners, one mesh and one draw call a field, for the five nearest
towered fields within 12 km and below 3,000 m. The light is the buildings'
(`facade.js`). At night the cab is dim, as it is in life, and from 45 m up
there is a red lamp on the roof. `?towers=0` leaves them out; Google's 3D
tiles do too.

Tests: `npm run test:towers` (Node; `-- --live` for the comparison above) and
`npm run test:towers:sky` (the page; `START=GMMX` for a mapped one).

## Not done

- Every tower has the same design; the famous ones have their own.
- The rule does not know the terminal from another building.
- A tower is not an obstacle: you fly through it.
