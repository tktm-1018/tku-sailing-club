# 形を組み立てるための道具（点の格子・筒・押し出しなど）。Blender の中で使う。
import math
import numpy as np
import bpy
import bmesh
from mathutils import Vector
from mathutils.geometry import tessellate_polygon


class Mesh:
    """点と面をためて、最後に Blender のメッシュにする。面ごとに材質名を持つ。"""

    def __init__(self, name):
        self.name = name
        self.v = []      # [(x, y, z)]
        self.f = []      # [(i, j, k[, l])]
        self.m = []      # 面ごとの材質名
        self.uv = {}     # 面番号 → [(u, v)...]（必要な面だけ）
        self.uv2 = {}    # 2つ目のUV（帆を動かすときに使う、ラフ→リーチ・下→上の 0〜1）

    def add_verts(self, pts):
        base = len(self.v)
        self.v.extend(tuple(float(c) for c in p) for p in pts)
        return base

    def grid(self, P, mat, flip=False, close_u=False, close_v=False, uv=None, uv2=None):
        """P: (nu, nv, 3) の点の格子を四角形で張る。uv, uv2: (nu, nv, 2) を渡すとUVも付く"""
        P = np.asarray(P, float)
        nu, nv = P.shape[:2]
        base = self.add_verts(P.reshape(-1, 3))
        for i in range(nu - (0 if close_u else 1)):
            i2 = (i + 1) % nu
            for j in range(nv - (0 if close_v else 1)):
                j2 = (j + 1) % nv
                a, b, c, d = base + i * nv + j, base + i2 * nv + j, base + i2 * nv + j2, base + i * nv + j2
                q = (a, d, c, b) if flip else (a, b, c, d)
                ids = [(i, j), (i2, j), (i2, j2), (i, j2)]
                if flip:
                    ids = [ids[0], ids[3], ids[2], ids[1]]
                if uv is not None:
                    self.uv[len(self.f)] = [tuple(uv[x][y]) for x, y in ids]
                if uv2 is not None:
                    self.uv2[len(self.f)] = [tuple(uv2[x][y]) for x, y in ids]
                self.f.append(q); self.m.append(mat)
        return base

    def poly(self, outer, mat, holes=(), flip=False):
        """平らな多角形（穴あり可）を三角形に分けて張る"""
        loops = [[Vector(p) for p in outer]] + [[Vector(p) for p in h] for h in holes]
        flat = [p for lp in loops for p in lp]
        base = self.add_verts(flat)
        for t in tessellate_polygon(loops):
            t = tuple(base + i for i in t)
            self.f.append(t[::-1] if flip else t); self.m.append(mat)
        return base

    def strip(self, A, B, mat, flip=False, close=False):
        """2本の点列 A, B（同じ点数）の間を帯で張る"""
        return self.grid(np.stack([np.asarray(A, float), np.asarray(B, float)], 0), mat, flip=flip, close_v=close)

    def tube(self, path, r, mat, sides=6, caps=True, closed=False, up=(0, 0, 1), squash=1.0, even=False):
        """点列に沿った筒（ロープ・ワイヤー・パイプ）。r は数か点ごとの配列。squash: 断面の2本目の軸の比。
        even=True: 点の間隔がふぞろいでも、輪を折れ目の二等分の向きに置く（間引いた点列のとき）"""
        P = np.asarray(path, float)
        n = len(P)
        r = np.broadcast_to(np.asarray(r, float), (n,))
        T = np.gradient(P, axis=0)
        if even and not closed and n > 2:
            D = np.diff(P, axis=0); D /= np.maximum(np.linalg.norm(D, axis=1, keepdims=True), 1e-12)
            T = np.vstack([D[:1], D[:-1] + D[1:], D[-1:]])
        if closed:
            T[0] = P[1] - P[-1]; T[-1] = P[0] - P[-2]
        T /= np.maximum(np.linalg.norm(T, axis=1, keepdims=True), 1e-12)
        # ねじれの少ない枠（前の枠を次の接線へ回していく）
        u0 = np.asarray(up, float)
        if abs(np.dot(u0, T[0])) > 0.95:
            u0 = np.array([1.0, 0, 0]) if abs(T[0][0]) < 0.9 else np.array([0, 1.0, 0])
        N = np.zeros_like(P); N[0] = u0 - np.dot(u0, T[0]) * T[0]; N[0] /= np.linalg.norm(N[0])
        for i in range(1, n):
            v = N[i - 1] - np.dot(N[i - 1], T[i]) * T[i]
            ln = np.linalg.norm(v)
            N[i] = v / ln if ln > 1e-9 else N[i - 1]
        Bn = np.cross(T, N)
        ang = np.linspace(0, 2 * math.pi, sides, endpoint=False)
        ring = (np.cos(ang)[None, :, None] * N[:, None, :] + squash * np.sin(ang)[None, :, None] * Bn[:, None, :]) * r[:, None, None]
        G = P[:, None, :] + ring
        base = self.grid(G, mat, close_v=True, close_u=closed, flip=True)
        if caps and not closed:
            self.f.append(tuple(base + j for j in range(sides))); self.m.append(mat)
            self.f.append(tuple(base + (n - 1) * sides + j for j in reversed(range(sides)))); self.m.append(mat)
        return base

    def extrude(self, outline, z0, z1, mat, holes=(), axis=2, cap0=True, cap1=True):
        """平面の輪郭（2次元の点列、反時計回り）を axis の向きに z0→z1 まで押し出す"""
        def lift(p, z):
            q = [0.0, 0.0, 0.0]
            a, b = [i for i in range(3) if i != axis]
            q[a], q[b], q[axis] = p[0], p[1], z
            return q
        for lp, inner in [(outline, False)] + [(h, True) for h in holes]:
            A = [lift(p, z0) for p in lp]; B = [lift(p, z1) for p in lp]
            self.strip(A, B, mat, close=True, flip=(inner != (axis == 1)))
        if cap1:
            self.poly([lift(p, z1) for p in outline], mat, [[lift(p, z1) for p in h] for h in holes], flip=(axis == 1))
        if cap0:
            self.poly([lift(p, z0) for p in outline], mat, [[lift(p, z0) for p in h] for h in holes], flip=(axis != 1))

    def slab(self, outline, z0, z1, mat, holes=(), bevel=0.004, bottom=True):
        """輪郭（反時計回り）を上へ押し出した板。上の角を少し落とす"""
        O = np.asarray(outline, float)
        lift = lambda P, z: [(p[0], p[1], z) for p in P]
        if bevel > 0:
            I = inset(O, bevel)
            self.strip(lift(O, z0), lift(O, z1 - bevel), mat, close=True, flip=True)
            self.strip(lift(O, z1 - bevel), lift(I, z1), mat, close=True, flip=True)
        else:
            I = O
            self.strip(lift(O, z0), lift(O, z1), mat, close=True, flip=True)
        self.poly(lift(I, z1), mat, [lift(h, z1) for h in holes])
        for h in holes:
            self.strip(lift(h, z0), lift(h, z1), mat, close=True)
        if bottom:
            self.poly(lift(O, z0), mat, [lift(h, z0) for h in holes], flip=True)

    def box(self, c, size, mat, R=None):
        """中心 c, 大きさ size の箱。R: 3x3 の回転"""
        c = np.asarray(c, float); h = np.asarray(size, float) / 2
        corners = np.array([[sx, sy, sz] for sx in (-1, 1) for sy in (-1, 1) for sz in (-1, 1)], float) * h
        if R is not None:
            corners = corners @ np.asarray(R, float).T
        base = self.add_verts(corners + c)
        for q in ((0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)):
            self.f.append(tuple(base + i for i in q)); self.m.append(mat)

    def lathe(self, profile, origin, axis, mat, sides=16, flip=True):
        """(半径, 軸方向の位置) の点列を軸のまわりに回す。
        点列が（軸の低い側の中心→外→軸の高い側→中心）の順なら flip=True で表が外を向く。逆の順なら flip=False"""
        o = np.asarray(origin, float); a = np.asarray(axis, float); a /= np.linalg.norm(a)
        t = np.array([1.0, 0, 0]) if abs(a[0]) < 0.9 else np.array([0, 1.0, 0])
        e1 = np.cross(a, t); e1 /= np.linalg.norm(e1); e2 = np.cross(a, e1)
        ang = np.linspace(0, 2 * math.pi, sides, endpoint=False)
        G = np.array([[o + a * h + r * (math.cos(th) * e1 + math.sin(th) * e2) for th in ang] for r, h in profile])
        self.grid(G, mat, close_v=True, flip=flip)

    def merge(self, other):
        base = len(self.v); nf = len(self.f)
        self.v.extend(other.v)
        self.f.extend(tuple(base + i for i in f) for f in other.f)
        self.m.extend(other.m)
        for k, val in other.uv.items():
            self.uv[nf + k] = val
        for k, val in other.uv2.items():
            self.uv2[nf + k] = val

    def transform(self, M=None, t=None):
        V = np.asarray(self.v, float)
        if M is not None:
            V = V @ np.asarray(M, float).T
        if t is not None:
            V = V + np.asarray(t, float)
        self.v = [tuple(p) for p in V]
        return self

    def build(self, materials, smooth_angle=35.0, weld=1e-5, origin=None, recalc=False):
        """Blender のオブジェクトにする。materials: 名前 → bpy の材質"""
        me = bpy.data.meshes.new(self.name)
        V = np.asarray(self.v, float)
        if origin is not None:
            V = V - np.asarray(origin, float)
        me.from_pydata([tuple(p) for p in V], [], self.f)
        names = []
        for n in self.m:
            if n not in names:
                names.append(n)
        for n in names:
            me.materials.append(materials[n])
        idx = {n: i for i, n in enumerate(names)}
        me.polygons.foreach_set('material_index', [idx[n] for n in self.m])
        for name, table in (('UVMap', self.uv), ('UVRaw', self.uv2)):
            if not table:
                continue
            layer = me.uv_layers.new(name=name)
            for fi, uvs in table.items():
                p = me.polygons[fi]
                for k, li in enumerate(p.loop_indices):
                    layer.data[li].uv = uvs[k]
        me.update()
        bm = bmesh.new(); bm.from_mesh(me)
        if weld:
            bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=weld)
            bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=1e-7)
        if recalc:
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        else:
            self.fixed = fix_closed(bm)
        bm.to_mesh(me); bm.free()
        for p in me.polygons:
            p.use_smooth = True
        me.use_auto_smooth = True
        me.auto_smooth_angle = math.radians(smooth_angle)
        ob = bpy.data.objects.new(self.name, me)
        bpy.context.scene.collection.objects.link(ob)
        if origin is not None:
            ob.location = origin
        return ob


