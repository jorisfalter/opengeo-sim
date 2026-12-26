// A moving map in the corner, so you know where you are.
//
// Drawn on a canvas from the same Sentinel-2 cloudless tiles the scene already
// uses — no second source and no second licence. North is up, because a map
// that rotates with the aeroplane tells you where you are pointing and not
// where you are, and the question here is the second one.
//
// Zoomed out it is the continents, zoomed in it is the valley you are flying
// down. Names go on it sparingly: a handful, chosen by what matters most and
// never on top of each other. See `names` in draw().

const TILE = 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g';
const TILE_SIZE = 256;
// The satellite mosaic stops here. Past it the map keeps zooming and the
// tiles are simply scaled up, because what you are looking at past it is not
// the photograph any more — it is the aerodrome drawn over it.
const TILE_MAX_Z = 13;
// Far enough in to taxi by. At z18 the canvas is about 180 m across, which
// is one apron and the stands on it; at z13 it was 3.5 km, which is the whole
// field as a grey patch and no help at all when the question is which of
// these yellow lines is mine.
const MAX_Z = 18;
const MIN_Z = 2;
const DEG = Math.PI / 180;

const lonToX = (lon, z) => ((lon + 180) / 360) * 2 ** z;
const xToLon = (x, z) => (x / 2 ** z) * 360 - 180;
const yToLat = (y, z) => {
  const n = Math.PI * (1 - (2 * y) / 2 ** z);
  return (Math.atan(Math.sinh(n)) * 180) / Math.PI;
};
const latToY = (lat, z) => {
  const s = Math.sin(lat * DEG);
  return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 2 ** z;
};

/**
 * A waypoint's name, as short as it can be said: "EDDL Dusseldorf Airport" is
 * the right thing in the plan and far too much on a 560-pixel map, where the
 * label would be a third of the way across it.
 */
const tag = (name = '') => /^(JOIN|BASE|FINAL|DOWNWIND) /.test(name) ? name : (/^[A-Za-z0-9]{3,4}\s/.test(name) ? name.split(/\s/)[0] : name.slice(0, 16));

/** Kilometres between two points, flat-earth: over a leg the error is metres. */
const kmBetween = (a, b) =>
  Math.hypot(
    (b.lat - a.lat) * 111.32,
    (b.lon - a.lon) * 111.32 * Math.cos(((a.lat + b.lat) / 2) * DEG),
  );

/** "Amiens Glisy Airfield" is, on a map full of airfields, "Amiens Glisy". */
const shortField = (name = '') =>
  name.replace(/\s+(International|Intercontinental|Regional|Municipal|Airport|Airfield|Aerodrome|Air Base|Air Field)\b/gi, '')
    .replace(/^[A-Z0-9-]{3,7} · /, '').slice(0, 22).trim();

/**
 * Which names fit. `wanted` is in order of importance; each is
 * `{ x, y, w, h, kind }` with the box its text would fill, and `other`, more
 * `{ x, y }` to try when that one is taken. A name is kept when a box is on
 * the canvas and clear of every box kept before it, and its kind has not had
 * its share. Returns the kept ones, where they fitted.
 */
export function placeNames(wanted, { width, height, taken = [], share = {}, gap = 6 }) {
  const boxes = [...taken];
  const count = {};
  const fits = (name) =>
    name.x >= 2 && name.y >= 2 && name.x + name.w <= width - 2 && name.y + name.h <= height - 2 &&
    !boxes.some((box) =>
      name.x < box.x + box.w + gap && box.x < name.x + name.w + gap &&
      name.y < box.y + box.h + gap && box.y < name.y + name.h + gap);
  const kept = [];
  for (const { other = [], ...name } of wanted) {
    if ((count[name.kind] ?? 0) >= (share[name.kind] ?? Infinity)) continue;
    const spot = [name, ...other].map((option) => ({ ...name, ...option })).find(fits);
    if (!spot) continue;
    boxes.push(spot);
    kept.push(spot);
    count[name.kind] = (count[name.kind] ?? 0) + 1;
  }
  return kept;
}

