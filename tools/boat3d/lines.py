# 470級の船体の線（純粋な計算だけ。Blender からも単体の点検からも使う）
# 座標: x = 船尾の基準点（AMP、トランサム上端）から船首へ, y = 左舷へ, z = 基準線（ベースライン）から上。単位 m。
# 寸法は 470 級の計測規則と計測用紙の値（キールの高さ、全長、全幅、サイドタンクの間隔など）を使い、
# 規則に数値がない所（舷の高さ・断面のふくらみ）は参考の画像から読んだ。
import math
import numpy as np


class Spline:
    """自然3次スプライン（区間の外は端の傾きで直線延長）"""

    def __init__(self, x, y):
        x = np.asarray(x, float); y = np.asarray(y, float)
        n = len(x); h = np.diff(x)
        A = np.zeros((n, n)); r = np.zeros(n)
        A[0, 0] = A[-1, -1] = 1
        for i in range(1, n - 1):
            A[i, i - 1] = h[i - 1]; A[i, i] = 2 * (h[i - 1] + h[i]); A[i, i + 1] = h[i]
            r[i] = 3 * ((y[i + 1] - y[i]) / h[i] - (y[i] - y[i - 1]) / h[i - 1])
        c = np.linalg.solve(A, r)
        self.x, self.y, self.c = x, y, c
        self.b = (y[1:] - y[:-1]) / h - h * (2 * c[:-1] + c[1:]) / 3
        self.d = (c[1:] - c[:-1]) / (3 * h)

    def __call__(self, t):
        t = np.asarray(t, float)
        i = np.clip(np.searchsorted(self.x, t) - 1, 0, len(self.x) - 2)
        dx = t - self.x[i]
        out = self.y[i] + self.b[i] * dx + self.c[i] * dx ** 2 + self.d[i] * dx ** 3
        lo = t < self.x[0]; hi = t > self.x[-1]
        if np.any(lo):
            out = np.where(lo, self.y[0] + self.b[0] * (t - self.x[0]), out)
        if np.any(hi):
            hN = self.x[-1] - self.x[-2]
            sN = self.b[-1] + 2 * self.c[-2] * hN + 3 * self.d[-1] * hN ** 2
            out = np.where(hi, self.y[-1] + sN * (t - self.x[-1]), out)
        return out


LOA = 4.700          # 全長（規則 4690〜4710）
BEAM = 1.690         # 全幅（ガンネルの縁を含む）
RAKE = (0.065 - 0.0) / (0.585 - 0.230)   # トランサムの傾き（上端が後ろ）

# ---- キールと船首材の線（側面図）。高さは計測用紙の値: 船尾 230, 500mm 178, 1500mm 98, 2500mm 61, 3500mm 76, 4000mm 114 ----
PROFILE = np.array([
    (0.065, 0.230), (0.500, 0.178), (1.000, 0.134), (1.500, 0.098), (2.000, 0.074), (2.500, 0.061),
    (3.000, 0.0625), (3.500, 0.076), (4.000, 0.114), (4.280, 0.162), (4.450, 0.226), (4.560, 0.308),
    (4.630, 0.420), (4.672, 0.580), (4.700, 0.715),
])
_pu = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(PROFILE, axis=0).T))])
_pu /= _pu[-1]
_px, _pz = Spline(_pu, PROFILE[:, 0]), Spline(_pu, PROFILE[:, 1])


def profile(u):
    """u: 0=船尾のキール端 … 1=船首の上端。戻り値 (x, z)"""
    return _px(u), _pz(u)


def profile_u_at_x(x):
    """キール線が x を通る u（x は u について単調）"""
    lo, hi = np.zeros_like(np.asarray(x, float)), np.ones_like(np.asarray(x, float))
    for _ in range(50):
        mid = (lo + hi) / 2
        m = _px(mid) < x
        lo = np.where(m, mid, lo); hi = np.where(m, hi, mid)
    return (lo + hi) / 2


def keel_z(x):
    return _pz(profile_u_at_x(x))


# ---- 舷の線（デッキの縁）。半幅は船殻の位置（ガンネルの縁はこの外に付く） ----
LIP = 0.014  # ガンネルの張り出し
_sx = [0.0, 0.5, 1.0, 1.5, 2.0, 2.45, 3.0, 3.5, 4.0, 4.35, 4.6, 4.70]
_sb = [0.588, 0.662, 0.728, 0.780, 0.815, 0.831, 0.806, 0.690, 0.468, 0.262, 0.085, 0.0]
_sz = [0.585, 0.578, 0.572, 0.568, 0.566, 0.567, 0.575, 0.596, 0.632, 0.668, 0.702, 0.715]
_sheer_b, _sheer_z = Spline(_sx, _sb), Spline(_sx, _sz)
NOSE = 0.016  # 船首の先の丸み（平面図での半径）


def sheer_b(x):
    x = np.asarray(x, float)
    b = _sheer_b(x)
    # 先端は半径 NOSE の円弧で丸める
    d = np.clip(LOA - x, 0, None)
    nose = np.sqrt(np.clip(2 * NOSE * d - d * d, 0, None))
    return np.where(d < NOSE, np.minimum(nose, np.maximum(b, nose)), np.maximum(b, np.minimum(nose, NOSE)))


