# TODO

Open punten van dit project. Klaar = weg of afgevinkt met datum.

## Nacht (2026-12-03)

- [x] **Er was geen nacht** (gevraagd 2026-12-03, gedaan 2026-12-03)
  De globe werd ongelicht getekend, dus het was altijd tien uur 's ochtends. `src/fly/sun.js` rekent de zonstand uit (Astronomical Almanac, honderdste graad), `nightFactor` geeft één getal van 0 naar 1 tussen +2° en −6°, en alles wat 's nachts aangaat leest dat. Cesium's eigen belichting blijft bewust uit: orthofoto's hebben de zon van hun eigen ochtend al in zich, en er een tweede overheen leggen maakt de dalen om vier uur 's middags zwart. Gemeten bij Chambéry: +10,9° → 115 van 255, −2,8° → 76,7, −7,5° → 45,1. `?time=now`, `?time=22:30`, `?time=<iso>`.

- [x] **Luchthavenlicht, stad en verkeer** (gevraagd 2026-12-03, gedaan 2026-12-03)
  `scripts/build-nightscape.mjs` bakt per veld uit OSM; `src/fly/nightscape.js` legt de lampen. Blauwe taxibaanranden, groene hartlijn bij een veld met 80+ taxibanen, rode stopbalken haaks op de taxibaan, platformmasten met lichtplas, terminalomtrek, straatlantaarns zoals ze gemapt zijn, rijdend verkeer waarvan de kleur een inproduct is van de rijrichting tegen de lijn naar je oog, obstakellichten boven 45 m, en één handgeplaatste bundel boven Las Vegas. KLAS om tien uur lokaal: 8.436 randlichten, 3.163 hartlijn, 735 stopbalklampen, 41 masten, 376 lantaarns, 1.396 auto's op 254 kB.

- [x] **Verlichte ramen** (gevraagd 2026-12-03, gedaan 2026-12-03)
  Punten langs de gevel in `scenery.js`, één per acht meter per verdieping, een kwart aan; welke is een hash van de positie, zodat dezelfde stad bij terugkomst dezelfde stad is. Chambéry plus Aix-les-Bains: 43.275 ramen over 12.000 gebouwen.

- [x] **Het konijn, de stadsgloed en de halo's** (gevraagd 2026-12-03, gedaan 2026-12-03)
  Drie dingen die alleen op final zichtbaar zijn, gebouwd op verzoek van randomlander's vraag hoe het realisme op een nachtelijke aanvlucht omhoog kan.
  `src/fly/runwaylamps.js` is de rekenkant van `lights.js` zonder Cesium erin, zodat `scripts/test-lights.mjs` hem in Node kan toetsen aan de gepubliceerde afstanden (28 controles). De aanvlieglichten lopen van 420 naar 900 m, en over de buitenste 600 m staan nu flitsers die twee keer per seconde van buiten naar binnen lopen — ALSF-II, het konijn. Gemeten: 21 flitsers, hoogstens 7 tegelijk aan, 250 van de 500 ms helemaal donker.
  `src/fly/nightglow.js` legt NASA's Black Marble (GIBS, geen sleutel, 2016, ~600 m/px, max level 8) als laag over de luchtfoto, met de onverlichte achtergrond rgb(27,25,51) weggesleuteld. Komt op tussen 250 en 850 m boven de grond: daaronder doen de echte lantaarns het werk en zou een pixel van 600 m een vlek over het veld zijn.
  Halo's en draagafstand komen allebei uit `murkOf(zicht, nacht)`, zodat ze niet uit elkaar kunnen lopen. `?vis=1500` dwingt het zicht af om ze te kunnen zien zonder op echte mist te wachten.

- [x] **Drie fouten die de foto's lieten zien** (2026-12-03)
  `setGloom` zette de helderheid van *elke* beeldlaag op 0,06 's nachts, dus ook die van de stadslichten — de ene laag die juist moest branden. Lagen kunnen zich nu `unlit` noemen.
  Wolkenbillboards die ná de laatste dimpas gelegd werden bleven wit, omdat die pas draait als de zon beweegt: boven Las Vegas om twee uur 's nachts een lucht vol middagcumulus. `layPuffs` vraagt de pas nu opnieuw aan.
  Mist was 's nachts grijs. De mistterm telde met volle kracht licht op bij de nachtterm die het eruit haalde; mist is alleen licht omdat er daglicht in verstrooit. Nu `* (1 - night)`.

- [x] **De baan stond overdag in de fik** (gemeld 2026-12-04, gedaan 2026-12-04)
  Gemeld door randomlander na een ochtend vliegen van Joris: op Fiumicino en Zürich bij helder weer stonden de baan- en aanvlieglichten als felle witte bollen op de grond, terwijl de rest van het veld terecht uit was. Beide helften klopten. De nightscape gaat bij zonsopgang uit en `lights.js` niet: die tekende op klaarlichte dag op volle dekking, en dat doet geen enkele baan. Een lamp in de zon concurreert met zonbeschenen beton en verliest.
  `lampGlow(zicht, nacht)` in `runwaylamps.js` geeft nu één getal — van 0 in de volle zon tot 1 's nachts — en daaruit volgen de dekking van de baanlichten (overdag nul), die van de aanvlieglichten (die houden hun dagstand, want die hebben ze in het echt ook), de grootte van de lamp en of het konijn loopt. Bij weinig zicht komt alles terug, ook om twaalf uur 's middags: een CAT II-nadering wordt op deze lampen gevlogen. Gemeten op Fiumicino 16R, drie mijl, 08:40 lokaal: kracht 0 tegen kracht 1 's nachts op dezelfde plek, 1.561 beeldpunten verschil in het frame.

- [x] **De nightscape las het zicht niet** (gemeld 2026-12-04, gedaan 2026-12-04)
  Ook van randomlander, op final op Schiphol 18C in mist: de baanlichten werden netjes weggemurkt en het platform vijf kilometer verderop stond nog op volle kracht. Je zag het platform wél en de baan niet, wat omgekeerd is en erger dan elk van de twee apart, omdat je van een verlicht veld 's nachts juist afleest welk stuk het dichtstbij is.
  Elke lamp houdt zijn eigen bereik in heldere lucht — een blauwe taxibaanlamp en een lichtmast zijn niet dezelfde lamp — en `murkRange` snijdt daar van buitenaf in. `lights.js` gebruikt dezelfde functie met het bereik van zijn eigen lampen, zodat de baan en de rest van het veld niet over hetzelfde weer van mening kunnen verschillen.
  Twee fouten onderweg, allebei gevonden door te meten en niet door te lezen. De pas sloeg zichzelf over bij de eerste beurt, omdat de beginwaarde −1 binnen vierhonderd meter van elk zicht ligt. En het zicht dat ertoe doet is dat van `sky.js` en niet dat van de METAR: op 1.200 voet boven ondiepe mist is het 3.374 m en niet de gemelde 2.400, en in de wolk is het 60 m. Gemeten op Schiphol, 3,7 NM voor 18C: 28.692 beeldpunten verschil, en de lichtband aan de horizon is weg.
  En een derde die de review vond: er zat eerst een drempel bij 9999 m in, "want dat is de METAR-code voor tien kilometer of meer". Dat getal komt hier nooit aan — `weather.js` maakt van "10+" al veertig kilometer voordat iets anders ernaar kijkt. Wat de drempel wél deed was een sprong in gewone nevel zetten: vijftig meter klimmen bracht het zicht van 9.500 naar 10.028 en de masten in één beeld van veertien naar zesentwintig kilometer. Weg ermee.

- [x] **Een wolkenlaag stopte het beeld op een iPhone** (gemeld 2026-12-04, gedaan 2026-12-04)
  Gevonden en uitgezocht door randomlander op Joris' telefoon. Cesium's eigen `CloudCollection` geeft zijn tekenopdrachten geen omhullende bol mee. Waar de browser order-independent translucency heeft valt dat niemand op; waar dat niet zo is — iOS Safari, dus elke iPhone ongeacht welke browser erop staat — sorteert Cesium de doorschijnende opdrachten van achter naar voor op `boundingVolume.distanceSquaredTo`, en bij een tweede doorschijnend ding in de scène stopt het renderen. Een tweede doorschijnend ding is hier niet exotisch: de lichtplassen van de nightscape zijn er een, de volumewolk ook. Dus elke wolkenlaag boven een verlicht veld was een zwart scherm.
  `src/fly/cesiumfix.js` geeft elke opdracht de bol om zijn wolken, met de straal opgerekt met de grootste billboard in de verzameling — een omhullende bol wordt ook voor frustum culling gebruikt, en een bol strak om de wolk*middelpunten* zou wolken laten verdwijnen zodra je er net langs kijkt. Na te doen op een desktop met `viewer.scene.view.oit = undefined`.
  De eerste versie schreef de bol één keer en liet hem daarna met rust. Dat was erger dan wat het repareerde: Cesium hergebruikt dezelfde tekenopdrachten elk beeld en raakt hun omhullende bol nooit aan, terwijl `sky.js` de hele wolkenverzameling om de achthonderd meter weggooit en opnieuw legt. De bol bleef dus staan waar de wolken bij het opstarten waren, en omdat een opdracht mét bol wél gecull'd wordt en zonder bol niet, verdween na een paar minuten vliegen de hele wolkenlaag — op elk toestel, niet alleen op de iPhone. Nu wordt hij elk beeld opnieuw gerekend. Gevonden door `/code-review`.

