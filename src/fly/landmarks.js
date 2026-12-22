// The things you steer by: a name on what you are looking at.
//
// A landing used to be a landing at nowhere in particular. The imagery is
// real, the concrete is laid from OpenStreetMap, and over the Netherlands the
// buildings are the surveyed ones PDOK streams — and still nothing in the
// frame said *where*. Joris named the case: runway 27 at Schiphol has a
// McDonald's beside the touchdown zone, it is the thing everyone who lands
// there recognises, and in the simulator it was a grey block.
//
// So this module adds no geometry. The block is already there and is already
// the right shape; what was missing is the sign on it. A branded place gets a
// pylon sign — a post with a coloured panel, which is what the real ones are
// — and everything with a name gets the name, close in, where a name is worth
// having.
//
// Two collections for a whole aerodrome, which is two draw calls: billboards
// and labels are batched by Cesium and both take a height reference, so
// nothing here has to know where the ground is. That matters more than it
// sounds — the alternative is sampling terrain for every landmark and
// rebuilding when the DEM refines under it.
import { asset } from '../base.js';
import {
  PANEL_SHARE, PANEL_W, PYLON_M, glyphFor, lookFor, nameFor,
} from './signs.js';
import {
  BillboardCollection,
  Cartesian2,
  Cartesian3,
  Color,
  HeightReference,
  HorizontalOrigin,
  LabelCollection,
  LabelStyle,
  NearFarScalar,
  VerticalOrigin,
} from 'cesium';

/**
 * The sign itself, drawn once per look and kept.
 *
 * A post in the lower half and a panel in the upper, on a canvas as tall as
 * the sign is in metres, so that `sizeInMeters` puts it in the world at the
 * size it was drawn. The glyph is the brand's letter where we know it and the
 * name's first letter where we do not, which is not a logo and is not meant
 * to be one: it is the thing you pick out of the corner of your eye and then
 * read on the label.
 */
const signs = new Map();
const signKey = (look, letter) => `sign:${look.colour}|${look.ink}|${letter}`;
function signFor(look, letter) {
  const key = signKey(look, letter);
  const had = signs.get(key);
  if (had) return had;
  const scale = 16; // pixels per metre on the canvas
  const canvas = document.createElement('canvas');
  canvas.width = PANEL_W * scale;
  canvas.height = PYLON_M * scale;
  const ctx = canvas.getContext('2d');
  const panelH = PYLON_M * PANEL_SHARE * scale;
  const postW = 0.5 * scale;
  // The post, in the middle, from the ground to the panel.
  ctx.fillStyle = '#5b6066';
  ctx.fillRect((canvas.width - postW) / 2, panelH, postW, canvas.height - panelH);
  // The panel.
  ctx.fillStyle = look.colour;
  ctx.fillRect(0, 0, canvas.width, panelH);
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.lineWidth = Math.max(1, scale / 8);
  ctx.strokeRect(0, 0, canvas.width, panelH);
  if (letter) {
    ctx.fillStyle = look.ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const size = letter.length > 1 ? panelH * 0.52 : panelH * 0.74;
    ctx.font = `700 ${Math.round(size)}px system-ui, sans-serif`;
    ctx.fillText(letter, canvas.width / 2, panelH / 2);
  }
  signs.set(key, canvas);
  return canvas;
}

const NAMES = typeof location !== 'undefined' && new URLSearchParams(location.search).get('namen') === '1';

