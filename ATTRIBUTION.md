# Attribution and data licences

Everything this project renders comes from open data. No API keys, no accounts.
This file lists what is used, under what licence, and what that requires. The
running apps show a short credit line; this is the long version.

## Code dependencies

| Package | Licence |
| --- | --- |
| CesiumJS | Apache-2.0 |
| **JSBSim** (flight dynamics, as WebAssembly) | **LGPL-2.1** |
| `@0x62/jsbsim-wasm` (the wrapper and build) | MIT |
| Leaflet | BSD-2-Clause |
| React, React-DOM, react-leaflet | MIT |
| Vite, vite-plugin-cesium | MIT |
| adm-zip, csv-parse, yauzl | MIT |
| lucide-react | ISC |

All permissive except JSBSim, which is LGPL-2.1 — the only copyleft component
in the project. The LGPL asks that whoever receives the program can replace the
library with their own build of it. That is satisfied here by construction: the
compiled JSBSim is shipped as its own file, `public/fdm/wasm/jsbsim_wasm.wasm`,
loaded at runtime by URL and never bundled into this project's JavaScript. Drop
in a different build of that file and the simulator uses it. So the LGPL applies
to that file and this project's own code stays MIT.

The aircraft and engine definitions in `public/fdm/aircraft` and
`public/fdm/engine` — the PC-24 with its FJ44s and the A380 with its Trent 900s
— are this project's own work, written against published figures rather than
adapted from FlightGear's aircraft library, which is why they are MIT too. The
same goes for the meshes in `src/fly/aircraft.js`: both aeroplanes are a few
dozen numbers rather than a downloaded model, and the licence question never
arises.

## Sounds

The engine is synthesised in the browser (`src/fly/sound.js`) and has no
source to credit. The eight cockpit sounds in `public/sounds/` — `cockpit`,
`approach-wind`, `windscreen-rain`, `runway-joints`, `touchdown`,
`reverse-thrust`, `gear-down` and `flaps` — are **not recordings**. They were
generated with OpenAI's sound generation in ChatGPT on 2026-12-24 and then
edited. In the browser they are looped with a short crossfade and levelled
against each other and the engine (see `RECORDED` in `src/fly/sound.js`).
No real aircraft, airport or cockpit was recorded to make them, and they must
not be presented as field recordings of any particular type. They are shipped
as part of this repository; the simulator only downloads them after the
visitor switches sound on.

The radio altimeter's voice, `public/sounds/callouts.mp3` ("five hundred",
"fifty", "retard" and eight more words), is synthetic speech: **CMU Flite**
with the `rms` voice from the **CMU ARCTIC** databases (Carnegie Mellon
University, Language Technologies Institute; both under CMU's permissive
BSD-style licences, free for any use with the copyright notice kept),
rendered by ffmpeg's `flite` source and then band-limited and levelled by
`scripts/build-callouts.mjs`. It is not a recording of any aircraft's
warning system. Flite: Copyright (c) 1999-2016 Language Technologies
Institute, Carnegie Mellon University.

## Geodata

