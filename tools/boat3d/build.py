# 470級ヨットの立体モデルを一から組み立てる Blender スクリプト
# 実行: blender -b -P tools/boat3d/build.py -- [<出力.glb>] [--check] [--tack starboard] [--render <フォルダ>] [--views a,b,c] [--tint] [--facing]
#   <出力.glb> を付けると書き出す（そのあと tools/boat3d/pack.mjs でサイト用の models/dinghy470.model.js に詰める）。
#   --check は点検（面の向き・文字と船体のすき間・船体の外へ突き抜けた部品）。帆の絵は先に tools/boat3d/sail_tex.py で作っておく
# 座標（Blender）: x = 船尾の基準点から船首へ, y = 左舷へ, z = 基準線から上（m）。
import os
import sys
import math
import numpy as np
import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import lines as L          # noqa: E402
import geom as G           # noqa: E402
from geom import Mesh      # noqa: E402

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = argv[0] if argv and not argv[0].startswith('--') else None
RENDER = argv[argv.index('--render') + 1] if '--render' in argv else None
VIEWS = argv[argv.index('--views') + 1].split(',') if '--views' in argv else None
TINT = '--tint' in argv   # 確認用にデッキへ色を付ける（形の境目を見やすくする）
FACING = '--facing' in argv  # 確認用: 面の表を緑、裏を赤で塗る（面の向きの点検）
CREW = '--crew' in argv      # 確認用のレンダリングに乗員を乗せる（書き出すデータには、乗員あり・なしの両方がいつも入る）
NOSAILS = '--nosails' in argv  # 確認用のレンダリングで帆を外す（船の中を見やすくする）
# 走る姿: 既定はポートタック（左舷から風を受け、ブームと帆は右舷へ。トップページの艇と同じ向き）。--tack starboard で逆
LEE = 1.0 if ('--tack' in argv and argv[argv.index('--tack') + 1] == 'starboard') else -1.0   # 風下の舷（+1 = 左舷, -1 = 右舷）

bpy.ops.wm.read_factory_settings(use_empty=True)


def srgb(h):
    h = h.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(((x + 0.055) / 1.055) ** 2.4 if x > 0.04045 else x / 12.92 for x in c)


