// Open data for the Alps. No keys, no usage caps, CORS everywhere.
//
// Terrain is a global quantized-mesh set built from Copernicus/NASADEM and
// blended with the EGM2008 geoid, which matters here: heights come out as
// ellipsoidal, the same datum Cesium renders in, so an airport placed at its
// surveyed altitude lands where it should.
import {
  Cesium3DTileset,
  createGooglePhotorealistic3DTileset,
  CesiumTerrainProvider,
  Color,
  ImageryLayer,
  Rectangle,
  RequestState,
  UrlTemplateImageryProvider,
  WebMapServiceImageryProvider,
  WebMapTileServiceImageryProvider,
  WebMercatorTilingScheme,
} from 'cesium';
import { EXTRA_BOXES, inQuebec, OVERSEAS_BOXES, US_CACHE_BOXES } from './outlines.js';
import { leanTerrain } from './leanterrain.js';
import { withoutSpikes } from './spikes.js';
import { persist, retryTerrain } from './terrainretry.js';

const TERRAIN = 'https://terrain.reearth.land/cesium-mesh/ellipsoid';
const IGN_WMTS = 'https://data.geopf.fr/wmts';
const EOX = 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/{z}/{y}/{x}.jpg';
const PDOK_3D = 'https://api.pdok.nl/kadaster/3d-basisvoorziening/ogc/v1/collections';
const PDOK_WMTS = 'https://service.pdok.nl/hwh/luchtfotorgb/wmts/v1_0';
const VL_WMTS = 'https://geo.api.vlaanderen.be/OMW/wmts';
const SWISSIMAGE =
  'https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissimage/default/current/3857/{z}/{x}/{y}.jpeg';
const SOUTH_TYROL =
  'https://geoservices.buergernetz.bz.it/mapproxy/p_bz-Orthoimagery/wmts' +
  '/Aerial-2023-RGB/EPSG_3857/{z}/{x}/{y}.png';
// basemap.at numbers its tiles row before column, so this is {z}/{y}/{x} and
// not the {z}/{x}/{y} every other service here uses. Asking the usual way
// answers 404 on every tile, which looks exactly like no coverage at all.
// Spain's national orthophoto, through the IDEE's WMTS. The layer's own title
// says what it is: "satélite Sentinel2 y ortofotos del PNOA máxima
// actualidad" — PNOA photography where there is any, Sentinel-2 underneath it
// everywhere else, fused into one pyramid. That second half is why this layer
// needs a mask rather than a bounding box.
const PNOA = 'https://www.ign.es/wmts/pnoa-ma';
// Portugal's own aerial photography, 25 cm over the mainland, through the
// Direção-Geral do Território. Two of their services were compared before
// this one was picked, and the comparison is in docs/scenery-sources.md:
// OrtoSat2023 is 30 cm Pléiades-Neo satellite, newer and softer, and the
// layer its ortos. host serves by default is the false-colour one, with
// every tree in Portugal bright red. This is the true-colour aerial mosaic,
// sharper, half the latency, and CC BY 4.0 in its own SNIG record.
const DGT_WMS = 'https://geo.dgterritorio.gov.pt/wms/ortos2018';
// Italy, in two layers, and the reason there are two is the licence rather
// than the geography.
//
// The national one covers the whole country. AGEA's 2012 flight at 50 cm is
// published by the Ministry's Portale Cartografico Nazionale, and its ISO
// record states the terms in two sentences: "Nessuna Limitazione al Pubblico
// Accesso" and "Questo servizio e' ad accesso pubblico. Citare sempre la
// fonte del servizio." Public access, cite the source.
//
// It is the only service here that does not answer on its own hostname. The
// Ministry serves http and nothing else — the https name answers 301 back to
// http — so an https page cannot load a single tile of it. nginx proxies it
// at /it-ortho and caches it, which it can afford to do because a photograph
// of a 2012 flight does not change and the upstream's five-minute max-age is
// a default rather than a statement.
//
// Outside Italy it answers the same canned sheet of pure 255,255,255 that
// IGN and PDOK serve, measured over Maribor and over Corsica, so the no-data
// key already in this file stops it at the border.
const ITALY_WMS = '/it-ortho?map=/ms_ogc/WMS_v1.3/raster/ortofoto_colore_12.map';
// Tuscany on top of it at 20 cm, from Regione Toscana's own Geoscopio. The
// 2024/2025 flight covers the whole region and the catalogue record says
// "La risorsa e' liberamente accessibile e usabile con licenza CC BY 4.0".
//
// Four other regions were measured on 2026-11-30 and are not here. Umbria
// allows "uso locale di studio e di ricerca" and requires written permission
// for anything published. Sardinia stamps "Tutti i diritti riservati" across
// the middle of every tile. Emilia-Romagna and Veneto both serve the imagery
// and neither sends Access-Control-Allow-Origin, so WebGL cannot upload the
// tile as a texture; the same is true of Trentino. The national layer covers
// all five anyway, at 50 cm instead of 20.
const TUSCANY_WMS = 'https://www502.regione.toscana.it/ows_ofc/com.rt.wms.RTmap/wms?map=owsofc_rt';
const BASEMAP_AT =
  'https://maps.wien.gv.at/basemap/bmaporthofoto30cm/normal/google3857/{z}/{y}/{x}.jpeg';

export const ATTRIBUTION =
  '© Re:Earth Terrain (Copernicus/NASADEM) · © IGN BD ORTHO & RGE ALTI, Géoplateforme · ' +
  '© swisstopo SWISSIMAGE · © Kadaster/PDOK CC BY 4.0 · ' +
  '© Autonome Provinz Bozen – Südtirol, Orthofoto 2023 CC BY 4.0 · ' +
  '© Ortofoto AGEA 2012, Geoportale Nazionale MASE · ' +
  '© Regione Toscana, Ortofoto 2024/2025 CC BY 4.0 · ' +
  '© GeoBasis-DE: NW, NI, HE, RP, SL, BW, BY, TH, SN, ST, BB/BE, MV, SH — ' +
  'dl-de/by-2-0 and CC BY 4.0 · ' +
  'Data source: basemap.at CC BY 4.0 · ' +
  '© DGT Ortofotos 25 cm 2018, Portugal continental CC BY 4.0 · ' +
  '© SPW Orthophotos, Service public de Wallonie CC BY 4.0 · ' +
  '© ČÚZK Ortofoto ČR CC BY 4.0 · © GUGiK Ortofotomapa, geoportal.gov.pl · ' +
  'Ortofoto: Maa- ja Ruumiamet (Estonia) · 国土地理院 GSI Tiles (Japan) · ' +
  '© Geodetska uprava RS (GURS), DOF, via Zavod za gozdove Slovenije · ' +
  '© Gouvernement du Québec, Imagerie continue CC BY 4.0 · ' +
  'USGS The National Map, USDA NAIP (public domain) · ' +
  'Place names © GeoNames CC BY 4.0 · ' +
  '© EOX Sentinel-2 cloudless CC BY 4.0 · © OpenStreetMap contributors ODbL · ' +
  '© OpenFlights routes and airlines ODbL';

