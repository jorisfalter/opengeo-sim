// Between the runway and the stand, in both directions.
//
// Landing is where this simulator used to stop. You roll out, the aeroplane
// comes to a halt on the centreline, and there is nothing to do and nowhere
// to go — which is also the one moment a real flight is busiest, because the
// runway behind you belongs to somebody else now.
//
// So: ask for a taxi route. The ground layout comes from OpenStreetMap, via
// ground.js, which fetches it for the field you are actually standing on.
// What comes back is a route off the runway at the nearest exit ahead of you
// and along the taxiways to a parking position, drawn on the ground, with the
// distance to run and the next turn on the glass.
//
// Since departing from a stand exists, it runs the other way too, and it
// works out which way you mean by where you are: on a runway it takes you to
// a stand, anywhere else it takes you to the runway. Nothing has to be
// remembered and no button has to be labelled twice.
import { Cartesian3, Color } from 'cesium';
import { along, dijkstra, graft, groundAt, metres } from './ground.js';

// An aeroplane cannot reverse. Turning round on the spot is not free either,
// so a route that starts by sending you back the way you came has to be
// enormously better than one that does not.
const BACKWARDS = 1200;
// How far a stand may sit from the nearest taxiway and still be reached: the
// last stretch across the apron is drawn straight, because OSM maps aprons as
// areas and an area is not a route.
const APRON_REACH = 160;
const ARRIVED = 16; // metres from the stand
const STRAYED = 70; // metres off the route before it is worth asking again
// How close to a runway counts as being on one. Half a runway width plus the
// slack in an OSM centreline: inside this the Taxi button takes you to a
// stand, outside it to the runway.
const ON_RUNWAY = 60;

