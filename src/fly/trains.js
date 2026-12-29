// Trains on the railways, driving.
//
// The cockpit view had every road moving and every railway empty: the line
// is in the photograph or painted on the ground (groundpaint.js), and nothing
// ran on it. From the air a train is the largest thing that moves on the
// ground, and after dark it is a row of lit windows crossing the country.
//
// Drawn the way the cars are (cars.js), in the same cells and off the same
// tile: a piece of track is a few places, one instance each, and the vertex
// shader works out from the clock which carriage of which train is over a
// place. traintiles.js says where the trains are and why they do not vanish
// at the edge of a tile; `carriageAt` there is this shader's arithmetic in
// JavaScript, and scripts/test-trains.mjs holds the two together.
// `?trains=0` leaves them out.
import { PITCH_M, SLOTS, TRAINS_ROUND, TRAIN_SPEED } from './traintiles.js';

/**
 * One carriage, in half-lengths: x to the right, y the way it goes, z up.
 * Parts: 0 the body, 1 the roof, 2 the windows, 4 the lamps at the front,
 * 5 the ones at the back, 6 the light the windows throw on the ballast.
 */
export function trainShape() {
  const v = [];
  const index = [];
  const face = (corners, normal, part) => {
    const at = v.length / 7;
    for (const c of corners) v.push(...c, ...normal, part);
    index.push(at, at + 1, at + 2, at, at + 2, at + 3);
  };
  const [z0, z1] = [0.08, 1];
  for (const x of [-1, 1]) {
    face([[x, -1, z0], [x, 1, z0], [x, 1, z1], [x, -1, z1]], [x, 0, 0.1], 0);
    face([[x * 1.02, -0.9, 0.56], [x * 1.02, 0.9, 0.56], [x * 1.02, 0.9, 0.8], [x * 1.02, -0.9, 0.8]], [x, 0, 0.1], 2);
    face([[x * 1.05, -0.9, 0.02], [x * 1.6, -0.9, 0.02], [x * 1.6, 0.9, 0.02], [x * 1.05, 0.9, 0.02]], [0, 0, 1], 6);
  }
  for (const y of [-1, 1]) {
    face([[-1, y, z0], [1, y, z0], [1, y, z1], [-1, y, z1]], [0, y, 0.1], 0);
    face([[-0.7, y * 1.004, 0.2], [0.7, y * 1.004, 0.2], [0.7, y * 1.004, 0.4], [-0.7, y * 1.004, 0.4]], [0, y, 0.1], y > 0 ? 4 : 5);
  }
  face([[-1, -1, z1], [1, -1, z1], [1, 1, z1], [-1, 1, z1]], [0, 0, 1], 1);
  return { vertices: new Float32Array(v), indices: new Uint16Array(index) };
}

/** What an instance carries; see `trainPlaces`. */
export const TRAIN_PLACE = [['from', 3], ['to', 3], ['run', 4], ['seed', 1]];

