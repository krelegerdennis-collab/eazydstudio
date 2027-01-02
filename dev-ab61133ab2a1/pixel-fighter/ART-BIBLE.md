# Pixel Fighter: art-bible (v0.8)

Werktitel. Een 1-tegen-1 pixel-art wapenfighter met Tekken-gevoel: vier knoppen (snelle wapenstoot, zware slag, twee trappen), strings, launchers, juggles en hoog/mid/laag-mixups, in een donkere, bijna monochrome stijl met één signaalkleur per vechter.

De stijlreferentie is *Last Ditch Effort* van Moonwell Games. We nemen de principes over (silhouet, beperkt palet, handgetekende frames, impact-frames), niet hun personages, animaties of beeldmerken.

De getallen hieronder zijn mijn aanbevelingen als startpunt, geen vaste wet. Het prototype in deze map gebruikt ze al waar dat kon.

## 1. Vier pijlers

1. **Silhouet eerst.** Elke pose moet leesbaar zijn als effen zwarte vorm. Test: vul de sprite zwart; herken je de move nog?
2. **Eén signaalkleur per vechter.** De wereld is grijs-paars. Kleur betekent altijd: aanval, gevaar of identiteit.
3. **De klap springt, de rest vloeit.** Aanloop en herstel bewegen vloeiend op tweeën; van aanloop naar klap zit geen enkel tussenbeeld. Gewicht komt uit dat contrast.
4. **De klap is het spektakel.** Hitstop, schermschok, smear en impact-frame doen meer dan extra tussenframes.

## 2. Resolutie en formaten

| Onderdeel | Waarde | Waarom |
|---|---|---|
| Interne resolutie | 480 × 270 | Schaalt exact ×4 naar 1080p en ×8 naar 4K |
| Sprite-canvas per vechter | 320 × 232 | Ruimte voor een volledig gestrekt wapen en een liggende pose |
| Staande hoogte | 104 px | Bijna 40% van de schermhoogte, zoals in een 3D-fighter |
| Modelschaal | 1,3 | Alle maten van vechters en wapens in dit document zijn modelmaten; op het scherm zijn ze 1,3× zo groot |
| Arena-breedte | 760 px | Ruim anderhalf scherm; camera volgt het midden |
| Vloerlijn | y = 230 | Voeten staan op de vloer, niet op de horizon |
| Framerate logica | 60 fps vast | Frame data in hele frames |

Schaal altijd met nearest-neighbour en hele factoren. Geen subpixel-rotatie of -schaal op sprites.

## 3. Palet

Zeven neutralen met een lichte paarse zweem, plus één accent per vechter.

| Naam | Hex | Gebruik |
|---|---|---|
| Ink | `#0b0a10` | Diepste zwart, cinematische achtergrond |
| Shadow | `#15131c` | Lichaamsvulling, verre gebouwen |
| Dark | `#221f2e` | Vloerlijnen, verre lucht |
| Mid | `#3a3550` | Vloer, rim-light op achterste ledematen |
| Light | `#6b6584` | Horizonlijn, stof |
| Pale | `#a9a4bd` | Rim-light, lampen |
| White | `#f2eff7` | UI, hit-flash, kern van effecten |
| Staal | `#a9a4bd` | Steel, stootplaat (dezelfde tint als Pale) |
| Accent REN | `#35e0ff` | Kling, hoofdband, oog, smears |
| Accent VOLK | `#ff2a55` | Hamerkop, kam, oog, smears |

Regels:
- Elk materiaal heeft vier lichttinten plus een randkleur, een lijnkleur en een schaduwkleur (zie de pijplijn in hoofdstuk 10). Een vechter gebruikt hooguit vijf materialen: stof, tweede stof, huid, haar en staal. Accent is altijd één vlakke kleur.
- Accent beslaat hooguit zo'n 5% van de sprite in rust. Tijdens een aanval mag het scherm ervan vollopen.
- Achtergronden gebruiken nooit een accentkleur. Zo blijft kleur informatie.
- Overgangen maak je met dithering (schaakbord, 2 tot 4 pixels hoog), niet met extra tinten.

## 4. Personages en wapens

Algemene regels:

- **Verhouding:** ongeveer 6 hoofden hoog, iets langere benen en grotere handen/voeten dan realistisch, zodat houdingen op kleine schaal leesbaar blijven.
- **Rim-light van voor-boven:** elke pixel met lucht erboven of ervoor krijgt de lichte rand. De achterste arm en het achterste been krijgen een donkerdere rand, zodat diepte ontstaat zonder extra kleuren.
- **Het wapen is de herkenningsvorm.** Het moet in elke pose buiten het lichaam uitsteken. Een wapen dat voor de romp langs valt, verdwijnt in het silhouet.
- **Accent op het deel dat raakt.** Bij REN is dat de hele kling, bij VOLK alleen de hamerkop. Zo zie je in één oogopslag waar het gevaar zit en hoe ver het reikt.
- **Twee handen aan het wapen**, behalve als de vechter geraakt wordt, valt of juicht. Loslaten is zelf een signaal: deze vechter heeft de controle kwijt.
- **Secundaire beweging** (linten, jaspanden, haar) loopt 2 tot 4 frames achter op het lichaam.

Voor elke nieuwe vechter eerst: silhouet-sheet met idle, guard, de drie kenmerkende aanvallen en de KO-pose. Pas als die zes als zwarte vormen uit elkaar te houden zijn, ga je detailleren.

### Wapens tekenen

| | Katana (REN) | Oorlogshamer (VOLK) |
|---|---|---|
| Lengte vanaf de hand | 36 px | 40 px |
| Dikte | 3 px bij de stootplaat, 1 px aan de punt | steel 3 px, kop 9 × 12 px |
| Kleur | greep donker, stootplaat staal, kling accent | steel staal, kop accent |
| Rusthoek | 124° (schuin vooruit-omhoog) | 142° (kop boven de schouder) |
| Handen | 4 px uit elkaar op de greep | 13 px uit elkaar op de steel |
| Smear | lang en dun, leeft 8 tot 11 frames | korter en dik, zelfde levensduur |

Hoeken: 0° wijst omlaag, 90° vooruit, 180° omhoog. Een slag is leesbaar als het wapen tussen aanloop en klap minstens 120° draait; de smear vult dat gat.

Wapens zijn star: ze buigen of rekken niet. De indruk van snelheid komt alleen uit de smear.

### REN

| | |
|---|---|
| Rol | Snelle zwaardvechter. Wint op afstand en met tempo, verliest een slagenwissel. |
| Wapen | Katana |
| Accent | Cyaan `#35e0ff` |
| Silhouet | Smal en rechtop, wijde broekspijpen, paardenstaart, hoofdband met wapperende linten, kling schuin voor het lichaam |
| Stance | Rechtop, beide handen aan de greep op buikhoogte, punt naar de keel van de tegenstander |
| Teken | Ruit |
| Leven | 160 |
| Loopsnelheid | 1,7 px/frame vooruit, 1,3 achteruit; dash 12% verder dan standaard |
| Rage Art | Duizend Sneden: zeven snelle sneden van links en rechts, lange dunne smears |

Tekenaanwijzingen: houd de romp smal zodat kling en benen het beeld domineren. De linten zijn de enige plek waar REN in rust beweegt. De kling is altijd de felste lijn op het scherm.

### VOLK

| | |
|---|---|
| Rol | Zware hamervechter. Traag in de aanloop, maar elke treffer telt en de Bull Rush loopt door één klap heen. |
| Wapen | Tweehandige oorlogshamer |
| Accent | Rood `#ff2a55` |
| Silhouet | Breed en voorovergebogen, hoge schouders, kam op het hoofd, jaspand achter, hamerkop boven de schouder |
| Stance | Romp 16 graden voorover, hamer diagonaal voor de borst met de kop omhoog |
| Teken | Omgekeerde driehoek |
| Leven | 190 |
| Loopsnelheid | 1,2 px/frame vooruit, 0,95 achteruit; dash 12% korter dan standaard |
| Rage Art | Sloophamer: drie zware klappen met elk eigen hitstop, dikke korte smears |

Tekenaanwijzingen: de hamerkop is het grootste kleurvlak in het spel. Laat hem bij de aanloop ver achter het lichaam komen, zodat de tegenstander de klap ziet aankomen. Het hoofd zit laag tussen de schouders. Het jaspand geeft gewicht aan draaiende bewegingen.

### Verschil in één oogopslag

