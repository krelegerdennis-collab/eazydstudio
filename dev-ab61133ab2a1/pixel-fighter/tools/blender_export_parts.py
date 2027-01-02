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
