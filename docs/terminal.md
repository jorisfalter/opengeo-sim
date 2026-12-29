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
- an arrival may be flown up to a quarter slower or 8 % faster than the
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
- **The model changes at 10 km.** Within 10 km (kept to 12 km) an airliner
  is the field's own model (`liners/`, the tower's), in its airline's colours
  where `livery.js` has them (91 % of the time aloft, weighted by flights a
  day times route length), with its gear down below 600 m on the way in and
  up above 60 m on the way out, and its shadow on the runway. Further off it
  is `airliner.glb`, 144 triangles, tinted with the airline's fuselage colour
  or white. A turboprop is `props/`, near, with its propellers turning. A Cessna is `light/` at every distance (it used to be a small
  airliner). Tower and sky share one set of repainted models
  (`sharedLiveries`), so KLM is loaded once. Each aeroplane keeps its entity
  for as long as it is drawn; until this they were handed out in order of
  distance and swapped bodies whenever two changed places. The swap at 10 km
  is a new entity with the other model, never another file on the same one:
  Cesium leaves a model that was still loading hanging in the scene.
  `npm run test:traffic` (via `test-liveries.mjs`) checks the choice, and
  `test-terminal-sky.mjs` that the page draws painted airliners near CDG.
- **Gear and shadow go through the entity.** Cesium copies the
  `TranslationRotationScale` an entity's model is made with, so changing
  that object afterwards did nothing: in tower.js every aeroplane kept its
  gear down and its ground shadow under it all the way up. Both files now set
  `entity.model.nodeTransformations.<node>.scale`, and `test-liveries.mjs`
  checks that Cesium hears the one and not the other.
- **The sky's speed is still one number a route**, so a long-haul is handed
  over at 26 km doing 440 kt and slowed over the next 12 km; the 250 kt
  limit holds inside 12 km, not below ten thousand feet.
- **No terrain**: the approach is three degrees to the runway whatever
  stands under it.

## Whose aeroplanes, in 2026 (28 December 2026)

The timetable is OpenFlights' route database, which stopped in 2014. Since
then a good part of what it names has stopped flying or flies under another
name, and nothing said so. Weighted by flights a day (`routeDaily` in
`movements.js`), with each airline in the route file looked up in Wikidata by
its ICAO code and its "dissolved" date (P576) checked by hand:

| field | flown by an airline that no longer exists |
| --- | --- |
| the world | 9 % of 149,698 flights a day |
| Charlotte (KCLT) | 46 % US Airways |
| Phoenix (KPHX) | 30 % US Airways |
| Düsseldorf (EDDL) | 52 %: Air Berlin, Germanwings, Germania |
| Rome Fiumicino (LIRF) | 38 %: Alitalia, Meridiana |
| Mumbai (VABB) | 21 % Jet Airways, 9 % Go First |
| Vienna (LOWW) | 53 %: Niki, Air Berlin, Germanwings, Alitalia |

And a few airports had their flights taken away by a code. The routes name
airports by IATA code, and a code that no open airport has any more found
nothing, so its routes were dropped: Berlin (Tegel TXL and Schönefeld SXF,
both in BER since 2020) had no airliner at all, nor had Chişinău (KIV, now
RMO), Astana (TSE, now NQZ), Bishkek (FRU), Palm Beach (PBI), Siem Reap and
Murcia.

`scripts/build-routes.mjs` now builds the file as it is today:

- **`DEFUNCT`**: an airline merged into another, renamed, or bought flies
  its routes under that airline's name, callsign and colours — US Airways
  as American, AirTran as Southwest, Virgin America as Alaska, Germanwings
  and Air Berlin as Eurowings, Alitalia and Air One as ITA Airways, Niki as
  Ryanair, Dragonair as Cathay Pacific, SilkAir as Singapore Airlines, First
  Air as Canadian North (15 airlines). One that simply stopped (Jet Airways, Go
  First, Monarch, Flybe, Thomas Cook, Transaero, Germania and 58 smaller
  ones) is not flown: who took its slots is different on each route and no
  open data says. Two routes that are one airline's now (US Airways' and
  American's Charlotte–Philadelphia) both stay, so their flights add up.
- **Moved airports**: OurAirports keeps a renamed airport's old code in its
  keywords, so an old code that exactly one airport with scheduled service
  claims is read as that airport (six of them in the routes: Astana,
  Bishkek, Chişinău, Palm Beach, Basel–Mulhouse, Ganja; Rygge keeps RYG and
  has had no airline since 2016, so it is not one of them). `AIRPORT_MOVES` adds the
  five cities whose airport closed and whose flights went to a new one,
  which no keyword says: Tegel and Schönefeld to BER, Siem Reap, Murcia,
  Tripoli.

| field | before | after |
| --- | --- | --- |
| Berlin (EDDB) | 0 a day | 930: Eurowings 43 %, easyJet 14 %, Condor, Lufthansa |
| Charlotte (KCLT) | American 47 %, US Airways 46 % | American 93 % |
| Rome Fiumicino (LIRF) | Alitalia 34 % | ITA Airways 37 % |
| Düsseldorf (EDDL) | Air Berlin 32 %, Germanwings 18 % | Eurowings 52 % |
| Vienna (LOWW) | Niki 27 %, Air Berlin 18 % | Ryanair 29 %, Eurowings 24 % |
| Mumbai (VABB) | 1,185 a day, Jet Airways 21 % | 822, Air India 34 %, IndiGo 23 % |
| Chişinău, Astana, Palm Beach | 0 | 95, 281, 223 a day |
| the world, flights a day | 149,698 | 144,094 (Jet Airways, Monarch, Flybe… gone) |

The fit of `movements.js` against the 29 airports' own 2019 counts is
unchanged (`npm run test:traffic`: spread 20 % in log either way, mean
+0.003 → −0.033, worst 1.55× → 1.48×). An airline that stopped and is not
replaced leaves a hole where the 2014 file had nobody else: Vienna's own
Austrian is filed in OpenFlights as codeshares only, which is why Niki goes
to Ryanair and Air Berlin to Eurowings rather than nowhere. With both
dropped Vienna fell to a third of its real traffic (245 against 729 a day,
the test's worst by far); with Air Berlin alone dropped it was 1.9× short.
The price is Berlin: 930 a day where BER now has about 600, and Eurowings
first where easyJet is.

What is still 2014: new airlines (ITA apart) and new routes are not there,
Spirit (Wikidata gives it as dissolved in May 2026) is kept until that is
certain, Air Malta's successor KM Malta is not in, and flights to and from
Ukraine and between Russia and the EU still fly. `node scripts/test-liveries.mjs`
("The airlines of today") checks the table against the file.
