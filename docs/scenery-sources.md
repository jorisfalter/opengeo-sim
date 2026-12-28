# Where the ground comes from, and where it could come from next

The simulator's one defensible advantage is ground resolution. It does not draw
a global satellite layer; it streams national open orthophoto, which in the
covered countries is one to two orders of magnitude sharper than what a
commercial simulator ships. The measured contrast: Infinite Flight advertises
15 m per pixel worldwide, PDOK serves the Netherlands at about 8 cm. At 15 m a
house is four pixels. At 8 cm you can count the roof tiles.

That advantage has a mirror image, and it is the reason this document exists.
Outside the covered rectangles the globe falls back to Sentinel-2 at 10 m, and
the product becomes an ordinary browser flight simulator with two aeroplanes.
Coverage breadth is therefore worth more than a third aeroplane.

## What is wired in today

| Region | Service | Stated resolution |
| --- | --- | --- |
| France | IGN BD ORTHO, Géoplateforme WMTS | 20 cm |
| Switzerland | swisstopo SWISSIMAGE | 10 cm |
| Netherlands | Kadaster/PDOK luchtfoto RGB | ~8 cm |
| Flanders | Vlaanderen OMW WMTS | 25 cm |
| South Tyrol | Autonome Provinz Bozen, Aerial 2023 | — |
| Austria | basemap.at bmaporthofoto30cm | 30 cm |
| Germany, 14 states | thirteen Land WMS services (Berlin shares Brandenburg's) | 10–40 cm |
| Spain | PNOA máxima actualidad, IDEE WMTS | 25 cm |
| Portugal, mainland | DGT Ortofotos 2018, WMS | 25 cm |
| Wallonia | SPW ORTHO_LAST, WMS | 25 cm |
| Czechia | ČÚZK Ortofoto, XYZ | 12–20 cm |
| Poland | GUGiK ORTOFOTOMAPA, WMTS | 25 cm, zoom 19 |
| Estonia | Maa- ja Ruumiamet, TMS | zoom 18 |
| Japan | GSI seamlessphoto, XYZ | zoom 18 |
| Quebec, south | Imagerie continue, WMS | zoom 19 |
| Slovenia | GURS DOF through the Forest Service (`prostor.zgs.gov.si`), WMS | 25 cm, zoom 19, white outside |
| United States: lower 48 | USGS `USGSImageryOnly` tile cache (zoom 13–16), USDA NAIP Plus `exportImage` over it (its levels 16–17) | 1.9 m from the cache, then 60 cm |
| Hawaii, Puerto Rico | USGS `USGSImageryOnly` tile cache, zoom 13–16 | ~2 m |

The last one is from 2026-12-27, the six before it from 2026-12-26. What was tried that day and left out:

| Country | Why not |
| --- | --- |
| Luxembourg | the service timed out from three different networks; try again |
| United States on the sharp die | NAIP took 13–45 s a tile or gave up. Since 2026-12-28 the cached `USGSImageryOnly` (1.9 m) lies under it, so the ground is a photograph at once, but the 60 cm detail still waits for NAIP |
| Slovakia | 503 |
| Norway | the official host did not answer |
| Denmark | needs a token |
| Croatia, Taiwan | a watermark in the picture |
| Lithuania, New South Wales | reuse terms not clear enough |
| Queensland | 2–6 s a tile |

**The US, 2026-12-28.** NAIP alone was the US photograph, and its image
service mosaics every tile to order: twelve tiles over LAX, JFK, Denver and
Asheville at zoom 15 to 17 took 4 to 51 s each, median 16 s. Until they came
the ground was Sentinel-2. USGS's tile cache of the same imagery
(`basemap.nationalmap.gov/.../USGSImageryOnly/MapServer/tile/{z}/{y}/{x}`,
public domain, CORS `*`) answered the same ground at ten US fields in 0.07 to
0.47 s, up to zoom 16, also over Hawaii and Puerto Rico. Outside the US it
answers pure white at zoom 11–12 and pure black (or a 404) from 13, so the
layer starts at 13 and keys black out; some coastal tiles are PNG with the sea
transparent. NAIP is now asked only for its levels 16 and 17, the detail the
cache does not have. `npm run test:usimagery` (`-- --live` asks the service).

Outside their own ground they behave differently, and that decides how each
is stacked: Wallonia is white (keyed out, like Flanders), Czechia, Poland and
Japan are transparent or a 404, Estonia is one flat slate blue (keyed out),
and Quebec fills the rest of the world with a smear, so only tiles whose
middle is inside a coarse outline are asked for (`src/fly/outlines.js`).

Germany was added on 2026-11-17, after the survey below turned into a bug
report: standing at Wiesbaden the ground was a pale grey-brown smear, which
turned out to be two separate faults stacked on each other. There was no
German imagery at all, and the French layer was stretching its zoom-12 world
mosaic over the gap. Both are written up in `flight-view.md`, under "A third
thing the no-data tile does, which is worse" and "Germany, which is thirteen
services".

## What is available (the German rows are now wired in)

Measured on 2026-11-10. For each service one tile was fetched over a point
inside its coverage, with `Origin: https://opengeo.ai-tigers.com` on the
request, and the response body decoded. A service is listed here only if it
answered 200, returned a decodable image, and carried an
`Access-Control-Allow-Origin` header — without that header the browser cannot
use it at all, whatever the licence says. The standard deviation of the pixel
values is given because it separates a photograph from a flat no-data sheet: a
canned tile measures 0, the photographs below measure 15 to 72.

| Region | Endpoint / layer | Protocol | GSD | Tile | σ |
| --- | --- | --- | --- | --- | --- |
| Luxembourg | `wmts1.geoportail.lu` `ortho_latest` | WMTS, z/x/y on `GLOBAL_WEBMERCATOR_4_V3` | — | 32 kB | 63.0 |
| Wallonia | `geoservices.wallonie.be` `ORTHO_LAST` | WMS 1.3.0, EPSG:3857 | — | 491 kB | 45.5 |
| DE North Rhine-Westphalia | `www.wms.nrw.de/geobasis/wms_nw_dop` `nw_dop_rgb` | WMS | 10 cm | 481 kB | 36.5 |
| DE Bavaria | `geoservices.bayern.de/od/wms/dop/v1/dop40` `by_dop40c` | WMS | 40 cm | 643 kB | 48.3 |
| DE Baden-Württemberg | `owsproxy.lgl-bw.de` `IMAGES_DOP_20_RGB` | WMS | 20 cm | 224 kB | 35.5 |
| DE Hesse | `gds-srv.hessen.de` `he_dop20_rgb` | WMS | 20 cm | 495 kB | 20.1 |
| DE Lower Saxony | `opendata.lgln.niedersachsen.de` `ni_dop20` | WMS | 20 cm | 574 kB | 37.6 |
| DE Rhineland-Palatinate | `geo4.service24.rlp.de/wms/rp_dop20.fcgi` `rp_dop20` | WMS | 20 cm | 232 kB | 25.4 |
| DE Schleswig-Holstein | `dienste.gdi-sh.de/WMS_SH_DOP20col_OpenGBD` `sh_dop20_rgb` | WMS | 20 cm | 322 kB | 20.9 |
| DE Saxony | `geodienste.sachsen.de` `sn_dop_020` | WMS | 20 cm | 462 kB | 35.4 |
| DE Saxony-Anhalt | `geodatenportal.sachsen-anhalt.de` `lsa_lvermgeo_dop20_2` | WMS | 20 cm | 318 kB | 17.5 |
| DE Thuringia | `geoproxy.geoportal-th.de` `th_dop` | WMS | 20 cm | 656 kB | 44.1 |
| DE Mecklenburg-Vorpommern | `geodaten-mv.de/dienste/adv_dop` `mv_dop` | WMS | 20 cm | 613 kB | 41.3 |
| DE Brandenburg **and Berlin** | `isk.geobasis-bb.de/mapproxy/dop20c` `bebb_dop20c` | WMS | 20 cm | 368 kB | 44.5 |
| DE Saarland | `geoportal.saarland.de/freewms/dop2016` `sl_dop2016` | WMS | 2016 vintage | 431 kB | 23.8 |
| Spain | `ign.es/wmts/pnoa-ma` `OI.OrthoimageCoverage` | WMTS, GoogleMapsCompatible | — | 22 kB | 38.1 |
| Czechia | `ags.cuzk.cz` `ORTOFOTO_WM` | ArcGIS tile, z/y/x | — | 42 kB | 45.8 |
| Poland | `mapy.geoportal.gov.pl` `ORTOFOTOMAPA` | WMTS, `EPSG:3857:{z}` | — | 10 kB | 45.0 |
| Estonia | `tiles.maaamet.ee` `foto@GMC` | **TMS — y is flipped** | — | 12 kB | 33.4 |
| Portugal | `ortos.dgterritorio.gov.pt` `ortoSat2023` | WMS | satellite | 226 kB | 44.3 |
| Japan | `cyberjapandata.gsi.go.jp/xyz/seamlessphoto` | XYZ | — | 23 kB | 38.2 |
| United States | `basemap.nationalmap.gov` `USGSImageryOnly` | ArcGIS tile, z/y/x | — | 17 kB | 20.3 |
| Australia (NSW) | `maps.six.nsw.gov.au` `NSW_Imagery` | ArcGIS tile, z/y/x | — | 22 kB | 72.0 |

Fourteen of Germany's sixteen states answer without a key. The two holes are
Hamburg and Bremen, and they are real holes rather than an oversight here:
Brandenburg's service is a joint Berlin–Brandenburg one and covers Berlin
(verified over Tegel, σ 15.5), but it answers a sheet of pure white over
Hamburg, so a neighbour's service does not quietly fill in a city state.

## What is not available

| Region | What happened |
| --- | --- |
| Germany, nationwide (BKG DOP20) | `wms_dop` and `wmts_dop` both answer **403** on `sgx.` and `sg.geodatenzentrum.de`. A free registration reportedly returns a token embedded in the URL path, and one such token would replace all fourteen state services with a single uniform 20 cm layer. **This is the one decision worth taking before writing any code.** |
| DE Hamburg, DE Bremen | No working endpoint found; every candidate 404s. |
| Denmark | `api.dataforsyningen.dk` serves capabilities but answers 403 on GetMap. Needs a free Dataforsyningen token. |
| Norway | `opencache.statkart.no` is unreachable from this host (`No route to host`). Worth retrying from elsewhere before concluding anything. |
| Slovenia | **Superseded 2026-12-27:** `storitve.eprostor.gov.si` still answers 503, but the Forest Service serves the same 25 cm photograph, see above. |
| Slovakia | `zbgisws.skgeodesy.sk` 404 on every WMTS form tried. |
| New Zealand | `basemaps.linz.govt.nz` 400 — requires an API key. |
| United Kingdom | Not a missing endpoint but a licence. Ordnance Survey's WMTS answers **401** without an API key, which breaks the keyless rule. The national aerial photography — APGB, flown by Getmapping and Bluesky — is not open data: Natural Resources Wales' own metadata for the copy it holds says the licence limits it to internal use. So Britain stays on Sentinel-2 at 10 m, and the only thing worth adding there is OpenStreetMap's buildings, which is what the three London boxes are. |
| Catalonia | ICGC 500; moot, since PNOA covers it. |
| Lombardy, Trentino | Service renamed or DNS gone. **Superseded:** Italy does have a national open ortho — see "Italy, the round that settled it" below. |

## Italy, measured again (2026-11-28)

Asked for twice in one evening — "en hebben we Italië al?" and, over Perugia,
"echt scherp ziet Italië er toch niet uit". Both are right: outside South
Tyrol, Italy is Sentinel-2 at 10 m, and Umbria is outside South Tyrol.

What there is, measured rather than remembered:

**The imagery exists and it is good.** Umbria publishes the AGEA 2020
orthophoto as a public WMS at
`siat.regione.umbria.it/arcgis/services/public/ORTOFOTO_2020_WGS84_UTM33N/MapServer/WMSServer`,
20 cm, EPSG:4326 among others, bounding box 11.83–13.31 E, 42.33–43.65 N. A
512-pixel GetMap over Perugia airport comes back in a second with the runway,
the markings and the taxiway holding points all legible. So the question for
Italy is not whether the photography is there.

**Two things stop it being used.** The first is the licence, and it is
explicit. UMBRIAGEO's own terms page: *"Nel caso delle ortofoto digitali il
servizio WMS può essere usato esclusivamente per una visualizzazione della
risorsa. Per qualsiasi elaborazione necessaria per pubblicazioni e/o altri
utilizzi occorre chiedere apposita autorizzazione"*, under a general heading
*"LIMITI DI UTILIZZO PER I SERVIZI WMS NON OPEN DATA"* which adds *"Non
possono essere utilizzati per attività commerciali"*, and the layer itself is
marked *"© 2020 AGEA - TUTTI I DIRITTI RISERVATI"*. A public website is a
publication. This is the United Kingdom's situation again: not a missing
endpoint, a licence.

The second is smaller and would matter anyway: `siat.regione.umbria.it` does
not serve its intermediate certificate, so `curl` refuses it outright
(`unable to get local issuer certificate`). Chrome recovers by chasing the
issuer itself; Firefox and Safari are less forgiving. A layer that works in
one browser is worse than no layer.

**The national picture changed this year, and in the right direction.** AGEA
flies the whole country every year at 20 cm, and its new GeoPortal
(`geoportale.agea.gov.it`) now states, in its legal notes: *"Le ortofoto RGB,
in formato GeoTiff, scaricabili dal GeoPortale AgEA sono messe a disposizione
per il riutilizzo alle condizioni della licenza Creative Commons BY 4.0."*
That is a proper open licence over all of Italy, and it cites the EU
high-value-datasets regulation (UE) 2023/138 as the reason.

What it does not have is a service. The portal offers GeoTIFF downloads a
sheet at a time, with no WMS, WMTS or tile endpoint — so using it would mean
fetching the country, cutting a pyramid and hosting it, which is a different
project from streaming somebody else's. Every other layer in this simulator
is a URL.

So Italy stays as it is for now, and the open question is no longer "is there
an endpoint" but "is any region serving the AGEA imagery under AGEA's own
CC BY 4.0 rather than under its own older terms". Emilia-Romagna's
`servizigis.regione.emilia-romagna.it/wms/agea2023_rgb` is the next one to
read, and its metadata already warns that full use is reserved to the public
administration. Piedmont, Tuscany, Veneto and Sardinia are unmeasured.

**That round was run on 30 November, and the answer was not in any region.**
See the next section.

## Italy, the round that settled it (2026-11-30)

The question that started it was the right one to ask and the wrong one to
chase: *"dus het probleem is Umbrië? wat met Firenze?"* Umbria is one region
with one set of terms, and Italy has twenty. Seven services were measured,
and then the thing that actually solved it turned out not to be a region at
all.

### The region-by-region picture

| Region | Service | Verdict |
| --- | --- | --- |
| **Tuscany** | `www502.regione.toscana.it/ows_ofc/com.rt.wms.RTmap/wms?map=owsofc_rt` | **Wired in.** `rt_ofc.5k24.32bit`, 20 cm, whole region, EPSG:3857, JPEG, `Access-Control-Allow-Origin: *`, 0.38–0.70 s a tile. Catalogue record: *"La risorsa è liberamente accessibile e usabile con licenza CC BY 4.0"*, `useLimitation: Nessuna condizione applicabile`. |
| Umbria | `siat.regione.umbria.it/arcgis/...` | Licence, as before. |
| Sardinia | `webgis.regione.sardegna.it/geoserverraster/ows` | CORS open and the imagery is 2022 — and every tile carries *"Ortofoto © MASAF-AGEA 2022 — Tutti i diritti riservati"* burned across the middle. Not croppable and not ours to publish. |
| Emilia-Romagna | `servizigis.regione.emilia-romagna.it/wms/agea2023_rgb` | Serves `Agea2023_RGB` over the whole region in 0.68 s and sends **no** `Access-Control-Allow-Origin`. WebGL cannot upload a cross-origin texture without it, so Cesium cannot use it at all. |
| Veneto | `idt2-geoserver.regione.veneto.it/geoserver/wms` | `rv:ortofoto_agea_2024` exists, answers in 5.0 s, same missing CORS header. |
| Trentino | `siat.provincia.tn.it/geoserver/wms` | 170 layers, same missing header. |
| Piedmont | — | The endpoint named in the regional OSM list is from 2020, and that same thread records that the licence forbids re-serving the images. Unresolved, and now moot. |

So of the six that have the imagery, one may be published and reached.

### The service that covers the other nineteen regions

Italy does have a national one, and it had been written off in the previous
round on the strength of AGEA's download-only GeoPortal. The Ministry's
Portale Cartografico Nazionale serves AGEA's **2012 flight at 50 cm over the
whole country**:

```
http://wms.pcn.minambiente.it/ogc?map=/ms_ogc/WMS_v1.3/raster/ortofoto_colore_12.map
layer OI.ORTOIMMAGINI.2012     EPSG:3857     image/jpeg     ACAO: *
```

Its ISO 19115 record, fetched through the service's own CSW link, states the
terms in two sentences: `Nessuna Limitazione al Pubblico Accesso` and
`Questo servizio è ad accesso pubblico. Citare sempre la fonte del servizio.`
Public access, cite the source. Nothing on the Ministry's legal-notes page
contradicts it.

Four measurements decided the shape of the layer:

1. **The group layer is enough.** The photography is split on the UTM zone
   boundary into `…2012.32` and `…2012.33`, with a group layer over both.
   Asking for the group and asking for both by name returned byte-for-byte
   the same image over Rome, so it is one name instead of two.
2. **Outside Italy it answers the canned white sheet.** Pure 255,255,255,
   1,651 bytes, measured over Maribor and over Corsica — the same no-data
   tile IGN and PDOK serve, so the white key already in `providers.js`
   stops it at the border without a hand-cut mask.
3. **It refuses small scales.** Its own abstract: *"Il servizio è
   visualizzabile solo a scale superiori a 1:100.000"*, which is level 12 and
   below. `blankBelow(provider, 13)`, as for Portugal.
4. **It is http only.** The https hostname answers `301` back to http, so an
   https page refuses every tile as mixed content. This is the one service in
   the simulator that does not answer on its own hostname: nginx proxies it
   at `/it-ortho` and caches it, documented in the vps-mgmt change log at
   `docs/changes/2026-11-30-opengeo-italy-tile-proxy.md`. Vite's dev and
   preview servers carry the same path, so a local build draws Italy too.

Fifty centimetres is coarser than France's twenty or Spain's twenty-five. It
is also two hundred times Sentinel-2, which is what Biella, Perugia, Rome and
Palermo had the day before.

### The service answers, and then it does not

This has to be written down because it changes what the layer is worth.

The Ministry's service keeps its tile index on a NAS, and when it cannot
reach it, it answers **HTTP 200 with a MapServer ServiceException** — and
labels it `Content-Type: image/jpeg`:

```
msDrawMap(): Image handling error. Failed to draw layer named 'OI.ORTOIMMAGINI.2012.32'.
msShapefileOpen(): Unable to access file. (/ms_ogc/WMS_v1.3/raster/FUSO32\TILEINDEX\tile_32_12.shp)
msShapefileOpen(): Unable to access file. (\\192.168.65.12\nas1_vol1\DATI\ORTOFOTO\COLO...)
```

Cesium cannot decode that, fails the tile, and then does the worst possible
thing: it draws the nearest ancestor that layer *does* have, stretched. The
result is a green smear over the ground — which is exactly what this layer was
added to remove, now with a working service behind it.

Two fixes, one at each end:

- The layer asks for `EXCEPTIONS=application/vnd.ogc.se_blank`. A failure then
  comes back as a 334-byte fully transparent PNG. Nothing is drawn, the
  Sentinel-2 base shows through for that one tile, and no ancestor is
  stretched. The layer is never worse than it was before it existed.
- nginx refuses to cache it. A real tile is a JPEG, because that is what is
  asked for; a failure is a PNG, so `proxy_no_cache` keyed on
  `$upstream_http_content_type` keeps the failure out of the thirty-day
  cache. The next request for that tile asks the service again.

How often it fails was measured on 30 November, nine tiles per zoom level per
city, five levels each:

```
Biella    z14 5/9  z15 4/9  z16 5/9  z17 6/9  z18 3/9
Firenze   z14 6/9  z15 4/9  z16 5/9  z17 5/9  z18 4/9
Rome      z14 9/9  z15 9/9  z16 9/9  z17 9/9  z18 9/9
Palermo   z14 9/9  z15 9/9  z16 9/9  z17 9/9  z18 9/9
Venezia   z14 9/9  z15 9/9  z16 9/9  z17 9/9  z18 9/9
Napoli    z14 7/9  z15 1/9  z16 0/9  z17 0/9  z18 0/9
```

Pacing the requests 1.5 s apart changed nothing, so it is not a rate limit on
single requests. But a second sweep an hour later disagreed with the first on
both Venice and Turin — Turin was 6/6 and then 0/6 — which says the thing is
not positional either: **the service degrades under sustained use and
recovers**. Several hundred probe requests in one afternoon is more than it
wants, and the probing itself is the most likely reason the later numbers are
worse than the earlier ones. Measure it gently, in small batches, well apart.

The nginx cache is the practical answer: a tile that comes back once stays for
thirty days, so flying the same field twice costs the Ministry nothing.

### The watermark on Tuscany

Regione Toscana burns its source line down the left edge of every GetMap
answer, once per request: *"Fonte: Regione Toscana - Base informativa
Territoriale regionale art. 55 della L.R. 65/2014"*. Measured by requesting
the same ground twice, once shifted 64 pixels east, and differencing column by
column: the mark occupies the leftmost ~30 pixels and the rest of the image is
identical to within JPEG noise.

So it could be cropped off — the CORS header is open, a canvas could do it.
It is not, and the reason is in the older Geoscopio service's own abstract:
*"Per obblighi di licenza gli strati delle ortofoto sono visualizzabili solo
in abbinamento ai disclaimer dei rispettivi proprietari del dato"*. The layer
asks for 512-pixel tiles instead of 256, which halves how often the notice
appears, and leaves it there.

## Before any of this is wired in

Four things were deliberately **not** measured, and each can still sink a
candidate:

1. **Maximum zoom.** One tile at z16 proves the service answers. It does not
   prove it answers at z18, which is where the runway has to be sharp.
2. **No-data behaviour.** This is not a detail here — it is the bug that
   painted the Mediterranean white for weeks, and the Berlin–Brandenburg
   service was already caught answering pure white outside its coverage.
   Each new layer needs its out-of-coverage answer decoded before it gets a
   rectangle, and `ImageryLayer.colorToAlpha` has one colour slot per layer.
3. **Licence and attribution.** Several of these carry different licences
   (`dl-de/zero-2.0` for NRW, `CC BY 4.0` for Bavaria and
   Mecklenburg-Vorpommern, `dl-de/by-2-0` for Baden-Württemberg among the ones
   seen in passing, none verified against the service's own metadata). Every
   one needs its line in `ATTRIBUTION` in `src/fly/providers.js`.
4. **Rate limits.** A WMS reprojects on every request and has no tile cache
   behind it, so fifteen WMS layers behave very differently from fifteen WMTS
   layers under a flying aeroplane. The German states are all WMS.

## Why Germany first

Separately measured on the same day, through OpenSEO: the cheapest search terms
in this category are native-language head terms in exactly the countries where
the open orthophoto is sharp. `flugsimulator` is 9,900 searches a month in
Germany at keyword difficulty 10; `simulateur de vol` is 3,600 in France at 0;
the English `flight simulator` is 60 to 94. Germany is at once the largest
imagery gap and the cheapest audience, which is an unusually clean argument for
doing one thing next.

## A hostname that stopped being the hostname

North Rhine-Westphalia is 10 cm imagery over Düsseldorf, Cologne, Dortmund
and Essen, and on 22 November 2026 it was not there at all: a flight over
Düsseldorf showed the Sentinel-2 base, ten metres a pixel, smeared.

Nothing was wrong with the service. On 16 November 2026 the state renewed the
certificate for `wms.nrw.de` and put only `www.wms.nrw.de` in the subject
alternative name, so the bare host now fails hostname verification and every
browser refuses the connection before a request is made:
`ERR_CERT_COMMON_NAME_INVALID`, 68 of them in one pass over the airport.
Under `www.` the same service answers in about 200 ms with a real photograph
at every zoom to 19.

Two things worth keeping from this. A TLS failure is invisible from inside the
page — the fetch fails opaquely, the layer has no ancestor that loaded, and
the layer beneath it simply shows through, which looks exactly like a slow
connection and is how this was reported. And the check is one line per host:

```sh
echo | openssl s_client -connect $h:443 -servername $h -verify_hostname $h \
  -verify_return_error 2>&1 >/dev/null | grep -i 'verify error'
```

Run over all 22 imagery hosts this project uses, North Rhine-Westphalia was
the only one failing.

## A mosaic that does not stop at the border

PDOK's aerial photography reaches several kilometres into Germany before it
ends, on a curved coverage edge rather than on the frontier. Because it is
8 cm against North Rhine-Westphalia's 10, it used to sit on top of the German
layers — which put that edge straight across Weeze airport, half the runway
in a Dutch winter image and half in a German summer one, with a white seam
between them.

Resolution is the wrong tie-break between two countries. The stack now puts
the Netherlands and Flanders *under* the thirteen German services, so a
state's own photography wins over a neighbour's overspill. Nothing is lost on
the Dutch side: asked for ground at Gennep, Nijmegen, Venlo or Enschede, both
North Rhine-Westphalia and Lower Saxony answer the same 667-byte sheet of
pure 255,255,255 that the no-data key already removes, and PDOK shows
through. Measured from 2,600 m over EDLV, the seam went from 1.27% of the
frame to none of it.

## Spain, from one service

PNOA máxima actualidad, through the WMTS of the Infraestructura de Datos
Espaciales de España: 25 cm over the whole country including the Balearics
and the Canaries, CC BY 4.0, keyless, CORS open, 70 to 100 ms a tile. The
INSPIRE WMS serves the same ground with proper transparency outside it, and
takes 4 to 30 seconds a tile, which is not a service you can fly over.

Its pyramid fuses PNOA with a Sentinel-2 base, so outside Spain it answers
with stretched satellite rather than with a gap — there is no no-data colour
to key, and the layer has to be told where the country is. That was measured:
walking a real-versus-stretched test west to east for every tenth of a degree
of latitude. `docs/flight-view.md`, "Spain, and a border measured by walking
it", has the method and what it cost to get wrong.

## Portugal, and the layer that was not the obvious one

Added on 2026-11-24. DGT publishes two orthophoto services, and the one this
file pointed at for a year is the wrong one of the two.

The row in the survey above says `ortos.dgterritorio.gov.pt` `ortoSat2023`,
which is OrtoSat2023: a cloudless Pléiades-Neo mosaic of the mainland, 30 cm,
flown — or rather orbited — in 2023. It answers, it is quick enough, and the
layer that host serves under that name draws every tree in Portugal bright
red. It is the false-colour product. The true-colour one lives on a different
hostname under a different layer name, `geo.dgterritorio.gov.pt/wms/ortosat2023`
with `ortoSat2023-CorVerdadeira`, which no amount of reading the first
service's capabilities would have told you.

Looking for that turned up the better layer. DGT's OGC API lists its whole
orthophoto archive — 1995, 2004-06, 2007, 2010, 2012, 2015, 2018 and the 2023
satellite — and the 2018 one is **aerial photography at 25 cm**, the
country's own regular coverage, with a WMS of its own at
`geo.dgterritorio.gov.pt/wms/ortos2018`, layer `Ortos2018-RGB`. Compared side
by side over Lisbon, Cascais and Évora it is sharper than the satellite
mosaic — the threshold markings and the parked aeroplanes are crisp rather
than soft — and it answers in 0.2 to 0.5 s a tile against 0.4 to 0.8. Both
are CC BY 4.0 with an attribution condition, in their own SNIG records, and
both answer `Access-Control-Allow-Origin: *`.

So Portugal flies on five-year-old aerial photography rather than on
two-year-old satellite. Runways do not move, and the trade was sharpness.

Three things made it an afternoon's work rather than Spain's week:

- **It stops at its own border.** Beyond the coverage this service answers a
  667-byte sheet of pure 255,255,255 — measured over Badajoz, over the
  Atlantic and over Madeira, 100% white in all three. That is the same canned
  no-data tile Germany and PDOK serve, and the key that already removes it
  needed no changes. PNOA needed a measured coverage mask precisely because
  it does *not* do this: it falls back to Sentinel-2 and there is no colour
  to key.
- **It speaks EPSG:3857 and JPEG.** The OGC API - Maps endpoint, which is
  what DGT's own documentation points at, is PNG only — 60 kB a tile against
  10 to 13 — and it answers 500 to any bbox with a decimal point in it, which
  is every tile a map client will ever ask for. The WMS has neither problem.
- **Both banks of the Minho are now photographed twice**, once by each
  country. Portugal is added above Spain in the stack, so over Portuguese
  ground the Portuguese photograph wins and where it has none Spain shows
  through.

What is still missing is Madeira and the Azores: DGT's mainland coverage is
the mainland, and out there the islands are Sentinel-2. Madeira has its own
1:2000 orthophotography of 2018-19 in the SNIG catalogue, which is the next
thing to try if anyone wants to fly into Funchal.
