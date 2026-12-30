# Snow on the ground

Round 50 looked at ordinary places against the day itself rather than
against a map. Every photograph the ground is made of is a summer:
Sentinel-2 cloudless is a mosaic of the clearest days, national surveys fly
when the trees are in leaf. The weather is the hour's own. In winter the two
disagree in the largest way a picture can.

## What was measured

27 December 2026, a fixed sample of 400 of the 7,790 airfields in the index
with a runway of 4,600 ft or more (every nineteenth), asked in four requests
what Open-Meteo's `snow_depth` is there now:

| Lying snow | Fields | Share |
| --- | --- | --- |
| 1 cm or more | 41 | 10.3 % |
| 3 cm or more | 32 | 8.0 % |
| 10 cm or more | 26 | 6.5 % |
| 30 cm or more | 11 | 2.8 % |

Of the 120 fields north of 40° N, 30 had 3 cm or more: one in four. Canada,
Alaska, Scandinavia, Russia, Kazakhstan, Tajikistan, eastern Turkey. All of
them were drawn green. In July the same holds for Patagonia and the Southern
Alps.

Known fields the same evening: Regina 20 cm at +1 °C, Samedan 37 cm, Bishkek
6 cm, Anchorage 1 cm; Chambéry, Innsbruck, Sion, Zürich, Oslo and Schiphol 0.

Two other candidates were measured and dropped:

- **Rivers and lakes with sharp banks**, painted from the vector tiles the
  streets already come from (water is mapped at all 24 fields surveyed, a
  river polygon at 14). Not built, because it is already there: the
  terrain's water mask is cut from OpenStreetMap at level 14, about five
  metres a pixel, and holds the Thames, the Nile and the Ping at Chiang Mai.
  `water.js` draws over the paint wherever the mask says water.
- **Sports pitches and swimming pools** (pitches mapped at 19 of 24 fields,
  0.3 % of the ground). Too small to be what a visitor notices.

![Regina, runway 26, without and with the snow that lay there on 27 December](img/snow-regina.jpg)

Regina from behind the aeroplane, `?start=CYQR&snow=0` and `?snow=20`
(software rendering). Frame brightness 124 → 162 of 255; the runway, the
taxiway and the painted roads keep their own colour.

## What was built

`src/fly/snow.js` (the asking and the arithmetic, no Cesium) and a method on
the sky, `sky.snow(look)` in `src/fly/sky.js`. Test: `npm run test:snow`
(a second, offline; `-- --live` asks about six fields).

- One request of a few hundred bytes to Open-Meteo for `snow_depth` where
  the aeroplane is; again after 20 km or half an hour; after a failure not
  for two minutes. Without an answer the ground is bare, as it was.
- Under 1 cm nothing changes. From 4 cm the ground is covered; between, it
  is drained of colour first and lightened after, so it is never a brighter
  green on the way.
- Covered ground is the same photograph through three controls an imagery
  layer already has: saturation × 0.08, gamma × 0.667, brightness × 7. In
  the order GlobeFS applies them that is `7 · p^1.5`, grey: a meadow of 0.25
  comes out at 0.88 and a spruce wood of 0.12 at 0.29, so fields are white
  and woods and hedges stay dark. Chosen by looking at Sentinel tiles of
  Regina, Samedan and Bishkek put through the same arithmetic. A plain
  multiplication leaves meadows grey; Cesium's `contrast` pivots on mid
  grey and would have turned snow black at night.
- No texture, no draw call, no shader of our own: three uniforms on layers
  that are drawn anyway.
- The multipliers are folded into the brightness `sky.js` already writes for
  night and overcast and into the saturation and gamma it writes for the
  colour of the light, so snow at midnight is dark, only less so.
- Left as they are: the roads painted on the ground (the layers mark
  themselves `drawn`: a ploughed road), drawn runways and aprons, buildings,
  trees, water, and the city lights at night.
- `?snow=0` is bare ground whatever the model says; `?snow=20` is twenty
  centimetres anywhere.

## What it does not do

- **One answer for the whole view**, where the model's cells do not sort
  by height. In the mountains there is a snow line now (below). What is
  left: when the aeroplane's own cell is white, every photograph is, down
  to a valley floor that may be bare.
- Lakes do not freeze, trees carry no snow, and the runway is always
  cleared. (Roofs do since round 136, see the end of this page.)
- Sea ice: the model says nothing over water and nothing is drawn.
- The model's snow is a forecast model's snow. It is not checked against a
  station; a SYNOP or METAR remark would be the place to look.
- Not seen on a GPU or from the air. The look was judged on flat tiles and
  on one software-rendered frame on the ground at Regina; an approach over
  woods and a town under snow has not been looked at.
- The corner map keeps its summer photograph.

## The snow line (round 59, 28 December 2026)

The round looked at the showcase itself. The fields this project was built
round are alpine, and that day the model had no snow at Innsbruck, Chambéry
or Sion: so the Nordkette, the Belledonne and the Valais stood over them in
the green of an August photograph, in the last week of December.

### What was measured

