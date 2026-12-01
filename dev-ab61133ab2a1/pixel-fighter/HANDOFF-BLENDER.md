# Handoff: Blender-modellen voor Pixel Fighter

Voor de sessie die de karakters en het Blender-werk doet. Dit document staat op zichzelf; je hebt de rest van het gesprek niet nodig.

## 1. Wat dit is

Pixel Fighter is een prototype van een 1-tegen-1 wapenfighter in pixel art, in de browser (één HTML-bestand, WebGL). De stijlreferentie is *Last Ditch Effort* van Moonwell Games: donker, bijna monochroom, silhouetten met een lichte rand, en één felle signaalkleur per vechter. We nemen de principes over, niet hun personages.

De vechters zijn 3D-modellen. Het spel rendert ze elke frame op 320 × 232 pixels zonder anti-aliasing en zet dat om naar een vast palet met lijnwerk. Op het scherm is een vechter ongeveer 104 pixels hoog.

Nu zijn de modellen opgebouwd uit buizen, bollen en blokken in code. **Jouw taak: ze vervangen door echt gemodelleerde meshes voor twee vechters, REN en VOLK.**

- Repo: `krelegerdennis-collab/eazydstudio`, branch `ccr-679b26fd-3xzngb`
- Map: `dev-ab61133ab2a1/pixel-fighter/`
- Bestanden: `index.html` (het spel), `ART-BIBLE.md` (stijlregels), `tools/blender_export_parts.py` (exportscript, ook onderaan dit document)
- Speelbare versie: https://claude.ai/artifact/CQBze79dpjRGfDh29kCDj9 (privé; alleen de eigenaar kan hem openen)

## 2. Wat je oplevert

Per vechter één bestand: `models/ren.json` en `models/volk.json`, gemaakt met het exportscript. Zet ze in `dev-ab61133ab2a1/pixel-fighter/models/`. Het spel laadt ze vanzelf bij het opstarten.

Je hoeft niet alles in één keer te doen. Elk onderdeel dat in het bestand zit vervangt de vorm uit code; wat ontbreekt blijft de oude vorm. Begin dus gerust met alleen het hoofd of alleen het wapen.

Lever ook de `.blend`-bestanden mee, zodat er later aan verder gewerkt kan worden.

## 3. Hoe het spel een vechter opbouwt

Dit bepaalt hoe je moet modelleren, dus lees het eerst.

- **Geen skinning.** Elk onderdeel is een star mesh dat tussen twee gewrichten wordt geplaatst. Een elleboog buigt doordat bovenarm en onderarm los van elkaar draaien. Maak de uiteinden van ledematen daarom rond en laat ze iets voorbij het gewricht doorlopen, zodat er bij het buigen geen gat valt.
- **Ledematen rekken mee in de lengte.** Dij, scheen, bovenarm, onderarm, romp en nek worden langs het bot geschaald als de afstand tussen de gewrichten iets afwijkt. Houd je daarom aan de botlengtes hieronder.
- **Eén mesh voor links en rechts.** Dezelfde arm en hetzelfde been worden twee keer getekend, niet gespiegeld. Modelleer ze dus symmetrisch, of accepteer dat een detail aan beide kanten op dezelfde plek zit.
- **De romp en het hoofd worden door het spel ongeveer 30 graden naar de camera gedraaid.** Modelleer ze recht.
- **Stofdelen zwaaien vanaf hun oorsprong.** Paardenstaart, sjerp en jaspand zijn starre stukken die met vertraging achter het lichaam aan bewegen.

## 4. Rustpose en assen in Blender

- De vechter kijkt naar **−Y** (dat is het vooraanzicht in Blender, Numpad 1). **Z is omhoog.** De voeten staan op Z = 0.
- **Armen hangen recht omlaag langs het lichaam** (geen T-pose, geen A-pose). Benen recht omlaag. De voet wijst recht naar voren.
- **Elk onderdeel is een apart mesh-object.** De **oorsprong (origin) van het object ligt op het gewricht waar het onderdeel begint** (zie de tabel). Alleen de positie van de oorsprong telt; rotatie en schaal van het object worden bij het exporteren toegepast.
- Het wapen staat rechtop: greep op de oorsprong, kling of hamerkop omhoog (+Z).
- Zet alle objecten in een collectie met de naam `ren` of `volk`.

