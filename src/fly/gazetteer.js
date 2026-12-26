// Where you are, in words: the nearest town, the nearest city anybody has
// heard of, the region and the country.
//
// GeoNames' towns of 5,000 and more, baked by scripts/build-places.py into
// cells of ten degrees so that a flight fetches the one it is in (up to
// 150 kB) and the ones next to it. No Cesium and no DOM in here.

const KM = 111.32;
const RAD = Math.PI / 180;
const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
// A city is something you can point to on a map of the country.
const CITY = 300000;

/** Shortest way round, so a town across the date line is not a world away. */
const lonGap = (a, b) => ((a - b + 540) % 360) - 180;

export function kmTo(place, lat, lon) {
  return Math.hypot(
    (place.lat - lat) * KM,
    lonGap(place.lon, lon) * KM * Math.cos(((place.lat + lat) / 2) * RAD),
  );
}

/** "4 km NE of Amiens": where (lat, lon) lies as seen from the place. */
export function bearingFrom(place, lat, lon) {
  const east = lonGap(lon, place.lon) * Math.cos(lat * RAD);
  const degrees = (Math.atan2(east, lat - place.lat) / RAD + 360) % 360;
  return POINTS[Math.round(degrees / 45) % 8];
}

const country = (code) => {
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' }).of(code) ?? code;
  } catch {
    return code;
  }
};

/** Which cells a circle of `reach` degrees touches, by name. */
export function cellsAround(lat, lon, reach = 3) {
  const names = new Set();
  const wide = reach / Math.max(0.2, Math.cos(lat * RAD));
  // A cell is ten degrees, so steps of at most that miss none.
  const steps = (size) => {
    const n = Math.max(1, Math.ceil(size / 5));
    return Array.from({ length: 2 * n + 1 }, (_, i) => ((i - n) * size) / n);
  };
  for (const dy of steps(reach)) {
    for (const dx of steps(wide)) {
      const y = Math.max(-90, Math.min(89.9, lat + dy));
      const x = lonGap(lon + dx, 0);
      names.add(`${Math.floor(y / 10) * 10}_${Math.floor(x / 10) * 10}`);
    }
  }
  return [...names];
}

export function createGazetteer({ base = '/places/', fetchImpl = (...args) => fetch(...args) } = {}) {
  const cells = new Map(); // name -> places[], once it is here
  let said = null; // the last answer of describe(), and where it was for
  const asked = new Map(); // name -> the promise of it, so everybody waits for the same one
  let known = null;
  let index = null;

  const fetchJson = async (file) => {
    const answer = await fetchImpl(`${base}${file}.json`);
    if (!answer.ok) throw new Error(`${file}: ${answer.status}`);
    return answer.json();
  };

  function load(name) {
    if (!asked.has(name)) asked.set(name, read(name));
    return asked.get(name);
  }

  async function read(name) {
    try {
      index ??= fetchJson('index').then((list) => { known = new Set(list); });
      await index;
      if (!known.has(name)) {
        cells.set(name, []);
        return;
      }
      const data = await fetchJson(name);
      cells.set(name, data.places.map(([label, lat, lon, population, region, code]) => ({
        name: label, lat, lon, population, region: data.regions[region], country: code,
      })));
    } catch {
      // Asked again in half a minute, not on the next frame.
      if (!known) index = null;
      setTimeout(() => asked.delete(name), 30000)?.unref?.();
    }
  }

  // The cities of a million, for a map zoomed out past what cells are for.
  let million = null;
  const cities = () => {
    if (!million) {
      million = [];
      fetchJson('million').then((data) => {
        million = data.map(([name, lat, lon, population]) => ({ name, lat, lon, population }));
      }).catch(() => setTimeout(() => { million = null; }, 30000)?.unref?.());
    }
    return million;
  };

  const here = (lat, lon, reach) => cellsAround(lat, lon, reach).flatMap((name) => cells.get(name) ?? []);

  return {
    /** Fetch what is around a point. Resolves when it is there, or has failed. */
    around: (lat, lon, reach) => Promise.all(cellsAround(lat, lon, reach).map(load)),

    /** The largest places in a box, largest first. */
    within(south, west, north, east, limit = 40) {
      const lat = (south + north) / 2;
      const lon = (west + east) / 2;
      const half = Math.max((north - south) / 2, ((east - west) / 2) * Math.cos(lat * RAD));
      const wide = half > 8;
      if (!wide) this.around(lat, lon, Math.max(1, half));
      const found = [];
      for (const place of wide ? cities() : here(lat, lon, Math.max(1, half))) {
        if (place.lat < south || place.lat > north) continue;
        if (Math.abs(lonGap(place.lon, lon)) > (east - west) / 2) continue;
        found.push(place);
      }
      return found.sort((a, b) => b.population - a.population).slice(0, limit);
    },

    /**
     * `{ near, town, city, region, country }`, or null while nothing is known
     * or over an ocean. A larger place may be a little further away and still
     * be the one to name: distance counts against the fourth root of size, and
     * three kilometres more or less never settle it (Amiens, not its suburb).
     */
    describe(lat, lon) {
      // A few thousand distances: a hitch once a second if it is done afresh
      // for an aeroplane that has rolled ten metres.
      if (said && said.size === cells.size && kmTo(said, lat, lon) < 0.4) return said.where;
      const where = this.work(lat, lon);
      said = { lat, lon, size: cells.size, where };
      return where;
    },

    work(lat, lon) {
      let town = null;
      let city = null;
      const far = [];
      for (const place of here(lat, lon, 3)) {
        const km = kmTo(place, lat, lon);
        const score = (km + 3) / place.population ** 0.25;
        if (km < 80 && (!town || score < town.score)) town = { place, km, score };
        if (place.population >= CITY && km < 330) far.push({ place, km, score });
      }
      // The big city is preferably one in the same country: from Megève that
      // is Lyon, although Turin is nearer.
      for (const option of far) {
        if (town && option.place.country !== town.place.country) option.score *= 2;
        if (!city || option.score < city.score) city = option;
      }
      if (!town && !city) return null;
      const say = ({ place, km }) =>
        km < 3 ? place.name : `${Math.round(km)} km ${bearingFrom(place, lat, lon)} of ${place.name}`;
      const first = town ?? city;
      const second = city && city.place !== first.place && city.place.population > 4 * first.place.population ? city : null;
      return {
        town: first.place,
        city: second?.place ?? null,
        near: say(first) + (second ? ` · ${say(second)}` : ''),
        region: first.place.region,
        country: country(first.place.country),
      };
    },
  };
}