export function createLandmarks(viewer) {
  const scene = viewer.scene;
  let signsOn = null;
  let names = null;
  let icao = null;
  let enabled = true;
  let loading = null;
  let retryAt = 0;
  let counts = { signs: 0, names: 0 };

  const drop = () => {
    if (signsOn) scene.primitives.remove(signsOn);
    if (names) scene.primitives.remove(names);
    signsOn = null;
    names = null;
    counts = { signs: 0, names: 0 };
  };

  return {
    get enabled() {
      return enabled;
    },
    /** What is drawn, for the checks in scripts/. */
    get state() {
      return { icao, ...counts, enabled };
    },

    toggle(on) {
      enabled = on ?? !enabled;
      if (signsOn) signsOn.show = enabled;
      if (names) names.show = enabled;
      return enabled;
    },

    clear() {
      drop();
      icao = null;
    },

    /**
     * Put up one aerodrome's signs.
     *
     * @param {object} data  a baked fly/landmarks/<ICAO>.json, or null
     */
    set(data) {
      drop();
      icao = data?.icao ?? null;
      if (!data?.landmarks?.length) return this.state;

      const billboards = new BillboardCollection({ scene });
      const labels = new LabelCollection({ scene });

      for (const mark of data.landmarks) {
        const name = nameFor(mark);
        if (!name) continue;

        if (mark.kind === 'brand') {
          const look = lookFor(mark.brand);
          const glyph = glyphFor(mark);
          const billboard = billboards.add({
            position: Cartesian3.fromDegrees(mark.lon, mark.lat, 0),
            heightReference: HeightReference.RELATIVE_TO_GROUND,
            width: PANEL_W,
            height: PYLON_M,
            sizeInMeters: true,
            verticalOrigin: VerticalOrigin.BOTTOM,
            horizontalOrigin: HorizontalOrigin.CENTER,
            // A sign is a thing you see when you are near it. Beyond six
            // kilometres it is a coloured speck and the field would be
            // measles, so it goes.
            translucencyByDistance: new NearFarScalar(4500, 1, 7000, 0),
          });
          // The image by its key rather than by the canvas itself. Cesium
          // identifies a billboard's image by a string, and for a canvas with
          // no `src` it makes a fresh guid every time — so the same sign went
          // into the texture atlas once per billboard and the cache above
          // deduplicated nothing at all. Found by review.
          billboard.setImage(signKey(look, glyph), signFor(look, glyph));
          counts.signs += 1;
        }

        // The name, at the top of whatever it is. Close in only: a
        // windscreen with the name of everything within twelve kilometres
        // written on it is a map, not a view.
        // Boven het ding, en voor een merk boven zijn eigen mast: een
        // drive-through is zes meter hoog en zijn bord staat op vijftien, dus
        // op de gebouwhoogte kwam de naam dwars over het paneel te liggen.
        // Gevonden door review.
        const top = mark.kind === 'brand' ? PYLON_M : mark.height;
        // A name hanging in the air is a caption. The brand's own sign is
        // drawn on its mast already; `?namen=1` writes the rest back.
        if (!NAMES) continue;
        labels.add({
          position: Cartesian3.fromDegrees(mark.lon, mark.lat, top + 2),
          heightReference: HeightReference.RELATIVE_TO_GROUND,
          text: name,
          font: '500 15px system-ui, sans-serif',
          fillColor: Color.fromCssColorString('#f4f6f8'),
          outlineColor: Color.fromCssColorString('#10141a'),
          outlineWidth: 3,
          style: LabelStyle.FILL_AND_OUTLINE,
          verticalOrigin: VerticalOrigin.BOTTOM,
          horizontalOrigin: HorizontalOrigin.CENTER,
          pixelOffset: new Cartesian2(0, -6),
          // Readable from two and a half kilometres, gone by five. The
          // numbers are the distance at which a name is still worth more
          // than the pixels it covers.
          translucencyByDistance: new NearFarScalar(2500, 1, 5000, 0),
          scaleByDistance: new NearFarScalar(300, 1, 4000, 0.55),
          disableDepthTestDistance: 0,
        });
        counts.names += 1;
      }

      signsOn = scene.primitives.add(billboards);
      names = scene.primitives.add(labels);
      signsOn.show = enabled;
      names.show = enabled;
      return this.state;
    },

    /**
     * Fetch and raise the signs for the field you are at, or clear when there
     * is none. Called every frame; it does nothing until the field changes.
     *
     * @param {string|null} wanted
     */
    update(wanted) {
      if (!wanted) {
        if (icao) this.clear();
        return;
      }
      if (wanted === icao || loading || performance.now() < retryAt) return;
      const was = wanted;
      icao = wanted;
      loading = (async () => {
        try {
          const response = await fetch(asset(`fly/landmarks/${was}.json`));
          if (!response.ok) throw new Error(String(response.status));
          const data = await response.json();
          if (icao === was) this.set(data);
        } catch {
          // Most aerodromes have no file, and that is not a failure: it is a
          // field nobody has baked yet. Do not ask again every frame.
          if (icao === was) {
            icao = null;
            retryAt = performance.now() + 30000;
          }
        }
      })().finally(() => {
        loading = null;
      });
    },

    destroy() {
      drop();
    },
  };
}