// Mainland France. It is a rectangle and France is not, so the layer is also
// requested over Switzerland, Italy, Belgium and a good deal of the
// Mediterranean — and outside its coverage IGN does not answer with nothing.
//
// What it answers with has changed, and the old answer was still being keyed
// out here long after it stopped arriving. This was measured rather than
// argued about: 30 tiles at zoom 13 and 14, over Belgium, Luxembourg,
// Germany, Switzerland, Italy, Andorra, Spain, England and four stretches of
// open water, were fetched and decoded. Fourteen came back 404. Fourteen came
// back a canned 1,651-byte JPEG that is pure 255,255,255 in every pixel. Two
// were the coverage edge, 60% and 92% white. **Not one was grey.** The
// highest share of the old no-data grey in any tile was 0.038%, which is
// JPEG noise on a real photograph.
//
// So the grey key was keying a colour that no longer exists, while the colour
// that does exist painted a white sheet over the sea off Marseille — visible
// from 1,800 ft with the horizon in the frame, because the far field is drawn
// at zoom 13 to 15 and that is exactly the band where IGN serves white rather
// than 404. Below zoom 13 it has a global mosaic and the sea is blue; at zoom
// 16 and up it 404s and Cesium simply shows the layer underneath.
//
// The key is therefore white now, with the same tight threshold PDOK's layer
// has used all along for the same canned tile. What that costs was measured
// too: in real French imagery, pure 255,255,255 is absent from concrete,
// runways, white roofs, greenhouses and the Camargue salt pans — all exactly
// 0.0000% — and peaks at 1.35% of a tile on the snowfield below the Aiguille
// du Midi. Those pixels turn transparent and show Sentinel-2 underneath,
// which over the Vallée Blanche is also snow.
const FRANCE = Rectangle.fromDegrees(-5.3, 41.3, 9.7, 51.2);
const SWITZERLAND = Rectangle.fromDegrees(5.9, 45.75, 10.55, 47.85);
// The Netherlands plus a margin, so Cesium does not ask PDOK for tiles it has
// no business holding.
export const NETHERLANDS = [50.6, 3.1, 53.7, 7.4];
const NL_RECTANGLE = Rectangle.fromDegrees(3.1, 50.6, 7.4, 53.7);
// Flanders, as its own aerial service draws it. Wallonia is not in it, so the
// rectangle stops where the coverage does and Cesium never asks for a tile the
// service answers with an error.
const VL_RECTANGLE = Rectangle.fromDegrees(2.53, 50.685, 5.92, 51.52);
// South Tyrol, with a little margin on a province that is 10.38–12.48 E and
// 46.22–47.10 N. Beyond it the service answers with a 334-byte transparent
// PNG rather than a grey slab, so nothing has to be keyed out: the layer
// simply stops where the province does.
const SOUTH_TYROL_RECTANGLE = Rectangle.fromDegrees(10.3, 46.15, 12.55, 47.15);
// Austria, likewise with a margin. Outside its coverage basemap.at answers
// 404, which Cesium treats as no tile once the error event is swallowed — so
// this one needs no colour keying either.
const AT_RECTANGLE = Rectangle.fromDegrees(9.4, 46.3, 17.2, 49.1);
// Italy with the islands: Lampedusa in the south, Trieste in the east. The
// layer's own bounding box is wider still (6.3 to 19.8 E), because it is cut
// on UTM zones rather than on the coast.
const ITALY_RECTANGLE = Rectangle.fromDegrees(6.6, 35.3, 18.8, 47.2);
// Tuscany's own declared extent, Elba and Giglio included.
const TUSCANY_RECTANGLE = Rectangle.fromDegrees(9.64, 42.19, 12.46, 44.51);
// Germany, state by state, because there is no other way in.
//
// BKG publishes a nationwide DOP20 and it answers 403 on both of its
// hostnames; the free registration puts a token in the URL path, which is a
// key, and this file has none. What the Laender publish instead is thirteen
// separate WMS services -- fourteen states, since Berlin shares Brandenburg's
// -- and together they cover everything except Hamburg and Bremen.
//
// Three measurements on 2026-11-17 decided the shape of this, one tile per
// service over a point inside each state:
//
//   - PNG with TRANSPARENT=TRUE returns a genuinely transparent tile outside
//     each state's border, which would make the stacking below exact. It also
//     costs 58 to 179 kB a tile against 8 to 39 kB for JPEG. Five to twelve
//     times the bytes, under a moving aeroplane, is not a trade worth making.
//   - So JPEG -- and outside its coverage every one of the thirteen answers a
//     sheet of pure 255,255,255, the same canned no-data tile IGN and PDOK
//     serve. The states' bounding boxes overlap heavily and that white key is
//     exactly what makes the overlaps resolve: each layer paints only where
//     it has photography and lets the one beneath through everywhere else.
//   - What the key costs in real German imagery: 0.000% of pixels over the
//     Frankfurt and Duesseldorf aprons, 0.093% over Munich's, 0.004% over the
//     Straelen glasshouses, 0.000% over the Garzweiler pit and over the
//     Feldberg and Nebelhorn snowfields. The one exception is the Zugspitze
//     glacier at 8.4%, where the pixels that go transparent reveal
//     Sentinel-2, which up there is also snow.
//
// Hesse is the odd one out: its service draws nothing below zoom 16, a scale
// limit at their end. It needs no special handling, because what it returns
// below that limit is the same 667-byte sheet of white, keyed out like any
// other gap -- Hesse simply appears as you come down through zoom 16.
//
// None of these carries a minimumLevel, and that is deliberate twice over.
// Cesium does not skip a layer below its minimum level, it clamps the request
// up to it: one zoom-3 terrain tile with a minimum of 13 would ask for four
// thousand tiles of North Rhine-Westphalia at once. But letting the level
// follow the terrain is not free either — measured from the cockpit at
// Wiesbaden, twelve coarse tiles of Lower Saxony, a hundred and fifty
// kilometres up the horizon, cost 1.7 MB between them, because a WMS asked
// for a ten-kilometre square renders a ten-kilometre square. So the floor is
// enforced the third way, with blankBelow: no request at all under zoom 13,
// where Sentinel-2 is finer than these would be anyway.
// Spain, which is not a rectangle either, and whose neighbour is inside its
// box. PNOA's pyramid falls back to Sentinel-2 outside the photographed area
// instead of to a no-data colour, so there is nothing to key out: beyond the
// border it hands back a stretched satellite image, and stretched is the
// operative word — at zoom 17 over Porto a tile is 1 kB and 81% of it is one
// colour, against 5 to 23 kB of real detail on the Spanish side.
//
// So the coverage was measured instead of guessed. A tile is real PNOA if it
// is over 4 kB and its edge energy is over 6; the separation is clean, 9.4 at
// worst on the Spanish side against 3.1 at best on the Portuguese. Walking
// that test west to east in 0.1° steps gives the longitude where Spanish
// photography starts, for each 0.1° of latitude from 36.8 N up.
//
// Walking rather than binary search, because along a parallel the coverage is
// not monotonic: at 41.9 N you cross Spain, Portugal and Spain again, and a
// binary search settles on whichever edge it meets first — it put the limit
// at 8.2 W and lost A Guarda, Tui and O Rosal, which are Galicia. It also
// cost Verín a 0.2° band earlier, where a band that starts in Portugal ends
// in Spain.
//
// What the walk also shows is that PNOA does not stop at the frontier: both
// banks of the Minho are photographed, so Caminha, Valença, Vila Nova de
// Cerveira and Melgaço get 25 cm Portuguese ground out of a Spanish service.
// That is a gift rather than a leak, and the one thing this mask must not do
// is refuse it.
const SPAIN_FIRST = 36.8;
const SPAIN_STEP = 0.1;
const SPAIN_WEST = [
  -6.45, -6.45, -6.65, -6.75, -7.45, -7.45, -7.45, -7.55, -7.45, -7.45,
  -7.35, -7.35, -7.25, -7.05, -7.15, -7.25, -7.35, -7.35, -7.25, -7.25,
  -7.15, -7.05, -7.05, -7.15, -7.25, -7.35, -7.35, -7.35, -7.55, -7.05,
  -7.05, -6.95, -6.85, -6.95, -7.05, -6.85, -6.85, -6.85, -6.85, -6.85,
  -6.85, -6.85, -6.95, -6.85, -6.75, -6.55, -6.35, -6.35, -6.25, -6.55,
  -8.15, -8.85, -8.85, -8.95, -8.95, -8.85, -8.85, -8.85, -9.05, -9.05,
  -9.15, -9.15, -9.25,
];
const SPAIN_TOP = SPAIN_FIRST + SPAIN_STEP * SPAIN_WEST.length;
// The table is read a tenth of a degree west of what it says, twice over: the
// walk steps 0.1° at a time, so the true edge is somewhere inside the step,
// and a tile that is mostly sea reads as no-data however much Spain is in the
// corner of it. Without the margin the cape at Fisterra and the town of A
// Guarda fall outside their own country's photography by about two
// kilometres. Twelve kilometres the other way costs nothing: it is either
// PNOA's own border overlap, which is real 25 cm imagery, or sea.
const SPAIN_MARGIN = 0.15;
// The box around the mainland and the Balearics, and a second one for the
// Canaries, 1,400 km off Morocco. France is inside the first box and is not
// masked out, because the French layer sits above this one and wins over its
// own ground — the same rule the Dutch layer taught us at Weeze.
const SPAIN_RECTANGLE = Rectangle.fromDegrees(-9.5, 35.9, 4.4, 44.0);
const CANARIES_RECTANGLE = Rectangle.fromDegrees(-18.4, 27.4, -13.2, 29.6);
// Mainland Portugal, as its own service draws it: the capabilities give
// 9.585 W to 6.149 W and 36.929 N to 42.167 N, and this is that with a
// margin. Madeira and the Azores are not in it — DGT's aerial coverage is
// the mainland only, and out there Sentinel-2 is still what you fly over.
// Nothing has to be masked: beyond its coverage this service answers the
// same canned sheet of pure 255,255,255 that Germany and PDOK serve, so the
// existing no-data key stops the layer at the frontier. Measured over
// Badajoz, over the Atlantic and over Madeira: 100% white in all three.
const PORTUGAL_RECTANGLE = Rectangle.fromDegrees(-9.65, 36.85, -6.1, 42.2);
// The sea, as this service draws it where it has no photograph: a flat
// (32,26,38), 100% of every offshore tile sampled. Keying it out is what lets
// Sentinel-2's blue through around the coast. Measured before trusting it:
// within ±4 of that colour, real Spanish tiles are 0.000% — over Lugo, a
// Galician forest, the Belesar reservoir, Rozas aerodrome, the bay of Vigo and
// the Sierra Nevada snowfield — and 0.075% over central Madrid.
const SEA = Color.fromBytes(32, 26, 38);
const SEA_THRESHOLD = 0.012;

