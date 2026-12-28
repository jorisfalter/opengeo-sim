# Power lines, wind turbines and masts, everywhere

## Why this

Round 85 drew 48 paved airfields at random, eight in each of six regions, and
counted what the map knows within about 6.5 km that the simulator does not
draw (2026-12-28, Overture 2026-12-16):

| What | fields that have it |
| --- | --- |
| a high-voltage line | 39 of 48 |
| its pylons, mapped one by one | 33 of 48 (3,053 of them) |
| a radio or telephone mast | 28 of 48 |

Lines were there on every continent: 290 pylons round Bishkek, 215 round
Robertson in South Africa, 207 at Belém Novo in Brazil, 122 at Phillipsburg in
Kansas. They are what a pilot looks out for close to the ground, and none of
them stood in the world.

## Where they come from

OpenFreeMap's tiles, which the roads and trees are read from, leave power
lines out. Overture's `base` archive has them, from OpenStreetMap, in the same
kind of file as the buildings (PMTiles, no key, open CORS, ODbL). They are only
in its deepest zoom, 13. `src/fly/pylontiles.js` reads one tile:

- a pylon within 6 m of a line carries it, and two in a row on one line get a
  span of wires;
- a wire over the edge of a tile is hung by the tile to the west or north of
  that edge, which reads its neighbour for the pylon on the other side;
- a pylon with no measured height gets one from its voltage (23 to 50 m), and
  its shape from the number of cables: three arms a side, or one wide one;
- a wind turbine takes its size from its tags, or else from its power;
- masts within 40 m of each other are one mast with several operators, and an
  aerial on a roof is left out.

**No pylon is made up.** A line whose pylons nobody mapped gets nothing. That
is little: `npm run test:pylons -- --live` gives, within 6 km:

| field | pylons | spans | turbines | masts | km of line | on a line with pylons |
| --- | --- | --- | --- | --- | --- | --- |
| Hamburg-Finkenwerder | 176 | 167 | 29 | 26 | 56 | 90 % |
| Lunéville | 84 | 84 | 0 | 13 | 18 | 99 % |
| Robertson, South Africa | 215 | 212 | 0 | 0 | 37 | 100 % |
| Calabar, Nigeria | 22 | 21 | 0 | 0 | 7 | 100 % |
| Bishkek | 291 | 285 | 0 | 1 | 65 | 100 % |
| Kunduz | 67 | 67 | 0 | 2 | 19 | 100 % |
| Phillipsburg, Kansas | 122 | 121 | 0 | 5 | 25 | 85 % |
| Belém Novo, Brazil | 207 | 201 | 0 | 28 | 27 | 100 % |
| Brisbane Archerfield | 238 | 227 | 0 | 44 | 78 | 93 % |
| Renmark, Australia | 18 | 17 | 0 | 2 | 11 | 52 % |

## How they are drawn

`src/fly/pylonmesh.js` gives every beam and wire as a ribbon: a line with a
width that the shader in `src/fly/pylons.js` turns to the eye, four corners
instead of sixteen. A zoom-13 cell is one or a few draw calls, built a few milliseconds a frame. A ribbon never gets
narrower than about a pixel; it is drawn paler instead, so a far pylon is a
faint outline rather than a flicker. It is drawn as something solid all the
same, because the haze (`air.js`) goes by depth: against the sky a pale beam
takes the sky's tone, over the ground it lets the ground through.

The first picture of a line against the sky showed its wires as dark dashes
with gaps, while the test that counts changed pixels was content. The haze is
worked out at a lower resolution and fetched back by distance. A pixel none of
whose four samples had looked at the same thing got their mean: sky over the
wire, and black along it. `air.js` now looks a cell or two further for such a
pixel, and otherwise takes the clear air there is up to something so near.
Pixels with a matching sample are untouched.

The rotors face the wind the weather reports, turn from five knots, and stand
still while the flight is paused. After dark there is a red lamp on whatever is
60 m or higher.

## What it costs

The reach is 4.5 km, and 3 km on a touch screen; above 3,000 m there is
nothing. Bytes downloaded for a start, and what is drawn is counted by
`__fly.pylons.state()`:

| field | 4.5 km | 3 km |
| --- | --- | --- |
| Calabar | 0.26 MB | 0.20 MB |
| Bishkek | 0.31 MB | 0.22 MB |
| Lindtorp, Denmark | 0.56 MB | 0.35 MB |
| Chambéry | 2.97 MB | 2.25 MB |
| Schiphol | 3.42 MB | 2.18 MB |
| Hamburg-Finkenwerder | 6.56 MB | 2.48 MB |

A city's tile is large because it also carries every bench, fence and patch of
grass. They are read in a worker, two at a time, after the baked towns.

## Not done

- Wooden poles of the local net (`power=minor_line`): thin, low and by the
  thousand.
- A pylon is not an obstacle: you fly through it.
- The masts' default height, 30 m, is a guess for those without one.
- Aerial marker balls, substations, cable cars and ski lifts. The same tiles
  have them.

`?pylons=0` leaves all of it out. Tests: `npm run test:pylons` (offline) and
`npm run test:pylons:sky` (in a browser).
