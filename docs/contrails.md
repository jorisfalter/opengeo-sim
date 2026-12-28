# Condensation trails

The high sky was empty. The traffic between fields is off until somebody
presses `T`, because an airliner three miles off is four pixels; but what one
does see of it from the ground, on most days over Europe or North America, is
the white line behind. Now the aeroplanes above FL260 are flown with the
traffic off as well, and leave that line when a real one would.
`?contrails=0` leaves the sky as it was.

## When there is one

`src/fly/contrails.js`, no Cesium, `npm run test:contrails`.

- **Whether** one forms is the Schmidt-Appleman criterion (Schumann 1996):
  exhaust mixing with air that is cold enough passes through saturation. At
  250 hPa that is below -50.8 °C in dry air and below -41.3 °C in saturated
  air, for a turbofan that turns a third of its heat into thrust.
- **How long** it lasts is the humidity over ice: 20 s in dry air, going with
  one over the saturation deficit, up to 420 s (about a hundred kilometres)
  from saturation on. The form is how ice sublimates; the 20 and the 420 are
  chosen, not measured.
- Temperature and humidity come from the forecast `aloft.js` already asks
  Open-Meteo for the wind, at 400, 300, 250, 200 and 150 hPa: ten more
  figures in the same request. The humidity is read as over water; the
  service does not say which each model means. Without a forecast, or with
  the wind switched off, it is the standard atmosphere, half saturated over
  ice: 41 s at FL360.

The answers of 2026-12-28, as the test has them (seconds a trail lasts):

| | FL260 | FL300 | FL340 | FL380 | FL410 |
| --- | --- | --- | --- | --- | --- |
| Amsterdam | 0 | 0 | 420 | 54 | 31 |
| New York | 0 | 0 | 0 | 0 | 0 |
| Singapore | 0 | 0 | 0 | 0 | 86 |
| Helsinki | 0 | 32 | 23 | 0 | 0 |

(300, 250 and 200 hPa are the service's; 400 and 150 were filled in.)

## Where

Behind each flight, along the route it flew, from about sixty metres behind
the engines to where it was `life` seconds ago, or to where it climbed into
the cold air. One that starts down leaves its trail behind. At most sixteen,
eight on a touch screen, nearest first, faded towards 130 km and towards the
first that does not fit, so that none appears in one frame.

It widens with age and comes apart into tufts. It does not drift with the
wind, because the traffic does not feel the wind either: a trail that did
would leave the aeroplane at an angle to its fuselage.

## Drawn in the air's own shader

`air.js` lays sky, haze and cloud over the picture by depth. Something
translucent in the scene has no depth of its own, and what has none is behind
the sky to it, dimmed with the stars. So the trails are in the last stage of
`air.js`, at the full size of the picture: each a tube, the closest approach
of the pixel's ray to its axis worked out exactly. That also puts them behind
mountains, the cockpit and a cloud deck overhead, in front of the deck below,
and in the sun of eleven kilometres up when the ground is in the dusk. With
`?air=0` there are none.

`npm run test:contrails:sky` draws one by hand in the page and compares the
pictures with and without it.

## What it costs

In Node on the server: 0.14 to 0.45 ms a frame for sixteen, 1 ms once per
forecast. Finding the routes that pass near you took 0.13 to 0.38 s in one go
in Europe and at New York, every twenty seconds; that would now be a stutter
for everybody, so it is spread over frames, 3 ms at a time, and not repeated
while you stand still. No new download: it waits for the route table the
tower fetches. A start in the air far from any airport has no trails until a
tower has been in reach. The shader's cost on a tablet is not measured.

Against the sunlit top of a deck a trail is a faint line, a shade darker than
the cloud: thin ice on bright white.
