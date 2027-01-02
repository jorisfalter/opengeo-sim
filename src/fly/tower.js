// The field you are at, alive: its aeroplanes, its controller, and you.
//
// aerodrome.js decides who moves, radio.js how it is said; this file puts the
// aeroplanes on the ground they are on, and does the one thing neither of
// them can, which is talk to you. You call with one button (or Y), and what
// it says depends on where you are: on the stand it asks for taxi, at the
// holding point for take-off, in the air for the approach. The clearance you
// get is not a script. "Hold short, traffic on two mile final" is said
// because there is an aeroplane two miles out, and you can look at it.
import {
  Cartesian3, Cartographic, HeadingPitchRoll, Transforms,
  TranslationRotationScale, sampleTerrainMostDetailed,
} from 'cesium';
import { asset, fetchData } from '../base.js';
import { promptFetch } from './steadyfetch.js';
import { LEAD_IN_S, MOST_ON_ONE, STRIP_M, TOWER_M, createAerodrome, jetSize, longestM, offset, ownStand, piston, place, spanOf, standing, stripGround } from './aerodrome.js';
import { HIDDEN, PROP, SHOWN, noseFirst, propScale } from './airframes.js';
import {
  fieldTraffic, hash as unit, jetShare, lightOutside, lightShare, lightType, localHour, onStands, perHour, pickRoute, registration,
} from './movements.js';
import { sunPosition } from './sun.js';
import { cleared, hourIn, lightFlying, mayGo } from './vfr.js';
import { MIN_LENGTH_M, STEEP_PCT, approachEnds, windRunways } from './approach.js';
import { groundAt, metres } from './ground.js';
import { sharedLiveries } from './livery.js';
import { createApron, onGlobe, slopeOf, slopePoints, still as standingBy, working } from './apron.js';
import { createApronFleet } from './apronfleet.js';
import { airlineLand } from './accents.js';
import { createEnroute, heightWords } from './enroute.js';
import { phrase, windWords } from './radio.js';
import { landsHere, letsGo, nextStation, saidName, wantedField } from './station.js';
import { createDesks } from './desks.js';
import { byCompass } from './compass.js';
import { GAP_S, createTrafficInfo } from './trafficinfo.js';

const FT = 0.3048;
const DEG = Math.PI / 180;
// The model stands on its wheels this far below its own middle.
const WHEELS = 3.95;
const LIVERIES = 8;
// The light aircraft of build-light.mjs: its own wheels, its own paint.
const LIGHT_WHEELS = 1.25;
// The models' bounding spheres at scale 1, for the lamps (craftlights.js),
// which have to be spread as far as minimumPixelSize enlarges the model.
const LINER_RADIUS = 29.4;
const LIGHT_RADIUS = 8.1;
const LIGHT_LIVERIES = 4;
const TAKE_ON_M = 26000;
// A strip is taken on from much nearer, and not from high above it: nothing on
// it can be seen from further, there are four times as many of them as there
// are airports, and each one is a question to OpenStreetMap's shared server.
const STRIP_ON_M = 9000;
const STRIP_BELOW_M = 2500;
const wrap = (deg) => ((((deg + 180) % 360) + 360) % 360) - 180;
const hash = (text) => [...String(text)].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);

// The most aeroplanes the moving traffic starts with on its stands, and the
// most that are planned on the stands it does not use. How many of those are
// drawn at once is `standing`, nearest first.
const MOST_PARKED = 22;
const MOST_STANDING = 160;
// How often the ones that only stand there are looked at again.
const STANDING_MS = 2000;
// A field is run for a while before it is shown: up to half a second of work
// at a hub, so it is done this much at a time and no more than once a frame.
// Where a frame takes long the share of it counts instead: a fixed five
// milliseconds of a two-second frame would keep the field empty for minutes.
const LEAD_SLICE_MS = 5;
const LEAD_SHARE = 0.2;
const FRAME_MS = 16;
// The vehicles round the aeroplanes: round this many stands, nearest first, and not from high up.
const SETS = { screen: 80, touch: 20 };
const SETS_BELOW_M = 1500;