def material(name, color, rough=0.45, metal=0.0, alpha=1.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value = (*srgb(color), alpha)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if alpha < 1:
        b.inputs['Alpha'].default_value = alpha
        m.blend_method = 'BLEND'
    return m


MATS = {
    'hull': material('hull', '#f4f5f3', 0.28),
    'deck': material('deck', '#35b6c9' if TINT else '#eef0ee', 0.4),
    'nonskid': material('nonskid', '#b9c0c4', 0.9),
    'trim': material('trim', '#4b5157', 0.7),
    'grip': material('grip', '#7b848c', 0.95),
    'foil': material('foil', '#f6f6f4', 0.3),
    'alu': material('alu', '#c9ced3', 0.35, 1.0),
    'steel': material('steel', '#9aa0a6', 0.3, 1.0),
    'black': material('black', '#17191c', 0.5),
    'text': material('text', '#111214', 0.6),
    'sail': material('sail', '#f7f7f4', 0.75),
    'sail_main_s': None, 'sail_main_p': None, 'sail_jib': None,   # 下で絵を貼って作る
    'window': material('window', '#9fb4c8', 0.2, 0.0, 0.45),
    'mask': material('mask', '#ff00ff', 0.5),          # 水よけの見えないふた（書き出すときだけ作る。色は使わない）
    'rope_blue': material('rope_blue', '#2446b8', 0.85),
    'rope_yellow': material('rope_yellow', '#e2b526', 0.85),
    'rope_green': material('rope_green', '#2f9a4c', 0.85),
    'rope_red': material('rope_red', '#cf3a2e', 0.85),
    'rope_white': material('rope_white', '#e9e9e4', 0.85),
    'strap': material('strap', '#23262a', 0.9),
    # 乗員の人形（形は crew.py）。版画の見え方では、肌は紙の色、スーツと髪は墨、上着は縹、ライフジャケットと帽子は藍になる
    'skin': material('skin', '#d8a47f', 0.6),
    'suit': material('suit', '#1c2434', 0.7),
    'top': material('top', '#8cbcea', 0.75),
    'vest': material('vest', '#c8372d', 0.8),
    'cap': material('cap', '#2b4f9e', 0.8),
    'hair': material('hair', '#1d1a17', 0.9),
}



def sail_material(name, png, cull):
    """帆の材質。絵は models/ の PNG（tools/boat3d/sail_tex.py が作る）。書き出す GLB には絵を入れず、サイト側で貼る"""
    m = material(name, '#f5f5f1', 0.8)
    path = os.path.join(TEX_DIR, png)
    if os.path.exists(path):
        nt = m.node_tree
        img = nt.nodes.new('ShaderNodeTexImage'); img.image = bpy.data.images.load(path)
        nt.links.new(img.outputs['Color'], nt.nodes['Principled BSDF'].inputs['Base Color'])
    m.use_backface_culling = cull
    return m


TEX_DIR = os.path.normpath(os.path.join(HERE, '..', '..', 'models'))
MATS['sail_main_s'] = sail_material('sail_main_s', 'dinghy470-main-s.png', True)
MATS['sail_main_p'] = sail_material('sail_main_p', 'dinghy470-main-p.png', True)
MATS['sail_jib'] = sail_material('sail_jib', 'dinghy470-jib.png', False)

# =====================================================================
# 船体
# =====================================================================
NT = 25
US = L.stations_u(56, 44)
# 船首の先の丸みを拾うため、先端の近くに断面を足す
_nose_x = [L.LOA - L.NOSE * (1 - math.cos(math.radians(a))) for a in (20, 40, 55, 70, 82)]
US = np.unique(np.concatenate([US, [float(L.profile_u_at_x(x)) for x in _nose_x]]))
ST = [L.station(u, NT) for u in US]              # 左舷の断面（キール→舷）
X0 = np.array([float(L.profile(u)[0]) for u in US])  # 断面の位置（キールでの x）
X_T = float(X0[0])                                # トランサムの外面（キールでの位置）
T_PLATE = 0.016                                   # トランサムの板の厚み
X_TI = X_T + T_PLATE                              # トランサムの内面


def mirror(P):
    Q = np.array(P, float).copy(); Q[..., 1] *= -1
    return Q


def both(mesh, P, mat, flip=False, **kw):
    """左舷の格子を右舷にも写して張る"""
    mesh.grid(P, mat, flip=flip, **kw)
    mesh.grid(mirror(P), mat, flip=not flip, **kw)


boat = Mesh('Boat')

full = np.array([np.vstack([mirror(s[::-1]), s[1:]]) for s in ST])
boat.grid(full, 'hull', flip=True)

# ---- ガンネル（舷の縁の張り出し） ----
SH = np.array([s[-1] for s in ST])
_t = np.gradient(SH[:, :2], axis=0)
_t /= np.maximum(np.linalg.norm(_t, axis=1, keepdims=True), 1e-9)
SH_N = np.column_stack([-_t[:, 1], _t[:, 0]])     # 平面図での外向き
SH_N[-1] = (1.0, 0.0)
LIP_P = [(-0.014, -0.004), (-0.006, 0.004), (0.004, 0.0052), (0.011, 0.0045), (0.0145, 0.0005), (0.0145, -0.0125), (0.0105, -0.0175), (0.0, -0.018), (-0.003, -0.024)]
lip = np.array([[(p[0] + n[0] * o, p[1] + n[1] * o, p[2] + dz) for o, dz in LIP_P] for p, n in zip(SH, SH_N)])
both(boat, lip, 'hull')
boat.poly(lip[0], 'hull'); boat.poly(mirror(lip[0]), 'hull', flip=True)

# =====================================================================
# デッキとコックピット
# =====================================================================
XC = L.BULKHEAD_X - L.RIM_CORNER      # 角の丸みが始まる位置
YC = L.rim_y(XC) - L.RIM_CORNER       # 角の円の中心（中心線からの距離）
X_FAN = 3.55                          # ここより前のデッキは、隔壁の縁から船首へ向かう線で張る
NRAY = 8
NFL = 8                               # 床を横に分ける数


def rim_points():
    """コックピットの縁に沿った点の列。戻り値: [(種類, 位置の値, 縁の点(x0,y), 内向きの単位ベクトル, 舷の位置 x0)]"""
    out = []
    for x0 in np.linspace(X_T, XC, 46):
        out.append(('side', float(x0), (float(x0), L.rim_y(x0)), (0.0, -1.0), float(x0)))
    for a in np.linspace(0, 90, 10)[1:]:
        ar = math.radians(a)
        out.append(('corner', a / 90.0, (XC + L.RIM_CORNER * math.sin(ar), YC + L.RIM_CORNER * math.cos(ar)),
                    (-math.sin(ar), -math.cos(ar)), XC + (X_FAN - XC) * a / 90.0))
    for f in np.linspace(1, 0, 15)[1:]:
        out.append(('bulk', float(f), (L.BULKHEAD_X, YC * float(f)), (-1.0, 0.0), X_FAN + (L.LOA - X_FAN) * (1 - float(f)) ** 0.85))
    return out


RIM = rim_points()


def deck_point(x0, y):
    z = L.deck_z(x0, y)
    return (L.shear(x0, z), y, z)


def wall_profile(kind, val, p, m):
    """縁の点から床まで（丸み→壁→床との丸み）の点列。p: 縁の点 (x0, y), m: 内向き"""
    blend = 0.0 if kind == 'side' else (val if kind == 'corner' else 1.0)
    R = 0.055 + (0.030 - 0.055) * blend          # 縁の丸み
    th = math.radians(12 + (3 - 12) * blend)     # 壁の傾き（鉛直から）
    rf = 0.040                                   # 床との丸み
    x0, y = p
    z0 = L.deck_z(x0, y)
    pts = []                                     # (内向きの距離, 高さ)
    for a in np.linspace(0, math.pi / 2 - th, 7):
        pts.append((R * math.sin(a), z0 - R * (1 - math.cos(a))))
    i1, z1 = pts[-1]
    ie = i1 + 0.06
    for _ in range(4):                           # 床の高さは壁の足元の位置で決まるので数回くり返す
        zf = L.floor_z(x0 + m[0] * ie, y + m[1] * ie)
        zw = zf + rf * (1 - math.sin(th))        # 壁の直線部の下端の高さ
        ln = max((z1 - zw) / math.cos(th), 0.0)
        iw = i1 + ln * math.sin(th)
        ie = iw + rf * math.cos(th)
    cf = (iw + rf * math.cos(th), zw + rf * math.sin(th))
    for a in np.linspace(math.pi + th, 1.5 * math.pi, 5):
        pts.append((cf[0] + rf * math.cos(a), cf[1] + rf * math.sin(a)))
    out = []
    for i, z in pts:
        xx, yy = x0 + m[0] * i, y + m[1] * i
        out.append((L.shear(xx, z) if kind == 'side' else xx, yy, z))
    return out


deck_g, wall_g, floor_g = [], [], []
for kind, val, p, m, xs0 in RIM:
    rim3 = deck_point(*p)
    sh = (L.xs_of(xs0), L.B(xs0), L.ZS(xs0))
    ray = []
    for f in np.linspace(0, 1, NRAY):
        if kind == 'side':
            ray.append(deck_point(p[0], p[1] + (L.B(p[0]) - p[1]) * f))
        else:
            x, y = p[0] + (sh[0] - p[0]) * f, p[1] + (sh[1] - p[1]) * f
            ray.append((x, y, L.deck_z(x, min(y, L.B(x)))) if f < 1 else sh)
    deck_g.append(ray)
    wp = wall_profile(kind, val, p, m)
    wall_g.append(wp)
    fe = wp[-1]
    if kind == 'side':
        row = []
        for f in np.linspace(0, 1, NFL):
            yy = fe[1] * (1 - f); zz = L.floor_z(p[0], yy)
            row.append((L.shear(p[0], zz), yy, zz))
        row[0] = tuple(fe)
        floor_g.append(row)
    else:
        floor_g.append(None)
# 角と隔壁の足元は、隔壁の足元の中心へ向かう扇で床を張る
_fe_c = wall_g[-1][-1]
for k, (kind, val, p, m, xs0) in enumerate(RIM):
    if floor_g[k] is None:
        fe = wall_g[k][-1]
        row = []
        for f in np.linspace(0, 1, NFL):
            xx, yy = fe[0] + (_fe_c[0] - fe[0]) * f, fe[1] * (1 - f)
            row.append((xx, yy, L.floor_z(xx, yy)))
        row[0] = tuple(fe)
        floor_g[k] = row

deck_g, wall_g, floor_g = np.array(deck_g), np.array(wall_g), np.array(floor_g)
both(boat, deck_g, 'deck')
both(boat, wall_g, 'deck', flip=True)
# 床: 船尾の坂はデッキと同じ白、その前は滑り止めの灰色
_ramp = max(i for i, r in enumerate(RIM) if r[0] == 'side' and r[1] < L.RAMP_X) + 1
both(boat, floor_g[:_ramp + 1], 'deck', flip=True)
both(boat, floor_g[_ramp:], 'nonskid', flip=True)

# ---- トランサム（板の外面・内面・水抜き口） ----
def on_plane(x0, y, z):
    return (L.shear(x0, z), y, z)


_top = [on_plane(X_T, y, L.deck_z(X_T, y)) for y in np.linspace(L.B(X_T), 0, 13)]
outer = [tuple(p) for p in ST[0]] + _top[1:] + [tuple(q) for q in mirror(_top[::-1])[1:-1]] + [tuple(q) for q in mirror(ST[0][::-1])[:-1]]
SILL = L.SILL
PORT_Y, PORT_W, PORT_H = 0.130, 0.180, 0.077      # 水抜き口（中心からの位置・幅・高さ）
holes_yz = [G.rounded_rect(s * PORT_Y, SILL + PORT_H / 2, PORT_W, PORT_H, 0.024, 4) for s in (1, -1)]
boat.poly(outer, 'hull', [[on_plane(X_T, y, z) for y, z in h] for h in holes_yz], flip=True)
# 内面（コックピット側）
_wp = wall_profile('side', X_TI, (X_TI, L.rim_y(X_TI)), (0.0, -1.0))
_in_top = [on_plane(X_TI, y, L.deck_z(X_TI, y)) for y in np.linspace(-L.rim_y(X_TI), L.rim_y(X_TI), 11)]
inner = [tuple(p) for p in _wp] + [tuple(q) for q in mirror(_wp[::-1])] + _in_top[1:-1]
boat.poly(inner, 'deck', [[on_plane(X_TI, y, z) for y, z in h] for h in holes_yz], flip=True)
for h in holes_yz:
    boat.strip([on_plane(X_T, y, z) for y, z in h], [on_plane(X_TI, y, z) for y, z in h], 'deck', close=True)
# 板の上面
_ys = np.linspace(-L.rim_y(X_T), L.rim_y(X_T), 11)
boat.strip([on_plane(X_T, y, L.deck_z(X_T, y)) for y in _ys], [on_plane(X_TI, y, L.deck_z(X_TI, y)) for y in _ys], 'deck')

# =====================================================================
# 前デッキまわり（マストの通る板・ブレークウォーター・隔壁のハッチ）
# =====================================================================
MAST_X = 3.120            # マストの中心（マストの後ろ面は規則 3055〜3115 の中ほど 3.085）
PART_Z1 = 0.642           # マストの通る板（マストパートナー）の上面
# 板の輪郭: 後端 3005、幅 500、後ろの丸みの半径 375（いずれも計測用紙の値）
_a_end = math.degrees(math.asin(0.25 / 0.375))
_arc = [(3.38 - 0.375 * math.cos(math.radians(a)), 0.375 * math.sin(math.radians(a))) for a in np.linspace(0, _a_end, 9)]
_half = G.fillet_path(_arc + [(3.275, 0.25)], [0] * 8 + [0.03, 0], 5)
_part = list(mirror(_half)) + list(_half[::-1][:-1])
_slot = G.stadium(MAST_X - 0.002, 0, 0.142, 0.082)
boat.slab(_part, PART_Z1 - 0.034, PART_Z1, 'deck', holes=[_slot])
boat.slab(G.stadium(MAST_X - 0.002, 0, 0.176, 0.116), PART_Z1 - 0.002, PART_Z1 + 0.013, 'deck', holes=[_slot], bottom=False)


def on_deck(x, y, dz=0.0):
    return (x, y, L.deck_z(x, min(abs(y), L.B(x))) + dz)


def deck_ridge(path, h0, h1, w, n=5):
    """デッキの上を走る低い峰（ブレークウォーター）"""
    P = G.resample(path, 60)
    T = np.gradient(P, axis=0); T /= np.linalg.norm(T, axis=1, keepdims=True)
    Nn = np.column_stack([-T[:, 1], T[:, 0]])
    rows = []
    for i, (q, nn) in enumerate(zip(P, Nn)):
        h = h0 + (h1 - h0) * i / (len(P) - 1)
        rows.append([on_deck(*(q + nn * (-math.cos(a) * w)), dz=-0.003 + math.sin(a) * h) for a in np.linspace(0, math.pi, n)])
    return np.array(rows)


# ブレークウォーター: 後端は中心線で 3250、舷で 2830（規則）。高さは中心で 40mm 以上
_bw = G.catmull([(3.264, 0.0), (3.264, 0.14), (3.258, 0.27), (3.20, 0.43), (3.07, 0.60), (2.935, 0.725), (2.838, L.B(2.838) - 0.014)], 8)
both(boat, deck_ridge(_bw, 0.044, 0.020, 0.017), 'deck')

# 隔壁の点検口（丸いふた）
for sgn in (1, -1):
    boat.lathe([(0.0, 0.007), (0.078, 0.007), (0.084, 0.011), (0.100, 0.011), (0.106, 0.007), (0.108, 0.0), (0.108, -0.012)],
               (3.214, sgn * 0.205, 0.415), (-1, 0, 0.05), 'deck', sides=28, flip=False)

# 舷の滑り止め（トラピーズで立つ所）
_xs = np.linspace(1.02, 2.80, 30)
both(boat, np.array([[on_plane(x, L.B(x) - o, L.deck_z(x, L.B(x) - o) + 0.0016) for o in (0.066, 0.038, 0.010)] for x in _xs]), 'grip')

# =====================================================================
# センターボードケース・スォート・トラベラー
# =====================================================================
CASE_Z = 0.385            # ケースの上面（規則: キールから 300〜330mm 上）
_cbslot = G.stadium(2.215, 0, 1.07, 0.028, 5)


def wall_from_floor(mesh, outline, z1, mat, inner=False, dz=-0.003):
    """輪郭（反時計回り）に沿って、床（inner=True なら船底）から z1 まで立つ壁。船底より下へは出さない。inner: 内側を向く壁"""
    lo = [(q[0], q[1], (L.hull_z(q[0], abs(q[1])) + 0.001) if inner else (L.floor_z(q[0], abs(q[1])) + dz)) for q in outline]
    hi = [(q[0], q[1], z1) for q in outline]
    mesh.strip(lo, hi, mat, close=True, flip=not inner)


wall_from_floor(boat, G.stadium(2.205, 0, 1.25, 0.064, 6), CASE_Z - 0.03, 'deck')     # ケースの外側の壁
wall_from_floor(boat, _cbslot, CASE_Z - 0.03, 'trim', inner=True)                      # 差し込み口の中（暗く見せる）
# ふた（キャッピング）とスォート（横板）。スォートの中心は船尾から 2400、幅 200、ふたとの角は半径 100（計測用紙）
_cap = G.fillet_path([(2.83, 0.0), (2.83, 0.055), (2.50, 0.055), (2.50, 0.43), (2.30, 0.43), (2.30, 0.055), (1.63, 0.055), (1.63, 0.0)],
                     [0, 0.03, 0.10, 0, 0, 0.10, 0.03, 0], 6)
_cap_o = list(mirror(_cap[::-1])) + list(_cap[1:-1])
boat.slab(_cap_o, CASE_Z - 0.036, CASE_Z, 'deck', holes=[_cbslot], bevel=0.006)
# トラベラーの台とレール（レールの中心は船尾から 1630。規則 1610〜1650）
TRAV_X = 1.632
boat.slab(G.rounded_rect(TRAV_X, 0, 0.115, 0.36, 0.03), CASE_Z - 0.036, CASE_Z, 'deck', bevel=0.006)
wall_from_floor(boat, G.rounded_rect(TRAV_X + 0.012, 0, 0.07, 0.16, 0.03), CASE_Z - 0.03, 'deck')     # トラベラーの台の脚
_w = wall_profile('side', TRAV_X, (TRAV_X, L.rim_y(TRAV_X)), (0.0, -1.0))
_wy = float(np.interp(CASE_Z + 0.009, [q[2] for q in _w][::-1], [q[1] for q in _w][::-1]))
boat.box((TRAV_X, 0, CASE_Z + 0.009), (0.030, 2 * _wy + 0.01, 0.018), 'alu')
for sgn in (1, -1):
    boat.box((TRAV_X, sgn * (_wy - 0.012), CASE_Z + 0.006), (0.05, 0.03, 0.03), 'black')
CAR_Y = 0.10 * LEE        # トラベラーの車の位置（風下へ少し出す）
boat.box((TRAV_X, CAR_Y, CASE_Z + 0.027), (0.075, 0.052, 0.020), 'black')   # トラベラーの車

# =====================================================================
# トランサムの金具・ラダー・センターボード
# =====================================================================
_nrm = math.hypot(1, L.RAKE)
T_N = np.array([-1.0, 0, -L.RAKE]) / _nrm       # トランサムの外向き
T_UP = np.array([-L.RAKE, 0, 1.0]) / _nrm       # トランサムに沿って上
T_R = np.column_stack([T_N, [0, 1, 0], T_UP])   # 箱を置くときの向き（厚み・幅・高さ）


def on_transom(y, z, out=0.0):
    return np.array(on_plane(X_T, y, z)) + T_N * out


for sgn in (1, -1):   # 二重底の水抜きのふた
    boat.box(on_transom(sgn * 0.19, 0.300, 0.003), (0.006, 0.165, 0.040), 'nonskid', T_R)
GUD = (0.335, 0.520)  # ガジョン（ラダーを掛ける金具）の高さ
for z in GUD:
    boat.box(on_transom(0, z, 0.016), (0.032, 0.046, 0.012), 'steel', T_R)
    boat.box(on_transom(0, z, 0.002), (0.004, 0.07, 0.05), 'steel', T_R)


def blade(mesh, origin, c_le, c_te, s0, s1, thick, mat, rake=0.0, ns=22, nc=9, taper_tip=0.11):
    """板状の翼（センターボード・ラダー）。s: 付け根から先へ, c: 前縁から後ろへ。前縁は丸く、後縁は薄くする（規則の厚み 22mm）"""
    xi = (1 - np.cos(np.linspace(0, math.pi, nc))) / 2
    rows = []
    ss = np.concatenate([np.linspace(s0, s1 - 0.12, ns - 8, endpoint=False), s1 - 0.12 * (1 - np.linspace(0, 1, 8) ** 2)])
    R = G.rot_axis((0, 1, 0), rake)
    for s in ss:
        le, te = c_le(s), c_te(s)
        c = le + (te - le) * xi
        dle, dte = c - le, te - c
        h = thick / 2 * np.minimum(np.sqrt(np.clip(1 - (1 - np.minimum(dle / 0.055, 1)) ** 2, 0, 1)), 0.16 + 0.84 * np.minimum(dte / 0.11, 1))
        h = h * (0.25 + 0.75 * min((s1 - s) / taper_tip, 1.0) ** 0.5)
        loop = [(-cc, hh, -s) for cc, hh in zip(c, h)] + [(-cc, -hh, -s) for cc, hh in zip(c[::-1][1:-1], h[::-1][1:-1])]
        rows.append([tuple(R @ np.array(q) + np.asarray(origin)) for q in loop])
    rows = np.array(rows)
    mesh.grid(rows, mat, close_v=True, flip=True)
    mesh.poly(rows[-1], mat, flip=True); mesh.poly(rows[0], mat)


def edge_fn(c0, c1, s1, r, sign):
    """翼の縁の位置（先端の角を半径 r で丸める）。sign=+1: 前縁, -1: 後縁。c0: 付け根での位置, c1: 先端での位置"""
    def f(s):
        c = c0 + (c1 - c0) * max(s, 0) / s1
        d = s - (s1 - r)
        return c + sign * (r - math.sqrt(max(r * r - d * d, 0))) if d > 0 else c
    return f


# ---- センターボード: 軸は船尾から 2650、キールから 102mm 上。軸は前縁から 90mm 後ろ、下端から 1025mm 上（規則）----
CB_PIVOT = (2.650, 0.0, float(L.keel_z(2.650)) + 0.102)
cb = Mesh('Centreboard')
blade(cb, CB_PIVOT, edge_fn(-0.090, -0.085, 1.025, 0.05, 1), edge_fn(0.245, 0.215, 1.025, 0.07, -1), -0.205, 1.025, 0.022, 'foil')
# 船底の差し込み口（規則: キールで 1580〜2760）。船底の曲がりに沿った細い帯にする
_sx = np.linspace(1.60, 2.74, 30)
boat.grid(np.array([[(x, y, L.hull_z(x, abs(y)) - 0.0012) for y in (0.017, 0.009, 0.0, -0.009, -0.017)] for x in _sx]), 'black')

# ---- ラダー: 軸は前縁から 98mm 後ろ、下端から 753mm 上（規則）----
rud = Mesh('Rudder')
RUD_AX0 = on_transom(0, GUD[0], 0.026)          # ラダーの回転軸（トランサムに平行）上の点
RUD_PIVOT = RUD_AX0 + T_N * 0.075 + T_UP * 0.03
blade(rud, RUD_PIVOT, edge_fn(-0.098, -0.090, 0.753, 0.04, 1), edge_fn(0.152, 0.125, 0.753, 0.07, -1), -0.20, 0.753, 0.022, 'foil')


def xz_plate(mesh, pts, half, mat):
    """x–z 平面の輪郭を左右へ half ずつ押し出した板"""
    A = [(p[0], -half, p[1]) for p in pts]; Bp = [(p[0], half, p[1]) for p in pts]
    mesh.strip(A, Bp, mat, close=True)
    mesh.poly(Bp, mat); mesh.poly(A, mat, flip=True)


def tpt(z, out):
    q = on_transom(0, z, out)
    return (q[0], q[2])


# ラダーヘッド（ブレードを挟む黒い金具）
xz_plate(rud, [tpt(0.690, 0.012), tpt(0.700, 0.115), tpt(0.60, 0.150), tpt(0.36, 0.150), tpt(0.315, 0.07), tpt(0.325, 0.012)], 0.018, 'black')
for z in GUD:
    rud.box(on_transom(0, z + 0.016, 0.026), (0.02, 0.03, 0.014), 'steel', T_R)
    rud.tube([on_transom(0, z - 0.02, 0.026), on_transom(0, z + 0.03, 0.026)], 0.005, 'steel', sides=6)
# ティラー（舵柄）とエクステンション
_t0 = on_transom(0, 0.672, 0.09)
TILLER_END = np.array([1.26, 0.0, 0.672])
rud.tube(G.catmull([_t0, _t0 + (0.25, 0, 0.012), (0.7, 0, 0.684), TILLER_END], 6), 0.0155, 'black', sides=10)
rud.lathe([(0.011, 0.0), (0.011, 0.03)], TILLER_END + (-0.05, 0, 0.0), (0, 0, 1), 'black', sides=8)
# エクステンションは別の部品にする（継ぎ目を中心に向きが変わる: 乗員がいないときは風上のデッキに寝かせ、いるときはスキッパーの手へ向ける）。
# ここで作る形は、デッキに寝かせた姿
ext = Mesh('Ext')
EXT_J = TILLER_END + (-0.05, 0, 0.022)             # ティラーとの継ぎ目
EXT_END = np.array([2.16, -0.60 * LEE, 0.628])     # 握りの手前の端
EXT_LEN = float(np.linalg.norm(EXT_END - EXT_J))
EXT_DIR = (EXT_END - EXT_J) / EXT_LEN
ext.tube([EXT_J, EXT_END], 0.009, 'alu', sides=8)
ext.lathe([(0.0, -0.012), (0.014, -0.012), (0.014, 0.10), (0.0, 0.10)], EXT_END, EXT_DIR, 'black', sides=8)

# =====================================================================
# 船体の文字「東経大」（両舷、黒のゴシック）
# =====================================================================
def text_mesh(body, font_path, size, cell=0.02):
    """文字を平らな面にする。曲がった船体に貼っても面の中ほどが船体にもぐらないよう、cell ごとのマス目で細かく切っておく"""
    import bmesh
    cu = bpy.data.curves.new('txt', 'FONT')
    cu.body = body; cu.font = bpy.data.fonts.load(font_path); cu.size = size
    cu.align_x = 'CENTER'; cu.align_y = 'CENTER'; cu.resolution_u = 3; cu.space_character = 1.12
    ob = bpy.data.objects.new('txt', cu); bpy.context.scene.collection.objects.link(ob)
    me = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    bm = bmesh.new(); bm.from_mesh(me)
    bpy.data.objects.remove(ob)
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-6)
    for axis in (0, 1):
        lo = min(v.co[axis] for v in bm.verts); hi = max(v.co[axis] for v in bm.verts)
        k = math.floor(lo / cell) + 1
        while k * cell < hi - 1e-6:
            co = [0.0, 0.0, 0.0]; no = [0.0, 0.0, 0.0]; co[axis] = k * cell; no[axis] = 1.0
            bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], dist=1e-6, plane_co=co, plane_no=no)
            k += 1
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    for f in [f for f in bm.faces if f.calc_area() < 1e-9]:       # 幅のない三角形（一直線に並んだ3点）は捨てる
        bm.faces.remove(f)
    for v in [v for v in bm.verts if not v.link_faces]:
        bm.verts.remove(v)
    bm.verts.index_update()
    V = np.array([v.co[:] for v in bm.verts]); F = [tuple(v.index for v in f.verts) for f in bm.faces]
    bm.free()
    return V, F