export function createMinimap(root, { places = [], airports = [], fieldsNear, townsIn, whereIs, onTarget, onNotice } = {}) {
  root.innerHTML = `
    <div class="fly-map__head">
      <strong>Map</strong>
      <button data-map="centre" title="Centre on the aeroplane" hidden>⌖</button>
      <button data-map="size" title="Bigger map — on the ground this is the one that answers which stand you are on">⤢</button>
      <button data-map="out" title="Zoom out">−</button>
      <button data-map="in" title="Zoom in">+</button>
      <button data-map="hide" title="Hide (N)">×</button>
    </div>
    <canvas data-el="canvas" width="560" height="560"></canvas>
    <div class="fly-map__foot">
      <span data-el="scale"></span>
      <span data-el="coords"></span>
    </div>`;

  const canvas = root.querySelector('[data-el="canvas"]');
  const ctx = canvas.getContext('2d');
  const el = (name) => root.querySelector(`[data-el="${name}"]`);
  const centreButton = root.querySelector('[data-map="centre"]');
  const tiles = new Map(); // key -> Image | 'pending' | 'failed'
  let downSince = null; // when tiles began to fail, while none has arrived since
  const trail = [];
  // The fields under the map, asked for again only when the map has moved or
  // been zoomed: the index is 28,000 entries and this runs on every draw.
  let fields = [];
  let fieldsAt = null;
  // Where every field ended up on the canvas, so that tapping one can mean
  // "there". Rebuilt on each draw; a tap tests against what is on the screen
  // rather than against 28,000 index entries.
  let picks = [];
  let zoom = 9;
  // Where the map is looking, when that is not where the aeroplane is. Drag
  // it and it stays put until you ask for the aeroplane back, which is the
  // whole point: a map you cannot look away from is a position indicator.
  let pan = null;
  let visible = true;
  // Whether the map is at taxi size. A corner map and an apron chart are the
  // same canvas shown at two sizes; nothing else changes.
  let big = false;
  let lastTrail = 0;
  // The last position drawn, so a drag that starts before the first pan knows
  // what it is dragging away from.
  let lastSeen = null;
  // The map is not flight data: ten frames a second is plenty, and it keeps
  // the canvas out of the budget on a machine that needs it for the scene.
  let lastDraw = 0;
  let lastWhere = 0;
  let towns = [];
  let townsAt = -1000;

  function tileAt(z, x, y) {
    const n = 2 ** z;
    if (y < 0 || y >= n) return null;
    const wrapped = ((x % n) + n) % n;
    const key = `${z}/${wrapped}/${y}`;
    const have = tiles.get(key);
    if (have) return have === 'pending' || have === 'failed' ? null : have;
    const image = new Image();
    image.crossOrigin = 'anonymous';
    tiles.set(key, 'pending');
    image.addEventListener('load', () => {
      tiles.set(key, image);
      downSince = null;
    });
    // A tile that did not arrive is forgotten after a while, so the next
    // draw asks again. It used to be 'failed' for the life of the page: a
    // few seconds without a connection and the map was black wherever it
    // had been looking, until a reload. The wait is as long as the outage
    // has lasted so far, between 5 and 30 s, so a server that is away is
    // asked for the dozen tiles in view a few times a minute and not ten
    // times a second.
    image.addEventListener('error', () => {
      tiles.set(key, 'failed');
      const now = performance.now();
      downSince ??= now;
      const wait = Math.min(30000, Math.max(5000, now - downSince));
      setTimeout(() => {
        if (tiles.get(key) === 'failed') tiles.delete(key);
      }, wait);
    });
    // WMTS path order is z/row/col, the same as the scene's imagery layer.
    image.src = `${TILE}/${z}/${y}/${wrapped}.jpg`;
    return null;
  }

  /** Metres per pixel at this latitude and zoom, for the scale bar. */
  const metresPerPixel = (lat, z) =>
    (156543.03392 * Math.cos(lat * DEG)) / 2 ** z;

  let shown = null;

  function draw(aircraft, { route = [], leg = null, armed = false, traffic = [], ground = null, taxi = null } = {}) {
    if (!visible) return;
    const { width: w, height: h } = canvas;
    const cx = w / 2;
    const cy = h / 2;
    const view = pan ?? aircraft;
    // The map leads the aeroplane. Where you have been is on the moving map
    // only because it is on the way to where you are, and at a hundred and
    // eighty knots the half of the map behind you is four minutes of nothing
    // you can still do anything about. So the view slides forward along the
    // heading until the aeroplane sits about a quarter of the way up from the
    // bottom, with twice as much ahead of it as behind.
    //
    // Only when the map is following the aeroplane, and only once it is
    // moving: parked, the lead would put the field you are sitting on at the
    // edge, and dragged, the map is yours and not the autopilot's.
    let lead = 0;
    if (!pan && Number.isFinite(aircraft.heading)) {
      const pace = Math.min(1, Math.max(0, (aircraft.speed ?? 0) / 30));
      lead = Math.min(w, h) * 0.22 * pace;
    }
    const centreX =
      lonToX(view.lon, zoom) + (lead * Math.sin(aircraft.heading ?? 0)) / TILE_SIZE;
    const centreY =
      latToY(view.lat, zoom) - (lead * Math.cos(aircraft.heading ?? 0)) / TILE_SIZE;
    // What the middle of the map is actually showing, so that taking hold of
    // it with the pointer does not first snap the lead away.
    shown = { lat: yToLat(centreY, zoom), lon: xToLon(centreX, zoom) };

    ctx.fillStyle = '#0b1014';
    ctx.fillRect(0, 0, w, h);

    // Tiles, from the top-left of the visible square outwards.
    //
    // Past TILE_MAX_Z there are no tiles to ask for, so the ones from the
    // last level that has them are stretched instead. A 10 m pixel blown up
    // sixteen times is not a photograph of anything, which is why it is then
    // dimmed in proportion: it stops pretending to be detail and becomes a
    // background for the drawing on top of it.
    const srcZ = Math.min(zoom, TILE_MAX_Z);
    const blow = 2 ** (zoom - srcZ);
    const size = TILE_SIZE * blow;
    const srcX = centreX / blow;
    const srcY = centreY / blow;
    const first = Math.floor(srcX - cx / size);
    const last = Math.ceil(srcX + cx / size);
    const top = Math.floor(srcY - cy / size);
    const bottom = Math.ceil(srcY + cy / size);
    for (let x = first; x <= last; x += 1) {
      for (let y = top; y <= bottom; y += 1) {
        const image = tileAt(srcZ, x, y);
        if (!image) continue;
        ctx.drawImage(
          image,
          Math.round(cx + (x - srcX) * size),
          Math.round(cy + (y - srcY) * size),
          Math.ceil(size),
          Math.ceil(size),
        );
      }
    }
    if (blow > 1) {
      ctx.fillStyle = `rgba(8, 14, 20, ${Math.min(0.82, 0.3 + 0.18 * Math.log2(blow))})`;
      ctx.fillRect(0, 0, w, h);
    }

    // The canvas is 560 wide and shown at 236, or at 560 when it is big: a
    // 13-pixel letter on it was five and a half on the screen. So the size
    // is in the pixels you read, and turned into the canvas's own.
    const shrink = w / (canvas.clientWidth || w);
    const letter = Math.round(Math.max(12, 10.5 * shrink));
    const font = (weight) => `${weight} ${letter}px ui-monospace, monospace`;
    // Every name asks for a place, and is drawn at the end if it gets one:
    // the field you are at, the fields with the longest runways, the towns
    // with the most people. What is on the plan is drawn where it is, and
    // the rest keeps clear of it.
    const names = [];
    const taken = [];
    const box = (text, x, y) => ({ x, y: y - letter * 0.8, w: ctx.measureText(text).width, h: letter });
    // `mark` is the point the name belongs to: when there is no room to the
    // right of it, the name goes to the left, above or below.
    const ask = (text, x, y, colour, kind, weight, rank, mark, short = null) => {
      ctx.font = font(weight);
      const first = box(text, x, y);
      const side = letter * 0.5;
      const [mx, my] = mark;
      const other = [
        { x: mx - side - first.w, y: my - letter / 2 },
        { x: mx - first.w / 2, y: my - letter * 1.9 },
        { x: mx - first.w / 2, y: my + letter * 0.9 },
        // Further off, for the field the aeroplane is standing on top of.
        { x: mx + letter * 2.2, y: my - letter / 2 },
        { x: mx - first.w / 2, y: my + letter * 2.2 },
      ];
      if (short) {
        const { w: wide } = box(short, x, y);
        other.push(
          { x, y: first.y, w: wide, text: short },
          { x: mx - side - wide, y: my - letter / 2, w: wide, text: short },
          { x: mx - wide / 2, y: my - letter * 1.9, w: wide, text: short },
          { x: mx - wide / 2, y: my + letter * 0.9, w: wide, text: short },
        );
      }
      names.push({ ...first, other, text, colour, kind, weight, rank });
    };

    const project = (lat, lon) => [
      cx + (lonToX(lon, zoom) - centreX) * TILE_SIZE,
      cy + (latToY(lat, zoom) - centreY) * TILE_SIZE,
    ];

    // The aerodrome, drawn rather than photographed.
    //
    // This is the same OpenStreetMap graph the taxi router already holds in
    // memory, so it costs one more pass over lines that are already there and
    // no second request to anybody. It is also the better answer at this
    // scale: a 10 m satellite pixel cannot tell one taxiway from the next,
    // and a drawing can, with the stand names written on it.
    //
    // Widths are the real ones — 45 m for a runway, 23 m for a taxiway — so
    // zoomed right in the lines are the width of the pavement, and zoomed out
    // they never fall below something you can see.
    if (ground?.lines?.length) {
      const mpp = metresPerPixel(view.lat, zoom);
      const stroke = (kind, colour, metres, min) => {
        ctx.strokeStyle = colour;
        ctx.lineWidth = Math.max(min, metres / mpp);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        for (const line of ground.lines) {
          if (line.kind !== kind) continue;
          line.points.forEach((point, i) => {
            const [x, y] = project(point.lat, point.lon);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          });
        }
        ctx.stroke();
      };
      stroke('taxiway', 'rgba(126, 140, 150, 0.9)', 23, 1.5);
      stroke('runway', 'rgba(188, 198, 206, 0.95)', 45, 2.5);
      // Stands, as a dot facing the way the aeroplane will when it is parked.
      // Their names only once there is room: at 2 m a pixel a busy apron is
      // forty labels on top of each other, which is worse than none.
      const label = mpp < 1.2;
      for (const stand of ground.stands ?? []) {
        const [x, y] = project(stand.lat, stand.lon);
        if (x < -40 || y < -40 || x > w + 40 || y > h + 40) continue;
        ctx.fillStyle = 'rgba(122, 240, 176, 0.9)';
        ctx.beginPath();
        ctx.arc(x, y, Math.max(2, Math.min(5, 9 / mpp)), 0, Math.PI * 2);
        ctx.fill();
        if (label && stand.ref) {
          ctx.font = '600 11px ui-monospace, monospace';
          ctx.textAlign = 'left';
          ctx.lineWidth = 3;
          ctx.strokeStyle = 'rgba(0, 0, 0, 0.7)';
          ctx.strokeText(stand.ref, x + 7, y + 4);
          ctx.fillStyle = 'rgba(190, 255, 220, 0.95)';
          ctx.fillText(stand.ref, x + 7, y + 4);
          ctx.textAlign = 'start';
        }
      }
    }

    // The taxi route, when there is one: the line you are actually meant to
    // follow, over the top of every other line on the field.
    if (taxi?.length > 1) {
      ctx.strokeStyle = 'rgba(124, 215, 255, 0.95)';
      ctx.lineWidth = 3;
      ctx.setLineDash([]);
      ctx.beginPath();
      taxi.forEach((point, i) => {
        const [x, y] = project(point.lat, point.lon);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
      const end = taxi[taxi.length - 1];
      const [ex, ey] = project(end.lat, end.lon);
      ctx.beginPath();
      ctx.arc(ex, ey, 7, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Where you have been.
    if (trail.length > 1) {
      ctx.strokeStyle = 'rgba(255, 209, 102, 0.85)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      trail.forEach((point, i) => {
        const [x, y] = project(point.lat, point.lon);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
    }

    // The route, and the leg being flown right now.
    //
    // The line that matters is the one from the aeroplane to the next
    // waypoint, and that was the line missing: a polyline through the
    // waypoints alone has no segment at all when there is only one of them,
    // so a single destination drew as a dot and left the only question worth
    // asking -- which way is it from here -- unanswered. So the plan is drawn
    // dashed, as intention, and the live leg solid on top of it, from
    // wherever the aeroplane happens to be.
    if (route.length) {
      const active = Math.min(Math.max(leg ?? 0, 0), route.length - 1);
      const live = armed ? '#ffd166' : '#7cd7ff';
      const [px, py] = project(aircraft.lat, aircraft.lon);
      const [tx, ty] = project(route[active].lat, route[active].lon);

      if (route.length > 1) {
        ctx.strokeStyle = 'rgba(122, 240, 176, 0.8)';
        ctx.lineWidth = 2;
        ctx.setLineDash([8, 6]);
        ctx.beginPath();
        route.forEach((point, i) => {
          const [x, y] = project(point.lat, point.lon);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.stroke();
        ctx.setLineDash([]);
      }

      ctx.strokeStyle = live;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(tx, ty);
      ctx.stroke();

      // The last waypoint gets a ring. On a plan of six, the one that is the
      // point of the flight should not look like the other five.
      const [lastX, lastY] = project(route[route.length - 1].lat, route[route.length - 1].lon);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(lastX, lastY, 11, 0, Math.PI * 2);
      ctx.stroke();

      ctx.font = font(600);
      route.forEach((point, i) => {
        const [x, y] = project(point.lat, point.lon);
        if (x < -40 || y < -40 || x > w + 40 || y > h + 40) return;
        ctx.fillStyle = i === active ? live : 'rgba(122, 240, 176, 0.9)';
        ctx.beginPath();
        ctx.arc(x, y, i === active ? 6 : 4, 0, Math.PI * 2);
        ctx.fill();
        // The fixes of the way in are a finger apart: on the small map only
        // the next one has its name.
        if (point.via && i !== active && !big) return;
        taken.push(box(tag(point.name), x + 9, y + 5));
        label(tag(point.name), x + 9, y + 5, i === active ? live : 'rgba(230, 255, 240, 0.85)');
      });

      // A target off the edge of the map is the normal case rather than the
      // exception -- the map shows tens of kilometres and a destination is
      // rarely that close -- so it gets an arrow on the edge where the line
      // leaves, with the name and the distance on it.
      if (tx < 0 || ty < 0 || tx > w || ty > h) {
        const margin = 30;
        const ax = tx - px;
        const ay = ty - py;
        let t = Infinity;
        if (ax > 0) t = Math.min(t, (w - margin - px) / ax);
        if (ax < 0) t = Math.min(t, (margin - px) / ax);
        if (ay > 0) t = Math.min(t, (h - margin - py) / ay);
        if (ay < 0) t = Math.min(t, (margin - py) / ay);
        if (Number.isFinite(t) && t > 0 && t < 1) {
          const ex = Math.max(margin, Math.min(w - margin, px + ax * t));
          const ey = Math.max(margin, Math.min(h - margin, py + ay * t));
          ctx.save();
          ctx.translate(ex, ey);
          ctx.rotate(Math.atan2(ay, ax));
          ctx.fillStyle = live;
          ctx.strokeStyle = 'rgba(0, 0, 0, 0.7)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(14, 0);
          ctx.lineTo(-9, 9);
          ctx.lineTo(-9, -9);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.restore();
          const km = kmBetween(aircraft, route[active]);
          const right = ex > w / 2;
          ctx.textAlign = right ? 'right' : 'left';
          label(
            `${tag(route[active].name)} ${km < 10 ? km.toFixed(1) : Math.round(km)} km`,
            ex + (right ? -18 : 18),
            ey + 5,
            live,
          );
          ctx.textAlign = 'left';
        }
      }
    }

    // Every field under the map gets the same runway tick as the built ones,
    // in a quieter blue: at any useful zoom that is the difference between
    // "there is a field here" and "there is a field here and this is how it
    // lies", which is the thing you want when you are looking for somewhere
    // to put down. Shorter than six pixels of runway at this scale and it is
    // left out, or a map of the Low Countries is a wall of labels.
    const mpp = metresPerPixel(view.lat, zoom) || 1;
    const reach = (mpp * Math.max(w, h)) / 2 / 1000;
    if (fieldsNear && (!fieldsAt || fieldsAt.zoom !== zoom || Math.hypot(
      (view.lat - fieldsAt.lat) * 111320,
      (view.lon - fieldsAt.lon) * 111320 * Math.cos(view.lat * DEG),
        // a fifth of the half-width, in metres
    ) > reach * 200)) {
      fieldsAt = { lat: view.lat, lon: view.lon, zoom };
      fields = fieldsNear(view.lat, view.lon, reach, mpp * 6) ?? [];
    }
    // The field nearest the aeroplane is the one it is at, or going past.
    let home = null;
    for (const field of [...fields, ...airports]) {
      const km = kmBetween(aircraft, field);
      if (!home || km < home.km) home = { km, icao: field.icao };
    }
    const planned = new Set(route.map((point) => tag(point.name ?? '')));
    const built = new Set(airports.map((field) => field.icao));
    picks = [];
    for (const field of fields) {
      if (built.has(field.icao)) continue;
      // Never shorter than this: a runway drawn to scale at a wide zoom is
      // three pixels of dark grey on a satellite photograph of dark grey.
      const strips = field.strips ?? [field];
      strips.forEach((strip, index) => {
        const scaled = strip.length / mpp / 2;
        // The field's own runway always draws, padded up to nine pixels if it
        // has to be. The others only draw once they are long enough to draw
        // to scale: two parallel strips 500 m apart, each padded to the
        // minimum, are one fat smudge and a lie about the layout.
        if (index > 0 && scaled < 12) return;
        runway(
          project(strip.lat, strip.lon),
          strip,
          Math.max(9, scaled),
          '#9bd8ff',
          index === 0 ? field : null,
        );
      });
      const [fx, fy] = project(field.lat, field.lon);
      picks.push({ x: fx, y: fy, field });
    }

    // The surveyed airports on top, brighter: those have a runway you can
    // actually land on rather than a line on a map.
    for (const field of mpp > 900 ? [] : airports) {
      const at = project(field.lat, field.lon);
      runway(at, field, Math.max(9, field.length / mpp / 2), '#ffffff', field);
      picks.push({ x: at[0], y: at[1], field });
    }

    /**
     * One field: the runway as a casing and a bright core, the way a map
     * draws a road, with a cross tick at each end. Both are what makes it
     * read as a runway at a glance instead of as a scratch on the photo.
     */
    function runway([x, y], field, pixels, colour, name) {
      if (x < -40 || y < -40 || x > w + 40 || y > h + 40) return;
      const a = field.heading * DEG;
      const [dx, dy] = [Math.sin(a) * pixels, -Math.cos(a) * pixels];
      const [ex, ey] = [Math.cos(a) * 4, Math.sin(a) * 4];
      const strip = () => {
        ctx.beginPath();
        ctx.moveTo(x - dx, y - dy);
        ctx.lineTo(x + dx, y + dy);
        ctx.moveTo(x - dx - ex, y - dy - ey);
        ctx.lineTo(x - dx + ex, y - dy + ey);
        ctx.moveTo(x + dx - ex, y + dy - ey);
        ctx.lineTo(x + dx + ex, y + dy + ey);
        ctx.stroke();
      };
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.8)';
      ctx.lineWidth = 6;
      strip();
      ctx.strokeStyle = colour;
      ctx.lineWidth = 2.5;
      strip();
      // One name per field, on its own runway. Four labels on Schiphol say
      // "Schiphol" four times and hide the layout they are labelling.
      // On the big map there is room to say it in full.
      // Past a country's width a field's name is about nowhere in particular,
      // and the baked ones in the Alps are six names on one spot.
      if (!name || planned.has(name.icao) || (mpp > 900 && name.icao !== home?.icao)) return;
      const text = big ? `${name.icao} ${shortField(name.name)}`.trim() : name.icao;
      ask(text, x + Math.abs(dx) + 7, y + (dx < 0 ? -dy : dy) - 5, colour, 'field', 600,
        name.icao === home?.icao ? 0 : 1 + 4000 / Math.max(300, name.length), [x, y], big ? name.icao : null);
    }

    // The places you can start from double as landmarks.
    for (const place of mpp > 900 ? [] : places) {
      if (place.lat === undefined) continue;
      const [x, y] = project(place.lat, place.lon);
      if (x < 0 || y < 0 || x > w || y > h) continue;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.fillRect(x - 2, y - 2, 4, 4);
      // "Tarentaise, boven Moûtiers" is a start-point description, not a map
      // label; the map wants the name and nothing after the comma.
      ask(place.name.split(',')[0], x + 7, y + 4, 'rgba(255, 255, 255, 0.8)', 'start', 500, 9, [x, y]);
    }

    // Towns, the ones with the most people first. Zoomed out that is the
    // capitals and zoomed in it is the villages, without a table of levels.
    if (townsIn && mpp > 4) {
      const north = yToLat(centreY - cy / TILE_SIZE, zoom);
      const south = yToLat(centreY + cy / TILE_SIZE, zoom);
      // Asked twice a second, not ten times: it goes through a few thousand.
      if (performance.now() - townsAt > 500) {
        townsAt = performance.now();
        towns = townsIn(
          south, xToLon(centreX - cx / TILE_SIZE, zoom), north, xToLon(centreX + cx / TILE_SIZE, zoom),
        ) ?? [];
      }
      towns.forEach((town, i) => {
        const [x, y] = project(town.lat, town.lon);
        ask(town.name, x + letter * 0.45, y + letter * 0.35, '#ffe9c2', 'town', 500, 2 + i / 3, [x, y]);
        names[names.length - 1].dot = [x, y];
      });
    }
    const [ownX, ownY] = project(aircraft.lat, aircraft.lon);
    taken.push({ x: ownX - 14, y: ownY - 14, w: 28, h: 28 }, { x: w - 34, y: 0, w: 34, h: 44 });
    names.sort((a, b) => a.rank - b.rank);
    const share = big ? { field: 9, town: 9, start: 3 } : { field: 3, town: 4, start: 1 };
    for (const name of placeNames(names, { width: w, height: h, taken, share })) {
      ctx.font = font(name.weight);
      if (name.dot) {
        ctx.beginPath();
        ctx.arc(name.dot[0], name.dot[1], letter * 0.16, 0, Math.PI * 2);
        ctx.fillStyle = name.colour;
        ctx.fill();
      }
      label(name.text, name.x, name.y + letter * 0.8, name.colour);
    }

    // The traffic, the way a collision warning draws it: a diamond, and how
    // far above or below you it is in hundreds of feet. Filled when it is
    // within a thousand feet of your level, which is the one that matters.
    ctx.font = '600 11px ui-monospace, monospace';
    for (const other of traffic) {
      const [x, y] = project(other.lat, other.lon);
      if (x < 4 || y < 4 || x > w - 4 || y > h - 4) continue;
      const near = Math.abs(other.relativeFt) < 1000;
      ctx.beginPath();
      ctx.moveTo(x, y - 5);
      ctx.lineTo(x + 5, y);
      ctx.lineTo(x, y + 5);
      ctx.lineTo(x - 5, y);
      ctx.closePath();
      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.75)';
      ctx.stroke();
      ctx.fillStyle = near ? '#ff8a6a' : 'rgba(230, 255, 240, 0.9)';
      if (near) ctx.fill();
      else {
        ctx.strokeStyle = 'rgba(230, 255, 240, 0.9)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      const hundreds = Math.round(other.relativeFt / 100);
      if (Math.abs(hundreds) >= 1) {
        label(
          `${hundreds > 0 ? '+' : ''}${hundreds}`,
          x + 8,
          y + 4,
          near ? '#ff8a6a' : 'rgba(230, 255, 240, 0.8)',
        );
      }
    }

    // The aeroplane, pointing where it is going — at its place on the map,
    // which is the middle of it until the map is dragged off it.
    const [planeX, planeY] = project(aircraft.lat, aircraft.lon);
    ctx.save();
    ctx.translate(planeX, planeY);
    ctx.rotate(aircraft.heading);
    ctx.fillStyle = '#ffd166';
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.7)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -13);
    ctx.lineTo(9, 11);
    ctx.lineTo(0, 6);
    ctx.lineTo(-9, 11);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // North, so the orientation is never in doubt.
    ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
    ctx.font = '600 15px ui-monospace, monospace';
    ctx.fillText('N', w - 22, 24);
    ctx.beginPath();
    ctx.moveTo(w - 17, 30);
    ctx.lineTo(w - 21, 40);
    ctx.lineTo(w - 13, 40);
    ctx.closePath();
    ctx.fill();

    function label(text, x, y, colour) {
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.65)';
      ctx.strokeText(text, x, y);
      ctx.fillStyle = colour;
      ctx.fillText(text, x, y);
    }
  }

  const setZoom = (value) => {
    zoom = Math.max(MIN_Z, Math.min(MAX_Z, value));
    lastDraw = 0;
    townsAt = -1000;
  };

  const recentre = () => {
    pan = null;
    centreButton.hidden = true;
    lastDraw = 0;
  };

  root.addEventListener('click', (event) => {
    const action = event.target.closest('button')?.dataset.map;
    if (action === 'size') {
      big = !big;
      root.classList.toggle('is-big', big);
      lastDraw = 0;
    }
    if (action === 'in') setZoom(zoom + 1);
    if (action === 'out') setZoom(zoom - 1);
    if (action === 'centre') recentre();
    if (action === 'hide') api.toggle(false);
  });
  // One flick of a trackpad is a hundred wheel events with inertia behind
  // them, and a zoom step each took the map from the valley to the continent
  // before the fingers had left the glass — which is what it did, and why
  // this map kept zooming itself out.
  //
  // So a gesture is worth one step, however long it coasts: the events of a
  // flick arrive back to back, and a quarter of a second of quiet ends it.
  // Scroll again and you get another step. There are eleven zoom levels in
  // the whole map, so one per flick is not a slow way to cross them.
  let wheelAt = 0;
  root.addEventListener('wheel', (event) => {
    event.preventDefault();
    if (!event.deltaY) return;
    const now = performance.now();
    const fresh = now - wheelAt > 250;
    wheelAt = now;
    if (fresh) setZoom(zoom + (event.deltaY < 0 ? 1 : -1));
  }, { passive: false });

  // Dragging the map. The pointer is captured, so a drag that runs off the
  // edge of the canvas keeps panning instead of stopping dead, and the events
  // stop here so that nothing behind the map acts on them.
  let drag = null;
  canvas.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    event.stopPropagation();
    // Capture keeps a drag alive past the edge of the canvas. It is not worth
    // the drag itself, though: a pointer the browser will not let us capture
    // still pans perfectly well while it is over the map.
    try {
      canvas.setPointerCapture(event.pointerId);
    } catch {
      /* no capture, no matter */
    }
    // The canvas is drawn at 560 and usually shown smaller, so a pixel on the screen
    // is more than a pixel on the map.
    const scale = canvas.width / canvas.getBoundingClientRect().width;
    drag = { x: event.clientX, y: event.clientY, scale, moved: false };
  });
  canvas.addEventListener('pointermove', (event) => {
    if (!drag || !lastSeen) return;
    event.stopPropagation();
    const dx = (event.clientX - drag.x) * drag.scale;
    const dy = (event.clientY - drag.y) * drag.scale;
    if (!drag.moved && Math.hypot(dx, dy) < 3) return;
    drag.moved = true;
    drag.x = event.clientX;
    drag.y = event.clientY;
    const from = pan ?? shown ?? lastSeen;
    const lat = yToLat(latToY(from.lat, zoom) - dy / TILE_SIZE, zoom);
    pan = {
      lat: Math.max(-85, Math.min(85, lat)),
      lon: xToLon(lonToX(from.lon, zoom) - dx / TILE_SIZE, zoom),
    };
    centreButton.hidden = false;
    lastDraw = 0;
  });
  const endDrag = (event) => {
    if (!drag) return;
    try {
      if (canvas.hasPointerCapture?.(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    } catch {
      /* it was never captured */
    }
    drag = null;
  };
  // A tap on a field is how you say where you want to go. It has to be a tap
  // and not a drag -- the same pointer pans the map -- and it has to land
  // within twenty canvas pixels of a field, so that tapping the sea does
  // nothing at all rather than something surprising. The last pick is
  // remembered for half a second, because the double tap that recentres the
  // map is also two taps, and a destination should not be added twice.
  let pickedAt = 0;
  canvas.addEventListener('pointerup', (event) => {
    const tapped = drag && !drag.moved;
    endDrag(event);
    if (!tapped || !onTarget || performance.now() - pickedAt < 500) return;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = (event.clientX - rect.left) * (canvas.width / rect.width);
    const y = (event.clientY - rect.top) * (canvas.height / rect.height);
    let best = null;
    for (const pick of picks) {
      const d = Math.hypot(pick.x - x, pick.y - y);
      if (d < 20 && (!best || d < best.d)) best = { d, field: pick.field };
    }
    if (!best) return;
    pickedAt = performance.now();
    onTarget(best.field);
    lastDraw = 0;
  });
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('dblclick', (event) => {
    event.stopPropagation();
    recentre();
  });

  const api = {
    update(aircraft, context) {
      if (!visible) return;
      const now = performance.now();
      // A breadcrumb every second and a half, five minutes of history.
      if (now - lastTrail > 1500) {
        lastTrail = now;
        trail.push({ lat: aircraft.lat, lon: aircraft.lon });
        if (trail.length > 200) trail.shift();
      }
      lastSeen = { lat: aircraft.lat, lon: aircraft.lon };
      if (now - lastDraw < 100) return;
      lastDraw = now;
      draw(aircraft, context);
      const numbers =
        `${Math.abs(aircraft.lat).toFixed(2)}${aircraft.lat < 0 ? 'S' : 'N'} ` +
        `${Math.abs(aircraft.lon).toFixed(2)}${aircraft.lon < 0 ? 'W' : 'E'} z${zoom}`;
      // The nearest town says more than two numbers do; those are the tooltip.
      if (now - lastWhere > 1000) {
        lastWhere = now;
        const words = whereIs?.(aircraft.lat, aircraft.lon);
        el('coords').textContent = words || numbers;
        el('coords').title = words ? `${words} · ${numbers}` : numbers;
      }
      const metres = metresPerPixel(aircraft.lat, zoom) * (canvas.width / 4);
      el('scale').textContent =
        metres > 2000 ? `${Math.round(metres / 1000)} km` : `${Math.round(metres / 10) * 10} m`;
    },
    /**
     * Forgets where the aeroplane has been. Changing the start teleports it,
     * and a breadcrumb trail does not know that: it joined Chambery to the
     * new field with a straight line across France, which looks exactly like
     * a route and is not one.
     */
    clear() {
      trail.length = 0;
      fieldsAt = null;
      recentre();
    },
    /**
     * Ask for the fields again. The world index arrives after the first
     * frames, and until this the map kept answering out of a cache it filled
     * while there was nothing to find.
     */
    refreshFields() {
      fieldsAt = null;
    },
    /**
     * Put the map at a scale, without arguing with a drag. Used when the
     * flight starts at a stand and when a taxi route is plotted: both are
     * moments where the question changes from "where am I in Europe" to
     * "which of these lines is mine", and nobody should have to press + nine
     * times to ask it.
     */
    zoomTo(value, { enlarge = false } = {}) {
      setZoom(value);
      recentre();
      if (enlarge && !big) {
        big = true;
        root.classList.add('is-big');
      }
    },
    toggle(show) {
      visible = show ?? !visible;
      root.classList.toggle('is-open', visible);
      onNotice?.(visible ? 'Map on' : 'Map off (N)');
      return visible;
    },
    get visible() {
      return visible;
    },
  };
  setZoom(zoom);
  api.toggle(true);
  return api;
}