const GERMANY = [
  // www., and it has to be: on 16 November 2026 North Rhine-Westphalia
  // renewed the certificate for wms.nrw.de with only www.wms.nrw.de in it, so
  // the bare name now fails hostname verification and every browser refuses
  // the connection outright — ERR_CERT_COMMON_NAME_INVALID, 68 of them in one
  // pass over Düsseldorf. Nothing to do with the service, which answers in
  // 200 ms under the other name.
  ['NW', 'www.wms.nrw.de/geobasis/wms_nw_dop', 'nw_dop_rgb', 5.86, 50.32, 9.47, 52.54],
  ['NI', 'opendata.lgln.niedersachsen.de/doorman/noauth/dop_wms', 'ni_dop20', 6.44, 51.29, 11.60, 53.90],
  ['HE', 'www.gds-srv.hessen.de/cgi-bin/lika-services/ogc-free-images.ows', 'he_dop20_rgb', 7.77, 49.39, 10.24, 51.66],
  ['RP', 'geo4.service24.rlp.de/wms/rp_dop20.fcgi', 'rp_dop20', 6.11, 48.96, 8.51, 50.95],
  ['SL', 'geoportal.saarland.de/freewms/dop2016', 'sl_dop2016', 6.35, 49.11, 7.41, 49.64],
  ['BW', 'owsproxy.lgl-bw.de/owsproxy/ows/WMS_LGL-BW_ATKIS_DOP_20_C', 'IMAGES_DOP_20_RGB', 7.51, 47.53, 10.50, 49.80],
  ['BY', 'geoservices.bayern.de/od/wms/dop/v1/dop40', 'by_dop40c', 8.97, 47.27, 13.84, 50.57],
  ['TH', 'www.geoproxy.geoportal-th.de/geoproxy/services/DOP20', 'th_dop', 9.87, 50.20, 12.66, 51.65],
  ['SN', 'geodienste.sachsen.de/wms_geosn_dop-rgb/guest', 'sn_dop_020', 11.87, 50.16, 15.05, 51.69],
  ['ST', 'www.geodatenportal.sachsen-anhalt.de/wss/service/ST_LVermGeo_DOP_WMS_OpenData/guest', 'lsa_lvermgeo_dop20_2', 10.56, 50.93, 13.19, 53.05],
  ['BB', 'isk.geobasis-bb.de/mapproxy/dop20c/service/wms', 'bebb_dop20c', 11.26, 51.35, 14.77, 53.56],
  ['MV', 'www.geodaten-mv.de/dienste/adv_dop', 'mv_dop', 10.59, 53.10, 14.42, 54.69],
  ['SH', 'dienste.gdi-sh.de/WMS_SH_DOP20col_OpenGBD', 'sh_dop20_rgb', 7.86, 53.35, 11.32, 55.06],
];