def sheer_z(x):
    return _sheer_z(np.asarray(x, float))


# ---- 断面の形（キールから舷までを1本の3次ベジェで表す）----
# alpha: キールでの立ち上がり角, fa: 底の張り（半幅に対する比）, phi: 舷での外開き角（鉛直から）, fc: 舷側の張り（深さに対する比）
_cx = [0.0, 0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 3.5, 4.0, 4.35, 4.6, 4.70]
_alpha = Spline(_cx, np.radians([7.0, 8.5, 10.0, 11.5, 13.0, 14.0, 16.0, 21.0, 32.0, 48.0, 66.0, 78.0]))
_fa = Spline(_cx, [0.90, 0.89, 0.88, 0.87, 0.86, 0.86, 0.84, 0.78, 0.66, 0.55, 0.45, 0.40])
_phi = Spline(_cx, np.radians([18.0, 19.0, 20.0, 20.0, 20.0, 20.0, 20.0, 21.0, 23.0, 22.0, 14.0, 8.0]))
_fc = Spline(_cx, [0.70, 0.70, 0.69, 0.68, 0.68, 0.68, 0.66, 0.62, 0.56, 0.50, 0.42, 0.40])


def cant(xk):
    """断面を置く面の傾き（トランサムは上端が後ろに傾く。前へ行くと鉛直に戻る）"""
    s = np.clip((np.asarray(xk, float) - 0.065) / 0.75, 0, 1)
    return RAKE * (1 - s * s * (3 - 2 * s))


def station(u, n=25):
    """u の位置の断面。戻り値: (n,3) の点列（キール→舷、右舷側は y を反転して使う）"""
    xk, zk = float(_px(u)), float(_pz(u))
    k = float(cant(xk))
    xs = xk
    for _ in range(8):
        xs = xk - k * (float(sheer_z(xs)) - zk)
    b, zs = float(sheer_b(xs)), float(sheer_z(xs))
    xm = (xk + xs) / 2
    al, fa, ph, fc = float(_alpha(xm)), float(_fa(xm)), float(_phi(xm)), float(_fc(xm))
    depth = max(zs - zk, 1e-6)
    p0 = np.array([0.0, zk]); p3 = np.array([b, zs])
    p1 = p0 + fa * b * np.array([np.cos(al), np.sin(al)])
    p2 = p3 - fc * depth * np.array([np.sin(ph), np.cos(ph)])
    # 船首の細い断面では、舷側の制御点がキールより下や中心線の内側へ出ないようにする
    p1[1] = min(p1[1], zk + 0.75 * depth); p2[0] = max(p2[0], 0.12 * b); p2[1] = max(p2[1], zk + 0.25 * depth)
    t = (np.linspace(0, 1, n) ** 1.25)[:, None]
    q = (1 - t) ** 3 * p0 + 3 * (1 - t) ** 2 * t * p1 + 3 * (1 - t) * t ** 2 * p2 + t ** 3 * p3
    # キールと船首材の角を丸める（中心線の近くだけ幅を足す。舷では元の幅に戻る）
    r = 0.010 + 0.018 * float(np.clip((xk - 4.0) / 0.4, 0, 1))
    if b > 1e-6:
        q[:, 0] = np.sqrt(q[:, 0] ** 2 + 2 * r * q[:, 0]) * (b / np.sqrt(b * b + 2 * r * b))
    x = xk - k * (q[:, 1] - zk)
    return np.column_stack([x, q[:, 0], q[:, 1]])


def stations_u(n_aft=56, n_bow=40):
    """断面を置く u の列（船首はキールが急に立ち上がるので細かく）"""
    u4 = float(profile_u_at_x(4.0))
    a = np.linspace(0, u4, n_aft, endpoint=False)
    b = u4 + (1 - u4) * np.linspace(0, 1, n_bow)
    return np.concatenate([a, b])


# ---- デッキとコックピット ----
def xs_of(x0):
    """断面 x0（キールでの位置）の舷の x"""
    x0 = float(x0); k = float(cant(x0)); zk = float(keel_z(x0)); xs = x0
    for _ in range(8):
        xs = x0 - k * (float(sheer_z(xs)) - zk)
    return xs


def B(x0):
    return float(sheer_b(xs_of(x0)))


def ZS(x0):
    return float(sheer_z(xs_of(x0)))


def shear(x0, z):
    """断面 x0 の上で高さ z の点の実際の x（トランサムの近くは面が傾く）"""
    return float(x0) - float(cant(x0)) * (float(z) - float(keel_z(x0)))


_crown = Spline([0.0, 2.6, 3.0, 3.4, 4.0, 4.4, 4.7], [0.030, 0.030, 0.046, 0.062, 0.050, 0.030, 0.006])


def deck_z(x0, y):
    """デッキ上面の高さ（舷から中心へ向けて少し盛り上がる。前デッキは舷より最大 62mm 高い。規則は 75mm まで）"""
    b = max(B(x0), 1e-4)
    return ZS(x0) + float(_crown(x0)) * (1 - min(abs(y) / b, 1.0) ** 2)