Maateenheid: 1 Blender-eenheid = 1 modeleenheid is het makkelijkst (een vechter is dan ongeveer 85 eenheden hoog). Werk je liever in meters, pas dan `UNITS_PER_BLENDER_UNIT` bovenin het script aan.

## 5. Onderdelen

Objectnamen moeten precies zo heten (hoofdletters en `.001` maken niet uit).

| Object | Oorsprong op | Loopt naar | Opmerking |
|---|---|---|---|
| `pelvis` | heup | | bekken en bovenkant van de benen |
| `torso` | heup | schouderpunt (omhoog) | inclusief schouders, riem, kleding op de romp |
| `neck` | schouderpunt | midden van het hoofd | |
| `head` | midden van het hoofd | | inclusief haar, gezicht, hoofdband of helm |
| `upper_arm` | schouder | elleboog (omlaag) | één mesh, wordt twee keer gebruikt |
| `forearm` | elleboog | pols (omlaag) | |
| `hand` | pols | | gesloten vuist; de hand houdt het wapen vast |
| `thigh` | heup | knie (omlaag) | één mesh, wordt twee keer gebruikt |
| `shin` | knie | enkel (omlaag) | |
| `foot` | enkel | tenen (naar voren) | de enkel zit 3 eenheden boven de grond |
| `weapon` | de hand die het wapen vasthoudt | punt (omhoog) | |
| `tail` | achterhoofd | omlaag | alleen REN: paardenstaart, 11 lang |
| `sash` | voorkant van de riem | omlaag | alleen REN: sjerp, 12 lang |
| `coat` | heup | omlaag | alleen VOLK: jaspand, ongeveer 22 lang |

## 6. Maten

Alle maten in modeleenheden. Het spel schaalt alles daarna met 1,3.

| | REN | VOLK |
|---|---|---|
| Heup boven de grond | 42 | 39 |
| Romp (heup tot schouderpunt) | 26 | 29 |
| Nek (schouderpunt tot midden hoofd) | 10 | 8,5 |
| Hoofd, straal ongeveer | 6,6 hoog, 5,6 diep | 6,8 hoog, 6 diep |
| Totale hoogte rechtop | circa 85 | circa 83 |
| Schouders: halve breedte | 7,4 | 10,8 |
| Schouders: onder het schouderpunt | 1,5 | 1,5 |
| Bovenarm | 13 | 13 |
| Onderarm | 13 | 13 |
| Hand, straal ongeveer | 2,6 | 3,5 |
| Heupen: halve breedte | 4,2 | 5,6 |
| Dij | 19 | 18 |
| Scheen | 20 | 18 |
| Voet, lengte vanaf de enkel | 7 | 9 |

Diktes ter indicatie (de huidige vormen): bij REN is de romp op borsthoogte ongeveer 12 diep en 17 breed, de dij 11 dik; bij VOLK de romp 19 diep en 25 breed, de dij 13 dik. Je mag hiervan afwijken als het silhouet er beter van wordt.

**Wapens** (oorsprong = de hand die het wapen vasthoudt):

| | Katana (REN) | Oorlogshamer (VOLK) |
|---|---|---|
| Punt of midden van de kop, boven de hand | 36 | 40 |
| Onderkant (knop), onder de hand | 5 | 10 |
| Stootplaat, boven de hand | 3 | geen |
| Tweede hand | 4 onder de eerste hand | 13 boven de eerste hand |
| Afmeting | kling ongeveer 3 breed en 1 dik | kop ongeveer 13 breed, 10 hoog, 9 diep, met punt erbovenop |

Houd punt en lengte aan: de trefvlakken en de smears in het spel rekenen met deze maten.

## 7. Materialen

Geen textures. Geef elk vlak één van zes materialen; de naam van het materiaalslot moet beginnen met:

