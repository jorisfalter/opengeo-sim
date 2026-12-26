# The last 26 km at somebody else's airport (26 December 2026)

Other people's aeroplanes come from two places. `traffic.js` flies a route as
a point on a great circle, and `tower.js` flies the field you are at. Between
them was a hole: within 25 km of *every other* airport an aeroplane was "the
field's", no field was there to fly it, and it was taken out of the sky. On a
long route it went sooner, 2 % of the way from the end: 110 km out on a flight
from New York.

So the sky was fullest far from the airports and empty around them. Measured
at ten in the morning, counting what is drawn within 40 km of you:

| standing at | before | after | of which below 3,000 ft | on a runway |
| --- | --- | --- | --- | --- |
| Le Bourget (Charles de Gaulle is 8 km away, Orly 25) | 4 | 20 | 6 | 3 |
| London City (Heathrow 35 km) | 9 | 20 | 2 | 0 |
| Teterboro (Newark, LaGuardia, JFK) | 5 | 13 | 4 | 1 |

It is switched on the way the sky's traffic always was: the **Traffic** button,
`T`, or `?traffic=1`.

## What is flown

`src/fly/terminal.js`, no Cesium in it. An arrival is taken over 26 km from
the middle of the field, where the great circle used to drop it, at the
height and speed the sky had it, and is brought in the way `aerodrome.js`
brings the tower's own in: straight in from within forty degrees of the
final, else to a base turn on the side it comes from, by a downwind when it
comes from beyond the field. Level until the three-degree path comes down to
meet it, over the threshold at fifty feet, down at the aiming point, and
along the runway until it is slow; then it is gone. A departure stands lined
up for 25 s, rolls, climbs on runway heading for 5.5 km, turns (by a second
corner out to the side when where it is going is behind it), and is on the
great circle for the last 10 km, at the sky's height and speed where the sky
takes over.

Which runway is the wind's: `windRunways` from `approach.js`, the same call
the tower makes, with the weather where you are. With one runway everything
uses it; with two parallels one lands and one departs, as the tower has it;
with three or four, every other one across the field. With two or more to
choose from an aeroplane is given the one on the side it comes from, so it
does not cross the other runway's traffic. More than 5 kt of tailwind and the
field turns round.

## One runway, one aeroplane

Two flights the timetable sends to one runway in the same minute cannot both
have it. Each is booked when it is first seen:

- landings 90 s apart on a runway, take-offs 80 s, a take-off 60 s after a
  landing and a landing 70 s after a take-off;
- an arrival may be flown up to a quarter slower or a tenth faster than the
  book to fit, a departure 30 % slower or 15 % faster — it is only the pace
  that moves, the join with the sky stays where it is;
- and the flight as it would then be flown is looked at every ten seconds
  against everybody already booked at that field: nearer than 2.2 km at
  heights within 220 m is too close, unless they are side by side on two
  parallels.

What fits nowhere is not flown here: it leaves the sky at 26 km, as all of
them used to. That is the price of a hub whose runways are not parallel:

| a day flown (`node scripts/test-terminal.mjs`) | arrivals | departures | pairs within 600 m | within a mile |
| --- | --- | --- | --- | --- |
| Charles de Gaulle, westerly, 2 + 2 runways, 24 h | 577 of 718 | 578 of 668 | 0 | 11 |
| Heathrow, westerly, 1 + 1, 06–14 | 146 of 190 | 193 of 264 | 0 | 0 |
| Schiphol, southerly, 2 + 1, 06–14 | 154 of 179 | 178 of 253 | 0 | 1 |
| Atlanta, westerly, 3 + 2, 08–14 | 232 of 333 | 279 of 391 | 0 | 14 |
| Girona, one runway, 24 h | 84 of 95 | 83 of 84 | 0 | 0 |
| Lilongwe, one runway, 24 h | 13 of 14 | 17 of 18 | 0 | 0 |

Before the look-ahead was added a whole day had 13 pairs within 600 m at
Schiphol and 19 at Atlanta: a departure climbing through the height the
arrivals are level at, and two flights the timetable sends the same way at
once.

The same test follows every seventh flight second by second: where the sky
lets go and the field takes over the two agree to 2.4 m, 0.1 m in height,
0.00° in heading and 0.4 m/s; nothing moves more than 1.0 m beyond its speed
in a second or turns more than 7.7°/s; nobody is off the centreline or the
glide path in the last 8 km, off the pavement on the ground, over 250 kt
inside 12 km, or banked past 30°.

## Standing on the ground

The sky is flown on the heights in the tables, which are above the sea, and
drawn as if they were above the ellipsoid; at thirty thousand feet nobody can
tell forty metres. On a runway forty metres is under the ground. So for each
runway in use the terrain is asked once what it has along it (five points,
one request) and the aeroplane is eased onto that over its first 5 km; until
the answer is there that runway's aeroplanes are not drawn.

`minimumPixelSize` is 24 in the sky, so that an airliner three miles off is
something rather than nothing. Down an approach that would land a
two-hundred-metre aeroplane on a runway eight kilometres away, so below
1,250 m above the field it comes down to 6 at 250 m.

`node scripts/test-terminal-sky.mjs` opens the page at Le Bourget and watches
Charles de Gaulle: aeroplanes inside 26 km, one low, one on a runway, and
that one's height against the finest terrain tile under it.

## What it does not do

- **The field you are at** is the tower's, as before, and so is one you are
  standing on or low over with the tower off. When the tower takes a field on
  (26 km out), the aeroplanes this file had on their way in to it are taken
  out and the tower's own appear; that is one visible swap per arrival.
- **It ends on the runway.** No taxiing, no stands: that needs the field's
  ground from OpenStreetMap, which is fetched for the field you are at only.
- **Runways that cross** are not used together, so Schiphol in a westerly is
  one runway and flies two thirds of its timetable.
- **Still one model with a hash for a colour**, and no lights at night.
- **The sky's speed is still one number a route**, so a long-haul is handed
  over at 26 km doing 440 kt and slowed over the next 12 km; the 250 kt
  limit holds inside 12 km, not below ten thousand feet.
- **No terrain**: the approach is three degrees to the runway whatever
  stands under it.