def hull_y(x, z):
    sec = L.station(float(L.profile_u_at_x(x)), 60)
    return float(np.interp(z, sec[:, 2], sec[:, 1]))


FONT = '/usr/share/fonts/opentype/ipafont-gothic/ipag.ttf'
TXT_X, TXT_Z, TXT_H = 3.245, 0.415, 0.205
_tv, _tf = text_mesh('東経大', FONT, TXT_H)
for side in (1, -1):
    pts = []
    for vx, vy, _ in _tv:
        x = TXT_X + vx * (-side)          # 左舷は船首が左、右舷は船首が右に来る向きで読める
        z = TXT_Z + vy
        y = hull_y(x, z)
        d = 1e-3
        nrm = np.array([0.0, 1.0, -(hull_y(x, z + d) - hull_y(x, z - d)) / (2 * d)]); nrm /= np.linalg.norm(nrm)
        q = np.array([x, y, z]) + nrm * 0.0022
        pts.append((q[0], side * q[1], q[2]))
    base = boat.add_verts(pts)
    for f in _tf:
        f = tuple(base + i for i in f)
        boat.f.append(f); boat.m.append('text')     # どちらの舷でも、外から見て文字が正しく読める向き＝表が外

# =====================================================================
# マスト・ブーム・スプレッダー・ワイヤー
# =====================================================================
RAKE_M = math.radians(3.6)                                   # マストの後ろへの傾き
M_UP = np.array([-math.sin(RAKE_M), 0.0, math.cos(RAKE_M)])   # マストに沿って上
M_AFT = np.array([-math.cos(RAKE_M), 0.0, -math.sin(RAKE_M)]) # マストに直角で後ろ
PORT = np.array([0.0, 1.0, 0.0])
HEEL = np.array([MAST_X, 0.0, float(L.keel_z(MAST_X)) + 0.050])   # マストの足元（船底のキールソンの上）
MAST_LEN = 6.760                                              # マストの長さ
H_LOW, H_TOP = 0.970, 6.720                                   # 帆の下端・上端の印（ラフの長さ 5750）
H_HOUND, H_SPREAD, H_TRAP, H_POLE = 5.010, 2.800, 4.900, 1.250


def M(h, aft=0.0, side=0.0):
    """マストの足元から h 上の点（aft: 後ろへ, side: 左舷へのずれ）"""
    return HEEL + M_UP * h + M_AFT * aft + PORT * side


def mast_r(h):
    return 0.035 if h < H_HOUND else 0.035 - 0.013 * (h - H_HOUND) / (MAST_LEN - H_HOUND)


_hs = np.concatenate([np.linspace(0, H_HOUND, 12), np.linspace(H_HOUND, MAST_LEN, 8)[1:]])
boat.tube([M(h) for h in _hs], [mast_r(h) for h in _hs], 'alu', sides=14, up=(1, 0, 0), squash=0.83)
for h in (H_LOW - 0.006, H_TOP + 0.006):                     # 計測の黒い帯
    boat.tube([M(h - 0.006), M(h + 0.006)], mast_r(h) + 0.0012, 'black', sides=14, up=(1, 0, 0), squash=0.83, caps=False)
boat.tube([M(MAST_LEN), M(MAST_LEN + 0.012)], [0.024, 0.018], 'black', sides=10, up=(1, 0, 0))   # マストの頭
_step = G.rounded_rect(MAST_X, 0, 0.20, 0.055, 0.010)                                             # マストステップ（キールソンの上の台）
boat.strip([(q[0], q[1], L.floor_z(q[0], abs(q[1])) - 0.003) for q in _step], [(q[0], q[1], HEEL[2]) for q in _step], 'alu', close=True, flip=True)
boat.poly([(q[0], q[1], HEEL[2]) for q in _step], 'alu')
# 風見（マストの頭の小さな矢）
_wv = M(MAST_LEN + 0.012)
boat.tube([_wv, _wv + (0.0, 0, 0.16)], 0.0025, 'steel', sides=5)
boat.tube([_wv + (0.10, -0.035 * LEE, 0.16), _wv + (-0.17, 0.06 * LEE, 0.16)], 0.002, 'steel', sides=5)
_t3 = [_wv + (-0.17, 0.06 * LEE, 0.16), _wv + (-0.25, 0.088 * LEE, 0.19), _wv + (-0.25, 0.088 * LEE, 0.13)]
_tn = np.cross(_t3[1] - _t3[0], _t3[2] - _t3[0]); _tn = _tn / np.linalg.norm(_tn) * 0.0006
boat.poly([q + _tn for q in _t3], 'rope_red'); boat.poly([q - _tn for q in _t3], 'rope_red', flip=True)   # 尾は薄い板（表と裏の2枚）

# スプレッダー
SPR_TIP = [M(H_SPREAD, aft=0.035 + 0.115, side=s * 0.445) for s in (1, -1)]
for s, tip in zip((1, -1), SPR_TIP):
    boat.tube([M(H_SPREAD, aft=0.02, side=s * 0.026), tip], [0.011, 0.007], 'alu', sides=8, squash=0.45)
# シュラウド（横のワイヤー）: 取り付けは船尾から 2780（規則 2770〜2790）
CHAIN = [np.array(on_deck(2.780, s * (L.B(2.780) - 0.058), 0.012)) for s in (1, -1)]
WIRE = 0.0022
for s, tip, ch in zip((1, -1), SPR_TIP, CHAIN):
    boat.tube([M(H_HOUND, side=s * 0.03), tip, ch + (tip - ch) / np.linalg.norm(tip - ch) * 0.19], WIRE, 'steel', sides=5)
    d = (tip - ch) / np.linalg.norm(tip - ch)
    boat.tube([ch, ch + d * 0.19], 0.006, 'steel', sides=6, squash=0.35)          # 長さを決める板
    boat.box(ch + (0, 0, -0.008), (0.05, 0.022, 0.012), 'steel')
# フォアステー
STEM = np.array(on_deck(4.672, 0.0, 0.030))
boat.tube([M(H_HOUND + 0.02, aft=-0.034), STEM], WIRE, 'steel', sides=5)
boat.box(np.array(on_deck(4.645, 0, 0.012)), (0.105, 0.014, 0.030), 'steel')
# トラピーズ（ワイヤー・握り・輪・ゴムひも）。風下の側は使わないので、いつも下がったまま。風上の側は、乗員がいないときだけこの姿
# （乗員がいるときは、クルーの腰へ張る。下の「乗員」の所で作る）
idle = Mesh('Idle')                      # 乗員がいないときだけ見せる部品
TRAP_FOOT = lambda s: np.array(on_deck(2.62, s * (L.B(2.62) - 0.170), 0.004))     # ゴムひもがデッキに付く所
for s in (1, -1):
    _m = boat if s == LEE else idle
    grip = np.array([2.585, s * 0.705, 1.60])
    ring = grip + (0.0, 0.0, -0.30)
    _m.tube([M(H_TRAP, side=s * 0.03), grip + (0, 0, 0.05)], WIRE, 'steel', sides=5)
    _m.tube([grip + (-0.045, 0, 0.0), grip + (0.045, 0, 0.0)], 0.011, 'black', sides=8)
    _m.tube([grip + (-0.035, 0, 0), grip + (0, 0, 0.05), grip + (0.035, 0, 0)], 0.003, 'steel', sides=5)
    _m.tube([grip, ring + (0, 0, 0.03)], 0.004, 'rope_red', sides=5)
    _m.tube(G.arc((0, 0), 0.028, 0, 360, 13)[:-1] @ np.array([[1, 0, 0], [0, 0, 1]]) + ring, 0.0035, 'steel', sides=5, closed=True)
    _m.tube([ring + (0, 0, -0.028), TRAP_FOOT(s)], 0.003, 'black', sides=5)

# ---- ブーム（ラフの下端の印がブームの上面。長さは印まで 2650 + 端）----
BOOM_ANG = math.radians(9.0)             # ブームの開き（風下へ）
LEEV = PORT * LEE                        # 風下の向き
PIVOT = M(H_LOW - 0.036)                 # ブームと帆を回すときの中心（マストの軸の上、グースネックの高さ）
GOOSE = M(H_LOW - 0.036, aft=0.035 + 0.030)


def rig_frame(theta, rise=0.0):
    """マストに直角な面の中で風下へ theta 開いた向き。戻り値: (後ろへ, 風下へ, 上へ)。rise: 後ろの先を上げる角度"""
    aft = math.cos(theta) * M_AFT + math.sin(theta) * LEEV
    side = -math.sin(theta) * M_AFT + math.cos(theta) * LEEV
    return math.cos(rise) * aft + math.sin(rise) * M_UP, side, -math.sin(rise) * aft + math.cos(rise) * M_UP