export function createTower(viewer, { radio, traffic, nearest, around = () => [], area, report, sky = () => null, qnh, sign, when = () => Date.now() / 1000, night = () => 0, vehicles = true, minRunwayM = 0, max = 30, standing: mostStanding = max < 20 ? 12 : 60 }) {
  let sim = null;
  let field = null;
  let building = null;
  const failed = new Map();
  let enabled = true;
  const shown = new Map(); // craft id to entity
  const placed = new Set(); // ids of the ones that only stand there, and are drawn
  let stoodAt = 0;
  let asked = 0;
  let firstAsked = null;
  let runwayHeights = null;
  // Each airline in its own colours, repainted from one of the models here.
  const liveries = sharedLiveries(asset('fly/liners/0.glb'));
  const propLiveries = sharedLiveries(asset('fly/props/0.glb'));
  // A strip with no tower: its aeroplanes fly, and nobody speaks. What such a
  // field should sound like on the radio is not decided, so it sounds as it
  // did before there was anything on it.
  let quiet = false;

  // What the controller has told you, and so what you may do next.
  let mine = null; // null | 'taxi' | 'hold' | 'takeoff' | 'inbound' | 'land' | 'reverse'
  let waitingSince = 0;
  let landOn = null; // the runway you were cleared to land on
  let wasAirborne = false;
  let lastOffer = null;
  let tuned = null; // the field you chose yourself
  let goal = null; // where the plan ends, as last heard
  let here = null; // you, as last seen
  let kept = null; // the stand that is being kept for you
  let way = null; // how far to go, and to the top of descent: main.js
  let arrived = false; // landed, and not off the runway yet
  let onFinalS = 0; // on final with the tower's call unanswered
  let toJoin = false; // on the approach before the field was ready

  // Opening the field waits for both files. Give each one retry and at
  // most eight seconds of silence per try, including halfway through the
  // body. After a temporary failure the next field can ask again.
  const readTable = (name) => fetchData(asset(`airports/${name}.json`), { fetchImpl: promptFetch, tries: 2 });
  let table = null; // the frequencies, when they are in
  let asking = null;
  const loadTable = () => (asking ??= readTable('frequencies')
    .then((json) => { table = json?.airports ?? null; })
    .catch((error) => { if (!error.answered) asking = null; }));
  // How many light aircraft a day a field really has, where that is counted
  // (movements.js); without the file every field has what its kind has.
  let counts = null;
  let counting = null;
  const loadCounts = () => (counting ??= readTable('lightcounts')
    .then((json) => { counts = json?.airports ?? null; })
    .catch((error) => { if (!error.answered) counting = null; }));
  // Who you talk to: desks.js. What it says goes out under that desk's name,
  // which can be a field that is no longer drawn here.
  const desks = createDesks({
    table: () => table,
    say: (kind, from, extra) => transmit(kind, from, { ...extra, bye: extra.to?.field.ident !== from.field.ident }),
  });
  const transmit = (kind, from, extra = {}, options = {}) =>
    radio.transmit(phrase(kind, { sign: sign(), ...extra }), { station: from.name, sign: sign(), land: from.field?.country, mine: true, ...options });
  const windSaid = () => windWords(field ? byCompass(report(field), field.lat, field.lon) : report(field));
  const facts = (extra = {}) => ({
    sign: sign(), runway: sim?.departing.runway, wind: windSaid(), qnh: qnh(), ...extra,
  });
  // Answering is being on that frequency.
  const tell = (kind, extra = {}, { unit = 'tower', ...options } = {}) => transmit(kind, desks.on(field, unit), facts(extra), options);
  const label = (desk) => `${desk.name}${desk.mhz ? ` ${desk.mhz}` : ''}`;
  const passing = (me) => (Number.isFinite(me.altFt) ? heightWords(me.altFt) : 'with you');
  const enroute = area ? createEnroute({ desks, area, say: (kind, from, extra) => transmit(kind, from, extra) }) : null;
  // Whoever has you says who is coming near: trafficinfo.js. The field's own
  // aeroplanes that are off the ground, and the sky's when that is drawn.
  // Its own gap is in simulated seconds; at eight times the speed that is five
  // real ones, and a call takes twelve to say, so the wall clock has a say too.
  let pointedOut = -Infinity;
  const trafficInfo = createTrafficInfo({
    say: (text, back) => { pointedOut = performance.now(); transmit('instruct', desks.desk, { text, back }); },
  });
  const inTheAir = () => [
    ...(sim ? sim.crafts.filter((c) => Number.isFinite(c.lat)).map((c) => ({
      id: `${field?.ident}/${c.id}`, lat: c.lat, lon: c.lon, ft: (c.alt / FT) + (field?.elevationFt ?? 0), heading: c.heading, type: c.type, aglM: c.alt,
    })) : []),
    ...(traffic.list ?? []).filter((c) => !c.onGround).map((c) => ({
      id: `s${c.callsign}`, lat: c.lat, lon: c.lon, ft: c.ft, heading: c.heading / DEG, type: c.type,
    })),
  ];

  /** What of a field's light aircraft fly in its weather and its light, now or at this second. */
  const flyingAt = (at, second = when()) => lightFlying(sky(at), at, sunPosition(second * 1000, at.lat, at.lon).elevationDeg);

  async function open(place_) {
    const [ground] = await Promise.all([
      groundAt(place_.lat, place_.lon).catch(() => null),
      traffic.load().catch(() => null),
      loadTable(),
      loadCounts(),
    ]);
    const wind = report(place_);
    // An airport is flown from its runways of 1,400 m and more, as it was. A
    // field that has none is a strip, and is flown from what it has.
    const small = !approachEnds(place_, STRIP_M).some((e) => e.lengthM >= TOWER_M);
    const least = small ? STRIP_M : Math.max(TOWER_M, minRunwayM);
    const ends = windRunways(place_, wind, least, Math.min(least, MIN_LENGTH_M)).filter((e) => e.usable);
    if (!ends.length) return null;
    // A strip is nothing without somewhere to stand, and that needs the map:
    // without it whoever landed would have nowhere to go but out of sight.
    // Asked again in five minutes, not sooner; the service is shared.
    if (small && !ground) return 'later';
    let landing = ends[0].end;
    // A parallel for the departures if there is one, then the same runway,
    // then anything the wind allows.
    const parallel = (e) => e.end.pair !== landing.pair && Math.abs(wrap(e.end.course - landing.course)) < 12;
    let departures = [...ends.filter(parallel), ends[0], ...ends.slice(1).filter((e) => !parallel(e) && e.head > -4 && Math.abs(e.cross ?? 0) < 20)]
      .map((e) => e.end);
    // Up a mountain the wind has no say: Courchevel and Lukla are landed on
    // uphill and left downhill, by everybody, always.
    const oneWay = Math.abs(landing.slopePct ?? 0) >= STEEP_PCT;
    if (oneWay) {
      const pair = ends.filter((e) => e.end.pair === landing.pair).map((e) => e.end);
      landing = pair.find((e) => e.slopePct > 0) ?? landing;
      departures = [pair.find((e) => e.slopePct < 0) ?? landing];
    }
    const { table } = traffic;
    // Who flies here and how often: movements.js, the same numbers the sky
    // between fields is flown with.
    const busy = fieldTraffic(table, place_, counts?.[place_.ident]);
    // Beside airliners the light aircraft stand where an airliner does not fit.
    const room = (ground?.stands ?? []).filter(ownStand).length;
    // On the stands to begin with: as many as this field has on the ground
    // at this hour, so a hub's apron is full, fuller at night, and Lilongwe's
    // has one or two. The first of them are the ones that will move.
    const there = Math.round(onStands(busy, localHour(place_.lon, when()), room));
    let filling = true; // the stands, before anybody moves
    // The hour's movements, the light aircraft among them and the jets among
    // those, with whoever the weather and the dark keep on the ground taken
    // out (vfr.js). The sky is the one over the field now; the sun is where
    // it will be, so that a gap drawn at dusk ends at dawn.
    const jets = jetShare(busy, place_);
    const hour = (ahead = 0) => {
      const at = when() + ahead;
      const local = localHour(place_.lon, at);
      return hourIn(perHour(busy, local), lightShare(busy, local), jets, flyingAt(place_, at));
    };
    // And of the ones on the stands: an airliner always, a light aircraft by
    // the same shares, drawn again every half hour so that none waits all day.
    const goes = (craft) => (String(craft.airline).startsWith('ga')
      ? mayGo(craft.type, flyingAt(place_), unit('goes', craft.sign, Math.floor(when() / 1800))) : 2);
    let n = Math.floor(Math.random() * 1000);
    const name = () => {
      n += 1;
      // An airliner or somebody's own aeroplane: on the stands as many of
      // those as stand outside, and after that as many as fly at this hour.
      const now = filling ? null : hour();
      const small = filling ? lightOutside(busy, room) / Math.max(1, there) : now.light;
      const airliner = table && busy.routes.length && unit('light', place_.ident, n) >= small;
      // Each airline as often as it really flies here, so a field's types
      // and liveries come in the proportions its timetable has them.
      const picked = airliner ? pickRoute(busy, unit('pick', place_.ident, n)) : null;
      if (picked) {
        const { route, away } = picked;
        const airline = table.airlines[route[0]];
        const number = 100 + (hash(`${n}/${route[0]}`) % 8900);
        const type = String(table.equipment[route[3]] ?? '');
        return { sign: `${airline[2] || airline[0]} ${number}`.toUpperCase(), airline: airline[0], type, away };
      }
      // Nobody's airline: a light aircraft registered where the field is.
      return { sign: registration(place_.country, n), airline: `ga${n % LIVERIES}`, type: lightType({ jets: now ? now.jets : jets }, place_, unit('jet', place_.ident, n)) };
    };
    // A field busier in real life than its two runways here can take, and
    // Atlanta, Denver and Haneda are, on four and more, is drawn at what they
    // can take: the simulator knows, once it is made, whether they are two.
    let made = null;
    const rate = (ahead = 0) => Math.min(made?.most ?? MOST_ON_ONE, hour(ahead).perHour);
    // Where the map has the runway and no way from it to a place to stand,
    // which is most strips, the aeroplanes stand on an apron laid out beside
    // it (aerodrome.js decides whether it is needed). On the side where the
    // map has anything at all, a stand or a stretch of taxiway; failing that
    // the side where the ground is most nearly level with the runway. Not when
    // the map could not be asked: no answer is not "there is nothing here".
    let apron = null;
    const out = departures.find((end) => end.pair === landing.pair) ?? landing;
    const airline = busy.routes.length > 0;
    const mapped = ground ? [...(ground.stands ?? []), ...[...(ground.onTaxiway ?? [])].map((id) => ground.nodes.get(id))]
      .filter(Boolean).map((p) => place(out, p).right).filter((right) => Math.abs(right) < 600) : [];
    if (mapped.length) apron = { side: mapped.reduce((a, b) => a + b, 0) > 0 ? 1 : -1, airline };
    else if (ground) {
      const sides = await Promise.all([1, -1].map(async (side) => {
        const spots = [offset(out, 60), ...stripGround(landing, out, { side, airline }).stands].map((p) => Cartographic.fromDegrees(p.lon, p.lat));
        await sampleTerrainMostDetailed(viewer.terrainProvider, spots).catch(() => null);
        const [runway, ...stands] = spots.map((p) => p.height ?? 0);
        return { side, off: Math.max(...stands.map((h) => Math.abs(h - runway))) };
      }));
      // Equal on a flat field, and then it is the same side for everybody.
      const flat = Math.abs(sides[0].off - sides[1].off) < 0.5;
      apron = { side: flat ? (unit('apron', place_.ident) < 0.5 ? 1 : -1) : sides[0].off < sides[1].off ? 1 : -1, airline };
    }
    made = createAerodrome({ landing, departures, graph: ground, apron, perHour: rate, parked: Math.min(MOST_PARKED, there), name, say: heard, goes, ends: approachEnds(place_, STRIP_M) });
    made.still = made.stands.length ? standing(ground?.stands, {
      want: Math.min(MOST_STANDING, there - made.crafts.length), name, clear: made.stands.flatMap((s) => [s.at, { ...s.spot, heading: s.at.heading }]),
    }) : [];
    filling = false;
    // Tugs, loaders and trucks, where airliners stand on real stands: apron.js.
    if (vehicles && airline && ground && made.stands.length && !made.laidOut) {
      const share = working(localHour(place_.lon, when()));
      made.apron = createApron(made.stands, (c) => unit('busy', c.sign ?? c.id) < share);
      made.standby = made.still.map((c) => ({ c, origin: { lat: c.lat, lon: c.lon, course: c.heading, h: 0 }, slope: null, set: standingBy(c, share) })).filter((s) => s.set.length);
      for (const s of [...made.apron.stands, ...made.standby]) s.points = slopePoints(s.origin);
    }
    await level(made, small);
    // As it would be had you been here all along: somebody on final, somebody
    // taxiing, somebody at the hold.
    let from = performance.now();
    let slice = LEAD_SLICE_MS;
    for (let left = LEAD_IN_S; left > 0; left -= 1) {
      made.lead(1);
      const now = performance.now();
      if (now - from < slice) continue;
      await new Promise((resolve) => { setTimeout(resolve, FRAME_MS); });
      from = performance.now();
      slice = Math.max(LEAD_SLICE_MS, (from - now) * LEAD_SHARE);
    }
    // What the weather let fly when this was made, for the day it clears.
    Object.assign(made, { quiet: small, least, oneWay, mostlyLight: busy.light > busy.airline, pistons: lightFlying(sky(place_), place_).piston });
    return made;
  }

  /**
   * Stands every point the traffic will use on the terrain under it. Asked
   * once per twenty metres: the taxiways are shared and so is the ground.
   * A strip has a few dozen points and is often on a hillside, where twenty
   * metres is a metre or two of height: there every point is asked for itself,
   * or a Cessna stands in the air or in the slope.
   */
  async function level(made, fine = false) {
    const strips = [made.landing, made.departing].map((end) => Array.from({ length: 13 }, (_, i) => offset(end, (end.lengthM * i) / 12)));
    const cells = new Map();
    const cell = fine ? (p) => `${Math.round(p.lat * 1e6)},${Math.round(p.lon * 1e6)}`
      : (p) => `${Math.round(p.lat * 5000)},${Math.round(p.lon * 3500)}`;
    const served = made.apron ? [...made.apron.stands, ...made.standby] : [];
    const points = [...made.points, ...made.still, ...strips.flat()];
    for (const p of points) if (!cells.has(cell(p))) cells.set(cell(p), Cartographic.fromDegrees(p.lon, p.lat));
    // How a stand slopes shows under a truck: those points each for themselves.
    const slopes = served.flatMap((s) => s.points).map((p) => [p, Cartographic.fromDegrees(p.lon, p.lat)]);
    await sampleTerrainMostDetailed(viewer.terrainProvider, [...cells.values(), ...slopes.map(([, at]) => at)]);
    for (const p of points) p.h = cells.get(cell(p)).height;
    for (const [p, at] of slopes) p.h = at.height;
    // On the height its aeroplane is drawn at, which is the one of its cell.
    for (const s of served) { s.slope = slopeOf(s.points); s.origin.h = (s.c ? s.c.h : s.stand.out.line[0].h) ?? s.points[0].h ?? NaN; }
    runwayHeights = new Map(strips.map((strip, i) => [[made.landing, made.departing][i], strip.map((p) => p.h ?? 0)]));
  }
  const runwayHeight = (end, along) => {
    const list = runwayHeights?.get(end);
    if (!list) return 0;
    const at = Math.min(11.999, Math.max(0, (along / end.lengthM) * 12));
    const i = Math.floor(at);
    return list[i] + (list[i + 1] - list[i]) * (at - i);
  };

  /** Something happened out there; is it worth hearing? */
  function heard(kind, craft) {
    if (!sim || quiet) return;
    // You hear the frequency you are on, and nothing of the others.
    const works = desks.at(field, ['push', 'taxi', 'vacated'].includes(kind) ? 'ground' : 'tower');
    if (!desks.is(field, works.unit)) return;
    const words = {
      sign: craft.sign, runway: ['inbound', 'clearedLand'].includes(kind) ? sim.landing.runway : sim.departing.runway,
      wind: windSaid(), qnh: qnh(), stand: craft.stand?.ref, tower: works.name, side: craft.turn < 0 ? 'left' : 'right',
      backtrack: sim.backtrack,
    };
    const light = String(craft.airline).startsWith('ga');
    const lines = phrase(kind === 'push' && light ? 'taxiOut' : kind, words);
    if (lines.length) {
      radio.transmit(lines, {
        station: works.name, sign: craft.sign, land: field.country,
        craftLand: light ? field.country : airlineLand(craft.airline),
      });
    }
  }

  function entityFor(craft) {
    let entity = shown.get(craft.id);
    if (entity) return entity;
    // The airline's own paint where it is known; nobody's, by a hash, where
    // it is not. Not there yet means not drawn yet, for a frame or two.
    const small = piston(craft.type);
    const prop = propScale(craft.type);
    const own = small ? null : (prop ? propLiveries : liveries).url(craft.airline);
    if (own === undefined) return null;
    const livery = hash(craft.airline ?? craft.id) % LIVERIES;
    const size = prop || jetSize(craft.type);
    // How far its wheels are under its middle, as drawn.
    craft.wheels = small ? LIGHT_WHEELS : (prop ? PROP.wheels : WHEELS) * size;
    // For its lamps (craftlights.js): which airframe they hang on, and how big.
    craft.light = small;
    craft.prop = prop > 0;
    craft.size = small ? 1 : size;
    craft.gearNode = new TranslationRotationScale();
    craft.shadeNode = new TranslationRotationScale();
    // Propellers stand still on the stand and are a disc everywhere else.
    const turning = craft.prop && craft.phase !== 'parked';
    craft.turning = turning;
    entity = viewer.entities.add({
      model: {
        ...(small
          ? { uri: asset(`fly/light/${livery % LIGHT_LIVERIES}.glb`), minimumPixelSize: 5, maximumScale: 6 }
          : prop ? { uri: own ?? asset(`fly/props/${livery % PROP.schemes}.glb`), scale: size, minimumPixelSize: 5, maximumScale: 6 * size }
          : { uri: own ?? asset(`fly/liners/${livery}.glb`), scale: size, minimumPixelSize: 5, maximumScale: 6 * size }),
        nodeTransformations: {
          gear: craft.gearNode, shade: craft.shadeNode,
          ...(prop && {
            still: new TranslationRotationScale(undefined, undefined, turning ? HIDDEN : SHOWN),
            spin: new TranslationRotationScale(undefined, undefined, turning ? SHOWN : HIDDEN),
          }),
        },
      },
      position: Cartesian3.ZERO,
    });
    shown.set(craft.id, entity);
    return entity;
  }

  const hpr = new HeadingPitchRoll();
  // What craftlights.js needs to hang the lamps on each moving aeroplane.
  let lit = [];
  function draw(me) {
    const seen = new Set(placed);
    lit = [];
    // An aeroplane has no position until its first step, and a paused flight
    // takes none: drawn like that it is NaN, and one NaN stops the renderer.
    // At a hub there are more than `max`: one on its stand counts as three
    // times as far, so that what is left out is parked and not on final.
    const near = sim.crafts.filter((c) => Number.isFinite(c.lat)).map((c) => ({ c, d: metres(me, c) * (c.phase === 'parked' ? 3 : 1) })).sort((a, b) => a.d - b.d).slice(0, max);
    for (const { c } of near) {
      const end = c.phase === 'final' || c.phase === 'landing' ? sim.landing : c.end ?? sim.departing;
      let ground;
      if (['final', 'landing', 'takeoff', 'climb', 'ready', 'lineup'].includes(c.phase)) ground = runwayHeight(end, place(end, c).along);
      else {
        const line = c.phase === 'parked' || c.phase === 'push' ? c.stand?.out : c.path;
        ground = nearHeight(line, c.phase === 'parked' ? 0 : c.s ?? 0);
      }
      if (!Number.isFinite(ground)) continue;
      c.ground = ground; // for the tug on its nose wheel
      const entity = entityFor(c);
      if (!entity) continue;
      seen.add(c.id);
      const position = Cartesian3.fromDegrees(c.lon, c.lat, ground + c.alt + c.wheels + 0.06);
      entity.position = position;
      noseFirst(c.heading * DEG, c.pitch * DEG, (c.bank ?? 0) * DEG, hpr);
      entity.orientation = Transforms.headingPitchRollQuaternion(position, hpr);
      // Told through the entity: Cesium copied the two nodes it was made
      // with, so changing them alone left the gear down and the shadow on.
      const up = c.gear === 0 ? 0.001 : 1;
      if (c.gearNode.scale.x !== up) entity.model.nodeTransformations.gear.scale = c.gearNode.scale = new Cartesian3(up, up, up);
      const under = c.alt < 1.5 ? 1 : 0.001;
      if (c.shadeNode.scale.x !== under) entity.model.nodeTransformations.shade.scale = c.shadeNode.scale = new Cartesian3(under, under, under);
      if (c.prop && c.turning !== (c.phase !== 'parked')) {
        c.turning = !c.turning;
        entity.model.nodeTransformations.still.scale = c.turning ? HIDDEN : SHOWN;
        entity.model.nodeTransformations.spin.scale = c.turning ? SHOWN : HIDDEN;
      }
      // Landing lights: seen from far off long before the aeroplane is.
      lit.push({
        id: c.id, lat: c.lat, lon: c.lon, alt: ground + c.alt + c.wheels + 0.06,
        heading: c.heading, pitch: c.pitch, bank: c.bank ?? 0, size: c.size, light: c.light, prop: c.prop, phase: c.phase,
        radius: c.light ? LIGHT_RADIUS : c.prop ? PROP.radius : LINER_RADIUS, pixels: 5, most: 6 * c.size,
        landing: ['final', 'takeoff', 'landing', 'climb'].includes(c.phase) && c.alt < 3000,
      });
    }
    for (const [id, entity] of shown) if (!seen.has(id)) { viewer.entities.remove(entity); shown.delete(id); }
  }
  /**
   * The aeroplanes that only stand there: the nearest of them, put down once.
   * They are not in the traffic and never move, so nothing about them is
   * done per frame; every couple of seconds is often enough to notice that
   * you have taxied to the other end of the field.
   */
  function stand(me) {
    const still = sim.still ?? [];
    // Nobody stands where you are: a start on a stand, or the stand your own
    // taxi in ends on. Rolling, only the one you are about to drive into —
    // a taxilane passes fifty metres and more from the stands along it.
    // And never further out than your wings reach: a route in ends beside
    // other aeroplanes now, and the neighbours are to stay where they are.
    if (me.onGround) {
      const [near, per] = me.speed > 2 ? [22, 0.5] : [30, 0.6];
      const reach = (c) => Math.min(near + c.span * per, Number.isFinite(me.span) ? (c.span + me.span) / 2 : Infinity);
      for (let i = still.length - 1; i >= 0; i -= 1) if (metres(me, still[i]) < reach(still[i])) still.splice(i, 1);
    }
    const near = new Set(still.map((c) => ({ c, d: metres(me, c) })).sort((a, b) => a.d - b.d).slice(0, mostStanding).map(({ c }) => c));
    for (const c of near) {
      if (placed.has(c.id) || !Number.isFinite(c.h)) continue;
      // Its paint not there yet: tried again next time round.
      const entity = entityFor(c);
      if (!entity) continue;
      const position = Cartesian3.fromDegrees(c.lon, c.lat, c.h + c.wheels + 0.06);
      entity.position = position;
      entity.orientation = Transforms.headingPitchRollQuaternion(position, noseFirst(c.heading * DEG, 0, 0, hpr));
      placed.add(c.id);
    }
    const ids = new Set([...near].map((c) => c.id));
    for (const id of placed) {
      if (ids.has(id)) continue;
      viewer.entities.remove(shown.get(id));
      shown.delete(id); placed.delete(id);
    }
  }
  // What is drawn of the vehicles now: which sets are at rest, and since when.
  let fleet = null;
  let restKey = '';
  let nearSets = [];
  let setsAt = 0;
  function serve(dt, me) {
    const { apron, standby } = sim;
    if (!apron) return;
    apron.update(dt);
    const now = performance.now();
    const low = me.aglM < SETS_BELOW_M;
    if (low) fleet ??= createApronFleet(viewer, field, { h: sim.stands[0].out.line[0].h ?? 0, reach: max < 20 ? 1500 : 2500 });
    if (!fleet) return;
    fleet.show(low);
    if (!low) return;
    fleet.light(Math.min(1, night() * 1.3), now / 1000);
    if (now - setsAt > STANDING_MS || !nearSets.length) {
      setsAt = now;
      // Only round an aeroplane that is drawn, none of a stand you are on, and
      // none where the terrain gave no height: at 0 they would hang in the air.
      const shut = me.onGround ? (me.span ?? 30) / 2 + 12 : 0;
      nearSets = [...apron.stands.filter((s) => !s.craft || shown.has(s.craft.id)), ...standby.filter((s) => placed.has(s.c.id))]
        .map((s) => ({ s, d: metres(me, s.origin) })).filter(({ s, d }) => d > shut && Number.isFinite(s.origin.h))
        .sort((a, b) => a.d - b.d).slice(0, max < 20 ? SETS.touch : SETS.screen).map(({ s }) => s);
    }
    const driving = nearSets.filter((s) => s.moving);
    const resting = nearSets.filter((s) => !s.moving);
    const key = resting.map((s) => (s.c ? s.c.id : `${s.stand.ref}${s.origin.lat}/${s.craft?.id ?? ''}/${s.u.loader.s > 0}`)).join();
    const of = (s) => (s.set ? s.set.map((v) => ({ ...v, ...onGlobe(s, v) })) : apron.vehicles(s));
    if (key !== restKey) { restKey = key; fleet.rest(resting.flatMap(of)); }
    fleet.moving(driving.flatMap(of));
  }
  function nearHeight(track, s) {
    if (!track) return NaN;
    let i = 1;
    while (i < track.line.length - 1 && track.at[i] < s) i += 1;
    const a = track.line[i - 1].h; const b = track.line[i].h;
    const t = track.at[i] > track.at[i - 1] ? Math.min(1, Math.max(0, (s - track.at[i - 1]) / (track.at[i] - track.at[i - 1]))) : 0;
    return a + (b - a) * t;
  }

  function close() {
    for (const entity of shown.values()) viewer.entities.remove(entity);
    shown.clear(); placed.clear();
    fleet?.destroy(); fleet = null; restKey = ''; nearSets = [];
    sim = null; field = null; mine = null; landOn = null; kept = null; quiet = false;
  }

  /** Knots of wind from behind on this runway. */
  function tailwind(end) {
    const wind = report(field);
    if (!wind || !Number.isFinite(wind.windKt) || !Number.isFinite(wind.windDeg)) return 0;
    return -wind.windKt * Math.cos((wind.windDeg - end.course) * DEG);
  }

  /** What is in the way of you having the runway, in words, or null. */
  function blocked(end) {
    const found = sim.conflict(end);
    if (!found) return null;
    if (found.kind === 'final') return `traffic on ${Math.max(1, Math.round(found.craft.out / 1852))} mile final`;
    return found.craft.phase === 'landing' ? 'landing traffic on the runway' : 'departing traffic on the runway';
  }
  /** To the frequency you were given: the readback, and the call over there. */
  function change(me) {
    const landed = desks.landed;
    const { from, to } = desks.go();
    if (from) transmit('readback', from, { to });
    const call = (text) => transmit('checkIn', to, { to, text });
    if (to.unit === 'control') {
      const plan = way?.planFt ?? null;
      const climbing = plan !== null && !enroute.down && me.altFt < plan - 700;
      const low = enroute.down || (way && way.todIn < 0);
      const want = climbing ? `climb ${heightWords(plan)}` : low ? 'continue descent' : `maintain ${heightWords(me.altFt)}`;
      call(`${climbing ? 'passing ' : ''}${passing(me)}${climbing ? `, climbing ${heightWords(plan)}` : ''}${goal ? `, to ${saidName(goal)}` : ''}`);
      transmit('identified', to, { text: `${want}, own navigation`, back: want[0].toUpperCase() + want.slice(1) });
    } else if (to.unit === 'departure' || (to.unit === 'approach' && to.field.ident !== goal?.ident && me.aglM < 2500 && !landsHere(me, { field: to.field, going: goal, tuned }))) {
      call(`passing ${passing(me)}`);
      transmit('identified', to, { text: goal ? 'resume own navigation' : 'own navigation, report leaving the area', back: 'Own navigation' });
    } else if (to.unit === 'approach') {
      call(`${passing(me)}, inbound for landing`);
      join(me);
    } else if (to.unit === 'ground' || (landed && me.onGround)) {
      call('runway vacated');
      transmit('welcome', to);
      mine = null;
    } else if (me.onGround) {
      call(`holding point runway ${sim?.departing.runway ?? ''}, ready for departure`.replace('  ', ' '));
      if (sim) askTakeoff(me);
    } else call(sim && to.field.ident === field.ident ? `${Math.max(1, Math.round(sim.player.out / 1852))} mile final runway ${(sim.player.end ?? sim.landing).runway}` : 'inbound');
  }
  function join(me) {
    if (!sim || (desks.desk && desks.desk.field.ident !== field.ident)) {
      // Their field is still being made ready, or the one you left is still
      // open (the approach has you from 65 km, its field opens at 45). They
      // have you all the same: answering from the open field put you back on
      // its frequency, to be sent on again, and again (Joris, 2027-01-02).
      toJoin = true;
      if (desks.desk) transmit('identified', desks.desk, { text: `continue${way ? `, expect runway ${way.end.runway}` : ''}`, back: 'Wilco' });
      return;
    }
    toJoin = false;
    mine = 'inbound';
    const down = enroute && !enroute.down && way && me.altFt > way.joinFt + 1500 ? heightWords(Math.max(way.joinFt, 2000)) : null;
    if (enroute) enroute.down = true;
    tell('joinFinal', { down, runway: sim.landing.runway, ahead: sim.ahead(metres(me, sim.landing)).length }, { unit: 'approach' });
  }
  /** The tower while its field is not ready: the runway is still yours to be given. */
  function blindLanding(me, going) {
    if (!sim && me.onGround && mine === 'land') { mine = null; landOn = null; }
    if (sim || !way || !going || me.onGround || mine === 'land' || longestM(going) <= TOWER_M) return;
    const p = place(way.end, me);
    const off = Math.abs(wrap(me.heading - way.end.course));
    if (p.along > -500 || p.along < -9000 || Math.abs(p.right) > 1200 || off > 40 || me.aglM > 900) return;
    mine = 'land'; landOn = way.end.runway;
    transmit('clearedLand', desks.on(going, 'tower'), { runway: landOn, wind: windWords(byCompass(report(going), going.lat, going.lon)) });
  }
  function askTakeoff() {
    const on = sim.player.on === 'runway';
    const why = on ? (sim.conflict(sim.departing)?.kind === 'runway' ? blocked(sim.departing) : null) : blocked(sim.departing);
    if (!why) clearTakeoff();
    else { mine = 'hold'; waitingSince = performance.now(); tell(on ? 'say' : 'holdShort', { why, text: `hold position, ${why}` }); }
  }
  const clearTakeoff = () => { mine = 'takeoff'; sim.hold(true); tell('clearedTakeoff'); };

  return {
    get enabled() { return enabled; },
    get field() { return field; },
    /** What of this field's light aircraft fly in this weather and this light (vfr.js): `__fly.tower.flying`. */
    get flying() { return field ? flyingAt(field) : null; },
    get sim() { return sim; },
    get clearance() { return mine; },
    /**
     * Everybody on a stand or on the way to one, as { lat, lon, span }: what
     * a taxi route in has to keep clear of. Nothing while no field is open.
     */
    occupied() {
      if (!sim) return [];
      return [
        ...sim.crafts.filter((c) => c.stand).map((c) => ({ lat: c.stand.at.lat, lon: c.stand.at.lon, span: spanOf(c.type) })),
        ...(sim.still ?? []).map((c) => ({ lat: c.lat, lon: c.lon, span: c.span })),
      ];
    },
    /** The stand your route ends on, kept for you; `null` when you have none. */
    reserve(spot, span) {
      if (!sim || spot === kept) return;
      kept = spot;
      sim.reserve(spot, span);
    },
    /** The moving aeroplanes as drawn this frame, for their lamps (craftlights.js). */
    get lit() { return enabled && sim ? lit : []; },
    /** The vehicles on the apron, for the checks. */
    get apron() { return sim?.apron ? { stands: sim.apron.stands.length, standby: sim.standby.length, near: nearSets.length, boxes: fleet?.boxes ?? [0, 0] } : null; },
    /** Whether the field has you on a runway: your strobes go on there (craftlamps.js). */
    get onRunway() { return Boolean(enabled && sim && sim.player.on === 'runway'); },
    /** For the map. */
    get list() {
      return sim ? sim.crafts.filter((c) => Number.isFinite(c.lat)).map((c) => ({
        lat: c.lat, lon: c.lon, heading: c.heading * DEG, callsign: c.sign, spoken: c.sign, type: c.type,
        ft: (c.alt / FT) + (field?.elevationFt ?? 0), vsFt: 0, relativeFt: 0, from: '', to: '', airline: c.airline,
      })) : [];
    },

    toggle(on) {
      enabled = on ?? !enabled;
      if (!enabled) { close(); desks.drop(); radio.station(null); radio.offer(null); radio.status(null); }
      return enabled;
    },

    /** You pressed the button. Returns 'taxi' when a route should be drawn. */
    call(me) {
      if (desks.due) { change(me); return null; }
      if (!sim || quiet) { radio.transmit([{ from: 'pilot', text: `Radio check, ${sign()}` }], { station: '', sign: sign(), mine: true }); return null; }
      if (me.onGround) {
        const on = sim.player.on === 'runway';
        if (mine === 'takeoff') { tell('clearedTakeoff'); return null; }
        if (on || lastOffer === 'takeoff') {
          askTakeoff();
          return null;
        }
        mine = 'taxi';
        tell('taxi', {}, { unit: 'ground' });
        return 'taxi';
      }
      if (sim.player.on === 'final' || sim.player.on === 'against') return null;
      // Going somewhere else: this tower has nothing to clear you for.
      if (!landsHere(me, { field, going: goal, tuned }) && goal) return null;
      transmit('checkIn', desks.on(field, 'approach'), { to: desks.desk, text: `${passing(me)}, inbound for landing` });
      join(me);
      return null;
    },

    /** The next tower round, in the air. Returns the field, or null. */
    tune(me) {
      if (me.onGround) return null;
      const list = around(me);
      if (goal && !list.some((f) => f.ident === goal.ident) && metres(me, goal) < 80000) list.unshift(goal);
      const next = nextStation(list, tuned?.ident ?? field?.ident);
      if (!next || next.ident === field?.ident) return null;
      tuned = next;
      desks.drop();
      failed.delete(next.ident);
      close();
      asked = 0;
      return next;
    },

    /**
     * @param {number} dt  seconds of simulated time
     * @param {object} me  { lat, lon, aglM, onGround, heading, speed }
     * @param {object|null} going  the destination field, when there is a plan
     * @param {boolean} atHold     whether you have reached the holding point
     */
    update(dt, me, { going = null, atHold = false, way: ahead = null } = {}) {
      if (!enabled) return;
      here = me;
      way = ahead;
      // Whatever the field knows of it: it may only just have been made ready.
      if (!me.onGround && me.aglM > 30) arrived = true;
      const now = performance.now();
      if (now - asked > 3000) {
        asked = now;
        if (me.onGround || going?.ident !== goal?.ident) tuned = null;
        goal = going;
        const want = wantedField(me, { field, going, tuned, nearest: nearest(me) });
        // Not from a tower you are on the approach of to a strip you happen to pass.
        const busy = ['inbound', 'continue', 'land', 'reverse'].includes(mine);
        const byStrip = busy && want && longestM(want) <= TOWER_M && want.ident !== tuned?.ident && want.ident !== going?.ident
          && field && metres(me, field) < TAKE_ON_M;
        if (letsGo(me, { field, want, going, tuned }) && !byStrip) close();
        // A runway chosen before the weather was in, or before it turned: with
        // the wind now behind it, start the field again the right way round.
        // Not while you are working with the one you were given.
        // Nor on a slope, where the wind was never asked.
        if (sim && !sim.oneWay && mine === null && sim.player.on === null && tailwind(sim.landing) > 4 && windRunways(field, report(field), sim.least, Math.min(sim.least, MIN_LENGTH_M)).some((e) => e.usable && e.head > 0)) close();
        // Fog that came down empties the sky by itself: the last ones land
        // and nobody follows. Fog that lifted does not fill it, because the
        // next arrival was drawn for a day nobody flew; so a field of light
        // aircraft is started again when the weather has let them out.
        if (sim?.mostlyLight) {
          if (mine === null && sim.player.on === null && cleared(sim.pistons, flyingAt(field).piston)) close();
          else sim.pistons = Math.min(sim.pistons, lightFlying(sky(field), field).piston);
        }
        // The wind decides everything here, so give the report time to come.
        if (want && firstAsked === null) firstAsked = now;
        const ready = report(field) !== null || now - firstAsked > 20000;
        // A strip only from close by and low down.
        const strip = want && longestM(want) <= TOWER_M;
        const near = want && (!strip || (metres(me, want) < STRIP_ON_M && me.aglM < STRIP_BELOW_M));
        if (!field && !building && ready && near && (failed.get(want.ident) ?? 0) < now) {
          building = open(want).then((made) => {
            if (!enabled) return;
            if (made === 'later') { failed.set(want.ident, now + 300000); return; }
            if (!made) { failed.set(want.ident, now + 1e9); return; }
            // Changed your mind while it was being made ready.
            if (tuned && tuned.ident !== want.ident) return;
            // Where you are now, not where you were when it was asked for: the
            // map can take a minute to come. Nobody is in your way there.
            made.makeRoom(here);
            sim = made; field = want; stoodAt = 0; quiet = made.quiet;
            wasAirborne = !here.onGround;
            if (here.onGround && arrived) { mine = 'down'; desks.on(want, 'tower'); desks.touchdown(); }
            if (mine === 'land') sim.hold(true);
          }).catch((error) => { console.warn('veldverkeer', error); failed.set(want.ident, now + 60000); })
            .finally(() => { building = null; });
        }
      }
      if (sim) {
        sim.wait(mine === 'hold');
        sim.update(dt, me);
        if (now - stoodAt > STANDING_MS) { stoodAt = now; stand(me); }
        draw(me);
        serve(dt, me);
      }
      // Nobody to talk to at a strip: the others see you and keep out of your
      // way, and that is all a strip does. Its frequencies are not yours.
      const talk = sim && !quiet;
      const closeBy = talk && (() => { const p = place(sim.departing, me); return Math.abs(p.right) < 130 && p.along > -150 && p.along < sim.departing.lengthM * 0.6; })();
      if (dt > 0) {
        desks.update(dt, me, {
          // Handed to the tower on final, whichever end it is for.
          field: talk ? field : null, going, on: talk ? (sim.player.on === 'against' ? 'final' : sim.player.on) : null, out: talk ? sim.player.out : undefined,
          atHold: Boolean(talk) && sim.player.on !== 'runway' && (atHold || (mine === 'taxi' && closeBy)),
        });
      }
      if (dt > 0) enroute?.update(dt, me, {
        going, way, towered: going ? longestM(going) > TOWER_M : false,
        // Turned back to land where you came from: that tower has you.
        landing: Boolean(talk) && field.ident !== going?.ident && ['final', 'against'].includes(sim.player.on) && desks.is(field, 'tower'),
      });
      // Not while you are between two controllers: nobody has you then.
      if (dt > 0) trafficInfo.update(dt, me, inTheAir, Boolean(desks.desk) && !desks.due && now - pointedOut > GAP_S * 1000);
      blindLanding(me, going);
      const { desk, due } = desks;
      radio.station(desk ? label(desk) : building && !me.onGround ? 'Changing…' : talk && !me.onGround ? 'No frequency' : null, !me.onGround);
      if (!talk) {
        lastOffer = null;
        radio.offer(due && `Contact ${label(due)}`);
        // Said, or it looks as if the radio has forgotten you (Joris at Zwartberg, 2026-12-29).
        radio.status(sim && me.onGround && !due ? 'No tower here: go when the runway is clear' : null);
        return;
      }

      const { on, out } = sim.player;
      if (me.onGround && on !== 'runway' && me.speed < 25) arrived = false;
      if (toJoin && !me.onGround && mine === null && desks.is(field, desks.at(field, 'approach').unit)) join(me);
      // Two hands on an approach: the other pilot changes the frequency.
      onFinalS = (on === 'final' || on === 'against') && out < 9000 && desks.due?.unit === 'tower' ? onFinalS + dt : 0;
      if (onFinalS > 12) { onFinalS = 0; change(me); }
      const airborne = !me.onGround && me.aglM > 30;
      if (airborne && !wasAirborne) {
        // Off the ground. Cleared or not is a fact by now.
        // Only worth a word if you had been told to wait.
        if (mine === 'hold') tell('noClearance', {}, { urgent: true });
        const from = field;
        setTimeout(() => {
          if (!enabled || !wasAirborne || !desks.desk || desks.desk.field.ident !== from.ident) return;
          if (desks.at(from, 'departure')) desks.airborne(from);
          else { transmit('freeToGo', desks.desk); desks.drop(); }
        }, 9000);
        mine = null; sim.hold(false);
      }
      if (!airborne && wasAirborne && me.onGround) { mine = 'down'; sim.hold(false); desks.touchdown(); }
      if (airborne || me.onGround) wasAirborne = airborne;

      // Rolling without having asked: the tower has eyes. It clears you if the
      // runway is yours to have, and says so if it is not.
      if (mine === 'down' && me.onGround && me.speed < 4) mine = null;
      if (me.onGround && on === 'runway' && me.speed > 12 && !arrived && !['takeoff', 'hold', 'down'].includes(mine)) {
        if (sim.conflict(sim.departing)?.kind === 'runway') {
          mine = 'hold'; waitingSince = now;
          tell('say', { text: `hold position, ${blocked(sim.departing)}` }, { urgent: true });
        } else clearTakeoff();
      }

      // Told to wait: the tower does the remembering.
      if (mine === 'hold' && me.onGround && now - waitingSince > 6000) {
        const why = on === 'runway' ? (sim.conflict(sim.departing)?.kind === 'runway') : blocked(sim.departing);
        if (!why) clearTakeoff();
        waitingSince = now - 4000;
      }
      // Cleared for one end and now on final for another: that has to be asked again.
      if (airborne && mine === 'land' && sim.player.end && landOn && sim.player.end.runway !== landOn) { mine = null; landOn = null; sim.hold(false); }
      // Cleared by the tower, so not before you are on its frequency.
      if (airborne && on === 'final' && mine !== 'land' && desks.is(field, 'tower')) {
        const busy = sim.conflict(sim.landing);
        const runwayBusy = busy?.kind === 'runway' ? busy.craft : null;
        const firstIn = !sim.ahead(out).length;
        if (out < 9000 && !runwayBusy && firstIn) { mine = 'land'; landOn = sim.landing.runway; sim.hold(true); tell('clearedLand', { runway: sim.landing.runway }); }
        else if (out < 9000 && mine !== 'continue') { mine = 'continue'; tell('continue', { why: firstIn ? 'departing traffic ahead' : `number ${sim.ahead(out).length + 1}, traffic ahead` }); }
        else if (out < 1300 && runwayBusy) { mine = 'land'; landOn = sim.landing.runway; tell('goAround', {}, { urgent: true }); }
      }
      // On final for the far end of a runway in use, towards everybody who
      // lands on it or leaves from it. A quiet tower gives it you, which is
      // what one does for an aeroplane that asks; with somebody in the way,
      // you are the one sent round.
      if (airborne && on === 'against' && desks.is(field, 'tower') && out < 9000 && mine !== 'land' && mine !== 'reverse') {
        const theirs = (sim.player.end.pair === sim.landing.pair ? sim.landing : sim.departing).runway;
        const yours = sim.player.end.runway;
        const found = sim.oneWay ? null : sim.against();
        if (!sim.oneWay && !found) { mine = 'land'; landOn = yours; sim.hold(true); tell('clearedLand', { runway: yours }); }
        else {
          mine = 'reverse';
          const why = !found ? `runway ${theirs} is one way`
            : found.kind === 'final' ? `traffic on ${Math.max(1, Math.round(found.craft.out / 1852))} mile final runway ${theirs}`
              : found.kind === 'departure' || found.craft.phase === 'takeoff' ? `traffic departing runway ${theirs}`
                : found.craft.phase === 'lineup' || found.craft.phase === 'ready' ? `traffic lined up runway ${theirs}` : 'traffic on the runway';
          tell('say', { text: `negative, runway ${theirs} in use, ${why}, go around and join final runway ${theirs}` }, { urgent: true });
        }
      }
      if (mine === 'reverse' && on !== 'against' && on !== 'runway') mine = null;
      if (airborne && mine === 'land' && on !== 'final' && on !== 'against' && on !== 'runway' && metres(me, sim.landing) > 6000) { mine = null; sim.hold(false); }

      // What the button would say.
      let offer = null;
      if (me.onGround) {
        if (mine === 'takeoff' || mine === 'hold') offer = null;
        else if (on === 'runway' && arrived) offer = null; // landed, and not to go again
        else if (on === 'runway' && me.speed < 15 && mine !== 'down') offer = 'takeoff';
        else if (on !== 'runway' && (atHold || (mine === 'taxi' && closeBy))) offer = 'takeoff';
        else if (on !== 'runway' && mine !== 'taxi' && me.speed < 3) offer = 'taxi';
      } else if (airborne && mine === null && on !== 'final' && on !== 'against' && landsHere(me, { field, going, tuned })) offer = 'inbound';
      lastOffer = offer;
      radio.offer(desks.due ? `Contact ${label(desks.due)}`
        : offer && { takeoff: 'Request take-off', taxi: 'Request taxi', inbound: `Call ${label(desks.at(field, 'approach'))} for landing` }[offer]);
      const [out_, in_] = [sim.departing.runway, sim.landing.runway];
      const theirs = sim.player.end && sim.player.end.pair !== sim.landing.pair ? out_ : in_;
      radio.status(offer || desks.due ? null : me.onGround && on === 'runway' && arrived ? 'Leave the runway when you can' : {
        taxi: `Taxi to runway ${out_}`, hold: 'Hold position, wait for clearance', takeoff: `Cleared for take-off, runway ${out_}`,
        inbound: `Join final, runway ${in_}`, continue: 'Continue approach, not cleared yet', land: `Cleared to land, runway ${landOn ?? in_}`,
        reverse: `Go around: runway ${theirs} in use`,
      }[mine]);
    },

    destroy() { close(); liveries.destroy(); },
  };
}