def fix_closed(bm):
    """閉じた部品（筒・箱・滑車など）は面の表を外向きにそろえる。開いた面（船体・デッキ・帆）は作ったときの向きのまま。
    戻り値: (部品の数, 閉じた部品の数, 向きを直した面の数)"""
    bm.faces.ensure_lookup_table(); bm.faces.index_update()
    seen = set(); n_comp = n_closed = n_flip = 0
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
        n_comp += 1
        if all(len(e.link_faces) == 2 for g in comp for e in g.edges):
            n_closed += 1
            before = [g.normal.copy() for g in comp]
            bmesh.ops.recalc_face_normals(bm, faces=comp)
            bm.normal_update()
            n_flip += sum(1 for g, b in zip(comp, before) if g.normal.dot(b) < 0)
    return n_comp, n_closed, n_flip


def arc(center, r, a0, a1, n, e1=(1, 0), e2=(0, 1)):
    """2次元の円弧の点列（角度は度）"""
    c = np.asarray(center, float); e1 = np.asarray(e1, float); e2 = np.asarray(e2, float)
    a = np.radians(np.linspace(a0, a1, n))
    return c + r * (np.cos(a)[:, None] * e1 + np.sin(a)[:, None] * e2)


def rounded_rect(cx, cy, w, h, r, n=5):
    """角を丸めた長方形（反時計回り）"""
    r = min(r, w / 2 - 1e-6, h / 2 - 1e-6)
    pts = []
    for (sx, sy, a0) in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)):
        pts.extend(arc((cx + sx * (w / 2 - r), cy + sy * (h / 2 - r)), r, a0, a0 + 90, n))
    return np.array(pts)