// The canned no-data tile, pure white, served by IGN and by PDOK alike.
const NODATA = Color.WHITE;
// Tight: ±1 per channel. The tile is exactly 255,255,255, so nothing wider is
// needed and anything wider starts eating real highlights.
const NODATA_THRESHOLD = 0.004;
// basemap.at does the same thing in white: beyond its coverage, and at the
// coarse levels you see from altitude, it answers with a sheet of 253,253,253
// flecked with 255. Keying it out is only safe if real snow never lands
// there, so that was measured rather than assumed: over the Pasterze, the
// Hintertux, the Dachstein and the Ötztal at 30 cm, 0.02% of pixels at most
// come within ±6 of it, and three of the four never exceed 254 in any
// channel. The threshold below is ±3.
const AT_NODATA = Color.fromBytes(254, 254, 254);
const AT_THRESHOLD = 0.012;

// A one-pixel transparent tile. Cesium, when an imagery request fails, does
// not fall through to the layer underneath -- it draws the nearest ancestor
// that layer does have, stretched. Handing it a blank ancestor is how a layer
// is told to stop at its own coverage.
const BLANK = (() => {
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = 1;
  return canvas;
})();

/** Makes a provider answer blank below `floor`, so nothing coarser is stretched. */
function blankBelow(provider, floor) {
  const inner = provider.requestImage.bind(provider);
  provider.requestImage = (x, y, level, request) =>
    level < floor ? Promise.resolve(BLANK) : inner(x, y, level, request);
  return provider;
}

// The water mask too: Re:Earth's layer.json lists the `watermask` extension,
// and with it Cesium's globe lays waves and sun glint over the sea.
//
// Over, not instead of. The last line of `computeWaterColor` in GlobeFS is
// `imageryColor.rgb + diffuseHighlight + nonDiffuseHighlight + specular`, so
// the photograph stays underneath and what the mask buys is the light on the
// water, not its colour. That matters for what this does and does not fix.
// What it fixes is the sea as a flat sheet: Sentinel-2 cloudless is nearly
// black over water, and off Nice the Mediterranean was one dark plane to the
// horizon. With the mask it is a sea with waves in it, and the brightness of
// a frame looking out to sea goes from 82 to 130 of 255. What it does not
// fix is two imagery sources disagreeing at a coastline: the same highlights
// are added to both sides of the seam, so the seam is still there, only
// harder to see under the glint. The comment this replaces claimed
// otherwise. Measured 5 December 2026 at Kansai and Nice.
//
// Two things it costs. The mask is not ocean-only — Lake Annecy under 20 cm
// orthophotography gets the chop of the open sea, which is wrong for an
// alpine lake on a still morning and still less wrong than the flat sheet it
// was. And Re:Earth sends the full 256x256 mask for any tile that touches
// water, even one that is all water and could have been a byte: a sea tile
// goes from 5.7 kB to 71 kB. Inland it is free. See TODO.md; whether that
// wants a switch is open.
//
// Asked for again when it does not come, the list here and every tile after
// it; see terrainretry.js. `persistence` is its `{ tries, onWait }`.
export const terrainProvider = async (persistence) => {
  const provider = await persist(async () => {
    const found = await CesiumTerrainProvider.fromUrl(TERRAIN, {
      requestVertexNormals: true, requestWaterMask: true,
    });
    // A 404 is not an error to Cesium but an old kind of server without a
    // list. This one has a list, and nothing can be sampled without it.
    if (!found.availability) throw new Error('the terrain server sent no list of its tiles');
    return found;
  }, { silentMs: 10000, ...persistence }); // it is a kilobyte and a half
  // The finest level without its 64 kB picture of the water: leanterrain.js.
  // `?water=full` asks for every picture as before, to compare; in a private
  // window, because the cache keeps a tile the way it was first asked for.
  const full = new URLSearchParams(globalThis.location?.search ?? '').get('water') === 'full';
  return withoutSpikes(retryTerrain(full ? provider : leanTerrain(provider), { cancelledState: RequestState.CANCELLED }));
};

/** Global 10 m base so the horizon keeps going past the French border. */
export function baseLayer() {
  return new ImageryLayer(
    new UrlTemplateImageryProvider({
      url: EOX,
      maximumLevel: 14,
      credit: 'Sentinel-2 cloudless by EOX',
    }),
  );
}

/** BD ORTHO, 20 cm over France — this is what makes the valleys read. */
export function orthoLayer(rectangle = FRANCE) {
  const layer = new ImageryLayer(
    // IGN answers zoom 13 and up with BD ORTHO or with nothing, which is what
    // this layer is for. At zoom 12 and below it answers something else
    // entirely: a global mosaic, served as readily over Cologne, Warsaw and
    // Milan as over Paris. That is not a curiosity, because the rectangle
    // below reaches to 9.7 E and a failed tile is drawn from its ancestor --
    // so a 404 over Wiesbaden at zoom 16 did not reveal Sentinel-2
    // underneath, it stretched IGN's zoom-12 world mosaic across the
    // windscreen. Measured there on 2026-11-17 it shifted the ground by 54,
    // 49 and 60 counts per channel and turned western Germany pale grey.
    blankBelow(
      new WebMapTileServiceImageryProvider({
        url:
          `${IGN_WMTS}?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=ORTHOIMAGERY.ORTHOPHOTOS` +
          '&STYLE=normal&FORMAT=image/jpeg&TILEMATRIXSET=PM' +
          '&TILEMATRIX={TileMatrix}&TILEROW={TileRow}&TILECOL={TileCol}',
        layer: 'ORTHOIMAGERY.ORTHOPHOTOS',
        style: 'normal',
        format: 'image/jpeg',
        tileMatrixSetID: 'PM',
        tilingScheme: new WebMercatorTilingScheme(),
        maximumLevel: 19,
        rectangle,
        credit: 'IGN BD ORTHO',
      }),
      13,
    ),
  );
  layer.brightness = 1.04;
  layer.saturation = 1.06;
  layer.colorToAlpha = NODATA;
  layer.colorToAlphaThreshold = NODATA_THRESHOLD;
  return layer;
}

/** The same photograph over the French islands and Guiana, a layer per box. */
export const overseasLayers = () => Object.values(OVERSEAS_BOXES).map(
  ([south, west, north, east]) => orthoLayer(Rectangle.fromDegrees(west, south, east, north)),
);

/**
 * PDOK aerial photography over the Netherlands: 8 cm, which is four times finer
 * than IGN's and twenty times finer than Sentinel-2. Keyless and CC BY 4.0,
 * the same service the cab ride already flies over.
 */
