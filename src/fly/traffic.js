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
//
// The last 26 km at each end is terminal.js: down an approach to a runway at
// every airport but the one you are at, and up off one. That one is the
// tower's, and stays the tower's.
import {
  Cartesian3, Cartographic, Color, HeadingPitchRoll, Quaternion, Transforms, TranslationRotationScale, sampleTerrain,
  sampleTerrainMostDetailed,
} from 'cesium';
import { asset, fetchData } from '../base.js';
import { HIDDEN, PROP, propScale } from './airframes.js';
import { HIGH_FT, trailOf, weights } from './contrails.js';
import { offset, piston } from './aerodrome.js';
import { FAR_KM, NEAR_KM, drawnAs, liveryOf, sharedLiveries } from './livery.js';
import { along, distanceKm, flightState, flightsOn, hash, kindOf, progressAt, routeSchedule } from './movements.js';
import { MIN_ROUTE_KM, TERMINAL_KM, createTerminal } from './terminal.js';

const FT = 0.3048;
const DEG = Math.PI / 180;

// How far away an aeroplane is still worth drawing, and how many at once.
const RANGE_KM = 130;
// After a route table that would not load, how long before it is asked for again.
const RELOAD_MS = 60000;
// Rescan the route table when the aeroplane has moved this far, or this long.
const RESCAN_KM = 15;
const RESCAN_MS = 20000;
// Standing still, the same routes pass; this far is worth asking again.
const RESCAN_LEAST_KM = 1;
// Over Europe that is a third of a second of work, so it is done this much
// at a time: so many milliseconds a frame, or this share of a slow one.
const SCAN_SLICE_MS = 3;
const SCAN_SHARE = 0.15;
// How often to ask which flights exist; their positions move every frame.
const CENSUS_MS = 500;

// How big to draw it, against the 37 m airframe the model actually is. There
// is one airliner and it is a narrowbody, so the rest is scale: a Dash 8 is
// seven tenths of it, by its span, and a 747 half again.
const SIZE = { light: 0.46, regional: 0.8, narrowbody: 1, widebody: 1.65 };
const sizeOf = (type) => (propScale(type) ? (propScale(type) * PROP.span) / 36 : SIZE[kindOf(type)]);
// Four models, and which one is a question of how near it is. Far off it is
// airliner.glb, a hundred and forty triangles, because at three miles an
// aeroplane is a speck and there may be forty of them. Within NEAR_KM it is
// the field's own airliner (tower.js), the jet or the one with propellers, in
// its airline's colours where they are known, with wheels that come down for the runway; back to the speck beyond
// FAR_KM, the gap between the two so that one flying along the line does not
// change model every census. A Cessna is a Cessna at every distance: its model
// is small enough, and a Cessna drawn as a tiny airliner is what this was.
// The two distances are livery.js's (`drawnAs`), where the test can reach them.
const MODEL = {
  // Where its wheels are under its middle, and its bounding sphere, at scale 1.
  sky: { wheels: 3.85, radius: 26.3 },
  liner: { wheels: 3.95, radius: 29.4, schemes: 8 },
  prop: PROP,
  light: { wheels: 1.25, radius: 8.1, schemes: 4 },
};
// Gear down this low over the runway's threshold on the way in, and up this
// high on the way out.
const GEAR_DOWN_M = 600;
const GEAR_UP_M = 60;
// High up an aeroplane is drawn at least this many pixels long, or it would
// be nothing at all. Down an approach that would land a two-hundred-metre
// airliner on somebody's runway, so near the ground it is let be small.
const HIGH_PIXELS = 24;
const LOW_PIXELS = 6;
const LOW_M = 250;
const HIGH_M = 1250;
// The ground along a runway is asked for once, at this many points.
const RUNWAY_POINTS = 5;

