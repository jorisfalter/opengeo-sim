# Ships at sea, everywhere

## Why this

The sea had waves, glitter and foam and nobody on it (2026-12-28). Off
Rotterdam, in the Strait of Dover, over Hong Kong harbour: no ship, no wake.
From the air those are the first thing that says how big the water is, and
the thing that moves on it.

## Where they sail

**Freighters and fishing boats** come from the World Bank's Global Shipping
Traffic Density (AIS positions 2015-2021, CC BY 4.0). Its numbers are
published as counts and are not usable as counts: of a sample of the cells
with anything in them half say 1, few lie between a few thousand and ten
million, and Singapore comes out below the empty middle of the Baltic. Which
cells are sailed at all does hold up, so `scripts/build-shiplanes.mjs` keeps
that: per tenth of a degree, how much of it is sailed and, where there is one,
which way the lane runs. Checked against what is known:

| | sailed, 0 to 15 | way |
| --- | --- | --- |
| Strait of Dover | 14 to 15 | 36 degrees |
| Strait of Gibraltar | 13 to 14 | 72 degrees |
| 45 N 30 W, Atlantic | 5 to 8 | no one way |
| 40 S 120 W, Pacific | 0 | |
| Alps, Paris, Nile at Luxor | 0 | |

That is 1.07 MB in 162 files of 20 degrees; a flight reads one or two.

**How many** is not in the data but set by the world's fleet. A cell sailed
for a share s has 0.009 s^1.5 ships a square kilometre, which adds up to
70,600 under way over the whole grid. Busy straits therefore have too few
(about four freighters in a tile of 600 square kilometres at Dover).

**Ferries** follow the ferry lines of OpenFreeMap's zoom-10 tile. A line under
12 km has one boat, to and fro, with a while at the quay. A longer one has a
boat every 30 km each way, eight in a tile at most. No timetable is read.

The same tile says what is water. A ship is only put where its whole track,
3 to 12 km, is wet at 50 to 75 m a cell. Everything follows from hashes of the
place, so everybody has the same ships.

## How they are drawn

`src/fly/ships.js`: per tile one instanced draw for the hulls (230 triangles
for all three kinds together) and one for the wakes. Tiles within 22 km, at
most nine; 12 km and four on a touch screen. The wake is a white road
behind the screws and the two arms of the bow wave, as long as a minute and a
half of sailing, but not longer than the ship has sailed nor wider than the
water beside it, so that it stays off the shore. A track is bent to the round
sea every 2 km: off Los Angeles a straight piece of 39 km ran 30 m under it.
At night there are masthead, side and stern lamps and lit
decks.

Where no ship was ever heard no tile is fetched, so a flight inland costs one
or two files of a few kilobytes. On the coast a tile is 0 to 270 kB.

`?ships=0` leaves them out; `__fly.ships.state()` counts them and
`__fly.ships.list(lat, lon)` says where the nearest are.
`npm run test:ships` (part of `test:veld`), `-- --live` for real tiles.

## What it does not do

- Ships pass through each other and through bridges, and none are moored.
- Ferries on lakes where no AIS was heard (Lake Geneva) are left out, and so
  are river barges that the 50 m water mask cannot fit.
- A freighter fades out at the end of its track and begins again, every
  quarter of an hour to an hour.
- Sailing yachts are not in it.
- Frame time on a tablet is not measured.
