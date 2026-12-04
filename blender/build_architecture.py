"""
Construit l'architecture du musée dans Blender et l'exporte en .glb pour le jeu.

Lancer (sans fenêtre) :
  "C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe" --background --python blender/build_architecture.py

Sorties dans public/models/ : pavilion.glb, arch_frame.glb, wall_column.glb
Les objets nommés Mural, Mosaic et Picture reçoivent leur texture par salle dans le jeu.
Unités : mètres. Blender est en Z vers le haut ; l'export glTF convertit en Y vers le haut.
"""
import math
import os
import tempfile

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(ROOT, "public", "models")
PREVIEW = os.environ.get("PREVIEW_DIR")  # si défini : rend des aperçus PNG
os.makedirs(OUT, exist_ok=True)
TMP = tempfile.mkdtemp(prefix="musee_tex_")

rng = np.random.default_rng(7)


# ---------------------------------------------------------------- textures

def hex_rgb(h):
    h = h.lstrip("#")
    return np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)], dtype=np.float32)


def fractal_noise(size, beta=2.2):
    """Bruit nuageux répétable (filtre 1/f dans Fourier)."""
    n = rng.standard_normal((size, size))
    f = np.fft.fftfreq(size)
    fx, fy = np.meshgrid(f, f)
    r = np.sqrt(fx ** 2 + fy ** 2)
    r[0, 0] = 1
    spec = np.fft.fft2(n) / (r ** (beta / 2))
    spec[0, 0] = 0
    out = np.real(np.fft.ifft2(spec))
    out -= out.min()
    return (out / out.max()).astype(np.float32)


def save_image(name, arr):
    """arr : HxWx3 en [0,1], première ligne en haut. Enregistre en PNG puis emballe dans le .blend."""
    h, w, _ = arr.shape
    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[..., :3] = np.clip(arr, 0, 1)
    rgba = np.flipud(rgba)
    img = bpy.data.images.new(name + "_gen", w, h, alpha=False)
    img.pixels.foreach_set(rgba.ravel())
    path = os.path.join(TMP, name + ".png")
    img.filepath_raw = path
    img.file_format = "PNG"
    img.save()
    loaded = bpy.data.images.load(path)
    loaded.name = name
    loaded.pack()
    return loaded


def stone_texture(base="#d6c8a6", size=512):
    big = fractal_noise(size, 2.6)
    fine = fractal_noise(size, 1.2)
    t = 0.65 * big + 0.35 * fine
    col = hex_rgb(base)
    arr = col[None, None, :] * (0.78 + 0.34 * t[..., None])
    arr[..., 2] *= 0.96 + 0.05 * fine
    return arr


def meander_texture():
    w, h = 256, 64
    bg = hex_rgb("#d3c3a1")
    ink = hex_rgb("#4a3a22")
    arr = np.tile(bg, (h, w, 1))

    def rect(x0, y0, x1, y1):
        arr[max(y0, 0):y1, max(x0, 0):x1] = ink

    lw = 3
    rect(0, 0, w, 5)
    rect(0, h - 5, w, h)
    for x0 in range(0, w, 64):
        # clé grecque : segments horizontaux et verticaux épais
        rect(x0 + 8 - lw, 12 - lw, x0 + 8 + lw, 54 + lw)
        rect(x0 + 8 - lw, 12 - lw, x0 + 56 + lw, 12 + lw)
        rect(x0 + 56 - lw, 12 - lw, x0 + 56 + lw, 42 + lw)
        rect(x0 + 26 - lw, 42 - lw, x0 + 56 + lw, 42 + lw)
        rect(x0 + 26 - lw, 26 - lw, x0 + 26 + lw, 42 + lw)
        rect(x0 + 26 - lw, 26 - lw, x0 + 42 + lw, 26 + lw)
    return arr


def placeholder(color):
    arr = np.tile(hex_rgb(color), (64, 64, 1))
    return arr


# ---------------------------------------------------------------- matériaux