| | REN | VOLK |
|---|---|---|
| Snelste aanval | Thrust, 11 frames | Hammer Poke, 13 frames |
| Launcher | Rising Cut, 16 frames, −14 | Skybreaker, 18 frames, −16 |
| Langste bereik | 60 px | 60 px |
| Zwaarste losse klap | 20 schade | 28 schade |
| Bijzonder | String van drie (LP, RP, RP), Dash Cut overbrugt 46 px | Armor op de Bull Rush, Earthshaker laat het scherm schudden |

## 5. Animatie

Met de 3D-pijplijn maak je geen losse tekeningen maar sleutelposes. De tabel met aantallen hieronder geldt nog als je later toch sprites met de hand tekent of bijwerkt.

### Timing

- Basis is tekenen **op tweeën** (elke tekening 2 frames, effectief 30 fps). Snelle aanvallen op enen, idle op vieren tot achten.
- Een aanval heeft drie delen: **aanloop** (weinig tekeningen, duidelijk anticiperen), **klap** (1 tekening, 2 tot 3 frames vast), **herstel** (meer tekeningen, hier zit het gewicht).
- De klap-tekening blijft staan tijdens hitstop. Maak die pose dus de mooiste van de move.
- Tussen aanloop en klap zit **geen** tussenframe. De smear overbrugt het gat.

### Aantal tekeningen per animatie

| Animatie | Tekeningen | Duur in frames |
|---|---|---|
| Idle | 4 tot 6 | lus van 48 tot 64 |
| Lopen voor/achter | 6 elk | lus van 36 |
| Dash voor/achter | 3 elk | 15 tot 17 |
| Bukken (in/uit) | 2 | 4 |
| Guard hoog/laag | 2 elk | zolang blockstun duurt |
| Jab (i10) | 4 | 26 |
| Zware trap (i15 tot i20) | 7 tot 9 | 39 tot 54 |
| Launcher | 7 | 41 |
| Hit hoog/mid/laag | 3 elk | zolang hitstun duurt |
| Launch, val, landing | 6 | variabel |
| Opstaan | 4 | 15 |
| KO | 5 | eenmalig |
| Win-pose | 6 tot 10 | eenmalig |
| Rage Art | 20 tot 30 plus cut-in | circa 115 |

Een vechter met 13 tot 15 aanvallen komt zo op ongeveer 140 tot 180 tekeningen. Reken per vechter op enkele weken werk voor één animator; daarom beginnen we met twee.

### Frame data (zoals in het prototype)

LP is een snelle wapenstoot, RP een zware slag, LK en RK zijn trappen.

**REN** (160 leven)

| Move | Input | Hoogte | Startup | Op block | Schade | Effect |
|---|---|---|---|---|---|---|
| Thrust | LP | hoog | 11 | −1 | 7 | |
| Thrust, Wide Cut | LP, RP | hoog | 12 | −5 | 10 | |
| Thrust, Wide Cut, Overhead | LP, RP, RP | mid | 17 | −11 | 15 | knockdown |
| Wide Cut | RP | hoog | 13 | −5 | 13 | knockdown op counter |
| Snap Kick | LK | mid | 13 | −7 | 11 | |
| Roundhouse | RK | hoog | 15 | −5 | 16 | knockdown op counter |
| Low Thrust | ↓ + LP | speciaal mid | 11 | −6 | 6 | |
| Rising Cut | ↓ + RP | mid | 16 | −14 | 13 | launcher |
| Low Kick | ↓ + LK | laag | 15 | −12 | 7 | |
| Ankle Cut | ↓ + RK | laag | 21 | −22 | 14 | knockdown |
| Hilt Check | → + LP | mid | 13 | −3 | 10 | kort bereik, +6 bij hit |
| Overhead Cut | → + RP | mid | 18 | −9 | 20 | knockdown |
| Axe Kick | → + LK | mid | 19 | −6 | 18 | spike in juggle |
| Dash Cut | → + RK | mid | 19 | −13 | 18 | knockdown, overbrugt 46 px |
| Rage Art: Duizend Sneden | RAGE | mid | 18 | −22 | 53 | armor |

**VOLK** (190 leven)