The model was asked for 25 cells within 40 km of twelve fields, each at its
own mean height (`elevation=nan`), and the answers sorted by height
(height in metres : centimetres lying):

| Field | Cells, lowest to highest | Reads as |
| --- | --- | --- |
| Innsbruck | 553:0 … 1108:0, 1161:1, 1295:2, 1323:17 … 2924:100 | line near 1,300 m |
| Chambéry | 259:0 … 1285:0, 1502:38, 1700:11, 2512:120 | line near 1,400 m |
| Sion | 546:0, 626:0, 771:0, 1338:25 … 3513:148 | line near 1,050 m |
| Samedan | 581:0 … 1057:0, 1313:22 … 2773:82 | line near 1,200 m |
| Regina | 508:16 … 679:31, all white | no line: a white prairie |
| Schiphol, Denver, Queenstown, Cusco | all bare | no line |
| Oslo | 0 to 635 m, four white cells among bare ones at any height | no line |

Not one of the four alpine sets had a bare cell above a white one. The line
is there in the data and costs nothing but asking for it.

### What was built

- The one request `snow.js` already made carries sixteen more places: two
  rings of eight at 12 and 35 km. It is still one request per 20 km or half
  hour, under 600 characters.
- `snowLineOf` sorts the cells by height and cuts between the highest bare
  one and the lowest with 2.5 cm or more. One cell may be out of place. No
  line when fewer than eight cells answered, when they span less than
  300 m, or when they are all white or all bare: then the depth under the
  aeroplane decides, as it did. With a kilometre between the two cells the
  line is put at most 300 m below the white one. With the layout that is
  shipped, the same day: Innsbruck 1,135 m, Chambéry 1,249 m, Sion 1,320 m,
  Granada 2,374 m (one Sierra Nevada cell), Regina, Schiphol, Samedan (white
  all the way down), Jackson and Gilgit none.
- The ground material that draws the sea (`water.js`) lays the snow, because
  it is the one place that has the height of the ground. Above the line,
  over a band of 110 m to either side; up to 150 m lower on a slope facing
  away from the sun and as much higher on one facing it; ragged by 120 m of
  noise that fades before it is finer than a pixel. Level ground is
  covered nine tenths, a slope of 45 degrees keeps two thirds of that and
  one of 60 a quarter, so rock shows and with it the relief the photograph
  has.
- The snow is lit, which the photographs are not: skylight blue in shadow,
  white where the slope faces the day's sun, grey under a closed deck, and
  dimmed by the same number the photographs are dimmed by at night.
- It is drawn only as far as the ground under the aeroplane is not white
  already (one minus the cover), so the two never add up.
- A line found or lost in flight fades over six seconds; one that moves,
  moves at 40 m a second.
- `?snowline=1200` puts it at 1,200 m anywhere; `?snow=0` switches it off
  with the rest.

### What it does not do

- It lies over everything painted on the ground above the line, the
  painted roads included, unlike the cover under the aeroplane.
- Woods above the line are as white as meadows; only the tree sprites
  stay dark.
- At night it is drawn at three tenths, or it would cover the city lights
  of a mountain town, which are an imagery layer under it.
- With the sky switched off (`?sky=0`) the material is not there and
  neither is the line. Google's tiles have none.
- Not seen on a GPU. Three software frames from 1,700 m over Innsbruck
  looking north are all that was looked at (`?start=LOWI&snowline=1135`,
  against `&snow=0`): the Nordkette white above the line with its sunlit
  faces lighter, the city in the valley untouched; through 8 km of haze,
  so the edge of the line itself was not judged.

## Snow in the air (2026-12-29)