export function dutchAerialLayer() {
  const provider = new WebMapTileServiceImageryProvider({
    url:
      `${PDOK_WMTS}?service=WMTS&request=GetTile&version=1.0.0&layer=Actueel_orthoHR` +
      '&style=default&format=image/jpeg&tilematrixset=OGC:1.0:GoogleMapsCompatible' +
      '&TileMatrix={TileMatrix}&TileRow={TileRow}&TileCol={TileCol}',
    layer: 'Actueel_orthoHR',
    style: 'default',
    format: 'image/jpeg',
    tileMatrixSetID: 'OGC:1.0:GoogleMapsCompatible',
    tilingScheme: new WebMercatorTilingScheme(),
    maximumLevel: 19,
    rectangle: NL_RECTANGLE,
    credit: 'PDOK luchtfoto',
  });
  provider.errorEvent.addEventListener(() => {});
  const layer = new ImageryLayer(provider);
  // PDOK's rectangle is a box and the Netherlands is not, so Belgian Limburg
  // gets tiles too — and outside its coverage PDOK answers with a tile that is
  // pure white, which paints a blank sheet over Hasselt and Lommel. Keying
  // that one colour out is what reveals the layers underneath. The threshold
  // is tighter than the grey ones because this is exactly 255,255,255 and
  // nothing in a real aerial photo is.
  layer.colorToAlpha = NODATA;
  layer.colorToAlphaThreshold = NODATA_THRESHOLD;
  layer.brightness = 1.04;
  layer.saturation = 1.04;
  return layer;
}

/**
 * Keeps a provider to the ground Spain has actually photographed: a tile is
 * asked for only if its eastern edge reaches the measured coverage, so a tile
 * that straddles the border is still fetched and the leak is never wider than
 * one tile. Above and below the table the box itself is the limit.
 */
function onlyOverSpain(provider, scheme) {
  const inner = provider.requestImage.bind(provider);
  const WEST = -9.5;
  provider.requestImage = (x, y, level, request) => {
    const tile = scheme.tileXYToRectangle(x, y, level);
    const east = (tile.east * 180) / Math.PI;
    const south = (tile.south * 180) / Math.PI;
    const north = (tile.north * 180) / Math.PI;
    let limit = south < SPAIN_FIRST || north > SPAIN_TOP ? WEST : Infinity;
    const from = Math.max(0, Math.floor((south - SPAIN_FIRST) / SPAIN_STEP));
    const to = Math.min(SPAIN_WEST.length - 1, Math.floor((north - SPAIN_FIRST) / SPAIN_STEP));
    for (let i = from; i <= to; i += 1) limit = Math.min(limit, SPAIN_WEST[i] - SPAIN_MARGIN);
    return east < limit ? Promise.resolve(BLANK) : inner(x, y, level, request);
  };
  return provider;
}

/**
 * Spain at 25 cm, from the national PNOA through the IDEE's WMTS: keyless,
 * CC BY 4.0, CORS open to everyone, and quick — 70 to 100 ms a tile from a
 * cached pyramid, where the same ground through the INSPIRE WMS took 4 to 30
 * seconds, which is not a service you can fly over.
 *
 * The pyramid goes to zoom 20 and this stops at 19, because 19 is 22 cm a
 * pixel at this latitude and the photography is 25. Anything above that is
 * the server upsampling its own pixels.
 */
export function spanishLayer(rectangle = SPAIN_RECTANGLE, masked = true) {
  const scheme = new WebMercatorTilingScheme();
  const provider = new WebMapTileServiceImageryProvider({
    url:
      `${PNOA}?service=WMTS&request=GetTile&version=1.0.0&layer=OI.OrthoimageCoverage` +
      '&style=default&format=image/jpeg&tilematrixset=GoogleMapsCompatible' +
      '&TileMatrix={TileMatrix}&TileRow={TileRow}&TileCol={TileCol}',
    layer: 'OI.OrthoimageCoverage',
    style: 'default',
    format: 'image/jpeg',
    tileMatrixSetID: 'GoogleMapsCompatible',
    tilingScheme: scheme,
    maximumLevel: 19,
    rectangle,
    credit: 'PNOA © Instituto Geográfico Nacional de España',
  });
  provider.errorEvent.addEventListener(() => {});
  const layer = new ImageryLayer(
    blankBelow(masked ? onlyOverSpain(provider, scheme) : provider, 13),
  );
  layer.colorToAlpha = SEA;
  layer.colorToAlphaThreshold = SEA_THRESHOLD;
  return layer;
}

/** The Canaries, where the mainland's border table says nothing useful. */
export const canaryLayer = () => spanishLayer(CANARIES_RECTANGLE, false);

/**
 * Mainland Portugal at 25 cm, from DGT's 2018 aerial mosaic. CC BY 4.0,
 * keyless, CORS open, and quick: 0.2 to 0.5 s a tile against 0.4 to 0.8 for
 * the satellite layer, at 10 to 13 kB of JPEG.
 *
 * It needs none of the machinery Spain needed. PNOA fuses its photography
 * with Sentinel-2 into one pyramid, which is why that layer has to be told
 * where the country is; this one simply stops, and says so in the one colour
 * the no-data key already removes. Which also settles the overlap on the
 * Minho, where both services have real imagery of both banks: Portugal is
 * added above Spain, so over Portuguese ground the Portuguese photograph
 * wins, and where it has none Spain shows through.
 *
 * Capped at 19 for the same reason as PNOA: 19 is 22 cm a pixel at this
 * latitude against 25 cm of photography. Zoom 20 still answers, with the
 * server's own pixels blown up.
 */
export function portugueseLayer() {
  const provider = new WebMapServiceImageryProvider({
    url: DGT_WMS,
    layers: 'Ortos2018-RGB',
    parameters: {
      version: '1.3.0',
      format: 'image/jpeg',
      transparent: false,
      styles: '',
    },
    tilingScheme: new WebMercatorTilingScheme(),
    tileWidth: 256,
    tileHeight: 256,
    rectangle: PORTUGAL_RECTANGLE,
    maximumLevel: 19,
    credit: 'Ortofotos DGT',
  });
  provider.errorEvent.addEventListener(() => {});
  const layer = new ImageryLayer(blankBelow(provider, 13));
  layer.colorToAlpha = NODATA;
  layer.colorToAlphaThreshold = NODATA_THRESHOLD;
  layer.brightness = 1.03;
  layer.saturation = 1.04;
  return layer;
}

/**
 * Flanders at 25 cm, from the Flemish government's own winter orthomosaic.
 * It fills the half of our corridor PDOK does not reach, and it is polite
 * about the border: over the Netherlands it answers with a fully transparent
 * tile rather than a blank one, so the two layers simply stack.
 *
 * Two things the capabilities document had to settle: the pyramid is called
 * GoogleMapsVL (plain web mercator under another name) and the style must be
 * empty — asking for 'default' is refused with a 400.
 */