| Move | Input | Hoogte | Startup | Op block | Schade | Effect |
|---|---|---|---|---|---|---|
| Hammer Poke | LP | hoog | 13 | −2 | 9 | |
| Poke, Swing | LP, RP | hoog | 15 | −8 | 17 | knockdown op counter |
| Wide Swing | RP | hoog | 17 | −8 | 20 | knockdown |
| Push Kick | LK of → + LK | mid | 16 | −8 | 14 | duwt ver weg |
| Heavy Roundhouse | RK | mid | 18 | −9 | 22 | knockdown |
| Low Poke | ↓ + LP | speciaal mid | 12 | −6 | 7 | |
| Skybreaker | ↓ + RP | mid | 18 | −16 | 18 | launcher |
| Shin Kick | ↓ + LK | laag | 18 | −13 | 10 | |
| Ground Sweep | ↓ + RK | laag | 25 | −26 | 18 | knockdown |
| Shaft Check | → + LP | mid | 15 | −4 | 12 | kort bereik, +6 bij hit |
| Earthshaker | → + RP | mid | 24 | −10 | 28 | knockdown, schermschok |
| Bull Rush | → + RK | mid | 20 | −11 | 24 | armor, knockdown |
| Rage Art: Sloophamer | RAGE | mid | 18 | −22 | 56 | armor |

Beide vechters hebben daarnaast een **Guard Break** (LP en RP tegelijk): hoog, niet te blokken, mist op een bukkende tegenstander. REN: 16 frames, 18 schade. VOLK: 18 frames, 22 schade.

Een **sidestep** (omhoog) duurt 18 frames en ontwijkt in frame 2 tot en met 13 alle lineaire aanvallen: stoten, rechte trappen, de Dash Cut, de Bull Rush en de Guard Break. Zwaaien, vegen en slagen van boven raken wel.

Combo-schaling per hit: 100, 80, 70, 60, 50, 40, 30%. Counter-hit geeft 20% extra schade en 4 frames extra hitstun. In Rage doet alles 10% meer schade.

## 6. Effecten

Effecten zijn een losse laag boven de vechters, altijd in de accentkleur van de aanvaller met een witte kern.

- **Smear:** een sikkel die het echte pad van de wapenpunt volgt. Tussen aanloop en klap wordt de pose tien keer bemonsterd; de punt trekt de buitenrand en de sikkel loopt naar binnen richting de hand. Dun aan het begin en eind, het breedst in het midden (bij REN tot 62% van de kling, bij VOLK tot 40% van de steel). De eerste 3 frames loopt er een witte rand langs de punt. Leeft 8 frames (zware slagen 11) en verdwijnt vanaf de staart. Trappen krijgen een dunne staart vanaf de voet.
- **Hit-burst:** 6 stralen (zware hit 10), om en om wit en accent, 5 frames. De eerste 2 frames een witte kern.
- **Vonken:** 8 losse pixels (zware hit 16) met zwaartekracht.
- **Hit-flash:** het slachtoffer is 3 frames volledig wit.
- **Hitstop:** 5 frames normaal, 9 zwaar, plus 3 bij een counter. Block: 3.
- **Schermschok:** 3 px normaal, 7 px zwaar, uitdempend.
- **Impact-frame:** 3 tot 5 frames. Hele scherm in de accentkleur (bij KO afgewisseld met wit), beide vechters als zwart silhouet, witte krassen vanuit het raakpunt. Alleen bij launcher, knockdown op counter, Rage Art en KO. Zuinig gebruiken, anders verliest het zijn kracht.
- **Stof:** grijze pixels bij dash en landing. Nooit accentkleur.
- **Nabeeld:** bij een dash, een Rage Art en aanvallen die ver instappen blijft om de 3 frames een geditherd silhouet in de accentkleur achter. Het leeft 9 frames en vervaagt in drie stappen.
- **Snijlijn (katana):** bij een treffer een rechte witte lijn door het raakpunt, in de richting van de slag, 7 frames.
- **Schokring (hamer):** bij een treffer een uitdijende ring van losse pixels, afgeplat tot een ellips, 7 frames.
- **Ketsen:** slaan twee wapens binnen 3 frames van elkaar toe, dan volgt een witte flits van 2 frames, een witte schokring, 10 frames hitstop en het woord CLASH. Geen schade; beide vechters worden teruggeslagen.
- **Sidestep:** de vechter stapt 8 pixels het beeld in en laat nabeelden achter; ontwijkt hij een aanval, dan verschijnt EVADE in zijn accentkleur.
- **Guard break:** nabeelden tijdens de aanloop als waarschuwing; raakt hij een blokkende vechter, dan verschijnt GUARD BREAK.
- **Filmbalken:** tijdens een Rage Art en de slow motion na een KO schuiven zwarte balken in beeld.

