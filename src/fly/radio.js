// What is said on the frequency.
//
// Two halves. `phrase` turns something that happened into the words ICAO has
// for it — a clearance and its readback, digits said one at a time, niner and
// all — and is plain text in, plain text out, so it can be read in a test.
// `createRadio` is the set in the cockpit: one transmission at a time,
// because it is one frequency, a line on the screen, and the browser's own
// voices behind it. Every speaker keeps the voice they started with.
import { voicesOf } from './accents.js';

const DIGITS = { 0: 'zero', 1: 'one', 2: 'two', 3: 'tree', 4: 'four', 5: 'fife', 6: 'six', 7: 'seven', 8: 'eight', 9: 'niner' };
const LETTERS = { L: 'left', R: 'right', C: 'centre' };
const ALPHA = { A: 'alfa', B: 'bravo', C: 'charlie', D: 'delta', E: 'echo', F: 'foxtrot', G: 'golf', H: 'hotel', I: 'india', J: 'juliett', K: 'kilo', L: 'lima', M: 'mike', N: 'november', O: 'oscar', P: 'papa', Q: 'quebec', R: 'romeo', S: 'sierra', T: 'tango', U: 'uniform', V: 'victor', W: 'whiskey', X: 'x-ray', Y: 'yankee', Z: 'zulu' };

export const digits = (value) => String(value).split('').map((c) => DIGITS[c] ?? c).join(' ');

