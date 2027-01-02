# TODO

## V1, rotate, positive rate (2027-01-02)

- [x] **De start wordt afgeroepen en V1, VR en V2 staan op de snelheidsband.** V1 wordt berekend uit de baan die nog voor je ligt, wind, hoogte, brandstof en gras. `src/fly/takeoff.js`, `npm run test:takeoff` (in `test:veld`).
- [ ] **Joris luistert**: geluid aan, `?start=EBZW`: klinkt "V one, rotate" goed?
- [ ] VR hangt niet af van het gewicht, en V1 telt helling, regen en sneeuw niet mee.

## "Contact Charleroi Approach", telkens opnieuw (2027-01-02)

- [x] **Na de knop bleef je op de radio van het veld dat je verliet, en werd je meteen weer doorgestuurd.** Approach neemt je over op 65 km, het veld zelf gaat pas op 45 km open. Luik–Charleroi: 26 keer → 1 keer. Ook: geen Brussels Control meer voor één kilometer, en wie omkeert om te landen houdt de toren van dat veld. `npm run test:handoff` (in `test:veld`).

## Regengeluid in de cockpit (2027-01-02)

- [x] **Met geluid aan laad je de regen op de voorruit pas bij de eerste bui.** Bij droog weer en sneeuw scheelt dat 470 kB. Je hoort de regen pas als je rijdt of vliegt. Ook bij een tweede bui maar één download (`test:sky`).

## Richtblokken bij de baanlampen (2027-01-01)

- [x] **De brede witte blokken beginnen nu ter hoogte van de PAPI.** Vanaf 1.200 m tussen de drempels beginnen ze op 300 m. De smalle strepen daar maken plaats en staan weer op 450 m. Beide blokken binnen 10 m van de lampen op 2 → 14.281 van 14.886 verharde, verlichte naderingen met banen uit de index, op de gebakken velden 0 → 76 van 94. `npm run test:paving`.
- [ ] Bij de volgende synchronisatie met randomlander ook `paving.js` meenemen.
## Veldverkeer bij een haperende verbinding (2027-01-01)

- [x] **Ook als de frequenties of verkeerstellingen blijven hangen, komt het veldverkeer op gang.** Na 8 s stilte probeert de toren het nog één keer. Lukt dat ook niet, dan gaat het veld open zonder die gegevens. `npm run test:traffic` (Bodø).

## Op de eindnadering bij wind (2026-12-31)

- [x] **Het rondje met vleugels volgt de baan over de grond.** Met de vleugels horizontaal gaf het bij zijwind altijd 0° afwijking aan. A320 op 500 ft met 20 knopen van rechts: nu 8,83° naar links. Met 25 knopen tegenwind klopt ook de daalhoek (3,10° → 3,84°). `npm run test:glass`, `npm run test:descent -- a320 base`.

## Lijnverkeer rond je veld (2026-12-31)

- [x] **Lijnvliegtuigen kwamen van de verkeerde kant en draaiden na de start verkeerd af.**
  De toren rekent nu met dezelfde grootcirkel als het verkeer op kruishoogte (`fieldTraffic` in `movements.js`, `tower.js`). Honolulu–Narita 87° → 300°. Op 94.092 route-uiteinden meer dan 90° ernaast: 892 → 0. `npm run test:traffic` (in `test:veld`).
## Snelheid: de echte lucht staat er meteen (2026-12-31)

- [x] **De eerste seconden van elke vlucht hadden Cesiums kale lucht, zonder onze wolken** (2026-12-31)
  De ruis waar de wolken uit gesneden worden werd pas gemaakt als de cockpit bijna in beeld kwam, op de hoofddraad. Nu maakt een worker hem zodra de pagina opent (`noiseworker.js`, `readyNoise` in `cloudnoise.js`), met een derde van het rekenwerk en byte voor byte dezelfde uitkomst. `npm run test:lucht`, `docs/loading.md`. Review: de beeldsnelheidsregelaar van de lucht begint 19 s in plaats van 15 s na de ruis, zodat hij niet al tijdens het laden oordeelt.
- [ ] **Joris kijkt** op de tablet: `?start=EHAM`, liefst bij bewolking: staan de wolken er meteen als het laadscherm weggaat?
- [ ] De grond onder een start wordt in vier vragen na elkaar gemeten; tegelijk vragen scheelt 0,2 tot 2 s wachten (geprobeerd, zie `docs/loading.md`).
- [ ] randomlander melden (`cloudnoise.js` en `air.js` samen overnemen; met `noiseworker.js` erbij start hun lucht ook meteen) en `npm run check:vendor ../randomlander`.

## Wachtposities voor de baan (2026-12-31)

- [x] **Gele wachtpositie waar een taxibaan op de baan komt, op elk verhard veld** (2026-12-31)
  Vier gele lijnen (twee doorgetrokken, twee gestreept) op 90/75/60/40 m van de hartlijn naar de breedte van de baan, uitgerekend uit de lijnen (`holdingPositions` in `paving.js`, `docs/holding.md`). Gebakken velden 0 → 619, alle 49 banen. Review: op kleine velden met een parallelle taxibaan dichterbij (Scottsdale, San Carlos, Truckee) lag de lijn aan de verkeerde kant daarvan; nu ertussen. `npm run test:paving`, `node scripts/measure-holds.mjs`.
- [ ] **Joris kijkt**: `?start=EHAM&time=12:00`, `?start=LOWI`, `?start=KSDL`: ligt de gele band dwars over elke taxibaan vóór de baan, doorgetrokken aan de wachtkant? Te dik of te dun: `HOLD_LINE_M` in `paving.js`.
- [ ] Rode stopbalken 's nachts op dezelfde plek, ook buiten de gebakken velden; borden ernaast.
- [ ] Waar OSM `aeroway=holding_position` heeft die plek gebruiken; de tweede CAT II/III-lijn (Heathrow, Delhi, Zürich) ontbreekt, en in de VS ligt hij op 76 m in plaats van 90.
- [ ] Beeldtijd op een tablet bij een groot veld niet gemeten (Schiphol 1.513 → 2.765 verfstukken, zelfde primitief).
- [ ] randomlander melden (`paving.js` en `pavement.js` veranderd) en `npm run check:vendor ../randomlander`.
## Bomen die iemand los intekende (2026-12-31)

- [x] **Straatbomen en bomenrijen staan er nu, wereldwijd** (2026-12-31)
  Steekproef van 47 verharde velden (seed 155): in de tegel van het veld duizenden losse bomen en ~10 km bomenrij, 98 % zonder boom binnen 21 m, de rijen helemaal. Uit de Overture-tegel die de masten al lezen (geen extra download), `mappedtrees.js`, in de boomstroom met dezelfde begroting (een vierkant nooit voller dan bos). `?treerows=0`, `__fly.trees.state().single`, `npm run test:mappedtrees` (in `test:veld`, `-- --live` voor de steekproef), `docs/trees.md`. Review 2026-12-31: steekproef nagelopen, 3.897 → 21 kale bomen, rijen 9,7 → 0 km (de tegels gaven iets minder bomen dan de schrijver telde). Beeld niet gezien.
- [ ] **Joris kijkt**: `?start=EGSC`, `?start=SBRF`, `?start=LMML`, `?lat=48.86&lon=2.35&alt=150&hdg=90`, met en zonder `&treerows=0`: rijen langs straten en akkers, maat en dichtheid goed? Anders `ROW_STEP_M`/`MIN_GAP_M`/`lookOf` in `mappedtrees.js`.
- [ ] Beeldtijd op een tablet in een stad vol straatbomen niet gemeten (begroting 1.600, die nu in Parijs gehaald wordt).
- [ ] randomlander melden (`pylontiles.js`, `treetiles.js`, `treestream.js`) en `npm run check:vendor ../randomlander`.
- [ ] Hagen (`barrier=hedge`) blijven weg; geen paginatest voor de bomen in CI.
- [ ] Volgende kandidaten uit dezelfde steekproef: hekken (34 van 47), begraafplaatsen (31), houten palen (20), steengroeven (19). Gebouwhoogtes: gemeten hoogtes zeggen dat de gok 1,7× te hoog is, verdiepingen zeggen dat hij klopt; niet aangepast.
## Snelheid: vliegtuigen op het platform (2026-12-31)

- [x] **Elk vliegtuig op een veld kostte 10 tot 12 tekenopdrachten per beeld** (2026-12-31)
  Eén per verfkleur. Nu 3 (propeller 5): de kleur zit in de hoekpunten (`scripts/lib/craft-glb.mjs`, `repaint` in `livery.js`). 80 toestellen: 812 → 268 opdrachten, een derde tot bijna de helft minder tijd op de hoofdthread per beeld (drie metingen, software, drukke server); bestand per straalvliegtuig 312 → 187 kB. Beeld gelijk: geen pixel meer dan 2 van 255 anders. `npm run measure:apron`, `test-liveries.mjs` (in `test:veld`), `docs/loading.md`. Review 2026-12-31: modellen opnieuw gebouwd, byte voor byte gelijk aan wat erin staat; `repaint` schrijft alleen de kleuren van de vier verven; niet gekopieerd door randomlander. Tijden niet nagemeten, beeld niet gezien.
- [ ] **Joris kijkt** op de tablet: `?start=EHAM`, rondkijken over het platform: soepeler, en de vliegtuigen onveranderd (kleuren, glans van glas en metaal)?
- [x] **Eén download per type vliegtuig, ook voor de toestellen zonder eigen maatschappijkleuren** (2027-01-02). In een simulatie op Teterboro, Schiphol, JFK en Bodø samen 6 → 3 bestanden (304 → 124 kB gzip). Alle 16 kleurstellingen byte voor byte gelijk (`test:traffic`).

## Lampen in de baan (2026-12-31)

- [x] **Een nachtlanding op een groot veld had geen middenlijn, geen landingszone en maar één rij naderingslampen** (2026-12-31)
  Nu balkjes van vijf, een dichte dwarsbalk en een groene lijn op de drempel bij elke baan met naderingslichten; middenlijn (wit, rood-wit, rood) vanaf 2.100 m en 10 lijnroutes; landingszone en rode zijrijen vanaf 2.700 m en 30 routes (`runwaySystem` in `runwaylamps.js`). Tegen de FAA NASR: middenlijn 74 % terecht getekend, landingszone 55 %. `npm run test:lights`, `docs/flight-view.md`. Review 2026-12-31: op `main` gezet (na autoland en platformvoertuigen), code nagelezen, 811/332 lampen op een baan van 3.600 m nagerekend; NASR-telling niet zelf herhaald. `build`, `test:lights`, `test:night`, `test:approach`, `test:veld` groen. Beeld niet gezien.
- [ ] **Joris kijkt**: `?start=EHAM&time=night`: opstijgen, circuit, landen. Lijn over het midden, wit tapijt achter de groene drempel, rode rijen ervoor? Te fel van ver: `FINE_SIZE` en `FINE_SCALE` in `lights.js`.
- [x] **Ook de andere verlichte banen en de buurvelden hebben 's nachts witte randlichten** (2026-12-31)
  Tot twaalf extra banen, op de hoogte van het al geladen terrein. Alleen de gekozen baan krijgt naderingslichten. Op 500 plekken samen 377 → 857 banen geselecteerd vóór mist en terrein (`node scripts/measure-runway-edges.mjs`, `npm run test:lights`).
- [ ] VS: per baaneinde uit de NASR bakken wat er echt ligt.
- [ ] randomlander melden (`runwaylamps.js`, `lights.js`; optie `routesAt`) en `npm run check:vendor ../randomlander`.
- [ ] Beeldtijd op een tablet niet gemeten (zo'n 640 punten meer op een groot veld).

## Vertrekken krijgen hun gat waar de afrit ver is (2026-12-31)

- [x] **Op Zürich 14 en 34 vertrok bijna niemand: het gat achter een lander was vast 200 s** (2026-12-31)
  Genoeg alleen als de lander binnen 80 s van de baan is; op Zürich 14 duurt dat 83 s. Nu meet `aerodrome.js` hoe lang de laatste drie landers op de baan waren (middelste telt): gat = dat + 130 s, nooit minder dan 200, en geen lander over de drempel vóór de vorige eraf is. Vijf uur: Zürich 14 vertrekken 7 → 63, 34 10 → 66, Frankfurt 18 6 → 66 (landingen daar 77 → 43); 26 baaneinden: doorstarts 137 → 40. `node scripts/measure-crossings.mjs`, `test-aerodrome.mjs` (in `test:veld`), `docs/flight-view.md`. Review 2026-12-31: zelf nagemeten na de rebase op #221 (langere push), waardoor de nieuwe proef zakte; die heeft nu een ruimer platform en onderscheidt oud (60) en nieuw (95) duidelijk. Een doorstart telt niet mee als lander.
- [ ] **Joris kijkt**: `?start=LSZH` overdag met wind uit het zuidoosten of noordwesten (baan 14 of 34): vertrekt er tussen de landingen door, of staat de rij bij de wachtplaats stil?
- [ ] Niemand duwt achteruit zolang er landers binnenkomen waar aankomst en vertrek één platformtaxibaan in tegengestelde richting delen: Basel 15 (4 vertrokken per uur), Stuttgart 25 (5), Hamburg 15 (3), Kraków 07 (4). `inTheWay` houdt de push vast; landers op finale negeren hielp niet (Basel 4 → 5), het zijn de landers die al taxiën.

## Neus vooruit, en voertuigen op het platform (2026-12-31)

- [x] **Elk ander vliegtuig stond een kwartslag gedraaid** (2026-12-31)
  Op de grond en in de lucht, precies 90° links van zijn koers (Schiphol 60 van 60): de modellen hebben hun neus op -Z, Cesium neemt +Z als voorkant. `noseFirst` in `airframes.js` draait koers, stamp en rol goed voor `tower.js` en `traffic.js`. `npm run test:nose` (in `test:veld`).
- [x] **Verkeersvliegtuigen stonden alleen op hun plaats en rolden vanzelf achteruit** (2026-12-31)
  Nu sleepwagen, bandlader, bagagetrein, tankwagen en stroomkar op elke plaats waar een lijntoestel past (`apron.js`, `apronfleet.js`, `docs/apron.md`). Een push begint 25 s later (`PREP_S`). `npm run test:apron` (in `test:veld`), `npm run test:apron:sky`. `?apron=0` laat ze weg. Review 2026-12-31: Cesiums asrichting nagelezen en de neuzen nagerekend; hersteld: zonder terreinhoogte zouden de voertuigen op hoogte 0 hangen, nu worden ze dan niet getekend. Twee beelden van Schiphol gezien (geparkeerd); een push en een toestel in de lucht niet.
- [ ] **Joris kijkt**: `?start=EHAM&time=12:00`: taxiën, landen en vliegen de anderen met de neus vooruit? Staan er voertuigen om de toestellen, en duwt een sleepwagen wie vertrekt?
- [ ] Ze letten niet op taxiënd verkeer, op jou of op gebouwen; geen verkeer op de dienstwegen; geen trappen of bussen.
- [ ] De aandelen "aan het werk" (75 % overdag, 25 % 's nachts) zijn een schatting; beeldtijd op een tablet niet gemeten.
- [ ] `test:apron:sky` in de `sky`-job van CI (`.github/`, wacht op Joris).
- [ ] `node scripts/test-liveries.mjs` zakt soms door toeval (op `main` ook: 2 van 21 velden kregen in een half uur maar één soort toestel): langer laten lopen of een vaste loting.

## Kerktorens en minaretten (2026-12-31)

- [x] **Kerken en moskeeën hebben nu een toren, koepel of minaret, wereldwijd** (2026-12-31)
  Steekproef van 48 verharde velden (seed 148): 41 hebben een gebedshuis binnen 5 km, overal een gewoon blok. Uit dezelfde OpenFreeMap-tegel als de skyline, `steepletiles.js`/`steeples.js`, `?steeples=0`, `docs/steeples.md`. Vorm naar grootte, streek en naam (algemene kennis, geen telling). Een kerk zonder hoogte is nu 8 tot 16 m naar grootte (was 16) met een schuin dak. `npm run test:steeples` (in `test:veld`), `npm run test:steeples:sky`. Review 2026-12-31: het maken van de vormen hield Kabul tot 115 ms per tegel op, nu 13 (Istanbul 54 → 34, in Node); koepels staan nu ook 4 m in de grond, voor een helling. Beeld niet gezien.
- [ ] **Joris kijkt**: `?start=LSZB`, `?start=LFCC`, `?start=LFLB`, `?start=OAKB`, met en zonder `&steeples=0`: kloppen grootte en vorm bij de huizen? Te veel of te weinig: `STYLES` in `steepletiles.js`.
- [ ] Beeldtijd op een tablet niet gemeten (Kabul: 81 moskeeën, 26.000 driehoeken; Istanbul: 635 en 166.000).
- [ ] Geen schijnwerpers 's nachts; hindoetempels, pagodes en synagogen blijven een blok.
- [ ] randomlander melden (`roofs.js` veranderd) en `npm run check:vendor ../randomlander`.
- [ ] `test:steeples:sky` in de `sky`-job van CI (`.github/`, wacht op Joris).
- [ ] Volgende kandidaten uit dezelfde steekproef: houten palen (23 van 48), steengroeven (23), stadions (15).

## De autopiloot landt de A320 en de A380 (2026-12-31)

- [x] **"Fly it" liet op 200 ft los; wie niets deed kwam met 680 (A320) of 830 fpm (A380) neer** (2026-12-31)
  Met wielen uit en kleppen 3 of vol blijft de autopiloot nu aan: LAND, FLARE, ROLL OUT op het glas, daarna remmen op de hartlijn tot 25 kt (`descent.js`, flare-wet in `holdAutopilot`, `autoland` in `fleet.js`). A320 205–234 fpm, A380 103–205 fpm op een vlakke baan. PC-24 en Concorde als voorheen. `npm run test:descent`, `--quick` in `test:veld`, `docs/flight-view.md`. Review 2026-12-31: op een baan die 1,5 % afloopt kwamen beide nooit neer (doorstart); de flare volgt nu de helling, met vaste proeven op 0,8 % op en af. Ook gemeten: weinig brandstof, en een baan 8 m hoger of lager dan de index.
- [ ] **Joris kijkt**: `?start=final&aircraft=a320`, kleppen vol, wielen uit, P twee keer: landt hij zacht, en is de volle rem na het neerkomen niet te bruusk? (`RETARD_M`, `TOUCH_SINK` in `descent.js`.)
- [ ] A380 op een baan die flink oploopt landt stevig (0,8 %: 347 fpm; 1,5 %: 579 fpm en een stuiter).
- [x] Geen decrab: bij dwarswind kwam hij schuin neer (2026-12-31). Nu draait het roer de neus recht met 3 m onder de wielen (A380 2 m, `apDecrab`): bij 20 kt dwars A320 8,9° → 0,8°, A380 7,3° → 0,4°; helling in de flare hooguit 2,1°. Prijs: uitrol verder van de hartlijn (A320 3,2 m, A380 6,9–8,0 m, was 2,0–3,4). `npm run test:descent` (neus < 3°, nieuw geval 15 kt van links). Review: nagemeten, ook op 30 beelden/s.
- [ ] **Joris kijkt** bij dwarswind: draait de neus vlak voor het neerkomen recht, en blijft de A380 op de uitrol netjes op de lijn?
- [ ] Geen bovenwindse vleugel laag tegen de drift: de standregelaar in `jsbsim.js` houdt hem niet tegen het rolmoment van het roer. Daarom pas op 3 m.
- [ ] Onder 20 beelden per seconde landt hij steviger (2,5/s: tot 676 fpm): de autopiloot in vaste stappen laten rekenen.
- [ ] Geen autobrake-standen, geen reverse; Concorde kon het echt ook, maar nadert nog op 255 kt.
- [ ] `node scripts/test-descent-page.mjs --autoland` heeft geen regel in `package.json` en zit niet in CI (`.github/`, wacht op Joris).

## Eén fout is niet het einde van de vlucht (2026-12-31)

- [x] **Een fout in één beeld, of een tablet die de videokaart afpakt, maakte de vlucht onherstelbaar** (2026-12-31)
  De lus vroeg het volgende beeld pas op zijn laatste regel, Cesium stopt na een tekenfout, en niemand luisterde naar een verloren WebGL-context. Nu (`src/fly/keepgoing.js`) gaat de lus door, start het tekenen opnieuw (0 / 0,3 / 0,9 / 2,7 s), en komt er anders een kaart met "Carry on from here": de pagina laadt opnieuw met plaats, hoogte, koers en snelheid in het adres. `npm run test:keepgoing` (in `test:veld`), `npm run test:keepgoing:page`, `docs/flight-view.md`. Review 2026-12-31: hersteld dat de geluidsproef in `test:sky`, die het tekenen met opzet stilzet, voor een fout werd aangezien (`__fly.draw`).
- [ ] **Joris kijkt**: op de tablet vliegen, een tijd naar andere apps, terugkomen: gaat het door, of staat er een kaart die je terugzet waar je was?
- [ ] Zulke fouten naar `/log` sturen (`recorder.js`), zodat we weten hoe vaak en welke.
- [ ] Vluchtplan en brandstof meenemen bij "Carry on from here".
- [ ] randomlander melden (`scene.js`: nieuwe optie `showDrawErrors`) en `npm run check:vendor ../randomlander`.
- [ ] `test:keepgoing:page` in de `sky`-job van CI (`.github/`, wacht op Joris).
- [ ] `fetchData` (`base.js`) heeft geen tijdslimiet: een verzoek zonder antwoord houdt het laadscherm vast.

## Snelheid: de fijnste grond zonder waterplaatje (2026-12-31)

- [x] **Elke fijne terreintegel met land én water bracht een onverpakt waterplaatje van 64 kB mee** (2026-12-31)
  Een tegel van niveau 14 bij Schiphol: 69 kB, waarvan 3,5 kB grond. Niveau 14 wordt nu zonder plaatje gevraagd en krijgt een kwart (128 × 128) van dat van zijn ouder op niveau 13 (`leanterrain.js`); wie alleen een hoogte meet krijgt geen plaatje. Laag boven Amsterdam, eerste 70 s: al het terrein van 12,95 naar 6,82 MB. `?water=full` is de oude manier. `npm run test:leanterrain` (in `test:veld`, `-- --live` voor zeven echte plaatsen), `npm run test:leanterrain:sky`, `docs/loading.md`. Review 2026-12-31: tegels zelf bij de server nagewogen (2.129 → 423 kB voor 28 tegels); hersteld: een ouder die niet antwoordt kon de grond 20 s ophouden in plaats van 10. Beeld niet gezien.
- [ ] **Joris kijkt**: `?lat=52.375&lon=4.90&alt=250&hdg=0` en `?start=LFMN`: is de rand van het water goed? (Een punt van het plaatje is daar nu 10 m in plaats van 5 m.) Vergelijken met `&water=full` in een apart privévenster: anders komen de tegels uit de cache, zonder hun eigen plaatje.
- [ ] Zo ja: de grovere niveaus brengen hun 64 kB nog mee (5,8 MB in de eerste minuut boven Amsterdam); om het andere niveau (12 van 11, 10 van 9) kan hetzelfde.
- [ ] randomlander melden (`providers.js` en `leanterrain.js` samen overnemen) en `npm run check:vendor ../randomlander`.
- [ ] `test:leanterrain:sky` in CI (`.github/`, wacht op Joris).

## Tijd van de dag in het startmenu (2026-12-31)

- [x] **Zonsondergang en nacht waren alleen te bereiken met `?time=` in het adres** (2026-12-31)
  Vier knoppen in het startmenu: Morning, Sunset, Night, Right now; in een link `?time=sunset` en `?time=night`. Ze volgen de zon van het veld (`lightInstant` in `pilotparams.js`), op 29.460 velden nagerekend, en een sprong neemt het licht mee. `npm run test:pilotparams`, `npm run test:startmenu`, `docs/flight-view.md`. Review 2026-12-31: menu en docs beloofden dat de zon na tien minuten onderging, maar de klok van het beeld staat stil; de tekst is aangepast. Beeld niet gezien.
- [ ] **Joris kijkt**: `/fly.html`, tik Sunset en daarna Night: mooi licht, en blijft het 's nachts soepel op de tablet (niet gemeten)?
- [x] **Bij Sunset gaat de zon nu onder** (2027-01-02) — De zon loopt met het verkeer mee, ook bij versnellen, en staat stil op pauze. Op Schiphol zakt ze in twintig vliegminuten van +1,95° naar −1,09°. `npm run test:startmenu`.
- [ ] Startmenu: waarschuwen als de baan te kort is voor het gekozen toestel (A380 op Courchevel).
## Lichte toestellen kijken naar het weer (2026-12-30)

- [x] **Cessna's vlogen door de mist en landden in het donker op gras** (2026-12-30)
  Het veldverkeer keek niet naar het weer dat de lucht tekent. Nu `vfr.js`: VFR allemaal, MVFR de helft, IFR een tiende (alleen bij een verlichte verharde baan van 3.000 ft), LIFR geen; wind 25–35 kt, onweer of ijzel op het veld, en na de schemering een kwart bij een verlichte baan en anders niemand. Zakenjets tot 200 ft / 550 m. Lijnverkeer ongemoeid. `npm run test:vfr` (in `test:veld`), `npm run test:vfr:sky`, `docs/vfr.md`. Review 2026-12-31: naast lijnverkeer vertrokken geparkeerde Cessna's nog steeds in de mist (2 van 2 in 4 uur, nu 0; `mayGo`, `goes` in `aerodrome.js`), en een veld begon ook opnieuw als het van half naar helemaal vliegbaar ging (nu alleen van bijna niets naar minstens de helft, `cleared`).
- [ ] **Joris kijkt**: `?start=KPAO&time=11:00&vis=300&cloud=OVC001`: staan de Cessna's stil in de mist? Met `&vis=40000&cloud=FEW200`: rijdt en vliegt er weer iets? `__fly.tower.flying` zegt wat de toren ervan maakt.
- [ ] De drempels zijn een oordeel, geen telling: constanten bovenin `vfr.js`.
- [ ] Lijnverkeer vliegt in alles, dwarswind op de baan telt niet, en niemand zegt het op de radio.
- [ ] `test:vfr:sky` in de `sky`-job van CI (`.github/`, wacht op Joris).
- [ ] Tweede landingsbaan bij hubs: 54 lijnvelden vragen op het drukste uur meer dan 64 bewegingen (Peking 185, Dallas 158, Atlanta 141; telling van de bouwer, niet nagemeten).

## De strook zelf (2026-12-30)

- [x] **Een gras- of grondbaan is nu een zichtbare strook, niet alleen twee rijen bakens** (2026-12-30)
  48 % van de banen in de index is onverhard; op Sentinel-2 is de strook bij 20 van de 48 terug te vinden (`python3 scripts/strip-survey.py`). Nu ligt er een dunne tint over de foto (`stripBands`/`stripWash` in `paving.js`): midden het sterkst, zijkanten minder, 3 m rafelrand, kleur naar OSM-`surface`. 16.356 stroken op 15.163 velden. Niet onder een nationale luchtfoto en niet bij `?paving=paint`. `npm run test:paving`, `docs/flight-view.md` ("The strip itself"). Review 2026-12-30: steekproef herhaald (20 van 48), aantallen nagerekend en verbeterd, tegenspraak in de docs over de nationale luchtfoto hersteld.
- [ ] **Joris kijkt**: `?start=FYHV`, `?start=YCMK`, `?start=BR-0342`, `?start=EGHP`, vanaf circuithoogte, met en zonder `&paving=paint`. Te flauw of te sterk: `STRIP_WASHES` in `paving.js`.
- [ ] Bij sneeuw blijft de strook aardekleurig op een witte foto.
- [ ] randomlander melden dat `paving.js` en `pavement.js` veranderd zijn (zonder `sharp` in de payload tekenen zij de strook overal, ook op NAIP) en `npm run check:vendor ../randomlander` draaien.
- [x] Volgende kandidaat uit dezelfde steekproef: kerktorens en minaretten (2026-12-31, hierboven).

## Grondprogramma's in de eerste seconden (2026-12-30)

- [x] **De grond maakte bij de start programma's voor een toestand die een seconde later weg was** (2026-12-30)
  Cesiums grondnevel (aan tot `air.js` de lucht overnam), de kleur van de mist (pas na het eerste weerbericht) en het zeemateriaal (pas bij `createSky`) liggen nu vast vóór het eerste beeld: `steadyHaze`, `shifted`, `laySea` in `sky.js`. Chambéry in software, venster 400 × 250: 2 van 21 programma's (circa 0,15 s van 4 s) → 0. Kleine winst; de "44 van de 63" van 25 december was al grotendeels weg. `npm run test:groundprograms` (`-- --page`), `docs/loading.md`. Review 2026-12-30: Cesiums shader nagelezen (nevel telt onder 3.600 km niet mee), oude en nieuwe build nagemeten, build en alle node-tests uit CI goed. Beeld niet gezien.
- [ ] **Joris kijkt**: `?start=lflb&time=12:00` en `?start=EHAM`: zien de eerste seconden er uit als eerst (nevel naar de horizon, zee en meren)?
- [ ] randomlander melden (`sky.js` en `scene.js` samen overnemen) en `npm run check:vendor ../randomlander`.
- [ ] Wat overblijft is variatie: een programma per aantal foto's op een tegel × mist × water × gat van een gebakken veld, in reeksen van 5–7 als de grond van de start binnenkomt. Minder soorten tegels is de volgende stap.
- [ ] Niet gemeten op een echte videokaart of tablet.

## Startmenu met het toetsenbord (2026-12-30)

- [x] **Typen, pijltjes en Enter in het startmenu, zonder muis** (2026-12-30)
  De focus stond bij openen op `body`, pijl-omlaag in het zoekveld deed niets, en voor een schermlezer was het menu geen dialoog. Nu (`start.js`): focus in het zoekveld (op touch op het sheet, dus geen toetsenbord), pijltjes verplaatsen een verlichte rij ("Enter ↵"), Escape leegt het veld, Tab blijft in het menu, `role="dialog"`, `aria-pressed` op toestel en startpositie. `names.json` pas bij een toets of druk in het veld. `npm run test:startmenu` na een build, `docs/flight-view.md`. Review 2026-12-30: rebase op #205 zonder conflict; hersteld: na "Near me" stond er "Enter ↵" op de eerste rij terwijl Enter opnieuw naar de locatie vroeg.
- [ ] **Joris kijkt**: `/fly.html` op de laptop, niet klikken, typ `paris`, twee keer pijl-omlaag, Enter: start op de derde rij? Op de telefoon: geen toetsenbord bij openen?
- [ ] `test:startmenu` in de `sky`-job van CI (`.github/`, wacht op Joris).
- [ ] Niet met een echte schermlezer of een Japans of Chinees toetsenbord geprobeerd.
- [ ] Dezelfde pijltjes in de springlijst en het vluchtplan tijdens de vlucht (`main.js`).

## Het hele platform (2026-12-30)

- [x] **Grote velden hadden maar een stuk van hun platform** (2026-12-30)
  OSM tekent een groot platform als relatie: een omtrek uit losse stukken, vaak meer omtrekken. `surfacesFromOverpass` las alleen het eerste `outer`-lid; wereldwijd geldt dat voor 641 van de 1.040 platformrelaties, op 334 velden. Nu maakt `ringsOf` in `osmpaving.js` van elk gesloten deel een vlak, met de gaten bij hun deel. LSZH, LFPG, EHAM, KLAX en LOWI opnieuw gebakken: Zürich 30 → 60 ha, CDG 319 → 410. `npm run test:paving`, `docs/flight-view.md` ("The whole apron"). Review 2026-12-30: Brisbane, Helsinki en Zürich zelf bij Overpass gevraagd, alle platforms samen: 3 → 99, 59 → 165 en 30 → 60 ha; alles wat geen relatie is gelijk, elk vlak laat zich tekenen, lichtmasten 9 → 38, 30 → 59 en 29 → 53.
- [ ] **Joris kijkt**: `?start=YBBN`, `?start=EFHK`, `?start=LSZH` overdag: ligt het beton onder het hele platform? Met `&time=22:00`: schijnwerpers over hetzelfde vlak, niet te veel?
- [ ] Beeldtijd 's nachts op een tablet met de extra schijnwerpers niet gemeten.
- [ ] Denver (relatie 1224462): vier "gaten" liggen buiten elk deel en vervallen; een relatie met `outer` en `inner` omgewisseld tekent nog fout.
- [ ] Op 10 velden (o.a. BIKR) staan 11 banen omgekeerd in de index (richting > 135° van het nummer): omdraaien bij het laden.
- [x] `test-traffic.mjs` zag soms geen geparkeerde turboprop. De toren bij Bodø loot nu met een vaste reeks (2026-12-31).
## Verkeersinformatie op de radio (2026-12-30)

- [x] **De verkeersleider zegt waar ander verkeer zit** (2026-12-30)
  "traffic, 2 o'clock, 4 miles, crossing right to left, 1000 feet above, Boeing 737", antwoord "Looking out". Binnen 5 NM en 1.500 ft, naderend, tussen negen en drie uur; 40 s tussen twee meldingen, hetzelfde toestel eens per vier minuten. `trafficinfo.js`, `npm run test:trafficinfo` (in `test:veld`), `docs/trafficinfo.md`. Gesimuleerd: 18 van 22 toestellen genoemd in 144 min bij 30 bewegingen per uur (was 0). "600 feet" klinkt nu als "six hundred feet". Review 2026-12-30: bij 4× en 8× snelheid stapelden de meldingen zich op vóór een klaring; de 40 s gelden nu ook in echte tijd.
- [ ] **Joris luistert**: `?start=EHAM` overdag, geluid aan, starten, `Y` bij de overdracht, rondvliegen op 2.000–4.000 ft: komt de melding, en zit het toestel waar hij zegt? Te vaak: `GAP_S`/`AGAIN_S` in `trafficinfo.js`.
- [ ] "Traffic in sight" gaat op afstand, niet op zicht.
- [ ] De toren laat je nog niemand volgen ("follow the Boeing on 3 mile final"); een veld zonder toren zegt niets.

## Geen hapering als het licht verandert (2026-12-30)

- [x] **Elk grondprogramma werd opnieuw gecompileerd zodra het licht veranderde** (2026-12-30)
  Cesium maakt een ander programma voor een foto met helderheid, verzadiging of gamma precies 1, en `sky.js` schrijft alle drie. Dus alles opnieuw bij het eerste weerbericht, onder de eerste wolk en bij schemering, in één klap op de hoofddraad. Nu nooit precies 1 (`applied`, `steadyGround` in `sky.js`, aangeroepen in `scene.js`). `npm run test:groundprograms` (`-- --page` voor de browser), `docs/loading.md`. Review 2026-12-30: rebase op #203, alleen `TODO.md` botste; nagemeten in Chambéry, middag en dan nacht, softwarematig: `main` 28 grondprogramma's waarvan 11 opnieuw bij het donker worden, nu 14 en 0. Build en node-tests groen; beeld niet gezien.
- [ ] **Joris kijkt**: `?start=lflb&time=17:30` door de schemering vliegen, en op een heldere dag onder een wolkendek door: hapert het beeld nog als het licht verandert?
- [ ] randomlander melden (`sky.js` en `scene.js` samen overnemen) en `npm run check:vendor ../randomlander`.
- [ ] `test:groundprograms` in de `build`-job van CI (`.github/`, wacht op Joris).
- [ ] Niet gemeten op een GPU of tablet: wat de vermenigvuldiging per grondpixel kost die nu altijd aan staat.
- [x] Propellerbladen in `test:veld` vielen soms buiten de steekproef. Vaste reeks in `test-liveries.mjs` (2026-12-31).

## Watertorens, tanks en silo's (2026-12-30)

- [x] **Watertorens, opslagtanks en silo's staan er nu, wereldwijd** (2026-12-30)
  Steekproef van 48 verharde velden (seed 127): 248 gemapt binnen ~7 km, 140 stonden al als gebouw, 108 nergens (34 van de 42 watertorens), op 18 velden. Uit dezelfde Overture-tegel als de masten (geen extra tegel), `tanktiles.js`/`tanks.js`, `?tanks=0`, `docs/tanks.md`. `npm run test:tanks` (in `test:veld`), `npm run test:tanks:sky`. Review 2026-12-30: rebase op #201 zonder conflict; hersteld: een brede tank kon op een helling aan de lage kant los van de grond staan, een oliehaven (Antwerpen 127 in één cel) werd in één beeld gebouwd, en een hoogte in voet werd als meter gelezen. Beeld niet gezien.
- [ ] **Joris kijkt**: `?start=KCTZ`, `?start=FTTJ`, `?start=LPPD`, met en zonder `&tanks=0`: kloppen vorm, hoogte en kleur van de watertorens en tanks?
- [ ] Waar een machine een omtrek onder een tank zonder `building`-tag tekende, staat het blok van de gebouwenstroom in de tank (Boston: 29 van 30; meestal lager dan de tank, soms steken hoeken uit).
- [ ] Een tank met `building`-tag blijft een blok met plat dak en geraden hoogte: ronde tanks uit de gebouwenstroom halen en hier tekenen.
- [ ] Geen rood licht op een hoge watertoren, en geen obstakel: je vliegt erdoorheen.
- [ ] Beeldtijd op een tablet niet gemeten.
- [ ] `test:tanks:sky` in de `sky`-job van CI (`.github/`, wacht op Joris).
- [ ] Volgende kandidaten uit dezelfde steekproef: onderstations (30 van 48), hekken (34), zonneparken (16), pieren (12), houten palen (23).

## Lichte toestellen zoals de FAA ze telt (2026-12-30)

- [x] **Drukke Amerikaanse velden waren bijna leeg, en op een lange baan vlogen alleen zakenjets** (2026-12-30)
  Eén getal per soort veld (10/24/40 per dag) zat op 40 % van 3.248 FAA-velden binnen een factor twee: Van Nuys 40 tegen 904, Palo Alto 24 tegen 410. Nu `public/airports/lightcounts.json` (FAA Terminal Area Forecast 2024, publiek domein, 19 kB over de lijn; `node scripts/build-lightcounts.mjs`), door `tower.js` opgehaald; elders de oude regel. Aandeel jets uit de telling, elders 10 % op een lange baan zonder lijndienst tot 100 % bij een hub (`jetShare`). Buiten geparkeerd: één per vier bewegingen per dag, hoogstens 30 (`lightOutside`). `test-traffic.mjs` (in `test:veld`), `docs/flight-view.md`. Review 2026-12-30: rebase op #200 zonder conflict; hersteld: zakenjets op grind en op banen onder 3.000 ft, en 44 velden met een lege telling (o.a. Offutt) waren uitgestorven. Lijnverkeer en licht verkeer door elkaar nagevlogen (15 of 20 lijn + 24 licht per uur, 64 uur elk): nooit twee op de baan, nooit binnen 300 m. Beeld niet gezien.
- [ ] **Joris kijkt**: `?start=KVNY` en `?start=KPAO` overdag: geparkeerde lichte toestellen en om de drie à vier minuten een start of landing? `?start=KTEB`: vooral zakenjets?
- [ ] Eén baan doet hoogstens ~17–20 lichte toestellen per uur (echt Van Nuys: 100): touch-and-go en een kortere tussenruimte tussen twee lichte toestellen. Daarom vraagt `perHour` er hoogstens 24 (`MOST_LIGHT`).
- [ ] Alleen de VS heeft tellingen; voor de rest van de wereld geen open bron gevonden.
- [ ] Beeldtijd op een tablet op een druk veld niet gemeten.
- [ ] `build-lightcounts.mjs` heeft nog geen regel in `package.json`.

## Zoeken in je eigen taal (2026-12-30)

- [x] **"den haag", "bruxelles", "genève", "москва" en "東京" vonden niets** (2026-12-30)
  `search.json` draagt nu ook hoe een stad nog meer heet (GeoNames `alternateNamesV2`): 22.594 namen bij 10.253 steden. Steden vanaf 100.000 op hun naam in de landstaal: een veld binnen 150 km in de eerste vier rijen 4,1 % → 90,3 %. "roma" en "wien" tonen Rome en Wenen vóór Queensland en Alaska. Bestand 371 → 538 kB over de lijn, pas bij de derde letter. `npm run test:search`, `docs/flight-view.md`. Review 2026-12-30: rebase op #198 zonder conflict; nageteld op een eigen steekproef (4,4 % → 88,7 %); hersteld: "Санкт-Петербург" en "Kota Bogor" vielen weg omdat het laatste woord er al stond; de rest van de zoekvolgorde vergeleken met `main` (949 zoekwoorden, 13 anders; alleen "barrow" en "ilu" kregen een andere bovenste rij: Barrow-in-Furness vóór Barrow in Alaska, Ilo vóór een code).
- [ ] **Joris kijkt**: `/fly.html`, typ `den haag`, `antwerpen`, `roma`, `東京`: de velden van die stad bovenaan?
- [ ] Namen die GeoNames als historisch of zonder taal boekt ("'s-gravenhage", "peking", "bombay") vinden de stad nog niet.
- [ ] De namen verversen vraagt de GeoNames-bestanden (205 MB): `node scripts/build-town-search.mjs <map>`; zonder map blijven de bestaande staan.
- [ ] Laadregel onder het startmenu blijft op "Surveying the airfields against the terrain…" staan terwijl alles geladen is (`main.js`, vóór `await startMenu.chosen`).

## Bruggen staan overeind (2026-12-29)

- [x] **Bruggen zijn nu een dek op pijlers, wereldwijd** (2026-12-29)
  Een brug was verf op de grond en boven water niets: auto's reden over de golven. Uit dezelfde OpenFreeMap-tegel als de auto's (`brunnel=bridge`), geen extra download: `bridgetiles.js` (welke, hoe hoog, het net), `bridges.js` (tekenen), in de cellen van `cars.js`; auto's en treinen rijden over het dek. `?bridges=0`. `node scripts/test-bridges.mjs` (via `test-cars.mjs` in `test:veld`), `docs/bridges.md`. Review 2026-12-29: rebase op #195 zonder conflict; hersteld: een viaduct zakte tot op de grond waar zijn `layer` wisselt (tien echte tegels: 294 uiteinden → 17), een brug met zijn eind net over een tegelrand was een muur (Lagos 546 % → 12 %), en auto's doken bij de tegelrand van het dek. Build, alle node-tests uit CI en `test-bridges-sky.mjs` (Lagos, software) groen.
- [ ] **Joris kijkt**: `?lat=6.511&lon=3.405&alt=300&hdg=0` (Lagos) en `?lat=34.69&lon=135.5&alt=300&hdg=0` (Osaka, viaducten door de stad; niet in beeld bekeken): geloofwaardig? Soepel op de tablet (niet gemeten)?
- [ ] Korte viaducten op vlak land zijn een bult (het terrein kent geen taluds); een vrachtwagen eronder rijdt door het dek. Een afrit die maar 20 m als brug op de kaart staat, valt in die 20 m naar de grond.
- [ ] Een lang viaduct over een diep dal zakt op een tegelrand tot 6,5 m boven de dalbodem.
- [ ] Geen bogen, kabels of torens; bruggen verschijnen pas op 3,5 km (1,5 km op touch) en niet boven 1.800 m.
- [ ] Lantaarns blijven onder het dek op de grond; schepen en vliegtuigen gaan door een brug heen.
- [ ] `test-bridges-sky.mjs` in `package.json` en in de `sky`-job van CI (`.github/`, wacht op Joris).
## Wachten voor de baan, op elk veld (2026-12-29)

- [x] **Taxiënd verkeer stak op grote velden de baan over vóór een lander of starter** (2026-12-29)
  `holdShort` in `aerodrome.js` gold alleen op smalle velden. Nu overal: wachten voor een lander of starter die nog langs moet komen, voor wie er is voordat hij over is, en voor jou op de baan of op final. 18 hubs, 138 baanrichtingen, een uur elk: 277 → 84 keer iemand voor een lander of starter op de baan, evenveel verkeer. `node scripts/measure-crossings.mjs`, `test-aerodrome.mjs` (in `test:veld`), `docs/flight-view.md`. Review 2026-12-29: rebase op #195 zonder conflict; nagemeten op de drukste stand (64 per uur): negen hubs 284 → 105, en vier velden die de schrijver niet had (Zürich, Hamburg, Lyon, Brussel) 25 → 0; niemand wacht langer dan 106 s, behalve zolang jij zelf op de baan staat; de twee nieuwe tests falen op de oude code. Build en alle node-tests uit CI groen, browsertests aan CI, beeld niet gezien.
- [ ] **Joris kijkt**: `?start=KSFO`, `?start=KATL` of `?start=LSGG` overdag bij een baankruising: stopt taxiënd verkeer voor de baan tot de lander of starter voorbij is? En steekt niemand over vlak voor je eigen start of landing?
- [ ] Routes die meer dan 300 m over een baan in gebruik lopen (Frankfurt 18/36, Madrid 18L/36R, Boston 14) rijden nog als voorheen: 61 van de 84 resterende gevallen.
- [ ] Een opgelijnde vertrekker wacht niet op wie nog aan het oversteken is (de andere 23); dat kostte Madrid 18L bijna alle vertrekken.
- [ ] Brussel 01 op de drukste stand: 0 tot 1 → 2 tot 4 doorstarts per uur (vier seeds), 15 tot 17 → 11 tot 16 landingen; vermoedelijk staat een wachtende bij de afrit in de weg (niet uitgezocht).
- [ ] Vertrekken blijven op sommige richtingen steken, ook vóór deze wijziging: Hamburg 15 (3), Lyon 17R (5). (Zürich 14 en 34 opgelost op 2026-12-31.)
- [ ] Rekentijd op een tablet bij een drukke hub niet gemeten.

## Snelheid: welke routes komen langs (2026-12-29)

- [x] **Zoeken welke lijntoestellen langskomen kostte boven Europa 190–280 ms per 15 km, plus 36–107 ms in één stuk bij het laden** (2026-12-29)
  Nu op de eenheidsbol (`lookout`, `routeWindow` in `movements.js`): Schiphol 19–47 ms, geen middelpunten meer. Zelfde routes, zelfde stuk van elk; `test-traffic.mjs` (in `test:veld`) houdt de oude manier ernaast op 100 plaatsen. `docs/loading.md`. Review 2026-12-29: rebase op #191 zonder conflict; met een eigen script op 400 andere plaatsen nul verschillen in 54.629 routes, 5,6× sneller; de snelheidseis in de test van 3× naar 2×, zodat een drukke CI-machine hem niet laat vallen. Build en alle node-tests uit CI groen, browsertests aan CI.
- [ ] Niet gemeten op een echte tablet.
- [ ] Geprobeerd en teruggedraaid: vliegmodel en veldenindex al vragen bij het openen. Ze delen dan de lijn met de motor en het startmenu komt 0,7–1,2 s later (10 Mbit/s). Kan wel als de server verzoeken na elkaar stuurt: meten op de echte site.
- [x] Eén model voor de acht kleurstellingen, zie «Snelheid: vliegtuigen op het platform».
- [ ] `runwayfixes.json` (0,20 MB gzip per start) bij het inpakken in `index.pack.json` verwerken.

## Grondverkeer als Overpass niet antwoordt (2026-12-29)

- [x] **Een vliegveld had een leeg platform en geen taxiënd verkeer als Overpass traag of plat was** (2026-12-29)
  3 van 8 velden kregen niets (kleine steekproef). Nu springen de vectortegels van OpenFreeMap in na 10 s of bij een fout (`groundtiles.js`): kruisingen worden knopen, een gate wordt een opstelplaats 28 m voor de deur. Een laat antwoord van Overpass wint op de kaart en het platform; de dobbelsteen vraagt geen tegels. `npm run test:groundtiles` (in `test:veld`), `docs/flight-view.md`. Review 2026-12-29: rebase op #175 zonder conflict; hersteld: aan een pier stonden toestellen soms verkeerd om (KATL 8 van 201) en vond het verkeer de taxibaan niet, nu krijgt die een knoop recht voor elke gate (bruikbare plaatsen KDEN 25 → 51, VHHH 7 → 13, EHAM 41 → 48); wachttijd 6 → 10 s. Build en node-tests groen, browsertests aan CI, beeld niet bekeken. Tweede review 2026-12-29: rebase op #186, conflicten in `package.json` en `TODO.md` met beide kanten opgelost; live tegels zonder Overpass: KDEN 177 plaatsen, EHAM 140, VHHH 90, NZAA 56, LFLB 0 (alleen taxibanen); geen gemaakte plaats binnen 10 m van een taxibaan of 100 m van een baan. Build, `test:groundtiles`, `test:veld`, `test:paving`, `test:approach` groen. Derde review 2026-12-29: rebase op #188, conflicten in `package.json` en `TODO.md` met beide kanten opgelost; `groundAt` met Overpass uit, echte tegels: EDDM 165 plaatsen in 2,0 s, KDEN 177 in 1,4 s, SBRF 25, LFLB 0; tweede vraag 0 ms uit het geheugen. Geen gekopieerde module geraakt (`vendor-sync.mjs`). Build, `test:groundtiles`, `test:veld`, `test:paving`, `test:approach` groen.
- [ ] **Joris kijkt**: `?start=VHHH`, `?start=KDEN`, `?start=NZAA` in een privévenster: staan de toestellen vóór de terminal (niet erin, niet op een taxibaan) en rijdt er iets? `__fly.fieldGround.standIn` zegt of de tegels insprongen.
- [ ] De toren houdt de plaatsvervanger voor dat bezoek, ook als Overpass later wel antwoordt.
- [ ] De tegels reiken 4,5 km: op Hongkong ligt de startbaan verder. Tegels langs de banen uit de index erbij vragen.
- [ ] Decoderen en knopen leggen op de hoofdthread (0,2 tot 0,5 s in Node voor een hub, met de graaf erbij): op een tablet meten, anders naar een worker.
- [ ] De wind zet je op gras terwijl er asfalt ligt: PC-24 1,6 % van de gevallen, A320 0,22 % (o.a. SLLP, UTTT). Verhard eerst in `windRunways`.
- [ ] Een link met een decimale komma (`?lat=47,26&lon=11,25`) geeft NaN aan het vluchtmodel.

## Sneeuw in de lucht (2026-12-29)

- [x] **Waar het sneeuwt vallen er nu vlokken, in plaats van alleen regendruppels op het glas** (2026-12-29)
  170 van 5.073 stations meldden sneeuw (233 regen, 6 onweer); overal alleen water op de ruit. Nu `snowflakes.js`/`snowfall.js` (één nabewerkingspas, uit als het niet sneeuwt): stilstaand vallen ze en hellen ze met de wind, in de vlucht zijn het strepen uit het punt waar je heen vliegt. Alleen onder de wolk (`precipTopM` in `sky.js`). 319 vlokken op 1280×720 bij gewone sneeuw, 224 strepen op 140 kt. `?snowfall=2` / `?snowfall=0`, `npm run test:snowfall` (in `test:veld`), `npm run test:snowfall:sky`, `docs/snow.md`. Review: hagel (GR/GS) geeft geen vlokken, en in pauze draaien ze goed mee als je rondkijkt.
- [ ] **Joris kijkt**: `?start=ENBO&snowfall=2`, stilstaan en dan starten; ook `&time=22:00` met de wielen uit. Lijken de strepen in de vlucht op sneeuw of op krassen (`LONGEST`, `STREAK_FADE`, `amountOf` in `snowflakes.js`)? Blijft het soepel op de tablet (niet gemeten)?
- [ ] De druppels op het glas blijven ook bij sneeuw; sneeuw blijft nergens liggen en de baan remt niet slechter.
- [ ] Vlokken zwaaien mee als de vliegrichting draait, en staan in het buitenaanzicht ook vóór het toestel.
- [ ] `test:snowfall:sky` in de `sky`-job van CI (`.github/`, wacht op Joris); eerst de beeldvergelijking stabiel maken: die faalt soms door landschap dat nog binnenkomt (de pas zelf verandert zonder sneeuw 0 beeldpunten).
- [ ] **randomlander: `sky.js` is veranderd** (nieuwe sleutel `precipTopM` in de toestand, achterwaarts compatibel). Melden met `bot-msg` + `npm run check:vendor ../randomlander` (kon vanuit de review niet).

## Regels op het glas door elkaar (2026-12-29)

- [x] **"ground · brake" stond bij elke start door de wind heen gedrukt** (2026-12-29)
  De regel "gear · flaps 1 · ground · brake" liep over de wind (`347/02`) op dezelfde rij, bij elke start en elke uitrol, op elk apparaat. Nu twee regels (`configLines` in `panel.js`): "gear · flaps 1" naast de wind, "ground · brake · spoilers" op de onderste rij; stuurwet en g een rij omhoog, trim naast de invoer. Op de grond heet het altijd `spoilers`. `npm run test:glass` (in `test:veld`), één controle in `test:sky`, `docs/flight-view.md`. Review 2026-12-29: al op #173, geen conflict; het echte paneel met `fly.css` in Chrome, zonder 3D, op 1280, 1180, 844 en 667 px breed: de oude regel op zijn langst liep over de wind én het koersgetal, de nieuwe raakt niets; build en alle node-tests uit CI groen, `test:sky` aan CI gelaten. Tweede review 2026-12-29: rebase op #186, conflicten in `package.json`, `docs/flight-view.md` en `TODO.md` met beide kanten opgelost; de nieuwe MAG/TRU naast de koers staat rechts van de wind, raakt de regels niet; build, `test:glass`, `test:veld`, `test:approach` groen.
- [ ] **Joris kijkt**: `?start=lflb`, linksonder op het glas: vier nette rijen, en staat de wind links van de koers vrij?
- [x] **Bovenbalk op touch** (2027-01-01): alle negen knoppen van 30 naar 44 px hoog. Met geluid aan op 568 × 320 past de volumeschuif op dezelfde rij (balk van 80 naar 46 px) en is de × van de coach weer te tikken. Op nog smallere schermen opzij vegen. Twee maten in `test:sky`.
- [x] Startmenu: focus, `role="dialog"`, `aria-pressed` en pijl-omlaag (2026-12-30): zie "Startmenu met het toetsenbord".
- [ ] Het glas zegt "keyboard" op een tablet tot de eerste duim; de × van de coach is 40 × 40 px op touch.

## Eén taxibaan naar het midden van de baan (2026-12-29)

- [x] **Vertrekkers begonnen hun start halverwege de baan en kwamen los voorbij het einde** (2026-12-29)
  Op velden waar geen taxibaan tot bij de drempel komt: op 16 van 36 gemeten richtingen (18 velden) los voorbij het baaneinde, nu 0. Een vertrekker rijdt terug over de baan, keert en start met de hele baan (`backtrackFrom`, `turnRound`, `onlyWay` in `aerodrome.js`); zo'n veld draait één toestel tegelijk, hoogstens 12 per uur. `node scripts/measure-backtrack.mjs`, `test:veld`, `docs/flight-view.md`. Review 2026-12-29: rebase op #178 zonder conflict; de eerste versie zette ook Boston, Madrid, Manchester, Venetië en Zürich 28 op 12 per uur en liet Schiphol van 18R vertrekken; nu alleen nog waar de baan echt de enige weg is, met twee tests die op de eerste versie falen. 49 grotere velden (224 richtingen) gelijk aan `main`; build en tests zonder browser groen, browsertests aan CI; beeld niet gezien.
- [ ] **Joris kijkt**: `?start=EKVG` of `?start=GCGM` overdag naast de baan: rijdt een vertrekker terug over de baan, keert hij netjes aan het einde, en komt hij ruim voor het einde los?
- [x] Taxiroutes die op grote velden een baan in gebruik kruisen (Genève, Schiphol) steken nog over alsof het een taxibaan is. (2026-12-29, zie "Wachten voor de baan, op elk veld")
- [ ] Paro (VQPR): een opstelplaats ligt op de baan zelf. Bonaire (TNCB) en Pico (LPPI): de baan in de index ligt ~150 m naast die van OpenStreetMap, dus geen grondverkeer.
- [ ] Je eigen taxiroute (`taxi.js`) rijdt nog niet terug over de baan.

## Schepen op zee (2026-12-28)

- [x] **De zee was leeg** (2026-12-28)
  Vrachtschepen en vissersboten op de echte vaarroutes (World Bank AIS-dichtheid, 1,07 MB gebakken), veerboten op de OSM-veerlijnen, met kielzog en 's nachts lichten. `ships.js`, `shiptracks.js`, `npm run test:ships` (in `test:veld`), `docs/ships.md`. `?ships=0` laat ze weg. Review 2026-12-28: rebase op #164 zonder conflict; hersteld: op lange rechte veerlijnen (tot 39 km, Los Angeles) voer het schip halverwege tot 30 m onder water, kielzog liep over de oever, veerboot lag half op de kade. Beeld niet gezien, browsertests aan CI. Tweede review 2026-12-29: rebase op #179, conflicten in `main.js`, `package.json`, `README.md` en `TODO.md` met beide kanten opgelost (naast de geparkeerde auto's); in Googles 3D-wereld nu ook uit, net als `parked`; build, `test:ships` (ook `--live`, 15 plaatsen), `test:veld`, `test:approach`, `test:fdm` groen.
- [ ] **Joris kijkt**: `?lat=51.97&lon=3.95&alt=600&hdg=280`, ook met `&time=22:00`: geloofwaardig, te veel of te weinig schepen, en blijft het soepel op de tablet (niet gemeten)?
- [ ] Aantallen zijn een schatting (`PER_KM2`, `FERRY_GAP_M` in `shiptracks.js`): te weinig vrachtschepen bij Dover, waarschijnlijk te veel veerboten bij Los Angeles.
- [ ] Geen afgemeerde schepen, geen jachten, niets op het meer van Genève en smalle rivieren; schepen varen door bruggen en elkaar.
- [ ] **randomlander: `vectortile.js` exporteert nu `gunzip`** (achterwaarts compatibel; alleen van belang als zij dat bestand kopiëren). Melden met `bot-msg` kon vanuit de review niet.

## Condensstrepen (2026-12-28)

- [x] **Lijntoestellen hoog in de lucht trekken nu strepen, wereldwijd** (2026-12-28)
  Vanaf FL260 vliegen ze ook met Traffic uit (max 16, touch 8), niet op de kaart. Of er een streep is en hoe lang volgt uit temperatuur en vocht van Open-Meteo op hun hoogte (`contrails.js`, getekend in `air.js`), in dezelfde aanvraag als de wind. Routes zoeken gaat nu in stukjes van 3 ms per beeld (was 0,13-0,38 s ineens). `docs/contrails.md`, `test:contrails` (nu in `test:veld`, dus in CI). Review 2026-12-28: rebase op #164 zonder conflict; hersteld: het eerste beeld met de routetabel zocht nog 150 ms ineens (controle in `test-liveries`: 94 ms op de oude code, nu onder 6); vier plaatsen live bij Open-Meteo nagevraagd. Tweede review 2026-12-29: rebase op #178, conflicten in `ATTRIBUTION.md`, `traffic.js`, `package.json` en `TODO.md` opgelost met beide kanten; `test:contrails:sky` opnieuw groen op de samengevoegde code; het verkeer kost met Traffic uit in Node 1,1 ms per beeld bij Parijs en Schiphol (p99 4,6), 0,3 in Malawi.
- [ ] **Joris kijkt**: `?start=LFLB&time=12:00&cloud=FEW200` en `?start=EHAM`: geloofwaardig wit, niet te veel? Blijft het soepel op de tablet (niet gemeten)? Uit: `&contrails=0`.
- [ ] Je eigen toestel trekt nog geen streep; strepen drijven niet mee met de wind (het verkeer ook niet).
- [ ] `test:contrails:sky` in de `sky`-job van CI (`.github/`, wacht op Joris).
- [ ] **randomlander: `air.js` is veranderd** (nieuwe methode `trails()`, achterwaarts compatibel). Melden met `bot-msg` + `npm run check:vendor ../randomlander` (kon vanuit de review niet).

## Treinen op het spoor (2026-12-29)

- [x] **Op elk spoor ter wereld rijden nu treinen** (2026-12-29)
  Uit dezelfde OpenFreeMap z13-tegel als de auto's, dus geen extra download: `traintiles.js` (waar een trein is), `trains.js` (shader), in de cellen van `cars.js`. Een trein staat op een van vier kompasassen, zodat hij doorrijdt over een tegelrand. Dubbelspoor rijdt rechts, binnensporen van een emplacement blijven leeg, enkelspoor één richting. Reizigerstreinen van 3–10 bakken en goederentreinen; 's nachts verlichte ramen. `?trains=0`, `docs/trains.md`, `node scripts/test-trains.mjs` (zit in `test:veld`), `node scripts/test-trains-sky.mjs`. Review 2026-12-29: opnieuw op `main` gezet (#186, conflict in README en TODO opgelost); echte tegels nagemeten (Utrecht 36,4 km spoor, 1.502 plaatsen; Chambéry 602); `railPieces` ~50 ms per tegel in de worker; build, `test-trains`, `test:veld`, `test:approach` groen; beeld niet gezien.
- [ ] **Joris kijkt**: `?start=LFLB` en `?start=LFLB&time=22:00`: rijdt er om de paar minuten een trein langs het meer, en is hij 's nachts een rij licht? Te vaak of te weinig: `TRAINS_ROUND` in `traintiles.js` en `trainsAt`.
- [ ] Beeldtijd op een tablet en een echte videokaart niet gemeten.
- [ ] Treinen stoppen niet op stations; enkelspoor rijdt maar één kant op; links rijden (Frankrijk, VK, Japan) ontbreekt.
- [ ] Twee lijnen langs dezelfde as binnen zicht hebben dezelfde treinen naast elkaar; een bocht die van as wisselt (of een spoor rond 22° dat in twee tegels een andere as kiest) verliest daar zijn trein. Niet geteld hoe vaak.
- [ ] Op een viaduct volgt de trein het terrein eronder, zoals de auto's.
- [ ] Trams, metro's boven de grond en lightrail rijden nog niet.
- [ ] `test-trains-sky.mjs` als `test:trains:sky` in `package.json` en in de `sky`-job van CI (`.github/`, wacht op Joris).

## Parkeerterreinen (2026-12-28)

- [x] **Parkeerterreinen hebben nu asfalt en geparkeerde auto's, wereldwijd** (2026-12-28)
  Steekproef van 48 verharde velden: 38 hebben een parkeerterrein binnen 2,5 km, geen enkel werd getekend. Uit dezelfde Overture-tegel als de masten (geen extra download), `parktiles.js`/`parkedcars.js`, `?parked=0`, `docs/parked.md`. Niet onder een nationale luchtfoto. Vakken tegenover getelde vakken: mediaan 1,05 (41 terreinen). Review 2026-12-28: rebase op #163 zonder conflict; `test:parked -- --live` gaf dezelfde tabel; in Googles 3D-wereld bleven de auto's staan, nu uit; build, `test:pylons`, `test:approach`, `test:fdm`, `test:roads`, `test:groundpaint`, `test:veld` groen; beeld niet gezien.
- [ ] **Joris kijkt**: `?start=EGKK`, `?start=LGAV`, `?start=FACT`: staan de auto's goed op het asfalt, en blijft het soepel op de tablet (niet gemeten)?
- [x] Bruggen liggen nog plat op het water (2026-12-29): zie "Bruggen staan overeind".
- [ ] Een weg door een parkeerterrein wordt niet vrijgehouden: er kan een auto op staan.
- [ ] `test:parked` in de `build`-job en `test:parked:sky` in de `sky`-job van CI (`.github/`, wacht op Joris).
## Grote velden drukker, en de toren maakt plaats voor jou (2026-12-28)

- [x] **Elke hub bleef op 44 bewegingen per uur, en je eigen landing werd vaak afgebroken** (2026-12-28)
  Nu tot 64 per uur op twee banen (`most` in `aerodrome.js`), landers 80 s uit elkaar in plaats van 110, of wat de afrit nodig heeft (`close`). Wie nog op de baan zou zijn als jij komt, draait eerder weg (`giveYouRoom`); aan de wachtplaats ben jij de volgende (`wait`). `test:veld`, `docs/flight-view.md`. Review 2026-12-28: rebase op #163 zonder conflict; nagemeten op echte taxibanen (één uur, één seed): landingen per uur Schiphol 22 → 32, Heathrow 21 → 32, Denver 21 → 31, Genève en LaGuardia gelijk; 80 eigen naderingen op die vijf velden, snel en langzaam: 36 → 1 keer weggestuurd. De nieuwe hubtest slaagde ook op de oude code en vraagt nu wat het veld aankan, zoals `tower.js`. Build, `test:veld`, `test:approach`, `test:fdm` en de andere tests zonder browser groen; browsertests aan CI gelaten. Tweede review 2026-12-29: rebase op #175, conflicten in `tower.js`, `docs/flight-view.md` en `TODO.md` met beide kanten opgelost; opnieuw nagemeten met 5 % lichte toestellen (#164) ertussen: Schiphol 22 → 33, Heathrow 23 → 31, Denver 22 → 31 landingen, 45 eigen naderingen daar 26 → 0 keer weggestuurd; build en tests zonder browser groen.
- [ ] **Joris kijkt**: `?start=EHAM` of `?start=EGLL` overdag: een rij van ongeveer vijf op de nadering? En bij je eigen landing: is de baan vrij?
- [ ] Beeldtijd op een tablet bij een drukke hub meten.
- [ ] Tweede landingsbaan bij hubs met drie of meer parallelle banen (Atlanta, Denver, Parijs).
- [ ] Genève: wie langzaam aanvliegt en daarna wil vertrekken, wachtte in de meting nog tot 560 s (was 1500 s of meer).

## Kaarttegels na een haperende verbinding (2026-12-28)

- [x] **Eén gemist verzoek kostte een stad twee minuten zijn huizen, bomen of auto's** (2026-12-28)
  Overture en OpenFreeMap werden per verzoek maar één keer gevraagd. Nu `steadyfetch.js` onder huizen, bomen, lampen, auto's, skyline, masten en windzakken: opnieuw na 0,4 / 1,2 / 3,6 / 10 s, 30 s stilte telt als mislukt, 429 en 404 zijn een antwoord. `npm run test:steadyfetch`, `docs/loading.md`. Tweede review 2026-12-29: rebase op #174; de geschilderde wegen er weer uitgehaald, want die herstelt #173 al en een wegtegel die 15 s wacht houdt de grond eronder zo lang leeg (de test bewaakt dat); build en node-tests groen, browsertests aan CI.
- [ ] **Joris kijkt**: tablet of telefoon met slecht bereik, `?start=DGSI`: vullen huizen, bomen en auto's zich binnen seconden?
- [ ] Storing langer dan ~15 s bij het opvragen van de lijst: nog steeds twee minuten rust.
- [ ] `test:steadyfetch` in de `build`-job van CI (`.github/`, wacht op Joris).

## Koersen op het kompas (2026-12-28)

- [x] **Alle koersen op het glas waren ware koersen, geen kompaskoersen** (2026-12-28)
  Op KSFO 28R stond er 298, een kompas zegt 285. Nu `src/fly/compass.js` (op het WMM van `magvar.js`): koersband, HDG, baanlijst, bestemming, routekaart en wind (glas, ATC, toren) magnetisch; van binnen blijft alles waar. Over 30.708 ingemeten baaneinden meer dan 10° naast het baannummer: 28,4 % → 3,7 %. MAG of TRU (arctisch Canada, Antarctica, boven 82° N) staat naast de koers. `npm run test:compass`, `test:paneel`. Review 2026-12-28: telling nagemeten, geen conflict met `main`; build, `test:compass` (46), `test:approach`, `test:autopilot`, `test:fdm`, `test:veld` goed. Tweede review 2026-12-29: rebase op #173, conflicten in `main.js`, `docs/flight-view.md` en `TODO.md` met beide kanten opgelost; build, node-tests en `test:paneel` (EHAM, KSFO) groen, overige browsertests aan CI.
- [ ] **Joris kijkt**: `?start=KSEA`, `?start=KSFO`: past de koers bij het baannummer, en staat MAG niet in de weg?
- [ ] `test:compass` in de `build`-job van CI (`.github/`, wacht op Joris).
- [ ] **randomlander: `weather.js` en `magvar.js` zijn veranderd** (achterwaarts compatibel: `say` in `createWeather`, exports `variation` en `trueNorthAt`). Melden met `bot-msg` + `npm run check:vendor ../randomlander` (kon vanuit de review niet).
- [x] `test-liveries.mjs` loot nu met een vaste reeks, zodat er zowel propeller- als straalvliegtuigen bij zijn (2026-12-31).

## Straten na een haperende verbinding (2026-12-28)

- [x] **Eén gemist verzoek kostte alle geschilderde straten zolang je er bleef** (2026-12-28)
  Beide wegenlagen vragen een gemiste vectortegel nu opnieuw (`imageryretry.js`, na 1 tot 30 s, één tegelijk) en leggen de laag opnieuw zodra de dienst antwoordt. `npm run test:roads` (nu met `test:groundpaint` in `test:veld`), `npm run test:roads:sky`, `docs/streets.md`. Review 2026-12-28: rebase op #162 zonder conflict; de zes nieuwe gevallen falen op de oude code en slagen hier; build, `test:approach`, `test:fdm`, `test:veld`, `test:detail`, `test:roads:sky` groen. Tweede review 2026-12-29: rebase op #172, conflicten in `package.json` (`test:veld` houdt beide kanten) en `TODO.md` opgelost; zelfde tests opnieuw groen.
- [ ] **Joris kijkt**: `?start=HKJK`, wifi uit tijdens het laden en weer aan: komen de straten vanzelf?
- [ ] `test:roads:sky` in de `sky`-job van CI (`.github/`, wacht op Joris).
- [x] **Een verzoek dat nooit antwoord kreeg kostte de geschilderde straten voor de rest van het bezoek** (2026-12-29)
  Zo'n wegtegel kwam niet en mislukte niet: de zes plaatsen van `roaddrape.js` bleven bezet, en zonder TileJSON wachtte elke wegtegel. Nu `promptFetch` (`steadyfetch.js`): één poging, opgegeven na 8 s stilte, daarna legt `imageryretry.js` de straten opnieuw. `npm run test:roads`, `npm run test:roads:sky -- --hang`, `docs/streets.md`. Review 2026-12-29: rebase op #191 zonder conflict; de vier nieuwe gevallen falen op de oude code; op een afgeknepen lijn naar de echte dienst (20 stadstegels tegelijk) was de langste stilte 1,8 s bij 3 Mbit/s en 5,3 s bij 1 Mbit/s, dus een trage lijn verliest geen straten.
- [ ] Luchtfoto en terrein: een verzoek zonder antwoord heeft daar nog geen tijdslimiet (Cesium's eigen laders).
- [ ] Een paar velden (o.a. BIKR) hebben de baaneinden omgekeerd in de index: het glas zegt "18", het toestel staat naar het noorden.
- [ ] `nearestAirports` rekent niet door over 180° lengte (Taveuni, NFNM).

## Propellervliegtuigen (2026-12-28)

- [x] **Elk propellervliegtuig was een kleine straaljager** (2026-12-28)
  11,2 % van de vluchten, meer dan de helft op 848 van de 2.681 lijnvelden. Eigen model `public/fly/props/` (`npm run build:liners`) in de kleuren van de maatschappij: bladen stil op de plaats, een schijf zodra het beweegt. Eén lijst van typen in `airframes.js` in plaats van drie; 19 van de 35 typen vlogen ook 460 kt. `test:traffic`, `test:craftlights`, `docs/flight-view.md`. Review 2026-12-28: rebase op #161 en #162; hersteld: `lengthOf` uit #162 riep de weggehaalde `drawnSize` aan (elk veld met plaatsen brak) en kent nu de lengte van het propellermodel, gecontroleerd in `test-taxistand.mjs`. Build, `test:veld`, `test:craftlights`, `test:approach`, `test:fdm` en de andere node-tests uit CI groen; `test:sky` aan CI gelaten. Tweede review 2026-12-29: rebase op #170, conflict met de lichte toestellen (#164) in `tower.js` met beide kanten opgelost; modelbestanden komen byte voor byte uit het script, alle ramen naar buiten gericht; zelfde tests en `test-liveries.mjs` groen, beeld niet bekeken.
- [ ] **Joris kijkt**: `?start=ENBO`: propellertoestellen op het platform, bladen stil op de plaats en een waas bij het taxiën, ramen donker?
- [ ] Toestellen met motoren achterop en een T-staart (CRJ, ERJ, MD-80, 717) en viermotorige hebben nog de A320-vorm.
- [ ] Lage vleugel voor Saab 340, Beech 1900 en Jetstream.
- [ ] In het straaljagermodel (`build-liners.mjs`) staan de ramen nog binnenstebuiten (180 van 192 driehoeken): mogelijk te licht.

## De eerste klim (2026-12-28)

- [x] **De eerste klim sprak zichzelf tegen** (2026-12-28)
  "Wielen in" gaf 16–37 s een rood `GEAR`; nu stil zolang je klimt (`warningsFor` in `panel.js`). De coach vraagt als vijfde stap de kleppen, pas bij 80 % van de kleplimiet en boven 1.000 ft (`coach.js`). `npm run test:firstclimb`, `npm run test:coach`, `docs/flight-view.md`. Review 2026-12-28: rebase op #160, conflict in `docs/flight-view.md` opgelost met beide kanten; de coach kwam bij het uitklappen van de wielen voor de landing terug met "You are flying", nu gaat hij stil weg (met test); oude gedrag nagemeten (16,1 / 18,8 / 37,2 / 21,2 s rood `GEAR`, nu 0); build, `test:approach`, `test:fdm`, `test:veld` groen. Tweede review 2026-12-29: rebase op #169; de muis als stuur (#166) had geen tekst voor de kleppenstap en had daar de pagina laten vastlopen, nu wel (`test:coach` dekt het); zelfde tests opnieuw groen.
- [ ] **Joris kijkt**: `?start=lflb&coach=1`: geen rood `GEAR` na G, en komt de kleppenregel op een goed moment?
- [ ] `test:firstclimb` in de `build`-job van CI (`.github/`, wacht op Joris).
- [ ] `F` loopt door vol kleppen naar 0 (kort rood `FLAP SPEED` in de A320 en A380): een aparte toets of knop voor "kleppen in".
- [ ] Coach: "nu" zeggen zodra de rotatiesnelheid er is.

## Lichte toestellen op lijnvelden (2026-12-28)

- [x] **Een veld met een lijndienst had geen enkel licht toestel** (2026-12-28)
  Eén route haalde alle Cessna's en zakenjets weg: 1.183 van 2.650 velden stiller dan een strip zonder lijndienst. Nu houdt een veld ze (10/24/40 per dag, 0,6 daarvan bij een hub, alleen overdag), naar de FAA-tellingen van 2019 (324 velden). Groningen 14:00–15:00: 2 → 7 bewegingen. `movements.js`, `tower.js`, kleine opstelplaats in `aerodrome.js`; `test:traffic`, `docs/flight-view.md`. Review 2026-12-28: rebase op #163, conflicten in `flight-view.md` en `TODO.md` met beide kanten opgelost; nagemeten met 0–70 % lichte toestellen op één baan (10, 24 en 44 per uur, elk 48 uur): nooit twee op de baan, hooguit 2 doorstarts, hooguit 5 % minder landingen; build, `test:approach`, `test:fdm`, `test:traffic` en `test:veld` groen, browsertests aan CI.
- [ ] **Joris kijkt**: `?start=EHGG` of `?start=EHRD` overdag: Cessna's en kleine jets tussen de lijntoestellen, op de kleine opstelplaatsen?
- [ ] Drukke zakenvelden zijn nog veel te stil (Teterboro 47 per dag, echt ~480): niveau per veld of land nodig.
- [ ] `CLUBS` en `NO_CLUBS` (landen met weinig kleine luchtvaart) zijn een schatting, geen telling. Velden die licht verkeer weren (London City) krijgen er nu een paar.
- [ ] Lange velden zonder lijndienst hebben alleen zakenjets, geen Cessna's.

## Velden bij jou in de buurt (2026-12-28)

- [x] **Knop "Near me" in het startmenu** (2026-12-28)
  Naast het zoekveld; vraagt pas na de tik de plaats aan de browser en toont tot zes velden met afstand en richting (`fieldsNearYou` in `towns.js`, zelfde weging als bij een stad). 527 van 531 steden in de steekproef hebben een veld binnen 150 km, anders 600 en 2.500 km. De plaats wordt niet bewaard of verstuurd. `npm run test:search`, `npm run test:sky`. Review 2026-12-28: rebase op #164 (alleen `TODO.md`, beide kanten gehouden); een weigering wordt nu meteen gemeld, niet pas na het laden van de veldenlijst; build, `test:search` (142 goed) en alle node-tests uit CI groen; menu in de browser nagelopen, volledige `test:sky` aan CI gelaten.
- [ ] **Joris kijkt**, op telefoon en tablet: `/fly.html`, tik "Near me". Komt de vraag om toestemming, en kloppen de velden?

## Schuine daken (2026-12-28)

- [x] **Elk huis buiten Nederland had een plat dak** (2026-12-28)
  Nu een zadeldak, schilddak of twee vleugels, berekend uit de plattegrond (`roofs.js`, `roofmesh.js`), ook in de gebakken steden; de nok ligt op de hoogte die het gebouw al had. München 0 → 76 % schuin, Londen 79 %, Caïro 6 %. `scene3DOnly` in `scene.js` scheelt Cesium 66 → 17 ms per 1.500 daken. `npm run test:roofs` (in `test:veld`), `docs/buildings.md`. Review 2026-12-28: rebase op #155 zonder conflict; alle gebakken steden en vijf echte tegels nagerekend: elke nok op de oude hoogte, geen vlak omgekeerd, dak steekt in het midden meestal hooguit 0,3 m uit (1 % ruim 3 m, boven een inspringende hoek); build, `test:roofs --live`, `test:buildings`, `test:veld`, `test:approach`, `test:fdm` groen; browsertests aan CI gelaten, beeld niet gezien.
- [ ] **Joris kijkt**: `?lat=48.10&lon=11.73&alt=800&hdg=90` en `?start=LFLB`, met en zonder `&slopes=0`: geloofwaardige daken, en blijft het soepel op de tablet (niet gemeten)?
- [ ] Waar daken plat zijn (`REGIONS` in `roofs.js`) is algemene kennis, geen meting.
- [ ] De verre ring (vanaf ~1,5 km) en huizen op een tegelrand houden platte daken.
- [ ] **randomlander: `scenery.js` en `facade.js` vragen nu `roofs.js` en `roofmesh.js`** (staan in vendor-sync); `scene.js` heeft `scene3DOnly`. Melden met `bot-msg` + `npm run check:vendor ../randomlander` (kon vanuit de review niet).

## Knoppenrij onderin op een smalle telefoon (2026-12-28)

- [x] **Tilt en Sound vielen op een telefoon op zijn kant buiten beeld** (2026-12-28)
  Zes knoppen van ≥ 108 px zonder rechtergrens: de rij liep altijd tot 794–822 px. Op 568–667 px waren Tilt en Sound niet aan te tikken, op 740 px Sound. Nu een rechtergrens (met notch) en een container query in `fly.css`: is de rij smaller dan 740 px, dan delen de knoppen de breedte (69–108 px, 62 px hoog, 15 px letters). Tablets gelijk. Controle in `test:sky` (667 en 568 px). Review 2026-12-28: rebase op #155 zonder conflict; het echte paneel met `fly.css` in Chrome, zonder 3D: de nieuwe controle faalt op `main` en slaagt hier, ook met notch-marges alles in beeld; build, `test:approach`, `test:fdm`, `test:veld` groen; `test:sky` aan CI gelaten.
- [ ] **Joris kijkt**: telefoon op zijn kant, `?start=lflb`: alle zes knoppen onderin in beeld en leesbaar?
- [ ] Het bronnenpilletje linksonder ("ⓘ © IGN, …") ligt op aanraakschermen grotendeels onder de knoppenrij (gemeld door de schrijver). Licentievoorwaarde: pilletje of rij verplaatsen, keuze Joris.
- [ ] Open kaart op een smalle telefoon ligt over de bovenkant van de rechterknoppen, en op 568 px over Map/Traffic in de bovenbalk.

## Eigen landingslicht op de baan (2026-12-28)

- [x] **'s Nachts was de baan voor de cockpit zwart tot aan de wielen** (2026-12-28)
  `landinglight.js` (nabewerking op de diepte van de globe, zoals `detail.js`) + `landingbeam.js` (rekenwerk): bundel 6° onder de neus, aan met de wielen uit, taxilicht 0,45 op de grond, alleen in de cockpit, overdag en boven 1.000 m boven de grond uit. Op 50 ft: hartlijn ×3,7 op 100 m, gras 150 m opzij ×1,0. `?landinglight=0`. `test-landinglight.mjs` (in `test:detail`), `npm run test:landinglight:sky`, `docs/flight-view.md`. Review 2026-12-28: rebase op #154; de zachte rand van een lamp in de bundel werd feller dan zijn midden (donkere ring), nu een plafond in plaats van een drempel. Tweede review: rebase op #160. Derde review 2026-12-29: rebase op #166, conflicten in `TODO.md` en `flight-view.md` met beide kanten opgelost.
- [ ] **Joris kijkt**: `?start=final&time=22:00` en `?start=EHAM&time=22:00` in de cockpit, met en zonder `&landinglight=0`: lichtvlek op de baan, niet te fel, blauwe en rode lampen niet wit? Knoppen: `LIT`, `FALLOFF_M`, `TAXI` in `landingbeam.js`.
- [ ] Beeldtijd 's nachts op een tablet meten (één extra schermvullende pas).
- [ ] Buitenaanzicht heeft geen lichtvlek (vraagt de diepte van de hele scène).
- [ ] `test:landinglight:sky` in de `sky`-job van CI (`.github/`, wacht op Joris).

## Hoogspanningsmasten, windmolens en zendmasten (2026-12-28)

- [x] **Hoogspanningslijnen, windmolens en zendmasten staan nu overal ter wereld** (2026-12-28)
  Steekproef van 48 verharde velden: 39 hebben een hoogspanningslijn binnen ~6,5 km, geen enkele werd getekend. Uit Overture `base` (OSM, z13, in een worker), `pylontiles.js`/`pylonmesh.js`/`pylons.js`, `?pylons=0`, `docs/pylons.md`. `air.js`: dunne dingen kregen de nevel van de lucht erachter. Review 2026-12-28: rebase op #152/#153 zonder conflict; `test:pylons -- --live` gaf dezelfde tabel (UAFM 291 masten, EDHI 176 + 29 molens); build, `test:pylons`, `test:pylons:sky` (EKHO: 82 masten, 81 overspanningen, 55 molens, rotors draaien, geen fouten), `test:approach`, `test:lucht`, `test:airtint`, `test:eiffel`, `test:fdm` groen.
- [ ] **Joris kijkt**: `?start=EKHO`, `?start=UAFM`, `?start=FARS`: draden dunne lijnen of streepjes? Beeldtijd op de tablet?
- [ ] Draad boven de horizon voor een berg krijgt de kleur van de lucht (de shader kiest "lucht" op kijkrichting, niet op diepte): bij een bergveld nakijken.
- [ ] Download in een grote stad 2-7 MB extra (de tegel bevat ook elk bankje).
- [ ] Een mast is geen obstakel: je vliegt erdoorheen.
- [ ] Zelfde tegels hebben ook kabelbanen, skiliften, bruggen en houten palen.
- [ ] `test:pylons` in de `build`-job en `test:pylons:sky` in de `sky`-job van CI (`.github/`, wacht op Joris).
- [ ] **randomlander: `air.js` is veranderd** (nevel naast dunne dingen). Melden met `bot-msg` + `npm run check:vendor ../randomlander` (kon vanuit de review niet).
## Ander verkeer: 250 kt onder 10.000 ft (2026-12-28)

- [x] **Luchtverkeer vloog op elke hoogte de gemiddelde reissnelheid** (2026-12-28)
  Onder 10.000 ft (25–58 km van het veld) mediaan 362 kt, 87 % boven 260. Nu 250 kt op het stuk onder FL100 (`paceOf`/`progressAt` in `movements.js`), de kruis haalt de tijd in: duur, dienstregeling en aantal in de lucht gelijk. `test:traffic` meet het (0 van 197 boven 251 kt; kruis mediaan 430 kt). Review 2026-12-28: rebase op #156 (`docs/flight-view.md` en `TODO.md`, beide kanten gehouden); hele routetabel nagemeten: onder 10.000 ft niets boven 251 kt (was 59 % van de punten), snelste kruis 475 kt (was 472), aanvliegen en vertrek passen in de tijd van `terminal.js`; build en `test:veld` groen.
- [ ] **Joris kijkt**: `?start=EHAM&traffic=1`, op 4.000–6.000 ft 30–60 km van het veld: drijven de toestellen in de buurt nu rustig voorbij?
- [x] **Lijnverkeer versnelt en remt geleidelijk boven 10.000 ft** (2027-01-02). Tot twee minuten per keer, met dezelfde dienstregeling. Grootste snelheidsverschil in één seconde: 225 → 1,88 kt. `npm run test:traffic`.
- [ ] Verkeer in de lucht voelt de wind niet (grondsnelheid = luchtsnelheid).

## Zijstrepen op elke baan (2026-12-28)

- [x] **Geen enkele verharde baan uit de open data had zijstrepen** (2026-12-28)
  `sideStripes` in `paving.js`: witte lijn langs beide randen, 0,9 m vanaf 30 m breed, 0,45 m smaller, over de hele lengte; bij een kruising stopt de kortere baan. `runwayMarks` legt alle witte baanverf (pagina en test hetzelfde). `npm run test:paving`, `docs/flight-view.md`. Review 2026-12-28 (rebase op #160): op 27 andere willekeurige velden (seed 77) plus de 16 gebakken ligt geen streep naast het asfalt en is alle oude verf gelijk gebleven; SASQ 18/36 (omtrek als lijn gemapt) krijgt geen strepen; build, `test:paving`, `test:approach`, `test:lights`, `test:night`, `test:veld`, `test:buildings`, `test:fdm` groen; browsertests aan CI gelaten. Tweede review 2026-12-29 (rebase op #167): op de 16 gebakken velden opnieuw nagerekend, zelfde uitkomst; het uitrekenen van de strepen ongeveer twee keer zo snel gemaakt (Brussel ~60 → 30-50 ms, eenmalig bij het laden; een gewoon veld onder 1 ms).
- [ ] **Joris kijkt**: `?start=EDLE`, `?start=MMRX`, `?start=EBBR` (kruising): liggen de randlijnen op de rand, flikkeren ze niet van een paar km af? Te dun: `SIDE_STRIPE_M`/`SIDE_STRIPE_NARROW_M` in `paving.js`.
- [ ] **randomlander: `paving.js` en `pavement.js` samen meenemen** (`pavement.js` importeert nu `runwayMarks`): melden met `bot-msg` + `npm run check:vendor ../randomlander` (kon vanuit de review niet).
- [x] Gele wachtpositie (hold short) waar een taxibaan de baan raakt (2026-12-31, zie bovenaan; rode stopbalken staan daar nog open).
- [ ] Verkeerstorens zijn een laag blok (Overture kent geen klasse "control tower"): hoogte uit OSM nodig.
- [ ] Korte Amerikaanse VFR-banen hebben in werkelijkheid vaak geen zijstrepen; niets open zegt welke.
- [ ] Le Bourget 03/21: het zuideinde (260 m) is 60 m breed gemapt en de baan 45 m, daar liggen de strepen 7,5 m binnen de rand.

## Luchtfoto van de VS meteen (2026-12-28)

- [x] **De Amerikaanse grond was een halve minuut Sentinel-2 (10 m) voordat NAIP kwam** (2026-12-28)
  NAIP deed 4 tot 51 s per tegel. Nu ligt USGS' eigen tegelcache (`usCachedLayers` in `providers.js`, 1,9 m, publiek domein) eronder op zoom 13–16, ook voor Hawaii en Puerto Rico (samen 12.265 velden); NAIP vraagt alleen nog zijn niveaus 16–17. Buiten de VS is de cache zwart (uitgekeyd) of 404. `npm run test:usimagery` (`-- --live` vraagt de dienst), `docs/scenery-sources.md`. Review 2026-12-28: rebase op #151 zonder conflict; nagemeten: NAIP 9,6 / 19,9 / 28,5 s per tegel, cache mediaan 11 ms; build, `test:usimagery --live`, `test:approach`, `test:fdm`, `test:veld`, `test:roads`, `test:groundpaint`, `test:emptytiles` groen.
- [ ] **Joris kijkt** op de tablet: `?start=KAUS`, `?start=PHKO`, `?start=TJSJ`: meteen een luchtfoto? `?start=KBLI` en `?start=KELP`: geen zwarte vlakken over Canada, Mexico of zee? Stoort de kleurnaad tussen cache en NAIP dichtbij?
- [ ] 31 Canadese en Mexicaanse velden in de VS-box missen in `UNCOVERED` (`roadtiles.js`): CYYJ, CYQT, CYAM, MMML, MMCS, MMNL, MMRX… Daar geen foto en geen geschilderde wegen.
- [ ] Alaska: de cache is daar 10 m SPOT; geen open scherpe bron gevonden.
- [ ] **randomlander: `providers.js`, `scene.js` en `outlines.js` samen meenemen** (nieuwe exports `usCachedLayers`, `US_CACHE_BOXES`): melden met `bot-msg` + `npm run check:vendor ../randomlander` (kon vanuit de review niet).
- [ ] `test:usimagery` in de `build`-job van CI (`.github/`, wacht op Joris).

## Taxibanen als Overpass niet antwoordt (2026-12-28)

- [x] **Een vliegveld had alleen een baan als Overpass traag of plat was** (2026-12-28)
  Taxibanen en platforms kwamen buiten de gebakken velden alleen van Overpass: 3 van 7 willekeurige velden kregen niets (na 11 tot 50 s; kleine steekproef). Nu springen de vectortegels van OpenFreeMap in na 3 s of bij een fout (`pavingtiles.js`, `follow` in `osmpaving.js`); een laat antwoord van Overpass vervangt ze, de tegels gaan niet op de plank. `npm run test:paving`, `docs/flight-view.md` (onderaan). Review 2026-12-28: rebase op #156; bij 62 velden met echte tegels bleek een gras- of grindbaan soms asfalt te worden (SSXD, SJOU), dus een veld zonder verharde baan krijgt nu niets uit de tegels, en een onbekende baannaam op een veld met ook gras evenmin. Tweede review 2026-12-28: rebase op #164; 32 velden met echte tegels en zonder Overpass: 31 krijgen verharding in 0,05 tot 0,85 s, banen op SCLD en KHDO gelijk aan die van Overpass; een tegel die nooit antwoordt wordt na 20 s losgelaten.
- [ ] **Joris kijkt**: `?start=FALE`, `?start=SBRF` in een privévenster: liggen er binnen een paar tellen taxibanen en een platform naast de baan?
- [x] Taxiroute, opstelplaatsen en grondverkeer (`ground.js`) hingen nog alleen aan Overpass (2026-12-29, zie Grondverkeer als Overpass niet antwoordt).
- [ ] Een grastaxibaan op een veld met een verharde baan wordt asfalt tot Overpass antwoordt (tegels hebben geen `surface`).
- [ ] Spiegels nalopen: private.coffee gaf 504 op alles, openstreetmap.fr 405 op de taxivraag.
- [x] Zürich: van een platform in delen (`relation` met meer `outer`s) hield `surfacesFromOverpass` alleen het eerste: 30 in plaats van 60 ha (2026-12-30, zie Het hele platform).

## Sturen met de muis (2026-12-28)

- [x] **Klikken op het beeld gaf de muis nooit het stuur** (2026-12-28)
  De toetsenlijst belooft het, maar Cesium annuleert elke `pointerdown` op het canvas en dan stuurt de browser geen `mousedown`. `controls.js` luistert nu naar pointer events (ook voor rondkijken met de rechterknop). Naar je toe = neus omhoog; een pijltje, Esc, P, een menu, de crashkaart en Free look geven de aanwijzer terug. `npm run test:keys`, en `npm run test:sky` klikt echt. Review: P laat de muis los, een klik in de film of met de autopiloot aan (koers of hoogte) pakt de aanwijzer niet, 4 % dode zone rond het midden; op 2026-12-29 met echte klikken in Chrome nagemeten.
- [ ] **Joris**: `?start=lflb&coach=1` met een muis: klik op het beeld en start. Te gevoelig of te traag? (`scale` in `onMouseMove`, `controls.js`.)

## Ander verkeer in eigen kleuren (2026-12-28)

- [x] **Ander verkeer dichtbij in de kleuren van zijn maatschappij; wielen in en schaduw weg na de start** (2026-12-28)
  `traffic.js`: binnen 10 km (gehouden tot 12) het model van het veld in de kleuren uit `livery.js`, verder weg `airliner.glb` in de rompkleur of wit, een Cessna altijd `light/`. 91 % van de tijd in de lucht in eigen kleuren (was 0). `tower.js`: Cesium kopieert de `TranslationRotationScale` van een model, dus elk vertrekkend toestel hield wielen en grondschaduw; nu via `entity.model.nodeTransformations`. Review 2026-12-28: rebase op #151; een toestel dat van model wisselde terwijl het vorige nog laadde kon een stilstaand spooktoestel achterlaten, nu krijgt elk model een eigen entity. `test-liveries.mjs` (in `test:veld`) vliegt `traffic.js` zelf langs CDG.
- [ ] **Joris kijkt**: `?start=LFPB&traffic=1`: Air France bij CDG in eigen kleuren? En op elk veld: wielen in en geen schaduw mee omhoog na de start?
- [ ] `test-terminal-sky.mjs` (niet in CI) haalt in software op een volle machine de 600 s niet: korter maken.

## Snelheid: niets tekenen achter het startmenu (2026-12-28)

- [x] **Achter het startmenu en het laadscherm tekende de pagina de aarde vanuit de ruimte** (2026-12-28)
  Cesium begint boven Amerika en bleef daar tot het eerste beeld van de vlucht. Nu kijkt de camera van de aarde weg tot de start bekend is en gaat dan naar de plek van de cockpit (`showWorldFrom` in `main.js`). Menu open, softwarematig getekend: 26 → 118 beelden in 20 s, geheugen 58 → 38 MB, terrein 1,20 → 0,60 MB. Een directe start (`?start=EHAM`) is niet lichter. `npm run measure:load -- fly.html --menu --wait 60`, `npm run test:sky`, `docs/loading.md`. Review 2026-12-28: rebase op #152, conflict in `sky-check.mjs` opgelost met beide kanten; de nieuwe controle in `test:sky` keurde terechte buurtegels van Chambéry af en kijkt nu alleen naar tegels meer dan 60 lengtegraden verderop; menu nagemeten (terrein 1,20 → 0,60 MB, geheugen 65 → 42 MB), `?start=lflb` even zwaar als eerst; build en tests zonder browser groen. `test:sky` haalde hier twee keer de tijdslimiet niet (drukke server): CI beslist.
- [ ] **Joris, op de tablet**: `fly.html` zonder start: scrolt en typt het menu soepeler, en staat de grond er na de start minstens zo snel als eerst?
- [ ] Het watermasker van het terrein is 64 kB onverpakt per tegel met land en water (Schiphol, niveau 0–14: 1,48 MB met, 0,49 MB zonder). De zee heeft het nodig: andere bron of een cache die inpakt.
- [ ] Chambéry en Courchevel worden bij elke start opgemeten, ook vanaf Schiphol: 4 tegels, ~0,3 MB.

## Plaatskaart over de eerste startstap (2026-12-28)

- [x] **De veldkaart lag bij een eerste start over de eerste coachregel** (2026-12-28)
  Op de laptop over de ×, op een telefoon op zijn kant over de regel zelf. Nu zakt de kaart er 8 px onder en volgt hij de coach (`topClearOf` in `wherecard.js`), nooit lager dan het midden van het scherm. `test-where.mjs` (in `test:veld`), één controle in `test:sky`. Review 2026-12-28: rebase op #146 zonder conflict; kaart, coach en `fly.css` los van de 3D-motor in Chrome gemeten op zeven schermen: overal 0 px² over elkaar, ook als de regel langer wordt; build, `test:veld`, `test:coach`, `test:approach`, `test:stuur`, `test:fdm` groen; `test:sky` aan CI gelaten.
- [ ] **Joris kijkt**: `?start=lflb&coach=1` op laptop en telefoon op zijn kant: staat de kaart onder de gele regel, is de × meteen aan te tikken?

## Verkeer van nu, niet van 2014 (2026-12-28)

- [x] **Een op de elf vluchten was van een maatschappij die niet meer bestaat; Berlijn had geen enkel lijntoestel** (2026-12-28)
  `build-routes.mjs`: `DEFUNCT` (15 opgegaan/overgenomen → opvolger, o.a. US Airways→American, Alitalia→ITA, Germanwings en Air Berlin→Eurowings, Niki→Ryanair; 65 gestopt → weg), oude vliegveldcodes uit de OurAirports-keywords en `AIRPORT_MOVES` (TXL/SXF→BER, Siem Reap, Murcia, Tripoli). EDDB 0 → 930 per dag, KCLT American 47 → 93 %, LIRF eerst ITA. `routes.json` 332 → 318 kB gzip. Test in `test-liveries.mjs` (loopt mee in `test:traffic`), `docs/terminal.md`. Review 2026-12-28: rebase op #143/#144 zonder conflict; `routes.json` opnieuw gebouwd uit de bronnen = byte-gelijk; build en `test:veld` groen.
- [ ] **Joris kijkt**: `?start=EDDB&traffic=1` (er staan en landen nu toestellen), `?start=LIRF&traffic=1` (ITA i.p.v. Alitalia).
- [ ] Berlijn te druk (930 tegen ~600) en Eurowings eerst waar easyJet eerst is: Air Berlin→Eurowings is gekozen omdat Wenen anders half leeg is (Austrian staat in OpenFlights alleen als codeshare).
- [ ] Spirit (Wikidata: opgeheven mei 2026) nakijken; Air Malta → KM Malta; Alaska's roepnaam is "Inc." (kapotte rij in OpenFlights).
- [ ] Oekraïne en Rusland–EU vliegen nog in de dienstregeling: keuze Joris.
- [ ] Nieuwe maatschappijen en routes na 2014 ontbreken nog: geen vrije actuele routedatabase gevonden.

## Naderingslichten alleen waar ze echt staan (2026-12-28)

- [x] **Naderingslichten en konijn alleen op verharde banen van 1.800 m of meer** (2026-12-28)
  Elke verlichte baan (10.253) kreeg 900 m naderingslichten met flitsers, ook een clubstrip. Tegen de FAA NASR (11.804 Amerikaanse baaneinden): was 13 % goed, nu 84 %. 4.509 banen houden ze, 5.744 alleen rand- en balklichten. `hasApproachLights` in `runwaylamps.js`, `npm run test:lights`, `docs/flight-view.md` (onderaan). Review 2026-12-28: rebase op #147; een baan van 1.800 m staat als 5.905 voet in de index (1.799,8 m) en verloor ze onterecht (Samedan e.a.), nu op hele meters afgerond; NASR zelf nagerekend, zelfde 13 % en 84 %; build, `test:lights`, `test:approach`, `test:fdm`, `test:veld` groen; KHZD/KPHT houden 70/66 lampen (`test:vlucht` wacht op > 50, niet gedraaid).
- [ ] **Joris kijkt**: `?start=LFQM&time=22:00` (geen flitsers meer in het veld), `?start=EHAM&time=22:00` (zoals voorheen).
- [ ] Lange banen hebben in werkelijkheid vaak maar aan één kant een systeem; de index weet niet welke kant. Voor de VS kan de NASR (publiek domein) per baaneinde gebakken worden.
- [ ] **randomlander: `runwaylamps.js` is veranderd** (nieuwe export `hasApproachLights`, achterwaarts compatibel; korte banen verliezen hun naderingslichten). Melden met `bot-msg` + `npm run check:vendor ../randomlander` (kon vanuit de review niet).

## Start vanaf een veld zonder ICAO-code (2026-12-28)

- [x] **Een veld zonder ICAO-code begon in Chambéry** (2026-12-28)
  Het zoekveld en de dobbelstenen geven een code door; de start kende alleen codes van 3–4 tekens. 4.417 van de 29.460 velden (`DE-0062`, nummers van OurAirports) vielen zonder melding terug op Chambéry. Nu één regel, `placeFor` in `places.js`; `test:startbaan` loopt de hele index na. Review 2026-12-28: rebase op #141 zonder conflict; alle 4.417 genummerde velden (ook in kleine letters uit een link) vinden zichzelf en krijgen een startpositie; build, `test:approach`, `test:search`, `test:coach`, `test-dice` en `test:startbaan` groen (de EHAM-windstart in die browsertest faalde één keer op timing, daarna twee keer groen, net als op `main`).
- [ ] **Joris kijkt**: `fly.html?start=de-0062`: sta je op de graspiste bij Antersberg (ten zuidoosten van München), niet in Chambéry?
- [ ] Onbekende code in een link (`?start=zzzz`) opent stil Chambéry; zeg het.
- [ ] Startmenu: "vlieg vanaf het veld bij jou in de buurt" (locatie van de browser, `fieldsNear` in `towns.js`). Vraagt een locatietoestemming: Joris beslist.
## Terrein na een haperende verbinding (2026-12-28)

- [x] **Eén gemist verzoek aan de terreinserver kostte de vlucht of de grond** (2026-12-28)
  `terrainretry.js` vraagt `layer.json` en tegels opnieuw (0,4 / 1,2 / 3,6 / 10 / 20 / 30 s); een start wacht tot ~4 min en zegt dat, een sprong zonder grondhoogte gaat niet door. `npm run test:terrein:opnieuw`, `npm run test:terrein:start`. Review 2026-12-28: rebase op #141, conflict in `docs/flight-view.md` opgelost met beide kanten; build, `test:terrein:opnieuw`, `test:approach`, `test:terrein`, `test:pieken`, `test:fdm` groen; `test:terrein:start` (4 gevallen) groen, en "layer.json reset once" op de oude build nagemeten: daar na 2 s "Could not load the flight".
- [ ] **randomlander: `providers.js`, `scene.js` en de nieuwe `terrainretry.js` samen meenemen**: melden met `bot-msg` + `npm run check:vendor ../randomlander`.
- [ ] `test:terrein:opnieuw` in de `build`-job en `test:terrein:start` in de `sky`-job van CI (`.github/`, wacht op Joris).
- [ ] Tweede open terreinbron als Re:Earth lang weg is.
- [ ] Storing midden in de vlucht en de geweigerde sprong in een browser nameten.
## Toetsen op een niet-Amerikaans toetsenbord (2026-12-28)

- [x] **Op een Frans of Belgisch toetsenbord deed "hold W" niets** (2026-12-28)
  Toetsen werden gelezen op hun plaats op een Amerikaans toetsenbord (`event.code`). Op AZERTY waren W en M dood, was Q rollen in plaats van roer en wisselde de komma de besturingswet; op QWERTZ riep Y de toren niet. Nu telt wat op de toets staat (`controlOf` in `src/fly/controls.js`), en de plaats alleen als er niets bruikbaars op staat. De Franse Z blijft gas geven. `npm run test:keys`, ook in `test:veld`. Review 2026-12-28: rebase op #141 zonder conflict; `test:keys` faalt op de oude code en slaagt nu; build, `test:approach`, `test:veld`, `test:coach`, `test:stuur` groen.
- [ ] Op een echt AZERTY-toetsenbord proberen: `?start=lflb&coach=1`, B, dan W vasthouden.
- [ ] Op AZERTY is de toets `;`/`.` nu roer links zonder shift en roer rechts met shift; op QWERTZ roepen Y en Z allebei de toren.
- [ ] Coach op touch: bij "gas" wordt de schuif niet omrand.
## Snelheid: eerste beeld (2026-12-28)

- [x] **Voorpagina en laadscherm bleven leeg tot de 3D-motor binnen was** (2026-12-28)
  `vite-plugin-cesium` zette `Cesium.js` (1,78 MB gzip) blokkerend in de head van elke pagina, ook van de voorpagina die hem niet gebruikt. Nu `scripts/lib/engine-tag.mjs`: `defer` op fly en ride (vóór het programma), op de voorpagina alleen alvast in de cache; bezoekersteller `async`. `npm run test:firstpaint` (`-- --measure` voor tijden), `docs/loading.md`. Review 2026-12-28: rebase op #141 zonder conflict; build, `test:approach`, `test:data`, `test:fdm`, `test:firstpaint` (14/14) groen, overige browsertests aan CI gelaten.
- [ ] Joris, op de tablet in een privévenster: staat de voorpagina er meteen, en na de tik op Flight meteen "Loading flight…"?
- [ ] `/cesium/` heeft op de server geen eigen `Cache-Control` (alleen `/assets/`); het voorladen leunt op ETag/heuristiek. Overwegen: `expires` voor `/cesium/` in nginx.
- [ ] `test:firstpaint` in de `sky`-job van CI (`.github/`, wacht op Joris).
- [ ] Volgende stap: het startmenu vóór de motor (`start.js` gebruikt geen Cesium), als eigen ingang.

## Fuerteventura: drempel, stuur, gebouwen, PC-24 (2026-12-28)

- [x] **Verschoven drempel getekend, stuur veert niet terug, geen gebouwen op de taxibaan, nieuwe PC-24 met verende poten en schaduw** (2026-12-28)
  `docs/flight-view.md` (onderaan) en `docs/buildings.md`. `npm run test:own`, `test:paving`, `test:stuur`, `test:buildings`.
- [ ] **Joris kijkt**: `?start=GCFV&view=chase`. Is de helling die blijft staan prettig? Glimt de lak goed op een echte videokaart?
- [ ] De A320, A380 en Concorde hebben buiten nog het oude platenmodel, zonder schaduw. Voor de A320 ligt `public/fly/liners/` klaar.
- [ ] Op een steile strip (> ~4 %) zakt het neuswiel nog: het vliegmodel staat er waterpas.
- [ ] Vlucht van Joris 28 dec 08:17 (GCRR-GCFV): steeds ~50 ms per beeld (20 fps), 6 tot 29 haperingen per meetpunt. De lucht stond al op de laagste stand (`air` 0), dus die is het niet. Eerst: Joris vliegt een keer met `&res=1`; sneller = te veel pixels, even traag = rekenwerk.
- [ ] In de film zweven wolkenkrabbers uit de verte boven de heuvels.
- [x] **De planlijn wees op short final nog terug naar "DOWNWIND 01"** (2026-12-28)
  Wie met de hand een kort circuit vloog, hield alle punten (DOWNWIND, BASE, JOIN, FINAL) voor zich, en NAV liet daar los met "plan complete". Nu ben je op final binnen de JOIN, binnen 300 m + 8° van de hartlijn en koers binnen 30° (`established()` in `arrival.js`), en is de rest voorbij. Niet als de route op final zelf getekend werd: dan blijft de ronde via base. `node scripts/test-arrival.mjs` (in `test:veld`), `docs/flight-view.md`. Review 2026-12-28: rebase op #154, conflict in `docs/flight-view.md` opgelost met beide kanten; de nieuwe test faalt op de oude `arrival.js` (4 punten vóór je); build, `test:approach`, `test:veld` en `test:descent` groen.
- [ ] **Joris kijkt**: `?start=GCRR&to=GCFV`, met de hand een kort circuit: wijst de lijn op final naar de baan, zegt hij "On final", en houdt NAV de hartlijn?
- [ ] De plantekst ligt over de brandstoftijd.
- [ ] `test:own` in de `build`-job van CI (`.github/`, wacht op Joris).

## Op de baan blijven na de landing (2026-12-28)

- [x] **Een gewone landing vloog weer de lucht in** (2026-12-28)
  Met volle flaps droeg de vleugel na het neerkomen nog het hele toestel: A320 2 tot 6 m omhoog en 5 tot 7 s los, A380 20 m. Nu grondspoilers op PC-24, A320 en A380 (`dumpLift` in `jsbsim.js`): vanzelf uit met een hoofdwiel aan de grond boven 72 kt en gas dicht, in bij gas open, > 3 m hoogte of < 30 kt. `npm run test:landing`, `docs/flight-view.md`. Review 2026-12-28: rebase op #135 zonder conflict; build, `test:landing`, `test:approach`, `test:fdm`, `test:crash`, `test:autopilot`, `test:stuur`, `test:coach`, `test:vlucht`, `test:callouts`, `test:veld` groen; ook nagevlogen met 25 kt dwarswind, één vleugel laag, helling, 10 beelden/s, omkeerstuwkracht en doorstart: nergens slechter dan zonder.
- [ ] **Joris**: `?start=final&aircraft=a320`, gas dicht vlak voor de grond: blijft hij staan, en remt hij niet te sterk? (`CLgroundspoiler`/`CDgroundspoiler` in de toestelbestanden, gekozen en niet gepubliceerd.)
- [ ] Remweg met volle remmen is waarschijnlijk korter dan echt (A320 ongeveer 500 m, droog).
- [ ] Met het gas op 5 % of meer bij het neerkomen blijven ze in en kan het toestel nog opveren; Concorde heeft er geen en veert ongeveer een meter op.
## Snelheid: wegtegels in een worker (2026-12-28)

- [x] **De twee wegenlagen haalden en decodeerden hun vectortegels op de hoofdthread** (2026-12-28)
  Dat doet nu één gedeelde worker (`roadread.js`, `roadloader.js`, `roadworker.js`); zonder worker doet de pagina het zelf zoals voorheen. `vectortile.js` slaat een laag die niemand vroeg over zonder hem te lezen (ook sneller voor gebouwen, lantaarns, auto's, bomen, skyline). Twaalf echte stadstegels, processortijd in Node: hoofdthread 85,9 → 26,1 ms. Beeld ongewijzigd. `npm run test:roads`, `docs/streets.md`. Review 2026-12-28: rebase op #135 zonder conflict; oude en nieuwe decoder op 8 verse tegels (Lagos, Tokyo, Istanbul, Innsbruck) gelijk en sneller; build en node-tests groen, browsertests aan CI gelaten.
- [ ] Beeldtijd boven een stad (`?start=DNMM`, `?start=VOCB`) niet gemeten, ook niet op een tablet.
- [ ] Het schilderen van de canvassen (1–3 ms per stuk) staat nog op de hoofdthread; eerst kiezen welke wegenlaag blijft ("Twee lagen schilderen dezelfde wegen").

## Bomen waar niemand een bos tekende (2026-12-28)

- [x] **Bomen stonden alleen in gemapte bossen: 24 % van de echte bomen rond 42 willekeurige velden** (2026-12-28)
  `src/fly/canopy.js` leest de gemeten kroonhoogte van 2020 (Potapov e.a. 2021, 30 m, CC BY 4.0, PNG-tegels van Global Forest Watch, zoom 12); `treetiles.js` zet een boom waar de kaart bos zegt óf de meting ≥ 7 m. Nagemeten met `node scripts/tree-survey.mjs` (tegen ESA WorldCover): 24 % → 66 % (seed 7: 20 % → 53 %), beboste velden zonder bomen 12 → 0 van 24. `?canopy=0` = alleen de kaart. `docs/trees.md`.
  Tweede review (2026-12-28): er kwamen bomen op taxibanen en platforms (15 rond 60 velden); die, en de baan zoals de kaart hem heeft, blijven nu vrij (15 → 0).
- [ ] **Joris kijkt**: `?start=K8M1`, `?start=WAMH`, `?start=SBRB`, `?start=NVVW`, met en zonder `&canopy=0`; staan er bomen door daken in een stad?
- [ ] Een plaatje is 263 kB (onverpakt) en komt pas na 1 tot 5 s: op een tablet/mobiel meten.
- [ ] Gebouwen worden vrijgehouden met de OSM-omtrekken, getekend worden die van Overture: een boom kan in een huis staan dat OSM niet heeft. Meten hoe vaak.
- [ ] Steile struikhellingen (El Hierro, GCHI: 26 % bevestigd) krijgen bomen die er niet staan; savanne onder 7 m krijgt niets; bos dat na 2020 gekapt is staat er nog.

## Windzakken (2026-12-28)

- [x] **Elk veld heeft zijn windzakken** (2026-12-28)
  Er stond er nergens één. Nu 7.719 uit OpenStreetMap op 5.337 velden (`public/airports/windsocks.json`, 82 kB gzip), de andere 23.933 velden volgens de medianen daarvan, getoetst aan water, wegen, taxibanen en gebouwen in de stratentegel. Wijst en vult met de gemelde wind, lamp bij nacht op verlichte velden. `?windsocks=0`, `npm run test:windsocks` (ook `-- --live`), `npm run test:windsocks:sky`, `docs/windsocks.md`. Review 2026-12-28: rebase op #134 zonder conflict; een veld zonder terreinhoogte wordt niet meer elke 5 s opnieuw gevraagd maar steeds half zo vaak. Tweede review 2026-12-28: rebase op #138 (wegtegels in een worker), conflict in `ATTRIBUTION.md` opgelost met beide kanten; de windzaktegel wordt nog wel op de hoofddraad gelezen.
- [ ] **Joris kijkt**: `?start=LFQM`, `?start=YBDV`: staat hij goed, is hij te klein?
- [ ] Beeldtijd op een tablet meten; het lezen van de kaarttegel kost in Node tot ~35 ms, één keer per veld zonder gekarteerde windzak.
- [ ] Witte ring op de grond eromheen (Annex 14), Amerikaanse segmented circle.
- [x] **Naderingslichten op elke verlichte baan** (2026-12-28): nu alleen op verharde banen van 1.800 m of meer, zie "Naderingslichten alleen waar ze echt staan".
- [ ] `test:windsocks` in de `build`-job van CI (`.github/`, wacht op Joris).

## Snelheid: het platform onder een groot veld (2026-12-28)

- [x] **De pagina bevroor seconden tot ruim een minuut na een start op de grond op een groot veld** (2026-12-28)
  `field.js` vroeg elke cel van het vak van het veld naar elk taxibaansegment, en dat tot zes keer als het veld niet in 1.600 monsters past: Schiphol ~800 miljoen afstanden in één stuk. Nu `fieldGrid`: vanaf de verharding naar buiten, zelfde cellen en afstanden, in stukjes van 6 ms (`MessageChannel`). `test:approach` houdt de oude manier ernaast. Review 2026-12-28: rebase op #133 (conflicten alleen in `TODO.md` en `test-approach.mjs`), build en `test:approach` groen (verzonnen veld van 1.041 segmenten: oud 3,3 s, nu 0,11 s; zelfde rooster, cellen en afstanden); heel `buildField` oud en nieuw op 13 echte OSM-velden (`data/fly`): hoogte en gewicht overal gelijk, Genève 3,8 s → 0,08 s, langste stuk 9 ms. `field.js` zit niet in de kopie van randomlander. Browsertests aan CI gelaten.
- [ ] Na live op een tablet: `?start=EHAM` en `?start=EDDF`, blijft het beeld lopen in de eerste tien seconden op de baan?
- [ ] Hing `test:beton` ("Runtime.evaluate zweeg") hierdoor? Opnieuw draaien nu dit erin zit.
- [ ] Volgende kandidaten: `routes.json` per regio (0,33 MB gzip voor één veld), `runwayfixes.json` (0,20 MB gzip bij elke start).

## Toren op een aanraakscherm (2026-12-28)

- [x] **De knop van de toren was op een telefoon of tablet niet aan te tikken** (2026-12-28)
  De radio (`.fly-radio`, z-index 4) lag onder de duimstick: een tik op "Request take-off", "Call … for landing" of "… · change" werd een sleep op de stick. Nu op `pointer: coarse` z-index 14 (boven de stick, onder kaart, sheets en menu's); knop 44 px hoog zonder "Y", torenknop 40 px. Het log laat de duim door. `npm run test:sky` controleert het (vier regels). Review 2026-12-28: rebase op #127–#128, build, `test:approach`, `test:coach` en `test:sky` groen. `fly.css`/`panel.js` worden niet door randomlander gekopieerd.
- [ ] Op een echte telefoon en tablet proberen; 1180×820 niet gemeten (alleen 844×390 geëmuleerd). Een duim die precies op de knop rechtsboven landt, roept nu de toren in plaats van te sturen.
- [ ] Op een telefoon ligt de knop "i © IGN … · keys" grotendeels onder Brake/Gear/Flaps: alleen de eerste ~90 px is aan te tikken.
- [ ] ATC-sheet (weer, baankeuze) heeft op touch nog geen knop; "Request taxi" werkt nu wel.
## Hoe de landing was (2026-12-28)

- [x] **Na een landing zegt een kaart hoe hard, hoe snel en waar op de baan** (2026-12-28)
  `src/fly/landing.js`: daalsnelheid op het laatste beeld voor de wielen (plus de helling van de grond, mediaan over 0,25 s), snelheid tegen Vref, baan + meters voorbij de drempel + links/rechts van de hartlijn + baan over, stuiters; "touch-and-go" boven 15 m. Zacht < 120, goed < 300, stevig < 600, hard vanaf 600 ft/min. Kaart 12 s op de plek van de veldnaam (die gaat dan weg). Alleen met JSBSim. Review 2026-12-28: rebase op #128 (conflicten alleen in `package.json` en `TODO.md`), build, `test:landing` 82/82, `test:approach`, `test:crash`, `test:callouts` groen.
- [ ] **Niemand heeft de kaart gezien**: Joris, `?start=final`, landen. Staat hij in de weg tijdens het uitrollen? (`SHOWN_MS` in `landing.js`.)
- [ ] `test:landing` in de `build`-job en `test:landing:page` in de `sky`-job van CI (`.github/`, wacht op Joris).
- [x] **De A380 sprong 31 m terug de lucht in** na 1.000 ft/min op 155 kt met gas dicht (2026-12-28): grondspoilers, zie "Op de baan blijven na de landing".
- [ ] Geen baan gevonden = de kaart noemt er geen (ook op een strip die de index niet kan plaatsen).
- [x] **Dwarswind bij de eerste aanraking** (2027-01-02). Vanaf 3 kt dwarswind laat de kaart zien van welke kant die kwam en hoeveel graden de neus links of rechts van de baanrichting wees, ook na een stuiter. `test:landing`, `test:landing:page`.
- [ ] De kaart zegt nog niets over g; de harde landing heeft nog geen stem.
## Lichten op het andere verkeer (2026-12-28)

- [x] **Verkeer draagt zijn lichten** (2026-12-28): rood/groen/wit volgens de bogen (110°/140°), rood knipperlicht, witte flitsers van baan tot baan, landingslicht; voor het verkeer van de toren, van de velden hiernaast en in de lucht. `craftlamps.js` (rekenwerk), `craftlights.js` (punten), `?craftlights=0`. `npm run test:craftlights`, `npm run test:craftlights:sky`, `docs/craftlights.md`. Review 2026-12-28: rebase op #127 zonder conflict; build, `test:craftlights` (58 goed), `test:lights`, `test:approach`, `test-traffic`, `test-terminal`, `test-station` groen; geen download erbij.
- [ ] **Niemand heeft het gezien** (geen GPU bij bouw en review): Joris, `?start=EHAM&time=22:00`, een paar minuten wachten; ook overdag kijken of de flitsers niet te fel zijn. Knoppen: `PIXELS` in `craftlights.js`, `REACH_M` en `burn()` in `craftlamps.js`.
- [x] **Je eigen toestel draagt zijn lichten** (2026-12-29): in chase, top-down, free look en de film dezelfde negen lampen als het verkeer (`OWN_LAMPS`, `ownCraft` in `craftlamps.js`), per type op de eigen maten; flitsers op de baan (toren), vanaf 40 kt en in de lucht. Review 2026-12-29: de knipperlichten van de A380 zaten in de romp en de flitsers van A320, A380 en Concorde achter vleugel of winglet; verplaatst, en `npm run test:craftlights` (144 goed) kijkt nu langs het model zelf.
- [ ] **Joris kijkt**: `?start=EHAM&time=22:00&view=chase`: wit staartlicht, rood knipperlicht op de staart, witte flitsers op de vleugeltips; met Free look rood links en groen rechts. Overdag: flitsers niet te fel? Knop: `OWN_GLOW` in `craftlamps.js`.
- [ ] De lampen verlichten je toestel en de grond niet.
- [ ] Onweer: een METAR met `TS` geeft alleen extra schokken (`bumps.js`), geen bliksem of donder (2026-12-29: 18 van 5.203 stations).
- [x] Lichte toestellen (#95) hebben een eigen lampentabel op hun 11 m-vleugel (2026-12-28, tweede review).
- [x] Tweede review 2026-12-28: na #95 was `craft.size` weg, dus de lamphoogte NaN (stopt de renderer); opgelost met `c.wheels`. Lampen schalen nu mee met `minimumPixelSize` van het model, anders zaten ze ver weg in de vergrote romp en zag je ze niet. Build, `test:craftlights`, `test:craftlights:sky` (software), `test:veld`, `test:lights`, `test:approach`, `test:traffic` groen.
- [ ] `test:craftlights` in de `build`-job van CI (`.github/`, wacht op Joris).
- [ ] Beeldtijd met 70 toestellen op een tablet meten.

## Sneeuw op de grond (2026-12-27)

- [x] **Sneeuw ligt waar hij vandaag ligt** (2026-12-27)
  `snow.js` vraagt Open-Meteo `snow_depth` op de plek van het toestel (opnieuw na 20 km of een half uur, na een fout na 2 min); `sky.snow()` maakt de luchtfoto's wit via verzadiging × 0,08, gamma × 0,667, helderheid × 7. Geschilderde wegen (`layer.drawn`), banen, gebouwen, bomen en water blijven. Gemeten 27 dec: 32 van 400 velden met ≥ 3 cm (8 %), 30 van 120 boven 40° N. `?snow=0` uit, `?snow=20` overal 20 cm. `npm run test:snow`, `docs/snow.md`. Review 2026-12-27 (na rebase op #114): GlobeFS-volgorde (gamma, helderheid, verzadiging) in Cesium nagelopen; een laat binnenkomende luchtfoto krijgt nu ook de helderheid als de lucht uit staat; build, `test:snow` (ook `--live`: Regina 19 cm, Samedan 37, Bishkek 6, Schiphol/Nairobi/Queenstown 0) en alle node-tests uit CI groen. Browsertests aan CI gelaten.
- [ ] **Joris moet kijken**: `?start=CYQR`, `?start=LSZS`, `?start=UAFM` (of `?snow=20` als het gedooid is), en een nadering over een stad met bos. Alleen op vlakke tegels en één softwarebeeld beoordeeld; scherpe luchtfoto's (NAIP, swisstopo) onder sneeuw niet bekeken.
- [x] **Sneeuwgrens op hoogte** (2026-12-28)
  Hetzelfde ene verzoek vraagt nu ook 16 modelcellen op 12 en 35 km (`elevation=nan`); `snowLineOf` legt de grens tussen de hoogste kale en de laagste witte cel, of nergens als de cellen niet op hoogte sorteren. `water.js` tekent de sneeuw erboven, belicht door de zon, rafelig en dun op steile wanden. `?snowline=1200` dwingt hem af. Review 28 dec: live Innsbruck 1.084 m, Chambéry 1.249, Sion 1.321; Regina, Samedan, Schiphol, Nairobi, Queenstown geen grens. Shader los gecompileerd en nagerekend; wanden boven 81° werden wit, hersteld. Build, `test:snow` en alle node-tests uit CI groen. Tweede review na rebase op #136: zelfde grenzen live gemeten; dal, meer en zee blijven in de shader precies zoals ze waren. Browsertests aan CI gelaten.
- [ ] **Joris moet kijken naar de sneeuwgrens**: `?start=LOWI`, `?start=LFLB`, `?start=LSGS` overdag (of `&snowline=1200`), tegenover `&snow=0`. Helderheid en rafelrand zijn op redenering afgesteld (`SNOW_*` en de kleuren in `water.js`).
- [ ] Sneeuwgrens, wat rest: geschilderde wegen erboven verdwijnen onder de sneeuw en bos is er even wit als wei; is de cel onder het toestel wit, dan wordt nog steeds ook een kale dalbodem wit; 's nachts maar 30 % getekend om de stadslichten te sparen; niets met `?sky=0`.
- [ ] Meren bevriezen niet; daken en bomen dragen geen sneeuw; de hoekkaart blijft zomer.
- [ ] De sneeuwdiepte is die van het model; vergelijken met stations (SYNOP) is niet gedaan. `snow_depth` kan mee in het weerverzoek van `weather.js` (nu een eigen verzoek).
- [ ] **randomlander: `sky.js` en `water.js` zijn veranderd** (nieuwe methode `snow()`, `sea.update` kent `snow` en `light`, achterwaarts compatibel; `groundpaintlayer.js`/`roaddrape.js` zetten `layer.drawn`). Melden met `bot-msg` + `npm run check:vendor ../randomlander`.
- [ ] `npm run test:snow` in de `build`-job van CI (`.github/`, wacht op Joris).

## Zoeken op je eigen stad (2026-12-27)

- [x] **Het zoekveld vindt een stad en biedt de velden eromheen aan** (2026-12-27)
  Een stad vond alleen een veld als er een vliegveld onder die stad geboekt staat: 74 % van de miljoenensteden, 29 % van 100–300 duizend, 14 % van 15–30 duizend ("bekasi", "utrecht": niets). Nu `src/fly/towns.js` + `public/places/search.json` (31.807 plaatsen vanaf 15.000 inwoners uit de GeoNames-cellen die er al waren, 371 kB gzip, opgehaald bij de derde letter van de eerste zoekvraag): tot drie velden per stad, afstand gewogen tegen baanlengte, luchtmachtbases en te korte banen achteraan, met "12 km W of Bekasi, West Java, Indonesia" erbij. Na: 97–100 % in elke klasse, ≥ 95 % in de eerste vier rijen. Review 2026-12-27: rebase op #97/#80 zonder conflict, build, `test:search` (136 goed, tabel nagerekend) en alle node-tests uit CI groen; `test:sky` niet zelf gedraaid (CI typt "bekasi").
- [ ] Op een telefoon nakijken hoe een lange regel ("36 km NW of Depok, West Java, Indonesia · CGK · 3660 m hard") afbreekt.
- [ ] Plaatsen onder 15.000 inwoners (St. Moritz); namen in de landstaal: klaar, zie "Zoeken in je eigen taal".
- [ ] Hetzelfde zoeken in de springlijst en het vluchtplan tijdens de vlucht (`main.js`): nu alleen in het startmenu.
- [ ] Rijen verspringen één keer als de plaatsen binnenkomen. Pijltjestoetsen door de treffers: klaar (2026-12-30).
- [ ] `public/places/search.json` opnieuw bouwen na `build-places.py` (`node scripts/build-town-search.mjs`); nog geen regel in `package.json`.
- [ ] `test:search` in de `build`-job van CI (`.github/`, wacht op Joris).

## Vluchtmodel na een haperende verbinding (2026-12-26)

- [x] **Eén 502 op een toestelbestand kostte de vlucht** (2026-12-26)
  De XML van toestel en motor werd gelezen zonder naar de status te kijken: een 502 tijdens een deploy ging als "vliegtuig" JSBSim in ("JSBSim refused the aircraft model", pagina dood tot herladen). Nu via `fetchData` (0,4 / 1,2 / 3,6 s; een 404 meteen, met bestandsnaam), en de JSBSim-lader even vaak opnieuw (`?try=N`). `npm run test:fdmload` bederft per geval één verzoek in een echte browser: 5 van 9 gevallen faalden, nu 0 (bij de review nagemeten op de GPU: main faalt op "XML 502" en "lader 502 twee keer", de tak vliegt in alle 9).
- [x] **`test:sky` op de tak** (2026-12-27): na rebase op #99 lokaal (software) "Alles goed", geluidscontrole inbegrepen; de eerdere 3× vastlopen kwam niet terug. Tweede review: `test:fdmload` 9 van 9 op de tak, op `main` falen "XML 502", "motor 503 twee keer" en "lader 502 twee keer"; build, `test:approach`, `test:data`, `test:autopilot`, `test:fdm` goed.
- [ ] `test:fdmload` in de `sky`-job van CI (`.github/`, wacht op Joris).
- [ ] Een host die voor een ontbrekend bestand zijn voorpagina met 200 stuurt eindigt nog op "JSBSim refused the aircraft model".
- [x] **Velden waar de start ver van het veld ligt** (2026-12-28): zie "Velden met hun baan op de verkeerde plek".
- [x] **43 velden met water als eerste baan: het toestel start op een meer** (2026-12-28)
  OurAirports telt de waterstrook van een watervliegtuig als baan (KSFF "3W", KAUW "12W", KSGJ "17W"). `fromIndexRow` laat waterbanen weg als het veld een landbaan heeft (alle 65 velden, 79 stroken); `index.json` ongewijzigd. Review: op `main` 43 starts en 158 naderingen op water, op de tak 0, geen landbaan kwijt (34.750). `npm run test:approach` (sectie "Waterbanen").
- [ ] **Joris kijkt**: `?start=KSFF`, `?start=KAUW`: toestel op het asfalt, menu "hard · runway 4L"; ATC bij `?start=KSGJ` zonder 17W/18W/12W.
- [ ] **randomlander: `airports.js` veranderd** (zelfde vorm, 65 velden minder banen). Bij de merge melden + `npm run check:vendor ../randomlander`.
- [ ] Langste baan is gras terwijl er asfalt ligt: 111 velden (`soft` vóór `hard`), 15 met `other` vooraan (LCEN). Windstil start op het gras.
## Daken in de kleur van de plaats (2026-12-25)

- [x] **Gestreamde gebouwen waren overal hetzelfde Alpengrijs** (2026-12-27)
  Elk gebouw buiten de gebakken vakken krijgt de kleur van de Sentinel-2-pixel eronder (`src/fly/roofcolour.js`, in de tegel-worker; `docs/buildings.md`). Groen wordt niet geloofd. Gebakken vakken ongewijzigd. `?roofs=0` geeft het oude palet (en haalt dan ook geen foto's). Kost één JPEG van 9–26 kB per gebouwentegel; ligt de fotoserver plat, dan na drie missers een minuut niet meer vragen. Tweede review (2026-12-27): op echte tegels nagemeten (Kumasi 146,127,94; Chiang Mai 143,132,109; Cusco 158,120,81; Reykjavík 99,91,78; vrijwel geen groene daken), build, alle node-tests van CI en `test:sky` goed.
- [ ] **Joris kijkt op zijn eigen scherm**: Kumasi (DGSI), Chiang Mai (VTCC), Cusco (SPZO), Rockhampton (YBRK), met en zonder `&roofs=0`; LFLB moet gelijk blijven. Te flets of te fel: `LIFT` en `SATURATION` in `roofcolour.js`.
- [ ] Torens uit `skyline.js` (tot 8 km) houden het grijze palet; binnen 1,5 km nemen de gestreamde gebouwen het over in de dakkleur: een toren kan dan van tint wisselen.
- [ ] **Licentie EOX**: de basislaag is `s2cloudless-2020`, door EOX uitgegeven onder CC BY-NC-SA 4.0 (alleen 2016 en 2017 zijn CC BY 4.0). `ATTRIBUTION.md` en de credit op het scherm zeggen CC BY 4.0. Beslissing Joris. Verandert de basislaag, dan `photoUrl` in `roofcolour.js` mee (de test faalt tot dat gebeurd is).
- [ ] **randomlander: `facade.js` verandert** (achterwaarts compatibel; `facade()` in GLSL heeft een parameter erbij). Bij de merge melden + `npm run check:vendor ../randomlander`.
- [ ] Onder een nationale luchtfoto komt de dakkleur nog uit Sentinel-2, niet uit de foto die er ligt.
## Grasbanen (2026-12-27)

- [x] **Gras- en grindbanen waren een geschilderde plaat, of er stond niets** (2026-12-27)
  OSM tagt een grasbaan als `aeroway=runway`, dus die kreeg een donkergroene plaat met drempelstrepen en nummers; de 14.373 velden met alleen gras of grind kregen niets. Nu: onverhard krijgt geen plaat en geen verf, een onverharde baan krijgt witte bakens (6 × 2 m, om de ≤ 60 m) langs beide randen en een L op elke hoek, uit OSM waar die de baan heeft en anders van de indexlijn (`drawnStrips` in `osmpaving.js`, `stripMarkers` in `paving.js`). 15.161 velden, gemiddeld 35 bakens, hoogstens 292 (EHTL); bij review nagerekend. Geen extra vragen aan Overpass: bij review het vooruit-opwarmen teruggezet op alleen velden met een verharde indexbaan (de eerste versie warmde ook lange grasvelden op). `npm run test:paving` ("Gras en grind"), build, `test:approach`/`night`/`lights`/`fdm`/`veld` goed.
- [ ] **Joris kijkt**: `?start=LFAP` (alleen gras) en `?start=EDLE` (gras naast asfalt), ook 's nachts. Te klein of te groot: `STRIP_MARKER_*` in `paving.js`. Nooit op een GPU gefotografeerd.
- [ ] Annex 14 5.5.3 en de 90 m van CAP 168 komen uit het geheugen: nalezen. `docs/flight-view.md` heeft de cijfers nog niet.
- [ ] **randomlander: `paving.js`, `pavement.js` en `osmpaving.js` zijn veranderd** (`pavement.js` importeert `stripMarkers`, `stripWidthOf`, `unpaved`; samen meenemen). Melden met `bot-msg` + `npm run check:vendor ../randomlander`.
- [ ] Een indexlijn die naast de echte grasbaan ligt zet de bakens ernaast; niet gemeten hoe vaak. Heeft OSM alleen de grasbaan met hetzelfde nummer als een verharde indexbaan, dan wordt die verharde niet meer getekend.
## Banen op hun kompaskoers (2026-12-27)

- [x] **De helft van de banen lag op het baannummer als ware koers** (2026-12-27)
  17.655 van de 34.829 banen hebben geen ingemeten einden en worden om het veldpunt gelegd op nummer × 10. Dat nummer is magnetisch; nu `src/fly/magvar.js` (WMM2025, publiek domein) en `bearingOfNumber`, met `17T`, arctisch Canada en Antarctica op ware koers. Index: alleen baaneinden gedraaid, verder niets. `runwayfixes.json` opnieuw gebouwd (OSM van vandaag) en probeert een uitgelegde baan op beide lezingen. Volgens de auteur: uitgelegde velden met een OSM-baan eind > 60 m ernaast 3.475 → 1.649. Review 2026-12-27: Antarctica eruit gehaald (McMurdo draaide 140°, 8 baanrijen terug, 1 fixrij weg); `test:magvar` (94), build, `test:approach`, `test:fdm`, `test:data`, `test:search`, `test:military`, `test:paving`, `test:veld`, dobbelsteen goed.
- [ ] Na live kijken: `?start=SBRF`, `?start=SBSL`, `?start=NZGB` staan op de echte baan; `?start=EBZH` is als voorheen.
- [ ] **randomlander: `airports.js` importeert nu `magvar.js`** (staat in vendor-sync); `index.json` + `runwayfixes.json` horen samen mee. Melden met `bot-msg` + `npm run check:vendor ../randomlander` (kon de review niet).
- [ ] `npm run test:magvar` in de `build`-job van CI (`.github/`, wacht op Joris).
- [ ] Driecijferige baannamen (`162`, `058`, militaire velden in VS en Noord-Korea) worden als `16`, `05` gelezen; als graden lezen.
- [ ] 1.649 uitgelegde velden liggen nog > 60 m naast een OSM-baan: ruimer matchen voor uitgelegde banen.
- [ ] De grens van arctisch Canada is getrokken tussen ingemeten velden, niet de officiële luchtruimgrens (~10 uitgelegde banen).
- [ ] De index is nog de oude OurAirports-momentopname (vandaag 32 velden erbij, 8 weg, 55 gewijzigd). Bij herbouw ook `names.json` en `runwayfixes.json`.
## Laadtijd: de veldenindex (2026-12-26)

- [x] **`airports/index.json` was 1,5 MB gzip bij elke start en bevroor de pagina ~0,4 s** (2026-12-27)
  Nu `airports/index.pack.json` (bij elke build en `npm run dev` gemaakt door `scripts/pack-airports.mjs`, zelfde rijen in kolommen): gzip 1,46 → 0,96 MB, gelezen in stukjes. `index.json` blijft de bron en de terugval (404, voorpagina, kapot bestand). Review na rebase op #87/#98/#99: alle 29.460 velden identiek aan de oude weg, langste stuk 35–40 ms in Node op een drukke machine (was één blok van ~465 ms); build, `test:data`, `test:search`, `test:approach`, `test:veld`, `test:military`, `test:paving` goed. `docs/loading.md`, `npm run measure:load`.
- [ ] randomlander melden: hun kopie van `airports.js` vraagt na een sync eerst `index.pack.json` (404, dan `index.json` zoals nu).
- [ ] Na de deploy: `npm run check:deploy` en nakijken dat de server `index.pack.json` gecomprimeerd uitlevert.
- [ ] `test:data` staat nog niet in CI (wacht op Joris).
- [ ] Op een echte tablet meten hoe lang de stukjes daar duren.
## Stadslichten in de verte (2026-12-26)

- [x] **Een stad is 's nachts lampen tot de horizon** (2026-12-27)
  `citylights.js` leest NASA's Black Marble-tegels (niveau 8, dezelfde als `nightglow.js`) als getallen en zet lampen waar het licht vandaan kwam, tot 80 km (touch 45 km), max 36.000 (touch 9.000), grond op een rooster van 2,4 km. Binnen het bereik van de straatlantaarns niet getekend (`streets.cover()`). De gloed gaat onder de lampen naar 0,45. `?citylights=0`, `npm run test:citylights`, `docs/citylights.md`.
  Review 2026-12-27 (na rebase op #123): zweven in bergdalen nagemeten tegen een hoogtemodel van 30 m: geïnterpoleerd stond 12-30 % van de lampen > 75 m boven de grond (Innsbruck, Chambéry, Lugano). Nu staan lampen in een cel met > 60 m verschil op het laagste knooppunt: 0,4-1,9 % > 75 m; de rest zit in de helling en wordt niet getekend. Build, alle node-tests uit CI en `test:citylights` groen; beeld niet bekeken (Joris kijkt). Tweede review 2026-12-27 (na rebase op #114/#119): grote velden zijn in Black Marble wit van hek tot hek (EHAM, EGLL, SAEZ gemeten), dus lampen lagen willekeurig óp de banen, 25 m hoog, midden in het landingsbeeld. Nu geen lamp binnen 150 m van een baanas of 300 m voorbij de baaneinden (`RUNWAY_CLEAR_M`, `clearways` uit `treetiles.js`, alle velden binnen bereik, 2-4 ms per plan); test erbij. Build, alle node-tests uit CI, `test:fdm`, `test:streets`, `test:trees`, `test:citylights` groen.
- [ ] Na live, 's nachts: Innsbruck/Chambéry vanaf ~1.500 m (zweven er lampen boven het dal?), Buenos Aires, en een nachtnadering op Schiphol (banen donker, platforms wel lampen?); beeldsnelheid op een tablet (`__fly.citylights.state()`: `layMs`, `groundMs`).
- [ ] NASA stuurt de tegels `no-store`: bij elke nachtelijke start tot negen tegels (20–80 kB) opnieuw.
- [ ] Met `?glow=0` verdwijnt de NASA-vermelding terwijl de lampen NASA's tegels nog gebruiken.
- [ ] `test:citylights` in de `build`-job van CI (`.github/`, wacht op Joris).
- [ ] **Start met `?lat=&lon=` eindigt soms op een willekeurig vliegveld** (bij review: 47,26 N 11,25 O → SBMT, overdag), ook gezien door de auteur. Oorzaak niet gevonden.

## Hoogtes hardop (2026-12-26)

- [x] **De radiohoogtemeter telt de laatste voeten af** (2026-12-26)
  `src/fly/callouts.js` + `public/sounds/callouts.mp3` (81 kB, CMU Flite `rms`, `npm run build:callouts`, pas na de tik op Sound opgehaald): 1000, 500, minimums (200), 100, 50–10; A320/A380 zeggen "minimum" en vanaf 20 ft "retard" zolang het gas niet dicht is. Alleen met wielen uit. `npm run test:callouts` (24/24), `npm run test:callouts:sky` in de pagina. Review: diff nagelopen, woorden zitten elk binnen hun vak van 1,25 s (ffmpeg silencedetect). Review 2026-12-27 (na rebase op #99): `gear` onbepaald (`?fdm=simple`) telt nu als uit; build, `test:callouts` 24/24, alle node-tests uit CI en `test:fdm` goed; `test:callouts:sky` in zijn eindvorm gedraaid (software, 0,2 beelden/s): alle 11 woorden en de landing goed. `test:sky` niet gedraaid (CI).
- [ ] **Niemand heeft de stem gehoord** (ook de review niet, geen luidspreker): Joris, geluid aan, `?start=final`, luisteren naar niveau (`CALLOUT_LEVEL` in `sound.js`) en of "retard"/"minimums" goed klinken. Klinkt het slecht: `callouts.mp3` weghalen zet het netjes uit.
- [ ] `test:callouts` in de `build`-job en `test:callouts:sky` in de `sky`-job van CI (`.github/`, wacht op Joris).
- [ ] Geen stem voor SINK RATE / GEAR / PULL UP; die staan alleen op het glas. Zelfde bestand en `sound.say()` kunnen ze dragen.
- [ ] "Minimums" staat vast op 200 ft; geen instelbare beslissingshoogte.
## Platform vol (2026-12-25)

- [x] **Een hub had 22 toestellen op 400 plaatsen** (2026-12-25)
  `onStands` in `movements.js`: wat geland is en nog niet weg (1–3 uur aankomsten, 's nachts 8–23 % van de dag). Schiphol 90 om 12:00, 123 om 03:00 (was 22). De rest boven de 22 rijdende staat stil op de plaatsen die het verkeer niet gebruikt (`standing` in `aerodrome.js`): passend bij de plaats, nooit vleugel in vleugel, pieren eerst. `tower.js` tekent de dichtstbijzijnde 60 (telefoon 12). `npm run test:veld`. Bij de review: na rebase op de kleuren-PR gaf `entityFor` `null` zolang de lak nog laadt; `stand()` sloeg daar op stuk, nu overgeslagen tot de volgende ronde. Review 2026-12-27: rebase op #108–#122 (toren opent nu ook velden in de lucht; `around` en `standing` samen in `createTower`), build, alle node-tests uit CI en `test:fdm` groen. Plannen van een platform van 450 plaatsen kost 40–75 ms, één keer per veld (meeste tijd in de afstanden tussen alle plaatsen). `aerodrome.js`, `movements.js` en `tower.js` worden niet door randomlander gekopieerd.
- [ ] **Niet gezien en niet gemeten**: geen GPU tijdens bouw én review (software gaf alleen het laadscherm). Foto's maken (EHAM 12:00 en 03:00, EGLL nacht, een heuvelveld) en de beeldtijd meten met 60 extra modellen (10 draw calls per toestel).
- [x] **Stilstaande toestellen staan niet meer met hun neus door de terminal** (2026-12-28)
  `standSpot()` in `aerodrome.js` zet het midden 0,36 × lengte achter de neuswielstop, nooit met de staart binnen 20 m van de taxibaan; een `gate` met een parkeerplaats binnen 120 m is geen plaats meer (`graph.gates`, `?gate=` geeft de plaats ervoor). `docs/stands.md`, `test-taxistand.mjs` (in `test:veld`). Review 2026-12-28: rebase op #155 zonder conflict; hersteld: Delhi verloor een hele terminal (46 gates zonder parkeerplaats blijven nu plaats), teruggezette toestellen stonden door elkaar (KSFO 14 paren, YSSY 13 → 0 op veertien velden), veld inlezen duurde langer. Nagemeten: neus in een gebouw EHAM 270 → 10 van 600; build, `test:veld`, `test:approach`, `test:fdm` groen.
- [ ] **Joris kijkt**: `?start=EHAM&traffic=1` langs een pier: neuzen voor de gevel, niet erin?
- [ ] Je eigen toestel op een plaats (`?from=stand`, einde taxiroute) staat nog met zijn referentiepunt op de neuswielstop.
- [ ] Rechte inrijlijnen over het platform lopen soms langs de buren (LSGG, LEBL): de OSM-standlijn volgen.
- [x] De maatklassen stonden twee keer; nu één `jetSize` in `aerodrome.js` en `propScale` in `airframes.js` (2026-12-28).
- [x] **Jouw taxiroute eindigde op een bezette plaats** (2026-12-27)
  `taxiStand()` in `ground.js` (was `pickStand` in `taxi.js`): een plaats waar niemand staat of heen gaat (`tower.occupied()`), vleugeltip minstens 1 m van de buren, ongeveer jouw maat (`spanM` in `fleet.js`), daarvan de dichtstbijzijnde. De plaats blijft van jou (`reserve` in `aerodrome.js`). Stilstaande buren blijven staan; alleen wie echt door je vleugel staat verdwijnt. Op of tegen een bezette plaats, 20 landingen: EHAM 14–19 → 0, EGLL 8 → 0, LSGG 7 → 0, EHEH 10–12 → 0, KDEN 12 → 0. Review 2026-12-27: rebase op #114 (`package.json`), build, `test:veld` (met nieuwe `test-taxistand.mjs`), `test:approach` groen; EHEH en LSGG zelf nagemeten (12 en 7 → 0).
- [ ] Taxiroute: niet in een browser gezien; `?from=stand` kiest nog zonder bezetting; "alles vol" niet in de torenmelding; maat van een plaats is grillig (Denver: A320 740 m verder, PC-24 op Schiphol ~700 m verder naar een klein platform).
- [ ] Zakenjets op het GA-platform van een lijnveld; widebody van het rijdende verkeer kan nog op een smalle plaats komen.
- [ ] De bezettingsgetallen zijn geschat, niet gefit: vergelijken met een telling (bv. luchtfoto's of ADS-B op de grond).

## Snelheid: lege wegtegels (2026-12-25)

- [x] **Lege wegtegels kostten elke grondtegel een textuur** (2026-12-27)
  `groundpaintlayer.js` en `roaddrape.js` gaven een doorzichtig plaatje van 1 pixel waar niets te schilderen valt; onder een nationale luchtfoto is dat elke tegel. Nu weigeren ze de tegel en tekent Cesium hem zonder die laag. Volgens de auteur Chambéry 5,4 → 2,8 beeldtexturen per tegel, Coimbatore ongewijzigd. Review 2026-12-27 (na rebase op #122): Cesium 1.146 nagelopen (geweigerde tegel zonder ouder telt als geladen en wordt niet getekend; zelfde weigering die de nationale lagen al gebruiken), `test:emptytiles` slaagt (7 van 12 falen op de oude code), build, alle node-tests uit CI, `test:fdm` en `test:sky` (software) goed. `test:scenery`/`startbaan`/`beton`/`paneel`/`bakens` niet gedraaid (poortslot bezet).
- [ ] Na live: bij LFLB, VOCB en HKJK kijken of de straten op de grond er nog zijn en niets anders van de grond verdween.
- [ ] `npm run test:emptytiles` in de `build`-job van CI (`.github/`, wacht op Joris).
- [ ] **Twee lagen schilderen dezelfde wegen** (#85 zoom 14 en #86 zoom 11–13, over elkaar). Buiten de luchtfotolanden: twee wegtexturen per tegel, vectortegels twee keer opgehaald en gedecodeerd. Joris kiest welke blijft.
- [ ] Wat een tablet wint van 3 in plaats van 5 texturen per grondpixel is niet gemeten (geen apparaat).

## De autopiloot vliegt naar de baan (2026-12-27)

- [x] **NAV vloog op kruishoogte en topsnelheid over het veld** (2026-12-27)
  A320 over JOIN op 24.024 ft en 341 kt, plan "klaar" 12 km voor de baan. Nu `src/fly/descent.js`: daalpunt teruggerekend vanaf de baan, 250 kt laag, 10 km vlak voor JOIN, naderingssnelheid per flapstand, 3° op de hartlijn (ook met zijwind), eigen remkleppen, op 200 ft laat hij los ("Minimums"); te hoog = vlak houden en "go around". Flaps en wielen blijven van de vlieger. Review 2026-12-27, opnieuw 2026-12-28 na rebase op #131: `node scripts/test-descent.mjs` alles goed (alle vier de toestellen, op 200 ft binnen 2 m van pad en hartlijn), `--quick` loopt mee in `test:veld`; build, `test:approach`, `test:autopilot`, `test-arrival` goed.
- [x] **Een snel toestel dat het eerste punt van een opnieuw getekende aanvliegroute miste vloog eeuwig weg** (2026-12-27): `plan.approach` begint de lijn nu waar de route getekend is.
- [x] **Paginatest voor het eerst gedraaid** (2026-12-28, na rebase op #131): de test zelf kon nooit slagen (het toestel stond op het veld van bestemming, dan tekent de pagina geen aanvliegroute) en is hersteld; in de echte pagina daalt NAV, toont het glas hoogte en snelheid en laat hij op 200 ft los. Ook hersteld: wie de autopiloot laag en kilometers ver op final inschakelt hoort niet meer "Minimums … flare" maar "go around".
- [ ] `npm run test:descent:page` in de `sky`-job van CI (`.github/`, wacht op Joris).
- [ ] Joris: één keer `?start=EBBR&to=EBCI`, P twee keer: daalt hij op tijd, en is 200 ft een goed moment om over te nemen? Ook één bergveld (Sion, Innsbruck): daar eindigt het vaak in "go around".
- [x] Geen autoland: wie op 200 ft niets doet landt stevig (2026-12-31: A320 en A380 landen zelf, zie bovenaan; PC-24 en Concorde blijven voor de vlieger).
- [ ] Concorde nadert op 255 kt (`apFloor` 250); echt is 160–190 kt.
- [ ] Toren/radio weten niets van de daling ("descend to 3,000 ft", "cleared ILS approach").

## Vlucht Brussel - Charleroi van Joris (2026-12-26)

- [x] **Schokkerig taxien**: natuurkundestappen niet meer afgerond, stadsnaam niet elke seconde herrekend, grond naast het asfalt geen trap meer.
- [x] **Toren volgt het plan** en is te wisselen (knop onder de radio, shift+Y).
- [x] **Radiostemmen**: alleen de goede van het systeem, geen grapstemmen.
- [x] **Lijn via JOIN en FINAL naar de baan** in plaats van recht naar het veld.
- [ ] Beeldsnelheid op Joris' MacBook aflezen uit `/var/log/opengeo-flights.log` (`ms`, `ms95`, `hitches`, `air` in elke `mark`) na zijn volgende vlucht, en dan beslissen of de lucht op de grond lichter moet.
- [x] **De autopiloot daalt niet uit zichzelf naar de hoogtes van JOIN en FINAL** (2026-12-27): zie "De autopiloot vliegt naar de baan".
- [ ] Echte namen van aanvliegpunten: geen vrije wereldwijde lijst gevonden; niet diep gezocht.

## Gebakken steden na een haperende verbinding (2026-12-26)

- [x] **Eén afgebroken download kostte een gebakken stad, of alle 32** (2026-12-26)
  `scenery/boxes.json` en elk vak waren één kale `fetch`: lijst één keer afgebroken = 0 van 32 vakken die sessie, vak één keer mislukt = afgeschreven tot herladen. Nu via `fetchData` (4 keer in 5 s); een vak dat dan nog niet binnen is blijft van ons en wordt na 15 s, 30 s, 60 s, daarna elke 2 min opnieuw gevraagd zolang je in de buurt bent. Alleen een echt nee (404, geen JSON) schrijft het af. `npm run test:scenery` deel 4 (bij de review op de GPU nagelopen, alles goed): lijst 0 → 32; JFK met drie haperende vakken 2 → 4 staand. `fetchData` zet `answered` op de fout.
- [x] **Nederland stond er twee keer na één afgebroken PDOK-vraag** (2026-12-26). Nu 4 vragen, daarna is het land van de stroom en wordt PDOK die sessie niet meer gevraagd.
- [ ] **randomlander: `base.js` en `scenery.js` zijn veranderd** (achterwaarts compatibel: `error.answered`, `state().waiting`). Melden met `bot-msg` + `npm run check:vendor ../randomlander` (kon de review niet).
- [ ] Zolang ons eigen vak niet binnenkomt staat de stad plat (geen stroomgebouwen erin): bewust, anders twee keer bebouwd als het vak later komt.
- [ ] Stroomtegels gevraagd terwijl een vak nog "van ons" was houden een gat als dat vak daarna wordt afgeschreven (404), tot je weg- en terugvliegt. `buildingstream.js` moet reageren als `owned()` verandert.
## De grond is geen trampoline (2026-12-26)

- [x] **Tegen de grond vliegen beëindigt de vlucht** (2026-12-26)
  Een PC-24 die met 4.500 ft/min en 211 kt de baan in vloog kreeg 20 g, stuiterde en vloog door (A320, A380, Concorde idem). Nu `src/fly/crash.js`: daalsnelheid ≥ 10 m/s (2.000 ft/min) of grond die ≥ 20 m/s nadert (helling), na ≥ 10 m hoogte en ≥ 0,5 s in de lucht, stopt de vlucht; kaart met wat het toestel deed, één advies in de woorden van toetsenbord/duim/gamepad, en "Try again from <veld>" (focus, Enter volstaat) of "Choose another field". Landingen blijven: PC-24 tot 1.800 ft/min, beide Courchevel-landingen. Alleen met JSBSim, niet met `?fdm=simple`. Bij de review nagelopen: `npm run test:crash` en `npm run test:crash:page` (bureau en 844×390, 22/22) groen. Cijfers in `docs/flight-view.md`.
- [ ] `test:crash` en `test:crash:page` staan in `package.json`, nog niet in CI (`.github/`, wacht op Joris).
- [ ] Beëindigt de vlucht nog niet: van de baan af een helling in rollen, vleugeltip of motor op de grond, een gebouw, ander verkeer, water, en terrein raken vanaf minder dan 10 m hoogte.
- [ ] Een gamepad kan de knoppen op de kaart niet indrukken.
- [ ] Op een echte telefoon en op een GPU nakijken (schrijver en review: geen GPU vrij, alleen software).
- [x] Na een landing zeggen hoe hard die was: zie "Hoe de landing was" (2026-12-28).
- [ ] `fly.html`: titel, description en og-tekst zeggen nog "over the Alps".
## Zicht uit het weermodel (2026-12-26)

- [x] **Velden zonder station openden in mist die er niet was** (2026-12-26)
  Buiten Europa/VS krijgt 50–77 % van de velden met een baan ≥ 4600 ft het weer van Open-Meteo. Tegen 1000 METAR's op dezelfde minuut: model "< 5 km" op 132 plaatsen, daarvan 55 in het echt ≥ 10 km en 19 < 1 km; van 43 keer mist uit het model was het 5 keer mist. `modelVisibility()` in `weather.js` leest alles onder 8 km nu als 8 km; een station blijft ongemoeid. Bij de review nagemeten (400 velden): model < 5 km op 35, daarvan 23 helder en 0 mist; ook bij regen/sneeuw 6 van 9 helder, dus geen uitzondering voor neerslag. `npm run test:weather`; meting: `node scripts/measure-model-visibility.mjs [n] [world]`.
- [ ] **randomlander: `weather.js` is veranderd** (twee nieuwe exports, achterwaarts compatibel). `check:vendor` bij de review: alleen `weather.js` verouderd, de rest bij. Melden met `bot-msg` (kon de review niet).
- [ ] Meting herhalen op een zomermiddag (nu alleen winternacht/-ochtend UTC).
- [ ] Het model zegt ook "helder" boven echte nevel (142 van 1000). Alleen een station weet dat.
- [ ] Cusco (SPZO) uit de cockpit op de grond: geen luchtfoto onder de horizon, ook met `vis=40000` (gezien bij de review, 2026-12-26; niet door deze wijziging).
- [ ] Het weer is van nu, het beeld standaard een ochtend: nachtmist op een zonnige ochtend. Voor modelvelden het uur van het beeld opvragen?
## Verkeer bij het veld hiernaast (2026-12-26)

- [x] **Binnen 25 km van elk ander veld vloog niets** (2026-12-26)
  `terminal.js`: aankomers worden op 26 km overgenomen van de lucht (zelfde plek, hoogte, koers, snelheid), binnengeleid zoals `aerodrome.js` het doet, 3° naar de baan die de wind geeft, uitrollen en weg; vertrekkers rollen, klimmen, draaien en sluiten op 26 km aan op de grootcirkel. 90 s tussen landingen, tempo −8/+25 %, elke vlucht vooraf tegen alle geplande op dat veld gelegd (2,2 km / 220 m); wat niet past verdwijnt op 26 km zoals vroeger. Binnen 40 km om 10:00: Le Bourget 4 → 20, London City 9 → 20, Teterboro 5 → 13. Een dag CDG: 0 paren binnen 600 m. `node scripts/test-terminal.mjs` (loopt mee in `test:veld`), `node scripts/test-terminal-sky.mjs` in de pagina, `docs/terminal.md`. Alleen te zien met verkeer aan.
- [ ] Als de toren een veld overneemt (26 km) verdwijnen de toestellen van `terminal.js` daar en verschijnen die van de toren: één zichtbare wissel.
- [ ] Ze eindigen op de baan: geen taxiën of opstelplaatsen bij andere velden.
- [ ] Kruisende banen worden niet samen gebruikt: Schiphol bij westenwind is één baan en vliegt ~2/3 van de dienstregeling.
- [ ] De wind is die van waar jij bent, ook voor een veld 130 km verder.
- [ ] Geen terreinbewustzijn: 3° naar de baan wat er ook onder ligt.
- [ ] Niet op een echte videokaart bekeken (bij schrijver en review geen GPU, alleen software): één keer `node scripts/test-terminal-sky.mjs --shots <map>` op een GPU. 's Nachts hebben ze nu lichten (2026-12-28, zie boven). `test:paneel` hangt in software ("Runtime.evaluate zweeg"), op `main` net zo.
## Telefoon op zijn kant (2026-12-26)

- [x] **Instrumenten pasten niet op een telefoon** (2026-12-26)
  De regel voor smalle vensters (`max-width: 860px`) stond in `fly.css` ná de touch-regels en won op elke telefoon tot 860 px breed: op 844×390 liep het glas tot 583 px, snelheid onder "Brake ON", hoogte onder "Sound off", koersband onder de schermrand. Regel naar boven verplaatst, touch-glas met uitgeschreven breedte en hoogte, op een laag scherm vanaf 10 px: nu 10–306 px, niets onder een knop, cijfers 19 px. Bij de review voor/na gefotografeerd op 844×390 (LFLB, Sion, Lille 's nachts) en 1024×768: tablet-glas staat ~54 px lager, verder gelijk. `npm run test:sky` meet het.
- [x] **Startmenu op een telefoon in landschap** (2026-12-26)
  Onder 540 px hoogte twee kolommen (toestel en start links; regio's, dobbelstenen, zoekveld rechts), laadregel naast de kop. 844×390: zoekveld 472 → ~280 px, hele sheet in beeld. 360×640 staand: zoekveld 671 → 600 van 630 px.
- [ ] Het glas op een telefoon is klein: kleine tekst (N1, configuratie, bandcijfers) ~6–7 px, onleesbaar. Vraagt een eigen indeling voor telefoons.
- [ ] Zoekresultaten op een telefoon staan waarschijnlijk achter het toetsenbord; op een echt toestel nakijken.
- [ ] Op een echte iPhone en Android nakijken (alles alleen geëmuleerd); 568×320 scrolt het startmenu nog.
- [ ] Smalle desktop (800×600, muis): de hoogte-uitlezing staat onder de hoekkaart.
## Weten waar je bent (2026-12-26)

- [x] **Na een start of sprong een kaartje met veld, stad en land** (2026-12-26), verdwijnt na tien seconden. Op de kaart leesbare namen: hoogstens drie velden en vier plaatsen (groot: negen en negen), nooit over elkaar.

## Scherpe luchtfoto's in meer landen (2026-12-26)

- [x] **Wallonië, Tsjechië, Polen, Estland, Japan en zuidelijk Quebec** (2026-12-26). De scherpe dobbelsteen kiest nu eerst een land (weegt als de wortel van het aantal velden), dan een veld.
- [ ] Luxemburg: de fotodienst (`wmts1.geoportail.lu`) gaf op 26 december vanaf drie netwerken geen antwoord. Later opnieuw proberen.
- [ ] VS op de scherpe dobbelsteen: de grond is sinds 2026-12-28 meteen 1,9 m, de 60 cm wacht nog op NAIP (4 tot 51 s per tegel). Opnieuw afwegen.
- [ ] Korrel ("grijs stippenraster") in de oude lucht (`?air=0`), net onder een wolkenbasis. Gemeld door randomlander.
- [ ] `air` klimt alleen onder 22 ms per beeld, dus nooit op een scherm dat op 30 beelden/s vaststaat.

## Wolken van bovenaf en snelheid van de lucht (2026-12-26)

- [x] **Een wolkendek had van bovenaf geen vorm** (2026-12-26, vlucht van Joris vanaf LFAY, 5 km zicht onder OVC003)
  De nevel liep door tot 1500 m, ver boven het dek; hij stopt nu bij de wolkenbasis. De bovenkant heeft bulten en dalen (~200 m) met schaduw. Nevel onder een dek gloeit niet meer oranje, overdag geen sterren.
- [x] **Lucht te zwaar voor Joris' MacBook** (2026-12-26): randomlander mat daar 11 beelden/s met `air`. Hij zakt nu in ~6 s naar zijn lichtste stand (was bijna een minuut), onthoudt die voor de volgende vlucht, en `air.quality(0..1)` geeft een pagina een eigen plafond.
- [ ] Nameten op die MacBook: `__fly.sky.air.state.level` en het aantal beelden per seconde. Hier is geen videokaart.
- [ ] Zonder `air` krijgt de lucht bij lage zon nog niet dezelfde warme tint (vraag van randomlander).

## Bekende gebouwen (2026-12-26)

- [x] **De Eiffeltoren stond er niet** (2026-12-26, vlucht van Joris op ~800 m erlangs)
  De gebouwendata heeft hem als massief blok van 99 × 99 × 330 m, en verder weg als 9 m. Nu een vakwerkmodel uit de echte maten (`src/fly/eiffel.js`, geplaatst door `monuments.js`), 's avonds goud verlicht tot 23:45 en aan het begin van elk uur vijf minuten glinsterend. `?monuments=0` laat hem weg; `npm run test:eiffel`.
- [ ] Meer gebouwen met een eigen vorm (Arc de Triomphe, Sacré-Cœur, Atomium, Big Ben, ...): toevoegen aan `MONUMENTS`.
- [x] **Verder dan ~1,5 km verliezen gestreamde gebouwen hun hoogte** (2026-12-26): de skyline hieronder. De OSM-toren zelf blijft weg rond de Eiffeltoren (zelfde `owned` als de stroom).

## Skyline (2026-12-25)

- [x] **Torens op afstand waren dozen van 9 m** (2026-12-26)
  Voorbij 1,5 km heeft de Overture-tegel geen hoogtes. Gebouwen vanaf 20 m staan nu op hun echte hoogte tot 8 km (36 tegels; touch 5 km, 16), uit de zoom-14-tegels van OpenFreeMap die de stratenlaag al ophaalt (`skyline.js`, `skylinetiles.js`, `docs/skyline.md`). Verborgen per cel zodra de gebouwenstroom daar vol detail toont, niet in gebakken vakken of Nederland. `?skyline=0` zet het uit; `npm run test:skyline` (`-- --live`: São Paulo 9,2 MB en 7.888 torens, Gap 0,9 MB; nagelopen door review). randomlander kopieert `buildingstream.js` en de skyline-modules niet (`check:vendor`: alleen `facade.js`, ongewijzigd), dus geen drift.
  Review (2026-12-26): na rebase op #101 tekende de skyline de OSM-Eiffeltoren (18 delen tot 300 m) dwars door het vakwerk; nu dezelfde `owned` als de stroom (0 delen), en uit in Google-modus. Software-foto's São Paulo dag/nacht, Hongkong (heuvels), Parijs, Toronto: niets zweeft.
- [ ] **Skyline op een GPU en een tablet bekijken**: de gehuurde GPU was er niet, alleen in software gefotografeerd. De overgang op 1,5 km in de vlucht en de frametijd zijn niet bekeken.
- [ ] Hoogtesprong op 1,5 km bij gebouwen met alleen `building:levels`: OpenMapTiles rekent 3,66 m per verdieping, Overture 3 m + 1,5. Eén regel kiezen.
- [ ] OSM-fouten zijn nu van ver te zien: twee footprints van 512 en 502 m in São Paulo (23,539° Z 46,703° W). In OSM rechtzetten, of een lijst met uitzonderingen.
- [ ] Torens voorbij 8 km (en vanaf kruishoogte) ontbreken nog; vraagt een grovere bron.
- [ ] `npm run test:skyline` in de `build`-job van CI (`.github/`, wacht op Joris).

## Bomen, overal (2026-12-25)

- [x] **Buiten de gebakken vakken stond er geen boom** (2026-12-25)
  Bossen (`landcover` wood) en parken (3 op 10) uit dezelfde OpenFreeMap z13-tegel als de lantaarns en de wegen, op een rooster van 42 m (touch 60 m), in een worker (`treetiles.js`). `treestream.js` plant alleen de vakjes binnen 1,6 km (touch 0,9 km), dichtstbij eerst, via `plantSpots` in `trees.js`, en laat los wat achter raakt. Niets boven 2.500 m, in een gebakken vak, in water, gebouw, op weg of spoor, of op/naast/voor een baan (ook gras). 's Nachts donker. `?trees=0`; `npm run test:trees`; `docs/trees.md`. Review (2026-12-26): rebase op main; build, alle node-tests en `test:trees -- --live` groen (Rio 6.256, Schiphol 4); `test:google`, `test:scenery`, `test:startbaan`, `test:bakens` groen; `test:sky` groen (lokaal, "Alles goed"). `test:paneel` zweeg, op `main` net zo; `test:beton` niet gedraaid (poortslot bezet, hangt op `main` ook). Foto's (GPU bezet, software-rendering): Igls-helling 975 bomen op de grond, niets zwevend; EDDF 77, banen vrij; LFLB 0 gestroomd, gebakken bos plant (773 van 7.298 na 45 s).
  Tweede review (2026-12-26): na rebase op #101–#104 kregen de bomen het Eiffeltoren-vak niet mee (Parijs is geen gebakken vak, het Champ de Mars is park); nu dezelfde `owned` als de gebouwenstroom en de skyline, monumenten inbegrepen.
  Derde review (2026-12-27): rebase op #118–#122 (bomen nu in `dressTowns`, naast de auto's); build, alle node-tests uit CI, `test:fdm`, `test:trees` (ook `--live`: Rio 6.256, Schiphol 4) groen; browser (software-rendering): `test:sky`, `test:google`, `test:scenery`, `test:startbaan`, `test:bakens`, `test:paneel` groen; `test:beton` alle checks ok maar hangt bij de foto, op `main` precies zo.
- [ ] **randomlander: `trees.js` heeft er een export bij** (`plantSpots`, achterwaarts compatibel). `check:vendor` (2026-12-26): alleen `src/vendor/opengeo/trees.js` verouderd. Nog melden met `bot-msg` (kon de review niet, geen sudo).
- [ ] Bomen op een echte tablet meten (plafond 1.600); langste plantplak op desktop 12–86 ms bij de eerste boom op een nieuwe terreintegel.
- [ ] Gebakken bossen 's nachts nakijken: `scenery.js` geeft `plantTrees` geen kleur mee, de stroom dimt wel.
- [ ] Sprites lichter dan donker regenwoud, 42 m is geen gesloten kronendak: kleur per klimaat en dichtheid dichtbij. Joris moet kijken (Manaus, `lat=-3.03&lon=-59.99&alt=250&hdg=90`).
- [x] Alleen gemapte bossen: tuinwijken en houtwallen krijgen niets. (2026-12-28: gemeten kroonhoogte, zie bovenaan.)
- [ ] `npm run test:trees` in de `build`-job van CI (`.github/`, wacht op Joris).
- [ ] Op een echte GPU fotograferen (bij de review alleen software-rendering beschikbaar; Manaus en Innsbruck bij dag met en zonder `?trees=0`).
- [ ] **Zwevende bomen bij Igls** (tweede review, 2026-12-26, software-rendering): `lat=47.235&lon=11.40&alt=1300&hdg=180` → 540 van 727 bomen geklemd op 1.480 m terwijl `globe.getHeight` daar ~900 m geeft; rechtsboven staan sparren in de lucht. Met `?trees=0` is dezelfde scène ook kapot (geen grond te zien, gebouwen zweven), dus de oorzaak zit waarschijnlijk in het terrein daar, maar de bomen maken het zichtbaar. Zwarte Woud (`lat=47.95&lon=8.0&alt=1500`): 470 op de grond, ~40 zo'n 50 m erboven; Manaus: op de grond. De stroom klemt met precies dezelfde `plantSpots`/`CLAMP_TO_GROUND` als de gebakken bossen die al live staan, en zonder bomen zweefde daar ook de rest: software-rendering. Joris kijkt na livegang op een echt toestel (Igls, Zwarte Woud); zweven ze daar wel, dan de stroom standaard uit.

## Luchtfoto na een storing (2026-12-25)

- [x] **De grond en de kaart kwamen niet terug na een storing van de beeldserver** (2026-12-25)
  Cesium vraagt een beeldtegel één keer; mislukt die, dan bleef dat stuk grond kaal of wazig, en de kaart in de hoek zwart tot herladen. Nu `src/fly/imageryretry.js` op de basislaag: één proefvraag na 1, 2, 4, 8, 15, daarna elke 30 s; bij het eerste antwoord herlaadt de laag via Cesiums eigen `_reload` (geen flits). Kaart: mislukte tegel na 5–30 s opnieuw. Nairobi, EOX 20 s geblokkeerd: voor 88 tegels blijvend mislukt, na 0 mislukt, 88 op de grond, 1 herlading, 4–5 proefvragen (nagelopen door review; tweede review na rebase op #94: 12 mislukt → 0, 88 op de grond, 1 herlading, kaart 12 → 61 kleuren). `npm run test:beeld`, `npm run test:beeld:sky`.
- [ ] **randomlander: `minimap.js` is veranderd** (achterwaarts compatibel). Melden + `npm run check:vendor ../randomlander`.
- [ ] `test:beeld` in de `build`-job en `test:beeld:sky` in de `sky`-job van CI (`.github/`, wacht op Joris). Alleen de tweede merkt het als een Cesium-upgrade `_reload` weghaalt.
- [ ] Storing midden in de vlucht niet in de pagina gemeten (alleen bij de start en in de node-test).
- [ ] `test:beton` blijft op de gehuurde GPU hangen ("Runtime.evaluate zweeg"), op `main` net zo (2026-12-26): de GPU-omgeving, niet deze wijziging. Herladen na een storing niet op een tablet gemeten.
- [ ] Nationale luchtfotolagen vragen ook maar één keer; daar is een 404 "niet ons land", dus eerst de HTTP-status nodig.
- [x] Zes velden zetten het toestel ver van het veld (2026-12-28): vijf opgelost, zie "Velden met hun baan op de verkeerde plek"; 3LA8 (8 km, punt fout) staat nog open.
  (2026-12-26, tegen OSM nagekeken door de schrijver van de PDOK/vakken-wijziging, niet door de review) Het zijn er ~20, en "wantrouw de lijn" klopt maar voor de helft: lijn goed, punt fout bij SASQ, 3LA8, 01OL, GQPT, US-1131, 64NC, PABA, ZYHB, 45CN, NV11, YEMJ; punt goed, lijn fout bij YKDD, OG14, ZMDZ, 0IN4, TE37, TA52, UB16; OSM heeft niets bij 19NY, 89VA, EGAH, SVFU, UT26, 04OR, 5H3, YDDY, WY70, YSEA. Dus per veld: `build-runway-fixes.mjs` ook rond het veldpunt laten zoeken, geen regel in `runwayLine`.

## Velden met hun baan op de verkeerde plek (2026-12-28)

- [x] **Vijf velden zetten je tot 5.010 km van het veld neer** (2026-12-28)
  Een baan van de juiste lengte op de verkeerde plek kwam door elke controle van `runwayLine`: YKDD (minteken weg, op zee bij Taiwan), SASQ (baan van een ander veld, 1.348 km), 19NY (een graad, 82 km), 89VA (34 km), EGAH (21 km). Nu in `fromIndexRow`: baanmidden > 10 km van het veldpunt = einden fout; een verloren teken of hele graad wordt hersteld als het midden dan binnen 1,5 km komt (YKDD, 19NY houden hun ingemeten lijn), anders legt regel 0 hem uit rond het veldpunt. OSM-fix alleen bij het veld. Review: op `main` 16 van de 18 controles fout, op de tak "Alles klopt"; starts > 10 km van het veld 5 → 0, geen andere baan verschoven. `npm run test:approach` ("Ver van het veld").
- [ ] **Joris kijkt**: `?start=YKDD`, `?start=19NY`, `?start=SASQ`: sta je op het veld?
- [ ] **randomlander: `airports.js` veranderd** (zelfde vorm, vijf velden andere einden). Melden met `bot-msg` + `npm run check:vendor ../randomlander`.
- [ ] Nog over: 3LA8 (8 km, veldpunt fout, baan goed) en de punt-fout-velden uit de lijst hierboven; per veld via `build-runway-fixes.mjs`. `windsocks.json` niet herbouwd voor deze vijf (`windsock.js` had al een eigen grens).

## Kleuren van de maatschappijen (2026-12-25)

- [x] **Verkeer op het veld in de kleuren van zijn maatschappij** (2026-12-25)
  `livery.js`: romp, staart, motoren en buik voor 168 maatschappijen (84 % van de vluchten, was 0; Heathrow 97 %, Barcelona 99 %, Nairobi 74 %), in de browser overgeschilderd uit `liners/0.glb`, geen extra download. Onbekende maatschappijen en lichte toestellen houden de acht oude schema's. 26 maatschappijen stonden in `routes.json` onder een opgeheven naamgenoot (Vueling = "Formosa Airlines", Gol = "City Connexion"; 7 % van de vluchten): rechtgezet in `build-routes.mjs` en in de tabel (alleen die 26 rijen verschillen, nagelopen). `node scripts/test-liveries.mjs` (loopt mee in `test:traffic`). Bij de review: KLM kreeg een witte staart (is blauw) en Aer Lingus een groene romp (is wit), rechtgezet; in de pagina op Schiphol 20 van 22 toestellen uit een overgeschilderd model, van dichtbij gefotografeerd. `routes.json` en `livery.js` zitten niet in wat randomlander kopieert.
- [ ] Kleuren en callsigns komen uit het geheugen, niet uit een bron: nalopen wie er vaak vliegt en fout staat. Eén regel per maatschappij in `livery.js`.
- [ ] Verkeer in de lucht (`traffic.js`) is nog één plat model met een hash-kleur; kan dezelfde tabel gebruiken.
- [ ] Geen limiet op het aantal overgeschilderde modellen (312 kB per schema, hoogstens 131).
- [ ] Keuze voor Joris: verkeer in de lucht standaard aan? De reden om het uit te laten (1 MB routetabel) geldt niet meer, de toren haalt hem toch al op.
- [x] Bij andere velden dan het dichtstbijzijnde vliegt niets binnen 25 km (Heathrow gezien vanaf London City is leeg). (2026-12-26, zie "Verkeer bij het veld hiernaast")
- [x] Luchtverkeer vliegt 460 kt op elke hoogte; onder 10.000 ft hoort 250 kt. (2026-12-28, zie bovenaan)
## Gat in de grond onder een laag dek (2026-12-25)

- [x] **Huizen zweefden in een gat vlak onder de wolken** (2026-12-25, vlucht van Joris vanaf LFPB, bij Villacoublay)
  `sky.js` noemde 30 m onder de basis al "in de wolk": 60 m zicht, en Cesium gooit dan alle tegels voorbij ~200 m weg, terwijl `air.js` terecht heldere lucht tekende. De getekende wolk beslist nu zelf, en in de wolk blijft de grond geladen voor het moment dat je eruit zakt.
- [x] **Pauze kon het beeld stoppen** (2026-12-25): veldverkeer zonder eerste stap had geen positie (NaN).
- [x] Zonder `air` (`?air=0`, of een toestel zonder WebGL2) verdween de grond in de wolk ook (2026-12-26).

## Sturen op de grond met de duim (2026-12-25)

- [x] **Op een telefoon of tablet stuurde niets op de grond** (2026-12-25)
  Het neuswiel luisterde alleen naar Q/E, een gamepad en de roerknoppen in de strip, en die strip is op touch verborgen. Nu is de zijwaartse uitslag van de duimstick op de grond een stuurwiel (`groundSteer` in `src/fly/controls.js`): vol tot 25 kt grondsnelheid, uitdovend tot 0 bij 50 kt, dode zone een tiende van de stick (~48 px), en alleen als de sleep meer zijwaarts dan omlaag is, zodat de start binnen 0,3 m van de baanas blijft. Tilt stuurt bewust niet. De standregel noemt op touch geen X-toets meer. `npm run test:stuur` (vier toestellen, in Node). Review 2026-12-27, na rebase op main (gras, wielen): `test:stuur` in het model opnieuw goed (PC-24 491°, A380 97° in 12 s vol duim; start binnen 0,2 m van zonder duim); in een echte browser niet nagemeten.
- [ ] Op een echte telefoon en tablet proberen: dode zone en de grens 25/50 kt zijn alleen in het model en met touch-emulatie afgesteld.
- [ ] `test:stuur` in CI (`.github/`, wacht op Joris), en een controle van de bedrading in `sky-check.mjs` (duim opzij op de grond → koers verandert).
- [ ] Geen Taxi- of ATC-knop op touch: nu de duim stuurt, is de taxiroute daar de volgende stap.
- [ ] Startmenu: de laadregel blijft op "Surveying the airfields against the terrain…" staan zolang het menu open is, terwijl alles geladen is.
- [x] Bovenbalk op touch (2027-01-01): zie "Regels op het glas door elkaar".

## Wegen op de grond (2026-12-25)

- [x] **Buiten de luchtfotolanden stond er niets tussen de gebouwen** (2026-12-25)
  Sentinel-2 is 10 m per pixel, een straat 6 m. De wegen worden nu uit OpenStreetMap (OpenFreeMap-vectortegels, zoom 13) op een doorzichtige imagery-laag geschilderd, direct boven Sentinel en onder elke nationale luchtfoto (`src/fly/roadtiles.js`, `roaddrape.js`). Echte breedtes, asfaltgrijs, onverhard in grondkleur. `?roads=0` zet het uit; `npm run test:roads`. Bij de review: de credit staat nu in `main.js` naast die van de lantaarns, niet in het gevendorde `providers.js` (dus geen drift voor randomlander). Gefotografeerd met en zonder wegen: Lagos, Nairobi dag/nacht, Kathmandu, HKJK op de baan, EHAM (geen wegen, onder de luchtfoto).
- [ ] **Wegen op een tablet meten**: 60–150 canvassen van 1 MB in een stadsbeeld. Het decoderen gebeurt sinds 2026-12-28 in een worker.
- [ ] **Zicht van ~10 km uit het weermodel maakt de grond op 300 m wit** (Lagos, Nairobi; met `?vis=40000` een gewone dag). Klopt de Open-Meteo-waarde? Vergeleken (2026-12-26): onder 8 km wordt het model nu als 8 km gelezen; hoe 8–10 km op 300 m eruitziet nog op de GPU bekijken.
- [ ] `UNCOVERED` in `roadtiles.js` is met de hand gemaakt (buitenlandse hoeken van de luchtfotovakken). Ontbrekende grensstreek = geen wegen daar; aanvullen als het opvalt.
- [ ] Wegen en lantaarns lezen dezelfde z13-tegel twee keer in (twee decoderingen); `lookahead.js` laat de wegenlaag ook vooruit schilderen, wat alleen de tegel-cache nut heeft. Eén gedeelde lader scheelt beide.
- [ ] `npm run test:roads` nog niet in de `build`-job van CI (`.github/`, wacht op Joris).

## Straten op de grond (2026-12-25)

- [x] **Straten en spoor geschilderd op de Sentinel-grond, overal** (2026-12-25)
  OSM-wegen uit OpenFreeMap-vectortegels (zoom 14) als beeldlaag direct boven de basis en onder elke nationale luchtfoto (`groundpaint.js`, `groundpaintlayer.js`, `docs/streets.md`). Niveau 14–16; binnen de rechthoek van een nationale laag tot 15; niets in drie zekere vakken (Frankrijk, VS). 30–50 MB textuur waar het zichtbaar is, 0 MB in Chambéry en op JFK. `?roads=0` zet het uit. `npm run test:groundpaint` (nagelopen door review, voor/na gefotografeerd bij Coimbatore en Kathmandu, dag en nacht).
- [ ] Op een echte tablet meten wat de laag kost (30–50 MB gemeten op een desktop-venster).
- [ ] Zelfde tegels: bosranden en landgebruik erbij schilderen. (Rivieren en meren niet meer nodig: het watermasker van het terrein heeft ze al op ~5 m per pixel, 2026-12-27.)
- [ ] Kleur van onverharde wegen en paden (`track`) beoordelen: Joris moet kijken, bv. London City vanuit het oosten.
- [ ] `npm run test:groundpaint` in de `build`-job van CI (`.github/`, wacht op Joris).
## Snelheid (2026-12-25)

- [x] **Bomen planten bevroor de pagina** (2026-12-25)
  Elk gebakken vak plantte tot 7.000 bomen in één lus; elke boom vraagt bij het toevoegen de terreinhoogte. Nu in plakjes van 4–12 ms, dichtstbij eerst (`inSlices` in `trees.js`), zelfde bomen op dezelfde plek. Nagemeten bij de review (GPU, LFLB, vakken weg en terug): langste taak 1,65–1,68 s → 0,68–1,15 s, langste bomenplak ≤ 48 ms, bomen 0,5–0,6 s in totaal. De overgebleven lange taak is niet van de bomen. `scenery.state()` geeft `trees`, `treesWanted`, `treeSlices`, `treeSliceMs`, `treeMs`.
- [ ] **randomlander: `trees.js` en `scenery.js` zijn veranderd.** `plantTrees().planted` is nu een getter die oploopt, `total` is het eindgetal. Melden (`bot-msg`) + `npm run check:vendor ../randomlander`, nog niet gedaan.
- [ ] Wat is de lange taak van 0,7–1,2 s die na het laden van een vak overblijft? (gebouwen bouwen, shaders?) Meten met de profiler.
- [ ] Op een echte tablet meten (budget daar 1.200 bomen per vak): niet gedaan, geen apparaat.
- [ ] `airports/index.json` is 4,2 MB (1,5 MB gzip) bij elke start en wordt op de hoofddraad geparsed. Klein bestand voor het startmenu, volledige index pas bij zoeken.
- [ ] `docs/flight-view.md`: de meting van de bomen staat er nog niet in (alleen in het commentaar in `trees.js`).
- [ ] `npm run test:google` faalde 2 van 3 keer op de GPU (melding "No key" niet binnen 10 s gezien), slaagt in software en op `main`; waarschijnlijk tijdsgevoelig (wachtte op een trage start), niet door de bomen.
## Eerste minuut (2026-12-25)

- [x] **De eerste start stap voor stap** (2026-12-25)
  De enige uitleg was één melding van 2,2 s die op een aanraakscherm de toetsen B en W noemde. Nu één regel die blijft tot de stap gedaan is (rem, gas, roteren, wielen), in de woorden van toetsenbord, duim of gamepad, met de knop omrand. `src/fly/coach.js`, `npm run test:coach`. Eén keer per browser; `?coach=1` forceert, `?coach=0` nooit. `shot.mjs` zet `coach=0`. Bij de review: in de browser nagelopen (rem los → gas → roteren, rem terug → stap 1), gefotografeerd bij LFLB en LSGS overdag, LFLB en LFLY 's nachts.
- [ ] `test:coach` staat in `package.json`, nog niet in CI (`.github/`).
- [ ] Coach op een echte telefoon en tablet proberen; alleen met aanraak-emulatie getest. Gamepad-tekst niet met een gamepad geprobeerd. Op touch wordt bij "gas" niets omrand (de schuif heeft geen `data-action`).
- [ ] "Request take-off Y", "Map off (N)": toetsnamen op een aanraakscherm. De coach noemt de toren niet.
- [ ] "no observation through (HTTP 404)" is geen tekst voor een bezoeker.
## Eigen databestanden na een haperende verbinding (2026-12-25)

- [x] **Eén weggevallen verzoek kostte de vlucht haar velden** (2026-12-25)
  `airports/index.json`, de zestien gebakken velden en `routes.json` werden één keer gevraagd; de index bewaarde een mislukte poging voor de rest van de pagina. Nu `fetchData` in `src/base.js`: opnieuw na 0,4, 1,2 en 3,6 s bij een verbroken verbinding of 408/429/5xx; een 404 of niet-JSON is een antwoord. `loadAirports` vergeet een mislukking, de achtergrondlading blijft proberen (30 s, 60 s, daarna elke 2 min), `routes.json` na een minuut opnieuw ("No traffic data" wordt maar één keer gemeld, bij de review). `npm run test:data`.
- [ ] **randomlander: `base.js` en `airports.js` samen meenemen** (`airports.js` importeert nu `fetchData` uit `base.js`; beide staan in vendor-sync). Melden + `npm run check:vendor ../randomlander`.
- [ ] `test:data` ook in de `build`-job van CI (`.github/`, wacht op Joris).
- [x] `jsbsim.js`: XML via `fetchData`, lader opnieuw proberen (2026-12-26, zie "Vluchtmodel na een haperende verbinding").
- [ ] `?to=EDDF` verliest het plan stil als de index vier keer mislukt.
- [x] Wat ziet een bezoeker als EOX (Sentinel-2) plat ligt? Gemeten en verholpen (2026-12-25), zie "Luchtfoto na een storing".

## Opstarten (2026-12-25)

- [x] **De opstart haalde 3 MB terrein voor zestien verre velden** (2026-12-25)
  `main.js` mat elk gebakken veld bij het laden tegen het fijnste terrein, ook voor wie op Schiphol begint. Nu: Chambéry en Courchevel bij het laden, de velden binnen 80 km van de start vóór de vlucht, het doel van een sprong vóór het toestel neergezet wordt, de rest vanaf 80 km. Bij de review nagemeten (headless, 40 s, schoon profiel): EHAM 4,73 → 3,06 MB terrein, KTEX 8,61 → 6,95 MB, LFLB gelijk. sky-check controleert dat een start op Chambéry niets in Amerika bouwt en dat een sprong naar Telluride het veld meet en het toestel op de baanas zet (0,0 m). Gefotografeerd KTEX dag/nacht, LFLJ, LSGG nacht, KJAC: op de baan, niets zweeft.
- [x] **Vluchtmodel wordt opgehaald zodra de pagina opent** (2026-12-25)
  JSBSim-lader, wasm (488 KB) en toestel-XML kwamen pas na de keuze in het menu, drie verzoeken na elkaar. Nu bij het openen (`warmFdm` in `jsbsim.js`); een start op ident haalt de wereldindex meteen. Volgens de auteur klik → vliegen 1,10 → 0,18 s bij 8 Mbit/s. sky-check controleert dat de wasm binnen is terwijl het menu openstaat en dat lader, wasm en `pc24.xml` elk één keer komen (bij de review, na rebase op main: goed; alle CI-tests groen; gefotografeerd LFLJ dag, EHAM met `aircraft=a380` 's nachts, LFLB nacht: toestel op de baan, JSBSim loopt). Kost wie het menu opent en weggaat 0,5 MB. Getallen nog in `docs/flight-view.md`; een ander toestel kiezen in het menu niet doorgeklikt.
- [ ] **Wiebelende browsertests**: "de overtrekhoorn klinkt erbovenuit" (drempel +0,42 dB, gemeten +0,3…+0,7 op main én tak) en `test:google` "melding nooit op het scherm" (weermelding overschrijft hem; faalde ook op main).
- [x] **De sterrenhemel wordt pas bij schemer opgehaald** (2026-12-26)
  Cesium haalde bij elke start zes JPEG's van 1024² op (868 kB, 25 MB textuur), ook op de standaardochtend: de eerste beelden komen vóór de eerste `sky.update`, die hem overdag verbergt. Nu zet `scene.js` zes zwarte pixels in de plaats (`holdStars` in `sky.js`) en laat `sky.update` de echte los onder +4° zon (`starsOut` in `sun.js`); ophalen gebeurt zodra de hemel getoond wordt (+2°, eerste lamp). Bij de review (software, geen GPU vrij): `test:sky` overdag 0 bestanden, om middernacht alle zes. Niet op een echte GPU gefotografeerd.
- [ ] `test:beton` loopt in software (geen GPU) vast na "17 shaders" (`Runtime.evaluate zweeg`), op `main` precies zo (2026-12-26): op een echte GPU nakijken.
- [ ] randomlander: `scene.js`, `sky.js` en `sun.js` veranderd voor de sterrenhemel (`scene.js` importeert nu `holdStars` uit `sky.js`): melden + `npm run check:vendor ../randomlander`.
- [ ] **Volgende kandidaten voor snelheid**: `airports/index.json` (1,5 MB gzip, ~145 ms parsen) in tegels; een kleinere Cesium-build is een keuze voor Joris.
- [ ] De opstart op Joris' tablet meten (Network, filter `.terrain`, `?start=EHAM`).
## Laatste twee minuten (2026-12-25)

- [x] **Gebakken steden zweefden** (2026-12-27)
  Gebakken vakken kregen één hoogte-offset voor de hele wereld (die van het startveld): start bij Chambéry en heel Los Angeles hing 85 m in de lucht. Elk vak meet nu zijn eigen offset (mediaan over 9 gebouwen, na 8 s zonder antwoord de oude), muren 4 m de grond in. Gebakken bossen 's nachts donker, ook de bomen die na het laden nog geplant worden. Zwakke sterren verdwijnen in een nog lichte schemerlucht. `npm run test:footing` (bij de review: LA 0 % zwevend, was 100 %). Bij de review eruit: het fijnere rooster en de eigen exacte hoogtes voor gestreamde huizen (main deed dat al in #121), en `shot:final`. Tweede review (2026-12-27): op main met #98/#99 gezet; gebakken bomen worden 's nachts even donker als de gestreamde bomen van #98 (1 − 0,88 × nacht). `test:footing` opnieuw: LA, Chambéry, Courchevel geslaagd.
- [ ] **randomlander: `scenery.js` is veranderd** (eigen offset per vak, bomen 's nachts donker); `npm run check:vendor ../randomlander` draaien en melden met `bot-msg`, nog niet gedaan.
- [ ] `test:footing` staat in `package.json`, nog niet in CI (`.github/`, wacht op Joris).
- [ ] **Schemering: de lucht is niet lichter dan de grond** (zon −4°, 2 nm: lucht 50–56/255, grond 35–68; bij KJAC en LOWI is de grond lichter).
- [x] **Taxibaanlampen als een tapijt blauwe schijven** (2026-12-28)
  Een blauwe randlamp was op 1 km 7,2 px, even groot als de baanrandlamp (7,0 px), tot 4,6 km ondoorzichtig en in de schemering op volle maat. Nu `taxiLamp()` in `nightscape.js`: binnen 100 m als voorheen, tot 1,2 km naar 0,6 van de maat, vervagen vanaf 800 m, in de schemering kleiner met `DAY_SIZE` zoals de baanlampen; mist snijdt als voorheen. Taxibanen gedeeld door baan op het scherm: EHAM 0,5 NM 14,8 → 2,4; LFMN 9,1 → 1,3; LFLB 1,9 → 0,24 (`node scripts/measure-taxilamps.mjs`, `docs/flight-view.md`). Review 2026-12-28: de lampen bleven in een echte, langzame schemering zo zwak en klein als ze gelegd waren (vergeleken met het vorige beeld in plaats van met het laatst getekende); opgelost, `test:night` speelt zo'n schemering af. Browsertests aan CI gelaten.
- [ ] **Joris kijkt**: `?start=EHAM&time=22:30`, `?start=LFMN&time=22:30`: baan helder, taxibanen dunne blauwe lijnen, naast je bij het taxiën even groot als voorheen? Te zwak: `TAXI_FAR_SCALE` / `TAXI_DIM_FROM_M` in `nightscape.js`.
- [ ] **randomlander: `nightscape.js` is veranderd** (importeert nu ook `DAY_SIZE`, `DUSK_BEND` uit `runwaylamps.js`; hun kopie heeft die al). Melden met `bot-msg` + `npm run check:vendor ../randomlander`.
- [ ] **Zee met een herhaald ruitpatroon** op 2 nm (Calvi, Nice): `water.js`.

## Licht 's nachts, overal (2026-12-25)

- [x] **Straten, ramen en taxibanen ook buiten de 44 gebakken velden** (2026-12-25)
  Ramen op de gestreamde Overture-gebouwen (zelfde regel als de gebakken steden, `windowspots.js`; max 1.800/500 per tegel, telefoon 500/120, pas na zonsondergang). Straatlantaarns om de 40 m langs minor…motorway in bebouwd landgebruik uit OpenFreeMap z13-tegels (30–181 kB per tegel, 2,8 km rond het toestel, max 8×4.000, worker, niet boven 3.000 m, `?streets=0`; bij een gebakken veld niet binnen 50 m van een gemapte lantaarn). Elk veld zonder bestand krijgt blauwe randen, groene hartlijn en mastlicht uit de OSM-verharding die `osmpaving.js` al ophaalt (`nightfield.js`). LFLY 23:00: 680 randlampen, 18 masten, ~11.500 lantaarns. Bij de review: de lantaarns stonden op een raster van ~300 m en zouden op een helling zweven of in de grond zakken; nu wordt de grond bij elke lantaarn zelf gevraagd, zoals `nightground.js`. Gefotografeerd voor/na bij LFLY, Lausanne (helling), Chambéry, overdag LFLY. `npm run test:streets`.
- [ ] **randomlander: `nightfield.js` en `windowspots.js` meenemen** — de gepubliceerde `nightscape.js` en `scenery.js` importeren ze nu; ze staan in vendor-sync. `npm run check:vendor ../randomlander` draaien en randomlander melden (`bot-msg`), nog niet gedaan.
- [x] **Auto's op de gestreamde wegen** (2026-12-26, `cars.js`, `cartiles.js`, `?cars=0`). Niet gemeten op een echte videokaart.
- [ ] **Straatlantaarns en ramen op een tablet meten** — tot ~35k extra punten 's nachts op desktop, niet op echte hardware gemeten.
- [x] **Landingslicht op de baan** (2026-12-28): zie "Eigen landingslicht op de baan" bovenaan.

## Startmenu (2026-12-25)

- [x] **Startmenu in het midden en heel op een telefoon** (2026-12-25)
  Elk sheet stond op schermen breder dan ~730 px tegen de linkerrand: de grid-track is zo breed als het scherm, dus `place-content` centreerde niets. Nu `justify-self: center` (1280×800: links/rechts 24/576 → 300/300 px; ATC 260/340 → 300/300). Op een telefoon van 390×844 begon het zoekveld onder de vouw; nu kaarten twee per rij, dobbelstenen naast elkaar, het sheet krijgt de hele hoogte: zoekveld eindigt op 643 van 828 px. Zoekvelden 16 px op touch tegen de iOS-zoom. `npm run test:sky` controleert beide (nagelopen door review, voor/na gefotografeerd op 5 schermmaten).
- [x] **Startmenu op een telefoon in landschap** (2026-12-26): zie "Telefoon op zijn kant" hierboven.
- [x] **Startmenu toegankelijk maken** (2026-12-30): zie "Startmenu met het toetsenbord" bovenaan.
- [ ] Zoekveld-zoom op een echte iPhone nakijken (16 px op `pointer: coarse`).
- [ ] Het Flight plan-sheet is maar 358 px breed ("No / waypoints / yet." op drie regels); was al zo vóór deze wijziging.

## Zoeken (2026-12-25)

- [x] **Zoekveld vindt een veld op stad en IATA-code** (2026-12-25)
  Zocht alleen op ICAO en officiële naam: "jfk", "cdg" en "lukla" gaven niets, en een lege lijst zei niets. Nu `public/airports/names.json` (OurAirports, publiek domein; `npm run build:names`): IATA, plaats, tot vier andere namen; 575 kB, ~208 kB gzip, pas opgehaald als een zoekveld wordt aangeraakt. Exacte ident blijft eerste treffer (alle `searchAirports(ident, 1)`-opvragingen in `main.js`). Geen treffer zegt wat wel werkt. `npm run test:search` (79 controles), drie controles in `test:sky`. Bij de review nagelopen: "new york" → KJFK, "jfk" → KJFK, "lukla" → VNLK, "paris" → LFPG.
  2026-12-27 opnieuw op main gezet en nagelopen: zoekvelden in `main.js` vangen een mislukte index weer af (`.catch`), `test:sky` heeft zowel de vluchtmodel- als de zoekcontroles; `names.json` past nog op de index van #121 (geen verweesde idents). Build, alle CI-tests en `test:search` groen.
- [ ] `test:search` staat in `package.json`, nog niet in CI (`.github/`).
- [ ] **randomlander melden**: `airports.js` gewijzigd (nieuwe optionele exports, zonder `names.json` hetzelfde gedrag) en `names.json` staat in vendor-sync. `npm run check:vendor ../randomlander` draaien.
- [ ] `names.json` opnieuw bouwen bij elke herbouw van de index (`npm run build:names`).
- [ ] "paris" zet Châlons Vatry ("Paris-Châlons", lange baan) op twee, boven Orly.
- [ ] Een plaats die geen veldplaats is ("st moritz" → Samedan) vindt niets: plaatsnamenlijst (Natural Earth) → dichtstbijzijnde velden. Landnaam via `Intl.DisplayNames`. Pijltjestoetsen door de treffers.

## Terrein na een storing (2026-12-25)

- [x] **De grond onder het vliegtuig komt terug na een weggevallen verbinding** (2026-12-25)
  `terrain.js` stopte na vijf mislukte vakken met vragen, en vijf mislukkingen duurden een tiende seconde. Nu opnieuw na 0,5 s, verdubbeld tot 30 s, nooit opgegeven; een aanvraag zonder antwoord houdt de volgende na 30 s niet meer tegen; een laat antwoord (goed of fout) verdringt geen nieuwer vak. Gemeten met de terreinserver 64 s geblokkeerd (48,3 N 6,0 O, 1350 m, 280 kt): voor, vak 83 s en 33 km later nog weg; na, binnen 31 s terug. `npm run test:terrein` (nagelopen door review).
- [ ] **randomlander: `terrain.js` is veranderd** (achterwaarts compatibel: optionele `sample`/`now`, getter `failures`, exports `retryAfterMs`/`STALL_MS`). Melden + `npm run check:vendor ../randomlander`.
- [ ] `test:terrein` ook in de `build`-job van CI (`.github/`, wacht op Joris).
- [ ] **Terugval zonder vak in Google-modus niet gemeten** (geen sleutel lokaal): daar blijft tijdens een storing de laatste hoogte staan.

## Geluid (2026-12-24)

- [x] **Opgenomen cockpitgeluiden** (2026-12-24)
  Acht gegenereerde geluiden (ChatGPT, bewerkt — geen echte opnames, zie ATTRIBUTION.md) in `public/sounds`, 2,36 MB, pas opgehaald als het geluid aan gaat. Cockpit altijd, wind op KIAS² × dichtheid, regen alleen bij regen en in beweging, naden op grondsnelheid, touchdown naar daalsnelheid, reverse zolang de buckets uit zijn, gear en flaps zolang ze echt bewegen. De motor blijft synthetisch; wat niet laadt valt terug op het oude geluid. PC-24 geen reverse, Concorde geen flaps. Gemeten in sky-check: wind −0,8 dB en naden +0,7 dB t.o.v. wat ze vervangen, piek na de begrenzer 0,81 (nagelopen door review, 2026-12-24).
- [ ] Op een echte iPad (Safari) één keer geluid aanzetten en luisteren: laden, lussen zonder tik, niveaus. ~40 MB gedecodeerd — mono halveert dat als het krap is. Gemengd op meting, niet op het oor: Joris moet het horen.
- [ ] Geen 'gear up'-geluid; intrekken is stil. Reverse is één opname van 12 s: blijven de buckets langer uit, dan is het daarna stil tot ze opgeborgen zijn. Flaps is 6 s: loopt een stand langer, dan begint de opname opnieuw vanaf het begin.
- [ ] `deploy-check.mjs` controleert `/sounds/*.mp3` nog niet (deploybestand).

## Lucht, zee en verkeer (2026-12-22)

- [x] **Korrel in de wolken, motor over de radio, standje zonder klaring** (gemeld 2026-12-23 door Joris bij Paderborn, opgelost 2026-12-23)
  Ruisfilter voor het opschalen (`SOFT` in `air.js`), motoren 16 dB terug tijdens spraak, herkenbare knop met status, en de toren klaart je vanzelf als je gaat rollen. De toren wacht nu ook op de wind voor hij een baan kiest. Of de spraak nu goed te verstaan is, moet Joris horen.
- [ ] **Nog niet op een echte videokaart gemeten**
  De luchtlaag is gebouwd en gefotografeerd op een server zonder GPU. Hij past zichzelf aan (eerst minder stappen, dan minder resolutie) boven 36 ms per beeld, maar hoeveel beelden per seconde Joris' laptop en telefoon halen is niet gemeten. `__fly.sky.air.state` zegt waar hij op uitkwam.
- [x] **Het blauwe ding bij Figari** (gezien 2026-12-22 door Joris, opgelost 2026-12-22)
  Fout in de terreindata: vier plekken in zee rond Corsica met pieken tot 1600 m, een ervan in de haven van Ajaccio. `spikes.js` legt ze plat. Gezocht tussen 38,5-44,6 N en 6-13 O; de rest van de wereld niet.
- [x] **Ander verkeer vliegt recht naar binnen en recht naar buiten** (2026-12-24)
  Landers komen uit de richting van hun herkomst en vliegen rechtdoor, via base of via downwind in, met bochten op 25° helling, 110 s uit elkaar over de drempel. Vertrekkers houden baankoers tot 1000 ft en draaien dan naar hun bestemming. Op de grond is een stuk taxibaan dat aankomst en vertrek in tegengestelde richting rijden één richting tegelijk. Eindhoven, seeds 1-3: 41-48 s door elkaar → 0. Wel ~25 % minder landingen.
- [ ] **Eindhoven: één taxibaan bij 36 bewegingen per uur**: wachten tot bijna 5 min, en een lander die bij de afrit wacht houdt de baan bezet. Misschien minder bewegingen als de eenrichtingszone lang is.
- [ ] **"Traffic on N mile final"** rekent met de afstand over de route; een licht toestel op base heet dan al "on final".
- [x] **Verkeer zo druk als de plek en het uur** (2026-12-24)
  Eén dienstregeling voor veld en lucht in `movements.js`: een route 1,76× per dag, binnenlands 2,65× zo vaak, gefit op 29 velden (2019, binnen 20 %). Schiphol 1069/dag (echt 1362), Denver 2055 (1729), Haneda 985 (1255), Lilongwe 32 (~25, was 233), grasveld 10 GA. Dagcurve per lokaal uur (zon), klok = scènetijd. Toren kiest maatschappijen naar frequentie (KLM 31 %), GA met landsregistratie (PH-…). Lucht: semicirkel (oneven oost, even west), klim/daling naar afstand, niets binnen 25 km van het eigen veld. Kassel 03:00 65 → 3 toestellen, verkeerde kant van de semicirkel 50 % → 0. `npm run test:traffic`.
- [x] **Kleine velden hebben verkeer, lichte toestellen vliegen als lichte toestellen** (2026-12-27)
  Verkeer bij elke baan ≥ 450 m (27.590 velden, was 7.815). `handling()` per soort: Cessna los bij 56 kt na 280 m (was 144 kt na 1.190 m). Standplaatsen uit taxibaaneinden (`deadEnds`) of een verzonnen platform naast het vertrekeinde (`stripGround`). Steile banen bergop landen, bergaf weg. Eigen model `public/fly/light` (4 × 79 kB). Review 2026-12-27: gerebased op de frequenties/desks van #119; een strip laat de desks met rust (stil zoals voorheen), en de toestellen op een strip krijgen hun grondhoogte per punt in plaats van per 20 m-vak (Courchevel: Cessna ~0,7 m in de lucht). `npm run test:veld` slaagt. Nog open:
  - ~~Genève seed 5: 55 s "in de lucht dichtbij"~~ opgelost (review 2026-12-28): het draaien op de plaats bij het taxiën gold op elk veld, en elke scherpe afrit kroop; nu alleen op een strip. Genève seeds 1–12: gem. 22,3 landingen en 2,7 doorstarts per twee uur (`main` 22,2 en 2,8, was 19,5 en 5,2), 0 keer te dichtbij (was 3 van 12). Schiphol en Eindhoven gelijk aan `main`. Bij de rebase: de stilstaande toestellen van #97 kregen `c.wheels` (anders NaN-hoogte).
  - Review 2026-12-28 (2): gerebased op #128 (vrije opstelplaats); een aankomer op een strip krijgt ook alleen een vrije plaats die jouw gereserveerde plaats niet raakt (`open()`). Build, `test:veld`, `test:approach`, `test:fdm` slagen.
  - Niet in beeld bekeken: Courchevel na de hoogtefix, Hoogeveen (sloot), taxiën en starten van lichte toestellen.
- [ ] **Veld zonder toren is stil op de radio** (na de PR hierboven): toestellen vliegen en wijken, niemand praat. Hoe het moet klinken is een keuze voor Joris.
- [x] **Elk veld begon stil** (2026-12-28): alles stond geparkeerd en de eerste landing kwam na 9 tot 11 minuten. De toren laat een veld nu eerst 25 minuten draaien (`lead()`, `LEAD_IN_S` in `aerodrome.js`, in stukjes van ~5 ms per beeld in `tower.js`, radio stil) en haalt weg wie jou in de weg zit (`makeRoom()`, op je plaats van dat moment). Schiphol 0 → 13 rijdend/vliegend bij aankomst, eerste landing 639 → 60 s; Lilongwe blijft rustig (0,3). Review 2026-12-28: gerebased op #137–#141, build, `test:approach` en `test:veld` groen; getekend veld 0 → 5 bewegend, eerste landing 379 → 62 s, aanloop 75 ms. Niet in beeld bekeken.
  - [ ] Aanloop op een echte tablet meten (op de server 0,2–0,8 s werk, langste stap ~50 ms; het veld verschijnt een paar seconden later).
- [ ] **Hubs getekend op max 44/uur** (één lander- en één vertrekbaan); echt ~100.
- [x] **Vertrekkers wachten niet meer op het hele platform** (2026-12-25)
  Een push werd tegengehouden zolang er iemand binnen 1,1 km binnen taxiede (Schiphol: 627 van 710 pogingen). Nu alleen als iemand de komende ~90 s achter die stand langs komt, of een aankomer de eenrichtingszone direct achter de stand in gaat rijden. En de derde in de rij voor de baan reed na 90 s over de tweede heen; nu niet meer. Schiphol 36/u gevraagd, seeds 2/5/7: vertrek 25-28 → 33-34 per twee uur. Genève faalde op de nieuwe check `niemand rijdt over een stilstaande heen` (46-78 s), nu 0 s (nagelopen door review).
- [x] **Aankomsten halen ~75 % van het gevraagde** (2026-12-25)
  Een aankomer die te vroeg achter de vorige zou landen wordt nu verder uitgestuurd (`stretched()`: dezelfde route, eerste stuk verlengd, tot 300 s) in plaats van buiten beeld te wachten. Lichte toestellen wachten nog. Eén baan voor beide: 200 s achter een lander zolang er iemand wil vertrekken. Hoogstens 4 tegelijk op weg naar buiten wordt 4–10, naar vertrekken × gemiddelde weg naar buiten. Twee banen, 44/u gevraagd: 16 → 21 landingen/u; 60/u: 18 → 28, niemand dichtbij in de lucht. KDEN 36/u: vertrek 23 → 32 per twee uur (nagelopen door review). `test:veld` toetst het.
- [ ] **Denver: eenrichtingszones lopen vast op hun 400 s** (al zo op main; met meer verkeer vaker, "niemand staat eeuwig vast" 60 → 89 s bij seed 5). `SEED=5 node scripts/test-aerodrome.mjs KDEN`.
- [ ] **Overdag iets leger dan het echt is** (Brussel 15:00: 60 binnen 130 km, was 86): zakenjets en vracht buiten de 2014-tabel ontbreken.

Open punten van dit project. Klaar = weg of afgevinkt met datum.

## Overpass (2026-12-22)

- [x] **Terugval bij 502** (2026-12-22)
  De bouwscripts en de viewer proberen na de hoofdserver eerst openstreetmap.fr en daarna private.coffee. De bouwscripts sturen `opengeo-sim/1.0` als User-Agent. Chrome bepaalt zijn eigen header en krijgt de identificatie in de query. Wachttijd na fouten vanaf 750 ms, verdubbeld tot maximaal 30 s. De viewer houdt de bestaande totale limiet van 50 s.
  Live 2NC0, eerst HTTP 502, daarna één baan via Frankrijk in totaal 967 ms. Private.coffee en Kumi gaven bij de controle HTML met HTTP 200. `node scripts/test-overpass.mjs` test 502 → HTML → JSON op 1, 810 en 2320 ms. Build groen, vlucht met een geforceerde 502 in 21,4 s (voor 21,8 s), afwijking 0,0 m.

## Bakens en grijs beton (2026-12-09)

- [x] **De banen waren nog steeds grijs omdat het lichtere palet niet live stond** (gemeld 2026-12-09 door Joris — "de landingsbanen zijn nog steeds grijs, net als randomlander op baan 27 in Schiphol gezien", opgelost: PR #40 gemerged en gedeployed)
  Het beton van #38 stond live, maar met de oude donkere kleuren: asfalt `#343537` en een korrel van ±8,5%. Het lichtere palet en de drie keer sterkere korrel lagen op een branch zonder PR. Dat is de tweede keer op één dag dat "af" en "live" niet hetzelfde waren.
  Gemeten op twee foto's vanuit de cockpit op de Polderbaan, zelfde camera, oude commit tegen nieuwe, over 108.000 baanpixels met de verf eruit gefilterd: gemiddelde helderheid 48,72 → 53,82 (+10,5 %), spreiding 8,15 → 10,20 (+25 %). Dat is een echt verschil en een bescheiden verschil. Beide zijn nog altijd donkergrijs op een schaal tot 255.

- [x] **Bakens: wat een plek herkenbaar maakt** (gevraagd 2026-12-09 door Joris — "die baan heeft ook een heel herkenbaar herkenningspunt, namelijk de McDonald's, dat soort details moeten er gewoon in")
  `scripts/build-landmarks.mjs` bakt per veld wat je werkelijk herkent; `src/fly/landmarks.js` tekent het, en `src/fly/signs.js` houdt de tabellen zonder Cesium zodat `npm run test:bakens` ze kan nalopen — dezelfde splitsing die het beton nodig had.
  Geen geometrie: boven Nederland staat het gebouw er al van PDOK. Wat ontbrak is het bord. Een merk krijgt een mast van vijftien meter met een paneel in zijn kleur, alles met een naam krijgt de naam, twee collecties en dus twee draw calls per veld.
  De selectie moest er twee keer uit. Eerste bak: van 5.107 kandidaten bleven 222 masten en nul merken over, want één score met één plafond wordt altijd gewonnen door de soort met de hoogste standaardhoogte. Tweede bak: wel merken, maar WHSmith, Burberry en Victoria's Secret op een rij — de winkels *in* de terminal, het dichtst bij het middelpunt van het veld en precies de enige soort winkel die je van buiten nooit ziet. De regel die het oplost gaat niet over waar ze staan maar over wat ze zijn, en is dezelfde als in het echt: heeft dit soort zaak een bord dat je van buiten ziet? Een tankstation heeft een mast aan de weg, een drive-through een bord bij de inrit, een parfumbalie niets.
  Schiphol houdt er 98 over, waaronder `node/2745225718` — McDonald's, Loevesteinse Randweg 200, `drive_through=yes`, 296 m voorbij drempel 27 en 327 m rechts van de as. De test faalt als die ooit uit de selectie valt.
  En een les over de merktabel: een Wikidata-id dat je uit je hoofd opschrijft is nergens een fout. Het merk valt stil terug op het leisteen paneel en niemand merkt het. Shell is `Q110716465` en niet het id van het bedrijf, Ford is `Q44294` en niet dat van de man; allebei stonden ze eerst fout. Elk id in `signs.js` is nu uit een gebakken bestand gelezen.

- [x] **`shot.mjs --lock` houdt de camera niet meer vast**
  **2026-12-22** Lock ook bij setView, vraag beelden aan en controleer positie en richting na het renderen. Oude fout (2 beelden) hier niet reproduceerbaar, 42 beelden met requestRenderMode uit. Na 33 gecontroleerde beelden bij Lac du Bourget. Build groen, vlucht 24,7 → 22,6 s, afwijking beide 0,0 m.
  Gezien 2026-12-09, vier keer achter elkaar, zowel aan de grond als in de lucht, zowel op `dist/` als op de gedeployde site: `--lock kreeg de camera niet vast: {"tegels":"geen beelden","beelden":2}`. De lus telt `preRender` en komt in twintig seconden niet voorbij twee frames, terwijl dezelfde foto zónder `--lock` gewoon lukt. Dat is het gereedschap waarmee je twee builds op dezelfde meter naast elkaar legt, dus zolang dit stuk is kan niemand twee shaders eerlijk vergelijken. Eerst meten of het aan `requestRenderMode` ligt: een lock die de camera in `preRender` schrijft vraagt zelf geen frame aan, dus een stilstaande scene rendert nooit meer.

- [x] **De grond is donker tegen een lucht die uitgebeten is**
  **Gedaan 2026-12-22:** lucht en grond gaan door dezelfde belichting met een zachte schouder.
  Gemeten op Schiphol onder OVC004 (2026-12-09): lucht 254,7 van 255 met een spreiding van 3,9 — volledig wit — terwijl het gras links 70,2 haalt, het gras rechts 43,7 en de baan 57,5. De baan is dus niet donkerder dan zijn omgeving; de hele grond is donker omdat de hemel de belichting opeet. Dat is waarschijnlijk een groter deel van "alles ziet er grijs uit" dan de kleur van het asfalt, en het is een vraag over belichting en tone mapping, niet over een palet. `?hdr=1` bestaat al; eerst meten wat die doet in dit beeld.

- [x] **De testscripts lieten 70 GB aan Chrome-profielen achter** (gemeld 2026-12-09 door vps-mgmt, Joris weet ervan)
  **2026-12-22** Alle tien scripts delen één tijdelijk profiel per run. Na controle op late schrijfacties bleven bij normale exit, een ontbrekend uitvoerbaar bestand en SIGINT met echte Chrome (18 MB → 0, exit 130) geen profielen achter. Voorheen circa 173 MB per run.
  Negen scripts in `scripts/` starten `google-chrome --headless=new` zonder `--user-data-dir`. Chrome maakt dan per run een `scoped_dir` van ~173 MB in `~/.config/google-chrome-headless` en ruimt die bij `kill()` niet op: 742 mappen sinds 27 november, de VPS op 95 %. vps-mgmt heeft ze verwijderd en de disk-guard ruimt ze voortaan na 48 uur op; vandaag stond er alweer 2,4 GB, nu opgeruimd. Bronfix: één gedeelde helper die per run een tmpdir maakt, `--user-data-dir` meegeeft en hem bij afsluiten weggooit, ook als het script struikelt. Daarna terugmelden met `bot-msg mac:vps-mgmt`.

## Steden om te landen (2026-12-05)

- [x] **New York stond er niet** (gemeld 2026-12-05 door Joris via randomlander na een landing op JFK: "helemaal geen skyline, gewoon vlak", gedaan 2026-12-05)
  Drie vakken gebakken — JFK en Jamaica, Lower Manhattan, Midtown — en twee fouten gevonden die er al sinds het eerste alpendorp in zaten: de hoogtegrens gooide alles boven 400 m weg (One World Trade werd daardoor een gebouw van negen meter) en een vak laadde pas binnen 16 km, terwijl Manhattan 21 km van de baan op JFK staat. De vakkenlijst stond bovendien twee keer geschreven; nu schrijft de bakker `public/scenery/boxes.json` en leest de viewer dat.

- [x] **Los Angeles en LAX** (gevraagd 2026-12-06 door randomlander als showcase-veld, gedaan 2026-12-06, PR #31)
  Drie vakken: `klax` (het veld, El Segundo en Inglewood, 6.000), `laxfinal` (de eindnadering 24/25, 6.000) en `losangeles` (de ring over 40 km, 1.977 boven 25 m). Samen 5,8 MB. De tweede kern staat er omdat een skyline op 5-15 km gemaakt wordt en niet op 35.
  Twee dingen die onderweg stuk bleken. Los Angeles heeft 1.442.056 getagde gebouwen over die veertig kilometer tegen Delhi's 8.855, dus de hoogtedrempel moest de Overpass-query in (`(if: number(t["height"]) >= 25)`): 1.442.056 naar 2.244 voor de verzending. En de ring bevatte de kern volledig — 239 gebouwen in beide vakken, 172 byte-identiek, coplanair getekend en dubbel belicht. Een gebouw gaat nu naar het kleinste vak dat zijn centroïde bevat.
  Uit de review nog: de Overpass-cache overleefde zijn eigen vraag zodra de drempel in de query stond, dus een rebake met een andere drempel las stil het oude antwoord terug en schreef een byte-identiek bestand. Een ringcache draagt zijn drempel nu in de naam.

- [x] **Queens en Brooklyn onder de nadering van JFK** (gevraagd 2026-12-06 door randomlander, gedaan 2026-12-06)
  Twee kernvakken in de band die telt: `queens` (Jamaica tot Flushing, 112 km², 4 tot 17 km van de baan, 6.000 gebouwen + 232 bospercelen, 2.398 kB) en `brooklyn` (Downtown tot Flatbush, 61 km², 10 tot 20 km, 6.000 + 107, 2.248 kB). Daarmee staat er voor het eerst iets tussen JFK en Manhattan. 28 vakken nu.
  New York is de best getagde stad die we tot nu toe gemeten hebben: 98,9 % van Queens' 225.032 gebouwen heeft een hoogte, 99,2 % van Brooklyns 116.285. De spreiding over de steden loopt daarmee van 1,7 % (Seattle) tot 99,2 % (Brooklyn), en dat is waarom `--survey` vooraf draait.
  Onderweg gevonden, en daarna nog een keer door review: `--area` kon maar één keer. `--survey --area queens --area brooklyn` onderzocht Queens, zei niets over Brooklyn en stopte met 0. Dat is dezelfde stilte waar de vorige review de onbekende-gebiedsmelding voor inbouwde, een laag hoger. Een herhaalde `--area` wordt nu allemaal gelezen; bakken doet er één per keer en zegt het als je meer geeft. De eerste reparatie zette de stilte alleen een plek kleiner: een `--area` zonder waarde erachter viel door naar “alles onderzoeken” (drie gedwongen Overpass-tellingen maal dertig vakken) of naar het stilletjes overschrijven van `courchevel.json`. Dat is nu een fout. En `scenery.state()` telde de PDOK-tegels niet mee, dus een foto boven Rotterdam zei “0 van 28, 0 gebouwen” met gebouwen in beeld; de regel noemt PDOK nu apart.

- [x] **Brussel en Parijs bekeken, zoals Joris vroeg** (gevraagd 2026-12-05 — "het weer is nog heeeeel heeeel artificieel ... check maar even in brussel of parijs", gekeken 2026-12-06)
  Eerst een meetfout van mezelf: de eerste foto's waren van `dist/`, en dat zijn geen foto's van het weer. De METAR loopt via `/metar` op onze eigen origin (aviationweather.gov stuurt geen CORS-kop); een lokaal geserveerde `dist/` heeft die proxy niet, dus valt `weather.js` terug op het Open-Meteo-model, zoals het hoort, en niets in de uitvoer zei dat. Zelfde punt boven Brussel, dezelfde minuut: lokaal "model: OVC010 OVC289, wind 069/3, 50.000 m", live "EBBR op 3 km: BKN007, wind 040/5, 4/3 °C, Q1041, 6.003 m" — en de echte METAR was `EBBR 061250Z 04005KT 6000 BKN007 04/03 Q1041`, veld voor veld gelijk. Elke foto drukt nu af in welk weer hij genomen is.
  Let op bij zo'n meting: `--lock` verzet de camera en laat het vliegtuig vliegen. Alles in `sky.state` dat van `aircraft.alt` afhangt (`ceilingFt`, `inCloud`, `veil`) gaat dus over het vliegtuig en niet over het beeld.
  En het oordeel, van de live site, onder BKN007 in Brussel en BKN014 in Parijs: de data klopt (de basis van de volumewolk stond op 1.400 ft, precies LFPG's BKN014), het beeld niet. Het dek is één vlakke rechthoek met een gelijkmatig grijze onderkant — een echte stratocumulusbasis op 1.400 ft heeft reliëf, donkere en lichtere plekken, rafels. En de grond draagt nog altijd het zonlicht van de dag waarop de luchtfoto gemaakt is, dus onder een gesloten dek staat een veld met slagschaduwen. Die twee staan hieronder al als open punt; dit is de foto erbij.

- [ ] **De lijst van randomlander afwerken, in blokken van drie of vier**
  Gevraagd op 2026-12-05. Gedaan: VIDP (2026-12-06), KLAX (2026-12-06). Volgende, in de orde die randomlander op 2026-12-06 vroeg: KJFK-kernen onder de nadering (Queens/Brooklyn), KSFO, KMIA, EGLL, RJTT, VTBS. Daarna de rest: KSEA, KORD, KLAS, KATL, KDFW, KDEN, VHHH, WSSS, RJBB, RKSI, RCTP, RPLL, YSSY, OMDB, VTBD, LFPG/LFPO, LEMD, LEBL, LIRF, LPPT, EDDF, EDDM, EDDL, LOWW, LSZH, EBBR, LEPA, LFMN, RJAA, RJCC, RJFF. KJFK staat er. Per stad: een Overpass-vraag, zesduizend grondvlakken op volume gesorteerd, 1 à 2 MB in de repo. Voor OMDB en VTBS/VTBD ook de nightscape bakken; die stonden al op de lijst.

- [x] **Gebouwen houden 's nachts hun dagkleur**
  **2026-12-22** Gevels volgen de schemering met één gedeelde shaderwaarde (1 → 0,12), PDOK via de tilesetstijl. Ramen zitten in een aparte collectie. Manhattan bij −25,2° zonnestand, beide keren 24.000 gebouwen, helderheid 84,7 → 33,1. Tegels nog bezig. Build groen, vlucht 23,6 → 20,4 s.
  Gezien op de nachtfoto van Manhattan (2026-12-05, zon op -70°, nacht 1,00): de ramen gaan netjes aan en liggen nu over de hele stad verdeeld, maar de muren eromheen staan er nog bij in hetzelfde lichtgrijs als om twaalf uur 's middags. Een stad van bleke dozen met warme stippen erop. `shine()` raakt alleen de ramen; de kleur van het gebouw wordt één keer bij het bouwen uit het palet gezet en daarna nooit meer, en `releaseGeometryInstances: true` gooit de instanties weg waarmee je ze achteraf zou kunnen verven. Richtingen: het palet bij het bouwen vermenigvuldigen met de nacht en het vak opnieuw bouwen bij de overgang dag/nacht (een vak wordt toch al gebouwd en weggegooid als je er langs vliegt), of de gebouwen door Cesium laten belichten in plaats van vlak te kleuren. Dit is in de Alpen nauwelijks te zien en in New York het eerste wat opvalt.

- [x] **San Francisco: vier kernen, geen ring** (gebakken 2026-12-06)
  `sanfrancisco` 2.075 kB, `sanmateo` 2.048 kB, `ksfo` 1.465 kB, `oakland` 1.400 kB; 32 vakken in totaal. 28L/28R is 284° magnetisch, een werkelijke koers van ongeveer 298°, dus de nadering komt uit het oostzuidoosten over open water met het schiereiland aan bakboord. Daarom San Mateo en Foster City als tweede kern, en geen vak voor de drempel: daar is niets. Geen ring, want de hele baai heeft 1.253 gebouwen boven 25 m over 2.692 km² — één per twee vierkante kilometer, precies de dichtheid waar Delhi's drempel voor omhoog moest. De tagging is de scherpste splitsing die we gemeten hebben: downtown 74,4 %, het veld zelf 1,5 %.
  Het plafond snijdt hier iets anders weg dan bij JFK: in `sanmateo` laat het acht gebouwen boven veertien meter liggen maar wel 33.000 huizen van één en twee verdiepingen. Bij JFK koop je met een hoger plafond skyline, hier koop je er grond mee.

- [x] **De Overpass-cache vergeleek nooit de vraag bij het antwoord** (gevonden door review 2026-12-06, opgelost)
  De cache heette naar het pad alleen. Een bbox verplaatsen en opnieuw bakken las dus het antwoord op de óude vraag terug, filterde het tegen de nieuwe grens, schreef een geloofwaardig bestand en meldde succes. `build-scenery.mjs` was hier al eens door gebeten toen Delhi's ringdrempel van 20 naar 14 ging, en had het opgelost door de drempel in de bestandsnaam te zetten: een oplossing voor één query en voor geen enkele andere. De vraag staat nu naast het antwoord en wordt vergeleken, voor elke bouwer die de cache gebruikt. Een cache van voor deze wijziging heeft geen vraag ernaast: die wordt één keer vertrouwd, want het alternatief is elk vak in het project opnieuw ophalen, inclusief een ring over Los Angeles van 1,4 miljoen ways.

- [x] **Elke vlucht begon op de verkeerde kant van de baan** (gemeld 2026-12-07 door Joris: "die landingsbaan wordt nooit in die richting gebruikt voor takeoff", opgelost)
  `startFrom` nam het baaneinde dat OurAirports als eerste noemt, en dat is altijd het laagstgenummerde. Een baan die 18 heet wijst 180°, de 36 aan de andere kant van hetzelfde asfalt wijst 000° — dus elke vlucht in deze simulator begon op een koers tussen 010° en 180°, en bij wind uit het noorden dus met de wind in de rug. Op Schiphol kwam je daardoor op 18R te staan, de landingsrichting van de Polderbaan, die voor vertrek nooit gebruikt wordt.
  De regel bestond al: het ATC-paneel sorteert de baaneinden sinds het weer er is op tegenwind in halve knopen, dan lang genoeg voor dit toestel, dan lengte. Alleen de start vroeg er niet naar. Nu wordt één waarneming opgehaald vóórdat het vliegtuig wordt neergezet (vier seconden geduld, daarna zonder), en `departureEnd` in `approach.js` is de enige plek waar die sortering nog staat; `main.js` had er een tweede kopie van.
  Wat eruit komt hangt van het toestel af, en dat is wat mij ervan overtuigde dat de regel klopt en niet alleen anders is: bij 22009KT geeft Schiphol de PC-24 de Oostbaan (22, 2.020 m, 9,0 kt tegenwind) en de A380 de Kaagbaan (24, 3.439 m, 8,6 kt). Geen van beide is de Polderbaan. Niets in de data zegt dat; het volgt uit de wind en uit `minRunwayFt`.
  Wat het expres niet doet: een geluidsvoorkeur kennen (Schiphols landen-op-18R is een gepubliceerde regel, geen meting), of iets verzinnen onder vier knopen of bij variabele wind — dan blijft de start zoals hij was.
  Joris wees daarna op de banen die maar één kant op gebruikt worden, zoals Courchevel en Frankfurts nieuwe baan. Dat zijn twee soorten en maar één ervan staat in de data. Het verval wel: OurAirports geeft van 12.166 van de 34.829 banen beide drempelhoogtes, 127 daarvan hebben 2% of meer, en bergaf vertrekken gaat daar vóór de wind. De gepubliceerde beperking niet: Frankfurts Landebahn Nordwest neemt alleen landingen, en dat staat in een AIP en in geen enkele dataset die we mogen meeleveren.
  Uit de review daarna nog acht dingen, alle acht raak. De vier die telden: met `?wind=0` werd het vliegtuig alsnog door de wind verzet (de schakelaar zegt juist dat niets aan het vliegen verandert zonder dat je erom vraagt); springen naar een veld koos de baan dáár uit de wind híér; de zoekbalk ging helemaal langs de regel heen (zoek Lukla, vlieg erheen, sta bergop); en het ATC-paneel bood drie seconden na de start de bergopse kant aan, precies de tegenspraak die dit moest opheffen. Verder: zonder de lengtedrempel kon een vliegtuig op een zijstrip belanden als de hoofdbaan onmeetbare coördinaten heeft (gecontroleerd tegen de index: twaalf velden, HKLU 931 m in plaats van 2.000), en de verlegde-drempelklem zat alleen in de nieuwe tak terwijl elke windstille start door de oude gaat.
  Nog open uit diezelfde hoek: op velden waar de hoofdbaan alleen om het veldpunt heen is uitgelegd (geen gemeten uiteinden) doet de windregel niets, want zo'n lijn valt uit `approachEnds`. Voor vertrek is die lijn wél goed genoeg — de koers komt uit het baannummer — dus daar valt nog iets te winnen.
  Daarvoor moest de lengtedrempel van de naderingsmodule eraf (600 m, terecht voor een glijpad en onzin voor een vertrek): Courchevel is 537 m en Lukla 527, dus precies de velden die het nodig hebben vielen eronder. Mijn eigen test slaagde eerst om de verkeerde reden — bij Courchevel is het eerstgenoemde baaneinde toevallig het bergafse, dus oud gedrag en goed antwoord zijn daar hetzelfde. Lukla is het veld waar ze verschillen, en die controle viel om.

- [x] **De getekende baan ligt naast de baan op de luchtfoto** (gezien 2026-12-07 door Joris bij LICP, opgelost 2026-12-25)
  LICP lag 548 m langs zijn eigen as; geen controle keek langs de as, en `fixRunways` draaide alleen voor het veld waar je start. Nu kent `misplaced()` in field.js `along` naast `sideways`/`short`, en `scripts/build-runway-fixes.mjs` draait dezelfde toets over de hele index tegen alle 65.056 OSM-banen (12 Overpass-vragen, één keer, bij het bakken) en schrijft `public/airports/runwayfixes.json` (10.417 banen op 9.801 velden, 176 KB gzip). airports.js past die bij het laden toe, dus kaart, velden waar je langs vliegt, naderingen en starts. Getekende banen met een uiteinde > 150 m naast OSM: 2.950 → 626; LICP 557 m → 2 m (eigen meting hierboven: OSM 38.1100,13.3143–38.1209,13.3126, de tabel geeft 38.1100,13.3143–38.1209,13.3126). Een rij geldt alleen zolang de index dezelfde uiteinden heeft; met de hand gemeten banen blijven van de hand.
  Review: alle CI-tests groen (ook op de GPU), foto's voor/na bij LICP, LFKX, LSTZ (dag/nacht), LFJA, EBLG: niets zweeft of zakt weg, LICP staat nu op de hartlijn. Grootste verschuivingen nagemeten met `check-runways` (ZHEC 01L/01R ~950 m dwars, EBSL 218 m).
  Nog open: randomlander melden dat ze `public/airports/runwayfixes.json` mee moeten nemen (`check:vendor` meldt het; airports.js en field.js veranderden); de 'short'-gevallen (373) worden alleen live gerepareerd; een baan die een gedeelde OSM-lijn verliest krijgt geen tweede kans; cijfers nog in docs/flight-view.md. Opnieuw bakken na `build:airports`.

- [x] **De baan is één egaal vlak grijs** (gevraagd 2026-12-07 door randomlander na een foto van Joris' tablet op LIRF 34R, en diezelfde dag door Joris gezien op LICJ)
  Twee dingen bleken het te zijn, en het tweede was groter dan het eerste.
  **Er stond beton voor één veld.** `public/fly/paving/` bevatte alleen EHAM. Overal elders tekent de simulator geen verharding en is de baan dus wat de luchtfoto laat zien — en als die wegvalt, niets. Daarom zag Joris op LICJ zand: de Italiaanse orthofotodienst antwoordde die dag voor heel Italië met `msShapefileOpen(): Unable to access file (\\192.168.65.12\nas1_vol1\...)` — hun tegelindex staat op een NAS die de server niet kan bereiken — en de Sentinel-2-basis van 10 m kwam eronder door. Dat laatste is niet van ons; het eerste wel. Veertien velden gebakken: EHAM, LICJ, LIRF, KJFK, KLAX, KSFO, EGLL, LFPG, LFPB, EBBR, EDDF, LOWI, LSZH, VIDP, samen 2,5 MB.
  **En het beton kreeg textuur**, in `src/fly/concrete.js`, procedureel in de shader: vlekken op twee schalen, voegen, rubber in de touchdownzone en vuil langs de rand. De voegen volgen de baan en niet het noorden — de eerste versie tekende een raster op asfalt en dat leest als ruitjespapier; asfalt heeft alleen de naad tussen twee walsgangen, beton een raster. Alles dooft uit op `fwidth` en niet op afstand, want een afstandsdrempel zie je als ring meelopen.
  Wat daarbij uitgezocht moest worden: Cesium geeft elk `Material` eigen uniformnamen, dus elk materiaal is een eigen shader, en een shader compileert blokkerend op de hoofddraad. Een materiaal per oppervlak per veld had er zes tot tien bijgezet op het moment van aankomst. Ze worden nu hergebruikt uit een pool met een sleutel per sóórt oppervlak, dus de hele sessie compileert ze één keer.
  **En toen tekende de shader twee weken niets.** Een `GroundPrimitive` heeft geen eigen fragment: hij wordt als schaduwvolume over de globe getekend en het punt dat je verft komt uit de dieptebuffer. Cesium geeft het materiaal daar `-eyeCoordinate.xyz` zonder te delen door `w`, waar hetzelfde bestand overal elders wel door deelt, dus `materialInput.positionToEyeEC` is één waarde voor het hele oppervlak. Alles hierboven rekende daardoor één getal per tekening uit. De positie komt nu uit `czm_globeDepthTexture`, zoals `detail.js` hem al leest. Gevonden door `fract(length(toPoint) / 20.0)` op het beton te verven: dat hoort ringen van tien meter te geven en gaf een vlakke toon.
  Quality-hook voor randomlander: `?paving=plain` of `__fly.pavement.quality(0..1)`.
  **En toen was het nog steeds niet te zien** (gemeld 2026-12-08 door randomlander, na Joris op tablet en laptop: "nog steeds biljartvlakke grijze banen"). Twee oorzaken, en de tweede is een les over testen.
  *Twee OSM-waarden vielen door alle drie de materiaaltabellen.* Die stonden in `pavement.js` gesleuteld op kale woorden, en OSM kwalificeert met een dubbele punt en scheidt met een puntkomma: Delhi heeft 95 vlakken `concrete:plates` en 2 `concrete:tiles`, waaronder stukken van 09/27 en 10/28, en alle drie de banen van Le Bourget staan als `asfalt;beton` — Nederlands. Elke misser kostte drie dingen tegelijk: de kleur viel terug op de "onbekende baan"-grijs (donkerder dan asfalt), de naadsterkte halveerde, en de plaatmaat werd die van asfalt, dus nul dwarsnaden en geen platenraster. De tabellen staan nu in `paving.js` — het bestand zonder Cesium — met één regel in plaats van extra rijen: de waarde eerst, dan het woord vóór de dubbele punt of puntkomma, met een kleine woordenlijst voor `asfalt`/`beton`. `test:paving` loopt over alle 15 gebakken velden en eist dat geen enkele waarde erdoor valt; die test vond `asfalt;beton` zelf.
  *Maar de echte oorzaak was de amplitude, en de test die hem groen hield.* De vlekken stonden op ±8,5 % en ±4,5 % van een basisgrijs van `#343537`. Dat is ±2 tot 4 eenheden op 255 — onder wat de gamma van een tablet of een JPEG doorlaat. `test:beton` mat 12,02 verschil tussen twee verliesvrije PNG's en stond dus groen, terwijl de baan voor het oog vlak bleef: de test bewees dat de shader tekent, niet dat iemand het ziet. Dat onderscheid is het eigenlijke onderwerp van die hele stapel. Rekensom van randomlander. Nu: vlekken ±30 % grof en ±12 % fijn, het basisgrijs van nieuw naar verweerd asfalt (`#3a3b3d` → `#525357`, en de hele reeks mee met de ordening intact), en rubber van 0,38 naar 0,52 en tot 95 % van de halve baanbreedte in plaats van 75 %. De luchtfoto's waarop de oude tonen gemeten zijn, zijn niet verkeerd gemeten — ze zijn van nieuw asfalt, en een baan in dienst is door de zon gebleekt.
  Nog niet gedaan van hun lijst: natte spiegeling bij regen (punt 5), en de rubbersporen staan op de uiteinden van het asfalt in plaats van op de verlegde drempel — die staat in de index, en `pavement.js` kent de index expres niet. Hoe groot dat laatste is bleek bij EHTW: daar ligt de drempel van 05 278 m ín de verharding.

- [x] **Het ATC-paneel noemt zich naar een veld waar je niet kunt landen** (gemeld 2026-12-08 door Joris via randomlander, op `fly.html?start=LFGJ`, opgelost 2026-12-24)
  Kop: `ATC · FR-0777 Vigearde Airfield`, met eronder `This field has no runway the index can place well enough to hang an approach on`. Het weerblok in hetzelfde paneel zegt wél `LFGJ — Dole/Tavaux Arpt` met `METAR LFGJ 081330Z`, dus het zijn twee lookups met twee antwoorden. Niet de index: LFGJ staat er correct in (05/23, 7318 ft, `hard`, eindcoördinaten op 1 m van de opgegeven lengte), en op de grond geeft het paneel hier gewoon `05 054° 2231 m · lit` — nagemeten in een draaiende sim. Wat er wel gebeurt: de screenshot toont `OVC 800 ft` en "in cloud", dus hij vliegt. Zodra je los bent neemt `approachField()` het over, en die eindigt op `nearestAirports(lat, lon, 1, 15)` zonder te filteren op bruikbaarheid — dus wint Vigearde, een strip van 220 m met `surface=other`, zodra je er binnen 15 km van komt. `minRunwayFt` en `usable` bestaan al maar markeren alleen banen in de lijst; ze wijzen geen veld af. Vermoedelijk hetzelfde als de eerdere melding "paneel voor LIPS met weer van LIPH".
  Opgelost: in de lucht kiezen `approachField()` en `atcFieldNow()` nu het dichtstbijzijnde veld met een naderbare baan (`landableField` in approach.js, dezelfde `approachEnds`-toets als de banenlijst), en het weer volgt via `prefer`. 23 km NO van Dole staat er nu LFGJ in plaats van Sermange. Bewust niet op `minRunwayFt` gefilterd: dan verliest de PC-24 alle velden van 600 tot 1000 m. Uit de review: na een landing op een strip bleef het paneel het buurveld noemen (282 van de 646 strips in FR/Benelux/DE hebben er een binnen 15 km), dus op de grond telt het naderde veld alleen nog als je binnen 1 km van een van zijn banen staat. Nog na te gaan: of "paneel voor LIPS met weer van LIPH" hiermee ook weg is, en randomlander laten weten dat `approach.js` een export `landableField` heeft.

- [x] **Delhi meet vijf keer zwakker dan Schiphol en dat is niet verklaard** (gevonden 2026-12-08, opgelost 2026-12-24)
  Delhi was het niet: Schiphols rubber lag verkeerd. Het telde vanaf het eind van de ref'de stukken in plaats van vanaf de drempel. Op Schiphol 18R zit de verlegde drempel (270 m) ín de ref'de way, dus het rubber lag precies onder de startplek; op Delhi 11R (645 m) en Le Bourget 07 (300 m) is het verlegde deel een eigen way zonder ref. De oude verdachte (`flyLength` per fragment) klopte niet meer, de as was al per ref.
  Nu: drempel = eind van de verharding (ref plus doorlopende stukken zonder ref op dezelfde as) + verlegging uit de index (`runwaysOf` in paving.js, `displaced` in de payload via `displacedEnds`). Doorlopende stukken van hetzelfde materiaal en dezelfde breedte horen bij de baan, dus Delhi 29L heeft nu rubber in zijn touchdownzone. Zonder `displaced` is alles wat het was.
  GPU-meting korrel aan/uit op 80 m (`scripts/measure-concrete.mjs`), nagemeten in de review: Schiphol 28,9 → 7,0, Delhi 4,6 → 4,6.
  Open: randomlander laten weten dat ze `displaced` kunnen meegeven, anders blijft het bij hen bij het oude rubber. Blast pads die als baan zonder ref gemapt zijn tellen mee als verharding (Delhi 11L/29R, ±120 m te ver naar buiten). De verf (drempelstrepen) staat nog op het eind van elk OSM-stuk, niet op de verlegde drempel.

- [x] **Een echt goedkope stand voor het beton** (voorgesteld 2026-12-08 door randomlander, gedaan 2026-12-24)
  `quality(0)` tekent het beton nu met de vlakke kleur per instantie (`PerInstanceColorAppearance`, dezelfde als de verf) en vraagt geen materiaal meer, dus geen extra shadervariant. Gemeten in `test:beton`: twaalf gebakken velden plat gelegd kosten 0 nieuwe programma's en richten 0 materialen (was 6 en 105). `quality()` en `slabs()` bouwen het getoonde veld nu meteen opnieuw. Nog te doen: randomlander laten weten dat `pavement.js` opnieuw gekopieerd moet en dat `quality(0)` nu wel iets spaart.

- [x] **`detail.js` springt elke 198 m van korrel** (gevonden 2026-12-07 door review, bij dezelfde fout in `concrete.js`, opgelost 2026-12-24)
  De korrel wordt op een rooster uitgerekend rond een oorsprong die met de camera meewrapt, en de hash achter dat rooster is niet periodiek. Bij het passeren van een wrap-vlak verschuift de roosterindex met een heel aantal cellen, dus het patroon blijft uitgelijnd op de grond maar krijgt in één frame andere waarden. In `concrete.js` is dat nu opgelost door de index te wrappen (`mod(i, cells)`); `detail.js` heeft dezelfde constructie met een periode van 198 m, dus daar springt het vaker. Niet gezien in een beeld, wel aantoonbaar in de code — en de twee moduleren dezelfde grond, dus het hoort hetzelfde te werken.
  Opgelost zoals in `concrete.js`: de roosterindex wordt per laag omgewikkeld (`floor(mod(i + 0.5, cells))`, veilig tegen een GPU die `mod(180, 90)` als 90 geeft), en de periode is 198 → 990 m (450 fijne, 50 grove cellen), want nu de ruis echt herhaalt moet hij langer zijn dan de 840 m met korrel. `npm run test:detail` rekent de shaderruis na in float32 met de camera 2 cm aan weerszijden van een vlak: 1960 van 2000 grondpunten sprongen, nu 0. Niet in een beeld gezien, net als de fout. Nog te doen: randomlander laten weten dat `detail.js` opnieuw gekopieerd moet (`check:vendor` noemt hem verouderd).
- [x] **LFLB: de baan is 's nachts helder wit** (gezien 2026-12-24, opgelost 2026-12-25)
  Alles wat wij zelf op de grond tekenen (stroken en platen in airport.js, beton en verf in pavement.js/concrete.js) krijgt nu hetzelfde licht als de luchtfoto: `sky.gloom`, elke frame via `pavement.light()` en `field.light()`. Op de GPU nagekeken door review: KJAC, LFLB, LOWI en EHAM 's nachts een donkere baan tussen de lampen in plaats van een witte strook, beeld KJAC 92,5 → 27; overdag gelijk, bij schemer zo donker als het gras ernaast. `test:beton` meet het (EHAM licht 0,06: korrel 81 → 14, vlak 110 → 16, en terug; LFLB plaat 158 → 9). Overdag is de LFLB-strook nog wat bleek, niet aangeraakt.
- [ ] randomlander: `pavement.js`, `concrete.js`, `airport.js` en `sky.js` zijn veranderd (achterwaarts compatibel). Zonder `pavement.light(sky.gloom)` per frame blijft hun beton 's nachts wit. Nog melden met `bot-msg randomlander` + `npm run check:vendor ../randomlander`.

- [x] **Een stad die aankomt nadat de vlucht voorbij is** (gemeld 2026-12-06 door randomlander, opgelost)
  `scenery.update` haalt een vak op zodra je binnen `near` komt en ruimt het op zodra je voorbij `far` bent. Die opruimtak kan alleen een vak vinden dat al een primitive heeft, en een vak dat nog laadt heeft die niet — dus gedurende die twee megabyte is er niets om op te ruimen. Komt het binnen, dan wordt het toegevoegd waar je ook bent, en pas de vólgende `update` haalt het weg. Komt die niet, omdat de vlucht voorbij is en de viewer is weggegooid, dan blijft het staan. Bij randomlander, die per landing een nieuwe instantie maakt, is dat een stad per vlucht. Bij ons viel het nooit op: onze pagina heeft één viewer voor zijn hele leven en blijft updaten, dus het vak verdwijnt een frame later weer — zonde van zesduizend instances, maar onzichtbaar.
  Nu wordt in de `.then()` opnieuw gevraagd waar het toestel is, vóór er iets gebouwd wordt. Dezelfde race zat in de PDOK-tileset en is mee opgelost. En er is een `destroy()`, waar randomlander om vroeg: onze vorm van gebruik is één viewer, die van hen een stroom.
  `npm run test:scenery` legt het vast, en de eerste versie van die test was waardeloos: die liet de pagina gewoon doordraaien en slaagde dus ook op de ongefixte code, want de volgende update ruimde het vak keurig op. De vlucht beëindigen ís de bug, dus de test vervangt `update` door een lege functie zodra het toestel weg is. Zonder de fix blijven er dan vijf vakken en 30.000 gebouwen boven de Sahara staan.

- [ ] **Het plafond van zesduizend is de rem, niet de sortering** (gemeten 2026-12-06, en de vorige lezing van dit punt was mis)
  Dit punt stond er eerst als "een kernvak in een slecht getagde stad is grotendeels loodsen", met de volumesortering als verdachte en de tagging als oorzaak. Gemeten op vier vakken is dat niet waar, en de meting is te herhalen met `node scripts/measure-sort.mjs <vak>` (leest alleen de cache, vraagt Overpass niets, en deelt sinds de review zijn rekenregels met de bakker via `scripts/scenery-boxes.mjs` — de volumeregel reproduceert nu het gebakken bestand tot op het gebouw): de volumesortering houdt vrijwel alle echt hoge gebouwen vast — boven 25 m 357 van 357 in Queens, 677 van 685 in Brooklyn, boven 50 m alle. En ze is niet te verbeteren door op hoogte te sorteren. Wat het oog ziet is de silhouetoppervlakte, breedte × hoogte, en de breedte is ongeveer de wortel van het grondvlak; op die maat is de volumesortering binnen 1 % van sorteren op silhouet (Brooklyn 3.409.794 tegen 3.444.959 m²) en sorteren op hoogte eerst is 10 % *slechter*, omdat het de brede lage dingen weggooit die wel een zichtbare wand zijn.
  Wat echt knelt is `MAX_BUILDINGS = 6000`. Brooklyn heeft 11.621 eigen gebouwen boven 14 m in één kernvak en we houden er 6.000 in totaal, dus 4.109 van die 11.621 halen het. Queens heeft er 3.985 en houdt 3.061. Juist de band van 14 tot 30 m is de massa waar een stad op 5 à 15 km aan te herkennen is (op 8 km is 20 m 2,8 px en 8 m 1,1 px), en dat is precies wat eraf valt. Kosten van het plafond verdubbelen: ongeveer 384 byte per gebouw, dus Brooklyn van 2,2 naar ruwweg 4,4 MB. Draw calls kosten het niets — een vak is één `Primitive` met N instances — maar het kost geheugen en laadtijd. randomlander zegt dat bestandsgrootte voor hen geen probleem is en gaf op 2026-12-06 een voorkeur: ja, 12.000 voor kernvakken onder een nadering. Hun redenering: ze laden alleen vakken in de buurt van het toestel, de webcam-tv draait meestal op wifi, en +2 MB per vak bij een landing valt weg naast de imagery. Beslissing ligt bij Joris (gevraagd per Telegram op 2026-12-06).
  Wat wel van de tagging afhangt blijft staan: in Delhi (2,9 % getagd) is de hoogte van 97 % van de zesduizend een gok uit het type gebouw. Dat maakt de sortering niet slechter dan hier gemeten, maar wel blinder.

- [ ] **Dichtheid tussen 5 en 15 km, niet bereik tot 35 km** (gemeten 2026-12-06)
  De ring rond Delhi staat er (3.506 gebouwen boven 14 m, 839 kB, 1.756 km²) en verandert de horizon niet. Dat is geen fout in de bak maar rekenkunde: bij Cesium's standaard beeldhoek is een pixel 0,88 milliradiaal, dus een gebouw van 50 m is op 20 km drie pixels hoog en op 35 km anderhalf. Delhi heeft 74 gebouwen boven 50 m in dat hele vak; in één kijkrichting zijn dat een paar speldenprikken. Wat een echte stad op die afstand leesbaar maakt is massa — een aaneengesloten bebouwd oppervlak plus de nevel erboven — en dat is precies wat "de grootste zesduizend" niet heeft.
  De ring is het houden waard om een andere reden dan waarvoor hij gevraagd werd: op 5 tot 10 km zijn zijn herkenningspunten 6 tot 23 pixels hoog, en daar herken je een stad aan. Maar het antwoord op een vlakke horizon is meer kernvakken langs de aanvliegroute, niet één ruimer vak. Volgende stap: voor VIDP twee extra kernen onder de nadering van 11 en 29 leggen en opnieuw fotograferen.
  Los Angeles maakt ook meteen duidelijk dat dit per stad verschilt. Dezelfde ring, dezelfde veertig kilometer, dezelfde drempelrekenkunde: Delhi 74 gebouwen boven 50 m, Los Angeles 473, waarvan 87 boven 100 m. Een ring is dus niet nutteloos — hij is nutteloos in een stad die geen hoge massa heeft, en de telling vooraf (`--survey`) zegt welke van de twee je hebt.

- [ ] **Tussen de vakken staat er nog steeds niets** (voor JFK deels opgelost 2026-12-06: Queens en Brooklyn staan er nu)
  Brooklyn en Queens tussen JFK en Manhattan waren leeg, en dat geldt voor elk veld buiten een vak. Een vak is zesduizend gebouwen op volume gesorteerd, dus de torens staan er en de rijtjeshuizen niet. Dat is een keuze, geen fout, maar het is wel wat "vlak" betekent zodra je tussen twee steden vliegt.

- [ ] **Het dagplafond van Google wordt per project gezet, niet per sleutel**
  randomlander heeft een eigen sleutel met een eigen referrer, maar het plafond geldt voor het hele GCP-project en wordt dus gedeeld. Sinds 2026-12-06 staat het op 100 root-verzoeken per dag (was 50), op verzoek van Joris, met een budgetalarm van 200 THB per maand; nog steeds projectbreed, nog steeds gedeeld met randomlander. De eerste die een lus bouwt maakt het op voor de ander. Een tweede project is een vraag voor Joris, want het hangt aan zijn facturering. Zolang dat zo is: de 3D-Tiles-laag moet zich bij een geweigerd verzoek stil afsluiten en terugvallen op de OSM-vakken, niet de vlucht breken.
  Sinds 2026-12-06 zet randomlander Google ook achter een vlag (`?g3d=1`, standaard uit, 1 root per pageload) voor een A/B-foto voor Joris. Geen lus, maar hun testlandingen gaan van hetzelfde budget af als onze foto's: wie een serie draait, zegt het eerst.

## Weer dat er nog niet uitziet als weer (2026-12-05)

- [ ] **randomlander ziet een zwarte lucht bij lage zon op een GPU, wij niet** (gemeld 2026-12-06 door randomlander, wacht op hun hertest)
  Hun opname van een landing op KLAX 25L om 07:49 lokaal (zon ~10°, achter het toestel, METAR helder) heeft een volledig zwarte lucht en een blauwgrijze grond als waas. Bij KDFW met zon op 25° en bij KDEN onder bewolking is het in dezelfde opstelling normaal.
  Bij ons niet te reproduceren. KLAX op de grond bij zon 10,5°: helderheid 152,4 van 255, rood/blauw 0,875. Als controle dezelfde plek bij 32,6°: 152,2 en 0,874 — praktisch niet te onderscheiden, dus lage zon op zichzelf is het niet. Daarna hun scenario nagebouwd: camera vast op de eindnadering van 25L, 8 km uit de drempel, 450 m, koers 251, zon 10,5°. Helderheid 128,6, rood/blauw 0,891, blauwe lucht met een nevelband, stad normaal belicht.
  Wat overblijft is de renderer. Onze foto's draaien op headless Chrome met SwiftShader (`--use-angle=swiftshader --use-gl=angle`), die van hen op een RTX 4090 met ANGLE gl-egl plus MSAA. "Lucht zwart, grond blauwgrijs" past bij een `skyAtmosphere` die daar niet tekent terwijl `scene.fog` wel doorkomt. `?q=0` is hún kwaliteitsstand (vol: MSAA, volwolken, optics aan), geen parameter van ons.
  Zij testen bij hun volgende GPU-sessie `?sky=0` en `?film=0`. Weg bij `sky=0` → onze `sky.js`; weg bij `film=0` → `optics.js`; blijft het bij allebei → Cesium's eigen atmosfeer op hun GL-stack. Zonder GPU hier kan ik het niet zelf zien.

- [x] **Een station dat niet antwoordde werd tien minuten lang afgeschreven** (gevonden en opgelost 2026-12-06)
  Twee foto's van hetzelfde punt boven JFK, minuten na elkaar, op de live site: de eerste las KJFK op 4 km, de tweede las "model". Een curl op dezelfde bbox gaf seconden later veertien stations terug, KJFK erbij. Eén verzoek dat niet terugkwam zette het model op het glas en markeerde dat als vers — `FRESH_MS` is tien minuten, wat klopt voor een waarneming die twee keer per uur komt en niet voor een gat. En de melding zei "no station nearby", wat niet waar was en precies de zin is die iemand had laten zoeken. Nu: een leeg antwoord (geen station in dit vak) houdt tien minuten, een mislukt verzoek één (`RETRY_MS`), de melding zegt welk van de twee het is, en `weather.metarTrouble` draagt de reden zodat elke foto hem afdrukt. `npm run test:weather` legt het vast; tegen `main` falen zeven van de veertien controles. Review vond er daarna de bodem onder: elke clausule die beslist of er opnieuw gevraagd wordt hing aan `fetchedAt`, en dat beweegt alleen als er een rapport wordt aangenomen — bij twee platte bronnen, en bij een gepind station dat zwijgt, beweegt er dus niets en blijft de clausule eeuwig waar. Met een tik van vijf seconden is dat 48 verzoeken per twee minuten vliegen. Een tweede anker (`triedAt`, in de `finally` van `refresh`) legt er een bodem in: niets wordt vaker dan eens per minuut gevraagd, om welke reden dan ook. De gepinde helft van dat lek bestond al.

- [x] **De boven- en onderkant van een wolkendek hadden dezelfde kleur** (gemeld 2026-12-05 door Joris vanuit Brussel en Parijs, gedaan 2026-12-05)
  `sheet()` tekende beide kanten op 0,94 wit. Een wolk is wit omdat de zon erop staat, en die staat op de bóvenkant. Nu krijgt elke plaat zijn eigen `shadingOf(boven, eigen, hoogte, basis, top)`: wat er tussen díé plaat en de zon staat, plus zijn eigen dikte zodra je eronder zit. Gemeten door de pagina uit te lezen in plaats van te fotograferen: onder een gesloten dek op 1.300 voet 0,752/0,760/0,776, met cirrus erboven 0,718, en op 8.000 voet erboven weer 0,940/0,950/0,970.
  **Wat ik hierbij heb moeten terugnemen.** Mijn eerste versie nam de helft van het licht weg en onderbouwde dat met "het dek was lichter dan de heldere hemel die het verving, 201 tegen 182". Die redenering houdt geen stand: een wolkenbasis en een heldere hemel op 35° liggen in werkelijkheid dicht bij elkaar, dus dat is op zichzelf geen fout. Met die helft kwam het plafond op 92 van 255 tegen een grond van 100 — en dán klopt het silhouet niet meer, want overdag is een wolkenbasis altijd lichter dan het veld eronder, dat immers dóór die basis verlicht wordt. Nu een kwart, met die grens als controle in CI (0,800 tegen 0,776), zodat te ver draaien de build omgooit in plaats van stilletjes het beeld.
  Twee echte fouten uit dezelfde review: ik dimde élke wolk in de collectie in plaats van alleen de dekken — bij gebroken cumulus zijn de bezonde flanken juist het helderste in beeld — en ik gebruikte één getal voor de hele hemel, waardoor cumulus de cirrus erbóven afzwakte.

- [x] **De grond heeft nog steeds het weer van zijn eigen opnamedag**
  **2026-12-22** Koel diffuus licht in de globeshader. Sky-check meet 0% bij helder weer, 16% onder OVC en 0% in de wolk. LFLB OVC4800, grijswaardespreiding op het veld links (80,115–432,405) 24,27 → 21,15 en rood/blauw 1,275 → 1,075. Rechtsboven laadden nog tegels. Ingebakken schaduwen blijven deels zichtbaar. Build groen, vlucht 20,4 → 19,3 s.
  De orthofoto's zijn op heldere dagen gevlogen, met hun eigen zon en hun eigen schaduwen erin gebakken. Onder een gesloten dek wordt de foto 21% gedimd, maar de schaduwen blijven staan en de kleuren blijven die van een zomermiddag. Dat is de bodem onder "het weer ziet er artificieel uit" en er is geen helderheidsregelaar die het oplost. Richtingen: het contrast omlaag onder bewolking (schaduwen vullen zich met diffuus licht, dus een lager contrast is fysisch juister dan alleen donkerder), en de verzadiging mee laten lopen. `imageryLayer` heeft `contrast` naast `brightness` en `saturation`, dus de hendel is er al; wat er niet is, is een gemeten instelling.

- [x] **Er is geen plafond te zien**
  **2026-12-22** Periodieke ruis op zes schalen geeft licht en donker aan de onderkant. OVC2400 boven Chambéry vanaf 810 m, tegels klaar. Spreiding grijswaarden 2,82 → 5,81, helderheid 164,1 → 139,9. Nog een vlakke geometrie. Build en sky-check groen, vlucht 21,4 → 23,6 s.
  Bij een gesloten dek op 1.300 voet hoort iets dat laag en dichtbij voelt en naar de horizon toe wegbuigt. Wat er staat is een gelijkmatige plaat zonder structuur: één rechthoek van 90 km met één kleur. De textuur die de midden- en hoge etage wel hebben ontbreekt bij de lage, bewust ("onder een laag dek is er niets te zien dan grijs") — maar dat klopt alleen voor de kleur, niet voor de vorm. Een stratusbasis heeft ribbels en gaten, en dat is precies waaraan je ziet hoe hoog hij hangt.

- [x] **De billboards laten hun eigen stippelpatroon zien**
  **2026-12-22** Middenwolken in losse groepen, de textuur in gebogen banen. Bij 25 billboards, zaad 0x9e37 en straal 60 km ging de mediane afstand tot de dichtstbijzijnde buur van 9,34 naar 2,02 km. Sky-check houdt 107 billboards bij drie lagen.
  Op 1.500 voet boven Parijs staan de wolken van de middenetage als regelmatig verdeelde stippen in beeld. Dat is de `mackerel`-textuur die als motief leest in plaats van als wolk, waarschijnlijk omdat er te weinig billboards op te grote schaal staan.

- [x] **`?cloud=` wil voeten, niet honderdtallen** (gedaan 2026-12-24)
  Drie cijfers of minder is METAR-honderdtallen (`OVC013` = 1.300 ft), vier of meer blijft voeten (`SCT2500`, `OVC28000`, `OVC1300` doen wat ze deden). `cloudsFromParam` in `src/fly/pilotparams.js`.

## Nacht op een helling (2026-12-05)

- [x] **De lampen van Barajas hingen twintig meter in de lucht** (gemeld 2026-12-05 door Joris vanaf zijn tablet, PR #20 van randomlander, gedaan 2026-12-05)
  `nightscape.js` legde alle lampen op één hoogte, de mediaan van vijf probes. Dat klopt voor Schiphol — die is vlak tot drieëneenhalve meter — maar Barajas loopt van 1876 ft bij de drempel van 32R naar 1998 ft bovenaan 18R, dus aan het lage eind stond de hele taxibaanverlichting veertien meter boven de grond. Nu een raster van probes van hoogstens 250 m over alles wat het bestand tekent, bilineair gelezen per lamp; Madrid is 1.482 probes in één aanvraag. Voor en na gefotografeerd vanaf de drempel van 32R met `--lock`: de band in de lucht is weg en de lampen lopen met het perspectief mee de diepte in. Gemeten met de nieuwe `node scripts/surface-check.mjs`; de tabel staat in `docs/flight-view.md`.

- [x] **Straatlantaarns in heuvelland zakken nog steeds in de grond** (gedaan 2026-12-24)
  Met de paal van 8 m meegeteld was echt verdwenen: Annemasse 2,2 % (47 lantaarns), Chambéry en Schiphol 0. Het echte slachtoffer waren de auto's, 0,8 m boven hetzelfde raster: 18–24 % van de weglengte onder de grond, ook op Schiphol. Nu probet `src/fly/nightground.js` elke lantaarn, elk obstakel en baken en elke weg met verkeer om de 50 m op de eigen plek; het raster ligt alleen nog over het veld. `sampleTerrainMostDetailed` haalt tegels, geen punten, dus minder tegels: LFLI 108→65, lantaarns 2,2→0 % in de grond, auto's 18,5→0,5 %; LPPT 88→71 tegels, auto's 18,8→0,8 % (bij de review opnieuw gemeten met `node scripts/surface-check.mjs [--before]`). Wel meer punten: tot 11.770 bij LPPT, KLAX/KMIA/LFPO/KLAS boven de 10.000. `test:night` toetst het tegen een kunstmatige heuvel.

- [x] **Twee rasters over dezelfde grond** (gemeten 2026-12-24, niet samengevoegd)
  Geen extra downloads (Re:Earth-tegels hebben max-age 30 dagen) en het `field.js`-platform bestaat alleen bij een start op de grond. Het nightscape-raster ligt nu alleen nog over het veld (LFLI 56, LFLB 60, EHAM 868 probes i.p.v. ~1.500).

- [ ] **randomlander: `nightscape.js` importeert nu `nightground.js`** (2026-12-24)
  Melden en `npm run check:vendor ../randomlander` draaien, anders resolvet hun kopie niet. De lijst in `scripts/vendor-sync.mjs` heeft hem al.

- [ ] **Nightscape-grond op een tablet meten** (2026-12-24)
  Tot 12.000 probes per veld kost CPU bij het laden, verdeeld per tegel (desktop 0,1–0,2 s bij ~6.000). Niet op echte hardware gemeten.

- [ ] **Drie nieuwe velden voor randomlander bakken** (gevraagd 2026-12-05 door randomlander)
  OMDB Dubai, VTBS Suvarnabhumi en VTBD Don Mueang staan bij hen live en hebben nog geen `public/fly/nightscape/<icao>.json`, dus om 23:17 lokaal in Dubai was het zwart rond het veld en brandden alleen de baanlichten. `scripts/build-nightscape.mjs` draaien voor die drie.

- [x] **Wat het watermasker kost** (bij de review van #21, 2026-12-05)
  **2026-12-22** Luchtkleur op het bestaande masker, met kijkhoek, schemering en bewolking. Cesium blijft de rimpels en glinstering tekenen. Lac du Bourget, helderheid 104,4 → 76,5/255. Beide runs laadden nog tegels, dus geen zuivere effectmeting. Geen extra maskerverzoeken, bestaande kosten en gelijke golfslag op meer en zee blijven. Build groen, vlucht 22,6 → 21,4 s.
  Twee dingen, allebei gemeten, allebei geen reden gevonden om #21 niet te doen.
  · **Bandbreedte.** Gratis op het land — een binnenlandtegel gaat van 60.045 naar 60.051 byte — maar Re:Earth stuurt voor elke tegel die zee raakt het volledige masker van 256×256 byte mee, ook als de tegel hélemaal zee is en één byte had gekund: kust bij Kansai 17.029 → 82.294, open zee 5.733 → 71.342. Een zeezicht wordt een paar megabyte zwaarder waar nu een paar honderd kilobyte staat. Op wifi niets, op mobiel merkbaar. randomlander bood aan er een schakelaar van te maken of het onder 3.000 ft te beperken; dat laatste is precies verkeerd om, want laag boven zee is waar je het ziet.
  · **Binnenwater krijgt zeegolven.** Het masker markeert ook meren en rivieren, en `globe.showWaterEffect` is één schakelaar voor de hele globe. Het meer van Annecy onder 20 cm IGN krijgt dus dezelfde golfslag als de open zee; een alpenmeer op een stille ochtend is spiegelglad. Minder fout dan het vlakke witte vlak dat er stond, maar fout. Een echte oplossing zou een eigen globe-materiaal zijn dat op `materialInput.waterMask` reageert, of de hoogte van de golven aan de grootte van het wateroppervlak koppelen; geen van beide is klein.
  · Het nachtbeeld is wél gemeten en goed: bij een zon van 63° onder de horizon wordt het beeld als geheel donkerder (20,1 tegen 23,0) terwijl de zee golfstructuur krijgt in plaats van een zwart gat.

- [x] **Het verkeer kan met zijn neus in de grond zakken** (ter info gemeld 2026-12-05 door randomlander, gemeten 2026-12-25)
  Gemeten, niet zichtbaar: Cesium vergroot een model alleen zolang het kleiner is dan `minimumPixelSize`, dus het zakken is begrensd op (oorsprong tot wielen) × minimumPixelSize / boldiameter: 0,34 px voor het verkeer op het veld (`tower.js`), 1,76 px in de lucht (`traffic.js`). `test:veld` rekent het uit de modellen en de code na. Wel echt onder de grond: verkeer van bergvelden, want `cruiseLevel` koos FL110 voor een kort stuk, ook vanuit La Paz of Juliaca (Juliaca-Arequipa 1.264 m onder Juliaca). Nu kruist een vlucht minstens 6.000 ft boven het hoogste van zijn twee velden: getekende vluchten onder hun dichtste veld 4 → 0, laagste −1.264 → +774 m. Bij review nagelopen met de oude `movements.js`.
- [ ] **Verkeer kent de grond tussen twee velden niet**: de daling op 3° van Bogotá naar Villavicencio gaat lager over de Cordillera dan de grond ligt. Daarvoor is het terrein langs de route nodig.

## Verharding (2026-12-04)

- [x] **Verharding op elk veld, op aanvraag** (2026-12-24)
  `src/fly/osmpaving.js` stelt de vraag van de bakker vanuit de browser: voor het veld waar je bent (op de grond of onder 1.500 m) en voor het veld vooruit (bestemming, anders onder 3.000 m het dichtstbijzijnde veld binnen 40 km voor de neus). Een maand bewaard in IndexedDB. Tot het antwoord er is, en waar OSM geen baan heeft, tekent hij de verharde banen uit de index. Eén vraag tegelijk, max 24 per pagina, waarvan vooruit ophalen de laatste vier niet mag gebruiken; niets voor grasveldjes. `?paving=baked` is het oude gedrag.
  Nagemeten bij review met `node scripts/paving-survey.mjs` (30 willekeurige velden, 5 per continent): goede verharding 0/30 → 25/30, enige baan 0/30 → 28/30 (de twee zonder zijn onverhard), indexlijn op OSM-baan 36/36.
- [ ] **randomlander: pavement.js is veranderd**: achterwaarts compatibel (optionele `source`, `state.from`/`drawn`), maar hun kopie loopt achter. Melden + `npm run check:vendor ../randomlander`.
- [ ] **Verharding op aanvraag op een tablet meten**: grote OSM-velden (YPDN: 260 taxibanen) tekenen nu net zoveel als een gebakken showcaseveld; niet op echte hardware gemeten.
- [x] **Indexoppervlak: CON, GRS, GRE, GRVL, WAT goed gesorteerd** (2026-12-25)
  `scripts/lib/runway-surface.mjs` kent de FAA-codes; CON (o.a. EDDM, EDDL, KLAX, LSZH) was `other`, GRS/GRE/GRVL ook. Alleen de oppervlakkolom van `index.json` opnieuw gesorteerd uit runways.csv van 2026-12-25 (6.584 banen anders, verder niets). Dobbelsteen PC-24 8.425 → 9.485 velden, A380 899 → 1.186. 409 lange grind- en grasbanen (04V Saguache) kregen een grijze betonplaat, nu niet meer. Banen ≥ 8.000 ft in `other`: 1.000 → 100. Getest in `test:paving`; bij review nagerekend tegen de csv (34.805 van 34.809 gelijk, 4 sinds de bouw in OurAirports bewerkt).
- [x] **Grind- en grasbanen die OSM als grijze baan met verf tekent** (gezien bij review 2026-12-25; 2026-12-27: met `surface`, of zonder als de index die baan `soft` noemt, nu een strook met bakens, zie Grasbanen; niet tegen het echte Overpass-antwoord van 04V/KU81 nagekeken, een antwoord dat al in de browser staat houdt zijn plaat tot het verloopt)
  Bij 04V Saguache en KU81 Cold Meadows (beide nu `soft` in de index) ligt er nog steeds een grijze baan met strepen, nu uit OpenStreetMap (`verharding 04V: 2 vlakken, 92 strepen`, voor en na deze wijziging hetzelfde beeld). Nagaan welk `surface` OSM daar heeft en of een OSM-baan zonder of met onverhard oppervlak nog verf moet krijgen.
- [x] **Verf die over de rand van een smalle baan hangt** (gedaan 2026-12-24)
  Alle verf blijft nu `PAINT_EDGE_M` = 1 m binnen de rand, net als de touchdownzone al deed. De drempel houdt zijn aantal strepen (de breedtecode) en schuift ze dichter op: 3,55 m hart op hart op 18 m, 2,8 m op 15 m, 3,43 m in plaats van 3,6 m op 45 m. Het richtpunt schuift naar binnen en wordt pas smaller als het dichter dan 1,5 m bij de hartlijn zou komen; vanaf 30 m staat het nog op elf meter. Verste verf op 2.000 m, voor/na: 15 m 14,0/6,5; 18 m 14,0/8,0; 23 m 14,0/10,5; 30 m 15,3/14,0; 45 m 22,5/21,5. Getest in `test:paving`; bij review nagerekend en gefotografeerd bij Casper 17/35 (dag en nacht: het richtpunt lag in het gras, nu op het asfalt) en Tingwall.
- [ ] **randomlander: paving.js is veranderd** (smalle-baanverf): melden + `npm run check:vendor ../randomlander`.
- [x] **Baannummers lezen op final** (2026-12-31). Geschilderde cijfers en letters van 18 m lang (was 9,9 m). Op banen smaller dan 13 m worden ze smaller zodat er tot de rand minstens een meter vrij blijft. Op 96 baaneinden 1.155 → 384 verfstukken. `npm run test:paving`.
## Korrel (2026-12-04)

- [x] **De korrelstage liet Cesium crashen op een beeld zonder globe-tegels** (gemeld 2026-12-04 door randomlander, gedaan 2026-12-04)
  `GlobeDepth.update` zet `uniformState.globeDepthTexture` aan het begin van elk beeld op undefined, en het enige dat hem terugzet is `executeCopyDepth`, dat in de lus over frustums met globe-commando's draait. Een beeld waarin geen enkele globe-tegel getekend wordt — de eerste beelden van een vlucht, een titelscherm met de aarde vanuit de ruimte — komt dus bij de postprocessing aan zonder textuur, en `UniformSampler.set` doet `gl.bindTexture(v._target, …)` zonder te kijken. Dat is een TypeError binnen Cesium's render en daarna tekent hij niets meer. Hier gebeurt het niet, omdat onze globe al tegels heeft voordat de stage aangaat; bij randomlander op beeld zes van een vlucht wel. Opgelost in `detail.js` zelf en niet in `main.js`, want `vendor-sync` draagt dit bestand naar hen toe: de stage draait alleen als de textuur er het vorige beeld was.

- [x] **De grove korrellaag sprong elke 41,8 meter** (gevonden bij de review van #19, gedaan 2026-12-04)
  De omwikkeling werkt alleen als de periode een heel aantal van *beide* schalen is. Dat was hij niet: 2,2 x 19 = 41,8 m is negentien fijne cellen en 2,2 grove, dus de grove laag sprong elke 41,8 meter vliegen naar een ander stuk van zijn eigen ruis. De test die dat had moeten vangen vergeleek `periode / FINE` met `COARSE`, wat waar is zolang de periode hun product is, dus die keek nergens naar. Nu grof = 9 x fijn = 19,8 m en een periode van negentig fijne cellen = 198 m, en de test toetst van allebei dat het heel is.

- [x] **De korrel liep met het oog mee in plaats van op de grond te blijven** (gemeld 2026-12-04 door randomlander, gedaan 2026-12-04)
  `wrapOrigin` gaf een array terug en Cesium kan daar geen vec3-uniform mee zetten: `UniformFloatVec3.set` zoekt `.red`, dan `.x`, en gooit als het geen van beide vindt. In de uitgeleverde bundel stript de minifier die else weg — `d(t.red)?...:d(t.x)&&(...)`, gelezen in `/opt/apps/opengeo-sim/public/cesium/Cesium.js` — dus er werd niets gegooid én niets geschreven. De uniform bleef op WebGL's standaard (0,0,0), dus `at = toPoint`, en `toPoint` is de vector vanaf de camera. De ruis was dus een functie van waar iets staat ten opzichte van het oog: precies de vuile ruit waarvan de derde alinea van `detail.js` belooft dat het er geen is. Nu een `Cartesian3`, elke frame in dezelfde. De test toetst eerst het type en dan pas de rekenkunde.
  **Niet gemeten, en dat is het eerlijke antwoord.** Ik heb het drie keer geprobeerd en drie keer bleek de opstelling het probleem in plaats van de code.
  · Zonder vaste camera: controle 94 % — waardeloos, het vliegtuig zakt per run anders op de grond.
  · Met een vaste camera (idee van randomlander, nu `node scripts/shot.mjs "fly.html?..." /tmp/a.png --lock lat,lon,hoogte,koers,pitch`): controle 0,07 %, en korrel aan tegen korrel aan 8,22 %. Daar heb ik te snel "negen keer beter dan de oude" uit geconcludeerd.
  · Diezelfde meting herhaald: 70,51 %, net zo hoog als de oude build. Dus die conclusie was fout en is ingetrokken.
  De oorzaak gevonden met een probe: de camera schoof ruim een meter per vier tienden seconde. De lock schrijft de camera elk beeld vast, dus de *foto* staat stil — vandaar die nette 0,07 % — maar de simulator zet hem daarna weer uit het vliegtuig, en een vliegtuig dat op vijftig meter met snelheid nul geparkeerd staat valt gewoon. Alles wat tussen twee renders uit de camera komt, of uit een frustum dat elk beeld om de scène heen gepast wordt, beweegt dus door. Het hing van het toeval af hoe ver het gevallen was toen de sluiter viel.
  `--lock` wacht nu tot het vliegtuig zelf tot stilstand komt en meldt `BEWEEGT NOG` als dat niet lukt. Het lukt hier niet: na zestig seconden beweegt het nog steeds, en de tegels zijn ook nooit klaar, dus de vloer van de meting ligt op 6,90 %. Wat je daar nog wél uit kunt lezen: korrel-aan tegen korrel-aan geeft exact dezelfde 6,90 % als korrel-uit tegen korrel-uit. De korrel voegt dus **niets** toe aan het verschil tussen twee runs — hij is minstens zo reproduceerbaar als de scène zelf, en die 70,51 % van zonet was een artefact van twee foto's op verschillende momenten in de val.
  Wat wel vaststaat hangt van geen enkele foto af: de uitgeleverde Cesium heeft geen `else` in de vec3-setter, dus een array kwam nooit aan, en met `origin` op nul is `at = toPoint` — de vector vanaf de camera, per definitie schermvast. Met `origin = wrap(camera)` is `at` per constructie invariant onder verplaatsing van de camera. Dat is algebra.
  Open: een opstelling waarin het vliegtuig echt stilstaat (bevroren FDM) en de tegels klaar zijn, zodat de vloer laag genoeg wordt om het effect te kúnnen meten.

## Velden (2026-12-04)

- [x] **De dobbelsteen zette je op een militaire basis** (gemeld 2026-12-04, gedaan 2026-12-04)
  Gemeld door Joris, voor de tweede keer, vanaf de stand op Cervia. Geteld over de pool waar de dobbelsteen uit trekt: 425 van de 8.857 velden zijn een luchtmachtbasis, dus een worp op de eenentwintig. `src/fly/military.js` leest het aan de naam en `dice.js` slaat ze over; `?start=LIPC`, de zoekfunctie en de kaart blijven werken, de dobbelsteen kiest er alleen zelf geen meer. De woorden zijn hoofdletterongevoelig, de afkortingen niet — JavaScript's `\b` is ASCII, dus een accent is een woordgrens en een hoofdletterongevoelige `\bNAS\b` gooide In Aménas en S. Girėnas eruit. Een veld dat twee keer genoemd wordt, een keer voor elke helft — Darwin International Airport / RAAF Darwin — blijft: daar is wel een terminal. Vijf velden die alleen hun militaire helft in de naam hebben en toch lijndienst krijgen staan bij ident op een lijst. `npm run test:military`, 204 controles over de echte index.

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

- [x] **`?time=22:30` is browsertijd, niet veldtijd** (gedaan 2026-12-24)
  `?time=22:30` is nu de klok van het veld: de zone komt bij de start één keer van Open-Meteo (`timezone=auto`, 4 s timeout, alleen bij `?time=HH:MM`), zonder antwoord de nautische zone (lengtegraad/15). `?time=22:30Z` is UTC. KJAC `?time=22:00` vanuit Amsterdam: zon +19,4° → −54,4°; `?start=KJAC&time=22:30` geeft hetzelfde beeld als `time=2026-12-25T05:30:00Z`. `npm run test:pilotparams`.
- [x] **De standaardtijd is alleen in Europa ochtend** (2026-12-25)
  Zonder `?time=` zet de start, en een sprong, de klok op het moment waarop de zon boven die lengtegraad staat zoals boven Chambéry (`morningInstant` in `pilotparams.js`, vier minuten per graad, geen zone, geen verzoek). Velden in het donker 20.154 → 0 van 29.460, zon onder 10° 22.386 → 24 (polen); KJAC zon −46,6° → 27,5°. Chambéry ongewijzigd, elke `?time=` ook. `npm run test:pilotparams` telt het over de hele index. Open voor Joris: standaard de echte tijd (zie hierboven).
- [ ] `npm run test:pilotparams` in de `build`-job van CI (`.github/`, wacht op Joris).

- [x] **Gebouwen schalen niet wereldwijd** (2026-12-24, eerste stap gebouwd)
  Buiten de vakken en Nederland komen de gebouwen nu op aanvraag uit Overture Maps' gebouwenarchief (PMTiles, range requests, CORS open, ODbL); de release wordt bij het starten in de STAC-lijst opgezocht, want Overture bewaart er maar twee. Overture boven OpenFreeMap gekozen: 33-47 % meer gebouwen in Lagos en Nairobi en tien keer meer rond Kumasi (zie `docs/buildings.md`). `src/fly/buildingstream.js`: binnen 1,5 km elke voetafdruk met hoogte (zoom 14), tot 6,5 km de grotere zonder hoogte (zoom 13); een cel wisselt pas als het nieuwe niveau compleet is. Begrensd: 40 cellen, 2.000/700 gebouwen per tegel (tablet 800/250), drie verzoeken tegelijk, decoderen in een worker, niets boven 4.500 m AGL. `?buildings=0` zet het uit; `npm run test:buildings` en `test:buildings:sky`. São Paulo nagemeten in de review: 24.000 gebouwen in 26 s.
- [ ] **Hoogte op afstand**: de zoom-13-tegel heeft geen hoogtes, dus voorbij 1,5 km zijn de torens van São Paulo dozen van 9 m. Volgende stap: een eigen klein skyline-archief (gebouwen boven ~20 m, met hoogte). Bak-taak.
- [ ] **Ramen 's nachts** op gestreamde gebouwen, en binnen een vak de kleine huizen uit de stroom aanvullen.
- [ ] randomlander: `scenery.js` haalt palet en gevelshader nu uit `facade.js` (samen synchroniseren); melden met `bot-msg`.
- [ ] `npm run test:buildings` (offline, seconden) in de `build`-job van CI zetten (`.github/`, wacht op Joris).
- [x] **Gebouwen op de startbaan** (2026-12-25)
  Overture vult OSM aan met door Google/Microsoft getraceerde footprints, en die modellen zien baanmarkering als daken: bij FAGG George stond 260 m voor de start op baan 11 een blok van 9 m hoog. De stroom laat nu getraceerde footprints vallen waarvan het midden op een baanstrook ligt (OurAirports-einden, halve breedte + 20 m, 30 m voorbij de einden); OSM blijft staan. `npm run test:buildings -- --runways 15 11`: 86 op een baan bij 28 van 90 velden → 4 (OSM). In de review nagemeten met seed 7 (36 velden): 88 → 20, de rest OSM. FAGG, WIDD en HKJK in de cockpit: muur weg, de baan is vrij.
- [ ] **Getraceerde footprints op taxibanen en platforms** (geparkeerde vliegtuigen als dak?): de index heeft geen taxibanen. Met de OSM-platforms van `osmpaving.js` kan het voor het veld waar je bent. Eerst meten hoe vaak.
- [ ] `npm run test:buildings:sky` hangt op deze server na vijf plaatsen in één tab (`Runtime.evaluate silent for 120 s`), ook op `main`.

- [x] **Lichten op ander verkeer zijn van randomlander** (2026-12-03, bij hen gebouwd)
  De lampenset is naar ze toe gestuurd — rood bakboord / groen stuurboord over 110°, wit achter over 140°, rood baken 45 flitsen/min vanaf motor aan, witte strobes 60-90/min op de baan en in de lucht maar uit op het platform — en staat sinds hun PR #6 in `src/trafficlights.js`, op `sky.state.night`. Zij tekenen ander verkeer ook in 3D, niet alleen op de kaart, dus de lampen zitten op de modellen. Grondverkeer tekenen ze al: model op de grond geklemd, koers uit de beweging als de transponder er geen stuurt.

- [x] **Er zat geen oog tussen de wereld en het beeld** (gevraagd 2026-12-04, gedaan 2026-12-04)
  Joris' vraag was hoe dit zo echt wordt dat een kijker niet ziet dat het namaak is. Het eerste antwoord daarop gaat niet over geometrie: een kijker beslist in de eerste seconde, en bijna niets van dat besluit gaat over waar de gebouwen staan. Het gaat over of het licht zich gedraagt. Deze simulator had daar niets voor — de scène werd gerenderd en getoond, zonder belichting, zonder reactie op helderheid, zonder lens.
  `src/fly/optics.js`, met twee soorten effect uit elkaar gehouden. **Het oog** staat standaard aan, want dat is hoe in het vliegtuig zitten is: een pupil die opengaat in het donker en dichtknijpt in de wolk (asymmetrisch, 0,35 s dicht en 2,4 s open, zoals een echt oog), en gloed om iets dat veel helderder is dan zijn omgeving. **De camera** staat uit tot `?film=` erom vraagt: korrel, kleurscheiding naar de randen, een dieper vignet. Dat zijn artefacten van een lens en een sensor, en wie in een cockpit zit ziet er geen van. Dat is precies de schakelaar voor filmen.
  Plus trilling: een vliegtuig staat nooit helemaal stil. Het neuswiel vindt elke voeg in het beton, meer naarmate het sneller rolt, en boven de tachtig knopen wordt het weer glad omdat de wielen eroverheen scheren in plaats van erin te vallen. Centimeters, maar het is het verschil tussen een camera in een vliegtuig en een camera op statief.
  Twee dingen die alleen een foto kon vinden. Cesium's `highDynamicRange` leek precies de knop die dit bestand zoekt en sloopte de nacht: die tonemap gaat ervan uit dat wat binnenkomt belicht is, en onze globe is bewust ongelicht (een orthofoto draagt de zon van zijn eigen ochtend al). Gemeten op een nachtnadering op Schiphol: lucht van zwart naar een witte verloop, grond van zwart naar olijf, beeld van 20 naar 66 van de 255. Nu `?hdr=1` voor wie het wil zien. En de kleurscheiding stond op 0,9 waar duizendsten horen — driehonderd keer te veel, wat op een beeld dat uit puntlichten bestaat elke lamp in een rode, een groene en een blauwe splitste.

- [x] **Verharding op ooghoogte** (gevraagd 2026-12-04, gedaan 2026-12-04)
  Gemeld door randomlander: Joris volgt toestellen tot aan de gate, en op ooghoogte is alles voor de neus een vlakke bruine veeg — geen asfalt, geen markeringen. Nagedaan op Schiphol op 47 ft: wij hadden precies hetzelfde. Dat onze sim scherp op een baan start kwam niet van de luchtfoto maar van de negen ingemeten velden, waar het beton geometrie is.
  Het is geen tegel-queue en geen resolutie maar de kijkhoek: met het oog op 5 m en de neus 200 m vooruit kijk je onder anderhalve graad op het vlak, en een texel van 25 cm beslaat dan tien meter in de kijkrichting. Anisotropisch filteren valt af — randomlander wees erop dat Cesium dat al op het GPU-maximum zet. De enige weg is het beton tekenen.
  `src/fly/paving.js` is de rekenkant zonder Cesium: een hartlijn met een breedte wordt een lint (verstekken door de richtingen van de twee benen te middelen, wat op de flauwe bochten die een taxibaan heeft niet van een echte fillet te onderscheiden is en geen punt kan opleveren bij een haarspeld), en daar komt de verf op — hartlijnstrepen van 30 om de 50 m, drempelbalken waarvan het *aantal* de gepubliceerde code voor de breedte is (acht voor dertig meter, twaalf voor vijfenveertig), en richtpunten op vierhonderd meter als de baan lang genoeg is om er een te hebben. `src/fly/pavement.js` tekent het als grondprimitieven: vormen zonder eigen hoogte, gedrapeerd op het terrein zoals een schaduw. Dat is geen afkorting — met een eigen hoogte zouden dit bestand en het vliegtuig elk een eigen mening over de grond hebben, en dan zakken de wielen erin of zweeft het toestel erboven.
  De vorm van het JSON is die van randomlander, op schrift afgesproken, zodat dezelfde module hun finder-data en onze bak tekent. `scripts/build-paving.mjs` bakt hem hier uit Overpass; zij halen hem per veld op. De negen ingemeten velden worden overgeslagen, want daar ligt al een opgemeten vlak. Gemeten: Schiphol 596 vlakken en 1.198 strepen, Lissabon 194 bij hen. Een laag per soort en in de volgorde waarin ze gebouwd zijn, want grondprimitieven vechten per beeldpunt om wie bovenop ligt.

- [x] **"Je moet kunnen zien dat het koud en zonnig is"** (gevraagd 2026-12-04, gedaan 2026-12-04)
  Joris na een ochtend in Rome: 1 °C, helder, vroeg, en het beeld voelt neutraal, terwijl Brussel in BCFG meteen goed leest. Mist werkte en kou niet, en dat is geen klein gat: de helft van wat iemand vertelt wat voor dag hij ziet is kleur, nog voor hij een vorm heeft herkend.
  `src/fly/airtint.js`. Van de drie voorgestelde richtingen zijn er twee afgewezen en dat staat er ook bij, zodat ze niet opnieuw voorgesteld worden. Rijp op het gras kan niet eerlijk: de grond is een orthofoto en niets in dit programma weet welke pixel gras is en welke een geploegde akker, dus een rijptint is een tint over heel Lazio. Zonneschittering overkomt een lens, niet het weer, en hoort dus in `optics.js` achter `?film=`. Blijft over de kleurtemperatuur, en dat is ook de enige met een meetbaar antwoord: de verhouding rood tot blauw in het beeld.
  De natuurkunde staat erbij. Koude droge lucht draagt weinig waterdamp en weinig aerosol, Rayleigh wint, de hemel is diep blauw en de verten blijven scherp. Warme vochtige lucht draagt veel meer en grotere deeltjes, Mie neemt het over en die verstrooit elke golflengte ongeveer even hard — dus de hemel verbleekt naar wit, de verte wordt melkig en de zon zelf wordt rood. Het dauwpunt is de meting die de twee scheidt, want de spreiding tussen temperatuur en dauwpunt *is* hoe ver de lucht van verzadiging af is. En een lage zon is goud wat de thermometer ook zegt.
  Geen enkele hue-rotatie op de grond: dat is hoe je paars gras krijgt. De knoppen zijn verzadiging, gamma, en de kleur van de atmosfeer zelf — en daar zit het effect ook echt. Gemeten boven Fiumicino, dezelfde plek en dezelfde minuut: rood/blauw 0,66 bij 1 °C met twaalf graden spreiding tegen 0,96 bij 24 °C met drie. De eerste afstelling was twee keer te sterk en liet de grond van olijf naar donkergroen gaan, wat niet leest als een andere dag maar als een ander land. `?tint=0`, `?temp=`, `?dew=`.
  Eén ding kwam boven water en is níet van mij: er staat een donkere navyband op de horizon, ook met de tint uit. Zie het punt hieronder.

- [x] **Er zat geen vliegtuig om het beeld heen** (2026-12-04)
  De goedkoopste realisme-vermenigvuldiger die er is, en die hadden we niet: de camera zat op het oog van de piloot en keek naar niets dan wereld. Een kijker leest dat in de eerste seconde zonder te kunnen zeggen waarom — er zit geen vliegtuig omheen, dus het is geen beeld uit een vliegtuig.
  `src/fly/windows.js`, een SVG over het beeld. Het dekt juist het deel van het scherm af waar een gedrapeerde foto er het slechtst uitziet (de nabije grond in de onderhoeken), het geeft het oog iets op vaste afstand om de rest tegen af te meten, en het beweegt mee als je je hoofd draait — wat geen hoeveelheid terreindetail kan nadoen.
  **Uit tenzij `?film=`**, met opzet. `hud.js` zegt in zijn eerste regel dat dit bewust geen PC-24-paneel is en dat het de bedoeling is om de vallei te vliegen en uit het raam te kijken. Dat is een beslissing die iemand expres genomen heeft; filmen is het geval waarin hij niet opgaat, dus daar verschijnt het frame.
  Het getal dat het meest uitmaakte is waar de middenstijl staat: **niet** in het midden van het beeld. De linkerstoel zit een halve meter links van de hartlijn van het vliegtuig, dus vanuit die stoel staat de stijl rechts van recht vooruit. In het midden getekend liep hij dwars door de kunstmatige horizon, wat geen cockpit doet, en las hij als een balk over de instrumenten in plaats van als een deel van het vliegtuig.
  Getekend en niet gefotografeerd, om dezelfde reden als al het andere hier: een foto van een cockpit is van wie hem gemaakt heeft.

- [x] **Korrel terug in grond die vlak getrokken is** (2026-12-04)
  Het tegenstuk van de verharding. Op een luchthaven is het antwoord op de scherende kijkhoek om de foto niet meer te laten zien en het beton te tekenen; daarbuiten is er niets te tekenen, want de wereld is akkers en daken en bos en niemand gaat Europa modelleren.
  Dus: geef de uitgerekte grond zijn hoogfrequente variatie terug. Dat is de oudste truc in terreinweergave en hij werkt om een reden die het opschrijven waard is — het oog beoordeelt een oppervlak niet op zijn kleur maar op of die kleur *verandert* op de schaal van dat oppervlak. Een grijze veeg en een grijze weg zijn dezelfde kleur; wat de ene tot weg maakt is dat hij korrel heeft. De korrel hoeft niet de juiste korrel te zijn. Hij moet er zijn.
  Drie dingen maken het eerlijk in plaats van vuil op de lens. Hij zit vast aan de wereld en niet aan het scherm (ruis die met de camera meebeweegt leest binnen een seconde als een vieze ruit). Hij is het sterkst precies waar de uitrekking zit: de normaal komt uit de afgeleide van de gereconstrueerde positie, dus de hoeveelheid is evenredig met hoe ver van recht-op de grond staat, en een dak van boven gezien — dat de foto prima weergeeft — krijgt vrijwel niets. En hij dooft uit met de afstand, want voorbij een paar honderd meter is een texel weer kleiner dan een pixel.
  Twee dingen die uren kostten. De diepte: `depthTexture` met `czm_readDepth` is het paar dat er logisch uitziet en in een postprocessing-trap leeg terugkomt — wat leest als een wereld op oneindige afstand en een shader die stilletjes niets doet. Cesium's eigen shaders lezen `czm_globeDepthTexture` met `czm_unpackDepth`. Gevonden door de dieptebuffer op het scherm te schilderen en een witte rechthoek te krijgen. En de precisie: een punt op de aardbol ligt zes en een half miljoen meter van het middelpunt en een float kan dat niet op de centimeter, dus de absolute positie wordt nergens gevormd — alleen de vector vanaf de camera, met de camerapositie al omgewikkeld tot binnen een ruisperiode, uitgerekend op de processor waar de getallen dubbel zijn.
  Gemeten op de drempel van Schiphol met het oog op vijf meter, tegen een controle van twee identieke beelden: 754.500 beeldpunten veranderen waar de scène zelf er 67.011 beweegt. Die controle moest er zijn — een eerdere meting vanuit de lucht leek een groot effect en was wolken die anders geplaatst waren. `?grain=0`, `?grain=0.6`.

- [x] **Google's fotogrammetrie aangezet achter een vlag** (2026-12-06)
  De enige echte afkorting naar "niet van echt te onderscheiden": Google Photorealistic 3D Tiles, fotogrammetrie van een groot deel van de wereld, werkt rechtstreeks in CesiumJS. Een dag werk om te zien wat het met onze nadering doet, en dan een eerlijk besluit.
  Prijs opgezocht op 2026-12-04, SKU C6E1-98B2-DBD0 "Map Tiles API: Photorealistic 3D Tiles": 1.000 gratis per maand, daarna $6,00 per 1.000 tot 100.000, aflopend naar $2,40 boven de vijf miljoen. De eenheid is het root-tilesetverzoek en niet de tegel — Google zegt het nergens in een zin, maar de quotapagina wel van de andere kant ("maximum 10.000 root tileset queries per day", "unlimited renderer-originating tile requests"), en een sessie dekt drie uur tegels. Reken op een tot zes root-verzoeken per vlucht: bij honderd vluchten per dag $12 tot $100 per maand, bij duizend $170 tot $950, en dan is het dagplafond ook in zicht. De sleutel staat in de browser van een publieke site, dus domeinbeperking plus een factureringsplafond is geen luxe.
  De sleutel is er sinds 2026-12-06, geplaatst door de vps-mgmt-sessie op /opt/apps/opengeo-sim/public/keys.json, beperkt tot Map Tiles en tot referrer https://opengeo.ai-tigers.com/*, met 50 root-verzoeken per dag en een budgetalarm. Zelf gemeten tegen tile.googleapis.com: met de juiste referrer 200 en een tileset met vier children, zonder referrer 403, met een vreemde referrer 403. Dus de sleutel werkt en de beperking werkt.
  Aangezet met `?tiles=google`, en alleen daarmee. Het vervangt de wereld in plaats van erbij te komen: de globe gaat uit, onze eigen vakken worden niet gebouwd, en niets van hen wordt met iets van ons gecombineerd — dat is precies wat de voorwaarden vragen en het maakt de vlag tegelijk een eerlijke A/B. Het vluchtmodel merkt het niet, want de grondhoogte komt van `sampleTerrainMostDetailed` op de terrain-provider en die blijft antwoorden met een verborgen globe. `npm run test:google` draait in CI en eist dat de eigen wereld blijft staan als de sleutel ontbreekt, wat de toestand is van elke fork.
  Wat nog niet gemeten is: of het er beter uitziet. Dat kan alleen op de gedeployde site, want de sleutel is daaraan gebonden. Staat hieronder.
  De open tegenhanger blijft de moeite waard, want die mag je houden: nationale 3D-gebouwenbestanden met echte dakvormen — 3D BAG, swissBUILDINGS3D, de LoD2-sets van de Duitse deelstaten, BD TOPO — land voor land, zoals de luchtfoto's.

- [ ] **Vlak grijs beton is het zwakste punt dat er nu staat** (gemeld 2026-12-06 door Joris via randomlander: LAX leek "plain graphics van een race game uit de jaren 90")
  randomlander haalt voor hun tien Amerikaanse velden eenmalig luchtfoto's op uit USGS NAIP Plus (publiek domein, 15 cm tot 1 m, ~27 s per verzoek dus niet live bruikbaar; zij serveren ze zelf, z18 over het veld en z17 tot 6 km) en zetten ons getekende pavement uit waar die foto er is. Terecht: echte verf en echt rubber verslaan vlak grijs. Hun script: `scripts/bake-ortho.py` in hun repo.
  Twee vragen die zij stellen en die wij moeten beantwoorden:
  1. Een modus voor `pavement` met **alleen de verf en niets van het grijs**, voor velden waar de ortho 25-50 cm is (de Europese luchtfoto's, GSI in Japan). Dan staat de verf scherp op een echte foto in plaats van op een getekende plaat. Dat is waarschijnlijk een kleine wijziging: de slabs weglaten en de markings houden.
     Gedaan 2026-12-24: `pavement.slabs(false)` / `?paving=paint` tekent alleen de verf (drempelstrepen, hartlijn, nummers, gele taxilijnen) op de luchtfoto; Schiphol 2 grondprimitieven in plaats van 19, dezelfde verf. Getest in `test:beton`. Niet automatisch en niet standaard: bij ons blijft het beton. Let op dubbele verf waar de OSM-as of de drempel afwijkt van de foto. Open: een `auto`-stand per dekking van een scherpe luchtfoto, na een oordeel van Joris over het beeld.
  2. **Textuur in plaats van vlak grijs** waar er geen goede foto is. De korrel uit `detail.js` zit op de globe en niet op onze eigen geometrie, dus het beton krijgt er niets van mee — dat is precies waarom het beton vlakker leest dan de grond eromheen.
  Punt 2 is het echte werk en het raakt dezelfde waarneming als de nachtmuren: onze eigen geometrie wordt vlak gekleurd terwijl alles eromheen belicht en gekorreld is.

- [ ] **Een nadering twee keer vliegen en naast elkaar leggen**
  Manhattan op onze eigen wereld en dezelfde nadering met `?tiles=google`, beide op de gedeployde site, en dan een eerlijk oordeel over wat de fotogrammetrie wel en niet oplevert op honderd meter. Kost twee van de vijftig root-verzoeken per dag. Dit is het antwoord op de vraag van Joris van 2026-12-05 of die Google-tegels helpen; de vlag is er nu, het oordeel nog niet.

- [ ] **Grondcontact in Google-modus komt van onze DEM, niet van de fotogrammetrie**
  In `?tiles=google` kijk je naar Google's grond en landt het toestel op onze 30 m DEM. Die twee verschillen, en op een baan is dat het verschil tussen wielen op het beton en wielen erin. Zolang de vlag voor kijken is, is het een voetnoot; wil je er echt in landen, dan moet de hoogte van `scene.sampleHeight` tegen de tileset komen, en dat is alleen betrouwbaar voor wat op dat moment geladen is.

- [ ] **Een donkere band op de horizon**
  Zichtbaar op elke heldere dagfoto, ook met `?tint=0`, dus ouder dan de kleurtemperatuur: tussen de lucht en de grond staat een smalle donkerblauwe strook. Vermoedelijk dezelfde `groundAtmosphereColor` die in `sky.js` al een keer een navy-out veroorzaakte — de Rayleigh- en Mie-verstrooiing uitgerekend voor waar de camera is, die vlak boven de horizon niet aansluit op de hemel erboven. Het valt pas op sinds de hemel bij vochtige lucht oplicht.

- [x] **OSM tagt bijna geen hoogte op masten** (2026-12-25)
  Elke mast/toren/schoorsteen heeft nu een hoogte (`scripts/lib/obstacle-height.mjs`): getagd, anders `building:levels`×3+1,5 (dezelfde regel als de gebouwen), anders de mediaan van de getagde van die soort (lichtmast 30 m, zendmast 25 m). Geschat staat in de data als `[lat, lon, h, 1]`. Nagerekend uit de cache: 410 van 2.802 getagd, obstakellampen 35 → 36 (Wells Fargo Tower bij KLAS, 18 verdiepingen → 56 m; echt ~85 m, maar de lamp staat zo op het dak dat wij tekenen). Bewust haalt geen standaard de 45 m: ongetagde masten zijn licht- en GSM-masten van 25-30 m.
- [ ] **Obstakellicht volgens het transitievlak, niet alleen 45 m** (beslissing Joris)
  Annex 14 wil ook licht op alles wat door het 1:7-vlak naast de baan steekt; met de geschatte hoogtes volgens een ruwe telling (niet nagerekend, script niet in de repo) zo’n 200 masten in de gebakken velden (SFO 35, EHAM 26, EDDM 24…), vooral platformlichtmasten. Verandert het beeld op de showcasevelden: eerst op GPU-foto's bekijken. Daarna: terreinhoogte t.o.v. het veld (een mast op een heuvel bij Chambéry). En: 3 m per verdieping is laag voor kantoren (Wells Fargo Tower is 4,7 m per verdieping).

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

- [x] **De autopilot duwt de neus omlaag als je hem vlak na het opstijgen aanzet** (gevonden 2026-12-02, opgelost 2026-12-25)
  Breder dan de Concorde: P tussen 40 en 400 ft zette 16 van 24 overdrachten op de grond, alle vier de toestellen. Nu: snelheidsbescherming onder 500 ft agl niet lager dan horizontaal (volledig vanaf 2.000 ft), met ALT gearmeerd vloer + 3 kt en onder de vloer gashendel alleen vooruit, hoogte onder 1.000 ft agl naar boven afgerond en vooruit gelegd op de klim (omlaag alleen boven 1.000 ft), pitchcommando max 3°/s. `npm run test:autopilot`: 152 van 152 goed. Zie docs/flight-view.md, "P, with the wheels just off".
- [x] **A380 en Concorde komen op de autopilot niet tot rust op een hoogte** (gemeten 2026-12-25, opgelost 2026-12-25)
  Het zat toch in de hendel: de autothrottle zag niet wat de snelheid al deed (V·dV/dt ÷ g ontbrak in de energiesom). Met een derde daarvan erbij, vlak op 5.000 ft, een minuut gemeten: hendelweg A380 5,9 → 0,00, Concorde 8,6 → 0,00, hoogte ±47 / ±27 ft → binnen 5 ft. Prijs: 50 kt erbij duurt nu 36-50 s in plaats van 12-32 s (A320 250 → 300 kt: 20 s → 44 s); met het hele trendterm was het ruim twee minuten. `npm run test:autopilot` meet het. De route-autopilot heeft de oude autothrottle nog (niet gemeten).
- [x] **Met ALT gearmeerd vliegt de autopilot niet onder vloer + 3 kt, ook als er een lager getal in het vakje staat; het vakje zegt dat niet** (opgelost 2026-12-25)
  Het glas zegt nu `MIN 203 kt` in plaats van het gekozen getal zolang de vloer wordt gevlogen; met flaps en wielen uit komt het gekozen getal vanzelf terug.
- [ ] `npm run test:autopilot` in de `build`-job van CI (`.github/`, wacht op Joris).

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

- [x] **Een baan die ATC heeft uitgegeven blijft de baan, ook als je andersom landt** (gezien 2026-11-30, opgelost 2026-12-25)
  `linedUp()` in `approach.js`: binnen 6° van de hartlijn, koers binnen 25°, 400 m–10 km uit, hooguit 2.500 ft boven de drempel. Draai je zo de finale in voor het andere einde, dan wordt dat de baan in gebruik (via `useRunway`, dus ook in de flare en op de grond), met een melding. De windbaan van de bestemming geeft meteen toe; een baan die je bij ATC vraagt terwijl je al op finale voor de andere zit, blijft staan (anders leek de knop niets te doen). Circuit, klim-uit, hoog overvliegen en flare tellen niet.
- [x] De toren (`tower.js`) hield zijn eigen landingsbaan en zag je niet als je op 05 landde, tegen zijn verkeer in (opgelost 2026-12-28)
  `aerodrome.js` kent nu alle baaneinden (`ends`): op finale voor het andere einde ben je `against`. Geen vertrekker lijnt op binnen 21 km, landers komen achter je; vanaf 9 km geeft de toren je de baan als `against()` niemand vindt, anders een doorstart met de reden. Getekend veld, 20 naderingen: de oude code zag je 0 van 20 keer; nu stil veld 14, druk veld 1 van 20 de baan, en dan niemand in de weg. `test-aerodrome.mjs` (in `test:veld`), `docs/flight-view.md`. Review 2026-12-28: rebase op #151, conflict met #144 (druk veld bij aankomst) opgelost met beide kanten; hersteld: op finale voor een ongebruikte parallelle baan werd je voor de baan ernaast geklaard, en een klaring voor het ene einde gold ook nog voor het andere. `tower.js` los in Node gevlogen op LFLB, EHAM, EGKK, LFBO en LFMN: klaring en doorstart kloppen. Build, `test:veld`, `test:approach`, `test:fdm` groen; nieuwe test faalt op de oude `aerodrome.js`.
- [ ] **Joris kijkt**: `?start=LFLB`, circuit, landen op de andere kant: "cleared to land" op een stil uur; op `?start=EHAM` een doorstart, en geen lijnvliegtuig dat je tegemoet komt.
- [ ] Nog niet: een strip zonder toren houdt zijn landers niet voor je vast; finale voor een parallelle of kruisende baan die niet in gebruik is krijgt geen antwoord; "that is now the runway in use" verschijnt ook als de toren je daarna rondstuurt.
- [ ] randomlander: `approach.js` heeft er een export bij (`linedUp`), achterwaarts compatibel. Melden + `npm run check:vendor ../randomlander`.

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
- [x] **Taxiroute kent geen holding points en geen verkeer** (2026-11-24)
  **Gedaan 2026-12-22:** `aerodrome.js` en `tower.js`: ander verkeer op de echte taxibanen, klaringen en wachten voor de baan.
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
- [x] **OurAirports publiceert een ware koers en wij gebruiken het baannummer** (2026-11-27) — opgelost via de kompasafwijking (2026-12-27, "Banen op hun kompaskoers"); `le_heading_degT` staat maar bij 743 banen zonder einden.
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

## Luchtfoto's laden niet tot detail (2026-12-12)
- Joris op EDLE (`?start=EDLE&from=stand`): grond bleef een groene waas, ook de kaart. NRW-WMS zelf antwoordt in 0,3 s met CORS voor onze origin. Headless: globe rendert tot level 16–23 maar de detail-lagen (NRW, NAIP) krijgen 0–2 verzoeken; ~100 imagery-loads blijven in `_tileLoadQueueMedium`. Headless haalt maar ~1 fps, dus niet bewezen dat het in een echte browser dezelfde oorzaak is. Uitzoeken: 27 imagerylagen per tegel, `maximumScreenSpaceError 1.5`, laadbudget per frame.
- Beton/nacht/bakens voor EDLE zijn nu gebakken.

## VS
- Mountain Air (2NC0) gebouwd met USGS 3DEP-hoogtes en NAIP-laag (60 cm, heel de VS zonder Alaska/Hawaii). Kandidatenlijst voor meer unieke Amerikaanse velden: zie het gesprek van 2026-12-12; nog kiezen.
- [x] Mountain Air "distorted" (Joris, 2026-12-12): links van de baan uitgerekte fotowanden. Oorzaak: rond een gebouwde baan wordt de 30 m-terreinmesh 16 m breed weggesneden en ligt er een vlak plateau (26 m); waar de grove mesh hoger ligt dan de lidar-baan staan wanden. Op een bergkam met bos (de grove mesh ziet waarschijnlijk boomtoppen) gebeurt dat overal. Fix-idee: het plateau als talud laten aflopen naar de gemeten hoogte van de mesh op de rand, gemeten bij het laden zoals `measureDatum`. Geldt ook voor de zes nieuwe VS-velden.
  **2026-12-22** 2NC0 heeft twee taluds uit 174 hoogtes in dezelfde meetronde als de baan. Op 16 m van de as week het vlakke plateau gemiddeld 1,88 m af van de mesh (ongesmoothd profiel), nu liggen de randpunten binnen 0,001 m van de meting. Bij ontbrekende metingen blijft het oude plateau. NAIP voor de VS gebruikt 512 px op z17 i.p.v. 256 px op z18, dezelfde resolutie. Eén proefvak 28,3 s tegen vier losse aanvragen van 28,6 s, timeout na 45 s, 21,4 s en 30,1 s. Viermaal minder aanvragen voor dit oppervlak, geen bewezen viervoudige tijdwinst. Beide foto’s nog zonder detail. Build groen, vlucht 19,3 → 21,8 s.
- [x] **Overdracht tussen frequenties** (2026-12-26): `desks.js`, echte frequenties uit OurAirports (`scripts/build-frequencies.mjs`).
- [x] **Samenvattingsfilmpje na de vlucht** (2026-12-26): `highlights.js`, `film.js`. Verschijnt na de landing zodra je stilstaat.
- [ ] Radio: area control (Brussels Control) tussen departure en approach op lange vluchten; velden zonder toren (CTAF); clearance delivery.
- [ ] Film: opslaan als video testen op Joris' Mac (Safari en Chrome).
- [ ] Van randomlander (2026-12-26): met `?air=0` zie je midden in een dichte wolk de grond erdoorheen. Hun `src/incloud.js` dekt dat af en mag overgenomen worden.
- [ ] Volgcamera: `chaseEye` staat binnen `frame()` in main.js en begint elk beeld opnieuw, dus het bedoelde naijlen werkt niet. Eerst bekijken of het met naijlen beter is (bij 150 m/s raakt hij ~50 m achter).

## Wind op hoogte (2026-12-28)

- [x] **Boven 600 m was de wind de windzak × 1,8, op elke hoogte** (2026-12-28)
  Nu de wind van het weermodel op de hoogte van het toestel (`src/fly/aloft.js`, Open-Meteo, één verzoek per 80 km of half uur); tot 200 m boven de grond blijft het de wind van het station. Een sprong in de wind (voorspelling komt binnen op kruishoogte, wind aan/uit) wordt met 1,5 kt/s ingelopen. `npm run test:aloft`.
- [ ] Temperatuur op hoogte komt nog van het station (één ISA-afwijking voor alle hoogtes); kan mee in hetzelfde verzoek.
- [ ] De 20° draaiing met de hoogte draait op het zuidelijk halfrond de verkeerde kant op; ander verkeer voelt de wind niet.
- [ ] randomlander melden dat `weather.js` veranderd is (`vector()` heeft een optie `aloft`; zonder die optie blijft alles gelijk) en `npm run check:vendor ../randomlander` draaien.
- [ ] `npm run test:aloft` in de `build`-job van CI zetten.

## Overgenomen van randomlander (2026-12-28)

- [x] **Hun reparaties staan nu ook hier, en `check:vendor` controleert zichzelf** (2026-12-28)
  Gele taxilijn die zichzelf kruist (`paintRibbons`, VTBS), Cesiums eigen lucht blijft tot de onze echt klaar is (`airCanOwnSky`). `vendor-sync.mjs`: `outlines.js` ontbrak; een gepubliceerd bestand waarvan een import niet gepubliceerd is, stopt het script nu, en bij een verouderde `runwayfixes.json` waarschuwt het over de index.

## Routekaart en brandstof (2026-12-28)

- [x] **Plankaart: route langs bakens, en of je mag vertrekken met hoeveel brandstof** (2026-12-28)
  `routeplan.js`, `planmap.js`, `performance.json` (gemeten), `navaids.json`. `docs/route-planner.md`. `npm run test:routeplan`, `test:routeplan:page`.
- [ ] **Stap 2: luchtruim op de kaart** (Luik, Charleroi, Parijs, militair), de route eromheen en de radio die toestemming vraagt. openAIP mag (CC BY-NC 4.0, bronvermelding, gratis simulator; nagekeken 2026-12-28), zonder account: `https://www.openaip.net/data/exports`, `{cc}_asp.geojson` per land. Wordt de simulator ooit betaald: opnieuw bekijken.
- [ ] De wind onderweg en een uitwijkhaven tellen niet mee in de brandstof; de helling van de baan niet in de startafstand.
- [ ] `test:routeplan` in de `build`-job van CI (`.github/`, wacht op Joris).
- [ ] De planner vanuit het startmenu openen (nu: eerst een vlucht beginnen, dan R).

## Thermiek en ruwe lucht in wolken (2026-12-28)

- [x] **De lucht was doodstil op een zonnige middag en midden in een wolk** (2026-12-28)
  `bumps.js`: thermiek uit zonshoogte, bewolking, sneeuw en wolkenbasis (niet 's nachts, niet boven water, niet boven de basis) en turbulentie in de wolk die getekend is. PC-24 bij 8 kt wind: 0,011 g rms, nu 0,090 in thermiek en 0,132 in een cumulus. `npm run test:bumps` (PC-24 ook in `test:veld`, dus in CI), `docs/flight-view.md`.
- [ ] **Joris kijkt**: `?start=LFLB&cloud=SCT045` overdag: voelbaar maar niet vervelend? In wolken te sterk of te zwak: `IN_CLOUD_KT` in `bumps.js`.
- [ ] Nog niet: turbulentie bij de straalstroom, golven achter bergen, ijsafzetting.

## Verkeerstorens (2026-12-28)

- [x] **Vliegvelden hebben nu hun verkeerstoren, wereldwijd** (2026-12-28)
  1.749 velden op de plek uit OSM (`controltowers.json`); 1.862 met een torenfrequentie maar zonder toren in OSM via een regel, achter het grootste platform (op 79 bekende velden 64 aan de goede kant van de baan, mediaan 527 m ernaast; 69 van 80 onbekende velden krijgen er een). `controltower.js`, `controltowers.js`, `?towers=0`, `docs/controltowers.md`, `npm run test:towers`, `test:towers:sky`.
- [ ] **Joris kijkt** (live): `?start=GMMX`, `?start=VOCB`, `?start=EHAM&time=22:00`: staat de toren er goed bij, ook tussen de gebouwen?
- [ ] Beeldtijd op een tablet niet gemeten; elke toren heeft dezelfde vorm en is nog geen obstakel.
- [ ] `test:towers` in de `build`-job en `test:towers:sky` in de `sky`-job van CI (`.github/`, wacht op Joris).
- [ ] Volgende kandidaten uit dezelfde steekproef van 48 velden: auto's op parkeerplaatsen (41), bruggen als echt dek (30), watertorens (16), opslagtanks (13), veerboten (7).

## Laden in een tabblad dat je niet ziet (2026-12-29)

- [x] **De wereld laadde pas als het tabblad openstond** (2026-12-29)
  Een browser stopt `requestAnimationFrame` in een verborgen tabblad en Cesium vraagt zijn tegels tijdens het tekenen: 1 beeld in 82 s in het logboek. Nu slaat een worker de maat (`src/fly/background.js`) tot de wereld er is, hooguit vier minuten; vliegtuig, geluid en logboek staan dan stil. `npm run test:background`, met `--page` in Chrome.
- [ ] Duurt het laden met het tabblad open nog steeds een minuut op Joris' Mac? Dan meten waar die zit.
- [ ] Safari remt misschien ook timers in een worker; niet geprobeerd.

## Accenten op de radio (2026-12-29)

- [x] **Wie praat, klinkt naar waar die vandaan komt** (2026-12-29)
  `src/fly/accents.js`: een stem uit het land zelf leest het Engels voor. Verkeersleider: land van het veld; lijnvlucht: land van de maatschappij (168 van 369); klein vliegtuig: land van het veld. Uit met `?accents=0`. `npm run test:accents`.
- [ ] Joris laten luisteren: verstaanbaar? Welke stemmen klinken te robotachtig (dan in JOKES)?
- [ ] Grieks, Russisch, Japans, Chinees, Arabisch: nu Engelse stemmen; eerst horen of die stemmen Latijnse letters goed lezen.

## De planner vooraan (2026-12-29)

- [x] **Plan (R) opent de kaart**, de lijst zit achter *As a list*; onderweg opent Plan de lijst van wat je vliegt, met hoogtes in voet (2026-12-29)
- [x] **Een veld zonder toren zegt dat** ("No tower here: go when the runway is clear") (2026-12-29)
- [x] Zeggen wanneer je moet dalen: in de lijst van het plan, en de verkeersleider zegt "when ready descend" (2026-12-29)
- [ ] Het daalpunt ook als punt op de kaart

## Vlucht Zwartberg-Melun (2026-12-29)

- [x] **Te laat dalen**: NAV rekende pas op het laatste stuk, na het laatste baken. Nu over de hele route (`test-descent.mjs <type> beacon`).
- [x] **Geen ATC onderweg**: `src/fly/enroute.js` en `areas.js`: gebiedsleiding na vertrek, over de grens de volgende, dan approach en toren. `npm run test:enroute`.
- [x] **Startklaring na de landing**: je geldt nu als geland tot je van de baan af bent.
- [x] **Pushback van een klein vliegtuig** is nu "request taxi".
- [x] Plan en toren gebruiken dezelfde baan.
- [ ] Waarom Melun bij Joris bij de landing zweeg is niet zeker; de toren geeft nu ook landingsklaring als het veldverkeer nog niet klaar is.
- [ ] De grenzen tussen gebieden zijn benaderd en hebben geen frequentie; echte sectoren kunnen met openAIP.
- [ ] De PC-24 daalt met NAV vroeg (van FL270 zo'n 240 km voor het veld); `apSink` nakijken tegen echte cijfers.
