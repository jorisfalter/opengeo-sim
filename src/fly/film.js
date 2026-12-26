// Your flight as a short film: the shots highlights.js picked, one after the
// other, seen from outside.
//
// The aeroplane is put back where it was, sample by sample, and main.js draws
// the world round it as in flight; this file runs the clock, holds the camera
// and shows the titles. Between two shots the screen is black until the
// ground at the next place is in, so that a film of two airports forty
// kilometres apart does not open each of them on a blur.
import {
  Cartesian3, Cartographic, Math as CesiumMath, Matrix4, Transforms,
} from 'cesium';
import { createTrack, highlights, worthSeeing } from './highlights.js';

const DARK_S = 1.1; // a title is up at least this long
const PATIENCE_S = 7; // and at most this long, whatever the network does
const kinds = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'];

/**
 * @param {object} viewer
 * @param {object} o
 * @param {number} o.span    the size of the aeroplane, metres
 * @param {(lat: number, lon: number) => string} o.where  the place, for a title
 * @param {() => void} o.onStart  @param {() => void} o.onEnd
 */
export function createFilm(viewer, { span = 17, where = () => '', onStart, onEnd } = {}) {
  const track = createTrack();
  const root = document.createElement('div');
  root.className = 'fly-film';
  root.hidden = true;
  root.innerHTML = '<div class="fly-film__card"><strong></strong><span></span></div>'
    + '<p class="fly-film__caption"></p>'
    + '<div class="fly-film__keys"><button type="button" data-film="next">Next</button><button type="button" data-film="close">Close</button></div>';
  const offer = document.createElement('div');
  offer.className = 'fly-film-offer';
  offer.hidden = true;
  offer.innerHTML = '<button type="button" data-film="play">Watch your flight</button>'
    + '<button type="button" data-film="save">Save as video</button>'
    + '<button type="button" data-film="dismiss" aria-label="Not now">×</button>';
  document.body.append(root, offer);
  const card = root.querySelector('.fly-film__card');
  const caption = root.querySelector('.fly-film__caption');

  let shots = [];
  let at = -1;
  let t = 0;
  let dark = 0; // seconds of black so far, or -1 while the shot runs
  let tape = null;
  let fov = null;
  const eye = new Cartesian3();
  const target = new Cartesian3();
  const frame = new Matrix4();

  const position = (p, out) => Cartesian3.fromDegrees(p.lon, p.lat, p.alt, undefined, out);

  function record() {
    const type = kinds.find((k) => window.MediaRecorder?.isTypeSupported?.(k));
    const { canvas } = viewer.scene;
    if (!type || !canvas.captureStream) return false;
    const parts = [];
    const recorder = new MediaRecorder(canvas.captureStream(30), { mimeType: type, videoBitsPerSecond: 12e6 });
    recorder.ondataavailable = (event) => { if (event.data.size) parts.push(event.data); };
    recorder.onstop = () => {
      if (!parts.length || tape?.dropped) { tape = null; return; }
      tape = null;
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob(parts, { type }));
      link.download = `flight-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.${type.includes('mp4') ? 'mp4' : 'webm'}`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    };
    recorder.start(1000);
    recorder.pause();
    tape = { recorder, dropped: false };
    return true;
  }

  function cut(to) {
    if (to >= shots.length) { film.stop(); return; }
    at = to;
    const shot = shots[at];
    t = shot.from;
    dark = 0;
    const p = track.pose(t);
    card.querySelector('strong').textContent = shot.title;
    card.querySelector('span').textContent = where(p.lat, p.lon);
    caption.textContent = '';
    root.classList.add('is-dark');
    if (tape?.recorder.state === 'recording') tape.recorder.pause();
  }

  const film = {
    track,
    get playing() { return at >= 0; },
    get shots() { return shots; },
    get at() { return at; },
    get dark() { return dark >= 0; },
    /** The flight is over: is there something to show? */
    ready() {
      const found = highlights(track.rows);
      if (!worthSeeing(found)) return false;
      offer.querySelector('[data-film="save"]').hidden = !window.MediaRecorder || !viewer.scene.canvas.captureStream;
      offer.hidden = false;
      return true;
    },
    dismiss() { offer.hidden = true; },
    play({ save = false } = {}) {
      shots = highlights(track.rows);
      if (!shots.length || film.playing) return false;
      offer.hidden = true;
      root.hidden = false;
      document.body.classList.add('is-film');
      fov = viewer.camera.frustum.fov;
      onStart?.();
      if (save) record();
      cut(0);
      return true;
    },
    stop({ dropped = false } = {}) {
      if (!film.playing) return;
      at = -1;
      if (tape) { tape.dropped = dropped; tape.recorder.stop(); }
      if (fov) viewer.camera.frustum.fov = fov;
      root.hidden = true;
      document.body.classList.remove('is-film');
      onEnd?.();
      offer.hidden = false;
    },
    /** The clock. Returns where the aeroplane is now, or null at the end. */
    step(dt, wall = dt) {
      if (dark >= 0) {
        // By the clock on the wall: a slow machine draws few frames while it
        // loads, and each of them counts for no more than a tenth.
        dark += wall;
        if (dark > DARK_S && (viewer.scene.globe.tilesLoaded || dark > PATIENCE_S)) {
          dark = -1;
          root.classList.remove('is-dark');
          caption.textContent = shots[at].title;
          if (tape?.recorder.state === 'paused') tape.recorder.resume();
        }
      } else {
        t += dt * shots[at].rate;
        if (t >= shots[at].to) cut(at + 1);
      }
      return film.playing ? track.pose(t) : null;
    },
    /** The camera, once the aeroplane stands where it is. */
    look(pose) {
      const shot = shots[at];
      const { camera } = shot;
      const done = Math.min(1, Math.max(0, (t - shot.from) / (shot.to - shot.from)));
      position(pose, target);
      if (camera.how === 'side') {
        const p = track.pose(Math.min(shot.to, camera.at));
        Transforms.eastNorthUpToFixedFrame(position(p, new Cartesian3()), undefined, frame);
        const right = p.heading + Math.PI / 2;
        const side = Math.max(camera.side, span * 2.6);
        Matrix4.multiplyByPoint(frame, new Cartesian3(Math.sin(right) * side, Math.cos(right) * side, camera.up), eye);
      } else {
        Transforms.eastNorthUpToFixedFrame(target, undefined, frame);
        const ease = done * done * (3 - 2 * done);
        const angle = pose.heading + CesiumMath.toRadians(camera.from + (camera.to - camera.from) * ease);
        const far = Math.max(14, span) * camera.away;
        Matrix4.multiplyByPoint(frame, new Cartesian3(Math.sin(angle) * far, Math.cos(angle) * far, span * camera.up), eye);
      }
      // Never in the ground, which beside a runway can be higher than it.
      const place = Cartographic.fromCartesian(eye);
      const floor = viewer.scene.globe.getHeight(place);
      if (Number.isFinite(floor) && place.height < floor + 1.8) {
        Cartesian3.fromRadians(place.longitude, place.latitude, floor + 1.8, undefined, eye);
      }
      const direction = Cartesian3.subtract(target, eye, new Cartesian3());
      const distance = Cartesian3.magnitude(direction);
      Cartesian3.normalize(direction, direction);
      const up = Cartesian3.normalize(eye, new Cartesian3());
      // Somebody standing there zooms: the aeroplane a third of the picture
      // when it is far, and all the room there is when it goes past.
      const wide = camera.how === 'side' ? 2 * Math.atan((span * 1.9) / distance) : 0.9;
      viewer.camera.frustum.fov = Math.min(1.05, Math.max(0.12, wide));
      viewer.camera.setView({ destination: eye, orientation: { direction, up } });
    },
    destroy() { root.remove(); offer.remove(); },
  };

  const press = (event) => {
    const button = event.target.closest('[data-film]');
    if (!button) return;
    button.blur();
    const what = button.dataset.film;
    if (what === 'play') film.play();
    if (what === 'save') film.play({ save: true });
    if (what === 'dismiss') film.dismiss();
    if (what === 'next') cut(at + 1);
    if (what === 'close') film.stop({ dropped: true });
  };
  root.addEventListener('click', press);
  offer.addEventListener('click', press);
  // The keys belong to the film while it runs, and not to the aeroplane.
  window.addEventListener('keydown', (event) => {
    if (!film.playing) return;
    event.stopImmediatePropagation();
    if (event.key === 'Escape') film.stop({ dropped: true });
    if (event.key === 'ArrowRight' || event.key === ' ') { event.preventDefault(); cut(at + 1); }
  }, true);
  return film;
}