const f = (n) => n.toFixed(4);
export const TRAIN_VS = `
in vec3 corner; in vec3 facing; in float part;
in vec3 from; in vec3 to; in vec4 run; in float seed;
uniform float u_time; uniform float u_busy; uniform float u_night;
out vec3 v_normal; out vec3 v_paint; out float v_part; out float v_far;
float roll(float n, float k) { return fract(sin(n * 12.9898 + (seed + k) * 78.233) * 43758.5453); }
vec3 livery(float k) {
  return k < 0.22 ? vec3(0.84, 0.85, 0.86) : k < 0.40 ? vec3(0.86, 0.70, 0.10) : k < 0.56 ? vec3(0.68, 0.09, 0.08)
    : k < 0.72 ? vec3(0.12, 0.22, 0.50) : k < 0.88 ? vec3(0.60, 0.62, 0.64) : vec3(0.12, 0.36, 0.22);
}
vec3 freight(float k) {
  return k < 0.30 ? vec3(0.36, 0.20, 0.13) : k < 0.50 ? vec3(0.30, 0.31, 0.32) : k < 0.66 ? vec3(0.13, 0.25, 0.42)
    : k < 0.80 ? vec3(0.50, 0.14, 0.10) : k < 0.92 ? vec3(0.42, 0.40, 0.34) : vec3(0.16, 0.34, 0.24);
}
void main() {
  float way = run.w; float du = run.z;
  float went = u_time * ${f(TRAIN_SPEED)} * way;
  float n = floor((run.x - went) / ${f(PITCH_M)}) + run.y;
  float s = (n + 0.5) * ${f(PITCH_M)} + went - run.x;
  float m = mod(n, ${f(SLOTS * TRAINS_ROUND)});
  float q = floor(m / ${f(SLOTS)});
  float j = m - q * ${f(SLOTS)};
  bool goods = roll(q, 2.0) < 0.3;
  float cars = goods ? 14.0 + floor(roll(q, 3.0) * 15.0) : 3.0 + floor(roll(q, 3.0) * 8.0);
  bool front = way > 0.0 ? j > cars - 1.5 : j < 0.5;
  bool back = way > 0.0 ? j < 0.5 : j > cars - 1.5;
  v_part = part < 1.5 ? part : part < 4.5 || part > 5.5 ? 2.0 : 3.0;
  v_normal = vec3(0.0); v_paint = vec3(0.0); v_far = 0.0;
  bool wagon = goods && !front;
  if (s < 0.0 || s >= du || j > cars - 0.5 || roll(q, 1.0) > u_busy
    || (part == 2.0 && goods) || (part == 4.0 && !front) || (part == 5.0 && !back)
    // From above a lit train is the light beside it, and by day there is none.
    || (part == 6.0 && (goods || u_night < 0.5))) {
    gl_Position = vec4(0.0, 0.0, -2.0, 1.0); return;
  }
  vec3 piece = to - from; float len = length(piece);
  vec3 ahead = piece / len * way;
  vec3 right = normalize(cross(ahead, vec3(0.0, 0.0, 1.0)));
  vec3 up = cross(right, ahead);
  vec3 middle = from + piece * (s / du);
  // A wagon is lower than a coach and not every one as high as the next.
  float tall = wagon ? mix(2.3, 3.9, roll(q * 31.0 + j, 5.0)) : 4.0;
  // On a track off its axis the slots are further apart: the carriage is
  // as much longer, so that the train stays coupled.
  vec3 size = vec3(1.45, ${f(PITCH_M * 0.47)} * len / du, tall);
  float eye = -(czm_modelView * vec4(middle, 1.0)).z;
  // Never quite under a pixel across, three kilometres off.
  float grow = clamp(eye / 2200.0, 1.0, 1.7);
  vec3 p = middle + right * corner.x * size.x * grow + ahead * corner.y * size.y + up * corner.z * size.z * grow;
  vec4 e = czm_modelView * vec4(p, 1.0);
  // The drawn ground is a little above or below the sampled one. Nearer to
  // the eye along the same ray is the same place on the screen.
  float d = length(e.xyz);
  e.xyz *= max(0.5, 1.0 - (2.0 + 0.012 * d) / max(d, 6.0));
  gl_Position = czm_projection * e;
  v_normal = right * facing.x + ahead * facing.y + up * facing.z;
  vec3 paint = goods ? (front ? vec3(0.16, 0.20, 0.30) : freight(roll(q * 31.0 + j, 4.0))) : livery(roll(q, 4.0));
  v_paint = part == 0.0 ? paint
    : part == 1.0 ? (goods ? paint * 0.8 : mix(vec3(0.60, 0.61, 0.62), paint, 0.4))
    : part == 2.0 ? vec3(0.07, 0.09, 0.11)
    : part == 4.0 ? vec3(0.95) : part == 5.0 ? vec3(0.50, 0.05, 0.04) : vec3(0.30);
  v_far = grow;
}`;