B_ALONG, B_SIDE, B_UP = rig_frame(BOOM_ANG, L.BOOM_RISE)
BOOM_M = np.column_stack([-B_ALONG, B_SIDE * LEE, B_UP])   # ブームの座標の y はいつも左舷の側（回転だけで、裏返さない）


def boom_pt(q):
    """ブームの座標（原点はグースネック、-x が後ろ、y が左舷、z が上）→ 艇の座標"""
    q = np.asarray(q, float)
    return GOOSE + BOOM_M @ q


boom = Mesh('Boom')                      # ブームの座標で作って、最後に艇の座標へ移す
BOOM_LEN = 2.650 + 0.075 - 0.030
BAND_X = -(2.650 - 0.030)                # 計測の黒い帯（マストの後ろ面から 2650）
boom.tube([(-0.005, 0, 0), (-BOOM_LEN, 0, 0)], 0.034, 'alu', sides=14, up=(0, 0, 1), squash=0.62)
boom.tube([(0.004, 0, 0), (-0.006, 0, 0)], 0.035, 'black', sides=14, up=(0, 0, 1), squash=0.62)
boom.tube([(-BOOM_LEN, 0, 0), (-BOOM_LEN - 0.012, 0, 0)], [0.035, 0.03], 'black', sides=14, up=(0, 0, 1), squash=0.62)
boom.tube([(BAND_X - 0.006, 0, 0), (BAND_X + 0.006, 0, 0)], 0.0352, 'black', sides=14, up=(0, 0, 1), squash=0.62, caps=False)
boom.box((0.014, 0, 0), (0.03, 0.012, 0.03), 'steel')   # グースネックの金具

# =====================================================================
# 帆（メインは表と裏を別の面にして、それぞれの絵を貼る。ジブは1枚）
# =====================================================================
def camber_line(u, p):
    """帆のふくらみの形（0〜1）。p: いちばん深い位置"""
    return (2 * p * u - u * u) / (p * p) if u < p else ((1 - 2 * p) + 2 * p * u - u * u) / ((1 - p) ** 2)


MAIN_TWIST = math.radians(7.0)           # 上へ行くほどリーチが風下へ開く


def main_camber(v):
    return float(np.interp(v, [0, 0.08, 0.3, 0.6, 0.85, 1.0], [0.028, 0.055, 0.095, 0.105, 0.085, 0.05]))


def main_point(u, v):
    h = H_LOW + L.LUFF * v
    lp = M(h, aft=mast_r(h) + 0.004)
    aft, side, _ = rig_frame(BOOM_ANG + MAIN_TWIST * v ** 1.3)
    d = L.BOOM_RISE * (1 - v) ** 2
    row = math.cos(d) * aft + math.sin(d) * M_UP
    cam, w = main_camber(v), L.main_width(v)
    return lp + row * (u * w / (1 + 2.6 * cam * cam)) + side * (cam * w * camber_line(u, 0.42))


J_TACK = np.array(on_deck(4.630, 0.0, 0.050))        # タックの穴は船尾から 4630（規則）
J_TOP = M(H_HOUND - 0.035, aft=-0.040)               # ジブハリヤードがマストに入る所
J_L = (J_TOP - J_TACK) / np.linalg.norm(J_TOP - J_TACK)
J_N0 = np.array([-J_L[2], 0.0, J_L[0]])              # ラフに直角で後ろへ（中心面の中）
J_HEAD = J_TACK + J_L * L.JIB_LUFF
J_PHI0, J_TWIST = math.radians(13.5), math.radians(7.0)


def jib_camber(v):
    return float(np.interp(v, [0, 0.1, 0.4, 0.8, 1.0], [0.045, 0.07, 0.095, 0.08, 0.04]))


def jib_point(u, v):
    x, y = L.jib_flat(u, v)
    xe, ye = L.jib_flat(1.0, v)
    phi = J_PHI0 + J_TWIST * v
    perp = math.cos(phi) * J_N0 + math.sin(phi) * LEEV
    lee = -math.sin(phi) * J_N0 + math.cos(phi) * LEEV
    chord = math.hypot(xe, ye - L.JIB_LUFF * v)
    return J_TACK + J_L * y + perp * x + lee * (jib_camber(v) * chord * camber_line(u, 0.38))


def sail_grid(point, flat, box, nu, nv):
    us, vs = np.linspace(0, 1, nu), np.linspace(0, 1, nv)
    P = np.array([[point(u, v) for v in vs] for u in us])
    x0, y0, w, h = box
    UV = np.array([[((flat(u, v)[0] - x0) / w, (flat(u, v)[1] - y0) / h) for v in vs] for u in us])
    RAW = np.array([[(u, v) for v in vs] for u in us])
    du, dv = np.gradient(P, axis=0), np.gradient(P, axis=1)
    N = np.cross(du, dv)
    ln = np.linalg.norm(N, axis=2, keepdims=True)
    N = np.where(ln > 1e-9, N / np.maximum(ln, 1e-9), 0.0)
    return P, UV, RAW, N


main = Mesh('Main')
_P, _UV, _RAW, _N = sail_grid(main_point, L.main_flat, L.MAIN_TEX, 22, 41)
main.grid(_P + _N * 0.0006, 'sail_main_p', uv=_UV, uv2=_RAW)              # 左舷（風下）から見える面
main.grid(_P - _N * 0.0006, 'sail_main_s', flip=True, uv=_UV, uv2=_RAW)   # 右舷（風上）から見える面
CLEW = main_point(1.0, 0.0)
MAIN_TACK = main_point(0.0, 0.0)

jib = Mesh('Jib')
_P, _UV, _RAW, _N = sail_grid(jib_point, L.jib_flat, L.JIB_TEX, 15, 29)
jib.grid(_P, 'sail_jib', uv=_UV, uv2=_RAW)
J_CLEW = jib_point(1.0, 0.0)
boat.tube([J_HEAD, J_TOP], WIRE, 'steel', sides=5)                         # ジブハリヤードのワイヤー
boat.tube([J_TACK + (0, 0, -0.045), J_TACK], 0.004, 'steel', sides=6)      # タックのシャックル

# =====================================================================
# シート（ロープ）と滑車・クリート
# =====================================================================
R_MAIN, R_JIB, R_CTRL = 0.0045, 0.0040, 0.0030     # ロープの半径（メインシート・ジブシート・調整用）


def unit(v):
    v = np.asarray(v, float)
    return v / np.linalg.norm(v)


ROPE_CHECK = []   # 点検するロープ: (名前, 中心線（艇の座標）, 半径, 材質, [(点, 半径)] ＝ ロープが通ってよい所（手・滑車・クリート）)


def rope(mesh, pts, r, mat, n_per=6, sides=6, fine=False):
    """点を通るなめらかなロープ。なめらかにつないだ線は、床に下りる所で床より下へふくらむことがあるので、床（船体の内側の面）の上に押さえる
    （船の外にある点はそのまま）。
    fine=True: 点の間隔がふぞろいでも外へふくらまない線でつなぎ、細かくたどってから、まっすぐな所の点を間引く（壁や縁に沿わせるロープ）"""
    if fine:
        P = G.catmull_c(pts, 0.003)
    else:
        P = np.array(G.catmull(pts, n_per) if len(pts) > 2 else pts, float)
    for q in P:
        if 0.07 < q[0] < L.LOA - 0.05 and abs(q[1]) < L.B(q[0]):
            q[2] = max(q[2], L.floor_z(q[0], q[1]) + r + 0.0015)
            if fine and 0.40 < q[0] < 2.85 and abs(q[1]) >= L.rim_y(q[0]):      # サイドデッキの上でも、面の上に押さえる
                q[2] = max(q[2], L.deck_z(q[0], q[1]) + r + 0.0015)
    if fine:
        P = G.simplify(P, 0.0004)
    mesh.tube(P, r, mat, sides=sides, even=fine)
    return P


def block(mesh, c, axis, r=0.022, t=0.013, mat='black'):
    """滑車（軸 axis のまわりの薄い円柱と、中心の金具）"""
    c = np.asarray(c, float)
    mesh.lathe([(0.0, -t / 2), (r, -t / 2), (r, t / 2), (0.0, t / 2)], c, axis, mat, sides=12)
    mesh.lathe([(0.0, -t / 2 - 0.002), (r * 0.36, -t / 2 - 0.002), (r * 0.36, t / 2 + 0.002), (0.0, t / 2 + 0.002)], c, axis, 'steel', sides=8)


def cleat(mesh, c, fwd, mat='black'):
    """カムクリート（小さな台と2つの爪）。fwd: ロープの通る向き"""
    c = np.asarray(c, float); f = unit((fwd[0], fwd[1], 0.0)); sd = np.array([-f[1], f[0], 0.0])
    Rm = np.column_stack([f, sd, (0, 0, 1)])
    mesh.box(c + (0, 0, 0.004), (0.060, 0.044, 0.008), mat, Rm)
    for sg in (1, -1):
        mesh.lathe([(0.0, 0.0), (0.011, 0.0), (0.011, 0.014), (0.0, 0.014)], c + sd * sg * 0.011 + (0, 0, 0.008), (0, 0, 1), 'rope_red', sides=8)


def floor_pt(x, y, dz=0.0):
    return np.array([x, y, L.floor_z(x, y) + dz])


# ---- メインシート: 車 → ブームの滑車 → 車 → ブームの滑車 → ブーム前寄りの滑車 → ケース上のラチェット → 手元（床） ----
BK_A, BK_B, BK_C = (-1.47, 0, -0.072), (-1.37, 0, -0.072), (-1.22, 0, -0.072)   # ブームの下の滑車（ブームの座標）
CAR = np.array([TRAV_X, CAR_Y, CASE_Z + 0.037])                                # 車の上面
CAR_BLOCK = CAR + (0, 0, 0.034)
RATCH = np.array([1.765, 0.0, CASE_Z + 0.062])                                 # ラチェット（ケースの上、トラベラーのすぐ前）
boat.box((RATCH[0], 0, CASE_Z + 0.003), (0.080, 0.062, 0.006), 'alu')
boat.tube([(RATCH[0], 0, CASE_Z + 0.006), (RATCH[0], 0, RATCH[2] - 0.028)], 0.008, 'steel', sides=8)


def swivel(mesh, h):
    """ラチェットの滑車と、クリートの腕（台の上で回り、手元のロープが出ていく向き h を向く）。戻り値: ロープが滑車を出る点, クリートを通る点"""
    h = unit((h[0], h[1], 0.0)); sd = np.array([-h[1], h[0], 0.0])
    block(mesh, RATCH, -sd - h * 0.25, r=0.029, t=0.018)
    mesh.tube([RATCH + h * 0.03 + (0, 0, -0.02), RATCH + h * 0.085 + (0, 0, 0.012)], 0.006, 'black', sides=6)   # クリートの腕
    cleat(mesh, RATCH + h * 0.095 + (0, 0, 0.010), h)
    return RATCH + h * 0.026 + (0, 0, 0.016), RATCH + h * 0.100 + (0, 0, 0.022)


block(boat, CAR_BLOCK, (1, 0, 0), r=0.024, t=0.026)
boat.tube([CAR, CAR_BLOCK], 0.006, 'steel', sides=6)

boomfit = Mesh('boomfit')                 # ブームと一緒に回るもの（艇の座標で作る）
for q in (BK_A, BK_B, BK_C):
    block(boomfit, boom_pt(q), B_SIDE, r=0.022, t=0.014)
    boomfit.tube([boom_pt((q[0], 0, -0.030)), boom_pt((q[0], 0, -0.052))], 0.0045, 'steel', sides=6)
sheet = Mesh('Mainsheet')                 # ブームが動くと伸び縮みする部分（4本）
_pa, _pb, _pc = boom_pt(BK_A) - B_UP * 0.020, boom_pt(BK_B) - B_UP * 0.020, boom_pt(BK_C) - B_UP * 0.020
SHEET_PARTS = [(CAR + (0.030, 0.0, 0.006), _pa + (-0.008, 0, 0)), (CAR_BLOCK + (-0.012, 0.007, 0.018), _pa + (0.008, 0, 0)),
               (CAR_BLOCK + (0.012, -0.007, 0.018), _pb), (RATCH + (0.020, 0, 0.022), _pc)]
for a, b in SHEET_PARTS:
    sheet.tube([a, b], R_MAIN, 'rope_blue', sides=6)
