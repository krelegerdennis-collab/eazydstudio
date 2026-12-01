# Pixel Fighter: art-bible (v0.1)

Werktitel. Een 1-tegen-1 pixel-art fighter met Tekken-gevoel: vier knoppen (één per ledemaat), strings, launchers, juggles en hoog/mid/laag-mixups, in een donkere, bijna monochrome stijl met één signaalkleur per vechter.

De stijlreferentie is *Last Ditch Effort* van Moonwell Games. We nemen de principes over (silhouet, beperkt palet, handgetekende frames, impact-frames), niet hun personages, animaties of beeldmerken.

De getallen hieronder zijn mijn aanbevelingen als startpunt, geen vaste wet. Het prototype in deze map gebruikt ze al waar dat kon.

## 1. Vier pijlers

1. **Silhouet eerst.** Elke pose moet leesbaar zijn als effen zwarte vorm. Test: vul de sprite zwart; herken je de move nog?
2. **Eén signaalkleur per vechter.** De wereld is grijs-paars. Kleur betekent altijd: aanval, gevaar of identiteit.
3. **Harde poses, geen tweening.** Elke frame is een bewuste tekening. Gewicht komt uit timing (lang vasthouden, snel wisselen), niet uit vloeiende interpolatie.
4. **De klap is het spektakel.** Hitstop, schermschok, smear en impact-frame doen meer dan extra tussenframes.

## 2. Resolutie en formaten

| Onderdeel | Waarde | Waarom |
|---|---|---|
| Interne resolutie | 480 × 270 | Schaalt exact ×4 naar 1080p en ×8 naar 4K |
| Sprite-canvas per vechter | 192 × 160 | Ruimte voor een gestrekte trap en een liggende pose |
| Staande hoogte | 80 px | Ruim 30% van de schermhoogte, zoals in een 3D-fighter |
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
| Accent ASH | `#35e0ff` | Hoofdband, oog, smears, UI van speler 1 |
| Accent NOX | `#ff2a55` | Vuisten, kam, oog, smears, UI van speler 2 |

Regels:
- Een vechter bestaat uit 4 tinten: vulling, achterste ledematen (donkerder), rim-light en accent. Niet meer.
- Accent beslaat hooguit zo'n 5% van de sprite in rust. Tijdens een aanval mag het scherm ervan vollopen.
- Achtergronden gebruiken nooit een accentkleur. Zo blijft kleur informatie.
- Overgangen maak je met dithering (schaakbord, 2 tot 4 pixels hoog), niet met extra tinten.

## 4. Personages

- **Verhouding:** ongeveer 6 hoofden hoog, iets langere benen en grotere handen/voeten dan realistisch, zodat stoten en trappen op kleine schaal leesbaar blijven.
- **Rim-light van voor-boven:** elke pixel met lucht erboven of ervoor krijgt de lichte rand. De achterste arm en het achterste been krijgen een donkerdere rand, zodat diepte ontstaat zonder extra kleuren.
- **Eén herkenningsvorm per vechter** die ook in silhouet werkt: ASH heeft een hoofdband met wapperende linten, NOX een kam en zware gekleurde vuisten.
- **Accent op het aanvallende lichaamsdeel.** NOX stoot vooral, dus de vuisten dragen kleur. Een trapper krijgt kleur op de schenen.
- **Secundaire beweging** (linten, jaspanden, haar) loopt 2 tot 4 frames achter op het lichaam. Dat geeft leven aan poses die lang stilstaan.

Voor elke nieuwe vechter eerst: silhouet-sheet met idle, guard, de drie kenmerkende aanvallen en de KO-pose. Pas als die zes als zwarte vormen uit elkaar te houden zijn, ga je detailleren.

## 5. Animatie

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

Een vechter met 12 aanvallen komt zo op ongeveer 130 tot 160 tekeningen. Reken per vechter op enkele weken werk voor één animator; begin daarom met twee vechters en dezelfde moveset.

### Frame data (zoals in het prototype)

| Move | Input | Hoogte | Startup | Op block | Schade |
|---|---|---|---|---|---|
| Jab | LP | hoog | 10 | +1 | 7 |
| Jab, Straight | LP, RP | hoog | 10 | −1 | 9 |
| Jab, Straight, Roundhouse | LP, RP, RK | mid | 16 | −11 | 16 |
| Straight | RP | hoog | 12 | −2 | 11 |
| Mid Kick | LK | mid | 14 | −8 | 14 |
| High Kick | RK | hoog | 15 | −5 | 20 |
| Crouch Jab | ↓ + LP | speciaal mid | 10 | −5 | 5 |
| Launcher | ↓ + RP | mid | 15 | −13 | 13 |
| Low Kick | ↓ + LK | laag | 16 | −13 | 8 |
| Sweep | ↓ + RK | laag | 22 | −26 | 15 |
| Lunge Punch | → + RP | mid | 17 | −9 | 21 |
| Axe Kick | → + RK | mid | 20 | −6 | 22 |
| Rage Art | RAGE | mid | 18 | −22 | 50 |