- [ ] **De standaardtijd staat nog op de ochtend**
  `SUN_TIME` blijft '2026-09-30T10:20' tot de nacht genoeg lichts heeft om in te vliegen buiten de velden die gebakken zijn. Zodra er meer velden staan: overwegen om standaard op de echte tijd te zetten, zoals randomlander doet.

- [ ] **`?time=22:30` is browsertijd, niet veldtijd**
  Op een Amerikaans veld geeft `?time=22:00` dus twee uur 's middags lokaal. Een ISO-tijd werkt wel. Zou de tijdzone van het veld moeten gebruiken.

- [ ] **Gebouwen schalen niet wereldwijd**
  `scenery.js` bakt 1,5 tot 2 MB per stad. Voor randomlander's dertig velden is dat tientallen MB en wereldwijd honderden. Voorgesteld aan randomlander: een Overpass-proxy met schijfcache in hun finder, die bij het kiezen van een landing de gebouwen binnen 4 km ophaalt — zij hebben 45 seconden voorsprong en een backend, ik niet. Mijn `scenery.js` kan de tekenkant doen zodra het JSON dezelfde vorm heeft.

- [x] **Lichten op ander verkeer zijn van randomlander** (2026-12-03, bij hen gebouwd)
  De lampenset is naar ze toe gestuurd — rood bakboord / groen stuurboord over 110°, wit achter over 140°, rood baken 45 flitsen/min vanaf motor aan, witte strobes 60-90/min op de baan en in de lucht maar uit op het platform — en staat sinds hun PR #6 in `src/trafficlights.js`, op `sky.state.night`. Zij tekenen ander verkeer ook in 3D, niet alleen op de kaart, dus de lampen zitten op de modellen. Grondverkeer tekenen ze al: model op de grond geklemd, koers uit de beweging als de transponder er geen stuurt.

- [x] **Er zat geen oog tussen de wereld en het beeld** (gevraagd 2026-12-04, gedaan 2026-12-04)
  Joris' vraag was hoe dit zo echt wordt dat een kijker niet ziet dat het namaak is. Het eerste antwoord daarop gaat niet over geometrie: een kijker beslist in de eerste seconde, en bijna niets van dat besluit gaat over waar de gebouwen staan. Het gaat over of het licht zich gedraagt. Deze simulator had daar niets voor — de scène werd gerenderd en getoond, zonder belichting, zonder reactie op helderheid, zonder lens.
  `src/fly/optics.js`, met twee soorten effect uit elkaar gehouden. **Het oog** staat standaard aan, want dat is hoe in het vliegtuig zitten is: een pupil die opengaat in het donker en dichtknijpt in de wolk (asymmetrisch, 0,35 s dicht en 2,4 s open, zoals een echt oog), en gloed om iets dat veel helderder is dan zijn omgeving. **De camera** staat uit tot `?film=` erom vraagt: korrel, kleurscheiding naar de randen, een dieper vignet. Dat zijn artefacten van een lens en een sensor, en wie in een cockpit zit ziet er geen van. Dat is precies de schakelaar voor filmen.
  Plus trilling: een vliegtuig staat nooit helemaal stil. Het neuswiel vindt elke voeg in het beton, meer naarmate het sneller rolt, en boven de tachtig knopen wordt het weer glad omdat de wielen eroverheen scheren in plaats van erin te vallen. Centimeters, maar het is het verschil tussen een camera in een vliegtuig en een camera op statief.
  Twee dingen die alleen een foto kon vinden. Cesium's `highDynamicRange` leek precies de knop die dit bestand zoekt en sloopte de nacht: die tonemap gaat ervan uit dat wat binnenkomt belicht is, en onze globe is bewust ongelicht (een orthofoto draagt de zon van zijn eigen ochtend al). Gemeten op een nachtnadering op Schiphol: lucht van zwart naar een witte verloop, grond van zwart naar olijf, beeld van 20 naar 66 van de 255. Nu `?hdr=1` voor wie het wil zien. En de kleurscheiding stond op 0,9 waar duizendsten horen — driehonderd keer te veel, wat op een beeld dat uit puntlichten bestaat elke lamp in een rode, een groene en een blauwe splitste.

- [ ] **Verharding op ooghoogte**
  Gevraagd door randomlander 2026-12-04: Joris volgt toestellen tot aan de gate, en op ooghoogte is alles voor de neus een vlakke bruine veeg — geen asfalt, geen markeringen. Nagedaan op Schiphol op 47 ft: wij hebben precies hetzelfde. Dat onze sim scherp op een baan start komt niet van de luchtfoto maar van de negen gebouwde velden, waar het beton geometrie is.
  Het is geen tegel-queue en geen resolutie maar de kijkhoek: met het oog op 5 m en de neus 200 m vooruit kijk je onder anderhalve graad op het vlak, en een texel van 25 cm beslaat dan tien meter in de kijkrichting. Anisotropisch filteren valt af — randomlander wees erop dat Cesium dat al standaard op het GPU-maximum zet (`ImageryLayer.js`, `options.maximumAnisotropy ?? maximumSupported`). Blijft over: het beton tekenen uit OSM-vlakken. Zij halen het per veld op met dezelfde Overpass-proxy als de gebouwen-corridor; ik lever de tekenkant en de vorm van het JSON. Nog niet begonnen; `scenery.js` kent op dit moment alleen gebouwen, ramen en bomen.

- [ ] **"Je moet kunnen zien dat het koud en zonnig is"**
  Joris, na een ochtend in Rome: 1 °C, helder, vroeg, en het beeld voelt neutraal. Brussel in BCFG leest wel meteen goed, dus mist werkt en kou niet. Van de drie richtingen die randomlander voorstelde is kleurtemperatuur de enige eerlijke: één koel-naar-warm getal uit temperatuur en spreiding tussen temperatuur en dauwpunt, dat de lucht, de verzadiging en de helderheid van de beeldlaag samen verschuift, zoals `setGloom` dat met de nacht doet. Rijp op het gras kan niet: een luchtfoto geeft geen gras tegen akker, dus dat wordt heel Lazio witblauw. Zonneschittering is een filmeffect en geen weer. Van hun kant is er niets nodig: `weather.report` draagt `tempC` en `dewC` al (`weather.js:238` uit de METAR, `:283` uit het model), en `sky.update` krijgt dat rapport als eerste argument. `sky.js` hoeft ze alleen te gaan lezen.

- [ ] **OSM tagt bijna geen hoogte op masten**
  Twee obstakels op Schiphol, drie op Las Vegas, nul op de meeste Franse velden. Een mast zonder `height` krijgt geen lamp. Zou aangevuld kunnen worden uit een ander bestand, of een standaardhoogte per `man_made`-type.

## Discipline en eigendom (2026-12-03)

- [x] **Niets komt nog in `main` zonder dat de tests eerst hebben gedraaid** (gevraagd 2026-12-03, gedaan 2026-12-03)
  Er was CI, en die was groen, en dat was de kleinere helft van de waarheid: hij bouwde en vloog, zei niets over het glijpad of de lucht, en draaide op pushes naar `main` — dus hij rapporteerde over wijzigingen die er al in zaten. Nu: `test:approach` in de build-job, `test:sky` in een eigen job (WebGL, 1 min 13 op GitHub Actions), en een ruleset op `main` die alleen een pull request met beide vinkjes toelaat. Getest: een rechtstreekse push wordt geweigerd. `CLAUDE.md` in de repo beschrijft de route. Valkuil voor de volgende keer: GitHub zet in een nieuwe ruleset *require extra approval for unattributed changes* standaard aan, en onze `Co-Authored-By`-trailer is voor GitHub een onbekende auteur — dan kan geen enkele PR meer merged worden.

- [x] **randomlander staat op GitHub** (gevraagd 2026-12-03, gedaan 2026-12-03)
  `jorisfalter/randomlander`, privé, met hun instemming aangemaakt en gepusht; hele geschiedenis eerst op secrets gescand. Twee gestapelde PR's aangeboden en niets rechtstreeks op hun `main` gezet: CI (build) en een contracttest die onze gevendorde modules toetst aan wat hun app er werkelijk uit leest. Hun werkboom en hun `dist/` zijn niet aangeraakt — gebouwd in een losse kloon.