export function flemishLayer() {
  const provider = new WebMapTileServiceImageryProvider({
    url:
      `${VL_WMTS}?service=WMTS&request=GetTile&version=1.0.0&layer=omwrgb25vl` +
      '&style=&format=image/png&tilematrixset=GoogleMapsVL' +
      '&TileMatrix={TileMatrix}&TileRow={TileRow}&TileCol={TileCol}',
    layer: 'omwrgb25vl',
    style: '',
    format: 'image/png',
    tileMatrixSetID: 'GoogleMapsVL',
    tilingScheme: new WebMercatorTilingScheme(),
    maximumLevel: 19,
    rectangle: VL_RECTANGLE,
    credit: 'Orthofoto Vlaanderen',
  });
  provider.errorEvent.addEventListener(() => {});
  const layer = new ImageryLayer(provider);
  layer.brightness = 1.04;
  layer.saturation = 1.04;
  return layer;
}

/**
 * Dutch buildings as LoD 2.2 3D Tiles — real roof shapes from BAG footprints
 * and AHN heights, streamed for the whole country. Nothing to build and
 * nothing to store: this is what the Alps would need a week of work to match.
 */
export const dutchBuildings = () =>
  Cesium3DTileset.fromUrl(`${PDOK_3D}/gebouwen/3dtiles?f=json`, {
    maximumScreenSpaceError: 16,
    skipLevelOfDetail: true,
    preferLeaves: true,
  });

/**
 * Google's Photorealistic 3D Tiles: photogrammetry of some 2500 cities,
 * streamed as 3D Tiles straight into CesiumJS. Everything else in this file
 * is a free national dataset we are allowed to keep; this one is metered,
 * must be streamed live, may not be baked or derived from, and carries its
 * attribution as a condition. So it is a switch and not the default, and the
 * switch has to be asked for by hand: `?tiles=google`.
 *
 * What it replaces is not a layer but the whole world. The photogrammetry
 * already contains the ground, so our terrain and our twelve orthophotos and
 * our baked footprints would all stand inside it, z-fighting. Google mode
 * therefore hides the globe and leaves our scenery unbuilt, which makes the
 * flag an honest A/B: the same approach, flown twice, judged by eye.
 *
 * The key is the one from `keys.json`, restricted to this origin. Cesium's
 * helper is used rather than a hand-made tileset because Google's child tiles
 * carry a session parameter that has to be threaded through every request,
 * and the helper does that.
 *
 * `onlyUsingWithGoogleGeocoder` is Google's condition that these tiles not be
 * shown alongside a competing geocoder. We have no geocoder at all — the
 * viewer is built with `geocoder: false` — so the condition holds, and saying
 * so here keeps Cesium from printing a warning about it on every load.
 */
export const googleTiles = (key) =>
  createGooglePhotorealistic3DTileset(
    { key, onlyUsingWithGoogleGeocoder: true },
    {
      // One option, and it is the one the terms require: the credit goes on
      // the picture rather than into a collapsed "data attribution" panel.
      //
      // Refinement is left at Cesium's defaults on purpose. An earlier
      // version of this passed `maximumScreenSpaceError: 16` with a comment
      // about tuning it for a moving camera — 16 *is* the default, and the
      // `preferLeaves` the comment also claimed was never set, so the whole
      // block did nothing while telling the next reader it had been thought
      // about. Found by review. Whether a flight wants different numbers
      // from a flythrough is a real question and an unmeasured one; it will
      // be answered here when somebody has flown it both ways.
      showCreditsOnScreen: true,
    },
  );

/**
 * South Tyrol at 20 cm, from the province's own 2023 orthomosaic — the one
 * layer that makes Bolzano, the Dolomites and the Vinschgau read as ground
 * rather than as 10 m satellite mush. CC BY 4.0 per the dataset's own
 * metadata record, and CORS is answered for our origin.
 *
 * The URL ends in .png because that is the path MapProxy publishes, but a
 * tile with imagery on it comes back as JPEG. Cesium goes by the content
 * type, so both are fine.
 */
/**
 * Italy at 50 cm, the whole country, through our own proxy.
 *
 * The service splits its photography into two layers on the UTM zone
 * boundary, 32 west and 33 east, and publishes a group layer over both.
 * Asking for the group is the same request as asking for both by name —
 * measured over Rome, byte for byte — and it is one name instead of two.
 */
export function italianLayer() {
  const provider = new WebMapServiceImageryProvider({
    url: ITALY_WMS,
    layers: 'OI.ORTOIMMAGINI.2012',
    parameters: {
      version: '1.3.0',
      format: 'image/jpeg',
      transparent: false,
      styles: '',
      // The service keeps its tile index on a NAS it cannot always reach, and
      // when it cannot it answers HTTP 200 with a MapServer ServiceException
      // labelled `Content-Type: image/jpeg`. Cesium cannot decode that, fails
      // the tile, and draws a coarse ancestor stretched over the ground
      // instead — which is exactly the green smear this layer was added to
      // remove, now with a working service behind it.
      //
      // Asking for a blank exception turns that into a 334-byte fully
      // transparent PNG: nothing is drawn, the Sentinel-2 base shows through
      // for that one tile, and nginx can tell the two apart by content type
      // and refuse to cache the failure.
      //
      // December 2026: the service stopped accepting that WMS 1.1 name and
      // answered every tile in Italy with the blank, so Alghero flew on
      // Sentinel-2. The 1.3 name is BLANK, and a failure is now a plain
      // white JPEG of 1.6 kB, which NODATA below turns transparent; nginx
      // refuses to cache anything that small.
      exceptions: 'BLANK',
    },
    tilingScheme: new WebMercatorTilingScheme(),
    tileWidth: 256,
    tileHeight: 256,
    rectangle: ITALY_RECTANGLE,
    // 50 cm is level 18 at this latitude, near enough. Past that Cesium
    // stretches what it has, which is the honest thing to show.
    maximumLevel: 18,
    credit: 'Ortofoto AGEA 2012 — Geoportale Nazionale, MASE',
  });
  provider.errorEvent.addEventListener(() => {});
  // The service refuses scales smaller than 1:100,000, which is level 12 and
  // below; the Sentinel-2 base already covers that view.
  const layer = new ImageryLayer(blankBelow(provider, 13));
  layer.colorToAlpha = NODATA;
  layer.colorToAlphaThreshold = NODATA_THRESHOLD;
  layer.brightness = 1.04;
  layer.saturation = 1.06;
  return layer;
}

/**
 * Tuscany at 20 cm over the national 50 cm — Florence, Pisa, Siena, Elba.
 *
 * The tiles are 512 rather than 256 on purpose. Regione Toscana burns its
 * source line into every answer, once per request, down the left edge: at
 * 256 that is a column of grey text every 256 pixels of screen. At 512 it is
 * half as often, and it is their notice to make. Measured, it occupies the
 * leftmost 30 pixels and nothing else.
 */
