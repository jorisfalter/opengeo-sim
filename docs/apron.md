# The vehicles on the apron (31 December 2026)

Round 149 looked at the traffic on the ground. Aeroplanes land, taxi, hold,
push and leave, but nothing served them: no vehicle at any airport, and a
departure rolled backwards off its stand by itself.

## What is there now

`src/fly/apron.js` (what, where and when; no Cesium) and
`src/fly/apronfleet.js` (drawing). At every field that airlines fly to and
where the map has stands or taxiways, each stand with room for an airliner
(31 m or more to the next, or not known) has a tug, a belt loader, a baggage
tractor with two carts, a fuel truck and a ground power unit.

- **Empty stand:** they wait ahead of where the wing comes, on the right; the
  tug on the left of the nose.
- **Somebody parks:** 15 s later the loader, baggage and fuel drive up.
- **Push called:** they drive clear and the tug hooks on. `aerodrome.js` holds
  the push for `PREP_S` (25 s) for that. The tug pushes, stays 10 s, and drives
  back to its stand round the wing.
- **Aeroplanes that only stand there** have the same set, standing: three in
  four at work by day and one in four at night (an estimate), some with fuel,
  some with a caterer at the front door.

Light aircraft, business jets, the smallest propeller airliners and grass
fields have none. `?apron=0` leaves it all out.

## Measures

Every place is a formula in the size the aeroplane is drawn at.
`npm run test:apron` lays the boxes against the triangles of the drawn models:
9,807 places, seven types, three sizes of stand, on the way and during a push.
None touches. It also flies three hours of a field and checks the order.

Holding the push did not cost traffic: the test field with a taxiway to each
end lands 43 and leaves 41 in the time it did 44 and 41.

## Drawing

A vehicle is 4 to 16 boxes, each one instance of the same five faces. Two draw
calls for an airport: one for what is at rest, rewritten only when something
starts or stops, and one for what drives. At most the nearest 80 stands (20 on
a touch screen), within 2.5 km (1.5), below 1,500 m.
`npm run test:apron:sky` checks it in the page.

## Not done

- They drive on their own stand only: no traffic on the service roads.
- They do not look out for a taxiing aeroplane, nor for you; the set of a
  stand you are on is left out.
- No passenger stairs or buses.