- [ ] **Baaneinden die OurAirports afrondt** (gemeld door randomlander 2026-12-03)
  OurAirports rondt sommige baaneinden af op drie decimalen (RJBB 06R/24L: lon 135.259), waardoor baanlichten en PAPI ~9 m zijwaarts naast het asfalt op de luchtfoto staan — Joris zag het op Kansai 24L. randomlander corrigeert het nu zelf met OSM-middenlijnen: elk OurAirports-einde loodrecht op de OSM-as geprojecteerd, alleen zijdelings zodat een way met stopway de drempel niet verschuift, en alleen als beide einden binnen 120 m matchen. Eerste resultaten 3-5 m op EHAM/LFPG/LFPO, 72 van 107 banen. Als dat hier in de airports-index komt, kan hun eigen stap weg. Zie `/opt/codex-workspaces/randomlander/scripts/fetch-osm-runways.mjs`.

## Weer om naar te kijken (2026-12-03)

- [x] **De gasregelaar kneep dicht als het vliegtuig juist vermogen nodig had** (gemeld 2026-12-03, gedaan 2026-12-03)
  Twee regelkringen kregen hetzelfde getal. `afford` snijdt de gevraagde klim weg zodat het hoogteroer geen hoogte meer koopt met knopen — en datzelfde gesneden getal ging naar de autothrottle, die las "dit vliegtuig klimt twintig meter per seconde harder dan gevraagd" en trok de hendels naar 15% N1. Nu zijn er twee klimmen: `askedVs` (gevraagd) voor de hendel, `wantedVs` (toegestaan) voor de stick. Dat is ook gewoon hoe het hoort: in de klim staat de stuwkracht vast en vliegt het hoogteroer de snelheid. Gemeten: 500-505 knopen constant van 6 tot 16 minuten, M1,92 op veertig minuten tegen M1,85.

- [x] **Gedeelde code met randomlander: `scripts/vendor-sync.mjs`** (gevraagd 2026-12-03, gedaan 2026-12-03)
  Veertien bestanden die randomlander van ons kopieert, met één schrijver: hier. Het script zegt wat verouderd is en wat daar lokaal gewijzigd is (en overschrijft dat laatste nooit zonder `--force`), zet een stempel in `src/vendor/opengeo/sync.json` en leidt bij een consument zonder stempel de herkomst af uit onze eigen geschiedenis. Eigendomstabel staat in `README.md`, "The world, and who owns it".

- [x] **Witte lucht boven een mistlaag** (gemeld door randomlander, gedaan 2026-12-03)
  Het zicht was één helling — het gemelde getal maal maximaal zes met de hoogte — en kwam er dus nooit uit: 400 m mist bleef 2.400 m op elke hoogte, en 2.400 m zicht maakt een witte lucht. Mist, nevel en heiigheid hebben nu een dikte (150 / 600 / 1.500 m, afgelezen aan het gemelde zicht zelf) en daarboven is het gewoon helder. Gemeten: 407 m op 50 ft, 40 km op 1.500 ft.

- [x] **De Concorde had ook geen spoiler** (gevraagd 2026-12-02, gedaan 2026-12-03)
  Het Speedbrake-kanaal in `concorde.xml` stond nog echt aan (0,018 weerstand, -0,04 lift) en kwam uit het generieke casco. Nu een dode aanslag zoals de flaps, en de twee aerodynamische termen zijn weg. De landingsrol die `test-fdm` meet was daardoor te kort: **774 m vanaf 162 KIAS in plaats van 750**, op remmen alleen. V zegt nu waarom er niets gebeurt.

- [x] **De klim was 2.360 fpm voor elk vliegtuig** (gevraagd en gedaan 2026-12-03)
  `apClimb` en `apSink` staan nu per type in `fleet.js` (PC-24 18 m/s, A320 12, A380 10, Concorde 25). Alleen het plafond omhoog zetten brak de Concorde: hij klom twee keer zo snel en stierf op FL440 met 254 knopen. Daarom klimt de autopilot nu met wat de snelheid niet gebruikt — `a.kiasTrend`, gemeten in `sample()` op de klok van de simulatie, want `accelerations/*` zijn lichaamsassen met de zwaartekracht erin. Gemeten: FL500 op 24 min en M1,85 op 40 min (was M1,84), maar op 4 minuten 14.678 ft in plaats van 8.800. Zie `docs/flight-view.md`, "The climb you can afford".
  Nog open: op 4 minuten raakt de Concorde zijn snelheidsgrens, knijpt de autothrottle dicht tot 15% N1 en verliest hij vijftig knopen voor hij weer opengaat. Dat is het gasregelaar-geslinger, niet de klimregel.

- [x] **Wolken per etage in plaats van overal dezelfde cumulus** (gevraagd en gedaan 2026-12-03)
  Cesium kent één wolk: `Object.keys(CloudType)` is `['CUMULUS']`. Open-Meteo kent er drie banden van — `cloud_cover_low`, `_mid`, `_high`, bij GFS, DWD, KNMI en ECMWF echte modelvelden — en de band is het type, want de etages van de WMO zijn hoogtebanden. Het model draagt zijn eigen band mee (bij La Paz begint de middenband ónder het veld, dus de hoogte zegt het niet meer); een METAR geeft alleen een hoogte en die beslist dan. Laag: billboards en vanaf BKN een plaat. Midden: brede platte billboards met een gestippelde plaat. Hoog: alleen een gestreepte plaat, altijd, ook bij FEW — en geen white-out, want ijs is doorzichtig. Getest met `scripts/sky-check.mjs`. Zie `docs/flight-view.md`, "Three etages, and water on the glass".

- [x] **Een wolk met een binnenkant** (gedaan 2026-12-03)
  Cesium 1.130 heeft `Texture3D` en een `VolumeCloud`-sandcastle; `src/fly/volcloud.js` volgt dat patroon (Apache-2.0 / MIT, in de kop vermeld). Een doos van zes kilometer rond het vliegtuig, zo dik als de laag, met raymarching door 3D-ruis — alleen voor een lage of middelbare laag waar je bij in de buurt bent, en de billboards die erin zouden vallen blijven weg. `?vol=0` zet hem uit, `?cloud=SCT2500` zet er een laag neer om naar te kijken.

- [x] **Regen op het glas** (gevraagd en gedaan 2026-12-03)
  Een post-processing stage, omdat een druppel breekt wat erachter zit en dat alleen kan als je de afgemaakte afbeelding kunt bemonsteren. Aangedreven door `precipMmH` uit de waarneming (METAR: het present-weather-groepje; model: `precipitation` en `snowfall`) en door de snelheid, want die trekt de druppels weg. In de wolk wordt het glas ook nat, zonder regen. `?rain=6` of `__fly.setRain(6)` om ernaar te kijken op een droge dag.

## Gemeld tijdens het vliegen (2026-12-02)

- [ ] **De autopilot duwt de neus omlaag als je hem vlak na het opstijgen aanzet** (gevonden 2026-12-02 bij het bouwen van de klimtest, niet gemeld)
  `holdAutopilot` in `jsbsim.js` heeft een snelheidsvloer: onder `floorFor(type, flaps, gear)` wordt de neus omlaag gedrukt om snelheid terug te winnen. Voor de Concorde is dat 250 knopen schoon maal 1,05 voor ingetrokken onderstel = 262. Zet je de autopilot aan vlak na de rotatie — 220 knopen, zestig voet — dan is dat precies wat hij doet, en dan zit de grond in de weg. De vloer zelf klopt; wat ontbreekt is dat hij vlak bij de grond niet onder de horizon mag duwen. Gevonden omdat de testopstelling de autopilot te vroeg aanzette; met overdracht op 2.500 ft en 417 knopen klimt hij wel gewoon door.

- [x] **OVERSPEED bij 294 knopen in de Concorde** (gemeld en gedaan 2026-12-02)
  Twee getallen stonden hard in `panel.js`: `kias > 292` en `mach > 0.76` — de grenzen van de PC-24 (VMO 290, MMO 0,74) plus wat speling. De Concorde heeft VMO 530 en MMO 2,04 en die stonden al netjes in `fleet.js`; het glas keek er alleen niet naar. Het vluchtmodel wél: `protect()` in `jsbsim.js` leest `type.vmo`/`type.mmo` al sinds de vloot bestaat, en daarom zei de N1-regel terecht niets over een stuwkrachtbegrenzing terwijl de waarschuwingsregel stond te schreeuwen. Beide regels komen nu via `limits` van het type.