export function tuscanLayer() {
  const provider = new WebMapServiceImageryProvider({
    url: TUSCANY_WMS,
    layers: 'rt_ofc.5k24.32bit',
    parameters: {
      version: '1.3.0',
      format: 'image/jpeg',
      transparent: false,
      styles: '',
    },
    tilingScheme: new WebMercatorTilingScheme(),
    tileWidth: 512,
    tileHeight: 512,
    rectangle: TUSCANY_RECTANGLE,
    maximumLevel: 19,
    credit: 'Ortofoto 2024/2025 Regione Toscana CC BY 4.0',
  });
  provider.errorEvent.addEventListener(() => {});
  const layer = new ImageryLayer(blankBelow(provider, 13));
  layer.colorToAlpha = NODATA;
  layer.colorToAlphaThreshold = NODATA_THRESHOLD;
  layer.brightness = 1.02;
  layer.saturation = 1.03;
  return layer;
}

export function southTyrolLayer() {
  const provider = new UrlTemplateImageryProvider({
    url: SOUTH_TYROL,
    maximumLevel: 19,
    rectangle: SOUTH_TYROL_RECTANGLE,
    credit: 'Orthofoto Südtirol 2023',
  });
  provider.errorEvent.addEventListener(() => {});
  const layer = new ImageryLayer(provider);
  layer.brightness = 1.03;
  layer.saturation = 1.04;
  return layer;
}

/**
 * Austria at 30 cm, from basemap.at — Innsbruck in its valley, Zell am See,
 * Salzburg. Open Government Data Austria, CC BY 4.0, which is why the
 * attribution carries their wording verbatim ("Data source: basemap.at").
 */
export function austrianLayer() {
  const provider = new UrlTemplateImageryProvider({
    url: BASEMAP_AT,
    maximumLevel: 19,
    rectangle: AT_RECTANGLE,
    credit: 'Data source: basemap.at',
  });
  provider.errorEvent.addEventListener(() => {});
  const layer = new ImageryLayer(provider);
  layer.colorToAlpha = AT_NODATA;
  layer.colorToAlphaThreshold = AT_THRESHOLD;
  layer.brightness = 1.03;
  layer.saturation = 1.04;
  return layer;
}

/**
 * SWISSIMAGE, 10 cm, over Switzerland. It goes on top of the IGN layer because
 * it is the best imagery available there, and because it carries the frontier
 * across without a seam.
 *
 * It used to key a grey no-data tile out as well, and that key is gone for the
 * same reason the French one changed: swisstopo no longer serves it. Twenty-
 * four tiles at zoom 14 and 17, spread over the parts of this rectangle that
 * are French, Italian, German and Austrian, all came back as real photographs
 * — none a no-data sheet. The key was therefore dissolving nothing but real
 * pixels: up to 0.94% of a tile, and 1.39% over Bern, which is inside
 * Switzerland and never had a no-data tile to begin with.
 */
export function swissLayer() {
  const layer = new ImageryLayer(
    new UrlTemplateImageryProvider({
      url: SWISSIMAGE,
      maximumLevel: 18,
      rectangle: SWITZERLAND,
      credit: 'swisstopo SWISSIMAGE',
    }),
  );
  layer.brightness = 1.02;
  return layer;
}

/**
 * The thirteen German services, coarse to fine in the only sense that matters
 * here: they do not overlap in coverage, only in bounding box, and the white
 * key sorts that out. Ten of the thirteen are 20 cm, NRW is 10 and Bavaria 40.
 *
 * With the 65-sample terrain grid Cesium selects at most terrain zoom
 * plus one for a 256 px Mercator image. Skip the layer altogether where
 * even that would yield a blank texture. Keep blankBelow for latitude.
 */
export function germanLayers() {
  return GERMANY.map(([code, host, name, west, south, east, north]) => {
    const layer = new ImageryLayer(
      blankBelow(
        new WebMapServiceImageryProvider({
          url: `https://${host}`,
          layers: name,
          parameters: {
            version: '1.3.0',
            format: 'image/jpeg',
            transparent: false,
            styles: '',
          },
          tilingScheme: new WebMercatorTilingScheme(),
          tileWidth: 256,
          tileHeight: 256,
          rectangle: Rectangle.fromDegrees(west, south, east, north),
          maximumLevel: 19,
          credit: `GeoBasis-DE/${code}`,
        }),
        13,
      ),
      { minimumTerrainLevel: 12 },
    );
    layer.colorToAlpha = NODATA;
    layer.colorToAlphaThreshold = NODATA_THRESHOLD;
    return layer;
  });
}

/**
 * Six more, added 2026-12-26 because the sharp die kept landing in France:
 * Wallonia, Czechia, Poland, Estonia, Japan and Quebec. All keyless, all with
 * CORS, measured at one to twenty points each for what they answer inside and
 * outside their own ground (docs/scenery-sources.md).
 *
 * `floor` is where they start. Below it Sentinel-2 is as sharp as the screen
 * can show, and Japan's and Estonia's coarse levels are somebody's satellite
 * mosaic of the neighbours. The blank below the floor is also what Cesium
 * stretches when a tile further in is a 404, which is how "not our country"
 * is said by most of these.
 */
function extraLayer({ url, max, floor, box, credit, key, inside }) {
  const [south, west, north, east] = box;
  const provider = blankBelow(new UrlTemplateImageryProvider({
    url,
    tilingScheme: new WebMercatorTilingScheme(),
    maximumLevel: max,
    rectangle: Rectangle.fromDegrees(west, south, east, north),
    credit,
  }), floor);
  if (inside) {
    // Not a box but an outline: a tile whose middle is outside it is blank.
    const inner = provider.requestImage.bind(provider);
    provider.requestImage = (x, y, level, request) => {
      const n = 2 ** level;
      const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 0.5)) / n))) * 180) / Math.PI;
      return inside(lat, ((x + 0.5) / n) * 360 - 180) ? inner(x, y, level, request) : Promise.resolve(BLANK);
    };
  }
  provider.errorEvent.addEventListener(() => {});
  const layer = new ImageryLayer(provider, { minimumTerrainLevel: floor });
  if (key) {
    [layer.colorToAlpha, layer.colorToAlphaThreshold] = key;
  }
  return layer;
}
const wms3857 = (base, layers) =>
  `${base}?service=WMS&version=1.3.0&request=GetMap&layers=${layers}&styles=&crs=EPSG:3857` +
  '&bbox={westProjected},{southProjected},{eastProjected},{northProjected}&width=256&height=256&format=image/jpeg';

