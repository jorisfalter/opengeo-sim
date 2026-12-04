// Patches to Cesium itself, applied once at start.
//
// There is one, and it is the difference between this simulator running on a
// phone and not running on a phone at all.
//
// Cesium's `CloudCollection` builds its draw commands without a bounding
// volume. On a desktop browser that is invisible, because order-independent
// translucency is available and nothing has to be sorted: every translucent
// fragment is resolved by weight and the commands are never compared with
// one another. Where OIT is not available — iOS Safari, which is every
// iPhone regardless of which browser is installed on it — Cesium falls back
// to sorting the translucent commands back to front, by
// `boundingVolume.distanceSquaredTo(camera)`. With a single translucent
// primitive in the scene the sort never runs. With a second one it does, and
// rendering stops on:
//
//   undefined is not an object (evaluating 't.boundingVolume.distanceSquaredTo')
//
// A second translucent primitive is not an exotic condition here: the
// nightscape's apron pools are one, the ray-marched volume cloud is another.
// So any cloud layer plus a lit aerodrome was a black screen on an iPhone.
//
// Found and diagnosed by randomlander, which hit it on Joris' phone and
// carried its own copy of this patch while it was being worked out. It is
// reproducible on a desktop by switching OIT off:
//
//   viewer.scene.view.oit = undefined;
//
// The fix is to give each command the sphere around the clouds it draws. The
// radius is padded by the largest billboard in the collection, because a
// bounding volume is used for frustum culling as well as for sorting: a
// sphere drawn tightly round the cloud *centres* would cull a cloud whose
// own two kilometres of width still hang in view after its centre has left
// it, and clouds that disappear when you look away from them would be a
// worse bug than the one being fixed. For the same reason the sphere is
// recomputed on every frame rather than written once: see below.
import { BoundingSphere, Cartesian3, CloudCollection } from 'cesium';

let applied = false;

export function applyCesiumFixes() {
  if (applied) return false;
  applied = true;
  const inner = CloudCollection.prototype.update;
  CloudCollection.prototype.update = function patched(frameState) {
    inner.call(this, frameState);
    const commands = this._colorCommands;
    if (!commands?.length) return;
    // Every frame, and not only the first one. Cesium keeps the same
    // DrawCommand objects from frame to frame and never touches their
    // bounding volume, while sky.js throws the whole cloud collection away
    // and lays it again every eight hundred metres the aeroplane travels. So
    // a sphere written once stays pinned where the clouds were when the
    // simulator started — and because giving a command a volume also
    // subjects it to frustum and horizon culling, which it escaped entirely
    // while it had none, that stale sphere would delete the weather from the
    // sky after a few minutes of flying. On every platform, not only the one
    // this file exists for.
    const clouds = this._clouds ?? [];
    const positions = [];
    let widest = 0;
    for (const cloud of clouds) {
      if (!cloud?.position) continue;
      positions.push(cloud.position);
      const size = cloud.maximumSize;
      const scale = cloud.scale;
      widest = Math.max(
        widest,
        size ? Cartesian3.maximumComponent(size) : 0,
        scale ? Math.max(scale.x, scale.y) : 0,
      );
    }
    if (!positions.length) return;
    const sphere = BoundingSphere.fromPoints(positions, this._fixSphere);
    sphere.radius += widest;
    this._fixSphere = sphere;
    for (const command of commands) {
      if (command) command.boundingVolume = sphere;
    }
  };
  return true;
}
