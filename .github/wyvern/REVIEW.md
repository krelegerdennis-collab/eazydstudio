# Wyvern Me Crazy · review vóór live

Elke wijziging aan de game gaat pas live na een review door een **onafhankelijke reviewer** (een agent die de wijziging niet zelf heeft gebouwd). De reviewer leest de hele diff van de PR, draait de checks en geeft per punt 0 of 1. **Live mag alleen bij 9 of 10.** Onder de 9: bevindingen oplossen, daarna een nieuwe review (door een nieuwe reviewer, niet dezelfde).

De score komt in de PR als reactie, met per punt de onderbouwing (bestand:regel waar het om gaat).

## De 10 punten

| # | Punt | 1 punt als |
|---|------|------------|
| 1 | **Werkt het** | De wijziging doet wat de PR belooft; geen logische fouten, randgevallen (lege tas, level 1, dood, geen netwerk) gedacht. |
| 2 | **Server controleert** | Alles wat buit, XP, goud, items of levels geeft wordt door de server (`hero.js`) gecontroleerd; de client kan niets toekennen of valsspelen. |
| 3 | **Client en server passen** | `rules.js` = `rules.mjs`; bij regelwijziging is `RULES_V` opgehoogd; berichten tussen client en server kloppen aan beide kanten. |
| 4 | **Oude saves** | Een bestaande speler (oude save, oude tutorialstand, oude items) laadt zonder fout en verliest niets. |
| 5 | **Telefoon** | Op 320 px en 390 px breed overlapt niets belangrijks, alles is te tikken, panelen scrollen. |
| 6 | **Snelheid** | Niets nieuws per frame dat zwaar is; geen extra downloads bij de start zonder reden; fps op een trage telefoon niet lager dan voorheen. |
| 7 | **Geen geheimen** | Geen webhook-URL's, sleutels, e-mailadressen of interne notities (HANDOFF) in de publieke repo. |
| 8 | **Engels en stijl** | Alle tekst die de speler ziet is Engels en past bij de toon van de game; site-teksten (titel, beschrijving, wiki) kloppen nog met de game; geen modelnamen in code of in commit-teksten (de vaste `Co-Authored-By`-regel onderaan een commit is toegestaan). |
| 9 | **CI groen** | `Wyvern CI` slaagt (code checks + smoke test) op de laatste commit van de PR. |
| 10 | **Getest en afgemaakt** | Er is in een echte browser getest: pc (ook met het toetsenbord) en telefoon-emulatie (390 en 320 px); eerdere bevindingen zijn opgelost; dev-kopie en live-kopie gelijk. Een test op een echte telefoon doet Dennis na live. |

## Zo draai je de checks lokaal

```
node .github/wyvern/check.mjs
npm install --prefix .github/wyvern --no-save puppeteer@24     (eenmalig)
python -m http.server 8080        (in de repo-root, apart venster)
BASE=http://localhost:8080 NODE_PATH=.github/wyvern/node_modules node .github/wyvern/smoke.cjs
```

## Uitslag (zo in de PR zetten)

```
Review: 9/10 — mag live
1 ok · 2 ok · 3 ok · 4 ok · 5 ok · 6 ok · 7 ok · 8 ok · 9 ok · 10 FOUT (reden + bestand:regel)
```
