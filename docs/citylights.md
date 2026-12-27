# The lights of distant towns

From a cockpit at night a city is points of light — more than can be counted,
thinning into the suburbs, running together towards the horizon, in sight
from eighty kilometres. The simulator had three things after dark:

- the mapped lamps of the 44 baked fields (`nightscape.js`);
- street lamps along the real streets within 2.8 km of the aeroplane, below
  3,000 m (`streetlights.js`, see `docs/streets.md`);
- beyond that, NASA's Black Marble photograph laid on the ground at a quarter
  strength (`nightglow.js`): one soft pixel every 600 m.

So a city five kilometres ahead was a faint stain on a black floor, and from
cruise height there was no lamp anywhere. `nightglow.js` said so itself when
it was written: drawing the lights *as lamps*, sampled out of those tiles,
is the version that would make a city.

## What it does

`src/fly/citylights.js` reads the same Black Marble tiles as numbers instead
of as a picture, and stands lamps where the light came from.

- **Where.** A pixel counts as lit when it is warm or saturated white and
  above the halo the sensor spreads round every town (`glowOf`). Moonlit
  land, sea, snow and desert are bluer than they are red and are left dark.
- **How many.** Lamps in proportion to the light: 120 per km² of fully lit
  ground within 5 km of the eye, falling with the square of the slant range
  beyond. A patch of ground at range d covers about 1/d³ of the screen, so
  the lamps still crowd together towards the horizon, while the count stays
  bounded. A cap (36,000 lamps on a desktop, 9,000 on a touch screen) is kept
  by thinning every pixel alike.
- **The same lamp in the same place.** Positions come from a hash of the
  pixel and the lamp's number, so laying a block again as the aeroplane moves
  adds and removes lamps at the thin end and leaves the rest where they were.
- **On the ground.** The terrain is asked at level 9 on a lattice with a
  node every four pixels (2.4 km), only round lit ground, at most 800 nodes
  a request, and a lamp stands 25 m above the plane between its four nodes.
  Not under every lit pixel: Cesium finds a height by walking every triangle
  of a terrain tile, so the cost is the number of points, and the first
  version — 6,000 points a request — stopped the page for minutes in
  software rendering.
- **Blocks.** The ground is cut into 16 × 16 pixel blocks (about 8 km), each
  one point collection. A frame spends a few milliseconds laying blocks; a
  block is laid again only when what it should hold has changed by an eighth.
- **Hand-over.** Within the reach of the street lamps these are not drawn
  (`streets.cover()` × 0.9, a display condition, so no re-laying): a lamp
  scattered inside a 600 m pixel may stand in a park. Above 3,000 m, where
  the street lamps stop, these are all there is.
- **Weather and the hour.** They carry 1.45 × the visibility like every other
  lamp here, no further than the horizon from the aeroplane's height, and
  come up with the dusk.

Network: level 8 tiles from NASA GIBS, 20–80 kB each, one tile is 100–150 km
of country; up to nine for the 80 km round the aeroplane at mid latitudes,
two in flight, a failed one left for a minute. NASA sends them `no-store`, so
they are fetched once per page load and held in memory. Nothing by day.

`?citylights=0` switches them off (the glow layer stays). The credit line is
the glow layer's: "Night lights: NASA EOSDIS GIBS, Suomi NPP VIIRS".

## Measured (26 December 2026, software rendering)

Buenos Aires at 23:00, clear air, camera pinned (`npm run shot -- … --lock`).

| | before | after |
|---|---|---|
| 1,500 m, 10 km west of the centre: lamps standing beyond the street lamps' 2.8 km | 0 | 34,921 in 156 blocks |
| same frame, lamp-coloured pixels on the far ground (upper half) | 2,030 | 11,550 |
| 7,000 m (no street lamps at this height): lamps standing | 0 | 27,889 in 116 blocks |
| night photograph's opacity under the lamps | 0.25 | 0.11 |
| tiles from NASA / terrain nodes asked | – | 4 / 1,901 |
| longest a frame spent laying lamps (software, loaded machine) | – | 84 ms |

Chambéry on the runway at 23:00: 7,601 lamps in 20 blocks after 40 s with 39
blocks still to lay — software rendering draws about a frame a second, and
laying is paced by frames.

![before](img/citylights-before.jpg)
![after](img/citylights-after.jpg)
![from 7,000 m](img/citylights-high.jpg)

`GLOW_UNDER_LAMPS` in `main.js` is the 0.45 that turns the photograph down
where lamps stand: at its full quarter opacity the middle of a city is a grey
sheet and the lamps are lost on it (the first "after" frame showed exactly
that).

## Tests

`npm run test:citylights` (offline, seconds; `-- --live` also asks NASA for
one tile and checks that a page may read its pixels). It checks what a
picture cannot: what counts as light, density against the light and the
distance, determinism, the cap on a city lit from edge to edge, nothing by
day, nothing laid again for standing still, the hand-over distance, haze,
a dead tile service, and that nothing is left standing.

## Limits

- The photograph is from 2016 and its pixel is 600 m: lamps are *where the
  light is*, not along streets. From more than a few kilometres that is what
  a town looks like; close in it is the street lamps' job.
- A lamp's height is from a 2.4 km lattice. Interpolated between nodes, a
  valley town's lamps hung over the valley floor: measured against a 30 m
  elevation model (AWS Terrarium, nodes at their true height, Black Marble's
  own lit pixels within 18 km), 22 % of lamps stood more than 75 m up at
  Innsbruck, 12 % at Chambéry, 30 % at Lugano, and 2-7 % more than 150 m.
  So where the four nodes round a pixel differ by more than 60 m
  (`RUGGED_M`), its lamps stand at the lowest of them: then 0.9, 0.4 and
  1.9 % stand more than 75 m up, and at most 0.4 % more than 150 m. The
  price is that 45-60 % of such a town's lamps are inside a slope and not
  drawn, mostly light the photograph's blur spread up the valley walls.
- Airfields: a big one is saturated white from fence to fence in the
  photograph (Schiphol, Heathrow and Ezeiza all read 255 round the airport
  point), and lamps scattered at random inside those pixels fell on the
  runways, 25 m up, in the middle of the landing picture. Found at review.
  No lamp now stands within 150 m of a runway's centreline or in the 300 m
  past its ends (`RUNWAY_CLEAR_M`, using `clearways` from treetiles.js and
  every field within reach); aprons and terminals keep theirs. Until the
  airport index has loaded nothing is cleared, and every block is laid
  again when it arrives.
- Not measured on a real tablet or a real GPU.