rope(boomfit, [boom_pt((BK_B[0] + 0.02, 0, -0.052)), boom_pt((BK_C[0] - 0.02, 0, -0.052))], R_MAIN, 'rope_blue')
# 手元の側: 余りは床の上で輪になる（コイル）。ラチェットからコイルまでは、乗員がいないときはトラベラーをまたいで床へ下りる
# （乗員がいるときは、スキッパーの手を通る。下の「乗員」の所で作る）
_cx, _cy = 1.16, 0.0
COIL = []
for k in range(41):                       # 床の上のコイル（2巻き半、2本のフットベルトの間）
    a = math.radians(-25 + 900 * k / 40); rr = 0.118 - 0.020 * k / 40
    COIL.append(floor_pt(_cx + rr * 1.25 * math.cos(a), _cy + rr * math.sin(a) * LEE, 0.006 + 0.0075 * (k // 16)))
ROPE_CHECK.append(('メインシートのコイル', rope(boat, COIL, R_MAIN, 'rope_blue', n_per=3), R_MAIN, 'rope_blue', []))
_o1, _o2 = swivel(idle, (-1, 0))
_wm, _om = -LEE, R_MAIN + 0.002            # 風上の側へ、面から少し浮かせて
_tx = TRAV_X - 0.0575                     # トラベラーの台の後ろの縁
_p = rope(idle, [_o1, _o2, (_o2[0] - 0.012, 0.012 * _wm, _o2[2] - 0.006), (TRAV_X, 0.040 * _wm, CASE_Z + 0.044),      # クリートを出て、レールの上を越える
                 (TRAV_X - 0.022, 0.056 * _wm, CASE_Z + 0.031), (TRAV_X - 0.044, 0.072 * _wm, CASE_Z + _om + 0.001), (_tx + 0.005, 0.085 * _wm, CASE_Z + _om),   # 台の上
                 (_tx - 0.0012, 0.089 * _wm, CASE_Z - 0.003 + _om * 0.7), (_tx - _om, 0.093 * _wm, CASE_Z - 0.014),   # 台の後ろの角を回る
                 (_tx - _om - 0.002, 0.098 * _wm, CASE_Z - 0.055), (1.552, 0.102 * _wm, 0.270),                         # 台の後ろをたれる
                 floor_pt(1.500, 0.096 * _wm, 0.030), floor_pt(1.430, 0.075 * _wm, 0.006), floor_pt(1.340, 0.050 * _wm, 0.006)] + COIL[:2],
          R_MAIN, 'rope_blue', fine=True)
ROPE_CHECK.append(('メインシートの手元（艇だけ）', _p, R_MAIN, 'rope_blue', [(RATCH, 0.13)]))

# ---- バング（ブームを下へ引く）: ブームの 570mm の所 → マストの足元 ----
V_TOP, V_BOT = boom_pt((-0.570, 0, -0.036)), M(0.115, aft=0.050)
_vd = unit(V_BOT - V_TOP)
_v1, _v2 = V_TOP + _vd * 0.16, V_BOT - _vd * 0.10
_vs = unit(np.cross(_vd, PORT))
boomfit.box(boom_pt((-0.570, 0, -0.040)), (0.05, 0.014, 0.022), 'steel', BOOM_M)
boomfit.tube([V_TOP, _v1], 0.0028, 'steel', sides=5)
block(boomfit, _v1, PORT, r=0.019, t=0.012); block(boomfit, _v2, PORT, r=0.019, t=0.012)
boomfit.tube([_v2, V_BOT], 0.0035, 'steel', sides=5)
for o in (-0.012, 0.0, 0.012):
    boomfit.tube([_v1 + _vs * o + _vd * 0.012, _v2 + _vs * o - _vd * 0.012], R_CTRL, 'rope_green', sides=5)
CASE_F = np.array([2.800, 0.0, CASE_Z])  # ケースのふたの前の端（調整用のクリートを置く）
cleat(boat, CASE_F + (0, 0.030, 0.0), (-1, 0, 0)); cleat(boat, CASE_F + (0, -0.030, 0.0), (-1, 0, 0))
rope(boat, [_v2 + _vd * 0.012 + (0, 0.004 * LEE, 0), (2.93, 0.022 * LEE, 0.30), CASE_F + (0.05, 0.030 * LEE, 0.012), CASE_F + (-0.03, 0.030 * LEE, 0.014),
            CASE_F + (-0.10, 0.045 * LEE, 0.006), (2.62, 0.09 * LEE, 0.30), floor_pt(2.58, 0.15 * LEE, 0.006), floor_pt(2.50, 0.21 * LEE, 0.005)], R_CTRL, 'rope_green', n_per=4)

# ---- カニンガム（ラフを下へ引く）: 帆の鳩目 → マストの横を通って足元 → ケースのクリート ----
_eye = main_point(0.017, 0.19 / L.LUFF)
_w = -LEE                                 # 風上の側
rope(boat, [_eye + (0, 0.004 * _w, 0), M(H_LOW - 0.10, aft=0.030, side=0.038 * _w), M(0.62, aft=0.0, side=0.036 * _w), M(0.20, aft=0.020, side=0.036 * _w),
            M(0.125, aft=0.055, side=0.030 * _w), (2.93, 0.026 * _w, 0.305), CASE_F + (0.05, 0.030 * _w, 0.012), CASE_F + (-0.03, 0.030 * _w, 0.014),
            CASE_F + (-0.10, 0.045 * _w, 0.006), (2.62, 0.09 * _w, 0.30), floor_pt(2.58, 0.15 * _w, 0.006), floor_pt(2.49, 0.20 * _w, 0.005)], R_CTRL, 'rope_red', n_per=4)
block(boat, M(0.125, aft=0.058, side=0.030 * _w), PORT, r=0.015, t=0.010)

# ---- アウトホール（クリューを後ろへ引く）と、クリューをブームに留める帯 ----
_cl = np.linalg.solve(BOOM_M, CLEW - GOOSE)      # クリューの位置（ブームの座標）
_ring = [boom_pt((_cl[0], 0.030 * math.sin(a), 0.043 * math.cos(a))) for a in np.linspace(0, 2 * math.pi, 14)[:-1]]
boomfit.tube(_ring, 0.0045, 'strap', sides=5, closed=True)
boomfit.tube([CLEW + B_ALONG * 0.012, boom_pt((-BOOM_LEN + 0.012, 0, 0.040))], 0.0025, 'rope_white', sides=5)

# ---- ジブシート（1本のロープの両端がクリューに付く）: 風下の側は張り、風上の側はマストの前を回ってたるむ ----
def lead(sg):
    x = 2.500
    return np.array([x, sg * 0.505, L.deck_z(x, 0.505) + 0.026])


def jib_cleat(sg):
    x = 2.345
    return np.array([x, sg * 0.505, L.deck_z(x, 0.505) + 0.002])


for sg in (1, -1):
    block(boat, lead(sg), (0.3, sg * 1.0, 0.25), r=0.021, t=0.014)
    boat.box(lead(sg) + (0, 0, -0.021), (0.046, 0.026, 0.010), 'steel')
    cleat(boat, jib_cleat(sg), (-1, 0, 0))
_slab_z = PART_Z1 + 0.0045


def wall_rope(x, fr, off=R_JIB + 0.002):
    """サイドタンクの内側の壁（縁の丸み → 壁 → 床との丸み）の面の上に置く点（左舷の側）。fr: 縁（0）から床の際（1）までの道のりの割合, off: 面から離す距離"""
    wp = np.array(wall_profile('side', x, (x, L.rim_y(x)), (0.0, -1.0)))[:, 1:]
    wp = G.resample(wp, 60)
    t = np.gradient(wp, axis=0)[int(round(fr * 59))]; t /= np.linalg.norm(t)
    q = wp[int(round(fr * 59))] + np.array([t[1], -t[0]]) * off
    return np.array([x, q[0], q[1]])


def wall_foot(x):
    """サイドタンクの壁が床に下りきる所（床との丸みの終わり）の、中心線からの距離"""
    return float(wall_profile('side', x, (x, L.rim_y(x)), (0.0, -1.0))[-1][1])


# 縁の丸みは道のりの 0〜0.16、床との丸みは 0.88〜1。丸みの所は点を細かく置く
WALL_FR = (0.0, 0.04, 0.08, 0.12, 0.16, 0.25, 0.40, 0.55, 0.70, 0.82, 0.885, 0.92, 0.95, 0.98, 1.0)


def wall_run(x0, x1, off, frs=WALL_FR):
    """縁の上（道のり 0）から床の際（1）まで、壁の面に沿って下りる点の列（左舷の側）。前後の位置は x0 から x1 へ移る"""
    return [wall_rope(x0 + (x1 - x0) * f, f, off) for f in frs]


def jib_wall(sg):
    """ジブシートが、クリートの後ろから縁の丸みを越え、壁に沿って床の際まで下りる点の列（上から下へ）。sg: 舷"""
    return [q * (1, sg, 1) for q in wall_run(2.285, 2.160, R_JIB + 0.002)]


# 下の点は「y が正＝風下」で書き、最後に実際の舷へ移す
_cl = J_CLEW * (1, LEE, 1)
JS_A = [_cl + (0.0, 0.0, -0.012), lead(1) + (0.014, -0.004, 0.012), lead(1) + (-0.016, 0.0, 0.004), jib_cleat(1) + (0.030, 0, 0.016), jib_cleat(1) + (-0.030, 0, 0.016)]
JS_C = [jib_cleat(-1) + (-0.030, 0, 0.016), jib_cleat(-1) + (0.030, 0, 0.016), lead(-1) + (-0.016, 0.0, 0.004), lead(-1) + (0.014, 0.004, 0.012),
        (2.800, -0.380, 0.660), (3.020, -0.215, _slab_z + 0.004), (3.165, -0.085, _slab_z + 0.0005), (3.226, 0.0, _slab_z), (3.180, 0.085, _slab_z + 0.0005),
        (3.060, 0.220, _slab_z + 0.010), (2.900, 0.330, 0.745), _cl + (0.012, 0.0, -0.006)]
# クリートとクリートのあいだ（乗員がいないとき）: 風下の壁を下り、床からケースをまたいで、風上の壁を上る
_oj = R_JIB + 0.002                      # 面から浮かせる距離
JS_UP = jib_wall(-1)[::-1]               # 床の際から、風上のクリートの後ろへ上る点の列（乗員がいるときも同じ）
_capy = 0.055                            # ケースのふたの幅の半分


def _over_case(x, sg):
    """床からケースの横を上り、ふたの角を回って、ふたのまん中まで（sg: 上る側の舷。「y が正＝風下」の座標）"""
    return [floor_pt(x + 0.006, sg * 0.130, 0.006), floor_pt(x + 0.003, sg * 0.090, 0.014), (x + 0.002, sg * (_capy + _oj + 0.008), 0.200),
            (x + 0.001, sg * (_capy + _oj + 0.002), 0.300), (x, sg * (_capy + _oj), CASE_Z - 0.024), (x, sg * (_capy + _oj), CASE_Z - 0.010),
            (x, sg * (_capy - 0.003 + _oj * 0.707), CASE_Z - 0.003 + _oj * 0.707), (x, sg * (_capy - 0.014), CASE_Z + _oj), (x, sg * 0.022, CASE_Z + _oj)]


JS_B = ([JS_A[-1], JS_A[-1] + (-0.015, -0.002, -0.006)] + jib_wall(1) + [floor_pt(2.146, wall_foot(2.15) - 0.032, 0.006), floor_pt(2.128, 0.215, 0.006)]
        + _over_case(2.108, 1) + _over_case(2.108, -1)[::-1]
        + [floor_pt(2.128, -0.215, 0.006), floor_pt(2.146, -(wall_foot(2.15) - 0.032), 0.006)] + JS_UP + [JS_C[0] + (-0.015, 0.002, -0.006), JS_C[0]])
_lw = lambda pts: [np.asarray(q, float) * (1, LEE, 1) for q in pts]
_jfree = [(q * (1, LEE, 1), d) for q, d in ((lead(1), 0.05), (lead(-1), 0.05), (jib_cleat(1), 0.06), (jib_cleat(-1), 0.06), (_cl, 0.03))]
for _nm, _ms, _pts, _fn in (('ジブシート（風下・張っている側）', boat, JS_A, False), ('ジブシート（風上・たるむ側）', boat, JS_C, False),
                            ('ジブシート（クリートのあいだ・艇だけ）', idle, JS_B, True)):
    ROPE_CHECK.append((_nm, rope(_ms, _lw(_pts), R_JIB, 'rope_yellow', n_per=4, fine=_fn), R_JIB, 'rope_yellow', _jfree))
boat.tube([J_CLEW + (0.004, 0, -0.012), J_CLEW + (0.004, 0, 0.004)], 0.007, 'steel', sides=6)   # クリューの金具

# ---- フットベルト（足を掛ける帯）: スォートの後ろ → 船尾の坂の手前 ----
def ribbon(mesh, path, width, mat, thick=0.004):
    P = G.resample(G.catmull(path, 6), 26)
    T = np.gradient(P, axis=0); T /= np.linalg.norm(T, axis=1, keepdims=True)
    S = np.cross(T, (0, 0, 1.0)); S /= np.linalg.norm(S, axis=1, keepdims=True)
    U = np.cross(S, T)
    rows = [[q + sd * (width / 2) + up * (thick / 2), q - sd * (width / 2) + up * (thick / 2), q - sd * (width / 2) - up * (thick / 2), q + sd * (width / 2) - up * (thick / 2)]
            for q, sd, up in zip(P, S, U)]
    rows = np.array(rows)
    mesh.grid(rows, mat, close_v=True)
    mesh.poly(rows[0], mat, flip=True); mesh.poly(rows[-1], mat)


for sg in (1, -1):
    ribbon(boat, [(2.305, sg * 0.165, CASE_Z - 0.045), (2.10, sg * 0.168, 0.305), (1.60, sg * 0.170, 0.245), (1.10, sg * 0.165, 0.215),
                  floor_pt(0.80, sg * 0.150, 0.045), floor_pt(0.70, sg * 0.145, 0.008)], 0.046, 'strap')
    boat.box((2.300, sg * 0.165, CASE_Z - 0.043), (0.030, 0.060, 0.012), 'steel')
    boat.box(tuple(floor_pt(0.695, sg * 0.145, 0.006)), (0.030, 0.060, 0.010), 'steel')

# ---- 床の水抜き（セルフベイラー） ----
for sg in (1, -1):
    boat.box(tuple(floor_pt(1.93, sg * 0.125, 0.0015)), (0.115, 0.040, 0.004), 'trim')

# =====================================================================
# 乗員（スキッパーとクルーの人形）と、乗員がいるときのロープ・トラピーズ
# =====================================================================
# 人形は特定の人に似せない（形は crew.py）。風上を y の正として作り、最後に実際の舷へ移す（左右が入れかわっても、人形は左右対称なので同じ）。
# スキッパー: 風上のデッキに座って体を外へ出し（ハイクアウト）、後ろの手でエクステンション、前の手でメインシートを持つ。
# クルー: 風上のガンネルに立ち、体をまっすぐ伸ばしてトラピーズに出る。両手でジブシートを持つ。
import crew as CR            # noqa: E402

W = -LEE                                  # 風上の舷（y の符号）
wc = lambda q: np.asarray(q, float) * (1, W, 1)     # 艇の座標 ⇄ 風上を y の正とする座標（同じ式で行き来できる）
crewm = Mesh('Crew')
_rad = math.radians
_X, _Z = np.array([1.0, 0, 0]), np.array([0, 0, 1.0])

# ---- スキッパー ----
S_H = 1.72 / 1.75
EXT_HOLD = EXT_LEN + 0.045                # 握る所（エクステンションの先の黒い握り）の、継ぎ目からの距離
_tp, _tc = (0, math.sin(_rad(26)), math.cos(_rad(26))), (0, math.sin(_rad(42)), math.cos(_rad(42)))            # 骨盤は 26°、胸は 42° 外へ倒す
_fp, _fc = (math.sin(_rad(15)), -math.cos(_rad(15)), 0), (math.sin(_rad(38)), -math.cos(_rad(38)), 0)          # 体は船の中を向き、胸は船首の側へひねる


def helm_frame(hx):
    P = np.array([hx, L.B(hx) - 0.020, L.deck_z(hx, L.B(hx) - 0.05) + 0.095 * S_H])       # 腰はガンネルの上
    F = CR.frame(S_H, P, _tp, _tc, _fp, _fc)
    return F, F['C'] + F['fc'] * 0.27 * S_H - F['tc'] * 0.20 * S_H - F['lc'] * 0.04 * S_H    # 胸の前（エクステンションを握る所）


HX = 1.85
for _ in range(8):                        # 握る所がちょうど握りの位置に来るよう、座る位置を前後に動かす
    HF, HAND_EXT = helm_frame(HX)
    _d = float(np.linalg.norm(HAND_EXT - EXT_J))
    HX += (EXT_HOLD - _d) * _d / (HAND_EXT[0] - EXT_J[0])
HF, HAND_EXT = helm_frame(HX)
HAND_SHEET = HF['C'] + HF['fc'] * 0.30 * S_H - HF['tc'] * 0.30 * S_H + HF['lc'] * 0.11 * S_H      # お腹の前（メインシートを持つ所）
H = CR.figure(crewm, S_H, HF['P'], _tp, _tc, _fp, _fc,
              head_up=CR.unit(HF['tc'] * 0.45 + _Z * 0.55), head_front=(0.9, -0.42, 0.05),
              ankles=[(HX + 0.135, 0.265, 0.300), (HX - 0.105, 0.265, 0.275)],              # 足の甲をフットベルトの下に掛ける
              knee_hints=[(0.3, 0, 1), (-0.3, 0, 1)], toes=[(0.10, -0.90, -0.42), (-0.08, -0.90, -0.42)],
              hands=[HAND_SHEET, HAND_EXT], elbow_hints=[(0.6, 0.3, -0.7), (-0.5, 0.2, -0.8)])

# ---- クルー ----
S_C = 1.80 / 1.75
_al = _rad(16)                            # 体はデッキの面から 16° 上
C_D, C_UP = np.array([0.0, math.cos(_al), math.sin(_al)]), np.array([0.0, -math.sin(_al), math.cos(_al)])   # 足から頭への向きと、それに直角で上の向き
_rail = lambda x: np.array([x, L.B(x) + 0.012, L.ZS(x) + 0.006])                # 足の裏が当たるガンネルの角
C_FEET = [_rail(2.745), _rail(2.385)]                                            # 前の足はシュラウドのすぐ後ろ
C_P = (C_FEET[0] + C_FEET[1]) / 2 + C_D * (CR.ANKLE + 0.812) * S_C
_cfp, _cfc = C_UP * math.cos(_rad(18)) + _X * math.sin(_rad(18)), C_UP * math.cos(_rad(30)) + _X * math.sin(_rad(30))   # 体の前は上。胸は船首の側へひねる
_ctc = CR.unit(C_D + C_UP * 0.14)                                                # 上体を少し起こす
CF = CR.frame(S_C, C_P, C_D, _ctc, _cfp, _cfc)
# トラピーズ: マストの上（規則の高さ）から、ハーネスの金具へ。握りは金具から 0.26m 上にぶら下がる
TRAP_TOP = wc(M(H_TRAP, side=W * 0.03))
HOOK = CF['P'] + CF['tp'] * 0.035 * S_C + CF['fp'] * 0.178 * S_C
_uw = CR.unit(TRAP_TOP - HOOK)
GRIP = HOOK + _uw * 0.26
# ジブシートは、お腹の前で両手に持つ（前の手 → 後ろの手の順に通る）
HAND_JF = CF['P'] + CF['tp'] * 0.27 * S_C + CF['fp'] * 0.20 * S_C + CF['lp'] * 0.10 * S_C
HAND_JA = CF['P'] + CF['tp'] * 0.16 * S_C + CF['fp'] * 0.19 * S_C - CF['lp'] * 0.13 * S_C
C = CR.figure(crewm, S_C, C_P, C_D, _ctc, _cfp, _cfc,
              head_up=CR.unit(C_D + C_UP * 0.45), head_front=(0.75, -0.25, 0.6),
              ankles=[f + C_D * CR.ANKLE * S_C for f in C_FEET], knee_hints=[CF['fp'] + _X * 0.25, CF['fp'] - _X * 0.25],
              toes=[C_UP * 0.92 + _X * 0.38, C_UP * 0.98 - _X * 0.12],
              hands=[HAND_JF, HAND_JA], elbow_hints=[CF['lp'] - CF['fp'] * 0.5, -CF['lp'] - CF['fp'] * 0.2], harness=True)
# 人形だけの面（このあと作るロープを、体の面にそわせるのに使う）
from mathutils.bvhtree import BVHTree as _BVH      # noqa: E402
from mathutils import Vector as _Vec               # noqa: E402
_body = _BVH.FromPolygons([_Vec(v) for v in crewm.v], [tuple(f) for f in crewm.f])


def on_body(origin, toward, off):
    """origin から toward の向きへ進んで最初に当たる体の面から、off だけ外へ離した点"""
    d = CR.unit(toward)
    loc, nrm, _i, _d = _body.ray_cast(_Vec(origin), _Vec(d))
    assert loc is not None, '体に当たらない: %s → %s' % (origin, d)
    n = np.array(nrm); n = -n if np.dot(n, d) > 0 else n
    return np.array(loc) + n * off


_gx = CR.ortho(_X, _uw)                                                          # 握りの向き（ワイヤーに直角、ほぼ前後）
crewm.tube([TRAP_TOP, GRIP + _uw * 0.05], WIRE, 'steel', sides=5)
crewm.tube([GRIP - _gx * 0.045, GRIP + _gx * 0.045], 0.011, 'black', sides=8)
crewm.tube([GRIP - _gx * 0.035, GRIP + _uw * 0.05, GRIP + _gx * 0.035], 0.003, 'steel', sides=5)
crewm.tube([GRIP, HOOK + _uw * 0.03], 0.004, 'rope_red', sides=5)
crewm.tube([HOOK + (_uw * math.cos(a) + _gx * math.sin(a)) * 0.028 for a in np.linspace(0, 2 * math.pi, 13)[:-1]], 0.0035, 'steel', sides=5, closed=True)
crewm.tube([CF['P'] + CF['tp'] * 0.035 * S_C + CF['fp'] * 0.138 * S_C, HOOK - _uw * 0.012, HOOK - _uw * 0.026 + CF['fp'] * 0.010], 0.0045, 'steel', sides=6)   # 金具（フック）
crewm.tube([HOOK - _uw * 0.028, wc(TRAP_FOOT(W))], 0.003, 'black', sides=5)       # ゴムひも（使っているあいだは伸びる）

# ---- メインシートの手元: ラチェット → クリート → スキッパーの前の手 → 手からデッキへたれる → 縁を越えて壁を下りる → 床の壁ぎわを後ろへ → コイル ----
_hs = H['hand'][0]
_o1, _o2 = swivel(crewm, (_hs[0] - RATCH[0], _hs[1] - RATCH[1]))
_om = R_MAIN + 0.002
_dk = lambda x, y: np.array(on_deck(x, y, _om))
_mx = _hs[0] + 0.012                      # 手の真下より少し前（腿に当たらない所）
_p = rope(crewm, [_o1, _o2, _hs + CR.unit(_o2 - _hs) * 0.025, _hs + (0.008, -0.006, -0.040), (_mx, _hs[1] - 0.012, _hs[2] - 0.130),
                  (_mx, _hs[1] - 0.016, L.deck_z(_mx, _hs[1]) + 0.110), (_mx, _hs[1] - 0.026, L.deck_z(_mx, _hs[1]) + 0.040),      # 手からまっすぐたれて
                  _dk(_mx - 0.002, _hs[1] - 0.060), _dk(_mx - 0.008, _hs[1] - 0.130), _dk(2.118, L.rim_y(2.118) + 0.060)]            # デッキの上を内へ
          + wall_run(2.115, 2.100, _om)                                                                                          # 縁を越え、壁を下りる（ひざのすぐ前）
          + [floor_pt(2.085, wall_foot(2.09) - 0.030, 0.006), floor_pt(2.020, 0.288, 0.006), floor_pt(1.900, 0.284, 0.006), floor_pt(1.770, 0.284, 0.006),
             floor_pt(1.650, 0.268, 0.006), floor_pt(1.550, 0.225, 0.006), floor_pt(1.455, 0.150, 0.006), floor_pt(1.385, 0.085, 0.006)]
          + [wc(q) for q in COIL[:2]], R_MAIN, 'rope_blue', fine=True)
ROPE_CHECK.append(('メインシートの手元（乗員）', [wc(q) for q in _p], R_MAIN, 'rope_blue', [(wc(_hs), 0.075), (RATCH, 0.13)]))

# ---- ジブシートの、クリートとクリートのあいだ ----
# 風下のクリート → 艇を横切り、クルーの両ひざのあいだを通って前の手 → 後ろの手 → 余りはお腹の上から腿のあいだへ落ち、
# ガンネルまでたれる → デッキを横切り、壁を下りて床 → 床の壁ぎわを後ろへ → 風上の壁を上ってクリート
_hf, _hj = C['hand'][0], C['hand'][1]
_lee = lambda q: np.asarray(q, float) * (1, -1, 1)                               # 「y が正＝風下」で書いた点 → 風上を正とする座標
_cb = lambda l, t, f: CF['P'] + (CF['lp'] * l + CF['tp'] * t + CF['fp'] * f) * S_C   # クルーの骨盤を原点にした点（船首の側, 頭の向き, 体の前）
_c0 = _lee(JS_A[-1])                                                             # 風下のクリートの後ろの端
_w0 = _c0 + (-0.016, 0.040, 0.012)                                               # クリートを出て、風上へ向きを変えた所
_work = G.catenary(_w0, _hf + CR.unit(_c0 - _hf) * 0.030, slack=1.002, n=8)      # 張っている側（ほぼまっすぐ、わずかにたるむ）
_h2 = CR.unit(_hf - _hj)
_bel = lambda l, t, more=0.0: on_body(_cb(l, t, 0.40), -CF['fp'], _oj + more)   # お腹の上の点（体の前から当てる）
_h1, _k1 = C['hip'][1], C['knee'][1]                                             # 後ろの脚の腿
_ta = CR.unit(_k1 - _h1); _tf = CR.ortho(CF['fp'], _ta); _tl = CR.ortho(CF['lp'], _ta)


def _thigh(u, deg, start):
    """後ろの腿の面の上の点。u: 股関節（0）からひざ（1）への位置, deg: 腿の軸のまわりの角度（0 = 体の前, 90 = 両腿のあいだの側）"""
    e = _tf * math.cos(_rad(deg)) + _tl * math.sin(_rad(deg))
    return on_body(_h1 + (_k1 - _h1) * u + e * start, -e, _oj)


_lap = [_hj - _h2 * 0.030 - CF['fp'] * 0.012 * S_C, _cb(-0.112, 0.105, 0.150), _bel(-0.108, 0.060), _bel(-0.108, 0.010), _bel(-0.104, -0.030),   # 後ろの手 → お腹の上（金具の台の後ろ）
        _bel(-0.097, -0.052, 0.003), _bel(-0.085, -0.078), _bel(-0.069, -0.100),                                                       # 帯の縁を越えて、後ろの腿の上へ
        _thigh(0.245, 38, 0.30), _thigh(0.265, 50, 0.14), _thigh(0.285, 62, 0.13), _thigh(0.305, 75, 0.125), _thigh(0.32, 88, 0.12), _thigh(0.335, 102, 0.12)]                            # 腿の内側を回って、両腿のあいだへ落ちる
JX = 2.560                                                                       # 余りがガンネルを越える位置（クルーの両足のあいだ）
_gun = [(JX + dx, L.B(JX) + o, L.ZS(JX) + dz) for dx, o, dz in (                 # ガンネルの縁を越える点（外 → 内）。縁の断面は LIP_P
    (-0.002, 0.0145 + _oj + 0.004, -0.004), (-0.001, 0.01275 + 0.752 * _oj, 0.0025 + 0.659 * _oj), (0.0, 0.008, 0.0050 + _oj), (0.001, -0.001, 0.0052 + _oj),
    (0.002, -0.009, 0.0042 + _oj))]
_hang = G.catenary(_lap[-1], _gun[0], slack=1.085, n=14)[1:-1]                   # 腿のあいだからガンネルまで、重さでたれる
_dj = lambda x, y: np.array(on_deck(x, y, _oj))
_deck = [_dj(JX + 0.004, L.B(JX) - 0.030), _dj(JX + 0.008, L.B(JX) - 0.110), _dj(JX + 0.014, L.B(JX) - 0.220), _dj(JX + 0.019, L.rim_y(JX) + 0.050)]
_fl = lambda x, y: floor_pt(x, y, 0.006)
_p = rope(crewm, [_c0, _c0 + (-0.014, 0.010, 0.003), _w0] + list(_work[1:]) + [(_hf + _hj) / 2 + CF['fp'] * 0.045 * S_C + CF['tp'] * 0.020 * S_C, _hj + _h2 * 0.030]
          + _lap + list(_hang) + _gun + _deck + wall_run(JX + 0.022, JX + 0.030, _oj)
          + [_fl(JX + 0.022, wall_foot(JX + 0.02) - 0.030), _fl(2.510, 0.262), _fl(2.420, 0.238), _fl(2.330, 0.262), _fl(2.245, 0.240), _fl(2.190, 0.222),   # 床の上を後ろへ
             _fl(2.152, 0.226), _fl(2.132, 0.252), _fl(2.136, 0.284)]                                                                  # 向きを変えて壁へ
          + [_lee(q) for q in JS_UP] + [_lee(JS_C[0] + (-0.015, 0.002, -0.006)), _lee(JS_C[0])], R_JIB, 'rope_yellow', fine=True)
ROPE_CHECK.append(('ジブシート（乗員）', [wc(q) for q in _p], R_JIB, 'rope_yellow',
                   [(wc(_hf), 0.075), (wc(_hj), 0.075), (wc(_c0), 0.06), (wc(_lee(JS_C[0])), 0.06)]))
crewm.transform(np.diag([1.0, W, 1.0]))
EXT_HAND = wc(H['hand'][1])               # エクステンションを握る手（艇の座標）

print('CREW スキッパー: 座る位置 x %.3f  握りまで %.3f (目標 %.3f)  前の手→ラチェット %.3f' % (HX, np.linalg.norm(H['hand'][1] - EXT_J), EXT_HOLD, np.linalg.norm(_hs - RATCH)))
for _n, _f, _s in (('スキッパー', H, S_H), ('クルー', C, S_C)):
    print('CREW %s: 腕の伸び 前 %.2f 後 %.2f  脚の伸び 前 %.2f 後 %.2f（1 = いっぱい）  手のずれ 前 %.1fmm 後 %.1fmm' % (
        _n, *[np.linalg.norm(_f['wrist'][k] - _f['shoulder'][k]) / ((CR.UPPER + CR.FORE) * _s) for k in (0, 1)],
        *[np.linalg.norm(_f['ankle'][k] - _f['hip'][k]) / ((CR.THIGH + CR.SHIN) * _s) for k in (0, 1)],
        *[np.linalg.norm(_f['hand'][k] - t) * 1000 for k, t in ((0, HAND_SHEET if _f is H else HAND_JF), (1, HAND_EXT if _f is H else HAND_JA))]))
print('CREW クルー: 腰の高さ %.3f  頭の位置 y %.3f z %.3f  ワイヤーの長さ %.3f' % (C['P'][2], C['head'][1], C['head'][2], np.linalg.norm(TRAP_TOP - HOOK)))
for _n, _f in (('スキッパー', H), ('クルー', C)):
    print('JOINT %s: ' % _n + '  '.join('%s %s' % (k, ' / '.join('(%.3f %.3f %.3f)' % tuple(q) for q in _f[k])) for k in ('hip', 'knee', 'ankle', 'shoulder', 'elbow', 'hand')))
for _k, _nm in ((0, '前'), (1, '後')):   # スキッパーの腿がデッキの縁にめり込んでいないか（縁の真上での、腿の下面とデッキのすき間）
    _a, _b = H['hip'][_k], H['knee'][_k]
    _t = (L.rim_y(_a[0]) - _a[1]) / (_b[1] - _a[1]); _q = _a + (_b - _a) * _t
    print('CREW スキッパーの%sの腿: 縁の上でのすき間 %.1fmm' % (_nm, (_q[2] - (0.088 + (0.058 - 0.088) * _t) * S_H - L.deck_z(_q[0], _q[1])) * 1000))

boom.transform(BOOM_M, GOOSE)
boom.merge(boomfit)
objs = {'Boat': boat.build(MATS), 'Centreboard': cb.build(MATS, origin=CB_PIVOT), 'Rudder': rud.build(MATS, origin=tuple(RUD_AX0))}
objs['Ext'] = ext.build(MATS, origin=tuple(EXT_J))
objs['Idle'] = idle.build(MATS)           # 乗員がいないときだけ見せる（風上のトラピーズ、メインシートの手元、ジブシートのクリートのあいだ）
objs['Crew'] = crewm.build(MATS)          # 乗員がいるときだけ見せる（人形と、人形が持つロープ・トラピーズ）
objs['Mainsheet'] = sheet.build(MATS)
objs['Boom'] = boom.build(MATS, origin=tuple(PIVOT))
objs['Main'] = main.build(MATS, origin=tuple(PIVOT), smooth_angle=180)
objs['Jib'] = jib.build(MATS, origin=tuple(J_TACK), smooth_angle=180)

for _n, _o in objs.items():
    _me = _o.data
    print('PART %-12s 頂点 %6d  三角形 %6d' % (_n, len(_me.vertices), sum(len(p.vertices) - 2 for p in _me.polygons)))
for _m in (boat, cb, rud, ext, idle, crewm, sheet, boom, main, jib):
    print('FIX %-12s 部品 %4d  閉じた部品 %4d  向きを直した面 %5d' % ((_m.name,) + tuple(_m.fixed)))
if '--check' in argv:      # 点検: 閉じた部品の体積が正（＝面の表が外向き）か
    import bmesh
    for _n, _o in objs.items():
        bm = bmesh.new(); bm.from_mesh(_o.data); bm.faces.ensure_lookup_table(); bm.faces.index_update()
        seen = set(); neg = []; nclosed = 0
        for f in bm.faces:
            if f.index in seen:
                continue
            comp = []; stack = [f]; seen.add(f.index)
            while stack:
                g = stack.pop(); comp.append(g)
                for e in g.edges:
                    for h in e.link_faces:
                        if h.index not in seen:
                            seen.add(h.index); stack.append(h)
            if all(len(e.link_faces) == 2 for g in comp for e in g.edges):
                nclosed += 1
                vol = 0.0
                for g in comp:
                    vs = [v.co for v in g.verts]
                    for k in range(1, len(vs) - 1):
                        vol += vs[0].dot(vs[k].cross(vs[k + 1])) / 6.0
                if vol <= 0:
                    c = sum((v.co for g in comp for v in g.verts), comp[0].verts[0].co * 0) / sum(len(g.verts) for g in comp)
                    neg.append((round(vol * 1e6, 3), tuple(round(x, 3) for x in (c + _o.location))))
        print('CHECK %-12s 閉じた部品 %3d  体積が負 %d %s' % (_n, nclosed, len(neg), neg[:8]))
        bm.free()
    # 点検: 薄く浮かせて貼った面（文字・すべり止めの帯）が、下の面にもぐっていないか。面の上の点から下の面までのすき間を測る
    from mathutils.bvhtree import BVHTree
    from mathutils import Vector
    _me = objs['Boat'].data
    _names = [m.name for m in _me.materials]
    _vs = [v.co.copy() for v in _me.vertices]
    for _top, _under in (('text', ('hull',)), ('grip', ('deck', 'nonskid'))):
        _ui = [_names.index(u) for u in _under]; _ti = _names.index(_top)
        _bvh = BVHTree.FromPolygons(_vs, [tuple(p.vertices) for p in _me.polygons if p.material_index in _ui])
        gaps = []
        for p in _me.polygons:
            if p.material_index != _ti:
                continue
            c = [_vs[i] for i in p.vertices]
            for k in range(1, len(c) - 1):
                for u in np.linspace(0, 1, 7):
                    for v in np.linspace(0, 1 - u, 7):
                        q = c[0] + (c[k] - c[0]) * u + (c[k + 1] - c[0]) * v
                        loc, nrm, _i, _d = _bvh.find_nearest(q)      # 下の面のいちばん近い点と、その外向きの法線
                        gaps.append((q - loc).dot(nrm))
        gaps = np.array(gaps) * 1000
        print('CLEAR %-6s 測った点 %6d  すき間 最小 %.2f mm  中央 %.2f mm  0.5mm未満 %d' % (_top, len(gaps), gaps.min(), np.median(gaps), int((gaps < 0.5).sum())))
    # 点検: 船の中の部品（ロープ・金具・台）が、船体の外へ突き抜けていないか。船体の外板（下や横を向いた面）より 2mm 以上外にある頂点を数える
    _hi = _names.index('hull')
    _hb = BVHTree.FromPolygons(_vs, [tuple(p.vertices) for p in _me.polygons if p.material_index == _hi and p.normal.z < 0.2])
    for _pn in ('Boat', 'Idle'):               # Idle = 乗員がいないときだけ見せるロープ
        _pm = objs[_pn].data; _pnames = [m.name for m in _pm.materials]; _pv = [v.co.copy() for v in _pm.vertices]
        _out = {}
        for p in _pm.polygons:
            _nm = _pnames[p.material_index]
            if _nm in ('hull', 'text'):
                continue
            for i in p.vertices:
                loc, nrm, _i, _d = _hb.find_nearest(_pv[i])
                d = (_pv[i] - loc).dot(nrm)
                if d > 0.002:
                    _out.setdefault(_nm, {})[i] = d
        print('POKE %-5s 船体の外へ 2mm 以上出ている頂点: %s' % (_pn, {k: len(v) for k, v in _out.items()} or 'なし'))
        for k, v in _out.items():
            w = sorted(v.items(), key=lambda t: -t[1])[:4]
            print('   %-12s %s' % (k, ['%.1fmm @(%.3f, %.3f, %.3f)' % (d * 1000, *_pv[i]) for i, d in w]))
    # 点検: ロープが、艇や人形の面を突き抜けていないか。ロープの中心線を 2mm きざみでたどり、いちばん近い面までの距離を測る
    # （距離がロープの半径より小さい所 ＝ ロープが面に食い込んでいる所。手や滑車・クリートのまわりと、同じ色のロープどうしは除く）
    def _tree(parts, skip):
        vs, polys, names = [], [], []
        for n in parts:
            o = objs[n]; me = o.data; base = len(vs); mn = [m.name for m in me.materials]
            vs.extend(v.co + o.location for v in me.vertices)
            for p in me.polygons:
                if mn[p.material_index] != skip:
                    polys.append(tuple(base + i for i in p.vertices)); names.append(n + '/' + mn[p.material_index])
        return BVHTree.FromPolygons(vs, polys), names

    for _nm, _P, _r, _mat, _free in ROPE_CHECK:
        _P = np.array(_P, float)
        _Q = [_P[0]]
        for a, b in zip(_P[:-1], _P[1:]):
            n = max(int(np.linalg.norm(b - a) / 0.002), 1)
            _Q.extend(a + (b - a) * (k + 1) / n for k in range(n))
        _Q = [q for q in _Q if not any(np.linalg.norm(q - np.asarray(h, float)) < d for h, d in _free)]
        _with = [('艇', _tree(('Boat', 'Centreboard', 'Rudder', 'Boom', 'Mainsheet'), _mat)), ('帆', _tree(('Main', 'Jib'), _mat))]
        if '乗員' in _nm:
            _with.append(('人形', _tree(('Crew',), _mat)))
        if '艇だけ' in _nm:
            _with.append(('艇だけのときの部品', _tree(('Idle',), _mat)))
        for _tn, (_tr, _mn) in _with:
            hit = [_tr.find_nearest(Vector(q)) for q in _Q]
            D = np.array([h[3] for h in hit]) - _r
            runs = []
            for k in np.nonzero(D < -0.0005)[0]:        # 食い込みが続く区間ごとに、いちばん深い点をひとつ示す
                if runs and k - runs[-1][-1] <= 3:
                    runs[-1].append(k)
                else:
                    runs.append([k])
            best = [min(r_, key=lambda k: D[k]) for r_ in runs]
            print('ROPE %s × %s: 点 %4d（間引き後 %3d）  すき間 最小 %.1fmm  食い込み %d か所 %s' % (
                _nm, _tn, len(D), len(_P), D.min() * 1000, len(runs),
                ['%.1fmm @(%.3f, %.3f, %.3f) %s 長さ %.0fmm' % (D[k] * 1000, *_Q[k], _mn[hit[k][2]], len(r_) * 2) for k, r_ in zip(best, runs)][:8]))

# =====================================================================
# 書き出しと確認用のレンダリング
# =====================================================================
WATERLINE = 0.224        # 浮かんだときの水面の高さ（基準線から）。艇 約120kg＋乗員 約130kg のときの排水量から


def gl(v):
    """艇の座標 (前, 左舷, 上) → glTF / three.js の座標 (前, 上, 右舷)"""
    v = np.asarray(v, float)
    return [round(float(v[0]), 5), round(float(v[2]), 5), round(float(-v[1]), 5)]


if OUT:
    # 動かすための情報（回す中心と軸、メインシートの端）を、部品の「追加情報」として一緒に書き出す。向きはすべて three.js の座標
    _b = objs['Boat']
    _b['lee'] = float(-LEE)                       # 風下の舷（three の z の符号。+1 = 右舷）
    _b['length'] = float(L.LOA)
    _b['waterline'] = float(WATERLINE)
    _b['mast'] = gl(HEEL) + gl(M_UP)              # マストの足元と、マストに沿って上の向き
    _b['boomAngle'] = float(BOOM_ANG)             # この形でのブームの開き（rad）
    for _n in ('Boom', 'Main'):
        objs[_n]['pivot'] = gl(PIVOT); objs[_n]['axis'] = gl(M_UP)
    objs['Jib']['pivot'] = gl(J_TACK); objs['Jib']['axis'] = gl(J_L)
    objs['Rudder']['pivot'] = gl(RUD_AX0); objs['Rudder']['axis'] = gl(T_UP)
    # エクステンション: 継ぎ目（舵と一緒に動く）、この形（デッキに寝かせた姿）での向き、スキッパーが握る手の位置
    objs['Ext']['joint'] = gl(EXT_J); objs['Ext']['rest'] = gl(EXT_DIR); objs['Ext']['hand'] = gl(EXT_HAND)
    objs['Centreboard']['pivot'] = gl(CB_PIVOT); objs['Centreboard']['axis'] = gl(PORT)
    objs['Mainsheet']['parts'] = [x for a, b in SHEET_PARTS for q in (a, b) for x in gl(q)]   # 4本 ×（艇の側の端, ブームの側の端）
    objs['Mainsheet']['radius'] = float(R_MAIN)
    # 水よけの見えないふた: 海の面を船の中（床は水面より低い）に描かないための板。デッキの縁の少し下の高さで、船の内側をふさぐ。
    # 色は描かず、奥行きだけを書く材質にして、艇のあと・海の前に描く（使い方は src/dinghy470.js）
    _lid = Mesh('Mask')
    _lx = np.concatenate([[0.03], np.linspace(0.10, 4.55, 40), [4.64]])
    _lid.grid(np.array([[(x, sg * max(float(L.B(x)) - 0.035, 0.004), float(L.ZS(x)) - 0.02) for sg in (1, -1)] for x in _lx]), 'mask')
    objs['Mask'] = _lid.build(MATS)
    bpy.ops.object.select_all(action='DESELECT')
    for _o in objs.values():
        _o.select_set(True)
    bpy.context.view_layer.objects.active = _b
    os.makedirs(os.path.dirname(os.path.abspath(OUT)), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=OUT, export_format='GLB', use_selection=True, export_apply=True, export_yup=True, export_extras=True,
        export_image_format='NONE', export_materials='EXPORT', export_colors=False, export_texcoords=True, export_normals=True,
        export_tangents=False, export_animations=False, export_skins=False, export_morph=False, export_cameras=False, export_lights=False)
    print('EXPORTED', OUT, os.path.getsize(OUT))
    for _n, _o in objs.items():
        print('MATS %-12s %s' % (_n, ' '.join(m.name for m in _o.data.materials)))

if RENDER and FACING:
    for m in bpy.data.materials:
        nt = m.node_tree; nt.nodes.clear()
        geo = nt.nodes.new('ShaderNodeNewGeometry'); mix = nt.nodes.new('ShaderNodeMixRGB')
        mix.inputs[1].default_value = (0.1, 0.8, 0.2, 1); mix.inputs[2].default_value = (1, 0.05, 0.05, 1)
        em = nt.nodes.new('ShaderNodeEmission'); out = nt.nodes.new('ShaderNodeOutputMaterial')
        nt.links.new(geo.outputs['Backfacing'], mix.inputs[0]); nt.links.new(mix.outputs[0], em.inputs[0]); nt.links.new(em.outputs[0], out.inputs[0])
if RENDER:
    import render as RD
    from mathutils import Vector
    os.makedirs(RENDER, exist_ok=True)
    # 乗員を乗せた姿（--crew）か、艇だけの姿かを選ぶ。乗せるときは、エクステンションをスキッパーの手へ向ける
    objs['Crew' if not CREW else 'Idle'].hide_render = True
    if NOSAILS:
        objs['Main'].hide_render = objs['Jib'].hide_render = True
    if CREW:
        objs['Ext'].rotation_mode = 'QUATERNION'
        objs['Ext'].rotation_quaternion = Vector(EXT_DIR).rotation_difference(Vector(EXT_HAND - EXT_J))
    cam, sun = RD.setup()
    views = {
        'q34': dict(target=(2.3, 0, 0.6), az=140, el=22, dist=7.0, lens=50),
        'all': dict(target=(2.2, 0, 3.1), az=118, el=8, dist=16.5, lens=50),
        'all2': dict(target=(2.2, 0, 3.1), az=62, el=8, dist=16.5, lens=50),
        'stb': dict(target=(2.2, 0, 3.1), az=-115, el=6, dist=16.5, lens=50),
        'stb2': dict(target=(2.2, 0, 3.1), az=-60, el=10, dist=16.5, lens=50),
        'front': dict(target=(2.6, 0, 3.1), az=172, el=5, dist=16.5, lens=50),
        'back': dict(target=(2.0, 0, 3.1), az=3, el=8, dist=16.5, lens=50),
        'sailtop': dict(target=(2.4, 0.3, 4.6), az=100, el=0, dist=6.5, lens=50),
        'aft': dict(target=(1.2, 0, 0.45), az=20, el=32, dist=4.2, lens=40),
        'side': dict(target=(2.35, 0, 0.2), az=90, el=2, dist=11.0, lens=70),
        'bow': dict(target=(3.0, 0, 0.35), az=180, el=4, dist=6.0, lens=70),
        'top': dict(target=(2.35, 0, 0.3), az=90, el=89, dist=9.0, lens=70),
        'cock': dict(target=(2.3, 0, 0.35), az=55, el=38, dist=3.6, lens=35),
        'cock2': dict(target=(1.9, 0, 0.45), az=-40, el=42, dist=3.4, lens=35),
        'rig': dict(target=(2.75, 0.05, 0.75), az=110, el=14, dist=2.6, lens=35),
        'rig2': dict(target=(2.6, 0.0, 0.7), az=-75, el=18, dist=2.8, lens=35),
        'sheet': dict(target=(1.75, 0.1, 0.62), az=75, el=16, dist=2.0, lens=35),
        'bowdeck': dict(target=(3.3, 0, 0.7), az=150, el=40, dist=2.4, lens=35),
        'stern': dict(target=(0.2, 0, 0.42), az=8, el=8, dist=3.0, lens=50),
        'under': dict(target=(2.35, 0, 0.3), az=100, el=-35, dist=8.0, lens=50),
        'under2': dict(target=(2.35, 0, 0.3), az=-70, el=-30, dist=8.0, lens=50),
        'crew1': dict(target=(2.2, 0.9 * W, 0.8), az=180 - 42 * W, el=10, dist=5.2, lens=50),      # 風上の前から（トップページの止まった画面に近い向き）
        'crew2': dict(target=(2.2, 0.9 * W, 0.8), az=180 - 140 * W, el=14, dist=5.2, lens=50),     # 風上の後ろから
        'crew3': dict(target=(2.2, 0.6 * W, 0.8), az=180, el=6, dist=5.5, lens=50),                # 船首の前から
        'crew4': dict(target=(2.2, 0.6 * W, 0.7), az=180 - 90 * W, el=55, dist=5.0, lens=50),      # 風上の上から
        'helm1': dict(target=(1.9, 0.5 * W, 0.7), az=180 + 55 * W, el=22, dist=2.6, lens=35),      # 風下の前から、スキッパーの手元と足元
        'helm2': dict(target=(1.9, 0.6 * W, 0.8), az=180 - 150 * W, el=25, dist=2.4, lens=35),     # 風上の後ろから
        'helm3': dict(target=(1.95, 0.25 * W, 0.35), az=180 + 80 * W, el=38, dist=2.3, lens=35),    # 風下の上から、スキッパーの足元とロープ（--nosails で）
        'helm4': dict(target=(1.9, 0.3 * W, 0.4), az=180 + 150 * W, el=30, dist=2.2, lens=35),     # 風下の後ろの上から
        'wall': dict(target=(2.2, 0.35 * W, 0.4), az=180 + 100 * W, el=30, dist=1.3, lens=35),     # 風上のタンクの壁（ジブシートの上り下り）
        'wall2': dict(target=(2.2, -0.35 * W, 0.4), az=180 - 100 * W, el=30, dist=1.3, lens=35),   # 風下のタンクの壁
        'crew5': dict(target=(2.55, 1.6 * W, 0.95), az=180 - 60 * W, el=30, dist=2.3, lens=35),    # クルーの手元
        'lap': dict(target=(2.55, 1.45 * W, 0.85), az=180 - 25 * W, el=40, dist=1.6, lens=35),      # クルーのお腹と腿（ジブシートの余りの通り道）を船首の側から
        'lap2': dict(target=(2.55, 1.45 * W, 0.85), az=180 - 120 * W, el=35, dist=1.6, lens=35),    # 同じ所を風上の後ろから
        'gun': dict(target=(2.48, 0.66 * W, 0.50), az=180 - 55 * W, el=52, dist=1.5, lens=35),      # 余りがガンネルを越えてデッキを横切る所（風上の前の上から。--nosails で）
        'trav': dict(target=(1.62, 0.06 * W, 0.38), az=180 - 140 * W, el=35, dist=0.9, lens=35),    # トラベラーの台を越えるメインシートの手元（艇だけのとき）
        'case': dict(target=(2.11, 0, 0.3), az=10, el=45, dist=1.1, lens=35),                       # ケースをまたぐジブシート（艇だけのとき）
        'dbg4': dict(target=(0.02, 0.60, 0.575), az=6, el=6, dist=0.45, lens=50),
        'dbg5': dict(target=(2.76, 0.02, 0.39), az=55, el=38, dist=0.32, lens=50),
        'dbg1': dict(target=(0.05, 0.38, 0.6), az=40, el=40, dist=0.6, lens=50),
        'dbg3': dict(target=(0.0, 0.3, 0.55), az=150, el=35, dist=0.7, lens=40),
        'dbg2': dict(target=(3.2, 0.3, 0.6), az=60, el=40, dist=1.2, lens=50),
    }
    for name, v in views.items():
        if VIEWS and name not in VIEWS:
            continue
        RD.shoot(cam, os.path.join(RENDER, name + '.png'), sun=sun, **v)
        print('RENDERED', name)