Leven is 170. Combo-schaling per hit: 100, 80, 70, 60, 50, 40, 30%. Counter-hit geeft 20% extra schade en 4 frames extra hitstun.

## 6. Effecten

Effecten zijn een losse laag boven de vechters, altijd in de accentkleur van de aanvaller met een witte kern.

- **Smear:** een sikkel van aanloop-positie naar klap-positie van het aanvallende ledemaat. Breed bij de punt, dun bij de staart. Leeft 6 frames (zware moves 9) en krimpt vanaf de staart.
- **Hit-burst:** 6 stralen (zware hit 10), om en om wit en accent, 5 frames. De eerste 2 frames een witte kern.
- **Vonken:** 8 losse pixels (zware hit 16) met zwaartekracht.
- **Hit-flash:** het slachtoffer is 3 frames volledig wit.
- **Hitstop:** 5 frames normaal, 9 zwaar, plus 3 bij een counter. Block: 3.
- **Schermschok:** 3 px normaal, 7 px zwaar, uitdempend.
- **Impact-frame:** 3 tot 5 frames. Hele scherm in de accentkleur (bij KO afgewisseld met wit), beide vechters als zwart silhouet, witte krassen vanuit het raakpunt. Alleen bij launcher, knockdown op counter, Rage Art en KO. Zuinig gebruiken, anders verliest het zijn kracht.
- **Stof:** grijze pixels bij dash en landing. Nooit accentkleur.

## 7. Cinematische momenten

- **Rage Art:** achtergrond valt weg naar Ink. Achter de vechters staat één groot geometrisch teken in de accentkleur (in het prototype een ruit; kies per vechter een eigen teken). Een horizontale band schuift in met een close-up van de ogen: gezicht in grijstinten, alleen de iris en een lichtstreep in accent. Daarna snelle slagen met lange smears en een afsluitend impact-frame.
- **KO:** impact-frame, daarna ruim een seconde slow motion (elke derde frame) tegen dezelfde zwarte achtergrond met het teken van de winnaar.
- **Rage-staat** (onder 25% leven): de rim-light van de vechter wordt accentkleur en er stijgen accentpixels op. Geen extra UI nodig om het te lezen.

## 8. Arena's

- Drie parallaxlagen: ver (factor 0,3), midden (0,65), vloer (1,0).
- Alles achter de vechters blijft donkerder dan de rim-light en lichter dan de lichaamsvulling. De vloer is het lichtste vlak, zodat voeten en schaduwen goed lezen.
- De vloer heeft perspectieflijnen naar één verdwijnpunt en een lichte horizonlijn.
- Details zijn klein en spaarzaam: ramen van 1 pixel, kabels, lampen met een geditherde lichtkegel.
- Geen bewegende elementen achter de vechters die de aandacht trekken. Hooguit trage lussen op de verre laag.

Eerste arena in het prototype: een dak onder een viaduct, met een skyline op de verre laag.

## 9. UI

- Dunne witte lijnen, geen gevulde panelen. Levensbalk 190 × 4 px met een open kader.
- Schade verschijnt eerst als accentkleurig restant en loopt weg zodra de combo eindigt.
- Het resterende leven staat tegen het midden; de balk loopt leeg vanaf de buitenkant.
- Rondes als ruitjes in de accentkleur van de vechter.
- Eén pixelfont (3 × 5 raster) in hele schaalfactoren: 1× voor labels, 2× voor de timer, 5× tot 10× voor ROUND, FIGHT en K.O.

## 10. Wat placeholder is in het prototype

- Alle sprites zijn procedureel: een skelet van hoeken per pose, gerasterd als silhouet met rim-light. Ze laten proporties, timing en leesbaarheid zien, niet het uiteindelijke tekenwerk.
- De close-up in de Rage Art is procedureel en bedoeld als plekhouder voor een echte tekening.
- Beide vechters delen dezelfde moveset en frame data.
- Geluid is gesynthetiseerd.

## 11. Volgende stappen

1. Spelen en afstemmen: loopsnelheid, bereik en frame data voelen eerst goed met de placeholders.
2. Echte sprites voor ASH: begin met idle, jab, launcher en hit-reacties. Vervang per animatie.
3. Daarna pas NOX een eigen moveset geven.
4. Nog niet in het prototype: worpen, sidestep, wall-splat, lokaal tegen elkaar spelen en een trainingsmodus.
5. Overzetten naar Godot 4 zodra de regels vaststaan, met sprites uit Aseprite als spritesheets.
