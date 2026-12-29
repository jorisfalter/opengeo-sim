# Car parks, everywhere

## Why this

Round 106 drew 48 paved airfields at random, eight in each of six regions, and
counted what the map knows round them that the simulator does not draw
(2026-12-28, Overture `base`, the four zoom-13 tiles round each field):

| What | fields that have it |
| --- | --- |
| a car park within 2.5 km | 38 of 48 (29 of them with room for more than 100 cars) |
| a bridge longer than 60 m | 27 of 48 |
| a bridge longer than 150 m | 14 of 48 |

A car park lies next to nearly every terminal on earth, and on the 10 m
satellite picture it was a grey smear.

## Where they come from

From the tile that `docs/pylons.md` describes, read once for both
(`src/fly/parktiles.js`), so there is no extra download. OpenStreetMap has
the outline; single bays are hardly ever mapped. The rows are laid out: a row
of bays, an aisle, a row of bays, along the way most of the outline runs or
across it, whichever takes more cars. A strip under 4 m deep is parking along a
kerb. Multi-storey, underground and roofed car parks are left out.

How that compares with life, `npm run test:parked -- --live`: at twelve
fields, 41 car parks carry a number of bays counted by a mapper. The bays laid
out are 1.05 times that at the median, 0.83 to 1.21 for the middle half. Where
such a number is there, no more cars than that are parked.

Each car park is 45 to 90 % full, always the same one the same; at night there
are fewer. That share is a guess, not a count.

## Where they are not drawn

Under a national photograph (the same rule as the painted roads,
`photographed` in `roaddrape.js`): the photograph has the real cars in it, and
a second set across them would be worse than none. So nothing changes in
France, the Netherlands or the United States. Of the same 48 fields, 27 have a
mapped car park within reach and no such photograph: from
9 cars at Woomera to some 4,600 round Richmond near Sydney.

## How they are drawn

`src/fly/parkedcars.js`: the asphalt is a `GroundPrimitive` a cell, dimmed
with the ground after dark; the cars are the body of `cars.js`, one instanced
draw call a cell of twenty triangles a car. Reach 2.5 km and at most 8,000
cars a cell, 1.5 km and 3,000 on a touch screen; over that every car park gives
up the same share. Nothing above 1,800 m.

`?parked=0` leaves them out, `__fly.parked.state()` says what stands. Tests:
`npm run test:parked` (offline) and `npm run test:parked:sky` (in a browser).

## Not done

- A car park mapped as a point has no outline and gets nothing.
- Service roads through a car park are not kept free.
- No lamps on the car parks at night, no lorries, no coaches.
- Bridges, the next on the list above, still lie flat on the water.
