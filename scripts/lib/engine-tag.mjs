// Where the 3D engine stands in the page.
//
// vite-plugin-cesium writes `<script src="…/Cesium.js">` into the head of
// every page of the build. A plain script in the head stops the browser from
// drawing anything until it has arrived and run, and this one is 6 MB
// (1.8 MB compressed): the flight page was white until then, its "Loading
// flight…" waiting behind the engine — and so was the front page, which is
// two links and has no use for an engine at all.
//
// Two rules, and the build stops if the tag is not there to apply them to:
//   - a page with a program gets the engine deferred. Deferred scripts and
//     modules run in document order once the page is parsed, so the engine
//     still runs before the program that needs it, and the page is drawn
//     while both are on their way.
//   - a page without one does not run the engine. It only fetches it, last
//     and at low priority, so the click that follows finds it in the
//     browser's cache. fetch() and not <link rel="prefetch">, which Safari —
//     every iPad — ignores.
const TAG = /[ \t]*<script src="([^"]*\/Cesium\.js)"><\/script>\n?/;
const STYLE = /[ \t]*<link rel="stylesheet" href="[^"]*\/Widgets\/widgets\.css">\n?/;

export function placeEngine(html) {
  const src = html.match(TAG)?.[1];
  if (!src) throw new Error('engine-tag: the Cesium script tag is not where vite-plugin-cesium puts it');
  if (/<script type="module"/.test(html)) {
    return html.replace(TAG, `    <script defer src="${src}"></script>\n`);
  }
  const warm = `<script>fetch('${src}', { priority: 'low' }).then((r) => r.blob()).catch(() => {});</script>`;
  return html.replace(TAG, '').replace(STYLE, '').replace('</body>', `  ${warm}\n  </body>`);
}

/** After vite-plugin-cesium in the list, or its tags are not in the page yet. */
export const engineLast = () => ({
  name: 'opengeo-engine-last',
  apply: 'build',
  transformIndexHtml: { order: 'post', handler: placeEngine },
});
