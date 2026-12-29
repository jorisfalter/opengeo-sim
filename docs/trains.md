# Trains on the railways, everywhere

## Why this

Round 115 looked at the world from the cockpit and compared it with what one
sees from a real one. Roads had cars (2026-12-26), airports had aeroplanes,
the sea was getting ships. Every railway was empty: the line is in the
photograph, or painted on the ground where there is none, and nothing ran on
it. From the air a train is the largest thing that moves on the ground, and
after dark it is a row of lit windows crossing the country.

Five tiles of 3 to 5 km across, read on 2026-12-29 (`node
scripts/test-trains.mjs <tile.pbf> <z/x/y>`):

| tile | km of track | single | left | right | left empty | places for a carriage |
| --- | --- | --- | --- | --- | --- | --- |
| Utrecht | 36.4 | 6.4 | 9.6 | 9.4 | 11.1 | 1,502 |
| Eindhoven | 15.8 | 3.0 | 4.6 | 4.6 | 3.6 | 732 |
| Chambéry | 11.7 | 4.4 | 2.8 | 3.0 | 1.5 | 602 |
| Nairobi | 11.6 | 2.0 | 4.5 | 4.6 | 0.5 | 628 |
| Kansas City | 39.7 | 9.5 | 12.7 | 10.5 | 7.0 | 1,939 |

Before this change every one of those kilometres carried nothing.

## Where they come from

The zoom-13 OpenFreeMap tile the cars read their roads from
(`cartiles.js`) has the railways too, so the trains cost no download. The
same worker reads them (`traintiles.js`): class `rail`, no tunnels, no trams
or metros, no sidings.

## Where a train is

A train is two hundred metres long and is watched for a minute, so it may not
vanish where a mapped way ends or at the edge of a tile, and a tile knows
nothing of the one next to it. So a train is not placed along its track but
along one of four compass axes (east, north-east, north, north-west,
whichever the track runs nearest to), by a coordinate every tile works out
the same way. Trains are slots on that axis, all moving at 32 m/s (115 km/h);
a piece of track shows the carriages whose slot is over it. Two tiles agree
without knowing of each other: `scripts/test-trains.mjs` drives trains over a
tile edge and counts every carriage once on each side of it, one pitch from
the next, moving 16 m in half a second.

- A slot comes by every 14.4 km, 7.5 minutes; by day 80 % of them run, in
  the small hours 20 % (`trainsAt`).
- Seven in ten are passenger trains of 3 to 10 coaches in one of six
  liveries, the rest goods trains of an engine and 13 to 27 wagons.
- On a double track each train keeps to the right-hand track. The tracks
  between the outer two of a wider formation stay empty, so a station of ten
  tracks is no busier than the line into it. A single track is driven one
  way only, so that no two trains meet head on.
- The clock goes round every hour; a slot goes round exactly once in that
  time, so nothing jumps.

## How they are drawn

`trains.js` is the shader: one instance for each place a carriage can be, in
the cells and on the terrain samples `cars.js` already has, one more draw
call a cell. Nothing is moved from JavaScript. After dark a passenger train
has lit windows, the light they throw on the ballast (which is what one sees
from above), white lamps in front and red ones behind. At most 4,000 places a
cell (1,500 on a touch screen), within the cars' reach of 3.5 km (1.5 km),
none above 1,800 m. `?trains=0` leaves them out; `?cars=0` takes them along.

`node scripts/test-trains-sky.mjs` loads Chambéry in a browser, sets the
trains' clock to a second at which `traintiles.js` says a train is on the
piece of track nearest the field, and looks straight down on it
(software rendering, 2026-12-29): 1,988 pixels of train where there were none,
758 changed a second later, 666 lit after dark, 0 at a moment between two
trains.

## What is wrong with it

- Trains do not stop at stations and do not slow down for curves.
- A track 22° off its axis has trains 8 % longer and faster; a long curve
  that changes axis loses its train there (40° of give before it does). The
  scale is that of a 4° band of latitude, a few per cent off at its edges.
- Two separate lines within sight of each other that run along the same axis
  carry the same trains abreast.
- Trains run one way on every single track, and keep right also where the
  railway keeps left (France, Britain, Japan).
- A bridge is not a deck yet: the train follows the terrain under it, like
  the cars.
- The frame cost on a real graphics card and on a tablet is not measured.
