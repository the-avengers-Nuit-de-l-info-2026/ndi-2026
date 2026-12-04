"""Prépare le guide du musée : avatar Microsoft Rocketbox « Business_Male_03 » (licence MIT).

  blender --background --python blender/build_guide.py -- [SRC_DIR] [OUT_GLB]

SRC_DIR : dossier contenant Export/Business_Male_03_facial.fbx et Textures/m020_*.tga
          (défaut : ../env_import/rocketbox, ou variable ROCKETBOX_SRC).
OUT_GLB : défaut public/models/guide.glb.
Options (variables d'environnement) :
  GUIDE_TEX=1024     taille max des textures (px) du corps, des cheveux et des cartes de rugosité
  GUIDE_HEAD_TEX=2048  taille max des cartes couleur + normale de la tête (1024 => GLB ~2.5 Mo)
  GUIDE_HEIGHT=1.80  hauteur finale (m)
  GUIDE_PROBE=1      teste les axes de rotation (mâchoire, paupières, membres) et les affiche

Ce que fait le script :
  - importe le FBX (maillage hipoly unique, squelette Biped 80 os dont 28 os faciaux, 175 shape keys) ;
  - remet la pose au repos (A-pose du FBX), applique les transformations : mètres, pieds à y=0,
    visage vers +Z une fois exporté en Y-up, hauteur GUIDE_HEIGHT ;
  - ne garde que les shape keys utiles : 15 visèmes (AA_VI_*) et 52 ARKit (AK_*), nettoyées du bruit ;
  - reconstruit 3 matériaux PBR propres (corps, tête, cheveux) : couleur + normal map + rugosité
    dérivée de la carte « specular » (tissu ~0.6, peau ~0.5, yeux brillants), metallic 0 ;
  - textures réduites en JPEG (PNG avec alpha pour les mèches de cheveux), intégrées au GLB ;
  - exporte public/models/guide.glb (skin + morph targets, sans animation).
"""
import json
import math
import os
import shutil
import struct
import sys
import tempfile

import bpy
import numpy as np
from mathutils import Matrix, Quaternion, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, ".."))
ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
SRC = os.path.abspath(ARGS[0] if len(ARGS) > 0 else os.environ.get(
    "ROCKETBOX_SRC", os.path.join(ROOT, "..", "env_import", "rocketbox")))
OUT = os.path.abspath(ARGS[1] if len(ARGS) > 1 else os.path.join(ROOT, "public", "models", "guide.glb"))
FBX = os.path.join(SRC, "Export", "Business_Male_03_facial.fbx")
TEX = os.path.join(SRC, "Textures")
TEX_SIZE = int(os.environ.get("GUIDE_TEX", "1024"))
HEAD_TEX_SIZE = int(os.environ.get("GUIDE_HEAD_TEX", "2048"))   # visage vu de près pendant les dialogues
HEIGHT = float(os.environ.get("GUIDE_HEIGHT", "1.80"))
PROBE = os.environ.get("GUIDE_PROBE", "0") == "1"

KEEP_KEYS = ("AA_VI_", "AK_")   # visèmes Oculus + ARKit 52 ; on retire AU_* (FACS), HB_*, SR_* (Vive) et _Neutral
KEY_EPS = 1e-4                  # déplacements < 0.1 mm = bruit de transfert -> 0 (morph targets creux / sparse)
JPEG_Q = {"color": 88, "normal": 92, "rough": 85}
ALPHA_CUTOFF = 0.4              # mèches de cheveux / cils : alphaMode MASK


def log(*a):
    print("[guide]", *a, flush=True)


def to_gltf(v):
    """Blender (Z haut, -Y devant) -> glTF (Y haut, +Z devant)."""
    return (round(float(v[0]), 4), round(float(v[2]), 4), round(float(-v[1]), 4))


def select_only(obj):
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


def apply_transform(obj):
    select_only(obj)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)


def mesh_coords(obj, evaluated=False):
    if evaluated:
        dg = bpy.context.evaluated_depsgraph_get()
        data = obj.evaluated_get(dg).data
    else:
        data = obj.data
    co = np.empty(len(data.vertices) * 3, dtype=np.float64)
    data.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3)
    mw = np.array(obj.matrix_world)
    return co @ mw[:3, :3].T + mw[:3, 3]


