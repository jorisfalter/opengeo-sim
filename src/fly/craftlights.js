// The lights of the aeroplanes, the others' and your own, drawn.
//
// craftlamps.js decides everything: where each lamp sits, through which arc
// it shows, when it flashes, how bright it is at this hour and how far it
// carries. This file turns the answer into points. Nine per aeroplane, kept
// between frames and handed on to the next aeroplane when one leaves; a lamp
// that is dark is hidden and costs nothing, so a day flight writes a beacon
// and a strobe per aeroplane now and then, and nothing else.
import { BoundingSphere, Cartesian3, Color, NearFarScalar, PointPrimitiveCollection } from 'cesium';
import { FLASH_PERIOD_MS, LAMPS, burn, frameOf, lampAt, lampsNow, switchedOn } from './craftlamps.js';

// A wingtip lamp is a filament behind coloured glass, the beacon a deeper
// red than the port lamp, a xenon strobe bluer than anything with a filament
// (the same white the runway's flashers have in lights.js).
const COLOURS = {
  red: '#ff3324',
  green: '#27f58a',
  white: '#fff3dc',
  beacon: '#ff1f14',
  flash: '#ffffff',
  landing: '#fff6dc',
};
const PIXELS = { nav: 3.5, beacon: 4.5, strobe: 5.5, landing: 6.5 };
// Opacity in sixteen steps: a Color per step per colour, made once, instead
// of one made per lamp per frame.
const STEPS = 16;
const SHADES = Object.fromEntries(Object.entries(COLOURS).map(([name, css]) => {
  const base = Color.fromCssColorString(css);
  return [name, Array.from({ length: STEPS + 1 }, (_, i) => base.withAlpha(i / STEPS))];
}));
// Bigger close to, smaller far off, as the landing light in tower.js was.
const BY_DISTANCE = new NearFarScalar(1500, 1.6, 26000, 0.7);

// The models are drawn with a minimumPixelSize, so far off an aeroplane is
// drawn several times its size; lamps hung at its real size would then sit
// inside its enlarged, depth-tested skin and never be seen. So they are
// spread by the same factor Cesium's Model uses (scaleInPixels): the scale
// that makes the model's bounding sphere `pixels` across, capped at its
// maximumScale, and never below the scale it is drawn at.
const sphere = new BoundingSphere();
function drawnScale(viewer, craft, centre) {
  const scale = craft.light ? 1 : craft.size ?? 1;
  const r0 = craft.radius;
  if (!(r0 > 0) || !(craft.pixels > 0)) return scale;
  const { scene } = viewer;
  sphere.center = centre;
  sphere.radius = r0 * scale;
  const perPixel = viewer.camera.getPixelSize(sphere, scene.drawingBufferWidth, scene.drawingBufferHeight);
  if (!Number.isFinite(perPixel) || perPixel <= 0) return scale;
  const wanted = (craft.pixels * perPixel) / (2 * r0);
  return Math.max(scale, Math.min(craft.most ?? Infinity, wanted));
}

const hash = (text) => [...String(text)].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);

export function createCraftLights(viewer) {
  const points = viewer.scene.primitives.add(new PointPrimitiveCollection());
  const sets = new Map(); // an aeroplane's id to its nine points
  const spare = [];
  let enabled = true;
  let lit = 0;
  let size = -1;
  const eye = [0, 0, 0];
  const alphas = [];
  const at = [0, 0, 0];
  const position = new Cartesian3();
  const centre = new Cartesian3();

  function make(id) {
    const h = hash(id);
    const set = spare.pop() ?? {
      points: LAMPS.map((lamp) => points.add({
        show: false, position: Cartesian3.ZERO, pixelSize: PIXELS[lamp.kind],
        color: SHADES[lamp.colour][STEPS], scaleByDistance: BY_DISTANCE,
      })),
      shade: LAMPS.map(() => 0),
    };
    // Its own place in the flashing second, and whether it flashes twice.
    set.seed = h % FLASH_PERIOD_MS;
    set.twice = (h >>> 11) % 2 === 0;
    set.seen = 0;
    set.size = -1;
    return set;
  }
  function rest(set) {
    for (const point of set.points) point.show = false;
    set.shade.fill(0);
  }

  let frame = 0;
  return {
    /**
     * @param {object[]} crafts  each `{ id, lat, lon, alt, heading, pitch,
     *   bank, size, light, phase, landing }` (and for your own aeroplane
     *   `lamps`, `at`, `flashes`, `glow`) as craftlamps.js `frameOf`
     *   and `lampsNow` take them, and how the model is drawn: `radius` (its
     *   bounding sphere at scale 1), `pixels` (minimumPixelSize) and `most`
     *   (maximumScale)
     * @param {object|null} sky  sky.js `state`: `night` and `visibility`
     * @param {number} ms
     * @param {{x: number, y: number, z: number}} from  the eye, earth-fixed
     */
    update(crafts, sky, ms = performance.now(), from = viewer.camera.positionWC) {
      frame += 1;
      lit = 0;
      if (enabled && crafts.length) {
        const glow = burn(sky?.night ?? 0, sky?.visibility ?? 60000);
        eye[0] = from.x; eye[1] = from.y; eye[2] = from.z;
        if (Math.abs(glow.size - size) > 0.02) size = glow.size;
        for (const craft of crafts) {
          // Cold on its stand: no points for it at all.
          if (!switchedOn(craft.phase)) continue;
          let set = sets.get(craft.id);
          if (!set) { set = make(craft.id); sets.set(craft.id, set); }
          set.seen = frame;
          craft.seed = set.seed;
          craft.twice = craft.flashes ? craft.flashes === 2 : set.twice;
          const body = frameOf(craft);
          centre.x = body.origin[0]; centre.y = body.origin[1]; centre.z = body.origin[2];
          body.size = drawnScale(viewer, craft, centre);
          const now = lampsNow(craft, body, eye, glow, ms, alphas);
          // `glow`: your own aeroplane, seen from close by (craftlamps.js).
          const big = size * (craft.glow ?? 1);
          if (set.size !== big) {
            set.size = big;
            set.points.forEach((point, i) => { point.pixelSize = PIXELS[LAMPS[i].kind] * big; });
          }
          for (let i = 0; i < LAMPS.length; i += 1) {
            const point = set.points[i];
            const shade = now ? Math.round(now[i] * STEPS) : 0;
            if (shade > 0) {
              lampAt(body, body.lamps[i], at);
              position.x = at[0]; position.y = at[1]; position.z = at[2];
              point.position = position;
              lit += 1;
            }
            if (shade !== set.shade[i]) {
              set.shade[i] = shade;
              point.show = shade > 0;
              if (shade > 0) point.color = SHADES[LAMPS[i].colour][shade];
            }
          }
        }
      }
      // Gone from the list: its points go dark and wait for the next one.
      for (const [id, set] of sets) {
        if (set.seen === frame) continue;
        rest(set);
        spare.push(set);
        sets.delete(id);
      }
    },

    toggle(on) {
      enabled = on ?? !enabled;
      return enabled;
    },
    get enabled() { return enabled; },
    /** How many lamps are alight this frame, and on how many aeroplanes: for the checks. */
    get state() { return { lit, crafts: sets.size, points: points.length }; },

    /** Where in the flashing second this aeroplane is, for the same script. */
    seedOf: (id) => hash(id) % FLASH_PERIOD_MS,
    /** The points themselves, for scripts/test-craftlights-sky.mjs. */
    get points() { return points; },

    destroy() {
      viewer.scene.primitives.remove(points);
    },
  };
}