def resample(P, n):
    """折れ線を長さが等間隔の n 点に取り直す"""
    P = np.asarray(P, float)
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))])
    t = np.linspace(0, s[-1], n)
    return np.column_stack([np.interp(t, s, P[:, k]) for k in range(P.shape[1])])


def catmull(P, n_per=8, closed=False):
    """点列を通るなめらかな線（Catmull-Rom）"""
    P = np.asarray(P, float)
    if closed:
        Q = np.vstack([P[-1], P, P[0], P[1]])
    else:
        Q = np.vstack([2 * P[0] - P[1], P, 2 * P[-1] - P[-2]])
    out = []
    segs = len(Q) - 3
    for i in range(segs):
        p0, p1, p2, p3 = Q[i:i + 4]
        for k in range(n_per):
            t = k / n_per
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3))
    if not closed:
        out.append(P[-1])
    return np.array(out)


def catmull_c(P, step=0.004, alpha=0.5):
    """点列を通るなめらかな線（求心 Catmull-Rom）。点の間隔がふぞろいでも、外へふくらんだり輪になったりしない。
    step: たどるきざみ（点と点のあいだを、長さに合わせて分ける）"""
    P = np.asarray(P, float)
    Q = np.vstack([2 * P[0] - P[1], P, 2 * P[-1] - P[-2]])
    out = []
    for i in range(len(Q) - 3):
        p0, p1, p2, p3 = Q[i:i + 4]
        t0 = 0.0
        t1 = t0 + max(np.linalg.norm(p1 - p0), 1e-9) ** alpha
        t2 = t1 + max(np.linalg.norm(p2 - p1), 1e-9) ** alpha
        t3 = t2 + max(np.linalg.norm(p3 - p2), 1e-9) ** alpha
        n = max(int(math.ceil(np.linalg.norm(p2 - p1) / step)), 2)
        for k in range(n):
            t = t1 + (t2 - t1) * k / n
            a1 = (t1 - t) / (t1 - t0) * p0 + (t - t0) / (t1 - t0) * p1
            a2 = (t2 - t) / (t2 - t1) * p1 + (t - t1) / (t2 - t1) * p2
            a3 = (t3 - t) / (t3 - t2) * p2 + (t - t2) / (t3 - t2) * p3
            b1 = (t2 - t) / (t2 - t0) * a1 + (t - t0) / (t2 - t0) * a2
            b2 = (t3 - t) / (t3 - t1) * a2 + (t - t1) / (t3 - t1) * a3
            out.append((t2 - t) / (t2 - t1) * b1 + (t - t1) / (t2 - t1) * b2)
    out.append(P[-1])
    return np.array(out)


