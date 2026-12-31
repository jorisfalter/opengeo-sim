// Every other aeroplane points where it goes.
//
//   npm run test:nose
//
// They all went sideways once: Cesium takes the +Z end of a glTF for its
// front and our models have their nose at -Z, and nothing compared the two.
// Here a model is turned as Cesium turns it (its own axis correction, its own
// quaternion) and its nose, right wing and fin are laid beside the frame
// craftlamps.js hangs the lamps on, which is worked out without Cesium.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { noseFirst } from '../src/fly/airframes.js';
import { frameOf } from '../src/fly/craftlamps.js';

const C = createRequire(import.meta.url)('cesium');
const DEG = Math.PI / 180;
let bad = 0;
const check = (what, ok, detail = '') => { if (!ok) bad += 1; console.log(`${ok ? '  ok ' : '  XX '} ${what}${detail ? ` — ${detail}` : ''}`); };

// The models: the fin, the highest thing on each, is at the end that is not the nose.
for (const file of ['airliner', 'liners/0', 'props/0', 'light/0']) {
  const b = readFileSync(`public/fly/${file}.glb`);
  const size = b.readUInt32LE(12);
  const json = JSON.parse(b.subarray(20, 20 + size)); const bin = b.subarray(28 + size);
  let top = [-Infinity, 0];
  for (const { primitives } of json.meshes) for (const p of primitives) {
    const a = json.accessors[p.attributes.POSITION]; const v = json.bufferViews[a.bufferView];
    for (let i = 0; i < a.count; i += 1) { const at = (v.byteOffset ?? 0) + (a.byteOffset ?? 0) + i * 12; const y = bin.readFloatLE(at + 4); if (y > top[0]) top = [y, bin.readFloatLE(at + 8)]; }
  }
  // The highest point of the Cessna is its fin too, above the wing.
  check(`${file}.glb has its nose at -Z`, top[1] > 3, `the fin is at z ${top[1].toFixed(1)}`);
}

// What Cesium does to a glTF that says nothing about its axes: ModelUtility.getAxisCorrectionMatrix.
const axes = C.Matrix4.multiplyTransformation(C.Axis.Y_UP_TO_Z_UP, C.Axis.Z_UP_TO_X_UP, new C.Matrix4());
const apart = (a, b) => Math.acos(Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])) / DEG;
function worst(angles) {
  let most = 0;
  for (const [lat, lon] of [[52.3, 4.76], [-33.9, 151.2], [1.4, -80]]) {
    for (let heading = 0; heading < 360; heading += 45) for (const pitch of [-3, 0, 12]) for (const bank of [-25, 0, 25]) {
      const at = C.Cartesian3.fromDegrees(lon, lat, 500);
      const turn = C.Matrix3.fromQuaternion(C.Transforms.headingPitchRollQuaternion(at, angles(heading * DEG, pitch * DEG, bank * DEG)));
      const drawn = (x, y, z) => {
        const v = C.Matrix4.multiplyByPointAsVector(axes, new C.Cartesian3(x, y, z), new C.Cartesian3());
        const w = C.Matrix3.multiplyByVector(turn, v, new C.Cartesian3());
        return [w.x, w.y, w.z];
      };
      const frame = frameOf({ lat, lon, alt: 500, heading, pitch, bank });
      // On the globe, so the vertical is the ellipsoid's in both.
      most = Math.max(most, apart(drawn(0, 0, -1), frame.forward), apart(drawn(1, 0, 0), frame.right), apart(drawn(0, 1, 0), frame.up));
    }
  }
  return most;
}
const now = worst((h, p, r) => noseFirst(h, p, r, new C.HeadingPitchRoll()));
const was = worst((h, p, r) => new C.HeadingPitchRoll(h, p, r));
check('nose, right wing and fin are where the lamps are, in every attitude', now < 0.01, `${now.toFixed(4)}° at worst`);
check('and without it they are not, or this proves nothing', was > 80, `${was.toFixed(0)}°`);
// And both files that draw one use it.
for (const file of ['tower', 'traffic']) {
  const text = readFileSync(`src/fly/${file}.js`, 'utf8');
  const turns = text.match(/headingPitchRollQuaternion\([^;]*;/g) ?? [];
  check(`${file}.js turns its aeroplanes with it`, turns.length > 0 && !/new HeadingPitchRoll\([^)]/.test(text) && text.includes('noseFirst('), `${turns.length} places`);
}
console.log(bad ? `${bad} fout` : 'Alles goed.');
process.exit(bad ? 1 : 0);