/** Wallonia, 25 cm, the latest flight. Pure white outside, like its neighbours. */
export const wallonianLayer = () => extraLayer({
  url: wms3857('https://geoservices.wallonie.be/arcgis/services/IMAGERIE/ORTHO_LAST/MapServer/WMSServer', '0'),
  max: 19, floor: 12, box: EXTRA_BOXES.wallonia, credit: 'SPW Wallonie', key: [NODATA, NODATA_THRESHOLD],
});
/** Czechia, ČÚZK: 12 to 20 cm and transparent or a 404 past the border. */
export const czechLayer = () => extraLayer({
  url: 'https://ags.cuzk.gov.cz/arcgis1/rest/services/ORTOFOTO_WM/MapServer/tile/{z}/{y}/{x}',
  max: 19, floor: 12, box: EXTRA_BOXES.czechia, credit: 'ČÚZK',
});
/** Poland, GUGiK. Its air bases and the airports that share one are coarsened on purpose (dice.js). */
export const polishLayer = () => extraLayer({
  url: 'https://mapy.geoportal.gov.pl/wss/service/PZGIK/ORTO/WMTS/StandardResolution?SERVICE=WMTS&REQUEST=GetTile'
    + '&VERSION=1.0.0&LAYER=ORTOFOTOMAPA&STYLE=default&FORMAT=image/jpeg&TILEMATRIXSET=EPSG:3857'
    + '&TILEMATRIX=EPSG:3857:{z}&TILEROW={y}&TILECOL={x}',
  max: 19, floor: 12, box: EXTRA_BOXES.poland, credit: 'GUGiK',
});
/** Estonia. TMS, so y counts from the south; one flat slate blue past the border and at sea. */
export const estonianLayer = () => extraLayer({
  url: 'https://tiles.maaamet.ee/tm/tms/1.0.0/foto@GMC/{z}/{x}/{reverseY}.jpg',
  max: 18, floor: 14, box: EXTRA_BOXES.estonia, credit: 'Maa- ja Ruumiamet',
  key: [Color.fromBytes(34, 56, 70), 0.012],
});
/**
 * Slovenia, 25 cm, since 27 December. The survey's own server (GURS) answers a
 * 503, as it did the day before; the Forest Service (ZGS) serves the same
 * photograph from a GeoServer that does answer. White outside the country.
 */
export const slovenianLayer = () => extraLayer({
  url: wms3857('https://prostor.zgs.gov.si/geoserver/wms', 'pregledovalnik:DOF_2025'),
  max: 19, floor: 12, box: EXTRA_BOXES.slovenia, credit: 'GURS / ZGS', key: [NODATA, NODATA_THRESHOLD],
});
/** Japan, the GSI's seamless photograph: aerial from zoom 14, a 404 where there is none. */
export const japaneseLayer = () => extraLayer({
  url: 'https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{z}/{x}/{y}.jpg',
  max: 18, floor: 14, box: EXTRA_BOXES.japan, credit: 'GSI Japan',
});
/** Quebec. Outside the province this service answers a smear, hence the outline. */
export const quebecLayer = () => extraLayer({
  url: wms3857('https://servicesmatriciels.mern.gouv.qc.ca/erdas-iws/ogc/wms/Imagerie_Continue', 'Imagerie_GQ'),
  max: 19, floor: 13, box: EXTRA_BOXES.quebec, credit: 'Gouvernement du Québec', inside: inQuebec,
});

/**
 * NAIP, 60 cm, over the lower forty-eight. The US had nothing but the 10 m
 * Sentinel base, which at Mountain Air (2NC0) is a green smear with a grey
 * thread in it; NAIP shows the runway on the ridge, the golf course beside it
 * and the ponds. Public domain, USDA, served by USGS with CORS open.
 *
 * The cached tile service stops at zoom 16, so this asks the image service
 * itself for each tile in Web Mercator. `jpgpng` answers JPEG where there is
 * imagery and a transparent PNG where there is not, which is the seam with
 * Canada, Mexico and the sea taken care of without a colour key.
 *
 * It is also slow: the image service mosaics every tile it is asked for, and
 * on 28 December 2026 one tile took 4 to 51 s (twelve tiles over LAX, JFK,
 * Denver and Asheville, zoom 15 to 17, median 16 s). So it only asks for
 * what the cache below (`usCachedLayers`) cannot give: its levels 16 and 17,
 * which at 512 px are the 1 m and 0.5 m of a 256 px zoom 17 and 18. Until
 * 28 December it asked from level 11, and every one of those coarser tiles
 * was the same photograph the cache answers in a tenth of a second, queued
 * in front of the sharp tiles under the aeroplane.
 */
const NAIP =
  'https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer/exportImage' +
  '?bbox={westProjected},{southProjected},{eastProjected},{northProjected}' +
  '&bboxSR=3857&imageSR=3857&size=512,512&format=jpgpng&f=image';
const LOWER_48 = Rectangle.fromDegrees(-125, 24.4, -66.9, 49.4);
// The finest level the cache has, and the first one NAIP is asked for: NAIP's
// 512 px tile at level 16 is the cache's 256 px tile at 17, one step sharper.
const US_CACHE_MAX = 16;
const NAIP_FLOOR = US_CACHE_MAX;

export function usLayer() {
  const provider = blankBelow(
    new UrlTemplateImageryProvider({
      url: NAIP,
      tilingScheme: new WebMercatorTilingScheme(),
      // One export instead of four at the same metres per pixel.
      tileWidth: 512,
      tileHeight: 512,
      maximumLevel: 17,
      rectangle: LOWER_48,
      credit: 'USDA NAIP via USGS The National Map',
    }),
    NAIP_FLOOR,
  );
  provider.errorEvent.addEventListener(() => {});
  return new ImageryLayer(provider, { minimumTerrainLevel: NAIP_FLOOR - 1 });
}

/**
 * USGS's own tile cache of the same photograph, `USGSImageryOnly`: NAIP at
 * 1 m over the lower forty-eight, and over Hawaii and Puerto Rico, which NAIP
 * Plus does not cover at all. Public domain, CORS open, and a tile is a file
 * rather than a mosaic made to order: 0.07 to 0.47 s over ten US airports on
 * 28 December 2026, against 4 to 51 s for the same ground from NAIP above.
 * It stops at zoom 16 (1.9 m a pixel at 37° N), and from zoom 17 it is NAIP
 * on top that sharpens it.
 *
 * So the US ground is a photograph within a second instead of Sentinel's
 * 10 m smear for the half minute NAIP took, at 12,265 American fields in the
 * index (12,227 in the lower forty-eight, 22 in Hawaii, 16 in Puerto Rico).
 *
 * Outside the US its answers are of three kinds, measured at 28 points
 * across Canada, Mexico, the Bahamas, the Gulf and the oceans round Hawaii
 * and Puerto Rico: a sheet of pure white at zoom 11 and 12, pure black
 * (0,0,0 in every pixel) from 13 on, or a 404. Hence the floor at 13 and the
 * black key. Pure black is rare in a real photograph: of 78 land tiles at
 * zoom 14 and 16, 0.003 % of pixels come within ±3 of it, and the black
 * edge along the Detroit River had no grey fringe to leave behind.
 *
 * Alaska is left out: the cache has 10 m SPOT there, no better than the base.
 */
const USGS_CACHE =
  'https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}';
const US_CACHE_FLOOR = 13;
const US_NODATA = Color.BLACK;
const US_NODATA_THRESHOLD = 0.012;
export const usCachedLayers = () => Object.values(US_CACHE_BOXES).map((box) => extraLayer({
  url: USGS_CACHE,
  max: US_CACHE_MAX, floor: US_CACHE_FLOOR, box, credit: 'USGS The National Map: Orthoimagery',
  key: [US_NODATA, US_NODATA_THRESHOLD],
}));
