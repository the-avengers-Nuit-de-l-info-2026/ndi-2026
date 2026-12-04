"""Convertit l'atrium fourni (OBJ en cm, sans .mtl) en atrium.glb léger pour le jeu.

Lancer :
  blender --background --python blender/build_atrium.py
Variables d'environnement : ATRIUM_OBJ (chemin de l'OBJ), PREVIEW_DIR (aperçus PNG), ATRIUM_YAW (degrés), ATRIUM_HOLE (1 = perce une porte).
Les matières n'ayant pas de .mtl, les textures sont rattachées par nom (voir TEXTURES) ; le reste reçoit une couleur.
"""
import math
import os

import bpy
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, ".."))
OBJ = os.environ.get("ATRIUM_OBJ", os.path.join(ROOT, "..", "env_import", "extract", "source", "ok no actually done.obj"))
TEX = os.environ.get("ATRIUM_TEX", os.path.join(ROOT, "..", "env_import", "extract", "textures"))
OUT = os.path.join(ROOT, "public", "models", "atrium.glb")
PREVIEW = os.environ.get("PREVIEW_DIR")
YAW = float(os.environ.get("ATRIUM_YAW", "180"))
HOLE = os.environ.get("ATRIUM_HOLE", "1") == "1"
SCALE = 0.5            # 1 unité du fichier = 0,5 m : plafond ≈ 9 m, personnage de 1,7 m à l'échelle
CENTER = (216.0, 8.0)  # centre du hall dans le plan (x, y Blender) avant mise à l'échelle

# matière -> (image de couleur, image de relief ou None, rugosité)
TEXTURES = {
    "lambert3SG": ("WALLS_UPDATE.jpeg", None, 0.9),
    "lambert7SG": ("Floor_Texture.jpeg", "Floor_Normal.jpeg", 0.35),
    "lambert9SG": ("roof_texture.jpeg", None, 0.95),
    "lambert5SG": ("Pillar_Texture.jpeg", None, 0.7),
    "lambert6SG": ("Pillar_Texture_1.jpeg", None, 0.7),
    "lambert4SG": ("Door_Texture.jpeg", None, 0.7),
    "lambert8SG": ("Door_Texture_1.jpeg", None, 0.7),
}
# matières de décor à couleur unie (feuillage, fleurs, terre…) : nom -> couleur
COLORS = {
    "test2:lambert2SG": (0.42, 0.56, 0.26), "test2:lambert9SG": (0.30, 0.50, 0.24),
    "test2:lambert12SG": (0.78, 0.46, 0.55), "test2:lambert3SG": (0.36, 0.58, 0.30),
    "test2:lambert10SG": (0.55, 0.45, 0.80), "test2:lambert4SG": (0.40, 0.62, 0.32),
    "test2:lambert13SG": (0.45, 0.33, 0.22), "test2:lambert15SG": (0.35, 0.28, 0.20),
    "test2:lambert14SG": (0.30, 0.25, 0.20), "test2:lambert11SG": (0.85, 0.75, 0.35),
    "test:test:lambert1SG": (0.74, 0.62, 0.34),
}
DEFAULT = (0.62, 0.55, 0.42)
DECIMATE = {  # matières très denses (plantes) : part de triangles conservée
    "test2:lambert2SG": 0.25, "test2:lambert9SG": 0.3, "test2:lambert12SG": 0.3,
    "test2:lambert3SG": 0.3, "test2:lambert10SG": 0.3, "test2:lambert4SG": 0.4,
}
MAX_TEX = 1024


def small_image(name):
    path = os.path.join(TEX, name)
    img = bpy.data.images.load(path)
    w, h = img.size
    k = min(1.0, MAX_TEX / max(w, h))
    if k < 1:
        img.scale(max(1, int(w * k)), max(1, int(h * k)))
    img.pack()
    return img


def make_material(name):
    m = bpy.data.materials[name]
    m.use_nodes = True
    nodes, links = m.node_tree.nodes, m.node_tree.links
    bsdf = next(n for n in nodes if n.type == "BSDF_PRINCIPLED")
    for n in list(nodes):
        if n.type == "TEX_IMAGE":
            nodes.remove(n)
    if name in TEXTURES:
        col, nor, rough = TEXTURES[name]
        t = nodes.new("ShaderNodeTexImage")
        t.image = small_image(col)
        links.new(t.outputs["Color"], bsdf.inputs["Base Color"])
        if nor and os.path.exists(os.path.join(TEX, nor)):
            n = nodes.new("ShaderNodeTexImage")
            n.image = small_image(nor)
            n.image.colorspace_settings.name = "Non-Color"
            nm = nodes.new("ShaderNodeNormalMap")
            nm.inputs["Strength"].default_value = 0.5
            links.new(n.outputs["Color"], nm.inputs["Color"])
            links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
        bsdf.inputs["Roughness"].default_value = rough
    else:
        c = COLORS.get(name, DEFAULT)
        bsdf.inputs["Base Color"].default_value = (*c, 1)
        bsdf.inputs["Roughness"].default_value = 0.8
    bsdf.inputs["Metallic"].default_value = 0.0
    return m


bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.wm.obj_import(filepath=OBJ)
src = next(o for o in bpy.context.scene.objects if o.type == "MESH")

# une pièce par matière, pour pouvoir alléger les plantes sans abîmer l'architecture
bpy.context.view_layer.objects.active = src
src.select_set(True)
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.mesh.separate(type="MATERIAL")
bpy.ops.object.mode_set(mode="OBJECT")
parts = [o for o in bpy.context.scene.objects if o.type == "MESH"]

for o in parts:
    mat = o.data.materials[0].name if o.data.materials else "none"
    if mat in DECIMATE:
        mod = o.modifiers.new("dec", "DECIMATE")
        mod.ratio = DECIMATE[mat]
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.modifier_apply(modifier="dec")
    o.name = mat.replace(":", "_")
    for slot in o.data.materials:
        make_material(slot.name)

# recentre, met à l'échelle, oriente
root = bpy.data.objects.new("Atrium", None)
bpy.context.scene.collection.objects.link(root)
for o in parts:
    o.parent = root
root.location = (0, 0, 0)
for o in parts:
    o.location.x -= CENTER[0]
    o.location.y -= CENTER[1]
root.scale = (SCALE, SCALE, SCALE)
root.rotation_euler = (0, 0, math.radians(YAW))
bpy.context.view_layer.update()

if HOLE:
    # perce une grande porte dans le mur -Y (celui à la double porte ; le yaw 180° le tourne vers la galerie) : 10 m de large, 4 m de haut,
    # comme la galerie qui viendra s'y raccorder
    import bmesh
    hw, hh = 10.0, 8.0  # demi-largeur / hauteur, en unités du fichier
    for o in parts:
        if o.name.startswith("lambert7SG"):  # le sol reste
            continue
        bm = bmesh.new()
        bm.from_mesh(o.data)
        # découpe d'abord le long des bords de la porte, sinon les grands panneaux restent entiers
        for co, no in (((CENTER[0] - hw, 0, 0), (1, 0, 0)), ((CENTER[0] + hw, 0, 0), (1, 0, 0)), ((0, hh, 0), (0, 1, 0))):
            geom = list(bm.verts) + list(bm.edges) + list(bm.faces)
            bmesh.ops.bisect_plane(bm, geom=geom, plane_co=co, plane_no=no)
        kill = []
        for f in bm.faces:
            c = f.calc_center_median()  # coordonnées locales du fichier : x, y = hauteur, z = profondeur
            if o.name.startswith(("lambert4SG", "lambert8SG")) or (c.z > 14.0 and abs(c.x - CENTER[0]) < hw and c.y < hh):
                kill.append(f)
        bmesh.ops.delete(bm, geom=kill, context="FACES")
        bm.to_mesh(o.data)
        bm.free()

bpy.ops.object.select_all(action="DESELECT")
for o in parts + [root]:
    o.select_set(True)
os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.export_scene.gltf(
    filepath=OUT, export_format="GLB", use_selection=True, export_apply=True, export_yup=True,
    export_materials="EXPORT", export_image_format="JPEG", export_jpeg_quality=78,
)
print(f"EXPORT atrium.glb: {os.path.getsize(OUT) / 1048576:.1f} Mo, triangles: "
      f"{sum(len(o.data.polygons) for o in parts)}")

if PREVIEW:
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_WORKBENCH"
    sc.display.shading.light = "FLAT"
    sc.display.shading.color_type = "TEXTURE"
    sc.render.resolution_x, sc.render.resolution_y = 1100, 700
    sc.world = bpy.data.worlds.new("w")
    sc.world.color = (0.35, 0.35, 0.4)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.data.lens = 22
    cam.data.clip_end = 1000
    sc.collection.objects.link(cam)
    sc.camera = cam
    views = {
        "door": ((0, -9, 1.7), (88, 0, 0)),
        "inside": ((0, 9, 1.7), (88, 0, 180)),
        "side": ((-14, 0, 1.7), (88, 0, -90)),
        "high": ((7, -12, 3.0), (84, 0, 15)),
        "outside": ((0, 22, 1.7), (88, 0, 180)),
    }
    for k, (loc, rot) in views.items():
        cam.location = loc
        cam.rotation_euler = tuple(math.radians(a) for a in rot)
        sc.render.filepath = os.path.join(PREVIEW, f"atrium_{k}.png")
        bpy.ops.render.render(write_still=True)
