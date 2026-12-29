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
//     while both are on their way. The flight page's program is `async` and
//     does not stand in that order: it is the start menu, which needs no
//     engine, and it imports the simulator when the engine has run
//     (src/fly/boot.js). That part is fetched from the start: `later` below.
//   - a page without one does not run the engine. It only fetches it, last
//     and at low priority, so the click that follows finds it in the
//     browser's cache. fetch() and not <link rel="prefetch">, which Safari —
//     every iPad — ignores.
const TAG = /[ \t]*<script src="([^"]*\/Cesium\.js)"><\/script>\n?/;
const STYLE = /[ \t]*<link rel="stylesheet" href="[^"]*\/Widgets\/widgets\.css">\n?/;

// A page's program, as Vite writes it: `async` comes before the type.
const PROGRAM = /<script (?:async )?type="module"/;

/**
 * `later` is the address of a part of the program that needs the engine and
 * is therefore imported only once the engine has run (fly.html: boot.js puts
 * the start menu up first, then imports main.js). Fetched from the start all
 * the same, beside the engine: a `modulepreload` reads and compiles a module
 * and does not run it.
 */
export function placeEngine(html, later) {
  const src = html.match(TAG)?.[1];
  if (!src) throw new Error('engine-tag: the Cesium script tag is not where vite-plugin-cesium puts it');
  if (PROGRAM.test(html)) {
    const ahead = later ? `    <link rel="modulepreload" crossorigin href="${later}">\n` : '';
    return html.replace(TAG, `    <script defer src="${src}"></script>\n${ahead}`);
  }
  const warm = `<script>fetch('${src}', { priority: 'low' }).then((r) => r.blob()).catch(() => {});</script>`;
  return html.replace(TAG, '').replace(STYLE, '').replace('</body>', `  ${warm}\n  </body>`);
}

/** After vite-plugin-cesium in the list, or its tags are not in the page yet. */
export const engineLast = () => {
  let base = '/';
  return {
    name: 'opengeo-engine-last',
    apply: 'build',
    configResolved(config) {
      base = config.base;
    },
    transformIndexHtml: {
      order: 'post',
      handler(html, { bundle, chunk }) {
        // What this page's program imports when the engine is in: only its
        // own, so the cab ride is not sent the flight.
        const later = Object.values(bundle ?? {}).find((part) => (
          part.type === 'chunk' && part.isDynamicEntry && chunk?.dynamicImports?.includes(part.fileName)
        ));
        return placeEngine(html, later ? `${base}${later.fileName}` : undefined);
      },
    },
  };
};
