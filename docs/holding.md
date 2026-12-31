# Holding positions: where you stop before the runway (2026-12-31)

Taxi out at any real airport and the last thing on the ground before the
runway is a band of four yellow lines across the taxiway: two solid on the
side you wait on, two dashed on the runway side (ICAO Annex 14, 5.2.10,
pattern A; the FAA's is the same picture). It is the line ATC tells you to
stop at, and from the seat it is the marking you watch slide under the nose.
Until now the simulator drew none: the yellow centreline ran straight on to
the runway, at the sixteen baked fields and at every field paved on demand.

## Where they go

The paving payload has the taxiway centrelines and the runways, and nothing
about holding points; OpenStreetMap maps them as `aeroway=holding_position`
nodes at some fields and not at most. So the place is worked out from what
every field has (`holdingPositions` in `paving.js`): where a paved taxiway's
centreline comes within a set distance of a paved runway's centreline,
between the runway's ends, at more than 20° to it, and then carries on to
the runway (reaches its edge, or ends inside that distance, where another
way takes it on). A taxiway across a runway gets one on each side. A
parallel taxiway that wanders over the line, or one that dips in and turns
away, gets nothing; nor does a taxilane, a grass taxiway or a grass runway.
None is laid on another runway's asphalt, and two entries whose lines would
overlap (a taxiway mapped twice, a junction's fillets mapped as taxiways)
get one set.

The distance is Annex 14's table 3-2, chosen by the runway's width since the
data does not say its code: 90 m from 40 m wide, 75 m from 30, 60 m from 23,
40 m below, never less than half the width plus 15 m.

Many small fields have their parallel taxiway nearer than that (Scottsdale
76 m, San Carlos 42 m, Truckee 75 m). There the lines go 3 m inside the edge
of that taxiway, on the runway side (`parallelsOf`): at the table's distance
they lay on it or on the apron side of it, and the entries had none. Review
checked 24 more fields, mostly small American ones: 71 of the lines were
wrong this way at 13 of them, now 3, all at Peachtree, whose runway
OpenStreetMap has as 150 m wide. The median distance to the mapped points
went from 16 to 1 m at Truckee, 23 to 7 at Caldwell, 28 to 10 at Deer Valley
and 32 to 22 at Scottsdale; from 3 to 10 at Palo Alto and 32 to 45 at Biggin
Hill. Nothing changed at the sixteen baked fields.

The lines are 0.3 m wide with 0.3 m between them (0.15 m in life, doubled
for the reason the taxi line is drawn at 0.5 m: flat on the ground and seen
from three metres up, 15 cm is gone a few metres ahead), the dashes 1 m with
1 m gaps, across the taxiway's width less half a metre at each edge. They go
in the same primitive as the taxi lines, the same yellow, so overlaps fight
over nothing.

## Measured

Against the holding points people mapped (`node scripts/measure-holds.mjs`,
one Overpass request for all sixteen baked fields, cached): of 624 mapped
nodes within 60 m of a painted position, the painted one is a median 14 m
away, 80 % within 29 m, 95 % within 54 m. Per field: Paris CDG 1.8 m, JFK
5.6, LAX 8.0, Frankfurt 12.4, Schiphol 14.9, SFO 14.4. The far ones are
mostly second holds for low visibility (Heathrow's CAT III lines are some
46 m further out than the 90 m ones, median 48 m) and the American 250 ft
(76 m) against 90 m (SFO lies 15 m inside the painted line, JFK and LAX
5 m).

| | before | after |
|---|---|---|
| holding positions at the 16 baked fields | 0 | 619 |
| baked paved runways with at least one | 0 of 49 | 49 of 49 |
| 30 surveyed random fields (`paving-survey.mjs`, seed 2026) with a paved runway and taxiways that get one | 0 of 21 | 19 of 21 (108 in all, before the parallel-taxiway rule) |
| yellow and white paint pieces at Schiphol (`__fly.pavement.state.paint`) | 1,513 | 2,765 |
| time to work them out, once per field | — | 0.1–15 ms warm (Frankfurt the most) |

The two survey fields without one: 00NC (its three taxiways meet the runway
end-on) and FAUS (one taxiway).

`npm run test:paving` checks the distances, the cases above that get
nothing, the four lines and their dashes, and that every baked paved runway
has a holding position and no line lies on a runway.

## Not done

- No red stop bar lights or red signs beside the lines, and no
  intermediate holding positions between two taxiways.
- One holding position per entry: where a field has a second line for low
  visibility (Heathrow, Delhi, Zürich) only the 90 m one is painted.
- The OSM nodes, where mapped, are not used: the payload (baked files,
  shelf, tiles) would have to carry them.
- A taxiway that meets a runway end-on, in line with it, gets none.