/**
 * @param {object} o
 * @param {(ident: string, lat: number, lon: number) => object|null|undefined} [o.fieldOf]
 *   an airfield with its runways, by its code; undefined while that is not
 *   known yet. Without it nothing is flown inside 26 km of a field.
 * @param {() => object|null} [o.report]  the wind, for which runway is in use
 * @param {() => string|null} [o.own]     the field the tower is flying, which is left to it
 * @param {number} [o.trails]  the most condensation trails at once. With the
 *   traffic off the aeroplanes high enough to leave one are flown all the
 *   same, as many as that, once the tower has fetched the route table: they
 *   are what the sky looks like. They are not on the map. 0 for none.
 */
export function createTraffic(viewer, { onNotice, max = 40, enabled: on = false, fieldOf = null, report = () => null, own = () => null, trails: mostTrails = 0 } = {}) {
  const SPECK = asset('fly/airliner.glb');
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
  // (The ones that draw a line across the sky are the exception: `trails`.)
  let enabled = on;
  let nearby = []; // routes worth asking about
  let scannedAt = null;
  let scanning = null; // a scan under way
  let tidiedAt = -Infinity;
  let updatedAt = Infinity; // no frame yet: the first scan gets the least, not a whole second's share
  let reach = RANGE_KM; // as far as the ones being flown go
  let trails = []; // the condensation trails behind the ones up there
  let census = null;
  let live = []; // { id, body, flight }, one per aeroplane for as long as it is drawn
  const pool = []; // specks nobody is using: { entity, gear, shade (their scales), uri }
  // The airline's paint, from the same models the field's traffic is drawn in.
  const liveries = sharedLiveries(asset('fly/liners/0.glb'));
  const propLiveries = sharedLiveries(asset('fly/props/0.glb'));
  let list = []; // what the map is shown
  let lit = []; // what craftlights.js hangs the lamps on
  let told = false; // "No traffic data" has been said
  let terminal = fieldOf ? createTerminal({ fieldOf, report }) : null;
  const grounds = new Map(); // a runway end to the ground along it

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

  /** Far off, its fuselage colour, which is most of what three miles let through. */
  const tint = (icao) => {
    const skin = liveryOf(icao)?.skin;
    return skin ? Color.fromCssColorString(skin) : Color.WHITE;
  };

  /**
   * Which model it is drawn as, this many km away in a straight line: { model, uri, scale }, or null
   * while its airline's paint is still being mixed (it stays as it was).
   */
  function modelFor(slot, away) {
    const icao = slot.sign.airline[0];
    // Only asked for when it is near: far off nobody needs the paint mixed.
    const near = !slot.light && away < (slot.model === 'liner' || slot.model === 'prop' ? FAR_KM : NEAR_KM);
    const paint = near ? (slot.prop ? propLiveries : liveries).url(icao) : null;
    const model = drawnAs({ light: slot.light, prop: slot.prop > 0, now: slot.model, km: away, paint });
    if (model === 'light') return { model, uri: asset(`fly/light/${Math.min(MODEL.light.schemes - 1, Math.floor(hash('m', icao, slot.id) * MODEL.light.schemes))}.glb`), scale: 1 };
    if (model === 'liner') return { model, uri: paint ?? asset(`fly/liners/${Math.min(MODEL.liner.schemes - 1, Math.floor(hash('m', icao) * MODEL.liner.schemes))}.glb`), scale: slot.size };
    if (model === 'prop') return { model, uri: paint ?? asset(`fly/props/${Math.min(PROP.schemes - 1, Math.floor(hash('m', icao) * PROP.schemes))}.glb`), scale: slot.prop };
    if (model === 'sky') return { model, uri: SPECK, scale: slot.size };
    return null;
  }

  /**
   * The ground along a runway, above the ellipsoid, or null until it is known.
   *
   * The sky is flown on the heights in the tables, which are above the sea,
   * and nobody can tell forty metres at thirty thousand feet. On a runway
   * forty metres is under the ground or over it, so the terrain is asked what
   * it has there: one request a runway, once.
   */
  function groundOf(end) {
    const key = `${end.ident}/${end.pair}/${end.low ? 'l' : 'h'}`;
    const known = grounds.get(key);
    if (known?.heights) return known.heights;
    // Asked and not answered yet; or refused, and not asked again for a minute.
    if (known && performance.now() < known.retry) return null;
    const made = { heights: null, retry: Infinity };
    grounds.set(key, made);
    const points = Array.from({ length: RUNWAY_POINTS }, (_, i) => {
      const p = offset(end, (end.lengthM * i) / (RUNWAY_POINTS - 1));
      return Cartographic.fromDegrees(p.lon, p.lat);
    });
    const provider = viewer.terrainProvider;
    sampleTerrainMostDetailed(provider, points)
      .catch(() => sampleTerrain(provider, 11, points))
      .then(() => {
        if (!points.every((p) => Number.isFinite(p.height))) throw new Error('no height');
        made.heights = points.map((p) => p.height);
      })
      .catch(() => { made.retry = performance.now() + RELOAD_MS; });
    return null;
  }

  /** Where one of terminal.js's is, as the sky's are given: with a height above the ellipsoid. */
  function terminalState(record, seconds) {
    const heights = groundOf(record.end);
    const s = heights && terminal.state(record, seconds);
    if (!s) return null;
    const { end } = record;
    const threshold = end.elevFt * FT;
    const at = Math.min(RUNWAY_POINTS - 1.001, Math.max(0, ((s.along ?? 0) / end.lengthM) * (RUNWAY_POINTS - 1)));
    const i = Math.floor(at);
    const ground = heights[i] + (heights[i + 1] - heights[i]) * (at - i);
    return {
      lat: s.lat,
      lon: s.lon,
      // The table's height where the sky hands it over, the terrain's by the
      // time it is low enough for the difference to show.
      alt: threshold + s.agl + s.ease * (ground - threshold),
      ft: end.elevFt + s.agl / FT,
      agl: s.agl,
      vsFt: Math.abs(s.vs) < 0.05 ? 0 : (s.vs / FT) * 60,
      heading: s.heading * DEG,
      pitch: s.pitch * DEG,
      roll: s.bank * DEG,
      onGround: s.ground,
    };
  }

  /**
   * An entity drawn from this file, and from no other for as long as it lives.
   * Changing the file of one whose model is still loading leaves both in the
   * scene: Cesium adds each as it arrives and remembers the last, and the other
   * hangs in the sky where it was. Taking the entity away is safe at any time.
   */
  function take(uri) {
    const body = uri === SPECK ? pool.pop() : null;
    if (body) {
      body.entity.show = true;
      return body;
    }
    // The gear and the shadow are nodes of the field's models; airliner.glb
    // has neither, and does not mind being told about them.
    const entity = viewer.entities.add({
      model: {
        uri,
        minimumPixelSize: 24,
        maximumScale: 120,
        color: Color.WHITE,
        nodeTransformations: {
          gear: new TranslationRotationScale(), shade: new TranslationRotationScale(),
          // In the air propellers turn: the disc, without the blades.
          still: new TranslationRotationScale(undefined, undefined, HIDDEN),
        },
      },
      position: Cartesian3.ZERO,
      orientation: Quaternion.IDENTITY,
    });
    return { entity, gear: 1, shade: 1, uri };
  }

  function release(body) {
    if (!body) return;
    if (body.uri === SPECK) {
      body.entity.show = false;
      pool.push(body);
    } else viewer.entities.remove(body.entity);
  }

  /**
   * A node shown or not, by its scale, and only told when that changes.
   * Through the entity's own property: Cesium copied the
   * TranslationRotationScale it was made with, and does not see it change.
   */
  function showNode(body, name, on) {
    const k = on ? 1 : 0.001;
    if (body[name] === k) return;
    body[name] = k;
    body.entity.model.nodeTransformations[name].scale = new Cartesian3(k, k, k);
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

  /**
   * Narrows forty-eight thousand routes down to the ones passing nearby.
   * Stops for breath every so many; the answer is what it returns.
   */
  function* scan(lat, lon) {
    const out = [];
    for (let i = 0; i < table.routes.length; i += 1) {
      if (i % 50 === 49) yield;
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
      // And only the part of it that is the sky's, not a field's. The last
      // 26 km at either end is terminal.js's, down to the runway, and at the
      // field you are at tower.js's. So the sky reaches to 26 km from each
      // field, however long the route (a route too short for that keeps the
      // window movements.js gives it), and the two ends are marked when they
      // are near enough for an approach to be seen from here.
      const entry = routeSchedule(table, i);
      const handed = terminal && entry.km >= MIN_ROUTE_KM;
      const sky = handed ? [TERMINAL_KM / entry.km, 1 - TERMINAL_KM / entry.km] : entry.window;
      entry.window = [Math.max(sky[0], window[0]), Math.min(sky[1], window[1])];
      const [from, to] = [table.airports[route[1]], table.airports[route[2]]];
      entry.near = handed
        ? { from: distanceKm(lat, lon, from[1], from[2]) < RANGE_KM, to: distanceKm(lat, lon, to[1], to[2]) < RANGE_KM }
        : null;
      if (entry.window[0] > entry.window[1] && !entry.near?.from && !entry.near?.to) continue;
      out.push(entry);
    }
    return out;
  }

  return {
    load,

    get list() {
      return list;
    },

    /** The same aeroplanes as drawn this frame, for their lamps. */
    get lit() {
      return lit;
    },

    /** The condensation trails as air.js draws them, for the air last given to `update`. */
    get trails() {
      return trails;
    },

    /** Which model each is drawn in, and from which file: for the page test. */
    get drawn() {
      return live.map((slot) => ({ id: slot.id, model: slot.model, uri: slot.body?.uri ?? null, airline: slot.sign?.airline[0] ?? null }));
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
        for (const slot of live) release(slot.body);
        live = [];
        list = [];
        lit = [];
        trails = [];
      } else load();
      census = null;
      onNotice?.(enabled ? 'Traffic on' : 'Traffic off');
      return enabled;
    },

    /**
     * @param aircraft where we are
     * @param seconds  the clock the traffic flies on, in UTC seconds: the
     *   scene's time of day, so that everyone at the same time shares it, and
     *   it runs at whatever rate the simulator's own time is running at.
     * @param lives    contrails.js' `trailAir` for the air here; without it no trails
     */
    update(aircraft, seconds, lives = null) {
      if (!enabled && !mostTrails) return;
      if (!table) {
        if (enabled) load();
        return;
      }
      const now = performance.now();
      const slice = Math.max(SCAN_SLICE_MS, Math.min(1000, now - updatedAt) * SCAN_SHARE);
      updatedAt = now;
      const moved = scannedAt ? distanceKm(aircraft.lat, aircraft.lon, scannedAt.lat, scannedAt.lon) : Infinity;
      // Put down somewhere else: what passed there does not pass here, and a
      // scan under way is of the wrong place.
      const elsewhere = moved > RANGE_KM;
      if (elsewhere) nearby = [];
      if (elsewhere || (!scanning && (moved > RESCAN_KM || (moved > RESCAN_LEAST_KM && now - scannedAt.at > RESCAN_MS)))) {
        scannedAt = { lat: aircraft.lat, lon: aircraft.lon, at: now };
        scanning = scan(aircraft.lat, aircraft.lon);
      }
      if (scanning) {
        let step;
        do step = scanning.next(); while (!step.done && performance.now() - now < slice);
        if (step.done) {
          nearby = step.value;
          scanning = null;
          census = null;
        }
      }
      if (now - tidiedAt > RESCAN_MS) {
        tidiedAt = now;
        terminal?.tidy(seconds);
      }

      // Who is in the air and near is a question about every route in range;
      // where each of the forty we are drawing has got to is a question about
      // forty. The first is asked twice a second, the second every frame, and
      // that is the difference between this costing nothing and costing the
      // scene its frame rate.
      if (!census || now - census > CENSUS_MS) {
        census = now;
        const found = [];
        // With the traffic off, only the high ones; but one you are flying
        // beside does not vanish because it starts down.
        const drawn = enabled ? null : new Set(live.map((slot) => slot.id));
        const shown = (flight, where, away) => enabled || where.ft > HIGH_FT
          || (away < 30 && drawn.has(`s${flight.index}/${flight.n}`));
        // A field's last 26 km is flown here unless it is the tower's, or
        // the one you are standing on or low over with the tower off: an
        // aeroplane that cannot see you is not sent down your runway.
        const ownField = own();
        const mine = (row) => row[0] === ownField
          || (distanceKm(aircraft.lat, aircraft.lon, row[1], row[2]) < 6 && (aircraft.alt ?? 0) < row[3] * FT + 900);
        for (const entry of nearby) {
          for (const flight of flightsOn(table, entry, seconds)) {
            const where = state(flight);
            const away = distanceKm(aircraft.lat, aircraft.lon, where.lat, where.lon);
            if (away > RANGE_KM || !shown(flight, where, away)) continue;
            found.push({ flight, away });
          }
          if (!enabled || !entry.near || !terminal) continue;
          const ends = {
            from: entry.near.from && !mine(table.airports[entry.route[1]]),
            to: entry.near.to && !mine(table.airports[entry.route[2]]),
          };
          if (!ends.from && !ends.to) continue;
          try {
            for (const record of terminal.flightsOn(table, entry, seconds, ends)) {
              const where = terminalState(record, seconds);
              if (!where) continue;
              const away = distanceKm(aircraft.lat, aircraft.lon, where.lat, where.lon);
              if (away > RANGE_KM) continue;
              // The same names as a flight in the sky, so it keeps its callsign across the join.
              record.index = entry.index;
              record.route = entry.route;
              found.push({ flight: record, away });
            }
          } catch (error) {
            // A runway in the index that this cannot make an approach to
            // must not cost the flight its frames: this runs inside them.
            // The fields go back to being empty, as they were.
            console.warn('verkeer bij het veld', error);
            terminal = null;
          }
        }
        // Nearest first, because the cut at forty should drop the specks.
        found.sort((a, b) => a.away - b.away);
        const room = enabled ? MAX_LIVE : Math.min(MAX_LIVE, mostTrails);
        // Where there is no more room, for the trails to fade towards.
        reach = found[room]?.away ?? RANGE_KM;
        found.length = Math.min(found.length, room);
        // Each aeroplane keeps the entity it had. These used to be handed out
        // in order of distance, so two that changed places swapped bodies,
        // which cost nothing while every body was the same model and costs a
        // model each time now that they are not.
        const had = new Map(live.map((slot) => [slot.id, slot]));
        const next = [];
        for (const { flight } of found) {
          // The sky's and a field's are counted apart: for a moment at the
          // join both can be there.
          const id = `${flight.end ? 'f' : 's'}${flight.index}/${flight.n}`;
          const slot = had.get(id) ?? (next.some((s) => s.id === id) ? null : { id, body: null, key: null });
          if (!slot) continue;
          had.delete(id);
          slot.flight = flight;
          next.push(slot);
        }
        for (const slot of had.values()) release(slot.body);
        live = next;
      }

      lit = [];
      const all = live.map((slot) => {
        const flight = slot.flight;
        let where;
        if (flight.end) where = terminal ? terminalState(flight, seconds) : null;
        else {
          // The progress moves on between censuses; everything else is fixed.
          flight.progress = progressAt(flight, seconds - (flight.offset + flight.n * flight.period));
          where = state(flight);
        }
        // Off the runway since the last census: gone, and not on the map.
        if (slot.body) slot.body.entity.show = Boolean(where);
        if (!where) return null;
        const away = distanceKm(aircraft.lat, aircraft.lon, where.lat, where.lon);
        const key = `${flight.index}/${flight.n}`;
        if (slot.key !== key) {
          // Everything that does not change while this aeroplane is this
          // aeroplane. The callsign is a hash over strings and the colour a
          // second one; doing both for forty of them on every frame was most
          // of what this cost.
          slot.key = key;
          slot.sign = callsign(flight);
          const type = table.equipment[flight.route[3]];
          slot.size = sizeOf(type);
          slot.light = piston(type);
          slot.prop = propScale(type);
          slot.model = null;
          slot.pixels = null;
        }
        const sign = slot.sign;
        // Near is near through the air: one at FL360 over your head is a speck.
        const drawn = modelFor(slot, Math.hypot(away, (where.alt - (aircraft.alt ?? 0)) / 1000));
        if (drawn && slot.body?.uri !== drawn.uri) {
          release(slot.body);
          slot.body = take(drawn.uri);
          slot.model = drawn.model;
          slot.pixels = null;
          slot.body.entity.model.scale = drawn.scale;
          // The field's models carry their own paint; the speck is tinted.
          slot.body.entity.model.color = drawn.model === 'sky' ? tint(sign.airline[0]) : Color.WHITE;
        }
        const { body } = slot;
        const { entity } = body;
        const model = MODEL[slot.model];
        const scale = slot.model === 'light' ? 1 : slot.model === 'prop' ? slot.prop : slot.size;
        // Wheels down for the runway (a Cessna's never go up), and the shadow
        // under them on it.
        const agl = where.agl ?? Infinity;
        showNode(body, 'gear', slot.model === 'light' || (flight.end && agl < (flight.arrival ? GEAR_DOWN_M : GEAR_UP_M)));
        showNode(body, 'shade', Boolean(where.onGround) || (flight.end && agl < 1.5));
        // Small near the ground, where it is seen against a runway.
        // And with the traffic off a dot at the head of its trail, as it is.
        const pixels = !enabled ? LOW_PIXELS : Math.round(LOW_PIXELS + (HIGH_PIXELS - LOW_PIXELS)
          * Math.min(1, Math.max(0, ((where.agl ?? HIGH_M) - LOW_M) / (HIGH_M - LOW_M))));
        if (slot.pixels !== pixels) {
          slot.pixels = pixels;
          entity.model.minimumPixelSize = pixels;
        }
        const lift = flight.end ? model.wheels * scale : 0;
        const position = Cartesian3.fromDegrees(where.lon, where.lat, where.alt + lift);
        entity.position = position;
        // The model is authored nose along +Z and up along +Y, which Cesium
        // maps to forward and up in the entity's own frame; a heading, a
        // pitch and a roll is therefore all it takes to sit it in the sky.
        entity.orientation = Transforms.headingPitchRollQuaternion(
          position,
          new HeadingPitchRoll(where.heading, where.pitch, where.roll ?? 0),
        );
        lit.push({
          id: key, lat: where.lat, lon: where.lon, alt: where.alt + lift,
          heading: where.heading / DEG, pitch: where.pitch / DEG, bank: (where.roll ?? 0) / DEG, size: scale,
          light: slot.model === 'light',
          prop: slot.model === 'prop',
          phase: 'air',
          // As the model is drawn (take()), enlarged far off.
          radius: model.radius, pixels: slot.pixels, most: 120,
          // Landing lights in the field's last 26 km, which is the only part
          // that knows its height over the ground.
          landing: where.agl !== undefined && where.agl < 3000,
        });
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
          onGround: Boolean(where.onGround),
          // Metres above the ellipsoid, under the wheels when it is on them.
          alt: where.alt,
        };
      });
      list = enabled ? all.filter(Boolean) : [];

      const up = [];
      if (lives && mostTrails) {
        live.forEach((slot, i) => {
          const trail = all[i] && !slot.flight.end ? trailOf(table, slot.flight, seconds, lives) : null;
          if (trail) up.push({ ...trail, away: all[i].away });
        });
        up.sort((a, b) => a.away - b.away);
      }
      const strength = weights(up.map((t) => t.away), mostTrails, reach);
      trails = strength.map((weight, i) => ({ ...up[i], weight }));
    },
  };
}
