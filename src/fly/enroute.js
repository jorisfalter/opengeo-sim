// The radio between the field you left and the one you are going to.
//
// Until 2026-12-29 nobody was there. Joris flew a PC-24 from Zwartberg, which
// has no tower, to Melun: not a word on the way, and at Melun a button that
// nobody pointed at. In controlled airspace somebody always has you. So: an
// area controller soon after take-off, the next one over the border, the word
// to go down, and then the approach of the field you are going to.
//
// Decides who and when; tower.js says it. No Cesium: scripts/test-enroute.mjs.
import { metres } from './ground.js';

export const CHECK_IN_S = 35; // after take-off from a field without a tower
const CHECK_IN_M = 400; // and this high
const LEAVE_M = 35000; // from the field you left
const LEAVE_FT = 9000;
export const APPROACH_M = 65000; // to go, and you are the approach's
const SOON_M = 15000;
const STRIP_M = 25000; // to a field without a tower: let go here
const DESCEND_M = 12000; // said this long before it is time
const BORDER_S = 15; // over the border this long, or a crooked one calls three times
const LOOK_S = 3;

/** 27,000 ft as a controller says it: a flight level high up, feet low down. */
export const heightWords = (ft) => (ft > 9500 ? `flight level ${Math.round(ft / 1000) * 10}` : `${Math.max(1, Math.round(ft / 100)) * 100} feet`);

export function createEnroute({ desks, area, say }) {
  let up = 0;
  let looked = 0;
  let over = 0;
  let down = false;

  return {
    /** Whether you have been told to go down. */
    get down() { return down; },
    set down(yes) { down = yes; },
    /**
     * @param {object} me      { lat, lon, aglM, altFt, onGround }
     * @param {object|null} o.going    the field the plan ends at
     * @param {boolean} o.towered      whether anybody is there to talk to
     * @param {object|null} o.way      { toGo, todIn, joinFt }: metres to fly, metres to
     *   the top of descent (negative: behind you), and the height at the bottom
     * @param {boolean} o.landing      on final somewhere else after all
     */
    update(dt, me, { going = null, towered = true, way = null, landing = false } = {}) {
      if (me.onGround) { up = 0; over = 0; down = false; return; }
      up += dt;
      looked += dt;
      if (!going || landing || looked < LOOK_S) return;
      const since = looked;
      looked = 0;
      const { desk, due } = desks;
      const left = metres(me, going);
      const near = left < (towered ? APPROACH_M : STRIP_M);
      const control = desk?.unit === 'control';

      if (control && !due && !down && !near && way && way.todIn < DESCEND_M && me.altFt > way.joinFt + 1500) {
        down = true;
        const to = heightWords(me.altFt > 13000 ? 10000 : Math.max(way.joinFt, 2000));
        say('instruct', desk, { text: `when ready descend ${to}`, back: `Descend ${to} when ready` });
        return;
      }
      if (near) {
        if (!towered) {
          if (control) { say('freeToGo', desk, {}); desks.drop(); } else if (due?.unit === 'control') desks.drop();
          return;
        }
        if (desk?.field.ident !== going.ident && due?.field.ident !== going.ident) desks.send(going, 'approach');
        return;
      }
      // Still with the field you are going to, turned away from it: leave it.
      if (desk?.field.ident === going.ident || due?.field.ident === going.ident) return;
      // So near that the approach has you in a minute: no area controller first.
      if (!control && due?.unit !== 'control' && towered && left < APPROACH_M + SOON_M) return;
      if (!desk && !due) {
        if (up > CHECK_IN_S && me.aglM > CHECK_IN_M) desks.hand(area(me));
      } else if (desk && !control && !due) {
        if (me.altFt > LEAVE_FT || metres(me, desk.field) > LEAVE_M) desks.hand(area(me));
      } else if (control || due?.unit === 'control') {
        const now = area(me);
        const has = due?.unit === 'control' ? due : desk;
        over = now.name === has.name || now.name === 'Control' ? 0 : over + since;
        if (over > BORDER_S) { over = 0; desks.hand(now); }
      }
    },
  };
}
