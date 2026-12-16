# 乗員の人形。関節の位置と手足の先の目標から、体の部品（丸い棒・胴・頭）を組み立てる。Blender の中で使う。
# 特定の人には似せない（顔は作らず、帽子とサングラスの帯だけ）。寸法は身長 1.75m の人が基準で、s 倍して使う。
# 向きの決まり: t = 背骨に沿って頭の向き, f = 体の前, l = t × f = 体の左。左右の手足は [左, 右] の順に渡す。
import math
import numpy as np

# 材質の名前（色は build.py の MATS）
SKIN, SUIT, TOP, VEST, CAP, HAIR, BOOT, GLASS, BELT = 'skin', 'suit', 'top', 'vest', 'cap', 'hair', 'black', 'black', 'strap'
THIGH, SHIN, UPPER, FORE = 0.435, 0.415, 0.295, 0.255      # 腿・すね・上腕・前腕の長さ
HIP_W, SHOULDER_W = 0.092, 0.185                           # 中心から股関節・肩の関節まで
SPINE = (0.14, 0.20, 0.17)                                 # 骨盤→腰→胸→肩の線
ANKLE = 0.075                                              # 足の裏から足首まで


def unit(v):
    v = np.asarray(v, float)
    return v / np.linalg.norm(v)


def ortho(v, t):
    """v から t の向きの成分を除いた単位ベクトル"""
    t = unit(t); v = np.asarray(v, float)
    return unit(v - np.dot(v, t) * t)


def ik(a, c, la, lb, hint):
    """長さ la, lb の2本の骨で a から c へ届かせる。戻り値: (中間の関節, 実際の先)。届かないときは、いっぱいに伸ばした所で止まる。
    hint: 中間の関節を出す向き（ひざ・ひじの向き）"""
    a = np.asarray(a, float); c = np.asarray(c, float)
    d = np.linalg.norm(c - a); u = (c - a) / d
    dmax = (la + lb) * 0.995
    if d > dmax:
        c = a + u * dmax; d = dmax
    x = (la * la - lb * lb + d * d) / (2 * d)
    h = math.sqrt(max(la * la - x * x, 0.0))
    return a + u * x + ortho(hint, u) * h, c


def capsule(mesh, a, b, radii, mat, sides=10, up=(0, 0, 1), squash=1.0):
    """a から b への、両端が丸い棒。radii: [(位置 0〜1, 半径)] を a 側から順に。up・squash は Mesh.tube と同じ（平たい断面にする）"""
    a = np.asarray(a, float); b = np.asarray(b, float)
    ln = np.linalg.norm(b - a); u = (b - a) / ln
    pts, rad = [], []
    r0, r1 = radii[0][1], radii[-1][1]
    for ph in (20, 45, 70):
        pts.append(a - u * r0 * math.cos(math.radians(ph))); rad.append(r0 * math.sin(math.radians(ph)))
    for t, r in radii:
        pts.append(a + u * ln * t); rad.append(r)
    for ph in (70, 45, 20):
        pts.append(b + u * r1 * math.cos(math.radians(ph))); rad.append(r1 * math.sin(math.radians(ph)))
    mesh.tube(pts, rad, mat, sides=sides, up=up, squash=squash)


def loft(mesh, rings, mat, sides=16, power=0.8):
    """rings: [(中心, 左の向き, 前の向き, 幅の半分, 厚みの半分)] を順に面でつなぎ、両端をふたで閉じる。power < 1 で断面が角ばる"""
    ang = np.linspace(0, 2 * math.pi, sides, endpoint=False)
    sp = lambda v: math.copysign(abs(v) ** power, v)
    P = np.array([[np.asarray(c, float) + np.asarray(l, float) * hw * sp(math.cos(a)) + np.asarray(f, float) * hd * sp(math.sin(a)) for a in ang]
                  for c, l, f, hw, hd in rings])
    base = mesh.grid(P, mat, close_v=True)
    mesh.f.append(tuple(base + j for j in range(sides))); mesh.m.append(mat)
    mesh.f.append(tuple(base + (len(rings) - 1) * sides + j for j in reversed(range(sides)))); mesh.m.append(mat)


