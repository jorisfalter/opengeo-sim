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
- Lakes do not freeze, roofs and trees carry no snow, and the runway is
  always cleared.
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