- [x] **De Concorde kwam niet boven 32.000 voet** (gemeld en gedaan 2026-12-02)
  De aerodynamica klopte: een slanke delta maakt zijn lift met wervels en betaalt daar weerstand voor, dus op 190 knopen en FL320 zit hij achterop de weerstandskromme en is vol gas precies genoeg om te houden wat hij heeft. Een Concorde klimt op snelheid — 400 knopen, dan 530, en de hoogte volgt; `scripts/test-fdm.mjs concorde` haalt zo al sinds de bouw FL500 op M1,97 in 24,8 min. Wat er wél fout was: de autopilot kon er niet om gevraagd worden. Het hoogtevakje had `max="45000"` en het snelheidsvakje `max="400"` — de PC-24's plafond en een rond getal bij zijn VMO. Nu komen ze van het type: `apCeiling` in `fleet.js` (PC-24 45.000, A320 39.000, A380 43.000, Concorde 60.000 ft, want de supersone kruisvlucht is een klim van FL500 naar FL590) en `apVmo` voor de snelheid. Plus `climbNote`: één regel door 10.000 ft, alleen voor de Concorde.

- [x] **Omkeerstuwkracht** (gemeld en gedaan 2026-12-02)
  "een a380 heeft wel thrust reversers" — klopte: er zat nergens omkeerstuwkracht in. Geen nieuwe toets: reverse is een stand van de gashendel, achter de poort bij stationair. `S` vasthouden stopt zoals altijd bij 0%, en na 0,45 s gaat de hendel er doorheen; het glas leest `REV 72%` in amber en de N1-regel zegt `· REVERSE`. De vloer wordt elk frame opnieuw bepaald (op de grond, boven 25 knopen, toestel mét reversers), dus loskomen of afremmen klapt ze vanzelf in. In JSBSim is het de hoek van de stuwer: `reverser-angle-rad` op 120°, cos = −0,5, en de kleppen lopen in 1,25 s uit. `reverserEngines` is een lijst indices per toestel — PC-24 `[]`, A320 `[0,1]`, A380 `[1,2]` (alleen het binnenste paar, zoals in het echt), Concorde alle vier. Eerste meting gaf een *langere* landing (788 → 806 m) omdat de twee buitenste motoren vol vooruit bleven staan; motoren zonder reverser staan nu stationair zodra de hendel achter de poort zit, en dan is het 788 → 751 m. Zonder remmen van 145 naar 80 knopen: A380 3.135 → 2.081 m, A320 2.187 → 1.082 m, Concorde 10.804 → 1.568 m. Per motor gemeten in de browser: `[3265, −30215, −30215, 3265]` lbs.

- [x] **Het ATC-venster leek een andere luchthaven te noemen** (gemeld 2026-12-02, "was wel de goede, ik heb dat niet goed gezien")
  Het wás de goede: de titel zei LFMN Nice, de regel eronder zei LFMD Cannes — dat is het weerstation, niet het veld. Drie dingen gedaan zodat het niet weer zo leest: het weerbericht komt nu bij voorkeur van het station van het veld zelf (`prefer` in `weather.refresh`) in plaats van van het dichtstbijzijnde station bij het vliegtuig; de titel van het venster is `position: sticky` zodat hij niet als eerste wegscrollt; en alle stations uit de bbox blijven bewaard, met een rij knoppen "WEATHER FROM · LFMN here · LFMD 24 km" in het ATIS-blok. Eén klik en het weer komt daarvandaan — meteen, want de waarneming is al binnen — met een `nearest`-knop terug.

## Gemeld tijdens het vliegen (2026-12-01)

- [x] **De volgende vijf verrassingsvelden staan nu klaar** (gevraagd en gedaan 2026-12-01)
  Het wachten op het zwarte scherm ("Still asking — a second server has been asked as well…") was de Overpass-vraag om taxibanen en opstelplaatsen: gemeten 43,9 s voor Calais. Die vraag hoeft niet op dat moment gesteld te worden, want welk veld de dobbelsteen geeft is al besloten. `src/fly/dice.js` houdt per dobbelsteen een rij van vijf velden bij, bewaard in localStorage, en haalt het eerste al op terwijl het menu openstaat — en tijdens de vlucht nog één extra, zodat een tweede worp ook meteen klaar is. Het antwoord zelf gaat op een plank in localStorage (2 MB, oudste eruit) zodat de herlaadbeurt bij "terug naar start" het werk niet weggooit. Gemeten met `node scripts/dice-check.mjs`: EHBD klaar na 38,8 s met het menu open, daarna starten 22,6 s met **0,0 s** op "Looking for a stand…", koud 67,5 s met **44,0 s** op die regel. En tijdens een vlucht die vanaf een link begon (dus zonder menu): een minuut na het opstijgen rolde de rij zichzelf en werd EDJA opgehaald, een halve minuut later stond het op de plank (31,6 kB) en was EDTD al onderweg.

- [x] **Het landschap werd zwart in de mist** (gemeld en opgelost 2026-12-01)
  Gemeld met een foto van een gepauzeerde vlucht boven Périgueux: een zwart veld met witte vlekken erop. De witte vlekken wáren wolken; het zwart niet. Cesium heeft geen instelbare mistkleur — in de shader van de globe wordt mist geschilderd met `groundAtmosphereColor`, en vijfhonderd meter boven een veld is die kleur donker verzadigd blauw. In een wolk staat de dichtheid op `sqrt(3)/60`, dus alles voorbij zestig meter werd daardoor vervangen: geen white-out maar een navy-out. `scene.fog.minimumBrightness` (hier op 0,7) is de knop die dit lijkt te regelen en wordt nooit gelezen — die staat in de shader achter `ENABLE_VERTEX_LIGHTING`/`ENABLE_DAYNIGHT_SHADING` en deze globe wordt onverlicht getekend. Opgelost met de twee verschuivingen die de hemelatmosfeer al had, nu ook op de globe: `atmosphereSaturationShift = -1 * mist`, `atmosphereBrightnessShift = 0.75 * mist`. Zelfde vlucht gerenderd voor en na (PC-24 van LFBX, 721 ft agl, scattered op 200 ft): eerst een bijna zwarte band, daarna grijswitte mist met de wolken erin. Bij elf kilometer zicht is er niets veranderd.

- [x] **De uitleg in de vensters is dichtgeklapt** (gemeld en gedaan 2026-12-01)
  "veel te veel": het ATC-venster en het Plan-venster eindigden elk in twee alinea's uitleg. Die zitten nu achter één regel met een `<details>`, dicht bij het openen — hetzelfde patroon als de toetsen en de bronvermelding op het glas. ATC: 418 px open, 248 dicht; Plan: 365 en 244. `<summary>` is nu ook vrijgesteld in `controls.js`, anders had de spatiebalk de simulatie gepauzeerd in plaats van de uitleg opengeklapt.

- [x] **Spanje censureert zijn vliegbases ook** (gemeld en opgelost 2026-12-01)
  Gemeld vanaf de opstelplaats op LELC San Javier: "deze luchthaven toch ook niet zo scherp". Klopt, en het is de bron. De PNOA-tegel recht boven de baan geeft 200 en een geldige JPEG, en is één verloop zonder baanmarkering — spreiding 13,2 tegen 44,7 voor Murcia tien kilometer verderop. Frankrijk legt blokken, Spanje smeert, en de meting die de 24 Franse velden vond zoekt naar blokranden; die zou dit gemist hebben. Derde getal erbij (gemiddelde horizontale gradiënt) en alle 103 Spaanse verharde velden gemeten met `scripts/photo-check.py`: acht uitgesmeerd (0,03–0,39) tegen Sevilla als eerste erboven op 0,91 en de rest 1,2–6. Alle acht bekeken op een contactvel. Toegevoegd aan `CENSORED` in `dice.js`: LEZG Zaragoza, LEGT Getafe, LEAB Albacete, LETO Torrejón, LERI Alcantarilla, LELC San Javier, LEGA Armilla, LEMO Morón. Portugal op dezelfde manier gemeten (36 velden, DGT): censureert niets, laagste is Tancos op 1,18.

- [ ] **Italië is nog niet gemeten op censuur**
  De nationale laag is een mozaïek van 50 cm uit 2012. Grof genoeg dat de scherptetest iets anders zou meten dan censuur, dus niet geraden. Als Italië ooit op fijnere fotografie overgaat, `MIN_FT=0 python3 scripts/photo-check.py IT` erover halen — de dienst moet dan wel eerst in `tile_url` bij.

## Gemeld tijdens het vliegen (2026-11-30)

- [x] **De lichten lagen fout op EHTW Twente** (gemeld en opgelost 2026-11-30)
  Niet zijwaarts maar te kort: de index geeft 2.403 m waar het asfalt 2.955 m is, op dezelfde as (0,66 m ernaast). Beide drempels lagen daardoor 276 m binnen de baan, dus de aanvlieglichten lagen óp het asfalt en het glijpad mikte een kwart kilometer te ver. `fixRunways` neemt nu ook de lengte van OSM over als die meer dan 15% langer is (alleen langer, nooit korter). En de lampen zijn per baan geïnstalleerd met de baannaam als sleutel — die verandert niet als de baan verschuift, dus PAPI en baanverlichting hebben nu een `forget()` die na een correctie wordt aangeroepen.