def head(mesh, c, up, front, s, cap=True):
    """頭（卵形）・髪（後ろと横）・帽子とつば・サングラスの帯。c: 頭の中心, up: 頭のてっぺんの向き, front: 顔の向き"""
    c = np.asarray(c, float); up = unit(up); front = ortho(front, up); left = np.cross(up, front)
    r, hh = 0.098 * s, 0.118 * s
    egg = lambda a: r * math.sin(a) * (1 - 0.14 * max(0.0, math.cos(a)))          # あごの側を少し細く
    angs = np.linspace(0, math.pi, 11)
    mesh.lathe([(egg(a), -hh * math.cos(a)) for a in angs], c, up, SKIN, sides=14)
    # 髪: 頭と同じ形を少し後ろへずらす（後ろと横だけが頭の外に出る）。帽子の縁の高さまで
    a0, a1 = math.radians(52), math.radians(97)
    hs = [a for a in np.linspace(a0, a1, 6)]
    mesh.lathe([(0.0, -hh * math.cos(a0))] + [(egg(a) + 0.002 * s, -hh * math.cos(a)) for a in hs] + [(0.0, -hh * math.cos(a1))], c - front * 0.021 * s, up, HAIR, sides=14)
    # サングラス: 低い円筒を少し前へずらす（顔の前の半分だけが外に出る）
    mesh.lathe([(0.0, -0.016 * s), (r * 0.985, -0.016 * s), (r * 0.985, 0.016 * s), (0.0, 0.016 * s)], c + front * 0.013 * s + up * 0.020 * s, up, GLASS, sides=14)
    if cap:
        b0 = math.radians(98)
        cs = [a for a in np.linspace(b0, math.pi, 7)]
        rc = lambda a: r * math.sin(a) + 0.007 * s
        mesh.lathe([(0.0, -hh * math.cos(b0))] + [(rc(a), -(hh + 0.007 * s) * math.cos(a)) for a in cs[:-1]] + [(0.0, hh + 0.007 * s)], c, up, CAP, sides=14)
        # つば: 帽子の縁の円と、前へ伸ばした長円のあいだの三日月。前へ少し下げる
        zc = -hh * math.cos(b0) + 0.004 * s; rin = rc(b0) - 0.012 * s; out = 0.075 * s; th = 0.006 * s
        rows = []
        for q in np.radians(np.linspace(-82, 82, 13)):
            pi_ = left * (rin * math.sin(q)) + front * (rin * math.cos(q))
            po = left * ((rin + 0.012 * s) * math.sin(q)) + front * ((rin + 0.012 * s + out) * math.cos(q))
            drop = lambda p: -up * (max(np.dot(p, front) - rin * 0.6, 0.0) * 0.22)
            rows.append([c + up * zc + pi_ + drop(pi_), c + up * zc + po + drop(po), c + up * (zc - th) + po + drop(po), c + up * (zc - th) + pi_ + drop(pi_)])
        base = mesh.grid(np.array(rows), CAP, close_v=True)
        mesh.f.append(tuple(base + j for j in range(4))); mesh.m.append(CAP)
        mesh.f.append(tuple(base + (len(rows) - 1) * 4 + j for j in reversed(range(4)))); mesh.m.append(CAP)