export function createTaxi(viewer, { onNotice } = {}) {
  let graph = null;
  let line = null;
  let marker = null;
  let state = null; // { points, stand, kind, done }
  let asking = false;
  // Where the runway is, for the outbound route: the departure threshold,
  // handed in by the simulator because taxi.js has no idea which field it is
  // standing on and does not need one.
  let runway = null;

  const draw = (points, target) => {
    erase();
    line = viewer.entities.add({
      polyline: {
        positions: points.map((p) => Cartesian3.fromDegrees(p.lon, p.lat)),
        width: 6,
        clampToGround: true,
        material: Color.fromCssColorString('#ffd166').withAlpha(0.85),
      },
    });
    marker = viewer.entities.add({
      position: Cartesian3.fromDegrees(target.lon, target.lat),
      point: {
        pixelSize: 13,
        color: Color.fromCssColorString('#7cd7ff'),
        outlineColor: Color.BLACK,
        outlineWidth: 2,
        heightReference: 1, // CLAMP_TO_GROUND
      },
    });
  };

  const erase = () => {
    if (line) viewer.entities.remove(line);
    if (marker) viewer.entities.remove(marker);
    line = null;
    marker = null;
  };

  /** How far the aeroplane is from the nearest piece of runway, in metres. */
  const offRunway = (here) => {
    let best = Infinity;
    for (const [from, list] of graph.adj) {
      if (!graph.onRunway.has(from)) continue;
      for (const { to } of list) {
        if (!graph.onRunway.has(to)) continue;
        const a = graph.nodes.get(from);
        const b = graph.nodes.get(to);
        const t = along(here, a, b);
        best = Math.min(
          best,
          metres(here, { lat: a.lat + (b.lat - a.lat) * t, lon: a.lon + (b.lon - a.lon) * t }),
        );
      }
    }
    return best;
  };

  /**
   * Routes from wherever the aeroplane is, with the graph already in hand.
   * `kind` is 'stand' or 'runway' and decides only what is searched for at
   * the far end; everything up to there is the same walk.
   */
  const plot = (aircraft, kind) => {
    const here = { lat: aircraft.lat, lon: aircraft.lon };
    const start = graft(graph, here);
    if (!start) return null;
    // A virtual node where the aeroplane stands, joined to both ends of the
    // edge it is on — and leaving it backwards costs a thousand metres,
    // because an aeroplane cannot reverse and this must not ask it to.
    const id = 'start';
    const heading = aircraft.heading ?? 0;
    const ahead = { lat: Math.cos(heading), lon: Math.sin(heading) };
    graph.nodes.set(id, start.point);
    graph.adj.set(
      id,
      [start.from, start.to].map((to) => {
        const target = graph.nodes.get(to);
        const dLat = target.lat - start.point.lat;
        const dLon = (target.lon - start.point.lon) * Math.cos((here.lat * Math.PI) / 180);
        const forward = dLat * ahead.lat + dLon * ahead.lon > 0;
        return { to, cost: metres(start.point, target) + (forward ? 0 : BACKWARDS) };
      }),
    );
    for (const to of [start.from, start.to]) {
      graph.adj.get(to).push({ to: id, cost: metres(start.point, graph.nodes.get(to)) });
    }

    const { cost, prev } = dijkstra(graph, id);
    // Outbound, the route ends at the holding point if the field has one —
    // the painted bars short of the runway, which is where a taxi clearance
    // ends in life. Without one it ends on the runway, as it used to.
    const onRunway = kind === 'runway' ? pickRunway(cost, id) : null;
    const best = kind === 'runway' ? pickHold(cost, onRunway) ?? onRunway : pickStand(cost, id);

    let found = null;
    if (best) {
      const path = [];
      for (let at = best.via; at !== undefined; at = prev.get(at)) {
        path.push(graph.nodes.get(at));
        if (at === id) break;
      }
      path.reverse();
      if (best.via !== best.target.id) path.push({ lat: best.target.lat, lon: best.target.lon });
      found = { points: path, target: best.target, kind };
    }
    // Clean up the graft so the next route starts from a graph without it.
    graph.adj.delete(id);
    graph.nodes.delete(id);
    for (const to of [start.from, start.to]) {
      graph.adj.set(to, graph.adj.get(to).filter((e) => e.to !== id));
    }
    return found;
  };

  /** The nearest stand in a straight line, for a field with no taxiways. */
  const nearestStand = (aircraft) => {
    let best = null;
    for (const stand of graph.stands ?? []) {
      const d = metres(aircraft, stand);
      if (!best || d < best.d) best = { d, stand };
    }
    return best ? { ...best.stand, straight: true } : null;
  };

  /** The stand that is cheapest to reach, counting the walk across the apron. */
  const pickStand = (cost, id) => {
    let best = null;
    for (const stand of graph.stands) {
      let total = cost.get(stand.id);
      let via = stand.id;
      if (total === undefined) {
        // Not on the taxiway graph: find the nearest node that is, and add
        // the straight line across the apron to it.
        let nearest = null;
        for (const [nodeId] of graph.adj) {
          if (!cost.has(nodeId) || nodeId === id) continue;
          const d = metres(stand, graph.nodes.get(nodeId));
          if (!nearest || d < nearest.d) nearest = { d, nodeId };
        }
        if (!nearest || nearest.d > APRON_REACH) continue;
        total = cost.get(nearest.nodeId) + nearest.d;
        via = nearest.nodeId;
      }
      if (!best || total < best.total) best = { total, target: stand, via };
    }
    return best;
  };

  /**
   * The holding point for the departure runway: of all the runway nodes this
   * aeroplane can reach, the one nearest the threshold it is going to use.
   *
   * Nearest and not cheapest, deliberately. Cheapest would hand you the first
   * place the taxiways touch the runway, which at a long field is the middle
   * of it — correct for a route and wrong for a departure, because the piece
   * of runway behind you is the piece you were going to take off from.
   */
  const pickRunway = (cost) => {
    if (!runway) return null;
    let best = null;
    for (const nodeId of graph.onRunway) {
      const reach = cost.get(nodeId);
      if (reach === undefined) continue;
      const point = graph.nodes.get(nodeId);
      const d = metres(point, runway);
      if (!best || d < best.d - 30 || (d < best.d + 30 && reach < best.total)) {
        best = { d, total: reach, target: { ...point, id: nodeId, ref: runway.ref ?? '' }, via: nodeId };
      }
    }
    return best;
  };

  /**
   * The holding point to stop at, instead of taxiing onto the runway.
   *
   * This is what a taxi route should always have ended at. Taxiing onto a
   * live runway is the one thing on an aerodrome that nobody does without
   * being told to, and the yellow bars are painted on the ground precisely
   * there. OpenStreetMap maps them as nodes on the taxiway, so the route can
   * simply stop one node earlier.
   *
   * Which one: of the holds that are reachable, prefer the ones whose `ref`
   * names the runway we are going to — a hold for 35 is not a hold for 17,
   * even though both bars sit on the same strip of asphalt — and among those,
   * the one nearest the runway node the route would otherwise have ended at.
   * A field whose holds carry no `ref` at all still works: every hold is then
   * a candidate and distance decides.
   */
  const pickHold = (cost, at) => {
    if (!at || !graph.holds?.length) return null;
    const wanted = String(runway?.ref ?? '').toUpperCase().replace(/[^0-9LRC]/g, '');
    let best = null;
    for (const hold of graph.holds) {
      const reach = cost.get(hold.id);
      if (reach === undefined) continue;
      // Within a kilometre of where the route was going to end; further than
      // that and it is a hold for another runway entirely.
      const d = metres(hold, at.target);
      if (d > 1000) continue;
      const named = wanted && hold.runways.length ? hold.runways.includes(wanted) : null;
      if (named === false) continue;
      const score = d - (named ? 400 : 0);
      if (!best || score < best.score) {
        best = {
          score,
          total: reach,
          target: { ...hold, ref: runway?.ref ?? hold.ref, hold: true },
          via: hold.id,
        };
      }
    }
    return best;
  };

  const length = (points, from = 0) => {
    let total = 0;
    for (let i = from + 1; i < points.length; i += 1) total += metres(points[i - 1], points[i]);
    return total;
  };

  const label = (target, kind) =>
    kind === 'runway'
      ? target.hold
        ? target.ref
          ? `the holding point for runway ${target.ref}`
          : 'the holding point'
        : target.ref
          ? `runway ${target.ref}`
          : 'the runway'
      : target.ref
        ? `stand ${target.ref}`
        : 'the apron';

  return {
    get active() {
      return Boolean(state);
    },

    /** True while OpenStreetMap is being asked, which can take a few seconds. */
    get busy() {
      return asking;
    },

    /** Whether the aeroplane has reached what it was routed to. */
    get parked() {
      return Boolean(state?.done);
    },

    /** Which way the current route runs: 'stand', 'runway' or null. */
    get kind() {
      return state?.kind ?? null;
    },

    /** What the route ends at: a stand, a holding point, or the runway. */
    get target() {
      return state?.target ?? null;
    },

    /**
     * The aerodrome as OpenStreetMap has it, once it has been asked for.
     * The map draws from this: the lines are already in memory and a second
     * request to Overpass for the same field would be rude as well as slow.
     */
    get ground() {
      return graph;
    },

    /** Where the departure runway is, so the outbound route has an end. */
    setRunway(threshold) {
      runway = threshold;
    },

    clear() {
      erase();
      state = null;
      graph = null;
    },

    /**
     * Asks for a route, or clears the one you have. On the ground only: a
     * taxi route is of no use at two thousand feet and the question people
     * actually ask up there is a different one.
     */
    async request(aircraft, { tower = false } = {}) {
      // After a landing nobody pressed anything: the tower says it. Same
      // route, said the way a controller would, and never a route back to
      // the runway — that is not what a tower tells you after you land.
      const say = tower ? (text) => onNotice?.(`Tower: ${text}`) : (text) => onNotice?.(text);
      if (tower && (state || asking)) return;
      if (state) {
        this.clear();
        say('Taxi route off');
        return;
      }
      // Any speed on the wheels counts: right after touchdown you are still
      // doing 60 knots or more, and that is exactly when you want to know
      // which exit leads to your stand. A speed limit here used to refuse
      // the question for most of the rollout, saying you were not on the
      // ground while you plainly were.
      if (!aircraft.onGround) {
        say('Taxi guidance is for the ground');
        return;
      }
      // Overpass can take a few seconds, and a button that does nothing when
      // you press it reads as a button that is broken.
      if (asking) {
        say('Still asking OpenStreetMap for the taxiways…');
        return;
      }
      asking = true;
      try {
        if (!tower) say('Asking OpenStreetMap for the taxiways…');
        graph = await groundAt(aircraft.lat, aircraft.lon, { onNotice });
        // Which way round this is: on the runway you want a stand, on the
        // apron you want the runway.
        const kind = offRunway({ lat: aircraft.lat, lon: aircraft.lon }) < ON_RUNWAY ? 'stand' : 'runway';
        if (tower && kind !== 'stand') return;
        if (!graph.taxiways) {
          // A field with no `aeroway=taxiway` in OpenStreetMap used to get
          // nothing at all, which is an honest answer and a useless one: at a
          // grass strip the way to the runway is to point at it and roll.
          // So: a straight line, and a notice that says that is what it is.
          const target =
            kind === 'runway'
              ? runway && { ...runway, ref: runway.ref ?? '', straight: true }
              : nearestStand(aircraft);
          if (!target) {
            say('No taxiways mapped at this field');
            return;
          }
          const points = [{ lat: aircraft.lat, lon: aircraft.lon }, { lat: target.lat, lon: target.lon }];
          state = { points, target, kind, done: false };
          draw(points, target);
          say(
            `No taxiways mapped here — a straight line to ${label(target, kind)}, ` +
              `${Math.round(length(points))} m. Look where you are going.`,
          );
          return;
        }
        if (kind === 'stand' && !graph.stands.length) {
          say('OpenStreetMap has taxiways here but no stands');
          return;
        }
        if (kind === 'runway' && !runway) {
          say('No departure runway to taxi to');
          return;
        }
        const found = plot(aircraft, kind);
        if (!found) {
          say(
            kind === 'runway'
              ? 'No way from here onto the taxiways to the runway'
              : 'No way onto the taxiways from here',
          );
          return;
        }
        state = { ...found, done: false };
        draw(found.points, found.target);
        say(
          `${tower ? 'vacate when able, taxi' : 'Taxi'} to ${label(found.target, kind)} — ` +
            `${Math.round(length(found.points))} m`,
        );
      } catch (error) {
        say(`No taxi route: ${error.message}`);
      } finally {
        asking = false;
      }
    },

    /**
     * What to say on the glass this frame: how far is left, and which way the
     * next turn goes. Also notices when you have arrived, and when you have
     * wandered far enough off the route to want another one.
     */
    update(aircraft) {
      if (!state) return null;
      const here = { lat: aircraft.lat, lon: aircraft.lon };
      const points = state.points;
      // Where on the route we are: the nearest segment, and how far along it.
      let at = { i: 0, t: 0, d: Infinity, point: points[0] };
      for (let i = 1; i < points.length; i += 1) {
        const t = along(here, points[i - 1], points[i]);
        const point = {
          lat: points[i - 1].lat + (points[i].lat - points[i - 1].lat) * t,
          lon: points[i - 1].lon + (points[i].lon - points[i - 1].lon) * t,
        };
        const d = metres(here, point);
        if (d < at.d) at = { i, t, d, point };
      }
      const end = points[points.length - 1];
      const remaining = metres(at.point, points[at.i]) + length(points, at.i);
      const toEnd = metres(here, end);
      // Ground speed, not airspeed: a parked aeroplane facing a 15 kt wind
      // reads 15 knots on the tape and would never have arrived.
      const stopped = Number.isFinite(aircraft.groundSpeed) ? aircraft.groundSpeed < 2.5 : (aircraft.kias ?? 0) < 5;
      if (!state.done && toEnd < ARRIVED && stopped) {
        state.done = true;
        if (state.kind === 'runway') {
          onNotice?.(
            state.target.hold
              ? `Holding short of runway ${state.target.ref || ''}`.trim() +
                  ' — line up when you are ready'
              : state.target.ref
                ? `Holding for runway ${state.target.ref}`
                : 'At the runway',
          );
        } else {
          onNotice?.(state.target.ref ? `Parked at ${state.target.ref}` : 'Parked');
        }
        erase();
      }
      if (state.done) {
        return {
          text:
            state.kind !== 'runway'
              ? 'PARKED'
              : state.target.hold
                ? `HOLD SHORT ${state.target.ref || 'RWY'}`.trim()
                : 'HOLDING',
          done: true,
        };
      }
      if (at.d > STRAYED) {
        const found = plot(aircraft, state.kind);
        if (found) {
          state = { ...found, done: false };
          draw(found.points, found.target);
        }
      }
      // The next turn worth mentioning: the first vertex ahead that bends the
      // route by more than twenty-five degrees. Anything less is a taxiway
      // curving, which you simply follow.
      let turn = null;
      for (let i = at.i; i < points.length - 1; i += 1) {
        const a = points[i - 1] ?? points[i];
        const b = points[i];
        const c = points[i + 1];
        const first = Math.atan2(b.lon - a.lon, b.lat - a.lat);
        const next = Math.atan2(c.lon - b.lon, c.lat - b.lat);
        let bend = ((next - first) * 180) / Math.PI;
        while (bend > 180) bend -= 360;
        while (bend < -180) bend += 360;
        if (Math.abs(bend) < 25) continue;
        turn = { bend, distance: metres(at.point, points[at.i]) + length(points.slice(at.i, i + 1)) };
        break;
      }
      const name =
        (state.target.hold ? 'HOLD ' : '') +
        (state.target.ref || (state.kind === 'runway' ? 'RWY' : 'apron'));
      const cue = turn
        ? ` · ${turn.bend < 0 ? 'left' : 'right'} in ${Math.max(0, Math.round(turn.distance / 10) * 10)} m`
        : '';
      return { text: `TAXI ${name} · ${Math.round(remaining)} m${cue}`, points, done: false };
    },
  };
}