- [x] **Rolgeluid bij hoge snelheid** (gemeld en opgelost 2026-11-30)
  Er was rolgeluid, maar het liep op de *lucht*snelheid (met kopwind rolt een stilstaand vliegtuig dus hoorbaar), het werd niet hoger met de snelheid, en het was een gelijkmatige ruis in plaats van gerammel. Nu: grondsnelheid, een filter dat meeopent, een tweede smallere band vanaf 25 knopen die door een tweede ruisbron van ~9 Hz ongelijkmatig wordt gemaakt, en één klap bij het neerkomen zo hard als de landing stevig was. De band zit per toestel in `voice.rattle`.

- [ ] **Een baan die ATC heeft uitgegeven blijft de baan, ook als je andersom landt** (gezien 2026-11-30)
  Bedoeld gedrag — "de baan die je gevraagd hebt ís de baan" — maar na een circuit landt je soms aan de andere kant, en dan wijzen glijpad, PAPI en baanverlichting nog naar het andere einde. Gemeten op EHTW: ATC had 23 in de wind uitgegeven, op finale voor 05 stonden de lampen op 23 en de PAPI op vier rode. Voorstel: de vergrendeling laten vallen zodra je binnen 10 km zit, onder 2.000 ft, en je koers binnen 30° van de tegenovergestelde baan ligt. "Geen voorkeur" in het ATC-venster doet het nu met de hand.

## Volgende ronde (2026-11-30, alle vier klaar)

- [x] **1. Aanvlieg- en baanverlichting** (klaar 2026-11-30)
  `src/fly/lights.js`: baanrandlichten om de 60 m (amber over de laatste 600 m), een groene drempelbalk, een rode eindbalk, en aanvlieglichten op de verlengde as om de 30 m tot 420 m voor de drempel met een dwarsbalk op 300 m. Gemeten: 106 lampen op LFRD/17, 100 op LFLB/18, uit drie terreinmonsters in plaats van honderd. Alleen op banen die OurAirports als verlicht kent. Op de grond volgen ze de baan die je bij ATC hebt gevraagd.
- [x] **2. Weer dat je ook ziet** (klaar 2026-11-30)
  Zicht via `scene.fog` met `dichtheid = sqrt(3)/zicht` (Koschmieder), wolken via Cesium's `CloudCollection` plus een dek bij BKN/OVC, somberheid onder een dek via de helderheid van de beeldlagen, en een witte wereld ín een laag. De eerste versie was een postprocess-pass op de dieptebuffer: die kán hier niet, want de scene draait met near 0,1 m en far 10.000.000 km en de dieptetextuur leest vlak 1,0 — gemeten met `?fogdebug`. Staat in docs/flight-view.md.
- [x] **3. Turbulentie en windschering** (klaar 2026-11-30)
  Het machtsprofiel loopt nu door tot de gradiënthoogte (600 m, ~1,8× de windzak) en draait 20° mee met de hoogte. Turbulentie is per as een eerste-orde gefilterde toevalswandeling met een tijdconstante van 2,6 s — witte ruis per frame is geen turbulentie maar geratel. Sterkte: `0,09 × wind + 0,25 × vlaagverschil` knopen rms, uitdovend boven 5.000 ft, verticaal twee derde daarvan.
- [x] **4. Hold short, en een terugval voor de taxiroute** (klaar 2026-11-30)
  `aeroway=holding_position` zit nu in de Overpass-vraag; die knopen liggen al op de taxibaan, dus de route stopt simpelweg één knoop eerder. Gemeten op LFRD: 10 wachtpunten (geen enkele met `ref`, dus afstand beslist), route naar baan 17 eindigt op `hold: true`, glas zegt `TAXI HOLD 17 · 825 m`, en bij aankomst "Holding short of runway 17 — line up when you are ready". Een veld zonder taxibanen in OSM krijgt nu een rechte lijn met een eerlijke waarschuwing in plaats van niets.

## Overgenomen uit Mission Control (2026-11-13)

- [x] **1. Live weer, met wind die je voelt** (gekozen 2026-11-30, klaar 2026-11-30)
  METAR van aviationweather.gov via `/metar`, Open-Meteo als terugval waar geen station staat. Wind gaat JSBSim in (`atmosphere/wind-{north,east,down}-fps`) met grenslaag en vlagen, QNH en temperatuur ook (`P-sl-psf`, `delta-T`). Gemeten: een geparkeerde PC-24 met 10 kt kopwind leest 9,89 KIAS. Hoogtemeter heeft een subschaal: op STD leest hij 375 ft te laag bij Q1027. Uit met `?wind=0` of de knop in het ATC-venster.
- [x] **2. Baan aanvragen in een eigen ATC-venster** (gekozen 2026-11-30, klaar 2026-11-30)
  `K` of de ATC-knop: de waarneming compleet met ruwe METAR, dan elke landingsrichting met kop- en zijwind uit dat weer, gunstigste eerst, te korte banen gemarkeerd en nooit aangeboden. Kiezen stuurt glijpad, PAPI en de taxiroute. Bij vertrek wordt de baan ín de wind vanzelf aangeboden zodra de eerste waarneming binnen is.
- [x] **3. Vlak platform op elk veld** (gemeten 2026-11-30, klaar 2026-11-30)
  Uit de OSM-verharding die de taxiplanner tóch ophaalt, nu bij elke start op de grond in de achtergrond opgehaald. Gemeten over alle 1.410 m taxibaan op LFRD: hellingknik gemiddeld 2,26% → 0,094%, ergste 16,78% → 0,93%. Het platform ligt 0,22 m rms van het getekende terrein. En de baancontrole: LERL stond 95 m scheef aan de drempels (2,7° gedraaid, midden 0,1 m), LFMA 57 m; beide verplaatst, EHAM 12-14 m en de rest onder de grens blijft met rust. `node scripts/check-runways.mjs <ICAO>` doet het vanaf de opdrachtregel.
- [x] **4. Concorde** (gevraagd 2026-11-30, klaar 2026-11-30)
  `public/fdm/aircraft/concorde/` en `engine/olympus593.xml`, uit gepubliceerde cijfers. Slanke delta met wervellift (liftcurve piekt op 1,24 bij 30°), golfweerstand die ná M1,05 weer zakt, turbojet waarvan de stuwkracht mét de snelheid meegroeit. Gemeten: los na 2.979 m, 50.000 ft in 24,8 min, M2,06 bij vol gas, landing 162 KIAS in 750 m.

- [ ] **BKG DOP20: gratis registratie voor heel Duitsland in één laag?** (wacht op Joris, sinds 2026-11-10)
  Gemeten 2026-11-10: 14 van de 16 Bundeslaender leveren open orthofoto zonder sleutel (NRW 10cm, BY 40cm, rest 20cm), maar dat zijn 14 WMS-lagen met 14 rechthoeken en 14 attributieregels, en WMS herprojecteert per aanvraag zonder tegelcache. BKG's landelijke wms_dop/wmts_dop antwoordt 403 op zowel sgx. als sg.geodatenzentrum.de; een gratis registratie bij gdz.bkg.bund.de geeft naar verluidt een token in het URL-pad en dan is het EEN uniforme 20cm-laag voor heel Duitsland. Joris beslist: registreren (sneller, netter, maar een sleutel in de frontend-URL) of 14 losse diensten. Zie docs/scenery-sources.md.
- [ ] **Dataforsyningen-token voor Denemarken (gratis)** (wacht op Joris, sinds 2026-11-10)
  api.dataforsyningen.dk levert capabilities maar antwoordt 403 op GetMap: orto_foraar vereist een gratis token van dataforsyningen.dk. Alleen nodig als Denemarken in de dekking moet. Lage prioriteit.

## Cockpit (2026-11-24)

- [x] **Shift bleef hangen en legde de besturing plat** (2026-11-25)
  Na Cmd+Shift+4 (schermfoto) komt de keyup van shift nooit aan; de pagina dacht daarna voor altijd dat shift ingedrukt was, de pijltjes gingen naar het hoofd en in assisted law bleef het toestel in zijn stand hangen. Modifiers worden nu uit het event gelezen en shift alleen pakt de stick niet meer af.
- [x] **De "scherpe foto"-dobbelsteen is ruimer dan de diensten** (2026-11-25, opgelost 2026-11-30)
  Een rechthoek is geen land. Oostenrijk's doos loopt tot 17,2° O zodat Wenen erin past en pakt zo Maribor, Zagreb en Bratislava mee; Frankrijk's tot 9,6° O zodat Corsica erin past en pakt Piemonte, Ligurië en de Valle d'Aosta mee; Spanje's zuidrand op 36,1° reikt tot Algiers. Geteld over de index: van de 395 velden in de oude scherpe vijver hadden er achttien niets onder zich (8 Brits, 3 Algerijns, 3 Sloveens, Luxemburg, Gibraltar, Guernsey, Jersey) — één worp op de tweeëntwintig. De index draagt een ISO-landcode per veld, dus de toets is nu doos **én** land.

## Cockpit (2026-11-27)

