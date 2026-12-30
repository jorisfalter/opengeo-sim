# Steam over power stations

## Why this

Round 129 looked at what a cockpit shows that the simulator did not. Close to
the ground nearly everything now stands: buildings, trees, pylons, bridges,
cars, trains, ships. Far away there was only the photograph, and one thing in
a real windscreen is seen further than anything on the ground: the white
cloud on a cooling tower. Doel from Brussels, Bugey from Chambéry, Cattenom
from Luxembourg, a column over every coalfield in Poland, India and China.
Pilots steer by them and read the wind off them.

Counted on the airfield index (paved, 1,000 m or longer, 10,190 fields):

| a steaming tower within | fields |
| --- | --- |
| 20 km | 322 |
| 40 km | 669 |
| 70 km | 1,148 (11 %) |

Brussels has one six kilometres from the runway (Vilvoorde) and ten within
70 km.

## Which towers

`node scripts/build-plumes.mjs` (`npm run build:plumes`) asks Overpass two
questions, once, cached in `data/plumes/`: every cooling tower
(`tower:type=cooling`, `man_made=cooling_tower`), and every `power=plant` that
burns or splits something. It keeps a tower that

- is 40 m or more across at the foot (the rest are fan cells on a roof, 2,412
  of 6,935),
- is round: 244 outlines are long rows of such cells on the ground, which by
  their longest side passed for towers of over a hundred metres, and
- stands in or within 300 m of such a station.

The second rule is what keeps closed stations dark. When a station closes,
OpenStreetMap retags it `disused:power=plant` and it is no longer in the
answer, while its towers stand for years: Ratcliffe-on-Soar, West Burton,
Isar, Grohnde and Gundremmingen have none in the file, and the test holds
them there. It also leaves out the 653 towers of steelworks, refineries and
chemical plants.

Towers within 350 m of each other are one row, because their steam is one
cloud a few hundred metres up. It starts at the rim of the one nearest their
middle, as wide as that one, and is as wide as all of them together a little
further on. (Started over the middle itself, it hung in the air between two
towers at six rows in ten.) The result is `public/fly/plumes.json`: 1,711
plumes from 3,424 towers (1,303 coal, 271 gas, 74 nuclear, 63 other), 77 kB,
30 kB packed. A row is a place, the radius of the mouths together (0.28 of the
foot each), the height of the rim (the `height` tag, else 1.25 of the foot),
what the station runs on, the radius of the foot, and the other towers.

**The towers are drawn too**, as hyperboloids of concrete (`towerProfile`),
one mesh a station, for the same nearest four and as far as the steam. Of
4,310 towers of this size 584 have a height in OpenStreetMap, so the building
stream makes the rest 9 m boxes, the skyline leaves them out, and past eight
kilometres nothing stands: the cloud hung a hundred metres above bare ground.
Not in the Netherlands, where PDOK has them, and not in Google's world. A tower
that does have a height is still a block with straight walls near by.

**Nobody publishes which unit is on today.** So a station runs a share of
days that goes with what it is: nuclear 85 in a hundred, coal 60, gas 40,
other 50, by a draw on the tower and the date that is the same for everybody
(`running` in `src/fly/plumes.js`). Those shares are chosen, not measured.
`?plumes=2` has every station running; `?plumes=0` none.

## How long the cloud is

`src/fly/plumes.js`, no Cesium, `npm run test:plumes`.

The air leaving a tower is saturated and taken to be twenty degrees warmer
than the day. Mixed with enough of the air round it, it is clear again.
`thinnest(temp, dew)` is the share of tower air in the mixture at which that
happens: a straight line of mixing against the curve of saturation, the same
reasoning as for a contrail. Worked by hand and checked by the test: at 2 °C
with a dew point of 0 it is one part in ten; at 20 °C and 8 it is one in two;
at 38 °C and 2 not even the mouth shows.

The cloud is then followed downwind in steps of ten metres:

- its height is Briggs' plume rise, the two-thirds law, over the wind speed,
  up to the final rise, 1,500 m, or the base of a reported cloud deck;
- it widens by 0.4 m for every metre climbed, and its middle is taken to be
  three times as rich in tower air as its average;
- the air it climbs into is colder (6.5 °C a kilometre) and its dew point
  falls more slowly, so it is damper up there, but never more than 95 %:
  saturated air would be a cloud and would be in the report. At the base of a
  reported deck it *is* saturated, and there the plume runs along the deck
  for six kilometres;
