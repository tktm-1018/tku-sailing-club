# 470級ディンギーの3Dモデルを作るBlenderスクリプト
# 実行: blender -b --python blender/build_470.py -- models/boat470.glb [preview.png]
# 座標: X=船首方向, Y=風上側（乗員が乗り出す側）, Z=上。glTF書き出しで three.js の Y-up に変換される。
import bpy, bmesh, math, sys
from mathutils import Vector, Matrix

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = argv[0] if argv else 'boat470.glb'
PREVIEW = argv[1] if len(argv) > 1 else None

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

def mat(name, rgb):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value = (*rgb, 1)
    bsdf.inputs['Roughness'].default_value = 0.6
    return m

def srgb(h):
    h = h.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(((x + 0.055) / 1.055) ** 2.4 if x > 0.04045 else x / 12.92 for x in c)

M = {
    'hull': mat('hull', srgb('#fbf8ef')),
    'deck': mat('deck', srgb('#dfe6ee')),
    'cockpit': mat('cockpit', srgb('#a9bfd8')),
    'stripe': mat('stripe', srgb('#1d3f75')),
    'spar': mat('spar', srgb('#15171b')),
    'rope': mat('rope', srgb('#15171b')),
    'foil': mat('foil', srgb('#15171b')),
    'skin': mat('skin', srgb('#e9c9a6')),
    'suit': mat('suit', srgb('#15171b')),
    'vest': mat('vest', srgb('#1d3f75')),
    'cap': mat('cap', srgb('#fbf8ef')),
}

def link(obj):
    scene.collection.objects.link(obj)
    return obj

def mesh_obj(name, verts, faces, material, smooth=True):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    ob = link(bpy.data.objects.new(name, me))
    ob.data.materials.append(material)
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
    return ob

# ---------- 船体 ----------
L, B = 4.70, 0.845   # 全長, 半幅
NS, NC = 64, 28

def half_beam(s):  # s: 0=船尾 1=船首
    return B * max(1 - s ** 2.3, 0) ** 0.72 * (0.80 + 0.20 * math.sin(math.pi * min(s / 0.42, 1) / 2))

def keel_z(s):
    return -0.30 * (0.55 + 0.45 * math.sin(math.pi * min(s * 1.08, 1))) + 0.24 * s ** 3

def sheer_z(s):
    return 0.40 + 0.10 * s ** 2.4

verts, faces = [], []
for i in range(NS + 1):
    s = i / NS
    x = -L / 2 + s * L
    b, kz, tz = half_beam(s), keel_z(s), sheer_z(s)
    for j in range(NC + 1):
        th = j / NC * math.pi
        t = math.sin(th) ** 0.5
        y = b * math.cos(th)
        # 舷側は少しフレア（上に行くほど広がる）
        flare = 1 + 0.06 * (1 - t)
        verts.append((x, y * flare, tz + (kz - tz) * t))
for i in range(NS):
    for j in range(NC):
        a = i * (NC + 1) + j
        c = a + NC + 1
        faces.append((a, a + 1, c + 1, c))
# トランサム（船尾板）
tr = list(range(0, NC + 1))
faces.append(tuple(reversed(tr)))
hull = mesh_obj('Hull', verts, faces, M['hull'])
hull.data.materials.append(M['stripe'])
sub = hull.modifiers.new('sub', 'SUBSURF'); sub.levels = 1; sub.render_levels = 1

# ---------- デッキ（サイドデッキ＋前デッキ＋コックピット） ----------
def deck_ring(s):
    i = round(s * NS)
    a = i * (NC + 1)
    v0 = Vector(verts[a]); v1 = Vector(verts[a + NC])
    return v0, v1

dv, df = [], []
for i in range(NS + 1):
    s = i / NS
    v0, v1 = deck_ring(s)
    mid_z = (v0.z + v1.z) / 2 + 0.035 * math.sin(math.pi * min(v0.y / max(B, 1e-3), 1))  # 少し反り
    # 前デッキ（s>0.62）は全面、その後ろはサイドデッキのみ（内側はコックピット）
    inner = 0.0 if s > 0.62 else max(v0.y - 0.26, 0.0)
    dv += [tuple(v0), (v0.x, inner, mid_z), (v1.x, -inner, mid_z), tuple(v1)]
for i in range(NS):
    a = i * 4; c = a + 4
    df += [(a, c, c + 1, a + 1), (a + 1, c + 1, c + 2, a + 2), (a + 2, c + 2, c + 3, a + 3)]
deck = mesh_obj('Deck', dv, df, M['deck'], smooth=False)
# コックピットの床
cv, cf = [], []
for i in range(0, round(0.62 * NS) + 1):
    s = i / NS
    v0, v1 = deck_ring(s)
    inner = max(v0.y - 0.26, 0.0)
    cv += [(v0.x, inner, 0.12), (v1.x, -inner, 0.12)]
