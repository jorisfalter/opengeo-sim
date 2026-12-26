// The card that says where you have been put down.
//
// A field drawn from a hat is a runway in a landscape you have never seen. So
// after every start and every jump the name, the nearest town and the country
// stand at the top of the screen for a few seconds, and then go away.

const SHOWN_MS = 10000;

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
  const hide = () => root.classList.remove('is-on');
  root.addEventListener('click', hide);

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
      if (name) root.classList.add('is-on');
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
        root.classList.add('is-on');
      }
      timer = setTimeout(hide, SHOWN_MS);
    },
    hide,
  };
}
