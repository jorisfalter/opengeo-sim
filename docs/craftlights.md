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

## Your own aeroplane (2026-12-29)

Until round 123 the one aeroplane in the sky without a lamp was yours: from
the chase view, the top view, free look and the film of a flight it carried
nothing, after dark or by day, with every other aeroplane lit around it.

It is now the same nine lamps through the same code: `ownCraft` in
`craftlamps.js` makes your aeroplane an entry in the list `craftlights.js`
draws, with a table of its own per type (`OWN_LAMPS`), in metres from the
centre of gravity. The PC-24's are where `scripts/build-pc24.mjs` paints its
lamps on the model; the A320's, the A380's and Concorde's are read off the
shapes in `aircraft.js`. `npm run test:craftlights` holds each table against
the span in `fleet.js`, and follows the line from the chase camera, the
sides, ahead, above and below to the lamps that should show there through the
triangles of the model itself. That is how the review found the A380's
beacons half a metre inside its fuselage and its strobes behind the winglets.

| | on the ground | on the runway, or rolling ≥ 40 kt, or flying |
| --- | --- | --- |
| red, green, white | on | on |
| beacon | on | on |
| strobes | off | on (twice on the Airbuses, once on the others) |
| landing light | the taxi light | with the gear, below 1,000 m (`landingbeam.js`) |

"On the runway" is the tower's word (`tower.onRunway`); where there is no
tower, forty knots on the ground is a runway. From the flight deck nothing is
drawn: no lamp of your own can be seen from there, and the light on the
ground ahead is `landinglight.js`.

What you see from the chase camera is what the arcs say you should from
behind: the white tail lamp, the beacon, the strobes, and no red or green
until the camera comes round the wing (free look, the film). By day the
position lamps are off and beacon and strobes flash faintly, as on the
others. The points are drawn 1.4 times the others' size (`OWN_GLOW`): the
camera is tens of metres away and not kilometres.

From straight above (the top-down view) a bearing off the nose means
nothing, so there all three position lamps show and the landing light does
not; that holds for the other aeroplanes too.

Cost: nine more points, in the outside views only. Seen once, in software
rendering, a still at `?start=EHAM&time=22:00&view=chase`: the white lamp on
the end of the PC-24's fuselage. The flashing has not been watched on a GPU.

## What it costs

Nine points per moving aeroplane in one `PointPrimitiveCollection`, kept and
handed on: at most 30 + 40 aeroplanes on a desktop (270 + 360 points) and
12 + 14 on a phone. A lamp that is dark is hidden and not written. No
download, no texture, no shader of its own. Not measured on a GPU or a
tablet: there was none.

## What it does not do

- The lamps sit where the narrowbody model has its wingtips, scaled; the
  widebody shape differs by a metre or two. Light aircraft have their own.
- A lamp is a point: it does not light the ground, the fuselage or the cloud
  it flies through.
- `?craftlights=0` switches them off.
