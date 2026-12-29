// Whose frequency you are on, and who you are being sent to.
//
// Ground, Tower, Departure, the Approach of the field you are going to, its
// Tower, its Ground: each hands you to the next with "contact ... on ...",
// and you go when you press the button. Asked for by Joris on 2026-12-26,
// who had been talking to one tower from stand to stand. No Cesium in here;
// scripts/test-desks.mjs flies it.
//
// Nobody is held hostage by it: a hand-off you leave is said once more and
// then left on the button.
import { TUNE_M, saidName } from './station.js';
import { metres } from './ground.js';

const NAMES = { tower: 'Tower', ground: 'Ground', approach: 'Approach', departure: 'Departure' };
const SLOT = { tower: 0, ground: 1, approach: 2, departure: 3 };
const TOWER_FROM_M = 15000; // on final, from here you are the tower's
const AGAIN_S = 40;

/** The desk that does this work at a field: `unit` is who really answers. */
export function deskAt(table, field, unit) {
  const row = table?.[field.ident];
  const of = (u) => ({ unit: u, field, name: `${saidName(field)} ${NAMES[u]}`.trim(), mhz: row?.[SLOT[u]] || null });
  if (unit === 'tower') return of('tower');
  // A field without a ground frequency taxies you on the tower's.
  if (unit === 'ground') return row && !row[1] ? of('tower') : of('ground');
  // One radar room for both ways at most fields.
  if (unit === 'departure') return row?.[3] ? of('departure') : row?.[2] ? of('approach') : null;
  return row?.[2] ? of('approach') : of('tower');
}
export const sameDesk = (a, b) => Boolean(a && b && a.unit === b.unit && a.field.ident === b.field.ident);

export function createDesks({ table = () => null, say }) {
  let desk = null; // who you are talking to
  let due = null; // who you were told to call
  let since = 0;
  let again = false;
  let landed = false;
  let left = null; // the field you took off from

  const send = (to) => {
    if (sameDesk(to, desk)) { due = null; return; }
    if (sameDesk(to, due)) return;
    due = to; since = 0; again = false;
    if (desk) say('contact', desk, { to });
  };

  return {
    get desk() { return desk; },
    get due() { return due; },
    get landed() { return landed; },
    at: (field, unit) => deskAt(table(), field, unit),
    /** You are talking to them now, however that came about. */
    on(field, unit) { desk = deskAt(table(), field, unit); due = null; return desk; },
    is: (field, unit) => Boolean(desk && desk.field.ident === field?.ident && desk.unit === unit),
    /** You pressed the button: on to the next. Returns { from, to } or null. */
    go() {
      if (!due) return null;
      const move = { from: desk, to: due };
      desk = due; due = null;
      if (move.to.unit === 'ground' || (move.to.unit === 'tower' && move.from?.unit === 'tower')) landed = false;
      return move;
    },
    send(field, unit) { send(deskAt(table(), field, unit)); },
    /** To a desk that is not a field's: areas.js. */
    hand(to) { send(to); },
    /** Off the ground: from the tower to departure, if there is one. */
    airborne(field) {
      left = field.ident; landed = false;
      const to = deskAt(table(), field, 'departure');
      if (to) send(to);
    },
    touchdown() { landed = true; due = null; },
    drop() { desk = null; due = null; },

    /**
     * @param {number} dt
     * @param {object} me     { lat, lon, onGround, speed }
     * @param {object} s      { field, going, on, out, atHold }: the field that
     *   is open, where the plan ends, and where on it you are
     */
    update(dt, me, { field = null, going = null, on = null, out = Infinity, atHold = false } = {}) {
      if (due) {
        since += dt;
        if (since > AGAIN_S && !again && desk) { again = true; say('contact', desk, { to: due }); }
      }
      if (me.onGround) {
        if (!field) return;
        // On a field you did not hear from yet, or came to in another way.
        if (desk?.field.ident !== field.ident && due?.field.ident !== field.ident) this.on(field, on === 'runway' ? 'tower' : 'ground');
        if (landed && on !== 'runway' && me.speed < 25) {
          send(deskAt(table(), field, 'ground'));
          if (!due) landed = false;
        } else if (!landed && atHold && desk?.unit === 'ground') send(deskAt(table(), field, 'tower'));
        return;
      }
      if (field && on === 'final' && out < TOWER_FROM_M) {
        // Started on final: you had been handed over before the flight began.
        if (!desk) this.on(field, 'tower');
        else send(deskAt(table(), field, 'tower'));
      } else if (field && desk && desk.field.ident !== field.ident && field.ident === going?.ident) {
        send(deskAt(table(), field, 'approach'));
      } else if (desk && desk.unit !== 'control' && !due && metres(me, desk.field) > (desk.field.ident === left ? TUNE_M * 0.6 : TUNE_M)) {
        say('leaving', desk, {});
        desk = null;
      }
    },
  };
}
