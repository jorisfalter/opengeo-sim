// The binary glTF of the aeroplanes that build-liners.mjs and build-light.mjs
// draw, written so that one of them costs as few draw calls as it can.
//
// Each paint used to be a primitive of its own: fuselage, belly, fin, glass,
// metal, engines, fan. That is seven draw calls for a body, two or three for
// the wheels and one for the shadow, for every aeroplane on the apron, and an
// airport has up to ninety of them. On a tablet it is the number of calls
// that costs, not the triangles.
//
// So everything solid in a node is one primitive. What told the paints apart
// is carried by the vertices instead: the base colour as COLOR_0, sixteen
// bits a channel, and the shine as a place in a strip of eight pixels
// (metallic in blue, roughness in green, as glTF has it). The shader gets the
// same numbers it got from the materials.
//
// livery.js paints an airline's aeroplane by writing other colours into that
// attribute, so which vertices wear which paint is said in `extras.paints` of
// the primitive: `{ skin: [first vertex, how many], … }`.
import { crc32, deflateSync } from 'node:zlib';

/** The one paint that is see-through: the shadow, and a turning propeller. */
const SHADE = 'shade';
const STRIP = 8; // pixels

const pad = (b, fill = 0) => (b.length % 4 ? Buffer.concat([b, Buffer.alloc(4 - (b.length % 4), fill)]) : b);
const chunk = (data, type) => {
  const h = Buffer.alloc(8);
  h.writeUInt32LE(data.length, 0);
  h.writeUInt32LE(type, 4);
  return Buffer.concat([h, data]);
};
const linear = (hex) => [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2);

/**
 * The same triangles with every corner written once. The grids write the four
 * corners of each of their squares, so a point in a smooth surface is there
 * four times, with the same normal each time. Nothing moves: only corners
 * whose numbers are the same in the file, normal included, become one.
 */
function weld(m) {
  const known = new Map(); const p = []; const n = []; const c = m.c ? [] : null;
  const to = Array.from({ length: m.p.length / 3 }, (_, v) => {
    const at = [...m.p.slice(v * 3, v * 3 + 3), ...m.n.slice(v * 3, v * 3 + 3), ...(c ? m.c.slice(v * 4, v * 4 + 4) : [])];
    const key = at.map(Math.fround).join();
    if (!known.has(key)) {
      known.set(key, p.length / 3);
      p.push(...at.slice(0, 3)); n.push(...at.slice(3, 6)); c?.push(...at.slice(6));
    }
    return known.get(key);
  });
  return { p, n, i: m.i.map((v) => to[v]), ...(c && { c }) };
}