# ---------------------------------------------------------------- import
def import_fbx():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    if not os.path.isfile(FBX):
        raise SystemExit(f"FBX introuvable : {FBX}")
    bpy.ops.import_scene.fbx(filepath=FBX, use_anim=False, use_image_search=False,
                             automatic_bone_orientation=False, ignore_leaf_bones=False)
    arms = [o for o in bpy.data.objects if o.type == "ARMATURE"]
    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    others = [o for o in bpy.data.objects if o.type not in ("ARMATURE", "MESH")]
    if len(arms) != 1:
        raise SystemExit(f"attendu 1 armature, trouvé {len(arms)}")
    arm = arms[0]
    # On ne garde que le maillage le plus détaillé (le FBX « facial » n'en a qu'un : *_hipoly_*).
    meshes.sort(key=lambda o: len(o.data.vertices), reverse=True)
    body = meshes[0]
    for o in meshes[1:] + others:
        log("suppression objet superflu :", o.name, o.type)
        bpy.data.objects.remove(o, do_unlink=True)
    for a in list(bpy.data.actions):
        bpy.data.actions.remove(a)
    arm.animation_data_clear()
    body.animation_data_clear()
    return arm, body


def reset_pose(arm, body):
    before = mesh_coords(body, evaluated=True)
    for pb in arm.pose.bones:
        pb.rotation_mode = "QUATERNION"
        pb.matrix_basis = Matrix.Identity(4)
    bpy.context.view_layer.update()
    after = mesh_coords(body, evaluated=True)
    log(f"pose remise au repos (écart maillage max {np.abs(after - before).max() * 1000:.3f} mm)")


def normalize(arm, body):
    """Mètres, pieds au sol, hauteur HEIGHT, transformations appliquées (objets à l'identité)."""
    mw = body.matrix_world.copy()
    body.parent = None
    body.matrix_world = mw
    apply_transform(body)
    apply_transform(arm)
    co = mesh_coords(body)
    lo, hi = co.min(0), co.max(0)
    h0 = hi[2] - lo[2]
    s = HEIGHT / h0
    log(f"hauteur d'origine {h0:.4f} m -> échelle {s:.5f}")
    M = Matrix.Translation((0.0, 0.0, -lo[2] * s)) @ Matrix.Scale(s, 4)
    for o in (arm, body):
        o.matrix_world = M @ o.matrix_world
        apply_transform(o)
    body.parent = arm
    body.matrix_parent_inverse = Matrix.Identity(4)
    mods = [m for m in body.modifiers if m.type == "ARMATURE"]
    if not mods:
        mods = [body.modifiers.new("Armature", "ARMATURE")]
    mods[0].object = arm
    for m in list(body.modifiers):
        if m.type != "ARMATURE":
            body.modifiers.remove(m)
    bpy.context.view_layer.update()
    co = mesh_coords(body)
    ev = mesh_coords(body, evaluated=True)
    log(f"bbox finale min {co.min(0).round(4)} max {co.max(0).round(4)} ; skin au repos écart {np.abs(ev - co).max() * 1000:.4f} mm")


# ---------------------------------------------------------------- shape keys
def clean_shape_keys(body):
    me = body.data
    if not me.shape_keys:
        return []
    kbs = me.shape_keys.key_blocks
    basis_kb = kbs[0]
    for kb in list(kbs)[1:]:
        if not kb.name.startswith(KEEP_KEYS):
            body.shape_key_remove(kb)
    n = len(me.vertices)
    basis = np.empty(n * 3)
    basis_kb.data.foreach_get("co", basis)
    basis = basis.reshape(-1, 3)
    kept = []
    for kb in list(me.shape_keys.key_blocks)[1:]:
        kb.value = 0.0
        kb.slider_min, kb.slider_max = 0.0, 1.0
        co = np.empty(n * 3)
        kb.data.foreach_get("co", co)
        d = co.reshape(-1, 3) - basis
        dist = np.linalg.norm(d, axis=1)
        noisy = dist < KEY_EPS
        d[noisy] = 0.0
        kb.data.foreach_set("co", (basis + d).ravel())
        kept.append((kb.name, int((~noisy).sum()), float(dist.max())))
    me.update()
    log(f"shape keys gardées : {len(kept)}")
    for name, nv, mx in kept:
        log(f"   {name:28s} {nv:5d} sommets, max {mx * 1000:.1f} mm")
    return [k[0] for k in kept]


