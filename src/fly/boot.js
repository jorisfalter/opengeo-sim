// The first thing the flight page runs: the start menu, before the 3D engine.
//
// The engine is 6 MB of script (1.8 MB compressed) and the simulator cannot
// be read without it: main.js takes its tools from `Cesium` in its first
// line. The start menu needs none of it. It was part of the same program all
// the same, so the question "where do you want to begin?" waited for an
// engine that has nothing to do with it — three seconds on a tablet's
// connection, and the visitor reads the menu for longer than that.
//
// So this file is the page's program, and it is small: the menu and what the
// menu reads. It is marked `async` in fly.html, which is what lets it run
// before the deferred engine. The simulator is imported once the engine has
// run. The build puts a `modulepreload` for it in the page
// (scripts/lib/engine-tag.mjs), so it comes down beside the engine and not
// after it.
//
// Nothing of Cesium may be imported here, or by anything this imports:
// scripts/test-firstpaint.mjs holds the engine back and looks for the menu.
import './fly.css';
import { askWhereToStart } from './start.js';

/** Resolves when the engine's script has run; rejects when it will not. */
const engine = new Promise((resolve, reject) => {
  if (window.Cesium) {
    resolve();
    return;
  }
  const tag = document.querySelector('script[src$="/Cesium.js"]');
  if (!tag) {
    reject(new Error('the 3D engine is not on this page'));
    return;
  }
  tag.addEventListener('load', resolve, { once: true });
  const failed = () => reject(new Error('the 3D engine did not arrive, reload the page'));
  tag.addEventListener('error', failed, { once: true });
  // It may have failed before this file was here to hear it. The page is only
  // loaded once every script has run or failed, so that is the last word.
  window.addEventListener('load', () => (window.Cesium ? resolve() : failed()), { once: true });
});

function begin() {
  // The menu now, its megabyte of airfields after the engine: see start.js.
  const menu = askWhereToStart(new URLSearchParams(window.location.search), { after: engine });
  engine
    .then(() => import('./main.js'))
    .catch((error) => {
      // main.js reports its own failures; this is the engine or the program
      // itself not arriving. Said where it can be seen: not under the menu.
      console.error(error);
      menu.dismiss();
      const loading = document.querySelector('#loading');
      if (!loading) return;
      loading.textContent = `Could not load the flight: ${error.message}`;
      loading.classList.add('is-error');
    });
}

// An `async` script may run before the parser has reached the end of <body>,
// and the menu is appended to it; the script's own tag is the last thing in
// it, so once that is there the page is. Not DOMContentLoaded: that waits
// for the engine.
const here = () => Boolean(document.querySelector('#loading'));
if (here()) begin();
else {
  const watch = new MutationObserver(() => {
    if (!here()) return;
    watch.disconnect();
    begin();
  });
  watch.observe(document.documentElement, { childList: true, subtree: true });
}
