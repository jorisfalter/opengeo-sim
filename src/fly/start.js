// Where the flight begins.
//
// Opening fly.html put you on runway 36 at Chambéry whether that was where you
// wanted to be or not. The picker that could take you somewhere else existed
// only once you were already flying — the wrong way round, because choosing
// where to go is the first thing you want to do and was the last thing the
// simulator offered.
//
// So it asks first, and it asks while the scene, the terrain, the airfield
// surveys and the flight model are all still loading behind it. Choosing
// therefore costs nothing: the loading line keeps moving under the menu, and
// by the time most people have read the regions the aeroplane is ready to be
// placed. A URL that already names a start skips the menu entirely, so every
// link that worked before still works and lands where it says.
import { GROUPS, PLACES, groupsOf } from './places.js';
import { cityOf, loadAirportNames, loadAirports, matchedAlias, nearestAirports, searchAirports } from './airports.js';
import { fieldsNearYou, loadTowns, namesATown, searchRows, townWhere } from './towns.js';
import { DEFAULT_TYPE, FLEET, typeFor } from './fleet.js';
import { createDice, isCensored } from './dice.js';
import { runwayTrouble } from './runwayneed.js';

// No region is open to begin with, and that is deliberate. Opening one puts
// thirteen fields between the regions and everything else, and the dice and
// the search box fall off the bottom of the sheet — so the menu would offer
// three ways to choose and show one. Closed, all three are on the first
// screen, and a region expands under the pill you pressed.

// What each time of day is, said under the menu when it is pressed.
const LIGHT_NOTES = {
  morning: 'Morning: clear light, the sun a quarter of the way up, wherever on earth you start.',
  sunset: 'Sunset: the sun just above the horizon at the field you choose. It stays there for as long as you fly.',
  night: 'Night: after dark, with the runway lights on, the towns lit, and the stars out when the weather lets you see them.',
  now: 'Right now: the hour it really is at the field you choose. It may be dark there.',
};

const escape = (text) =>
  String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/**
 * Shows the menu and resolves with what to start from: a `PLACES` id, or an
 * ICAO code from the world index. Resolves immediately with null when the URL
 * already said where to go.
 */
