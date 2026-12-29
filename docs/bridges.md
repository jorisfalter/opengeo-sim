# Bridges standing up, everywhere

## Why this

Round 120 looked at ordinary airfields on six continents and at what the open
map knows round them that the simulator does not draw. Two earlier rounds had
counted the same thing and left it as "next" (`docs/controltowers.md`,
`docs/parked.md`): a bridge was paint on the ground like any other road
(`groundpaint.js`). Over water it was not even that. The sea, the lakes and
the rivers are worked out instead of photographed (`water.js`), and what was
painted there is under the waves: a road ended at one bank and began again
at the other, and the cars and trains drove over the water between.

Sixty fields drawn at random from the index, five to a region, two rounds
(`scripts/paving-survey.mjs`' way of drawing, seeds 2026 and 7), the four
zoom-13 tiles round each, read on 2026-12-29:

| What | fields |
| --- | --- |
| a road or railway bridge | 49 of 60 |
| one of 60 m or more | 31 |
| one of 150 m or more | 16 |
| one over mapped water | 10 |

573 bridges, 45.8 km of them, 3.2 km over water. None stood up.

Six tiles of a town each, 3 to 5 km across (`node scripts/test-bridges.mjs
--live`):

| tile | bridges | km | 150 m or more | longest | railway | piers | triangles | mesh |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Rotterdam | 27 | 3.5 | 6 | 718 m | 4 | 54 | 3,552 | 159 kB |
| Lagos, Third Mainland Bridge | 15 | 11.1 | 3 | 5,063 m | 0 | 239 | 11,056 | 489 kB |
| Bangkok | 136 | 39.4 | 43 | 5,046 m | 13 | 783 | 40,740 | 1,807 kB |
| Brisbane | 93 | 13.1 | 16 | 2,085 m | 27 | 194 | 13,312 | 593 kB |
| Porto Alegre | 25 | 6.8 | 14 | 1,193 m | 0 | 117 | 7,164 | 314 kB |
| Pittsburgh | 118 | 21.5 | 51 | 843 m | 25 | 334 | 22,124 | 976 kB |

## Where they come from

The zoom-13 OpenFreeMap tile the cars read their roads from (`cartiles.js`):
every way OpenStreetMap tags as a bridge comes through as its own line with
`brunnel=bridge`. So the bridges cost no download. The same worker reads them
(`bridgeChains` in `bridgetiles.js`): roads from motorway down to track,
railways, and the lines of metros and trams where they run on a viaduct. No
footbridges, and nothing shorter than 15 m (a culvert). Ways that follow one
another are joined into one bridge, which a long one usually needs.

## How high a deck stands

The map does not say. The rule needs the line and the ground under it:

- An end stands on the ground it reaches.
- Between its ends the deck runs straight from the one height to the other.
  That is what carries a viaduct level over a valley.
- Over that line it rises by a curve without a kink: nothing at an end, 6.5 m
  after 80 m. A bridge of 60 m is a hump of a metre and a half, one over a
  wide river stands 6.5 m over the water, and an elevated road through a town
  stands that high on its piers.
- OpenStreetMap's `layer` says which of two bridges goes over the other: each
  level is 6.5 m more. A viaduct changes its layer where it crosses another;
  it stays one bridge and climbs a ramp there.
- An end that meets another bridge (a slip road leaving a viaduct) takes that
  deck's height there: the bridge it ends on is laid first, and for the rest
  the longest.
- A tile sees only a margin of its neighbour, some 60 m. A bridge cut by a
  tile's edge is a full level over its ground at the cut when it runs on that
  far to both sides, and lower the nearer its end is. Both tiles work that out
  alike, and the halves meet.
- A deck is never under the ground it is sampled over.

A pier stands every 40 m where the deck is 4.5 m or more over the ground.

## How they are drawn

`cars.js` already takes the terrain's height under every road of a cell. The
bridges' points go into the same question, `layDecks` works out the heights,
`liftOnto` puts the points of the roads and tracks that are bridges on the
decks (in pieces of 30 m there, so that a car follows the curve), and
`deckMesh` makes the triangles: a carriageway between two pale kerbs, the
sides, the underside and the piers. `bridges.js` draws them in one call a
cell, lit by the same sun as the cars and dark at night.

Within the cars' reach of 3.5 km (1.5 km on a touch screen), none above
1,800 m over the ground. `?bridges=0` leaves them out; `?cars=0` takes them
along.

On the main thread, for the Bangkok tile (first version, 152 bridges, 3,025 points, on a
shared machine, after the first run): heights 3 to 10 ms, 1,459 road points
lifted in 8 to 10 ms, the mesh 9 to 13 ms. Reading the tile's bridges in the
worker: 17 to 40 ms.

## The tests

- `node scripts/test-bridges.mjs` (run by `test-cars.mjs`, so in `npm run
  test:veld`): a tile written by hand with a river bridge in two ways, a slip
  road, a hump, a culvert, a tunnel, a viaduct, a motorway over a road, a
  railway bridge and a bridge that runs on into the next tile. It checks
  what is joined and left out, every height named above, that the two tiles
  meet at their edge, that no step is a wall, that a viaduct stays up where its
  layer changes, where the piers
  stand, and that the cars and trains of the same tile end up on the decks.
  `--live` reads the six tiles of the table.
- `node scripts/test-bridges-sky.mjs [map]` loads the Third Mainland Bridge
  in a browser and counts the pixels the decks change.

## What the review found

The first version joined only ways of one `layer`, and put every bridge at
full height at a tile's edge. On ten real tiles (the towns above but Porto
Alegre, and Dallas, Schiphol, Osaka, Geneva and Innsbruck; level ground):

| | first version | now |
| --- | --- | --- |
| ends that meet another bridge and stood on the ground there | 294 | 17 |
| bridges steeper than 1 in 5 | 40 | 18 |
| the steepest in Lagos | 546 % | 12 % |

A viaduct in Osaka came down to the street at every change of layer, a bridge
with its end a few metres over the edge was a wall, and cars dived off the
deck in the last 15 m before the edge. What is left are stubs of 8 to 63 m
between a high deck and the ground.

## What is wrong with it

- A slip road mapped as a bridge for only the first twenty metres drops from
  the viaduct to the ground in those twenty metres.

- Level ground under a short bridge: in reality the road climbs an embankment
  before the bridge, and the terrain model has none. So a motorway flyover is
  a hump over the road it crosses and not a ramp of 300 m, and a lorry on the
  lower road goes through the deck of a bridge shorter than about 100 m.
- A viaduct over a deep valley that is cut by a tile's edge dips to 6.5 m
  over the valley floor at the cut.
- No arches, cables, towers or trusses: every bridge is a deck on piers, the
  Golden Gate too. A pier may stand in the road or the fairway beneath.
- The painted road stays on the ground under a deck, and street lamps stand
  on the ground under it.
- Bridges appear with the cars, 3.5 km out: a large bridge ahead is not there
  until then. From cruise height there are none.
- Ships pass through them, and aeroplanes too: a bridge is no obstacle.
- The frame cost on a real graphics card and on a tablet is not measured.
