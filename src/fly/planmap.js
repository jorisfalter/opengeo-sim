// The route planner: a big map with the way there on it, and beside it
// whether this aeroplane can fly it from that runway with that much fuel.
//
// The arithmetic is in routeplan.js. This is the sheet, the drawing and the
// dragging. Drawn when something changed and not sixty times a second.
import { asset, fetchData } from '../base.js';
import { loadAirportNames, loadAirports, nearestAirports, searchAirports } from './airports.js';
import { approachEnds, departureEnd, windRunways } from './approach.js';
import { bearingBetween, distanceBetween } from './plan.js';
import { cruiseFor, dispatch, routeAlong, routeLength } from './routeplan.js';
import { byCompass, compassText } from './compass.js';
import { components, observationNear, windText } from './weather.js';

const FT = 0.3048;
const NM = 1852;
const DEG = Math.PI / 180;
const TILE = 256;
const TILE_MAX_Z = 13;
const TILES = 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g';
const SNAP_PX = 16;
// What the way in to the runway adds to the line on the map.
const ARRIVAL_M = 15000;

const toX = (lon, z) => ((lon + 180) / 360) * TILE * 2 ** z;
const toY = (lat, z) => {
  const s = Math.sin(Math.max(-85, Math.min(85, lat)) * DEG);
  return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * TILE * 2 ** z;
};
const toLon = (x, z) => (x / (TILE * 2 ** z)) * 360 - 180;
const toLat = (y, z) => Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / (TILE * 2 ** z)))) / DEG;
const safe = (text) => String(text ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const clock = (seconds) => {
  const minutes = Math.round(seconds / 60);
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')}`;
};

/**
 * @param o.type      the entry of fleet.js being flown
 * @param o.here      () => the aircraft as the flight model reports it
 * @param o.minRunway metres, what the runway choice prefers
 * @param o.weather   whether the wind counts
 * @param o.going     () => the code of the field the plan ends at, or null
 * @param o.onList    opens the plan as a list
 * @param o.onUse     ({ from, to, points, altM, fuelKg, move }) => void
 */
export function createPlanMap({ type, here, weather = () => true, going = () => null, onList, onUse, onNotice }) {
  const root = document.createElement('div');
  root.className = 'fly-route';
  root.innerHTML = `
    <div class="fly-route__map">
      <canvas data-el="map"></canvas>
      <div class="fly-route__zoom">
        <button type="button" data-do="in" title="Zoom in">+</button>
        <button type="button" data-do="out" title="Zoom out">−</button>
        <button type="button" data-do="fit" title="Show the whole route">⤢</button>
      </div>
      <p class="fly-route__credit">Sentinel-2 cloudless by EOX · beacons: OurAirports</p>
    </div>
    <div class="fly-route__side">
      <header><h2>Plan a route</h2><button type="button" class="fly-route__list" data-do="list" title="The plan point by point, with heights to type over">As a list</button><button type="button" data-do="close" title="Close">×</button></header>
      <div class="fly-route__ends">
        <label>From <input data-end="from" autocomplete="off" placeholder="Code or name"></label>
        <label>To <input data-end="to" autocomplete="off" placeholder="Code or name, e.g. Melun"></label>
        <ul data-el="hits"></ul>
      </div>
      <div data-el="answer"></div>
      <div class="fly-route__dials" data-el="dials" hidden>
        <label><span>Cruise <b data-el="altText"></b></span><input type="range" data-dial="alt"></label>
        <label><span>Fuel <b data-el="fuelText"></b></span><input type="range" data-dial="fuel"></label>
      </div>
      <ol data-el="legs"></ol>
      <footer>
        <button type="button" data-do="again" title="Throw your changes away">Route again</button>
        <button type="button" data-do="straight">Straight there</button>
        <button type="button" class="is-main" data-do="use" disabled>Use this route</button>
      </footer>
    </div>`;
  document.body.append(root);
  const el = (name) => root.querySelector(`[data-el="${name}"]`);
  const canvas = el('map');
  const ctx = canvas.getContext('2d');

  let beacons = [];
  let perf = null;
  let loading = null;
  // `from` and `to`: { ident, name, lat, lon, field } — `field` is null for
  // "where I am", in the air.
  let from = null;
  let to = null;
  let points = [];
  const reports = new Map(); // ident -> report, or null while it is asked
  let altM = null; // null: chosen for you
  let fuelKg = null;
  let result = null;
  const view = { lat: 48, lon: 6, z: 5 };

  const load = () => (loading ??= Promise.all([
    fetchData(asset('fly/performance.json')).then((data) => { perf = data.types[type.id] ?? null; }),
    fetchData(asset('airports/navaids.json')).then((data) => {
      beacons = data.navaids.map(([ident, name, lat, lon, mhz]) => ({ ident, name, lat, lon, mhz }));
    }),
    loadAirports(),
  ]).catch((error) => {
    loading = null;
    console.warn('route planner', error);
    onNotice?.('The route planner could not load. Try again in a moment');
    throw error;
  }));

  const asEnd = (field) => ({ ident: field.ident, name: field.name, lat: field.lat, lon: field.lon, field });
  const line = () => [from, ...points, to].filter(Boolean);
  const usable = (type.minRunwayFt ?? 0) * FT;

  // ---- the answer ------------------------------------------------------------

  function runwayAt(side) {
    const place = side === 'from' ? from : to;
    if (!place?.field) return null;
    const report = weather() ? reports.get(place.ident) ?? null : null;
    const end = side === 'from'
      ? departureEnd(place.field, report, usable) ?? approachEnds(place.field, 0)[0]
      : (windRunways(place.field, report, usable)[0] ?? windRunways(place.field, report, usable, 0)[0])?.end;
    if (!end) return null;
    const { head } = components(report, end.course);
    return {
      ident: place.ident, runway: end.runway, report, wind: byCompass(report, place.lat, place.lon),
      // You may take off over the part before a displaced threshold, and not land on it.
      metres: side === 'from' ? end.lengthM : end.lengthM - (end.displacedM ?? 0),
      elevM: (Number.isFinite(end.elevFt) ? end.elevFt : place.field.elevationFt ?? 0) * FT,
      tempC: report?.tempC ?? null,
      soft: end.surface === 'soft', headKt: head,
    };
  }

  function askWeather(place) {
    if (!place?.field || !weather() || reports.has(place.ident)) return;
    reports.set(place.ident, null);
    observationNear(place.lat, place.lon).then((report) => {
      if (report) reports.set(place.ident, report); else reports.delete(place.ident);
      refresh();
    });
  }

  function refresh() {
    result = null;
    const ready = Boolean(from && to && perf);
    const using = root.querySelector('[data-do="use"]');
    el('dials').hidden = !ready;
    using.disabled = !ready;
    if (!ready) {
      el('answer').innerHTML = `<p class="fly-route__hint">${from ? 'Where to?' : 'Where from?'} The route follows radio beacons. Drag a point to another beacon, or pull the line to add one.</p>`;
      el('legs').innerHTML = '';
      draw();
      return;
    }
    const metres = routeLength(line()) + ARRIVAL_M;
    const ceiling = (type.apCeiling ?? 40000) * FT;
    const flying = !from.field;
    const height = altM ?? cruiseFor(perf, metres, ceiling);
    const lands = runwayAt('to');
    const leaves = runwayAt('from')
      ?? { ident: from.ident, metres: Infinity, elevM: 0, refKt: type.rotateKias };
    // In the air the tanks hold what they hold.
    const fuel = flying ? here().fuelKg ?? null : fuelKg;
    result = dispatch(perf, type, { from: leaves, to: lands, metres, altM: height, fuel });
    if (flying) result.lines.shift();
    if (from.field && !runwayAt('from')) result.lines[0] = { state: 'tight', text: `No runway known at ${from.ident}` };
    if (!lands) result.lines.push({ state: 'tight', text: `No runway known at ${to.ident}` });
    result.altM = height;
    result.metres = metres;
    const states = result.lines.map((l) => l.state);
    result.go = states.includes('no') ? 'no' : states.includes('tight') ? 'tight' : 'yes';
    const title = { yes: 'Good to go', tight: 'It fits, with little to spare', no: 'Not like this' }[result.go];
    const wind = [leaves, lands].filter((r) => r?.report).map((r) => `${r.ident} ${windText(r.wind)}, ${Math.round(r.tempC ?? 15)} °C`).join(' · ');
    el('answer').innerHTML = `
      <section class="fly-route__verdict is-${result.go}">
        <h3>${title}</h3>
        <ul>${result.lines.map((l) => `<li class="is-${l.state}">${safe(l.text)}</li>`).join('')}</ul>
      </section>
      <p class="fly-route__sum"><b>${Math.round(metres / 1000)} km</b> (${Math.round(metres / NM)} NM) · <b>${clock(result.seconds)}</b>${wind ? `<br>${safe(wind)}` : ''}</p>`;
    const alt = root.querySelector('[data-dial="alt"]');
    Object.assign(alt, { min: 3000, max: Math.min(ceiling / FT, Math.floor(perf.climb.at(-1)[0] / FT / 1000) * 1000), step: 1000 });
    alt.value = height / FT;
    el('altText').textContent = `${Math.round(height / FT / 1000) * 1000} ft${altM === null ? '' : ' (yours)'}`;
    const tank = root.querySelector('[data-dial="fuel"]');
    Object.assign(tank, { min: 0, max: Math.round(perf.tankKg), step: 1, disabled: flying });
    tank.value = result.fuel;
    el('fuelText').textContent = `${Math.round(result.fuel).toLocaleString('en-GB')} kg · ${Math.round((result.fuel / perf.tankKg) * 100)}%${flying ? ' on board' : fuelKg === null ? ' (advised)' : ' (yours)'}`;
    const all = line();
    el('legs').innerHTML = all.map((p, i) => {
      const leg = i ? `${compassText(bearingBetween(all[i - 1], p) / DEG, all[i - 1])}° · ${Math.round(distanceBetween(all[i - 1], p) / 1000)} km` : '';
      const mine = i > 0 && i < all.length - 1;
      return `<li><strong>${safe(p.ident)}</strong> <span>${safe(p.name ?? '')}${p.mhz ? ` ${p.mhz.toFixed(2)}` : ''}</span><em>${leg}</em>${mine ? `<button type="button" data-drop="${i - 1}" title="Leave it out">×</button>` : ''}</li>`;
    }).join('');
    using.textContent = moving() ? `Go to ${from.ident} and use it` : 'Use this route';
    draw();
  }

  /** Whether using it means being put down at another field first. */
  function moving() {
    if (!from?.field) return false;
    const a = here();
    return !(a.onGround && distanceBetween(a, from) < 6000);
  }

  function reroute(auto = true) {
    points = auto && from && to ? routeAlong(from, to, beacons) : [];
    fit();
    refresh();
  }

  function setEnd(side, place) {
    if (side === 'from') from = place; else to = place;
    altM = null;
    fuelKg = null;
    askWeather(place);
    root.querySelector(`[data-end="${side}"]`).value = place ? `${place.ident} ${place.field ? place.name : ''}`.trim() : '';
    reroute();
  }

  // ---- the map ----------------------------------------------------------------

  const tiles = new Map();
  let queued = false;
  function draw() {
    if (queued || !root.classList.contains('is-open')) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; paint(); });
  }
  function tile(z, x, y) {
    const n = 2 ** z;
    if (y < 0 || y >= n) return null;
    const key = `${z}/${y}/${((x % n) + n) % n}`;
    const had = tiles.get(key);
    if (had) return had.complete && had.naturalWidth ? had : null;
    if (tiles.size > 500) tiles.clear();
    const image = new Image();
    tiles.set(key, image);
    image.onload = draw;
    image.onerror = () => setTimeout(() => tiles.delete(key), 10000);
    image.src = `${TILES}/${key}.jpg`;
    return null;
  }
  const size = () => ({ w: canvas.clientWidth || 600, h: canvas.clientHeight || 400 });
  const place = (p) => {
    const { w, h } = size();
    let dx = toX(p.lon, view.z) - toX(view.lon, view.z);
    const world = TILE * 2 ** view.z;
    dx -= Math.round(dx / world) * world; // the short way round, over the date line
    return [w / 2 + dx, h / 2 + toY(p.lat, view.z) - toY(view.lat, view.z)];
  };
  const unplace = (x, y) => {
    const { w, h } = size();
    const lon = toLon(toX(view.lon, view.z) + x - w / 2, view.z);
    return { lat: toLat(toY(view.lat, view.z) + y - h / 2, view.z), lon: ((lon + 540) % 360) - 180 };
  };

  function paint() {
    const { w, h } = size();
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.fillStyle = '#0b1014';
    ctx.fillRect(0, 0, w, h);
    const z = Math.max(0, Math.min(TILE_MAX_Z, Math.round(view.z)));
    const side = TILE * 2 ** (view.z - z);
    const cx = toX(view.lon, view.z);
    const cy = toY(view.lat, view.z);
    for (let x = Math.floor((cx - w / 2) / side); x <= (cx + w / 2) / side; x += 1) {
      for (let y = Math.floor((cy - h / 2) / side); y <= (cy + h / 2) / side; y += 1) {
        const image = tile(z, x, y);
        if (image) ctx.drawImage(image, x * side - cx + w / 2, y * side - cy + h / 2, side + 0.5, side + 0.5);
      }
    }
    ctx.fillStyle = 'rgba(8, 14, 20, 0.34)';
    ctx.fillRect(0, 0, w, h);
    ctx.font = '600 11px ui-monospace, monospace';
    ctx.lineJoin = 'round';
    const label = (text, x, y, colour) => {
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.75)';
      ctx.strokeText(text, x, y);
      ctx.fillStyle = colour;
      ctx.fillText(text, x, y);
    };
    const chosen = new Set(points.map((p) => `${p.lat},${p.lon}`));
    if (view.z >= 5) {
      for (const b of beacons) {
        const [x, y] = place(b);
        if (x < -20 || y < -20 || x > w + 20 || y > h + 20 || chosen.has(`${b.lat},${b.lon}`)) continue;
        hexagon(x, y, 4, 'rgba(150, 200, 230, 0.75)');
        if (view.z >= 7) label(b.ident, x + 7, y + 4, 'rgba(180, 212, 232, 0.85)');
      }
    }
    const all = line();
    if (all.length > 1) {
      for (const [colour, width] of [['rgba(0, 0, 0, 0.6)', 6], ['#7af0b0', 3]]) {
        ctx.strokeStyle = colour;
        ctx.lineWidth = width;
        ctx.beginPath();
        all.forEach((p, i) => ctx[i ? 'lineTo' : 'moveTo'](...place(p)));
        ctx.stroke();
      }
    }
    const a = here();
    all.forEach((p, i) => {
      const [x, y] = place(p);
      if (i > 0 && i < all.length - 1) hexagon(x, y, 7, '#7af0b0', true);
      else {
        ctx.fillStyle = i ? '#ffd166' : '#7cd7ff';
        ctx.beginPath();
        ctx.arc(x, y, 7, 0, 7);
        ctx.fill();
      }
      label(p.ident, x + 11, y + 4, '#ffffff');
    });
    if (Number.isFinite(a.lat)) {
      const [x, y] = place(a);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(a.heading ?? 0);
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = 'rgba(0,0,0,.7)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, -9);
      ctx.lineTo(6, 7);
      ctx.lineTo(0, 4);
      ctx.lineTo(-6, 7);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }
  function hexagon(x, y, r, colour, full = false) {
    ctx.beginPath();
    for (let i = 0; i < 6; i += 1) ctx[i ? 'lineTo' : 'moveTo'](x + r * Math.cos(i * 60 * DEG), y + r * Math.sin(i * 60 * DEG));
    ctx.closePath();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = colour;
    if (full) { ctx.fillStyle = '#0d2a1d'; ctx.fill(); ctx.lineWidth = 2.5; }
    ctx.stroke();
  }

  function fit() {
    const all = line();
    if (!all.length) return;
    const { w, h } = size();
    // Longitudes laid out from the first point, so the Pacific is one piece.
    const lons = all.map((p) => all[0].lon + ((((p.lon - all[0].lon) % 360) + 540) % 360) - 180);
    const xs = lons.map((lon) => toX(lon, 0));
    const ys = all.map((p) => toY(p.lat, 0));
    const wide = Math.max(...xs) - Math.min(...xs);
    const high = Math.max(...ys) - Math.min(...ys);
    view.z = Math.max(1, Math.min(9, Math.log2(Math.min((w * 0.76) / Math.max(wide, 1e-6), (h * 0.76) / Math.max(high, 1e-6)))));
    view.lon = ((toLon((Math.max(...xs) + Math.min(...xs)) / 2, 0) + 540) % 360) - 180;
    view.lat = toLat((Math.max(...ys) + Math.min(...ys)) / 2, 0);
    draw();
  }
  function zoom(by, x = size().w / 2, y = size().h / 2) {
    const held = unplace(x, y);
    view.z = Math.max(1, Math.min(12, view.z + by));
    const [nx, ny] = place(held);
    const { w, h } = size();
    Object.assign(view, unplace(w / 2 + nx - x, h / 2 + ny - y));
    draw();
  }

  /** The beacon under this spot, or a point of its own. */
  function pointAt(x, y) {
    let best = null;
    let least = SNAP_PX;
    for (const b of beacons) {
      const [bx, by] = place(b);
      const d = Math.hypot(bx - x, by - y);
      if (d < least) { least = d; best = b; }
    }
    if (best) return { ...best };
    const at = unplace(x, y);
    const name = `${Math.abs(at.lat).toFixed(2)}${at.lat < 0 ? 'S' : 'N'} ${Math.abs(at.lon).toFixed(2)}${at.lon < 0 ? 'W' : 'E'}`;
    return { ident: name, name: '', ...at };
  }

  const fingers = new Map();
  let hold = null; // the index of the point being dragged, or 'map'
  let moved = false;
  canvas.addEventListener('pointerdown', (event) => {
    canvas.setPointerCapture(event.pointerId);
    const [x, y] = [event.offsetX, event.offsetY];
    fingers.set(event.pointerId, [x, y]);
    if (fingers.size > 1) { hold = 'map'; return; }
    moved = false;
    hold = 'map';
    const reach = event.pointerType === 'mouse' ? 12 : 24;
    let least = reach;
    points.forEach((p, i) => {
      const [px, py] = place(p);
      const d = Math.hypot(px - x, py - y);
      if (d < least) { least = d; hold = i; }
    });
    if (hold !== 'map') return;
    const all = line().map(place);
    for (let i = 1; i < all.length; i += 1) {
      const [[ax, ay], [bx, by]] = [all[i - 1], all[i]];
      const l2 = (bx - ax) ** 2 + (by - ay) ** 2 || 1;
      const t = ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / l2;
      // Not at the airfields themselves: those are chosen by name.
      if (t < 0.04 || t > 0.96) continue;
      if (Math.hypot(ax + t * (bx - ax) - x, ay + t * (by - ay) - y) < reach * 0.7) {
        hold = { insert: i - 1 };
        break;
      }
    }
  });
  canvas.addEventListener('pointermove', (event) => {
    const [x, y] = [event.offsetX, event.offsetY];
    const was = fingers.get(event.pointerId);
    if (!was) return;
    if (fingers.size > 1) {
      const other = [...fingers].find(([id]) => id !== event.pointerId)[1];
      const before = Math.hypot(was[0] - other[0], was[1] - other[1]);
      const after = Math.hypot(x - other[0], y - other[1]);
      fingers.set(event.pointerId, [x, y]);
      if (before > 10 && after > 10) zoom(Math.log2(after / before), (x + other[0]) / 2, (y + other[1]) / 2);
      return;
    }
    if (!moved && Math.hypot(x - was[0], y - was[1]) < 4) return;
    moved = true;
    if (hold === 'map') {
      const { w, h } = size();
      Object.assign(view, unplace(w / 2 - (x - was[0]), h / 2 - (y - was[1])));
      fingers.set(event.pointerId, [x, y]);
      draw();
      return;
    }
    if (typeof hold === 'object') {
      points.splice(hold.insert, 0, pointAt(x, y));
      hold = hold.insert;
    } else points[hold] = pointAt(x, y);
    refresh();
  });
  const lift = (event) => { fingers.delete(event.pointerId); if (!fingers.size) hold = null; };
  canvas.addEventListener('pointerup', lift);
  canvas.addEventListener('pointercancel', lift);
  canvas.addEventListener('wheel', (event) => {
    event.preventDefault();
    zoom(-event.deltaY * (event.ctrlKey ? 0.01 : 0.002), event.offsetX, event.offsetY);
  }, { passive: false });
  new ResizeObserver(draw).observe(canvas);

  // ---- the sheet ---------------------------------------------------------------

  let typing = null;
  root.addEventListener('input', async (event) => {
    const { end, dial } = event.target.dataset;
    if (dial) {
      if (dial === 'alt') altM = Number(event.target.value) * FT; else fuelKg = Number(event.target.value);
      refresh();
      return;
    }
    if (!end) return;
    typing = end;
    const query = event.target.value.trim();
    await Promise.all([load(), loadAirportNames()]).catch(() => null);
    if (typing !== end || event.target.value.trim() !== query) return;
    el('hits').innerHTML = query.length < 2 ? '' : searchAirports(query, 6)
      .map((f) => `<li><button type="button" data-pick="${safe(f.ident)}"><b>${safe(f.ident)}</b> ${safe(f.name)}</button></li>`).join('');
  });
  root.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') show(false);
    if (event.key === 'Enter' && event.target.dataset.end) el('hits').querySelector('button')?.click();
  });
  root.addEventListener('focusin', (event) => { if (event.target.dataset.end) event.target.select(); });
  root.addEventListener('click', (event) => {
    const { pick, drop, do: act } = event.target.closest('button')?.dataset ?? {};
    if (pick) {
      const field = searchAirports(pick, 1)[0];
      el('hits').innerHTML = '';
      if (field) setEnd(typing ?? 'to', asEnd(field));
      return;
    }
    if (drop !== undefined) { points.splice(Number(drop), 1); refresh(); return; }
    if (act === 'close') show(false);
    if (act === 'list') { show(false); onList?.(); }
    if (act === 'in') zoom(1);
    if (act === 'out') zoom(-1);
    if (act === 'fit') fit();
    if (act === 'again') { altM = null; fuelKg = null; reroute(); }
    if (act === 'straight') reroute(false);
    if (act === 'use' && result) {
      show(false);
      onUse({ from, to, points: points.map((p) => ({ ...p })), altM: result.altM, fuelKg: from.field ? result.fuel : null, move: moving(), go: result.go });
    }
  });

  async function show(open) {
    root.classList.toggle('is-open', open);
    if (!open) return;
    refresh();
    try { await load(); } catch { return; }
    if (!from || !from.field || moving()) {
      const a = here();
      const near = a.onGround ? nearestAirports(a.lat, a.lon, 1, 6)[0] : null;
      const start = near ? asEnd(near) : a.onGround ? null : { ident: 'HERE', name: 'where you are now', lat: a.lat, lon: a.lon, field: null };
      if (start && start.ident !== from?.ident) setEnd('from', start);
      else if (start && !start.field) { from = start; refresh(); }
    }
    const goal = to ? null : going();
    const field = goal && searchAirports(goal, 1)[0];
    if (field?.ident === goal && goal !== from?.ident) setEnd('to', asEnd(field));
    fit();
    refresh();
    if (!to && window.matchMedia('(pointer: fine)').matches) root.querySelector('[data-end="to"]').focus();
  }

  return {
    show,
    get open() { return root.classList.contains('is-open'); },
    /** For scripts/, and for a link that names both ends. */
    async plan(a, b) {
      await load();
      const [f, t] = [a && searchAirports(a, 1)[0], searchAirports(b, 1)[0]];
      if (f) setEnd('from', asEnd(f));
      if (t) setEnd('to', asEnd(t));
      return this.state;
    },
    get state() {
      return { from: from?.ident, to: to?.ident, via: points.map((p) => p.ident), ...(result ?? {}) };
    },
    place, // where a point is on the canvas, for a test that drags one
  };
}
