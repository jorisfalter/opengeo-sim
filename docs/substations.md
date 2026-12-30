# Substations, everywhere

## Why this

Round 134 drew 48 ordinary paved airfields at random, eight in each of six
regions (seed 134; Ranong, Satna, Kolpashevo, Geneina, Kinshasa Ndolo, Belém,
Resistencia, Dessau, Dayton and so on), and counted every class in the nine
Overture `base` tiles round each (2026-12-16, about 14 km square) against what
the simulator draws. What the map has at the most fields and the simulator
does not show:

| What | fields that have it | drawn |
| --- | --- | --- |
| sports pitches | 38 of 48 | an open pull request |
| fences | 37 of 48 | no: 2 m high and a few centimetres thick |
| a substation as an outline | 27 of 48 | **now** |
| wooden poles of the local net | 22 of 48 | no (docs/pylons.md) |
| a stadium | 16 of 48 | its stands, where they are buildings |
| a pier | 14 of 48 | no |
| a helipad | 10 of 48 | no |
| a dam | 8 of 48 | as far as the terrain has it |

Streams, rivers and ponds are at 30 to 37 of the fields, and the terrain's
water mask has those wide enough to see. Schools, parks, cemeteries and
farmland are colours of the ground, which the photograph has.

A substation is where the high-voltage lines of `pylons.js` end (31 of the 48
fields have such a line), and they ended in a field. 107 outlines at 27
fields; 80 of them are over 1,000 m², 15 over a hectare.

## Where they come from

The tile the pylons, the car parks and the tanks are read from
(`pylontiles.js`: Overture `base`, zoom 13, from OpenStreetMap, ODbL).
`src/fly/substationtiles.js` reads the class `substation` out of it, so there
is no download for them.

- One with a `building` tag, an indoor one and a kiosk are left out: the
  building stands already. One under 60 m² is left out too.
- One mapped as a point (353 in the sample, nearly all in Kinshasa and in
  European towns) has no size and is left out.
- One that crosses a tile's edge is cut there, and each tile lays out its
  own part.

That leaves 90 of the 107.

## What stands in them

The map has the fence and nothing inside it. So the inside is laid out the
way a switchyard is built (`layYard`), the same every visit:

- rows of steel gantries across the long way of the yard, their legs a bay
  apart; the longest run of legs that fits inside the fence, four metres from
  it;
- between two rows the switchgear of each bay, as two pale blocks;
- at one end the transformers, one to four, each with its radiators beside
  it and its oil tank on top.

How tall and how far apart goes by the voltage (`gearOf`):

| voltage | gantry | legs apart | rows apart |
| --- | --- | --- | --- |
| 300 kV and more | 24 m | 24 m | 48 m |
| 200 kV | 19 m | 17 m | 40 m |
| 100 kV | 13 m | 10 m | 26 m |
| 45 kV | 10 m | 7.5 m | 19 m |
| 20 kV | 7.5 m | 5.5 m | 13 m |
| less | 6 m | 4.5 m | 10 m |

67 of the 107 have a voltage. One that has none is judged by its size: nine
thousand square metres is 220 kV, 1,800 is 110 kV. A yard too narrow for the
steel of its voltage (a fence round one bay of a larger station) gets what
fits. A yard under 150 m² is a transformer behind a fence.

**None is made up**: where nobody mapped a substation there is none.
`npm run test:substations -- --live` gives, within 4.5 km:

| field | substations | gantry legs | transformers | largest | corners |
| --- | --- | --- | --- | --- | --- |
| Dayton, Ohio | 2 | 52 | 8 | 6,228 m² | 3,660 |
| Mid Valley, Texas | 3 | 54 | 8 | 8,074 m² | 3,640 |
| Ranong, Thailand | 2 | 83 | 7 | 16,679 m² | 5,880 |
| Satna, India | 2 | 13 | 3 | 2,905 m² | 780 |
| Kolpashevo, Russia | 2 | 91 | 4 | 26,297 m² | 6,540 |
| Ndolo, Kinshasa | 2 | 33 | 6 | 7,887 m² | 2,260 |
| Belém, Brazil | 8 | 85 | 18 | 18,071 m² | 5,700 |
| Dessau, Germany | 3 | 44 | 7 | 9,266 m² | 2,920 |
| Kaniów, Poland | 3 | 51 | 9 | 4,388 m² | 3,480 |

## How they are drawn

`src/fly/substations.js`. The steel is one mesh and one draw call of a
zoom-13 cell, through `createStanding` in `tanks.js`, which the tanks use as
well: lit by the sun as the buildings are, and dark at night. Every leg and
every transformer stands on the ground sampled under it, 2.5 m into it, and
a beam goes from the top of one leg to the top of the next, so a yard on a
slope follows the slope.

A lattice column is drawn as one solid post, 0.7 to 1.4 m thick: lattice
would be a hundred times the corners, and from the air it is a grey line
either way.

Under the steel lies the gravel of the yard, the outline draped on the
terrain as the asphalt of a car park is, only where the ground is the 10 m
satellite picture. A national photograph has the yard in it.

## What it costs

No download. The reach is that of the tanks: 4.5 km, 3 km on a touch screen,
nothing above 3,000 m; at most 60 yards in a cell (25 on a touch screen), the
largest first, and at most 420 boxes in one yard; a yard that would need more
has its rows and bays further apart, so that it is filled from end to end. The nine fields above come
to 780 to 6,540 corners in all; laying out and meshing the yards of nine
tiles took 1 to 28 ms in Node. Most cells have none, and then nothing is
made.

## Not done

- The wires of `pylons.js` do not run to the gantries: a line still ends at
  its last pylon, now beside the yard and not in a field. The map has the
  gantries of some yards as `portal` (135 in the sample); they are not read.
- A building mapped inside the fence stands where the building stream puts
  it, and a row of gantries can run through it.
- No fence, no lamps at night, and nothing is an obstacle: you fly through it.
- Frame time on a tablet was not measured.

`?substations=0` leaves all of it out. Tests: `npm run test:substations`
(offline, in `test:veld`) and `npm run test:substations:sky` (in a browser).
