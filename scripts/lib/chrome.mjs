import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export function startChrome(args, options) {
  const profile = mkdtempSync(join(tmpdir(), 'opengeo-chrome-'));
  const sleep = new Int32Array(new SharedArrayBuffer(4));
  function remove() {
    // Network and cache workers can still be closing files after the
    // browser exits. A concurrent unlink can end a recursive removal early.
    // Chrome's helper processes can outlive the browser by a moment and
    // still be writing the cache, so rmSync can fail with ENOTEMPTY. That is
    // retried, never thrown: a test that passed must not fail on its cleanup
    // (it did, in CI on PR #48), and a leftover is only a warning.
    for (let attempt = 0; attempt < 8; attempt++) {
      if (attempt) Atomics.wait(sleep, 0, 0, 100 * attempt);
      try {
        rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
      } catch {}
      if (!existsSync(profile)) return;
    }
    console.warn('Chrome-profiel bleef achter: ' + profile);
  }
  let chrome;
  try {
    chrome = spawn(process.env.CHROME ?? 'google-chrome',
      ['--user-data-dir=' + profile, '--disable-background-networking', ...args], options);
  } catch (error) {
    remove();
    throw error;
  }
  chrome.profile = profile;
  // Several callers use process.exit(). At that point neither promises nor
  // child exit callbacks run. Give Chrome time to finish writing its cache.
  function cleanup() {
    if (chrome.pid && chrome.exitCode === null && !chrome.signalCode) {
      chrome.kill();

      for (let i = 0; i < 200; i++) {
        try {
          if (readFileSync('/proc/' + chrome.pid + '/stat', 'utf8').includes(') Z ')) break;
        } catch { break; }
        Atomics.wait(sleep, 0, 0, 25);
      }
    }
    remove();
  }
  chrome.once('close', remove);
  process.once('exit', cleanup);
  process.once('SIGINT', () => process.exit(130));
  process.once('SIGTERM', () => process.exit(143));
  return chrome;
}