def make_mat(name, image=None, color=(0.8, 0.8, 0.8, 1.0), metallic=0.0, rough=0.75):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nodes = m.node_tree.nodes
    bsdf = next(n for n in nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = rough
    if image is not None:
        tex = nodes.new("ShaderNodeTexImage")
        tex.image = image
        m.node_tree.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    else:
        bsdf.inputs["Base Color"].default_value = color
    return m


def pbr_mat(name, tex, tile=1.0, rough=0.5, normal_strength=0.6):
    """Matière photographique CC0 (Poly Haven) : couleur + normal map. Le jeu n'utilise que ces deux cartes."""
    base = os.path.join(HERE, "textures", "polyhaven", tex)
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nodes, links = m.node_tree.nodes, m.node_tree.links
    bsdf = next(n for n in nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Roughness"].default_value = rough
    d = nodes.new("ShaderNodeTexImage")
    d.image = bpy.data.images.load(base + "_diff_1k.jpg")
    d.image.pack()
    links.new(d.outputs["Color"], bsdf.inputs["Base Color"])
    n = nodes.new("ShaderNodeTexImage")
    n.image = bpy.data.images.load(base + "_nor_gl_1k.jpg")
    n.image.colorspace_settings.name = "Non-Color"
    n.image.pack()
    nm = nodes.new("ShaderNodeNormalMap")
    nm.inputs["Strength"].default_value = normal_strength
    links.new(n.outputs["Color"], nm.inputs["Color"])
    links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
    return m


# ---------------------------------------------------------------- géométrie

def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def commit(bm, name, mat, smooth=False):
    bm.normal_update()
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(mat)
    if smooth:
        for p in mesh.polygons:
            p.use_smooth = True
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def box(bm, cx, cy, cz, sx, sy, sz):
    m = Matrix.Translation((cx, cy, cz)) @ Matrix.Diagonal((sx, sy, sz, 1.0))
    bmesh.ops.create_cube(bm, size=1.0, matrix=m)


def cone(bm, cx, cy, cz, r1, r2, depth, seg=28):
    m = Matrix.Translation((cx, cy, cz))
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=seg,
                          radius1=r1, radius2=r2, depth=depth, matrix=m)


def fluted_shaft(bm, cx, cy, z0, h, r_bottom, r_top, flutes=20):
    """Fût cannelé avec léger galbe (entasis)."""
    rings = [(z0, r_bottom), (z0 + h * 0.4, r_bottom * 0.99), (z0 + h, r_top)]
    verts = []
    n = flutes * 2
    for z, r in rings:
        ring = []
        for k in range(n):
            a = 2 * math.pi * k / n
            rr = r if k % 2 == 0 else r * 0.92
            ring.append(bm.verts.new((cx + math.cos(a) * rr, cy + math.sin(a) * rr, z)))
        verts.append(ring)
    for i in range(len(rings) - 1):
        for k in range(n):
            a, b = verts[i][k], verts[i][(k + 1) % n]
            c, d = verts[i + 1][(k + 1) % n], verts[i + 1][k]
            bm.faces.new((a, b, c, d))


def column(bm_stone, cx, cy, z0, shaft_h, r):
    box(bm_stone, cx, cy, z0 + 0.06, r * 3.0, r * 3.0, 0.12)            # plinthe
    cone(bm_stone, cx, cy, z0 + 0.16, r * 1.45, r * 1.25, 0.08)          # base
    fluted_shaft(bm_stone, cx, cy, z0 + 0.2, shaft_h, r * 1.08, r * 0.9)
    top = z0 + 0.2 + shaft_h
    cone(bm_stone, cx, cy, top + 0.05, r * 0.95, r * 1.5, 0.1)           # échine
    box(bm_stone, cx, cy, top + 0.14, r * 3.1, r * 3.1, 0.08)            # abaque


def world_uv(bm, tile=1.5):
    """Projection en boîte alignée sur le monde : densité de texture constante."""
    uv = bm.loops.layers.uv.verify()
    for f in bm.faces:
        n = f.normal
        ax = max(range(3), key=lambda i: abs(n[i]))
        for loop in f.loops:
            c = loop.vert.co
            u, v = (c.y, c.z) if ax == 0 else (c.x, c.z) if ax == 1 else (c.x, c.y)
            loop[uv].uv = (u / tile, v / tile)


def frieze_uv(bm, zmin, h):
    """Une clé grecque par hauteur de frise ; 4 motifs par largeur de h*4."""
    uv = bm.loops.layers.uv.verify()
    for f in bm.faces:
        n = f.normal
        for loop in f.loops:
            c = loop.vert.co
            if abs(n.z) > 0.5:
                loop[uv].uv = (c.x / (h * 4), c.y / (h * 4))
            else:
                along = c.y if abs(n.x) > abs(n.y) else c.x
                loop[uv].uv = (along / (h * 4), (c.z - zmin) / h)


def arch_outline(width, height, seg=24):
    """Contour d'une niche : rectangle surmonté d'un demi-cercle (plan XZ, origine en bas au centre)."""
    r = width / 2
    pts = [(-r, 0.0)]
    pts.append((-r, height - r))
    for i in range(1, seg):
        a = math.pi - math.pi * i / seg
        pts.append((math.cos(a) * r, height - r + math.sin(a) * r))
    pts.append((r, height - r))
    pts.append((r, 0.0))
    return pts


# ---------------------------------------------------------------- export

def export(name, objs):
    for o in bpy.context.scene.objects:
        o.select_set(o in objs)
    path = os.path.join(OUT, name)
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_yup=True,
        export_materials="EXPORT",
        export_image_format="AUTO",
    )
    print(f"EXPORT {name}: {os.path.getsize(path) / 1024:.0f} Ko")
    return path