# ---------------------------------------------------------------- textures / matériaux
def load_px(name):
    img = bpy.data.images.load(os.path.join(TEX, name))
    return img


def save_img(img, path, fmt, quality, noncolor):
    # NB : ne pas toucher à colorspace_settings ici : cela recharge l'image depuis le disque
    # (on perdrait la réduction de taille et le format de sortie).
    img.file_format = fmt
    img.save(filepath=path, quality=quality)
    out = bpy.data.images.load(path)
    out.colorspace_settings.name = "Non-Color" if noncolor else "sRGB"
    out.name = os.path.splitext(os.path.basename(path))[0]
    with open(path, "rb") as f:
        magic = f.read(4)
    ok = magic.startswith(b"\xff\xd8\xff") if fmt == "JPEG" else magic.startswith(b"\x89PNG")
    if not ok or tuple(out.size) != tuple(img.size):
        raise SystemExit(f"échec d'écriture de {path} ({magic!r}, {tuple(out.size)})")
    return out


def resized(name, tmp, kind, size, fmt="JPEG"):
    img = load_px(name)
    img.colorspace_settings.name = "Non-Color" if kind != "color" else "sRGB"   # avant scale() !
    if img.size[0] > size:
        img.scale(size, size)
    if fmt == "PNG" and img.channels == 4:
        # Sous les pixels transparents : couleur moyenne des mèches (pas de liseré au filtrage, PNG plus léger).
        px = np.empty(img.size[0] * img.size[1] * 4, dtype=np.float32)
        img.pixels.foreach_get(px)
        px = px.reshape(-1, 4)
        solid = px[:, 3] > 0.5
        clear = px[:, 3] < 1.0 / 255.0
        px[clear, :3] = px[solid, :3].mean(0)
        img.pixels.foreach_set(px.ravel())
    ext = ".jpg" if fmt == "JPEG" else ".png"
    out = save_img(img, os.path.join(tmp, "guide_" + os.path.splitext(name)[0].split("_", 1)[1] + ext), fmt,
                   JPEG_Q.get(kind, 90) if fmt == "JPEG" else 100, kind != "color")
    bpy.data.images.remove(img)
    return out


def roughness_from_specular(spec_name, tmp, size, base, gain, lo, hi):
    """Carte metallicRoughness glTF : G = rugosité = base - gain * specular (borné), B = 0 (non métal)."""
    img = load_px(spec_name)
    img.colorspace_settings.name = "Non-Color"
    if img.size[0] > size:
        img.scale(size, size)
    w, h = img.size
    px = np.empty(w * h * img.channels, dtype=np.float32)
    img.pixels.foreach_get(px)
    spec = px.reshape(-1, img.channels)[:, :3].mean(1)
    rough = np.clip(base - gain * spec, lo, hi)
    out = bpy.data.images.new("rough_" + spec_name, w, h, alpha=False)
    out.colorspace_settings.name = "Non-Color"
    rgba = np.stack([np.ones_like(rough), rough, np.zeros_like(rough), np.ones_like(rough)], 1)
    out.pixels.foreach_set(rgba.ravel())
    name = "guide_" + spec_name.split("_", 1)[1].replace("specular.tga", "roughness.jpg")
    res = save_img(out, os.path.join(tmp, name), "JPEG", JPEG_Q["rough"], True)
    log(f"rugosité {name}: moyenne {rough.mean():.3f} (min {rough.min():.2f}, max {rough.max():.2f})")
    bpy.data.images.remove(out)
    bpy.data.images.remove(img)
    return res


