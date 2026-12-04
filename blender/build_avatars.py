"""Prépare les avatars Quaternius (Universal Base Characters, CC0) pour le jeu.

  blender --background --python blender/build_avatars.py
Variables : AVATAR_SRC (dossier « Universal Base Characters[Standard] » extrait), PREVIEW_DIR (aperçus PNG).

Sorties dans public/models : avatar_male.glb, avatar_female.glb (corps + yeux + squelette, sans textures)
et avatar_hair.glb (coiffures, barbe, sourcils, sans squelette : le jeu les accroche à l'os de la tête).
Les textures sont déposées en JPEG réduits dans public/textures/avatar.
"""
import math
import os

import bpy
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, ".."))
SRC = os.environ.get("AVATAR_SRC", os.path.join(ROOT, "..", "env_import", "quaternius", "Universal Base Characters[Standard]"))
PREVIEW = os.environ.get("PREVIEW_DIR")
MODELS = os.path.join(ROOT, "public", "models")
TEXOUT = os.path.join(ROOT, "public", "textures", "avatar")
os.makedirs(MODELS, exist_ok=True)
os.makedirs(TEXOUT, exist_ok=True)

BODY_DIR = os.path.join(SRC, "Base Characters", "Godot - UE")
TEX_DIR = os.path.join(SRC, "Base Characters", "Textures")
HAIR_DIR = os.path.join(SRC, "Hairstyles", "Rigged to Head Bone", "glTF (Godot -Unreal)")
HAIRS = ["Hair_SimpleParted", "Hair_Long", "Hair_Buns", "Hair_Buzzed", "Hair_BuzzedFemale", "Hair_Beard", "Eyebrows_Regular", "Eyebrows_Female"]


def load(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    return [o for o in bpy.data.objects if o not in before]


def strip_images(objs):
    """Retire les images des matières : le jeu applique ses propres textures réduites."""
    for o in objs:
        if o.type != "MESH":
            continue
        for slot in o.material_slots:
            m = slot.material
            if not m or not m.use_nodes:
                continue
            for n in [n for n in m.node_tree.nodes if n.type == "TEX_IMAGE"]:
                m.node_tree.nodes.remove(n)


def export(name, objs):
    for o in bpy.context.scene.objects:
        o.select_set(False)
    for o in objs:
        o.select_set(True)
    path = os.path.join(MODELS, name)
    bpy.ops.export_scene.gltf(
        filepath=path, export_format="GLB", use_selection=True, export_yup=True,
        export_materials="EXPORT", export_image_format="NONE", export_apply=False,
    )
    print(f"EXPORT {name}: {os.path.getsize(path) / 1024:.0f} Ko")


def shrink(src, dst, size=1024, q=82):
    img = bpy.data.images.load(src)
    w, h = img.size
    k = min(1.0, size / max(w, h))
    img.scale(max(1, int(w * k)), max(1, int(h * k)))
    img.file_format = "JPEG"
    scene = bpy.context.scene
    scene.render.image_settings.file_format = "JPEG"
    scene.render.image_settings.quality = q
    img.save_render(dst, scene=scene)
    bpy.data.images.remove(img)
    print(f"TEX {os.path.basename(dst)}: {os.path.getsize(dst) / 1024:.0f} Ko")


# ---------------------------------------------------------------- corps
for who in ("Male", "Female"):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    objs = load(os.path.join(BODY_DIR, f"Superhero_{who}_FullBody.gltf"))
    for o in list(objs):
        if o.type == "MESH" and not o.data.materials:  # sphère d'aide du pack
            bpy.data.objects.remove(o, do_unlink=True)
            objs.remove(o)
    strip_images(objs)
    export(f"avatar_{who.lower()}.glb", objs)
    if PREVIEW:
        sc = bpy.context.scene
        sc.render.engine = "BLENDER_WORKBENCH"
        sc.display.shading.light = "STUDIO"
        sc.display.shading.color_type = "OBJECT"
        sc.render.resolution_x, sc.render.resolution_y = 500, 700
        cam = bpy.data.objects.new("c", bpy.data.cameras.new("c"))
        sc.collection.objects.link(cam)
        sc.camera = cam
        cam.location = (0, -4.5, 1.0)
        cam.rotation_euler = (math.radians(90), 0, 0)
        sc.render.filepath = os.path.join(PREVIEW, f"avatar_{who.lower()}.png")
        bpy.ops.render.render(write_still=True)

# ---------------------------------------------------------------- coiffures (sans squelette)
bpy.ops.wm.read_factory_settings(use_empty=True)
keep = []
for h in HAIRS:
    objs = load(os.path.join(HAIR_DIR, h + ".gltf"))
    meshes = [o for o in objs if o.type == "MESH" and o.data.materials]
    for o in meshes:
        # fige la pose de repos, détache du squelette pour obtenir un maillage simple
        bpy.context.view_layer.objects.active = o
        for mod in list(o.modifiers):
            if mod.type == "ARMATURE":
                bpy.ops.object.modifier_apply(modifier=mod.name)
        o.parent = None
        o.name = h
        keep.append(o)
    for o in objs:
        if o not in meshes and o.name in bpy.data.objects:
            bpy.data.objects.remove(o, do_unlink=True)
strip_images(keep)
export("avatar_hair.glb", keep)

# ---------------------------------------------------------------- textures
shrink(os.path.join(TEX_DIR, "T_Superhero_Male_Ligh.png"), os.path.join(TEXOUT, "male_light.jpg"))
shrink(os.path.join(TEX_DIR, "T_Superhero_Male_Dark.png"), os.path.join(TEXOUT, "male_dark.jpg"))
shrink(os.path.join(TEX_DIR, "T_Superhero_Female_Light_BaseColor.png"), os.path.join(TEXOUT, "female_light.jpg"))
shrink(os.path.join(TEX_DIR, "T_Superhero_Female_Dark_BaseColor.png"), os.path.join(TEXOUT, "female_dark.jpg"))
shrink(os.path.join(TEX_DIR, "T_Superhero_Male_Normal.png"), os.path.join(TEXOUT, "male_normal.jpg"))
shrink(os.path.join(TEX_DIR, "T_Superhero_Female_Normal.png"), os.path.join(TEXOUT, "female_normal.jpg"))
shrink(os.path.join(TEX_DIR, "T_Eye_Brown.png"), os.path.join(TEXOUT, "eye.jpg"), 256)
shrink(os.path.join(HAIR_DIR, "T_Hair_1_BaseColor.png"), os.path.join(TEXOUT, "hair1.jpg"), 512)
shrink(os.path.join(HAIR_DIR, "T_Hair_2_BaseColor.png"), os.path.join(TEXOUT, "hair2.jpg"), 512)
print("TERMINE")
