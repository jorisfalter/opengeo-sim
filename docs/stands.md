# Where a parked aeroplane stands (28 December 2026)

OpenStreetMap maps a stand in two ways: `aeroway=parking_position`, as a
point where the nose wheel stops or as the line an aeroplane follows onto
the stand with the stop at its far end, and `aeroway=gate`, the door in the
terminal the passengers walk through. `ground.js` used to treat both as
stands, and `aerodrome.js` and `tower.js` put the middle of the drawn model
on the point. That caused two errors:

- **The gate is inside the building.** At Schiphol 140 of 453 "stands" were
  gates, and more than half of the parked aeroplanes stood on one.
- **The nose wheel is not the middle.** It sits about a seventh of the way
  back from the nose, so with the middle on the stop the nose stood almost
  half a fuselage further in: about 15 m too far for an A320, 24 m for a
  widebody, and on a real pier that is through the wall.

## What is done now

- `collectStands` keeps a gate out of `stands` where a parking position is
  mapped within 120 m of it, and keeps it in `gates` so that `?gate=` with the
  name on a gate still finds something: the stand nearest the door instead of
  the door itself. A gate with no parking position near it stays a stand, as
  before. That is judged per gate and not per field: at Delhi 46 of the 77
  gates are in a terminal where nobody mapped a stand, and it would be empty.
- A stand from a parking position carries `nose: true` and `lane`, the
  distance from the stop to the nearest taxiway or taxilane line.
- `standSpot(stand, length)` in `aerodrome.js` moves the middle 0.36 of the
  drawn length back from the stop, towards the way out. That leaves the nose
  0.14 of the length past the stop, which is where a real nose is. The
  setback stops where the tail would come within 20 m of the lane (half a
  wide wingspan), so a stand drawn too short keeps its aeroplane where it
  stood before. The parked aeroplanes (`standing`) use their own type's
  length. The ones that move use the length their stand has room for
  (its pitch), because their way in and out is planned before anybody is
  given the stand.
- Room is measured where the aeroplanes really stand as well as at the stops.
  Set back from stops that face each other, or that lie in line, they came to
  stand through each other (San Francisco 14 pairs in 5 draws of 120, Sydney
  13, Dublin 5). Beside each other the wings need the room, otherwise the
  longer of span and length. Now none, at fourteen fields.
- Points made up for a field without mapped stands (taxiway ends, the grass
  apron) are not nose-wheel stops and are not moved.

## Measured

`standing()` on real Overpass data (stands, taxiways, every building and
`aeroway=terminal` within 4 km). Five seeds of up to 120 aeroplanes, mixed
A320/737/777/787/E190/ATR, before the last two rules above were added; Schiphol
measured again after them: 45 % → 2 %, with every building counted. The nose counts as inside when the drawn nose tip
falls in a building outline (jet bridges and roofs left out).

| field | stands | nose in a building, before → after | fuselage in buildings | on a gate node |
|---|---|---|---|---|
| EHAM | 453 → 313 | 53 % → 0 % | 23 % → 0 % | 54 % → 0 |
| WSSS | 431 → 299 | 38 % → 0 % | 25 % → 0 % | 54 % → 0 |
| EDDF | 567 → 444 | 25 % → 18 % | 17 % → 3 % | 31 % → 0 |
| KDEN | 440 → 263 | 15 % → 0 % | 12 % → 0 % | 45 % → 0 |
| EGLL | 524 → 376 | 13 % → 0 % | 6 % → 0 % | 28 % → 0 |
| LFPG | 1043 → 754 | 8 % → 0 % | 4 % → 0 % | 8 % → 0 |
| LEBL | 395 → 270 | 5 % → 0 % | 4 % → 0 % | 26 % → 0 |
| LSGG | 212 → 168 | 2 % → 11 % | 5 % → 2 % | 7 % → 0 |

When a nose was inside before, it was a median 9 to 24 m inside. What is left
at Frankfurt and Geneva is a median 4 to 5 m: the tip under a terminal outline
drawn right up to the stop, which also happens with real aeroplanes and jet
bridges.

The moving traffic, two hours at 36 movements an hour, four seeds: landings
that reach a stand and pushes are the same as before at all eight fields.
How often a taxiing aeroplane passes within 25 m of a parked one's middle
moves both ways (EDDF 717 → 379, EGLL 188 → 68, LEBL 682 → 1047, LSGG 305 →
950, WSSS 72 → 101). That depends on which 60 stands the traffic is given,
and on the straight line a stand's way in takes across the apron, which was
there before. `node scripts/test-taxistand.mjs` checks the geometry on a
field it draws itself.

## Not done

- Your own aeroplane, started with `?from=stand` or sent to a stand by the
  taxi route, still has its reference point on the stop.
- A stand drawn as a point faces the nearest taxiway node, which is a guess.