| Naam | Waarvoor | Tinten in het spel (donker naar licht) |
|---|---|---|
| `cloth` | hoofdkleding | `#0b0a10` `#15131c` `#262233` `#2f2a40` |
| `cloth2` | tweede stof: windsels, laarzen, jas, riemen | `#15131c` `#221f2e` `#3a3550` `#4a4563` |
| `skin` | huid | `#3a3550` `#6b6584` `#a9a4bd` `#d6d2e4` |
| `hair` | haar, baard | `#07060b` `#0e0c15` `#1f1c2a` `#2a2638` |
| `steel` | metaal | `#3a3550` `#7d7896` `#d6d2e4` `#f2eff7` |
| `accent` | signaalkleur, altijd vlak | REN `#35e0ff`, VOLK `#ff2a55` |

De kleur in Blender zelf maakt niet uit; alleen de naam telt.

**Accent is schaars.** Het hoort op het deel van het wapen dat raakt (de hele kling, de hamerkop), op één herkenningsteken (hoofdband van REN, kam van VOLK), de ogen, en bij REN de sjerp. Nergens anders.

## 8. Modelleren voor deze stijl

Het eindresultaat is ongeveer 104 pixels hoog. Wat je modelleert moet dat overleven.

- **Silhouet eerst.** Vul het model zwart en kijk van opzij: zijn hoofd, handen, voeten en wapen nog te herkennen? Maak handen, voeten en wapen iets groter dan realistisch.
- **Details kleiner dan ongeveer 1,5 eenheid verdwijnen.** Liever drie grote vormen dan twintig kleine.
- **Het licht komt van voor-boven** en valt in vier harde banden. Ronde vormen geven een zachte bandverdeling; een scherpe rand geeft een harde lichtgrens. Gebruik smooth shading voor ronde delen en harde randen waar je een lijn wilt.
- **Lijnen ontstaan uit diepteverschil.** Het spel tekent een lichte lijn waar een vorm duidelijk vóór een andere ligt, en een schaduwlijn op de vorm erachter. Wil je een lijn zien (revers, riem, schouderplaat, plooi), laat dat deel dan minstens 2 eenheden uitsteken. Vlakke details zonder diepteverschil zie je niet.
- **Laag aantal polygonen is prima.** Richtlijn: hooguit 2000 driehoeken per onderdeel. De harde grens is 21 845 driehoeken per materiaal per onderdeel.
- **Sluit meshes.** Open randen geven gaten in het silhouet.

## 9. De twee vechters

### REN

Snelle zwaardvechter met een katana. Wint op afstand en met tempo.

- Smal en rechtop; lange benen.
- Mouwloos jak met revers en een knoop op de riem; blote bovenarmen, onderarmen omwonden (`cloth2`).
- Wijde hakama die naar de enkel uitloopt. Dat maakt elke stap en trap een grotere vorm.
- Stekelig haar met een paardenstaart; hoofdband in accent.
- Sjerp in accent aan de voorkant van de riem.
- Katana: donkere greep, stalen stootplaat, kling volledig in accent.
- Houding: beheerst, precies. Geen pantser.

### VOLK

Zware vechter met een tweehandige oorlogshamer. Traag, maar elke klap telt.

- Breed en voorovergebogen; het hoofd zit laag tussen hoge schouders.
- Kraag of mantel over de schouders, stalen schouderplaten, een borstriem met gesp.
- Blote bovenarmen, stalen pantserhandschoenen tot de elleboog.
- Laarzen (`cloth2`) en knieplaten; lange jas met een pand achter.
- Helm met een kam in accent bovenop; baard.
- Hamer: stalen steel, kop in accent met een stalen band eromheen, een punt bovenop en een knop onderaan.

Je mag de ontwerpen verbeteren, zolang het silhouet, het wapen en de plek van het accent herkenbaar blijven. In `ART-BIBLE.md` staat de volledige beschrijving.

## 10. Exporteren en testen

1. Open het `.blend`-bestand en draai `tools/blender_export_parts.py` (Scripting > Open > Run Script), of vanaf de opdrachtregel:
   `blender vechter.blend --background --python blender_export_parts.py -- ren`
