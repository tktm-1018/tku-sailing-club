import bpy, numpy as np
from PIL import Image, ImageDraw, ImageFilter
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath='/home/claude/scratch/ai/in.glb')
ob = [o for o in bpy.data.objects if o.type == 'MESH'][0]
me = ob.data
uv = me.uv_layers.active.data
N = 4096
mask = Image.new('L', (N, N), 0); dr = ImageDraw.Draw(mask)
cnt = 0
import math
vs = [ob.matrix_world @ v.co for v in me.vertices]
B = 60; xmin, xmax = min(v.x for v in vs), max(v.x for v in vs)
maxy = {1: [0.0] * (B + 1), -1: [0.0] * (B + 1)}
for v in vs:
    if v.z < 0.16:
        b = int((v.x - xmin) / (xmax - xmin) * B); sd = 1 if v.y > 0 else -1; maxy[sd][b] = max(maxy[sd][b], abs(v.y))
for p in me.polygons:
    c = ob.matrix_world @ p.center
    n = p.normal
    b = int((c.x - xmin) / (xmax - xmin) * B)
    outer = abs(c.y) > maxy[1 if c.y > 0 else -1][b] - 0.02
    hull = c.z < 0.055 or (c.z < 0.125 and outer)
    if hull:
        cnt += 1
        pts = [(uv[li].uv[0] * N, (1 - uv[li].uv[1]) * N) for li in p.loop_indices]
        dr.polygon(pts, fill=255)
print('HULLFACES', cnt, len(me.polygons))
mask = mask.filter(ImageFilter.MaxFilter(5))
mask.save('/home/claude/scratch/ai/mask.png')
img = bpy.data.images['texture_pbr_20250901']
a = np.array(img.pixels[:], dtype=np.float32).reshape(N, N, 4)[::-1]  # top row first
m = np.array(mask, dtype=np.float32)[..., None] / 255
white = np.array([0.96, 0.95, 0.92, 1.0], dtype=np.float32)  # 和紙寄りの白（リニアではなくsRGB値として扱う）
a = a * (1 - m) + white * m

# ---- 「東経大」を黒のゴシックで船体の両側に描き込む（3D位置→文字画像を引いてテクスチャに塗る）----
from PIL import ImageFont
font = ImageFont.truetype('/usr/share/fonts/opentype/ipafont-gothic/ipag.ttf', 400)
TW, TH = 0.15, 0.046   # 文字の幅・高さ（モデル単位）
XC = 0.04
lab = Image.new('L', (1500, 460), 0); ImageDraw.Draw(lab).text((750, 230), '東経大', font=font, fill=255, anchor='mm', stroke_width=10, stroke_fill=255)
labA = np.array(lab, dtype=np.float32) / 255
ink = np.zeros((N, N), dtype=np.float32)
for side in (1, -1):
    pts = [v for v in vs if abs(v.x - XC) < 0.01 and v.z < 0.16 and v.y * side > 0]
    ymax = max(abs(v.y) for v in pts); zs = max(v.z for v in pts if abs(v.y) > ymax - 0.02)
    ZC = zs - 0.032
    for p in me.polygons:
        c = ob.matrix_world @ p.center
        if c.y * side <= 0 or abs(c.x - XC) > TW * 0.6 or abs(c.z - ZC) > TH * 0.7: continue
        b = int((c.x - xmin) / (xmax - xmin) * B)
        if abs(c.y) < maxy[side][b] - 0.02: continue
        li = list(p.loop_indices); vi = list(p.vertices)
        P = [ob.matrix_world @ me.vertices[k].co for k in vi]
        U = [(uv[l].uv[0] * N, (1 - uv[l].uv[1]) * N) for l in li]
        for t in range(1, len(P) - 1):
            tri = (0, t, t + 1)
            (u0, v0), (u1, v1), (u2, v2) = [U[k] for k in tri]
            umin, umax = int(min(u0, u1, u2)), int(max(u0, u1, u2)) + 1
            vmin, vmax = int(min(v0, v1, v2)), int(max(v0, v1, v2)) + 1
            if umax - umin > 400 or vmax - vmin > 400: continue
            gu, gv = np.meshgrid(np.arange(umin, umax) + 0.5, np.arange(vmin, vmax) + 0.5)
            den = (v1 - v2) * (u0 - u2) + (u2 - u1) * (v0 - v2)
            if abs(den) < 1e-9: continue
            w0 = ((v1 - v2) * (gu - u2) + (u2 - u1) * (gv - v2)) / den
            w1 = ((v2 - v0) * (gu - u2) + (u0 - u2) * (gv - v2)) / den
            w2 = 1 - w0 - w1
            inside = (w0 >= -0.02) & (w1 >= -0.02) & (w2 >= -0.02)
            X = w0 * P[tri[0]].x + w1 * P[tri[1]].x + w2 * P[tri[2]].x
            Z = w0 * P[tri[0]].z + w1 * P[tri[1]].z + w2 * P[tri[2]].z
            # 外から見て左→右に読めるように、+Y側はXを反転
            sx = ((X - XC) / TW * (-side) + 0.5) * labA.shape[1]
            sz = (0.5 - (Z - ZC) / TH) * labA.shape[0]
            ok = inside & (sx >= 0) & (sx < labA.shape[1] - 1) & (sz >= 0) & (sz < labA.shape[0] - 1)
            val = np.zeros_like(X); val[ok] = labA[sz[ok].astype(int), sx[ok].astype(int)]
            yy, xx = np.nonzero(val > 0)
            ink[yy + vmin, xx + umin] = np.maximum(ink[yy + vmin, xx + umin], val[yy, xx])
inkc = (np.clip(ink, 0, 1))[..., None]
sumi = np.array([0.08, 0.09, 0.105, 1.0], dtype=np.float32)
a = a * (1 - inkc) + sumi * inkc
print('INKPX', int((ink > 0.5).sum()))
Image.fromarray((np.clip(a[..., :3], 0, 1) * 255).astype(np.uint8)).resize((2048, 2048), Image.LANCZOS).save('/home/claude/scratch/ai/base.jpg', quality=88)
print('SAVED')
