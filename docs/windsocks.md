# Windsocks

Round 64 drew 72 paved fields at random, twelve each from Africa, Asia,
Europe, North America, Oceania and South America, and put what
OpenStreetMap has there beside what the simulator draws. Runway, taxiways,
apron and buildings were there. What was missing at all 72 was the windsock,
which Annex 14 asks for at every aerodrome whatever its size: 27 of the 72
have it mapped, the simulator drew none anywhere.

## Where they stand

`public/airports/windsocks.json` has the ones OpenStreetMap knows:
7,719 at 5,337 fields (82 kB compressed, fetched once, the first time a field
is near). `npm run build:windsocks` makes it with one Overpass question. Of
the 11,466 mapped, 3,695 have no runway of our index within 500 m (mostly
heliports) and 52 lie on a runway line; those are left out.

The other fields get them where the mapped ones stand. Medians, by the length
of the runway:

| runway | mapped | beside the centreline | in from the end | on the left as you land |
| --- | --- | --- | --- | --- |
| under 800 m | 951 | 67 m | 132 m | 53 % |
| 800–1,200 m | 1,713 | 82 m | 243 m | 51 % |
| 1,200–1,800 m | 1,901 | 101 m | 395 m | 56 % |
| 1,800–2,400 m | 1,155 | 116 m | 388 m | 60 % |
| over 2,400 m | 1,999 | 118 m | 374 m | 63 % |

So: on the left, that far, one at each end from 1,200 m and one for the field
below that. The street map tile the lamps and trees already use then says what
is there (`windsockground.js`). At the 72 fields plus six coastal ones, 27 of
the rule's 153 places turned out to be water, a road, a taxiway or a building;
the windsock then goes to the right, further along or nearer the runway, and
150 found a place. An end where nothing is free goes without. 23,933 fields
have places by the rule and 190 of the 29,460 have none, because the index
does not know where their runway is.

## How they hang

Annex 14's cloth: 3.6 m long, 0.9 m at the mouth, five bands, orange at both
ends, on a 6 m mast (the commonest height mapped). It takes three knots to
lift a band, so it is straight out at fifteen; what is not lifted hangs. It
points downwind in the wind the tower reports at that field, with its gusts,
and at the destination in the destination's. With the wind switched off it
hangs still. At a field with runway lights there is a lamp on it at night.

One mesh and one draw call per field, for the four nearest fields within 6 km
and below 1,500 m. `?windsocks=0` leaves them out. Google's 3D tiles do too.

Tests: `npm run test:windsocks` (Node, a few seconds; `-- --live` asks the
tiles of six real fields) and `npm run test:windsocks:sky` (the page).

## Not done

- The white ring on the ground round one of them, and the American segmented
  circle.
- The rule's places have been checked against the map, not the photograph.
- They do not stop an aeroplane that taxies into one.