def simplify(P, tol):
    """折れ線から、なくても形が tol より変わらない点を除く（Ramer-Douglas-Peucker）。まっすぐな所は点が減り、曲がる所は残る"""
    P = np.asarray(P, float)
    keep = np.zeros(len(P), bool); keep[0] = keep[-1] = True
    stack = [(0, len(P) - 1)]
    while stack:
        i, j = stack.pop()
        if j - i < 2:
            continue
        a, b = P[i], P[j]
        ab = b - a; ln = np.dot(ab, ab)
        Q = P[i + 1:j] - a
        if ln < 1e-18:
            d = np.linalg.norm(Q, axis=1)
        else:
            d = np.linalg.norm(Q - np.outer(np.clip(Q @ ab / ln, 0, 1), ab), axis=1)
        k = int(np.argmax(d))
        if d[k] > tol:
            m = i + 1 + k
            keep[m] = True
            stack.append((i, m)); stack.append((m, j))
    return P[keep]


def catenary(A, B, slack=1.05, n=12):
    """A から B へ、長さが まっすぐの slack 倍のロープが重さでたれる形（懸垂線）。n+1 点を返す（両端を含む）"""
    A = np.asarray(A, float); B = np.asarray(B, float)
    d = B - A
    h = math.hypot(d[0], d[1]); v = d[2]
    Ls = slack * np.linalg.norm(d)
    if h < 1e-6 or Ls <= math.hypot(h, v) * (1 + 1e-9):
        return np.array([A + d * k / n for k in range(n + 1)])
    k_ = math.sqrt(Ls * Ls - v * v) / h          # = sinh(u) / u,  u = h / (2a)
    lo, hi = 1e-6, 50.0
    for _ in range(80):
        u = (lo + hi) / 2
        if math.sinh(u) / u < k_:
            lo = u
        else:
            hi = u
    a = h / (2 * u)
    x0 = h / 2 - a * math.atanh(v / Ls)          # いちばん低い所（A からの水平の距離）
    out = []
    for i in range(n + 1):
        x = h * i / n
        z = A[2] + a * (math.cosh((x - x0) / a) - math.cosh(x0 / a))
        out.append((A[0] + d[0] * i / n, A[1] + d[1] * i / n, z))
    out[-1] = tuple(B)
    return np.array(out)