def preview(name, objs, dist=9.0, height=2.2, target=(0, 0, 1.8), yaw=35):
    """Aperçu PNG (rendu Workbench) pour contrôler la forme avant d'intégrer au jeu."""
    if not PREVIEW:
        return
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_WORKBENCH"
    sc.display.shading.light = "STUDIO"
    sc.display.shading.color_type = "TEXTURE"
    sc.render.resolution_x, sc.render.resolution_y = 800, 700
    sc.render.film_transparent = False
    sc.world = bpy.data.worlds.new("w")
    sc.world.color = (0.12, 0.1, 0.1)
    cam_data = bpy.data.cameras.new("cam")
    cam = bpy.data.objects.new("cam", cam_data)
    sc.collection.objects.link(cam)
    a = math.radians(yaw)
    cam.location = (target[0] + math.sin(a) * dist, target[1] - math.cos(a) * dist, height)
    direction = Vector(target) - cam.location
    cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    sc.camera = cam
    sc.render.filepath = os.path.join(PREVIEW, name + ".png")
    bpy.ops.render.render(write_still=True)
    sc.collection.objects.unlink(cam)


# ---------------------------------------------------------------- modèles

def build_pavilion():
    reset_scene()
    stone = pbr_mat("Stone", "marble_01", rough=0.45)
    frieze_m = make_mat("Meander", save_image("meander", meander_texture()), rough=0.7)
    gold = make_mat("Gold", color=(0.72, 0.57, 0.25, 1.0), metallic=0.85, rough=0.35)
    mural_m = make_mat("MuralMat", save_image("mural_placeholder", placeholder("#6b4a2b")))
    mosaic_m = pbr_mat("MosaicMat", "marble_mosaic_tiles", rough=0.4)

    s = bmesh.new()
    # gradins
    box(s, 0, 0, 0.075, 3.5, 3.5, 0.15)
    box(s, 0, 0, 0.225, 3.2, 3.2, 0.15)
    # quatre colonnes aux angles
    for cx, cy in [(-1.2, -1.2), (1.2, -1.2), (-1.2, 1.2), (1.2, 1.2)]:
        column(s, cx, cy, 0.3, 2.8, 0.15)
    # architrave et corniche
    box(s, 0, 0, 3.47, 3.4, 3.4, 0.18)
    box(s, 0, 0, 4.01, 3.65, 3.65, 0.14)
    # toit en pyramide basse
    half = 1.9
    base_z = 4.08
    pts = [(-half, -half), (half, -half), (half, half), (-half, half)]
    bv = [s.verts.new((x, y, base_z)) for x, y in pts]
    apex = s.verts.new((0, 0, base_z + 0.55))
    for i in range(4):
        s.faces.new((bv[i], bv[(i + 1) % 4], apex))
    s.faces.new(bv[::-1])
    # mur du fond (côté +X)
    box(s, 1.3, 0, 1.85, 0.1, 2.4, 3.1)
    bmesh.ops.recalc_face_normals(s, faces=s.faces)
    s.normal_update()
    world_uv(s, 1.5)
    obj_stone = commit(s, "Stone", stone)

    f = bmesh.new()
    box(f, 0, 0, 3.75, 3.36, 3.36, 0.38)
    world_uv(f)
    frieze_uv(f, 3.56, 0.38)
    obj_frieze = commit(f, "Frieze", frieze_m)

    g = bmesh.new()
    box(g, 0, 0, 3.575, 3.44, 3.44, 0.03)       # filet doré sous la frise
    box(g, 0, 0, 3.94, 3.5, 3.5, 0.03)          # filet doré au-dessus
    box(g, 0, 0, 0.152, 3.52, 3.52, 0.01)       # liseré des gradins
    world_uv(g)
    obj_gold = commit(g, "Gold", gold)

    # fresque (plan face au centre, normale -X)
    m = bmesh.new()
    x = 1.245
    v = [m.verts.new((x, -1.05, 0.35)), m.verts.new((x, 1.05, 0.35)),
         m.verts.new((x, 1.05, 3.25)), m.verts.new((x, -1.05, 3.25))]
    face = m.faces.new(v)
    uv = m.loops.layers.uv.verify()
    for loop in face.loops:
        co = loop.vert.co
        loop[uv].uv = ((1.05 - co.y) / 2.1, (co.z - 0.35) / 2.9)
    bmesh.ops.recalc_face_normals(m, faces=m.faces)
    if face.normal.x > 0:
        face.normal_flip()
    obj_mural = commit(m, "Mural", mural_m)

    # médaillon en mosaïque
    d = bmesh.new()
    bmesh.ops.create_circle(d, cap_ends=True, cap_tris=True, segments=64, radius=1.4,
                            matrix=Matrix.Translation((0, 0, 0.306)))
    uv = d.loops.layers.uv.verify()
    for fc in d.faces:
        for loop in fc.loops:
            co = loop.vert.co
            loop[uv].uv = ((co.x / 1.4 + 1) / 2, (co.y / 1.4 + 1) / 2)
    d.normal_update()
    obj_mosaic = commit(d, "Mosaic", mosaic_m)

    objs = [obj_stone, obj_frieze, obj_gold, obj_mural, obj_mosaic]
    preview("pavilion", objs, dist=11, height=3.2, target=(0, 0, 2.0), yaw=-40)
    export("pavilion.glb", objs)