2. Het script schrijft `models/ren.json` naast het `.blend`-bestand en meldt per onderdeel het aantal driehoeken en welke onderdelen ontbreken.
3. Kopieer het bestand naar `dev-ab61133ab2a1/pixel-fighter/models/`.
4. Serveer de map met een lokale server (`python3 -m http.server` in de repo) en open `/dev-ab61133ab2a1/pixel-fighter/`. Via `file://` laadt de browser het model niet.
5. `index.html#sheet` toont alle poses van beide vechters naast elkaar; dat is de snelste controle.

In de browserconsole kan het ook direct: `__game.loadModel('ren', json)` geeft de lijst met geladen onderdelen terug.

**Het exportscript is niet in Blender getest.** In de omgeving waar het geschreven is, was geen Blender beschikbaar. De syntaxis klopt en het formaat is in het spel gecontroleerd met een proefmodel, maar draai het eerst op één eenvoudig onderdeel en controleer het resultaat. Staat een onderdeel gedraaid of gespiegeld, dan zit de fout waarschijnlijk in de functie `convert`.

### Formaat van het bestand

```json
{"fighter":"ren","parts":{"head":{"skin":{"pos":[x,y,z,...],"nor":[x,y,z,...],"idx":[0,1,2,...]},"hair":{...}},"torso":{...}}}
```

Per onderdeel en per materiaal een lijst posities, normalen en driehoek-indices. Lokale assen in dit bestand: de oorsprong is het begingewricht, **+Y loopt langs het bot** (bij romp, nek, hoofd, bekken en wapen is dat omhoog; bij ledematen omlaag; bij de voet naar voren), **+Z is de rechterkant van de vechter**. Bij onderdelen die omhoog lopen is +X de voorkant; bij hangende onderdelen is +X de achterkant. Het script regelt dit; je hoeft er alleen op te letten als je iets met de hand aanpast.

## 11. Wat je niet hoeft te doen

- Geen rig, geen skinning, geen animaties. Poses en animatie zitten in het spel.
- Geen textures, geen UV's.
- Geen tweede vechterpaar of nieuwe wapens; eerst deze twee.

## 12. Vragen die open staan

- Als de starre onderdelen bij ellebogen en knieën te veel opvallen, is skinning de volgende stap. Dat vraagt een ander exportformaat en een aanpassing in het spel; meld het als je daar tegenaan loopt.
- Dezelfde aanpak moet later naar Godot 4. Houd de `.blend`-bestanden daarom netjes: één collectie per vechter, de objectnamen uit dit document.

## Bijlage: `tools/blender_export_parts.py`