/** The written line as it is spoken. */
export function spoken(text) {
  return text
    .replace(/\b(1[1-3]\d)\.(\d{1,3})\b/g, (_, a, b) => `${digits(a)} decimal ${digits(b)}`)
    .replace(/\brunway (\d{1,2})([LRC]?)\b/gi, (_, n, side) => `runway ${digits(n)}${side ? ` ${LETTERS[side.toUpperCase()]}` : ''}`)
    .replace(/\bstand ([A-Z]{0,2})(\d+)([A-Z]?)\b/g, (_, a, n, b) => `stand ${[...a].map((c) => ALPHA[c]).join(' ')} ${digits(n)} ${[...b].map((c) => ALPHA[c]).join(' ')}`.replace(/\s+/g, ' ').trim())
    .replace(/\bQNH (\d+)/g, (_, n) => `Q N H ${digits(n)}`)
    .replace(/(\d{3})°/g, (_, n) => `${digits(n)} degrees`)
    .replace(/\b([1-9])00 feet/g, (_, h) => `${digits(h)} hundred feet`)
    .replace(/\b(\d{1,2})(\d)00 feet/g, (_, t, h) => `${digits(t)} thousand${h === '0' ? '' : ` ${digits(h)} hundred`} feet`)
    .replace(/(\d+) kt/g, (_, n) => `${digits(n)} knots`)
    .replace(/(\d+) mile/g, (_, n) => `${n.length > 1 ? n : digits(n)} mile`)
    // "Twelve o'clock" is a place to look, not a number read out.
    .replace(/\b\d{2,}\b(?! o'clock)/g, (n) => digits(n));
}

export const windWords = (report) => {
  if (!report || !Number.isFinite(report.windKt) || report.windKt < 3) return 'wind calm';
  const from = report.windDeg === null || report.windDeg === undefined
    ? 'variable' : `${String(Math.round(report.windDeg / 10) * 10 || 360).padStart(3, '0')}°`;
  return `wind ${from} ${Math.round(report.windKt)} kt`;
};

/**
 * One exchange: who says what, controller first or pilot first as it goes.
 *
 * @param {string} kind
 * @param {object} o  { sign, runway, wind, qnh, stand, ahead, miles }
 * @returns {{from: 'atc'|'pilot', text: string}[]}
 */
export function phrase(kind, o) {
  const { sign, runway, wind = 'wind calm', qnh, stand } = o;
  const rwy = `runway ${runway}`;
  const atc = (text) => ({ from: 'atc', text: `${sign}, ${text}` });
  const pilot = (text) => ({ from: 'pilot', text: `${text}, ${sign}` });
  switch (kind) {
    case 'inbound': return [pilot(`${o.tower ?? 'Tower'}, ${o.miles ?? 9} mile final ${rwy}`), atc(`continue approach ${rwy}, ${wind}`)];
    case 'clearedLand': return [atc(`${rwy}, cleared to land, ${wind}`), pilot(`Cleared to land ${rwy}`)];
    case 'clearedTouchAndGo': return [atc(`${rwy}, cleared touch-and-go, ${wind}`), pilot(`Cleared touch-and-go ${rwy}`)];
    case 'vacated': return [atc(`${stand ? `taxi to stand ${stand}` : 'taxi to the apron'}`), pilot(stand ? `Stand ${stand}` : 'Taxi to the apron')];
    case 'push': return [pilot(`${stand ? `Stand ${stand}, ` : ''}request pushback`), atc(`pushback approved, ${rwy} in use`)];
    case 'taxi': return [atc(`taxi to holding point ${rwy}${qnh ? `, QNH ${qnh}` : ''}`), pilot(`Holding point ${rwy}`)];
    // Where the way on is far down the runway, back along it to the threshold first.
    case 'lineUp': return o.backtrack ? [atc(`backtrack and line up ${rwy}`), pilot(`Backtrack and line up ${rwy}`)]
      : [atc(`${rwy}, line up and wait`), pilot(`Line up and wait ${rwy}`)];
    case 'clearedTakeoff': return [atc(`${wind}, ${rwy}, cleared for take-off`), pilot(`Cleared for take-off ${rwy}`)];
    case 'goAround': return [atc('go around, I say again, go around, runway occupied'), pilot('Going around')];
    case 'breakOff': return [atc(`break off approach, turn ${o.side} and climb, traffic on final`), pilot(`Turning ${o.side}`)];
    // Who next, and on what. The readback is yours, when you press the button.
    case 'contact': return [atc(`contact ${o.to.name}${o.to.mhz ? ` on ${o.to.mhz}` : ''}${o.bye ? ', good day' : ''}`)];
    case 'readback': return [pilot(o.to.mhz ? `${o.to.mhz}` : o.to.name)];
    case 'leaving': return [atc('leaving my area, frequency change approved, good day'), pilot('Frequency change approved, good day')];
    case 'freeToGo': return [atc('frequency change approved, good day'), pilot('Good day')];
    case 'checkIn': return [{ from: 'pilot', text: `${o.to.name}, ${sign}, ${o.text}` }];
    case 'identified': return [atc(`identified, ${o.text}`), pilot(o.back ?? 'Wilco')];
    case 'instruct': return [atc(o.text), pilot(o.back)];
    // Nobody pushes a light aeroplane back.
    case 'taxiOut': return [pilot(`${stand ? `Stand ${stand}, ` : ''}request taxi`)];
    case 'welcome': return [atc('taxi to the apron, follow the line'), pilot('To the apron')];
    case 'holdShort': return [atc(`hold short of ${rwy}, ${o.why ?? 'traffic on final'}`), pilot(`Holding short ${rwy}`)];
    case 'joinFinal': return [atc(`${o.down ? `descend ${o.down}, ` : ''}${rwy} in use, ${wind}${qnh ? `, QNH ${qnh}` : ''}, join final${o.ahead ? `, number ${o.ahead + 1}` : ''}, report established`), pilot(`Join final ${rwy}, wilco`)];
    case 'continue': return [atc(`continue approach, ${o.why ?? 'traffic on the runway'}`), pilot('Continue approach')];
    case 'noClearance': return [atc(`be advised, you departed ${rwy} without a clearance`)];
    case 'say': return [atc(o.text)];
    default: return [];
  }
}

// macOS hands the browser its joke voices and its forty-year-old ones with
// the rest, all of them "English": Zarvox, Bells and Fred among them, and the
// Eloquence set that reads like a pocket translator.
const JOKES = /^(albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox|fred|junior|kathy|ralph|deranged|hysterical|pipe organ|princess|agnes|bruce|vicki|victoria|eddy|flo|grandma|grandpa|reed|rocko|sandy|shelley|espeak)\b/i;
const GOOD = /natural|neural|premium|enhanced|siri|^google/i;
const FAIR = /^(samantha|daniel|karen|moira|tessa|rishi|alex|ava|allison|susan|tom|evan|nathan|zoe|joelle|noelle|serena|kate|oliver|jamie|stephanie|matilda|lee|fiona|isha|sangeeta|microsoft)\b/i;

/**
 * The voices worth listening to: the recorded-sounding ones when there are
 * enough of them to tell a controller from a pilot, then the decent ones,
 * and whatever is not a joke when that is all there is.
 */
export function pickVoices(all) {
  const english = all.filter((v) => /^en/i.test(v.lang) && !JOKES.test(v.name));
  const good = english.filter((v) => GOOD.test(v.name));
  if (good.length >= 3) return good;
  const decent = english.filter((v) => GOOD.test(v.name) || FAIR.test(v.name));
  return decent.length ? decent : english;
}

/**
 * The voices one speaker is chosen from: their country's, or the English ones.
 * `foreign` when they are reading a language that is not their own.
 */
export function voicesFor(all, land) {
  const local = voicesOf(all.filter((v) => !JOKES.test(v.name)), land, GOOD);
  return local.length
    ? { list: local, foreign: !/^en/i.test(local[0].lang) }
    : { list: pickVoices(all), foreign: false };
}

export function createRadio(root, { accents = true, audible = () => true, volume = () => 1, onCall, onTune, onTalk } = {}) {
  const box = document.createElement('div');
  box.className = 'fly-radio';
  box.innerHTML = '<ol class="fly-radio__log" aria-live="polite"></ol>'
    + '<button type="button" class="fly-radio__call" title="Call the controller (Y)"></button>'
    + '<div class="fly-radio__status" hidden></div>'
    + '<button type="button" class="fly-radio__tune" title="Talk to another tower (Shift+Y)" hidden></button>';
  root.append(box);
  const log = box.querySelector('ol');
  const button = box.querySelector('button');
  const standing = box.querySelector('.fly-radio__status');
  button.addEventListener('click', () => { button.blur(); onCall?.(); });
  const tune = box.querySelector('.fly-radio__tune');
  tune.addEventListener('click', () => { tune.blur(); onTune?.(); });
  const queue = [];
  let offered = '';
  let busyUntil = 0;
  let speaking = false;
  let on = true;
  let sound = null;
  const synth = window.speechSynthesis ?? null;
  const voices = (land) => voicesFor(synth?.getVoices() ?? [], accents ? land : null);

  const hash = (text) => [...text].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);

  /** The click and the breath of static either side of a transmission. */
  function squelch(level = 0.035) {
    try {
      sound ??= new AudioContext();
      if (sound.state !== 'running') return;
      const length = Math.round(sound.sampleRate * 0.09);
      const buffer = sound.createBuffer(1, length, sound.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / length);
      const source = sound.createBufferSource(); source.buffer = buffer;
      const band = sound.createBiquadFilter(); band.type = 'bandpass'; band.frequency.value = 1900; band.Q.value = 0.8;
      const gain = sound.createGain(); gain.gain.value = level * volume();
      source.connect(band).connect(gain).connect(sound.destination);
      source.start();
    } catch { /* No sound is a quiet radio, not a broken one. */ }
  }

  function show({ who, text, mine, urgent }) {
    const li = document.createElement('li');
    if (mine) li.classList.add('is-mine');
    if (urgent) li.classList.add('is-urgent');
    const name = document.createElement('b'); name.textContent = who;
    li.append(name, document.createTextNode(` ${text}`));
    log.append(li);
    while (log.children.length > 4) log.firstChild.remove();
    setTimeout(() => li.classList.add('is-old'), 16000);
    setTimeout(() => li.remove(), 26000);
  }

  function next() {
    if (speaking || !queue.length) return;
    const item = queue.shift();
    // Chatter that has waited too long describes a field that has moved on.
    if (!item.mine && !item.urgent && performance.now() - item.at > 25000) { next(); return; }
    speaking = true;
    show(item);
    squelch();
    const words = spoken(item.text);
    const seconds = 0.8 + words.length / 17;
    let over = false;
    const done = () => {
      if (over) return;
      over = true;
      squelch(0.022);
      speaking = false;
      if (!queue.length) onTalk?.(false);
      setTimeout(next, 350);
    };
    const { list, foreign } = voices(item.land);
    if (synth && list.length && audible()) {
      onTalk?.(true);
      const u = new SpeechSynthesisUtterance(words);
      const h = hash(item.voice);
      u.voice = list[h % list.length];
      u.lang = u.voice.lang;
      // A little either way: bending the pitch further is what makes a good
      // voice sound like a machine.
      // And a foreign one a little slower, or the words run together.
      u.rate = (foreign ? 0.95 : 1.05) + ((h >>> 8) % 11) / 100;
      u.pitch = 0.94 + ((h >>> 16) % 13) / 100;
      u.volume = volume();
      u.onend = done; u.onerror = done;
      synth.speak(u);
    }
    // Some browsers never say that they have finished.
    setTimeout(done, (seconds + (list.length && audible() ? 5 : 0)) * 1000);
    busyUntil = performance.now() + seconds * 1000;
  }

  return {
    get enabled() { return on; },
    get busy() { return speaking || performance.now() < busyUntil; },
    get waiting() { return queue.length; },
    toggle(yes) {
      on = yes ?? !on;
      box.hidden = !on;
      if (!on) { queue.length = 0; synth?.cancel(); onTalk?.(false); }
      return on;
    },
    /** What the call button offers, or nothing. */
    offer(text) {
      if (offered !== (text ?? '')) {
        offered = text ?? '';
        button.textContent = offered;
        if (offered) button.append(Object.assign(document.createElement('kbd'), { textContent: 'Y' }));
      }
      button.hidden = !text;
    },
    /** What you have been told, for as long as it holds. */
    status(text) {
      if (standing.textContent !== (text ?? '')) standing.textContent = text ?? '';
      standing.hidden = !text;
    },
    /** Who is on the other end, on the button that changes it. */
    station(text, changes = true) {
      const words = text ? `${text}${changes ? ' · change' : ''}` : '';
      if (tune.textContent !== words) tune.textContent = words;
      tune.disabled = !changes;
      tune.hidden = !text;
    },
    /** An exchange. Yours jumps the queue; other people's wait or are lost. */
    transmit(lines, { station, sign, land = null, craftLand = null, mine = false, urgent = false }) {
      if (!on) return;
      const items = lines.map((line) => ({
        who: line.from === 'atc' ? station : sign, voice: line.from === 'atc' ? station : sign,
        land: line.from === 'atc' ? land : craftLand, text: line.text, mine, urgent, at: performance.now(),
      }));
      if (mine || urgent) {
        const first = queue.findIndex((item) => !item.mine && !item.urgent);
        queue.splice(first < 0 ? queue.length : first, 0, ...items);
      } else if (queue.length < 4) queue.push(...items);
      next();
    },
    destroy() { queue.length = 0; synth?.cancel(); box.remove(); },
  };
}