## 7. Cinematische momenten

- **Rage Art:** achtergrond valt weg naar Ink. Achter de vechters staat het teken van de aanvaller in zijn accentkleur (REN een ruit, VOLK een omgekeerde driehoek). Een horizontale band schuift in met een close-up van de ogen: gezicht in grijstinten, alleen de iris en een lichtstreep in accent. Daarna de slagen zelf, in het ritme van de vechter (REN zeven snelle, VOLK drie zware), en een afsluitend impact-frame.
- **KO:** impact-frame, daarna ruim een seconde slow motion (elke derde frame) tegen dezelfde zwarte achtergrond met het teken van de winnaar.
- **Rage-staat** (onder 25% leven): de rim-light van de vechter wordt accentkleur en er stijgen accentpixels op. Geen extra UI nodig om het te lezen.

## 8. Arena's

- Vier parallaxlagen: ver (factor 0,3), midden (0,65), vloer (1,0) en een voorgrond (1,3) met een reling vlak voor de camera.
- Boven de horizon hangt een geditherde mistband, zodat de verre laag wegzakt en de vechters loskomen van de achtergrond.
- Over het hele beeld ligt een licht geditherd vignet in de hoeken, en er zweeft langzaam as door het beeld: de helft achter de vechters, de helft ervoor.
- Alles achter de vechters blijft donkerder dan de rim-light en lichter dan de lichaamsvulling. De vloer is het lichtste vlak, zodat voeten en schaduwen goed lezen.
- De vloer heeft perspectieflijnen naar één verdwijnpunt en een lichte horizonlijn.
- Details zijn klein en spaarzaam: ramen van 1 pixel, kabels, lampen met een geditherde lichtkegel.
- Geen bewegende elementen achter de vechters die de aandacht trekken. Zwevende as van 1 pixel is het maximum.

Eerste arena in het prototype: een dak onder een viaduct met vaandels en lampen, een skyline met watertorens en een kraan op de verre laag, en plassen op de vloer.

## 9. UI

- Dunne witte lijnen, geen gevulde panelen. Levensbalk 190 × 4 px met een open kader.
- Schade verschijnt eerst als accentkleurig restant en loopt weg zodra de combo eindigt.
- Het resterende leven staat tegen het midden; de balk loopt leeg vanaf de buitenkant.
- Rondes als ruitjes in de accentkleur van de vechter.
- Eén pixelfont (3 × 5 raster) in hele schaalfactoren: 1× voor labels, 2× voor de timer, 5× tot 10× voor ROUND, FIGHT en K.O.

## 10. De 3D-naar-pixel-pijplijn

De vechters zijn 3D-modellen die elke frame op spriteresolutie worden gerenderd en daarna naar pixel art worden omgezet. Zo blijven volumes kloppen in elke pose en kost een extra animatie alleen een paar sleutelposes.

**Stap 1: model.** Elk lichaamsdeel is een draailichaam met een elliptische doorsnede (dij, scheen, romp, onderarm) of een blok (hamerkop, kam). De vormen hangen aan hetzelfde skelet als de spelregels, dus hitboxen, wapenpunt en smear kloppen altijd met het beeld. De romp en het hoofd zijn ongeveer 30 graden naar de camera gedraaid, zodat je borst en gezicht ziet in plaats van een plat profiel.

**Stap 2: render zonder kleur.** Per vechter rendert WebGL een klein beeld (320 × 232, geen anti-aliasing) waarin elke pixel drie getallen bevat: welk materiaal, welke lichtband (0 tot 3) en hoe diep. Het licht komt van voor-boven.

**Stap 3: palet en lijnwerk.** Per pixel, in deze volgorde:

1. Accentmateriaal wordt de vlakke accentkleur.
2. Lucht erboven of ervoor: lichte randkleur van het materiaal (in Rage of tijdens een Rage Art: de accentkleur).
3. De pixel ligt duidelijk vóór zijn buur: lichte lijn. Dit tekent een arm die voor de romp langs gaat.
4. De buur ligt duidelijk vóór de pixel: schaduwlijn.
5. Lucht eronder of erachter: schaduwkleur, als donkere contour aan de onbelichte kant.
6. Anders: de tint van het materiaal voor die lichtband.

