# Who stays on the ground: light aircraft and the weather

The weather over a field is the real one (`weather.js`) and the sky is drawn
from it. The field's own traffic (`tower.js`, `aerodrome.js`) did not look at
it: in fog, under a cloud deck at two hundred feet, in a gale or after dark on
a grass strip, the Cessnas took off and landed as often as on a summer
afternoon. `src/fly/vfr.js` now says what share of them fly.

## The rule

From the same report the sky is drawn from (`?vis=` and `?cloud=` included),
the category every pilot briefing uses, with the FAA's limits. The ceiling is
the lowest broken or overcast layer.

| | ceiling | visibility | piston aircraft | business jets |
|---|---|---|---|---|
| VFR | over 3,000 ft | over 5 miles | all | all |
| MVFR | 1,000 to 3,000 ft | 3 to 5 miles | half | all |
| IFR | 500 to 1,000 ft | 1 to 3 miles | a tenth, and only at a field with a lit paved runway of 3,000 ft | all |
| LIFR | under 500 ft | under a mile | none | half; none under 200 ft or 550 m |

On top of that:

- **Wind**: all of the piston aircraft fly up to 25 kt of wind or gust, none from 35 kt.
- **Thunderstorm or freezing rain at the field** (not "in the vicinity"): no piston aircraft.
- **Dark**: the share falls over the sun's last six degrees (civil twilight) to a
  quarter where a runway is lit and to nothing where none is; a jet needs a lit runway.
  `movements.js` already stopped light aircraft between nine in the evening and five in
  the morning by the sun; it did not know that in December the sun is down at four.

A forecast model's visibility is never under eight kilometres (`modelVisibility`),
so where there is no weather station only the cloud and the wind can ground anybody.

Airliners are not touched. The aeroplanes on the stands are not touched either:
in fog they are all there, and none of them moves.

## Where it is applied

`tower.js` asks `lightFlying(report, field, sunDeg)` for the field it is flying and
`hourIn(...)` takes the grounded ones out of the hour's movements, out of the light
aircraft's share and out of the jets' share. The sun is the one of the moment a movement
is planned for, so a gap drawn at dusk ends at dawn.

The next departure is one of the aeroplanes on the stands, so those are asked as well
(`mayGo`, the `goes` of `aerodrome.js`): one that is grounded is not pushed, however long
it has stood there. Without that a Cessna beside airliners, where the hour is never
empty, still left in the fog.

Fog that comes down empties the sky by itself: whoever is flying lands and nobody
follows. Fog that lifts would not fill it again, because the next arrival was planned
for a day on which nobody flew; so a field whose traffic is mostly light is started
again when hardly anybody could fly and at least about half now can (`cleared`),
the same way a field is started again when the wind has turned.

`__fly.tower.flying` in the console says what the tower made of it:
`{ category: 'LIFR', piston: 0, jet: 0 }`.

## Measured

`node scripts/measure-vfr.mjs --live` takes aviationweather.gov's cache of every
current METAR (one request of 250 kB, public domain) and counts the airfields of the
index that have a station and are in daylight. On 30 December 2026 at 23:20 UTC
(daylight over the Americas and the Pacific), 1,537 fields:

| | fields | |
|---|---|---|
| VFR | 1,288 | 83.8 % |
| MVFR | 172 | 11.2 % |
| IFR | 54 | 3.5 % |
| LIFR | 23 | 1.5 % |

Piston aircraft: all fly at 1,245 (81.0 %), fewer at 193 (12.6 %), a tenth at 44
(2.9 %), none at 55 (3.6 %); 43 of the reduced ones had visual weather and too much
wind or a storm. Before, all of them flew at every one.

The dark, over all 29,460 fields of the index: on 30 December 8.5 % of the light
aircraft's day fell after the end of civil twilight, and more than a tenth of it at
37 % of the fields; on 21 June 2.1 %, and at 1 % of the fields.

`npm run test:vfr` (in `test:veld`) has the table above on paper and flies a grass
strip in the Netherlands with `aerodrome.js`: eight hours of a June day, 3 landings and
4 take-offs on a clear day, the same in fog before, and now nobody moves in fog or
under an overcast at 700 ft; and a busy strip on a December afternoon, where 13
aeroplanes set out after the end of dusk and now none does. `npm run test:vfr:sky`
opens Palo Alto in the page, once in fog (nobody moves for a minute) and once on a
clear day (somebody does).

## Not done

- The report is the one for where you are, also for a field you are approaching from
  another valley (as the wind is).
- Airliners fly in everything: no low-visibility procedures, no diversions.
- Crosswind on the runway in use is not looked at, only the strength of the wind.
- Nobody says it on the radio ("the field is IFR").
