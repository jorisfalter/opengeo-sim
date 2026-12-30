# Traffic information on the radio

The controller moved everybody round you and never said where they were. An
airliner climbing out through your approach was yours to find or to miss, and
the frequency had nothing on it that was about the sky you were looking at.
Since 2026-12-30 whoever has you on the frequency points out an aeroplane that
is coming near:

> **Brussels Approach** PILATUS 24, traffic, 2 o'clock, 4 miles, crossing right
> to left, 1000 feet above, Boeing 737
> **PILATUS 24** Looking out, PILATUS 24

It works at every field and between fields: there is no data behind it but the
traffic that is already flying.

## What is said, and when

`src/fly/trafficinfo.js` decides, with no Cesium in it; `src/fly/tower.js`
says it under the name of the desk you are talking to. The wording is ICAO
Doc 4444, 12.3.1.6: clock position off the nose, distance, direction of
flight, level, type.

- **Who**: the field's own aeroplanes once they are 60 m off the ground, and
  the traffic between fields when that is on (`T`, `?traffic=1`).
- **When**: inside 5 NM and within 1,500 ft of your height, getting nearer,
  and between nine and three o'clock, which is where the window is. Not
  nearer than 400 m: by then it has been seen.
- **How often**: the nearest one first, 40 s between two calls, and the same
  aeroplane once in four minutes. The 40 s are real ones too when the clock
  runs faster, or the calls would pile up in front of a clearance.
- **Not** while you are on the ground or below 150 m (the flare and the first
  seconds of a climb are for other words), and not between two controllers,
  when you have been told to call the next one and have not.
- The level is to the nearest hundred feet, "same level" inside 200 ft, with
  "climbing" or "descending" when the other is doing more than 300 ft/min.
- The type is the timetable's code said as a pilot would know it ("Airbus
  A320", "Boeing 737", "Embraer", "ATR", "Cessna"); a code nobody would know
  is left out.
- Your answer is "Looking out", or "Traffic in sight" inside two miles.

Read out, "12 o'clock" stays a place on the clock, and "600 feet" is now "six
hundred feet" (it was "six zero zero feet", for every height under a thousand
the radio said).

## Numbers

`npm run test:trafficinfo` (a second, no network): the geometry on paper, then
four runs of a one-runway field at 30 movements an hour as `aerodrome.js`
flies it, with you three times down the approach from 25 km and out again.

| | before | after |
| --- | --- | --- |
| aeroplanes that came inside 5 NM and 1,500 ft in 144 min of flying | 22 | 22 |
| of those, pointed out | 0 | 18 |
| calls per ten minutes in the air | 0 | 1.3 |

The four that are not said were behind you, going away, or came inside while
the call before was still being answered (not counted which).

## Not yet

- Nobody has heard it in a browser: the voices are the browser's own.
- The clock position is off the nose, not off the track: in a strong
  crosswind it is up to an hour out, as it is in a real cockpit.
- "Traffic in sight" is said by distance, not by whether the weather lets you
  see two miles.
- The tower does not use it to sequence you ("follow the Boeing on three mile
  final"), and a strip without a tower still says nothing.