def build_material(name, color, normal=None, rough=None, alpha=False, rough_const=0.6, double_sided=False):
    mat = bpy.data.materials.new(name)
    try:
        mat.use_nodes = True
    except Exception:
        pass
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    bsdf.inputs["Metallic"].default_value = 0.0
    bsdf.inputs["Roughness"].default_value = rough_const
    bsdf.inputs["IOR"].default_value = 1.5
    tc = nt.nodes.new("ShaderNodeTexImage")
    tc.image = color
    nt.links.new(tc.outputs["Color"], bsdf.inputs["Base Color"])
    if normal is not None:
        tn = nt.nodes.new("ShaderNodeTexImage")
        tn.image = normal
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nt.links.new(tn.outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
    if rough is not None:
        # G -> Roughness et B (= 0) -> Metallic depuis la même image : l'exporteur réutilise alors le
        # JPEG tel quel comme metallicRoughnessTexture (sinon il le ré-encode en PNG).
        tr = nt.nodes.new("ShaderNodeTexImage")
        tr.image = rough
        sep = nt.nodes.new("ShaderNodeSeparateColor")
        nt.links.new(tr.outputs["Color"], sep.inputs["Color"])
        nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
        nt.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])
    if alpha:
        # Math « Greater Than » -> alphaMode MASK dans l'export glTF (cutoff = seuil)
        gt = nt.nodes.new("ShaderNodeMath")
        gt.operation = "GREATER_THAN"
        gt.inputs[1].default_value = ALPHA_CUTOFF
        nt.links.new(tc.outputs["Alpha"], gt.inputs[0])
        nt.links.new(gt.outputs["Value"], bsdf.inputs["Alpha"])
        mat.surface_render_method = "DITHERED"
    mat.use_backface_culling = not double_sided
    return mat


def build_materials(body, tmp):
    sz, hsz = TEX_SIZE, HEAD_TEX_SIZE
    body_mat = build_material(
        "guide_body",
        resized("m020_body_color.tga", tmp, "color", sz),
        resized("m020_body_normal.tga", tmp, "normal", sz),
        roughness_from_specular("m020_body_specular.tga", tmp, sz, base=0.64, gain=0.9, lo=0.28, hi=0.85))
    head_mat = build_material(
        "guide_head",
        resized("m020_head_color.tga", tmp, "color", hsz),
        resized("m020_head_normal.tga", tmp, "normal", hsz),
        roughness_from_specular("m020_head_specular.tga", tmp, sz, base=0.62, gain=0.9, lo=0.12, hi=0.8))
    hair_mat = build_material(
        "guide_hair", resized("m020_opacity_color.tga", tmp, "color", sz, fmt="PNG"),
        alpha=True, rough_const=0.6, double_sided=True)
    mapping = {"m020_body": body_mat, "m020_head": head_mat, "m020_opacity": hair_mat}
    for slot in body.material_slots:
        old = slot.material
        if old is None or old.name not in mapping:
            raise SystemExit(f"matériau inattendu : {old and old.name}")
        slot.material = mapping[old.name]
    for m in list(bpy.data.materials):
        if m.users == 0:
            bpy.data.materials.remove(m)
    for i in list(bpy.data.images):
        if i.users == 0:
            bpy.data.images.remove(i)


def split_parts(body):
    """Un objet par matériau (Guide_Body / Guide_Head / Guide_Hair) : seules les shape keys de la tête
    sont gardées, le corps et les cheveux n'ont aucun morph target (rien à calculer côté GPU)."""
    select_only(body)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.separate(type="MATERIAL")
    bpy.ops.object.mode_set(mode="OBJECT")
    names = {"guide_body": "Guide_Body", "guide_head": "Guide_Head", "guide_hair": "Guide_Hair"}
    parts = []
    for o in [o for o in bpy.data.objects if o.type == "MESH"]:
        select_only(o)
        bpy.ops.object.material_slot_remove_unused()
        mat = o.material_slots[0].material.name
        o.name = names[mat]
        o.data.name = names[mat]
        if mat != "guide_head" and o.data.shape_keys:
            o.shape_key_clear()
        sk = len(o.data.shape_keys.key_blocks) - 1 if o.data.shape_keys else 0
        log(f"partie {o.name}: {len(o.data.vertices)} sommets, {len(o.data.polygons)} faces, {sk} shape keys")
        parts.append(o)
    return parts