/** A PNG of one row of RGB pixels. */
function pngRow(pixels) {
  const part = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(pixels.length, 0);
  head.writeUInt32BE(1, 4);
  head.set([8, 2, 0, 0, 0], 8); // eight bits, RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    part('IHDR', head), part('IDAT', deflateSync(Buffer.from([0, ...pixels.flat()]))), part('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * @param {object} o
 * @param {[string, string]} o.scheme  the colours of `paint` and `paint2`
 * @param {object} o.parts  node -> paint -> `{ p, n, i, c? }`: positions, normals, indices, and
 *   for the see-through paint its colours
 * @param {object} o.mats   paint -> `[r, g, b, metallic, roughness]`, linear, or null for the scheme's
 * @param {string} o.generator
 */
export function craftGlb({ scheme: [one, two], parts, mats, generator }) {
  const solid = Object.keys(mats).filter((name) => name !== SHADE);
  if (solid.length > STRIP) throw new Error(`the strip has ${STRIP} pixels`);
  const paint = Object.fromEntries(solid.map((name) => [name, mats[name] ?? [...linear(name === 'paint' ? one : two), 0.1, 0.3]]));

  const bufs = []; const views = []; const accessors = []; let at = 0;
  const view = (bytes, extra) => {
    views.push({ buffer: 0, byteOffset: at, byteLength: bytes.length, ...extra });
    const b = pad(bytes);
    bufs.push(b); at += b.length;
    return views.length - 1;
  };
  const add = (arr, target, type, componentType, extra = {}, per = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[type]) => {
    const { stride, ...rest } = extra;
    const bufferView = view(Buffer.from(arr.buffer), { target, ...(stride && { byteStride: stride }) });
    accessors.push({ bufferView, componentType, count: arr.length / per, type, ...rest });
    return accessors.length - 1;
  };
  // Half a turn about the vertical: glTF's forward is -Z.
  const turn = (list) => Float32Array.from(list, (v, i) => (i % 3 === 1 ? v : -v));
  const shape = (p, n) => {
    const turned = turn(p); const min = [9e9, 9e9, 9e9]; const max = [-9e9, -9e9, -9e9];
    turned.forEach((v, i) => { min[i % 3] = Math.min(min[i % 3], v); max[i % 3] = Math.max(max[i % 3], v); });
    return { POSITION: add(turned, 34962, 'VEC3', 5126, { min, max }), NORMAL: add(turn(n), 34962, 'VEC3', 5126) };
  };
  const short = (list, count) => {
    if (count > 65535) throw new Error(`${count} vertices do not fit sixteen bits`);
    return add(Uint16Array.from(list), 34963, 'SCALAR', 5123);
  };

  /** Everything solid in a node, one paint after the other, as one primitive. */
  function painted(list) {
    const p = []; const n = []; const i = []; const colour = []; const shine = []; const paints = {};
    for (const [name, m] of list) {
      const first = p.length / 3; const count = m.p.length / 3;
      paints[name] = [first, count];
      for (const v of m.p) p.push(v);
      for (const v of m.n) n.push(v);
      for (const v of m.i) i.push(v + first);
      const rgba = [...paint[name].slice(0, 3), 1].map((v) => Math.round(v * 65535));
      // The middle of this paint's pixel; the other two bytes fill the four.
      const u = Math.round(((solid.indexOf(name) + 0.5) / STRIP) * 255);
      for (let k = 0; k < count; k += 1) { colour.push(...rgba); shine.push(u, 128, 0, 0); }
    }
    return {
      attributes: {
        ...shape(p, n),
        COLOR_0: add(Uint16Array.from(colour), 34962, 'VEC4', 5123, { normalized: true }),
        TEXCOORD_0: add(Uint8Array.from(shine), 34962, 'VEC2', 5121, { normalized: true, stride: 4 }, 4),
      },
      indices: short(i, p.length / 3), material: 0, extras: { paints },
    };
  }

  const nodes = Object.keys(parts);
  const meshes = nodes.map((key) => {
    const list = Object.entries(parts[key]).map(([name, m]) => [name, weld(m)]);
    const opaque = list.filter(([name]) => name !== SHADE);
    const m = list.find(([name]) => name === SHADE)?.[1];
    return {
      name: key,
      primitives: [
        ...(opaque.length ? [painted(opaque)] : []),
        ...(m ? [{
          attributes: { ...shape(m.p, m.n), COLOR_0: add(Float32Array.from(m.c), 34962, 'VEC4', 5126) },
          indices: short(m.i, m.p.length / 3), material: 1,
        }] : []),
      ],
    };
  });
  const strip = Array.from({ length: STRIP }, (_, k) => {
    const [, , , metal, rough] = paint[solid[k]] ?? [0, 0, 0, 0, 1];
    return [0, Math.round(rough * 255), Math.round(metal * 255)];
  });
  const image = view(pngRow(strip));
  const bin = Buffer.concat(bufs);
  const json = pad(Buffer.from(JSON.stringify({
    extensionsUsed: ['KHR_materials_unlit'], asset: { version: '2.0', generator }, scene: 0, scenes: [{ nodes: nodes.map((_, i) => i) }],
    nodes: nodes.map((name, i) => ({ mesh: i, name })), meshes,
    materials: [
      { name: 'painted', doubleSided: true, pbrMetallicRoughness: { metallicFactor: 1, roughnessFactor: 1, metallicRoughnessTexture: { index: 0 } } },
      {
        name: SHADE, doubleSided: true, alphaMode: 'BLEND', extensions: { KHR_materials_unlit: {} },
        pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 1 },
      },
    ],
    // The nearest pixel and no smaller copies: a paint has its own shine, never a mix of two.
    textures: [{ sampler: 0, source: 0 }], samplers: [{ magFilter: 9728, minFilter: 9728, wrapS: 33071, wrapT: 33071 }],
    images: [{ bufferView: image, mimeType: 'image/png' }],
    accessors, bufferViews: views, buffers: [{ byteLength: bin.length }],
  })), 0x20);
  const a = chunk(json, 0x4e4f534a); const b = chunk(bin, 0x004e4942);
  const head = Buffer.alloc(12); head.write('glTF', 0, 'ascii'); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + a.length + b.length, 8);
  return Buffer.concat([head, a, b]);
}
