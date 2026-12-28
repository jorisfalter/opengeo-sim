# The lights of the other aeroplanes

Round 52 looked at the world from the cockpit against what a real one shows,
and the widest gap was at night: the traffic was not there. Photographs and
film from a flight deck after dark show other aeroplanes as lamps and nothing
else — a red, a green, a white, a red flash, a white flash — and the models
of `tower.js` and `traffic.js` carried one lamp between them, the landing
light of an aeroplane on final pointing at you. A departure taxiing past, the
queue at the holding point, an aeroplane climbing away from you and
everything at cruise were unlit shapes on an unlit ground.

## What was built

`src/fly/craftlamps.js` (where each lamp sits, through which arc it shows,
when it flashes, how far it carries; no Cesium) and `src/fly/craftlights.js`
(the points). Tests: `npm run test:craftlights` (Node, a second) and
`npm run test:craftlights:sky` (the page at Schiphol at 22:00).

Every aeroplane that moves, at the field you are at, at the fields around
you and in the sky between them (`?traffic=1` or T), carries:

| Lamp | Where | Shows | On |
| --- | --- | --- | --- |
| red, green | wingtips | dead ahead to 110° on its own side | pushback to parking |
| white | tail cone | the 140° astern | pushback to parking |
| beacon, red | above and below the fuselage | all round, 150 ms, 55 a minute | pushback to parking |
| strobes, white | wingtips and tail | all round, 80 ms, once or twice | entering the runway to leaving it |
| landing light | nose | within 35° of the nose | below 3,000 m on the way in or out |

So the picture says which way the aeroplane is going, as it does in life:
red and green together is one coming at you, a single white lamp is one
going away, green alone is one crossing from left to right. An aeroplane
standing cold on a stand has nothing, and gets no points.

The arcs are the certification figures (ICAO Annex 6, FAR 25.1385 and on).
The beacon falls in the dark half of the strobes' second; half the
aeroplanes flash their strobes twice (the Airbus pattern) and each has its
own place in the second, so an apron does not blink as one. Position lamps
are nothing in sunshine and come on with the same dusk curve as the runway's
lamps (`runwaylamps.js` `lampGlow`), also in daytime mist; beacon and strobe
are drawn by day at 60 % of their size and carry 3.6 and 6 km instead of 24
and 40. Nothing carries further than the fog allows (1.45 × the visibility,
as for the runway).

The landing light is the one that was in `tower.js`, moved here: same
colour, same 35°, now a little larger than the strobes and also on the
aeroplanes of the fields around you.

The light aircraft of `build-light.mjs` have a table of their own
(`LIGHT_LAMPS`), on its 11 m wing and 8.2 m fuselage, because the
narrowbody's lamps scaled to 46 % would hang a metre beside its high wing. The
propeller airliner has its own nine too (`PROP_LAMPS`).

Far off a model is drawn larger than it is (`minimumPixelSize`: 5 px at the
field, up to 24 px in the sky with a `maximumScale` of 120). Lamps at the
real size would then sit inside the enlarged, depth-tested skin and never be
seen, which is exactly where they matter. So `craftlights.js` spreads them
by the same factor Cesium's Model uses: the scale that makes the bounding
sphere (29.4 m for the liners, 8.1 m for the light aircraft, 22.3 m for the
propeller airliner, 26.3 m for
`airliner.glb`, at scale 1) that many pixels across, capped at the
`maximumScale`.

## What it costs

Nine points per moving aeroplane in one `PointPrimitiveCollection`, kept and
handed on: at most 30 + 40 aeroplanes on a desktop (270 + 360 points) and
12 + 14 on a phone. A lamp that is dark is hidden and not written. No
download, no texture, no shader of its own. Not measured on a GPU or a
tablet: there was none.

## What it does not do

- Your own aeroplane has no lamps, so the outside view of it at night is
  still dark.
- The lamps sit where the narrowbody model has its wingtips, scaled; the
  widebody shape differs by a metre or two. Light aircraft have their own.
- A lamp is a point: it does not light the ground, the fuselage or the cloud
  it flies through.
- `?craftlights=0` switches them off.