- it ends where its middle is thinner than `thinnest` of the air there;
- what is seen is the part still rich enough, which shrinks from the edge
  inwards (richness falls off from the middle as a bell): the cloud widens
  with the plume and then comes to a point. The first picture of Vilvoorde
  had it widest where it faded out, a funnel standing on its tip.

What that gives for Doel's two large towers (`npm run test:plumes`):

| | long | up | across at its widest |
| --- | --- | --- | --- |
| winter morning, 2 / 0 °C, 8 kt | 2,750 m | 1,210 m | 628 m |
| grey day, 10 / 6 °C, 10 kt | 3,330 m | 1,090 m | 576 m |
| spring, 20 / 8 °C, 10 kt | 300 m | 217 m | 159 m |
| summer, 30 / 12 °C, 8 kt | 120 m | 146 m | 135 m |
| desert, 40 / 0 °C | nothing | | |
| calm frost, -5 / -6 °C | 480 m | 1,321 m | 682 m |
| winter morning under a deck at 470 m | 6,000 m | 300 m | |

(A small gas station's tower, mouth 14 m, on the grey day: 440 m long.)

So it does what the real one does: a leaning cloud kilometres long on a damp
winter day, a column in still frost, a puff over the rim in a dry summer, and
a sheet under the overcast. The temperature, dew point, wind and cloud base
are the ones the flight already has (the METAR or the model, `weather.js`).
`?temp=` and `?dew=` change it as they change the sky.

The twenty degrees, the four metres a second at the mouth, the widening, the
factor three and the 95 % are chosen and not measured. The first choice (half
a metre, factor two) gave Doel a 40 m puff on a summer day, smaller than its
own tower, which is not what stands there. No photograph was compared.

## How it is drawn

`src/fly/plumelayer.js` fetches the file once the flight is going, keeps the
four nearest running towers within 70 km (two on a touch screen), asks the
terrain once for the ground under each (level 11, one tile; when that does not
arrive nothing is drawn and it is asked again later), and hands
`air.js` each cloud as at most five straight pieces that keep within 3 % of
the rise of the curve.

They are drawn in the last stage of `air.js`, where the condensation trails
are, for the same reason: something translucent in the scene has no depth of
its own and would be behind the sky. Each piece is a cone with round ends,
found per pixel as the closest approach of the ray to its axis. Unlike a
trail it is solid:

- it has a side in the sun and a side in its own shade, lit as a ball would
  be where the ray meets it, with the sky's colour in the shade;
- its edge billows: the cloud noise, read where the ray meets the cone, moves
  the edge in and out between 0.62 and 1.12 of the radius. That noise already
  blows with the wind as the clouds do, and here it climbs at 2 m/s too.
  Lumps smaller than a pixel are left out, so a far plume does not glitter;
- the haze between the eye and the plume dims it, by the same extinction the
  rest of the picture gets, so at 50 km on a clear day it is a pale mark and
  in mist it is gone;
- a ridge in front hides it (depth), a deck you are above hides it (it is
  under the deck by construction), and under a deck it is in the deck's shade.

Flown into, it thins to nothing over one and a half radii rather than
cutting the picture in two.

`npm run test:plumes:sky` loads the page at Brussels with every station
running and checks that the shader compiles, that four towers are found with
their ground, that a plume made by hand is a white cloud against the sky and
in front of the ground below it, and that there is none through a hill.

## What it costs

77 kB once (30 kB packed), one terrain tile per tower in reach, and in the
shader a loop of at most twenty pieces per pixel that ends at once for a
pixel not near one. With no tower in reach the loop is not entered. Finding
the nearest takes about a millisecond every four seconds; shaping a cloud
under a millisecond. The frame time on a tablet is not measured.

## What it does not do

- It does not know which station is running today.
- No smoke from chimneys, no steam from the fan-cell towers of gas stations,
  no steelworks or refineries.
- A station that is off today has no tower drawn here, and of a group only the
  middle one is seen to steam at its mouth.
- No red lights on the towers, and they are no obstacle.
- It casts no shadow on the ground and does not bump the aeroplane that flies
  through it.
- Small cumulus between you and it does not hide it; only a broken or closed
  deck you are above does.
- After dark it is a dark shape: nothing lights it from below.
- Seen in software rendering only, at Brussels; not on a GPU.