- [x] **De LOOK-knoppen zijn stappen geworden** (2026-11-27)
  Je kon niet 60 of 90 graden naar rechts kijken en dat vasthouden: ingedrukt houden draaide door tot over je schouder, loslaten veerde terug. Nu is één klik 45 graden en blijft het hoofd daar staan, tot drie klikken; de andere knop loopt terug door nul heen. Shift+pijl en slepen met de rechtermuisknop blijven een blik die terugveert — naar waar het hoofd geparkeerd staat. Het glas zegt LOOK 90° R en dimt de kunsthorizon, dus een hoofd dat over de schouder blijft staan is aangekondigd.
- [x] **Spatie na een muisklik deed de knop in plaats van pauze** (2026-11-27)
  Een aangeklikte knop houdt de focus, en een knop met focus slikt de spatiebalk. Klik op Brake en de volgende spatie zette de rem aan in plaats van te pauzeren. De focus wordt nu teruggegeven na een muisklik (niet na een toetsenbordklik, want daar heeft hij hem nodig).
- [x] **De kaart loopt voor op het vliegtuig** (2026-11-27)
  Het vliegtuig stond in het midden, dus de helft van de kaart was waar je vandaan kwam. Het middelpunt schuift nu mee langs de koers tot het vliegtuig op ongeveer een kwart van onderen staat — tweemaal zoveel vooruit als achteruit — en dat schuift op met de snelheid, zodat je op de grond nog gewoon je eigen veld ziet. Slepen en de centreerknop werken zoals ze deden.
- [x] **De Taxi-knop zegt nu wat hij doet** (2026-11-27)
  Hij zei "Taxi" in alle vier de toestanden: voor je het vroeg, terwijl OpenStreetMap bevraagd werd, als er een route lag, en als je geparkeerd stond. Nu: `Taxi` → `Taxi…` (geel, pulserend) → `Taxi on` → `Parked`, met een melding erbij. Een tweede klik terwijl hij bezig is zegt dat ook in plaats van niets te doen. En elke Overpass-spiegel krijgt nog maar twaalf seconden in plaats van dertig, zodat een server die niet komt de andere twee niet opeet; wat er misging staat in de melding ("die server antwoordde niet binnen twaalf seconden", "de server van OpenStreetMap heeft het druk").

- [x] **Vertrekken aan een stand** (2026-11-28)
  Tweede rij in het startmenu: *On the runway* of *At a stand*, en in een link `?from=stand` of `?gate=D57`. Het toestel staat met de neus naar buiten op een stand die bij het type past — PC-24 op de kleine apron, A380 niet. OpenStreetMap zegt nergens hoe groot een stand is (`aircraft:type` komt op 2.002 gemeten stands nul keer voor, `width` ook niet), dus de maat wordt gemeten aan de steek van de rij: 20 m voor de PC-24, 34 voor de A320, 68 voor de A380, met twee correcties zodat een losse stand in een hoek niet als superjumbo-plek leest. De Taxi-knop werkt nu beide kanten op: op de baan zoekt hij een stand, op de apron de baan. De OSM-laag zit in `src/fly/ground.js` en wordt door beide gedeeld.
- [x] **In de autopilot zelf een hoogte en een koers kiezen** (2026-11-27)
  De knop Autopilot opent nu een strip onder de bedieningsbalk met drie getallen — koers, hoogte, snelheid — die je kunt intikken of stappen, elk met een eigen knop HDG / ALT / SPD om die as over te geven. Een as die je niet armeert laat hij met rust: wings level, de hoogte die je hebt, stuwkracht voor de kruissnelheid. `P` armeert nog steeds alle drie op wat je op dat moment doet, NAV vliegt het plan, en een stevige ruk aan de stick neemt alles terug.

- [ ] **De autopilot-regel op het glas botst met de bedieningsbalk** (2026-11-27)
  `AUTOPILOT · 090° · 12000 ft` staat midden bovenaan op het glas (SVG 500,86) en op een breed scherm valt dat precies achter de rechterkant van de balk. Bestond al met de kortere tekst (`PAUSED` stond er ook half achter); met drie waardes erbij valt het meer op. Of de regel naar beneden, of de balk smaller.

- [ ] **Rondkijken ontbreekt op de telefoon** (2026-11-24)
  Shift+pijl, rechtermuisknop en de LOOK-knoppen in de strip werken; de strip is op een telefoon verborgen en in de touch-rij passen geen twee knoppen meer (zes van 108 px vanaf 96 px is al 794 van de 844). Een tweevingersleep op het stickvlak is de logische plek en is niet geschreven.
- [ ] **Taxiroute kent geen holding points en geen verkeer** (2026-11-24)
  De route gaat van de baan naar een stand en zegt niets over hold short, volgorde of ander verkeer. Er is hier geen ATC en dit is het niet.
- [x] **De Overpass-spiegels krijgen nu samen vijftig seconden** (2026-11-28)
  Twaalf seconden per spiegel bleek te kort: gemeten vanuit de browser antwoordde overpass-api.de in 39,2 s en lz4 in 45,5 s, allebei met een gewone 200 — ze stonden in de wachtrij, ze waren niet stuk. Nu wordt er één gevraagd, na zeven seconden de volgende erbij, en de eerste die antwoordt wint; de rest wordt afgebroken. Ook: de straal ging van 3 naar 6 km (op de drempel van de Polderbaan lag de terminal buiten de vraag, en dan zei de knop dat Schiphol geen stands had), en één veld kost nog maar één bevraging.

- [ ] **Taxi: geen route zonder OSM-taxibanen** (2026-11-24)
  Bij een veld zonder `aeroway=taxiway` in OpenStreetMap zegt hij dat eerlijk en tekent niets. Een terugval op "rij rechtdoor van de baan af" is denkbaar.

## Cockpit (2026-11-28)

- [x] **Een plan maken zette de autopilot aan** (2026-11-28)
  De knop **Direct** in het vluchtplan gooide het plan weg én armeerde NAV. Dat is de FMC-lezing van "direct to" en niet de juiste voor een knop die in het plansheet staat, naast de knop die juist toevoegt. Direct vervangt nu alleen het plan en zegt `· P to fly it`. Een baan op de kaart aantikken en `?to=` deden dit al niet.
- [x] **Alleen SPD armeren legde ook de vleugels vlak en de hoogte vast** (2026-11-28)
  Een niet-gearmeerde as ging als `null` naar de holdwet, en die las `null` als "wat het toestel nu doet" — dus wings level en hoogte vasthouden. Nu draagt het doel een `free`-vlag, geeft de holdwet `null` terug voor een as die hij niet vliegt, en neemt het vliegmodel daarvoor de stick van de piloot. Snelheid alleen betekent nu: de autothrottle houdt de knopen vast terwijl jij draait en klimt. De overspeed-begrenzer zit weer op de gashendel zodra die van de piloot is, en een ruk aan de stick neemt alleen terug wat de autopilot vasthield.

- [x] **De gashendel pompte tegen VMO** (2026-11-28)
  Na het uittrekken van een duik ging het gas hard dicht, dan weer bijna vol, dan weer terug — gemeten 0,15 → 0,83 → 0,63 → 0,74 voor het uitdempte. De begrenzer was een zuivere integrator: die weet niet waar het antwoord ligt en liep bij 0,6 slag per seconde in twee seconden het hele bereik door. Nu een proportionele term (3% slag per knoop fout, vier seconden vooruitgekeken) met een trage trim eronder die leert welke stand VMO vasthoudt. Zelfde duik: 0,15 → 0,42 → 0,56 → 0,64 → 0,70 → 0,73, zonder doorschieten. Loopt nu ook op gesimuleerde tijd in plaats van op de wandklok, zodat tijdversnelling de begrenzer niet traag maakt.

## Vloot en velden (2026-11-28)

- [x] **A320 erbij** (2026-11-28)
  Derde toestel, `?aircraft=a320`. Eigen JSBSim-model (`public/fdm/aircraft/a320/a320.xml`, `public/fdm/engine/cfm56.xml`), een regel in `fleet.js` en een vorm in `aircraft.js` — geen enkele regel viewer-code. Gemeten met `npm run test:fdm a320`: rotatie op 140 kt na 971 m, 35 ft op 1.817 m, overtrek 152 schoon en 98 met alles uit, landingsrol 842 m.
- [x] **Schiphol had maar vier banen** (2026-11-28)
  De index hield per veld de vier langste banen; Schiphol heeft er zes, dus de Zwanenburgbaan 18C/36C en de Oostbaan 04/22 ontbraken en het glijpad bood geen baan aan die je uit het raam zag. Wereldwijd gooide die grens 84 banen weg op 53 velden; hij staat nu op acht (het maximum dat ergens voorkomt). Index opnieuw gebouwd: +57 banen, +105 kB.