# ---------------------------------------------------------------- export
def export(arm, parts):
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    arm.select_set(True)
    for o in parts:
        o.select_set(True)
    bpy.context.view_layer.objects.active = arm
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    kw = dict(
        filepath=OUT, export_format="GLB", use_selection=True, export_yup=True, export_apply=False,
        export_animations=False, export_skins=True, export_morph=True, export_morph_normal=True,
        export_morph_tangent=False, export_morph_animation=False, export_try_sparse_sk=True,
        export_rest_position_armature=True, export_def_bones=False, export_leaf_bone=False,
        export_image_format="AUTO", export_materials="EXPORT", export_texcoords=True, export_normals=True,
        export_tangents=False, export_influence_nb=4, export_all_influences=False, export_cameras=False,
        export_lights=False, export_extras=False,
        export_copyright="Microsoft Rocketbox avatar library (MIT) - Business_Male_03",
    )
    valid = {p.identifier for p in bpy.ops.export_scene.gltf.get_rna_type().properties}
    for k in [k for k in kw if k not in valid]:
        log("option d'export inconnue ignorée :", k)
        kw.pop(k)
    bpy.ops.export_scene.gltf(**kw)
    fix_glb(OUT)
    log(f"EXPORT {OUT} : {os.path.getsize(OUT) / 1048576:.2f} Mo")


def fix_glb(path):
    """Garantit alphaMode MASK + doubleSided pour les cheveux, simple face ailleurs."""
    with open(path, "rb") as f:
        data = f.read()
    magic, ver, total = struct.unpack_from("<III", data, 0)
    jlen, jtype = struct.unpack_from("<II", data, 12)
    js = json.loads(data[20:20 + jlen].decode("utf-8"))
    rest = data[20 + jlen:]
    for m in js.get("materials", []):
        if m.get("name") == "guide_hair":
            m["alphaMode"] = "MASK"
            m["alphaCutoff"] = ALPHA_CUTOFF
            m["doubleSided"] = True
        else:
            m.pop("alphaMode", None)
            m.pop("alphaCutoff", None)
            m.pop("doubleSided", None)
        pbr = m.setdefault("pbrMetallicRoughness", {})
        pbr["metallicFactor"] = 0.0
    raw = json.dumps(js, separators=(",", ":")).encode("utf-8")
    raw += b" " * ((4 - len(raw) % 4) % 4)
    out = struct.pack("<III", magic, ver, 12 + 8 + len(raw) + len(rest)) + struct.pack("<II", len(raw), jtype) + raw + rest
    with open(path, "wb") as f:
        f.write(out)


# ---------------------------------------------------------------- rapport
KEY_BONES = [
    "Bip01 Pelvis", "Bip01 Spine", "Bip01 Spine1", "Bip01 Spine2", "Bip01 Neck", "Bip01 Head", "Bip01 MJaw", "Bip01 MNose",
    "Bip01 LEye", "Bip01 REye", "Bip01 LEyeBlinkTop", "Bip01 LEyeBlinkBottom", "Bip01 REyeBlinkTop", "Bip01 REyeBlinkBottom",
    "Bip01 L Clavicle", "Bip01 R Clavicle", "Bip01 L UpperArm", "Bip01 R UpperArm", "Bip01 L Forearm", "Bip01 R Forearm",
    "Bip01 L Hand", "Bip01 R Hand", "Bip01 L Thigh", "Bip01 R Thigh", "Bip01 L Calf", "Bip01 R Calf",
    "Bip01 L Foot", "Bip01 R Foot", "Bip01 L Toe0", "Bip01 R Toe0",
]


def report(arm, body):
    bones = arm.data.bones
    log("hiérarchie (nom glTF ; three.js remplace les espaces par « _ ») :")

    def walk(b, d):
        log("   " + "  " * d + b.name)
        for c in b.children:
            walk(c, d + 1)
    for b in bones:
        if b.parent is None:
            walk(b, 0)
    log("positions de repos (espace glTF, m) + axes locaux exprimés dans le monde glTF :")
    for n in KEY_BONES:
        b = bones.get(n)
        if not b:
            continue
        m = arm.matrix_world @ b.matrix_local
        ax = [to_gltf(m.col[i].xyz.normalized()) for i in range(3)]
        log(f"   {n:24s} pos {to_gltf(m.translation)}  X{ax[0]} Y{ax[1]} Z{ax[2]}")
    co = mesh_coords(body)
    log(f"hauteur {co[:, 2].max() - co[:, 2].min():.4f} m ; sol {co[:, 2].min():.4f}")
    head_v = co[co[:, 2] > 1.5]
    nose = head_v[np.argmin(head_v[:, 1])]
    log(f"point le plus en avant du visage : glTF {to_gltf(nose)} -> le personnage regarde vers +Z")


