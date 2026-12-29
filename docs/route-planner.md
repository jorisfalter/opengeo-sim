# A route on a map, and how much fuel to take (2026-12-28)

Joris asked whether a PC-24 may fly straight from Zwartberg to Melun, and how
you know when you may take off with how much fuel. **Plan** (R) opens
the map; *As a list* there shows the plan point by point (since 2026-12-29).

**The way** (`routeplan.js`) goes along VOR beacons
(`public/airports/navaids.json`, 3,651 of them, OurAirports, public domain,
`node scripts/build-navaids.mjs`) with little detour, few sharp corners and
legs of about 120 km. Zwartberg to Melun goes by GSY and BSN, 1.3 % further
than straight. It is a believable route and not an official one: airways,
one-way rules and airspace are not in it. Drag a point to another beacon, pull
the line to add one.

**The answer** is one of three: *Good to go*, *It fits, with little to spare*,
*Not like this*, with a line for the take-off, the landing, the fuel and the
most fuel the runway allows. It uses the runway the wind gives, the wind along
it, temperature, height, grass and the displaced threshold. The slope of the
runway is not counted.

- Take-off: metres to 35 ft, plus 15 %. *Tight* is when it only fits without
  that margin. Landing: metres from 50 ft to a stop, plus 25 %.
- Fuel: taxi, climb, cruise and descent, plus 10 % and 45 minutes. No wind on
  the way and no alternate airfield.

The numbers (`public/fly/performance.json`) are measured by flying each model
in `public/fdm`, not taken from a manual: `node scripts/measure-performance.mjs`,
again after any change to an aircraft file. The PC-24 with full tanks needs
714 m to 35 ft in the model.

*Use this route* makes it the flight plan and puts the fuel in the tanks, when
the aeroplane stands still. Planned from another field, it puts you there
first. In the air it starts where you are, with what is in the tanks.

`npm run test:routeplan` (also flies a take-off and compares: 678 m said, 674 m
flown), `npm run test:routeplan:page` in a browser.
