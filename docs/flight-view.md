# Flight view (Chambéry → Courchevel)

A light jet **you fly yourself**, over real terrain streamed from open data.
Same stack as the ride view — CesiumJS, open geodata, a builder that prepares
the geometry — but the vehicle flies and nobody else is holding the controls.

It asks where to begin before it puts you anywhere: a region, one of 28,000
airfields by name or code, or a field at random. The runway at Chambéry-Savoie,
the 18.6% slope at Courchevel Altiport, short final into it, or anywhere on
earth — the terrain and the satellite imagery are global, and the menu takes
coordinates too. The autopilot is a button, not the default.

Entry point: `fly.html` → `src/fly/main.js`.

## Run it

```bash
npm run build:airport -- --airport lflb
npm run build:airport -- --airport lflj
npm run dev   # then open /fly.html
```

| Parameter | Meaning |
| --- | --- |
| `aircraft` | `pc24` (the default) or `a380`. The start menu asks as well |
| `tower` | `0` empties the field: no other aeroplanes on it, no controller, no radio |
| `air` | `0` gives back Cesium's sky with billboards and sheets; `high` marches more pixels, for photographs |
| `namen` | `1` writes the names of buildings and piers in the air again |
| `traffic` | `1` puts other people's aeroplanes in the sky from the start; otherwise they are off and `T` switches them on |
| `start` | a place from `src/fly/places.js` — the six airfields `lflb` `lflj` `lsgg` `lfli` `lflp` `lfhm`, or `final`, `tarentaise`, `montblanc`, `matterhorn`, `amsterdam`, `grandcanyon`, `fuji` — **or the code of any field in the world index**, such as `eham`, `lszs` or, for a field without an ICAO code, OurAirports' own number (`de-0062`). Giving it at all skips the start menu, which is what makes a shared link land where it says |
| `lat`, `lon`, `alt`, `hdg`, `speed` | start anywhere instead; `alt` is metres above sea level |
| `view` | `cockpit`, `chase` or `free` |
| `res` | how many pixels the world is drawn with per CSS pixel. The default is the screen's own, capped at 2 (phones excepted); `res=1` is Cesium's own default and what this used to do |
| `sharpen` | a contrast-limited sharpening pass over the scene, off by default. `sharpen=0.6` is a good place to start |
| `fdm` | `jsbsim` (the default) or `simple` for the point-mass model, which has no atmosphere and so reports true airspeed as indicated |

```
/fly.html?start=lflj                     on the slope at Courchevel
/fly.html?start=lfpg&aircraft=a380       an A380 on 26R at Charles de Gaulle
/fly.html?lat=46.02&lon=7.75&alt=4200    somewhere above the Valais
```

### Controls

| | |
| --- | --- |
| Arrows | nose and roll — down is nose up, as on a stick |
| `W` / `S` | throttle (also `PgUp`/`PgDn`, `=`/`-`) |
| `A` / `D` | roll, for flying one-handed on the left of the keyboard |
| `Q` / `E` | rudder, and nosewheel steering on the ground — also the `◀ ROER ▶` buttons, held down |
| `[` / `]` | trim |
| `G` `F` `B` `V` | gear, flaps, brakes, speedbrake |
| `M` | control law: assisted or direct |
| `P` | autopilot: off → heading and height → your own plan → the valley route → off |
| `J` | engine and airflow sound |
| `N` | the moving map |
| `R` | the flight plan, and where you are going |
| `C` `L` `space` `1` `2` | camera, start picker, pause, time rate |
| click | the mouse becomes a yoke (towards you is nose up); `Esc` or an arrow key lets go |

There is also a **strip of buttons** in the corner — throttle lever, brakes,
gear, flaps, autopilot — so the aeroplane can be flown with a trackpad and
nothing else. That is not a convenience: the throttle was on `PgUp`/`PgDn`
alone to begin with, which on a MacBook keyboard is `Fn`+arrow, and a throttle
nobody can find is an aeroplane that does not move.

A **gamepad** is picked up as soon as it is moved: sticks for roll, pitch and
rudder, triggers or the right stick for the throttle, face buttons for brakes,
gear, flaps and camera. Nothing to configure.

On a **touch screen** the right half of the glass is the stick — a thumb put
down anywhere and dragged — the strip down the left edge is the throttle, and
a row of buttons along the bottom does brakes, gear, flaps, autopilot, tilt
and sound. The same thumb is the tiller on the ground (`groundSteer` in
`controls.js`). Until 2026-12-25 it was not, and since the pedals were `Q`,
`E` and two buttons in a strip that a touch screen hides, a phone or a tablet
could not steer on the ground at all: measured in a touch browser at Samedan,
brake off, a third of the power, thumb hard right for twelve seconds — 0.0° of
turn, and about 300° with the tiller.

It is a tiller and not a rudder, for two measured reasons (`npm run
test:stuur`, the browser's own model in Node). A thumb is on the glass to lift
the nose at rotation and never goes straight down; and a thumb put down early
to wait for rotate speed does not wait in the middle, while any pedal at all
takes the heading hold off and leaves the aeroplane holding whatever the nose
had swung to. So: sideways travel goes to the pedals in full up to 25 kt over
the ground, fades from there and is nothing from 50 kt on; the first tenth of
the stick (48 px of thumb) is dead; and a drag that is more down than sideways
does not steer. Metres off the runway's axis at lift-off:

| | PC-24 | A320 | A380 | Concorde |
| --- | --- | --- | --- | --- |
| no thumb at all | 0.1 | 0.4 | 0.6 | 0.7 |
| thumb = pedals at every speed, 0.21 sideways while rotating | 48.9 | 23.7 | 84.3 | 33.8 |
| tiller to 50 kt, narrow dead band, thumb 43 px off-centre all the roll | 88 | 84 | 97 | 96 |
| as built, thumb 0.33 … 1.0 sideways while rotating | 0.2–0.4 | 0.5–0.6 | 0.6–0.7 | 0.7–0.8 |
| as built, thumb 43 px off-centre all the roll | 0.1 | 0.4 | 0.6 | 0.7 |

Twelve seconds of full thumb at taxi speed turns the PC-24 491°, the A320
186°, the Concorde 174° and the A380 97°. Above 50 kt nothing has changed: the
aeroplane holds the heading it has, which is what keeps a landing roll
straight until it has slowed enough to turn off. Tilt does not steer — a phone
held in two hands is never quite level — but the thumb works with tilt on.

Input runs on real elapsed time while the simulation step is clamped, so the
throttle lever takes the same two seconds to travel whether the machine is
managing sixty frames a second or six.

Touching the controls disengages the autopilot, the way it would in the
aeroplane.

**A letter is the one printed on the key.** Until 2026-12-28 the keys were
read by their position on an American keyboard (`event.code`). On a French or
Belgian keyboard that left `W` and `M` dead, made `Q` roll instead of rudder
and let the comma switch the control law, so the take-off coach's "hold W"
could not be followed; on a German one `Y` did not call the tower. `controlOf`
in `controls.js` now takes the printed letter, and the position only when the
key prints nothing that is a control: Cyrillic, the unshifted digits of a
French row, and the French `Z`, which sits where `W` is and still opens the
throttle. `npm run test:keys` presses them all.

**A focused text field owns the keyboard.** Every control here is a letter,
and the axis keys have to swallow their own keypresses — a `W` that scrolls
the page is not a throttle — so the window-level listener that reads them was
also reading what people typed into the search fields. Typing a destination
dropped the `E` and the `D` into the rudder and the roll and handed the `L` to
the start menu; in the coordinate fields, where `-` and `.` are trim and
rudder, `-5.3` arrived as `53` and a negative longitude could not be entered
at all. An input, textarea, select or contenteditable now takes the lot while
it has the focus, and a focused button keeps its own space and return, so
clicking `Gear` and then pressing space works the button instead of pausing
the simulation.

![The head-up display on the runway at Chambéry](img/fly-hud-chambery.png)

![Free flight past Mont Blanc, outside view](img/fly-free-montblanc.png)

![The moving map over the Tarentaise, with the route to Courchevel](img/fly-map-tarentaise.png)

![Final approach to Courchevel, flown by JSBSim over IGN imagery](img/fly-jsbsim-final-courchevel.png)

## What stands on the ground

Twenty-one boxes of scenery, one around each place the aeroplane gets close to
the ground, built by `scripts/build-scenery.mjs` and loaded only when you fly
near them — sixteen kilometres by default, which is as far as you can see a
village:

```bash
npm run build:scenery -- --area courchevel
```

The same run writes `public/scenery/boxes.json`, which is the list the viewer
reads: every box there is, with its corners and its loading radius. It used to
be typed a second time in `main.js`, and that is the kind of duplicate nothing
ever reports — a box that is baked but not listed is never near, so it is
never missed. Baking a city is now all it takes to be able to fly over it, in
this viewer and in the ones that vendor `scenery.js`.

**Buildings** are OpenStreetMap footprints, each with a real height where OSM
knows one — a `height` tag, else storeys times three, else a guess from what
kind of building it is, which is still better than making every house the same
box. Each one is placed on the ground elevation measured at its own centroid,
so a village on a slope steps down the hillside instead of floating on a plane.
An area is one batched Cesium primitive: six thousand separate ones would be
six thousand draw calls.

| area | buildings | woods |
| --- | --- | --- |
| Courchevel | 2059 | 224 |
| Méribel | 1768 | 108 |
| Megève | 4512 | 154 |
| Moûtiers en Bozel | 4454 | 28 |
| Alpe d'Huez | 818 | 26 |
| Chambéry, Aix, Albertville, Annecy, Annemasse, Genève | 6000 each (capped) | 115–470 |
| JFK and Jamaica, Lower Manhattan, Midtown | 6000 each (capped) | 24–106 |

### What New York cost to add, and what it found

A landing at JFK came out in flat country, which was correct: all eighteen
boxes were in the Alps, the Benelux and London, and outside a box there is
nothing. Three boxes fixed that. Baking them found two bugs that would have
spoiled them anyway, and both had been there since the first alpine village.

**The height ceiling threw away the skyline.** A tagged height was accepted
only below 400 m, as a guard against nonsense, and above that the building
fell down the ladder to its storey count or to a guess from its type. That is
exactly backwards in a city: the tags are most reliable on the towers, and the
towers are what you see. The ceiling now sits at 900 m — one building on
earth stands above that and it is not finished.

| building | tagged | what it was drawn as |
| --- | --- | --- |
| One World Trade Center | 417 m | 9 m — no storey count, so a guess by type |
| Central Park Tower | 472 m | 296 m |
| Empire State Building | 443 m | 308 m |
| 111 West 57th | 435 m | 254 m |
| 432 Park Avenue | 426 m | 266 m |
| 270 Park Avenue | 423 m | 182 m |

The first row is the one worth keeping: the tallest building in the western
hemisphere was a nine-metre shed. It is tagged `building=commercial` with no
storey count, so once the height was refused there was nothing left but the
table of guesses, and the table's guess for a commercial building is nine
metres. A ladder of fallbacks is only as good as its top rung.

**And the box loaded too late to be seen.** Sixteen kilometres is the radius
for a village. Manhattan stands twenty-one kilometres from the runway at JFK,
so it was never loaded while you were looking straight at it. A box may now
name its own radius; the two Manhattan boxes ask for thirty-four kilometres,
and `register(id, bbox)` keeps working for the ones that do not care.

**And the lit windows were all in the towers.** A baked file is sorted by
volume, and `lightWindows` walked it from the front until its sixty-thousand
budget ran out. In a village that lights everything; in Midtown it lit 260
buildings and left the other 5740 black. The stride is now set from a sample
of the file, so the budget is spread over the whole box, and a phone gets a
quarter of the budget rather than every fourth building — which at this
density was no reduction at all, because a stride of four still met the same
cap.

| box | screen, before | screen, after | phone, before | phone, after |
| --- | --- | --- | --- | --- |
| Midtown | 260 lit of 6000 | 1500 | 1500 (52 954 points) | 400 (14 710) |
| Lower Manhattan | 955 of 6000 | 2000 | 1500 | 667 |
| JFK and Jamaica | all 6000 | all 6000 | 1500 | 3000 |
| Courchevel | all 2059 | all 2059 | 515 | all 2059 |

The last row is the trade: a phone now draws all of Courchevel's 3466 window
points instead of a quarter of them, because the rule is a budget and the
village never reaches it. That is the right way round — the fill rate was
never spent on villages.

Two smaller things the same review found. Overpass returns every way that
*touches* a box, so the 35 buildings on the line between Lower Manhattan and
Midtown were baked into both files, drawn as two coplanar extrusions and lit
twice; the centroid now decides which box a building belongs to, with the
north and east edges belonging to the neighbour, so adjacent boxes tile
without a seam or an overlap. And `registerAll()` returning nought in silence
would have been the same invisible failure the index was written to end —
no box registered means every city on earth is flat — so it says so now.

One more thing came out of the bake: `elevations()` asked IGN for every point
and fell back to the Terrarium tiles whenever IGN answered ‑99999, which is
its way of saying "not my country". For New York that is a refused request per
fifty points, all of them. One probe at the centre of the box now decides.

**The Netherlands is different, and better.** PDOK streams the whole country
as LoD 2.2 3D Tiles — real roof shapes from BAG footprints and AHN heights,
with 8 cm aerial photography under them — so there is nothing to build and
nothing to store. The tileset switches on when the aeroplane is over the
country and off again when it leaves. It is what the Alps would need a week of
work to match, and it is the argument for national open data in one tileset.

Flanders has an equivalent, 3D GRB at LoD 1 under a free licence, but it is a
download behind an account rather than a streaming service, so the Flemish
boxes — Hasselt-Kiewit, Genk, Lommel — go through the OSM builder like the
Alps.

A note on that builder: IGN's elevation service is *not* worldwide despite its
`wld` resource name. Over Belgium and the Netherlands it answers −99999. So
anything it will not answer for now falls back to the Terrarium tiles, which do
cover the globe and which the rail builder already used.

**Trees** are scattered through the OSM woods and clamped to the terrain, so
none of them needs a height: the GPU puts them on whatever the ground turns out
to be. The sprite is *drawn* in `src/fly/trees.js` rather than downloaded — a
spruce is a triangle and a trunk, the Alps are full of them, and drawing it
means there is no asset to ship and no licence to honour. They fade in around
two kilometres and are gone by five, and a phone plants a sixth as many as a
desktop because it has a fraction of the fill rate.

## Asking where to begin

Opening `fly.html` used to put you on runway 36 at Chambéry whether that was
where you wanted to be or not. The picker that could take you somewhere else
existed only once you were already flying — the wrong way round, because
choosing where to go is the first thing you want to do and was the last thing
offered.

`src/fly/start.js` now asks first, and it asks over the load rather than before
it. The menu goes up immediately; the airfield JSON, the terrain, the imagery
and JSBSim carry on behind it, with the loading line reporting at the foot of
the sheet; the answer is awaited only at the moment the aeroplane has to be put
somewhere. Choosing therefore costs nothing — by the time most people have read
the regions the model is ready. A menu over a frozen screen looks like a menu
over a broken simulator, which is why the status line is there at all.

Three ways to answer, which is the shape of the question:

- **A region** — the groups in `places.js` as tabs, opening a list of
  hand-picked fields with a sentence each. Closed to begin with: opened, a
  region's thirteen fields push the other two ways off the bottom of the sheet,
  so the menu would offer three and show one.

  One of them, **Altiports**, is a group a place can belong to *as well as* its
  own region, which is why `places.js` grew an `also` field and a `groupsOf`
  helper. Courchevel belongs in Savoie and among the altiports both, and asking
  people to guess which of the two lists it was filed under is asking them to
  guess. Eight fields: the four built Savoie altiports, plus La Motte-Chalancon
  in the Drôme, Peyresourde-Balestas at 1,584 m in the Pyrenees, Lukla, and Ua
  Pou in the Marquesas. The last four come out of the index, so they have the
  right strip on the right heading and **no surveyed slope** — Lukla's 11.7% is
  not there. That is the one thing an altiport is about, so they are a place to
  fly from, not the real approach.
- **Any airfield on earth** — the same search as in flight, over the 28,000
  field index, with runway length and surface on each hit.
- **A field at random**, on two dice. One draws from the whole world; the other
  only from inside the aerial photography — France, Switzerland, South Tyrol,
  Austria, the Netherlands, Flanders and, since 2026-11-28, Spain, the
  Balearics, the Canaries and Portugal — because a random field in the middle
  of Kazakhstan is a grey Sentinel-2 smear with a runway drawn on it. Both ask
  for a paved runway of at least a thousand metres and for a field the
  simulator can actually line up on, so the dice cannot hand you somewhere it
  will then fail to place you.

  The four Iberian boxes are a bug fix rather than a feature: Spain and
  Portugal were wired in on 24 November and this list was not told, so for
  four days the sharp die could not land on either of them — 25 cm over two
  countries the simulator was already drawing. Germany is still missing from
  it for a better reason: its photography is fourteen state services with
  fourteen rectangles and two states with none, so a single box would promise
  Hamburg and Bremen something they do not have.

- **On the runway or at a stand**, which is a second row rather than a fourth
  way of answering: it applies to whichever of the three you picked. See "And
  out of the stand again" below.

The answer is written into the URL with `history.replaceState`, so a reload
lands where you chose instead of back at the menu, and the link is shareable.
A URL that already names `start`, or `lat`/`lon`, skips the menu entirely —
every link that worked before still works and lands where it says. `start` now
also takes any ICAO code in the index, not only the curated ids, which is what
the search box and the dice hand back.

## Any airfield in the world

`npm run build:airports` turns **OurAirports** into a 4.2 MB index — 1.4 MB
over the wire. 29,460 fields with at least one runway, 34,772 runways, from
86,000 entries. Each runway row carries its two end coordinates, the published
length, width and surface, the two runway numbers, and then three extras that
are only written when they are not empty: the displaced thresholds, the two
threshold elevations, and whether the runway is lit. Open the start picker, type a city, a name or a code, and you are
lined up on the longest runway.

**Found by what you would type.** The search matched the ICAO ident and the
official name and nothing else, and the official name of the airport of New
York is "John F. Kennedy International Airport". Measured with the search as
it was, over the 1,166 fields OurAirports calls a large airport: 51 came up
first for their own three-letter code, and 642 were among the first eight for
their own city; "new york" found Stewart, "jfk", "cdg" and "lukla" found
nothing, and nothing was also what the menu said about it.
`npm run build:names` writes `public/airports/names.json` beside the index —
the IATA code (7,477 fields), the municipality where the name does not already
say it (17,575) and up to four other names OurAirports lists (2,039: Idlewild,
Lukla, NYC) — 572 kB, 208 kB over the wire, fetched when the search box is
first touched and not before. The order is: the exact ident, the exact
three-letter code, idents that begin with what was typed, then names, towns
and other names — the whole word before a word that starts with it before a
word that contains it, and the longest runway first within each. Punctuation
is a space on both sides, so "paris orly" finds Paris-Orly. After, over the
same 1,166: 1,165 first by code and 1,165 in the first eight by city.
`npm run test:search` keeps a version of that measurement that needs no
download: every field with a code and 3 km of runway, 1,243 of 1,243 first by
code and 530 of 530 by a town their name does not say. A keystroke reads every
field and costs about 10 ms in Node; looking a field up by its ident no longer
reads any name at all. The file is
optional, like the runway corrections: without it the search is what it was.

**Found by where you live.** That town is the one an airport is filed under,
and most towns have no airport filed under them. Measured over GeoNames with
the names file loaded, typing the town's own name: a field within 150 km came
up for 74 % of the 637 cities of about a million and more (not for Bekasi,
Depok or Callao),
for 29 % of the towns of 100,000 to 300,000 and for 14 % of those of 15,000
to 30,000. `src/fly/towns.js` adds the towns themselves —
`node scripts/build-town-search.mjs` writes the 31,807 of 15,000 people and
more from the cells in `public/places/` into `public/places/search.json`,
778 kB and 371 kB over the wire, fetched at the third letter of the first
search — and answers a town with up to three fields around it: distance
counted against runway length (`(km + 6) / √(runway km)`), so Utrecht offers
both Hilversum's grass and Schiphol; an air base and a field the aeroplane on
the menu cannot use behind the others; nothing three times worse than the
best. Each says how far and which way ("12 km W of Bekasi, West Java,
Indonesia"). What follows the town has to be its region or country ("paris
tx", "san jose costa rica"), and "st", "saint" and "sankt" are one word. An
airfield that carries the query as a whole word stays on top, a town of
exactly that name comes next, and airfields that merely contain the letters
after that: "gent" is Ghent before Port-Gentil. After, same measurement: 100 %,
100 % and 98 %, and 95 % or more in the four rows that show without
scrolling. `npm run test:search` prints it. The file is kept by country and
region as text and a search reads the regions as text, taking apart only the
ones that have the letters: 5 ms when it lands instead of 230, about 2 ms a
keystroke on top of the airfields. Without the file the search is what it was.
Towns under 15,000 are not found.
What it still cannot do is a place that is not an airfield's town: "st moritz"
finds nothing, because Samedan is where the runway is. (2026-12-25)

**Found by what you call it yourself.** GeoNames files a town under one name,
mostly the English one, and a visitor types their own: "den haag",
"bruxelles", "genève", "antwerpen", "москва" and "東京" found nothing, and
"roma" and "wien" found the airport of Roma in Queensland and one in Alaska
named after Ralph Wien. Measured over the 3,574 names that the cities of
100,000 and more have in the first language of their own country and that are
not the name on file: a field within 150 km of the city in the first four rows
for 4.1 %. And for the 878 German, French, Spanish, Italian and Dutch names of
the cities of 500,000 and more: 21.4 %. So a town in `search.json` now carries
what else it is called, from GeoNames' `alternateNamesV2`: the names in the
first three languages of its own country and in English; for a city of 100,000
also the German, French, Spanish, Italian, Dutch, Portuguese and Polish ones
("Aken", "Mailand", "Nueva York"); for a city of a million twenty-two more
languages, other scripts included. Not the historic ones, and none that only
adds words to another ("City of Brussels") — words in front only count as
that in English, or "Санкт-Петербург" would be lost to "Петербург". 22,594
names for 10,253 of the 31,807 towns. A town answers to them as a whole name or its beginning, never
as a later word; a town of that very name goes first ("monaco" is Monaco, then
Munich), and the beginning of another name goes behind the beginning of a
town's own ("pari" is still Paris, not Porirua, Pari-ā-Rua in Māori); two
signs are enough where a town is written in two (東京, 서울). A city found this
way, when no town has the name outright, goes before the airfields elsewhere
that merely carry the word; an airfield at that city stays in front ("milano":
Linate first), and so does one whose code is what was typed. After, same two
measurements: 90.3 % and 89.0 %; a recount at the review, one name in
four of 3,845, gave 4.4 % -> 88.7 %. What is left is mostly city districts
and spellings GeoNames does not tag with a language. The file went from 778 to 1,075 kB, 371
to 538 kB over the wire, still fetched only at the third letter of a search; a
keystroke costs what it did (about 20 ms in Node with the airfields). `npm run
test:search` names two dozen of them and prints the share of the file's own
other names that find their town (3 % with the names taken out, 99 % with
them). `node scripts/build-town-search.mjs <dir>` reads them from
`cities5000.txt`, `alternateNamesV2.txt` (205 MB zipped) and
`countryInfo.txt`; without the directory it carries over the names the file
already has. (2026-12-29)

**Near me.** The same list without typing: the button beside the search box
asks the browser where it is (permission is only asked after the press) and
`fieldsNearYou` in `towns.js` answers with up to six fields, by the same
distance-against-runway rule, each with "12 km NW of you". From 531 towns
sampled over every continent 527 have one within 150 km; where there is none
the circle grows to 600 and then 2,500 km. The position is used in the page to
sort the index and is not stored or sent; only the code of the field that is
then chosen goes into the URL, as with every other start. A refusal says so
and points at the search box; without https there is no button.
(2026-12-28)

**Four runways was a cap and Schiphol has six.** The build kept the four
longest runways at each field, which is plenty at 33,729 of the 33,782 fields
that have one — and at Amsterdam it quietly dropped the Zwanenburgbaan
18C/36C and the Oostbaan 04/22, so the glass would not offer a glide path to
a runway you could see out of the window. Counted over the whole of
OurAirports: 53 fields have more than four open runways of 500 ft or more,
the cap was throwing away 84 runways in the entire world, and three fields
have eight, which is the most anywhere. The cap is now eight, and the index
grew by 57 runways and 105 kB. (2026-11-28)

The index is fetched in the background as soon as the aeroplane is flying,
not only when somebody searches. That was a real bug rather than a nicety:
the fetch used to be triggered by the search box or by a start place that
names an ICAO code, and the built fields — Chambéry, Courchevel, Geneva —
name none. Take off from one of those and the index never loaded, so the
moving map drew no airfields at all, anywhere.

Its elevation comes from the terrain rather than from the data. OurAirports
gives a height above sea level, this viewer works above the ellipsoid, and the
difference between the two is a different number in every part of the world —
so the ground is sampled where the aeroplane is about to stand. Checked against
Samedan, the highest airfield in Europe: placed at 1712 m against a charted
1707 m, lined up on runway 03.

What you do not get outside the built fields is pavement: no asphalt, no
markings, no surveyed slope. You are standing on the terrain mesh at the right
place and heading. The nine built airfields below are the ones with real
geometry.

**Standing in the grass beside the runway.** `?start=LFMA` put the aeroplane
down at Aix-les-Milles on the grass, east of the pavement and short of it.
Measured against the IGN orthophoto by sampling the brightness across the
strip at nineteen stations along it, OurAirports' line for LFMA runs **57 m
east of the real centreline and 97 m too long**. The airport record's own
position sits 60 m west of that line — which is to say on the centreline,
within the accuracy of the measurement. Two independent errors do not agree
like that, so it is the runway ends that are wrong and not the airport point.

The index is crowd-sourced and the two end coordinates are the weakest thing
in it. `runwayLine` in `src/fly/airports.js` now corrects them, in order of
how sure the correction is:

| | |
| --- | --- |
| **The length is the declared one** | `length_ft` is published; the distance between the end coordinates is whatever the person who plotted them managed. They disagree by more than 40 m on one surveyed single-runway field in six. The line is trimmed to the declared length about its own middle. |
| **A line that cannot measure itself cannot place itself** | When those two lengths disagree by more than 40 m the ends are demonstrably wrong, and the only other evidence is the airport position. If that is 10–150 m to one side, the line slides sideways onto it. Outside that band, nothing: under 10 m there is nothing to win, over 150 m the airport point is the terminal building. It fires on 2.3% of fields. |
| **Ends that are not ends** | 158 rows have the same point twice, or two points 8,000 km apart. Those are laid out around the airport position on the heading in the runway number (a compass heading: see below), the way the build step already handles the fields whose ends were never surveyed. `?start=` on one of those used to teleport you a continent away. |
| **The displaced threshold** | 3,746 runways have one and we were throwing it away. At LFMA it is 50 m, at Schiphol 18R 270 m, at Chambéry 18 230 m. |

### A runway number is a compass heading

Half the runways in the index (17,655 of 34,829) have a length and a name and
no end coordinates; the build lays them out around the airport position on the
heading in the number. Until 27 December 2026 that was ten times the number,
drawn as a true bearing. The number is magnetic. Measured on the 17,007
runways whose ends *were* surveyed, as the angle between the number and the
line through the ends (`npm run test:magvar` prints it):

| the number read as | middle error | more than 15° out |
| --- | --- | --- |
| a true heading | 5.5° | 2,260 (13%) |
| a magnetic heading (World Magnetic Model 2025) | 3.3° | 197 (1.2%) |

Fifteen degrees matters twice. It is a runway lying across the one on the
photograph, with its ends 300–500 m in the bush; and it is the limit past
which `checkRunways` no longer takes OpenStreetMap's runway for the same one,
so neither the baked fix table nor the live check at the field put those
back. Recife's 3 km runway 18/36 lies on 162° and was drawn on 180°, 484 m out
at the ends; São Luís, João Pessoa, Macapá and Teresina the same, and every
strip in Brazil (compass 20° west), New Zealand (20° east), South Africa and
Alaska.

`src/fly/magvar.js` is the model (public domain, degree 12, 3 kB of
coefficients, held to NOAA's published test values within 0.005°), and
`bearingOfNumber` is the rule: number × 10 plus the declination at the field.
Two exceptions, both found in the data rather than assumed: a name that says
so (`17T`) is true already, and Arctic Canada numbers every runway on true
north — the surveyed fields north of the line in `CANADA_TRUE_EDGE` agree
with their number to 3°, read through the compass they are 11–43° out.
Antarctica (found in review) is left on the bare number as well: its
stations number on true or grid north, and read off the compass Williams
Field's skiways turned 140°. Its eight runway rows are as they were.

The fix table was rebuilt on the turned index, and for a laid-out runway
`build-runway-fixes.mjs` now tries the number both ways, because about three
in a hundred were written down by somebody reading a farm strip's direction
off a map (308 more matches). Over the 16,047 fields whose longest runway is laid out, against the
OpenStreetMap strip of the right length within a kilometre of the field
(9,812 have one), whatever the angle between them:

| | before | after |
| --- | --- | --- |
| index runways recognised in OpenStreetMap, whole index | 22,368 | 24,479 |
| drawn runway more than 10° off the strip | 2,765 | 734 |
| a drawn end more than 60 m off the strip | 3,475 | 1,649 |
| the same, hard runways of 850 m and more (what the dice roll) | 736 of 1,563 | 201 |
| the same, South America only | 1,334 of 2,382 | 363 |

2,213 fields moved more than 30 m closer and 198 further away; the 198 are
nearly all strips that matched nothing before either. Where OpenStreetMap has
no strip (6,235 fields) there is nothing to measure against, and the first
table is the estimate. The index itself changed in those 17,498 runway rows
and nowhere else: it is the committed snapshot of OurAirports as the new
builder writes it, not a fresh download.

The start point is then measured **back from the middle of the strip**, not
forward from an end coordinate: the middle is the part of the line worth
trusting, because an error at either end moves it by half as much and two
equal errors move it not at all. Back by half the declared length, forward
again past the displaced threshold and 5% of the length (30–90 m), so you are
past the piano keys with the whole runway in front of you.

For the ordinary field none of this moves anything much: the median start
shifts 18 m, the ninetieth percentile 54 m, and for every field whose line was
left alone the start is still exactly on it. At LFMA it is the difference
between the grass and the centreline.

**Rozas, where the record is consistent and wrong.** `?start=LERO` put the
aeroplane in a field 550 m west-north-west of the runway at Rozas, by Lugo.
None of the four corrections fires there, and none of them should: the two
ends measure 1193 m against a declared 1200 and bear 36 for a runway called
04. The line is internally perfect, and translated as a unit.

The airport position is 501 m to one side of it, which looks like the
signature of exactly that — until you look at Burgos. Single runway, 2100 m,
airport position 444 m to one side, the same numbers to within a tenth, and
there the line is on the asphalt and the airport position is the apron. 327
single-runway fields sit in that band with their length agreeing, and nothing
in the record separates the two cases.

Nor does the terrain. A runway is flat, so a line across a slope is not on
one; sampled at twenty-five stations on the Terrarium DEM, Rozas' wrong line
spreads 11.9 m, its real line 9.7 m, and Burgos' correct line 12.2 m. Galician
heath at 30 m postings is as flat as a runway. The test is not useless — El
Castaño's line spreads 73.9 m against its real 16 m — but it cannot see this.

What settles it is the photograph, now that Spain has one at 25 cm. The
centreline was fitted by principal axis to the pavement pixels in a corridor
around the strip and the thresholds read off the coverage profile along it:
**1202 m of pavement against a declared 1200, 45–48 m wide against a declared
45, bearing 35.1**. Its midpoint falls 2 m from the published airport
position, which is the second measurement agreeing with the first. Those two
ends are a `MEASURED` table in `src/fly/airports.js`, applied as the index is
read so that the map and the start cannot disagree, and the take-off roll is
now on asphalt at every station from the piano keys to the far threshold.

**Then all of Spain.** Rozas is unlikely to be alone, so all 137 Spanish
fields in the index went through the same mill: score the line the record
gives, search the neighbourhood for the best runway-shaped line, draw both on
the photograph, and look.

Runway-shaped is defined without colour — a band of one material flanked on
both sides by another — because Spanish asphalt runs from Rozas' pale grey
through El Castaño's blue to Beas de Segura's warm sand. Two further tests
were tried and thrown away. Measuring the band's width should tell a 23 m
taxiway from a 45 m runway; it wanders onto the shoulders and reported 193 m
for Ciudad Real's runway. Looking for the painted centreline should be
decisive, since a runway is marked and a taxiway is not; at 1.75 m to the
pixel the markings are under the resolution, and the test fired on a bright
apron instead.

So the search cannot be trusted to decide. Worse, it is biased the wrong way:
**a taxiway is more uniform than a runway**, having no markings, no rubber and
no patched thresholds, so it scores higher. At Ciudad Real, Bilbao, Albacete
and Alicante that is exactly what it picked — the parallel taxiway, 200 to 330
m from a perfectly good runway. The search only draws; the eye decides, on
twenty-three contact sheets.

Twelve fields were wrong, and every one of them is small. All the large
airports are right — Madrid, Barcelona, Palma, Seville, Bilbao, Málaga,
Santiago, the Canaries — which is what you would expect of fields a thousand
people have looked at. That includes Getafe and Zaragoza, where PNOA blurs the
photograph for being military and the line still lands on the strip under the
blur.

| | shift | what the record had you on |
| --- | --- | --- |
| LECT El Castaño | 1301 m, 106° | the same threshold, then off into the hills |
| LEBE Beas de Segura | 516 m | the olive terraces north of the field |
| LEMR La Morgal | 344 m | the grass south of the runway |
| LECD La Cerdanya | 307 m | the grass beside the strip |
| LETI El Tietar | 215 m | the scrub east of it |
| ES-0219 Camarenilla | 202 m | the dirt short of the threshold |
| ES-0069 Air Marugán | 176 m, 58° | across the runway, not along it |
| LEGY Garray | 135 m | the apron, among the parked aeroplanes |
| LEOC Ocaña | 116 m, 10° | on at the west end, in the fields by the east |
| LECF Calaf-Sallavinera | 92 m, 8° | crossing the strip diagonally |
| ES-0088 Benagéber | 57 m, 19° | crossing the cleared strip |
| LERE Requena | 33 m, 10° | crossing the strip near its middle |

Each line was read off the orthophoto at zoom 18, about 1.3 m to the pixel,
threshold to threshold, and checked by drawing it back over the photograph
with the start point marked. Ten of the twelve come out within 4% of the
declared length. Headings mostly agree with the runway number; where they do
not — Beas de Segura measures 101 for a runway called 09, Benagéber 102 for
one called 12 — the photograph wins, because a painted number is rounded to
ten degrees and sometimes to the magnetic north of decades ago.

One thing had to change in the code beyond the table. A measured line must not
be corrected towards anything: rule 2 slides a suspect line onto the airport
position, and at Garray and Air Marugán the airport position *is* the apron,
so it dragged the aeroplane straight back off the runway it had just been put
on. Runways from the table are now marked, and the four corrections leave them
alone.

Two Spanish fields are still open. At Los Martínez del Puerto the record's
line is clearly not on anything, but neither is anything else obviously a
runway — the candidate strip runs 170 for a runway called 15. La Llosa is a
microlight strip in a marsh where half the record's line is in the water and
the dry part is 280 m against a declared 350. Both are noted in `TODO.md`
rather than guessed at. Only each field's *first* runway was checked, which is
the one `?start=` puts you on; second strips are drawn on the map from the
record as they always were.

This is also why it is OurAirports and not X-Plane's `apt.dat`: `apt.dat` is
GPL and shipping it would pull the GPL over everything here, while OurAirports
is public domain under the Unlicense — nothing to carry at all.

## The built airfields

Nine, all built by `scripts/build-airport.mjs` from OSM outlines plus sampled
elevations, and all within forty minutes of each other:

| | | |
| --- | --- | --- |
| **LFLJ** Courchevel | 501 m, 12.7% mean and 19.6% at its steepest | no go-around |
| **LFHU** Alpe d'Huez | 445 m, 10.3%, at 1814 m | above the hairpins |
| **LFHM** Megève | 543 m, 7.5%, at 1432 m | |
| **LFKX** Méribel | 407 m, 6.6%, at 1691 m | the next valley from Courchevel, and shorter |
| **LFLB** Chambéry-Savoie | 1651 m, 0.2% | beside the Lac du Bourget |
| **LFLE** Chambéry-Challes | 987 m, 0.5% | flat, and a relief after the altiports |
| **LSGG** Genève | 3582 m | the big one in the valley |
| **LFLP** Annecy-Meythet | 1133 m | mountains on three sides |
| **LFLI** Annemasse | 900 m | under the Geneva approach |

Four of the nine are mountain altiports, which between them cover 6.6% to
19.6% of slope — a useful spread, because that is exactly the axis along which
the ground model misbehaves (see below).

Heights outside France come from the same IGN endpoint: its `wld` resource is
a worldwide blend rather than RGE ALTI's one metre, so Geneva is built at DEM
accuracy. That is the right trade for a flat valley field and would not be for
another Courchevel.

Two things the builder learned here. It used to pick the runway by how many
points OSM happened to draw it with, which gave Megève a 109 m "runway" from a
fragment and would have missed its real one entirely, since that is drawn with
exactly two points; it now measures length on the ground. And the IGN elevation
service rate-limits, so building four airports in a row trips a 429 — it now
backs off and retries rather than giving up.

## Data

| Layer | Source | Licence |
| --- | --- | --- |
| Terrain | Re:Earth Terrain — global quantized mesh from Copernicus/NASADEM, blended with the EGM2008 geoid | open, keyless |
| Base imagery | EOX Sentinel-2 cloudless, 10 m | CC BY 4.0 |
| France imagery | IGN BD ORTHO, 20 cm, via the Géoplateforme WMTS | open licence |
| Switzerland imagery | swisstopo SWISSIMAGE, 10 cm | open, keyless |
| South Tyrol imagery | Orthofoto Südtirol 2023, 20 cm | CC BY 4.0 |
| Austria imagery | basemap.at Orthofoto, 30 cm | CC BY 4.0 |
| Netherlands imagery | PDOK luchtfoto, 8 cm | CC BY 4.0 |
| Spain imagery | PNOA máxima actualidad, 25 cm, via the IDEE's WMTS | CC BY 4.0 scne.es |
| Netherlands buildings | PDOK 3D Basisvoorziening, LoD 2.2 as 3D Tiles | CC BY 4.0 |
| Runway heights | IGN RGE ALTI (1 m) via the Géoplateforme elevation API | open licence |
| Airport geometry | OpenStreetMap `aeroway=*` | ODbL |

No keys and no accounts: the browser streams all of it directly. Almost every
service answers with `Access-Control-Allow-Origin: *`; South Tyrol's echoes
the requesting origin instead, which works the same way from a browser.

## Why the airports are built rather than streamed

The global terrain is a 30 m DEM. Over a mountain range from a cockpit that is
plenty; for a runway it is useless, and Courchevel is the extreme case — a
500 m strip carved into a shoulder at 2000 m, climbing at 12.6% on average and
19.6% at its steepest. A 30 m DEM renders that as a vague bump.

So `scripts/build-airport.mjs` takes the runway and apron outlines from OSM,
samples IGN RGE ALTI along them — three lanes across the pavement, median of
the three, because a metre of drift sideways on an 18% slope is worth several
metres of height — smooths the result and forces it monotone, and writes the
geometry out. The viewer lays that on a platform, cuts the coarse DEM out from
underneath with a clipping polygon, and paints centreline, edges and threshold
bars on top.

Measured against the published figures: Chambéry comes out at 774 ft against a
published 779, and Courchevel's steepest section at 19.6% against a published
18.6% maximum.

**The pavement has to be the colour of pavement.** The slab replaces the
photograph rather than sitting on it, because the globe is cut away
underneath; so a colour that is not the real one reads as a hole in the world,
and `#3d3c3a` read as a black one. Over Brittany, where nothing is built,
there is only the photograph and the contrast is obvious. The colours are now
sampled from the IGN orthophoto over all nine built runways — median of each
strip with the markings filtered out — and the median of those nine is what
one colour for nine fields can honestly be:

| | Measured | Was | Is |
| --- | --- | --- | --- |
| Runway | (178,179,176) median of nine; Chambéry is light concrete at (208,206,194), Megève dark at (124,127,136) | #3d3c3a | #b2b3b0 |
| Taxiways and aprons | (158,158,157), median of eighteen of them at seven fields — nine tenths of the runway, not three quarters | #4a4846 | #9e9e9d |
| Skirt | the grass beside the strip, (148,139,122) | #6b6355 | #948b7a |
| Markings | unchanged — 1.3× the runway now, where they were 3.8× | #e8e6df | #e8e6df |

The lighting was checked rather than assumed: the slab photographs at
luminance 60 for a colour of 61, so `flat: false` costs nothing on a
horizontal surface at this sun angle and what is written is what appears. It
is kept on because it is what makes Courchevel's slope read as a slope — and
because it is doing visible work elsewhere, the skirt's vertical kerb coming
out at 109 for a colour of 136, which is the four-fifths a lambert term gives
a vertical face.

Photographed from 700 m straight down over Chambéry, before and after: the
runway slab went from luminance 60 to 178 against a photograph reading 143 to
212 beside it, and the aprons from 72 to 158 against 179 to 212. A quarter of
their surroundings, to four fifths of them.

The real answer is not a colour at all — it is to texture the slab with the
orthophoto, which is 20 cm a pixel and already contains the markings. The
builder samples IGN heights along the same polygons, so it could cut the
imagery with them and write a PNG beside the geometry. Not done.

## Heights, again

The same datum problem as the ride view, one step worse. IGN heights are above
sea level; the terrain renders above the ellipsoid; in the Alps the geoid sits
about 50 m below. The viewer measures the difference itself rather than
assuming it — the median gap between the streamed terrain and the IGN heights
along the runway at Chambéry, which is flat enough that a 30 m DEM is accurate
there — and shifts every airport and every route altitude by it. It comes out
at 49.5 m, which is the EGM2008 undulation for Savoie.

## The flying

`src/fly/jsbsim.js` runs **JSBSim** — the flight dynamics library inside
FlightGear, used by NASA as a benchmark — compiled to WebAssembly and stepped
at 120 Hz from the browser. It is not an approximation of an aeroplane: it
integrates six-degree-of-freedom equations over a real aircraft definition, so
thrust lapses with altitude, a climb bleeds speed, the wing stalls because it
runs out of lift, and the gear and brakes bring the aeroplane to a stop by
themselves.

The point-mass model is still there behind `?fdm=simple`. It needs no
WebAssembly and runs on anything, which is worth keeping.

### The aeroplane

`public/fdm/aircraft/pc24/pc24.xml` and `public/fdm/engine/fj44.xml` are this
project's own work, written against published PC-24 figures rather than copied
from FlightGear's aircraft library — which matters for the licence, see
`docs/licensing.md`. Geometry, mass, gear, flight controls, a lift curve, a drag
polar with a compressibility rise, and a turbine with an altitude lapse table.

`npm run test:fdm` flies it headless in Node and prints what it does, which is
how the numbers below were tuned — `npm run test:fdm a380` flies the other one.
Against Pilatus' figures:

| | Book | Model |
| --- | --- | --- |
| Rotate | ~95 KIAS | 95 KIAS after 13.5 s |
| Initial climb | ~4000 fpm | 3887 fpm |
| To FL410 | ~30 min to FL450 at MTOW | 17.5 min at 15,500 lb |
| Cruise | 425–440 KTAS | 428 KTAS / M0.746 at FL405 |
| Mmo | M0.74 | drag rise holds it at M0.75 |
| Stall, clean | ~95 KIAS | 98 KIAS |
| Stall, landing | ~85 KIAS | still flying at 80 KIAS |
| Landing roll | ~600 m light, dry | 384 m from 102 KIAS, flat |

The landing roll is on the short side of the book figure, which quotes a
distance from fifty feet with a delay before the brakes come on. The model
measures a pure ground roll with everything applied at once.

**The speedbrake was turning the wing off.** Its lift dump was written as
ΔCL −0.35 against a wing that makes about CL 0.29 in the cruise, so pulling
it removed more lift than the aeroplane had. Measured hands off and level at
3,000 m and 260 KIAS: an instant bunt to 3,100 fpm down, settling at 2,300,
with alpha driven from 0.5° to 4.7° — the aeroplane falling out from under
you rather than slowing down. At −0.06, about a fifth of cruise lift, it
behaves like a speedbrake: 800 fpm down and 32 knots off in twenty seconds at
part power, and a steady 450 fpm at 284 knots with the levers at the stop.
The drag term was already right at ΔCD +0.030, which is more than the whole
clean airframe's 0.023. The cost is thirty-two metres of landing roll, since
the same term is what pins the aeroplane down after touchdown.

**Power first, then attitude.** The high-speed protection used to do one
thing — bring the nose up — and at full thrust that is a losing fight:
measured, it settled into a 4000 fpm climb at 294 knots, over the red line,
with the stick fully forward and nothing on the glass saying why. There are
now two limits doing two jobs. At VMO and MMO the protection takes the
*throttle* off, closing a loop rather than guessing a gain, which is visible
on the gauge in a way a pitch protection quietly fighting your hand is not.
Only six knots further on does it touch the stick. The glass says which
protection has the stick, because a limit you cannot see is indistinguishable
from an aeroplane that has stopped answering. `M` for direct law still turns
all of it off.

**Where the limit sits, and how it moves.** Both of the above were wrong
twice over in the first version, and only flying it showed how. The limits
were set eight knots under the airframe's, at 282 KIAS and M0.72, on the
theory that a margin is free. It is not: MMO is M0.74 and this aeroplane
cruises between M0.72 and M0.74, so the limit lay inside the cruise. And the
thrust cap was a switch — full travel off while over, full travel on while
under — which on a loop this slow does not regulate at all. Measured at
FL350 with the throttle against the stop: the aeroplane reached M0.728, the
cap slammed to its 15% floor, and it sat there for over a minute while the
speed bled off, with the autopilot off and nothing saying why. From the
cockpit that is a throttle that keeps pulling itself back.

The limits are now the aeroplane's own, VMO 290 and MMO M0.74 for the
throttle, 296 and M0.755 for the stick. And the cap moves at a rate set by
how far over the limit the speed is *going to be* — the exceedance plus three
seconds of its own trend — so it comes off quickly when far over, barely
moves near the limit, and creeps back on at a quarter of the speed it came
off. Measured again:

| Test | Before | After |
| --- | --- | --- |
| FL350, throttle at the stop | M0.728, thrust pinned at the 15% floor | settles at M0.740 with the thrust at 84–88%, steady |
| 7000 m, 13° dive at full power | — | thrust eased 95→62% through VMO, floor at 291 kt, pitch guard takes the stick at 296 and the speed comes back |

The dive is the ordering working: power first, all of it, and only when idle
thrust in a thirteen-degree dive still is not enough does the stick move.

**And the rate was the second version of the same mistake.** (2026-11-28) A
cap that moves at a rate is an integrator, and an integrator does not know
where the answer is — it can only walk towards it, and at 0.6 of travel a
second it walks the whole range in under two seconds. In level flight that is
invisible, because it arrives at the setting that holds VMO and stops. Pull
out of a dive and it is not: the speed overshoots, the cap goes to its floor,
the speed falls away *under* the limit, and nothing tells the cap where to
stop on the way back up. Measured in the browser, PC-24, four seconds of nose
down from 3,000 m and then hands off, sampling the cap each frame:

```
before   0.15 → 0.28 → 0.53 → 0.78 → 0.83 → 0.63 → 0.74 → 0.67 → 0.71 → 0.70
after    0.15 → 0.42 → 0.56 → 0.64 → 0.68 → 0.70 → 0.71 → 0.73 → 0.73 → 0.72
```

Joris flew the first one and called it sickening, which is the right word for
a two-second oscillation in longitudinal acceleration.

The cap is now `trim − 0.03 per knot of error`, where the error is the
exceedance four seconds ahead of itself and `trim` creeps at a hundredth of
travel per knot per second. The proportional term does the regulating — five
knots over takes 15% off at once and gives it back the moment the speed does
— while the trim learns the setting that holds the limit, which is the number
the old loop had to rediscover on every encounter. At equilibrium the error
is zero and the cap *is* the trim, so it comes to rest instead of passing
through. The four seconds of lead are what stop it overshooting on the way
in: approaching VMO at three knots a second, the cap is already a fifth shut
five knots before the limit.

One more thing changed with it: the cap and its trend now run on simulated
time rather than on the hand's clock. A thrust limit is physics, not a
control input, and at four times speed the aeroplane accelerates four times
as fast per second of your life.

**The lever is not the thrust.** The fix above was right and still looked
wrong, because the glass drew the throttle lever from the delivered thrust.
Hold the lever at the stop at three thousand feet and the limit holds 290
knots on 58% — so the lever slid down to 58% under your hand, which from the
cockpit is indistinguishable from an aeroplane taking the throttle off you.
The lever now shows where your hand left it, the N1 figure shows what the
engines are getting, and the limit is drawn as a line across the lever with
`N1 58% · VMO LIMIT` beside it in amber. Same two numbers, in the two places
they belong.

That also took the limit out of the warning line. `VMO · THRUST HELD BACK`
was lit for as long as you left the lever at the stop in the cruise, which is
indefinitely — a warning that never goes out is a warning you learn to read
past. The stick guard, `VMO · NOSE HELD UP`, stays there, because that one is
the aeroplane overriding you rather than declining to go faster.

**It was regulating against its own arithmetic.** Three seconds of trend is
the lead that keeps the cap from chasing the speed, but the trend was a
frame-to-frame difference divided by a sixtieth of a second: a tenth of a knot
of numerical noise reads as six knots a second, and three times that is the
whole error term. The speed was held perfectly — dead on 290 — while the
thrust swung between 48% and 79% doing it. Averaging the trend over about a
second keeps the lead and loses the noise: same 290 knots, thrust steady
between 58% and 63%.

| Level flight, lever at the stop | Speed held | Thrust |
| --- | --- | --- |
| 3,000 ft | 290 KIAS, the limit | 58%, steady within five points |
| FL250 | 290 KIAS, the limit | 71%, wandering up to 100% |
| FL350 | M0.739, the limit | 86%, wandering up to 100% |

Which answers the question the fix raised: holding thrust back is not a fault
down low, it is the only way to stay under VMO with the lever at the stop. Up
high there is less to hold back and, as the table says, the cap still wanders
while it holds — the speed is right, the thrust figure under it is restless.
The loop is an integrator with three seconds of lead against a plant whose
time constant at FL350 is nearer a minute, which is not enough phase margin;
down low, where the aeroplane answers the throttle in seconds, it is. The
honest fix is proportional feedback on the exceedance on top of the
integrator, so the cap answers at once and the integrator only finds where it
has to rest. Not yet done.

**A parked aeroplane is not stalling.** Angle of attack is worked out from
the velocity vector, so an aeroplane standing still with the brakes on — doing
a millimetre a second of settling onto its gear, and nothing forward — is
flying straight down at 127 degrees alpha. That lit STALL on the glass on the
runway and, worse, handed the stick to the alpha protection before the
take-off roll had begun. Alpha is now only believed above 40 KIAS, which is
well under any stall this wing has (98 clean, 80 with gear and flap), so
nothing real is lost.

**It stands on its own undercarriage.** A ground start puts the centre of
gravity at a height written into `reset`, and that height was a guess: 1.6 m,
where the aeroplane actually rests at 1.90. The wheels therefore began a third
of a metre underground, the springs answered in the first second of flight, and
what you saw on arriving anywhere was the aeroplane coming up to 2.07 m and
sinking back — a small drop, exactly where a parked aeroplane should be doing
nothing at all. `Fdm.settle` now spends that second before the loading screen
comes down, with the brakes on and the stick still, running until the vertical
speed has been under six millimetres a second for half a second. Measured at
the first frame, against the 1.90 m it settles to: Brussels 2.07 → 1.89,
Eindhoven 2.08 → 1.92, Kiewit 2.12 → 1.90 and dead still, Chambéry 1.90 and
dead still. Zwartberg is the one that still moves, 2.08 → 2.02 with a tenth of
a metre of ringing afterwards; the aeroplane there appears not to come to rest
at all, which is a slope and a locked wheel and not this.

### And Portugal

Added 2026-11-24, the same sweep as Spain, on DGT's 25 cm aerial mosaic:
**44 mainland fields, seven runways in the wrong place.** Madeira and the
Azores are not in it, because the photography is not.

| | shift | where you were standing |
| --- | --- | --- |
| LPAV São Jacinto | 536 m | the dunes west of the field |
| LPCO Coimbra | 246 m | past the threshold onto the apron road |
| LPVL Vilar de Luz | 177 m | the same strip, 177 m up it |
| LPIN Espinho | 155 m | the grass east of the runway |
| LP77 Santa Margarida | 108 m, 8.2° | across the strip, on at the middle only |
| LPSO Ponte de Sor | 59 m, 5.0° | diagonally across the runway |
| LPVR Vila Real | 51 m | the grass beside it |

Three things this round taught that Spain's did not:

- **The search was right every time it was confident.** In Spain it chose the
  parallel taxiway at four fields and all 137 had to be reviewed by eye. Here
  all six of its confident answers were the runway, and the eye review added
  a seventh — Espinho, which the run-length test had put in the "doubtful"
  pile because the pavement runs 626 m against a declared 427.
- **Two of the seven are shifts along the runway rather than across it.**
  Coimbra and Vilar de Luz have their line on the right asphalt, in the wrong
  place on it, and since `runwayLine()` trims to the *declared* length about
  the stored midpoint, that is the difference between starting at the
  threshold and starting a quarter of the way down.
- **The photograph is from 2018 and one field had not been built yet.** At
  Ponte de Sor the 2018 aerial shows a strip of bare earth with no centreline
  to measure to; the runway was finished afterwards. That one was measured on
  DGT's 2023 satellite layer instead, and it is the only entry in `MEASURED`
  that did not come off the aerial mosaic. It is also the reason the flying
  layer's age is worth knowing: at Ponte de Sor you land on a building site.

Left alone, and in `TODO.md`: Mirandela, whose line runs down the eastern
edge of the pavement rather than the centreline — about ten metres on a
twenty-metre runway, which is on the asphalt but not on the middle of it.

### Off the runway, and onto a stand

Added 2026-11-24, asked for from La Seu d'Urgell: you land, you roll out, you
stop on the centreline — and there is nothing to do and nowhere to go, which
is the one moment a real flight is busiest, because the runway behind you
belongs to somebody else now.

Press **X**, or the **Taxi** button, and a route is drawn on the ground: off
the runway at the first exit ahead of you, along the taxiways, to a parking
position. The glass says `TAXI 21 · 603 m · left in 270 m` and the line is
amber, the same amber, because the two are one instruction seen from two
places. Press it again to put it away.

The ground layout is **OpenStreetMap**, fetched for the field you are
standing on rather than built in advance — there are 28,375 fields in the
index and the one that matters is whichever one you just landed at. OSM maps
taxiways, aprons and stands at most airports that have them, worldwide, under
the ODbL this project already honours. La Seu d'Urgell has 13 taxiways, 22
parking positions, an apron and a terminal in it.

Four things are less obvious than they look:

- **The graph has to be built from node ids, not geometry.** Overpass will
  hand you each way's coordinates for free, but then two taxiways crossing at
  a junction are two lines that happen to touch, and nothing can turn from one
  onto the other. So the query asks `out body; >; out skel qt;` and the ways
  are joined where they share a node.
- **You start from a point on an edge, not from a node.** A runway in OSM is
  often two points a kilometre apart, so the nearest *node* to an aeroplane
  that has just rolled out is a threshold — and a route from there begins by
  sending you back to it. The aeroplane's position is projected onto the
  nearest edge and spliced into the graph as a temporary node.
- **An aeroplane cannot reverse.** Leaving that temporary node in the
  direction you are not facing costs an extra 1,200 m, so the route uses the
  next exit ahead rather than the one just behind your tail. Measured at
  LESU from the 03 threshold: 234 m forward to the junction and 370 m back
  down the parallel taxiway, which is what you would actually do.
- **A runway is a road you are trying to get off**, so every metre of it
  costs four. At a field whose only taxiway is at the far end, rolling out is
  still the only way off, and the route says so.

Stands that OSM does not join to the taxiways — which is most of them,
because an apron is mapped as an area and an area is not a route — are
reached by the straight line across the apron, up to 160 m. Beyond that they
are not offered.

Which stand (2026-12-27): one that is free, about the size of the aeroplane,
and of those the nearest. It used to be the cheapest to reach and nothing
else, which from a given runway exit is one stand for everybody — and since
the aprons are as full as the hour makes them, usually somebody's. The tower
knows who stands where and who has been given a stand (`occupied()` in
`tower.js`); `taxiStand()` in `ground.js` leaves out every stand where your
wingtip would come within a metre of theirs, and charges a stand of the wrong
size in metres of taxiing: 60 m for every metre of pitch beyond 1.6 times what
`fleet.js` asks for, 300 m for every metre short. So a PC-24 rolls most of a
kilometre further to a light apron rather than park at a pier, and takes the
pier when the light apron is six kilometres away. The stand is then kept: no
arrival is given it, or a neighbour its own wing would reach from. Counted by
`node scripts/test-taxistand.mjs <ICAO>`, twenty landings per field and hour,
on or against an occupied stand before → after:

| Field, local hour | Stands | Aeroplanes on them | Before | After (PC-24 / A320 / A380) | A320 taxis further | A320's stand |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| EHAM 12:00 | 453 | 90 | 14 | 0 / 0 / 0 | 445 m | 46 m |
| EHAM 03:00 | 453 | 123 | 19 | 0 / 0 / 0 | 445 m | 46 m |
| EGLL 12:00 | 524 | 109 | 8 | 0 / 0 / 0 | 67 m | 56 m |
| EGLL 03:00 | 524 | 138 | 8 | 0 / 0 / 0 | 67 m | 56 m |
| LSGG 12:00 | 212 | 28 | 7 | 0 / 0 / 0 | 18 m | 37 m |
| LSGG 03:00 | 212 | 39 | 7 | 0 / 0 / 0 | 43 m | 37 m |
| EHEH 12:00 | 39 | 9 | 10 | 0 / 0 / 0 | 112 m | 33 m |
| EHEH 03:00 | 39 | 13 | 12 | 0 / 0 / 0 | 118 m | 33 m |
| KDEN 12:00 | 440 | 188 | 12 | 0 / 0 / 0 | 740 m | 36 m |

The before column is an A320's wing; the stand it was sent to measured 83 m
at Schiphol and 20 m at Denver, whatever was flown. The A380 goes furthest
for a stand it fits on: 2.3 km more at Heathrow, 1.7 km at Denver.

Without a tower (`?tower=0`, or a field it has not opened) nobody is known to
be anywhere and the choice is by size and distance alone.

It re-routes if you wander more than 70 m off the line, and says `Parked`
when you stop within 16 m of the stand.

What it does not do: hold short of anything, sequence you behind anyone, or
talk. There is no ATC here and this is not it.

### And out of the stand again

Added 2026-11-28. The route above only ran one way — you could taxi *to* a
stand and never *from* one, because every flight began lined up on the runway
with the engines running. Now the start menu has a second row under the
aeroplanes: **On the runway** or **At a stand**. A link can carry it too:
`?from=stand`, or `?gate=D57` for one by name.

Pick a stand and the aeroplane is put on a parking position, flaps up, brakes
on, facing out — and the Taxi button then works the other way round. It does
not need telling which way: if you are within 60 m of a runway it finds you a
stand, and if you are not it finds you the runway. Schiphol, gate G9, an
A320: *Taxi to runway 18R — 7,430 m*, which is the Polderbaan and really is
that far.

**Nose out, which is a small lie.** A real aeroplane parks nose-in against
the terminal and is pushed back by a tug. There is no tug here, so the
simulator stands you facing the taxiway. The alternative is an aeroplane that
cannot move.

**Which way is out** comes from the geometry. OSM draws a parking position
either as a point or as the line the nose follows onto the stand; for a line,
the end further from the taxiways is the one against the terminal, so the
heading is from that end towards the other. For a bare point there is nothing
to go on and the aeroplane is faced at the nearest taxiway.

**Which stand** is the part with a measurement behind it. OpenStreetMap does
not say how big a stand is. The `aircraft:type` tag exists in the wiki and is
simply not used: across Schiphol, Heathrow, Charles de Gaulle, Frankfurt,
Brussels, Nice, Rotterdam, Lelystad, Le Bourget and Chambéry — 2,002 stands
fetched and counted — it appears **zero** times, and so does `width`. The
only tags there are `ref`, `source` and `name`, and `name` is the ref again.

What the geometry does say is how far apart the stands are, and that is the
number aerodrome design is actually built on: a row is pitched at the span it
holds plus a clearance, 4.5 m for code C and 7.5 m for code E and F. Measured
over those ten fields, the pitch separates the classes cleanly:

| Field | Stand pitch | What parks there |
| --- | --- | --- |
| Chambéry | 6–25 m | light aircraft |
| Lelystad | 45–52 m | bizjets, the odd narrowbody |
| Rotterdam | 46 m throughout | 737s and A320s |
| Schiphol D pier | 43 m | narrowbodies |
| Schiphol E and S | 69–101 m | widebodies |

So the fleet file carries a `standPitchM` — 20 for the PC-24, 34 for the
A320, 68 for the A380 — and the aeroplane gets the *snuggest* stand it fits
on. That is the point: the light jet is sent to the small apron and the
widebody is not. Asked for an A380 at Schiphol it answers J87; for an A320,
G9; for a PC-24 at Chambéry, stand 16.

Two corrections stop that being naive, and both were measured by watching it
get them wrong:

- **A stand alone in a corner** has a nearest neighbour a hundred metres away
  and reads as a superjumbo berth. So only rows of three or more are trusted
  at all, and everything else is marked unknown.
- **The stand at the end of a row** has a neighbour on one side only, and
  whatever is beyond it. The pitch is capped at half again the row's median.

Without those two, Chambéry and Lelystad each offered a stand for an A380.

When nothing is plainly big enough — Nice draws its stands so tightly that
nothing reads over 36 m — it takes the roomiest and says so in the notice
rather than pretending. When there are no stands at all, as at Siegerland,
the flight starts on the runway and the notice says that too.

### The server that was not broken, it was queueing

The taxi route gave each Overpass mirror twelve seconds and then moved on,
on the theory that a server which has not answered in twelve is not going to.
That theory is false. Measured from a browser on a Friday afternoon,
overpass-api.de answered the taxiway query in **39.2 s** and lz4 in **45.5 s**,
both with a perfectly good 200. They were queueing. With twelve seconds apiece
the feature could not work at all, and the old thirty-second version had the
opposite problem: one sulking server cost you the other two and the button sat
there for a minute and a half.

So the three mirrors are now hedged. Ask one; if it has not answered in seven
seconds, ask the next one as well; take whichever comes back first and abort
the rest, with fifty seconds for the whole question. A server that is down
fails at once and the next starts immediately. The extra load on a free shared
service is the thing to be careful about, and this only doubles up when the
first one is already slow — which is exactly when the second one has a chance
of being quicker.

Two other things about that query were wrong and are mentioned here because
they were found the same afternoon:

- **Three kilometres is not an airport.** The radius was picked because it
  covers Heathrow end to end, and it does. Stand on the threshold of the
  Polderbaan and the Schiphol terminal is five kilometres away: the query
  came back with 9.7 kB of taxiways and no stands, and the button reported
  that OpenStreetMap had no stands at Amsterdam Airport Schiphol. Six
  kilometres reaches it, at 188 kB instead of 9.7.
- **One airport, one fetch.** The answer covers six kilometres, so anywhere
  within two and a half of where it was fetched already has its own three
  kilometres inside it. Taxiing from the stand to the far threshold now reads
  the cache instead of asking again, and the stand search and the taxi route
  share a single query because both go through `src/fly/ground.js`.

### Looking out of the window

Added 2026-11-24. A cockpit view points where the nose points, and a runway
that is not in front of you is a runway you cannot see — which on a visual
circuit is most of the time, and on a downwind leg is the whole point.

Hold **shift and an arrow key**, drag with the **right mouse button**, or hold
the **LOOK ◀ ▶** buttons in the strip, and your head turns: up to 140 degrees
either side and 70 up or down. Let go and it comes back to the front over a
quarter of a second.

Three decisions worth writing down:

- **Held, never latched**, in all three input paths. A view that stays where
  you left it is a view you can forget you left, and then the aeroplane is
  flying one way while the windscreen faces another. Coming back is also not
  a snap: an exponential over about a quarter of a second, because a cut is
  the one thing that loses you the horizon.
- **The head turns inside the aeroplane's frame, not around the local
  vertical.** Adding the offset to the camera's heading would have been one
  line; it is wrong in a bank. Looking left in a thirty-degree turn should
  look along the wing, down at the ground you are turning over. So the
  cockpit camera no longer takes a heading/pitch/roll at all — it builds a
  direction and an up vector inside the seat frame, which at zero offset is
  exactly the view it had before.
- **Shift takes the arrows away from the stick** while it is held. A glance to
  the left must not roll you into the turn it was meant to avoid. The rudder
  stays live, because Q and E are not in the way.

Not on a phone yet. The touch row is six buttons at 108 px starting 96 px in,
which is 794 of an 844 px screen in landscape; two more do not fit, and the
desktop strip is hidden there by design. A two-finger drag on the stick area
is the obvious place for it and is not written.

The compass says `LOOK 40° L` while your head is turned, in the cyan the
destination uses rather than the instrument green: this is a state of you,
not of the aeroplane. Without it, a head turned forty degrees and an
aeroplane that has quietly wandered forty degrees off heading look identical.

### Gear and flap speeds

Added 2026-11-24, at a user's asking, and it was a real hole: JSBSim will
hold the gear down at three hundred knots all day, where the aeroplane would
tear the doors off. The limits existed nowhere in this project.

They are in `fleet.js` now, with the rest of the envelope, and the glass
warns in the same line the stall and the overspeed use: `GEAR SPEED · 250
MAX`, `FLAP SPEED · 175 MAX`. Each one carries its limit, because a warning
that does not say what it wants costs you a guess at the speed you are trying
to lose.

| | PC-24 | A380 |
| --- | --- | --- |
| VLE, gear extended | 250 | 250 |
| VLO, gear travelling | 200 | 220 |
| VFE flap 1 | 200 (15°) | 263 (9°) |
| VFE flap 2 | 175 (33°) | 222 (18°) |
| VFE flap 3 | — | 196 (27°) |
| VFE FULL | — | 182 (36°) |

It warns rather than refuses. An aeroplane that silently declines a lever is
worse than one that tells you what you have just done — and the overspeed
protection, which does take the throttle off you, exists because VMO is a
limit you can reach by doing nothing wrong. This one you have to select.

### Fuel, which was being burned where nobody could see it

Added 2026-11-24. JSBSim has been burning fuel all along — the tanks are in
the aircraft file, the turbines draw from them, and an aeroplane left at the
stop with the engines running gets lighter — but nothing on the glass said
how much was left, and nothing refilled the tanks between flights.

What the glass shows now, in the gap between the pitch ladder and the
altitude tape: a bar, the mass remaining, and the percentage with an
endurance beside it. The bar is the part that earns its place. A number alone
does not say whether 900 kg is most of the tank or the last of it, and the
two aeroplanes here differ by a factor of forty — the PC-24 holds 5,200 lb
and the A380 280,000, which is why the readout switches to tonnes above ten.

Three things had to be read out of JSBSim rather than written down here:

- **How big the tanks are.** There is no capacity property to ask;
  `propulsion/tank[i]/capacity-lbs` reads 0. But `pct-full` is the load as a
  percentage of capacity, so the load and the percentage together give it:
  the PC-24 starts with 3,600 lb at 69.23%, which is the 5,200 lb its file
  declares. Measured on the A380 too: 249,120 lb at 88.97% is 280,000.
- **What is left.** Added up from the tanks rather than read from
  `propulsion/total-fuel-lbs`, because that total is only recomputed on a
  step — so immediately after a reset it is a lap behind, and the glass would
  show the fuel of the flight before this one.
- **Endurance**, from the summed `fuel-flow-rate-pps` of every engine, as
  kilograms an hour. It is the flow of this second and nothing more: throttled
  back it reads hours, firewalled it reads what firewalled costs. Under a
  kilogram an hour — engines out, or an aeroplane that has just arrived — it
  says nothing rather than something arbitrary.

**Every flight starts full.** `runIc()` does not refill the tanks: fuel is
state, not an initial condition, and that was checked rather than assumed —
burn five minutes, run the initial conditions again, and the tanks are still
down five minutes. So `Fdm.reset` writes each tank back to the load the
aircraft file gave it. Without that, picking a new airport after two hours in
the air would have you take off on what was left.

The warning line says `FUEL LOW` under a twelfth of a tank and `FUEL EMPTY`
at nothing, and the second one is not a caution: dry tanks were measured as
thrust 0 and N1 10%, which is to say the engines have stopped and the
aeroplane is a glider. The bar goes amber at a fifth and red at a twelfth.

The first place it was drawn was under the altitude tape, which is where it
would go on a real PFD — and where the moving map sits, covering it. That is
the whole reason it lives in the gap to the left.

### The second aeroplane

An A380, on the same JSBSim, from the same start menu. `?aircraft=a380`, or
the two cards at the top of the menu.

Adding it was mostly an exercise in finding out how much of the simulator
believed it was a PC-24. The answer was about thirty numbers, in nine files:
the rotate speed in a notice, the reference speeds on the tape, VMO and MMO
inside the overspeed protection, the stick rates, the inner loop's gains,
how far behind the chase camera sits, how high the centre of gravity rests
when parked, how long a runway the dice may roll. None of them was wrong.
All of them were literals, which is the right way to write the first
aeroplane and the wrong way to write the second.

They now live in `src/fly/fleet.js`, one entry per type, and the rule is that
no number which would change if you swapped the aeroplane may live anywhere
else. What is *not* in there is aerodynamics: that stays in `public/fdm`, in
JSBSim's own XML. The fleet file is what the viewer needs to know about the
aeroplane JSBSim is flying.

`public/fdm/aircraft/a380/a380.xml` and `public/fdm/engine/trent900.xml` are
written the same way as the PC-24's — from published figures, not from
FlightGear — and `npm run test:fdm a380` flies them headless. At 450 tonnes,
which is a real long-haul take-off weight rather than the 575 t maximum:

| | Book | Model |
| --- | --- | --- |
| Rotate | ~150 KIAS | 150 KIAS after 1,668 m of roll |
| Initial climb | 2,500–3,000 fpm | 2,806 fpm at 1,000 ft |
| To FL390 | 20–25 min | 22.8 min |
| Cruise | M0.85, ~490 KTAS at FL370 | M0.871, 500 KTAS at 85% |
| Mmo | M0.89 | will not pass M0.899 at full thrust |
| Stall, clean | ~160 KIAS | 160 KIAS at 15.3° alpha |
| Stall, landing | ~115 KIAS | 111 KIAS |
| Landing roll | ~900 m, dry | 859 m from 140 KIAS, flat |

**Why 450 tonnes and not 575.** At 450 t the cruise lift coefficient is 0.46,
and the wing's best lift-to-drag ratio of 20 falls at CL 0.47. The aeroplane
is therefore flying at its own design point, which is where an A380 is
interesting. At the maximum weight half the runways in the index would be too
short, and empty it is a glider with four engines bolted on.

**The drag coefficient is half the PC-24's, and that is not a typo.** CD0 is
an equivalent flat-plate area divided by the wing area. The A380 has about
thirteen times the PC-24's flat plate and twenty-seven times its wing, so it
comes out at 0.0115 against 0.023 — which is the whole reason it holds L/D 20
where the light jet manages 14. Large aeroplanes are cleaner by this measure.
It reads like a mistake and it is the opposite of one.

**The engines were buried in the runway.** The legs were drawn from published
heights; the model settled with its centre of gravity 4.43 m up, and the
bottom of the inboard nacelles is 5.04 m below the centreline, so they were
sitting 60 cm under the concrete. Nothing showed it, because nothing draws
the wheels and from outside the aeroplane merely looked low. The fix is not
a fudge factor: let the model settle, read `position/h-agl-ft` back, and make
the leg the length that puts the resting height where the geometry says it
belongs. 249 inches, resting at 5.68 m, 64 cm of daylight under the engines.

**A gain that suits six tonnes makes four hundred and fifty porpoise.** The
A380 gets about a *tenth* of the PC-24's pitch acceleration per degree of
elevator — 36 million slug-feet-squared of inertia against 19,500 — so the
attitude loop runs at lower proportional gain and double the rate damping.
The stick rates come down with it: 3.5°/s of pitch and 14°/s of roll against
7 and 45. That is the aeroplane, not a limiter. Asking a 260-foot span for 45
degrees a second gets you full aileron and twelve.

**The Mach limit had to be made real.** With a gentle drag rise past MMO, full
thrust at FL370 reached M0.91 and kept going, and an aeroplane that will fly
through its own limit if you let go of the levers has no limit. The
compressibility table now doubles the drag over the last two hundredths and
the aeroplane simply stops at M0.90.

**Five flap positions, not two.** The lever reads 0, 1, 2, 3, FULL, because
the real one does. Two notches is enough aeroplane for a light jet, where the
choice is take-off or landing; a widebody is configured in stages down the
approach, and collapsing that into one step throws away the thing that makes
flying one feel like flying one. The angles are nine degrees apart for an
arithmetic reason worth knowing: JSBSim's `kinematic` component commands a
*fraction of the last detent* rather than a detent index, so the cockpit sends
notch/4 and 4 × 9 = 36 makes lever and surface agree exactly. The detents
themselves only set the travel rate — 22 seconds clean to FULL. Reference
speeds are 1.3 × the one-g stall at each setting, which from the lift curve
gives 208, 187, 171, 158 and 148 knots against stalls of 160, 144, 131, 122
and 114.

**It does not sound like a PC-24 played louder.** The engine noise is
synthesised from a handful of oscillators, and the numbers that drive them are
the engine's. An FJ44's fan is 1.28 m across and turns at about 16,000 rpm; a
Trent 900's is 2.95 m and turns at 2,700. Every tone follows from that ratio:
the low spool's fundamental drops from 42 Hz to 24, and the blade-passing
whine from roughly five kilohertz to one — which is why a business jet sounds
like a hairdryer and a widebody sounds like weather. One term is not any
single engine's property: four spools never run at exactly the same speed, so
the sum of four nearly-equal tones throbs. That is the sound of a widebody
taxiing past and of almost nothing else, and it costs one oscillator at 0.6 Hz
wired into the core's gain.

What the aeroplane changes elsewhere: the dice in the start menu will only
roll fields with 2,990 m of hard runway — 1,033 in the world against the
PC-24's 8,835, and 41 inside the sharp photography against 311;
the chase camera sits 180 m back instead of 62; and the cockpit eye is 28 m
ahead of the centre of gravity instead of on top of it, taken in the
aeroplane's own frame, which is why the nose wheel goes somewhere other than
where you are looking.

What it does not do: the Courchevel route under `R` is a PC-24's flight plan,
with a 500 m runway at the end of it. The A380 will fly the legs and the
arrival is a joke. Nothing stops you.

### The third aeroplane, and the gap it fills

An A320, added 2026-11-28, asked for by name. `?aircraft=a320`, or the middle
card at the top of the start menu.

It is the first one that cost almost nothing to add, and that is the whole
point of what the A380 cost. Three files: `public/fdm/aircraft/a320/a320.xml`,
`public/fdm/engine/cfm56.xml`, one entry in `src/fly/fleet.js` and one shape
in `src/fly/aircraft.js`. No viewer code was touched at all. The rule that no
number which would change with the aeroplane may live outside the fleet file
held up on its second use, which is the test of a rule.

Why this aeroplane rather than a fourth jet or a light twin: the fleet had a
hole in the middle of it the size of commercial aviation. The PC-24 lands on
a thousand metres of grass and the A380 wants three kilometres of concrete,
and in between is every airport in the index with a terminal and a timetable.
At 68 tonnes the model needs 2,000 m, which 8,800 fields in the world have.

`npm run test:fdm a320` flies it headless, as it does the other two:

| | Book | Model |
| --- | --- | --- |
| Rotate | ~140 KIAS | 140 KIAS after 971 m of roll |
| To 35 ft | 1,700–1,900 m at 68 t | 1,817 m |
| Initial climb | 2,500–3,500 fpm | 3,611 fpm at 1,000 ft |
| To FL390 | 15–20 min | 15.8 min |
| Cruise | M0.78, ~455 KTAS at FL370 | M0.821, 471 KTAS at 85% |
| Mmo | M0.82 | drag wall from M0.82, holds M0.837 at full thrust |
| Stall, clean | ~152 KIAS | 152 KIAS at 15.4° alpha |
| Stall, landing | ~101 KIAS | 98 KIAS at 16.1° |
| Landing roll | ~850 m, dry | 842 m from 128 KIAS, flat |

Three things were measured rather than drawn:

**The elevator could not rotate it.** The first run reached 184 knots still
on its wheels — rotation speed plus forty-four. The arithmetic says why: at
140 kt the elevator made 465,000 ft·lb of nose-up moment and the weight on
the main gear, one metre behind the centre of gravity, made 492,000 the other
way. It was 5% short of flying. The tail volume coefficient is what settles
it — stabiliser area times arm, over wing area times chord — and this
aeroplane has 0.90 of it against the A380's 0.64, so it should have *more*
elevator power per unit of inertia, not less. CmDe went from −1.38 to −1.90
and the main gear forward by seven inches, and it rotates at 140.

**Where the fuselage centreline rests, to a tenth of a metre.** It is 3.50 m
over the runway, and that number is load-bearing: the engines hang 1.67 m
under it with a 1.18 m nacelle radius, which leaves 65 cm of daylight — the
famously tight clearance that decided what engine the neo could have. Half a
metre too low and the fan is in the concrete. Three independent things agree
on 3.50: the published 11.76 m to the top of the fin, less the fuselage
radius and the fin; the 3.42 m door sill, a few centimetres under the
centreline; and a pilot's eye 4.5 m above the ground. The gear leg is then
whatever makes the model settle there — 156 inches, measured by letting it
stand on its own springs with the brakes on and reading `h-agl-ft` back.

**The wing is drawn higher than it looks.** The root sits 0.72 m under the
centreline in the mesh, not the metre and a half a low-wing aeroplane appears
to have. Put it where it looks right and the nacelle goes through the wing,
because on an A320 the top of the nacelle very nearly touches the wing's
lower surface — that is what "slung under the wing" means on this aeroplane
and not on the A380, whose engines hang 2.3 m below theirs.

The engine is the one between the other two in the only way that matters to
the feel of it. Bypass ratio decides how much thrust is lost as the aeroplane
accelerates, because thrust is air thrown backwards and air already going
past at 265 knots cannot be thrown much faster: the FJ44 at 3.3 loses 9% of
static thrust by M0.4, the Trent 900 at 8.7 loses 23%, the CFM56 at 5.7 loses
15%. That is why the light jet pulls almost as hard at a hundred knots as at
forty, the widebody has visibly stopped pushing, and the narrowbody uses
twice its own length of runway rather than four times it.

### Two control laws

A real flight model is not keyboard-flyable with raw surface commands, so there
are two laws and `M` switches between them.

**Assisted**, the default, is an attitude-command system like a modern
fly-by-wire: the axes move a *commanded* pitch and bank, and an inner loop works
out the elevator and aileron. Ask for ten degrees of pitch and the aeroplane
finds the deflection; let go and it stays there. Four arrow keys are enough.

**Direct** puts the axes on the control surfaces, with the trim doing what trim
does. It is what a stick or a gamepad deserves and what the aeroplane actually
has; it is also much harder on a keyboard, which is why it is not the default.

That inner loop needs an integrator, not just a proportional term, and this is
the one lesson worth writing down. Holding an attitude takes a standing
deflection that changes with speed, flap setting and centre of gravity, and a
proportional loop can only produce a standing deflection by sitting on a
standing error. On the approach that error was eight degrees: commanded twelve,
flying three, which is the difference between landing and flying into a
mountain. The integrator is the trim wheel, and it does the same job here as it
does in the cockpit.

### The autopilot, when you want it

`P` cycles through four states. **Heading and height hold** freezes what the
aeroplane is doing now, which is the useful one in free flight. **Nav** flies
your own plan, and only appears once you have made one — see *Where you are
going* below. **Route** flies the Chambéry–Courchevel valley and lands. Then
off again.

Since 2026-11-27 the **Autopilot** button also opens a panel with the three
numbers written on it — heading, altitude, speed — each with its own HDG, ALT
or SPD key, because "hold what you are doing" is only useful if what you are
doing is already what you want.

**An axis you do not arm is yours, not level.** (2026-11-28) The first version
handed every unarmed axis over as null and the hold law read null as "whatever
the aeroplane is doing now" — which sounds like leaving it alone and is the
opposite. Arm the speed on its own and the wings were pinned level and the
height frozen: the one row you armed took the other two away from you. Now the
target carries a `free` flag, the hold law returns `null` for an axis it is not
flying, and the flight model takes the hand's stick for exactly those axes. So
speed-only means the autothrottle holds 200 kt while you turn and climb the
aeroplane yourself. Three things follow from it:

- The overspeed limit goes back on the throttle whenever the throttle is the
  pilot's, half-armed or not, which it did not when an autopilot attitude was
  present at all.
- The alpha and g protections run whenever any axis is hand-flown, which is the
  rule they always had — it is the definition of "hand-flown" that changed.
- A firm pull on the stick takes back what the autopilot was holding, and
  nothing else: with the speed armed alone, the stick is yours already, so
  using it no longer switches off the one row you did arm.

**Making a plan does not start flying it.** (2026-11-28) Tapping a runway on
the map never engaged the autopilot, and `?to=` never did either — but
**Direct**, in the flight-plan sheet, cleared the plan *and* armed NAV, on the
reading of "direct to" that a flight management computer uses. That is the
wrong reading for a button that sits in a sheet for building a plan, next to
the one that appends to it. It now replaces the plan and says `· P to fly it`
like everything else. Making a plan and flying it are two decisions.

The route autopilot is three cascaded loops — route to heading, heading to
bank, altitude to vertical speed to pitch attitude — plus two things a real one
has and a naive one does not:

- **The throttle is flown on energy, not speed.** An aeroplane below its
  profile is *fast for the leg*, so a speed-only autothrottle pulls the thrust
  back while the nose is up to climb. That is exactly how a real aeroplane ends
  up mushing downhill at high alpha with the engines at idle, and it is what
  this one did until the vertical speed error was added to the throttle law.
- **Speed protection.** The flight model will stall if asked to, so the
  autopilot has to not ask: below the configuration's minimum speed the nose
  comes down and the climb waits.

The last leg is an approach rather than a waypoint. Flying to a point will not
land an aeroplane, it will circle one; so the final leg tracks the runway axis,
holds about six degrees down to the threshold — twice an airliner's approach,
which is what Courchevel is — flares below 9 m, and brakes.

`npm run test:fdm` checks the model in Node; `scripts/fly-check.mjs` flies the
actual browser build headless, either on the autopilot or on the stick:

```
$ node scripts/fly-check.mjs lflb 22
los op 123 KIAS na 22 s
 11 min: 166 KIAS, 8980 ft, 5621 agl, naar Bozel
 13 min: 125 KIAS, 7488 ft, 2799 agl, naar Final 22
neer op 103 KIAS, -437 fpm, na 14.2 min
stil na 9 s uitrollen

$ node scripts/fly-check.mjs lflb 9 manual
rotatie op 95 KIAS na 17 s
los na 22 s, 120 KIAS
genivelleerd op 8188 ft na 2.1 min, 249 KIAS
bocht van 90° klaar na 2.1 min, bank tot 66°, 249 KIAS
```

The manual run drives the same axes the keyboard and the gamepad feed, so the
path a person actually uses is the path that is tested.

#### P, with the wheels just off

The speed protection above had a hole exactly where a first-time visitor
stands: full thrust, pull, and the moment the aeroplane is flying, **P**. Found
on 2026-12-02 while building the climb test and left as a note; measured on
2026-12-25 with `npm run test:autopilot`, which flies the browser's own `Fdm`
and `holdAutopilot` in Node (`wrapFdm` in `jsbsim.js` exists so that it can).
Every type, P at 40, 150 and 400 ft above the runway, gear down and gear up:
twenty-four hand-overs, of which sixteen ended on the ground. Now none, and
none with the stick held back all the way to the hand-over either.

| | before | after |
|---|---|---|
| PC-24, P at 40 ft and 122 kt | back on the runway | never under 41 ft, level at 300 |
| A320, P at 150 ft and 164 kt | lowest 81 ft, nose to −4.6° | never under 151 ft, level at 500 |
| A380, P at 400 ft and 172 kt | into the ground at 1,123 fpm | lowest 271 ft, level at 500 |
| Concorde, P at 150 ft and 217 kt | into the ground at 8,052 fpm, nose at −19.9° | lowest 134 ft, level at 600 |
| Concorde, P at 60 ft, 5,000 ft selected | 6 ft, for two and a half minutes | 4,877 ft at 463 kt |

Five things were wrong. The first three each put an aeroplane on the ground by
themselves; the last two are why the big ones still nearly got there with the
first three mended — in the page, with the up arrow held, the A380 came back
down to 14 ft and the Concorde to 5.

- **The protection dived.** Below the floor the nose comes down 0.4° of flight
  path per knot short. The Concorde leaves the ground at 220 kt and its floor
  is 250: twelve degrees of descent, asked for at sixty feet. Under 500 ft
  above the ground the protection now stops at level flight — no climb until
  the speed is there, no dive either — and it has all of its authority back by
  2,000 ft (`floorPitch`).
- **The lever was holding a speed the elevator would not fly.** P arms the
  speed you have, and after take-off that is under the floor, so the
  autothrottle held 110 kt while the elevator dived for 147. And because the
  autothrottle works on total energy, an aeroplane handed over in a 2,800 fpm
  climb had the levers closed on it: the A380 went from 171 to 151 kt in six
  seconds against a floor of 180. While the autopilot has the height, the speed
  it holds is now never under the floor plus three knots, the lever only goes
  forward below the floor, and the panel is seeded with that number rather
  than one it will not fly. With the height in the pilot's hands — the
  autothrottle alone, on an approach — nothing has changed, and the number in
  the box is the number flown.
- **Forty feet is zero hundred feet.** The panel rounds the height to the
  nearest hundred, so P at forty feet armed the runway's own elevation and the
  PC-24 was flown gently back onto it. Under a thousand feet above the ground
  the hundred is now the next one up (`apSeed`).
- **The height armed was the one being passed.** Going up at 3,000 fpm the
  aeroplane is three hundred feet higher before it can be level, and a hold
  armed on the instant then brings it back down those three hundred feet —
  towards a runway that is sixty feet below where it started. P now arms the
  height it can level off at: where it is, plus what a tenth of a g takes to
  stop the vertical speed. At altitude that is the same thing done more
  politely; it works downwards as well.
- **Level, in one frame.** The attitude loop under the autopilot trims with
  an integrator, and a step winds one up. Handed an A380 at eighteen degrees
  nose up and asked for level at once, it went through level to 3.4° nose down
  and 2,100 fpm of descent with nobody asking for more than 600. The
  autopilot's pitch command now moves at three degrees a second at most.

Away from the ground the flying is the same to within a per cent. The same
scripted flight before and after — hand over at 1,500 ft, hold 3,000 ft at
250 kt for five minutes, then climb to 12,000 — has the PC-24 at 11,687 and
11,670 ft three minutes into the climb, the A320 at 10,137 and 10,119, the
A380 at 8,929 and 8,881, the Concorde at 11,839 and 11,830.

`node scripts/fly-check.mjs eham 1 p a380` does it in the page with the key
itself, which is the part the Node test cannot reach. All four types, P at
sixty feet with the stick held back: the panel reads 300 or 400 ft and a speed
the autopilot will fly, and none of them is ever lower than 71 ft again.

What the test also showed, and a later change mended: the A380 and the
Concorde did not settle on a height. Level at 5,000 ft the A380's lever went from idle
to full and back every twenty seconds, 5.9 full sweeps a minute with the height
47 ft either side; the Concorde 8.6 sweeps and 27 ft. Giving the autothrottle
less of the vertical-speed error did not cure it, and the cause was in the
lever after all, in what its sum left out: the autothrottle works on total
energy, but counted only the climb and the speed *error*, not what the speed
was already doing. Height traded for speed and back is no change in energy,
yet every swing of it moved the lever, and nothing said the speed was already
on its way. With V·dV/dt ÷ g in the sum the same minute is 0.00 sweeps and
within 5 ft on all four types. Counted in full it makes every speed change
slow — the A320 from 250 to 300 kt took 128 s, against 20 s, hunting, before —
so a third of it is counted (`SPEED_TREND`): 44 s, still steady, the lever
not moving in the last ninety seconds. The PC-24, A380 and Concorde take
36 to 50 s for 40 to 50 kt more, the A380 74 s for 50 kt less, and at the
coarse steps of time acceleration (a quarter and half a second) the numbers
are the same. The route autopilot
does not get the term.

### Where you are going

A simulator that drops you over Frankfurt with no destination is a view, not a
flight. So: pick a field, and a line to it is drawn from the aeroplane.

Three ways to pick one, because the right one depends on whether you know what
it is called. **Tap a runway on the moving map** — every field drawn there is
a target, and the tap has to be a tap and not a drag, within twenty canvas
pixels of the field, or the map would set a destination every time somebody
panned it. **Open `R` Plan and search** for an ICAO code or a name; the first
button adds the field to the end of the plan, `Direct` throws the plan away
and flies straight there. Or **put it in the link**: `?to=EDDL`, and
`?to=EDDL,EHAM` for the way round. A link that hands somebody a flight rather
than a place to stand.

The plan was already there — `plan.js` has done great-circle legs, early turn
capture and cross-track correction since the autopilot learned to be told
where to go. What was missing was the line, and the reason it was missing is
worth writing down: the map drew a polyline through the waypoints, and a
polyline through one point has no segments. Pick a single destination and you
got a dot. The one line anybody actually wants — from the aeroplane to the
next waypoint, which moves as you fly — was the one line that was never drawn.

So the plan is drawn dashed, as intention, and the live leg solid on top of
it, from wherever the aeroplane is now. The destination carries a ring. When
the target is off the edge of the map, which is the normal case rather than
the exception, an arrow sits on the edge where the line leaves, with the
identifier and the distance on it.

Two things this needed that were not there:

- **A preview that does not fly the plan.** `plan.guide()` sequences the plan
  as a side effect: call it and a waypoint inside the capture radius is
  counted as reached. Drawing a line is not flying, so asking `guide` where
  the target is would have ticked waypoints off a plan nobody had armed.
  `plan.preview()` answers the same question — which waypoint, how far, which
  bearing, how long — and changes nothing.
- **A colour that says who is flying.** Cyan while you are flying it yourself,
  amber once `P` has handed it to the autopilot, on the map line, on the
  readout under the speed tape and on the bug below the compass tape. The bug
  is clamped to the ends of the tape, so a destination behind you parks it at
  the edge it is nearest instead of disappearing off the glass; the gap
  between it and the centre is the turn you still owe.

The readout is on the left, under the speed tape, rather than across the top
where a navigation line belongs on real glass. The top of this HUD already
carries the autopilot line, and above that sit the mode buttons, which are
HTML: at a narrow window a destination written there runs straight through
`Start…`.

The time to run is blank below forty knots of ground speed. The plan's
guidance floors its ground speed at forty metres a second so that a stationary
aeroplane cannot divide by zero, and the honest consequence of that floor is
that a PC-24 parked on the apron at Frankfurt was being promised Düsseldorf in
an hour and eighteen minutes.

And the autopilot does not engage itself. Tapping a field on a map is not a
request to have the aeroplane flown for you; `P`, or `Fly it`, or `Direct` is.

### And down to it

"Fly it" used to take you to a field and over it. `arrival.js` draws the way
in, with a height written against JOIN and FINAL, and the autopilot flew
through both of them at whatever the cruise was and as fast as the aeroplane
goes, then counted the plan as complete some kilometres short of the runway
and held that. Measured (`node scripts/test-descent.mjs --before`, a runway at
sea level, straight in):

| | over the join | plan "complete" |
|---|---|---|
| PC-24 | 15,025 ft, 282 kt | 6.3 km out, 15,007 ft, 281 kt |
| A320 | 24,024 ft, 341 kt | 11.9 km out, 24,021 ft, 340 kt |
| A380 | 24,084 ft, 331 kt | 11.3 km out, 24,046 ft, 331 kt |
| Concorde | 24,042 ft, 510 kt | 14.3 km out, 24,028 ft, 511 kt |

Noted by Joris after Brussels to Charleroi (2026-12-26). `descent.js` is the
rest of the flight, briefed the way a crew would brief it:

- **A top of descent**, worked back from the runway: three degrees from the
  join to the threshold, ten kilometres level before the join to get rid of
  the speed, and above that a straight line at three degrees or at 70 % of
  the type's own rate of descent at that ground speed, whichever is the
  shallower. The gradient is fixed when the descent begins: a line does not
  move when the speed does.
- **The speed**: 250 kt from 14,000 ft down (asked for early, because an A380
  at idle with the brakes out needs four thousand feet to get there), then
  the reference speed for the flap that is set plus ten, plus five on final.
  The autopilot never flies under its own floor for a configuration, so with
  nothing out that is the clean speed: every notch of flap the pilot adds is
  answered with a lower speed. Flaps and gear stay the pilot's; it says when.
- **The speedbrake**, used as a hand would: out when the levers are closed
  and the speed is still ten knots over, in again within three. Only the
  autopilot's own — one the pilot pulled is left alone — and never on the
  Concorde, which has none.
- **Final** is the same three degrees to fifty feet over the threshold that
  the needles and the PAPI show, and the runway's own centreline, flown on
  the track over the ground: how fast the line comes closer is measured, so
  twenty knots across is flown as the crab it needs without knowing the wind.
- **At 200 ft the autopilot lets go** and says so. This is not an autoland;
  the landing is the pilot's. (Since 2026-12-31 the A320 and the A380 are
  the exception: see "The autopilot lands the A320 and the A380" at the end.) More than 45 m above the path or 60 m beside
  it at the bottom is not a landing either: then it holds level and says to
  go around, which is what the end of a plan always did.

Two things keep it honest away from the test's flat field. Until final the
height asked for is never less than 300 m above the highest ground under the
aeroplane and forty seconds ahead of it (less as the path itself comes down:
45 % of its height over the runway), read from the terrain patch the wheels
already use; and a fix that `arrival.js` lifted over a mountain is flown at
that height until it is behind. And close in a descent is an approach: within
the level stretch the rate is held to half as much again as three degrees
takes at that speed and to 1,500 fpm, so switched on far too high it gives up
rather than dives.

Switched on close in it does not climb back to a cruise that is behind: up
to the join's height at most, and inside the join level where it is until the
three degrees come down to meet it.

After (`node scripts/test-descent.mjs`, all four types, 125 checks; from the
cruise with somebody working the flaps and gear):

| | top of descent | at the join | let go at | on the path | centreline |
|---|---|---|---|---|---|
| PC-24, 15,000 ft | 122 km out | 2,911 ft, 119 kt | 200 ft, 117 kt, 619 fpm | 0 m | 0 m |
| A320, FL240 | 253 km | 2,924 ft, 135 kt | 200 ft, 130 kt, 682 fpm | +1 m | 1 m |
| A380, FL240 | 301 km | 2,916 ft, 158 kt | 200 ft, 154 kt, 818 fpm | +1 m | 1 m |
| Concorde, FL240 | 292 km | 2,921 ft, 265 kt | 200 ft, 255 kt, 1,352 fpm | 0 m | 2 m |

250 kt is held under 8,000 ft by all but the Concorde (273 kt; its clean
minimum is 265). Round by base with 20 kt across: within 7 m of the
centreline at 200 ft, every type, and on the path but for the Concorde,
which comes out of a five-kilometre turn at 254 kt and is still 18 m high. With nobody touching anything the approach
is flown clean and fast (PC-24 161 kt, A320 209 kt) and still ends on the
path. And if nobody takes it at 200 ft either, the wheels meet the runway
150 to 250 m past the threshold on the centreline at the approach's own rate
of descent, 615 to 820 fpm (the Concorde 1,350): firm, and not the 2,000 fpm
that ends a flight.

Found on the way: a way in that was drawn again from somewhere else kept the
line to its first fix starting where the plan was armed. A fast aeroplane
that missed that fix was then past the end of the line, and a line has no end
to turn back at: switched on 12 km out and pointing at the runway, the PC-24
flew 530 km the other way in an hour. `plan.approach` now starts the line
where the fixes were drawn from.

What it does not do: land, lower anything, or know the wind at a field it has
not reached. The Concorde is flown down final at 255 kt, because that is the
autopilot's floor for it. `test-descent.mjs --quick` (a minute) runs in
`test:veld`; `scripts/test-descent-page.mjs` checks the same in the page.

### The Courchevel trench

The worst of the lot, and the cause was a shortcut taken much earlier. The
surveyed heights are above sea level and the terrain renders above the
ellipsoid, so a geoid offset is needed — and it was measured once, at
Chambéry, and applied everywhere.

At Courchevel that put the runway **seventeen metres below the streamed
terrain around it**. Cutting the globe away over a thirty-metre strip then
left the aeroplane at the bottom of a seventeen-metre trench: black sky,
because the sky was behind the walls, and a departure that bounced off them.

Seventeen metres is not a geoid error. It is a 30 m DEM smoothing away a shelf
cut into a mountain. So the offset is now measured **per airfield**, along its
own runway, and absorbs both the geoid and the DEM's own opinion of the ground
there. Courchevel's drawn terrain and its runway now agree to within 0.2 m
along the whole centreline.

The trade is that the absolute altitude at Courchevel is a few metres off its
charted elevation, while the *slope* — the only reason that airfield is
interesting — is exactly as surveyed. That is the right way round.

### What else broke at Courchevel

Three faults found there in one sitting, all of them invisible at Chambéry:

**The landscape disappeared.** Cesium builds one signed distance field for an
entire `ClippingPolygonCollection`, sized to the union of its polygons. Two
airports sixty kilometres apart therefore stretched that field across sixty
kilometres, and a strip of asphalt thirty metres wide fell far below one texel
of it. The result was not a missing runway but a missing *mountain range*: at
Courchevel every hillside vanished and the aeroplane sat in a void with the
sky showing through the ground. With a single polygon loaded it is correct, so
the hole now follows the aeroplane — whichever airport it is near, or none.

**The departure end was the wrong one.** The start placed the aeroplane at
`centre[2]` on the stored runway heading, which at Courchevel is the low end
pointing uphill: the landing direction. You take off downhill there, on 04 from
the top. A place can now name the end it wants.

**Nothing steered on the ground.** JSBSim drives the nosewheel from
`fcs/steer-cmd-norm`, which was never set, so taxiing had only the rudder's
aerodynamic yaw — nearly nothing at fifteen knots. And the sign was inverted:
with this aeroplane's `CnDr`, a positive rudder command yaws the nose *left*,
so full right pedal used to turn it twenty degrees to the left. Both fixed and
measured: right pedal now gives about ten degrees a second at taxi speed, and
the nosewheel's authority tapers off with speed so a bootful of pedal during
the take-off roll does not put the aeroplane in the grass.

### The slab at the border, and the white sea

Both national imagery services are published as rectangles in this viewer, and
neither country is a rectangle. Outside its own coverage a service does not
answer with nothing, so something gets painted over the neighbour — and what
that something is has changed twice, which is the real lesson of this section.

**It used to be grey.** IGN answered out-of-coverage requests with a flat
`rgb(215,216,214)` and swisstopo with `rgb(160,161,162)`; an opaque slab over
the neighbour is what made a frontier show up as a seam in the landscape,
flying from Annemasse towards Geneva. Asking IGN for PNG instead, in the hope
of transparency, returns HTTP 400 — that layer is JPEG only — so the fix was
to measure each shade and have Cesium's `colorToAlpha` key exactly it out.

**It is white now, and the old key had quietly stopped doing anything.** The
symptom was not a seam at a border but a sheet of white laid across the
Mediterranean off Marseille, visible from 1,800 ft with the horizon in frame.
Thirty tiles were fetched and decoded over Belgium, Luxembourg, Germany,
Switzerland, Italy, Andorra, Spain, England and four stretches of open water:

| What came back | Tiles |
| --- | --- |
| HTTP 404 | 14 |
| A canned 1,651-byte JPEG, pure 255,255,255 in every pixel | 14 |
| The coverage edge, 60% and 92% white | 2 |
| **Anything grey** | **0** |

The highest share of the old no-data grey in any tile was 0.038%, which is
JPEG noise on a photograph. IGN now serves a global mosaic below zoom 13 — the
sea is properly blue down there — the canned white tile from 13 to 15, and a
404 from 16 up. That middle band is exactly what the far field is drawn at,
which is why the white only ever appeared along the horizon.

So the key is white, with the same tight threshold PDOK's layer has used all
along for the same canned tile. What that costs was measured too: pure
255,255,255 is absent from French concrete, runways, white roofs, greenhouses
and the Camargue salt pans — 0.0000% of every tile sampled — and peaks at
1.35% on the snowfield below the Aiguille du Midi. Those pixels turn
transparent and show Sentinel-2 underneath, which over the Vallée Blanche is
also snow.

**swisstopo's key is gone entirely.** Twenty-four tiles at zoom 14 and 17,
spread over the French, Italian, German and Austrian parts of its rectangle,
all came back as real photographs. The key was dissolving nothing but real
pixels — up to 0.94% of a tile, and 1.39% over Bern, which is inside
Switzerland and never had a no-data tile to begin with.

Switzerland still gets SWISSIMAGE on top at 10 cm, which is both better than
the fallback and the reason the Geneva basin reads properly.

The general lesson is in the dates rather than the colours: a constant
measured off somebody else's server is a measurement with a shelf life, and
this one outlived the thing it described. The threshold that protected real
snow is also what kept the drift invisible — the key stopped matching
anything, and nothing broke loudly enough to notice.

### A third thing the no-data tile does, which is worse

Keying the white out is only half of it, and the half that was missing cost
western Germany its ground for a year.

The symptom came in as a question rather than a bug report: standing at
Wiesbaden, is the German imagery really this soft, or is the connection slow?
Neither. The imagery was IGN's.

France's rectangle runs to 9.7 E so that Corsica fits inside it, which puts
Cologne, Frankfurt, Stuttgart and Wiesbaden inside it too. Over all of them
IGN answers 404 from zoom 13 up, and that is correct — there is no BD ORTHO
there. The trouble is what Cesium does with a failed tile. It does **not**
fall through to the layer underneath. It walks up the layer's own ancestor
chain and draws the nearest level that did load, stretched to fit:

```
z16 over Wiesbaden  ->  404
z15, z14, z13       ->  404
z12                 ->  200, and this is what gets drawn
```

And zoom 12 is not BD ORTHO. Below zoom 13 IGN serves a global mosaic — it
answers just as readily over Warsaw and Milan as over Paris, which is how this
was confirmed. So the layer was stretching a world mosaic of roughly 24 m per
pixel across Germany, on top of a Sentinel-2 base of 10 m, and brightening it
by 4% and saturating it by 6% on the way out because those settings exist for
French photography.

Rendering Wiesbaden twice, once with the layer shown and once hidden, put a
number on it: the ground moved by 54, 49 and 60 counts per channel, from a
dark olive to a pale grey-brown. That pale grey-brown is what the question was
about.

The fix is four lines and no new dependency — the provider answers a
one-pixel blank below zoom 13, so the ancestor chain has nothing to stretch:

```js
function blankBelow(provider, floor) {
  const inner = provider.requestImage.bind(provider);
  provider.requestImage = (x, y, level, request) =>
    level < floor ? Promise.resolve(BLANK) : inner(x, y, level, request);
  return provider;
}
```

Nothing is lost over France. What IGN serves below zoom 13 was never BD ORTHO,
and Sentinel-2 at 10 m is finer than the mosaic it replaces.

### Germany, which is thirteen services

There is no national open orthophoto for Germany that a browser can reach.
BKG's nationwide DOP20 answers 403 on both `sgx.` and `sg.geodatenzentrum.de`;
the free registration puts a token in the URL path, and a token in a URL is a
key, which this file does not have. The states publish their own instead, and
thirteen of them answer without one — every state but Hamburg and Bremen,
since Berlin shares Brandenburg's service. Ten are 20 cm, North
Rhine-Westphalia is 10, Bavaria 40.

Three measurements set the shape of it.

**PNG or JPEG.** With `TRANSPARENT=TRUE` and `image/png`, every one of the
thirteen returns a genuinely transparent tile outside its own border, which
would make the stacking exact. It also costs 58 to 179 kB a tile against 8 to
39 kB for JPEG. Five to twelve times the bytes, under a moving aeroplane, is
not a trade worth making — so JPEG, and the white key does the same job.

**What the key costs here.** The states' bounding boxes overlap heavily, so
the key is not a tidy-up, it is the mechanism: each layer paints where it has
photography and lets the one beneath through everywhere else. Pure
255,255,255 in real German imagery: 0.000% over the Frankfurt and Düsseldorf
aprons, 0.093% over Munich's, 0.004% over the Straelen glasshouses, 0.000%
over the Garzweiler pit and the Feldberg and Nebelhorn snowfields. The
exception is the Zugspitze glacier at 8.4%, where what shows through is
Sentinel-2, which up there is also snow.

**No minimum level, and that is deliberate twice over.** Hesse draws nothing
below zoom 16 — a scale limit at their end — and the obvious response is to
give that layer a `minimumLevel` so it is not asked. Cesium does not skip a
layer below its minimum level; it clamps the request *up* to it. One zoom-3
terrain tile with a minimum of 13 asks for four thousand tiles of North
Rhine-Westphalia at once.

Letting the level follow the terrain instead is not free either, and the first
run measured the bill. Standing at Wiesbaden with the horizon in frame, twelve
coarse tiles of Lower Saxony — a hundred and fifty kilometres up the view —
cost 1.7 MB between them, because a WMS asked for a ten-kilometre square
renders a ten-kilometre square and hands back a 140 kB JPEG. Thuringia did the
same for 876 kB.

So the floor is enforced the third way, with the same `blankBelow` the French
layer got: no request at all below zoom 13, where Sentinel-2 is finer than
these would be anyway. Below its own limit Hesse then answers the same
667-byte sheet of white as any other gap, and simply appears as you descend
through zoom 16.

### The same trick, twice more, for the eastern Alps

Geneva is not where the Alps stop, and east of it the ground used to be
Sentinel-2 at 10 m — fine from six kilometres up, mush on short final. Two
more services fix that, and both were checked the same way before being
trusted:

- **South Tyrol** publishes its own 20 cm orthomosaic through MapProxy
  (`geoservices.buergernetz.bz.it`). It is the best-behaved service in the
  stack: beyond the province it answers with a 334-byte fully transparent PNG,
  so nothing has to be keyed out at all. Inside, a tile comes back as JPEG —
  the URL says `.png`, the content type says otherwise, and Cesium goes by the
  content type. That is Bolzano, the Dolomites and the Vinschgau.
- **basemap.at** covers Austria at 30 cm, so Innsbruck sits in its valley
  rather than on a smear. It behaves like PDOK: beyond its coverage it answers
  with a blank sheet, in this case `rgb(253,253,253)` flecked with pure white.

That white sheet is why the first Bolzano screenshot had a white slab lying
across the Adige valley behind the mountains: basemap.at's rectangle reaches
deep into Italy, and at the coarse zoom levels you see from altitude it
answers there rather than 404s. Keying white out is riskier than keying grey,
because the Alps are full of real snow — so this was measured rather than
assumed. Over the Pasterze, the Hintertux, the Dachstein and the Ötztal at
30 cm, at most **0.02%** of pixels come within ±6 of the no-data colour, and
three of the four never exceed 254 in any channel. The threshold is ±3, which
removes the sheet and leaves the glaciers.

One more thing that cost a round of head-scratching: **basemap.at numbers its
tiles row before column**. The URL is `{z}/{y}/{x}`, not the `{z}/{x}/{y}`
every other service here uses, and asking the usual way answers 404 on every
single tile — which looks exactly like a country with no coverage.

### Whose photograph wins at the border

Weeze is a German airport ten kilometres from the Dutch border, and until
22 November 2026 it was photographed twice. A white seam ran diagonally
across the aerodrome, flat grey-brown Dutch winter imagery on one side of it
and North Rhine-Westphalia's green summer imagery on the other, with the
runway cut in half. It came in as a question about the airport rather than
about the stack: *Weeze is cut through halfway.*

The cause is that PDOK's mosaic does not stop at the border. One `GetMap`
over the full length of the runway, asked of both services, settles it: North
Rhine-Westphalia returns the whole field at 10 cm in 355 ms, and PDOK returns
a Dutch winter image that reaches several kilometres into Germany and then
ends on a curved coverage edge — 81% of that frame is the canned white sheet
and the rest is real pixels, laid over the German photograph.

They were in that order because resolution decided it: PDOK is 8 cm and NRW
is 10, so by the coarse-to-fine rule the Dutch layer went on top. That rule
is right between two services that cover the same ground and wrong between
two that cover different countries. The useful rule is **a service's own
territory beats a neighbour's overspill**, and the stack now says so:
`dutchAerialLayer()` and `flemishLayer()` go on before the thirteen German
ones.

Putting them underneath is safe because the German services are polite about
their own edges, which was measured rather than assumed. Asked for ground at
Gennep, Nijmegen, Venlo and Enschede — all plainly in the Netherlands —
North Rhine-Westphalia and Lower Saxony each answer the same 667-byte sheet
of pure 255,255,255, which is exactly what the no-data key already removes:

| Ground | NRW | Lower Saxony | PDOK |
| --- | --- | --- | --- |
| Gennep (NL) | 667 B, 100% white | 667 B, 100% white | 17 kB photograph |
| Nijmegen (NL) | 667 B, 100% white | 667 B, 100% white | 36 kB photograph |
| Venlo (NL) | 667 B, 100% white | 667 B, 100% white | 32 kB photograph |
| Enschede (NL) | 667 B, 100% white | 667 B, 100% white | 31 kB photograph |
| Weeze (DE) | 11 kB photograph | 667 B, 100% white | 7 kB, 81% white |

Rendered from 2,600 m straight down over EDLV, before and after: the near-white
seam goes from **1.27% of the frame to 0.00%**, and the western half of the
aerodrome moves from a flat (130,131,115) to NRW's (108,118,106). What this
does not buy is sharpness — edge energy in that half is slightly *higher* in
the Dutch image, because it is a leafless winter mosaic and NRW's is summer
canopy. The gain is that the aerodrome is one photograph, of the country it
is in, taken on one day.

### Spain, and a border measured by walking it

Spain publishes PNOA — the Plan Nacional de Ortofotografía Aérea — at 25 cm,
CC BY 4.0, with no key and `Access-Control-Allow-Origin: *`. Galicia, Castile,
Andalusia, the Balearics and the Canaries all come from the one service, and
over Rozas aerodrome at Lugo the ground goes from Sentinel-2's ten metres to
twenty-five centimetres: edge energy in the same frame, 1.33 against 13.31.

**WMTS, not the INSPIRE WMS.** Both are open and both answer. The WMS is the
better-behaved of the two — `TRANSPARENT=TRUE` gives a 334-byte fully
transparent PNG outside the coverage, and in JPEG it answers the same
667-byte sheet of white as the German states. It is also the slower by two
orders of magnitude: 4 to 30 seconds a tile against the WMTS's 70 to 100
milliseconds from a cached pyramid. You cannot fly over a service that takes
half a minute to draw a field, so the WMTS it is, and the coverage has to be
solved another way.

**There is no no-data colour to key.** The layer's own title says what it is:
*"satélite Sentinel2 y ortofotos del PNOA máxima actualidad"* — one pyramid
with the photography laid over a satellite base. Ask it for Porto and it
answers, with Sentinel-2 stretched past its own resolution: a 1 kB tile at
zoom 17, 81% of it a single colour. Nothing to key out, and nothing that
looks like a gap. The layer simply has to be told where Spain is.

**So the coverage was walked.** A tile is real PNOA if it is over 4 kB and its
edge energy is over 6 — measured first on sixteen known tiles, where the
separation is 9.36 at worst on the Spanish side against 3.13 at best outside
it. Walking that test west to east in tenth-of-a-degree steps, for every
tenth of a degree of latitude from 36.8 N to 43.0 N, gives the longitude where
Spanish photography starts. Sixty-three numbers, in `SPAIN_WEST`.

Walking, and not binary search, because the predicate is not monotonic.
Binary search was tried first and it is wrong in exactly the place this
project was asked about: along 41.9 N you cross Spain, Portugal and Spain
again, so the search settles on whichever edge it meets first. It put the
limit at 8.2 W and quietly cut A Guarda, Tui and O Rosal out of their own
country. A coarser 0.2° band did the same to Verín, where a band that starts
in Portugal ends in Galicia.

The table is then read a tenth of a degree further west than it says. The walk
steps 0.1°, so the true edge is somewhere inside that step, and a tile that is
mostly sea reads as no-data however much Spain is in the corner of it — at
Fisterra and A Guarda that is the difference between coverage and none. Twelve
kilometres the other way costs nothing, because PNOA does not stop at the
frontier either: both banks of the Minho are photographed, so Caminha,
Valença, Vila Nova de Cerveira and Melgaço get 25 cm Portuguese ground out of
a Spanish service. The one thing the mask must not do is refuse that.

The mask keeps a tile whose eastern edge reaches the limit, so a tile
straddling the border is still fetched and the leak is never wider than one
tile. Checked against 24 Spanish towns and aerodromes and 11 Portuguese ones:
every Spanish one covered, every Portuguese one beyond the overlap left to
Sentinel-2. Over Porto the layer now makes no request at all.

Two smaller things. **The sea is keyed**, because offshore the service answers
a flat (32,26,38) — 100% of every offshore tile sampled, and within ±4 of it,
0.000% of real tiles over Lugo, a Galician forest, the Belesar reservoir, the
bay of Vigo and the Sierra Nevada snowfield, 0.075% over central Madrid. And
**the layer stops at zoom 19**, though the pyramid offers 20: 19 is 22 cm a
pixel at this latitude and the photography is 25. Zoom 20 is the server
upsampling its own pixels.

Spain goes **under** France in the stack, by the rule Weeze taught: IGN's
rectangle reaches to 9.7 E for Corsica, which puts Catalonia inside it, and
PNOA's box holds a corner of Languedoc. Each wins over its own ground. The one
place neither has photography is Andorra, which gets the stretched satellite
base — 468 km² and no aerodrome, so it stays on the list rather than in the
code.

### Feeding it the ground, anywhere

JSBSim needs a terrain height under the aircraft every frame, synchronously,
and getting it wrong is how an aeroplane ends up inside a mountain. Cesium
offers nothing that does this well: `Globe.getHeight` only knows tiles the
camera has already drawn — so it is empty ahead of you and wrong behind you —
and `sampleTerrainMostDetailed` is a network call.

`src/fly/terrain.js` therefore keeps a **grid of sampled heights that follows
the aircraft**: 33 × 33 points, resampled asynchronously as it moves and
centred slightly ahead of it, read synchronously with bilinear interpolation.
This is what makes free flight possible; the earlier version sampled one fixed
profile along the Courchevel route and could not leave it.

How big the patch is matters more than it looks. Height sets the resolution
worth having — a hundred metres matters on short final and not at all in the
cruise — but **speed sets how much ground is needed**, because a patch has to
outlast the time it takes to sample the next one. The first version sized it
on height alone and led the aircraft by fifteen seconds, which at approach
speed put the aeroplane on the very edge of its own terrain. It then flew off
it, `heightAt` returned nothing, the ground fell back to the last height it had
— and the aeroplane made a perfectly smooth landing on a flat invisible surface
1.8 km short of the runway. A stale number is worse than a coarse one, so the
last resort is now the globe, with a sanity check, and not the last answer.

Seven more things had to be right:

1. **The property is `position/terrain-elevation-asl-ft`.** Writing
   `position/terrain-elevation-ft` at runtime reads back fine and changes
   nothing — the aeroplane keeps touching down on the height it was initialised
   with, which on a mountain approach means landing several hundred metres
   below the runway.
2. **The globe is asked last, not first.** It answered one approach with a
   2600 m peak half a valley away. The order is airport survey, then the
   sampled patch, then the globe with a sanity check.
3. **The ground must not teleport.** A height that jumps a few hundred metres
   in one frame puts the gear that far inside the hillside, and a 9000 lb/ft
   spring answers with a few million pounds. Under the aircraft the ground can
   only change as fast as it is being flown over, so that is the rate limit.
4. **The survey only speaks for as far as the platform is drawn.** Its full
   radius is now derived from the same constant as the rendered skirt, so the
   flight model can never claim runway height where there is no runway to
   stand on.
5. **The runway survey has a skirt.** It used to stop dead at 60 m from the
   centreline, which at Courchevel — a shelf cut into a mountain — is a step of
   a hundred metres. It now fades into the terrain between 45 m and 160 m, so
   running off the edge is a slope rather than a cliff.
6. **A standing start is placed by the feed, not beside it.** Starting at a
   streamed airfield measured the ground twice. The place was resolved against
   the terrain at its exact spot, and the flight model was then fed from the
   patch, which samples every fifty metres and takes the highest of the four
   corners around the aeroplane whenever the ground is close. Measured over
   ten Flemish fields the two disagree by 0 to 0.27 m — small, but it is the
   model's own floor moving under a parked aeroplane, and it also depended on
   whether the patch had arrived yet. `terrainService.prime` now fills the
   patch before the model is built, at half the usual span so the samples are
   25 m apart, and reads the start height out of it the way the first frame
   will. The two cannot disagree any more, because they are one measurement.
7. **Every field gets a smooth runway — and the smoothing had to be
   rethought.** The nine built airports have a surveyed platform; everywhere
   else the wheels are on the global terrain model, and along a runway that
   model has waviness in it — flat ground sampled from space and interpolated.
   Measured down Deurne's runway: 30 cm of it over 380 m, in steps of up to
   15 cm between samples 20 m apart, which at touchdown speed is 15 cm in a
   third of a second, over and over. You cannot see it and you can certainly
   feel it.

   The first answer was a **straight line**: sample the terrain along the
   centreline, fit a line through the heights, and let that line be the ground
   inside the strip. A runway is flat or evenly sloped, so this is what a
   runway is. Down Deurne afterwards: 0 cm of waviness, 8 mm of worst step.

   It is also what put an aeroplane inside a hill at Siegerland. Nothing is
   drawn at an indexed field — what you see is the orthophoto over the terrain
   model — so the wheels and the eyes have to be on the same surface, and a
   straight line is not that surface. Measured along EDGS runway 13/31: the
   model carries a **three-metre hump** over the middle of it, so the fitted
   line started 3.7 m *above* the drawn ground, took off from a hover, and
   then cut 3.2 m *into* the ground halfway down. The cockpit eye sits about
   two metres over the wheels, so mid-runway the view is from inside the hill.

   `src/fly/strip.js` now samples every 60 m and **smooths** rather than
   straightens — a five-point binomial, a filter 240 m wide, which is wider
   than anything the model has to say between two of its own 25 m cells and
   narrower than anything a runway could be doing. The hump stays, the noise
   goes, and the wheels are on the surface you can see. Along the same runway
   afterwards the wheels are within **0.3 m of the drawn ground at every one
   of 33 stations**, against −3.7 to +3.2 m before.

   The hump is the model's, not the runway's, and now we can prove it:
   OurAirports publishes the elevation of each threshold, and Siegerland's
   runway runs straight from 645.0 m down to 635.0 m — which is the model's
   own height at both ends, to within a metre, with three metres of invented
   hill in between. Knowing that does not let us put the wheels on the true
   plane, because then the aeroplane floats seven metres over the drawn ground
   at one end. Flattening the *picture* is the real answer, and it is a bigger
   one: cutting the globe open at 29,460 fields and drawing a platform in the
   hole, with no photograph to lay on it. It is in `TODO.md`.

Checked away from the Alps by flying two minutes at each of several places and
watching the ground: Mont Blanc 2209 m, the Matterhorn 3453 m, the Grand Canyon
1577 m with 276 ft of clearance over the rim, Fuji 1262 m. Real heights
everywhere, which is the whole claim.

**And the patch has to survive the connection.** It counted failed requests and
stopped asking after five. A request on a dropped connection fails in
milliseconds and the frame loop asks every frame, so five was a tenth of a
second: after one tunnel or one wifi hand-over nothing sampled the ground
again until the next start, and the aeroplane flew the rest of the flight on
the globe's answer — or, with `?tiles=google`, where the globe is hidden, on
the last height it had. Measured in the page by blocking the terrain host for
64 s at 1350 m over Lorraine (280 kt, east from 48.3 N 6.0 E): before, the
patch was still gone 83 s and 33 km after the host came back, and would have
stayed gone; after, it was back within 31 s. How much the globe's answer is
worth depends on where: over that flat country it was within 2 m of the patch,
along 45.93 N through the Haute-Savoie at 3850 m it differed by 20 m at the
median and by 543 m at the ninetieth percentile (75 samples).

A failed patch is now asked for again after half a second, doubling to half a
minute, for wherever the aeroplane is by then, and never given up on: seven
requests in a minute of outage instead of five in a tenth of a second. A
request that gets no answer at all — the other thing a dead connection does —
stops holding up the next one after thirty seconds, and an answer that arrives
after a newer one does not replace it. `node scripts/test-terrain.mjs` checks
all of it without a browser.

### How sharp the world is

"Once I have landed it is very pixelated." Three things could do that, and two
of them were ruled out by measuring rather than by reasoning about them.

**The photograph is not the problem.** IGN tile level 19 is 0.209 m per pixel
at 45° north, which is exactly BD ORTHO's 20 cm — and standing on the runway
at Aix-les-Milles the viewer fetched 25 level-19 tiles. The full resolution
arrives.

**Anisotropic filtering is not the problem either.** It is the thing that
saves a ground texture seen at a grazing angle, which is precisely the case
here, and it is the first thing to suspect. Cesium already asks for the most
the card will give: `ImageryLayer._finalizeReprojectTexture` passes
`this._maximumAnisotropy ?? maximumSupportedAnisotropy` into the sampler.

**The drawing buffer is the problem.** Cesium draws at CSS pixels by default
and lets the browser blow the canvas up to the screen's own. Measured on a 2×
screen: an 800×457 canvas, an **800×457 drawing buffer**, shown at 1600×914.
A quarter of the pixels, stretched. The head-up display is text and stays
crisp through all of that, which is exactly why the contrast is so visible —
sharp green numbers over a soft world.

What that costs, from eye height on a runway with a 75° field of view:

| ground ahead | one pixel covers, 800 wide | one pixel covers, 1600 wide |
| --- | --- | --- |
| 15 m | 0.19 m | 0.09 m |
| 30 m | 0.76 m | 0.37 m |
| 60 m | 3.10 m | 1.51 m |

Against a 0.209 m texel that is the whole story. At 30 m the old buffer was
minifying the photograph 3.6×, so what you saw was a mip level well below the
data; the full buffer minifies 1.8×, one whole mip level sharper. And at 15 m
the full buffer is *magnifying* 2.3×, which is the honest ceiling: there you
have run out of photograph, not out of pixels.

So the world is drawn on the screen's own pixels, capped at 2×. Four times the
fragments has to be paid for, and it is paid twice:

- **MSAA drops from four samples to two.** At twice the linear resolution
  every edge is already half as long; four samples on top is buying the same
  thing again.
- **FXAA goes off.** It is a blur that guesses where the edges were, and at
  full resolution it costs more sharpness than it buys.

A phone keeps what it had: its ratio is three, its fill rate is a tenth of a
laptop's, and nine times the fragments is a slideshow. `?res=1` forces the old
behaviour and `?res=2` the new one, which is how the two were compared.

**What it still cannot do.** At 15 m ahead the full buffer is magnifying the
photograph 2.3×, and no number of pixels puts back detail that was never
photographed. `?sharpen=0.6` adds a sharpening pass that makes the edges
present in the data read harder — clamped to each pixel's own neighbourhood,
which is what keeps it from leaving the bright rim along every edge that
makes sharpened pictures look sharpened; the same trick AMD's RCAS uses. It
is off by default, because it is a judgement about how a picture should look
and that belongs to whoever is looking at it. The real answer for the nearest
twenty metres is a detail texture — tiling asphalt and grass grain blended in
at close range, modulating the photograph's colour rather than replacing it.
Not done.

**One suspect that looked good and was not:** `scene.fog.screenSpaceErrorFactor`
is 4, double Cesium's default, and it relaxes detail with distance. On the
ground that sounds alarming — but the term it subtracts is
`1 − exp(−(distance × density)²)` times that factor, and at 200 m with the
density used here that is 0.002 against an error threshold of 1.5. It only
bites in the far field, where it is meant to: at 5 km it subtracts 1.2.

### Time acceleration

`1` and `2`, or the `«  »` control in the strip, step through 0.25× to **8×**.
Cruise is the dull part of any flight and this is the fix for it.

Eight is the ceiling because that is where the simulation stops holding
together, and finding out why was the useful part. Three things break under
time acceleration, and all three are the same mistake in different places —
code that runs *once a frame* behaving as though a frame were a fixed amount
of flight:

- **The stick.** The commanded attitude was integrated on the simulated step,
  so at eight times speed a tap on the arrow key was worth eight times the
  pitch. It now integrates on the pilot's clock, which is the real one.
- **The autopilot.** Its throttle law is incremental and ran once a frame, so
  its gain per *simulated* second silently fell with the rate: at sixteen
  times it lost a hundred knots before catching the speed. It is now scaled by
  the step, clamped so one coarse pass cannot swing the levers end to end.
- **The terrain.** At eight times speed the ground goes by eight times as
  fast, so the patch has to reach eight times as far ahead. Feeding it the raw
  airspeed left the aeroplane outside its own terrain in 49 of 60 samples; with
  the rate folded in and the span cap raised to 120 km, 4 of 60.

Below 300 m above the ground the rate is held to 4× whatever you ask for, and
the glass shows the rate in force rather than the one requested. Contact
forces want small steps, and a crash at eight times speed is not a landing.

### The moving map

`N`, or the Kaart button. North up — a map that rotates with the aeroplane
tells you where you are pointing, and the question a map answers is where you
*are*. It is drawn on a canvas from the same Sentinel-2 cloudless tiles the
scene already uses, so there is no second source and no second licence, and
the mosaic reads at every zoom from the continents down to one valley.

On it: the aeroplane and its heading, a breadcrumb trail of the last five
minutes, the places from `places.js` as landmarks, the plan and the line to
the next waypoint (see *Where you are going* — tapping a field here is how you
make one), and **every airfield under the map**
— drawn as the runway itself, a dark casing and a bright core with a tick at
each threshold, so it reads as somewhere to land and not as a scratch on the
photograph. The fields come from the same index the start menu searches, so
the map has them anywhere in the world; which ones are drawn follows the zoom
(a runway shorter than six pixels at that scale is left out, or the Low
Countries are a wall of labels), except the nearest field, which is always
worth a line. The index is 28,000 entries, so the list is asked for again only
when the map has moved a fifth of its width or been zoomed.

**Every runway, not one per field.** The index has always carried all of
them — four for Schiphol, two for Marseille, four for Charles de Gaulle — and
the map was drawing the first and throwing the rest away, which tells you
something false about where you could put down. All of them are drawn now,
with one name per field: four labels on Schiphol say "Schiphol" four times and
hide the layout they are labelling. The field's own runway is padded up to
nine pixels at a wide zoom so it never disappears; the others only draw once
they are long enough to draw to scale, because two parallel strips 500 m apart
both padded to the minimum are one fat smudge and a lie about the layout.

The corrections in `runwayLine` do *not* apply to the extra runways, and that
is deliberate. Two of the three exist to put the *aeroplane* somewhere
sensible. Sliding a centreline towards the published airport reference point
is right when the field is one strip and the reference point is on it; at a
two-runway field the reference point sits between them, on neither. Laying a
runway out around that point on the heading in its number is right when the
alternative is a start position on another continent; as a line on a map it
would draw a second runway straight through the terminal. So a secondary
runway is drawn where the data says, or it is not drawn.

**The aerodrome you were parked on was the one it could not see.** Finding
the extra runways turned up a worse bug behind them. A field is *found* by its
reference point and *drawn* by its runways, and at a large airport those are
nowhere near each other: Schiphol's reference point is by the terminal, six
kilometres from the north end of the Polderbaan. Standing on 18R, zoomed in
far enough to see it, the map searched the three kilometres around the
aeroplane, found no field at all and drew nothing — not the runway under the
wheels, not its name, nothing. The search now carries twelve kilometres of
margin and the drawing clips what falls off the edge, which is the right way
round.

**One flick of a trackpad is one zoom step.** It used to be one step per
wheel event, and a Mac trackpad sends a hundred of them with inertia behind
them — so the map went from the valley to the continent before the fingers had
left the glass, and then sat there, apparently zooming itself out for no
reason. A gesture now counts once, however long it coasts: a quarter of a
second of quiet ends it, and scrolling again gives another step. There are
eleven zoom levels in the whole map.

**Drag it to look around**, and ⌖ or a double-click brings it back to the
aeroplane. Pan and it stays where you put it, while the simulator runs or
while it is paused. Changing the start point clears the trail and recentres
it: a teleport is not a leg, and the breadcrumbs used to join Chambéry to a
field in Limburg with a straight line across France that looked exactly like a
route.

It redraws ten times a second rather than every frame, because it is not
flight data and the scene needs the budget more.

### Other people's aeroplanes

`T`, or the Traffic button. Real airlines on real city pairs, flown by nobody.

**Off by default**, and that is a judgement rather than an oversight. Other
people's aeroplanes are a good thing to know are there and almost never a
thing you look at: three miles of air turns an airliner into four pixels, and
the route table that decides where those pixels go is a megabyte fetched
before the first frame. So nothing is fetched until `T` is pressed, and
`?traffic=1` is there for anyone who wants it from the start.

Since 2026-12-28 there is one exception: the ones above FL260 are flown with
the traffic off too, because they leave a trail across the sky, and that one
does look at. They use the route table the tower has fetched by then and are
not on the map. See `docs/contrails.md`.

`scripts/build-routes.mjs` joins **OpenFlights**' route and airline databases
to OurAirports' positions and writes 48,753 routes, 445 airlines and 2,804
airports into `public/airports/routes.json` — a megabyte, fetched the first
time traffic is switched on. The data is ODbL and says so; it is also not
current, having been curated around 2014, so Germanwings and Jet Airways still
fly out of Brussels. For something you see from three miles away that is the
right trade, and `docs/licensing.md` says it plainly rather than implying the
network is live.

**Nothing is exchanged and nothing is fetched.** A flight's existence, its
departure time and its flight number all come out of a hash of the route, so
two people flying the same minute over the same country see the same traffic
with no server between them — which is also why this is the right thing to
build before multiplayer rather than after it: other players are more of this.

How often a pair is flown, and at what hour, is `src/fly/movements.js`, and
the field you are at (`tower.js`) uses the same numbers, so the airliner you
meet at cruise and the ones taking off below you come out of one timetable.
The route table says who flies where and nothing about how often, so the
frequency is fitted: over 29 airports from Atlanta to Lilongwe, against their
2019 movement counts, a route record (one airline, one direction) is flown
1.76 times a day, and 2.65 times that when it is domestic. Domestic is the
whole fit: Haneda and Denver have half Frankfurt's routes and as many flights,
because Sapporo and Chicago are shuttles. Distance added nothing. Domestic is
read off the ICAO prefix (`K` and `PH` are one country, `LE` and `GC` another),
which agrees with the airport index's own country column on 98.4 % of routes.
The fit is within 20 % in log over all 29, worst 1.55× (Gatwick):

| | model a day | the airport's 2019 count a day |
|---|---|---|
| Schiphol | 1,069 | 1,362 |
| Denver | 2,055 | 1,729 |
| Haneda | 985 | 1,255 |
| Lilongwe | 32 | about 25 (an estimate) |
| Hoogeveen (grass, no airline) | 10 light aircraft | — |

The day has a shape: a candidate departure every so often survives with the
share of the day its local hour has, by the sun's time at the origin (no
time-zone table, and the sun is within an hour of the civil clock nearly
everywhere). Almost nothing between midnight and five, a bank from six, flat
until nine at night. The clock is the scene's own time (`?time=`), so a night
scene has a night sky. Counted within 130 km over a day, `npm run
test:traffic`:

| | 03:00 | 15:00 |
|---|---|---|
| Brussels | 7 (was 79) | 60 (was 86) |
| Schiphol | 5 (was 44) | 36 (was 56) |
| over Kassel at cruise | 3 (was 65) | 57 (was 72) |
| Lilongwe | 0 | 2 |

The daytime figure is lower than the real sky. The airports' own counts
include their cargo, charter and business jets, so the fields are right; but a
business jet between two fields the 2014 table does not list is in nobody's
count, and that is a good part of what is over Belgium at three in the
afternoon. Forty are drawn at most, so in daylight it does not show.

The flying is a point walked along a great circle, with the profile as a
function of distance flown and distance left rather than of the clock: ten
thousand feet 35 km after take-off, then 150 ft a km to the top, and down on
three degrees, which puts the top of descent at the familiar three miles per
thousand feet. The cruising level is the semicircle rule — odd thousands
going east, even going west — spread over two or three levels by the hash,
and turboprops stay under FL250. With one level for everybody, half the level
aeroplanes were on the wrong side of it and two airliners on one city pair in
opposite directions met head-on at the same height; over Kassel, pairs of
level traffic inside five miles and a thousand feet went from 55 in a day to
6. Not a flight model, and it does not pretend to be one. A flight is only
drawn more than 25 km from either end of its route: inside that it is in a
circuit this file does not fly, and at the field you are at `tower.js` is
already flying it.

Three cadences keep it free:

- Which of the 48,753 routes could come near you: every 20 seconds or 15 km.
  A latitude test throws most of the world out before any trigonometry.
- **When** each surviving route is in range, as a window on its own progress,
  computed once in the same pass. This is what makes the rest cheap: a route
  is a fixed line and you are a fixed point, so the stretch that comes within
  range is one arc and can be found once instead of per flight per frame.
  Half the routes that pass the first test never actually come near, and they
  are dropped here.
- Who is airborne inside that window: twice a second, arithmetic only. Where
  the forty being drawn have got to: every frame, and forty is nothing.

They are drawn as `public/fly/airliner.glb` — 144 triangles of this project's
own, written by `scripts/build-traffic-model.mjs`, because every aircraft model
worth downloading carries a licence of its own. There is one airframe and it is
a narrowbody, so the IATA type code picks a scale: a Dash 8 is two thirds of it
and a 747 half again, which is all the resolution three miles of air gives you.
The entity's colour is tinted per airline from a hash, which is a livery after
a fashion and honest about being one.

Two things cost an afternoon between writing that model and seeing it. A glTF
chunk is padded to four bytes, and the specification says the JSON chunk is
padded with **spaces** — padding it with zero bytes writes a file of the right
length that parses nowhere, and Cesium's answer to that is to draw nothing and
say nothing. And the model has to face the way Cesium thinks forward is: nose
along -Z in the glTF, which lands on +Y of the heading/pitch/roll frame, whose
axes are x right, y forward, z up. `aircraft.js` has a comment about learning
that the hard way. So does this now. On the moving map they are collision-warning diamonds with their
height relative to yours in hundreds of feet, filled when they are within a
thousand feet of your level.

### A field that was already open

A field began with everybody on a stand, a first push after a gap drawn from
the timetable, and a first arrival twenty-six kilometres out. The traffic was
right after a quarter of an hour, and hardly anybody stays that long: what a
visitor saw, at every airport in the world, was an apron where nothing moved.

So `tower.js` runs a field for 25 minutes before it shows it (`lead()` in
`aerodrome.js`, `LEAD_IN_S`): a way in, a turnround and a way out. After that
the number moving stays where it is, which says 25 minutes is enough. At ten
in the morning, on the real taxiways and the real timetable, eight runs each
(twenty before, sixty of each for Lilongwe):

| | moving on arrival, before | now | first landing, before (median) | now |
|---|---|---|---|---|
| Schiphol | 0 | 13.0 | 639 s | 60 s |
| Heathrow | 0 | 10.6 | 635 s | 38 s |
| Denver | 0 | 13.6 | 611 s | 115 s |
| Geneva | 0 | 7.1 | 657 s | 139 s |
| Eindhoven | 0 | 2.9 | 515 s | 137 s |
| Lilongwe | 0 | 0.3 | 739 s | 301 s |

Lilongwe has two movements an hour and still looks like it.

It is flown in steps of a second instead of a quarter, and costs 0.2 to 0.7 s
of work, done five milliseconds a frame, or a fifth of the frame where frames
are slow, with the radio silent. Then `makeRoom()` finds you in the middle of it. Whoever would
be in your way is taken out: on the runway you are on, landing on it within
four minutes, within 80 m of you on the ground or 4 km in the air. From there
on you are one of them, as before. `npm run test:veld` checks all of it.

### The aeroplanes that are simply there

A field's traffic (`aerodrome.js`) moves between sixty stands at most, because
every one of them needs a way out, a way in and somebody to give way to, and
it began with at most 22 aeroplanes on them. Schiphol has 453 stand lines in
OpenStreetMap; Heathrow 524. So the busiest fields had the emptiest aprons: a
pier was a row of gates with one aeroplane somewhere along it.

How many there should be is `onStands` in `movements.js`: what landed and has
not left. An hour's worth of arrivals at a field with a few flights a day,
rising to three hours' worth from 1,200 movements a day, because a low-cost
base turns an aeroplane round in forty minutes and a hub has the long-haul
that stays three hours, the spare and the one in maintenance. At night the
count goes up while the traffic goes down — the first wave of the morning
leaves on aeroplanes that slept here: 8 % of a small field's daily arrivals
stay the night, 23 % of a hub's, full from eleven to five and gone by eight.
Nobody publishes this count, so these rates are chosen, not fitted.

| on the ground | 03:00 | 07:00 | 12:00 | 22:00 | was |
|---|---|---|---|---|---|
| Schiphol | 123 | 59 | 90 | 107 | 22 |
| Denver | 236 | 114 | 188 | 211 | 22 |
| Haneda | 112 | 54 | 79 | 97 | 22 |
| Geneva | 39 | 21 | 28 | 33 | 22 |
| Eindhoven | 13 | 7 | 9 | 11 | 12 |
| Lilongwe | 1 | 1 | 1 | 1 | 2 |

The first 22 are the ones that move. The rest (`standing` in `aerodrome.js`,
160 at most) are put on the stands the moving traffic does not use and stay
there: who they are comes from the same timetable draw, so the tails are the
airlines that fly here, and where they stand is decided by the room a stand
has. That is the distance to the next stand, with one correction that turned
out to matter: OSM often draws one stand as two lead-in lines under one name
twenty metres apart, and measured between those two, Schiphol's D pier read
as a row of bizjet stands. Stands of one name within sixty metres are one
stand. An aeroplane goes on the snuggest kind of stand it fits, never where
its wingtip would be within three metres of a neighbour's or of a stand in
use, and a stand alone in a corner takes nothing bigger than a narrowbody.
The stands nearest the middle of them all fill first, so the piers are full
and the remote stands half empty.

Planned on the real stand data, noon and night, moving + standing:

| | noon | night | of which widebodies at noon |
|---|---|---|---|
| Schiphol | 22 + 68 | 22 + 101 | 23 |
| Heathrow | 22 + 87 | 22 + 104 | 45 |
| Singapore | 22 + 68 | 22 + 100 | 32 |
| Denver | 17 + 87 | 17 + 92 | 4 |
| Geneva | 22 + 6 | 22 + 17 | 0 |
| Eindhoven | 9 + 0 | 9 + 0 | 0 |

Denver wants 188 and gets 104: that is every stand that has the room.
Eindhoven's traffic already uses every other stand. Planning takes 10 to 80 ms,
once, when the field opens. They are drawn by `tower.js` — the nearest 60
(12 on a phone), placed once and never touched again per frame. One that
stands where you stop, or that you are about to taxi into, is taken away.
`npm run test:veld` draws an apron and checks the rules; with a field's
ident it checks them on the real one.

### The glass

`src/fly/panel.js` is one SVG head-up display: speed on the left, altitude and
vertical speed on the right, heading along the bottom, and a horizon with a
pitch ladder in the middle — plus a **flight path marker**, the symbol that
says where the aeroplane is going rather than where its nose is pointing, which
is the one thing you cannot judge from the window on an approach into a valley.

The marker uses JSBSim's true ground track minus true heading for drift,
and vertical speed over horizontal ground speed for the climb angle. Both
offsets rotate with the pitch ladder. On the A320 at 500 ft in the
20 kt crosswind in `node scripts/test-descent.mjs a320 base`, the old
angle-of-attack estimate put the marker within 0.01° of the nose laterally.
The ground velocity pointed 8.83° left and the marker now shows that
(79 glass units left). With 25 kt on the nose in the autoland test,
a 3.84° descent read 3.10° using true airspeed. It now reads 3.84°.
The drift indication stops at 12° along the horizon and fades out between
20 and 5 m/s to keep an uncertain track at rest off the glass. The GP
label clears the marker's wing at full drift. `npm run test:glass` checks
both sides of north and the three-degree line in a bank. The A320 base
test compares indicated drift with the north and east velocity components.

Each tape is a fixed ladder of marks that slides by the remainder and relabels
itself, so forty thousand feet needs no more geometry than four hundred knots.
Warnings come up for the stall, Vmo, Mmo, a high sink rate low down, a missing
gear — and for the parking brake, because standing on the runway at full
thrust going nowhere is confusing for exactly as long as nobody tells you. The
throttle lever carries the one reading the warning line is the wrong place for:
your hand's position as the fill, the overspeed limit as a line across it, and
the delivered N1 beside it — see *The lever is not the thrust* above.

**The credits and the keys fold away.** They used to be two lines of 45% white
laid straight on the scene. Over a forest that reads; over a snowfield, a
cloud deck or the white edge of an imagery coverage it is invisible, and the
credit line wrapped underneath the moving map so that it appeared to run
twice. They are one panel now, behind a button at the foot of the screen that
carries its own background and so reads over anything. The button keeps a
short credit on it — *© IGN, swisstopo, PDOK, basemap.at and others* — because
attribution is a licence condition for most of this imagery and not a detail;
the full list is one click under it, which is what every map on the web does.

## Known limitations

- **Two runways in the whole world.** Chambéry and Courchevel are built from
  survey data; everywhere else you start in the air and there is nothing to
  land on but terrain. The fix is **OurAirports**, not `apt.dat` — see below.
- **No weather, traffic or systems.** No wind, no clouds beyond what the
  imagery shows, no failures, no pressurisation. JSBSim supports the systems
  side; none of it is configured.
- **The cockpit view does not look around.** The mouse is the yoke; there is no
  head movement, so checking the turn means using the outside view.
- **Steep altiports are bumpy.** The cause is understood and quantified: JSBSim's
  default ground model treats the terrain as locally horizontal, so the
  vertical speed of an aeroplane rolling *along* a steep slope is counted in
  full as strut closure the moment a wheel touches. At Courchevel's 19.8% that
  produced 112,000 lb and 8 g; softening the gear damping brought it to
  42,000 lb and 3 g at a cost of three metres of landing roll on the flat, but
  it cannot be removed without a ground callback that knows the surface
  normal, which this WebAssembly build does not expose. Méribel at 6.6% and
  Megève at 7.5% are noticeably gentler; the valley fields are unaffected.
- **A downhill departure from Courchevel skims.** From about forty knots the
  gear unloads completely and the aeroplane follows the falling slope a metre
  or two above it rather than rolling on it, with the wheels flickering in and
  out of contact until it flies properly at around 108 KIAS. The trench is
  gone, the profile is smoothed, the height is interpolated along the
  centreline and the attitude loop is inhibited on the wheels — none of those
  were it. The recorded descent rate during the roll is about six hundred feet
  a minute steeper than the slope alone accounts for, and that discrepancy is
  not yet explained.
- **It lands long.** Touchdown is at Vref on a 500 m runway, and the rollout
  runs past the end onto the terrain above it. A real PC-24 at Courchevel is
  put down on the first metres of pavement; this autopilot aims at the
  threshold and arrives a little fast.
- **No cockpit.** The cockpit view is the pilot's eye position with an attitude
  indicator, not a modelled flight deck.
- **The aeroplane is boxes.** Recognisably a T-tailed light jet from outside,
  no more.
- **One aeroplane.** A second would be the test of whether the plumbing is
  general or quietly PC-24-shaped.
- **Courchevel is 500 m here, not 537.** That is what OSM maps as pavement; the
  published length includes ground the way does not cover.
- **Terrain resolution.** 30 m globally. The Alps read well at altitude and get
  soft close to the ground away from the airports, where the runway geometry
  takes over. Swiss or French national LiDAR terrain would fix that, at the cost
  of a per-country adapter.

## Why JSBSim and not FlightGear

Worth recording, since this was the question that led here.

**FlightGear** (GPL, going since 1997) is the real open-source flight
simulator: worldwide scenery, several flight dynamics engines, multiplayer, a
large aircraft library. It reads airports in `apt.dat`, the format X-Plane uses,
so a Courchevel built in WorldEditor would work in both. What it does not have
is this project's terrain pipeline — its scenery is pre-generated and shipped,
not streamed from national open data, so the Alps look like 2010 rather than
like IGN.

**JSBSim** (LGPL 2.1) is the piece worth taking on its own: it *is* FlightGear's
flight dynamics engine, and it is packaged as WebAssembly in
`@0x62/jsbsim-wasm` (MIT wrapper around the LGPL library).

So the path taken was to keep the scene — streamed open geodata, surveyed
runways — and replace the point-mass model with JSBSim plus an aircraft
configuration of our own. The open data stays, the arcade model becomes a
fallback, and the aeroplane now has a weight and a wing rather than a thrust
number.

## Where the rest of the world comes from

An earlier version of this file said the way to get airports outside Savoie was
an `apt.dat` reader. That was wrong, and the licence is why: **X-Plane's
`apt.dat` is published under the GPL**, so shipping it would pull the GPL over
this whole distribution — the same trap as FlightGear's aircraft library, which
is precisely the trap this project already decided to avoid.

The right source is **[OurAirports](https://ourairports.com/data/)**: 86,000
airports, heliports and airfields with runway endpoints, surfaces, lengths and
elevations, as daily CSV, released into the **public domain** under the
Unlicense. No attribution required, no share-alike, nothing to carry. It gives
the catalogue and the runway geometry; OSM keeps giving the pavement outlines
the builder already uses, and the elevation service keeps giving the heights.

Other sources worth knowing, with the licence that decides whether they can be
used here at all:

| Want | Source | Licence | Usable |
| --- | --- | --- | --- |
| Airport catalogue, runways | OurAirports | Unlicense (public domain) | yes |
| Airport layouts | X-Plane `apt.dat` | **GPL** | no |
| Airport layouts | OSM `aeroway=*` | ODbL | yes, in use |
| Buildings, France | IGN BD TOPO (footprint + height) | Licence Ouverte 2.0 | yes |
| Buildings, Switzerland | swisstopo swissBUILDINGS3D | open | yes |
| Buildings, Netherlands | PDOK 3D Basisvoorziening, 3D BAG | CC BY 4.0 | yes, in use |
| Buildings, global | OSM `building` + `height` | ODbL | yes |
| Buildings, global | Cesium OSM Buildings | needs an ion key | no, breaks the keyless rule |
| Trees | OSM `natural=wood`, `landuse=forest`, `natural=tree` | ODbL | yes |
| Tree and prop models | Quaternius, Poly Haven, Kenney | CC0 | yes |
| Aircraft models | NASA 3D Resources | public domain | yes |
| Aircraft models | FlightGear / X-Plane | GPL / proprietary | no |

## The fields France does not photograph

Rolling "surprise me" kept putting you on a runway made of blocks. France
pixelates its air bases in BD ORTHO: the whole field is replaced by a mosaic of
flat squares about twenty metres across, and the simulator dutifully drapes
that over the ground you are about to take off from.

Which fields those are is measured, not guessed from the name. Three zoom-18
tiles along each runway, two numbers each:

- **flat** — the share of horizontally adjacent pixels that differ by 2 or
  less. The inside of a block is flat; photographed ground never is.
- **grid** — the share of all the horizontal gradient that falls in the busiest
  12% of columns. A mosaic puts all of its contrast on block boundaries.

All 168 French fields with a thousand metres of hard runway went through it and
the two groups do not touch:

| | flat | grid |
| --- | --- | --- |
| the seventeen censored | 0.879 – 0.955 | 0.388 – 0.761 |
| the other 151 | ≤ 0.867 | ≤ 0.272 |

Every one of the seventeen was then looked at on a contact sheet, and every one
is a mosaic: LFBC Cazaux, LFBG Cognac, LFBM Mont-de-Marsan, LFJA Chaumont,
LFMI Istres, LFOA Avord, LFOE Évreux, LFOJ Orléans-Bricy, LFPV Villacoublay,
LFQE Mantoux, LFQP Phalsbourg, LFRL Lanvéoc, LFSI Saint-Dizier, LFSX Luxeuil,
LFTF Cuers, LFTH Toulon-Hyères, LFXA Ambérieu.

The name alone would have been close and wrong. It would have taken
Toulouse-Francazal and Rochefort, which still carry "BA 101" and "BA 721" and
are photographed like anywhere else, and it would have missed Chaumont, Cuers
and Toulon-Hyères, which say nothing and are blocks.

The same test was run over Switzerland, Austria, South Tyrol, the Netherlands,
Flanders and the German states whose DOP this flies over. Nothing there is
censored. Kleine Brogel, Koksijde, Zutendaal, Meiringen, Brumowski,
Nörvenich, Ramstein, Büchel, Spangdahlem, Wiesbaden and Neuburg all score like
any civil field.

That used to read "nothing outside France", which was true of the regions it
had been run over and stopped being true when Spain was added. See below.

### Seven more, by widening the net

The first pass only tested fields with a kilometre of hard runway, because
that is what the dice can offer. Running the same two numbers over **all 407
French fields with any runway at all** turned up seven more, and the tile over
each of them is the same mosaic: LFKS Solenzara, LFMO Orange-Caritat, LFPC
Creil, LFRH Lorient, LFRJ Landivisiau, LFSO Nancy-Ochey, LFYR Romorantin.

Four of them are air bases the first sweep never looked at. Lorient is a naval
air station with a civil terminal, and Solenzara is the lowest-scoring of the
lot at 0.31 grid — low enough to fall under the earlier threshold, and a
mosaic beyond argument once you look at the tile.

The only false positive in 407 was FR-0278, the Glacier du Tour altisurface:
flat 1.000, grid 0.857, and a photograph of nothing but snow. A landing
strip on a glacier has no texture to measure, which the test cannot tell from
a field that was never photographed. It is not censored, so it stays.

So the dice skip them — both dice, because the world die lands in France
often enough and a mosaic is no better for being a surprise. The pool goes
from 311 to 294 inside the sharp photography for the first seventeen; the
seven found later take out fields the dice mostly could not offer anyway, and
the eight Spanish ones below take seven more. Searching still finds every one
of them, with `photograph censored` on the line: they are real airfields and
the runway under the blur is in the right place.

### Spain, which smears instead

Reported from the stand at LELC San Javier: *"deze luchthaven toch ook niet zo
scherp"*. It is not, and it is not the simulator. The PNOA tile straight over
the runway, zoom 19, comes back 200 and a valid JPEG and is a field of pure
gradient — standard deviation 13.2 against 44.7 for Murcia ten kilometres
away, and not one runway marking in it.

So Spain does it too, differently. France lays blocks; PNOA smears. That
matters to the test, because a smear has no block boundaries for `grid` to
find, and `flat` on its own would convict half the country's runways. A smear
destroys *detail*, so the third number is the mean absolute horizontal
gradient over the tile, and it splits the two groups further apart than
anything in the French pass did:

| | flat | grid | detail |
| --- | --- | --- | --- |
| the eight smeared | 0.994 – 1.000 | 0.290 – 0.635 | **0.03 – 0.39** |
| Seville, the next one up | 0.928 | 0.298 | **0.91** |
| the other 94 | ≤ 0.869 | ≤ 0.305 | 1.2 – 6 |

All 103 Spanish fields with a paved runway went through it, and the eight were
then looked at on a contact sheet. Not one of them has a marking visible:
LEZG Zaragoza, LEGT Getafe, LEAB Albacete / Los Llanos, LETO Torrejón, LERI
Alcantarilla, LELC San Javier, LEGA Armilla, LEMO Morón. Seville is a real
photograph of a runway with its centreline and its threshold bars, and it sits
on the civil side of the gap by a factor of two and a half.

Three of the eight take airline traffic — Zaragoza, Albacete and San Javier
all have a civil terminal — which does not help: the photograph is the
photograph, and seven of the eight are long enough for the dice to have
offered. Alcantarilla, at 938 m, only turned up when the net was widened past
the kilometre of hard runway the dice can roll, the same way Lorient and
Solenzara did in France.

**Portugal censors nothing.** Measured the same way through DGT's 2018 mosaic,
all 36 paved Portuguese fields: the lowest is Tancos air base at 1.18 detail,
and Alverca, Santa Margarida, Sintra and Monte Real are all ordinary
photographs of ordinary airfields. Italy has not been measured. Its national
layer is a 50 cm mosaic from 2012, coarse enough that this test would be
answering a different question, and that is in `TODO.md` rather than guessed
at here.

The measurement is `scripts/photo-check.py`, which takes a country and the
service that photographs it:

```sh
python3 scripts/photo-check.py ES          # Spain, through PNOA
MIN_FT=0 python3 scripts/photo-check.py PT # Portugal, every paved field
```


## Every French runway, walked

Carpentras, Ajaccio and Corte were each found by hand, after a screenshot of
an aeroplane standing in a vineyard. The same question was then asked of the
whole country: of the 390 French fields with at least 450 m of runway, which
ones have their published line somewhere other than on the asphalt?

The sweep is the strip search already used for Spain and Portugal — walk a
window along every bearing, score how much of it looks like pavement — run
over the 151 fields the dice can offer and then over the 239 it cannot. Three
measures come out of it per field: how much of the published line lies on
anything paved (`run_oa`), how much of the best line found does, and how far
apart the two are.

What the numbers alone say is not worth much. The rule that flagged Carpentras
correctly — a good line, far from the published one, stopping at about the
declared length — also flagged Saint-Rambert-d'Albon, Compiègne, Redon,
Bagnères-de-Luchon, Belfort-Chaux and a dozen more where the published line is
right and the search had locked onto a motorway, a gravel pit or a dry
riverbed. A grass strip has no edges to find, so the search takes the
strongest straight thing nearby, and near a small French aerodrome that is
usually a road.

So every candidate that would actually put you in the wrong place was looked
at: the 49 flagged among the fields the dice can offer, and, among the rest,
every one the rule wanted to move by 150 m or more. Red for the published
line, yellow for the found one, on the photograph, four to a sheet; then, for the ones that
survived, the measured line in green with a ring on the threshold you start
from, at 20 cm a pixel. The ring has to sit on the piano keys. That last step
threw out four more:

| | what the ring was standing on |
| --- | --- |
| LFFI Ancenis | the dual carriageway beside the field |
| LFRE La Baule | the parallel taxiway, 120 m south of the runway |
| LFQC Lunéville | the southern edge stripe, half a runway off centre |
| LFCH Arcachon | ambiguous: the field has two parallel runways |

Eleven were written down. Pontivy's line lay 207 m north of its runway in a
field; Ancenis' lies in the next field over and stays there, because the
alternative was worse. Figeac needed one more correction: 701 m of asphalt
against a declared 900, which centred puts the start 136 m short of the
threshold in the scrub, so its line is anchored on the 11 threshold and the
surplus falls off the far end.

| Field | moved | why the photograph says so |
| --- | --- | --- |
| LFCC Cahors | 116 m | 1518 m of pavement along the new line against 1500 declared |
| LFCW Villeneuve-sur-Lot | 126 m | 1061 against 1040; the old line is in the field south |
| LFDA Aire-sur-l'Adour | 248 m | 1055 against 1000; the old line crosses the trotting track |
| LFGK Joigny | 274 m | 1080 against 1054; the old line is 270 m south in the grass |
| LFED Pontivy | 207 m | the old line is in a field north of the aerodrome |
| LFAV Valenciennes | 102 m | lateral; the old line runs along the runway's edge |
| LFCS Bordeaux-Léognan | 227 m | the old line is in the woods east of the strip |
| LFYG Cambrai-Niergnies | 168 m | the old line is in the grass south of the runway |
| LFEQ Quiberon | 143 m | the old line runs through the village |
| LFCF Figeac | 155 m | the old line is in the fields north-east |
| LFQM Besançon | 110 m | 2% of the old line finds edge stripes, 49% of the new one |

The other 379 are left alone, which is the point of measuring: a published
line that is right should stay, and a correction nobody has looked at is not a
correction. What is not ruled out is a field the rule wanted to move by less
than 150 m and nobody looked at — on a 900 m strip that is still the
difference between the asphalt and the grass beside it, and those are the
ones left to do.

### The line that is on the runway and not in the middle of it

Saint-Inglevert is the error the sweep above cannot see. Its published line is
the right length, on the right bearing, and on the pavement — along the
north-west edge of it. Sixteen metres is nothing to a line six hundred metres
long, so every measure the strip search uses says that line is fine; under a
pair of wheels it is the difference between the runway and the shoulder, and
it is what the aeroplane was parked on.

So the question was asked again, of all 227 French fields with a paved runway,
and differently: not "is this line on pavement" but "is it in the middle of
it". Two readings, which have to agree.

**The stripes.** A runway's centreline is the one thing on it that is in the
middle of it by definition. It is also interrupted, so an average along the
line never sees it — at any one station the brightest narrow thing across the
strip is usually the continuous edge stripe instead, and reading that is how
the first version put Grenoble 22 m off a line that was in fact on the dashes.
So every narrow bright run at every station is collected, not only the
brightest, and the clusters they form are read as a shape. The key is the
published width: the pair of stripes that stands exactly one runway-width
apart is the two edges, the centre is halfway between them, and if a cluster
sits there too, that is the centreline and it wins, because painted beats
computed. Without that key any other pair of stripes points just as
convincingly, which is what sent Saint-Brieuc 26 m into the grass.

**The pavement.** `frfit` walks the line and measures the contiguous band of
one brightness around it at forty stations: roughly where the asphalt is, and
how wide. On a wide runway it sometimes takes only half of it — Strasbourg and
Clermont-Ferrand both read five metres out that way — so it is the check and
not the answer. A centre is only accepted if it falls inside the band.

Together they are steady enough to be worth reading: of the 227 fields the
median line sits **1.1 m** from the centre of its runway and the ninetieth
percentile 4.6 m, which for a line nobody measured is a good deal better than
it had to be. Eighteen came out beyond five metres and every one of them was
looked at on the photograph, because a measurement that has been fooled this
often does not get the last word. Seventeen of those eighteen are the
measurement being fooled again — by a taxiway edge at Angers, a mown grass
strip at Strasbourg-Neuhof, a censored military field at Ambérieu where there
is nothing to read at all.

The eighteenth is **Vichy-Charmeil**, where the line runs 9.9 m right of the
middle of a forty-five-metre runway. The stripes say it twice: two edges
exactly 45.1 m apart, which is the published width to a tenth, with the dashed
centreline halfway between them. The piano keys at both thresholds say it
again — the start ring was standing on their right-hand third. It is in
`MEASURED` now, and the same reading afterwards puts it 10 cm off centre.

One field is left open rather than guessed at: **Alès-Cévennes**, where the
line does run along the right edge, the threshold bar is plainly to the left
of it, and the pavement fit finds only 13.5 m of band on a runway declared at
30 — so the ten metres it offers is not a number to write down. It is in
`TODO.md` to be measured the way Corte was, by hand.

## The glide path, without an ILS

An approach you can see, without the simulator turning into a game about
following a line. The two are the same problem: the thing that makes an aid
feel like an arcade overlay is not that it is drawn, it is that it exists only
for the player. A hoop in the sky, a magenta tunnel, an arrow pointing at the
runway — none of those are in an aeroplane or at an aerodrome. A PAPI is. So
is a glide path reference line on a HUD, and so is a deviation scale on a PFD.
Everything added here exists in the real world, at the same angles.

### There is no ILS to ship, and that is not a detail

The field index is OurAirports, which is public domain and is the reason it is
used. Its `navaids.csv` has 11,008 rows and not one localizer or glideslope:
counted by type, it is NDB, VOR, VOR-DME, VORTAC, TACAN, DME and NDB-DME, which
is en-route navigation and nothing else. The installations themselves live in
databases we may not ship — X-Plane's `earth_nav.dat` is GPL, openAIP needs a
key and bars commercial use — and `scripts/build-airport-index.mjs` already
refuses `apt.dat` for exactly that reason.

That matters more than it sounds, because a real ILS is not a 3° line. It has a
frequency you tune, a published course that is sometimes deliberately not the
runway centreline, and an angle set by the terrain in front of it. Innsbruck is
the standard example: no ILS to 08 at all, a LOC/DME to 26 whose final approach
course is offset several degrees from the runway and whose descent angle is
about 3.8° rather than 3.0°. Drawing a straight 3° path there and calling it the
ILS would be wrong in exactly the place where being wrong matters, and it would
look as convincing as a correct one.

So nothing here claims to be an ILS. What it claims to be is a 3° glide path to
a surveyed threshold, which is a different thing and an honest one: it is what a
PAPI shows, what an RNAV approach flies, and what every visual approach in the
world aims at.

### Geometry we already own

The threshold is the part we are sure of. Eleven French runways and nine
Portuguese ones were measured off the orthophoto to twenty centimetres this
month; every other runway has a published length, a heading and — one in eleven
— a displaced threshold. From that the approach is arithmetic: a 3° slope to a
point 50 ft over the threshold, which rises 5.24% and so stands 1,769 ft above
the field at ten kilometres. `scripts/test-approach.mjs` checks the module
against that arithmetic rather than against itself: full-scale localizer at 5 km
is 218.3 m off the centreline, a 3.5° slope reads 0.5° high, 0.71 dots.

Three refusals are built in, because a path to the wrong place is worse than no
path:

* **A runway the index could not place gets no approach.** When the two end
  coordinates disagree with the published length by more than a third,
  `runwayLine` falls back to laying the strip out around the airport reference
  point on the heading in its number. That is good enough to start an aeroplane
  on and nowhere near good enough to descend towards, so `approachEnds` skips
  it.
* **The displaced threshold moves the path.** At Besançon La Vèze the 05
  threshold is displaced 250 m; aiming at the painted end of the pavement there
  would be aiming 250 m short of where you may touch down.
* **It is named after what it is.** `GP`, not `ILS`, on the glass and in the
  legend.

### What you see

Three things, in two places, and each of them real:

1. **A PAPI beside the threshold.** Four lamps, 15 m out from the runway edge
   and abeam the aiming point, each a split beam: white above its setting, red
   below. The settings are the ICAO ones — 3°30′, 3°10′, 2°50′, 2°30′, the
   steepest nearest the asphalt — so two red and two white is 3° and there is no
   rule in the code that says so. Fly high and the reds turn white one at a
   time. They are drawn as point primitives rather than boxes because a PAPI is
   visible from five miles out, where its housings are a thousandth of a pixel
   wide and a light is still a light.
2. **A glide path line on the pitch ladder.** Dashed, three degrees below the
   horizon, inside the ladder group so it rolls and slides with it. Put the
   flight path marker on it and hold it there and the aeroplane is descending at
   three degrees — which is the approach. That is how a HUD is flown, and it
   needs no new symbol: the FPV has been on this glass since the beginning.
3. **A deviation diamond beside the altitude tape**, on the real ±0.7°
   glideslope scale, so one dot here means one dot there. It points at the
   path rather than at the aeroplane — above the glide path the diamond sits
   low, because the way to the path is down — which is the convention on every
   glideslope indicator ever built. It parks hollow at the end of the scale
   rather than leaving the glass. The runway's own course shows
   as a hollow diamond above the heading tape, next to the filled pointer that
   is the nose: the gap between them is the turn you still owe the centreline.

There is no localizer scale, and that is deliberate rather than an omission.
Lateral guidance out of the window is the runway, and the runway is already
there — this simulator's whole premise is that the asphalt under you is a
photograph of the real asphalt. What the eye cannot judge is three degrees of
slope, which is why PAPIs exist and why the vertical cue is the one worth
drawing.

The whole group is hidden until there is an approach to fly: inside 25 NM, within
35° of the course, and not yet past the threshold. An aeroplane in the cruise has
exactly the glass it had before. `I` turns it off; `?gp=0` starts it off.

### The two columns the index was throwing away

The first version of this got the height of the path from the **field**
elevation, and put a PAPI beside **every** runway, because those were the only
numbers the index kept. Both were written down as wrong rather than hidden, and
both are now fixed in the place they belonged: the index build.

`runways.csv` carries `le_elevation_ft` and `he_elevation_ft` — the elevation
of each threshold — for 12,525 of the 39,791 open runways, and a `lighted`
flag for all of them, 10,596 of which are lit. Neither survived into
`public/airports/index.json`. They do now, as three more positional columns on
the runway row, written only when they are not empty: the index grew from
3.9 MB to 4.2 MB, 1.3 MB to 1.4 MB over the wire.

What they buy:

* **The path aims at the threshold it is named after.** A field elevation is
  one number for the whole aerodrome, usually its highest point. Across the
  12,525 runways that publish both ends the median slope is 0.14%, the
  ninetieth percentile 0.77%, and 747 of them are steeper than one per cent —
  for those, aiming at the field elevation is aiming at neither end. Pontivy's
  two thresholds are 381 and 400 ft with the field at 407; Siegerland's are
  1,961 and 1,928 with the field at 1,966. The glide path, the deviation
  diamond and the PAPI angles all now read the end you are landing on, and say
  so: `surveyedEnd` is true when the number is the threshold's own and false
  when it is the field's, so nothing downstream has to assume.
* **The lamps stand only where there are lights.** OurAirports does not record
  approach aids — no index that may be shipped does — but it does record
  whether a runway is lit, and an unlit runway has no PAPI. 186 of France's
  1,080 runways are lit, 155 of Germany's 620. A thousand-metre grass strip in
  the Gers no longer grows four lamps it does not have.

The lighting flag is a proxy and it is wrong in both directions: a lit runway
may have no PAPI, and a few unlit ones have one. It is, however, a published
fact rather than an assumption, which is the standard the rest of this file
holds itself to.

### What it is still wrong about

**Three degrees, everywhere.** The angle is the standard one because the
standard one is all we may know. London City's approach is 5.5°, Innsbruck's
LOC/DME to 26 about 3.8°, and both are published in databases we cannot ship.
At those two fields the path drawn here is wrong, and the PAPI beside it is
wrong by the same amount — which is at least consistent, and it is why the
thing is called a glide path and not an approach.

**There is still no runway or approach lighting.** The PAPI is there; the
centreline, the threshold bar and the edge lights are not. At dusk that is the
difference between a runway and a grey stripe. Same machinery as the PAPI —
point primitives from the surveyed line — and more lamps.

**The lamps stand on the terrain, not on the runway.** Their position comes
from the record and their height from a terrain probe, each from the source
that is right about it; but at a field where the terrain model is a few metres
out, the lamps follow the model and the angles they are computed from follow
the published threshold. At Siegerland that is under a metre. It is written
down here because it is the kind of thing that is invisible until it is three
metres.

### Which runway you are arriving at

Nobody tunes anything, so the simulator has to work out which end you mean. It
takes the field you are going to if the plan ends at one within 25 NM, and
otherwise the nearest field within 15 km — which is the circuit: take off, turn
downwind, and the field behind you is the one you are coming back to without
having planned it. Among that field's ends, both of every runway, it scores each
on how well its extended centreline points at you and, at six tenths of the
weight, how well your heading matches its course. Position alone picks nonsense
overhead the field, where every end is equally "out there"; heading alone picks
whichever runway you happen to be tracking across the circuit. The sum picks the
one a pilot would call downwind for.

## A stuck shift, and an aeroplane that stopped answering

The head-look added the day before made shift mean "the arrows are a head, not
a stick". A key counts as down until its keyup arrives, and on macOS that keyup
does not always arrive: hold shift for Cmd+Shift+4 and the screenshot overlay
swallows it. The page then believes shift is held for the rest of the session.
The arrows go to the head for ever, and in assisted law the aeroplane holds the
attitude it had — wings down, nose on the horizon, no response to the controls
and no stall either, because nothing is asking it for anything. It looks like
three separate bugs and it is one.

Two changes, either of which would have been enough. The four modifiers are now
read from the event rather than remembered, so the next key you press clears
one that was left behind, and keys are dropped when the tab goes hidden as well
as on blur. And shift on its own no longer gates pitch and roll: only shift
*and* an arrow is a glance out of the window. A modifier that takes the stick
away by itself is one lost keyup from an aeroplane that does not fly.

## Italy, and the rectangle that was lying about four countries

Two complaints arrived a minute apart and they turned out to be the same bug
seen from both ends: *"hij blijft mij in Italië droppen maar hier lukt het dus
ook niet"*, with a screenshot of Biella, and before that one of Maribor.

The sharp-photography die is supposed to land only where a national service
draws the ground. It tested a rectangle. None of these countries is a
rectangle. Austria's box runs east to 17.2 so that Vienna fits in it, which
puts Maribor, Zagreb and Bratislava inside it as well; France's runs to 9.6 so
that Corsica fits, which swallows Piedmont, Liguria and the Val d'Aosta; and
Spain's southern edge at 36.1 reaches across to Algiers.

Counted over the index, the old sharp pool was 395 fields, and eighteen of them
had nothing under them but Sentinel-2: eight in Britain, three in Algeria,
three in Slovenia, Luxembourg, Gibraltar, Guernsey and Jersey. One throw in
twenty-two landed on a lie.

The index carries an ISO country code on every field, so the test is now the
box **and** the country. Two entries were also missing outright — Germany,
whose thirteen state services had been flying under the die's nose since
November, and Italy, which now has photography of its own. The pool went from
395 to 491: France 169, Germany 99, Italy 82, Spain 77, Switzerland 17,
Portugal 16, the Netherlands 14, Flanders 9, Austria 8, and nothing anywhere
else.

Hamburg and Bremen run no DOP service of their own, and a box around Hamburg
also catches Uetersen and Ahrenlohe, which are in Schleswig-Holstein and
photographed. So those two city states are named out by ident — EDDH, EDHI,
EDDW — rather than boxed out.

**Country first (2026-12-26).** One hat with every sharp field in it gave
France a third of the time and Flanders one roll in a hundred. The die now
draws the country first, each weighing the square root of its number of
fields, and then a field in it (`drawEvenly`). Wallonia, Czechia, Poland,
Estonia, Japan and Quebec joined the same day. Poland coarsens its air bases
and the airports that share one, so Warsaw, Kraków, Wrocław and Rzeszów are
in `CENSORED`; so are Wallonia's four air bases. Every Japanese, Estonian and
Quebec field was looked at; five are built over or missing and left out.

## Start… now means start

The button top right said `Start…` and opened the jump sheet: a list of
hand-picked places, a search box and a pair of coordinate fields. Everything
except the three things the start menu asks — which aeroplane, on the runway or
at a stand, and the dice.

It now goes back to the start menu, and it does it by reloading with `start`,
`lat`, `lon` and `gate` stripped out of the URL. That is not laziness. The
aeroplane is chosen before the flight model is built, the field before the
terrain is asked for and the stand before the ground layer is fetched;
rebuilding all of that in place would be a second, less-tested way of starting
the simulator. `aircraft` and `from` stay in the URL, so the menu opens with
your last two choices already selected.

The jump sheet is still there on `L`, now called "Jump somewhere else" and
honest about what it is, with a button back to the start menu at the top.

## Top down

*"kunnen we na het taxiën een soort optie te hebben om topdown te kijken waar
ik sta op full screen, nu zie ik het niet goed"* — and the corner map is 160
pixels wide, which was never going to answer "which of these stands am I on".

So a fourth view, next to Cockpit, Chase and Free look. It is the real scene
from directly overhead: the same photography, the same taxiway markings, the
aeroplane drawn where it actually is.

Three decisions worth writing down:

- **North is not up.** Taxi instructions are left and right, so the aeroplane
  points up the screen and the aerodrome turns around it.
- **Pitch and bank are dropped from the frame.** Looking down at an aeroplane
  that is rolling should not roll the aerodrome with it.
- **The wheel zooms.** Cesium's own camera controller is switched off outside
  Free look, so without a handler of its own the wheel does nothing at all
  here — and a top-down view you cannot zoom is a photograph. It is
  multiplicative, so one notch is the same proportion of the height at sixty
  metres as at six thousand, between 60 m and 12 km. Entering the view picks
  the starting height off the altimeter: 160 m on the ground, 900 m in the
  air.

## The map learns the aerodrome

Top down answers "which way am I pointing"; it does not answer "which of
these stands is mine", because at apron scale every stand looks like the one
next to it. That is a map question, and the map stopped at zoom 13 — three
and a half kilometres across the canvas, where the whole of Schiphol is a
grey patch.

Two things were in the way, and only one of them was the zoom limit.

The other is that there is nothing to zoom into. The map draws Sentinel-2,
which is ten metres a pixel; blown up to apron scale that is not a photograph
of anything. So past zoom 13 the tiles are still drawn, still stretched, and
then dimmed in proportion to how far they have been stretched — they stop
pretending to be detail and become a background.

What goes on top is a drawing. The taxi router already holds the aerodrome in
memory: it asked Overpass for the ways and the node ids, because joining ways
at shared nodes is what makes the field routable at all. Those same ways are
now also kept as polylines, which costs one pass and no second request to
anybody — and at this scale a drawing beats a photograph anyway, because it
can write the stand names on itself.

- Runways 45 m wide, taxiways 23 m, both drawn to scale and never thinner
  than something you can see. Zoomed right in, the line is the pavement.
- Stands as dots, with their refs once there is room for them — under about a
  metre a pixel. On a busy apron at two metres a pixel the labels are forty
  pieces of text on top of each other, which is worse than none.
- The taxi route over the top of all of it, with a ring on the end.

And two moments set the scale for you, because nobody should press + nine
times to ask an apron question: starting at a stand, and plotting a taxi
route. Both open the map big and at zoom 17, which is eighty metres across
the canvas.

## A black box, and what it caught in its first five minutes

*"kan je mijn vorige vluchten eigenlijk zien, onthouden we dat?"* — no. Until
today the simulator kept exactly one thing between sessions, whether you want
the stick inverted, and nothing at all about flights. Close the tab and the
flight had never happened. So *"mijn vliegtuig sprong omhoog op een
landingsbaan"* could only be chased by trying to make it happen again, at the
right field, in the right aeroplane, with somebody watching.

`recorder.js` keeps thirty seconds of flight in memory at five samples a
second and throws it away continuously. It posts nothing while the flight is
ordinary. Three things make it post, and all three are about the ground,
because the ground is where this simulator's bugs have been:

- **jump** — climbing more than ten feet a second below forty-five knots.
  That is not a take-off; that is the ground pushing.
- **thump** — more than 2.5 g below thirty feet agl.
- **terrain-step** — the surveyed height under the aeroplane moving more than
  1.2 m between samples while slower than sixty knots. The terrain mesh is 30
  m worldwide, so a step there is the mesh, not the aerodrome.

A burst carries the whole thirty-second window: position, altitude, agl,
airspeed, vertical speed, pitch, bank, heading, g, throttle, and the terrain
height under the wheels. It carries a random per-page-load session id and
nothing else — no identity, no account, no fingerprint. It lands in a log
file on our own machine, written by nginx itself; the server side is in the
vps-mgmt change log for 2026-11-30.

It earned itself immediately. First roll at LFRD Dinard–Saint-Malo, the field
in the "taxibanen zijn heel hobbelig" report:

```
   t  aglFt  kias     g   gnd m  vsFpm
66.5    6.0   0.3  1.38  108.35     24
67.1    6.0   0.8  1.19  108.92     78      <- ground steps 0.57 m
68.2    4.7   5.0  2.77  108.92    506      <- 2.77 g, +506 fpm, at 5 knots
```

The ground gains 57 cm between two samples and the gear slams. At walking
pace. That is not a bump in the taxiway, it is a kerb in the terrain model,
and it is the same thing that throws an aeroplane back into the air on
landing.

## What is bumping: the terrain does not know about aerodromes

Measured around the stand at Dinard, every five metres over four hundred, in
two directions:

```
noord  2.17 m over 400 m   max slope  3.40%   mean kink 1.06% per 5 m
oost   4.25 m over 400 m   max slope 17.74%   mean kink 4.04% per 5 m
```

A real apron is graded to about one percent. **17.74%** is a railway
embankment. And the last column is what you feel: the slope changes four
percent every five metres, so at taxi speed that is more than one kink a
second under the wheels.

The cause is that the ground is the global Copernicus/NASADEM mesh at 30 m.
It does not know an aerodrome is there and lays its own noise across it.
Chambéry and Courchevel do not have this, because those two were surveyed by
hand and get a flat platform with the photography draped over it.

So the fix already exists — for two fields. Every field has it now, built
from the OpenStreetMap pavement the taxi router already fetches: see **A flat
platform at every field** below, and the twenty-four-fold measurement that
came out of it.

## The runway that was sixty-five metres away

*"we staan weer langs de landingsbaan"*, at LERL with an A380. Measured:

OurAirports puts runway 10/28 at Ciudad Real at 38.85968,-3.99323 →
38.85328,-3.94666. Length 4,099 m and bearing 100.0°, which match the
published 13,450 ft and the runway's own name exactly. The *line* is right.
The *place* is not: sampled across the runway at five points, averaged, the
asphalt runs from -90 m to -40 m of where the index puts the centreline —
**sixty-five metres to the side**. Which is why an A380 was standing in the
dirt.

This is the same class as the forty-two French fields that were re-measured
in November, and correcting them one at a time does not scale. The better
answer is the one the flat-platform work needs anyway: OpenStreetMap traces
its runways from imagery and gets them right, and the taxi router already
fetches them. Identifiers and lengths from OurAirports, geometry from OSM.

## The air stopped being still

Until 30 November the atmosphere in this simulator was an abstraction: no
wind at any height, 1013 hPa everywhere, ISA temperature. That is a decision
rather than a default, and it is the one that makes a flight simulator a
geometry exercise — if there is no wind, the runway you choose does not
matter, every approach is the same approach, and the one thing that makes
landing a skill rather than a procedure cannot happen.

Now the weather is the weather that is actually out there, for wherever the
aeroplane is. Two sources, in this order:

1. **METAR**, the aerodrome's own observation, from `aviationweather.gov`:
   wind at ten metres, QNH, temperature, dew point, cloud bases, visibility,
   measured at the field within the last half hour. It sends no
   `Access-Control-Allow-Origin`, so nginx proxies it at `/metar` with a
   two-minute cache. A bbox query around Chambéry returns seven stations
   including LFLB itself.
2. **Open-Meteo**, a forecast model, for everywhere a reporting station is
   not — the bbox query answers `204 No Content` over an empty patch of
   Corsica, and that 204 is the cue. It is CORS-open, needs no key and allows
   600 requests a minute.

The panel says which one it is. A model wind over an empty valley is not an
observation and must not be able to look like one.

### The wind is in the flight model, not on the glass

`atmosphere/wind-north-fps` and its two companions, written every frame. The
first test of it is the simplest one there is: a PC-24 parked at Chambéry
with the brakes on and ten knots of headwind written into the model reads
**9.89 knots** on its airspeed indicator. The air is moving and the aeroplane
knows.

Three things sit on top of the single number the observation gives, and each
is there because its absence was wrong:

- **A boundary layer.** A METAR wind is measured at ten metres. Applied whole
  to a parked aeroplane it is blowing at wheel height, where the ground has
  taken most of it; the usual power law with an exponent of 0.143 gives 72%
  of it at a metre, which is what the windsock at the threshold is saying.
- **Gusts.** `wgst` is the strongest of the last ten minutes, not a second
  wind. Two sine waves at periods that do not divide into each other walk the
  speed between the steady value and the gust and swing the direction a few
  degrees with it. They are a function of the *simulated* clock, so at four
  times speed the wind gusts four times as often, like everything else.
- **An off switch**, in the ATC panel or `?wind=0`. The first observation to
  arrive announces itself in a notice, because nothing about how the
  aeroplane flies may change without it being said out loud.

The pressure and the temperature go in as well — `atmosphere/P-sl-psf` from
the QNH and `atmosphere/delta-T` from the field temperature against ISA at
the field elevation — so a hot day at altitude is a different aeroplane, as
it should be. Measured at Chambéry on the afternoon of the 30th: Q1027
becomes 2,144.93 psf, and 7 °C at 234 m is 11.66 Rankine below standard.

### The altimeter now has a subscale

An altimeter does not measure height. It measures pressure and is told what
the pressure at sea level is. Set it right and it reads height above the sea;
set it to standard 1013 with a QNH of 1027 and it reads **375 feet low** —
measured in the browser: 775 ft true, 400 ft indicated. That is the whole
reason transition altitudes exist.

So the subscale follows the local QNH by default, which is exactly the
behaviour this simulator had before any of this existed, and the ATC panel
can set it to STD. The glide path, the PAPI and the black box are given the
*true* altitude, because geometry does not care what anyone has set.

## A crosswind found two bugs that had been there all along

The first crosswind take-off was a disaster, and it was not the wind's fault.
An A320 on Chambéry's runway 18 with twenty knots of crosswind, full thrust
and nobody touching the pedals:

```
rotation at 140 KIAS after 27 s, 356 m off the centreline
airborne at 33 s, on a heading of 125° — a runway heading of 177°
```

It had weathervaned off the paved surface with the rudder hard over. Chasing
that found two things, neither of them to do with the wind.

**The nosewheel was steering backwards.** Measured rather than reasoned
about: rolling at 15 knots with the rudder held at zero,
`fcs/steer-cmd-norm` at +0.5 turned the aeroplane 120° to the *right* in ten
seconds, and −0.5 went left. But a positive *rudder* command yaws the nose
left on these models — that was measured and written down when the pedals
were first wired up — and both commands were being fed the same number. So
right pedal had been turning the nosewheel left ever since ground steering
was added. At taxi speed, where the rudder does nothing, the nosewheel is the
only thing that steers; on the take-off roll the two spent the whole of it
fighting each other.

**The fin never stalled.** `Cnb` was written as a straight line — yawing
moment proportional to sideslip, for every sideslip angle there is. That is
right to about twenty degrees and nonsense beyond it. A stationary aeroplane
in a twenty-knot crosswind sees **84 degrees** of sideslip, where a linear
`Cnb` asks for five times the yawing moment the rudder can answer with. A fin
is a wing and it stalls: the four aircraft files now carry a table that is
linear to twenty degrees, peaks at thirty, and falls to half of that at
ninety. Below twenty degrees — every sideslip anyone actually flies — the
table is the old straight line to five decimal places.

With both fixed, and with the assisted law holding the heading it had on the
ground when no pedal is pressed (plus up to a third of one brake, which is
the other half of what a pilot does):

```
crosswind   heading excursion, hands off, full thrust
  0 kt      176.7° → 176.9°     (it was never tested before)
 10 kt      176.7° → 174.6°     rudder peaks at 0.17
 20 kt      176.7° → 172.7°     rudder peaks at 0.32
```

The ground heading hold is in the assisted law only. Direct law gets the raw
pedals, which is what direct law is for.

## ATC, which here means a weather report and a runway

<kbd>K</kbd>, or the **ATC** button. There is no air traffic control in this
simulator and there is not going to be one — nobody else is flying, so there
is nothing to separate you from. But two of the things a real ATIS and a real
clearance carry are things a pilot cannot work out from the window, and both
of them are real here now that the weather is: what the weather is doing, and
which runway is in use.

The panel is an ATIS followed by a runway issue. The observation in full at
the top, with the raw METAR under it, because a METAR is the thing every
pilot can read and nothing above it is a substitute for the source. Then
every landing direction at the field, with the headwind and crosswind each
one would give you *in the wind that is actually blowing*, best first:

```
ATC · LFLB Chambéry Aix les Bains airport
LFLB — Chambery Arpt, 10 min old
WIND 010° 11 kt   QNH 1027 hPa   TEMP 7 °C / dew 5 °C   VIS 10 km+   CLOUD CAVOK
METAR LFLB 301630Z AUTO 01011KT CAVOK 07/05 Q1027 TEMPO 3000 BR BKN011

36    357°  2020 m · lit   11 kt head · 3 kt cross from the right   BEST  IN USE
36R   357°   700 m         11 kt head · 3 kt cross from the right   short for a PC-24
18    177°  2020 m · lit   11 kt TAIL · 3 kt cross from the left
18L   177°   700 m         11 kt TAIL · 3 kt cross from the left    short for a PC-24
```

Choosing one makes it the runway in use: the glide path and the PAPI aim at
it instead of at whichever end the geometry would have picked, and on the
ground the taxi route goes to it. A tailwind is amber, a crosswind past the
type's demonstrated figure is red, and a runway shorter than the type's own
minimum is marked and never offered — the first version of this put a PC-24
on Chambéry's 700 m grass strip because the two runway ends scored within a
quarter of a degree of each other and the sort was reading the float.

Departures needed one thing, and this is it: when the first observation
arrives and the aeroplane is still standing still, the into-wind end becomes
the taxi target and the notice says so. Before this, "the runway" meant
whichever one OurAirports happens to list first, which with a real wind is
sometimes the wrong one by twenty knots.

### Landing the other way

The runway in use used to be final in a bad way: ask for 23 at Twente, fly a
circuit, land on 05, and from ten kilometres out the glide path, the PAPI and
the lamps were on 23, three kilometres behind you, the PAPI four red. Now
`linedUp` in `approach.js` says when the aeroplane itself has chosen: within
6° of an end's centreline, heading within 25° of its course, 400 m to 10 km
out and no more than 2,500 ft above its threshold. Turning onto such a final
for another end makes that end the runway in use, with a notice, and it stays
so through the flare and the roll-out. The wind's runway at the destination
gives way the same way. Asking ATC for 23 while already on final for 05 keeps
23, because otherwise the button would seem to do nothing.

Measured in the page, 2026-12-25: EHTW, 23 asked 14 km out on the 05
centreline at 1,600 ft. The approach stayed on 23 (toGo −12.4 km) until the
10 km mark, then switched to 05 in one step (toGo 9.7 km, localizer 0.0°) and
stayed there. Asking for 23 at 8 km on that final left it on 23.

### The runway a flight begins on

The panel above has known which runway is in use since the weather arrived.
The *start* did not. `startFrom` took the end OurAirports lists first, which
is always the lower-numbered one, and a runway called 18 points 180° while
the runway called 36 at the other end of the same asphalt points 000°. So
every flight in this simulator began on a heading between 010° and 180°, and
whenever the wind was out of the northern half it began downwind — with the
ATC panel, three seconds later, politely offering the other end.

At Schiphol it was worse than downwind. `?start=EHAM` put the aeroplane on
18R, the Polderbaan, which is the direction that runway lands in and is never
used for departures; Joris flies out of there and said so. The fix is not a
new rule, it is the existing one applied earlier: before the aeroplane is
placed, one observation is asked for at the field, and `departureEnd` sorts
the ends exactly as the ATC panel does — headwind in half-knot buckets, then
long enough for this aeroplane, then length.

What comes out depends on the aeroplane, which is the part that convinced me
the rule was right rather than merely different. At EHAM in 22009KT, the
morning this was reported:

| | runway | heading | length | headwind |
|---|---|---|---|---|
| before, any aeroplane | 18R | 183° | 3800 m | 7.2 kt |
| PC-24 | 22 | 221° | 2020 m | 9.0 kt |
| A380 | 24 | 238° | 3439 m | 8.6 kt |

The Oostbaan is where a light jet goes at Schiphol and the Kaagbaan is where
the airliners go, and neither of them is the Polderbaan. Nothing in the data
says any of that: it falls out of the wind and the minimum runway length the
type needs.

There is one thing that outranks the wind, and Joris named it too: plenty of
runways are only ever used in one direction. Two different reasons hide
behind that sentence, and only one of them is a measurement.

**Gravity is in the data.** Courchevel is 537 m at 12% average and 19.6% at
its steepest, with a cliff at the lower end: you land uphill and take off
downhill in whatever wind there is, because the alternative is not flying.
Lukla is 11.6% the other way up, Megève 8.3%, Zell am See 6.3%. OurAirports
publishes both threshold elevations for 12,166 of its 34,829 runways, so the
gradient is arithmetic, and 127 of them are at or past two per cent — which
is 20 m of climb in a kilometre, far outside a survey error and squarely
inside what a take-off run notices. On those, the downhill end wins and the
wind is not consulted.

That rule needed the approach module's length floor taken off. `MIN_LENGTH_M`
is 600 m and keeps a glide path off a 200 m strip, which is right for
arriving and wrong for departing — and the fields this most needs to get
right are exactly the ones underneath it. Courchevel is 537 m and Lukla 527.
With the floor still in place the rule returned nothing at both of them, and
the test passed anyway: at Courchevel the end the index lists first happens
to be the downhill one, so the old behaviour and the right answer are the
same string. Lukla is the field where they differ, and it was the check at
Lukla that failed.

One thing that rule does *not* reach: a field whose main runway has no
usable end coordinates. `runwayLine` lays those out around the airport point
instead, `approachEnds` leaves a laid-out line out for being a guess, and
then the only ends at that field are whatever side strips are mapped — so
`departureEnd` says nothing rather than put a PC-24 on a 931 m strip at HKLU
with the field's 2,000 m runway standing there unmapped. Twelve fields in the
index do that. The start falls back to what it always did, which lays the
main runway out and uses it.

**A published restriction is not in the data.** Frankfurt's Landebahn
Nordwest takes landings and no departures at all. Schiphol lands on the
Polderbaan's 18R and departs from its 36L. Those are decisions about noise
and layout, written down in an AIP, and no amount of geometry recovers them:
a database that holds them is either paid for or licensed in a way that
forbids shipping it. So the simulator does not know them, and does not
pretend to.

Three things it deliberately does not do. It does not know a noise
preference — Schiphol's landing-on-18R-departing-from-36L is a published
rule, not a measurement, and nothing here invents one. It does not move the
aeroplane when the wind is below four knots or variable, because below that a
direction is not a number and a field that is being used one way in calm air
is being used that way for reasons this file cannot see; then the start is
the one it always was. And it does not block: the observation is given four
seconds, and a service that is slow or down costs a flight nothing but its
old behaviour.

## A flat platform at every field

The measurement that started it, from the black box, on the taxiway at
Dinard: the ground stepping 0.57 m between two samples and the next sample
reading 2.77 g, at five knots. The cause is that the ground away from the
nine surveyed airports is a global 30 m elevation model which has never heard
of an aerodrome and lays its own noise across one.

The cure is the OpenStreetMap ground layout the taxi router already fetches —
traced by people over the same aerial photography the simulator is drawing,
so it agrees with the picture. `src/fly/field.js` samples the terrain on a
grid over everything that is pavement, smooths that grid in two dimensions,
and hands back a ground probe in exactly the shape the built airports'
surveys use, so `groundHeight` puts it in the same list and nothing
downstream knows the difference.

Measured over all 1,410 m of taxiway at LFRD, sampled every five metres,
which is what a taxiing aeroplane feels:

```
                 mean slope kink   worst kink   worst slope
raw terrain          2.26%           16.78%        9.81%
with the platform    0.094%           0.93%        2.24%
```

Twenty-four times smoother on average and eighteen times at its worst. The
platform sits **0.22 m rms** from the drawn terrain, worst case 1.03 m, and
that number is the point of the whole thing: it is the noise that was taken
out, and therefore also how far the aeroplane now floats above or sinks below
the photograph. Tens of centimetres is invisible. Metres would not be.

Nothing is drawn. The nine built airports have a surveyed platform cut into
the globe with pavement drawn on top, because their survey is better than the
photograph; here there is no survey and the photograph is all there is, so
the platform is felt and not seen.

The black box found the bug and the black box closed it. From
`/var/log/opengeo-flights.log` on the day:

```
15:14:13  pc24  LFRD  start     ← the build before the platform
15:14:20  pc24  LFRD  thump     ← seven seconds later
15:15:13  pc24  LFRD  mark
17:44:54  pc24  LFRD  start     ← the build with it
17:46:32  pc24  LFRD  start
17:52:21  pc24  LFRD  start
17:47:52  conc  LFPG  start
17:49:32  a320  EHAM  start
17:51:18  a320  EHAM  mark
```

Four sessions on the ground at three aerodromes after it, and not one thump
or terrain step between them.

Three details worth writing down:

- **The grid grows rather than the sample count.** 25 m cells, up to 1,600 of
  them; past that the cells get bigger. Schiphol costs the same round of
  terrain probes as a grass strip — LFRD came out at 767 cells of 36 m, LERL
  at 1,084.
- **The distance to the pavement is precomputed on the same grid.** Working
  out the distance to a few thousand segments is not something to do sixty
  times a second, so it is done once and interpolated like the height.
- **Any flight that starts on the ground now asks for the layout**, a second
  or two after the aeroplane is standing there, in the background and failing
  softly. It used to be fetched only when you pressed Taxi or asked for a
  stand. One Overpass query buys the platform, the runway check below, an
  instant Taxi and the aerodrome on the map.

## The runway at Ciudad Real was not sixty-five metres sideways

It was 2.7 degrees crooked, which at the threshold is ninety-five.

The November measurement — sampling the brightness across the runway at five
points — found the asphalt 65 m to the side of the index's centreline and
read that as a sideways shift. With OpenStreetMap's own geometry to compare
against, the shape of the error is clear:

```
LERL  index 4,099 m @ 100.0°    OSM 3,996 m @ 102.7°
      centre of the runway:  0.1 m apart
      thresholds:           95 m apart, in opposite directions
```

The centre is exactly right. The bearing is wrong by 2.7°, and over two
kilometres of half-length that swings each end ninety-five metres the other
way. An aeroplane starts at a threshold, not at the centre, which is why an
A380 was parked in the dirt at a field whose centreline offset is a tenth of
a metre. The first version of the check measured the centre and reported
nothing wrong.

So `checkRunways` measures across the runway **at both thresholds** and takes
the worse. Past 25 m, `fixRunways` writes OpenStreetMap's coordinates into
the index in memory — identifiers, length, surface, lighting and threshold
elevations stay OurAirports', because those are published data that OSM does
not have, and only the coordinates change. Everything downstream reads the
same objects, so the glide path, the map, the taxi target and the start
position are all corrected at once; and if the aeroplane is still standing
still on a runway that has just moved, it is put down again on the corrected
one, because the alternative is an A380 in the dirt with no way to tell why.

Grouping OSM's runway ways took two attempts. Grouped by `ref`, LERL came
back as "10/28, 3,000 m" and, separately, "no ref, 996 m, bearing 282.8°":
two pieces of the same 4,100 m runway that the index's own length would have
matched if they had been added together. The grouping is now geometric and
the `ref` is ignored — two ways belong to the same runway when they point
along the same axis within fifteen degrees and one's middle lies within forty
metres of the other's centreline.

`node scripts/check-runways.mjs LERL LFRD EHAM LFMA LILE LFPG EDDF LEMD` runs
the same code from the command line. Measured on 30 November:

```
LERL  10    4,099 m @ 100.0°   95 m at the thresholds   ← moved
LFMA  14    1,601 m @ 145.8°   57 m                     ← moved
EHAM  18L   3,400 m @ 183.0°   14 m
EHAM  18C   3,300 m @ 183.0°   12 m
LILE  16    1,485 m @ 156.1°   10 m
LFRD  17    2,203 m @ 170.1°    1 m
LFRD  12    1,432 m @ 115.3°    2 m
LFPG  14R   4,106 m @ 142.3°    3 m
LFPG  14L   3,503 m @ 142.3°    2 m
EDDF  18L   3,507 m @ 179.8°    1 m
```

Most fields are right. The ones that are wrong are wrong by enough to put you
in the grass, and nothing short of comparing against the asphalt finds them.

## Concorde

Four aeroplanes now. The figures are published and agreed: 358.25 m² of wing,
25.60 m of span, 61.66 m long, 185 t maximum, four Rolls-Royce/Snecma Olympus
593 of 38,050 lbf with reheat. (Sources differ by 0.4 m on the length — the
airframe really did stretch about 25 cm in flight from the heat — and by
2.7 t on the maximum weight.) It flies at 160 t, for the reason the A380
flies at 450 of its 575: that is a real departure weight and it is one the
runways in the index can accommodate.

Two things make it different work rather than more of the same.

**A slender delta does not stall where a swept wing does.** Above about ten
degrees the flow separates from the leading edge into two vortices that sit
on top of the wing and suck it upwards, and that vortex lift keeps growing
past twenty-five degrees. The lift curve in `concorde.xml` runs almost
straight to twenty degrees and peaks at 1.24 near thirty, where the A380's
breaks at 14.3. Its slope near zero is 2.94 per radian, which is π·AR/2 for
an aspect ratio of 1.83 — the slender-wing result, and a third of the A380's.
Checked against the one number everyone quotes: 0.72 at fourteen degrees is
the lift coefficient a 111-tonne Concorde needs at its published 162 kt
approach speed.

**Mach 2 needs the drag and the thrust to carry on existing.** The other
three aircraft have a compressibility rise that becomes a wall just past
their Mach limit, because that is what stops them running away from it. This
one has to go through it: a wave-drag peak a little past M1.05 and then a
*fall* to M2, which is what an area-ruled slender body does. And the engine
is a turbojet, so its thrust *rises* with speed where a turbofan's falls —
the intake does more of the compression the faster it goes, and by M2 it is
close to being a ramjet with a turbine in it.

The induced drag factor is the other number that matters: 1/(π·1.83·0.60) =
0.29, five times the A380's. On approach at a lift coefficient of 0.72 that
is 0.15 of drag against 0.011 of everything else — lift-to-drag 4.3, which is
why Concorde came down final with the engines well up, and the arithmetic
behind "flown on the back of the drag curve".

Measured, `node scripts/test-fdm.mjs concorde`:

```
rotate at 195 KIAS after 1,507 m, airborne at 2,979 m
climb to 50,000 ft in 24.8 min on a 530 KIAS / M2.0 schedule
cruise at full throttle: M2.06 at 49,665 ft
landing: 162 KIAS to a stop in 750 m
```

Against the real aeroplane: Mach 2.02 in the cruise at FL500 to FL600,
about 25 minutes to get there, and a take-off that needed most of Heathrow's
09R. The first thrust table had the cruise exactly in equilibrium at M2 —
the aeroplane held it and could not climb another foot, and took 82 minutes
to reach 50,000 ft. The real one cruise-climbs as it burns fuel, so the
margin has to be there.

It has no flaps, which broke two things that had quietly assumed every
aeroplane has some: the flap lever divided by zero and the glass read
"Flaps NaN", and the start placement handed it a take-off setting of 1 that
does not exist. Both are fixed in `jsbsim.js` rather than papered over in the
fleet table.

The shape is drawn the way the other three are, in code: a 61 m fuselage with
the nose drawn drooped because at rest it *is* drooped, an ogee delta as
three panels sharing one trailing edge — 78 degrees of sweep against the
fuselage relaxing to 61 at the tip — and the engines as two rectangular boxes
under the wing rather than as round pods, because that is what they are.

## The lights on the runway

The PAPI has been there since the glide path was built, and it answers the
second question a pilot asks — am I on the path. The first one is where the
runway *is*, and in anything but perfect visibility this simulator could not
answer it: a 45 m strip of grey asphalt on grey ground, at two miles, in the
2,000 m of mist a real METAR reports, is invisible until it is too late to
use it. That is what approach lighting is for, and it is the oldest piece of
aviation infrastructure there is.

`src/fly/lights.js` puts a hundred-odd lamps on the runway in use:

- **Edge lights**, white, every 60 m down both sides — the real maximum
  spacing — and amber over the last 600 m of a runway longer than 1,800 m,
  which is the only warning you get that it is running out.
- **A threshold bar**, green, seven lamps across (one every 3 m where there
  are approach lights), which is the one thing on
  an aerodrome that looks like nothing else on it.
- **An end bar**, red.
- **Approach lights** on the extended centreline, white, every 30 m for 420 m
  in front of the threshold, with a crossbar at 300 m. A real ALSF-II is a
  far more elaborate thing; a centreline and one bar is the part that does
  the work.

Measured at LFRD with runway 17 in use: **106 lamps**, installed from three
terrain probes rather than a hundred. A runway is flat or evenly sloped —
that is what a runway is — so the height is taken at the threshold, the
middle and the far end and interpolated along it, which also keeps the lamps
on the flat platform the wheels are touching rather than on the raw terrain
underneath it.

Which runways get them is OurAirports' `lighted` flag, the same published
fact the PAPI uses: ten thousand runways of thirty-nine thousand. A grass
strip gets nothing, which in daylight is exactly right. On the ground the
lamps follow the runway you asked ATC for rather than the approach, because
there is no approach to fly while you are taxiing and that is precisely when
a lit runway is worth most.

## Weather you can see, and a depth buffer that could not help

Cloud bases, visibility and a flight category have been arriving with every
observation since the weather went in, and all of it was text in a panel.
Now:

- **Visibility** is `scene.fog`, with the density set from the reported
  figure. Cesium's fog is 1 − exp(−(density·distance)²) and Koschmieder's law
  puts the contrast threshold at 5%, so `density = sqrt(3)/visibility` — a
  conversion rather than a knob that was twiddled until it looked right.
- **Cloud** is Cesium's `CloudCollection` for anything up to scattered, and a
  flat deck for broken and overcast, because at eight oktas what you see from
  below is a ceiling and not a collection of individual clouds.
- **Gloom**: under a deck the ground loses about a quarter of its light. The
  globe here is drawn unlit — there is no sun to dim — so the only lamp that
  can be turned down is the imagery itself, through each layer's `brightness`.
- **Inside a layer** the world whites out at sixty metres, which is the one
  thing about cloud that matters to a pilot.

The first version of the visibility was a post-processing pass: read the
depth buffer, work out how far away every pixel is, mix it towards the fog
colour. That is the right way to do it and it cannot be done here. With
`?fogdebug` rendering the reconstructed distance straight to the screen, the
whole world came out white — every pixel past twenty kilometres. The reason
is in the numbers the scene actually runs at:

```
scene.logarithmicDepthBuffer   true
camera.frustum.near            0.1 m
camera.frustum.far             10,000,000,000 m
```

A conventional window depth for ground three kilometres away in that frustum
is 0.99997, and with `?fogdebug=-1` painting the raw depth that is exactly
what the texture holds: a flat 1.0 across the image. There is nothing left in
a float to reconstruct a distance from. Cesium draws with a logarithmic depth
buffer for precisely that reason — and `czm_readDepth` hands a post-process
stage the value already converted back to the unusable conventional one,
which is why Cesium's own depth-of-field pass has the same problem.

So the fog runs inside the globe's own shader, where the distance is still in
hand. What that costs is that the fog is on the terrain and not on the
aeroplane, the clouds or the runway lights. What it buys is a fog that is
correct at every distance instead of one that is white everywhere.

One number is worth writing down because it bit: a METAR reporting "10 km or
more" is a floor and not a measurement. Treating 10,042 m as the visibility
put a grey wash over a clear morning in the Alps; anything at or above 9,500
m is now read as forty kilometres, which is what CAVOK actually looks like.

## Turbulence, and a wind that changes with height

The wind had a boundary layer from the start — 72% of the reported speed at a
metre, which is what the windsock says — but above ten metres it was the same
wind at every height and perfectly smooth. Two things on top of it now:

**Shear.** The power law is let run up to the gradient height, six hundred
metres, where the ground has stopped mattering; and it veers twenty degrees
clockwise over the same span, because friction backs the surface wind out of
the gradient wind by about that much over land. Measured out of the running
simulator at Dinard with 180/13 reported:

```
   2 m   10.3 kt  180°
  10 m   13.0 kt  180°      the height a METAR is measured at
 100 m   18.1 kt  183°
 600 m   23.3 kt  200°      the gradient wind, 1.8x the windsock
2000 m   23.3 kt  200°
```

Coming down final through that is a real shear and the aeroplane needs the
thrust for it.

**Bumps.** White noise added to the wind every frame is not turbulence; it is
a rattle, and at sixty frames a second an aeroplane averages it away. Real
turbulence has a timescale — an eddy a hundred metres across goes past in a
couple of seconds — so each axis is a value that decays towards zero with a
2.6-second time constant and is kicked by noise at every step. That puts the
energy where the aeroplane can feel it and costs three multiplies.

How rough: mechanical turbulence over the ground goes with the wind speed,
and the gap between the steady wind and the gust figure is the observation's
own statement about how ragged that wind is. `0.09 × wind + 0.25 × gust
spread`, in knots rms, fading out above five thousand feet. A still day is
nothing; 25 knots gusting 35 is 4.8 knots rms, which is a working-day bumpy
approach. The vertical component is two thirds of the horizontal, which is
the one you feel.

"Knots rms" has to be true rather than approximately true, so it was
measured: five minutes of flight time at sixty steps a second, at 400 m over
Dinard in the 13 knots it was reporting, with the steady wind subtracted.

```
predicted  0.09 x 13 kt x 0.83 (height)   = 0.98 kt rms
measured   north 1.03   east 0.96   vertical 0.60   peak gust 4.21 kt
```

The first version was out by a factor of two in the other direction, and the
reason is worth keeping: three uniform random numbers added together and
offset by 1.5 have a standard deviation of exactly 0.5, not 1. Sampling the
*page* did not show it either — a headless renderer managing a frame a
second reads the wind once per eddy, so the spread looked small whatever the
scaling was. The measurement that settled it drives the model directly.

## Thermals, and the inside of a cloud (2026-12-28)

The bumps above are the wind's, and most days have not much of it: at eight
knots they moved the PC-24 by 0.011 g rms, which nobody feels. The air was
still on a July afternoon, and still in the middle of a cumulus.

`src/fly/bumps.js` adds the other two, from what the page already has and
without a request:

- **Thermals.** Deardorff's velocity scale from the height of the sun, the
  cloud in its way, snow on the ground and the depth of the stirred air, which
  ends at the base of the low cloud (or 125 m per degree of spread without
  one). Lenschow's profile over that depth: strongest a third of the way up,
  gone above the base. None at night, none over water. Water is recognised by
  being level to ten centimetres over half a kilometre.
- **Cloud.** Only in a cloud that is drawn (`sky.state.inCloud`), by its kind:
  3.2 kt rms up and down in a cumulus, 2 in a broken layer, 0.9 in a sheet, 4
  in a shower, 5.5 when the report says thunderstorm. These five are chosen,
  not measured.

Nothing below 30 m over the ground, and the thermals not whole until 600 m,
which is gentler than they are: how hard you touch down stays your doing. With
all of it from 150 m the autopilot reached minimums in an A380 at 1,238 fpm
instead of 800, as it also does in 20 knots gusting 28. Flown on autopilot in `npm run test:bumps`, 8 kt of wind,
sun at 50 degrees, scattered cloud at 4,500 ft, in g rms:

```
            before   thermals   cumulus   thunderstorm
PC-24       0.011    0.090      0.132     0.225
A320        0.015    0.060      0.086     0.145
A380        0.018    0.073      0.100     0.171
Concorde    0.039    0.093      0.125     0.198
```

The numbers beside the compass do not move with it: they are the wind. Wind
off (`?wind=0`) is still air, as it was. Not done: turbulence in clear air near
the jet stream, waves behind mountains, and icing.

## The wind above the weather station (2026-12-28)

The table above ends at `2000 m  23.3 kt  200°`, and so did the wind: above
six hundred metres it was the windsock times 1.8, twenty degrees veered, at
every height there is. Asked of the forecast model for twelve airports at one
moment (2026-12-28 02:00 UTC), against what was being flown:

```
               10 m     flown above 600 m   10,000 ft   30,000 ft
Schiphol       274/18   294/31              288/51      301/109
JFK            049/05   069/08              215/28      223/70
Haneda         218/05   238/08              262/33      251/74
Sydney         124/06   144/11              277/24      299/17
Innsbruck      184/03   204/05              317/25      352/102
Dubai          099/02   119/04              277/13      298/81
Buenos Aires   087/06   107/10              196/07      282/77
Denver         025/06   045/11              311/34      290/46
```

Over the twelve: 12 kt flown, 57 kt in the forecast at 30,000 ft, the
direction more than 45° out at eight of them, and the wind that was flown
wrong by 22 kt (as a vector) at 10,000 ft and by 55 kt at 30,000 ft. A calm
morning at Innsbruck under a hundred knots of jet was a calm morning all the
way up.

`src/fly/aloft.js` asks Open-Meteo for the wind at eleven pressure levels
(925 to 100 hPa) for where the aeroplane is: one request per eighty
kilometres flown or half an hour. `weather.js` mixes it in above the boundary
layer (`freeShare`): nothing up to 200 m over the ground, all of it from
1,000 m, as velocities so the station's gusts fade out with its wind. At and
below 200 m the wind is to the last decimal what it was — a landing is flown
in the station's wind, never in a model's.

The height is the one over the ground under the aeroplane, so a ridge passing
150 m below would swap the free air for the valley's wind and back in seconds:
the share follows with a ten-second lag (51 kt drops to 41, not to 25). The
lag is skipped on the ground and when the height jumps, which is the aeroplane
having been put somewhere else.

The figure beside the compass is the station's wind on the ground and the
wind where the aeroplane is once it flies; the ATC panel shows both. Flown in
`npm run test:aloft`: the PC-24 on autopilot climbs downwind through the
Schiphol profile to 10,000 ft without dropping more than 11 kt under its
speed, and at the top reads 218 kt true and 268 kt over the ground.

A wind like that must not arrive in one frame. The forecast answers seconds
after a flight that began at cruise, and Wind on/off can be pressed up there;
the aeroplane keeps its speed over the ground, so the whole step comes off the
airspeed. Measured on the A320 at 30,000 ft, 270 kt asked, 109 kt from behind:
200 kt indicated at the slowest, its clean minimum. `createEase` takes a step
out as it happens and lets it back in at 1.5 kt a second: 251 kt at the
slowest, and 290 at the fastest when it is switched off again. A jump to
somewhere else drops the profile of the place it left. A plan flown at 270 kt
through 110 kt of crosswind runs at most 542 m beside its line (4 m in still
air) and passes its waypoints: the guidance steers a heading, and the offset
is the crab it settles at.

Not done: the temperature at height is still the station's deviation from
standard carried all the way up, the twenty-degree veer turns the same way
south of the equator, and other people's aeroplanes do not feel any of it.

## Hold short

A taxi route used to end on the runway. Taxiing onto a live runway is the one
thing on an aerodrome that nobody does without being told to, and the yellow
bars are painted on the ground precisely where you are meant to stop.

OpenStreetMap maps them: `aeroway=holding_position`, as nodes on the taxiway
itself — which means they are already in the routing graph and the route can
simply stop one node earlier. The query now asks for them, and the outbound
route ends at the one that is both reachable and nearest the runway node it
would otherwise have ended at, preferring a hold whose `ref` names the runway
in use. A hold for 35 is not a hold for 17 even though both bars sit on the
same strip of asphalt; at a field whose holds carry no `ref` at all — LFRD
has ten of them and not one is labelled — every hold is a candidate and
distance decides.

Measured at LFRD, departing from a stand with runway 17 in use:

```
OpenStreetMap: 4 stands, 10 holding positions
taxi target:   ref 17, hold: true
on the glass:  TAXI HOLD 17 · 825 m
the notice:    Taxi to the holding point for runway 17 — 825 m
and on arrival: Holding short of runway 17 — line up when you are ready
```

And the other half of the same item: a field with no `aeroway=taxiway` in
OpenStreetMap used to get nothing at all, which is an honest answer and a
useless one. At a grass strip the way to the runway is to point at it and
roll, so that is what is drawn now — a straight line, with a notice that says
what it is and that you should look where you are going.

## Twente: the right place, the wrong length

*"de lichten liggen helemaal fout hier"*, on short final to runway 05 at EHTW,
with the approach lights lying along the first third of the asphalt instead
of leading up to it.

The runway check said nothing was wrong, and it was right about the thing it
was looking at:

```
EHTW  index  52.26963,6.87466 -> 52.28203,6.90354   2,403 m @ 54.945°
      OSM    52.26820,6.87131 -> 52.28344,6.90683   2,955 m @ 54.963°
      thresholds, measured across the runway:  0.66 m apart
```

Collinear to two thirds of a metre, and **552 m shorter**. OurAirports'
length for Twente is a declared distance that no longer matches the pavement,
and because the index's line is centred on the same middle, both of its
thresholds sit 276 m *inside* the real asphalt. Everything that hangs off a
threshold then hangs in the wrong place: the glide path aims a quarter of a
kilometre down the runway, and the approach lights — which belong in front of
the threshold — are painted along the first third of it.

So `fixRunways` now has two tests rather than one. Sideways, as before, past
25 m. And short: when OpenStreetMap's traced asphalt is more than 15% longer
than the index's line, the ends *and the length* are taken from it, because
`runwayLine` lays the strip out from the published length around the middle
of the two coordinates — moving the ends without the length would move
nothing at all. Everything else stays OurAirports': the identifiers, the
surface, the lighting, the displaced thresholds and the threshold elevations
are published facts that OpenStreetMap does not have.

Only when OSM's is the longer one. A traced way that is shorter than the
published length is usually a way somebody did not finish tracing, and the
published figure is a declared distance; it is overruled only where there is
visibly more asphalt than it accounts for. At LERL, where OSM is 2.5% shorter
than the published 4,099 m, nothing changes.

The correction is bounded at both ends, which matters because it is applied
without anybody looking: `checkRunways` will not match an OSM line to a
runway at all unless the two lengths are within 25% of each other, so the
window where a length is adopted is 15% to 25%. Below that the index stands;
above it, the two lines are not describing the same runway and neither is
trusted.

### And the lamps had to be told

The second half of the same bug, and the one that would have hidden the first.
The PAPI and the runway lights are installed once per runway and keyed on its
name — `EHTW/05` — so that they are not rebuilt sixty times a second. When
the runway moves underneath them, that key is the one thing that does not
change, and a hundred and fourteen lamps stay lying across the grass beside
the asphalt for the rest of the flight. Both now have a `forget()`, and
`checkFieldRunways` calls it the moment it corrects a runway.

## What a wheel sounds like

*"ik mis ook wat rolgeluid bij het landen, met name op hoge snelheid hoor je
volgens mij wel de vibraties en rammeling door het contact met de baan"*

There was a rolling sound: lowpassed noise at 150 Hz, fading in with
airspeed to a fixed level at ninety knots. Three things wrong with it, all of
them the same mistake — it was one steady sound rather than a thing happening
to a wheel.

- **It went with the airspeed.** With twenty knots on the nose, a stationary
  aeroplane indicates twenty knots and its wheels are not turning at all. It
  goes with ground speed now, which JSBSim has been reporting all along as
  `velocities/vg-fps`.
- **It did not get any faster.** The same rumble at taxi speed and at a
  hundred and forty knots on touchdown. The filter now opens with speed, so
  the roll gets brighter and harder as it gets quicker.
- **It did not rattle.** Filtered noise at a steady level is a hiss; a runway
  is not smooth and a wheel is not a loudspeaker. There is a second band on
  top now — higher, narrower, starting where a taxi stops being a taxi at
  twenty-five knots — and it is modulated by *another* noise source
  lowpassed to about nine hertz, wired into its gain as an audio-rate input.
  That is the same trick the four-engine beat uses, and it is what makes the
  clatter uneven rather than merely loud.

Where that band sits is per aeroplane, like every other number in `voice`:
340–1,340 Hz for the PC-24's small wheels on short legs, 170–690 for the
A380's twenty-two wheels two storeys down.

And touchdown is one bang, as loud as the arrival was firm — the gain is set
at the moment the wheels arrive and left to decay through the ramps that were
already there, which is roughly what a wheel spinning up does.

## The cabin, recorded

Eight sounds generated with OpenAI's sound generation and edited (see
ATTRIBUTION.md — they are not field recordings) now sit around the
synthesised engine: the cockpit's own hum, the wind over the nose, rain on the
windscreen, the runway joints, the touchdown, the reversers, the gear coming
down and the flaps running. The engine stays synthesised because it follows
the lever every frame; everything else is a file in `public/sounds/`, tied in
`src/fly/sound.js` to what the aeroplane is really doing.

**What each one follows.**

| Sound | Plays when | Level |
| --- | --- | --- |
| cockpit | sound is on | constant |
| approach-wind | always, replaces the synthesised airflow band | (KIAS/250)², capped, × the density ratio JSBSim reports (`atmosphere/sigma`, floor 0.35); playback rate 0.85–1.15 with speed |
| windscreen-rain | it is raining (not snowing) and the aeroplane is airborne or moving over 3 kt | √(mm/h ÷ 8), louder with airspeed |
| runway-joints | on the ground above 2 kt, replaces the synthesised roll and rattle | ground speed ÷ 90 kt; playback rate 0.7–1.15 with ground speed |
| touchdown | the wheels arrive with more than 0.18 m/s of sink | (sink ÷ 2.2 m/s)^0.7; replaces the synthesised bang |
| reverse-thrust | the reverser buckets start to move | bucket position × (0.45 + 0.55 × throttle); faded out when they stow |
| gear-down | `gear/gear-pos-norm` starts to increase | once; a retraction starting stops it |
| flaps | `fcs/flap-pos-deg` is moving | while it moves, in both directions |

Gear and flaps go by the *position* JSBSim reports and not by the lever, so a
gear lever pulled with weight on the wheels makes no sound, and a position
that jumps in one frame — a teleport arriving with the gear down — is not a
gear coming down. There is no gear-up recording, so a retraction is silent.

**Which aeroplane gets which.** `kitFor(type)` decides, and a file that is not
in the kit is never downloaded. The PC-24 has no thrust reverser, so no
reverser sound; the Concorde has no flaps, so no flap motor. All four types
are jets with retractable gear. A type marked `propeller: true` loses the
airliner's cockpit hum, reversers, gear and flaps; `fixedGear: true` loses
the gear.

**Nothing before the tap.** The files (2.36 MB) are fetched on the tap that
switches sound on, never before, and a visitor who never does downloads
nothing. Until a file has arrived — and for good if it does not — its
synthesised counterpart plays, so a failed file sounds like the simulator
before this change, not like silence.

**Loops.** An mp3 carries about 1,100 samples of encoder priming in front and
padding at the end, and whether the decoder removes them depends on the
browser. So each loop is trimmed of near-silence at both ends after decoding
and its last 0.25 s is crossfaded (equal power) into its first; the loop is
then 0.25 s shorter than the file and wraps between two samples that were
neighbours in the recording. Measured on the four beds, with and without the
priming put back: identical result either way, and the step across the wrap
0.9–3.2 times the median sample step, inside the 99th percentile of steps
within the file (3.8–4.4).

**Levels.** The files are levelled on integrated loudness (ebur128) to −21
LUFS before any mix applies: the gear is −28.1 LUFS (−32.6 dB mean, because
most of it is silence between thumps) and gets +7.1 dB, the flaps +5 dB, the
beds within ±3 dB. Then each sits against the engine, measured in the
browser by `scripts/lib/sound-check.mjs` on the master bus:

Each voice on its own analyser, A380 voice, headless Chrome:

| Voice | Against | Measured |
| --- | --- | --- |
| approach-wind at 250 KIAS, sea level | the synthesised airflow it replaces | −0.7 dB |
| runway-joints at 51 kt over the ground | the synthesised roll and rattle it replaces | +0.5 dB |
| cockpit, parked | the engines at idle | −12.1 dB |
| windscreen-rain, 6 mm/h at 140 KIAS | the engines at half throttle | −9.0 dB |
| touchdown at 2.2 m/s sink, loudest ¼ s | the engines | +6.7 dB |
| gear-down, loudest ¼ s | the engines at 180 KIAS | +0.1 dB |
| flaps, loudest ¼ s | the engines at 180 KIAS | −6.2 dB |
| reverse-thrust, buckets out at 0.8 throttle | the engines | +0.2 dB |

The two replacements are held to ±4 dB and the rest to a window of −20 to
+8 dB by the check; the first attempt measured each voice as the difference it
made to the whole mix and scattered by ±4 dB from run to run, which is why the
voices now have analysers of their own (`probe({ voice })`).

The radio's duck still takes everything down by 15.9 dB, recorded sounds
included, because they go through the same master bus, limiter and duck as
the engine; the limiter keeps a firm landing with full reverse, rain and the
wind together under 0 dBFS.

**Memory.** Decoded, the eight files are about 40 MB of 32-bit stereo at
48 kHz. That is the price of stereo beds on a tablet; a mono downmix would
halve it, and the stereo was kept because the beds are genuinely wide
(left–right correlation 0.1–0.5).

## The last feet, read out loud

Below a thousand feet an aeroplane with a radio altimeter reads it to you:
"one thousand", "five hundred", "minimums", "one hundred", and then the five
that matter — fifty, forty, thirty, twenty, ten — which are how a pilot who
is looking at the runway knows when to flare. Until now the simulator landed
in silence and the flare was a guess from the `agl` figure on the glass,
which is the one place you are not looking.

**Which word, when** is `src/fly/callouts.js`, and it is only that: no audio,
no browser, so `npm run test:callouts` flies it down an approach in Node.

- The height is **wheels to ground**, not the centre of gravity's `agl`: on
  the A380 those differ by nineteen feet, which is the whole of "ten".
- A height is said once on the way down and not again until the aeroplane
  has been a fifth above it (at least fifteen feet), so floating along the
  runway at twenty feet is "twenty" once.
- Several heights crossed in one slow frame: the lowest is said. A step of
  more than 150 ft is the start menu moving the aeroplane, not a descent, and
  says nothing.
- **Gear down only.** A real radio altimeter calls regardless, but the
  showcase fields are in the Alps and a low pass over a ridge would be read a
  string of heights for ground nobody is landing on.
- "Minimums" is at 200 ft, the decision height of an ordinary ILS, because
  there is nowhere to set another.
- **The two Airbuses** say "minimum", and "retard" from twenty feet for as
  long as the thrust is not at idle — about once a second, given up after
  eight seconds or on a go-around. The PC-24 and Concorde have the heights
  only; on Concorde it was the flight engineer who read them, and the same
  voice stands in for him.

Measured in Node at 700 ft/min with a flare that halves the sink below 30 ft:
all nine words once each, at most 0.19 ft late at sixty frames a second;
fifty to forty to thirty are 0.85 s apart and the longest of those words is
0.44 s, so each is finished before the next is due. At one frame a second
"forty" is skipped rather than said late.

**The voice** is one file, `public/sounds/callouts.mp3` (125 kB, seventeen words,
each in its own 1.25 s slot, so a word's place is its index and there is no
table of offsets). It is CMU Flite's `rms` voice rendered by ffmpeg
(`npm run build:callouts`; see ATTRIBUTION.md), a little faster, through the
band of a cockpit speaker, and every word brought to the same -3 dB peak —
measured, because a windowed normaliser left "ten" eleven decibels under
"one thousand". It is fetched on the tap that switches sound on, like the
other files, and it does not go through the engines' bus: the radio's duck
would otherwise push "fifty" under a controller who happens to be talking.

Nobody has listened to it. It was made and levelled on a server without a
speaker, the same way the cabin sounds were mixed; whether `rms` saying
"retard" is convincing is for an ear to say. `npm run test:callouts:sky`
checks what can be checked without one: every word's slot holds sound and is
quiet again before the next word's begins, and an approach flown by the
page's own loop is read its heights.

Run in software on 26 December (no GPU to be had): all eleven words peak at
0.34–0.36 on the callout bus and are over 0.46–0.92 s into their 1.25 s
slots; nothing is fetched before sound is on and one request after. The last
130 ft into Courchevel in the page's own loop, at 0.6 frames a second: "forty"
at 38 ft and "twenty" at 15 ft, both sounding, the rest crossed between two
frames. All five at a visitor's frame rate has only been measured in Node.

## V1, rotate, positive rate (2027-01-02)

The take-off is called out too, in the same voice and the same file:
"eighty knots" ("one hundred knots" in the Airbuses), "V one", "rotate" and,
once 35 ft up and climbing, "positive rate" ("positive climb"). Standing on a
runway the three speeds are written above the speed tape as V1 · VR · V2, and
on the roll they are marks on the tape in place of the approach speed.
`src/fly/takeoff.js` decides; `npm run test:takeoff` flies it in Node.

- **VR** is `rotateKias`, whatever the weight: it is where the flight model
  hands the elevator from the gear to the air.
- **V1** is the last speed to stop from on the runway ahead: full power to V1,
  two seconds more of it, then idle and brakes. It counts headwind, air
  density, tanks and grass, is never above VR and never under 0.8 of it. On a
  long runway it is VR. Not counted: slope, rain and snow.
- **V2** is the speed at 35 ft with every engine running, less ten knots.
- The pull and the brakes come from `scripts/measure-stop.mjs`. Stopped from V1
  on a runway where it is a tenth under VR, full tanks: PC-24 643 of 710 m,
  A320 1,464 of 1,560, A380 1,940 of 2,070, Concorde 2,528 of 2,620.
- The speeds are fixed once the power is on. Closing the levers
  ends the calls; a landing roll and a touch-and-go have none.

## How the landing was

Flying into the ground has a card. A landing had nothing: the wheels touched,
the tower handed over a taxi route, and whether that had been 150 ft/min on
the numbers or 900 on the grass beside them was something you had to have
felt, in a simulator where nothing can be felt. A pilot knows a landing by
three things — how hard, how fast, where on the runway — and all three are in
the model on the frame the wheels touch. `src/fly/landing.js` reads them
there and puts the card at the top of the screen for twelve seconds, in
the place and the clothes of the card that names the field after a start:

    Firm landing · 490 ft/min
    Runway 18 · 420 m past the threshold, 3 m left of the centreline
    116 kt, 6 above approach speed · bounced once · 1,600 m of runway left

- **The rate** is the aeroplane's rate of descent on the last frame before a
  wheel touches, plus the rate at which the ground itself was rising under it
  — the median of the last quarter second of that, so one frame in which a
  finer terrain tile arrives is not a slope. On a level runway the second
  part is zero and the card is JSBSim's own `h-dot`; flown level onto
  Courchevel's 18.5 per cent it is 2,140 ft/min with the altimeter standing
  still, which is what the gear met. Under 120 is *soft*, under 300 *good*,
  under 600 *firm*, and from 600 — the 10 ft/s a transport undercarriage is
  certified for — *hard*, and the card says where that number comes from.
- **Where** is the nearest centreline among both ends of every runway of the
  four fields within 12 km (`approachEnds`, the same thresholds the glide
  path and the lamps use, displaced ones included): metres past the landing
  threshold, metres left or right, and what is left to stop on. Past the
  first 900 m, or the first third of a shorter runway, it says *long*. Up to
  60 m beside the pavement or 500 m before it the card says *Beside runway
  18* and how far off. Further than that it names no runway and says nothing
  about one: the index cannot place every strip, and "not on a runway" over
  asphalt you are rolling on would be the card that is wrong.
- **Crosswind** of at least 3 kt adds a line showing which side it came
  from and how far the nose pointed left or right of runway heading. Both
  readings are from first contact, before a bounce or steering on the roll.
  The wind is the one at the aeroplane, including gusts but excluding the
  random bumps. The comparison uses true headings throughout. In
  `npm run test:landing`, two PC-24 arrivals on 09 with 12 kt across
  touched on the centreline at headings 79.25° and 101.18°. The card now
  distinguishes them by showing the wind side and 11° left or right.
- **A bounce** is wheels off the ground for a quarter of a second and back,
  which is why the card waits for a second and a half on the wheels before it
  appears. More than 15 m above where it touched is not a bounce but a
  *touch-and-go*, said at once; what comes down afterwards is a landing of
  its own.
- **Not a landing**: less than three seconds in the air or less than 10 m
  above the ground since the last contact (wheels skipping on the take-off
  roll, an aeroplane dropped by a late terrain tile), a start or a jump, and
  an arrival that ended the flight.

`npm run test:landing` flies it in Node with the browser's own flight model,
all four aeroplanes, onto a runway laid at a known place: the PC-24 asked for
197, 492 and 787 ft/min arrives at 197, 492 and 786 and the card says 200,
490 and 790; the position is within 8 m of 400 m past the threshold.
`npm run test:landing:page` is the same in the page: left to come down from 30 m over Chambéry's runway, the
card has to appear, name the runway and fit a phone held sideways.

### And it stays down

That test had found something about the aeroplanes rather than the card: put
down with the lever closed, they flew off again. With full flap the A320's
wing makes a lift coefficient of 2.0 with the nose level and needs 1.7 to
carry the aeroplane at approach speed, so at touchdown nothing was holding it
on the runway. A real one has every spoiler panel open by itself when the
main wheels touch, and so does this one now (`dumpLift` in `jsbsim.js`,
`CLgroundspoiler` in the three aircraft files): three quarters of the flaps'
lift and 0.12 of the wing's go, 0.05 of drag comes. A three-degree approach
flown to the runway, lever closed at thirty feet, brakes a second and a half
after the first contact:

| | before: back up | off the ground | stopped in | now: back up | off the ground | stopped in |
|---|---|---|---|---|---|---|
| PC-24, 650 ft/min | 0.6 m | 1.5 s | 581 m | 0.1 m | 0.3 s | 405 m |
| A320, 720 ft/min | 2.4 m | 4.9 s | 807 m | 0.1 m | 0.4 s | 532 m |
| A320, 750 ft/min, 10 kt fast | 6.3 m | 7.3 s | 1,015 m | 0.0 m | 0.8 s | 608 m |
| A380, 1,400 ft/min | 20 m | 14.7 s | 1,481 m | 0.9 m | 1.0 s | 761 m |

Nobody pulls them. They open above 72 knots with a main wheel on the ground
and the lever closed, which is also a take-off given up; they shut when the
lever is opened, more than three metres off the ground, and below 30 knots.
The line under the engine figures says *spoilers* while they are out. Land
with the power still on and they stay in, and it will float and skip as it
would in life. Concorde has none, and its bounce of a metre is its own.
The coefficients are chosen, not published: they leave the A320 about a
quarter of its lift. On full brakes, dry, the rolls above are on the short
side of what the real aeroplanes need.

## The dice, rolled before you press them

*"kunnen we misschien op voorhand altijd een lijst van de next 5 random
destinations ofzo klaar hebben, dat dit niet op het moment zelf moet
gebeuren?"*

The screenshot that came with it is a black page at
`fly.html?start=LFBX&from=stand` with one line of grey text in the middle of
it: *Still asking — a second server has been asked as well…*. That is
ground.js saying it has given up on the first Overpass mirror and started a
second, and it is an honest message about an honest wait. Measured from this
machine that morning, the taxiways and stands around Calais took **43.9
seconds** to arrive.

Nothing about that wait is necessary, and the reason is the word *random*.
The die is going to land somewhere; which somewhere is nobody's decision, so
it can be made minutes early and the answer fetched while you are reading the
menu or still in the cruise over somewhere else. The field is not chosen at
the moment you press — it was chosen before, and pressing only hands it to
you.

So `src/fly/dice.js` keeps a queue five deep for each die, written down in
`localStorage` so it survives the reload that the start menu does on the way
back from a flight. The head of that queue is the field your next press will
hand you, and its ground is already on its way before you press.

**What it costs the shared service** is the part that needed care, because
fetching five fields to fly to one would be exactly the rudeness ground.js
spends four paragraphs avoiding. Three rules keep it to roughly the one
query per flight the simulator already made, asked early instead of late:

- **One fetch at a time, ever.** The queue is five names; only the first of
  them is ever asked about.
- **The queue is kept, so a field is not fetched twice.** A field that was
  fetched and not flown to is still at the head of the queue tomorrow.
- **A hard ceiling of three fetches per page**, and an ordinary session uses
  one or two: the head while the menu is open, and one more in the cruise,
  which is what makes a *second* roll instant when the first lands you
  somewhere you do not fancy. The third is there for the session where you
  move the pointer onto the other die, or where Overpass refuses a field
  twice — and in that case the field that would not answer goes to the back
  of its own queue, because what the next press hands you ought to be a field
  that is ready.

**An answer that outlives the page.** The cache in ground.js lived as long
as the tab did, which was long enough while nothing asked Overpass until the
flight had already begun. Fetching before you choose changes that: going back
to the start menu reloads the page, and an in-memory cache would throw away
the very answer that was fetched to make the next roll instant. So the raw
Overpass reply — not the graph, which is Maps and Sets and does not survive
JSON — is written to `localStorage` under one key per airfield, with an index
beside it listing what is on the shelf, when it was fetched and how big it
is. The index is not a nicety: dice.js asks "do we already have this one?"
about ten fields every time it considers fetching one, and without the index
that question means parsing two megabytes of JSON to decide to do nothing.

The budget is two megabytes and the oldest answer goes when it is full.
Heathrow is 578 kB of taxiways and Schiphol 188; Budel is 20 and a grass
strip with one taxiway is four. A month old and an answer is refetched,
because terminals are rebuilt and OpenStreetMap is edited every day.

**The second one is fetched in the cruise**, which is the part that makes
this more than a trick with the menu. A flight that began from a link never
showed the menu at all, and a flight that ends with "back to start" reloads
the page — so the queue that the menu will offer you afterwards is got ready
*during* the flight before it. main.js gives dice.js a heartbeat: nothing for
the first ninety seconds, nothing on the ground, nothing below fifteen
hundred feet, and then one field at a time with twenty seconds between tries.

Both of those numbers are read off the wall clock rather than off
`flightClock`, and that is not an oversight. What the delay is for is the
network and the page — start-up and the climb out are when the terrain and
the imagery want the connection most — so eight times speed should not make
it ask eight times as often.

**Measured**, by `scripts/dice-check.mjs`, which drives the real build in a
headless browser and times the loading line itself — "Looking for a stand…"
being the line in the report:

| | ready | start, total | on "Looking for a stand…" |
| --- | --- | --- | --- |
| EHBD from the shelf | 38.8 s, with the menu open | 22.6 s | **0.0 s** |
| EHBD cold | — | 67.5 s | **44.0 s** |

And the cruise, watched on a flight started from a link so that the menu
never appeared at all: a minute after the aeroplane was in the air the queue
had been rolled and Memmingen was being fetched, half a minute later it was
on the shelf at 31.6 kB, and Donaueschingen — the next field down the same
die — was already on its way. Nobody had pressed anything.

Forty-four seconds off the loading screen, which is all of it: the fetch
still takes the forty seconds it took before, but it is spent while the menu
is open rather than while you are looking at a black page. A second run came
up with Köln/Bonn, where the answer is 190 kB and 256 stands, and read the
whole of it off the shelf in the same 0.0 seconds.

**A second chance.** The first version asked once per field and never again,
and the first time the check ran, Overpass ran past ground.js's fifty-second
deadline and the queue sat there not ready for three minutes. That is the
same lesson the field layer learned at Ciudad Real — the first ask timed out
at fifty seconds and the second came back in four — so a field gets two tries
two minutes apart, and the menu's own two-second heartbeat is what delivers
the second one.

**Which field it is, is not shown.** A line under the dice says whether the
next one is ready — *"The next surprise field is ready — its taxiways and
stands are already here"* — and nothing else. A surprise cannot survive being
listed.

## The fog that was navy

Reported from a paused flight out of Périgueux: after a while the landscape
had turned into a black field with white blobs on it. The guess in the room
was that the blobs were cloud, and they were. The black was not.

**What it was.** Cesium has no fog colour you can set. Inside the globe's
fragment shader the fog is painted in `groundAtmosphereColor` — the Rayleigh
and Mie scattering worked out for where the camera is standing:

```glsl
#ifdef FOG
    vec3 fogColor = groundAtmosphereColor.rgb;
    #if defined(DYNAMIC_ATMOSPHERE_LIGHTING) && (defined(ENABLE_VERTEX_LIGHTING) || defined(ENABLE_DAYNIGHT_SHADING))
        float darken = clamp(dot(normalize(czm_viewerPositionWC), atmosphereLightDirection), u_minimumBrightness, 1.0);
        fogColor *= darken;
    #endif
    finalColor = vec4(czm_fog(v_distance, finalColor.rgb, fogColor.rgb, czm_fogVisualDensityScalar), finalColor.a);
```

Five hundred metres above a field, that colour is a dark, saturated blue. It
is the right answer to the question Cesium is asking — this is what an
atmosphere looks like from inside it — and it is nothing like mist. Flying
into a cloud sets `scene.fog.density` to `sqrt(3)/60`, so everything past
about sixty metres is replaced by that colour, and the white-out the file's
own header promises came out as a navy-out: a black landscape with the cloud
billboards still bright white on top of it.

**Why the obvious knob is not the knob.** `scene.fog.minimumBrightness` is
documented as how dark the fog may get, it was set to 0.7 here, and it has
never once been read. It lives in the branch above, behind
`ENABLE_VERTEX_LIGHTING` or `ENABLE_DAYNIGHT_SHADING`, and this globe is
drawn unlit — `scene.globe.enableLighting = false`, because the imagery is
already a photograph of a lit landscape. A knob that is wired to nothing is
worse than no knob: it reads, in the source, as a thing that was considered.

**The fix** is the two lines the sky atmosphere already had, applied to the
globe as well. Both surfaces take an HSB shift through `czm_applyHSBShift`,
and the globe's feeds the fog colour because `colorCorrect` is computed as
`colorCorrect && (applyFog || showGroundAtmosphere)`:

```js
scene.skyAtmosphere.saturationShift = -0.95 * (inCloud ? 1 : mist);
scene.skyAtmosphere.brightnessShift = 0.45 * (inCloud ? 1 : mist);
scene.globe.atmosphereSaturationShift = -1 * (inCloud ? 1 : mist);
scene.globe.atmosphereBrightnessShift = 0.75 * (inCloud ? 1 : mist);
```

Take the blue out, put the light in. On a clear day `mist` is zero and both
shifts are zero, so nothing that was not in fog has changed.

**Measured**, with the same flight each time — a PC-24 off LFBX, held at 721
ft agl, with a scattered layer at 200 ft hung under it so the aeroplane is
inside the cloud. Before: the ground is a near-black band under a bright
horizon, which is the reported picture reproduced without a single cloud
drawn. After: a grey-white mist with the billboards in it and the nearest
ground showing through. A fourth render at eleven kilometres of visibility is
pixel-for-pixel the clear day it was.

## The explanation, folded away

Both the ATC sheet and the flight plan sheet ended in two paragraphs
explaining how the thing works. They are worth reading once, and after that
they are two paragraphs standing between you and the Refresh button — which
is how it was put: *"veel te veel"*.

So they fold. A `<details>` with a one-line summary, closed when the sheet
opens, in the same spirit as the keys and the data credits on the glass,
which have sat behind one button since the day they were laid straight on the
scene and became invisible over a snowfield. The ATC sheet is 418 px of
content open and 248 folded; the plan sheet, 365 and 244.

One thing had to follow it. A `<summary>` is a button in everything but its
tag name — space and return are how it is opened from the keyboard — and
controls.js only exempted `BUTTON` from the flight controls, so the space bar
would have paused the simulation instead of unfolding the text. That list now
has `SUMMARY` on it.

## Reverse thrust, and where the lever goes to find it

*"een a380 heeft wel thrust reversers"* — which it does, and this simulator
did not. There was no reverse anywhere in it: you landed, and you stopped on
the wheel brakes and the speedbrake.

**There is no key.** The first design had one, and it was wrong. Reverse is
not a thing you switch on beside the gear and the flaps; it is a position on
the throttle lever, behind a gate at the idle stop that you have to lift the
lever over. So that is what it is here: hold `S` — the throttle, back — and
the lever stops at idle the way it always has. Keep holding it, and after
0.45 s the gate opens and the lever carries on into the reverse detent, as
far as you keep pulling. The glass says `REV 72%` in amber where it said
`0%`, and the N1 line says `· REVERSE` beside the power the engines are
actually making, because the engines are making it: what changed is where
the jet is pointing, not how hard it is blowing.

The gate is the whole safety argument, and it needs nothing else, because the
floor it opens onto is recomputed every frame rather than latched:

```js
controls.setReverseFloor(
  (type.reverserEngines?.length ?? 0) > 0 &&
    aircraft.onGround &&
    (aircraft.groundSpeed ?? aircraft.speed ?? 0) > REVERSE_STOW_KT * KT
    ? -1
    : 0,
);
```

Leave the ground and the floor closes and the lever comes back to idle by
itself, which is the stowing; slow below twenty-five knots and the same thing
happens, which is where a real reverser is stowed too, and for the real
reason — below that it has stopped being worth anything and started throwing
whatever is on the runway into its own engine.

**In the flight model there is no reverse command.** JSBSim turns the
thruster instead: `propulsion/engine[n]/reverser-angle-rad`, and the thrust
comes out multiplied by its cosine. Straight back would be 180°, and no
reverser does that — a cowl or a bucket turns the efflux forward and outward
and perhaps half of it ends up usefully opposing the direction of travel.
120° gives cos = −0.5, which is that half, and it is the one number in here
worth arguing about. The buckets travel over a second and a quarter rather
than snapping, which means they pass through 90° where the engine is pushing
sideways and producing nothing, and the deceleration arrives a beat after you
ask for it. That beat is why a notice says *Reverse thrust* on the glass.

**Which engines.** Not all of them, and this is where the first measurement
came back saying reverse thrust makes an A380 land *longer*:

| | no reverse | reverse | |
| --- | --- | --- | --- |
| A380 | 788 m | **806 m** | the first attempt |
| A380 | 788 m | **751 m** | with the outboard pair at idle |

The A380 has reversers on the inboard pair only — engines 2 and 3 — because
the outer two hang far enough outboard that their efflux would be blowing off
the runway and picking up whatever is beside it. The first version sent the
lever to all four, so while the inboard pair pushed back at half power the
outboard pair pushed forward at full, and the sum came out the wrong way
round. An engine with no reverser sits at idle while the lever is behind the
gate. So `reverserEngines` is a list of indices rather than a flag: `[]` for
the PC-24, which has none and stops on its brakes and its lift dump; `[0, 1]`
for the A320; `[1, 2]` for the A380; `[0, 1, 2, 3]` for Concorde, with
buckets rather than cowls — the same doors that shape the nozzle in
supersonic cruise close behind the jet on the ground.

Measured from touchdown with the speedbrake out and the brakes coming on
after two seconds, flat and dry:

| | roll, no reverse | roll, reverse | reverse alone, to 80 kt |
| --- | --- | --- | --- |
| A380, 145 kt | 788 m | 751 m (−5%) | 3,135 m → 2,081 m |
| A320, 135 kt | 762 m | 646 m (−15%) | 2,187 m → 1,082 m |
| Concorde, 160 kt | 873 m | 713 m (−18%) | 10,804 m → 1,568 m |

Five per cent for the A380 looks thin until you notice that it is four
engines' worth of aeroplane stopping on two engines' worth of reverse, on a
dry runway where the brakes were already doing nearly all of it. The last
column is the one that says whether the thing works: with the brakes left
off, reverse alone takes a third off the distance for an A380 and half for an
A320. On a wet runway — which this simulator does not have yet — those two
columns swap places.

In the browser, with the whole path from the keyboard down: the per-engine
thrust on an A380 at full reverse reads `[3265, −30215, −30215, 3265]` lbs.
Idle, reversed, reversed, idle.

## The airport the panel was not naming

*"ik sta nu opgelijnd op nice maar hij geeft atc een andere luchthaven"* —
followed, a minute later, by *"volgens mij was dat wel de goede luchthaven ik
heb dat gewoon niet goed gezien"*. It was the right airport. But the way it
was not seen is worth fixing, because the panel really was showing two
aerodromes at once and only saying so in a line that had scrolled away.

The ATC sheet's title is the field whose runways are listed: `ATC · LFMN
Nice-Côte d'Azur Airport`. The first line inside the ATIS box is the station
the *weather* came from. At Nice those are usually the same place, and on a
long final over the bay they are not — Cannes/Mandelieu is twenty-five
kilometres down the coast and can easily be the nearer of the two to wherever
the aeroplane happened to be when the observation was fetched. The sheet
scrolls, the title goes out of the top of it first, and what is left on the
screen is a panel that appears to be naming Cannes.

Three things, in the order they matter:

**The field's own station wins.** `refresh()` takes a `prefer` — the ident of
the aerodrome the panel is about — and uses that station if it is in the box,
rather than the nearest one to the aeroplane. An aerodrome with its own
observation should be read from its own observation. On the ground at Nice
the ATIS is now LFMN whatever is nearer to the fetch point.

**The title stays put.** It is `position: sticky` at the top of the sheet,
because it is the one line that says what all of this is about.

**And you can choose.** Every station the bbox query returned is kept rather
than only the nearest, and the ATIS box carries a row of them:

```
WEATHER FROM  [ LFMN here ]  [ LFMD 24 km ]
```

Press one and the weather comes from there — immediately, with no round trip,
because the observation is already in hand. A pinned station also moves the
query to itself, so it keeps being found after you have flown out of the
sixty-kilometre box the aeroplane's own position would draw, and a `nearest`
button appears to hand it back. That is the manual choice that was asked for,
and the question *why is it saying Cannes* now has an answer you can press.

## The Concorde's two ceilings

Two messages, a minute apart, flying a Concorde out of Lyon:

> hij zegt overspeed bij concorde

> ik krijg hem ook niet boven de 32000 voet ik dacht dat concorde op 50k voet vloog

The first is a bug and the second is not, and they are worth taking in that
order because the first one is the kind that hides in a file nobody would
think to look in.

### The warning that was a PC-24's

On the glass at 294 knots, 27,420 ft, M0.74, the warning line read OVERSPEED.
Concorde's VMO is 530 knots. The number it was actually being compared with
was in `src/fly/panel.js`:

```js
if (kias > 292) warnings.push('OVERSPEED');
...
if ((a.mach ?? 0) > 0.76) warnings.push('MACH');
```

290 and 0.74 are the PC-24's limits, plus a couple of knots and a couple of
hundredths of slack so the warning does not flicker at the speed the thrust
limiter settles on. They were written as literals when there was one
aeroplane, and when `fleet.js` took over every other number in the simulator
these two were missed — because a hard-coded limit does not fail, it just
quietly describes the wrong aeroplane. The flight model was never confused:
`protect()` in `jsbsim.js` has read `type.vmo` and `type.mmo` all along, which
is why the N1 line correctly said nothing about a thrust limit while the
warning line was shouting. Both now come off the type, through the same
`limits` object the gear and flap speeds already used.

### The height, which is not a bug

The second message came with a screenshot: 31,870 ft, 190 KIAS, M0.54, N1
100%, nose ten degrees up, and no more climb in it. That is right, and it is
the aeroplane rather than the simulator.

A slender delta makes its lift from the vortices off the leading edge, and it
pays for them in drag. At 190 knots and FL320 a Concorde is a long way up the
back of the drag curve, where every extra degree of nose-up buys more drag
than lift, and four Olympus at full power are already spent holding what it
has. The real aeroplane climbs the other way round: speed first, height
follows. 400 knots subsonic, then 530, through M1 in a shallow climb, and
FL500 arrives about half an hour after take-off with the aeroplane doing M2.
`scripts/test-fdm.mjs concorde` has always flown exactly that and always
reached it:

```
passing 20,000 ft: 525 KIAS / M1.094, 6776 fpm
passing 30,000 ft: 523 KIAS / M1.301, 2991 fpm
passing 40,000 ft: 525 KIAS / M1.593, 1903 fpm
passing 50,000 ft: 526 KIAS / M1.970, 214 fpm   (24.8 min)
```

So the aerodynamics were never the problem. What was missing is that nothing
in the cockpit says so, and — this part *was* a bug — the autopilot could not
be told to do it either.

### The autopilot that stopped at 45,000 ft

```html
<input data-el="apAlt" type="number" min="0" max="45000" step="500">
<input data-el="apSpd" type="number" min="60" max="400" step="5">
```

45,000 ft is the PC-24's service ceiling and 400 knots is a round number near
its VMO. On a Concorde they are an autopilot that cannot be given either the
height or the speed the aeroplane cruises at: FL500 will not go in the box,
and neither will 510 knots. Both are now the type's own — `apCeiling` in
`fleet.js` beside the autopilot's other numbers, and `apVmo`, which was
already there:

| | ceiling | autopilot speed |
| --- | --- | --- |
| PC-24 | 45,000 ft | 282 kt |
| A320 | 39,000 ft | 340 kt |
| A380 | 43,000 ft | 330 kt |
| Concorde | 60,000 ft | 510 kt |

Sixty thousand rather than fifty for the Concorde, because the cruise is a
climb: the aeroplane drifts up from about FL500 to FL590 as it burns off fuel,
and an altitude box that stops at the bottom of that is still the wrong box.

Flown in the browser, out of Lyon, hand-flown to 2,500 ft and then given to
the autopilot with 50,000 ft and 510 knots in the boxes:

| | |
| --- | --- |
| airborne | 38 s, 220 KIAS |
| autopilot takes it | 102 s, 417 KIAS, 2,500 ft |
| through M1 | 8 min, 18,247 ft |
| past the old 45,000 ft limit | 19 min |
| level | 24 min, 49,997 ft, M1.60 |
| after 40 min | 50,003 ft, 490 KIAS, M1.84 and still accelerating |

The warning line stayed empty the whole way up — no OVERSPEED at 510 knots, no
MACH at M1.8, which is the first fix doing its job at the speeds the second
one makes reachable. The last of the acceleration is the aeroplane getting
lighter: M2 arrives when it has burned enough fuel, which is also how the real
one did it.

The handover altitude in that test is not arbitrary. Giving the autopilot a
Concorde at 220 knots and sixty feet puts the nose down, because the speed
floor in `holdAutopilot` is 262 knots clean and it is doing exactly what it is
for — but the ground is right there. That is a separate trap and it is in
`TODO.md` rather than quietly fixed here.

### One line on the way up

The remaining gap is that the aeroplane knows how it has to be climbed and the
pilot does not. `climbNote` on the type, said once through 10,000 ft:

> Climb on speed: 400 kt, then 530 — M2 and FL500 come with it

Only the Concorde has one. The others climb the way everybody expects, so a
line telling them to would be noise, and a simulator that explains the obvious
teaches you to read past it — the same reason the thrust limit is a reading on
the lever rather than a warning.

## Three etages, and water on the glass

> Zijn er opensource libraries om het weer visueel mooi weer te geven eg
> verschillende typen wolken etc

> Regen op het glas is inderdaad super belangrijk voor randomlander

The honest answer to the first question is that the library this simulator is
built on has one cloud. `Object.keys(Cesium.CloudType)` is `['CUMULUS']`, and
`CumulusCloud` is a billboard; there is no stratus, no cirrus and no
cumulonimbus to ask for. Everything below is therefore drawn here.

What is worth reading before writing any of it:

- **`@takram/three-geospatial`** (MIT): geospatial volumetric clouds with Beer
  shadow maps, temporal upscaling and light shafts, on top of a Three.js
  implementation of Bruneton's precomputed atmospheric scattering. Its
  `CloudLayer` API is the idea this section steals: three layers at 750 m,
  1,000 m and 7,500 m, each reading one channel of a weather texture, with the
  cloud's *type* falling out of its height, its density and how much shape
  detail it is given rather than out of an enum of names.
- **CesiumJS 1.130** (June 2025) added 3D textures and a `VolumeCloud`
  Sandcastle: a 128³ Perlin texture ray-marched through a box with custom
  GLSL, ported from Three.js. `Texture3D` and `VoxelPrimitive` are both
  exported by the version in `package.json`. That is the route to a cloud you
  fly *through* rather than past, and it is the next piece of work.
- **FlightGear** moved to voxel clouds after 2024.X — a 3D texture stored as a
  PNG that is chopped into Z layers, drawn out to 45 km — and Thorsten Renk's
  Advanced Weather picks the cloud types in each layer to match the weather
  situation rather than scattering one type everywhere. Both are GPL, so they
  are ideas here and not files: this repository is MIT.

### The band is the type

Open-Meteo was already being asked for `cloud_cover`, one percentage, and
`fromModel` deliberately returned `cloudsFt: []` with a comment saying that a
percentage is not a cloud layer and inventing a base from one would be making
things up. That was right, and it also meant every model report drew the same
grey deck at 4,000 ft.

The same service answers `cloud_cover_low`, `cloud_cover_mid` and
`cloud_cover_high`, and in GFS, DWD, KNMI and ECMWF those are the model's own
fields rather than a split of the total. The bands are fixed by height — low
below 3 km, middle 3 to 8, high above 8 — which is the WMO's division into
etages. So the band *is* the type: cover in the high band is cirrus and cover
in the low band is stratus or cumulus.

Asked over Lyon on the morning of 3 December 2026, with the field at 241 m:

```
cloud_cover 100, low 18, mid 100, high 94
temperature_2m 2.1, dew_point_2m 1.2, visibility 18800, precipitation 0
```

Which is three layers where there was one: FEW at 400 ft, OVC at 13,200 and
OVC at 28,200.

The 400 ft is the only number here that is calculated rather than reported,
and it is calculated rather than invented. Espy's rule puts the lifting
condensation level 400 ft above the ground for every degree of spread between
temperature and dew point; nine tenths of a degree of spread is a base on the
floor, which is what a near-saturated winter morning in the Rhône valley has.
The other two bases are the middle of their own etage, which is a statement
about the band rather than about the cloud, and they are measured from the sea
and handed over as feet above the field — so cirrus over Innsbruck is not put
29,000 ft above an aerodrome that is already at 1,900.

### Which etage a layer is in

A model layer carries its band, because the band is what was asked for. A
METAR does not: it gives a height, and the etage follows from it.

That split is not tidiness. Working the band back out of the height goes wrong
in both directions. At La Paz, 13,300 ft up, the middle band *starts below the
aerodrome*, so its base has to be clamped to 4,000 ft and a clamped height no
longer says which band it came from — the height alone would call altostratus
low cloud. And in the other direction, cloud 2,000 ft over a 6,000 ft plateau
is low cloud, with the lumps and the white-out of low cloud, whatever the
altimeter says; measuring the etage from the sea would draw altocumulus. So:
the source says, or the height above the field says. Both cases are in
`scripts/sky-check.mjs`.

### What each one draws

| | low, to 6,500 ft | middle, to 20,000 | high |
| --- | --- | --- | --- |
| billboards | full count, tall | half, wide and flat | none |
| sheet | from BKN | from BKN, thinner | always, even at FEW |
| texture | plain white | mackerel dapple | stretched fibres |
| across | 90 km | 220 km | 600 km |
| inside it | white-out, 60 m | white-out, 60 m | milky, 14 km |
| gloom underneath | full | 60% | 18% |

Two of those rows are the whole point.

**Cirrus gets a sheet at any cover and never gets a billboard.** A veil at two
oktas is still a veil; three cumulus billboards at 29,000 ft are three lumps
of cotton wool in a place where the sky has brush strokes.

**Ice does not white you out.** Water closes in to sixty metres and every
instrument you have becomes the only thing you have. A cirrus deck is thin
enough to put a halo round the sun — an aeroplane crossing one goes milky, not
blind, and fourteen kilometres is what that looks like from the cockpit.
Treating the two the same meant a Concorde in the cruise could be blinded by a
layer it was nowhere near the density of.

The two sheet textures are drawn at load rather than shipped as pictures: four
octaves of value noise on a wrapped lattice, stretched eight to one for cirrus
and barely at all for altocumulus, thresholded high and low respectively. A
photograph of cirrus is somebody's copyright, and more to the point a sheet
600 km across has to tile.

### Rain on the glass

Everything else in this simulator is out there. This is the one thing that is
on the aeroplane, and it is a post-processing stage for three reasons, in
order of how much they matter:

1. **A drop refracts.** It has to sample the finished picture somewhere other
   than the pixel it is drawing, and `colorTexture` is that picture.
   Translucent geometry in front of the camera could never bend the approach
   lights; it could only ever be white.
2. **It needs no depth**, which is the thing this scene cannot give a shader
   (see "The fog that was navy" above: a near plane at 0.1 m and a far plane
   ten million kilometres out leave nothing in a float to read a distance back
   from). The drops are on the windscreen, at no distance at all.
3. It is one full-screen pass while it is raining and nothing at all when it
   is dry, because the stage is switched off rather than run with the
   intensity at zero.

A hash on a grid gives every cell one drop with its own size, place and pace;
the drop is dragged up its own column by the airflow at `0.3 + 0.009` per
knot, leaves a thinning trail behind it, and sheds beads that stay where they
are. Both numbers that make it look like water were found by looking at it:

**The drops were one to three pixels wide**, and the windscreen looked dry.
The radius was written as 0.055 — in cell widths, which is what the distance
field is measured in, and a cell is about eighty pixels. 0.22 of a cell is a
seventeen-pixel drop, which is what rain on glass actually looks like.

**Every drop was nine times longer than it was wide**, because the cell is
three times taller than it is wide and the code divided the vertical distance
by three instead of multiplying by it. Lit and moving, that does not read as a
windscreen at all. It reads as rain falling past the window.

Two more things earn their line. A drop is a lens with a very short focal
length: it gathers a whole hemisphere, and out of doors most of a hemisphere
is sky — so a drop over a dark wood is bright and one against the sky is
barely there. Sampling the finished picture a fifth of a screen higher up is a
cheap stand-in for that hemisphere, and it is the line that makes these read
as water rather than as smudges. And a trail is *not* a lens: it is a film a
few molecules thick lying in the airflow. Refracting it like a drop pulled the
treeline down into long dark spikes — not a windscreen in rain, a windscreen
melting. It gets a little sideways bend and nothing vertical at all.

Inside cloud the glass wets over without a drop ever hitting it, so `inCloud`
goes into the stage as well as the rate. `?rain=6` puts six millimetres an
hour on the windscreen whatever the weather says, which is the only way to
look at it on a dry day, and `__fly.setRain()` is the same knob from the
console.

Not modelled: wipers, ice, and the way a drop crawls sideways in a crosswind.

### Which side of the cloud you are on

A cloud is white because the sun is on it, and the sun is on the top. Six
hundred metres of stratus later there is less of it, which is why a stratus
base is a flat grey and the same deck from FL300 is a snowfield. This file
drew both at 0.94 white — not too bright and not too dark, but the same
number for two different things.

Reported by Joris after a December morning out of Brussels and Paris: the
weather is still very artificial. Measured at Paris with the camera pinned,
same hour and the same 40 km visibility, a clear sky against a solid deck at
1,300 ft (`?cloud=OVC1300`; since then `?cloud=OVC013` reads as a METAR
and means the same deck — three digits are hundreds, four or more are feet):

| | ground | looking up |
| --- | --- | --- |
| clear | 127.1 | 182.0 |
| solid deck at 1,300 ft | 100.0 | 201.0 |

The ground is fine. It loses 21 % under the deck, which is `1 - under * 0.28`
doing exactly what it says.

What is *not* fine is that the two sides of a deck were the same colour. The
first attempt at a fix read more into the table than it holds — an overcast
base and a clear sky at 35° really are comparable in brightness, so "the
ceiling is brighter than the blue it replaced" is not by itself an error —
and took half the light off the ceiling, which put it at 92 of 255 against a
ground of 100. That is wrong in a way the table cannot show: by day a cloud
base is always brighter than the field under it, because the field is lit
*through* that base and gives back a fraction of what it gets, so a mast or
a ridge then reads pale against the cloud instead of black.

So: a quarter, and only the sheets.

- **Only the sheets.** A billboard is a whole cloud seen from the side, with
  its sunlit flank and its top in the same sprite, and in broken cumulus
  those flanks are the brightest thing in the frame. Dimming them for being
  under a deck made the field brighter than the clouds over it. A sheet is a
  deck's underside; a billboard is not.
- **Each sheet by its own sky.** `shadingOf(above, own, alt, base, top)`:
  what stands between *this* sheet and the sun, plus its own thickness once
  you are under it. One number for the whole sky dimmed a cirrus veil by the
  cumulus beneath it, which is backwards.
- **A ramp, not a step.** `below` goes from 1 at the base to 0 at the top, so
  crossing a layer is gradual. The low and middle etages have a white-out to
  hide a step behind; cirrus does not, and at FL290 the sheet is still eight
  hundred metres above you when the altitude passes the base.

Measured through the page rather than photographed, because two photographs
of this scene differ by 30 % between runs of the same build:

| | low deck | cirrus sheet |
| --- | --- | --- |
| under a solid deck at 1,300 ft | 0.752, 0.760, 0.776 | — |
| the same, with cirrus over it | 0.718, 0.726, 0.741 | 0.964 |
| at 8,000 ft over the same deck | 0.940, 0.950, 0.970 | — |

The quarter is a first setting and not a measurement. What is measured is
the direction, the shape of the rule, and one bound: `scripts/sky-check.mjs`
checks in Node, before it starts Chrome, that a daylit deck stays brighter
than the ground it shades — 161 against 99 of 255, using the two figures
from the table above as what a frame of each actually comes out at. In
multipliers it would say nothing, because the ground's multiplies an
orthophoto averaging 127 and the ceiling's a near-white sheet; done that way
the window for the quarter was a sixth of its real size while claiming to be
about silhouettes. Found by review.

Turn the quarter past about 0.64 and the build fails rather than the picture
quietly going wrong. The other checks bite too — raising it to 0.7 fails
three of them, making `aboveOf` count the layers underneath fails two, and
flattening the ramp back to a step fails one.

### Checked

`node scripts/sky-check.mjs` loads the built page in headless Chrome and hands
`sky.update` crafted observations — the one place a test may invent weather —
because all of this is geometry, a canvas texture and a shader, and none of it
can be checked in Node.

```
goed  drie dekken, drie etages — banden low, mid, high, 2 dekken, 109 billboards
goed  onder alles: plafond op 12.000 ft
goed  in waterwolk: zicht 60 m — inCloud true
goed  in cirrus: melkig, niet blind — veil true, zicht 14000 m
goed  FEW cirrus krijgt toch een plaat — 1 plaat, 0 billboards
goed  FEW cumulus krijgt billboards en geen plaat — 0 platen, 30 billboards
goed  etage gemeten vanaf het veld, niet vanaf zeeniveau
goed  een modelrapport draagt zijn eigen band — La Paz: mid, high
goed  regen zet de stage aan en loopt op — intensiteit 0.27 na 4 s
goed  het droogt weer op — 0.27 -> 0.15
```

## A cloud with an inside

A billboard has no inside. It turns to face you, so you cannot fly into one:
you fly through the plane it lives on and nothing happens. Everything in the
section above is cloud seen from outside, which from underneath or from a
distance is most of what cloud looks like — and misses the one moment that
matters, the second and a half either side of entering a layer when the lumps
stop being lumps and the world closes in.

CesiumJS 1.130 added `Texture3D` and a `VolumeCloud` Sandcastle
(`Apps/Sandcastle/gallery/development/VolumeCloud.html`), itself transplanted
from Three.js's `webgl_volume_cloud`: a 3D texture ray-marched through a box
by a hand-built `DrawCommand`, because Cesium's own `Primitive` builds its
shaders around an `Appearance` and an appearance cannot hand the fragment
shader a view ray. `src/fly/volcloud.js` follows that pattern, under the
Apache-2.0 and MIT notices in its header. What is ours is the noise, the shape
of a layer, where the box goes and when it is drawn at all.

**Where the box goes** is the part that makes it affordable. It is six
kilometres across, as thick as the layer, centred on the aeroplane, and put
back around it every eight hundred metres. It is drawn only for a low or
middle layer that the aeroplane is within 2,500 m of — cirrus is ice and a
sheet, with nothing to fly through — and not at all when there is none. Past
it the billboards carry on, and `layPuffs` leaves out the ones that would fall
inside the box so that nothing is drawn twice: with three decks over Chambéry
that is 109 billboards becoming 107, which is a small number and the right one.

A 64³ texture of three-octave value noise, wrapped sideways so the layer runs
on past the box and clamped vertically so it has a top and a bottom, with a
profile baked in that is zero at the bottom, full a third of the way up and
gone again at the top. That profile is what makes it a cloud rather than a fog
bank: the base of a cumulus is the height at which the air got cold enough,
and that height is the same everywhere, which is why a cloud base is flat.

Two numbers were found by looking at the thing. **The grain**: jittering the
ray's start by a whole step is the standard cure for the onion rings a fixed
step count draws, and at fifty-odd steps it is also salt and pepper over the
entire cloud, because neighbouring pixels then sample quite different places.
Two thirds of a step trades the rings back for a grain fine enough to pass.
**The light**: the shaded flank of a cloud ran from 0.55 to 1.0 of the tint,
which renders a field of wet ash — what lights the flank of a cloud is the
rest of the cloud, so it starts at 0.78 and the sunlit top goes over 1. The
mean brightness of the deck went from 118 to 138 of 255.

The cover word sets how much of the box is cloud, by the same densities the
billboards use, turned inside out: OVC keeps everything above 0.34 of the
noise and FEW only what is above 0.62.

Known limits, in the order they will be noticed: the box is depth-tested
against the back face it is drawn on, so a cloud in front of a mountain that
is nearer than the far wall of the box is hidden by the mountain; forty to
sixty samples a pixel over whatever the box covers is real work, and `?vol=0`
turns it off; and the noise has no wind in it, so the cloud does not move.

`?cloud=SCT2500,OVC28000` puts layers in the sky whatever the observation
says, which is the only way to look at any of this on a clear day.

## The climb you can afford

> nu klimt ie wel echt ehel traag is dat normaal

Partly the aeroplane and partly me, and the part that was me was the fifth
hard-coded number of its kind in a week. In `holdAutopilot`:

```js
const wantedVs = holdAlt ? clamp(((target.alt ?? a.alt) - a.alt) * 0.03, -10, 12) : (a.vs ?? 0);
```

Twelve metres a second is 2,362 fpm, for every aircraft in the fleet, which is
exactly the flat rate the measured climb showed from 2,500 ft to level-off.
After the PC-24's VMO, its MMO, its ceiling and its autopilot speed, this was
the same bug one more time: a number that is right for one aeroplane, written
where the fleet goes.

So `apClimb` and `apSink` joined `apCeiling` in `fleet.js` — 18 m/s for the
PC-24, 12 for the A320, 10 for the A380, 25 for the Concorde, which has it:
the flight model measures 3,559 fpm at 1,000 ft and 7,814 at 10,000.

### Which broke the Concorde

Measured out of Lyon with the new cap and nothing else:

| | 4 min | 8 min | 10 min | 12 min | 20 min | 40 min |
| --- | --- | --- | --- | --- | --- | --- |
| 12 m/s for everything | 8,800 ft, 508 kt | 18,247 ft, 510 kt | 22,977 ft | 27,689 ft | 46,542 ft | 50,003 ft, M1.84 |
| the cap alone | 14,678 ft, 510 kt | 34,314 ft, 449 kt | 44,077 ft, 321 kt | 44,211 ft, 254 kt | 37,799 ft | 38,542 ft, M0.85 |

It climbs twice as fast and then it dies. By ten minutes it is 190 knots below
its cruise speed; by twelve it has spent everything and falls back to FL380,
where it sits at M0.82 for the next half hour. **The aeroplane that used to
reach FL500 and M1.84 could no longer get there**, because it was allowed to
climb faster than it could pay for. Height and speed come out of the same
account.

### What tells a good climb from a bad one

Not the speed. Two minutes after take-off the Concorde is sixty knots below
its cruise speed and climbing at full rate is exactly right; at FL380 it is
fifty knots below and climbing at all is wrong. Same deficit, opposite answer.

What tells them apart is **which way the speed is going** — and nothing in the
model carried that. `accelerations/*` is body axes with gravity in them, which
answers a different question: an aeroplane pitched up is decelerating in the
only sense that matters here while `udot` says otherwise. So `sample()` now
measures it, on the simulation's own clock because the step is not always a
sixtieth of a second, smoothed over about two seconds:

```js
a.kiasTrend = (a.kiasTrend ?? 0) * (1 - weight) + ((a.kias - this._trendKias) / since) * weight;
```

and the autopilot climbs with what the speed is not using:

```js
const afford =
  !holdSpeed || wantedKias - a.kias < 5 ? 1 : clamp(0.3 + (a.kiasTrend ?? 0) * 2.5, 0, 1);
```

At or near the speed being held: climb. Below it: climb with as much as the
speed is gaining, and with nothing at all while it is falling. The aeroplane
levels off, accelerates and goes up again, which is the technique written down
rather than a number that happens to produce it — and is why the Concorde's
own climb note says to climb on speed and let the height follow.

Both autopilots do it: the route one and the hold-what-you-have one.

### What it comes to

Flown out of Lyon again, hand-flown to 2,500 ft and handed over at 417 knots,
with 50,000 and 510 in the boxes:

| | 4 min | 8 min | 12 min | 20 min | 24 min | 40 min |
| --- | --- | --- | --- | --- | --- | --- |
| cap and afford | 14,678 ft, 510 kt | 26,724 ft, 425 kt | 37,516 ft, 449 kt | 48,105 ft, 443 kt | 49,978 ft | 50,003 ft, 494 kt, M1.85 |

Against the flat 2,360 fpm it is nearly twice as high at four minutes and
reaches the same cruise at the same time — FL500 at twenty-four minutes, M1.85
at forty against M1.84 — which is the honest result rather than the hoped-for
one. The aeroplane's total energy is what it is; what has changed is that the
climb is now fast where the aeroplane has thrust to spare and level where it
has not, instead of 2,360 fpm everywhere. The PC-24 shows the same thing
without the transonic complication: `scripts/fly-check.mjs` now records 3,682
fpm one minute after take-off out of Chambéry, where it used to record 2,360,
and still lands at Courchevel.

One wobble is left and is written down rather than fixed: at four minutes the
Concorde reaches its speed limit exactly, the autothrottle closes to 15% N1,
and it loses fifty knots before opening again. That is the autothrottle
hunting, not the climb rule, and it is the reason for the dip at eight minutes
in the table above.

## The airbrake that was not there

> had een concorde geen flaps btw

No flaps, and the model already knew: the Flaps channel in `concorde.xml` is a
deliberate dead stop with a comment saying a slender delta makes its landing
lift out of vortices and incidence instead. The speedbrake next to it was not
— it was live, worth 0.018 of drag and −0.04 of lift, and it was left over
from the generic airframe these models started as.

Concorde had no spoilers, no airbrakes and no lift dump. There is nowhere to
put one: the whole trailing edge is elevon and the wing is the fuel system.
And it does not need one, because the vortex drag that holds a delta up at low
speed is the airbrake — put the nose down and it comes down. What slows it on
the runway is the wheel brakes, the four reverser buckets and the aeroplane
itself.

So the channel is a dead stop now, like the flaps, and the two aerodynamic
terms that read it are gone. `scripts/test-fdm.mjs` commands the speedbrake
for its landing-roll measurement, which means the Concorde's roll was being
shortened by something that never existed: **774 m from 162 KIAS instead of
750**, flat and dry, on brakes alone.

Pressing V now says so rather than doing nothing, because a key that silently
does nothing teaches you that the simulator is broken rather than that the
aeroplane is different.

## The murk has a top

> boven een mistlaag zie je in het echt blauwe lucht, maar de app toont nu een
> volledig witte lucht

Reported from randomlander, which sits on an approach rather than flying out
of one, and correct. The visibility was one ramp — the reported figure
multiplied by up to six as you climbed — which never got out of it: four
hundred metres of fog was still 2,400 m at any height, and 2,400 m of
visibility paints a white sky all the way up.

Surface visibility is a surface measurement, and the thing it measures is
shallow. Radiation fog is a couple of hundred metres deep, which is why it
burns off from the edges and why climbing out of it takes seconds. Mist under
an inversion is a few hundred more. Haze is a kilometre or two and its top is
the inversion itself. Above any of them there is nothing in the way.

So the murk is given a depth, read off the visibility because that is the only
thing the observation says about it — a station reports what it can see from
the ground and never how deep the layer is:

| reported | depth | at 1,500 ft |
| --- | --- | --- |
| under 1 km, fog | 150 m | 40 km, blue |
| 1 to 5 km, mist | 600 m | thinning |
| over 5 km, haze | 1,500 m | 10.6 km, still in it |

Three steps rather than a curve, because they are three different phenomena.
Inside the layer the visibility still thins a little with height; above it the
transition is quick, because a fog top is sharp — measured in the check at
407 m at fifty feet and 40 km at fifteen hundred.

### A closed deck is the lid

> langs boven heeft een wolkendek nul textuur, geeft helemaal geen zicht hoe
> diep, hoe hoog, hoe ver

A flight out of LFAY on 26 December: 5 km in drizzle under `OVC003`. Five
kilometres is the third row of that table, so the haze went on to 1,500 m —
eight hundred metres over the top of its own overcast. The deck was drawn, and
then painted over; there was no moment of breaking out either. Mist, drizzle
and deck are one damp layer, so the murk now ends at the base of the lowest
broken or overcast layer (`murkM` in `sky.state`).

Two more things were wrong with the deck itself, both in `air.js`:

- **It was a plane.** A sheet's cloud ended at one height everywhere. `topAt()`
  now gives it hills: cells about two kilometres across with creases between
  them, on a longer swell, about 200 m from crease to crest. Script and shader
  carry the same sum, so `inCloud` agrees with the picture.
- **It was lit from everywhere.** From above, a slope is now shaded by its tilt
  to the sun and a crease by what stands over it. The march finds the surface
  by halving instead of hoping a sample lands on it. The underside is as it was.

What is under a deck is also in its shadow from wherever you look at it. That
used to follow the cloud over the aeroplane, so the murk below turned orange as
soon as you were in the base. And the stars are off by day.

### What the air may cost

`effort(level)` in `air.js` turns a level from 0 to 1 into pixels and steps.
Over 36 ms a frame the level drops, by a lot when it is a slideshow, so a slow
laptop is at its lightest in about six seconds rather than most of a minute.
Where it ends up is kept in `localStorage` (`opengeo.air`) and the next flight
starts one step above it. `air.quality(0..1)` sets a ceiling for a page that
knows better; `air.state.level` says where it is.

## The throttle that came off when the power was needed

The wobble left written down at the end of "The climb you can afford" was
worse than it looked, and it was mine:

```
 4 min: 14,678 ft, 510 KIAS, N1 95%
 6 min: 23,570 ft, 458 KIAS, N1 15%
```

Fifteen per cent N1 on a Concorde in the climb. The cause is two control loops
being handed the same number. `afford` cuts the demanded climb to nothing when
the speed is falling, so that the elevator stops buying height with knots —
and the same cut number went to the autothrottle, which read it as "the
aeroplane is climbing twenty metres a second more than anybody asked for" and
closed the levers. **The throttle came off because the aeroplane needed the
power.** The evidence was in the two logs: without `afford` the N1 line sits
at 100% all the way up, with it the lever chops.

So there are two climbs now. `askedVs` is what the aeroplane is being asked
for — altitude error, capped by what the type has in it — and `wantedVs` is
what the stick is allowed to fly once affordability has had its say. The
elevator gets the second; the thrust lever gets the first. Which is the
textbook arrangement arrived at from the wrong end: **in a climb the thrust is
set and the elevator flies the speed**, and the autothrottle only holds speed
once the climbing is over, when the two numbers are the same anyway.

Flown out of Lyon, the same way as the other three:

| | 4 min | 10 min | 16 min | 24 min | 40 min |
| --- | --- | --- | --- | --- | --- |
| 12 m/s for everything | 8,800 ft | 22,977 ft | 37,136 ft | 49,997 ft | 490 kt, M1.835 |
| per type | 14,678 ft | 32,805 ft | — | 49,978 ft | 494 kt, M1.852 |
| and the throttle fixed | 14,678 ft | 35,009 ft | 45,150 ft | 49,998 ft | **511 kt, M1.916** |

The middle of that climb is now what a Concorde climb looks like in the book:
500 to 505 knots held constant from six minutes to sixteen, the Mach number
rising with the altitude rather than the speed falling away, and the levers
coming back to 96% at the top because the aeroplane has arrived at the speed
it was asked for instead of chasing it. `scripts/fly-check.mjs` flies the
PC-24 from Chambéry to a stop at Courchevel unchanged.

## Night, and the two suns problem

The world had no night in it. `scene.globe.enableLighting` was off, so the
globe was drawn unlit and it was permanently about ten in the morning — which
nobody minded, because every flight so far had been a day flight. randomlander
changed that: it puts you on final at whatever time the aeroplane it found is
actually landing, and a third of those are in the dark.

The obvious fix is the one randomlander took: turn Cesium's lighting on and
let the terminator do the work. It is wrong here, and the reason is worth
writing down. **The imagery is already lit.** It is orthophotography, flown on
a particular morning, with that morning's sun baked into every pixel: the
shadow of every tree, the bright south face of every roof. Switching on
`enableLighting` multiplies that photograph by a second sun, one that is
somewhere else in the sky. In the middle of the day the error is small. At
four in the afternoon the valleys go black while the photograph still shows
them lit from the other side, and the result looks less like evening than
like a rendering fault.

So night is done the way the gloom under an overcast was already done: by
turning down the only lamp in this scene, which is the imagery itself.
`setGloom` already multiplied every imagery layer's brightness; now it is
multiplied by `1 - 0.94 * night` as well, and the sky and ground atmosphere
shifts take the light and the blue out of the air at the same time.

What that gives up is the terminator. The line of dusk does not sweep across a
two-hundred-kilometre view; the whole view dims together. From a cockpit at
3,000 ft that is not a thing you can see. What it keeps is a daylight that
still looks like the photograph it is.

### Where the sun is

`src/fly/sun.js` is the low-precision solar position from the Astronomical
Almanac: a date and a place in, an elevation and an azimuth out, accurate to
about a hundredth of a degree. Dusk takes twenty minutes to move six degrees,
so that is four hundred times more precision than this needs, and it costs
twenty lines.

Two details that are not decoration:

**The horizon drops as you climb.** The dip is 1.758 arcminutes per square
root of a metre — the geometric figure is 1.93 and refraction bends the rest
back over the edge — which at 35,000 ft is 3.03°. At our latitudes near sunset
that is a quarter of an hour of extra daylight, and it is why a westbound
evening flight seems to hang in the sunset. Measured over Amsterdam on 21 June
at 20:10 UTC: the field is at −1.24° and already in twilight, the cockpit at
+1.79° and still in the sun.

**One number for night.** `nightFactor` is 0 above +2° and 1 below −6°, the
end of civil twilight, with a ramp between. Everything that comes on after
dark reads that one number, so that the street lighting, the taxiway, the lit
windows and the landing lights all come on together — which is what makes
dusk look like dusk rather than like a switch.

`scripts/test-sun.mjs` checks it against things that are true by definition
rather than against a table: the noon sun stands exactly overhead on the
Tropic of Cancer at the June solstice; the day is twelve hours long at every
latitude at the equinox, counted a minute at a time; the sun does not set at
78°N in June and gets no higher than −11.44° there in December, which is
`90 − 78 − 23.44` and nothing else. As a by-product it prints the sunset at
Amsterdam on 21 June: 22:07 local, which is the minute the newspaper prints.

### The stars wait for dusk

Cesium puts a star map behind every scene: six JPEGs, 1024 pixels square,
0.87 MB together, fetched the first time the sky box is drawn. The default
flight is a late September morning, so every visitor downloaded a night sky
while the first terrain and photograph tiles were being asked for, and the
graphics card kept 25 MB of it (6 × 1024² × 4 bytes, no mipmaps) for a flight
that never saw a star. JPEG does not compress again on the wire: 0.87 MB is
what crossed it, about a sixth of everything a first visit fetches from
this site before the tiles (Cesium 1.78 MB, the airfield index 1.51 MB, the
flight model 0.49 MB, all gzipped).

`scene.js` now holds the star map back when it makes the viewer and `sky.js`
lets it out when `starsOut` in `sun.js` says the sun is below +4°. Four
degrees is two above where the first lamp comes on and ten above the end of
civil twilight. At the equator at an equinox, where the sun goes down
fastest, that is 8 minutes before the lamps and 40 before the stars
(`scripts/test-sun.mjs` counts them); everywhere else it is longer. A flight
that starts at night asks for them on its first frames, as it always did.
Once fetched they stay. With `?sky=0` nobody follows the sun, so the stars go
back to being always there.

Held back does not mean hidden. `sky.js` hides the sky box by day
(`show = night > 0`), but only from its first update, and the viewer has
drawn frames before then: the first of them asked for the star map. So
`holdStars` gives the sky box six black pixels when the viewer is made,
which is what the star map is between its stars, and the real one takes
their place at dusk. (Model lighting does not depend on it: in this Cesium
the scene reads `skyBox._cubeMap` for its environment map, which a sky box
no longer has.) Because a hidden sky box loads nothing, the fetch itself
starts when it is shown, at the first lamp (+2°), a few seconds of download
well before the first star at −6°.

Measured headless, `fly.html?start=EHAM`, first 40 s, clean profile: six
`SkyBox/` requests and 868 kB before, none after. `scripts/sky-check.mjs`
holds it: no star file after a quarter of a minute of the default morning,
all six once the clock is put to midnight.

### What it measures

Chambéry, 3 December, over two hours of one afternoon:

| sun | night | frame brightness |
| --- | --- | --- |
| +10.9° | 0.00 | 115 of 255 |
| +1.6° | 0.04 | 112.8 |
| −2.8° | 0.60 | 76.7 |
| −7.5° | 1.00 | 45.1 |

The ground does not go to nothing: six percent of daylight is left, about what
a quarter moon gives, because a photograph turned to zero is a hole in the
world — you lose the coastline, the lake, the shape of the hill against the
sky, which are the things a pilot actually has between the lit places.

`?time=22:30` for that time today on the field's own clock (its zone asked of
Open-Meteo, the nautical zone if that does not answer), `?time=22:30Z` for
that time in UTC, `?time=now` for the real moment,
`?time=2026-06-21T20:10:00Z` for a particular instant. The default is
the September morning; the start menu offers the evening and the night beside
it (below).

That morning is the field's own since 25 December 2026. The default used to
be one instant, 08:20 UTC, which is a morning between Lisbon and Nairobi and
nowhere else: 02:20 at Jackson Hole, 05:20 in Mendoza, 21:20 in Hamilton, New
Zealand. Counted over the index with `npm run test:pilotparams`, 20,154 of
the 29,460 airfields opened with the sun more than six degrees down — every
one of North America's 14,323 and 92 % of South America's — and 19,659 with
the traffic of the small hours, a fourteenth of a European morning's. Now the
start, and a jump from the picker or the search box, move the clock to the
instant at which the sun stands over that longitude as it does over Chambéry
at the default (`morningInstant` in `src/fly/pilotparams.js`): four minutes a
degree, no zone and no request, because what the default is for is the light.
Fields in the dark 20,154 → 0, with the sun under ten degrees 22,386 → 24
(the polar ones). Chambéry is unchanged to the millisecond, Schiphol four and
a half minutes later. Photographed on the GPU: Mendoza sun −23.4° → 38°,
frame brightness 30.8 → 123.3; a jump from Chambéry to Telluride arrives at
15:55 UTC with the sun at 32°. Any `?time=` is left exactly as it was.

**Morning, Sunset, Night, Right now** are four buttons in the start menu since
31 December 2026. The lamps, the runway lights and the stars had been finished
for days and the only way to them was to type `?time=` into the address, which
no visitor does. `?time=sunset` and `?time=night` are the same choice in a link.
Like the morning they follow the sun and not a clock (`lightInstant` in
`pilotparams.js`), on the same day of late September: a week past the equinox
there is an evening and a dark night at every field, which in June or December
there is not. Over the 29,460 airfields of the index: at sunset the sun is
between 1.75° and 2.0° up at the start. At night it is more than 6° down at
all but two, both at a pole. (The South Pole is the one exception to the
sunset figure too: the sun goes round it at 3° that day.) Night is 21:40 by the
sun, when the airliners still fly at two thirds of their morning rate. A jump
takes the light along. "Right now" is `?time=now`.

The sun used to stay at that first instant while the traffic clock ran.
Now `frame` in `main.js` advances Cesium by the same simulated seconds as
the aircraft. Its automatic clock stays off so pause also holds the light.
At Schiphol with `?start=EHAM&time=sunset`, the sun goes from +1.95° to
−1.09° in twenty simulated minutes at field level. Across the index, applying
`darkness` at each field's indexed elevation twenty minutes after
`lightInstant('sunset', lat, lon)` puts the sun below the horizon at 28,926
fields, up from zero with the fixed clock. Climbing delays sunset.

The row costs the menu one line, and on a 360 × 640 phone there was none: the
search box went from 622 to 663 px of a 630 px sheet. There "On the runway" and
"At a stand" now go without their second line and the rows stand closer: 619 px. `npm run test:startmenu` holds
the search box on the first screen at four sizes, and flies a Sunset start to
see the sun in the page stand where the button promised.

`scripts/shot.mjs` is the other half of this work. The tests here check
numbers, and light is not a number — whether a field at dusk reads as dusk is
answered by looking. It photographs the simulator through a headless browser
and prints the frame's mean luminance, which is how the table above exists.

By default it photographs `dist/`, served locally, because that is the copy a
session has just built. `--site https://opengeo.ai-tigers.com` photographs
the deployed copy instead, and some things cannot be photographed any other
way: Google's tiles need a key restricted to the deployed origin, and the
local refusal of that key is itself a test, so there is no honest way to have
both from one place. The origin is printed with the result, because a
photograph of the deployed site and one of `dist/` are the same picture of
two different things.

**And the weather is one of them.** Asked to look at Brussels and Paris —
"the weather is still very, very artificial" — the first photographs were of
`dist/`, and they were not photographs of the weather at all. The METAR is
proxied at `/metar` on our own origin because aviationweather.gov sends no
CORS header; a locally served `dist/` has no such proxy, so the observation
fails and `weather.js` falls back to Open-Meteo. It is supposed to fall back,
and it is supposed to say so on the panel — but a script taking a photograph
never read that. The same point over Brussels, the same minute:

| | what the picture was of |
| --- | --- |
| `dist/` | model: OVC010 OVC289, wind 069/3 kt, 4.3/1.8 °C, Q1041, 50,000 m |
| the deployed site | EBBR at 3 km: BKN007, wind 040/5 kt, 4/3 °C, Q1041, 6,003 m |
| `EBBR 061250Z` | `04005KT 6000 BKN007 04/03 Q1041 NOSIG` |

Two quite different days, and nothing in the output distinguished them.
Every photograph now prints which weather it was taken in — the station and
how far off it is, or "model" — so the line reads against the METAR, field by
field, as the second and third rows do here.

That line then found something the panel had been getting wrong since the
fallback was written. Two photographs of the same point over JFK, minutes
apart on the deployed site: the first read `KJFK op 4 km: BKN026 BKN200
BKN250, wind 050/14 kt, Q1027`, the second read `model`. A `curl` against
the same bounding box seconds later answered with fourteen stations, KJFK
among them. One request that did not come back had put forecast weather on
the glass — and then marked it fresh. `FRESH_MS` is ten minutes, which is
right for an observation issued twice an hour and quite wrong for a gap:
the station was not asked again for ten minutes, and the notice said "no
station nearby", which was false and was the one sentence that would have
sent someone looking.

The two cases are now kept apart. An **empty** answer is the service saying
this box holds no aerodrome; that is a fact about the place and keeps for the
full ten minutes. A **failed** request is a fact about the network and keeps
for one: `RETRY_MS`, long enough not to hammer a proxy that caches for two
minutes, short enough that a blip does not become the weather. The notice
names which of the two it is, `weather.metarTrouble` carries the reason, and
every photograph prints it — `model, want de waarneming kwam er niet door
(…)` against `model, want er is geen station in de buurt`. On a local
`dist/` the first of those is what you will always see, and it is the missing
proxy saying so out loud. `npm run test:weather` holds all of it: against `main` seven of its
fourteen checks fail.

Review then found the hole underneath. Every clause that decides whether to
ask again was anchored on `fetchedAt`, which moves only when a report is
*adopted* — and there are two ways for nothing to be adopted: both sources
failing, and a pinned station gone quiet, which deliberately refuses to put a
model under that station's name. In both cases the clause that fired stays
true, and the caller is a five-second tick. Measured on a harness with that
real tick: **48 requests per two minutes of flight**, to each of two services,
for ever, with a notice on the glass each time. The pinned half of it predates
any of this; the `RETRY_MS` clause merely opened the other half after a minute
instead of ten. A second anchor, `triedAt`, set in `refresh`'s `finally`, puts
a floor under all of it: nothing is asked more often than once a minute,
whatever the reason. The test flies those two minutes tick by tick and counts
four requests.

One trap stays, and it is in the measurement rather than the code: `--lock`
moves the camera and leaves the aeroplane flying. Anything in `sky.state`
derived from `aircraft.alt` — `ceilingFt`, `inCloud`, `veil` — therefore
describes where the aeroplane is, not what is in the frame. A locked camera
at 1,150 ft under a BKN014 reports `ceilingFt: null`, correctly, because the
aeroplane is at 9,800 ft.

## What is lit when it is dark

Night with nothing in it is a black screen. The runway lights were already
drawn from the published runway ends; everything else an airfield and the
country round it shows after dark had to be looked up, because there is no
table of it. OpenStreetMap has all of it and has it to the metre: 296,000
taxiways, 49,000 aprons, 43,000 holding positions and 6.9 million street
lamps, counted from taginfo on the day this was written.

What OSM does not have is which lamps are on them. That is inferred from what
the geometry *is* — blue down the edges of a taxiway, red across a holding
position, floodlights over an apron — which is how aerodrome lighting is
specified in the first place. Annex 14 says where the lamps go and OSM says
where the taxiway goes, and between them there is nothing left to guess.

`scripts/build-nightscape.mjs` bakes one file per field and
`src/fly/nightscape.js` lays the lamps out of it:

| | |
| --- | --- |
| taxiway edges | blue, both sides, 50 m apart and 20 m round a bend |
| taxiway centreline | green, but only at a field with 80 taxiways or more |
| holding positions | a red stop bar, square to the taxiway |
| aprons | floodlight masts on a 180 m grid, each with a pool of light |
| terminals | the outline, warm |
| street lamps | as mapped, warm, on an 8 m pole |
| roads | traffic, white one way and red the other |

Three things in that are worth more than they cost.

**The lamps are not in the file.** A taxiway edge is a line with a lamp every
so many metres, and the line is a twentieth of the size of the lamps. Schiphol
is 150 kB and comes out as 8,664 edge lights, 3,636 centreline lights, 686
stop-bar lamps, 64 masts and 704 metres of lit terminal. Ten fields of the
Alps and the Randstad together are 700 kB. Baked buildings, by comparison, are
1.5 MB for one town.

**Range is not one number.** A taxiway edge lamp is a few watts behind a blue
filter — blue is what you give the parts you must not land on — and drawing
ten thousand of them out to twenty kilometres does not make a taxiway, it
makes a solid blue stripe along the horizon. That is what the first build
looked like from the Schiphol threshold. Edges now carry 7 km, stop bars 9,
masts and terminals 26, because a floodlight mast is exactly what you do see
from twenty miles out.

**A car's colour depends on where you are.** Headlights forward, tail lights
back, so the colour is a dot product of the car's heading against the line
from the car to the eye. Fly down one side of a motorway and it is a white
river; cross it and the far carriageway turns red. It is one multiply per car
per frame and it is the whole of why a road reads as a road.

**And the ground under them is not flat.** The first version gave the whole
field one height, the median of five probes, on the reasoning that an
aerodrome is flat — which is very nearly the definition of one, and is true of
Schiphol to three and a half metres. Barajas is not: 1876 ft at the threshold
of 32R, 1998 ft at the top of 18R. Rolling out on 32R at night the taxiway,
stop-bar and street lamps all hung in a band in the sky above the runway, a
blue and green galaxy fourteen metres up. A probe per lamp is the other way to
get it wrong — four thousand terrain requests, and a taxiway that undulates
because the 30 m elevation model does — so what there is instead is a grid of
probes at most 250 m apart over everything the file draws, read per lamp by
bilinear interpolation. Madrid is 1,482 probes in one request.

How well that holds is measured by `scripts/surface-check.mjs`, which asks
the terrain service for the height at the position of every street lamp and
every stop bar, asks the surface for the same point, and prints the
difference. It needs the network and takes a minute a field, so it is a ruler
rather than a test and is not in CI. On 5 December 2026, with a metre of
slack added to every drawn lamp:

| | street lamps | median | 5th | 95th | worst | in the ground |
| --- | --- | --- | --- | --- | --- | --- |
| EHAM Schiphol | 1,077 | 0.9 m | −1.8 m | 2.0 m | −5.1 m | 14.9 % |
| LEMD Barajas | 447 | 0.9 m | −3.6 m | 5.2 m | 8.9 m | 34.0 % |
| LSGG Genève | 532 | 1.2 m | −2.6 m | 3.2 m | −8.5 m | 16.5 % |
| LFLB Chambéry | 135 | 0.8 m | −2.3 m | 2.6 m | 3.9 m | 41.5 % |
| LFLP Annecy | 2,031 | 1.0 m | −0.0 m | 4.3 m | 14.4 m | 5.0 % |
| LFLI Annemasse | 2,103 | 1.1 m | −4.8 m | 7.9 m | −32.4 m | 24.2 % |

The median lamp stands a metre above the ground, which is exactly the slack
and is the thing that was broken: before this, at Madrid, it stood fourteen.
The slack is there because the tile that is drawn is coarser than the probe
that was taken, and a metre, seen from a cockpit five metres up, is nothing.

What remains is the town's street lamps on relief shorter than a cell. The
last column is the one that matters — `scene.globe.depthTestAgainstTerrain`
is on, so a lamp under the drawn tile is not dim, it is gone — and a quarter
of Annemasse's are, on a hillside the grid cannot see. The aerodrome itself
is not affected: of its stop bars, between none and one in ten are in the
ground, the worst of them 2.6 m out at Madrid, and at Schiphol nine in ten
stand between half a metre and 1.2 m above it, because a field is laid on
ground that has been levelled and a hillside is not.

That last column is the pessimistic reading. It compares against the finest
terrain the service has, and what the depth test actually compares against is
the tile that got drawn, which is coarser and smoother; measured that way at
Madrid it is 7 %, not 34. Both are worth knowing: the drawn tile is what you
see today, the fine one is what you will see when the tile refines.

`state.slope` reports how much the surface moves under the aerodrome, read at
every taxiway vertex, hold, flood and terminal corner. Not over a box around
them: a box around Madrid's two crossing pairs is nine kilometres across, its
corners fall in the Jarama valley, and it reads 152 m for a field that moves
60. Around Chambéry or Annecy the box reaches into a massif and reads five
hundred metres for an apron that is flat to four.

**The town on its own ground (24 December 2026).** The table above measures
the surface, not the light: a street lamp is drawn eight metres up its pole,
so a surface 4.8 m too low still leaves it above the ground. Counted with the
pole, the lamps that actually vanished were 2.2 % at Annemasse and none at
Chambéry or Schiphol. The cars were the real casualty. They drive 80 cm up on
the same grid, and on Annemasse's hillside 18.5 % of the road length had them
underground, 21.5 % at Chambéry and 23.7 % at Schiphol. There it was the noise
in the model, not hills.

The grid was there to save terrain requests, and it did not save any.
`sampleTerrainMostDetailed` fetches tiles, not points, and the town lies in
tiles the grid fetched anyway. So `nightground.js` now probes every street
lamp, obstruction and beacon at its own spot, and every road every 50 m.
Cars are read between those points. The grid stays for the aerodrome, whose
lamps come in rows that should not wobble with the noise, and it covers only
the aerodrome now. Measured with `node scripts/surface-check.mjs [--before]`,
in one run against the same terrain:

| | probes | tiles | lamps in the ground | cars in the ground | worst car |
| --- | --- | --- | --- | --- | --- |
| LFLI Annemasse, before | 1,521 | 108 | 2.2 % | 18.5 % | 30.8 m off |
| LFLI Annemasse, after | 5,492 (56 grid) | 65 | 0 | 0.5 % | 8.9 m |
| LFLB Chambéry, before | 1,260 | 81 | 0 | 21.5 % | 39.4 m |
| LFLB Chambéry, after | 3,814 (60 grid) | 54 | 0 | 0.3 % | 6.3 m |
| EHAM Schiphol, before | 1,482 | 117 | 0 | 23.7 % | −9.8 m |
| EHAM Schiphol, after | 6,754 (868 grid) | 86 | 0 | 0.2 % | 4.7 m |

Every street lamp now stands exactly on the metre of slack. The stop bars
have not changed, because they are still on the grid. The extra probes cost
CPU, not network: with the tiles in hand, the round takes 56 to 206 ms on a
desktop where it took 25 to 63. That happens once per field. The cars left
in the ground stand where a road crosses a fold shorter than 50 m, such as an
embankment, a cutting or a bridge. A bridge is a road the elevation model
does not know about, so probing more often would not fix it.

The field.js platform (25 m, smoothed, over the pavement) is a second grid
over the same aerodrome. Re:Earth sends its tiles with a month of
`max-age`, so it adds no download; it only waits on the same tiles, and it is
built only for flights that start on the ground. Reading the aerodrome's lamps
off it would leave this grid covering the same place for every other flight.

### Lit windows, and what is tall enough to hit

A town from a cockpit at a thousand feet is not buildings; it is a carpet of
small warm points at a density that says how many people live there. So the
windows in `scenery.js` are points rather than geometry, walked round each
footprint — a long frontage gets more than a gable end, which is what a
building looks like — one every eight metres of wall per floor, with a quarter
of them lit. Chambéry and Aix-les-Bains together come to 43,275 lit windows
over 12,000 buildings.

Which ones are lit is a hash of where the building is, not `Math.random`, and
that is not fussiness: an area is unloaded when you fly away from it and
rebuilt when you come back, so a random draw would light the town differently
every time you turned round. A window also comes on a little earlier than a
street lamp does, because people put the light on while there is still
something left in the sky.

Obstruction lighting is the other half. Annex 14 requires a red light on
anything above 45 m, so every mast, tower and chimney OSM gives a height for
gets the lamp that is really up there — steady below 100 m, and above it a
short flash twice every two seconds, which is the middle of the 20 to 60 per
minute the rules allow. These are the lights that stand clear of a town, and
near a field they are the ones that matter.

And for the few things worth recognising from the air there is a short
hand-written table. There is no open library of landmark models and there is
not going to be one, but the only part of a landmark you can see at night is
the light it makes, and that is often a shape as simple as a line: the Luxor's
beam over Las Vegas is forty-two xenon lamps pointing straight up, and it is
the first thing anybody names about that skyline. The table has one entry and
earns its place only while every entry is something a pilot would call out.

### Clouds have to be told it is night too

The first night build at Schiphol was a black field under a bright grey lid.
Cloud is white because the sun is on it; after dark nothing is on it but the
towns underneath, and an overcast at night is the darkest thing in the sky —
darker than the sky, which still has the last of the twilight in it. The deck
materials, the billboards and the volumetric cloud's `tint` are all multiplied
by the same factor now. The frame went from 101.6 of 255 to 26.8.

### What is checked

`npm run test:night` reads every baked file without a browser: that nothing is
further from the field than the box that was asked for — which catches a
swapped latitude and longitude, the one mistake here that produces a
plausible-looking file — that every taxiway is a line, every holding position
has a bearing, every road is one of the classes that gets traffic, and that no
lamp is in the file twice.

It found something on the first run. Overpass returns a whole way when any
part of it is in the bounding box, so a motorway through Annecy brought the
next forty kilometres of itself with it, and the traffic ran off into a valley
nobody was looking at. Ways are clipped to the box now, and a road that leaves
and comes back is two roads, which is true enough for putting headlights on.

### Night everywhere

Until 2026-12-24 a night anywhere but the 44 baked fields was the runway
lights and NASA's glow from above: the town under the approach was dark, the
taxiways were dark, and the streamed buildings dimmed with the dusk but had no
windows. Three things now light it, each from data that is already in the
browser or costs a few hundred kilobytes, and none of them by day:

- **Windows on the streamed buildings** (`src/fly/buildingstream.js`). The
  baked towns' rule, moved to `src/fly/windowspots.js` so both use it: one
  window per eight metres of frontage per floor, a quarter of them on, which
  ones decided by a hash of the position. Kept as numbers when a tile is
  built and made into points only after dark, one tile per tick, at most
  1,800 per near tile and 500 per far one (500 / 120 on a touch screen).
- **Street lamps** (`src/fly/streettiles.js`, `streetlights.js`,
  `streetworker.js`). OpenFreeMap's zoom-13 vector tiles (OpenMapTiles
  schema, OSM data, no key, open CORS, cached by the browser for years)
  carry every residential street and the land use. A lamp every 40 m along
  `minor` to `motorway` roads, but only where the road runs through built-up
  land (`residential`, `commercial`, `industrial`, `retail` and the like):
  a street in a town is lit and a lane between farms is not, which is most
  of what a Black Marble photograph shows. Not service roads, paths or
  tunnels. A third LED-white, the rest sodium. The cells are the building
  stream's, within 2.8 km of the aeroplane (1.8 on a touch screen), at most
  8 cells of 4,000 lamps (4 of 1,500), laid in a worker, nothing above
  3,000 m AGL. Round a baked field none is laid within 50 m of a lamp the
  file stands as mapped, so its mapped streets look as they did and the
  streets nobody mapped are lit as well. `?streets=0`.
- **Any field's taxiways and aprons** (`src/fly/nightfield.js`). A field
  without a baked file is lit from the OpenStreetMap pavement osmpaving.js
  fetches for the concrete anyway: blue edges, green centrelines at a big
  field, floodlit aprons. The same question, asked once for both, and only
  as low as the concrete would ask it. No stop bars or terminals: those are
  not in the pavement answer. The baker uses the same simplify and
  floodlight grid; rebaking 13 fields from cache gave byte-identical files.

Measured (2026-12-24):

| | before | after |
| --- | --- | --- |
| Lyon-Bron (LFLY, no baked file), 23:00, camera 400 m over Bron looking west | 28.1 of 255, field dark | 36.1; 680 taxiway edge lamps, 18 masts, 11,555 street lamps over 462 km of lit street (6 cells), 22,973 windows on 19,294 buildings |
| Las Vegas (KLAS, baked), 23:00 local, camera 500 m up south-east of the field | 36.8; the baked lamps only | 41.9; the same baked counts (8,436 edge, 376 mapped street lamps, 1,395 cars) and 12,451 street lamps round them, none within 50 m of a mapped one |
| Schiphol from its pavement against its baked file | — | 87.1 km of lit taxiway against 86.6, 59 masts against 64 |

Street tiles, one zoom-13 tile each (`npm run test:streets -- --live`):

| Place | Lamps (cap 4,000) | Street lit | On the wire |
| --- | --- | --- | --- |
| Gap | 1,189 | 48 km | 30 kB |
| Lagos | 4,000 | 223 km | 104 kB |
| Reykjavík | 1,435 | 57 km | 44 kB |
| Tokyo | 4,000 | 218 km | 181 kB |
| Nairobi | 1,895 | 76 km | 99 kB |

All the cells round Lyon-Bron are 359 kB on a desktop and 188 kB on a touch
screen, once per night per town. Decoding a tile took 4 to 56 ms in node,
which is why it is in a worker.

What it does not do yet: no cars on the streamed roads (the baked fields
keep theirs); a town whose land use nobody has mapped stays dark apart from
its windows.

The ground under each street lamp is asked for at that lamp, as
nightground.js does for the baked towns, and not read off a lattice: a
first version read it off a 13 × 13 grid per cell (about 300 m), which on a
hillside puts a lamp tens of metres in the air or inside the hill, where
with `depthTestAgainstTerrain` it is not dim but gone. Asking at every lamp
fetches the same terrain tiles the grid did.

## Google's photogrammetry, behind a flag

The world this simulator draws is assembled: a 30 m DEM, twelve national
orthophotos, footprints from OpenStreetMap extruded to a height OSM mostly
does not know. It is free, it is ours to keep, and from two thousand metres it
is convincing. From two hundred it is a photograph of a city laid over boxes.

Google's Photorealistic 3D Tiles are the other thing entirely:
photogrammetry of some 2500 cities, delivered as 3D Tiles straight into
CesiumJS. `?tiles=google` switches them on. Nothing else does, and nothing
will, for reasons that are half licence and half arithmetic.

**It replaces the world, it does not join it** — and that turned out to be
more than one switch. The photogrammetry already contains the ground, so our
terrain underneath it fights for every pixel and our baked footprints leave
Manhattan standing inside itself. The first version hid the globe and
stopped there, which still left the surveyed runway, its threshold bars, its
PAPI, the night lighting of the field, the drawn concrete and the paper
runway laid under whatever field is below, all at DEM height on top of
Google's photogrammetric airport: z-fighting by day, floating lamps by
night. Review found it, and the list is the answer to "what is our world
actually made of":

| switched off in Google mode | what it draws |
| --- | --- |
| `scene.globe.show` | terrain and twelve orthophotos |
| `scenery.registerAll` | the baked footprints and their windows |
| each field's `pavement`, `paint` | surveyed runway, markings, bars |
| `pavement.toggle(false)` | drawn concrete elsewhere |
| `nightscape.toggle(false)` | taxiway, stop-bar, apron and terminal lighting |
| `lights`, `papi` | runway lamps and the four glide-path lamps |
| `wantStrip` | the paper runway for whichever field is below |

Which is also what keeps it a stream rather than a derivative, as the terms
require: no imagery, terrain, building or runway of ours is drawn with it,
and nothing is cached — `public/sw.js` caches a list of named hosts and
`tile.googleapis.com` is deliberately not on it. The lamps' `toggle()` flips
rather than sets and hands back the state it arrived at, so the code insists
on off instead of assuming they started on.

**The credit took a photograph to get right.** Attribution is a condition of
drawing these tiles, and the code passed `showCreditsOnScreen: true`, and
three documents said so. Cesium puts that credit in its own container, and
`fly.css` has hidden that container outright since long before any of this —
`display: none !important`, because the credits used to wrap under the moving
map and appear to run twice. So Google's attribution was being written into a
box nobody could see, and the only way to know was to photograph the deployed
site and read the line along the bottom: over a city drawn entirely by
Google, it still said IGN, swisstopo and PDOK. Nothing in the code was
wrong-looking; the two halves were each correct and had never been put
together. The container is shown in Google mode now — and showing it was
two fixes, not one, because the first was checked by looking for the class
rather than
at the pixels. Cesium nests `.cesium-widget-credits` inside that container
and the hiding rule names both, so the parent came on and the child stayed
at `display: none`: a box 768 × 6 px holding nothing but a "Data
attribution" link. The test sets the class itself and measures what comes
out, which it can do without a key and therefore without a credit to look
at: 18 px with the rule, 0 without it.

Then it had to be put somewhere. Cesium writes `left: 5px; bottom: 3px;
right: 0` onto that element's style attribute from JavaScript, and an inline
declaration beats any selector that does not say `!important` — so the first
rule's `left` and `bottom` were in the stylesheet doing nothing, and the two
credit lines overlapped by twelve pixels. With `!important` and a fixed 52 px
they stopped overlapping at 1280 and overlapped by eight at 390, because at
phone width our own credit wraps to two lines. With the box placed from the
foot's *height* they overlapped by six at both, because the foot does not sit
against the bottom of the window. It is placed from the foot's top edge now,
written into a CSS variable by a `ResizeObserver` so it follows the foot when
the text wraps and when the legend opens: 55 px above the bottom at 1280,
68 px at 390, an eight-pixel gap at both. The test measures at both widths,
which is how two of those three versions were caught.

And then the phone row had to be made into one. `mobile: true` on Chromium's
viewport override does not switch on `pointer: coarse` — that comes from
touch emulation — so the row was a desktop layout in a narrow window, without
the 8 px phone padding and without the touch control panel that shares the
column with the foot. Both numbers it printed were `16 + footHeight + 8`,
which is the tell. With touch emulation on it reads 58 px instead of 68, and
the row now has to prove what it is: a measurement wider than 420 px, or one
where the pointer is fine, is reported as a failure rather than printed as a
phone. The same run found that a CDP refusal was being resolved as an answer,
so a viewport override that failed would have gone unnoticed and the test
would have asserted 1280 twice while reporting two widths. The short credit
on the button says `© Google · © EOX Sentinel-2 cloudless CC BY 4.0` instead
of naming twelve
orthophotos that are not on the screen — EOX stays because the
moving map in the corner is still drawing it, and dropping that would be the
same loss pointing the other way.

The fix broke the credit line on its way in, which is the sort of thing worth
leaving in the record. Giving the credit text a span of its own so it could be
changed put it under a rule written for the circled-i badge beside it —
`.fly-hud__legendkey span`, true while there was only one span — and the whole
credit was squeezed into a fourteen-pixel circle with thirty-nine pixels of
text spilling out of it, on every load, not only with the flag on. A test that
reads the text passes straight through that, so `test:google` measures the box
now: 408 × 15 px with nothing overflowing. Put the old selector back and it
reports 14 × 14.

**A deadline, for the failure that does not fail.** A refused key is easy:
it rejects and the fallback runs. A request that is *accepted and never
answered* — a captive portal, a half-open connection — held the whole of
`main()`, with the loading screen up, for as long as Chrome's own timeout
and with no fallback at the end of it. Also review. Ten seconds for
`keys.json`, twenty for the tileset, two deadlines rather than one so that a
slow key is not reported as a refused tileset, and a tileset that arrives
after its deadline is destroyed rather than left fetching for a scene it
will never be drawn in.

**And the key is asked for before the viewer exists**, which is the one bug
in all of this that only the deployed site could show. The first version
asked for `keys.json` where it is used, down in `main()`. By then the viewer
has queued the terrain, twelve orthophotos, the flight model's WebAssembly
and three cities of baked buildings on our own origin, and a 59-byte file
goes to the back of that queue. Measured on the local build, same page, the
empty 404:

| | request sent | answered |
| --- | --- | --- |
| asked for in `main()` | 2707 ms | 8997 ms |
| asked for at module scope | 1052 ms | 1064 ms |

Six and a third seconds against a three-second deadline. The deployed site
has the same queue with a real file at the end of it, so the flag reported
"No key for Google tiles" on a site whose key works — which is exactly what
the first photograph showed, and the reason the comment that called three
seconds generous was an assumption and not a measurement.

The *tileset* is deliberately not started that early, though it would be
faster still. Creating it is a root tileset request, which is the unit
Google bills and the unit the daily cap counts, and `main()` waits on the
start menu long before it reaches the Google block: starting it at module
scope spends one of the day's fifty on somebody who opened the page and
closed it again without choosing a flight. It also never had the queue's
problem, being a different host.

**The flight model does not notice.** This was the thing most likely to
break and it turned out to be already safe: the aeroplane's ground height
comes from `sampleTerrainMostDetailed` on the terrain *provider*, which keeps
answering with the globe hidden. So the aeroplane flies on our DEM while you
look at Google's city — two surfaces that agree to within whatever a 30 m DEM
and photogrammetry disagree by. Good enough to judge an approach by eye; not
yet a thing to land on, and the honest fix later is `scene.sampleHeight`
against the tileset.

One thing does go quiet, and it needed saying rather than only noting.
`Globe.getHeight` is the last resort when the terrain patch has a gap, and
its comment is explicit about why it exists: "repeating the last height would
fly the aeroplane onto a surface that is not there." A hidden globe stops
updating its surface tiles, so that last resort returns nothing and the stale
height is repeated after all — exactly the failure the line was written
against, now reachable in normal use. It cannot be fixed from here, so it
says so: once, in the console and on the panel, rather than silently flying
on a height from kilometres back.

**What it costs.** The billed unit is the root tileset request, not the tile:
one page load that asks for Google is one request, and a session covers three
hours of tiles after that. The free allowance is a thousand a month, then
$6.00 per thousand. This project's key is capped at 50 root requests a day
and that cap is shared with the other site on the same Google project, so a
flag that defaulted to on would spend the day's allowance on people who never
asked for it. Hence opt-in, and hence no automated test ever loads it.

**What is measured, and what is not.** Two things are checked and one is
not, and the split is worth stating because the untested half is the half
everybody looks at.

The key itself was probed directly against
`tile.googleapis.com/v1/3dtiles/root.json`, with a negative control, because
a key that works and a key that is merely present look identical from the
page:

| referrer sent | answer |
| --- | --- |
| `https://opengeo.ai-tigers.com/fly.html` | 200, tileset 1.0, four children |
| none | 403 `PERMISSION_DENIED` |
| `https://example.com/` | 403 `PERMISSION_DENIED` |

So the key is valid for Map Tiles and the referrer restriction does its job.
That cost one of the fifty.

The other half is `npm run test:google`, which runs in CI and asks for the
tiles **without** a key — the state every fork, every Pages build and every
laptop is in permanently. It insists the world is still there: globe visible,
boxes registered, boxes built over Manhattan, and a line saying why. It
failed the first time it ran, for a real reason: the first version of this
switched our scenery off before knowing whether Google's tiles would arrive,
so a missing key cost you the city as well as the photogrammetry. The globe
now goes dark only after the tileset is in the scene.

```
  globe zichtbaar: true
  laadscherm weg: true
  scenery: 21 geregistreerd, 3 gebouwd, 0 mislukt
  melding in de console: No key for Google tiles — flying on our own world
  meldingen op het scherm: "Map on" -> "You are flying. Arrows steer, W and
    S for throttle, P for the autopilot." -> "No key for Google tiles —
    flying on our own world"
```

That last line is the interesting one, because getting it to appear took
three tries and uncovered something older than this feature. The message is
said twice, in the console and on the panel: the console copy is for the
fork developer looking minutes later. The panel copy went missing twice. The
first version put it up during start-up, where the loading screen covered it
for its whole 2.2 seconds — guaranteed never to be read, and invisible to a
test that only checked the console, which is why the test now watches the
screen too. The second version waited until the loading screen was gone and
was overwritten within the second by "You are flying".

The third try fixed the panel instead of the message. `notice()` wrote
straight over whatever was showing, so **any** notice arriving inside 2.2 s
of another was thrown away, silently, everywhere in the simulator — and
start-up alone says three things. It is a short queue now: shown in turn, a
repeat of what is already up is not queued at all so a notice called from
the frame loop cannot build a backlog, and when the queue is full the
*oldest* waiting line is dropped, because in an aeroplane a stale message is
worse than a missing one. The run above shows all three in sequence; "Map
on" is one that used to vanish every time.

**Not measured: whether it looks better.** That needs the deployed origin,
because the key is restricted to it and a local build is refused by design —
and the local refusal is the thing being tested above, so there is no honest
way to have both from one place. The photograph of a Manhattan approach on
Google's photogrammetry against the same approach on ours is the next
measurement, and it belongs here when it exists rather than now.

## Rings, cores, and what a horizon is actually made of

Joris landed at Delhi on randomlander's build and said the horizon was flat —
that it looked like landing in the middle of nowhere. Their proposal was a
wider box with fewer buildings per square kilometre: the towers and the large
volumes, over forty kilometres instead of ten, on the grounds that a flat
horizon is more noticeable than missing terraced houses.

**The first half of that is right and it is measurable.** Two Overpass counts
over a box of roughly forty kilometres centred on each field — `out count`,
so one cheap query each. Four of the six fields below are not in `AREAS` and
the table was made with a scratch script; `build-scenery.mjs --survey` runs
the same two counts over whatever box an area actually defines, which is how
you ask the question for a field you are about to add. The numbers will
differ from these if the box does.

| | buildings | with a height | share | above 25 m |
| --- | --- | --- | --- | --- |
| Los Angeles | 1,050,866 | 1,016,981 | 96.8 % | 1,998 |
| Miami | 473,952 | 413,805 | 87.3 % | 1,439 |
| Manhattan | 41,481 | 34,102 | 82.2 % | — |
| San Francisco | 473,138 | 144,725 | 30.6 % | 1,027 |
| Delhi | 413,231 | 8,855 | 2.1 % | 663 |
| Seattle | 394,588 | 6,826 | 1.7 % | 332 |

That spread is the finding. The bake sorts by volume, and a height OSM does
not know falls back to a guess from the building's type — so at two per cent
tagged, sorting by volume is sorting by footprint with a constant in front of
it, and the six thousand kept are warehouses and shopping centres. At eighty
per cent it is towers. The same script, the same arguments, six different
kinds of result, and nothing in the code says so. Hence the survey, and hence
two kinds of box: a **core** that takes everything over a few kilometres, and
a **ring** that asks Overpass only for the tagged subset over forty and keeps
what is above a floor. Delhi's ring is 3,506 buildings in 839 kB over 1,756
km²; its core is 6,000 in 1,847 kB over 141. The ring's query returns 3,745 of
them; the 239 whose centroids fall inside the core belong to the core, for the
reason in the next paragraph.

**A ring contains its own core, and the centroid rule did not know that.** The
earlier fix made adjacent boxes tile: the centroid decides, north and east
edges to the neighbour, so the 35 buildings on the line between Lower
Manhattan and Midtown stopped being baked twice. That settles *adjacency* and
does nothing for *nesting*. A ring of forty kilometres contains the core of
four completely, so every centroid in the core is also a centroid in the ring:
239 of Delhi's buildings were in both files, 172 of them byte-identical,
drawn coplanar and lit twice. The rule is now the smallest box containing the
centroid, measured by the bounding box's area in degrees, which gives the
building to the box that was drawn to hold it. Re-baking both brought the
overlap to nought.

**The second half is wrong, and the arithmetic says why.** A sparse ring
cannot make a horizon. Cesium's default field of view over a 1280 × 657 frame
is 33° vertically, which is 0.88 milliradians per pixel:

| height | at 5 km | at 10 km | at 20 km | at 35 km |
| --- | --- | --- | --- | --- |
| 15 m | 3.4 px | 1.7 px | 0.9 px | 0.5 px |
| 50 m | 11.4 px | 5.7 px | 2.9 px | 1.6 px |
| 100 m | 22.8 px | 11.4 px | 5.7 px | 3.3 px |
| 300 m | 68.4 px | 34.2 px | 17.1 px | 9.8 px |

Delhi has 74 buildings above 50 m in that whole 1,756 km². At twenty
kilometres each is three pixels, and in any one direction you are looking at
a handful of them: pinpricks, not a city. Photographed from the east at 1,100
m, the ring changes the horizon not at all. What makes a real city read at
that distance is mass — a continuous built surface and the haze over it — and
mass is exactly what a box of the largest six thousand does not have.

So the ring earns its place differently from how it was asked for. It is
worth having because at five to ten kilometres its landmarks are six to
twenty-three pixels tall and they are the things you recognise a city by. The
answer to a flat horizon is density between five and fifteen kilometres,
which means more cores along the approach rather than one wider ring. The
ring is cheap enough to have as well: it costs half a megabyte and one
Overpass query of eight thousand ways instead of four hundred thousand.

**And then Los Angeles broke the ring's query.** Delhi's tagged subset is
8,855 ways; Los Angeles's, over the same forty kilometres, is 1,442,056 —
95.2 % of a million and a half buildings. The same query, two orders of
magnitude apart, and the second one is not a query anybody should send to a
public server. So the floor moved into the query: Overpass's `(if:)` is
evaluated server-side, and `number(t["height"]) >= 25` turns those 1.4
million into 2,244 before anything is transmitted. The storey arithmetic
goes with it, three metres a floor plus one and a half, so both halves match
what `heightOf` does here. The local filter stays as well, and not for the
reason first written here. That claimed Overpass's `number()` chokes on a unit
suffix; checked against the live API it does not — `number("12 m")` is 12 and
`number("100'")` is 100, so the server is no looser than we are. The real
reason is that the query is a union: a building matching the `building:levels`
branch comes back even when `heightOf` prefers a shorter `height` tag on the
same building, and seven of Los Angeles's 2,244 have `heightOf` under 25 — one
of them `height=7.6` beside `building:levels=22`. The server filter is also
slightly stricter the other way: `building:levels="0"` fails `0 * 3 + 1.5 >=
floor` where `heightOf` would fall through to the type guess.

`--survey` prints that third count now, because it is the one that decides
what a ring will weigh:

| | buildings | with a height | share | above the floor |
| --- | --- | --- | --- | --- |
| `klax` (64 km²) | 40,455 | 38,474 | 95.1 % | 358 above 14 m |
| `laxfinal` (55 km²) | 87,182 | 83,501 | 95.8 % | 114 above 14 m |
| `losangeles` (1,844 km²) | 1,515,376 | 1,442,056 | 95.2 % | 2,244 above 25 m |

Los Angeles also gets what Delhi's measurement asked for: two cores rather
than one, the second under the final approach to 24/25, where an aeroplane
is at the five to fifteen kilometres that matter. The approach itself is
low-rise sprawl with the Pacific ahead, which is what it looks like from a
real cockpit; the towers are behind your right shoulder. Photographed from
1,100 m eleven kilometres west of downtown, the ring's cluster stands
against the San Gabriels at about the thirty pixels the table predicts.

### What the cap costs, and the sort that turned out to be fine

Queens and Brooklyn went in next, because between JFK and Manhattan there had
been nothing at all: two cores in the five-to-fifteen-kilometre band that the
Delhi arithmetic says a horizon is made of. Queens runs from Jamaica to
Flushing, 112 km², four kilometres off the end of the runway at the near edge
and seventeen at the far corner. Brooklyn is Downtown to Flatbush, 61 km², ten
to twenty kilometres west.

The survey put New York at the far end of the tagging spread:

| | buildings | with a height | share | above 14 m |
| --- | --- | --- | --- | --- |
| `queens` (112 km²) | 225,032 | 222,656 | 98.9 % | 4,313 |
| `brooklyn` (61 km²) | 116,285 | 115,393 | 99.2 % | 11,654 |

So the spread now runs from 1.7 % in Seattle to 99.2 % in Brooklyn, which is
the whole argument for counting before baking.

**And it is where the obvious complaint about cores turned out to be wrong.**
A core takes everything, sorts by volume — footprint times height — and keeps
the first six thousand. The complaint written against that was that a core
fills up with sheds: two-thousand-square-metre flat roofs three metres high
that you cannot see from eight kilometres. True, and nearly free. What an eye
sees of a building is its silhouette, width times height, and width is about
the square root of the footprint. On that measure, with the numbers from
`scripts/measure-sort.mjs`:

| Brooklyn, 6,000 of 102,811 | ≥ 14 m | ≥ 25 m | ≥ 50 m | silhouette |
| --- | --- | --- | --- | --- |
| the whole box | 11,621 | 685 | 145 | 13,363,072 m² |
| by volume (what it does) | 4,109 | 677 | 145 | 3,409,794 m² |
| by height first | 6,000 | 685 | 145 | 3,072,685 m² |
| by silhouette | 4,686 | 684 | 145 | 3,444,959 m² |

Sorting by volume is within one per cent of sorting by silhouette, and
sorting by height first is ten per cent *worse*, because it throws away the
wide low buildings that are a visible wall even at three metres. Volume also
keeps essentially every genuinely tall building: 677 of 685 above 25 m, all
145 above 50 m. The sort is right, and changing it would be motion without
movement.

That "by volume" row is the baked file: `brooklyn.json` holds 4,109 buildings
above fourteen metres, 677 above twenty-five and 145 above fifty, and so does
the row. It did not at first. The script was written with its own copies of
`heightOf`, `footprintArea` and the box list, and so it missed `owns()` and
counted the buildings that belong to the neighbouring box — 4,250 of Queens's
candidates, 401 of them above fourteen metres, all of them baked, only into
`brooklyn.json`. Every one of those was charged to the cap, which is the
number the whole argument rests on. The rules now live in
`scripts/scenery-boxes.mjs` and both files import them, which is why the two
agree to the building.

**What actually bites is `MAX_BUILDINGS = 6000`.** Brooklyn has 11,621
buildings above fourteen metres of its own in one box and six thousand slots
for everything, so 7,512 of them do not get in. Those six thousand are 5.8 %
of the box's buildings and 26 % of its silhouette; in Queens, which is bigger
and flatter, 3.4 % of them and 18 %, with 924 above fourteen metres left out. And the band that falls off is
fourteen to thirty metres, which at eight kilometres is 2.8 pixels against a
shed's 1.1 — the mass a city is recognised by, not the towers. Doubling the
cap costs about 384 bytes a building, so Brooklyn goes from 2.2 MB to roughly
4.4 MB, and nothing at draw time: a box is one `Primitive` with N instances,
batched into one call. That is a question for whoever pays for the bandwidth
rather than one the arithmetic settles, so it is in `TODO.md` with the
measurement attached.

One bug came out of the survey itself. `--area` was read once, with
`args.indexOf`, so `--survey --area queens --area brooklyn` surveyed Queens,
said nothing whatever about Brooklyn, and exited 0. That is the same silence
the previous review built the unknown-area error for, one layer up: an answer
about half of what was asked, indistinguishable from an answer about all of
it. A repeated `--area` is now read in full, and baking — which takes one box
— says so instead of quietly baking the first.

**San Francisco is the other end of the same lesson, and it decided the shape
of the boxes rather than just their contents.** 28L/28R is 284 degrees
magnetic, a final track of about 298 true, so the aeroplane comes in from
east-southeast — over open water, with the Peninsula on its left and the bay
on its right. The band that makes a horizon, five to fifteen kilometres out,
is therefore mostly bay. A box off the threshold would have been a box of
nothing. The survey:

| | buildings | with a height | share | above 14 m |
| --- | --- | --- | --- | --- |
| `sanfrancisco` (23 km²) | 14,420 | 10,730 | 74.4 % | 2,676 |
| `oakland` (29 km²) | 24,754 | 1,289 | 5.2 % | 338 |
| `sanmateo` (70 km²) | 42,433 | 3,328 | 7.8 % | 73 |
| `ksfo` (78 km²) | 23,462 | 359 | 1.5 % | 84 |
| the whole Bay Area (2,692 km²)¹ | 822,397 | 157,194 | 19.1 % | 1,253 above 25 m |

¹ The only row here that cannot be reproduced from a box in `AREAS`, because
the answer was that it should not be one. It was surveyed as a ring over
`[37.40, -122.55, 37.95, -122.05]` with a floor of 25; put that back in
`AREAS` and `--survey bayarea` reproduces it. The counts it returned are in
`data/scenery/bayarea.count-*.json`.

The sharpest split measured anywhere: downtown is better tagged than Delhi by
a factor of twenty-five, and the field it is seen from is worse than Delhi.
Two things follow. The three thin boxes rank almost entirely on guessed
heights, as Delhi does — blinder, but by the silhouette measurement above,
not worse. And **there is no ring**, because the last line of that table is
the Delhi arithmetic again: 1,253 buildings above twenty-five metres over
2,692 km² is one per two square kilometres, which is the density Delhi's
floor was raised to escape. Nearly all of the region's height is inside the
downtown box, which stands on its own with `near` at 40 km so it loads from
the field.

What the cap costs is also quite different here, and it is worth putting next
to Brooklyn's 7,512:

| buildings above 14 m the cap leaves out | silhouette kept |
| --- | --- |
| `sanfrancisco` 239 | 79 % |
| `oakland` 6 | 54 % |
| `sanmateo` 8 | 28 % |
| `ksfo` 2 | 46 % |

So at JFK the cap is cutting skyline and at SFO it is cutting ground: the
thirty-three thousand one- and two-storey houses of the Peninsula, none of
which is a pixel tall at eight kilometres but which together are the built
surface a suburb is recognised by. Raising `MAX_BUILDINGS` buys a different
thing at each field, which is worth knowing before anyone pays for it.

Review found two of those boxes overlapping — `ksfo` and `sanmateo` shared
2.2 by 2.6 km of Burlingame. `owns()` meant it was never double-baked, so the
cost was silent: `sanmateo` fetched 44,682 buildings and threw that strip
away. The edges meet at 37.58 now, and the baked content is the same to
within a hundred buildings, which is the proof that `owns()` was doing its
job — fixing it bought a smaller fetch, not a different file.

It is worth saying plainly that this did not make the file overlap-free, and
nothing requires it to be. Three rings deliberately cover their cores
(`vidp`/`delhi`, `klax`/`losangeles`, `laxfinal`/`losangeles`), the three
Alpine boxes round Courchevel overlap each other, and `queens` and `brooklyn`
share a corner. All of them are safe for the same reason: `owns()` gives a
centroid to the smallest box that contains it, so every building is baked
once. The only thing an accidental overlap costs is the fetch, and the
Burlingame one was worth straightening because of its size.

Behind that was something larger. The Overpass cache was keyed on the file
name alone and never compared the question it was holding with the one being
asked — so moving a box's corner and re-baking reads back the answer to the
old corner, filters it against the new one, writes a plausible file and
reports success. `build-scenery.mjs` had already been bitten by this when
Delhi's ring floor went from 20 to 14, and had fixed it by putting the floor
in the file name: a fix for one query and no other. The query is now written
down beside the answer and compared, for every builder that uses the cache —
scenery, paving, nightscape, airports. A cache from before the change has no
question beside it; it is trusted once and the file written, because the
alternative is re-fetching every box in the project including a Los Angeles
ring of 1.4 million ways. Checked with two real queries against one path:
the same question returned 105 buildings from cache, a different question
re-fetched and returned 17.

The first fix for that put the silence somewhere smaller. It collected a
repeated `--area` only when a value followed it, so `--survey --area` with
nothing after would have fallen through to "survey everything" and fired three
forced Overpass counts for each of thirty boxes, and `--area` alone on the
bake path would have resolved to the default and quietly overwritten
`courchevel.json`. A flag given without a value is now an error.

## The runway that was one flat grey

randomlander photographed a rollout on LIRF 34R from their tablet and called
the surface *biljartvlak egaal*: one grey from edge to edge with the paint on
it and nothing else. The same day Joris started at LICJ and asked whether it
was a sand strip. Two different complaints, two different causes, and the
second one was the larger.

**There was concrete for one aerodrome.** `public/fly/paving/` held EHAM and
nothing else. Everywhere else the simulator draws no pavement at all, so the
runway is whatever the orthophoto shows — and at Palermo that afternoon the
orthophoto showed nothing, because Italy's national service was answering
every request in the country with `msShapefileOpen(): Unable to access file
(\\192.168.65.12\nas1_vol1\...)`. Their tile index lives on a NAS the server
could not reach. The fallback worked exactly as designed: a blank tile, the
failure not cached, the Sentinel-2 base showing through — and Sentinel-2 at
10 m a pixel, seen from two metres up, is sand. Fourteen fields are baked now
(EHAM, LICJ, LIRF, KJFK, KLAX, KSFO, EGLL, LFPG, LFPB, EBBR, EDDF, LOWI,
LSZH, VIDP), 2.5 MB in all, one Overpass query each.

**And the grey got a surface.** `src/fly/concrete.js` is a fragment shader on
the ground primitives — no image data, so nothing to license and nothing to
download. Four things: tonal patches at two scales, joints, rubber in the
touchdown zone, and dirt along the edge. Three of them are randomlander's
list; the fourth is theirs too, one point further down it.

Two things were learned writing it.

**Joints have a direction, and it is the runway's.** The first version drew a
grid at five metres along and four and a half across, on everything. On
asphalt that reads as graph paper, because asphalt has no transverse joints
at all: it is laid in passes by a paver and the only seam is the one between
two passes, running along the strip. Concrete is cast in bays and does have
the grid. So the spacing is per material and nought means "none that way" —
and only a runway gets any, because a runway is the only surface here whose
direction is known. Review caught the version in between, which gave them to
stopways and ref-less runway pieces as well, laid out north-up on strips at
160°.

**And a fragment has to know where it is.** The first version asked Cesium,
through `materialInput.st` and the size of the primitive's rectangle. That is
wrong as soon as the surfaces are batched, which is the whole point of
batching them: a ground primitive's texture coordinates run 0..1 over *each
geometry instance's own* rectangle, not over the primitive's. Schiphol puts
475 taxiway ribbons in one primitive, so a hundred-metre taxiway was being
shaded as if it were the five kilometres of the whole aerodrome — six-metre
patches drawn at twelve centimetres, and the pattern restarting inside every
polygon instead of lying on the ground. It looked right on the runway, where
the primitive *is* about the size of the runway, which is why the photograph
did not show it. Found by review.

The position now comes from the camera, the way `detail.js` gets it: the
small vector from the camera to the fragment, rotated into world axes, added
to an origin already wrapped to the noise period on the processor where the
numbers are doubles. A point on the globe is six million metres from the
centre of the earth and a float will not hold that to the centimetre, so the
absolute position is never formed at all. The runway's own along-and-across
comes the same way, from the camera relative to the middle of that strip.

**A material is a shader, and a shader compiles on the main thread.** Cesium
gives every `Material` instance its own uniform names, so every instance is a
different shader source and therefore a different program — and a program is
linked the first time it is drawn, synchronously. Measured on this machine
during an ordinary flight: 40 programs over seventy seconds, three seconds of
linking in all, arriving in bursts of five and six. A new material per
surface per aerodrome would have added six to ten of those at the moment you
arrive somewhere, which is the worst possible moment and is what Joris has
twice reported as the page freezing. So the materials are pooled, keyed by
the *kind* of surface rather than by the aerodrome: Schiphol's asphalt and
Palermo's asphalt are the same program with different numbers.

What that buys, counted over the fourteen baked fields rather than claimed:
thirty programs in all, where a material per surface per aerodrome would have
been a hundred and forty. It does not mean a field after the first is free.
Schiphol makes seventeen of the thirty on its own, and a field with a surface
the session has not met yet still pays for it — Delhi's concrete in plates
and in tiles costs five after thirteen other aerodromes, and the most
expensive new field of the fourteen costs seven. The pool bounds the number
by the kinds of surface that exist, which is a number that stops growing;
without it, every landing pays again. (The earlier wording here said the lot
was compiled once while the loading screen was up. Review counted.)

For a light device, `?paving=plain` or `__fly.pavement.quality(0)` keeps the
concrete and takes the grain off it. That used to be a branch on a uniform in
the same material, which skipped the noise and nothing else: the program per
kind of surface was still compiled, and every pixel still read the depth
buffer, so randomlander left it at 1 on every tier. Now nought draws the slabs
with the flat per-instance colour the paint already uses, and asks the pool
for no material at all. Counted in `test:beton`, laying the twelve other
baked fields at nought after Schiphol, Palermo, Delhi and Fiumicino: 0 new
programs and 0 materials aimed, where the old nought compiled 6 new programs
and aimed 105 materials; Schiphol itself at nought aims 0 instead of 17. It
now takes effect on the field being shown, not at the next one.

Where the photograph is sharp enough to be the concrete — a 25 to 50 cm
national flight, GSI, randomlander's NAIP — `?paving=paint` or
`__fly.pavement.slabs(false)` draws only the paint: threshold bars,
centrelines, numbers and the yellow taxi lines, draped on the photograph.
Schiphol is then two ground primitives instead of nineteen, with the same
1,565 pieces of paint. The catch is that our paint is laid from
OpenStreetMap's centreline and the photograph has its own: where the two
disagree by a metre or two, or where the photograph's threshold is displaced
and ours sits on the end of the way, both are visible. Which fields get it is
left to the caller; this page draws the slabs unless asked.

**And then none of it was drawn, for a fortnight.** A ground primitive has no
fragment of its own. It is a shadow volume drawn over the globe, and the
point being shaded is read back out of the depth buffer by Cesium's own
`ShadowVolumeAppearanceFS` — which hands the material `-eyeCoordinate.xyz`
without dividing by `w`, where the same file divides by it everywhere else.
What arrives in `materialInput.positionToEyeEC` is one value for the whole
surface. Every pattern above then evaluated to a single number per draw: the
patches, the joints, the rubber, the dirt at the edge. The runway came out
exactly as flat as it had been, one shade darker.

It passed a round of review, and it passed its own test, because that test
measured a patch of grass with the glass over it — see below. What found it
was painting `fract(length(toPoint) / 20.0)` on the pavement and looking.
That is rings of ten metres on any surface that knows where it is; it was one
flat tone. The same expression from the depth buffer gave the rings. So the
position is read the way `detail.js` reads it, out of `czm_globeDepthTexture`,
which is the texture Cesium samples one line above where it fills
`materialInput` in — there is no frame in which this draw happens and that
texture is missing.

The check that goes with it is a photograph, and the first version of it was
worth nothing. It took a fixed part of the screen — 34 per cent in, 62 per
cent down — called that "the runway", and compared the spread of the pixels
with the grain on and off. What stood there was grass below the threshold
with the green figures of the glass over it, so what it measured was the
spread of HUD text; the difference that made it pass came from the first
photograph being taken while the tiles were still arriving. On the CI runner,
which is slower, that difference was not there, and the check failed —
correctly, for the one surface in the project that had no grain on it at all.

It now hides the glass, turns off `detail.js`'s film grain (`?grain=0`, which
lies over the whole ground and drowns what is being measured), and asks the
scene where the asphalt is: the row of pixels where the ray through the
middle of the screen meets the ground at eighty metres. Then it compares two
photographs rather than the spread within one — the paint is far harder than
any grain, so within one photograph the lines are all you measure — and it
takes a third with nothing changed at all, as the zero. With the grain on,
a third of the pixels on that strip differ from the flat version; with
nothing changed, none do.

It also looks for Cesium's error panel. Everything else in that test reads
numbers back out of JavaScript, and those do not change when the shader fails
to compile: the picture stops and a panel says so, with no exception
anywhere. That happened once this month, to the word `patch`, which is
reserved in GLSL ES.

What is still missing from randomlander's list: the wet sheen when the
observation says rain, and the rubber sits at the ends of the asphalt rather
than at the displaced threshold. The index knows where the thresholds are;
this module deliberately does not take the index, because it draws
randomlander's payload as readily as our own.

## The aeroplane's own files, asked for again (26 December 2026)

A flight needs five requests before there is an aeroplane: JSBSim's loader,
its WebAssembly, and three XML files (airframe, engine, thruster). They were
each asked for once or twice, and the status of the XML answers was never
read. `scripts/test-fdm-load.mjs` (`npm run test:fdmload`) spoils exactly one
of them in a real browser and waits for the aeroplane at Chambéry:

| what goes wrong | before | after |
| --- | --- | --- |
| aircraft XML answered 502, once | "JSBSim refused the aircraft model" | flies, asked 2× |
| aircraft XML connection reset, twice | "Failed to fetch" | flies, asked 3× |
| engine XML answered 503, twice | "JSBSim refused the aircraft model" | flies, asked 3× |
| loader script answered 502, twice | "Failed to fetch dynamically imported module" | flies, asked 3× |
| WebAssembly reset twice, or 502 once | flies | flies |
| loader script reset once | flies | flies |
| aircraft XML is a 404 | "JSBSim refused the aircraft model" | "aircraft/pc24/pc24.xml: HTTP 404" |

Every "before" in the left column was the end of the page until a reload. The
502 is the interesting one: the error page itself was written into JSBSim as
the aeroplane, which is why the message blamed the model. A 502 for a second
is what a static server gives while a new build is being copied onto it.

The files now go through `fetchData` in `src/base.js` (0.4, 1.2 and 3.6 s,
for a dropped connection, 408, 429 and 5xx; a 404 is an answer), and the
engine is created in the same loop. A retry of the loader script carries
`?try=N`, because a browser is allowed to remember a module that failed.
What is left: a host that answers a missing file with its front page and a
200 still ends on "JSBSim refused the aircraft model".

## Next

**1. Other aeroplanes.** The black box has been running since the end of
November and the traffic layer draws aircraft from a canned model; the two
have never met. A flight that is recorded can be replayed, and a replay is
the only kind of other traffic this simulator can honestly have — nobody is
going to be flying at the same moment, and a scripted aeroplane is a
decoration rather than something to be separated from.

**2. Night.** The globe is drawn unlit and the sun is fixed at 10:20 on the
30th of September, so a hundred and six runway lamps and a four-lamp PAPI are
shown against bright daylight. Turning `globe.enableLighting` on and letting
the clock run is a small change with a large consequence: every orthophoto in
the index was taken in daylight, so a night that is simply dark is wrong, and
one that is drawn from the imagery is a different piece of work.

**3. The sixteen French fields with shifts under 150 m**, which the OSM
runway check may now settle in bulk rather than one at a time.

**4. Weather on the glass.** The ATIS is in a panel and the wind is beside
the compass; the cloud base, the visibility and the flight category are not.
On an approach into 2,000 m the one number you want is the one you are about
to lose sight of the runway at.

**Smaller, and still open:** `le_heading_degT`; head-look on a phone; the
`AUTOPILOT` glass line overlapping the control strip; LFMS Alès and LPMI
Mirandela by hand; LEMP and ES-0167; Spain's second runways; the Italian
national service's flakiness, to be re-measured gently; and the BKG and
Dataforsyningen registrations that are waiting on Joris.

## Ground visibility and altitude (2026-12-20)

The weather model already thins mist with height above ground. Cesium
1.145 then multiplied density by a second falloff with ellipsoid height.
On approach to EDLE at 469 m ellipsoid height with 3 km surface visibility,
the model gave 4,282 m visibility. At a downward pitch of 0.16 radians the
renderer's effective density was 0.0000282 per metre. Removing the second
falloff gives 0.0003501 per metre at that same pitch. Cesium still reduces
fog when looking down.

The four-argument fog function in GlobeFS has a visual multiplier as well.
Setting it to 0.44 leaves 5% terrain contrast at the reported range when
looking horizontally. `npm run test:sky` checks the value using the actual
scene settings. This applies to terrain. The lamps have their own range
model and buildings are separate primitives.

## A model's fog is not fog (2026-12-26)

Where no METAR station lies within 55 km the weather is Open-Meteo's forecast
model, and with it the visibility. That is most of the world outside Europe
and the United States: of the fields with a runway of 4,600 ft or more, the
model is the weather at about half in Asia, two thirds in Africa and South
America and three quarters in Oceania (2 % in the United States, 13 % in
Europe; it moves with the hour, because stations that close for the night
stop reporting).

The model's visibility was compared with the METAR of the same aerodrome at
the same minute, 1,000 aerodromes in two samples on 26 December 2026 (400
anywhere outside the contiguous United States at 02:40 UTC, 600 outside
Europe and North America at 03:05 UTC):

| model says | aerodromes | observed under 1 km | observed 10 km or more | median observed |
|---|---|---|---|---|
| under 1 km | 43 | 5 | 17 | 7.0 km |
| 1 to 5 km | 89 | 14 | 38 | 7 to 9 km |
| under 5 km, together | 132 | 19 | 55 | 8.0 km |

So one model-weather visit in eight opened in what the simulator draws as fog
or thick mist — at Kisumu, with 1,380 m from the model and "9999" from the
tower, a grey frame with no ground in it — and at two in five of those the
real sky was clear. The other model fields do not separate the true cases
from the false ones: with the model's own fog code the count is 10 real
(under 5 km) to 8 clear out of 21, with a relative humidity of 97 % or more
13 to 10 out of 26.

`modelVisibility()` in `src/fly/weather.js` therefore keeps the model's
figure from 8 km up and reads anything lower as 8 km, the median of what is
observed when the model says less. A station's observation is not touched:
fog that somebody has seen is drawn as fog. Measured on the same thousand:

| | as the model says | with the floor |
|---|---|---|
| shown under 5 km while 10 km or more is observed | 55 | 0 |
| observed under 1 km and shown under 5 km | 19 | 0 |
| mean error in mist (`1 − v / 14 km`, what `sky.js` draws) | 0.201 | 0.183 |

The second row is the price: nineteen real fogs in a thousand are now drawn as
8 km of mist. The model had put only five of them under 1 km to begin with.
What the floor does not repair is the other direction — the model says clear
over real haze about as often (97 of 1,000 observed under 10 km where the
model said 10 km or more), and only a station can know that.

`node scripts/measure-model-visibility.mjs [n] [world]` repeats the
comparison (one file from aviationweather.gov, then Open-Meteo forty places a
request); a third sample of 200 at 04:00 UTC gave 10 of 26 clear under a
model "under 5 km", none of the model's 8 fogs real, and mist error 0.215 →
0.199. `npm run test:weather` checks the rule itself.

## Rotation in the simple model (2026-12-20)

On a flat runway the old ground step always integrated zero vertical
speed, so the floor check kept the wheels down indefinitely. The first
step above rotation speed now uses positive pitch to climb. From rest
at full thrust, with gear down, one notch of flap, pitch input 0.32 and
50 ms steps, the wheels lift at 13.6 seconds, 335 m and 49.14 m/s. With
neutral pitch the aircraft stays on the runway for the full 60 s trial.

## Stand to stand in Chrome

Run `npm run build` and then `npm run test:vlucht`. Chrome needs the
terrain service for field heights and light installation. Two small
synthetic Overpass responses connect stands A1 and B2 to the real KHZD
and KPHT runway endpoints. Each request is matched by location.

The test steps the simple model in 50 ms increments between browser
frames, sets heading directly for taxi turns and uses a level surface
sampled at each field. It checks the actual altitude tape against both
the field elevation and the live ellipsoid offset. The tower timer runs
in real time. On SwiftShader the trip took 24 seconds, with 229 lamps at
KHZD, 221 at KPHT and touchdown 279 m beyond the threshold.

## Daylight comparisons (2026-12-20)

Over EDLE with 3 km surface visibility and 4,282 m at the aircraft,
humidity and mist both raised sky brightness. Keeping the same camera
and tiles, fading the humidity correction into a grey horizon took a
380 by 90 pixel sky sample from 253.7 ± 1.8 to 222.2 ± 4.7 out of 255.
The change leaves the in-cloud correction intact.

In a separate cockpit comparison at EHAM 18L under OVC400, the daylight
shadow lift took the runway from 57.3 to 72.8 and the sky from 198.1 to
198.8. Both runs used frame 39 of a 750 px wide headless Chrome window.
The lift and daytime bloom suppression fade away through twilight.

## The air, the sea and the field (22 December 2026)

**One atmosphere.** `air.js` marches every pixel through a single atmosphere
with one sun: sky, haze, cloud and cloud shadow come out of the same
integral, so a mountain fades into exactly the sky behind it. Cloud is a
Perlin-Worley volume (`cloudnoise.js`), placed from the METAR's bases and
covers; `npm run test:lucht` drops columns through each kind of layer and
checks that SCT covers three to four eighths and not six. The pass runs at a
fraction of the screen's pixels and lowers its own step count and resolution
when frames take longer than 36 ms. `sky.js` said a post-process stage cannot
know distances; it can, if the logarithm in the depth texture is undone by
hand instead of through `czm_readDepth`.

With the air on, only the drawn cloud says whether you are in cloud, and being
in it never reaches `scene.fog.density`: Cesium drops tiles by that number, and
at sixty metres of visibility it dropped all ground past 200 m, which has to be
there when you come out of the base. `test:sky` checks it under, in and above.

**Buildings with a shape of their own.** `monuments.js` stands the few that
people know by their outline, first the Eiffel Tower (`eiffel.js`: 4,000 beams
computed from the published dimensions, nothing downloaded), and hands
`buildingstream.js` a box to stay out of, or its grey block would stand in it.
Beams are never drawn thinner than about a pixel, or the lattice flickers.

**The sea is not a photograph.** `water.js` replaces the imagery wherever the
water mask says so: sixteen wave trains before the reported wind, Fresnel,
the Cox-Munk sun road, and Monahan's whitecaps. Waves narrower than a pixel
are not drawn; their slope goes into the roughness instead.

**The field is alive.** `aerodrome.js` runs arrivals and departures over
OpenStreetMap's own taxiways, `radio.js` has the phraseology and the voices,
`tower.js` puts both in the scene and talks to you. A runway belongs to one
aeroplane at a time and you count as one: `npm run test:veld` runs two hours
of a busy field and fails if two are ever on it. With an airport code it does
the same on that field's real layout.

What it does not do: there are no published SIDs or STARs, and the
controller only knows the field you are at. (Until 24 December the other
aircraft also flew straight in and straight out; see below.)

**Towers in the sea.** The global terrain has four places round Corsica where
points stand hundreds of metres above open water. `spikes.js` flattens them as
the tiles come in, for the picture and the flight model alike; the list, how
it was checked and what was not searched are in the file. In the same round
the haze in damp air became thinner and paler, and ground whose photograph has
not arrived is earth-coloured instead of Cesium's navy blue.

**Talking to the tower.** The green button (or `Y`) asks for what fits where
you are: taxi, take-off or landing; under it stands what you were told, for as
long as it holds. Open the throttle on a free runway without asking and the
tower clears you anyway; only leaving after "hold position" earns a remark.
The engines drop 16 dB while a voice is speaking. The tower waits up to twenty
seconds for the weather before it picks a runway, and starts the field again
when more than four knots end up behind it.

**Grain in the clouds.** The march's jitter is averaged over five by five of
its own pixels before enlarging (`SOFT` in `air.js`). The quality governor
starts counting fifteen seconds after the clouds are ready, and may climb
back three times.

## Ways in, ways out, and one taxiway (24 December 2026)

**Arrivals come from somewhere.** An arrival used to appear 17 km out on the
extended centreline. Now it comes from the bearing of the other end of its
route in the route table (random when there is none) and flies a path made of
the runway alone (`approachRoute` in `aerodrome.js`). Seen from the threshold,
anything within 40° of the final gets a straight-in. Anything further round
whose entry lies behind the base turn flies to that side's base. Everything
else joins the downwind on its own side and flies it down past the field.
Airliners are vectored: entry 26 km out at 4000 ft, downwind 6 km to the side,
final from 11 km. Light aircraft fly a circuit: entry 9 km out at 1500 ft,
downwind 1.4 km out, final from 2.4 km. Every corner is an arc sized for
25° of bank at the speed the aircraft has there. They stay level until they
meet the 3° path, then descend on it. Speed depends only on the distance
left, so two of a kind never overtake. A new arrival is let in only if it
crosses the threshold 110 s after everyone already inbound.

**Departures go somewhere.** They fly runway heading to 1000 ft, then turn
toward their destination's bearing (before, they turned after 5.5 km by a
random 30–140°). A departure within 10 km of an arrival is held 300 m below it
until clear, but never below 1000 ft: without that floor an arrival on final
at 1400 ft held departures at the 430 ft where they leave the runway, flying
straight on for up to 100 s and 12 km (1 to 9 of every 16–25 departures in two
hours, drawn field and EHEH). With it, every departure is through 1000 ft
within 15 s; `test:veld` checks it (`een vertrekker blijft niet laag hangen`,
under 30 s), and LSGG over seeds 1–4 still has at most 5 s of air proximity. A go-around flies runway heading and gives up its stand.
Departures line up only when the next arrival is more than 120 s away
(before: 7.5 km), and do not roll under a go-around.

**One-way zones on the ground.** At Eindhoven every departure and every
arrival shares the one taxiway beside the runway, in opposite directions. The
old rule had the lower-numbered aircraft drive on, so it drove through the
other. Now `plan()` marks each stretch that some arrival drives one way and
some departure the other. Stretches that touch, or come within 80 m of each
other, join into one zone. A zone belongs to one direction at a time: an
aircraft claims it 45–125 m before it and keeps the claim until it has left
the last stretch of it. Others wait 45 m short. Arrivals come first (an
arrival is given its stand when it spawns, so ground knows its way in). After
90 s of waiting, a departure is next. A wait can last at most 420 s; then it
goes anyway, which the test would show as a touch. Queueing behind someone
who is waiting their turn no longer counts toward the 90 s "squeeze by" rule.
That rule had merged two departures into one.

`npm run test:veld [ICAO]`, two simulated hours at 36 movements an hour, summed
over seeds 1–7 (`SEED=n`), old code against new with the same test:

| field | taxi touches s | in the air within 2.4 km/150 m, s | go-arounds | landed | departed |
|---|---|---|---|---|---|
| drawn | 36.0 → 0 | 0 → 0 | 0 → 0 | 218 → 183 | 149 → 156 |
| EHEH | 286.5 → 0 | 0 → 0 | 0 → 0 | 226 → 174 | 140 → 120 |
| LSGG | 24.0 → 6.0 | 1036 → 5.0 | 33 → 7 | 214 → 184 | 171 → 172 |
| EHAM | 44.0 → 2.5 | 0 → 0 | 0 → 0 | 251 → 191 | 138 → 180 |
| LFLB | 3.5 → 0 | 0 → 2.5 | 4 → 0 | 229 → 193 | 168 → 163 |
| EHRD | 0 → 0 | 0 → 0 | 0 → 1 | 203 → 187 | 104 → 124 |

Fewer landings is the 110 s spacing at the threshold. The old 8 km between two
straight-ins was about the same distance, but arrivals now spend six to eleven
minutes flying in, and a stand must be free when they start. The longest wait
for a zone was 290 s at Eindhoven and 361 s once at Schiphol. The new test
checks also cover the routes from every degree of the compass: at most 28.3°
of bank for airliners and 25.1° for light aircraft, and the last 2 km on the
centreline. On a real field, the 80 m grid that merges zones keeps
`createAerodrome` at Schiphol at about the old 220 ms; Geneva went from 60 to
about 130 ms.

**How busy, and when.** The field's rate used to be `8 + routes / 9` an hour,
between 8 and 44, all day and all night: Lilongwe had ten an hour on a day
it sees about twenty-five, and Schiphol at three in the morning was as busy as
at noon. Now `tower.js` takes the day's movements from `movements.js` (the
same fit the sky is flown with, above) and the share of them in the local
hour, capped at 44, which is what one landing and one departure runway here
can take. `createAerodrome` accepts the rate as a function of time ahead and
walks a gap through it in five-minute steps, so an arrival drawn at two in the
morning comes with the first bank and not forty hours later. Who comes is
picked by how often each route is flown, so a field's airlines and types come
in the proportions of its timetable (Schiphol: KLM 31 %, Transavia 18 %;
Haneda: ANA 38 %, JAL 34 %). The apron starts with what lands in two and a
half hours, at most 22: a hub's is full, Lilongwe's has one or two. A field
with no airline (and since 28 December one with airlines too, see the end of
this file) gets light aircraft in daylight, 10 a day on grass, 24 on a
paved strip, 40 on a long one, registered in the country the field is in
(PH- at Hoogeveen, D-E at a German field, N in the US). `npm run test:traffic`
flies a day of each of the five test fields on a drawn field: Lilongwe 34
flown against 32 asked, two of them between midnight and five; Hoogeveen 11
against 10, none before eight. A hub is capped by the drawn field's ten
stands at about 26 an hour.

Not done: field traffic still only opens at fields with a runway over 4,600
ft, so a grass field like Hoogeveen has its numbers but nobody flying them —
what a field without a tower sounds like on the radio is a decision, not a
number.

## A hub's runway as busy as its timetable (25 December 2026)

**Sequenced, not held.** A new arrival was let in only if it would cross the
threshold 110 s after everyone already inbound, so a straight-in (about 250 s
from its entry) waited behind a long downwind (about 400 s) until the downwind
was nearly down. It was tried again every 20 s, and the next arrival in the
timetable was not drawn until it got in. At Schiphol, Denver and Haneda,
asked for 22 arrivals an hour, about 16 arrived. Now the arrival is given its
slot (110 s behind the last one inbound, or behind you) and its way in is
lengthened to meet it: `stretched()` in `aerodrome.js` begins the same route
further out along its first leg. Seen from the field this is vectoring. The
turns, the downwind and the final are unchanged, and the extra distance is
flown out past 26 km at 4000 ft. It is used for up to 300 s (about 31 km).
Beyond that, the arrival waits as before. Light aircraft still wait: their
circuit begins 9 km out, and sent further out along the final they flew under
the airliners on it (49–177 s of air proximity per two hours on four of
fifteen real-field runs until they were excluded, 0 after).

**Room for a departure on a single runway.** Where one runway is landed on
and taken off from, a departure needs a gap of more than 120 s to line up,
and arrivals exactly 110 s apart never leave one. With anybody taxiing out or
at the hold, the spacing behind the arrival in front is 200 s
(`DEPARTURE_GAP_S`). Without that rule, Geneva's departures fell from 12 to
8 an hour.

**More than four on their way out at a big field.** At most four aircraft
could be pushing, taxiing out or at the hold at once. If a fifth was due, its
departure was dropped. At Denver the way out averages several kilometres, so
four at a time meant about 12 departures an hour whatever the timetable said.
Now the limit is the departures asked for times the average time out (push
plus the stands' mean way out at 60 % of taxi speed), plus half again for
bunching, between 4 and 10 (`outbound()`).

Two simulated hours at 44 movements asked (the cap in `tower.js`), real
taxiways from Overpass, wind 200°/10 kt, airliners only, seeds 2/5/7,
movements an hour flown (arrivals + departures):

| field | runways | before | after |
|---|---|---|---|
| EHAM | 18R in, 18L out | 38.0 (17.5 + 20.5) | 42.7 (22.0 + 20.7) |
| KDEN | 16R in, 16L out | 30.3 (18.2 + 12.2) | 39.5 (22.3 + 17.2) |
| RJTT | 22 in, 23 out | 31.3 (18.0 + 13.3) | 41.7 (22.8 + 18.8) |
| LSGG | 22 both | 29.2 (16.5 + 12.7) | 32.5 (18.5 + 14.0) |
| EHEH | 21 both | 28.7 (16.2 + 12.5) | 30.2 (17.2 + 13.0) |

`test:veld` flies this without a ground graph (09R in, 09L out, 30 arrivals an
hour asked): before, 16.5–18 an hour landed; now at least 25, never under
110 s apart, nobody within 2.4 km and 150 m. `SEED=2/5/7 node
scripts/test-aerodrome.mjs` passes at EHAM, LSGG, EHEH and RJTT. At Denver it
also failed before this change, on the one-way zones: aircraft time out on
their 400 s wait for a zone (10 times over the three seeds before, 17 after,
with more traffic).

Not done: still one landing and one departure runway. A hub's real peak is
about 100 an hour on two or three of each. The cap of 44 is now about what a
pair of separate runways delivers.

## The small fields (25 December 2026)

Of the 29,460 fields in the index, 27,590 have a runway of 450 m or more that
is not water. Other aeroplanes existed at 7,815 of them: the tower opened
only where a runway was longer than 1,400 m. At the rest, which is where
most of the world's flying is done and where most of this simulator's
showcase fields are, there was never anybody. And at the 5,368 long fields
with no airline, the light aircraft that were there flew an airliner's
numbers and wore an airliner's shape at 46 %.

**What it does on this runway.** `handling()` in `aerodrome.js` gives each
kind its own approach speed, touchdown point, rotation speed, acceleration
and climb, and then fits them to the runway: on a short one the wheels go
down a quarter of the way along, the approach is as slow as the roll-out
needs, and the take-off run leaves 250 m. `npm run test:veld` prints it:

| type, runway | over the fence | wheels down | lifts off | climbs at |
| --- | --- | --- | --- | --- |
| A320, 3,000 m (unchanged) | 132 kt | 330 m | 144 kt after 1,190 m | 243 kt |
| ATR 72, 3,000 m | 114 kt (was 132) | 300 m | 113 kt after 841 m (was 144, 1,190) | 175 kt |
| Cessna, 3,000 m | 66 kt (was 82) | 130 m (was 330) | 56 kt after 280 m (was 144, 1,190) | 80 kt (was 243) |
| Twin Otter, 527 m | 64 kt | 132 m | 65 kt after 277 m | 99 kt |

**Somewhere to stand.** A field's aeroplanes need stands, and OpenStreetMap
has parking positions at airports and almost nowhere else. Three answers, in
this order. Mapped stands, as before (Lukla has four, and its aeroplanes
stand on them). Where there are taxiways and no stands, the ends of the
taxiways away from the runway, and on a strip the grass beside the taxilanes
furthest from it (`deadEnds`): Courchevel, Annemasse, Popham. Where the map
has the runway and nothing a landing can leave it by, an apron laid out
beside the departure end (`stripGround`): four places, a lane, a way on with
a holding point and a way off, on the side where the map has anything, or
else where the terrain is level with the runway. Whoever lands there turns
round on the runway and rolls back, as on any strip without a taxiway.

**One way.** A runway steeper than two per cent is landed on uphill and left
downhill whatever the wind (`STEEP_PCT`, the rule the start position already
used). Nobody lines up while anybody is coming in, and nobody is sent in
while somebody is going out.

**Nobody speaks.** A field without a runway over 1,400 m has no controller
here. Its aeroplanes fly, keep off the runway you are on and go around if
you are in the way; the radio is as silent as it was. What an uncontrolled
field should sound like is Joris' to decide.

**Which field.** `homeField()`: the airport with a tower whenever one is
within 26 km, as before; a strip when there is none, or when you are within
2.5 km of the strip. A strip is taken on from 9 km and below 2,500 m, not
from 26 km: there are four times as many of them, and each is one question
to OpenStreetMap's shared server.

Measured on 42 real fields with their OpenStreetMap ground, four hours each
at ten movements an hour: of 32 strips, 32 have aeroplanes standing and
landing and leaving (15–21 landings, none stuck, none vanishing), where
before none had anything; 9 of them on mapped taxiways or stands and 23 on
a laid-out apron. Of 10 fields over 1,400 m, the ones where every arrival
disappeared on the runway for want of a stand went from 6 to 2, and Baku,
where the first arrival waited for ever behind the aeroplane at the holding
point (3 landings, 18 go-arounds), now lands 20. Geneva, Eindhoven and
Schiphol over three seeds each: the same landings and departures to within
three, go-arounds at Geneva 11 → 7.

Review, 28 December: with `scripts/test-aerodrome.mjs LSGG` over seeds 1–12
it was the other way round, 22.2 → 19.5 landings and 2.8 → 5.2 go-arounds in
two hours, with three seeds failing "nobody close in the air". The cause
was the turn on the spot (slow to 1.2 m/s wherever the path is more than 75°
off the nose), meant for turning round on a strip's runway but applied at
every field, so every sharp exit crawled and held the runway. It is now
strips only: Geneva 22.3 landings and 2.7 go-arounds, no seed failing;
Schiphol and Eindhoven equal to `main`.

The light aircraft is its own model, `public/fly/light/` from
`node scripts/build-light.mjs`: 1,426 triangles, 79 kB in each of four
paints.

## Pavement at any airport (24 December 2026)

**Concrete at every field, not sixteen.** `public/fly/paving/` holds sixteen
baked aerodromes; at the other twenty-nine thousand `pavement.js` drew
nothing, and the runway was the orthophoto — a smear at eye height, sand where
the photo is Sentinel-2. `osmpaving.js` now asks the baker's own Overpass
question from the browser for the field you are at (on the ground or below
1,500 m) and for the field ahead (the plan's destination, else the nearest
field within 40 km of the nose, once below 3,000 m; a prefetch never spends
the page's last four questions), converts the answer with the same function
the baker uses — the sixteen baked files rebuild byte for byte from it — and
keeps it in IndexedDB for a month (a week for an empty answer). One question
at a time, at most 24 a page, none for a field without a paved runway or one
of 3,000 ft, and no second retry for a field that failed twice. Until the
answer is in, and wherever OpenStreetMap has no runway, the index's paved
runways are drawn on the line the start uses: `runwayLine` for the first,
`plainLine` for the rest, nothing for a line laid out from its number or more
than 5 km from the airport point (Laboulaye's row carries Jujuy's runway,
1,300 km north). "Paved" is `hard`, plus `other` of 4,000 ft or more, because
the index's surface collapse misses OurAirports' `CON`: Los Angeles and Zürich
are `other`. 15,895 of the index's 15,997 paved runways can be drawn that way.
`?paving=baked` is the old behaviour; `__fly.pavement.state.from` says which
source a field's concrete came from (`baked`, `shelf`, `network`, `index`).

Measured with `node scripts/paving-survey.mjs`: thirty airports drawn at
random with a fixed seed, five per continent, two large, two medium and one
small each. Before: none of the thirty had any drawn pavement. After: 25 have
OpenStreetMap's runways with its taxiways or aprons, 3 have its runways alone,
and 2 have nothing — both unpaved strips (AYOB, YBVL). Without OpenStreetMap
at all, 27 of the 30 would still get a drawn runway from the index. Where both
exist, the index line lies on OpenStreetMap's runway within 80 m at a quarter,
half and three quarters of its length on 36 runways out of 36. The baked
fields are unchanged: at all sixteen, the index adds no runway OpenStreetMap
does not already have.

## Roads on the ground (25 December 2026)

Outside the countries that publish orthophotos the ground is Sentinel-2 at
ten metres a pixel. A street is six metres wide, so it is not in the
picture: over Lagos, Nairobi or São Paulo the streamed buildings stood on a
soft smear with nothing between them, and from a thousand feet a town is
read by its streets before anything else. A real photograph from the same
window is mostly road pattern.

`src/fly/roadtiles.js` and `roaddrape.js` draw them back in. The roads are
OpenStreetMap's, read from OpenFreeMap's vector tiles (the OpenMapTiles
schema, no key, open CORS), and they are not geometry: every imagery tile
the globe asks for is painted on a 512-pixel transparent canvas and draped
like a photograph. So they follow the terrain, go dark with the ground at
night, fade into the haze with it, and cost no triangles.

- **One layer, directly above Sentinel-2 and under every orthophoto.** Where
  a national photograph has pixels it covers the drawn roads with the real
  ones; where it has none, Sentinel shows through with the roads on it. No
  code has to know where a coverage ends. Tiles inside the box of an
  orthophoto layer are refused without a fetch, except in the foreign
  corners of such a box (`UNCOVERED`: Wallonia, Ontario, Tijuana, Zagreb…);
  a missing entry there costs that stretch its roads, a wide one costs a few
  hidden tiles.
- **Real widths, no map colours.** A road is its carriageway in metres (6 for
  a street, 9 for a main road, 11 for each half of a motorway) in the grey
  asphalt has from the air; `surface=unpaved` is the colour of soil, and a
  back street nobody tagged is between the two. Narrower than a pixel it is
  drawn fainter, not thinner, which is what a road does to a photograph —
  drawn as hairlines a town at distance is a street map.
- **Zoom 13 is the deepest tile read**, cut finer for imagery levels 14 and
  15 (2.4 m a pixel at the equator, one level less on a touch screen).
  OpenFreeMap has zoom 14, but a vector tile carries the whole map and not
  only its roads: over São Paulo 392 kB on the wire at zoom 14 against 150 kB
  for the zoom-13 tile that covers four times the ground. Zoom 13 has every
  street and service road to 1.2 m; what it lacks is farm tracks. It is also
  the tile the street lamps of the night branch read, so the two share the
  browser's cache.

Measured on the GPU, camera pinned (`--lock`), clear air forced:

| Place | Vector tiles | Unpacked | Canvases painted | Painting |
|---|---|---|---|---|
| Lagos, 300 m, looking south to DNMM | 22 | 1.7 MB | 61 | 166 ms in all |
| São Paulo, 540 m above Congonhas | 37 | 5.2 MB | 91 | 161 ms in all |
| Nairobi, 400 m, at night | 39 | 1.8 MB | 155 | 119 ms in all |
| Nairobi HKJK, on the runway | 13 | 0.5 MB | 32 | 15 ms in all |
| São Paulo, 1,500 m above the ground | 38 | 5.0 MB | 62 | 36 ms in all |
| São Paulo, cruising at 10 km, 30 s | 2 | 0.4 MB | 2 | 4 ms in all |
| Chambéry, Schiphol (orthophoto) | 0 | 0 | 0 | — |

With zoom 14 as the source the same Lagos view read 37 tiles and 3.7 MB.
`npm run test:roads -- --live` gives the per-tile figures: decoding 1 to 23
ms (São Paulo: 4,226 lines), painting one or two milliseconds a canvas.
Between the same two frames with `?roads=0` and without, 11.9 % of the
ground pixels at Lagos change by more than 8/255 and 6.9 % at Nairobi.
`scripts/shot.mjs` prints the `wegen` line these come from, and
`__fly.roads.state` holds it.

Not done, and where it would go next:

- No lane markings and no bridges standing up; a flyover is a line on the
  ground. Rivers and railways of the same tile: rail is drawn, water is not.
- A road that Sentinel does show (a motorway is two or three pixels of it)
  is drawn over itself, a few metres off where the two disagree.
- Not measured on a tablet. The layer is textures only and most tiles of
  the world carry none (docs/streets.md, "Empty road tiles"), but a city view holds 60 to 150
  canvases of 1 MB each until the globe lets them go, the same as an
  orthophoto country does.
- The service worker does not keep these tiles (`public/sw.js` lists hosts);
  the browser's own cache does, for as long as OpenFreeMap's headers allow.

## The aeroplane at the holding point is its airline's (25 December 2026)

The field's traffic comes out of a timetable, so what taxis past is KLM at
Schiphol one time in three and Vueling at Barcelona nearly four in ten — and
it was painted in one of eight schemes that belong to nobody, picked by a hash
of the airline code. The radio said "KLM 1234" and the paint could be orange.

**Colours, not liveries.** An airline is recognised across an apron by the
colour of its fin, of its engines, and by whether the fuselage is white.
`src/fly/livery.js` holds those for 168 airlines, by ICAO code: fuselage, fin,
engines and winglets, belly. No logos and no lettering. The 168 fly 84 % of
the world's flights as `movements.js` counts them (it was 0 %); at Heathrow
97 %, Barcelona 99 %, Denver 93 %, Haneda 88 %, Delhi 98 %, Sydney 96 %,
Dubai 87 %, Nairobi 74 %. An airline not in the list, and every light
aircraft, is drawn from the eight files as before.

**One model, repainted in the browser.** The model `scripts/build-liners.mjs`
writes has its paint in the vertices, with the list of which vertices wear
which paint beside it, so a scheme is four other colours in those bytes.
`repaint()` writes them into a copy of `fly/liners/0.glb` and touches nothing
else; `createLiveries()` keeps one blob an airline (two airlines in the same
paint share it) and answers at once: a URL, `null` for nobody's airline,
`undefined` while the base model is on its way, in which case `tower.js`
draws that aeroplane a frame later. Nothing is added to the download. A field
shows a dozen airlines or so, which is a dozen copies of 187 kB held by the
browser. Until 31 December 2026 the paint was in the file's materials; what
that cost is in `docs/loading.md`, "An apron full of aeroplanes".

**Filed under a namesake.** OpenFlights' route file names an airline by a
two-letter code and a row number, and for 26 airlines the row is a defunct
airline that once had the same letters: every Vueling flight was "Formosa
Airlines", every Gol flight "City Connexion Airlines", every Tianjin Airlines
flight "Air Foyle" — on the radio and on the map. That was 7 % of the world's
flights, and Barcelona's largest airline. `AIRLINE_FIXES` in
`scripts/build-routes.mjs` replaces the row, and the same table was applied
to `public/airports/routes.json` in place (26 airline rows changed, nothing
else), so a rebuild gives what is there now. Only the ones the routes leave no
doubt about; a few small doubtful rows remain.

`node scripts/test-liveries.mjs` (run by `npm run test:traffic`, and so by
`test:veld`) counts the shares above, checks that a repainted model has the
same geometry byte for byte and only its paint changed, and that Barcelona's
first airline is Vueling.

Not done: the aeroplanes in the sky between fields (`traffic.js`) are still
one flat model tinted by a hash. The colours are from memory of the liveries
as they were around the route table's year, not from a source; a wrong one is
one line in `livery.js`.

## Where am I (2026-12-26)

A field drawn from a hat is a runway in a landscape you have never seen. Two
things answer that, and neither fills the screen.

**A card** (`wherecard.js`) after every start and every jump: the field, the
nearest town, a big city if there is one ("7 km SE of Amiens · 114 km N of
Paris"), the region and the country. It goes away after ten seconds or on a
click.

**Names on the map** (`minimap.js`). The map used to write the code of every
field on it, at five and a half pixels on the screen, and no towns at all.
Letters are now at least ten and a half pixels. Every name asks for a place,
in order of importance: the field you are at, then the longest runways and the
largest towns. A name that would touch another is not written, and there are at
most three fields and four towns on the small map, nine and nine on the big
one, where fields are also written in full. The runways themselves are all
still drawn and can all be tapped. Because it is the largest that are in view,
zooming in brings the villages without a table of levels. The foot of the map
says the nearest town; the coordinates are its tooltip.

The towns are GeoNames' 64,000 of 5,000 people and more, in cells of ten
degrees (`public/places/`, at most 132 kB each, `scripts/build-places.py`),
read by `gazetteer.js`. Test: `scripts/test-where.mjs`.

## The ground is not a trampoline (2026-12-26)

Flying into the ground did nothing. JSBSim's undercarriage is three springs,
and a spring has no opinion about how hard it is hit. Measured in the headless
model, by taking off and holding the nose-down key:

| aeroplane | arrived at | the model made of it | and then |
|---|---|---|---|
| PC-24 | 4,500 ft/min, 211 kt, nose 14° down | 20 g | bounced and flew on |
| A320 | 7,600 ft/min, 240 kt, nose 19° down | 48 g | flew on |
| A380 | 8,700 ft/min, 228 kt, nose 21° down | 36 g | flew on |
| Concorde | 11,600 ft/min, 293 kt, nose 21° down | 33 g | flew on |

A PC-24 rolled to 66° and left there arrived at 5,200 ft/min and came off the
ground with its wings level. That is the first thing a new visitor finds out,
and the only way back to a runway afterwards was Start…, a sheet and a choice.

Now such an arrival ends the flight (`crash.js`). The page stops, and a card
says what the aeroplane was doing when it hit, one thing to do differently in
the words of whatever is in the visitor's hands (keyboard, thumb or gamepad,
the same three the take-off steps speak), and offers two buttons: **Try again
from** the place the aeroplane was last put down — the runway or the stand of
the start, or the last jump — and **Choose another field**. The first has the
focus, so Return is enough; it uses the same in-place jump as the picker, with
the brake put back on and the tower told that this is not a landing.

**What counts.** Two numbers, both generous, read on the last frame before the
wheels (or, wheels up, the belly) touch:

- the aeroplane was descending at 10 m/s or more, 2,000 ft/min. The gear of a
  transport aeroplane is certified for 600; an unflared three-degree approach
  is 600–800, a steep one 1,200. Nobody reaches 2,000 by landing badly.
- or the height above ground was closing at 20 m/s or more, averaged over the
  last quarter second: ground that came up to meet a level aeroplane. It is
  higher than the first for Courchevel's sake. Its runway climbs at 18.5 per
  cent, so flying level onto it at approach speed closes at about 10 m/s with
  no descent at all — and that is a landing here, and stays one. A valley wall
  at 230 kt closes at 60 to 80.

Either way the aeroplane has to have been ten metres clear of the ground
since it last touched it, and off it for half a second. Terrain that arrives
late can drop the ground from under a parked aeroplane, which falls after it
and lands at 3,000 ft/min from three metres up; that is not flying into
anything, and neither is a bounce.

What the model's springs made of it is deliberately not the measure: the same
3,000 ft/min is 14 g in the PC-24 and 6 g in the A380.

**What is kept.** `npm run test:crash` flies it in Node with the page's own
flight-model class, for all four aeroplanes: twelve approaches each with the
nose held somewhere between +12° and −15° and left there, at two power
settings, and for every one the watch has to agree with what the test itself
saw arrive (48 approaches, none wrong; a PC-24 with the nose held 9° down
arrives at 1,800 ft/min and 6 g and keeps its landing). Also: an abandoned
take-off roll, wheels skipping on the roll, unflared arrivals at 200 to
1,600 ft/min, both Courchevel landings, the same dive at 15 frames a second
and at 4× time, a jump between two frames, the ground dropping 15 m from
under a parked aeroplane — and that the aeroplane put back
on the runway after a 20 g arrival stands still and then flies.
`npm run test:crash:page` does the page's half in a browser, at a desk and on
a phone held sideways: the card, its words, the buttons' size, Return, and
where the aeroplane is afterwards.

**Not done.** Running off the end of a runway into a hillside on the wheels,
a wingtip or an engine on the ground, a building, another aeroplane, and
water: none of them is an arrival from the air and none ends the flight. The
point-mass model (`?fdm=simple`) is left alone. A gamepad cannot press the
card's buttons.

## Brussels to Charleroi (2026-12-26)

One flight by Joris, five things.

**The taxi juddered.** Three causes that could be found without his machine.
Frames were split into whole steps of the flight model and the rest was
rounded away, so between 18 and 35 ms a frame a steady roll was drawn up to a
fifth too fast or too slow; the time left over is now owed to the next frame
and drawn on (`pace.js`, `test-soepel.mjs`). The nearest town was worked out
afresh every second over a few thousand towns; now only after 400 m. And off
the drawn pavement the ground was read as the highest of four samples, which
is a staircase; on the wheels it is read as a slope. What is left is the
frame rate itself, and the flight log now has it: every heartbeat carries
`ms`, `ms95`, `msMax`, `hitches` and the level of the air.

**The tower followed the wrong field.** Off from Brussels with a plan to
Charleroi, the button asked Brussels for the landing. `station.js` decides
now: on the wheels the field you are on, in the air the one your plan ends at
from nine kilometres out, and one you pick yourself (the button under the
radio, or shift+Y) before either. The call button names the field.

**The voices** are drawn from the good ones the machine has, not from every
voice that calls itself English; macOS ships two dozen that are jokes. The
pitch is hardly bent any more.

**The line goes to the centreline** (`arrival.js`). Once the runway in use at
the destination is known, the plan ends in a JOIN fix at nine miles, a FINAL
fix at five and the threshold, with a BASE and a DOWNWIND when you come from
the other side. Each has the height a three degree path has there, or a
thousand feet above the ground if that is higher. They are worked out from the
runway: the published names are not in any free worldwide list. The autopilot
flies them and holds the height it has. `?arrival=0` is the straight line.

## Cars on the roads (2026-12-26)

`cartiles.js` reads the roads (motorway to minor) out of the zoom-13
OpenFreeMap tile the street lamps already use, off the main thread, and cuts
them into 90 m pieces laid on the terrain. `cars.js` draws one instance per
place a car can be; the vertex shader works out from the clock which car is
passing and where, so nothing is moved from JavaScript. Eight tiles of at
most 7,000 places on a desktop, three of 2,500 on a touch screen, one draw
call each, none above 1,800 m. How many are out follows the local hour,
lorries keep to the outer lane, and Britain, Japan and the rest drive on the
left (boxes, so a border strip can be wrong). After dark they are head and
tail lamps. Cars do not stop at junctions and do not avoid each other, and a
road in the tile can lie a few metres off the photograph. `?cars=0` leaves
them out. Frame cost on a real graphics card is not measured.

## From one frequency to the next (2026-12-26)

`desks.js` decides who you are talking to: Ground, Tower, Departure, the
Approach of the field the plan ends at, its Tower, its Ground. Each says
"contact ... on ..."; the button under the radio (or Y) reads it back,
changes over and makes the first call there. A hand-off you leave alone is
said once more after forty seconds and then stays on the button. The tower
clears you to land only when you are on its frequency, and you hear the other
traffic only on the frequency it is on. The numbers are OurAirports' (public
domain, `scripts/build-frequencies.mjs`, 3,205 fields); a field without a
ground or departure frequency skips that step. There is no area control
between departure and approach, and fields without a tower are not modelled.

## The film of the flight (2026-12-26)

The flight is kept as a track in memory, ten samples a second below 600 m
and four above, and never leaves the browser. `highlights.js` picks the
moments: the busiest part of the taxi, the take-off, the steepest turn (or
the highest point), final, the landing, the taxi in. `film.js` plays them
with a camera beside the runway or one flying along, a title before each, and
the screen black until the ground at the next place is in. The offer appears
when you stand still after a landing. "Save as video" plays it once more and
records the canvas (mp4 where the browser can, else webm), without titles
and without sound. The weather, the light and the other traffic are those of
the moment you watch it, not of the flight; the flaps of the model do not move,
and its undercarriage is out or away with nothing in between.

## Slovenia, France overseas, and houses on a slope (2026-12-27)

Slovenia is drawn from the national 25 cm photograph through the Forest
Service, because the survey's own server answers 503. France's islands and
Guiana come from the same IGN service as the mainland, one layer per box in
`OVERSEAS_BOXES` (`outlines.js`); the sheet of Saint Martin includes the Dutch
half, so Princess Juliana is on it. Every runway field in those boxes answered
a photograph at zoom 17.

Saint-Barthélemy showed a mistake that every hill town had. A streamed
building stood on ground read off a lattice of 300 m, and its walls ran down to
the lowest corner of the square; in a hollow between posts that made a villa a
tower of ten floors. Where a square falls more than 8 m the ground is now asked
at each building, and the walls go down by `wallDepth`, at most 13.5 m. Flat
country is as it was. The skyline beyond the far ring still uses the lattice.

## Grass for the PC-24 (2026-12-27)

The PC-24 is built for unpaved runways and the dice kept them from it. `unpaved`
in `fleet.js` now lets soft runways into its sharp die, and `minRunwayFt` went
from 3,280 to 2,750 so that Bovec's 850 m counts. Rolled 400 times, a fifth was
grass. The world die stays paved: a mown strip cannot be seen on ten-metre
ground. Fields with a number of OurAirports' own (FR-0349) are left out,
because some of their lines lie in the next meadow.

Grass is also grass to the wheels. `softUnder` (`airports.js`) says twice a
second what is below, and `setSoft` (`jsbsim.js`) changes JSBSim's friction.
At Bovec's height with rolling 0.05 and braking 0.30 the PC-24 rotates after
382 m instead of 355, and stops from 102 knots in 571 m instead of 392. Wet or
long grass is not modelled, nor is running off a paved runway onto the verge.

## Fuerteventura: a threshold, a stick and an aeroplane (2026-12-28)

Joris flew the PC-24 from Lanzarote to Fuerteventura and came back with four
things.

**You could not see where landing was allowed.** Runway 01 has a threshold
displaced by 1,001 m. OpenStreetMap draws that part as a separate way
(`runway=displaced_threshold`, no `ref`), and every way was painted as its own
runway, so piano keys stood at both ends of each piece. `paintLines` in
`paving.js` now paints a runway once over all its pieces: arrows, arrowheads
and a line up to the threshold, keys and number after it.

**The stick sprang back.** Letting go of the roll key levelled the wings within
three seconds. A bank up to 33° now stays when you let go, as in an aeroplane
that is in trim; under 3° it levels, over 33° it comes back to 33°. A bank left
by the autopilot, by tilting a tablet or by the ground still levels itself. The
rudder key ramps in the air, and a yaw damper stops the nose from swinging back
past the middle. `npm run test:stuur`.

**Buildings on the taxiway.** See `docs/buildings.md`.

**The aeroplane itself.** The PC-24 seen from outside is now a model,
`public/fly/own/pc24.glb` (34,399 triangles, 1.5 MB), written by
`node scripts/build-pc24.mjs` (about a minute) from an outline measured off a
side photograph. It is fetched the first time you look from outside; until then,
and for the A320, the A380 and Concorde, the plates in `aircraft.js` stand
there. Ailerons, elevators, rudder, flaps, airbrakes, fans, wheels and the gear
on its way in or out move with the flight model. The shadow is a picture of its
outline (`pc24-shadow.png`) laid where the sun throws it; it fades with height
and under cloud.

The nosewheel ran inside the runway for three reasons, all fixed:

- the legs had one length, so braking pushed the wheel down: each leg now gives
  way to the ground (`strutPush`);
- the wheels roll on a smoothed runway and the drawn one is not smooth: 0.6 m
  lower under the wheels and 1.2 m further on at Le Bourget 07. Below 25 m
  everything you see, the eye in the cockpit included, moves onto the drawn
  ground (`createStance`);
- the flight model stands level on a sloping runway: 7 cm at the nosewheel on
  1.1 %. The legs take that up, to 40 cm. On a steep strip that is not enough.

`npm run test:own`. Photographed in SwiftShader at Le Bourget and
Fuerteventura; not seen on a real graphics card.

## The ground is asked for again (2026-12-28)

All terrain comes from one server that is not ours, and every request to it
was made once. One dropped request for its list of tiles (`layer.json`) was a
page that said "Could not load the flight" until it was reloaded. A dropped
tile of the globe was written off for as long as that ground stayed loaded,
and with a root tile that is half the world. The tile under the start is asked
for twice; with both gone the aeroplane was put at another field's height.

`terrainretry.js` asks again, after 0.4, 1.2, 3.6, 10, 20 and then every 30 s.
The globe's own tiles for as long as they are in view; a height somebody waits
for four times, some five seconds. A start waits for the server up to about
four minutes and says so on the loading line. A jump in flight does not: it
says there is no ground height there yet and leaves you where you were. A
refusal (404, 403) is an answer and is not asked again, and a tile that fails
five times while others arrive is let go, as before.

`npm run test:terrein:opnieuw` is the arithmetic, in node. `npm run
test:terrein:start` spoils the requests in a real browser, eight ways.

## Approach lights only where a runway has them (2026-12-28)

Every lit runway in the index (10,253 of 34,829) was given the full system in
front of its threshold: 900 m of centreline, a crossbar and the sequenced
flashers. A 1,100 m club strip at night had a strobe running in across the
fields, as at Frankfurt. Checked against the FAA's NASR runway file (cycle of
26 November 2026, public domain), which records the approach lighting at every
US runway end: of 11,804 ends of lit runways, 13 % have any approach lights,
so drawing them everywhere was wrong at 87 % of them.

| lit runway end      | ends  | with approach lights |
|---------------------|------:|---------------------:|
| paved, < 1,200 m    | 3,116 | 0.2 % |
| paved, 1,200–1,500  | 2,064 | 1.6 % |
| paved, 1,500–1,800  | 2,342 | 9 %   |
| paved, 1,800–2,400  | 1,622 | 30 %  |
| paved, ≥ 2,400      | 1,292 | 61 %  |
| unpaved             | 1,368 | 0.9 % |

Now the system (and its flashers) is drawn only on a paved runway of 1,800 m
or more, ICAO's code 4 (`hasApproachLights` in `runwaylamps.js`). Right at 84 %
of the US ends instead of 13 %. Over the whole index 4,509 lit runways keep a
system and 5,744 keep only their edge lights and the green and red bars.
Schiphol, Brussels, Chambéry and Fuerteventura are as before; Le Mans (LFQM,
1,400 m) and Essen/Mülheim (EDLE, 1,553 m) lose theirs. What it still gets
wrong: long runways with a system at one end only (most of them in the US),
and the shorter runway that does have one (in the US one end in eleven of 1,500–1,800 m).
The index has no ILS data; nothing open and worldwide does. `npm run test:lights`.

## Taxiway lamps that no longer outshine the runway (2026-12-28)

At night on final the taxiways were a carpet of blue discs (seen at Chambéry,
Nice and Schiphol). A taxiway edge lamp is a couple of candelas behind a blue
filter and a runway edge lamp on the approach is thousands, but
`nightscape.js` drew the blue lamps 4 px, doubled within 200 m and only back
to 4 px at 4 km: 7.2 px at 1 km, against 7.0 px for the runway's own edge lamp
(`lights.js`). They also stayed fully opaque out to 4.6 km, and through dusk
they kept their full size while the runway's lamps shrank.

Now (`taxiLamp` in `nightscape.js`) a taxiway lamp is as before inside 100 m,
which is where you taxi past it (8 px edge, 6 px centreline). It shrinks to
0.6 of its size by 1.2 km, fades from 800 m out to nothing at its 7 km range
(fog still cuts that range as before), and shrinks through dusk by the same
`DAY_SIZE` as the runway lamps. Stop bars, masts, terminals and streets are
unchanged.

`node scripts/measure-taxilamps.mjs` lays the lamps from the baked files,
projects them onto a 1280 × 800 cockpit picture (75° field of view, 3° glide
path, 4° nose down) and adds up area × opacity, for the taxiways and for the
runway being landed on. Taxiway light divided by runway light:

| final            | night before → after | dusk (sun −2°) before → after |
|------------------|----------------------|-------------------------------|
| EHAM 18C, 0.5 NM | 14.83 → 2.35         | 9.64 → 1.07                   |
| EHAM 27, 0.5 NM  | 16.89 → 2.43         | 10.98 → 1.11                  |
| EHAM 06, 2 NM    | 3.25 → 0.45          | 2.11 → 0.20                   |
| LFMN 04R, 0.5 NM | 9.13 → 1.25          | 5.93 → 0.57                   |
| LFLB 18, 0.5 NM  | 1.85 → 0.24          | 1.20 → 0.11                   |
| KJFK 31L, 0.5 NM | 9.04 → 1.29         | 5.88 → 0.59                   |
| LSGG 22, 0.5 NM  | 4.91 → 0.76          | 3.19 → 0.34                   |

An edge lamp at 50 m / 1 km / 3 km: 8.0 / 7.2 / 5.1 px before, 8.0 / 3.4 /
2.4 px now. `npm run test:night` checks it. Not seen on a screen yet: the
numbers say the runway is now the brightest thing in the picture at every
field except the half mile at the biggest few; the constants are
`TAXI_FAR_SCALE` and `TAXI_DIM_FROM_M`.

The lamps also follow a real dusk now. They were redrawn when the night factor
had moved 0.02 since the last frame, which a real dusk never does, so a field
laid at the start of dusk stayed as faint as it was laid all night. It is
compared with what was last drawn.

## Landing the other way round (2026-12-28)

Turn final for the far end of the runway the tower is using (05 when
everybody lands on 23) and the approach in `main.js` already switched its
lights and PAPI to the end you are lined up for. The tower did not: the field
(`aerodrome.js`) only looked for you on final for *its* end, so it saw nobody.
It lined departures up and took off towards you, landed its arrivals into
you, and the tower said nothing at all — no clearance, no go-around — while
the radio line still read "Join final, runway 23".

Now the field knows the far ends of its runways (`ends`, from
`approachEnds()`), and you on final for one of them are `against`:

- no departure lines up towards you once you are within 21 km, and one
  already lined up goes only while you are more than 16 km out;
- from 9 km, on the tower's frequency, the tower asks `against()` whether
  anybody is on the runway, climbing out towards you, or due over the fence
  from 90 s before you to 120 s after. Nobody: "runway 05, cleared to land",
  and the arrivals behind are held and slotted after you (one that still
  arrives in time goes round with a right turn, not along the runway into
  you). Somebody: "negative, runway 23 in use, traffic on 3 mile final runway
  23, go around and join final runway 23", and the line reads "Go around:
  runway 23 in use".

Measured with `node scripts/test-aerodrome.mjs` on the drawn field, twenty
approaches from 20 km on a 3° path, counted inside 9 km:

| | 6 movements/h | 36 movements/h |
|---|---|---|
| before: runs with traffic within 2.4 km and 150 m of you | 3 of 20 | 5 of 20 |
| before: runs with somebody on the runway as you come down | 4 of 20 | 14 of 20 |
| before: what the tower said | nothing | nothing |
| now: given the runway | 14 of 20 | 1 of 20 |
| now, given it: traffic within 2.4 km / runway taken | 0 / 0 | 0 / 0 |

Of parallel runways the one whose centreline you are nearest to counts: on
final for one that is not in use you are not taken for the one beside it. A
flight that begins on short final for the far end has the runway cleared for it
(`makeRoom`), as on the normal end.

A busy field nearly always sends you round, as a real one would. A strip
without a tower (`quiet`) still says nothing; its departures do wait for you.

## On final by your own way (2026-12-28)

On Joris' flight from Lanzarote to Fuerteventura the line on the map still
pointed back to "DOWNWIND 01" on short final. The way in (`arrival.js`) had
been plotted from north of the field: downwind, base, join, final. Flown by
hand in a tight circuit and turned in at three kilometres, none of those four
fixes was ever reached, and none counted as passed — only a fix *on* the
centreline could be passed by being beyond it, and the downwind came first.
So the line went six kilometres to the side, and NAV, pressed there, either
turned for the downwind or, with the leg drawn from where the plan was
plotted, said "plan complete" and let go.

Now an aeroplane that comes onto final inside the join — within 300 m plus
eight degrees of the extended centreline, heading within 30° of the runway —
has every fix behind it that is not on the centreline ahead of it, and the
leg to what is left starts at the last of those (`plan.approach`). Plotted
while already on final, as when NAV is switched on 12 km out at 3,000 ft, the
way round by base is meant and is still flown: it only counts once the
aeroplane has been out of that cone since the plot. Pointing elsewhere is not
enough: NAV's own turn onto the way round can pass through the runway's
heading, and in 544 of 3,564 simulated starts close in that cut it short; 24
are left, which drift out of the cone and turn back through it. The same when
the last waypoint before the field lies on final.

`node scripts/test-arrival.mjs` (in `test:veld`), the GCFV circuit: before,
four fixes still ahead on short final; now none, "On final, runway 01", and
NAV steers within 5° of the runway. Turned in at 12 km only FINAL is left,
and 400 m right of the line NAV steers back towards it. On the downwind, on
a base leg across the centreline and three kilometres beside it nothing is
skipped. `node scripts/test-descent.mjs`: every case still passes for all
four aircraft, the "inside" go-round included.

## 250 knots below ten thousand feet (2026-12-28)

Other people's aeroplanes in the sky (`traffic.js`, the Traffic button) flew
each route at one speed, its length over its duration, from the first metre
to the last. The duration has a quarter of an hour added for the climb and
the descent, so that speed is not the cruise either: it is the average of a
whole trip, and it was flown at 6,000 ft fifty kilometres from the runway as
much as at FL370. The profile is below 10,000 ft for the first 35 km of a
climb and the last 58 km of a descent (from and to a field at the sea), and
the field's own last 26 km (`terminal.js`) is flown on its own, so 25 to 58
km out a descending jet was the sky's, low, and fast.

Every third route of the table at 09:00 and 15:00 UTC, each jet's speed
measured from where it is drawn now and ten seconds later:

```
                          before            after
below 10,000 ft           median 362 kt     median 250 kt
                          87 % over 260     none over 251
above                     median 417 kt     median 430 kt, fastest 475
```

`movements.js` now flies that stretch at 250 kt and lets the cruise make up
the time (`paceOf`, `progressAt`, `secondsAt`, `speedAt`), so the duration is
the same to the second: the timetable lands when it did, and as many are in
the air at once. Near a busy field more of them are now low and close, because
they take longer over the last 58 km: own flights within 80 km of Schiphol,
06:00 to 20:00 UTC every two minutes, 2.62 → 2.97 on average, 0.82 → 1.28 of
them below 10,000 ft (Paris CDG 3.46 → 3.80, 1.13 → 1.56). Routes the table
already flies at 250 kt or less on average (short hops, propellers) are one
speed as before. The field takes the aeroplane over at the sky's own speed
there, which is now 250 kt rather than the trip's average, and slows it to
the approach from that: the join is 1.3 m apart at most (was 2.4) and the
same speed to 0.1 m/s.

On 2026-12-31 the step at 10,000 ft became two minutes of steady
acceleration on the way up and two minutes of braking on the way down,
both above 10,000 ft. Each takes at most a quarter of the time above
the limit. Together they cover as much ground as two minutes at 250 kt
and two at cruise on a long flight, so the cruise can still be worked
out once per route. The fastest cruise went from 475.2 to 475.6 kt.

Of 80,332 changes at least 26 km from the fields, 71,223 used to change
speed by over 100 kt in a second. Now none do. `npm run test:traffic`
measures the speed from distance flown over successive seconds through
both transitions on every route. The largest change is 1.88 kt.

## Light aircraft at fields that have airlines (2026-12-28)

A field had light aircraft only when the route table had nothing for it. One
airline route took them all away, so of the 2,650 fields with a route 1,183
had fewer movements a day than a paved strip with none (24), and Teterboro,
one of the busiest business fields there is, had seven a day.

The FAA's Terminal Area Forecast (taf.faa.gov, public domain) counts airline
and light movements apart for every American airport. Its 2019 figures for
the 324 that are in the route table, by what `movements.js` has for their
airlines; light is itinerant plus local general aviation, the median:

| airline movements a day here | airports | light aircraft a day (FAA) |
|---|---|---|
| none, runway of 6,000 ft or more | 466 | 58 |
| 5–10 | 64 | 53 |
| 10–20 | 55 | 57 |
| 20–40 | 53 | 56 |
| 40–80 | 42 | 83 |
| 80–160 | 33 | 87 |
| 160–320 | 22 | 57 |
| 320–640 | 20 | 96 |
| 640–1,280 | 14 | 31 |
| more | 11 | 40 |

So the airlines do not push them out until the field is a hub. `fieldTraffic`
now gives a field with airlines the light aircraft it would have without
(10, 24 or 40 a day), falling to 0.6 of that between 500 and 800 airline
movements a day. Half of them have a propeller and half are business jets,
because about half of the FAA's are local flights; towards a hub it is only
the jets. Two things are a judgement and not a measurement: outside a list of
countries with flying clubs (`CLUBS`) a field with airlines gets 0.15 of it,
and the levels of 10, 24 and 40 are the ones that were there, about 0.7 of
the American median for a long runway.

`tower.js` run as it is, on the real taxiways and flat ground, from 14:00
local for an hour, one draw of the dice:

| | moved before | after |
|---|---|---|
| Teterboro | 0 | 3, all light |
| Santa Barbara | 1 | 5, all light |
| Groningen | 2 | 7: 2 airliners, 5 light |
| Rotterdam | 9 | 12: 7 airliners, 5 light |
| Parma | 2 | 7: 1 airliner, 6 light |
| Lilongwe | 2 | 3, all light |

Up to three stand outside, and they get a stand too small for an airliner
where the map has one. They keep to daylight, so the night is as it was.
`npm run test:traffic` checks the level against every 27th of the FAA's
airports, and flies six hours of both kinds on one runway. Busy business
fields are still far short: Teterboro really has about 480 a day and has 47
here, because one figure per kind of field knows nothing about New York.

## Light aircraft as the FAA counts them (30 December 2026)

A field's light aircraft were one figure per kind of field, the same all over
the world: 10 movements a day on grass, 24 on a paved runway, 40 on a long
one. Fields of a kind are nothing alike. The FAA's Terminal Area Forecast
(taf.faa.gov, public domain) has the count for 3,319 American airports;
against the 3,007 of them the index has under their own code, for 2024
(general aviation itinerant and local, and air taxi where no airline flies):

| kind of field here | airports | the rule | counted a day: 10th, 25th, 50th, 75th, 90th percentile | rule out by more than a factor two |
|---|---|---|---|---|
| grass | 85 | 10 | 0, 1, 3, 6, 15 | 79 % |
| paved, under 6,000 ft | 2,057 | 24 | 6, 13, 27, 62, 125 | 55 % |
| long, no airline | 542 | 40 | 12, 29, 66, 136, 262 | 61 % |
| long, with airlines | 288 | 40 | 18, 36, 65, 117, 193 | 52 % |

The middle is right and nearly everything else is not: the rule flew 42 % of
what is really flown there in a day (83,600 of 201,000 movements), 679 fields
had a third of their traffic or less, and the 212 fields with more than 200
light movements a day, which are the ones anybody has heard of, all had 24 or
40. Van Nuys 40 against 904, Palo Alto 24 against 410, Montgomery-Gibbs 24
against 1,021, Teterboro 40 against 473.

And what flew was the wrong aeroplane. On a long runway without airlines
every light aircraft was a business jet, and beside airlines half of them.
Of the aeroplanes based at those airports (single, multi and jet) the jets are:

| long runway, airline movements a day here | airports | jets among the based aeroplanes, mean |
|---|---|---|
| none | 515 | 8 % |
| up to 40 | 147 | 13 % |
| 40–160 | 71 | 24 % |
| 160–500 | 33 | 54 % |
| 500–800 | 9 | 61 % |
| more | 12 | 77 % |

On a runway under 6,000 ft it is 2 %, on grass none.

What is done:

- `scripts/build-lightcounts.mjs` reads the FAA's download (a zip of
  spreadsheets; no dependency, the zip and the XML are read with `zlib`) and
  writes `public/airports/lightcounts.json`: 3,248 fields, 55 kB, 19 kB
  compressed, each with its general aviation movements a day, its air taxi
  movements a day and the jets among its based aeroplanes in per cent. A
  field is matched by its code and has to lie within 5 km of where the index
  has it; 241 more are found by their place alone (within 1.5 km), 71 are
  not in the index.
- `tower.js` fetches it with the frequencies, when a field is first opened,
  and hands the field's row to `fieldTraffic` (`movements.js`). With a row
  the light movements are the count; without one, or without the file, the
  field is flown by the rule as before.
- Air taxi is two things in the FAA's books: at Teterboro the business jets
  for hire (273 a day), at a hub the regional airlines, which the route table
  flies already. So only what is left of it over the airline movements here
  is light: Teterboro 207 + 266, LaGuardia 15 + 0.
- `jetShare` is the jets among the based aeroplanes where that is counted
  (seven in ten of the air taxi counted as jets), and where it is not, the
  table above as a line: a tenth on a long runway without airlines, rising to
  all of them at 1,000 airline movements a day; none on a shorter runway.
  That line is the rule for the whole world, so a long runway anywhere is
  now mostly propellers. No jets at all, counted or not, where there is no
  paved runway of 3,000 ft: Lake Hood's gravel has some on its books.
- A row without a single movement (44 fields, Offutt and March among them) is
  a field nobody reported, not an empty one, and is flown by the rule.
- `lightOutside`, how many stand in the open, was three at every field. Now
  one for every four movements a day, thirty at most (the FAA's fields have a
  median of 20 aeroplanes based where 27 movements a day are flown, and about
  a third stand outside): three on grass, six on a paved runway, ten on a
  long one, thirty at Van Nuys. Beside airliners no more than the field has
  stands too small for an airliner (`ownStand` in `aerodrome.js`), or the
  three there were, so that they do not fill the gates.

What that asks of the field and what the field does are two numbers. At noon
the rule asked Van Nuys for 4.4 movements an hour and the count asks for 99.
Flown for six hours on the drawn field of `test-traffic.mjs`, one runway and
thirty small stands, half of them jets:

| asked an hour | landings an hour | take-offs an hour | sent round | two on the runway |
|---|---|---|---|---|
| 4.4 (Van Nuys before) | 2.5 | 1.8 | 0 | 0 s |
| 24 | 8.7 | 7.3 | 0 | 0 s |
| 44 | 10.7 | 9.7 | 1 | 0 s |
| 64 | 11.5 | 10.3 | 0 | 0 s |
| 2.6, on 745 m (Palo Alto before) | 1.5 | 1.0 | 0 | 0 s |
| 24, on 745 m | 8.8 | 6.5 | 0 | 0 s |

About twenty an hour is all one runway does with light aircraft however many
are asked for, because each lands, leaves the runway and parks, and whoever
waits to go is given two hundred seconds behind every landing, the gap an
airliner needs. And asking for more than it does has a price. Sixteen draws of
four hours each, three in ten of them jets, counting the seconds two were
within 300 m of each other and 100 m in height:

| asked an hour | movements in 64 hours | within 300 m |
|---|---|---|
| 10 | 607 | never |
| 16 | 903 | never |
| 24 | 1,094 | never |
| 44 | 1,265 | once, 9 s, a jet climbing out behind a Cessna, 75 m |

So `perHour` asks for 24 light aircraft an hour at most (`MOST_LIGHT`), on
top of the airliners. A busy field goes from an aeroplane every quarter of an
hour to one every three or four minutes, and stops there. The real Van Nuys
does a hundred, most of it circuits. That is the next thing: touch-and-go, and
a shorter gap between two light aircraft.

Not looked at in a picture. `node scripts/test-traffic.mjs` (in `test:veld`)
checks the file, the fields named above, the hub, and that a field without a
count is flown as it was.

## Taxiways and aprons when Overpass does not answer (28 December 2026)

An airport without a baked file has its taxiways and aprons from Overpass, a
free and shared service. When that was busy the page asked for up to fifty
seconds, tried once more two minutes later at best, and until then the field
was a runway with nothing beside it. Twelve random fields with an ICAO code
and a paved runway of more than 6,000 ft were put on the list; seven were
asked before the time ran out: four answers in 0.8 to 1.1 s, and three
failures after 11.5, 11.6 and 50.0 s. (One server's afternoon, and partly
that server's own quota: a sample, not a rate.)

The same OpenStreetMap lines are in the vector tiles the roads and trees come
from, and those answered for all seven in 0.08 to 0.32 s. So
`pavingtiles.js` reads the `aeroway` layer at zoom 14 and gives it back in
Overpass's form. It is asked when Overpass has failed, or has not answered
after three seconds; a late answer of Overpass still replaces it, and it is
not kept in IndexedDB, so the next visit asks Overpass again. A field that
Overpass answers in time asks no extra tiles. `state.from` says `tiles`.

Held against the baked files, which are Overpass's own answers:

| field | taxiway centrelines, Overpass | tiles | aprons, Overpass | tiles |
|-------|-------------------------------|-------|------------------|-------|
| EDDF  | 115.9 km | 115.9 km | 163 ha | 163 ha |
| LSZH  | 46.0 km  | 46.0 km  | 30 ha  | 60 ha  |
| EHAM  | 90.6 km  | 91.5 km  | 128 ha | 139 ha |
| KLAX  | 70.2 km  | 66.6 km  | 176 ha | 179 ha |
| KJFK  | 76.1 km  | 60.5 km  | 281 ha | 281 ha |
| VIDP  | 102.1 km | 126.6 km | 199 ha | 199 ha |

What differs: tiles have no `taxilane` (15.7 km at Kennedy), no surface and
no taxiway width; of an apron in several parts our conversion of Overpass
kept the first only (Zürich; put right on 30 December, see "The whole apron"
at the end). The tiles turn a closed taxiway into a surface,
whether it is a loop round grass or the outline of the asphalt; `SLAB_M` tells
them apart by average width, and at Delhi, where nearly all of it is
outlines, a fifth of the length is still an outline drawn as a line. A
runway without a name that is not in line with a named one is left out,
because a tile does not say whether it is grass: at Innsbruck that is the
gliders' strip. For the same reason a field without a paved runway in the
index gets nothing from the tiles (at four of 15 such fields asked, a
runway the index has as grass, gravel or unknown would have become asphalt), and at a field with grass as well as
asphalt a runway whose name the index does not know is left out. The runways that stay are the same pieces at the same length.

What it does not do: the taxi route, the stands and the tower's traffic
(`ground.js`) need the joined nodes and the stands, which tiles do not have.
(Since 29 December they have a stand-in of their own: the next section.)

## Taxi routes, stands and ground traffic when Overpass does not answer (29 December 2026)

Everything that moves on the ground hangs on one Overpass answer
(`groundAt` in `ground.js`): the aeroplanes that park and taxi at the field
you are at, the Taxi button, a start at a stand, the lines on the map. With no
answer `createAerodrome` gets no graph and "flies only": aeroplanes appear on
the runway and vanish from it, and the apron is empty.

Asked from here on 29 December, one question per field: FALE 1.3 s, SBRF
0.9 s, LTFM 8.2 s, EDDM 1.5 s, HKJK 1.1 s; VHHH and KDEN refused after
11.6 s, NZAA silent for the full 50 s. Three of eight with nothing, the same
share as the paving saw the day before. (One afternoon, a sample.)

`groundtiles.js` reads the same tiles as the paving stand-in, 4.5 km round
the point (at most 49 tiles, so less near the poles: 3.2 km at 64° N), and
makes Overpass's answer out of them:

- **Junctions.** A tile has lines and no shared nodes. Two lines that cross
  get a node at the crossing; a line that ends within 2.5 m of another one
  ends on it; two points within 1.5 m are one (each tile rounds to 0.6 m in
  its own way). On an aerodrome nothing bridges anything an aeroplane rolls
  on, so a crossing is a junction.
- **Stands.** A tile has gates, as points, and no parking positions. A gate
  is the door in the terminal; the aeroplane stops in front of it. So a gate
  becomes a parking position 28 m from the door towards the nearest taxiway,
  drawn as the short line OpenStreetMap draws, which also gives the way out.
  That taxiway gets a node straight in front of the gate. `ground.js` and
  `aerodrome.js` go by nodes, and a tile keeps none on a straight stretch:
  without it 8 of Atlanta's 201 stands faced the terminal, and 127 had no
  node within the 130 m the traffic looks for one (now 0 and 1).
  A gate with no taxiway within 500 m, or one within 25 m of it, stays a point.
- **Not there:** holding points, the lanes between stands at fields that tag
  them `taxilane`, and stands that have no gate (remote stands, cargo,
  light-aircraft aprons). `aerodrome.js` already holds short of a runway
  without a mapped holding point and crosses an apron in a straight line;
  where a tile has no gate at all it parks at the ends of the taxiways, as it
  does for a small field Overpass has no stands for.

Asked of the real tiles, with Overpass switched off:

| field | time | taxiways | stands | one net | stands the traffic can use | with Overpass |
|-------|------|----------|--------|---------|----------------------------|---------------|
| EDDM  | 1.4 s | 606 | 165 | 100 % | 39 | 58 (of 239) |
| KDEN  | 0.6 s | 391 | 177 | 100 % | 51 | 36 (of 263) |
| HKJK  | 0.1 s | 68  | 27  | 100 % | 14 | 51 (of 62)  |
| SBRF  | 0.1 s | 72  | 25  | 100 % | 17 | 29 (of 89)  |
| VHHH  | 0.7 s | 645 | 90  | 100 % | 13 | no answer   |
| NZAA  | 0.2 s | 148 | 57  | 100 % | 27 | no answer   |
| EHAM  | 0.8 s | 488 | 140 | 100 % | 48 | no answer   |
| FALE  | 0.1 s | 45  | 18  | 99 %  | 16 | no answer   |
| LFLB  | 0.1 s | 33  | 0   | 100 % | (taxiway ends) | — |

"One net" is the share of the nodes in the largest connected piece. A made
stand lies a median 18 to 25 m from the nearest parking position Overpass
has (p90 29 to 77 m) at the four fields where both answered. Hong Kong's
thirteen is the departure runway being further than the tiles reach.

Who is asked when: Overpass first, always. The tiles only when it has failed
or has said nothing for ten seconds (its honest answers come in under two, or
after eight to fifty, and the second server is asked after seven), so a field Overpass answers at once costs no tile. A
late answer of Overpass is kept and shelved as before, and whoever asks next
gets it; the page swaps the map and the platform over when it has come in
(`standIn` in `main.js`), the tower keeps what it built for that visit. A
stand-in is never shelved and never "known" to the dice, and after a failure
Overpass is asked again after five minutes at the earliest. The dice, which
fetch ahead for a field nobody has chosen, ask for Overpass or nothing. The
runway check (`checkFieldRunways`) does not run on a stand-in: its box is
smaller, and a runway cut off at the edge would read as one that lies
elsewhere. `npm run test:groundtiles` (in `test:veld`).

## The mouse flies the aeroplane (2026-12-28)

"Click the picture and the mouse is the stick" was in the key legend and did
nothing. Cesium listens on the same canvas and cancels every `pointerdown`,
and a browser then sends no `mousedown`: measured, a click gave one
`pointerdown` and nothing after it. `controls.js` now listens to pointer
events, which also brings back the drag with the right button to look round.

Towards you is nose up; it was written the other way round, which nobody could
notice. A pitch or roll key takes the stick back at once and frees the pointer
(shift and an arrow is still a glance), and so do Escape, a menu, the crash
card, the film, the autopilot (P) and Free look, where a drag moves the camera.
While the autopilot holds the heading or the height a click does nothing, or a
stray one in the cruise would switch it out.
Within 4 % of the middle the mouse counts as centred: it has no spring, and a
stick a hair off centre would keep turning the aeroplane. The take-off steps and the
crash card speak of the mouse while it is flying. `npm run test:keys`, and
`npm run test:sky` clicks in a real browser.

## The start menu from the keyboard (2026-12-30)

The menu's third way in is "Or any town or airfield", and at a desk the first
thing anyone does with it is type. Measured in Chrome with real key presses
and no click (`npm run test:startmenu`, after a build), before:

- the focus was on `<body>` when the menu opened, so "paris" went nowhere
  until the box had been clicked;
- arrow-down in the box did nothing: the second row could only be had with
  the mouse, and Return took the first row without anything on the screen
  saying which row that was;
- thirty Tabs forward and thirty back left the menu three times, for the page
  behind it;
- to a screen reader the sheet was not a dialog, and the chosen aeroplane and
  start position were told by colour alone.

Now (`start.js`): with a mouse and keyboard the search box has the focus as
the menu opens, so it is type, arrow down, Return. The row Return will take is
lit and carries "Enter ↵"; the arrows move that mark and the box keeps the
focus and the caret (`aria-activedescendant`, the address-bar pattern). The
mark follows the field, not the row number, because the list is drawn up to
three times for one spelling as the index, the names and the towns land; a new
spelling starts at the top. Only a row the arrows chose is remembered: the
first version remembered the default top row as well, and "paris" kept Orly
lit under Charles de Gaulle once the names had landed. The row is lit only
while the box has the focus (on a button, Return presses that button), and
"Near me" hands the focus back to the box when its list lands. Escape empties
the box. Tab stays in the menu. The sheet is `role="dialog"` named by its heading, the aeroplane and start
position carry `aria-pressed`, the regions `aria-expanded`.

On a coarse pointer the focus goes to the sheet and not to the box, because a
focused text field raises the keyboard over half the menu, and no row is lit:
on a finger a lit first row reads as "already chosen".

The names file (200 kB) used to be asked for when the box got the focus. It
now waits for a press or a key in the box, or the focus on opening would have
put it on the line beside the engine for every visitor.

## Your own landing light on the runway (2026-12-28)

After dark the runway in front of you was black right down to the wheels:
two rows of lamps and nothing between them. Every night-landing video from a
flight deck shows something else. In the last hundred feet the landing
lights throw a pool of white onto the touchdown zone, the paint and the rubber
come up out of the dark, and that pool growing is how the flare is judged. On
the take-off roll the lit patch runs ahead of the nose; taxiing, the taxi
light makes a smaller, dimmer one.

`landinglight.js` is a post-processing pass that does what `detail.js` does
to find the ground: it reads the globe's depth, turns each pixel back into a
vector from the lamp, and multiplies the colour there. It multiplies rather
than adds, so the photograph's own paint and cracks come up instead of a
white smudge being laid over them. The arithmetic is in `landingbeam.js`:

- aimed 6° below the aeroplane's axis; full within 7° of that axis, gone at 24°;
- falling off as 1 / (1 + (d / 70 m)²), fading out from 600 m to 900 m;
- at the heart of the beam the photograph comes back to half its daylight
  value, scaled by the night factor, so it is nothing by day or under a noon
  overcast, and weaker at dusk;
- on with the gear down below 1,000 m above the ground (higher up the beam
  reaches nothing and the pass would cost for nothing), and on the ground as
  the taxi light (0.45) below 10 kt, rising to full at 30 kt;
- no pixel is lifted above what white ground is at the heart of the beam
  (56 % at night), and what is brighter already is left alone, so a blue
  taxiway edge or a red stop bar in the beam keeps its colour instead of
  running to white, and its soft edge never outshines its middle;
- from the cockpit only. Your own aeroplane, seen from outside, would take
  the light of the ground behind it, because the pass only knows the
  globe's depth.

`node scripts/test-landinglight.mjs` (part of `npm run test:detail`) works out
how much the colour is multiplied along the centreline at night (A320, centre
of gravity 3.5 m over the wheels, nose 2.5° up, 50 ft):

| ahead | 50 m | 100 m | 150 m | 200 m | 250 m | 300 m | 400 m | 500 m | 700 m | 900 m |
|-------|------|-------|-------|-------|-------|-------|-------|-------|-------|-------|
| ×     | 2.64 | 3.68  | 2.47  | 1.90  | 1.60  | 1.43  | 1.25  | 1.16  | 1.06  | 1.00  |

The runway edge (22.5 m to the side) at 100 m gets ×2.60, and the grass
150 m to the side gets ×1.00. At 500 ft the most anywhere is ×1.10: the
ground has not come up yet. Taxiing at night, 30 m ahead: ×4.16. By day it is
×1 everywhere, and the pass is switched off, so it costs nothing.
`npm run test:landinglight:sky` checks the page: the shader compiles, the
pass is on in the cockpit at night, the ground ahead reads lighter with it on
than off in the same second, the sky does not, and the chase camera has none.
Measured that way at Schiphol at 22:00 in software rendering, standing on
the runway (taxi light): the lower middle of the picture averaged 10.0 of 255
with the light off and 25.7 with it on; the sky above 15.6 and 15.2.
`?landinglight=0` turns it off.

## Side stripes on every runway (2026-12-28)

Thirty ordinary fields were drawn at random from the index, five per
continent (`node scripts/paving-survey.mjs`, seed 2026), and what they all
had in common was the paint and not the concrete: 26 of the 30 get their
taxiways and aprons from OpenStreetMap, 29 get a runway, and every paved
runway had threshold bars, numbers and a centreline, but no edges. A
paved runway has a white line down each side, its outer edge on the edge of
the asphalt (Annex 14, 5.2.7: 0.9 m from 30 m wide, 0.45 m below). Without it
a runway seen from five kilometres out ends wherever the grey of the asphalt
stops being distinguishable from the dry grass or sand beside it, which on 10
m Sentinel ground is nowhere in particular.

`sideStripes` in `paving.js` now paints them, the whole length of the
pavement, the stretch before a displaced threshold included. Everything else
on a runway already stops a metre short of the edge (`PAINT_EDGE_M`), so the
stripes touch none of it on a straight runway. At a crossing the shorter
runway's stripes stop at the longer one's pavement, which is the rule for the
less important runway's markings; a runway OpenStreetMap carries twice gets
one pair. Taxiways do not cut them. Which runways cross which is decided in
`runwayMarks`, which `pavement.js` now calls for all its white runway paint,
so the node test sees exactly what the page lays.

Measured on the 16 baked fields and the 29 surveyed ones with an Overpass
answer, through `runwayMarks`; 43 of the 45 have a paved runway:

| | before | after |
|---|---|---|
| fields with a paved runway that have side stripes | 0 of 43 | 43 of 43 |
| side stripe, total | 0 km | 459 km, 208 pieces |
| of that lying on other white paint | — | 165 m (0.04 %) |

The 165 m are the longer runway's stripe passing over a crossing runway's
own centreline or bars (Brussels, San Francisco, JFK), and a metre or two
where a 30 m bar is laid straight on an OpenStreetMap centreline with a
slight kink in it; white on white in one primitive, which the taxiway lines
already rely on (`paintRibbons`). `npm run test:paving` checks the widths,
the edges, a displaced threshold, a crossing and a bend.

Review, same day: SASQ 18/36 is mapped as a closed outline without
`area=yes`, and its stripes made a polygon that crossed itself. A line that
ends where it began now gets none, and no crossing polygon is ever painted.

What it still gets wrong. In life many short US runways for visual flying
have no side stripes, and nothing open records which; the simulator paints
the full precision set on every paved runway anyway, side stripes now
included. A runway wider than 60 m has its stripes 30 m from the centreline
in Annex 14; here they stay on the edge.

## The first climb contradicted itself (2026-12-28)

The take-off coach said "Climbing. Press G to raise the gear", and doing so lit
a red `GEAR` on the glass until 700 ft: that warning only looked at height.
Flown by a script that does exactly what the coach says, in the browser's own
flight model with full power and the nose left where it was
(`npm run test:firstclimb`):

| Seconds of red `GEAR` after a correct gear-up | PC-24 | A320 | A380 | Concorde |
| --- | --- | --- | --- | --- |
| before | 16 | 19 | 37 | 21 |
| now | 0 | 0 | 0 | 0 |

`warningsFor` in `panel.js` now leaves it out above 200 ft/min of climb. Level
or descending below 700 ft with the wheels up it lights as before.

The flaps were the other half. Every start has them out and the coach never
said so, so the first level flight at full power ended in `FLAP SPEED · 200
MAX` (50 of 90 seconds in the PC-24). There is now a fifth step, and *when* it
is asked is the whole of it. Two things were tried and thrown out in the model:

- straight after the gear: the A380 sank at 1,300 ft/min;
- "lower the nose to 10° and let the speed build" first: the A380 flew into
  the ground.

So after the gear the coach says "You are flying", steps aside, and comes back
at 80 % of the speed the flaps may be out at and above 300 m (1,000 ft). Wheels
down again, or a landing, and it goes without a word: that is an approach.
Concorde has no flaps and keeps four steps.

`F` still goes round through the bigger settings on its way to none, which in
the airliners flashes `FLAP SPEED` for a second or so.

## Propellers (2026-12-28)

Every airliner was the same twin-jet, scaled: an ATR was a jet at four fifths,
a Metroliner a jet at full size. By `movements.js` 11.2 % of the world's
flights are turboprops; at 848 of the 2,681 airline fields they are more than
half of what comes, and at 1,431 there is at least one. Nineteen of the 35
propeller types (Metroliner, Jetstream, Antonov 24, Beech 1900D, Let 410) and
the Caravan and Navajo were unknown to `kindOf` and also flew 460 kt at an
airliner's level.

- **One list**, `src/fly/airframes.js`: which IATA codes have propellers and
  how big each is against the model. `movements.js` (speed, level),
  `aerodrome.js` (approach, room on a stand), `tower.js` and `traffic.js`
  (what is drawn) all ask it; before there were three lists that disagreed.
  The spans come out within 8 % of the real ones for the nine types checked.
- **One model**, `public/fly/props/`, from `npm run build:liners`: high wing,
  two engines, six blades, T-tail, 27 m each way, 4,556 triangles, 144 kB
  (the jet has 5,786 and 183 kB). It has the jet's four paints, so
  `livery.js` repaints it in the same way and Wideroe's is green.
- **Two nodes more**: `still`, the blades, and `spin`, a see-through disc.
  Parked shows the blades, everything else the disc.
- It is fetched only when a turboprop is near.

One shape for all of them: a Saab 340 or a Beech 1900 really has its wing low,
and a Dash 7 four engines. `test-traffic.mjs` checks the list, the spans and
the wheels; `test-liveries.mjs` flies beside a turboprop and runs `tower.js`
at Bodo for half an hour, looking at the blades every ten seconds.

## Headings by the compass (2026-12-28)

The heading tape, the autopilot's HDG box, the course in the ATC list, the
bearing to the destination, the legs of the route planner and the wind (on
the glass, in the ATC panel and from the tower) were all degrees true. No
cockpit reads that way: a runway's number is its magnetic heading, and so is
what the compass says when you stand on it. In Europe the two are within a
few degrees and nobody could see it. Elsewhere:

```
on the runway     glass before   glass now
KSFO 28R          298            285
KSEA 16L          180            165
KBOS 04R          020            034
FACT 19           165            192
SBGR 10L          074            096
NZQN 05           077            052
EHAM 18R          183            181
```

Over the 30,708 ends of runways in the index with surveyed ends, the number
on the glass was more than 10 degrees from the number on the runway at 8,730
(28.4 %), and is now at 1,131 (3.7 %). What is left is rounding, and numbers
painted when magnetic north was elsewhere. (The laid-out runways are not
counted: they were put on the bearing their number gives.)

True inside, magnetic where a pilot reads, hears or types it. `compass.js`
turns the figure at the last moment; the flight model, the plan, the
approach, the choice of runway and `?hdg=` in a link are true as they were.
The variation is `magvar.js`, the World Magnetic Model that already laid the
runways out, asked again every kilometre or so (4 µs). A METAR's wind is in
degrees true and is read out magnetic, as a controller does, so it can be
held against the runway.

Next to the number stands MAG, or TRU where directions are given on true
north: Arctic Canada (the same line the runways are numbered by), Antarctica
and north of 82 degrees. Flying over that line changes the figure by up to
some tens of degrees at once; an autopilot on HDG keeps the way it was flying
and the number in its box follows. The map still has true north up.

`npm run test:compass` prints the table and the count; `npm run test:paneel`
reads the glass in the page.

## Big airports as busy as two runways can be (2026-12-28)

94 airports, with 38 % of all flights in the route table, have a busiest hour
above the 44 movements the field you are at was drawn with: Schiphol 68,
Heathrow 74, Los Angeles 124, Atlanta 141. It was the cap that held it there,
not the runways. Arrivals also came 110 s apart whether or not anybody took
off between them, which leaves no slack above about sixty.

On a landing runway that nobody takes off from, two airliners are now 80 s
apart, three miles at 140 kt, or as far as the field's own exit needs
(`close` in `aerodrome.js`): the landing roll to the exit, the taxiway until
it is clear of the runway, and 22 s. The exit matters. At Heathrow it is
clear after 100 m; at Denver, Haneda and Singapore a fast exit runs beside the
runway for 260 to 345 m, and at a flat 80 s those sent 5 to 11 an hour round.
With a light aircraft in front or behind it stays 110 s, and a field with one
runway is as it was. The most a field is asked for is `most`: 44 on one
runway, up to 64 on two. Above that the taxiways fill up.

**And the tower makes room for you.** More traffic alone made your own flight
worse, and it was not good: of 40 approaches flown to 4 hubs from 18 km, 18
met somebody still on the runway and were sent round. Now whoever would be on
it when you get there, or be on top of you before that, is turned off the
approach in time (`giveYouRoom()`; "break off approach, turn left and climb,
traffic on final"). While you wait at the hold nobody else lines up
(`wait()`). At a hub there are more aeroplanes than are drawn at once, 30 or
12 on a small screen: a parked one now counts as three times as far away, so
that is what is left out.

Real taxiways, two hours at the rate of the table's busiest hour, before → after:

```
        landings/h     take-offs/h    moving at once   sent round/h
EHAM    21.2 -> 32.0   21.8 -> 32.0   13.4 -> 20.7     0.0 -> 0.0
EGLL    22.5 -> 32.5   21.3 -> 32.0   10.1 -> 17.5     0.0 -> 0.0
KATL    22.5 -> 33.5   22.2 -> 31.5   10.2 -> 15.5     0.0 -> 0.0
LFPG    21.8 -> 32.0   22.2 -> 30.5   12.1 -> 18.0     0.0 -> 0.0
EDDF    21.8 -> 33.0   21.8 -> 31.5   11.0 -> 17.0     0.0 -> 0.0
RJTT    22.2 -> 32.0   21.7 -> 33.5   11.1 -> 17.0     0.0 -> 0.0
KSFO    21.8 -> 30.0   21.7 -> 28.0    9.5 -> 13.7     0.0 -> 0.5
KDEN    20.7 -> 26.0   19.3 -> 24.5   10.0 -> 12.1     0.2 -> 0.5

you, at EHAM, EGLL, KATL and KLAX      before     after
approaches sent round                  18 of 40   0 of 40
longest wait at the hold               389 s      114 s
```

The columns before are three seeds, after is one. Still one landing and one
departure runway: Atlanta lands on three. `npm run test:veld` flies a drawn
hub and measures the spacing, the rate and your own turn.

## One taxiway to the middle of the runway (2026-12-29)

Most small airports with an airline have one taxiway, from the apron to
somewhere along the runway, and no other. An aeroplane leaving such a field
turns towards the threshold, taxis back down the runway, turns round at the
end and takes off with all of it. Ours went from where the taxiway met the
runway. Measured on the real taxiways of eighteen such fields, both
directions of each, four hours at eight movements an hour, every aeroplane a
737 (`node scripts/measure-backtrack.mjs`):

- In 16 of the 36 directions the wheels left the ground beyond the end of the
  runway: Vágar began its roll 1,262 m down 1,800 m and flew at 2,563 m, La
  Gomera 1,190 m down 1,500 m and flew at 2,286 m, Svolvær 753 m down 946 m.
  Queenstown, Calvi, Mykonos, Flores, Nuuk, Sumburgh, Kirkwall, Bora Bora and
  Hammerfest the same in one direction or both.
- In 2 directions (Svalbard 09, Bora Bora 29) nobody was on the ground at all:
  the holding point was looked for in the first half of the runway only, so
  with the wind the other way the field had arrivals that vanished at the end
  of their roll and nothing else. In a third (Vágar 12) nobody could land,
  because every way off the runway was behind them by the time they had
  slowed down.

Now 0 of 36 past the end and 0 without ground traffic. What changed, all in
`aerodrome.js`:

**The backtrack.** `backtrackFrom()` decides: when going from the intersection
would leave less than 2,000 m, or less than 85 % of a shorter runway (the
take-off in `handling()` is fitted to the whole length), and the intersection
is more than 240 m in. Lilongwe 32, with 2,400 m left from its taxiway, still
goes from there, as the real ones do. The line-up is then the way back along
the centreline at 11 m/s, a half circle as wide as the runway has
(`turnRound()`, at a walk) and seventy metres to straighten up; the tower says
"backtrack and line up runway 09". A departure lines up only when the next
arrival is further away by as long as that takes.

**Landing with the taxiway behind you.** With no way off ahead, an arrival
stops at about six tenths of the runway, turns round on the spot and goes back
to the last way off it passed. It has the runway until it is off it: that
used to end 400 m down its way in whatever that way ran along, so the next
arrival landed over one still taxiing back along the runway.

**Which fields.** `onlyWay()`: one runway for everybody, and no taxiway from
any stand to near enough its threshold. Every rule here is for such a field
alone, and decided for each direction. The first version looked only at the
way the simulator had chosen, and a map with its holding point or an exit in
an odd place then made a hub a one-taxiway field: Boston, Madrid, Manchester,
Venice and Zurich 28 fell from 44 or 64 movements an hour to twelve, and
Schiphol left from 18R by a backtrack. Where a taxiway does reach the
threshold the field is run as it was, also when somebody still taxis along
its runway (Svalbard 27, Seychelles, Paro).

**One at a time.** A field where the runway is somebody's taxiway (back to the
threshold, back to the way off, or along it to the holding point) is `narrow`,
and is run the way a strip with one way in already was: nobody is sent in
while a departure is on its way out, nobody is pushed while somebody is coming
in, and whoever has to drive on to the runway waits short of it (`holdShort()`)
for a landing or a take-off that has still to come by. It says so in what it
can be asked for: twelve movements an hour (`most`) instead of forty-four.
At eight asked, the twenty-two narrow directions of the eighteen fields land
290 and send off 250 of the 352 of each, with nobody sent round and never two
on the runway: the price of the runway being one aeroplane's.

Checked that nothing else moved: 49 larger airports in all 224 directions
get the same runways, stands and rate as before, and Boston, Schiphol,
Zurich, Manchester, Charleroi and Madrid, 42 directions at 30 an hour for two
hours, the same landings, departures and go-arounds to the last one. Of
fourteen mid-sized fields after that, Corfu 34, Kos 32, Zakynthos and
Newcastle 25 are narrow; from the first two nobody had ever departed.

What it does not do. A taxiway that crosses a runway in use at an airport
that is not narrow is still crossed as if it were a taxiway (Geneva and
Schiphol have such routes; holding short there cost Geneva two thirds of its
landings in a first attempt, so that needs its own look). Paro has a parking
place that the dead-end rule puts on the runway, and at Bonaire and Pico the
index has the runway 150 m from where OpenStreetMap has it, so nothing
connects; all three were like that before. Your own taxi route (`taxi.js`)
does not backtrack. And 737s were flown everywhere to compare like with like:
at Hammerfest and Svolvær, 930 m, what really comes is a Dash 8, which lifts
off earlier than the 870 to 905 m measured here.

`node scripts/test-aerodrome.mjs` (in `npm run test:veld`) draws such a field
and flies it both ways: every roll begins within 160 m of the threshold and is
off the ground before the end, the turn is made nose first without sliding,
nobody lands or takes off with another on the runway in front of it, and asked
for three times what it can do the field has no go-arounds and nobody stuck.
On the code before, the field has no departure at all one way, and the other
way no landing and a roll that begins 615 m down the runway.

## Holding short of a runway, at every airport (2026-12-29)

The section above ends with what it did not do: at an airport whose taxiways
go round the runway, a taxi route that crosses a runway in use was driven as
if the runway were one more taxiway. Counted on the real taxiways of eighteen
hubs (Schiphol, Geneva, Heathrow, San Francisco, Frankfurt, Atlanta, O'Hare,
Sydney, Munich, Hong Kong, Boston, Gatwick, Singapore, Denver, Paris CDG,
Madrid, JFK, Barcelona), every runway end as the one landed on, an hour each
at forty movements an hour, every aeroplane a 737
(`node scripts/measure-crossings.mjs`):

| 138 runway ends | before | now |
| --- | --- | --- |
| somebody taxiing on the runway ahead of a landing or take-off above 20 m/s | 277 times, 3,162 s | 84 times, 1,725 s |
| that is one landing or take-off in | 16 | 54 |
| runway ends where it happened | 77 | 15 |
| landed / left | 2,239 / 2,272 | 2,238 / 2,260 |
| sent round | 28 | 29 |

San Francisco 28L had seven in its hour, Atlanta 26R four, Geneva 22 two;
all three now none, with 466, 316 and 534 seconds of somebody standing short
of the runway instead.

What changed, in `holdShort` of `aerodrome.js`, which until now was asked
only at a narrow field:

- It is asked everywhere. Somebody about to drive on to a runway in use
  waits for a landing that has still to pass the crossing, for a departure
  lined up or rolling towards it, and for an arrival that would be there
  before it is across.
- A crossing is a stretch of at most 300 m on the runway (`CROSSING_M`: a
  60 m runway crossed at fifteen degrees is 280 m). The first attempt, noted
  above, used the narrow field's 150 m: Geneva's slanted crossing counted as
  taxiing along the runway, for which the rule is one at a time with nobody
  at the holding point, and the field stood still for good.
- An arrival counts from the threshold to the crossing, not to the threshold
  alone: with eighty seconds between arrivals and a crossing two kilometres
  down the runway there was otherwise never a gap.
- Whoever has just landed is not held short of the runway it is leaving. A
  fast exit bends back towards the runway edge in its first fifty metres;
  held there, it stood on the exit and the next arrival was sent round.
- You count as well. Nobody drives on to a runway you are rolling on, or
  that you are on final for, and nobody crosses within 1,500 m of you while
  you stand on it. Further down they do: you may be lined up for minutes.

What it does not do. Where a route at such an airport runs along a runway
for more than 300 m (Frankfurt landing on 18 or 36, Madrid 18L and 36R,
Boston 14) it is driven as before: holding everybody for the minutes that
takes left Frankfurt 36 with one landing in its hour and fourteen go-arounds.
Those five ends are 61 of the 84 that remain. The other 23 are somebody who
was held up while already on the runway, or a departure cleared with a
crosser still on the far half; making a departure wait for those took fourteen
of sixteen departures from Madrid 18L, so that waits until routes along a
runway are told apart. One seed, one hour an end; a second seed on the first
six of those airports gave 73 → 24 times, 1,427 → 1,416 movements and 3 → 5
sent round, with Frankfurt landing on 07R the most out of pocket (36 → 31
movements in its hour).

`node scripts/test-aerodrome.mjs` (in `npm run test:veld`) has a field where
every departure crosses the runway half way down: nobody lands or takes off
with a crosser in front (5 s on the code before, and nobody ever held short),
and with you rolling from the threshold every five minutes nobody drives on
ahead of you (3 times before).

## Two lines on the glass printed through each other (2026-12-29)

The line that says how the aeroplane is set stood left of the wind readout, on
the same row, and was as long as its longest moment. Measured in Chrome at
1280 × 800, in the glass's own units (the viewBox is 1000 wide, one letter of
the label face is 10.27):

| on the glass | the line | ends at | wind begins at |
| --- | --- | --- | --- |
| every start | `gear · flaps 1 · ground · brake` | 358 | 330 |
| every landing roll | `gear · flaps 3 · ground · spoilers` | 389 | 330 |
| braking on the roll | `gear · flaps 3 · ground · brake · spoilers` | 471 | 330 |

So "brake" was printed through "347/02" on the first screen of every flight
(31 × 13 px over each other on a laptop), on a phone and a tablet as well.

It is two lines now (`configLines` in `panel.js`): what you chose (`gear ·
flaps 1`, at most 18 letters, ends at 224) stays beside the wind, and what
follows from where you are (`ground · brake · spoilers`, at most 25 letters,
ends at 296) has the bottom row, with nothing to its right before the heading
tape at 310. The control law and the g-load moved up a row and the trim went
beside the input, so the block is as tall as it was. On the ground the panels
read `spoilers` whoever raised them, which is what keeps the line at 25.

`npm run test:glass` counts the letters for every aeroplane and every
combination; `npm run test:sky` writes the longest texts on the real glass and
measures that none lies over another or over the heading tape (0 now; the old
line in the same check: `config × wind 31×13 px`).

## The whole apron (2026-12-30)

OpenStreetMap draws a large apron as a relation: an outline put together from
whatever ways were there (the apron's edge, a taxiway's edge, the terminal's
wall), in any order and direction, often with several outlines for an apron
in several parts. `surfacesFromOverpass` read the first `outer` member and
called it the outline. So an apron in parts was its first part, and an
outline in pieces was its first piece closed straight across.

Counted on 30 December 2026, one question to Overpass for the whole world:
1,040 apron relations, 641 of them with more than one outer way, at 334
airfields in the index, 161 of those with a runway of 8,000 ft or more.

`ringsOf` in `osmpaving.js` now joins the member ways of a role end to end
into rings; every closed ring is a surface of its own (`r12`, `r12.2`, …) and
a hole goes to the part that holds most of its corners. A piece that never
closes is left out when another part does close. Apron area drawn from the
relations, old reading against new, on the answer of the same question:

| field | relations (in several ways) | before | now |
|-------|-----------------------------|--------|-----|
| LFPG  | 14 (9)  | 50 ha  | 141 ha in 32 parts |
| LSZH  | 13 (13) | 18 ha  | 48 ha in 34 parts |
| EHAM  | 3 (2)   | 22 ha  | 33 ha in 5 parts |
| KORD  | 13 (12) | 32 ha, 8 outlines open  | 141 ha in 18 parts |
| VHHH  | 10 (10) | 76 ha  | 164 ha in 33 parts |
| LEMD  | 6 (5)   | 26 ha  | 63 ha in 18 parts |
| YBBN  | 12 (12) | 1 ha, 12 open  | 107 ha in 12 parts |
| EFHK  | 7 (7)   | nothing usable, 7 open | 103 ha in 7 parts |
| KCLT  | 6 (6)   | 9 ha, 6 open   | 132 ha in 6 parts |
| EDDM  | 3 (3)   | 8 ha   | 62 ha in 29 parts |
| RKSI  | 4 (3)   | 84 ha, 3 open  | 151 ha in 6 parts |
| SBGR  | 4 (4)   | 11 ha  | 20 ha in 8 parts |
| LTFM  | 3 (3)   | 12 ha  | 21 ha in 7 parts |
| KDEN  | 1 (1)   | nothing usable | 15 ha in 4 parts |

No outline is left open in any of them now. All aprons of a baked field,
ways and relations together, now come to what the vector tiles say, which is
a second reading of the same map by other people's code: Zürich 30 → 60 ha
(tiles 60), Schiphol 128 → 139 (139), Los Angeles 176 → 179 (179); Charles
de Gaulle 319 → 410 ha. Those four baked files and Innsbruck's were read
again from the answers they were baked from (`data/paving`), nothing asked;
every surface that is not a relation is byte for byte what it was.

The aprons also carry the floodlights at night (`nightfield.js`) and keep
machine-traced roofs off the pavement (`pavedGround`), so both follow.

An answer a browser shelved before this holds the old reading for up to a
month. One with a relation in it is asked again (`reading` on the shelf
record); one of ways alone was read the same then and stays, so most fields
cost Overpass nothing extra.

`npm run test:paving`: an apron in two parts with its outline in pieces, one
backwards, holes in pieces and one touching the edge; an open piece beside a
closed part; the shelf.

## The strip itself (2026-12-30)

More than half the fields in the index have a runway that is not paved
(15,575 of 29,460; 14,374 have nothing else), and 16,862 of the 34,829
runways are `soft`. Since 27 December such a runway has white markers down
each side and nothing else, on the reasoning that the photograph is the
surface. That holds on a national photograph of 20 to 50 cm. Everywhere else
the ground is Sentinel-2 at ten metres to the pixel and a strip is 18 to 30 m
wide.

Measured on 30 December with `python3 scripts/strip-survey.py`: 48 unpaved
strips drawn at random from the index, eight per continent (seed 2026), the
grey of the photograph on the strip against the ground 50 to 90 m to either
side, at twenty stations along it. The index line is not always on the
strip, so the strip is looked for up to 40 m either side and the best place
counts. A strip is "found" when it differs from its surroundings by 8 grey
levels of 255 and by more than they differ among themselves.

| continent     | found in the photograph |
|---------------|-------------------------|
| Europe        | 1 of 8 |
| Africa        | 4 of 8 |
| Asia          | 5 of 8 |
| North America | 4 of 8 |
| South America | 3 of 8 |
| Oceania       | 3 of 8 |
| all           | 20 of 48 |

So at 28 of 48 the runway a pilot is looking for from the circuit is not in
the picture, and the markers (6 m by 2 m) are specks from there.

Now the band is drawn (`stripBands` and `stripWash` in `paving.js`, laid by
`pavement.js` under everything else): a wash over the photograph rather than
a slab, so the ground keeps its own colour and becomes paler, which is what
both mown grass and worn earth are. Five rings side by side that do not
overlap: the middle 40 % of the width, where the wheels run, at full
strength; the sides at 62 % of that; a fringe 3 m beyond the edge at 25 %,
so the edge is not a ruled line.

| surface (OpenStreetMap's word) | colour | strength of the middle |
|--------------------------------|--------|------------------------|
| grass, turf                    | `#b4bc7c` | 0.34 |
| dirt, earth, ground, soil, clay | `#b49270` | 0.52 |
| gravel, compacted              | `#aaa294` | 0.52 |
| sand                           | `#d6c4a0` | 0.52 |
| the index's `soft` (which does not say) | `#bab08a` | 0.40 |
| snow, ice                      | none | |

From the index alone that is 16,356 strips at 15,163 fields, every one that
has markers; where OpenStreetMap has the runway its line and its `surface`
are used instead, as for the markers. The strengths and colours were set by
reasoning and one look in software rendering, not on a GPU.

Not drawn in `?paving=paint` (the setting for a photograph sharp enough to
be the surface), nor where a national photograph lies under the field:
`main.js` says so with `sharp` in the payload, by the rule that keeps the
drawn roads off such a photograph (`roads.photographed`). A consumer that
does not pass `sharp` gets the band everywhere. Where the index line lies
beside the real strip the band is beside it, as the markers already are. At
night it goes dark with the rest of the drawn ground.
`npm run test:paving` ("de strook zelf").

## One thing going wrong is not the end of the flight (2026-12-31)

Three things ended a flight for good, each without a word on how to go on:

- **An exception anywhere in the frame loop.** `frame()` asked for the next
  frame on its last line, so after an exception there was none: the aeroplane
  hung in the air with dead controls, over a world that was still drawn.
- **An exception while Cesium draws.** Cesium then stops drawing until the
  page is reloaded, and lays a stack trace over the picture.
- **The graphics context taken away**, which is what a tablet does to a page
  in the background when it is short of memory, and a laptop when its driver
  restarts. Nothing listened for it.

`keepgoing.js` asks for the next frame first, and starts Cesium again after a
failed picture: at once, then after 0.3, 0.9 and 2.7 s. An error is written to
the console once, not sixty times a second. What does not pass (four seconds
of failing frames in which the aeroplane does not move, five failed pictures
in a row, a lost context) puts up the card of a crash with two buttons: "Carry
on from here" and "Choose another field". A loop that fails *after* the
aeroplane has moved is not called stuck: a flight without its map is better
than no flight.

"Carry on from here" loads the page again, because Cesium cannot rebuild its
textures and programs on a new context. The address then names the place,
height, heading and speed (`lat`, `lon`, `alt`, `hdg`, `speed`), and keeps the
aeroplane and the other switches. The aeroplane comes back clean, so at least
300 m above the ground and 20 kt over its approach speed without flaps. On
the ground it starts on the runway of the field it stands at. The flight plan,
the fuel state and the autopilot are lost.

`npm run test:keepgoing` holds the rules in Node (in `test:veld`).
`npm run test:keepgoing:page`, after a build, breaks a flight in a browser in
all four ways.

## The autopilot lands the A320 and the A380 (2026-12-31)

"Fly it" took every type to two hundred feet over the runway and let go
there. Somebody who then did nothing — which is what pressing a button called
"Fly it" invites — met the runway with the approach power still on and the
nose where the three degrees had it: an A320 at 680 fpm, an A380 at 830, which
`landing.js` calls hard. A PC-24 is flown that way, by hand from the minimums.
An A320 and an A380 are not: both land themselves, and are meant to in the
weather where it matters.

So those two (`autoland: true` in `fleet.js`) now do, when they are set up for
it at the minimums: wheels down, flap 3 or full (`canAutoland` in
`descent.js`), and within 12 m of the centreline. Otherwise, and for the PC-24
and the Concorde always, the hand-over at 200 ft is what it was. The glass
says which of the three things an Airbus annunciates it is doing:

- **LAND**: the same three degrees and the same centreline, on down past the
  fifty feet over the threshold to where the line meets the runway.
- **FLARE**, from five seconds of the sink above the runway (six for the
  A380: 45 ft and 70 ft under the wheels): the sink asked for is the height
  that is left divided by those seconds, and never less than 150 fpm. The
  height-holding law could not fly that — it asks for the flight path it
  wants plus the angle of attack it has, and an A320 asked that way to run
  650 fpm off from thirty feet met the runway at 730 — so `holdAutopilot` has
  a flare law of its own (`target.flare`): the nose is asked ahead of where it
  is by twice what the flight path is short, and kept moving while it is
  short. The lever does not go forward in the flare (with the autothrottle
  still answering the nose, an A380 floated the length of the runway) and
  closes at 1.5 m under the wheels; closed at 3 m the thrust took the nose
  down with it and 190 fpm became 305 in the last two seconds.
- **DECRAB** (since 2026-12-31, part of FLARE): down final the nose points
  into the wind by the crab the crosswind takes. With 3 m under the wheels
  (2 m on the A380, `apDecrab`) the rudder turns it down the runway, so the
  wheels meet the runway pointing where they roll.
- **ROLL OUT**: levers closed, wheel brakes on, the pedals steering for the
  centreline (a quarter of a degree of heading for each metre off it, six at
  most, steered on where the drift puts it three seconds on) until it is at
  25 kt. Then the autopilot is off and says so; the
  brakes stay on and `B` lets them go. The ground spoilers are the
  aeroplane's own and come out as on any landing.

The stick takes it back at any moment, as it always has. Still flying 45 % of
the way down the runway is not a landing: it holds level and says to go
around, as when it is too high at the bottom.

Measured (`node scripts/test-descent.mjs`, a 2,550 m runway at sea level):

| | at 200 ft | before, nobody taking it | A320 now | A380 now |
|---|---|---|---|---|
| from the cruise, calm | A320 -682 fpm, A380 -816 fpm | still that at the runway | -209 fpm, 430 m in | -116 fpm, 539 m in |
| round by base, 20 kt across | | | -202 fpm, 0.5 m off, 3.2 m on the roll, nose 0.8° off | -72 fpm, 1.8 m off, 6.9 m on the roll, nose 0.4° off |
| 25 kt on the nose | | | -234 fpm, 270 m in | -132 fpm, 417 m in |
| 10 kt behind | | | -218 fpm, 422 m in | -205 fpm, 310 m in |
| one notch short of full flap | | | -223 fpm at 135 kt | -159 fpm at 158 kt |

"In" is metres past the threshold; the three degrees themselves meet the
runway 290 m in. Every case stays on the wheels once they are on, and is at
25 kt between 570 and 1,180 m down the runway. The sink is the most in the
last half second in the air, which is harsher than `landing.js` reads it.

Two numbers moved to the type on the way. The A380 closes on the centreline at
0.03 a second where the others take 0.05 (`apTrack`): with twenty knots
across it weaved twenty metres either side of the line all the way down and
was 17.5 m off it when the wheels came on, which for a landing is the grass;
now 1.3 m. And it flares a second earlier (`apFlare`): at five seconds it met
the runway at 330 to 520 fpm, at six at 77 to 205.

The page asks the autopilot once a frame, and the table is sixty of them a
second. Asked less often (`--fps=`), the four straight-in cases (calm, on the
nose, behind, a notch less flap):

| asked | A320 | A380 |
|---|---|---|
| 60 times a second | 217 to 234 fpm | 132 to 205 fpm |
| 20 (a tablet) | 208 to 223 | 130 to 197 |
| 10 | 193 to 376 | 135 to 234 |
| 2.5 (ten frames a second at four times the clock) | 206 to 676 | 206 to 494 |

So a slow frame costs softness and never the runway: every one of those is
on the centreline and stops, and the worst of them is what letting go at
200 ft was for everybody.

A runway is not level, and the sink that counts is the one towards it. The
flare therefore adds how fast the ground below is rising or falling (smoothed
over 0.8 s, two per cent at most). Without that, both types floated over a
runway 1.5 % downhill until they gave up and went around: it falls away as
fast as the flare comes down. Now, measured towards the runway:

| slope | A320 | A380 |
|---|---|---|
| 1.5 % down | 195 fpm, 516 m in | 293 fpm, 984 m in |
| 0.8 % down | 210 fpm, 474 m in | 272 fpm, 946 m in |
| 0.8 % up | 201 fpm, 348 m in | 347 fpm, 269 m in |
| 1.5 % up | 231 fpm, 269 m in | 579 fpm, 207 m in, and it skips |

0.8 % is the most a runway for airliners is given in its touchdown zone. With
the runway eight metres above or below what the index says (before this, level),
and with 30 % of the fuel, both land at 150 to 281 fpm.

The decrab (2026-12-31). Before it, both landed in the crab they flew down
final and swung straight on the roll, which a real one never does: the tyres
take the side load. `node scripts/test-descent.mjs a320 base`, `a380 base`
and `autoland` (a new case: 15 kt from the other side):

| nose off the runway on the wheels | before | now | on the roll, before → now |
|---|---|---|---|
| A320, 20 kt across | 8.9° | 0.8° | 2.0 → 3.2 m |
| A320, 15 kt from the left | 6.7° (measured at ten frames a second) | 2.2° | ? → 2.4 m |
| A380, 20 kt across | 7.3° | 0.4° | 3.4 → 6.9 m |
| A380, 15 kt from the left | 5.5° | 1.7° | 2.8 → 8.0 m |

The most bank in the flare is 2.1°, the sink at the wheels unchanged (202
and 261 fpm A320, 72 and 109 A380); at ten frames a second the nose is 0.6° to
2.8° off. What it costs is the drift: with the nose straight the wind pushes
the aeroplane sideways in the last seconds, and the wheels carry that on to
the roll. Started from 30 ft an A320 landed 18 m beside the centreline, its
own rudder rolling the downwind wing 4.5° down against the ailerons, which
is why it waits until 3 m; the A380 floats longer down there and waits until
2. The upwind wing is not held down to stop the drift as a pilot would: the
attitude loop under the autopilot cannot hold it against the rudder's roll.
So an A380 now rolls out up to 8 m from the centreline (the check is 10), on
a runway an A380 uses, 45 to 60 m wide. The test
checks under 3° and under 5° of bank on every autoland.

What it is not. The runway's
width is not known to it, and it trusts the index for where the threshold is,
as the needles do. An A380 on a runway well uphill still lands firmly.
And the Concorde, which could, does not: it still comes down final at 255 kt.

`npm run test:descent` (every type), `--quick` in `test:veld`;
in the page `node scripts/test-descent-page.mjs --autoland`.

## The lamps in the runway itself (2026-12-31)

A film of any night landing at a big airport shows three things this
simulator did not have: a line of lamps down the middle of the runway, a
white carpet where the wheels go down, and red rows either side of the last
300 m in front of it. The approach was a single row of dots with four lamps
for a crossbar. In fog by day the same lamps are what a pilot lands on.

`runwayLamps` in `runwaylamps.js` now lays them, on the runway in use:

| what | where | on which runways |
|------|-------|------------------|
| approach bars, five lamps at 1 m | every 30 m for 900 m | every one with approach lights |
| crossbar, 30 m wide and filled in | 300 m out | the same |
| green threshold, a lamp every 3 m | the threshold | the same |
| centreline, every 15 m | white; red and white by turns from 900 m before the end; red for the last 300 m | 2,100 m or more, 10 airline routes or more |
| touchdown lights, two bars of three, 18 m apart | every 30 m for 900 m, or to the middle | 2,700 m or more, 30 routes or more |
| red side rows, second crossbar at 150 m | the last 270 m of the approach | as the touchdown lights |

The centreline's colours and the length of the touchdown zone are the FAA's
(AIM 2-1-5), which are Annex 14's in feet. The other spacings are Annex 14's,
from memory.

**Which runways.** No open worldwide file says. The routes that leave the
airport (`routes.json`, which the tower has fetched anyway) and the length
come close. Against the FAA's NASR file of 26 November 2026, over the 2,828
ends of lit paved US runways of 1,800 m or more:

| | really there | drawn | drawn and really there |
|---|---:|---:|---:|
| centreline lights | 535 | 488 | 360 (74 %) |
| touchdown lights | 301 | 238 | 131 (55 %) |

So in America nearly half of the touchdown carpets are one too many: most
runways there have one at one end only. Outside America it is not measured.
Until the route table is in, or without it, a runway has none of the two; when
it arrives the lamps are laid again.

A 3,600 m runway at a hub goes from 191 lamps to 811. The 611 that stand
metres apart (`fine`) are 4 px instead of 6, shrink to 1.6 px by 4 km so that
the runway keeps its two edges, stop at 9 km, and have no halo of their own.
They have no day setting: in clear daylight nothing changes. `npm run
test:lights`.


## A departure gets its gap where the exit is far (2026-12-31)

On a runway that is landed on and taken off from, a departure at the hold
lines up only with more than 120 s to the next arrival (`LINE_UP_S`), and the
arrival in front has to be off the runway first. The arrivals were spaced a
fixed 200 s apart for it (`DEPARTURE_GAP_S`), which works only where an
arrival is off within 80 s. At Zürich landing on 14 it takes 83 s. The one
at the hold was left 117 s for its 120, every time, and in an hour three
left against fifteen landings. Nothing looked wrong except that the queue at
the hold never moved.

Now `aerodrome.js` watches each arrival from the threshold until it is
physically off the runway (not only off it by the rule that sends the next
one round, which a route along the runway escapes), and keeps the middle one
of the last three. A departure's gap is that, plus 120 s, plus 10 s, but
never less than 200 s. And whatever is waiting, no arrival is brought over
the threshold sooner than that time plus `CLEAR_S` after the one in front.
That second rule mattered at Madrid, where the 110 s spacing was shorter
than an arrival's roll-out and the next was sent round.

Measured with `node scripts/measure-crossings.mjs`, real taxiways, every
runway end as the one landed on, forty movements an hour asked, every
aeroplane a 737. On thirteen airports (Zürich, Hamburg, Lyon, Madrid,
Frankfurt, Boston, Geneva, Schiphol, Heathrow, Atlanta, San Francisco,
Munich, Barcelona) with one seed and one hour an end:

| 86 runway ends | before | now |
| --- | --- | --- |
| landed / left | 1,390 / 1,336 | 1,384 / 1,373 |
| sent round | 31 | 14 |
| somebody taxiing on the runway ahead of a landing or take-off | 75 times | 79 times |

Five seeds an end, five hours each:

| | before landed / left / round | now |
| --- | --- | --- |
| Zürich 14 | 76 / 7 / 0 | 72 / 64 / 0 |
| Zürich 34 | 76 / 14 / 0 | 72 / 68 / 0 |
| Frankfurt 18 | 77 / 6 / 0 | 43 / 66 / 0 |
| Madrid 36L | 56 / 81 / 30 | 78 / 82 / 6 |
| Madrid 36R | 53 / 84 / 36 | 47 / 84 / 7 |
| Geneva 04 | 74 / 70 / 2 | 73 / 70 / 2 |
| Geneva 22 | 73 / 64 / 2 | 73 / 64 / 2 |
| Barcelona 06L | 82 / 84 / 2 | 80 / 84 / 4 |

At Madrid 36R, somebody was on the runway ahead of a landing 34 times
before and 10 now. It is the case of the section above: routes that run
along a runway in use. Sixteen single-runway airports (Gatwick, Stuttgart,
Edinburgh, Naples, Linate, Eindhoven, Bergen, San Diego, Faro, Salzburg,
Luton, Stansted, Kraków, Wellington, Düsseldorf, Basel), 38 ends, and six
backtrack strips (`measure-backtrack.mjs`: Vágar, La Gomera, Queenstown,
Calvi, Mykonos, Svalbard) came out the same as before.

What it does not do. Some ends still have few departures, for another
reason: nobody pushes back. At Basel landing on 15 (4 left in the hour),
Stuttgart 25 (5) and Hamburg 15 (3), one apron taxiway is driven by the
arrivals one way and the departures the other. A push is held while anybody
coming in will drive into that stretch within 150 s, and with an arrival
every four minutes that is always. Letting a long-held push ignore arrivals
still on final changed Basel 15 from 4 to 5 and was not kept. The ones
already taxiing in are what holds it.

Measured again beside #221, whose pushes take 25 s longer, the same five
seeds on Zürich, Madrid, Frankfurt, Geneva and Salzburg (26 ends): 1,984
landed, 1,722 left and 137 sent round before; 1,996, 1,892 and 40 now. Zürich
14 left 7 -> 63, Zürich 34 10 -> 66.

`node scripts/test-aerodrome.mjs` (in `npm run test:veld`) flies a 3.5 km
runway whose only way off is at the far end, twenty stands, four seeds of two
hours, sixty an hour asked. Before, 109 landed and 60 left; now 110 and 95,
with one go-around either way and nobody on the runway ahead of anybody. The
test asks for 80 departures.
