// Rain on the glass.
//
// Everything else in this simulator is out there; this is the one thing that
// is on the aeroplane. A windscreen in rain is not a grey filter and it is not
// a sprite of falling streaks: it is a few dozen lenses, each one showing you
// a bent, displaced little copy of whatever is behind it, and each one being
// dragged up and off the screen by a two-hundred-knot airflow. On final, with
// the runway lights coming up through it, that is most of what makes a wet
// approach feel like one.
//
// So it is a post-processing stage and not geometry. Three reasons, in order
// of how much they matter:
//
// 1. **A drop refracts.** It has to sample the finished picture at a place
//    that is not the pixel it is drawing, and `colorTexture` is exactly that
//    picture. Geometry in front of the camera could only ever be translucent
//    white; it could not bend the approach lights.
// 2. **It needs no depth**, which is the thing this scene cannot give a
//    shader (see sky.js: a near plane at 0.1 m and a far plane ten million
//    kilometres out leaves nothing in a float to read a distance back from).
//    The drops are on the windscreen, in front of everything, at no distance
//    at all.
// 3. It costs one full-screen pass whatever the weather is doing, and nothing
//    at all when it is dry, because the stage is switched off rather than run
//    with the intensity at zero.
//
// The pattern is drawn rather than photographed, for the same reasons as the
// cloud sheets in sky.js: a photograph of a wet windscreen is somebody's
// copyright, and it would not move. A hash on a grid gives every cell one
// drop with its own size, its own place and its own speed; the drop slides
// up its own column, leaves a thinning trail behind it, and sheds a few
// stragglers that stay where they are. The refraction is the gradient of that
// shape, which for a round drop is the vector from its centre — so the
// displacement falls out of the distance field that draws it and costs
// nothing extra.
//
// What it does not model: wipers (an airliner's work, and two black bars
// sweeping a HUD is a bigger piece of work than this), ice, and the way a
// drop crawls sideways in a crosswind.
import { PostProcessStage } from 'cesium';

// Millimetres an hour at which the glass is as covered as it gets. Ten is a
// downpour — the Dutch definition of heavy rain starts at about six — and
// past it more water does not add drops, it joins them up.
const SOAKED_MMH = 10;

// How fast the air drags a drop up the screen, per knot. A drop sits still on
// a parked aeroplane and crosses the whole windscreen in well under a second
// at approach speed; this is the number that makes the difference visible.
const DRAG_PER_KT = 0.009;

