# Pixel Fighter (prototype)

Niet-gelinkte dev-build. Eén bestand, geen build-stap, geen afhankelijkheden behalve twee Google Fonts. De vechters zijn 3D-modellen die met WebGL op spriteresolutie worden gerenderd en daarna naar palet en lijnwerk worden omgezet; zonder WebGL valt het spel terug op 2D-placeholders.

- `index.html`: het spel (HTML5 canvas, 480 × 270, 60 fps vaste tijdstap). Twee wapenvechters: REN (katana) en VOLK (oorlogshamer). Je kiest er één, de CPU speelt de ander.
- `ART-BIBLE.md`: stijlregels, formaten, palet, karakter- en wapenbladen, framecounts en frame data per vechter.

## Spelen

Open `index.html` in een browser, of serveer de repo en ga naar `/dev-ab61133ab2a1/pixel-fighter/`.

| Actie | Toetsenbord | Touch | Gamepad |
|---|---|---|---|
| Vechter kiezen | A / D en een knop | tik op de vechter | d-pad en een knop |
| Lopen | A / D of pijltjes | stick | d-pad of stick |
| Bukken | S of ↓ | stick omlaag | omlaag |
| Blokken | achteruit vasthouden | idem | idem |
| Sidestep | W of ↑ | stick omhoog | omhoog |
| Guard Break | U + I tegelijk, of L | LP + RP tegelijk | X + Y, of LB |
| Dash | 2× snel voor- of achteruit | idem | idem |
| LP / RP (wapen: snel / zwaar) | U / I | LP / RP | X / Y |
| LK / RK | J / K | LK / RK | A / B |
| Rage Art | O of spatie | RAGE-knop | RB |
| Moves / pauze | P of Esc | knop Moves | |
| Hitboxen | H | knop Hitbox | |

`index.html#sheet` toont alle poses naast elkaar.

## Artifact-versie

De Artifact op claude.ai is hetzelfde bestand zonder de eerste twee regels (doctype en head-meta); die voegt de host zelf toe.
