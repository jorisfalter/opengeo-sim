// Where somebody on the radio comes from, and the voice that gives them away.
//
// A browser has no "English with an Italian accent". It does have Italian
// voices, and one of those reading English is exactly that. So a controller
// speaks with a voice of the country the field is in, a light aircraft with
// one of the country it is registered in, and an airliner with its airline's.
//
// Only languages written in our alphabet: a Greek or Japanese voice may spell
// Latin letters out or skip them, and nobody has listened to those yet. They
// keep an English voice, as does every country whose voice is not installed.

/** ISO country: the languages heard there, the likeliest voices first. */
const SPOKEN = {
  IT: 'it-IT', SM: 'it-IT', VA: 'it-IT',
  DE: 'de-DE', AT: 'de-AT', LI: 'de-CH', CH: 'de-CH fr-CH', LU: 'fr-FR de-DE',
  FR: 'fr-FR', MC: 'fr-FR', BE: 'nl-BE fr-BE', NL: 'nl-NL',
  GP: 'fr-FR', MQ: 'fr-FR', GF: 'fr-FR', RE: 'fr-FR', PF: 'fr-FR', NC: 'fr-FR', PM: 'fr-FR', BL: 'fr-FR', MF: 'fr-FR',
  SN: 'fr-FR', CI: 'fr-FR', ML: 'fr-FR', BF: 'fr-FR', GA: 'fr-FR', CG: 'fr-FR', CD: 'fr-FR', CM: 'fr-FR', MG: 'fr-FR',
  MA: 'fr-FR', DZ: 'fr-FR', TN: 'fr-FR',
  ES: 'es-ES', AD: 'es-ES', MX: 'es-MX', AR: 'es-AR es-MX', CO: 'es-CO es-MX', CL: 'es-CL es-MX', PE: 'es-MX', VE: 'es-MX',
  EC: 'es-MX', BO: 'es-MX', PY: 'es-MX', UY: 'es-AR es-MX', CU: 'es-MX', DO: 'es-MX', CR: 'es-MX', PA: 'es-MX',
  GT: 'es-MX', HN: 'es-MX', NI: 'es-MX', SV: 'es-MX',
  PT: 'pt-PT', CV: 'pt-PT', AO: 'pt-PT', MZ: 'pt-PT', BR: 'pt-BR',
  DK: 'da-DK', GL: 'da-DK', FO: 'da-DK', NO: 'nb-NO no-NO', SJ: 'nb-NO no-NO', SE: 'sv-SE', FI: 'fi-FI', IS: 'is-IS',
  PL: 'pl-PL', CZ: 'cs-CZ', SK: 'sk-SK', HU: 'hu-HU', RO: 'ro-RO', MD: 'ro-RO', HR: 'hr-HR', SI: 'sl-SI',
  TR: 'tr-TR', ID: 'id-ID', MY: 'ms-MY', VN: 'vi-VN',
  GB: 'en-GB', GG: 'en-GB', JE: 'en-GB', IM: 'en-GB', GI: 'en-GB', IE: 'en-IE', US: 'en-US', CA: 'en-CA en-US',
  AU: 'en-AU', NZ: 'en-NZ en-AU', ZA: 'en-ZA', IN: 'en-IN',
};

/** ICAO airline: its country. Those not here are spoken for by an English voice. */
const HOME = Object.fromEntries(Object.entries({
  IT: 'ITY DLA BPA AXZ', DE: 'DLH EWG CFG HLX HLF AWU', AT: 'AUA', CH: 'SWR OAW', LU: 'LGL',
  FR: 'AFR TVF CCM SEU CRL TJT', BE: 'DAT', NL: 'KLM TRA TFL',
  RE: 'REU', PF: 'THT VTA', NC: 'ACI TPC', GP: 'FWI', PM: 'SPM', SN: 'SGG', BF: 'VBW', GA: 'GBK', CD: 'FPY', MG: 'MDG',
  MA: 'RAM', DZ: 'DAH', TN: 'TAR TUI LBT',
  ES: 'IBE VLG AEA VOE IBB PNR', MX: 'AMX VOI', AR: 'ARG DSM', CO: 'AVA NSE VVC', CL: 'LAN SKU', VE: 'ROI VCV BBR OCA',
  EC: 'GLG LNE', BO: 'BOV AZN AEK', PY: 'LAP', CU: 'CUB', PA: 'CMP', CR: 'LRC NRR', SV: 'TAT',
  PT: 'TAP SAT RZO', CV: 'TCV', AO: 'DTA', MZ: 'LAM', BR: 'AZU GLO TAM VRN TUS',
  DK: 'DTR', GL: 'GRL', FO: 'FLI', NO: 'NAX WIF', SE: 'SAS SCW', FI: 'FIN', IS: 'ICE ABD FXI',
  PL: 'LOT', CZ: 'CSA TVS', HU: 'WZZ', RO: 'ROT KRP', MD: 'MLD', HR: 'CTN',
  TR: 'THY PGT SXS KKK', ID: 'GIA LNI AWQ SJY MDL', MY: 'MAS AXM XAX FFM MXD BVT', VN: 'HVN VJC PIC',
  GB: 'BAW EZY EXS TOM VIR EZE XLA', GG: 'AUR', IE: 'RYR EIN BCY',
  US: 'AAL DAL UAL SWA JBU ASA NKS FFT AAY HAL SCX KAP PDT FLG',
  CA: 'ACA WJA TSC POE MPE PCO CAV BLS', AU: 'QFA VOZ JST RXA ANO SKP SHA', NZ: 'ANZ', ZA: 'SAA MNO ILN', IN: 'AIC IGO AXB SEJ RSH',
}).flatMap(([land, codes]) => codes.split(' ').map((code) => [code, land])));

export const airlineLand = (icao) => HOME[icao] ?? null;

/** Both 'it-IT' and Android's 'it_IT'. */
const tag = (voice) => String(voice.lang).replace('_', '-').toLowerCase();

/**
 * The voices of a country among the ones there are, or none.
 *
 * @param {{name: string, lang: string}[]} all  without the joke voices
 * @param {string|null} land                   ISO country
 * @param {RegExp} good                        the names that sound recorded
 */
export function voicesOf(all, land, good) {
  const found = (SPOKEN[land] ?? '').split(' ').filter(Boolean).flatMap((lang) => {
    const exact = all.filter((v) => tag(v) === lang.toLowerCase());
    // A Fleming with a Dutch voice, yes. Not an Irishman with an American one:
    // for English the country is the whole of the accent.
    const from = exact.length || lang.startsWith('en') ? exact : all.filter((v) => tag(v).split('-')[0] === lang.split('-')[0]);
    const best = from.filter((v) => good.test(v.name));
    return best.length ? best : from;
  });
  return [...new Set(found)];
}
