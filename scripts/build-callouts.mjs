#!/usr/bin/env node
// The radio-altimeter voice and the take-off calls: public/sounds/callouts.mp3.
//
//   node scripts/build-callouts.mjs
//
// One file, every word in its own slot of SLOT seconds, in the order of WORDS
// in src/fly/callouts.js — so the player finds a word by its index and there
// is no table of offsets. Seventeen words in one request instead of seventeen.
//
// The voice is CMU Flite's `rms` (a CMU ARCTIC voice, free for any use; see
// ATTRIBUTION.md), synthesised by ffmpeg's own `flite` source, so nothing
// but an ffmpeg built with libflite is needed and no service is called. It
// is then made to sound like what it is standing in for: a little faster,
// through the band of a cockpit speaker, and levelled so that "ten" is as
// loud as "one thousand".
//
// It is a synthetic voice and it sounds like one. So does the real thing.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SLOT, WORDS } from '../src/fly/callouts.js';

const out = fileURLToPath(new URL('../public/sounds/callouts.mp3', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'callouts-'));
const ffmpeg = (...args) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args]);
const RATE = 22050;
// A word starts this far into its slot, so a decoder that does not strip the
// mp3's priming samples (about 25 ms) still plays all of it.
const LEAD = 0.08;
// Where every word's loudest sample is put.
const PEAK_DB = -3;

try {
  const parts = [];
  let longest = 0;
  for (const [key, text] of WORDS) {
    const raw = join(dir, `${key}-raw.wav`);
    ffmpeg(
      '-f', 'lavfi', '-i', `flite=text='${text}':voice=rms`,
      '-af', [
        // Flite leaves a sixth of a second of nothing at each end.
        'silenceremove=start_periods=1:start_threshold=-45dB',
        'areverse', 'silenceremove=start_periods=1:start_threshold=-45dB', 'areverse',
        'atempo=1.12',
        'highpass=f=320', 'lowpass=f=3600',
        'acompressor=threshold=-24dB:ratio=4:attack=4:release=80',
        `aresample=${RATE}`,
      ].join(','),
      '-ac', '1', raw,
    );
    // Every word to the same peak, measured: a normaliser that listens over
    // a window has nothing to work with in a third of a second, and left
    // "ten" eleven decibels under "one thousand".
    const heard = spawnSync('ffmpeg', ['-hide_banner', '-i', raw, '-af', 'volumedetect', '-f', 'null', '-']);
    const peak = Number(/max_volume: (-?[\d.]+) dB/.exec(String(heard.stderr))?.[1]);
    if (!Number.isFinite(peak)) throw new Error(`no level measured for "${text}"`);
    const wav = join(dir, `${key}.wav`);
    ffmpeg('-i', raw, '-af', `volume=${(PEAK_DB - peak).toFixed(1)}dB,afade=t=in:d=0.008,adelay=${Math.round(LEAD * 1000)}`, '-ac', '1', wav);
    const seconds = Number(execFileSync('ffprobe', [
      '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', wav,
    ]).toString());
    if (!(seconds < SLOT - 0.1)) throw new Error(`"${text}" is ${seconds.toFixed(2)} s, too long for a ${SLOT} s slot`);
    longest = Math.max(longest, seconds);
    console.log(`${key.padEnd(12)} ${(seconds - LEAD).toFixed(2)} s`);
    const padded = join(dir, `${key}-slot.wav`);
    ffmpeg('-i', wav, '-af', `apad=whole_dur=${SLOT}`, '-ar', String(RATE), '-ac', '1', padded);
    parts.push(padded);
  }
  const list = join(dir, 'list.txt');
  writeFileSync(list, parts.map((p) => `file '${p}'`).join('\n'));
  ffmpeg('-f', 'concat', '-safe', '0', '-i', list, '-ac', '1', '-ar', String(RATE), '-c:a', 'libmp3lame', '-b:a', '48k', out);
  console.log(`${WORDS.length} words, longest ${longest.toFixed(2)} s in a ${SLOT} s slot → ${out} (${(statSync(out).size / 1024).toFixed(0)} kB)`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