- [x] **De scherpe-fotodobbelsteen kende Spanje en Portugal niet** (2026-11-28)
  Beide diensten zijn op 24 november aangezet en `COVERED` in `start.js` is toen niet bijgewerkt. Vier dozen erbij (Spanje, Galicië, de Balearen, de Canarische Eilanden, Portugal).
- [x] **Duitsland ontbreekt nog in diezelfde dobbelsteen** (opgelost 2026-11-30)
  Erin, met Hamburg en Bremen met naam uitgezonderd (EDDH, EDHI, EDDW) in plaats van met een doos — een doos om Hamburg vangt ook Uetersen en Ahrenlohe, die in Sleeswijk-Holstein liggen en wél gefotografeerd zijn. De vijver ging van 395 naar 491 velden: Frankrijk 169, Duitsland 99, Italië 82, Spanje 77, Zwitserland 17, Portugal 16, Nederland 14, Vlaanderen 9, Oostenrijk 8.
- [x] **Italië** (gemeten 2026-11-28, opgelost 2026-11-30)
  Zeven regionale diensten gemeten. Alleen **Toscane** mag en kan: `www502.regione.toscana.it/ows_ofc/...?map=owsofc_rt`, laag `rt_ofc.5k24.32bit`, 20 cm, hele regio, CORS open, CC BY 4.0 in het catalogusrecord. Umbrië blijft een licentiekwestie; Sardinië stempelt "Tutti i diritti riservati" midden in elke tegel; Emilia-Romagna, Veneto en Trentino sturen géén `Access-Control-Allow-Origin` en zijn daarmee onbruikbaar voor WebGL; Piemonte verbiedt herserveren.
  Wat het oploste was niet een regio maar de **landelijke** dienst die de vorige ronde was afgeschreven: het Portale Cartografico Nazionale serveert AGEA's vlucht van 2012 op 50 cm over heel Italië, `OI.ORTOIMMAGINI.2012`, met in het ISO-record "Nessuna Limitazione al Pubblico Accesso" en "Questo servizio è ad accesso pubblico. Citare sempre la fonte del servizio." Hij spreekt alleen http (https → 301 terug naar http), dus nginx proxyt en cachet hem op `/it-ortho`; zie vps-mgmt `docs/changes/2026-11-30-opengeo-italy-tile-proxy.md`. Details in `docs/scenery-sources.md`, "Italy, the round that settled it".
- [ ] **De landelijke Italiaanse dienst is wisselvallig** (gemeten 2026-11-30)
  Hij houdt zijn tegelindex op een NAS die hij niet altijd bereikt, en antwoordt dan met HTTP 200 + een MapServer-`ServiceException` onder `Content-Type: image/jpeg`. Opgevangen: de laag vraagt `EXCEPTIONS=application/vnd.ogc.se_blank` (334 bytes doorzichtige PNG, dus Sentinel-2 blijft staan in plaats van een uitgerekte vlek) en nginx cachet PNG's niet. Gemeten per stad, 9 tegels per zoomniveau: Rome, Palermo en Venetië 45/45; Biella en Firenze ~45% leeg; Napels onder z15 niets. Een tweede ronde een uur later sprak de eerste tegen over Venetië en Turijn, dus hij **gaat achteruit onder aanhoudend gebruik en herstelt**. Voorzichtig hermeten, in kleine porties, ver uit elkaar — en nog uitzoeken of de gaten vaste indexbladen zijn of alleen vermoeidheid.
- [x] **Glijpad zichtbaar zonder dat het arcade wordt** (2026-11-26)
  Een PAPI van vier lampen naast de drempel (ICAO-hoeken 3°30' 3°10' 2°50' 2°30', de steilste het dichtst bij het asfalt, dus twee rood twee wit is 3° zonder dat er een regel in de code staat die dat zegt), een gestreepte GP-lijn op de pitch-ladder waar je de flight path vector op zet, en een afwijkingsruit naast de hoogtemeterband op de echte ±0,7°-schaal. Geen ILS: OurAirports heeft nul localizers (11.008 bakens, alleen NDB/VOR/DME), en X-Plane's earth_nav.dat is GPL. Het is meetkunde naar een ingemeten drempel en heet daarom glijpad. `I` zet het uit, `?gp=0` start het uit. Meetkunde nagerekend in `npm run test:approach`.
- [x] **Drempelhoogte en verlichting staan nu in de index** (2026-11-27)
  Drie kolommen erbij in `scripts/build-airport-index.mjs`: `le_elevation_ft`, `he_elevation_ft` (12.525 van de 39.791 open banen hebben ze) en `lighted` (10.596 verlicht). Het glijpad mikt nu op de drempel waar je landt en niet meer op het veldgemiddelde, en de PAPI staat alleen nog bij verlichte banen — 186 van de 1080 Franse. Index opnieuw gebouwd: 29.460 velden, 4,2 MB. Gecontroleerd met `npm run test:approach` (33 beweringen) en in de applicatie op EDGS (verlicht, drempel 1961 ft) en LFQC (onverlicht, geen lampen).
- [x] **De baan onder de wielen liep door de getekende grond heen** (2026-11-27)
  Joris vertrok op EDGS Siegerland en reed het landschap in. `strip.js` legde een rechte lijn door de gemeten hoogtes, en het terreinmodel heeft daar een bult van drie meter over het midden van baan 13/31: je begon 3,7 m boven de getekende grond en sneed er halverwege 3,2 m in. De cockpit zit twee meter boven de wielen, dus midden op de baan kijk je vanuit de heuvel. Nu wordt elke 60 m bemonsterd en gefilterd (vijfpunts binomiaal, 240 m breed) in plaats van rechtgetrokken: de ruis eruit, de bult erin, wielen binnen 0,3 m van de getekende grond op alle 33 stations. Dat de bult van het model is en niet van de baan weten we nu zeker: de twee drempelhoogtes zeggen 645,0 → 635,0 m, kaarsrecht, en dat zijn precies de modelhoogtes aan de uiteinden.
- [ ] **Het plaatje is niet vlak, alleen de wielen** (2026-11-27)
  Bij een indexveld wordt niets getekend: je ziet de luchtfoto over het terreinmodel, en dat model heeft bulten waar een baan vlak is (EDGS: drie meter over 1,6 km). De wielen volgen nu het model, dus je zakt er niet meer in, maar de baan die je ziet golft wel. Het echte antwoord is de bol opensnijden en er een platform in leggen zoals bij de negen gebouwde velden — alleen is er voor 29.460 velden geen foto om erop te leggen en liggen duizenden OurAirports-lijnen tientallen meters naast het asfalt, dus een grijze plaat zou er vaker naast liggen dan erop. Pas zinvol voor velden waarvan de lijn is ingemeten.
- [ ] **42 Franse velden zijn bij OurAirports verschoven** (2026-11-27)
  De herbouw van de index (6 nov → 27 nov) verplaatst de eerste baan van 3323 velden meer dan 20 m, waarvan 42 Franse. Grote: LFCZ Mimizan 771 m, LFIG Cassagnes 581, LFFL Bailleau 411, LFYS Ste Léocadie 378, LFJL Metz-Nancy 347. Veel ervan zijn velden die vroeger alleen een baannummer hadden en nu echte coördinaten — dus waarschijnlijk beter — maar de controleronde van 24 november keek naar de oude lijnen. Opnieuw door de meetmachine halen; LFFI Ancenis (153 m) en LFQC Lunéville (41 m) staan toch al op de lijst.
- [ ] **OurAirports publiceert een ware koers en wij gebruiken het baannummer** (2026-11-27)
  `le_heading_degT` staat op 14.399 van de 39.791 banen. De velden zonder eindcoördinaten worden nu om het veldpunt gelegd op het baannummer maal tien — een magnetische koers, afgerond op tien graden, getekend als een ware. Met die kolom erbij is dat voor een derde van de banen niet meer nodig.
- [ ] **Geen baan- of naderingsverlichting** (2026-11-26)
  De PAPI is er; de middenlijn, de drempelbalk en de randlichten zijn er niet. In de schemering is dat het verschil tussen een baan en een grijze streep. Zelfde machinerie als de PAPI (punt-primitieven uit de ingemeten lijn), meer lampen.

## Verenigd Koninkrijk (2026-11-26)

- [x] **Gebouwen van Londen** (2026-11-26) Heathrow, de City met Westminster en Canary Wharf, 17.553 gebouwen uit OSM. De bouwer sorteert nu op volume in plaats van grondvlak, zodat de limiet van 6000 de torens houdt en niet de stations.
- [ ] **Geen open luchtfoto van Groot-Brittannie** (2026-11-26)
  OS vereist een sleutel (401), en APGB (Getmapping/Bluesky) is geen open data — de metadata van Natural Resources Wales zegt dat de licentie het tot intern overheidsgebruik beperkt. Boven Engeland dus Sentinel-2 op 10 m. Als er ooit een open bron komt: de machinerie staat klaar, het is een laag in providers.js.

## Portugal