All of the above is snow that lies. Snow that falls was drawn as rain: a
field reporting `-SN` got drops of water running up the windscreen and
nothing in front of it. Counted on one snapshot of every METAR in the
world (aviationweather.gov's cache file, 29 December 2026, 09:40 UTC):

| | stations | of 5,073 |
|---|---|---|
| snow, snow grains, ice pellets | 170 | 3.4 % (159 of the 2,389 north of 40° N: 6.7 %) |
| rain or drizzle | 233 | 4.6 % |
| thunderstorm | 6 | 0.1 % |

So in winter the picture was wrong nearly as often as it was right.

`snowflakes.js` (the arithmetic) and `snowfall.js` (a post-processing pass,
added before the rain so the drops on the glass are in front of it) draw
the flakes. The only input is how the camera moves through the air the
flakes hang in: its own speed, measured from where it was drawn a frame
ago, plus the reported wind, plus 1.1 m/s of fall. From that one vector:

- **On the stand** they come down past the nose and lean with the wind.
  The nearest layer (1.2 m) crosses the view at 53° a second, the furthest
  (10 m) at 6°.
- **Rolling** they start to come at you, and from 3 m/s they begin to
  draw out into lines; from 12 m/s a line is as long as the flake travels
  in 25 ms.
- **In flight** they are lines out of the point the aeroplane is going to
  through the air, which with 15 kt across at 140 kt is 6° beside the nose.

How it is laid out is in `snowflakes.js`: a Mercator map of the sky with
its poles on that line, on which everything at one distance scrolls at one
rate, four layers of it. What `npm run test:snowfall` counts, by doing in
JavaScript what the shader does (1280 x 720, 60° across):

| | flakes on the screen | of the picture |
|---|---|---|
| light (`-SN`, 0.4 mm/h) | 153 | 0.13 % |
| ordinary (`SN`, 1.2 mm/h) | 319 | 0.28 % |
| heavy (5 mm/h) | 747 | 0.63 % |
| ordinary, at 140 kt | 224 lines | 1.22 % |

As many looking at the horizon (319) as 45° up (310) and nearly straight up
at where they come from (301); no flake appears in one step; no seam round
the axis or where the grid repeats.

- It snows only when the observation says the precipitation is snow, snow
  grains, ice crystals or ice pellets (hail is frozen too, and is no
  flake: `isSnow`), and only under the top of the cloud it falls from (`precipTopM` in the sky's
  state: the lowest broken or overcast layer and what lies close on it; with no layer reported, 2,500 m
  above the station), fading out over the last 300 m.
- By day a flake is 0.92 white, so it shows against the ground and all but
  disappears against an overcast, as it does. At night it is a dark grey,
  except in the cone of your own landing light, from the cockpit.
- Paused, the flakes hang where they are, also when you look around.
- `?snowfall=2` is two millimetres an hour of it anywhere, from a clear sky
  too; `?snowfall=0` switches it off. `__fly.setSnowfall()` does the same
  from the console.
- The pass is off whenever it is not snowing. In snow it is four cell
  lookups per pixel and no texture but the picture.

`npm run test:snowfall` (seconds, in `test:veld`) and
`npm run test:snowfall:sky` (the page, in software: the shader compiles,
the pass is off without snow, about 1,100 pixels of the ground are flake with it
and none without, they fall, and paused they hang).

### What it does not do

- The drops stay on the glass in snow as well (a heated windscreen melts
  it), at the rate the observation gives.
- A flake does not keep its place when the direction of flight changes; it
  swings with it. Nothing hides a flake: from the chase camera they are in
  front of the aeroplane too.
- Snow does not settle on anything, and the runway is no more slippery.
- Lightning in a thunderstorm (6 stations of 5,073) is still not drawn.
- Not seen on a GPU. Two software frames on the runway at Bodø are all
  that was looked at: round soft flakes of three sizes over the runway,
  nothing else changed. The lines in flight have not been seen at all.

## Snow on the roofs (round 136, 30 December 2026)

The round looked at the picture from the cockpit against photographs of the
same thing. In a photograph of a village in winter the roofs are the whitest
thing in it. Here the ground went white and every building kept the roof
that was read off a summer photograph (`roofcolour.js`) or dealt from the
palette: brown and red boxes standing in a snowfield. That was so wherever
snow lay (one field in four north of 40° N on 27 December, above) and on
the alpine fields this project started with, whose villages are above the
snow line all winter.

### What was built

`src/fly/roofsnow.js` holds the sum, once in GLSL and once in JavaScript for
the test; `facade.js`, the one shader the baked boxes, the building stream
and the skyline share, lays it.

- A roof is white where the ground is: by the cover under the aeroplane
  (`snow.js`), and above the snow line where there is one, over the same
  band of 110 m to either side as the ground. The roof's own height is
  worked out per pixel from the eye's height, so a town in the valley keeps
  its roofs while the hamlet 600 m above it is white.
- By slope: everything flatter than 32 degrees is covered, nothing steeper
  than 52 degrees holds any, a wall none. `npm run test:roofs` prints what
  that gives the roofs `roofs.js` builds, under full cover: Seville's 22
  degrees 100 %, Regina's 25 degrees 100 %, Munich's 35 degrees 100 % (its
  steepest eighth 95 %), Tromsø's 36 degrees 99 % (89 %).
- A thin cover (1 to 4 cm, and the band of the snow line) is patches, a
  different pattern on every house, not a grey wash. From some two
  kilometres off, where a patch is smaller than a pixel, it is the average.
- The white is lit by the same two terms as the snow on the mountain
  (`water.js`): sky blue where the roof faces away from the sun, the sun's
  warmth where it faces it. Under a closed deck there is no sun on it and
  it is grey and a quarter darker, as the ground is. At night it is dimmed
  with the walls.
- One vector of four numbers for every wall in the world, set once a frame
  in `main.js` (`snowOnRoofs`); all zero in summer, and then the shader
  skips the branch. No texture, no triangle, no request.
- `?roofsnow=0` leaves the roofs as they were; `?snow=20` and
  `?snowline=1200` work on roofs as on the ground.

### What it does not do

- Only what `facade.js` draws: houses and blocks. Terminals, hangars drawn
  by the airport, control towers, tanks, bridges, the Dutch 3D tiles and
  the landmarks keep their summer tops; so do the trees.
- The line on the roofs is a contour. The line on the ground is ragged and
  hangs lower on the shaded side, so within the band a white roof can stand
  on bare ground or the other way round.
- With the sky switched off (`?sky=0`) there is no line on the ground and
  none on the roofs; the cover under the aeroplane still shows on both.
- Not seen on a GPU.