def rot_axis(axis, ang):
    """軸のまわりの回転行列（ラジアン）"""
    a = np.asarray(axis, float); a = a / np.linalg.norm(a)
    c, s = math.cos(ang), math.sin(ang)
    x, y, z = a
    return np.array([[c + x * x * (1 - c), x * y * (1 - c) - z * s, x * z * (1 - c) + y * s],
                     [y * x * (1 - c) + z * s, c + y * y * (1 - c), y * z * (1 - c) - x * s],
                     [z * x * (1 - c) - y * s, z * y * (1 - c) + x * s, c + z * z * (1 - c)]])


def inset(P, d):
    """閉じた輪郭（反時計回り）を内側へ d だけ縮める"""
    P = np.asarray(P, float); n = len(P)
    out = []
    for i in range(n):
        a, b, c = P[i - 1], P[i], P[(i + 1) % n]
        e1, e2 = b - a, c - b
        n1 = np.array([-e1[1], e1[0]]); n2 = np.array([-e2[1], e2[0]])
        n1 /= max(np.linalg.norm(n1), 1e-12); n2 /= max(np.linalg.norm(n2), 1e-12)
        m = n1 + n2; ln = np.linalg.norm(m)
        m = n1 if ln < 1e-9 else (m / ln) / max(np.dot(m / ln, n1), 0.3)
        out.append(b + m * d)
    return np.array(out)


def stadium(cx, cy, length, width, n=8, along_x=True):
    """両端が半円の長円（反時計回り）"""
    r = width / 2; h = length / 2 - r
    pts = list(arc((h, 0), r, -90, 90, n)) + list(arc((-h, 0), r, 90, 270, n))
    P = np.array(pts)
    if not along_x:
        P = P[:, ::-1] * np.array([-1, 1])
    return P + np.array([cx, cy])


def fillet_path(pts, radii, n=6):
    """折れ線の角を丸める。pts: 頂点の列, radii: 各頂点の丸みの半径（0 は角のまま）。開いた線として扱う"""
    pts = [np.asarray(p, float) for p in pts]
    out = [pts[0]]
    for i in range(1, len(pts) - 1):
        r = radii[i]
        a, b, c = pts[i - 1], pts[i], pts[i + 1]
        if r <= 0:
            out.append(b); continue
        u = (a - b) / np.linalg.norm(a - b); v = (c - b) / np.linalg.norm(c - b)
        ang = math.acos(float(np.clip(np.dot(u, v), -1, 1)))
        t = r / math.tan(ang / 2)
        p0, p1 = b + u * t, b + v * t
        ctr = b + (u + v) / np.linalg.norm(u + v) * (r / math.sin(ang / 2))
        a0 = math.atan2(*(p0 - ctr)[::-1]); a1 = math.atan2(*(p1 - ctr)[::-1])
        d = (a1 - a0 + math.pi) % (2 * math.pi) - math.pi
        for k in range(n + 1):
            th = a0 + d * k / n
            out.append(ctr + r * np.array([math.cos(th), math.sin(th)]))
    out.append(pts[-1])
    return np.array(out)
