# 確認用のレンダリング（Cycles・CPU）。build.py から呼ぶ。
import math
import bpy
from mathutils import Vector


def setup(samples=24, size=(1280, 960), bg=(0.42, 0.47, 0.62)):
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.samples = samples
    sc.cycles.use_denoising = True
    try:
        sc.cycles.denoiser = 'OPENIMAGEDENOISE'
    except Exception:
        sc.cycles.use_denoising = False
    sc.cycles.max_bounces = 4
    sc.render.resolution_x, sc.render.resolution_y = size
    sc.render.resolution_percentage = 100
    sc.view_settings.view_transform = 'Standard'
    w = bpy.data.worlds.new('W'); sc.world = w; w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[0].default_value = (*bg, 1)
    w.node_tree.nodes['Background'].inputs[1].default_value = 1.0
    sun = bpy.data.objects.new('Sun', bpy.data.lights.new('Sun', 'SUN'))
    sc.collection.objects.link(sun)
    sun.data.energy = 3.2; sun.data.angle = math.radians(8)
    sun.rotation_euler = (math.radians(48), math.radians(8), math.radians(-35))
    cam = bpy.data.objects.new('Cam', bpy.data.cameras.new('Cam'))
    sc.collection.objects.link(cam); sc.camera = cam
    return cam, sun


def shoot(cam, path, target, az, el, dist, lens=50, sun=None, sun_az=None):
    """target のまわりを方位 az・仰角 el（度）・距離 dist から見て1枚撮る。az=0 は船尾側（-x）から、90 は左舷（+y）から"""
    t = Vector(target)
    a, e = math.radians(az), math.radians(el)
    d = Vector((-math.cos(a) * math.cos(e), math.sin(a) * math.cos(e), math.sin(e)))
    cam.location = t + d * dist
    cam.rotation_euler = (t - cam.location).to_track_quat('-Z', 'Y').to_euler()
    cam.data.lens = lens
    cam.data.clip_start = 0.02; cam.data.clip_end = 200
    if sun is not None and sun_az is not None:
        sun.rotation_euler = (math.radians(48), math.radians(8), math.radians(sun_az))
    bpy.context.scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