const FS = `
uniform sampler2D colorTexture;
uniform float intensity;   // 0 dry, 1 soaked
uniform float drag;        // how fast the airflow pulls the drops up
uniform float time;        // seconds, for the sliding
in vec2 v_textureCoordinates;

float hash1(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

// One field of sliding drops.
//
// \`cells\` is how many fit across the screen; the cell is three times taller
// than it is wide so that there is room for a trail above the drop. Returns
// the refraction offset; writes how much of this pixel is water into \`mask\`,
// and how much of it is a *lens* into \`lens\`.
//
// Those are two different things and keeping them apart is what stopped the
// windscreen smearing. A drop and a bead are round and deep: they gather the
// sky and they move what is behind them. A trail is a film a few molecules
// thick lying in the airflow — it wets the glass and it bends almost nothing.
// Refracting the trail like a drop pulled the treeline down into long dark
// spikes, which is not a windscreen in rain; it is a windscreen melting.
vec2 dropLayer(vec2 uv, float cells, float seed, float cover, out float mask, out float lens) {
  vec2 grid = vec2(cells, cells / 3.0);
  vec2 cell = uv * grid;
  vec2 id = floor(cell);
  vec2 f = fract(cell);
  mask = 0.0;
  lens = 0.0;
  float live = hash1(id + seed);
  // Which cells have a drop at all. Light rain is a few; soaked is all of
  // them.
  if (live > cover) return vec2(0.0);

  float size = 0.4 + 0.6 * hash1(id + seed + 4.7);
  // Each drop runs at its own pace, and a bigger drop falls — here, is
  // dragged — faster, because it has more mass for the same air to pull on.
  float pace = (0.25 + 0.75 * size) * drag;
  float phase = hash1(id + seed + 9.1) * 17.0;
  // Where it is in its own run up the cell. Wrapped, so a drop leaving the
  // top is another drop entering at the bottom.
  float run = fract(phase + time * pace);
  float x = 0.2 + 0.6 * hash1(id + seed + 2.3);
  vec2 d = f - vec2(x, run);
  // The cell is three times taller than it is wide, so a step of 1 along y is
  // three times the distance a step of 1 along x is. Measure both in widths
  // before taking a length, or a round drop is not round.
  //
  // This is multiply, not divide, and the difference is the whole picture:
  // dividing squashes the field the wrong way and every drop comes out nine
  // times longer than it is wide — which, lit and moving, does not read as a
  // windscreen at all. It reads as rain falling past the window.
  d.y *= 3.0;

  // The radius, in cell widths, because that is what the distance field is
  // measured in. Getting this wrong is invisible rather than broken: the
  // first version used 0.055, which on a 1280-pixel screen with sixteen cells
  // across it is a drop between one and three pixels wide. The windscreen
  // looked dry. A cell here is about eighty pixels, so 0.22 of one is a
  // seventeen-pixel drop, which is what rain on glass actually looks like.
  float r = 0.22 * size;
  float head = smoothstep(r, r * 0.35, length(d));
  // The trail: a narrowing, fading tube in the place the drop has come from,
  // which is below it, because the airflow takes it upwards. Squared, so it
  // thins out instead of stopping.
  // About a hundred pixels of trail behind a seventeen-pixel drop.
  float along = clamp(-d.y / 1.2, 0.0, 1.0);
  float fade = (1.0 - along) * (1.0 - along);
  float trail = smoothstep(r * (1.0 - 0.7 * along), 0.0, abs(d.x)) * fade * 0.45;
  // And the stragglers it leaves behind, which do not move: the little beads
  // that sit in a trail until something joins them up.
  float beadY = floor((f.y - run) * 9.0) / 9.0 + run;
  vec2 bd = vec2(f.x - x - (hash1(id + beadY * 31.0) - 0.5) * 0.12,
                 (f.y - beadY - 0.5 / 9.0) * 3.0);
  float bead =
    smoothstep(r * 0.3, 0.0, length(bd)) * step(f.y, run) * 0.7 *
    step(hash1(id + beadY * 57.0), 0.55);

  mask = max(head, max(trail * 0.8, bead));
  lens = max(head, bead);
  // The refraction is the slope of the drop, which for something round is
  // just the way out from the middle. The trail gets a little sideways bend
  // and nothing vertical at all, because a film running up the glass has no
  // shape along the direction it is running in.
  return d * (head * 26.0 + bead * 14.0) + vec2(d.x, 0.0) * trail * 4.0;
}

void main() {
  vec2 uv = v_textureCoordinates;
  float aspect = czm_viewport.z / max(czm_viewport.w, 1.0);
  vec2 p = vec2(uv.x * aspect, uv.y);

  // Two fields: a few big slow drops, and a lot of small quick ones. One
  // field alone reads as a pattern however it is tuned, because it has one
  // scale.
  float m1;
  float m2;
  float l1;
  float l2;
  vec2 n1 = dropLayer(p, 9.0, 0.0, 0.10 + 0.55 * intensity, m1, l1);
  vec2 n2 = dropLayer(p, 21.0, 51.3, 0.06 + 0.5 * intensity, m2, l2);
  // How far a drop moves what is behind it: about its own radius at the rim,
  // which for the big layer is a dozen pixels. Much more than that and the
  // windscreen stops being glass and becomes a funhouse mirror.
  vec2 offset = (n1 + n2 * 0.6) * 0.008;
  float mask = max(m1, m2 * 0.85);
  float lens = max(l1, l2 * 0.85);

  vec3 colour = texture(colorTexture, uv + offset).rgb;

  // Why a drop is visible at all against a dark hillside.
  //
  // It is a lens with a very short focal length, which is to say it gathers a
  // whole hemisphere and puts it in a few pixels — and most of a hemisphere,
  // out of doors, is sky. So a drop on the glass over a dark wood is bright,
  // and one against the sky is barely there. Sampling the finished picture a
  // fifth of a screen further up is a cheap stand-in for that hemisphere and
  // it is the line that makes these read as water rather than as smudges.
  vec3 above = texture(colorTexture, vec2(uv.x + offset.x, min(uv.y + 0.18, 0.998))).rgb;
  colour = mix(colour, above, lens * 0.4);

  // Between the drops the glass is not clean either: there is a film on it,
  // and a film smears. Four taps in a cross, weighted by how hard it is
  // raining, which is enough to take the edge off the runway lights without
  // turning the view to soup.
  float smear = 0.0016 * intensity;
  if (smear > 0.0) {
    vec3 blur =
      texture(colorTexture, uv + vec2(smear, 0.0)).rgb +
      texture(colorTexture, uv - vec2(smear, 0.0)).rgb +
      texture(colorTexture, uv + vec2(0.0, smear)).rgb +
      texture(colorTexture, uv - vec2(0.0, smear)).rgb;
    colour = mix(colour, blur * 0.25, 0.35 * intensity * (1.0 - mask));
  }

  // A drop is a lens, and a lens catches the light: the rim of one is the
  // brightest thing on a grey day. The film it leaves behind gets almost
  // none of that — a wet streak is not a bright streak, and giving it one
  // put pale columns up the sky.
  colour += lens * 0.09 + max(0.0, mask - lens) * 0.02;
  out_FragColor = vec4(colour, 1.0);
}
`;

