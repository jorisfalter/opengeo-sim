// Which tower you are talking to. No Cesium in here, so that
// scripts/test-station.mjs can fly the cases.
//
// On the wheels it is the field you are on. In the air it is the field your
// plan ends at as soon as you have left the one behind you, and without a
// plan it is the nearest. And whichever one you picked yourself comes first.
//
// Reported by Joris on 2026-12-26: off from Brussels with a plan to Charleroi,
// 45 km away, and the button asked Brussels for the landing. The tower held
// on to the field it had until the next one was within twelve kilometres.
import { metres } from './ground.js';

const NEAR_M = 26000; // from here a field without a plan is worth opening
const GOING_M = 45000; // and from here the one you are going to
const LEFT_M = 9000; // this far out you have left a field
export const TUNE_M = 80000; // the reach of the radio

/** The field to talk to now, or null for none. */
export function wantedField(me, { field = null, going = null, tuned = null, nearest = null }) {
  if (me.onGround) return nearest;
  if (tuned && metres(me, tuned) < TUNE_M) return tuned;
  const left = !field || field.ident === going?.ident || metres(me, field) > LEFT_M;
  if (going && left && metres(me, going) < GOING_M) return going;
  return nearest && metres(me, nearest) < NEAR_M ? nearest : null;
}

/** Whether to let go of the field you have for the one you want. */
export function letsGo(me, { field, want, going = null, tuned = null }) {
  if (!field) return false;
  if (metres(me, field) > (field.ident === tuned?.ident ? TUNE_M : GOING_M)) return true;
  if (!want || want.ident === field.ident) return false;
  if (!me.onGround && (want.ident === tuned?.ident || want.ident === going?.ident)) return true;
  return metres(me, want) < 12000 && metres(me, field) > LEFT_M;
}

/** May the button ask this field for a landing? Not when you are going to another. */
export function landsHere(me, { field, going = null, tuned = null }) {
  if (field.ident === tuned?.ident) return true;
  if (going) return going.ident === field.ident && metres(me, field) < GOING_M;
  return me.aglM < 2500 && metres(me, field) > 7000 && metres(me, field) < 30000;
}

/** The next one round, for the button that changes the station. */
export function nextStation(stations, current) {
  if (!stations.length) return null;
  const at = stations.findIndex((s) => s.ident === current);
  return stations[(at + 1) % stations.length];
}

// "Brussels South Charleroi" and "Brussels" would both be Brussels Tower.
const SAID = { EBCI: 'Charleroi', LFPG: 'De Gaulle', LFPO: 'Orly', LFPB: 'Le Bourget', EGLL: 'Heathrow', EGKK: 'Gatwick',
  EGSS: 'Stansted', EGGW: 'Luton', EGLC: 'City', KJFK: 'Kennedy', KLGA: 'La Guardia', KEWR: 'Newark', RJTT: 'Haneda',
  RJAA: 'Narita', LIML: 'Linate', LIMC: 'Malpensa', EDFH: 'Hahn' };
export const saidName = (field) => SAID[field?.ident] ?? ((field?.name ?? '').split(/[\s/–-]/)[0] || field?.ident || '');