| Materiaal | Tinten (donker naar licht) | Rand | Lijn | Schaduw |
|---|---|---|---|---|
| Stof | `#0b0a10` `#15131c` `#262233` `#2f2a40` | `#8c87a3` | `#3a3550` | `#07060b` |
| Tweede stof | `#15131c` `#221f2e` `#3a3550` `#4a4563` | `#a9a4bd` | `#6b6584` | `#0b0a10` |
| Huid | `#3a3550` `#6b6584` `#a9a4bd` `#d6d2e4` | `#f2eff7` | `#d6d2e4` | `#221f2e` |
| Haar | `#07060b` `#0e0c15` `#1f1c2a` `#2a2638` | `#6b6584` | `#3a3550` | `#07060b` |
| Staal | `#3a3550` `#7d7896` `#d6d2e4` `#f2eff7` | `#f2eff7` | `#f2eff7` | `#221f2e` |

**Stap 4: animatie.** Elke aanval heeft drie sleutelposes: aanloop, klap en doorzwaai. Het spel beweegt op tweeën vloeiend naar de aanloop, springt in één frame naar de klap, gaat snel door naar de doorzwaai (ongeveer 40% van het herstel, hooguit 10 frames) en vloeit daarna terug naar de stance.

Elke vechter heeft zijn eigen poses voor alle slagen, trappen en reacties:

- **REN** blijft rechtop en precies: lange uitval op het voorste been, de kling eindigt in een beheerste houding. Wordt REN geraakt, dan is de terugslag groot en laat de voorste hand het zwaard los.
- **VOLK** draait het hele lichaam mee: diepe aanloop met de hamer ver achter zich, een zware doorzwaai waarbij de kop laag of op de grond eindigt. Wordt VOLK geraakt, dan vangt hij de klap op en houdt hij de hamer met twee handen vast. Opstaan doet hij leunend op de steel.

Wat de modellen nu hebben:

- **REN:** mouwloos jak met revers, knoop en accentkleurige sjerp, wijde hakama, onderarmwindsels, stekelhaar met paardenstaart, hoofdband, katana met stootplaat.
- **VOLK:** kraag over de schouders, schouderplaten, borstriem met gesp, pantserhandschoenen, knieplaten, laarzen, jaspand, helm met kam, baard, hamer met kop, band, punt en knop.

Dezelfde aanpak werkt in Godot 4: een 3D-scene in een SubViewport op lage resolutie, met dit lijnwerk als shader. In Blender kun je de vormen vervangen door echte gemodelleerde meshes zonder dat de rest verandert.

## 11. Wat nog niet af is

- REN en VOLK zijn nu Blender-modellen (`models/ren.json`, `models/volk.json`): lichaam, gezicht en haar op een VRoid-basis, kleding, pantser en wapens met code gebouwd. Staat een modelbestand er niet, dan valt het spel per onderdeel terug op de vormen uit code.
- De onderdelen zijn star. Bij diep gebogen knieën en ellebogen zie je de overgang tussen twee delen; skinning zou dat oplossen.
- Controleer de licentievoorwaarden van VRoid voordat het spel commercieel wordt uitgebracht.
- Jaspand, sjerp, paardenstaart en linten volgen het lichaam met vertraging. De hakama zelf is nog star.
- Poses zijn met hoeken in code gezet, niet door een animator. Ze zijn leesbaar, maar missen de finesse van handwerk (gewichtsverplaatsing, draaiing van heupen en schouders).
- De close-up in de Rage Art en de arena zijn nog met code getekend.
- Geluid is gesynthetiseerd.

## 12. Volgende stappen

1. Spelen en afstemmen. In 30 potjes CPU tegen CPU won VOLK er 17 en REN 13 (rondes 42 tegen 36), dus de basis is redelijk gelijk; hoe het tegen een mens voelt is nog niet getest.
2. De hakama laten meebewegen en de sleutelposes verfijnen (heup- en schouderdraaiing).
3. Smears per aanval met de hand bijwerken; de vorm volgt nu al het pad van het wapen.
4. De arena en de close-ups op hetzelfde niveau brengen.
5. Meer wapens: een speer of dubbele dolken passen in hetzelfde systeem.
6. Nog niet in het prototype: wall-splat, lokaal tegen elkaar spelen en een trainingsmodus.
7. Overzetten naar Godot 4 zodra de regels vaststaan.
