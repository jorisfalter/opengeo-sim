// Other people's aeroplanes.
//
// Real airlines on real city pairs, flown by nobody: the route table built by
// scripts/build-routes.mjs holds 48,000 of them, and this puts aircraft on the
// ones that pass near you. There is no server and no live feed — a flight's
// existence, its departure time and its flight number all come from a hash of
// the route, so two people flying the same minute over the same country see
// the same traffic without anything being exchanged. That is also why it will
// still work when multiplayer arrives: other players are simply more of this.
//
// How often, at what hour and at what level is movements.js, shared with the
// field's own traffic so the two agree. The flying itself is a point on a
// great circle with a climb, a cruise and a descent. It is not a flight model
// and does not pretend to be one; it is what an aeroplane three miles away
// looks like, which is a shape, a direction and a height.
import { Cartesian3, Color, HeadingPitchRoll, Quaternion, Transforms } from 'cesium';
import { asset, fetchData } from '../base.js';
import { along, distanceKm, flightState, flightsOn, hash, kindOf, routeSchedule } from './movements.js';

const FT = 0.3048;

// How far away an aeroplane is still worth drawing, and how many at once.
const RANGE_KM = 130;
// After a route table that would not load, how long before it is asked for again.
const RELOAD_MS = 60000;
// Rescan the route table when the aeroplane has moved this far, or this long.
const RESCAN_KM = 15;
const RESCAN_MS = 20000;
// How often to ask which flights exist; their positions move every frame.
const CENSUS_MS = 500;

// How big to draw it, against the 37 m airframe the model actually is. There
// is one model and it is a narrowbody, so the rest is scale: a Dash 8 is two
// thirds of it and a 747 half again.
const SIZE = { light: 0.46, turboprop: 0.65, regional: 0.8, narrowbody: 1, widebody: 1.65 };
const sizeOf = (type) => SIZE[kindOf(type)];