# コックピットの床: 船底そのもの（一重底）。船尾の約60cmだけ、トランサムの水抜き口の敷居まで坂になってせり上がる
SILL = 0.482         # 水抜き口の敷居の高さ
RAMP_X = 0.700       # 坂が始まる位置
RAMP_END = 0.081     # トランサムの内面
_sec_cache = {}


def hull_z(x0, y):
    """断面 x0 での船体の高さ（中心線から y の所）"""
    key = round(float(x0), 5)
    if key not in _sec_cache:
        _sec_cache[key] = station(float(profile_u_at_x(max(key, 0.065))), 48)
    sec = _sec_cache[key]
    return float(np.interp(abs(y), sec[:, 1], sec[:, 2]))


def floor_z(x0, y=0.0):
    zh = hull_z(max(x0, 0.066), y) + 0.008
    t = min(max((RAMP_X - float(x0)) / (RAMP_X - RAMP_END), 0.0), 1.0)
    w = 0.65 * t + 0.35 * t * t * (3 - 2 * t)
    return zh + (SILL - zh) * w


# サイドタンクの内側の壁（中ほどの高さでの中心からの距離）。規則の間隔: 船尾 580, 2000mm 830, 3000mm 770（各±30）
_wall = Spline([0.0, 0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 3.3], [0.290, 0.318, 0.348, 0.386, 0.415, 0.412, 0.386, 0.368])


def rim_y(x0):
    """コックピットの縁（デッキ上面が内側へ丸く落ち始める所）"""
    return float(_wall(x0)) + 0.075


BULKHEAD_X = 3.250   # 前の隔壁の上端（規則 3220〜3280）
RIM_CORNER = 0.10    # コックピット前の角の丸み


# ---- 帆 ----
# 規則の寸法: メインはラフ 5750・リーチ 6265 以下・フットはブームの印 2650 まで、幅は 1/4・1/2・3/4 の所で 2340・1790・1050 以下、頭 140。
# ジブはラフ 4100・リーチ 3750・フット 1955 以下。
# ラフとフットを直角にするとリーチが 6.33m になり規則を越えるので、ブームの先をマストの直角より 1.4° 上げる（リーチ 6.260m）。
LUFF, FOOT = 5.750, 2.620
BOOM_RISE = math.radians(1.4)
# 幅（ラフに直角に測った、ラフからリーチまで）。規則の測り方（リーチを折って決める3点）で 2.334・1.784・1.044 になるよう合わせた値
_mw = Spline([0, 0.25, 0.5, 0.75, 1.0], [FOOT, 2.3782, 1.8840, 1.1903, 0.140])
MAIN_TEX = (-0.05, -0.125, 3.0, 6.0)     # メインの絵が表す範囲（平らに広げた帆の座標で 左, 下, 横, 縦。m）
JIB_LUFF, JIB_LEECH, JIB_FOOT = 4.05, 3.70, 1.93
JIB_TEX = (-0.05, -0.075, 2.1, 4.2)      # ジブの絵が表す範囲
JIB_HOLLOW, JIB_ROACH = 0.018, 0.060     # ジブのリーチのへこみと、フットのふくらみ


def main_width(v):
    """メインセールの幅（ラフからリーチまで）。v: 0=フット … 1=頭"""
    return float(_mw(min(max(v, 0.0), 1.0)))


def main_flat(u, v):
    """平らに広げたメインセールの点。原点はタック、x はラフからリーチへ、y はラフに沿って上へ。u: 0=ラフ … 1=リーチ"""
    d = BOOM_RISE * (1 - v) ** 2          # 下の列ほどブームと同じ向きに上がる
    c = u * main_width(v)
    return (c * math.cos(d), LUFF * v + c * math.sin(d))


# ジブ: タックを原点に、ラフを y 軸に取る。クリューはフットとリーチの長さから決まる
_jcy = (JIB_LUFF ** 2 + JIB_FOOT ** 2 - JIB_LEECH ** 2) / (2 * JIB_LUFF)
JIB_CLEW = (math.sqrt(JIB_FOOT ** 2 - _jcy ** 2), _jcy)


def jib_flat(u, v):
    """平らに広げたジブの点。u: 0=ラフ … 1=リーチ, v: 0=フット … 1=頭"""
    cx, cy = JIB_CLEW
    lx, ly = -cx / JIB_LEECH, (JIB_LUFF - cy) / JIB_LEECH            # リーチの向き（クリュー→頭）
    hol = JIB_HOLLOW * 4 * v * (1 - v)
    bx, by = cx + lx * JIB_LEECH * v - ly * hol + 0.03 * v ** 12, cy + ly * JIB_LEECH * v + lx * hol   # 頭は幅 30mm の板
    x, y = u * bx, JIB_LUFF * v + u * (by - JIB_LUFF * v)
    r = JIB_ROACH * 4 * u * (1 - u) * (1 - v) ** 6                    # フットのふくらみ（下の列だけ）
    return (x + r * cy / JIB_FOOT, y - r * cx / JIB_FOOT)
