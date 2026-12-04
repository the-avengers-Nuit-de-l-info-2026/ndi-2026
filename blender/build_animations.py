"""Extrait quelques clips de la « Universal Animation Library » de Quaternius (CC0) pour le jeu.

  blender --background --python blender/build_animations.py
Variables : UAL_SRC (dossier extrait du pack « Universal Animation Library [Standard] »).

Sortie : public/models/avatar_anims.glb — squelette seul (sans maillage) et les clips
idle, walk, talk, talk2. Le pack utilise le même squelette que les « Universal Base Characters » :
src/world/Avatar.jsx applique ces clips directement aux personnages (guide, hologrammes, visiteur).
"""
import os
import re

import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, ".."))
SRC = os.environ.get("UAL_SRC", os.path.join(ROOT, "..", "env_import", "ual"))
OUT = os.path.join(ROOT, "public", "models", "avatar_anims.glb")

# Préférences par clip : d'abord les noms exacts connus, puis des motifs plus larges.
EXCLUDE = re.compile(r"crouch|sit|swim|crawl|carry|push|back|left|right|bwd|strafe|injur|zombie|drunk|sword|pistol|rifle|spell|punch|jump|fall|death|hit", re.I)
WANT = {
    "idle": [r"^idle(_loop)?$", r"^idle", r"idle"],
    "walk": [r"^walk(_loop)?$", r"^walk_?f(wd|orward)", r"^walk", r"walk"],
    "talk": [r"talk", r"convers", r"explain", r"gestur"],
    "talk2": [r"talk", r"convers", r"explain", r"gestur", r"idle_?2|idle_?talk"],
}


def find_source():
    cands = []
    for d, _, files in os.walk(SRC):
        for f in files:
            if f.lower().endswith((".glb", ".gltf")):
                p = os.path.join(d, f)
                score = 0
                low = p.lower()
                if "godot" in low or "ue" in low.split(os.sep)[-2:][0]:
                    score += 2
                if "standard" in low or "ual" in low:
                    score += 1
                cands.append((score, os.path.getsize(p), p))
    if not cands:
        raise SystemExit(f"Aucun .glb/.gltf trouvé dans {SRC}")
    cands.sort(reverse=True)
    print("SOURCES:", *[c[2] for c in cands[:6]], sep="\n  ")
    return cands[0][2]


bpy.ops.wm.read_factory_settings(use_empty=True)
src = find_source()
bpy.ops.import_scene.gltf(filepath=src)
arm = next((o for o in bpy.context.scene.objects if o.type == "ARMATURE"), None)
if not arm:
    raise SystemExit("Pas de squelette dans " + src)

names = [a.name for a in bpy.data.actions]
print(f"ACTIONS ({len(names)}):", ", ".join(sorted(names)))
print("OS:", ", ".join(b.name for b in arm.data.bones[:30]))

chosen = {}
used = set()
for key, pats in WANT.items():
    pick = None
    for pat in pats:
        rx = re.compile(pat, re.I)
        for a in sorted(names, key=len):
            if a in used or EXCLUDE.search(a) and key != "talk2":
                continue
            if rx.search(a):
                pick = a
                break
        if pick:
            break
    if pick:
        chosen[key] = pick
        used.add(pick)
print("CHOISIS:", chosen)
if "idle" not in chosen or "walk" not in chosen:
    raise SystemExit("Clips idle/walk introuvables : ajuster WANT avec la liste ci-dessus.")

# ne garder que les clips choisis, renommés, chacun sur sa piste NLA
for a in list(bpy.data.actions):
    if a.name not in chosen.values():
        bpy.data.actions.remove(a)
for key, name in chosen.items():
    bpy.data.actions[name].name = key
arm.animation_data_create()
arm.animation_data.action = None
for tr in list(arm.animation_data.nla_tracks):
    arm.animation_data.nla_tracks.remove(tr)
for key in chosen:
    act = bpy.data.actions[key]
    tr = arm.animation_data.nla_tracks.new()
    tr.name = key
    tr.strips.new(key, int(act.frame_range[0]), act)

# squelette seul
for o in list(bpy.context.scene.objects):
    if o.type == "MESH":
        bpy.data.objects.remove(o, do_unlink=True)
for o in bpy.context.scene.objects:
    o.select_set(o == arm or o.parent == arm)
bpy.context.view_layer.objects.active = arm

os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.export_scene.gltf(
    filepath=OUT,
    export_format="GLB",
    use_selection=True,
    export_animations=True,
    export_animation_mode="NLA_TRACKS",
    export_force_sampling=True,
    export_optimize_animation_size=True,
    export_materials="NONE",
    export_yup=True,
)
print(f"EXPORT {OUT}: {os.path.getsize(OUT) / 1024:.0f} Ko")