def frame(s, P, tp, tc, fp, fc):
    """骨盤と胸の向きから、胴の節（腰・胸・肩の線のまん中）、左右の向き、肩と股関節の位置を求める（手足の目標を決めるのに使う）"""
    P = np.asarray(P, float)
    tp, tc = unit(tp), unit(tc)
    fp, fc = ortho(fp, tp), ortho(fc, tc)
    lp, lc = np.cross(tp, fp), np.cross(tc, fc)
    tm = unit(tp + tc); fm = ortho(fp + fc, tm); lm = np.cross(tm, fm)
    waist = P + tp * SPINE[0] * s
    chest = waist + tm * SPINE[1] * s
    C = chest + tc * SPINE[2] * s                     # 肩の線のまん中
    return dict(P=P, tp=tp, tc=tc, tm=tm, fp=fp, fc=fc, fm=fm, lp=lp, lc=lc, lm=lm, waist=waist, chest=chest, C=C,
                shoulder=[C + lc * sg * SHOULDER_W * s - tc * 0.022 * s for sg in (1, -1)], hip=[P + lp * sg * HIP_W * s for sg in (1, -1)])


def figure(mesh, s, P, tp, tc, fp, fc, head_up, head_front, ankles, knee_hints, toes, hands, elbow_hints, harness=False):
    """人形を1体作る。
    P: 左右の股関節のまん中, tp・fp: 骨盤の上と前, tc・fc: 胸の上と前, ankles: 足首 [左, 右], toes: つま先の向き [左, 右],
    hands: 手の中心 [左, 右], knee_hints・elbow_hints: ひざ・ひじを出す向き。harness: トラピーズのハーネス（腰の帯）を付ける。
    戻り値: 関節の位置（点検と、ロープや金具の取り付けに使う）"""
    F = frame(s, P, tp, tc, fp, fc)
    P, tp, tc, tm, fp, fc, fm, lp, lc, lm, waist, chest, C = (F[k] for k in ('P', 'tp', 'tc', 'tm', 'fp', 'fc', 'fm', 'lp', 'lc', 'lm', 'waist', 'chest', 'C'))
    # ---- 胴（骨盤 → 腰 → 胸 → 肩 → 首の付け根）----
    R = lambda c, l, f, hw, hd: (c, l, f, hw * s, hd * s)
    rings = [R(P - tp * 0.105 * s, lp, fp, 0.050, 0.045), R(P - tp * 0.085 * s, lp, fp, 0.112, 0.086), R(P - tp * 0.045 * s, lp, fp, 0.158, 0.108),
             R(P, lp, fp, 0.170, 0.114), R(P + tp * 0.07 * s, lp, fp, 0.163, 0.110), R(waist, lm, fm, 0.148, 0.100),
             R(waist + tm * 0.10 * s, lm, fm, 0.160, 0.108), R(chest, lc, fc, 0.176, 0.118), R(chest + tc * 0.10 * s, lc, fc, 0.186, 0.112),
             R(C, lc, fc, 0.178, 0.094), R(C + tc * 0.035 * s, lc, fc, 0.118, 0.078), R(C + tc * 0.060 * s, lc, fc, 0.058, 0.056)]
    loft(mesh, rings[:5], SUIT)                        # 腰から下はウェットスーツ
    loft(mesh, rings[4:], TOP)                         # 上はスプレートップ
    # ライフジャケット（胸のまわりを一回り大きく）
    V = lambda c, l, f, hw, hd, e: (c, l, f, (hw + 0.012 * e) * s, (hd + 0.026 * e) * s)
    loft(mesh, [V(waist + tm * 0.025 * s, lm, fm, 0.150, 0.102, 0.3), V(waist + tm * 0.05 * s, lm, fm, 0.154, 0.104, 1.0), V(waist + tm * 0.10 * s, lm, fm, 0.160, 0.108, 1.0),
                V(chest, lc, fc, 0.176, 0.118, 1.0), V(chest + tc * 0.10 * s, lc, fc, 0.180, 0.112, 1.0), V(chest + tc * 0.150 * s, lc, fc, 0.170, 0.100, 0.9),
                V(chest + tc * 0.172 * s, lc, fc, 0.150, 0.090, 0.3)], VEST)
    if harness:                                        # トラピーズのハーネス: 腰の帯と、前の金具の台
        H = lambda c, l, f, hw, hd, e: (c, l, f, (hw + 0.010 * e) * s, (hd + 0.012 * e) * s)
        loft(mesh, [H(P - tp * 0.06 * s, lp, fp, 0.150, 0.104, 0.3), H(P - tp * 0.04 * s, lp, fp, 0.158, 0.108, 1.0), H(P, lp, fp, 0.170, 0.114, 1.0),
                    H(P + tp * 0.07 * s, lp, fp, 0.163, 0.110, 1.0), H(P + tp * 0.11 * s, lp, fp, 0.156, 0.106, 0.3)], BELT)
        mesh.box(P + tp * 0.035 * s + fp * 0.128 * s, (0.024 * s, 0.150 * s, 0.070 * s), 'black', np.column_stack([fp, lp, tp]))
    # ---- 首と頭 ----
    hu = unit(head_up); hc = C + tc * 0.048 * s + hu * 0.125 * s
    capsule(mesh, C + tc * 0.03 * s, hc - hu * 0.05 * s, [(0, 0.054 * s), (1, 0.050 * s)], SKIN, sides=10)
    head(mesh, hc, hu, head_front, s)
    out = dict(F, head=hc, knee=[], ankle=[], elbow=[], wrist=[], hand=[], hip=[], shoulder=[])
    # ---- 脚 ----
    for k, sg in enumerate((1, -1)):
        hip = F['hip'][k]
        knee, ank = ik(hip, ankles[k], THIGH * s, SHIN * s, knee_hints[k])
        capsule(mesh, hip, knee, [(0, 0.088 * s), (0.5, 0.074 * s), (1, 0.058 * s)], SUIT, sides=12)
        capsule(mesh, knee, ank, [(0, 0.058 * s), (0.3, 0.058 * s), (0.65, 0.047 * s), (1, 0.040 * s)], SUIT, sides=10)
        # 足（ブーツ）: かかとからつま先への、平たい丸い棒。足の裏は すねの向きに直角
        sh = unit(ank - knee); toe = ortho(toes[k], sh); side = np.cross(sh, toe)
        base = ank + sh * (ANKLE - 0.036) * s
        capsule(mesh, base - toe * 0.050 * s, base + toe * 0.165 * s, [(0, 0.036 * s), (0.4, 0.044 * s), (0.75, 0.047 * s), (1, 0.034 * s)], BOOT, sides=10, up=side, squash=0.72)
        capsule(mesh, ank - sh * 0.05 * s, ank + sh * 0.03 * s, [(0, 0.043 * s), (1, 0.040 * s)], BOOT, sides=10)
        out['hip'].append(hip); out['knee'].append(knee); out['ankle'].append(ank)
    # ---- 腕 ----
    for k, sg in enumerate((1, -1)):
        sho = F['shoulder'][k]
        tgt = np.asarray(hands[k], float)
        wrist = tgt - unit(tgt - sho) * 0.050 * s
        for _ in range(3):                             # 手の中心が目標に来るよう、前腕の向きに合わせて手首の位置を直す
            elbow, wr = ik(sho, wrist, UPPER * s, FORE * s, elbow_hints[k])
            wrist = tgt - unit(wr - elbow) * 0.050 * s
        elbow, wr = ik(sho, wrist, UPPER * s, FORE * s, elbow_hints[k])
        fd = unit(wr - elbow); hand = wr + fd * 0.050 * s
        capsule(mesh, sho, elbow, [(0, 0.054 * s), (1, 0.041 * s)], TOP, sides=10)
        capsule(mesh, elbow, wr, [(0, 0.041 * s), (1, 0.031 * s)], TOP, sides=10)
        angs = np.linspace(0, math.pi, 7)
        mesh.lathe([(0.036 * s * math.sin(a), -0.052 * s * math.cos(a)) for a in angs], hand, fd, SKIN, sides=10)
        out['shoulder'].append(sho); out['elbow'].append(elbow); out['wrist'].append(wr); out['hand'].append(hand)
    return out