export function askWhereToStart(params) {
  // The dice are rolled whether or not the menu is shown, because a flight
  // that began from a link still ends at the menu — backToStart reloads the
  // page — and the fields it will offer then are worth getting ready during
  // this flight rather than during that menu. main.js keeps feeding it.
  const dice = createDice();
  if (params.has('start') || (params.has('lat') && params.has('lon')) || params.has('bare')) {
    return { chosen: Promise.resolve(null), status: () => {}, dismiss: () => {}, dice };
  }

  const menu = document.createElement('div');
  menu.className = 'fly-picker fly-start is-open';
  menu.innerHTML = `
    <div class="fly-picker__sheet" role="dialog" aria-modal="true" aria-labelledby="fly-start-title" tabindex="-1">
      <h2 id="fly-start-title">Where do you want to begin?</h2>
      <p class="fly-start__lead">Pick a region for a hand-picked field, roll for one, or start near your own home.</p>
      <div class="fly-start__who">
      <div class="fly-start__fleet" data-el="fleet" role="group" aria-label="Aeroplane">
        ${Object.values(FLEET)
          .map(
            (aircraft) =>
              `<button type="button" data-aircraft="${escape(aircraft.id)}"><strong>${escape(
                aircraft.label,
              )}</strong><span>${escape(aircraft.note)}</span></button>`,
          )
          .join('')}
      </div>
      <div class="fly-start__fleet fly-start__from" data-el="from" role="group" aria-label="Where on the airfield">
        <button type="button" data-from="runway"><strong>On the runway</strong><span>Lined up, ready to go</span></button>
        <button type="button" data-from="stand"><strong>At a stand</strong><span>On a parking position, taxi out yourself</span></button>
      </div>
      <div class="fly-start__light" data-el="light" role="group" aria-label="Time of day">
        <button type="button" data-light="morning">Morning</button>
        <button type="button" data-light="sunset">Sunset</button>
        <button type="button" data-light="night">Night</button>
        <button type="button" data-light="now">Right now</button>
      </div>
      </div>
      <div class="fly-start__where">
      <div class="fly-start__regions" data-el="regions">
        ${GROUPS.map(
          (group) =>
            `<button type="button" data-region="${escape(group)}" aria-expanded="false">${escape(group)}</button>`,
        ).join('')}
      </div>
      <ul data-el="fields"></ul>
      <div class="fly-start__dice">
        <button type="button" data-dice="covered">Surprise me — sharp photography</button>
        <button type="button" data-dice="world">Surprise me — anywhere on earth</button>
      </div>
      <p class="fly-start__ready" data-el="ready"></p>
      <form data-el="find">
        <label>Or any town or airfield:
          <input name="q" placeholder="e.g. Paris or JFK" autocomplete="off" autocapitalize="off" spellcheck="false"
            role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="fly-start-hits" />
        </label>
        <button type="button" class="fly-start__near" data-el="near">Near me</button>
      </form>
      <p class="fly-start__nohit" data-el="nohit" role="status"></p>
      <ul class="fly-picker__hits" data-el="hits" id="fly-start-hits" role="listbox" aria-label="Airfields found"></ul>
      </div>
      <p data-el="note">The terrain and the satellite imagery are worldwide. Aerial photography a few
        centimetres a pixel covers France and its islands overseas, Switzerland, Austria, South Tyrol, the Netherlands,
        Belgium, Germany, Czechia, Slovenia, Poland, Estonia, Spain, Portugal, Japan, southern Quebec and
        Tuscany, and the rest of Italy at 50 cm; only Chambéry and Courchevel have a surveyed runway under the wheels.</p>
      <p class="fly-start__status" data-el="status">Loading…</p>
    </div>`;
  document.body.append(menu);
  const el = (name) => menu.querySelector(`[data-el="${name}"]`);

  // What the index knows of the hand-picked fields, by code, once it is here.
  let surveyed = new Map();
  const codeOf = (place) => (place.airport ?? place.icao)?.toUpperCase();
  const downhill = new Set(PLACES.filter((place) => place.end === 'high').map(codeOf));
  /** The line under a field that the chosen aeroplane cannot leave from. */
  const warn = (field) => {
    const trouble = field && runwayTrouble(aircraft, field, { downhill: downhill.has(field.ident) });
    return trouble ? `<span class="fly-start__short">${escape(trouble)}</span>` : '';
  };
  const warnPlace = (place) => warn(surveyed.get(codeOf(place)));

  let region = null;
  const showRegion = (group) => {
    region = group;
    for (const button of menu.querySelectorAll('[data-region]')) {
      button.classList.toggle('is-on', button.dataset.region === group);
      button.setAttribute('aria-expanded', String(button.dataset.region === group));
    }
    el('fields').innerHTML = PLACES.filter((place) => groupsOf(place).includes(group))
      .map(
        (place) =>
          `<li><button type="button" data-place="${escape(place.id)}"><strong>${escape(
            place.name,
          )}</strong><span>${escape(place.note ?? '')}</span>${warnPlace(place)}</button></li>`,
      )
      .join('');
  };

  // In place, and not by drawing the list again: that would take the focus
  // off the row somebody has walked to with Tab.
  const warnRegion = () => {
    if (!region) return;
    for (const button of el('fields').querySelectorAll('[data-place]')) {
      button.querySelector('.fly-start__short')?.remove();
      button.insertAdjacentHTML('beforeend', warnPlace(PLACES.find((place) => place.id === button.dataset.place)));
    }
  };

  // Which aeroplane, kept here until the start is settled. It goes back into
  // the params object this function was handed, which is the one the simulator
  // reads — the menu is answered long before anything looks at the type.
  let aircraft = typeFor(params.get('aircraft'));
  const showAircraft = () => {
    for (const button of menu.querySelectorAll('[data-aircraft]')) {
      button.classList.toggle('is-on', button.dataset.aircraft === aircraft.id);
      // The colour says which one is chosen; this says it to whoever cannot
      // see the colour.
      button.setAttribute('aria-pressed', String(button.dataset.aircraft === aircraft.id));
    }
  };
  showAircraft();

  // The dice have asked for the index already, so this costs no download. A
  // region opened before it landed gets its warnings when it does.
  const coded = new Set(PLACES.map(codeOf).filter(Boolean));
  loadAirports()
    .then((list) => {
      surveyed = new Map(list.filter((field) => coded.has(field.ident)).map((field) => [field.ident, field]));
      warnRegion();
    })
    .catch(() => {});

  // Roll the dice ahead and say so. Which field is coming is not shown — that
  // would be the one thing a surprise cannot survive — but whether it is
  // ready to be flown to is worth saying, because it is the difference
  // between pressing the button and waiting, and pressing it and going.
  const showReady = () => {
    const node = el('ready');
    if (!node) return;
    const list = dice.queue();
    if (!list.covered.length && !list.world.length) {
      node.textContent = '';
      return;
    }
    node.textContent = dice.ready()
      ? 'The next surprise field is ready — its taxiways and stands are already here.'
      : 'Getting the next surprise field ready…';
    node.classList.toggle('is-ready', dice.ready());
  };
  const plan = () => {
    dice.plan(aircraft).then(showReady);
  };
  plan();
  // The fetch takes tens of seconds and nothing else will tell this line when
  // it has landed, so it asks. Two seconds is cheap: the answer comes out of
  // a list in memory, not out of storage. The same beat gives the queue its
  // second chance if Overpass refused the first one — warm() is a no-op
  // while a fetch is in the air or the head is already in hand.
  const watch = setInterval(() => {
    dice.warm(1);
    showReady();
  }, 2000);

  // On the runway, or at a stand. Same idea as the aeroplane: kept here and
  // written into the URL when the start is settled, so a reload lands the
  // same way round.
  let from = params.get('from') === 'stand' || params.has('gate') ? 'stand' : 'runway';
  const showFrom = () => {
    for (const button of menu.querySelectorAll('[data-from]')) {
      button.classList.toggle('is-on', button.dataset.from === from);
      button.setAttribute('aria-pressed', String(button.dataset.from === from));
    }
  };
  showFrom();

  // Morning, sunset, night, or the hour it really is. The evening and the
  // night were finished long before anybody could ask for them: the only way
  // there was to type ?time= in the address. A link that came with a clock
  // time of its own lights no button, and keeps it unless one is pressed.
  let light = params.get('time') || 'morning';
  if (light === 'default') light = 'morning';
  const showLight = () => {
    for (const button of menu.querySelectorAll('[data-light]')) {
      button.classList.toggle('is-on', button.dataset.light === light);
      button.setAttribute('aria-pressed', String(button.dataset.light === light));
    }
  };
  showLight();

  let settle;
  const chosen = new Promise((resolve) => {
    settle = (value) => {
      // Put the choice in the URL, so a reload and a shared link both land
      // here rather than back at the menu.
      const url = new URL(window.location.href);
      url.searchParams.set('start', value);
      if (aircraft.id === DEFAULT_TYPE) url.searchParams.delete('aircraft');
      else url.searchParams.set('aircraft', aircraft.id);
      params.set('aircraft', aircraft.id);
      if (from === 'stand') url.searchParams.set('from', 'stand');
      else url.searchParams.delete('from');
      params.set('from', from);
      // Morning is what no `time` means, so the plain link stays plain.
      for (const list of [url.searchParams, params]) {
        if (light === 'morning') list.delete('time');
        else list.set('time', light);
      }
      window.history.replaceState({}, '', url);
      clearInterval(watch);
      menu.remove();
      resolve(value);
    };
  });

  const think = (text) => {
    el('note').textContent = text;
  };

  menu.addEventListener('click', async (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.place) {
      settle(button.dataset.place);
      return;
    }
    if (button.dataset.aircraft) {
      aircraft = typeFor(button.dataset.aircraft);
      showAircraft();
      warnRegion();
      if (here) showNear();
      else if (rows().length) showHits();
      // A different aeroplane wants a different runway, so the queue is
      // re-rolled: the fields that are still long enough stay where they are,
      // including one that has already been fetched.
      plan();
      think(
        `${aircraft.label}: ${aircraft.note}. The dice will only offer fields with ` +
          `${((Math.round((aircraft.minRunwayFt * 0.3048) / 50) * 50).toLocaleString('en-US'))} m ` +
          `or more of ${aircraft.unpaved ? 'runway, grass and gravel included' : 'hard runway'}.`,
      );
      return;
    }
    if (button.dataset.from) {
      from = button.dataset.from;
      showFrom();
      think(
        from === 'stand'
          ? 'At a stand: the aeroplane is put on a parking position that fits it, facing out, ' +
              'and the Taxi button then routes you to the runway. The stands come from ' +
              'OpenStreetMap, so a field without them starts on the runway after all.'
          : 'On the runway: lined up on the first runway, ready to open the throttle.',
      );
      return;
    }
    if (button.dataset.light) {
      light = button.dataset.light;
      showLight();
      think(LIGHT_NOTES[light]);
      return;
    }
    if (button.dataset.region) {
      // Pressing the open region again folds it away, so the sheet can be put
      // back the way it was found.
      showRegion(button.classList.contains('is-on') ? null : button.dataset.region);
      return;
    }
    if (button.dataset.ident) {
      settle(button.dataset.ident);
      return;
    }
    if (button.dataset.dice) {
      // The queue was rolled when the menu opened, so this is usually a hand
      // reaching into a hat that was filled minutes ago. It can still be
      // empty — the index may not have loaded yet, or may not have loaded at
      // all — and then it is filled on the spot, the way it used to be.
      button.disabled = true;
      think('Reading the world index — 28,000 airfields…');
      await dice.plan(aircraft);
      button.disabled = false;
      if (!dice.queue().covered.length && !dice.queue().world.length) {
        think('The world index would not load. The regions above work without it.');
        return;
      }
      const field = dice.take(button.dataset.dice);
      showReady();
      if (!field) {
        think(`No field came up. ${aircraft.label} needs a long runway — try the other dice.`);
        return;
      }
      settle(field.ident);
    }
  });

  // Moving onto a die is the earliest honest sign of which one will be
  // pressed, and it comes a second or two before the press — long enough to
  // start the fetch for the other die's field if the sharp one was not the
  // one you wanted. `pointerdown` repeats it for a finger, which never
  // hovers.
  for (const button of menu.querySelectorAll('[data-dice]')) {
    const lean = () => dice.lean(button.dataset.dice);
    button.addEventListener('pointerenter', lean);
    button.addEventListener('pointerdown', lean);
  }

  el('find').addEventListener('submit', (event) => {
    event.preventDefault();
    const row = marked() ?? rows()[0];
    if (row) settle(row.dataset.ident);
  });
  // What the box holds now. Two answers can be on their way for two
  // different spellings — the index for the first letters, the names for the
  // rest — and only the one for what is in the box may be drawn.
  const findInput = el('find').querySelector('input');
  // The test the rest of the simulator uses for "a finger": a coarse pointer.
  const finger = window.matchMedia?.('(pointer: coarse)').matches;
  // A field the chosen aeroplane can take off from. Only the fields offered
  // for a town are sorted by it; a field asked for by name is shown whatever
  // is parked on the menu.
  const fits = (field) =>
    field.runways.some(
      (runway) =>
        (runway.lengthFt ?? 0) >= aircraft.minRunwayFt &&
        (runway.surface === 'hard' || (aircraft.unpaved && runway.surface === 'soft')),
    );
  // The row that Return will take. The box keeps the focus and the letters;
  // the arrows move a mark down the list instead, the way an address bar
  // does it. Before this the first row was what Return took and nothing on
  // the screen said so, and the only way to the second row was the mouse.
  //
  // `wanted` is the field someone has walked the mark to, by its code,
  // because the list is drawn up to three times for one spelling — the
  // index, then the names, then the towns — and that row must not jump back
  // to the top when a file lands. Only a row the arrows chose is remembered:
  // the top row gets the mark by default, and when the names land and put a
  // better field on top, the mark belongs on the new top row (measured:
  // "paris" kept Orly lit under Charles de Gaulle). A new spelling starts at
  // the top.
  let wanted = null;
  const rows = () => [...el('hits').querySelectorAll('button')];
  const marked = () => el('hits').querySelector('button.is-active');
  const mark = (row, { show = false } = {}) => {
    for (const other of rows()) {
      other.classList.toggle('is-active', other === row);
      other.setAttribute('aria-selected', String(other === row));
    }
    findInput.setAttribute('aria-expanded', String(Boolean(row)));
    if (row) findInput.setAttribute('aria-activedescendant', row.id);
    else findInput.removeAttribute('aria-activedescendant');
    // Only on a key: the list is 210 px high and holds eight rows, so the
    // sixth is below its edge. Not when a list is merely drawn — that would
    // scroll the sheet under someone who is still reading it.
    if (show) row?.scrollIntoView({ block: 'nearest' });
  };
  const draw = (list) => {
    el('hits').innerHTML = list
      .map(
        ({ field, why }, at) =>
          `<li role="presentation"><button type="button" role="option" id="fly-start-hit-${at}" data-ident="${escape(
            field.ident,
          )}"><strong>${escape(
            field.ident,
          )}</strong> ${escape(field.name)}<span>${escape(
            why.filter(Boolean).join(' · '),
          )} · ${Math.round((field.runways[0]?.lengthFt ?? 0) * 0.3048)} m ${escape(
            field.runways[0]?.surface ?? '',
          )}${isCensored(field.ident) ? ' · photograph censored' : ''}</span>${warn(field)}</button></li>`,
      )
      .join('');
    mark(rows().find((row) => row.dataset.ident === wanted) ?? rows()[0] ?? null);
  };
  let drawnFor = '';
  const showHits = () => {
    const query = findInput.value.trim();
    // A search that was still waiting for its files when "Near me" emptied
    // the box may not empty the list that took its place.
    if (here) return { query, found: [] };
    // The airfields that answer to the query themselves, and — once the towns
    // are here — the fields around the town it names (towns.js).
    const found =
      query.length < 2 ? [] : searchRows(query, searchAirports(query, 8), nearestAirports, { limit: 8, fits });
    if (query !== drawnFor) wanted = null;
    drawnFor = query;
    draw(
      found.map(({ airport: field, from, town }) => {
        // Say why it answered, when the name does not: how far it is from the
        // town that was typed, or else the field's own town, its three
        // letters, or the other name that matched.
        const alias = matchedAlias(field, query);
        const where = [cityOf(field), field.country].filter(Boolean).join(', ');
        const why = town ? [[from, townWhere(town)].filter(Boolean).join(', '), field.iata] : [field.iata, alias, where];
        return { field, why };
      }),
    );
    return { query, found };
  };

  // The airfields around the visitor, without a letter typed. Most people's
  // first idea is to see their own house from the air, and on a tablet that
  // was a keyboard over half the menu. The browser asks permission, and only
  // after the press; the position is used here to sort the index and goes
  // nowhere else.
  //
  // `here` is that position while its list is on the screen, and `nearAsk`
  // counts the presses: an answer that arrives after the visitor has started
  // typing is not wanted any more.
  let here = null;
  let nearAsk = 0;
  const near = el('near');
  const forgetNear = () => {
    here = null;
    nearAsk += 1;
  };
  const showNear = () => {
    const fields = fieldsNearYou(here, nearestAirports, { fits });
    draw(fields.map(({ airport: field, from }) => ({ field, why: [from, field.iata, cityOf(field)] })));
    return fields.length;
  };
  // No button where it could only fail: a page that is not on https.
  near.hidden = !(window.isSecureContext && navigator.geolocation);
  near.addEventListener('click', async () => {
    forgetNear();
    const mine = nearAsk;
    const say = (text) => {
      el('nohit').textContent = text;
      near.scrollIntoView({ block: 'nearest' });
    };
    findInput.value = '';
    wanted = null;
    draw([]);
    say('Your browser may ask if it can share your location…');
    const index = loadAirports().catch(() => null);
    const names = loadAirportNames().catch(() => null);
    // A town's width is close enough, so no GPS and a ten-minute-old answer
    // is a good one.
    const found = await new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        ({ coords }) => resolve({ lat: coords.latitude, lon: coords.longitude }),
        (error) => resolve({ refused: error.code === 1 }),
        { enableHighAccuracy: false, timeout: 15000, maximumAge: 600000 },
      );
    });
    if (mine !== nearAsk) return;
    // A refusal is said at once; only a list has to wait for the files.
    if (found.lat === undefined) {
      say(
        `${found.refused ? 'Your browser did not share your location.' : 'Your location could not be found.'} ` +
          'Type the name of your town above instead.',
      );
      return;
    }
    const list = await index;
    await names;
    if (mine !== nearAsk) return;
    if (!list) {
      say('The list of airfields would not load. The regions above work without it.');
      return;
    }
    here = found;
    const count = showNear();
    // The press left the focus on this button, where Return would ask for the
    // position again rather than take the lit row. Not if the visitor has
    // gone elsewhere meanwhile, and not on a finger (no keyboard).
    if (count && !finger && document.activeElement === near) findInput.focus({ preventScroll: true });
    say(count ? 'Airfields near you. This page does not store or send your location.' : 'No airfield found near you.');
    el('hits').scrollIntoView({ block: 'nearest' });
  });
  // The names are 200 kB that only a search needs, so they are asked for when
  // the box is first touched, which is a second or two before the third
  // letter. The towns are 370 kB and wait for that third letter.
  //
  // "Touched" is a press or a key, not the focus: the box now has the focus
  // from the moment the menu opens, and asking then would put those 200 kB on
  // the line beside the engine for every visitor, including the ones who roll
  // the dice.
  const wantNames = () => loadAirportNames().catch(() => null);
  findInput.addEventListener('pointerdown', wantNames, { once: true });
  findInput.addEventListener('keydown', wantNames, { once: true });
  findInput.addEventListener('keydown', (event) => {
    // While a word is being composed (Japanese, Chinese, Korean) the arrows
    // and Escape belong to the list of candidates, not to this one.
    if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const list = rows();
      if (!list.length) return;
      // Otherwise the caret jumps to the start or the end of the word.
      event.preventDefault();
      const at = list.indexOf(marked());
      const next = Math.min(list.length - 1, Math.max(0, at + (event.key === 'ArrowDown' ? 1 : -1)));
      mark(list[next], { show: true });
      // Back at the top is the default again, not a choice.
      wanted = next ? list[next].dataset.ident : null;
      return;
    }
    if (event.key === 'Escape' && (findInput.value || rows().length)) {
      event.preventDefault();
      findInput.value = '';
      findInput.dispatchEvent(new Event('input', { bubbles: true }));
    }
  });
  findInput.addEventListener('input', async () => {
    forgetNear();
    const nohit = el('nohit');
    nohit.textContent = '';
    if (findInput.value.trim().length < 2) {
      showHits();
      return;
    }
    const named = loadAirportNames().catch(() => null);
    const towns = namesATown(findInput.value) ? loadTowns() : null;
    // The index is usually here already (the dice read it); draw from it at
    // once and again when the names land, and again when the towns do,
    // rather than wait for all three.
    const list = await loadAirports().catch(() => null);
    showHits();
    await named;
    showHits();
    await towns;
    const { query, found } = showHits();
    if (query.length < 2 || found.length) return;
    nohit.textContent = !list
      ? 'The list of airfields would not load. The regions and the dice above work without it.'
      : !namesATown(query)
        ? 'Two letters only match the start of a code. Keep typing.'
        : `Nothing found for “${query}”. Try the nearest larger town, the three letters of ` +
          'the airport (JFK) or its four-letter code (KJFK).';
  });

  // Tab stays in the menu. Behind it are the canvas and whatever the flight
  // has already built, none of which can be seen or used yet.
  menu.addEventListener('keydown', (event) => {
    if (event.key !== 'Tab') return;
    const stops = [...menu.querySelectorAll('button, input, summary, a[href]')].filter(
      (node) => !node.disabled && node.getClientRects().length,
    );
    if (!stops.length) return;
    const first = stops[0];
    const last = stops[stops.length - 1];
    const at = document.activeElement;
    if (event.shiftKey ? at === first || !stops.includes(at) : at === last) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    }
  });

  // Where the keys go when the menu opens. The focus was on the page behind
  // it, so "paris" typed at once went nowhere and a screen reader was not
  // told a dialog had opened. With a keyboard and a mouse it goes to the
  // search box: type, arrow down, Return. On a finger it goes to the sheet
  // instead, because the focus in a text field raises a keyboard over half
  // the menu. `preventScroll`: on a short window the box is below the fold of
  // the sheet, and the menu should open at its heading.
  (finger ? menu.querySelector('.fly-picker__sheet') : findInput).focus({ preventScroll: true });

  return {
    chosen,
    // The loading line keeps reporting underneath the menu, because a menu
    // over a frozen screen looks like a menu over a broken simulator.
    status: (text) => {
      const node = el('status');
      if (node) node.textContent = text;
    },
    dismiss: () => {
      clearInterval(watch);
      menu.remove();
    },
    dice,
  };
}
