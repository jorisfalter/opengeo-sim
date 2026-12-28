// The card that says where you have been put down.
//
// A field drawn from a hat is a runway in a landscape you have never seen. So
// after every start and every jump the name, the nearest town and the country
// stand at the top of the screen for a few seconds, and then go away.
//
// On a first start it comes up at the same moment as the take-off steps
// (coach.js), and it used to come up on top of them: measured at LFLB, on a
// 1280 × 800 laptop the card covered the coach's × and the end of its line,
// and on a phone the line itself, for the ten to twenty seconds the card
// stands — which are exactly the seconds a new visitor reads the first step.
// So the card keeps clear of the line and drops below it when they would
// meet. It is not the other way round, because the line is the one that says
// what to do.

const SHOWN_MS = 10000;
// What the card keeps clear of. The strip is listed for the screens where the
// card's own place in fly.css is not under it.
const CLEAR_OF = '.fly-coach, .fly-hud__strip';
const GAP_PX = 8;

/**
 * Where the card's top edge goes so it does not lie over any of `obstacles`.
 *
 * `card` is { top, height, left, right } at its own place, `obstacles` the
 * boxes ({ top, bottom, left, right }) to keep clear of, in screen pixels.
 * Walked from the top down, so a card pushed below one box is then checked
 * against the next. Never lower than `lowest`: a card at the bottom of the
 * screen says nothing useful about where you are, and covers the controls.
 */
export function topClearOf(card, obstacles, { gap = GAP_PX, lowest = Infinity } = {}) {
  let top = card.top;
  for (const box of [...obstacles].sort((a, b) => a.top - b.top)) {
    const across = card.left < box.right && box.left < card.right;
    const meets = top < box.bottom + gap && box.top < top + card.height;
    if (across && meets) top = box.bottom + gap;
  }
  return Math.min(top, Math.max(card.top, lowest));
}

export function createWhereCard(root, { gazetteer }) {
  root.className = 'fly-where';
  root.setAttribute('role', 'status');
  const line = (name) => {
    const node = document.createElement('span');
    node.className = `fly-where__${name}`;
    root.append(node);
    return node;
  };
  const title = line('title');
  const near = line('near');
  const land = line('land');
  let timer = null;
  let turn = 0;

  // Put the card at its place in fly.css, then below whatever it would cover.
  const place = () => {
    root.style.top = '';
    const top = parseFloat(getComputedStyle(root).top);
    if (!Number.isFinite(top)) return;
    const width = root.offsetWidth;
    const left = (innerWidth - width) / 2; // left: 50%, translated back by half
    const boxes = [...document.querySelectorAll(CLEAR_OF)]
      .filter((node) => node.getClientRects().length)
      .map((node) => node.getBoundingClientRect());
    const clear = topClearOf({ top, height: root.offsetHeight, left, right: left + width }, boxes, {
      lowest: innerHeight / 2 - root.offsetHeight / 2,
    });
    if (clear !== top) root.style.top = `${Math.round(clear)}px`;
  };
  // While it is up the coach can grow a line, and the card itself grows when
  // the town and the country arrive: it is placed again. A coach that is
  // closed may leave the card where it is; it is gone a few seconds later.
  const on = () => root.classList.contains('is-on');
  const watch = typeof ResizeObserver === 'function' ? new ResizeObserver(() => on() && place()) : null;
  const put = () => {
    place();
    root.classList.add('is-on');
    if (!watch) return;
    watch.disconnect();
    watch.observe(root);
    for (const node of document.querySelectorAll(CLEAR_OF)) watch.observe(node);
  };
  const hide = () => {
    root.classList.remove('is-on');
    watch?.disconnect();
  };
  root.addEventListener('click', hide);
  addEventListener('resize', () => on() && place());

  return {
    /** `name` is the field or the start; the rest is looked up. */
    async show({ lat, lon, name }) {
      turn += 1;
      const mine = turn;
      clearTimeout(timer);
      // A slow connection gets the name now and the rest when it comes.
      title.textContent = name ?? '';
      near.textContent = '';
      land.textContent = '';
      if (name) put();
      timer = setTimeout(hide, SHOWN_MS);
      const since = Date.now();
      await gazetteer.around(lat, lon);
      // Half a minute later you have found out for yourself.
      if (mine !== turn || Date.now() - since > 30000) return;
      clearTimeout(timer);
      const where = gazetteer.describe(lat, lon);
      if (where) {
        near.textContent = where.near;
        land.textContent = [where.region, where.country].filter(Boolean).join(', ');
        put();
      }
      timer = setTimeout(hide, SHOWN_MS);
    },
    hide,
  };
}
