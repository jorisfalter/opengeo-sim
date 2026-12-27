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

- **One answer for the whole view.** The depth is the model's at the
  aeroplane. In a valley that is green under white peaks, the peaks are
  green too until you fly up to them; the other way round a model cell that
  averages a mountainside can whiten a valley floor. A snow line by height
  needs the terrain's height in the ground shader (`water.js` has it).
- Lakes do not freeze, roofs and trees carry no snow, and the runway is
  always cleared.
- Sea ice: the model says nothing over water and nothing is drawn.
- The model's snow is a forecast model's snow. It is not checked against a
  station; a SYNOP or METAR remark would be the place to look.
- Not seen on a GPU or from the air. The look was judged on flat tiles and
  on one software-rendered frame on the ground at Regina; an approach over
  woods and a town under snow has not been looked at.
- The corner map keeps its summer photograph.