def vgroup_verts(body, name, wmin=0.5):
    g = body.vertex_groups.get(name)
    if g is None:
        return []
    idx = g.index
    return [v.index for v in body.data.vertices for e in v.groups if e.group == idx and e.weight >= wmin]


def probe(arm, body):
    """Fait tourner chaque os testé de +15° autour de ses axes locaux X/Y/Z et mesure le déplacement (glTF)."""
    rest = mesh_coords(body, evaluated=True)
    tests = [
        ("Bip01 MJaw", "Bip01 MJaw"), ("Bip01 LEyeBlinkTop", "Bip01 LEyeBlinkTop"),
        ("Bip01 REyeBlinkTop", "Bip01 REyeBlinkTop"), ("Bip01 LEyeBlinkBottom", "Bip01 LEyeBlinkBottom"),
        ("Bip01 REyeBlinkBottom", "Bip01 REyeBlinkBottom"), ("Bip01 Head", "Bip01 MNose"),
        ("Bip01 LEye", "Bip01 LEye"), ("Bip01 L Thigh", "Bip01 L Foot"), ("Bip01 L Calf", "Bip01 L Foot"),
        ("Bip01 L Foot", "Bip01 L Toe0"), ("Bip01 L UpperArm", "Bip01 L Hand"), ("Bip01 L Forearm", "Bip01 L Hand"),
        ("Bip01 R UpperArm", "Bip01 R Hand"), ("Bip01 R Forearm", "Bip01 R Hand"), ("Bip01 Spine1", "Bip01 Head"),
        ("Bip01 L Clavicle", "Bip01 L Hand"),
    ]
    for bone, group in tests:
        verts = vgroup_verts(body, group, 0.2)
        if not verts:
            continue
        pb = arm.pose.bones[bone]
        res = []
        for ai, axis in enumerate(("X", "Y", "Z")):
            v = Vector((0, 0, 0))
            v[ai] = 1.0
            pb.rotation_quaternion = Quaternion(v, math.radians(15))
            bpy.context.view_layer.update()
            d = (mesh_coords(body, evaluated=True)[verts] - rest[verts]).mean(0)
            res.append(f"R+{axis}: {tuple(round(x * 100, 2) for x in to_gltf(d))}cm")
        pb.rotation_quaternion = Quaternion()
        if "Blink" in bone or "Eyebrow" in bone or "Lip" in bone or "Mouth" in bone:
            # Les os faciaux Rocketbox sont plutôt animés en translation : on teste aussi +5 mm.
            for ai, axis in enumerate(("X", "Y", "Z")):
                v = Vector((0, 0, 0))
                v[ai] = 0.005
                pb.location = v
                bpy.context.view_layer.update()
                d = (mesh_coords(body, evaluated=True)[verts] - rest[verts]).mean(0)
                res.append(f"T+{axis}: {tuple(round(x * 1000, 2) for x in to_gltf(d))}mm")
            pb.location = Vector((0, 0, 0))
        bpy.context.view_layer.update()
        log(f"PROBE {bone:22s} (sommets {group}, {len(verts)}) " + "  ".join(res))


def main():
    arm, body = import_fbx()
    log("armature", arm.name, "maillage", body.name, len(body.data.vertices), "sommets")
    reset_pose(arm, body)
    normalize(arm, body)
    clean_shape_keys(body)
    report(arm, body)
    if PROBE:
        probe(arm, body)
    tmp = tempfile.mkdtemp(prefix="guide_tex_")
    try:
        build_materials(body, tmp)
        parts = split_parts(body)
        export(arm, parts)
        for f in sorted(os.listdir(tmp)):
            log(f"   texture {f}: {os.path.getsize(os.path.join(tmp, f)) / 1024:.0f} Ko")
    finally:
        for i in list(bpy.data.images):
            bpy.data.images.remove(i)
        shutil.rmtree(tmp, ignore_errors=True)


main()