def build_arch_frame():
    reset_scene()
    gold = make_mat("Gold", color=(0.72, 0.57, 0.25, 1.0), metallic=0.85, rough=0.35)
    pic_m = make_mat("PictureMat", save_image("picture_placeholder", placeholder("#3a2a22")))
    w, h, depth = 1.5, 1.9, 0.09

    # cadre doré : contour extérieur extrudé vers +Y (la face avant regarde -Y)
    b = bmesh.new()
    outer = arch_outline(w + 0.3, h + 0.15)
    front = [b.verts.new((x, 0.0, z - 0.075)) for x, z in outer]
    back = [b.verts.new((x, depth, z - 0.075)) for x, z in outer]
    n = len(outer)
    b.faces.new(front)
    b.faces.new(back[::-1])
    for i in range(n):
        j = (i + 1) % n
        b.faces.new((front[i], back[i], back[j], front[j]))
    bmesh.ops.recalc_face_normals(b, faces=b.faces)
    world_uv(b)
    obj_frame = commit(b, "Frame", gold)

    # tableau : même contour, légèrement en avant
    p = bmesh.new()
    inner = arch_outline(w, h)
    pv = [p.verts.new((x, -0.004, z)) for x, z in inner]
    face = p.faces.new(pv)
    uv = p.loops.layers.uv.verify()
    for loop in face.loops:
        co = loop.vert.co
        loop[uv].uv = ((co.x + w / 2) / w, co.z / h)
    p.normal_update()
    if face.normal.y > 0:
        face.normal_flip()
    obj_pic = commit(p, "Picture", pic_m)

    objs = [obj_frame, obj_pic]
    preview("arch_frame", objs, dist=5, height=1.2, target=(0, 0, 1.0), yaw=15)
    export("arch_frame.glb", objs)


def build_wall_column():
    reset_scene()
    stone = pbr_mat("Stone", "marble_01", rough=0.45)
    gold = make_mat("Gold", color=(0.72, 0.57, 0.25, 1.0), metallic=0.85, rough=0.35)
    s = bmesh.new()
    column(s, 0, 0, 0.0, 3.55, 0.27)
    world_uv(s, 1.5)
    obj = commit(s, "Stone", stone)
    g = bmesh.new()
    box(g, 0, 0, 3.86, 0.9, 0.9, 0.05)          # chapiteau doré
    world_uv(g)
    obj_g = commit(g, "Gold", gold)
    objs = [obj, obj_g]
    preview("wall_column", objs, dist=7, height=1.8, target=(0, 0, 1.9), yaw=25)
    export("wall_column.glb", objs)


if __name__ == "__main__":
    build_pavilion()
    build_arch_frame()
    build_wall_column()
    print("TERMINE")
