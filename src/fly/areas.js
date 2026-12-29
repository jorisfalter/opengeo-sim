// Who has you between two airfields: the area controller of the country under
// you, and in a big country the nearest of its centres. The names are the
// ones said on the radio. The borders between centres are not the real ones
// (those are drawn on charts that are not free), and so there is no frequency
// either: a number that is made up is worse than none.
const CENTRES = {
  BE: [['Brussels Control', 50.6, 4.6]], LU: [['Brussels Control', 49.8, 6.1]], NL: [['Amsterdam Radar', 52.3, 5.2]],
  FR: [['Paris Control', 48.6, 2.3], ['Reims Control', 48.9, 5.3], ['Brest Control', 47.8, -2.5], ['Bordeaux Control', 45, -0.4], ['Marseille Control', 44, 5.5]],
  MC: [['Marseille Control', 43.7, 7.4]],
  DE: [['Langen Radar', 50.3, 8.4], ['Bremen Radar', 53, 9.5], ['München Radar', 48.6, 11.8]],
  CH: [['Geneva Radar', 46.3, 6.6], ['Zurich Radar', 47.3, 8.7]], LI: [['Zurich Radar', 47.1, 9.5]], AT: [['Wien Radar', 47.6, 14]],
  IT: [['Milano Control', 45.3, 9], ['Padova Control', 45.3, 12], ['Roma Control', 42, 12], ['Brindisi Control', 40.5, 17]],
  ES: [['Madrid Control', 41, -4], ['Barcelona Control', 41, 1.5], ['Sevilla Control', 37.4, -5], ['Canarias Control', 28.3, -15.5]],
  PT: [['Lisboa Control', 39, -8.5], ['Santa Maria Radio', 37.5, -25.5]],
  GB: [['London Control', 52, -1], ['Scottish Control', 56.5, -4]], IE: [['Shannon Control', 53, -8]],
  DK: [['Copenhagen Control', 55.8, 10.5]], SE: [['Sweden Control', 60, 15]], NO: [['Polaris Control', 62, 10]], FI: [['Helsinki Control', 62, 26]], IS: [['Reykjavik Control', 65, -19]],
  PL: [['Warszawa Radar', 52, 19]], CZ: [['Praha Radar', 49.8, 15]], SK: [['Bratislava Radar', 48.7, 19.5]], HU: [['Budapest Radar', 47, 19.5]],
  SI: [['Ljubljana Radar', 46, 14.8]], HR: [['Zagreb Radar', 45, 16]], RS: [['Beograd Radar', 44, 21]], RO: [['Bucuresti Radar', 45.8, 25]], BG: [['Sofia Control', 42.7, 25]],
  GR: [['Athinai Control', 39, 23]], TR: [['Istanbul Control', 40, 29], ['Ankara Control', 39, 35]],
  US: [['New York Center', 40.8, -74], ['Boston Center', 43, -71.5], ['Washington Center', 38, -77.5], ['Atlanta Center', 33.6, -84], ['Jacksonville Center', 30.7, -82],
    ['Miami Center', 26, -80.5], ['Cleveland Center', 41.2, -81.5], ['Indianapolis Center', 39.2, -85.5], ['Chicago Center', 42, -89], ['Minneapolis Center', 45.5, -95],
    ['Kansas City Center', 38.5, -96], ['Memphis Center', 35, -90], ['Fort Worth Center', 33, -98], ['Houston Center', 29.8, -94.5], ['Albuquerque Center', 34, -107],
    ['Denver Center', 40, -105], ['Salt Lake Center', 42.5, -112.5], ['Seattle Center', 46.5, -121], ['Oakland Center', 38, -121.5], ['Los Angeles Center', 34.8, -117], ['Anchorage Center', 62, -150], ['Honolulu Center', 21, -157.5]],
  CA: [['Vancouver Center', 50, -122], ['Edmonton Center', 54, -113], ['Winnipeg Center', 50, -98], ['Toronto Center', 44.5, -80], ['Montreal Center', 46.5, -73.5], ['Moncton Center', 46, -65], ['Gander Center', 49, -56]],
  AU: [['Brisbane Centre', -25, 146], ['Melbourne Centre', -34, 142]], NZ: [['Christchurch Control', -41, 173]], ZA: [['Johannesburg Central', -27, 27], ['Cape Town Control', -33, 20]], IN: [['Delhi Control', 28, 77], ['Mumbai Control', 19, 74], ['Chennai Control', 13, 79], ['Kolkata Control', 23, 88]],
};

/** The desk that has you there, as desks.js wants one. */
export function areaDesk(country, me) {
  const across = Math.cos((me.lat * Math.PI) / 180);
  const [name] = [...(CENTRES[country] ?? [['Control', me.lat, me.lon]])]
    .sort((a, b) => Math.hypot(a[1] - me.lat, (a[2] - me.lon) * across) - Math.hypot(b[1] - me.lat, (b[2] - me.lon) * across))[0];
  return { unit: 'control', name, mhz: null, field: { ident: `area:${name}`, name, country, lat: me.lat, lon: me.lon } };
}