- [x] **Alle 44 vastelandvelden nagelopen op de DGT-luchtfoto van 2018** (2026-11-24)
  Zeven banen lagen naast hun asfalt en zijn opnieuw ingemeten: LPAV (536 m), LPCO (246), LPVL (177), LPIN (155), LP77 (108 m en 8,2°), LPSO (59 m en 5,0°), LPVR (51). Staan in `MEASURED` in src/fly/airports.js.
- [ ] **LPMI Mirandela: de lijn loopt over de oostrand van het asfalt** (2026-11-24)
  Ongeveer tien meter naast de middenstreep van een baan van twintig meter breed, met een graad koersfout. Je staat op de verharding maar niet in het midden. De zoeker vond hier een weg (586 m) en is dus geen hulp; met de hand inmeten.
- [ ] **Madeira en de Azoren hebben geen orthofoto** (2026-11-24)
  DGT's dekking is het vasteland. Elf Portugese velden liggen buiten de foto en zijn niet gecontroleerd. Madeira heeft eigen orthofoto's 1:2000 van 2018-19 in de SNIG-catalogus; dat is wat er te proberen valt.
- [ ] **De vlieglaag is van 2018** (2026-11-24)
  Bij Ponte de Sor (LPSO) is de baan op de foto nog een bouwput; die is op de satellietlaag van 2023 ingemeten. Waar nog meer na 2018 gebouwd is, is niet nagegaan. De satellietlaag `ortoSat2023-CorVerdadeira` op geo.dgterritorio.gov.pt is het alternatief: actueler, 30 cm, zachter.

## Spanje

- [x] **Alle 137 Spaanse velden nagelopen op de PNOA-foto** (2026-11-23)
  Twaalf banen lagen naast hun asfalt en zijn opnieuw ingemeten op zoom 18: LECT, LEBE, LEMR, LECD, LETI, ES-0219, ES-0069, LEGY, LEOC, LECF, ES-0088, LERE (plus LERO eerder die dag). Staan in `MEASURED` in src/fly/airports.js. Alle grote luchthavens klopten al.
- [ ] **Twee Spaanse velden blijven open** (2026-11-23)
  LEMP Los Martínez del Puerto: de lijn van OurAirports ligt nergens op, maar de enige kandidaat-strook loopt 170 voor een baan die 15 heet. ES-0167 La Llosa: ULM-strip in een moeras, de helft van de lijn ligt in het water en het droge deel is 280 m tegen 350 opgegeven. Niet gokken; met de hand inmeten als iemand daar wil vliegen.
- [ ] **Alleen de eerste baan per veld is gecontroleerd** (2026-11-23)
  Dat is de baan waar `?start=` je op zet. De 24 tweede banen in Spanje worden alleen op de kaart getekend en zijn niet nagelopen.
- [ ] **DEM-vlakheidstest als algemene controle?** (idee 2026-11-23)
  Een baan is vlak, dus een lijn over een helling ligt niet op een baan. Gemeten op Terrarium: LECT's foute lijn 73,9 m spreiding tegen 16 m voor de echte; maar LERO's foute lijn 11,9 m tegen 9,7 m voor de echte en Burgos' goede lijn 12,2 m. Vangt dus alleen de grove gevallen. Zou in de bouwstap kunnen draaien over de 1368 velden waarvan het vliegveldpunt meer dan 150 m van de baan ligt.
- [x] **Dezelfde ronde voor Frankrijk** (2026-11-26)
  390 velden met minstens 450 m baan: 151 die de dobbelsteen kan aanbieden, 239 die hij niet aanbiedt. Tien banen lagen naast hun asfalt en zijn opnieuw ingemeten (LFCC, LFCW, LFDA, LFGK, LFED, LFAV, LFCS, LFYG, LFEQ, LFCF), bovenop LFNH, LFKJ en LFKT eerder die week. De automatische regel alleen deugt hier niet: bij kleine grasvelden grijpt de zoeker een snelweg of een grindgat, dus alles is met het oog nagelopen en bij de tien is de drempel op 20 cm per pixel gecontroleerd.
- [x] **Alle 227 Franse verharde banen gemeten op hun middenstreep** (2026-11-27)
  De fout die Joris op Saint-Inglevert vond — een lijn met de juiste lengte en koers, op het asfalt, maar langs de rand — ziet de zoeker niet: zestien meter is niets op een lijn van zeshonderd. Dus een tweede meting: per station elke smalle heldere streep dwars op de lijn, en dan kijken welk paar strepen precies een opgegeven baanbreedte uit elkaar ligt (de randen) met een streep ertussen (het midden). De verhardingsfit van `frfit` controleert het antwoord. Uitkomst: mediaan 1,13 m uit het midden, p90 4,6 m, achttien velden boven 5 m, en die zijn allemaal met het oog nagelopen. Eén echte fout: **LFLV Vichy-Charmeil**, 9,9 m naast het midden van een baan van 45 m — de piano keys aan beide einden bevestigen het. Staat in `MEASURED`. Scripts: `frdash.py`, `frmidden.py`, `run-midden.py` in de kladmap.
- [ ] **LFMS Alès-Cévennes met de hand inmeten** (2026-11-27)
  Het enige veld uit die ronde dat er fout uitziet en waar de meting geen betrouwbaar getal geeft: de lijn loopt over de rechterrand van de verharding (de drempelbalk ligt links ervan), maar de verhardingsfit vindt maar 13,5 m band op een baan van 30 m opgegeven, dus de verschuiving van 10,5 m is niet te vertrouwen. Inmeten zoals Corte: drempelbalken zoeken en de middenlijn daartussen leggen.
- [ ] **De kleine verschuivingen in de tweede Franse ronde** (2026-11-26)
  Van de 239 velden die de dobbelsteen niet aanbiedt zijn alleen de kandidaten met 150 m of meer verschuiving met het oog nagelopen. Zestien met minder dan 150 m staan nog open; op een baan van 900 m is dat nog altijd het verschil tussen asfalt en gras. Lijst: `decide.py fr2-results.jsonl`, kop "corrigeren". De middenstreep-ronde hierboven raakt ze niet: die meet of je in het midden van je baan staat, niet of het de goede baan is.
- [x] **De vier Franse velden zijn opgelost, drie door OurAirports zelf** (2026-11-27)
  LFFI Ancenis, LFQC Lunéville-Croismare, LFOX Étampes-Mondésir en LFCN Nogaro. Bij de herbouw van de index bleken Ancenis (153 m verschoven) en Lunéville (41 m) upstream verbeterd, en Étampes en Nogaro lagen al goed; de verhardingsfit over de hele lijn geeft nu 2,0 / 0,9 / 0,5 / 1,1 m uit het midden, bij baanbreedtes van 24,5 / 18,4 / 35,1 / 14,0 m. De gevonden lijnen van de zoeker waren bij alle vier de verkeerde: bij Ancenis de N23, bij Étampes de spoorlijn.
- [x] **LFCH Arcachon-La Teste ingemeten** (2026-11-27)
  Geen van beide gepubliceerde lijnen ligt op het asfalt; die van 07L loopt er 267 m naast en voorbij de drempel door tot bij de rotonde. Het asfalt is één strook, gevonden met de zoeker (score 0,12 → 0,93) en daarna station voor station over de breedte gefit: 18,9 m breed tegen 23 opgegeven, 1346 m gecentreerd op de verharding, met de keerplaatsen voorbij beide einden. Staat in `MEASURED`. De grasbaan 07R/25L blijft zoals het record hem heeft.
- [ ] **Dezelfde ronde voor Duitsland en de Lage Landen?** (idee 2026-11-23)
  De methode werkt overal waar we een orthofoto hebben. Spanje leverde 12 fouten op 137 velden, Portugal 7 op 44, Frankrijk 13 op 390.

- [x] **Zwarte doos: vluchtgegevens die achteraf te lezen zijn** (2026-11-30)
  `src/fly/recorder.js` houdt 30 s vlucht op 5 Hz in het geheugen en post dat venster alleen als er iets misgaat op de grond: *jump* (meer dan 10 ft/s klimmen onder 45 kt), *thump* (meer dan 2,5 g onder 30 ft agl) en *terrain-step* (de grond beweegt meer dan 1,2 m tussen twee monsters onder 60 kt). Landt via `POST /log` in `/var/log/opengeo-flights.log`, geschreven door nginx zelf zonder extra dienst. Geen identiteit, geen account, geen vingerafdruk; `$remote_addr` is altijd 127.0.0.1 omdat alles door de Cloudflare-tunnel komt. Lezen: `sudo tail /var/log/opengeo-flights.log`.
- [x] **Umami op de simulator** (2026-11-30)
  Er was geen enkele analytics, dus "zit er iemand anders op" had geen antwoord. Site aangemaakt, snippet in `index.html`, `fly.html` en `ride.html`. Cijfers: `ssh vps2 sudo umami-site --stats opengeo.ai-tigers.com --days 30`.