/**
 * Water on the windscreen, driven by the observation and by the airspeed.
 *
 * `set` is called every frame and does nothing until something changes, so
 * the stage is built once and switched on and off rather than added and
 * removed — adding a post-processing stage recompiles a shader, and doing
 * that in a frame loop costs a visible stutter every time it starts raining.
 */
export function createRain(viewer) {
  const scene = viewer.scene;
  let intensity = 0;
  let drag = 0.35;
  let enabled = true;
  const started = performance.now();
  let last = started;

  const stage = scene.postProcessStages.add(
    new PostProcessStage({
      name: 'opengeo_rain',
      fragmentShader: FS,
      uniforms: {
        intensity: () => intensity,
        drag: () => drag,
        time: () => (performance.now() - started) / 1000,
      },
    }),
  );
  stage.enabled = false;

  return {
    get enabled() {
      return enabled;
    },
    /** What is on the glass, for the panel and for the checks in scripts/. */
    get state() {
      return { intensity: Math.round(intensity * 100) / 100, drag: Math.round(drag * 100) / 100, on: stage.enabled };
    },

    toggle(on) {
      enabled = on ?? !enabled;
      if (!enabled) stage.enabled = false;
      return enabled;
    },

    /**
     * @param {number} mmH   rain, in millimetres an hour
     * @param {number} kias  airspeed, which is what drags the drops off
     * @param {boolean} inside  true while the aeroplane is inside cloud, where
     *   there is no rain but there is water: a windscreen in cloud wets over
     *   without a drop ever hitting it.
     */
    set(mmH, kias = 0, inside = false) {
      if (!enabled) return;
      const wet = Math.max(
        Math.min(1, (mmH ?? 0) / SOAKED_MMH),
        // Cloud puts a film on the glass and very little else. Enough to see
        // on the approach lights, not enough to look like rain.
        inside ? 0.12 : 0,
      );
      // Rain arrives and stops over seconds, not frames; and more to the
      // point, a shader uniform that steps makes the whole windscreen flicker
      // when an observation is refreshed.
      //
      // In seconds, not in frames. `intensity += (wet - intensity) * 0.02`
      // reads the same and is a different ramp on every machine: two seconds
      // at sixty frames, two minutes in a headless check at one.
      const now = performance.now();
      const dt = Math.min(0.5, (now - last) / 1000);
      last = now;
      intensity += (wet - intensity) * (1 - Math.exp(-dt / 2.5));
      if (Math.abs(wet - intensity) < 0.004) intensity = wet;
      drag = 0.3 + Math.max(0, kias) * DRAG_PER_KT;
      stage.enabled = intensity > 0.004;
    },

    destroy() {
      scene.postProcessStages.remove(stage);
    },
  };
}