| Source | Used for | Licence | Requires |
| --- | --- | --- | --- |
| **OpenStreetMap** (via Overpass API) | Track centrelines, signals, switches, stations, barriers, airport outlines, taxiways, holding positions, aprons, terminals, windsocks (`public/airports/windsocks.json`), control towers (`public/airports/controltowers.json`), street lamps, roads, the African inventory | ODbL 1.0 | Attribution, **and share-alike on derived databases** |
| **PDOK / Kadaster** 3D Basisvoorziening, Luchtfoto, AHN | Dutch terrain, imagery, buildings, railhead heights | CC BY 4.0 | Attribution |
| **IGN Géoplateforme** BD ORTHO, RGE ALTI | French imagery and runway elevations | Open licence, no fee ([CGU](https://cartes.gouv.fr/cgu)) | Attribution |
| **Re:Earth Terrain** (Copernicus GLO-30, NASADEM, EGM2008) | Global terrain mesh for the flight view | Open, see provider | Attribution |
| **Terrarium elevation tiles** (AWS Open Data) | Elevation profiles for the African corridors | [Mixed per source](https://github.com/tilezen/joerd/blob/master/docs/attribution.md) — SRTM public domain, Copernicus DEM with attribution | Attribution per source |
| **swisstopo SWISSIMAGE** | Swiss imagery in the flight view | Free, commercial use allowed | Attribution |
| **Autonome Provinz Bozen – Südtirol**, Orthofoto 2023 | South Tyrol imagery in the flight view | CC BY 4.0 | Attribution |
| **basemap.at** Orthofoto | Austrian imagery in the flight view | Open Government Data Austria / CC BY 4.0 | Attribution, wording fixed as "Data source: basemap.at" |
| **GeoBasis-DE**, thirteen state surveying authorities (NW, NI, HE, RP, SL, BW, BY, TH, SN, ST, BB/BE, MV, SH) | German imagery in the flight view | Open data: CC BY 4.0 (NI, BY, TH, SH), dl-de/by-2-0 (RP, BW, BB/BE), no constraints (NW, HE, SL), Saxony's portal terms (SN) | Attribution |
| **USGS The National Map**: `USGSImageryOnly` tile cache and USDA **NAIP Plus** image service | US imagery in the flight view: the lower forty-eight, Hawaii and Puerto Rico (`src/fly/providers.js`) | Public domain (US government work) | Nothing; credited as "USGS The National Map, USDA NAIP" |
| **OurAirports** | The world airfield index and runway ends; the IATA codes, towns and other names the search finds a field by (`public/airports/names.json`) | Public domain (Unlicense) | Nothing |
| **Copernicus DEM GLO-90** (© DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the European Union and ESA; all rights reserved), read through the **Open-Meteo** elevation API | How high a field lies where OurAirports leaves the elevation blank: 1,023 fields, one number each (`public/airports/elevations.json`, written by `scripts/build-elevations.mjs`) | Copernicus DEM licence: free of charge, any use, with the notice; Open-Meteo: CC BY 4.0 | The notice, here and in the file; asked once, eleven requests, not read by the page |
| **World Magnetic Model 2025** (NOAA NCEI and the British Geological Survey) | The compass's error at a field, to turn a runway number into a true bearing where the runway's ends were never surveyed (`src/fly/magvar.js`) | Public domain | Nothing |
| **FAA Terminal Area Forecast** (`taf.faa.gov`) | How many light aircraft a day really fly at 3,248 American airports, and how many of those based there are jets (`public/airports/lightcounts.json`, written by `scripts/build-lightcounts.mjs`) | Public domain (US government work) | Nothing |
| **OpenFlights** routes and airlines | The robot traffic's airlines and city pairs | ODbL 1.0 | Attribution, **and share-alike on derived databases** |
| **EOX Sentinel-2 cloudless** | Global base imagery in the flight view | CC BY 4.0 | Attribution |
| **Open-Meteo** forecast API (`api.open-meteo.com`), weather models of the national services | How deep the snow lies under the aeroplane and in sixteen model cells round it, which whitens the ground and puts the snow line on the mountains (`src/fly/snow.js`); the model weather where no station reports (`src/fly/weather.js`); the wind at height above the station's, and the temperature and humidity there, which decide whether aeroplanes leave a trail (`src/fly/aloft.js`, `src/fly/contrails.js`) | CC BY 4.0 | Attribution: "Open-Meteo.com", on the glass; read live without a key, one small request per place, nothing is redistributed |
| **OpenFreeMap** vector tiles (`tiles.openfreemap.org`, OpenMapTiles schema) — OpenStreetMap data | Streets and railways painted onto the satellite base around the aeroplane (`src/fly/groundpaint.js`); what is already standing where a windsock would go (`src/fly/windsockground.js`); where a control tower nobody mapped would stand (`src/fly/controltower.js`); an airport's taxiways and aprons while Overpass does not answer (`src/fly/pavingtiles.js`) | ODbL 1.0 (OSM data); OpenMapTiles schema CC BY 4.0 | Attribution: "OpenFreeMap © OpenMapTiles, © OpenStreetMap contributors"; read live, nothing is redistributed |
| **Natural Earth** (vectors and populated places) | Africa base map, rivers, city populations | Public domain | Nothing |
| **GeoNames** (`cities5000`, `admin1CodesASCII`, `alternateNamesV2`, `countryInfo`) | Town names on the map and on the card that says where you are, and the towns the airfield search finds, with what else they are called (`public/places/`) | CC BY 4.0 | Attribution: "GeoNames" |
| **OpenFreeMap** vector tiles (`tiles.openfreemap.org`, OpenMapTiles schema) — OpenStreetMap data | Roads painted on the ground where the photograph is Sentinel-2 (`src/fly/roaddrape.js`) | ODbL 1.0 (the data); OpenMapTiles schema CC BY 4.0 | Attribution: "OpenFreeMap © OpenMapTiles, © OpenStreetMap contributors"; read live, nothing is redistributed |
| **Overture Maps Foundation** buildings (PMTiles, `tiles.overturemaps.org`) — OpenStreetMap, Google Open Buildings, Microsoft ML Buildings and others | Buildings streamed around the aeroplane outside the baked boxes (`src/fly/buildingstream.js`) | ODbL 1.0 (the buildings theme) | Attribution: "© OpenStreetMap contributors, Overture Maps Foundation"; read live, nothing is redistributed |
| **OpenFreeMap** vector tiles (`tiles.openfreemap.org`, OpenMapTiles schema) — OpenStreetMap data | Street lamps laid along the roads in built-up land around the aeroplane at night (`src/fly/streetlights.js`) | ODbL 1.0 (OSM data); OpenMapTiles schema CC BY 4.0 | Attribution: "OpenFreeMap © OpenMapTiles, © OpenStreetMap contributors"; read live at night only, nothing is redistributed |
| **OpenFreeMap** vector tiles (`tiles.openfreemap.org`, OpenMapTiles schema) — OpenStreetMap data | Cars on the roads and trains on the railways around the aeroplane (`src/fly/cartiles.js`, `src/fly/traintiles.js`) | ODbL 1.0 (OSM data); OpenMapTiles schema CC BY 4.0 | Attribution: "OpenFreeMap © OpenMapTiles, © OpenStreetMap contributors" (on the glass with the street lamps' credit); read live, the same tile as the street lamps, nothing is redistributed |
| **OpenFreeMap** vector tiles (`tiles.openfreemap.org`, OpenMapTiles schema) — OpenStreetMap data | Tall buildings at their height from 1.5 to 8 km around the aeroplane (`src/fly/skyline.js`) | ODbL 1.0 (OSM data); OpenMapTiles schema CC BY 4.0 | Attribution: "OpenFreeMap © OpenMapTiles, © OpenStreetMap contributors"; read live, nothing is redistributed |
| **OpenFreeMap** vector tiles (`tiles.openfreemap.org`, OpenMapTiles schema) — OpenStreetMap data | Trees stood in the mapped woods and parks around the aeroplane, outside the baked areas (`src/fly/treestream.js`) | ODbL 1.0 (OSM data); OpenMapTiles schema CC BY 4.0 | Attribution: "OpenFreeMap © OpenMapTiles, © OpenStreetMap contributors" (on the glass with the street lamps' credit); read live, nothing is redistributed |
| **Overture Maps Foundation** base theme, infrastructure (PMTiles, `tiles.overturemaps.org`) — OpenStreetMap data | High-voltage pylons and lines, wind turbines, radio masts, car parks, water towers, storage tanks and silos around the aeroplane (`src/fly/pylons.js`, `src/fly/parkedcars.js`, `src/fly/tanks.js`) | ODbL 1.0 | Attribution: "© OpenStreetMap contributors, Overture Maps Foundation"; read live, nothing is redistributed |
| **Global Forest Canopy Height 2020** — Potapov et al. 2021, "Mapping global forest canopy height through integration of GEDI and Landsat data", University of Maryland GLAD; map tiles served by Global Forest Watch (`tiles.globalforestwatch.org`) | Trees stood wherever the canopy was measured at 7 m or more, also where no wood is mapped (`src/fly/canopy.js`) | CC BY 4.0 | Attribution: "Tree cover: Potapov et al. 2021 (UMD GLAD) via Global Forest Watch, CC BY 4.0" on the glass; read live, nothing is redistributed |
| **Global Shipping Traffic Density** — World Bank / IMF, AIS positions 2015–2021 (datacatalog.worldbank.org, 0037580) | Where ships sail and which way the lanes run, baked to a tenth of a degree (`public/fly/ships/`, `scripts/build-shiplanes.mjs`) | CC BY 4.0 | Attribution: "World Bank/IMF Global Shipping Traffic Density (CC BY 4.0)" on the glass; changed: thresholded, aggregated, lane direction derived |
| **OpenFreeMap** vector tiles (`tiles.openfreemap.org`, OpenMapTiles schema) — OpenStreetMap data | Ferry lines, and what is water, for the ships (`src/fly/shiptracks.js`) | ODbL 1.0 (OSM data); OpenMapTiles schema CC BY 4.0 | Attribution: "© OpenStreetMap contributors" on the glass; read live, nothing is redistributed |

## What this means in practice

**Source code** can carry any licence. Nothing above is copyleft for code.

**Generated data files are a different question.** `public/africa/*.geojson`,
`public/ride/*.json`, `public/fly/*.json`, `public/fly/nightscape/*.json` and
`public/airports/runwayfixes.json` are derived from OpenStreetMap, so
under ODbL they are derivative databases and must be offered under ODbL as
well, with attribution. That obligation stops at the data: it does not reach
the program that reads it.

`data/africa/corridors.json` — the concept network, its routing and its
arguments — is this project's own work and is offered under CC BY 4.0.

## Optional, metered, and not the default

- **Google Photorealistic 3D Tiles**, © Google, switched on by `?tiles=google`
  and off in every other case. Prettier at ground level than anything else
  available, and the terms are the reason it is a flag rather than the world:
  derivative use, offline caching and pre-rendering are all forbidden, which
  rules out most of what the rest of this project does. So the tiles are
  streamed live, never written to the tile cache (`public/sw.js` caches named
  hosts only, and Google's is deliberately not among them), never baked into
  anything under `public/`, and they carry their attribution on the picture
  rather than in a panel. Nothing of ours is drawn with them: the globe, the
  orthophotos, the baked buildings, the surveyed runways and their markings,
  the runway and field lighting and the PAPI are all switched off while the
  flag is on — see `docs/flight-view.md` for the list. The key is placed on
  the server by hand and is not in this repository.

## Deliberately not used

- **Esri ArcGIS basemaps.** Widely used from the open tile endpoints, but Esri
  requires a licence for the content, not merely attribution. Replaced with
  self-hosted Natural Earth vectors.
- **CARTO basemaps.** Now require an API key.