for i in range(len(cv) // 2 - 1):
    a = i * 2
    cf.append((a, a + 2, a + 3, a + 1))
mesh_obj('Cockpit', cv, cf, M['cockpit'], smooth=False)
# コックピットの内壁
wv, wf = [], []
for side in (1, -1):
    base = len(wv)
    for i in range(0, round(0.62 * NS) + 1):
        s = i / NS
        v0, _ = deck_ring(s)
        inner = max(v0.y - 0.26, 0.0) * side
        wv += [(v0.x, inner, 0.12), (v0.x, inner, v0.z)]
    for i in range((len(wv) - base) // 2 - 1):
        a = base + i * 2
        wf.append((a, a + 2, a + 3, a + 1))
mesh_obj('CockpitWall', wv, wf, M['cockpit'], smooth=False)

def cyl(name, p0, p1, r, material, verts=16, r1=None):
    p0, p1 = Vector(p0), Vector(p1)
    d = p1 - p0
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r, radius2=r if r1 is None else r1, depth=d.length,
                                    location=(p0 + p1) / 2)
    ob = bpy.context.active_object
    ob.name = name
    ob.rotation_mode = 'QUATERNION'
    ob.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(d.normalized())
    ob.data.materials.append(material)
    for p in ob.data.polygons:
        p.use_smooth = True
    return ob

def box(name, loc, size, material, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    ob = bpy.context.active_object
    ob.name = name
    ob.scale = size
    ob.data.materials.append(material)
    bev = ob.modifiers.new('bev', 'BEVEL'); bev.width = min(size) * 0.3; bev.segments = 3
    return ob

def sphere(name, loc, r, material, scale=(1, 1, 1)):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=r, location=loc, segments=24, ring_count=16)
    ob = bpy.context.active_object
    ob.name = name
    ob.scale = scale
    ob.data.materials.append(material)
    for p in ob.data.polygons:
        p.use_smooth = True
    return ob

# センターボードケース、スォート（横板）
box('Trunk', (0.35, 0, 0.3), (1.0, 0.07, 0.36), M['deck'])
box('Thwart', (0.15, 0, 0.36), (0.16, 1.1, 0.035), M['deck'])
# センターボードとラダー（水中）
box('Centerboard', (0.35, 0, -0.75), (0.5, 0.025, 0.95), M['foil'], rot=(0, math.radians(8), 0))
box('Rudder', (-2.45, 0, -0.25), (0.28, 0.025, 0.9), M['foil'], rot=(0, math.radians(-6), 0))
cyl('Tiller', (-2.4, 0, 0.55), (-1.45, 0, 0.52), 0.022, M['spar'])
cyl('TillerExt', (-1.45, 0, 0.52), (-1.25, 0.75, 0.82), 0.012, M['spar'])

# ---------- リグ（マスト・ブーム・ステー・スプレッダー） ----------
MAST_X, DECK_Z, MAST_H = 0.55, 0.45, 6.78
mast_top = (MAST_X, 0, DECK_Z + MAST_H)
cyl('Mast', (MAST_X, 0, DECK_Z), mast_top, 0.034, M['spar'], r1=0.022)
cyl('Boom', (MAST_X, 0, 1.25), (MAST_X - 2.62, 0, 1.25), 0.03, M['spar'])
cyl('Vang', (MAST_X, 0, 0.55), (MAST_X - 0.8, 0, 1.22), 0.012, M['spar'])
hound = (MAST_X, 0, DECK_Z + 4.9)
for side in (1, -1):
    sp = (MAST_X - 0.05, 0.38 * side, DECK_Z + 3.0)
    cyl('Spreader', (MAST_X, 0, DECK_Z + 3.0), sp, 0.012, M['spar'])
    cyl('Shroud', hound, sp, 0.004, M['rope'], verts=6)
    cyl('Shroud', sp, (MAST_X - 0.15, 0.80 * side, 0.46), 0.004, M['rope'], verts=6)
cyl('Forestay', hound, (2.2, 0, 0.5), 0.004, M['rope'], verts=6)
# トラピーズのワイヤー（風上側の乗員へ）
cyl('Trapeze', hound, (0.05, 1.7, 0.78), 0.004, M['rope'], verts=6)
# メインシート
cyl('Mainsheet', (MAST_X - 2.4, 0, 1.22), (-1.5, 0, 0.35), 0.006, M['rope'], verts=6)

# ---------- 乗員（関節をつないだシンプルな人形） ----------
def limb(name, a, b, r0, r1, material):
    cyl(name, a, b, r0, material, verts=14, r1=r1)
    sphere(name + 'J', b, r1 * 1.02, material)

def person(prefix, J, vest=True):
    # J: 関節の辞書
    limb(prefix + 'ThighL', J['hipL'], J['kneeL'], 0.085, 0.065, M['suit'])
    limb(prefix + 'ShinL', J['kneeL'], J['footL'], 0.062, 0.05, M['suit'])
    limb(prefix + 'ThighR', J['hipR'], J['kneeR'], 0.085, 0.065, M['suit'])
    limb(prefix + 'ShinR', J['kneeR'], J['footR'], 0.062, 0.05, M['suit'])
    for f in ('footL', 'footR'):
        sphere(prefix + 'Shoe', J[f], 0.07, M['suit'], scale=(1.6, 0.9, 0.7))
    hip_c = (Vector(J['hipL']) + Vector(J['hipR'])) / 2
    sh_c = (Vector(J['shL']) + Vector(J['shR'])) / 2
    cyl(prefix + 'Pelvis', J['hipL'], J['hipR'], 0.11, M['suit'])
    cyl(prefix + 'Torso', hip_c, sh_c, 0.15, M['vest'] if vest else M['suit'], r1=0.17)
    sphere(prefix + 'Chest', sh_c, 0.17, M['vest'] if vest else M['suit'], scale=(1, 1.15, 0.9))
    neck = sh_c + (sh_c - hip_c).normalized() * 0.14
    sphere(prefix + 'Head', neck + (sh_c - hip_c).normalized() * 0.1, 0.115, M['skin'])
    sphere(prefix + 'Cap', neck + (sh_c - hip_c).normalized() * 0.15, 0.118, M['cap'], scale=(1, 1, 0.75))
    for s in ('L', 'R'):
        limb(prefix + 'Arm' + s, J['sh' + s], J['el' + s], 0.055, 0.045, M['suit'])
        limb(prefix + 'Fore' + s, J['el' + s], J['ha' + s], 0.045, 0.04, M['skin'])

# スキッパー（舵取り）：風上のサイドデッキに座って体を外に乗り出す
person('Skip', {
    'footL': (-0.75, 0.25, 0.2), 'footR': (-1.05, 0.3, 0.2),
    'kneeL': (-0.8, 0.55, 0.62), 'kneeR': (-1.1, 0.6, 0.62),
    'hipL': (-0.95, 0.95, 0.58), 'hipR': (-1.2, 0.95, 0.58),
    'shL': (-0.95, 1.52, 0.86), 'shR': (-1.25, 1.5, 0.86),
    'elL': (-0.8, 1.3, 0.72), 'elR': (-1.4, 1.2, 0.7),
    'haL': (-0.7, 1.0, 0.72), 'haR': (-1.25, 0.8, 0.74),
})
# クルー：トラピーズで舷の外に体を水平に伸ばす
person('Crew', {
    'footL': (0.12, 0.86, 0.55), 'footR': (-0.1, 0.86, 0.55),
    'kneeL': (0.1, 1.27, 0.6), 'kneeR': (-0.08, 1.27, 0.6),
    'hipL': (0.12, 1.7, 0.66), 'hipR': (-0.08, 1.7, 0.66),
    'shL': (0.16, 2.22, 0.74), 'shR': (-0.12, 2.22, 0.74),
    'elL': (0.38, 2.05, 0.95), 'elR': (-0.25, 2.45, 0.6),
    'haL': (0.45, 1.85, 1.15), 'haR': (-0.35, 2.7, 0.45),
})

# ---------- 仕上げ：変形を適用して1つの階層にまとめる ----------
for ob in list(scene.objects):
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    for m in list(ob.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)
    ob.select_set(False)

# 船体の帯：喫水線の上を水平にカットしてから藍に塗る（ギザギザを出さない）
import bmesh
bm = bmesh.new(); bm.from_mesh(hull.data)
for zc in (0.12, 0.2):
    geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
    bmesh.ops.bisect_plane(bm, geom=geom, plane_co=(0, 0, zc), plane_no=(0, 0, 1))
for f in bm.faces:
    z = f.calc_center_median().z
    f.material_index = 1 if 0.12 < z < 0.2 else 0
bm.to_mesh(hull.data); bm.free()

root = link(bpy.data.objects.new('Boat470', None))
for ob in scene.objects:
    if ob is not root:
        ob.parent = root

bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_apply=True, export_yup=True,
                          export_materials='EXPORT', export_normals=True, export_texcoords=False)
print('EXPORTED', OUT)

if PREVIEW:
    # 確認用のレンダリング
    cam = link(bpy.data.objects.new('Cam', bpy.data.cameras.new('Cam')))
    cam.location = (6.5, 8.5, 3.2)
    cam.rotation_euler = (math.radians(78), 0, math.radians(142))
    cam.data.lens = 32
    scene.camera = cam
    sun = link(bpy.data.objects.new('Sun', bpy.data.lights.new('Sun', 'SUN')))
    sun.rotation_euler = (math.radians(40), 0, math.radians(30))
    sun.data.energy = 4
    scene.world = bpy.data.worlds.new('W')
    scene.world.color = (0.8, 0.78, 0.72)
    scene.render.engine = 'BLENDER_WORKBENCH'
    scene.display.shading.light = 'STUDIO'
    scene.display.shading.color_type = 'MATERIAL'
    scene.display.shading.show_object_outline = True
    scene.render.resolution_x, scene.render.resolution_y = 1200, 900
    scene.render.filepath = PREVIEW
    bpy.ops.render.render(write_still=True)
    print('RENDERED', PREVIEW)