```python
# Pixel Fighter: exporteer een vechter uit Blender naar models/<vechter>.json
#
# Gebruik: open dit bestand in Blender (Scripting > Open > Run Script), of
#   blender mijn_vechter.blend --background --python blender_export_parts.py -- ren
#
# Verwacht (zie HANDOFF-BLENDER.md):
# - Een collectie met de naam van de vechter ("ren" of "volk"), of anders de geselecteerde objecten.
# - Per onderdeel een apart mesh-object met de naam uit PARTS (hoofdletters en ".001" maken niet uit).
# - De oorsprong (origin) van elk object ligt op het gewricht waar het onderdeel begint.
# - Rustpose: vechter kijkt naar -Y (vooraanzicht in Blender), Z is omhoog, ledematen hangen recht omlaag,
#   voet wijst recht naar voren, wapen staat rechtop met de greep op de oorsprong.
# - Materiaalnamen beginnen met: cloth, cloth2, skin, hair, steel of accent.

import bpy, json, os, sys
from mathutils import Vector

FIGHTER = "ren"
UNITS_PER_BLENDER_UNIT = 1.0   # 1.0 als je op modelmaat werkt (vechter ca. 85 eenheden hoog). Werk je in meters op 1,80 m: 47.2
OUT_DIR = "//models"           # relatief aan het .blend-bestand

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
if argv:
    FIGHTER = argv[0]

# richting van het bot in de rustpose bepaalt hoe de assen worden omgezet
PARTS = {
    "torso": "up", "neck": "up", "head": "up", "pelvis": "up", "weapon": "up",
    "thigh": "down", "shin": "down", "upper_arm": "down", "forearm": "down", "hand": "down",
    "tail": "down", "sash": "down", "coat": "down",
    "foot": "fwd",
}
MATERIALS = ["cloth2", "cloth", "skin", "hair", "steel", "accent"]  # cloth2 eerst, anders wint "cloth"


def convert(kind, v):
    """Blender (X rechts van de kijker, -Y voorkant, Z omhoog) naar het lokale assenstelsel van het spel:
    Y loopt langs het bot, Z wijst naar de rechterkant van de vechter (de camerakant)."""
    x, y, z = v
    if kind == "up":
        return (-y, z, -x)
    if kind == "down":
        return (y, -z, -x)
    return (-z, -y, -x)  # fwd


def material_key(name):
    n = (name or "").lower()
    for key in MATERIALS:
        if n.startswith(key):
            return key
    return "cloth"


def loop_normals(mesh):
    try:
        mesh.calc_normals_split()  # nodig voor Blender 4.0 en ouder; bestaat niet meer vanaf 4.1
    except AttributeError:
        pass
    return [l.normal.copy() for l in mesh.loops]


def export():
    coll = bpy.data.collections.get(FIGHTER) or bpy.data.collections.get(FIGHTER.upper())
    objects = list(coll.all_objects) if coll else list(bpy.context.selected_objects)
    deps = bpy.context.evaluated_depsgraph_get()
    parts, report = {}, []
    for obj in objects:
        if obj.type != "MESH":
            continue
        name = obj.name.lower().split(".")[0]
        kind = PARTS.get(name)
        if not kind:
            report.append("overgeslagen (onbekende naam): " + obj.name)
            continue
        ev = obj.evaluated_get(deps)
        mesh = ev.to_mesh()
        mesh.calc_loop_triangles()
        normals = loop_normals(mesh)
        mw = ev.matrix_world
        origin = mw.translation.copy()
        nm = mw.to_3x3().inverted_safe().transposed()
        subs = parts.setdefault(name, {})
        for tri in mesh.loop_triangles:
            slot = obj.material_slots[tri.material_index] if tri.material_index < len(obj.material_slots) else None
            key = material_key(slot.name if slot else "")
            sm = subs.setdefault(key, {"pos": [], "nor": [], "idx": []})
            for li in tri.loops:
                co = (mw @ mesh.vertices[mesh.loops[li].vertex_index].co - origin) * UNITS_PER_BLENDER_UNIT
                n = (nm @ normals[li]).normalized() if normals[li].length > 0 else Vector((0, 0, 1))
                sm["idx"].append(len(sm["pos"]) // 3)
                sm["pos"] += [round(c, 3) for c in convert(kind, co)]
                sm["nor"] += [round(c, 3) for c in convert(kind, n)]
        ev.to_mesh_clear()
        tris = sum(len(s["idx"]) // 3 for s in subs.values())
        report.append("%s: %d driehoeken, materialen: %s" % (name, tris, ", ".join(subs)))
        for key, sm in subs.items():
            if len(sm["pos"]) // 3 > 65535:
                report.append("  LET OP: %s/%s heeft meer dan 21845 driehoeken en wordt door het spel overgeslagen" % (name, key))
    out_dir = bpy.path.abspath(OUT_DIR)
    os.makedirs(out_dir, exist_ok=True)
    path = os.path.join(out_dir, FIGHTER + ".json")
    with open(path, "w", encoding="utf-8") as fh:
        json.dump({"fighter": FIGHTER, "parts": parts}, fh, separators=(",", ":"))
    print("\n".join(report))
    print("geschreven:", path)
    missing = [p for p in ("thigh", "shin", "foot", "pelvis", "torso", "neck", "head", "upper_arm", "forearm", "hand", "weapon") if p not in parts]
    if missing:
        print("niet aanwezig (het spel gebruikt hiervoor de vorm uit code):", ", ".join(missing))


export()
```