export function createTraffic(viewer, { onNotice, max = 40, enabled: on = false } = {}) {
  // How many to draw at once. A phone is drawing the world as well.
  const MAX_LIVE = max;
  let table = null;
  let loading = null;
  // Off unless asked for, and that is a judgement rather than a default. Other
  // people's aeroplanes are a nice thing to know are there and almost never a
  // thing you look at: three miles of air turns an airliner into four pixels,
  // and the route table that decides where those pixels go is half a megabyte
  // fetched before the first frame. So it is behind the T key, and the half
  // megabyte is not fetched until somebody presses it.
  let enabled = on;
  let nearby = []; // routes worth asking about
  let scannedAt = null;
  let census = null;
  const live = []; // { entity, flight }
  const pool = [];
  let list = []; // what the map is shown
  let told = false; // "No traffic data" has been said

  function load() {
    if (table) return Promise.resolve(table);
    loading =
      loading ??
      fetchData(asset('airports/routes.json'))
        .then((data) => {
          // Midpoints up front: the first cull is one distance per route and
          // it runs over all forty-eight thousand of them.
          data.mid = data.routes.map((route) => {
            const from = data.airports[route[1]];
            const to = data.airports[route[2]];
            return along(from[1], from[2], to[1], to[2], 0.5);
          });
          table = data;
          return table;
        })
        .catch((error) => {
          // Said once: the retry a minute later is not news to the pilot.
          if (!told) onNotice?.('No traffic data');
          told = true;
          console.warn('verkeer', error);
          // Not for good: update() asks again every frame there is no table,
          // and in a minute that question reaches the server again. Until
          // now this null was kept, and the sky stayed empty until a reload.
          setTimeout(() => { loading = null; }, RELOAD_MS);
          return null;
        });
    return loading;
  }

  /** Where a flight is and how it sits: movements.js, which the tests can run. */
  const state = (flight) => flightState(table, flight);

  /** Callsign and flight number, both from the hash, so they never change. */
  function callsign(flight) {
    const airline = table.airlines[flight.route[0]];
    const number = 100 + Math.floor(hash('n', flight.index, flight.n % 7) * 8900);
    return { code: `${airline[0]}${number}`, airline, spoken: `${airline[2]} ${number}` };
  }

  /** A livery, after a fashion: a steady colour per airline. */
  const tint = (icao) => Color.fromHsl(hash('c', icao), 0.55, 0.62, 1);

  function take() {
    const entity = pool.pop();
    if (entity) {
      entity.show = true;
      return entity;
    }
    return viewer.entities.add({
      model: {
        uri: asset('fly/airliner.glb'),
        minimumPixelSize: 24,
        maximumScale: 120,
        color: Color.WHITE,
      },
      position: Cartesian3.ZERO,
      orientation: Quaternion.IDENTITY,
    });
  }

  function release(entity) {
    entity.show = false;
    pool.push(entity);
  }

  /**
   * When a route is within range, as a window on its own progress.
   *
   * Walking the whole route and asking "where is this flight now, and is it
   * near" costs two great-circle interpolations per flight per census, and
   * over eight thousand routes that is a frame every half second. But a route
   * is a fixed line and we are a fixed point until we move: the stretch of it
   * that comes within range is one arc, and it can be found once. After that
   * the census is a division and two comparisons.
   */
  function rangeWindow(from, to, km, lat, lon) {
    const steps = Math.max(8, Math.min(64, Math.ceil(km / 60)));
    let first = -1;
    let last = -1;
    for (let i = 0; i <= steps; i += 1) {
      const [pLat, pLon] = along(from[1], from[2], to[1], to[2], i / steps);
      if (distanceKm(lat, lon, pLat, pLon) > RANGE_KM) continue;
      if (first < 0) first = i;
      last = i;
    }
    if (first < 0) return null;
    // One step either side, because the samples are coarser than the arc.
    return [(first - 1) / steps, (last + 1) / steps];
  }

  /** Narrows forty-eight thousand routes down to the ones passing nearby. */
  function scan(lat, lon) {
    const out = [];
    for (let i = 0; i < table.routes.length; i += 1) {
      const route = table.routes[i];
      const mid = table.mid[i];
      const reach = route[4] / 2 + RANGE_KM;
      // Latitude alone throws most of the world out without a single call to
      // a trigonometric function, which matters at forty-eight thousand.
      if (Math.abs(mid[0] - lat) * 111 > reach) continue;
      if (distanceKm(lat, lon, mid[0], mid[1]) > reach) continue;
      const window = rangeWindow(
        table.airports[route[1]],
        table.airports[route[2]],
        route[4],
        lat,
        lon,
      );
      // Passing close to the middle of a long route is not the same as coming
      // near it: half the ones that survive the first test never do.
      if (!window) continue;
      // And only the part of it that is the sky's, not a field's: within
      // FIELD_KM of either end an aeroplane is on its way into a circuit
      // this file does not fly, and at the field you are at tower.js is
      // already flying it.
      const entry = routeSchedule(table, i);
      entry.window = [Math.max(entry.window[0], window[0]), Math.min(entry.window[1], window[1])];
      if (entry.window[0] > entry.window[1]) continue;
      out.push(entry);
    }
    return out;
  }

  return {
    load,

    get list() {
      return list;
    },

    /** The route table, once loaded: tower.js names its aeroplanes from it. */
    get table() {
      return table;
    },

    get enabled() {
      return enabled;
    },

    toggle(on) {
      enabled = on ?? !enabled;
      if (!enabled) {
        for (const item of live) release(item.entity);
        live.length = 0;
        list = [];
      } else {
        load();
        scannedAt = null;
        census = null;
      }
      onNotice?.(enabled ? 'Traffic on' : 'Traffic off');
      return enabled;
    },

    /**
     * @param aircraft where we are
     * @param seconds  the clock the traffic flies on, in UTC seconds: the
     *   scene's time of day, so that everyone at the same time shares it, and
     *   it runs at whatever rate the simulator's own time is running at.
     */
    update(aircraft, seconds) {
      if (!enabled) return;
      if (!table) {
        load();
        return;
      }
      const now = performance.now();
      if (
        !scannedAt ||
        now - scannedAt.at > RESCAN_MS ||
        distanceKm(aircraft.lat, aircraft.lon, scannedAt.lat, scannedAt.lon) > RESCAN_KM
      ) {
        scannedAt = { lat: aircraft.lat, lon: aircraft.lon, at: now };
        nearby = scan(aircraft.lat, aircraft.lon);
      }

      // Who is in the air and near is a question about every route in range;
      // where each of the forty we are drawing has got to is a question about
      // forty. The first is asked twice a second, the second every frame, and
      // that is the difference between this costing nothing and costing the
      // scene its frame rate.
      if (!census || now - census > CENSUS_MS) {
        census = now;
        const found = [];
        for (const entry of nearby) {
          for (const flight of flightsOn(table, entry, seconds)) {
            const where = state(flight);
            const away = distanceKm(aircraft.lat, aircraft.lon, where.lat, where.lon);
            if (away > RANGE_KM) continue;
            found.push({ flight, away });
          }
        }
        // Nearest first, because the cut at forty should drop the specks.
        found.sort((a, b) => a.away - b.away);
        found.length = Math.min(found.length, MAX_LIVE);
        while (live.length > found.length) release(live.pop().entity);
        while (live.length < found.length) live.push({ entity: take(), key: null });
        found.forEach(({ flight }, i) => {
          live[i].flight = flight;
        });
      }

      list = live.map((slot) => {
        const flight = slot.flight;
        // The progress moves on between censuses; everything else is fixed.
        flight.progress = (seconds - (flight.offset + flight.n * flight.period)) / flight.duration;
        const where = state(flight);
        const away = distanceKm(aircraft.lat, aircraft.lon, where.lat, where.lon);
        const key = `${flight.index}/${flight.n}`;
        if (slot.key !== key) {
          // Everything that does not change while this aeroplane is this
          // aeroplane. The callsign is a hash over strings and the colour a
          // second one; doing both for forty of them on every frame was most
          // of what this cost.
          slot.key = key;
          slot.sign = callsign(flight);
          slot.entity.model.color = tint(slot.sign.airline[0]);
          slot.entity.model.scale = sizeOf(table.equipment[flight.route[3]]);
        }
        const sign = slot.sign;
        const position = Cartesian3.fromDegrees(where.lon, where.lat, where.alt);
        slot.entity.position = position;
        // The model is authored nose along +Z and up along +Y, which Cesium
        // maps to forward and up in the entity's own frame; a heading, a
        // pitch and no roll is therefore all it takes to sit it in the sky.
        slot.entity.orientation = Transforms.headingPitchRollQuaternion(
          position,
          new HeadingPitchRoll(where.heading, where.pitch, 0),
        );
        return {
          lat: where.lat,
          lon: where.lon,
          ft: where.ft,
          vsFt: where.vsFt,
          heading: where.heading,
          away,
          callsign: sign.code,
          spoken: sign.spoken,
          airline: sign.airline[3],
          type: table.equipment[flight.route[3]],
          from: table.airports[flight.route[1]][0],
          to: table.airports[flight.route[2]][0],
          relativeFt: where.ft - (aircraft.alt ?? 0) / FT,
        };
      });
    },
  };
}
